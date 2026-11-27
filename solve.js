// diff-speed: a fast drop-in for makefun-diff 1.0.0.
//
// run(input) returns make.fun's own patch of { old, new } as one JSON
// string, identical to makefun-diff 1.0.0 on every input. The search is
// Myers's greedy search over line ids, with the reference's own rules: the
// deletion wins when a deletion and an insertion reach the same point, no
// diagonal is pruned at the edges, and every run of equal lines is followed
// as far as it goes. The patch rendering matches too: 3 kept lines of
// context around each change run, runs at most 6 kept lines apart sharing a
// hunk, and a line without a trailing newline written with one plus a "%".
//
// The speed comes from three places: lines are interned to small integers
// once, so every comparison inside the search is an integer compare; the
// search keeps only integer arrays, never a per-step object; and the trace
// stores one integer per (d, k) — the pre-snake x — instead of a linked
// path per diagonal, so backtracking re-derives the script exactly.

/** Lines a text is cut into: after every '\n'; a last line without one is a line too. */
function splitLines(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  let count = 0;
  for (let i = 0; i < parts.length - 1; i++) lines[count++] = parts[i] + '\n';
  const tail = parts[parts.length - 1];
  if (tail !== '') lines[count++] = tail;
  lines.length = count;
  return lines;
}

/**
 * Follow the diagonal from the pre-snake point (x, x - k) over every equal
 * line; return the x reached. aIds/bIds hold the interned line ids, a0/b0
 * are the slice starts, n/m the slice lengths.
 */
function snakeFrom(aIds, a0, n, bIds, b0, m, x, k) {
  let y = x - k;
  while (x < n && y < m && aIds[a0 + x] === bIds[b0 + y]) {
    x++;
    y++;
  }
  return x;
}

/**
 * The edit script of the middle slice as runs [{ kind, count }] in order,
 * kind '=' kept, '-' deleted, '+' inserted. The caller has already trimmed
 * the common prefix and suffix, so this runs on the lines that differ.
 */
function diffMiddle(aIds, a0, a1, bIds, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 && m === 0) return [];

  // The trace: one flat Int32Array holding, for every d, the pre-snake x of
  // each diagonal k, stored +1 so that 0 means "no path reached this
  // diagonal" (a fresh array is zero-filled, so no row ever needs filling).
  // Row d starts at index d*d — the rows are 1, 3, 5, ... wide, and the
  // first d odd widths add up to d squared — and column k sits at k + d.
  let cap = 1024; // the largest d the trace as allocated can hold
  let trace = new Int32Array((cap + 1) * (cap + 1));
  const grow = (d) => {
    while ((d + 1) * (d + 1) > trace.length) {
      const next = new Int32Array((cap * 2 + 1) * (cap * 2 + 1));
      next.set(trace);
      trace = next;
      cap *= 2;
    }
  };

  // vPrev: the post-snake x of each diagonal at d - 1, stored +1 (0 = no
  // path), at index k + d - 1. The d = 0 block below sets its only entry.
  let vPrev = new Int32Array(1);

  // d = 0: the opening snake on diagonal 0.
  {
    let x = 0;
    let y = 0;
    while (x < n && y < m && aIds[a0 + x] === bIds[b0 + y]) {
      x++;
      y++;
    }
    vPrev[0] = x + 1; // V + 1
    trace[0] = 1; // W_0[0] + 1: the pre-snake x of diagonal 0 is 0.
    if (x === n && x === m) return x > 0 ? [{ kind: '=', count: x }] : [];
  }

  for (let d = 1; ; d++) {
    grow(d);
    const base = d * d;
    const width = 2 * d + 1;
    const vCur = new Int32Array(width); // zero-filled: 0 = no path yet
    for (let k = -d, idx = 0; k <= d; k += 2, idx += 2) {
      let xDel = -1;
      let xIns = -1;
      if (k > -d) {
        const vd = vPrev[idx - 2]; // V + 1 on diagonal k - 1 at d - 1
        if (vd !== 0 && vd - 1 < n) xDel = vd; // one old line past it: a deletion
      }
      if (k < d) {
        const vi = vPrev[idx]; // V + 1 on diagonal k + 1 at d - 1
        if (vi !== 0 && vi - 1 - k <= m) xIns = vi - 1; // one new line past it: an insertion
      }
      if (xDel < 0 && xIns < 0) continue; // no path reaches this diagonal
      // The deletion wins when both reach the same point.
      const xMid = xDel >= xIns ? xDel : xIns;
      trace[base + idx] = xMid + 1;
      let x = xMid;
      let y = xMid - k;
      while (x < n && y < m && aIds[a0 + x] === bIds[b0 + y]) {
        x++;
        y++;
      }
      vCur[idx] = x + 1;
      if (x === n && y === m) {
        return backtrack(trace, aIds, a0, n, bIds, b0, m, d, k);
      }
    }
    vPrev = vCur;
  }
}

/**
 * Rebuild the runs from the trace, walking d back down to 0. At each step
 * the keep run is the snake after the edit, and the edit itself is
 * re-derived from the previous d's pre-snake points, exactly as the forward
 * search chose it — never by walking back along equal lines, which can
 * swallow a deleted line into a keep when a line repeats.
 */
function backtrack(trace, aIds, a0, n, bIds, b0, m, D, K) {
  const segs = [];
  let d = D;
  let k = K;
  let xPost = n; // the final state's post-snake x: both texts are consumed
  while (d > 0) {
    const base = d * d;
    const xMid = trace[base + k + d] - 1; // the pre-snake x at (d, k)
    const keep = xPost - xMid;
    if (keep > 0) segs.push({ kind: '=', count: keep });
    // The move that landed at (xMid, xMid - k), re-derived from d - 1.
    const pBase = (d - 1) * (d - 1);
    let xDel = -1;
    let xIns = -1;
    if (k > -d) {
      const wp = trace[pBase + (k - 1) + (d - 1)] - 1; // W of (d - 1, k - 1), -1 if none
      if (wp >= 0) {
        const v = snakeFrom(aIds, a0, n, bIds, b0, m, wp, k - 1);
        if (v < n) xDel = v + 1;
      }
    }
    if (k < d) {
      const wp = trace[pBase + (k + 1) + (d - 1)] - 1; // W of (d - 1, k + 1), -1 if none
      if (wp >= 0) {
        const v = snakeFrom(aIds, a0, n, bIds, b0, m, wp, k + 1);
        if (v - k <= m) xIns = v;
      }
    }
    if (xDel >= 0 && xDel >= xIns) {
      segs.push({ kind: '-', count: 1 });
      k = k - 1;
    } else if (xIns >= 0) {
      segs.push({ kind: '+', count: 1 });
      k = k + 1;
    } else {
      throw new Error('diff-speed: backtrack lost the path');
    }
    // The previous state's post-snake x, on its new diagonal.
    const wPrev = trace[pBase + k + (d - 1)] - 1;
    xPost = snakeFrom(aIds, a0, n, bIds, b0, m, wPrev, k);
    d--;
  }
  if (xPost > 0) segs.push({ kind: '=', count: xPost }); // the opening snake
  segs.reverse();
  const runs = [];
  for (const s of segs) {
    const last = runs[runs.length - 1];
    if (last && last.kind === s.kind) last.count += s.count;
    else runs.push({ kind: s.kind, count: s.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, and "%" on its own line when it had no newline. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of the two texts, from their line arrays and the edit runs. */
function renderPatch(aLines, bLines, runs) {
  const n = aLines.length;
  const m = bLines.length;
  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === '=') {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === '-') {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }
  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = splitLines(input.old);
  const bLines = splitLines(input.new);
  const n = aLines.length;
  const m = bLines.length;

  // Intern every distinct line to a small integer, once, so the search
  // compares integers instead of strings.
  const table = new Map();
  const aIds = new Int32Array(n);
  const bIds = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = aLines[i];
    let id = table.get(s);
    if (id === undefined) {
      id = nextId++;
      table.set(s, id);
    }
    aIds[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = bLines[i];
    let id = table.get(s);
    if (id === undefined) {
      id = nextId++;
      table.set(s, id);
    }
    bIds[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let pre = 0;
  while (pre < n && pre < m && aIds[pre] === bIds[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && aIds[n - 1 - suf] === bIds[m - 1 - suf]) suf++;

  const runs = [];
  if (pre > 0) runs.push({ kind: '=', count: pre });
  runs.push(...diffMiddle(aIds, pre, n - suf, bIds, pre, m - suf));
  if (suf > 0) runs.push({ kind: '=', count: suf });
  return renderPatch(aLines, bLines, runs);
}
