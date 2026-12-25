// Performance harness: the terminals part (scripts/perf, see README.md, "Plain terminals"): what plain
// local terminals cost at rest, whether the session helper holds them or the app runs them itself.
// Pure: run-matrix.cjs plans and proves its runs with it.
'use strict'

/** Each terminal's first command, typed by the app itself. It prints PRINTED, which the typed line does not hold. */
const COMMAND = '1..3 | ForEach-Object { "CCCPERF-$(40 + $_)" }'
const PRINTED = 'CCCPERF-43'
/** 12 and then 25 terminals, each left two minutes to settle and then read for three. */
const DEFAULTS = Object.freeze({ n: '12,25', settle: 120, window: 180, modeSettle: 0, profileAt: 'none', abAt: 'none', ablate: 'none', load: 'off', focusAt: 'none', fillAt: 'none', starts: 0, hooksAt: 'none' })
const planRun = (o, n) => ({ id: `terminals-n${n}`, kind: 'terminals', n, off: 'none', phases: [{ tag: `n${n}-rest`, mode: 'idle', settle: o.settle, window: o.window, profile: 0, ab: 0 }] })

module.exports = { COMMAND, PRINTED, DEFAULTS, planRun }
