# diff-speed-01-run-20261126

[![competition](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/k1ubbh0ppers/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/k1ubbh0ppers/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns make.fun's own
patch of two texts, identical to makefun-diff on every case, but computed
with an integer Myers search instead of the reference's per-step objects.

How it works: lines are interned to small integers once, so the search
compares integers; the greedy search keeps only integer arrays (the
furthest x per diagonal, plus a trace of one pre-snake integer per
(d, k)); the script is rebuilt from that trace exactly as the forward
search chose it. The patch rendering matches makefun-diff: 3 kept lines
of context, hunks merged within 6 kept lines, and a line without a
trailing newline written with one plus a `%`.

Run it (Node 22):

```sh
MAKEFUN_INPUT_DIR=path/to/input MAKEFUN_OUTPUT_DIR=path/to/out node main.ts
```

`main.ts` reads `cases.json` from the input directory, answers each case
alone with `run()` from `solve.js`, and writes `answers.json` to the
output directory. No network, no clock reads, no caching across cases:
two runs write byte-identical outputs.

MIT. See `LICENSE`.

<sub>Entered on [make.fun](https://make.fun/?ref=r9rev335&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
