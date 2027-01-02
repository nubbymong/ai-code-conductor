// Performance harness (scripts/perf, see README.md): run the whole measurement grid on the Windows test
// VM (or a GitHub-hosted Windows runner) against the INSTALLED app, on a README staging root, and leave
// every reading in one folder for report.cjs.
//
//   CCC_PERF_TEST_VM=1 CCC_STAGE_ROOT=<root> node scripts/perf/run-matrix.cjs --prepare --app-version 2.1.3-beta.6 [options]
//
// It runs only on the test VM or on a GitHub-hosted Windows runner: Windows, CCC_PERF_TEST_VM=1, and a
// Hyper-V guest or the runner's own marks (lib/guard.cjs); it refuses anywhere else, a desktop that
// sets the opt-in included. Start it on the VM from SSH through
// WMI (Invoke-CimMethod Win32_Process Create), so it and the app it starts run in session 0, outside
// the SSH session's job (README.md has the command).
//
// For each N (default 1, 10, 25) it writes N sessions (gen-sessions.cjs, which also puts the seeded
// transcripts and databases back, so no run builds on another), starts the app
// (scripts/readme-shots/stage/launch.js: isolated environment, --remote-debugging-port and --inspect),
// checks that the ports are held by the app it started, presses Resume, opens each session once (a
// resumed tab starts its terminal only when it is first opened), waits until N session CLIs run,
// settles and measures an idle window; then switches the fake CLIs to busy, starts the transcript
// writer (load-sidecar.cjs), settles again and measures a busy window. A window is: the process
// sampler (sample-processes.ps1) every --interval seconds, the renderer's Performance metrics and the
// Services rows over one held CDP session (cdp-sample.cjs), and main's process list and active
// resources at both ends (main-inspector.cjs). At the N in --profile-at it also takes a renderer and a
// main CPU profile after each window (with main's process figures before and after), and at the N in
// --ab-at the reduced-motion A/B/A after a short gap. Then the ablations at N=--ablate-n busy: all
// services on, each of --ablate switched off in turn, and all on again, so the two all-on windows
// give the noise the savings are read against.
// Between runs it records the app's process tree, stops the app (launch.js stop), ends whatever of
// that tree is still alive (by pid and start time) and whatever of the run names the staging root,
// then waits until no app process is left and both debug ports are free; if they do not free up (or
// cannot be checked) it stops the whole grid rather than measure on top of a leftover.
//
// Options (seconds unless named):
//   --prepare            seed the root first (seed.js, a first start and stop, re-seed), --dom-terminals
//   --app-version V      the installed build's version, for the seed (no What's New on start)
//   --n 1,10,25          --settle 300   --window 180   --mode-settle 300   --interval 5
//   --profile 60  --profile-at 25      --ab 60  --ab-at 25  --ab-gap 15
//   --ablate tokenomics,logging,hooks  --ablate-n 25  --ablate-settle 300    (--ablate none: skip them)
//   --sidecar-ms 5000    one transcript line per session per this many ms while busy
//   --out <folder>       inside the staging root; default <root>/perf-out/<time>
//   --dry-run            print the plan and its length, start nothing
//   --app-exe <exe>      the installed build to measure (absolute path; default the per-user install);
//                        its product version is recorded
//   --label <name>       what this build is in a before/after (before, after, ...), for the report
//   env CCC_PERF_PORT (9333); main's inspector is launch.js's fixed 9229
//
// --probes runs the beta.33 probes grid instead (README.md, "The beta.33 probes"), with its own
// defaults: --n 1,8,25, --settle 120, --mode-settle 60, --window 60, a main and renderer profile of
// 60 s at every N, no A/B, no ablations, the fake CLIs under --load, the focus windows at --focus-at
// and the fill window at --fill-at, then --starts cold starts. Before Resume it reloads the page once
// with the React hook stand-in; once the sessions run it adds its counters to the page and main
// (lib/page-probes.cjs). Any option above still overrides its default.
//   --load <spec>|off    the fake CLIs' load knobs (gen-sessions.cjs --load); probes default
//                        status=2,chunks=30,profile-mb=2.5,profile-every=10
//   --focus-at 8         after busy: a busy window with the page focused, then one unfocused, each
//                        followed by 5 s of the browser's frame tracing; the focused one holds the
//                        page's focus emulation from its settle to the end of its frames (runPhase)
//   --fill-at 25         after busy: switch the CLIs to fill (10,000 lines each) and measure that window
//   --starts 5           cold starts at the middle N: process start to window shown, and what the app
//                        started in its first 20 s (watch-starts.ps1)
//
// --day runs one long run instead (2.1.3-beta.40, OPT40 PR 1; README.md, "The day"): ten tabs working
// for two hours, each at 30 pieces of output, 2 status ticks and 2 hook events a second, read at 5 min,
// at 30 min, at the end, and after 10 min at rest: the processes' private memory and the heap of the
// window and of main after a forced collection, with main's file calls, its messages to the window,
// the lines added to app.log and the processes the app started counted all along. The figure it
// exists for is the MB an hour the app grows from minute 30 to the end. It is the probes' counters
// (--probes is implied), and its plan is its own (no profiles, A/B, ablations, focus, fill or cold
// starts).
//   --day-minutes 120    the length of the day
//   --day-read-at 5,30   the minutes the first readings start at (each is a --window; the last one
//                        ends the day, and a reading at rest follows)
//   --day-rest 10        minutes at rest before the last reading
//
// --terminals runs plain local terminals instead (MEAS44; README.md, "Plain terminals"): 12 and then 25 of them in the app under test,
// each proven by what its shell printed, then settled and read at rest. Its plan is its own, as the day's is.
//
// --restore-at 20 adds one run of its own after the others (2.1.3-beta.42, WAIT42 PR 7; README.md, "The restore reading"): that many sessions
// saved and started again, from the window's first show to the end of the restore, read from outside the app (starts in flight, the app's
// memory at its peak beside its level a minute later, holds of main's thread). Off unless asked for (the CI probes ask for 20).
//
// --drawing runs what draws the window instead (2.1.3-beta.40, DRAW40; README.md, "What draws the window"), only on a GitHub-hosted
// Windows runner (not the test VM):
// at each --n (default 1,10) one run of busy tabs under the probes' load and counters. A reading of the
// window as it is with a trace of it, then each suspect taken away in the running app (lib/drawing.cjs
// SWITCHES) for one window, with a reading as it is after each. A switch this build has nothing for is
// passed over. Each reading ends with a short trace for its frames. Its plan is its own, as the day's is.
//   --draw-switches all  the switches to read, by id, in order; none reads the window as it is only
//   --draw-trace 10      seconds of the first reading's trace (0: none)
'use strict'

const fs = require('fs')
const path = require('path')
const { spawn, execFileSync } = require('child_process')
const { OFF_SETTING, MAX_SESSIONS, parseLoadSpec } = require('./gen-sessions.cjs')
const TERM = require('./lib/terminals.cjs')

const HERE = __dirname
const REPO = path.resolve(HERE, '..', '..')
const STAGE_DIR = path.resolve(HERE, '..', 'readme-shots', 'stage')

const OPTIONS = Object.freeze(['--prepare', '--dry-run', '--app-version', '--n', '--settle', '--window', '--mode-settle', '--interval', '--profile', '--profile-at', '--ab', '--ab-at', '--ab-gap', '--hooks-at', '--hooks-rate', '--hooks-window', '--ablate', '--ablate-n', '--ablate-settle', '--sidecar-ms', '--out', '--app-exe', '--label', '--probes', '--load', '--focus-at', '--fill-at', '--starts', '--day', '--day-minutes', '--day-read-at', '--day-rest', '--terminals'])
const FLAGS = Object.freeze(['--prepare', '--dry-run', '--probes', '--day', '--terminals'])
// The drawing run's own words (DRAW40), apart from the two lists above: a lane beside this one adds to those very lines (--hooks-at and
// the rest), and a merge that keeps both sides has nothing to settle when neither touches the other's line.
const DRAW_OPTIONS = Object.freeze(['--drawing', '--draw-switches', '--draw-trace', '--restore-at'])
const DRAW_FLAGS = Object.freeze(['--drawing'])

/** The defaults: the B1 service grid's, and the beta.33 probes' (--probes). '=n' is the --n list. */
const DEFAULTS = Object.freeze({
  b1: Object.freeze({ n: '1,10,25', settle: 300, window: 180, modeSettle: 300, profileAt: '25', abAt: '25', ablate: 'tokenomics,logging,hooks', load: 'off', focusAt: 'none', fillAt: 'none', starts: 0, hooksAt: 'none' }),
  probes: Object.freeze({ n: '1,8,25', settle: 120, window: 60, modeSettle: 60, profileAt: '=n', abAt: 'none', ablate: 'none', load: 'status=2,chunks=30,profile-mb=2.5,profile-every=10', focusAt: '8', fillAt: '25', starts: 5, hooksAt: '10' }),
})
/** The day's own defaults (--day): the probes' counters, ten tabs, no profile, A/B, ablation, focus, fill or start. */
const DAY = Object.freeze({
  defaults: Object.freeze({ n: '10', settle: 300, window: 60, modeSettle: 60, profileAt: 'none', abAt: 'none', ablate: 'none', load: 'status=2,chunks=30,hooks=2', focusAt: 'none', fillAt: 'none', starts: 0, hooksAt: 'none' }),
  minutes: 120,
  readAt: '5,30',
  restMinutes: 10,
})
/** The hooks off/on pairs (--hooks-at, OPT40 PR 8): the hook events a second each tab sends in a hooks on window (every other probe
 *  window sends none), and the four windows of a run: a pair of off and on, then a pair with the order turned round. A window is the
 *  probes' own (--hooks-window gives another), and a switch of mode settles for HOOKS_MODE_SETTLE seconds (the CLI reads its mode every
 *  2 s): the run has to fit the 40 minutes a probes run is given in the CI leg (ci-measure.cjs), about ten of them to spare. */
const HOOKS_RATE = 0.54
const HOOKS_MODE_SETTLE = 20
const HOOKS_ORDER = Object.freeze([['off', 'busy-nohooks'], ['on', 'busy'], ['on-2', 'busy'], ['off-2', 'busy-nohooks']])
/** A focus window settles this long after the focus changes; then 5 s of frame tracing. */
const FOCUS_SETTLE = 30
const FRAMES_SEC = 5
/** What draws the window (--drawing): the probes' load and counters, busy tabs only, nothing else of the probes' plan (hooksAt: none, the
 *  key a lane with hooks off/on pairs reads from every defaults object: a drawing run has no pairs). */
const DRAWING = Object.freeze({
  defaults: Object.freeze({ n: '1,10', settle: 60, window: 60, modeSettle: 60, profileAt: 'none', abAt: 'none', ablate: 'none', load: 'status=2,chunks=30,profile-mb=2.5,profile-every=10', focusAt: 'none', fillAt: 'none', starts: 0, hooksAt: 'none' }),
  switches: 'all',
  traceSec: 10,
})
/** A switch settles this long once it is on (or off again); each reading then ends with this long a trace for
 *  its frames; and the causes' trace, heavy itself, is this long. */
const DRAW_SETTLE = 10
const DRAW_COUNT_SEC = 4
/** The probes' busy windows count the same frames for longer: the guard holds a build to a tenth of a figure that comes and goes. */
const DRAW_PROBES_COUNT_SEC = 20
const DRAW_CAUSES_SEC = 3
/** A cold start: the process-start watcher listens this long (the app's first 20 s, the launcher's
 *  own start before it, and a margin), and the app is stopped after it. */
const START_WINDOW_SEC = 20
const START_WATCH_SEC = 35
/** How long the process-start watcher gets to write its header (PowerShell starting and the CIM
 *  registration): 29 s on a loaded runner in the first dispatch, against the 30 it had. */
const ARM_WAIT_SEC = 150

/** The restore reading (--restore-at): about how long it takes, the app's own wait to begin the sessions by itself after Resume before the
 *  harness opens each tab as a fast clicker would, the wait for every session back, the time after to the level, and the click step. */
const RESTORE_SECONDS = 420
const RESTORE_START_WAIT_SEC = 8
const RESTORE_END_WAIT_SEC = 180
const RESTORE_AFTER_SEC = 75
const RESTORE_STEP_MS = 300

/** The options, every one checked before anything starts (a typo must not
 *  fail the grid an hour in). Throws with what is wrong. */
function parseOptions(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!OPTIONS.includes(a) && !DRAW_OPTIONS.includes(a)) throw new Error(`unknown option ${a}`)
    if (!FLAGS.includes(a) && !DRAW_FLAGS.includes(a)) { if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${a} needs a value`); i++ }
  }
  const opt = (name, d) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : d }
  const num = (name, d, { min = 0, int = false } = {}) => {
    const raw = opt(name, d)
    const v = Number(raw)
    if (!Number.isFinite(v) || v < min || (int && !Number.isInteger(v))) throw new Error(`${name} must be ${int ? 'a whole number' : 'a number'} of at least ${min}, not ${raw}`)
    return v
  }
  const list = (name, d) => String(opt(name, d)).split(',').map((s) => s.trim()).filter(Boolean)
  const counts = (name, d) => list(name, d).filter((s) => s !== 'none').map((s) => {
    const v = Number(s)
    if (!Number.isInteger(v) || v < 1 || v > MAX_SESSIONS) throw new Error(`${name}: ${s} is not a whole number from 1 to ${MAX_SESSIONS}`)
    return v
  })
  const day = argv.includes('--day')
  for (const name of ['--day-minutes', '--day-read-at', '--day-rest']) if (!day && argv.includes(name)) throw new Error(`${name} needs --day`)
  const drawing = argv.includes('--drawing')
  if (day && drawing) throw new Error('--day and --drawing are two runs: give one')
  for (const name of ['--draw-switches', '--draw-trace']) if (!drawing && argv.includes(name)) throw new Error(`${name} needs --drawing`)
  const terminals = argv.includes('--terminals')
  if (terminals && (day || drawing || argv.includes('--probes'))) throw new Error('--terminals is a run of its own: give it without --probes, --day or --drawing')
  const probes = argv.includes('--probes') || day || drawing
  const D = terminals ? TERM.DEFAULTS : day ? DAY.defaults : drawing ? DRAWING.defaults : probes ? DEFAULTS.probes : DEFAULTS.b1
  const ablate = list('--ablate', D.ablate).filter((s) => s !== 'none')
  for (const s of ablate) if (!OFF_SETTING[s]) throw new Error(`--ablate: ${s} is not one of none, ${Object.keys(OFF_SETTING).join(', ')}`)
  const n = opt('--n', D.n)
  const at = (name, d) => counts(name, d === '=n' ? n : d)
  const loadRaw = String(opt('--load', D.load)).trim()
  let load = null
  if (loadRaw !== 'off') {
    // Checked as gen-sessions.cjs takes it (the staging root it passes is only needed there).
    parseLoadSpec(loadRaw, 'root')
    load = loadRaw
  }
  const appExe = opt('--app-exe', null)
  if (appExe !== null && !(path.win32.isAbsolute(appExe) && /\.exe$/i.test(appExe))) throw new Error(`--app-exe is the full path of the app's .exe, not ${appExe}`)
  const label = opt('--label', null)
  if (label !== null && !/^[A-Za-z0-9][\w.+-]{0,39}$/.test(label)) throw new Error(`--label is a short name (letters, digits, . _ + -), not ${label}`)
  const o = {
    prepare: argv.includes('--prepare'),
    dryRun: argv.includes('--dry-run'),
    probes,
    appVersion: opt('--app-version', null),
    appExe,
    label,
    ns: counts('--n', n),
    settle: num('--settle', D.settle),
    window: num('--window', D.window, { min: 1 }),
    modeSettle: num('--mode-settle', D.modeSettle),
    interval: num('--interval', 5, { min: 1, int: true }),
    profile: num('--profile', 60),
    profileAt: at('--profile-at', D.profileAt),
    ab: num('--ab', 60),
    abAt: at('--ab-at', D.abAt),
    abGap: num('--ab-gap', 15),
    ablate,
    hooksAt: at('--hooks-at', D.hooksAt),
    hooksRate: num('--hooks-rate', HOOKS_RATE, { min: 0.1 }),
    hooksWindow: num('--hooks-window', num('--window', D.window, { min: 1 }), { min: 1 }),
    ablateN: counts('--ablate-n', '25')[0],
    ablateSettle: num('--ablate-settle', 300),
    sidecarMs: num('--sidecar-ms', 5000, { min: 200 }),
    load,
    focusAt: at('--focus-at', D.focusAt),
    fillAt: at('--fill-at', D.fillAt),
    starts: num('--starts', D.starts, { int: true }),
    restoreAt: at('--restore-at', D.restoreAt || 'none'),
    out: opt('--out', null),
    day,
    drawing,
    terminals,
  }
  if (drawing) {
    o.drawTrace = num('--draw-trace', DRAWING.traceSec)
    const ids = list('--draw-switches', DRAWING.switches)
    o.drawSwitches = ids.length === 1 && ids[0] === 'all' ? DRAW.SWITCHES.map((s) => s.id) : ids.filter((s) => s !== 'none')
    for (const id of o.drawSwitches) DRAW.switchOf(id)
  }
  if (day) {
    o.dayMinutes = num('--day-minutes', DAY.minutes, { min: 1 })
    o.dayRestMinutes = num('--day-rest', DAY.restMinutes)
    o.dayReadAt = dayReadAt(list('--day-read-at', DAY.readAt), o.dayMinutes, o.window)
    if (o.ns.length !== 1) throw new Error('--day takes one --n count')
  }
  if (!o.ns.length) throw new Error('--n names no session count')
  for (const [name, list] of [['--focus-at', o.focusAt], ['--fill-at', o.fillAt]]) for (const v of list) if (!o.ns.includes(v)) throw new Error(`${name}: ${v} is not one of the --n counts (${o.ns.join(', ')})`)
  if (o.window < 2 * o.interval) throw new Error(`--window (${o.window} s) must hold at least two --interval (${o.interval} s) samples`)
  if (o.hooksAt.length && o.hooksRate > 20) throw new Error(`--hooks-rate is at most 20 hook events a second, not ${o.hooksRate}`)
  if (o.hooksAt.length && o.hooksWindow < 2 * o.interval) throw new Error(`--hooks-window (${o.hooksWindow} s) must hold at least two --interval (${o.interval} s) samples`)
  if (o.ablate.length && !o.ablateN) throw new Error('--ablate-n names no session count')
  return o
}

/**
 * The minutes the day's early readings start at, checked: numbers that go up, each a window that ends
 * before the next starts, and all of them done before the last reading (the window that ends the day).
 */
function dayReadAt(items, dayMinutes, windowSec) {
  const at = items.map((s) => {
    const v = Number(s)
    if (!Number.isFinite(v) || v < 0) throw new Error(`--day-read-at: ${s} is not a number of minutes`)
    return v
  })
  const lastStart = dayMinutes * 60 - windowSec
  let end = 0
  at.forEach((v, i) => {
    if (i > 0 && v <= at[i - 1]) throw new Error('--day-read-at must go up: ' + items.join(','))
    if (v * 60 >= dayMinutes * 60) throw new Error(`--day-read-at: ${items[i]} is not before --day-minutes (${dayMinutes})`)
    if (v * 60 < end || v * 60 + windowSec > lastStart) throw new Error(`--day-read-at: ${items[i]} is too near the end (or the reading before it): a reading takes ${windowSec} s and the last one starts ${lastStart} s into the day`)
    end = v * 60 + windowSec
  })
  return at
}

/** A reading's tag: `day-5m`, `day-2h` (whole hours are hours). */
const dayTag = (minutes) => `day-${minutes % 60 === 0 ? minutes / 60 + 'h' : minutes + 'm'}`

/**
 * The day: one run of N tabs working, read at each of dayReadAt minutes and at the end, then resting.
 * Each working reading is a `window` long and starts `at` seconds from when the first settle began (the
 * last one ends the day), with the heap read after a forced collection; `settle` is the wait before
 * it, from the end of the one before. The rest reading follows its own settle.
 */
function planDay(o) {
  const phases = []
  let ended = 0
  for (const m of [...o.dayReadAt, null]) {
    const at = m === null ? o.dayMinutes * 60 - o.window : m * 60
    const minutes = m === null ? o.dayMinutes : m
    phases.push({ tag: dayTag(minutes), mode: 'busy', at, settle: at - ended, window: o.window, profile: 0, ab: 0, heap: true })
    ended = at + o.window
  }
  phases.push({ tag: 'day-rest', mode: 'idle', settle: Math.round(o.dayRestMinutes * 60), window: o.window, profile: 0, ab: 0, heap: true })
  return { id: 'day', kind: 'day', n: o.ns[0], off: 'none', phases }
}

/**
 * What draws the window at N busy tabs: as it is (with the long trace), then each switch between two
 * readings of it as it is, so a switch is judged by the readings on either side of it.
 */
function planDrawing(o, n) {
  const phase = (tag, sw, trace) => ({ tag: `n${n}-${tag}`, mode: 'busy', settle: trace ? o.settle : DRAW_SETTLE, window: o.window, profile: 0, ab: 0, draw: { switch: sw, trace: trace ? o.drawTrace : 0, count: DRAW_COUNT_SEC } })
  const phases = [phase('as-is-1', null, true)]
  o.drawSwitches.forEach((id, i) => phases.push(phase(id, id, false), phase(`as-is-${i + 2}`, null, false)))
  return { id: `draw-n${n}`, kind: 'drawing', n, off: 'none', phases }
}

/** The runs, each one app start: its N, what kind of run, the service
 *  switched off, and its windows. The ablations are all on, each service off
 *  in turn, then all on again. */
function planMatrix(o) {
  if (o.day) return [planDay(o)]
  if (o.terminals) return o.ns.map((n) => TERM.planRun(o, n))
  if (o.drawing) return o.ns.map((n) => planDrawing(o, n))
  const runs = o.ns.map((n) => {
    // The probes' busy windows end with the drawing part's short trace: the frames a second are one of the counts a build is held to (report.cjs DRAW_ROWS).
    const phases = ['idle', 'busy'].map((mode, i) => ({ tag: `n${n}-${mode}`, mode, settle: i === 0 ? o.settle : o.modeSettle, window: o.window, profile: o.profileAt.includes(n) ? o.profile : 0, ab: o.abAt.includes(n) ? o.ab : 0, ...(o.probes && mode === 'busy' ? { draw: { switch: null, trace: 0, count: DRAW_PROBES_COUNT_SEC } } : {}) }))
    // The focus windows: the same busy load with the page focused, then unfocused, each with frames.
    if ((o.focusAt || []).includes(n)) for (const focus of ['focused', 'unfocused']) phases.push({ tag: `n${n}-busy-${focus}`, mode: 'busy', focus, settle: FOCUS_SETTLE, window: o.window, profile: 0, ab: 0, frames: FRAMES_SEC })
    // The fill window starts as the CLIs do: the lines are printed once, when fill begins.
    if ((o.fillAt || []).includes(n)) phases.push({ tag: `n${n}-fill`, mode: 'fill', settle: 0, window: o.window, profile: 0, ab: 0 })
    return { id: `n${n}`, kind: 'grid', n, off: 'none', phases }
  })
  // The hooks off/on pairs: ten working tabs, hook events a second each in the on windows only, the same run for every build.
  for (const n of o.hooksAt) {
    runs.push({ id: `hooks-n${n}`, kind: 'hooks', n, off: 'none', hooks: o.hooksRate, phases: HOOKS_ORDER.map(([name, mode], i) => ({ tag: `n${n}-hooks-${name}`, mode, settle: i === 0 ? o.settle : Math.min(o.modeSettle, HOOKS_MODE_SETTLE), window: o.hooksWindow, profile: 0, ab: 0, machineCpu: true })) })
  }
  if (o.ablate.length) {
    const offs = ['none', ...o.ablate, 'none']
    offs.forEach((off, i) => {
      const again = off === 'none' && i > 0 ? '-again' : ''
      runs.push({ id: `n${o.ablateN}-off-${off}${again}`, kind: 'ablation', n: o.ablateN, off, phases: [{ tag: `n${o.ablateN}-busy-off-${off}${again}`, mode: 'busy', settle: o.ablateSettle, window: o.window, profile: 0, ab: 0 }] })
    })
  }
  if (o.starts > 0) {
    const n = o.ns[Math.floor((o.ns.length - 1) / 2)]
    runs.push({ id: 'starts', kind: 'starts', n, off: 'none', starts: o.starts, phases: [] })
  }
  // The restore reading (WAIT42 PR 7): last, so a run of it that fails costs the others nothing.
  for (const n of o.restoreAt || []) runs.push({ id: `restore-n${n}`, kind: 'restore', n, off: 'none', phases: [] })
  return runs
}

/** Whether a mode is busy: busy-nohooks is busy with its hook events held (the hooks off of a hooks run). */
const isBusy = (mode) => mode === 'busy' || mode === 'busy-nohooks'

/** The load knobs a run's CLIs start with: the run's own (--load, off unless --load or --probes), and for a hooks run the hook
 *  events a second each tab sends in its hooks on windows (every other run sends none). */
const loadOf = (run, o) => (run.kind === 'hooks' ? [o.load, `hooks=${run.hooks}`].filter(Boolean).join(',') : o.load || 'off')

/** Roughly how long one phase takes from its settle on, the sampler's last interval excluded. */
const phaseSeconds = (p, o) => p.settle + p.window + (p.profile ? p.profile + 10 : 0) + (p.ab ? o.abGap + 3 * p.ab + 10 : 0) + (p.frames ? p.frames + 10 : 0) + (p.draw ? p.draw.count + 8 + (p.draw.trace ? p.draw.trace + DRAW_CAUSES_SEC + 30 : 0) : 0)

/** Roughly how long the plan takes, in seconds (starts and stops at about a
 *  minute each, opening the sessions at about a minute more). */
function planSeconds(runs, o) {
  let s = o.prepare ? 120 : 0
  for (const r of runs) {
    // A cold start: the watcher's span, then the stop and the wait for a clean machine.
    if (r.kind === 'starts') { s += r.starts * (START_WATCH_SEC + 60); continue }
    if (r.kind === 'restore') { s += RESTORE_SECONDS; continue }
    s += 120
    for (const p of r.phases) s += phaseSeconds(p, o) + o.interval
  }
  return s
}

/** The PowerShell that stops each of `rows` ({ pid, created }) while it is still the same process
 *  (pid and start time), printing "<pid> stopped" or "<pid> gone or reused" for each. Each process is
 *  one 'pid:start' string: PowerShell flattens a list holding one nested pair into two numbers. */
function stopScript(rows) {
  const list = rows.map((r) => `'${Number(r.pid)}:${Number(r.created)}'`).join(',')
  return `foreach ($w in @(${list})) { $id, $at = $w -split ':'; $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"; if ($p -and $p.CreationDate -and [DateTimeOffset]::new($p.CreationDate.ToUniversalTime()).ToUnixTimeMilliseconds() -eq [long]$at) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue; "$id stopped" } else { "$id gone or reused" } }`
}

/** How long a run's transcript writer may need to run from the phase it starts in. */
function writerSeconds(run, from, o) {
  let s = 0
  for (const p of run.phases.slice(from)) s += phaseSeconds(p, o)
  return s
}

/**
 * One phase of a run, in its order: the focus change, the settle, the measured window, the frame
 * trace, the window saved, then what follows it (the refocus, the profiles, the A/B). For the
 * focused window the page's focus emulation is held (cdp-sample.cjs holdFocus, a session of its
 * own) from before the focus change until after the frame trace, so the settle, the window and the
 * frames all run with the page focused; it is let go before the window is saved, and the window
 * record keeps the page's focus when the hold began and just before it ended (`focusHold`). A
 * session-0 window never has the input focus, so without the hold the page reads unfocused.
 * ops (async; doRun's real steps, the unit suite's stand-ins): holdFocus() -> { page, error?,
 * release() }, setFocus(want), settle(phase), window(phase) -> the window record, frames(phase),
 * draw(phase) (a drawing phase, and the probes' busy ones), heap(phase) (only for a phase that asks, the day's), save(w),
 * after(phase). Returns the window record.
 */
async function runPhase(phase, ops) {
  const hold = phase.focus === 'focused' ? await ops.holdFocus() : null
  let w = null
  try {
    if (phase.focus) await ops.setFocus(phase.focus)
    await ops.settle(phase)
    w = await ops.window(phase)
    if (phase.frames) w.frames = await ops.frames(phase)
    // What drew the window in this reading, while its switch is still on.
    if (phase.draw) w.draw = await ops.draw(phase)
    // The heaps after a forced collection (the day's readings): a failure is kept as the failure, never as a number.
    if (phase.heap) w.heap = await ops.heap(phase).catch((e) => ({ error: e.message }))
  } finally {
    if (hold) {
      const atRelease = await hold.release()
      if (w) w.focusHold = { error: hold.error || null, atHold: hold.page || null, atRelease: atRelease || null }
    }
  }
  await ops.save(w)
  await ops.after(phase)
  return w
}

/**
 * One cold start's timed part, in its order: launch() starts the app through launch.js and returns
 * its exit; shown() polls main until a window shows (main-inspector.cjs waitShown); check() reads
 * launch.js's record of this start and checks that the recorded app holds both ports
 * (lib/guard.cjs checkStagedApp), and throws when it does not. ops: doStarts' real steps, the unit
 * suite's stand-ins. `one` (the start's record) gets shown and launchExit; returns what check()
 * returns.
 *
 * The one attach the harness checks after it is made, not before: shown() attaches to main's
 * inspector as soon as it answers. Checking first asks Windows twice (the recorded process, then
 * the port's owner), seconds that a warm start does not take to show its window, with two
 * PowerShell processes on the VM's CPUs inside the start being timed. Accepted because both ports
 * were seen free before this start (the run's own check, then waitClean after every stop),
 * launch.js has just started the app, and each poll only reads main's uptime and whether a window
 * is visible; check() follows at once and fails the start otherwise (README.md, "What the probes
 * do not tell").
 */
async function coldStart(one, ops) {
  const exit = ops.launch()
  one.shown = await ops.shown()
  one.launchExit = await exit
  return ops.check()
}

module.exports = { RESTORE_SECONDS, RESTORE_START_WAIT_SEC, RESTORE_END_WAIT_SEC, RESTORE_AFTER_SEC, RESTORE_STEP_MS, isBusy, loadOf, newRunRec, HOOKS_ORDER, HOOKS_RATE, HOOKS_MODE_SETTLE, parseOptions, planMatrix, planSeconds, writerSeconds, stopScript, runPhase, coldStart, strayHelper, heldRows, DEFAULTS, FOCUS_SETTLE, FRAMES_SEC, START_WINDOW_SEC, START_WATCH_SEC, ARM_WAIT_SEC }

const S = require(path.join(STAGE_DIR, 'stage-root.js'))
const C = require('./lib/classify-process.cjs')
const G = require('./lib/guard.cjs')
const cdp = require('./cdp-sample.cjs')
const mainInspector = require('./main-inspector.cjs')
const P = require('./lib/probes.cjs')
const FRZ = require('./lib/freezes.cjs')
const AL = require('./lib/applog.cjs')
const HP = require('./lib/hook-pairs.cjs')
const { traceEvents } = require('./lib/trace-events.cjs')
const DRAW = require('./lib/drawing.cjs')
const A = require('./lib/aggregate.cjs')
const R = require('./lib/restore.cjs')

let opts = null
/** The staging root (set once the stage is resolved): where the stand-in CLIs write their hook records. */
let stageRoot = null
const PORT = Number(process.env.CCC_PERF_PORT) || 9333
// launch.js starts main with its default inspector port; it takes no option for it.
const INSPECT = 9229
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

let OUT = null
let record = null
/** The run's tally of app.log (lib/applog.cjs): made once the sessions run (what the log held before is
 *  not the run's), read at both ends of every window and every minute of the day. */
let logTally = null
const log = (m) => {
  const line = `${new Date().toISOString()} ${m}`
  console.log(line)
  if (OUT) fs.appendFileSync(path.join(OUT, 'run.log'), line + '\n')
}
const save = () => fs.writeFileSync(path.join(OUT, 'run.json'), JSON.stringify(record, null, 1))
const writeJson = (name, v) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(v))

/** A node script of the staging or the harness, run to its end; its output goes to the log. */
function node(script, args, timeoutMs = 180000) {
  log(`> node ${path.basename(script)} ${args.join(' ')}`)
  let out
  try {
    out = execFileSync(process.execPath, [script, ...args], { env: process.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs, windowsHide: true })
  } catch (e) {
    log(`  failed (exit ${e.status}): ${String(e.stderr || e.stdout || e.message).trim().split(/\r?\n/).slice(-6).join(' / ')}`)
    throw new Error(`${path.basename(script)} ${args[0] || ''} failed`)
  }
  for (const l of String(out).trim().split(/\r?\n/)) if (l.trim()) log('  ' + l)
  return out
}
const seed = (args) => node(path.join(STAGE_DIR, 'seed.js'), args, 300000)
const launch = (args) => node(path.join(STAGE_DIR, 'launch.js'), args, 180000)
const gen = (args) => node(path.join(HERE, 'gen-sessions.cjs'), args)

/** The checkout's commit, and whether tracked files differ from it, for the record. */
function checkout() {
  const git = (args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).trim()
  try { return { commit: git(['rev-parse', 'HEAD']), changed: git(['status', '--porcelain', '--untracked-files=no']).length > 0 } } catch { return { commit: null, changed: null } }
}

/** App processes of any build (the installed app, or a development Electron). */
function appProcesses() {
  const out = execFileSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
  return out.split(/\r?\n/).filter((l) => /^"(AI Code Conductor|electron)\.exe"/i.test(l)).length
}

/** Every process now: pid, parent, name, start time (ms) and command line. */
function processSnapshot() {
  const ps = 'Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = $_.Name; created = $(if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate.ToUniversalTime()).ToUnixTimeMilliseconds() } else { 0 }); cmd = "$($_.CommandLine)" } } | ConvertTo-Json -Compress'
  try {
    const t = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024 }).trim()
    return t ? [].concat(JSON.parse(t)) : []
  } catch (e) {
    log('  could not list processes: ' + e.message)
    return null
  }
}

/** The app's process tree now, from launch.js's record: main (when it is still the recorded process)
 *  and everything started under it, each with its start time. */
function appTree(rec) {
  const all = processSnapshot() || []
  const main = all.find((r) => r.pid === rec.pid)
  if (!main || main.created < Date.parse(rec.startedAt) - 2000) return []
  const pids = C.processTree(all, rec.pid)
  return all.filter((r) => pids.has(r.pid))
}

/** Processes started since `sinceMs` whose command line names the staging root (the app, its
 *  terminals' shells and CLIs, the vision browser on the staging profile), with their start times. */
function stagedProcesses(stage, sinceMs, all) {
  const root = stage.ROOT.toLowerCase()
  return (all || []).filter((r) => r.created >= sinceMs && /^(AI Code Conductor|aicc-helper|node|cmd|powershell|pwsh|conhost|OpenConsole|chrome)\.exe$/i.test(r.name) && String(r.cmd).toLowerCase().includes(root) && !/scripts[\\/]perf[\\/]/i.test(r.cmd))
}

/** The fake Claude CLIs running now for this run: one per live session (started with --resume; the
 *  app's short --version and auth probes of the same file are not sessions). */
const liveSessions = (stage, sinceMs) => stagedProcesses(stage, sinceMs, processSnapshot()).filter((r) => C.classifyProcess(r) === 'fake-claude').length

/** The holders of this run and all under them, in process rows: a holder is started detached, so main's tree does not hold it. */
function heldRows(all, stage, sinceMs) {
  const pids = new Set(stagedProcesses(stage, sinceMs, all).filter((r) => C.classifyProcess(r) === 'helper-hold').flatMap((h) => [...C.processTree(all, h.pid)]))
  return all.filter((r) => pids.has(r.pid))
}
function heldTrees(stage, sinceMs) { return heldRows(processSnapshot() || [], stage, sinceMs) }

/** The session helper outlives the app: one still running before a run would be counted as this build's. Why not to start, or null. */
function strayHelper(rows) {
  const stray = rows.filter((r) => /^aicc-helper\.exe$/i.test(r.name))
  return stray.length ? `a session helper is still running from before this run (pid ${stray.map((r) => r.pid).join(', ')})` : null
}
function noStrayHelper() {
  const all = processSnapshot()
  const why = all ? strayHelper(all) : 'could not list the processes'
  if (why) throw new Error(why)
}

/** Stop each process in `rows`, only while it is still the same process (pid and start time). */
function stopLeftovers(rows) {
  if (!rows.length) return []
  const ps = stopScript(rows)
  let out = ''
  try { out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 120000 }) } catch (e) { out = rows.map((r) => `${r.pid} failed: ${e.message}`).join('\n') }
  const said = new Map(out.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf(' '); return [Number(l.slice(0, i)), l.slice(i + 1)] }))
  return rows.map((r) => ({ pid: r.pid, name: r.name, outcome: said.get(Number(r.pid)) || 'not reported' }))
}

const portsFree = () => [PORT, INSPECT].every((p) => S.portOwnerPid(p) === null)
const portState = () => [PORT, INSPECT].map((p) => { const o = S.portOwnerPid(p); return o === null ? null : `port ${p} ${o === undefined ? 'could not be checked' : 'held by pid ' + o}` }).filter(Boolean)

/** After a stop: end what is left of the app's tree (`tree`, recorded before the stop) and of the run
 *  (its command line names the staging root), then no app process and both debug ports free. Throws
 *  when not. What was ended goes into runRec.leftovers. */
async function waitClean(stage, sinceMs, runRec, tree = []) {
  for (let i = 0; i < 60; i++) {
    if (appProcesses() === 0 && portsFree()) break
    await sleep(1000)
  }
  const now = processSnapshot() || []
  const alive = new Set(now.map((r) => `${r.pid}@${r.created}`))
  const left = new Map()
  for (const r of tree) if (alive.has(`${r.pid}@${r.created}`)) left.set(`${r.pid}@${r.created}`, r)
  for (const r of stagedProcesses(stage, sinceMs, now)) left.set(`${r.pid}@${r.created}`, r)
  const ended = stopLeftovers([...left.values()])
  for (const e of ended) log(`  leftover ${e.pid} ${e.name}: ${e.outcome}`)
  if (runRec) { runRec.leftovers = (runRec.leftovers || []).concat(ended); save() }
  let clean = false
  for (let i = 0; i < 15 && !clean; i++) {
    clean = appProcesses() === 0 && portsFree()
    if (!clean) await sleep(1000)
  }
  if (!clean) {
    const apps = appProcesses()
    throw new Error(`not clean after the stop: ${apps} app processes; ${portState().join(', ') || 'ports free'}`)
  }
  log('  clean: no app process, ports free')
}

/** A child process whose output goes to the log. `done` resolves with its exit code (-1 when it could
 *  not start); killAfterMs stops it when it runs that long. */
function startChild(cmd, args, name, { stdin = 'ignore', killAfterMs = 0 } = {}) {
  const child = spawn(cmd, args, { env: process.env, stdio: [stdin, 'pipe', 'pipe'], windowsHide: true })
  const tail = (d) => { for (const l of String(d).trim().split(/\r?\n/)) if (l.trim()) log(`  [${name}] ${l}`) }
  child.stdout.on('data', tail)
  child.stderr.on('data', tail)
  let timer = null
  child.done = new Promise((resolve) => {
    child.on('error', (e) => { clearTimeout(timer); log(`  [${name}] could not start: ${e.message}`); resolve(-1) })
    child.on('exit', (code) => { clearTimeout(timer); resolve(code) })
  })
  if (killAfterMs > 0) timer = setTimeout(() => { log(`  [${name}] still running after ${Math.round(killAfterMs / 1000)} s: stopped`); child.kill() }, killAfterMs)
  return child
}

/** The process sampler for `seconds`; stopped if it is still running a minute after that. */
function sampler(tag, seconds, interval = opts.interval) {
  const file = path.join(OUT, `samples-${tag}.jsonl`)
  const child = startChild('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'sample-processes.ps1'), '-Out', file, '-IntervalSec', String(interval), '-DurationSec', String(Math.ceil(seconds)), '-Tag', tag], 'sampler', { killAfterMs: (seconds + 60) * 1000 })
  return { child, file: path.basename(file) }
}

const snap = () => mainInspector.snapshot(INSPECT).catch((e) => ({ error: e.message }))

/** The frames the app window's renderer drew in FRAMES_SEC of the browser's tracing (main writes
 *  the trace into the results folder; only the counts are kept), with the page's focus and motion
 *  mark as the trace starts and as it ends. The trace is JSON from Electron 44 and earlier and
 *  Perfetto protobuf from Electron 45 (lib/trace-events.cjs reads both). */
async function framesOf(tag, seconds) {
  const file = path.join(OUT, `trace-${tag}.trace`)
  const page = () => cdp.focusState(PORT).catch((e) => ({ error: e.message }))
  const out = { pageAtStart: await page() }
  try {
    const r = await mainInspector.frames(seconds * 1000, file, INSPECT)
    out.pageAtEnd = await page()
    const trace = traceEvents(fs.readFileSync(file))
    Object.assign(out, { ms: r.ms, pid: r.pid, ...P.countFrames(trace, r.pid) })
  } catch (e) {
    out.error = e.message
  } finally {
    try { fs.unlinkSync(file) } catch { /* not written */ }
  }
  log('  frames: ' + JSON.stringify(out))
  return out
}

/** One measured window's readings (nothing written: saveWindow writes them). */
/** The whole machine's busy time over `seconds` (machine-cpu.ps1), or { error }. */
async function machineCpu(seconds, tag) {
  const file = path.join(OUT, `machine-cpu-${tag}.json`)
  try {
    const child = startChild('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'machine-cpu.ps1'), '-Seconds', String(seconds), '-Out', file], `machine-cpu ${tag}`, { killAfterMs: (seconds + 90) * 1000 })
    record.harnessPids.push(child.pid)
    const exit = await child.done
    if (exit !== 0) return { error: `machine-cpu.ps1 exited ${exit}` }
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) { return { error: e.message } }
}

/** The sum of the stand-in CLIs' hook records now (their files in the staging root's hook-record folder). */
function hookSum() {
  const dir = path.join(stageRoot, 'hook-record')
  const records = []
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue
      try { records.push(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))) } catch { /* caught half way: counted at the next reading */ }
    }
  } catch { /* no record yet */ }
  return HP.sumRecords(records)
}

/** The seconds the CLIs' record files lag the events (they are written every 5 s), waited at both ends of a hooks window. */
const HOOK_RECORD_LAG_MS = 6000

async function windowReadings(run, phase, runRec) {
  const tag = phase.tag
  log(`window ${tag}: ${phase.window} s`)
  const logStart = logTally ? logTally.snapshot() : null
  const mainStart = await snap()
  const s = sampler(tag, phase.window)
  const from = Date.now()
  // A hooks run's window also reads the whole machine's busy time (a few seconds shorter than the window: the reader starts and ends
  // inside it) and the events the stand-ins sent, between two readings of their records one lag after each end of the window.
  const cpu = phase.machineCpu ? machineCpu(Math.max(1, phase.window - 8), tag) : null
  const firstSum = phase.machineCpu ? sleep(HOOK_RECORD_LAG_MS).then(() => ({ t: Date.now(), sum: hookSum() })) : null
  const [renderer, samplerExit] = await Promise.all([cdp.measureWindow(phase.window, PORT).catch((e) => ({ error: e.message })), s.child.done])
  const mainEnd = await snap()
  const w = { tag, run: run.id, kind: run.kind, n: run.n, mode: phase.mode, focus: phase.focus || null, off: run.off, appStartedAt: runRec.appStartedAt, from, to: Date.now(), samples: s.file, samplerExit, renderer, mainStart, mainEnd }
  if (logTally) w.log = { start: logStart, end: logTally.snapshot() }
  if (phase.machineCpu) {
    const last = await sleep(HOOK_RECORD_LAG_MS).then(() => ({ t: Date.now(), sum: hookSum() }))
    const first = await firstSum
    w.machineCpu = await cpu
    w.hookRecord = { start: first.sum, end: last.sum, spanMs: last.t - first.t }
    if (w.machineCpu.error) log('  machine reading failed: ' + w.machineCpu.error)
  }
  return w
}

/** The heaps after a forced collection, the app window's and main's (the day's readings); each is its
 *  own failure when it could not be read. */
async function heapReadings() {
  return {
    renderer: await cdp.pageHeapAfterGc(PORT).catch((e) => ({ error: e.message })),
    main: await mainInspector.heap(INSPECT).catch((e) => ({ error: e.message })),
  }
}

/** A drawing reading's traces: a short one for its frames and, for the first reading of a run, the long one, one
 *  that names what asked for each layout, and the layers. Each is its own failure when it could not be read. */
async function drawReadings(phase) {
  const s = await snap()
  const pid = s && !s.error ? (s.webContents.find((w) => /renderer[\\/]index\.html/.test(w.url)) || {}).pid : null
  if (!pid) return { error: `the window's process was not found${s && s.error ? ': ' + s.error : ''}` }
  const trace = (sec, kind) => cdp.traceWindow(sec, pid, kind, PORT).catch((e) => ({ error: e.message }))
  const out = { switch: phase.draw.switch, counts: await trace(phase.draw.count, 'counts') }
  if (phase.draw.trace) {
    out.trace = await trace(phase.draw.trace, 'full')
    out.causes = await trace(DRAW_CAUSES_SEC, 'causes')
    out.layers = await cdp.layersOf(PORT).catch((e) => ({ error: e.message }))
  }
  log(`  drawing: ${JSON.stringify({ switch: out.switch, frames: out.counts.kinds ? out.counts.kinds.frames : out.counts.error })}`)
  return out
}

/** The process-start watcher for `seconds` (watch-starts.ps1), armed before this returns; null when it
 *  did not arm (the run goes on without the starts' count, and says so). */
async function watchStarts(file, seconds, runRec) {
  const watcher = startChild('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'watch-starts.ps1'), '-Out', file, '-DurationSec', String(Math.ceil(seconds))], 'starts', { killAfterMs: (seconds + 60) * 1000 })
  record.harnessPids.push(watcher.pid)
  for (let k = 0; k < ARM_WAIT_SEC * 2; k++) {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('"kind":"header"')) return watcher
    await sleep(500)
  }
  runRec.startsError = 'the process-start watcher did not start listening'
  log('  ' + runRec.startsError)
  watcher.kill()
  return null
}

/** Write a window's record, and list it in the run's when its sampler did not fail. */
function saveWindow(w, runRec) {
  writeJson(`window-${w.tag}.json`, w)
  // A window whose sampler failed has no process figures: it is kept on disk but not reported.
  if (w.samplerExit !== 0) throw new Error(`window ${w.tag}: the process sampler exited ${w.samplerExit}`)
  runRec.windows.push({ tag: w.tag, mode: w.mode, file: `window-${w.tag}.json` })
  if (w.renderer.error) log(`  renderer window failed: ${w.renderer.error}`)
  if (w.focusHold) log('  focus hold: ' + JSON.stringify(w.focusHold))
  save()
}

async function profiles(phase, runRec) {
  log(`profiles ${phase.tag}: ${phase.profile} s`)
  if (!fs.existsSync(path.join(OUT, 'main-sources.json'))) {
    try { const src = await mainInspector.sources(INSPECT); writeJson('main-sources.json', src.files); record.mainDir = src.dir; save() } catch (e) { log('  main sources not read: ' + e.message) }
  }
  // main's process figures around the profile: what the whole main process used while its JS thread was profiled.
  const mainStart = await snap()
  const from = Date.now()
  const [r, m] = await Promise.all([
    cdp.profile(phase.profile, PORT).catch((e) => ({ error: e.message })),
    mainInspector.profile(phase.profile, INSPECT).catch((e) => ({ error: e.message })),
  ])
  const to = Date.now()
  const mainEnd = await snap()
  if (!r.error) writeJson(`renderer-${phase.tag}.cpuprofile`, r); else log('  renderer profile failed: ' + r.error)
  if (!m.error) writeJson(`main-${phase.tag}.cpuprofile`, m); else log('  main profile failed: ' + m.error)
  writeJson(`profile-${phase.tag}.json`, { tag: phase.tag, from, to, mainStart, mainEnd })
  runRec.profiles.push({ tag: phase.tag, renderer: r.error ? null : `renderer-${phase.tag}.cpuprofile`, main: m.error ? null : `main-${phase.tag}.cpuprofile`, marks: `profile-${phase.tag}.json` })
  save()
}

async function abTest(phase, runRec) {
  log(`reduced-motion A/B/A ${phase.tag}: ${phase.ab} s each part, after ${opts.abGap} s`)
  // The profilers have just let go of both processes: a short gap before the first part.
  await sleep(opts.abGap * 1000)
  // The parts are cut by their times, so the sampler runs a margin past the end.
  const s = sampler(`${phase.tag}-ab`, 3 * phase.ab + 30)
  let switchAt = null
  let backAt = null
  const from = Date.now()
  // main's process figures at the start, each switch and the end: each part's CPU from the app's own figures.
  const marks = { start: snap, switch: () => { switchAt = Date.now(); return snap() }, back: () => { backAt = Date.now(); return snap() }, end: snap }
  const result = await cdp.reducedMotionAB(phase.ab, marks, PORT).catch((e) => ({ error: e.message }))
  const to = Date.now()
  const samplerExit = await s.child.done
  writeJson(`ab-${phase.tag}.json`, { tag: phase.tag, from, switchAt, backAt, to, samples: s.file, samplerExit, result })
  if (samplerExit !== 0) throw new Error(`A/B ${phase.tag}: the process sampler exited ${samplerExit}`)
  runRec.ab.push({ tag: phase.tag, file: `ab-${phase.tag}.json` })
  if (result.error) log('  A/B failed: ' + result.error)
  else if (result.reduceMatched === false) log('  A/B: the page did not take prefers-reduced-motion: reduce')
  save()
}

/**
 * The record of one run, as run.json holds it and the report reads it. A hooks run carries the hook events a second each tab sent in its
 * hooks on windows (run.hooks): the report names the rate from it, so a record without it reads "not read" there, never a guess.
 */
function newRunRec(run, started = Date.now()) {
  return { id: run.id, kind: run.kind, n: run.n, off: run.off, started, windows: [], profiles: [], ab: [], errors: [], leftovers: [], ...(run.kind === 'hooks' ? { hooks: run.hooks } : {}) }
}

async function doRun(run, stage) {
  log(`== run ${run.id}: N=${run.n}, off: ${run.off}`)
  const runRec = newRunRec(run)
  record.runs.push(runRec)
  save()
  let sidecar = null
  let rec = null
  let tree = []
  let logPoll = null
  let startsWatcher = null
  let drawSwitch = null
  const switchOff = async () => { if (drawSwitch) { await drawSwitch.release(); drawSwitch = null } }
  const stopSidecar = async () => {
    if (!sidecar) return
    try { sidecar.stdin.end() } catch { /* already closed */ }
    sidecar.kill()
    await sidecar.done
    log('  transcript writer stopped')
    sidecar = null
  }
  const terminals = run.kind === 'terminals'
  try {
    if (terminals) noStrayHelper()
    // The load knobs every run's CLIs start with (off unless --load or --probes).
    gen(terminals ? ['--terminals', String(run.n), '--off', run.off, '--load', 'off'] : ['--n', String(run.n), '--mode', run.phases[0].mode, '--off', run.off, '--load', loadOf(run, opts)])
    launch(['start', '--port', String(PORT)])
    rec = S.readLaunchRecord(stage)
    runRec.appPid = rec.pid
    runRec.appStartedAt = Date.parse(rec.startedAt)
    // Only the app launch.js just started: it is the recorded process and holds both ports.
    G.checkStagedApp(S, rec, [PORT, INSPECT])
    await sleep(5000)
    if (opts.probes) {
      // The React hook stand-in must be there before React starts: one reload, while no session runs.
      runRec.reactHook = await cdp.installReactHook(60, PORT).catch((e) => ({ error: e.message }))
      log('  React hook: ' + JSON.stringify(runRec.reactHook))
    }
    runRec.resume = await cdp.resume(120, PORT)
    log('  resume: ' + JSON.stringify(runRec.resume))
    // A resumed tab starts its terminal only when it is first opened.
    runRec.opened = await cdp.openAllSessions(run.n, {}, PORT).catch((e) => ({ error: e.message }))
    log('  opened: ' + JSON.stringify(runRec.opened))
    if (terminals) {
      // Every terminal proven alive: its shell ran the typed command and the screen holds what it printed.
      runRec.printed = await cdp.printedIn(TERM.PRINTED, run.n, {}, PORT)
      log(`  terminals that showed their output: ${runRec.printed} of ${run.n}`)
      if (runRec.printed < run.n) throw new Error(`only ${runRec.printed} of ${run.n} terminals showed their output`)
    } else {
      // Measured only with every session's CLI running: a terminal on the page is not proof of one.
      let live = 0
      for (let i = 0; i < 24 && live < run.n; i++) { live = liveSessions(stage, runRec.started); if (live < run.n) await sleep(5000) }
      runRec.liveSessions = live
      log(`  live sessions (fake CLI processes with --resume): ${live} of ${run.n}`)
      if (live < run.n) throw new Error(`only ${live} of ${run.n} sessions started`)
    }
    if (opts.probes) {
      runRec.mainProbe = await mainInspector.installProbe(INSPECT).catch((e) => ({ error: e.message }))
      log('  main probe: ' + JSON.stringify(runRec.mainProbe))
      // The lines app.log gains from here on. The day reads it every minute too: a rotation (10 MB) is
      // seen between two reads, and what crossed it is not counted (lib/applog.cjs).
      logTally = AL.createLogTally(path.join(stage.DATA, 'debug'))
      logTally.snapshot()
      if (run.kind === 'day') {
        logPoll = setInterval(() => { try { logTally.snapshot() } catch { /* the next read tries again */ } }, 60000)
        // Every process the app starts, all day (kernel start events: no polling when the runner allows it).
        runRec.startsTrace = 'starts-day.jsonl'
        startsWatcher = await watchStarts(path.join(OUT, runRec.startsTrace), writerSeconds(run, 0, opts) + 900, runRec)
      }
    }
    for (let i = 0; i < run.phases.length; i++) {
      const phase = run.phases[i]
      if (i > 0 && phase.mode !== run.phases[i - 1].mode) gen(['--mode', phase.mode])
      await switchOff()
      if (phase.draw && phase.draw.switch) {
        drawSwitch = (await DRAW.putSwitchOn(phase.draw.switch, (id) => cdp.holdSwitch(id, PORT), runRec)).hold
        log(`switch ${phase.draw.switch}: ${drawSwitch ? `${drawSwitch.nodes} nodes${drawSwitch.hidden ? `, ${drawSwitch.hidden} parts hidden` : ''}` : 'not read'}`)
        if (!drawSwitch) {
          // This build has nothing for it to take away, or it could not be put on (runRec says which): not read, and nor is the as-is reading after it.
          i++
          continue
        }
      }
      // In runPhase's order: the focused window holds the page's focus emulation from before the
      // focus change to after its frames.
      await runPhase(phase, {
        holdFocus: () => cdp.holdFocus(PORT).catch((e) => ({ error: e.message, page: null, release: async () => null })),
        setFocus: async (want) => { runRec[`focus-${phase.tag}`] = await setFocus(want) },
        settle: async () => {
          if (isBusy(phase.mode) && !sidecar) {
            // Ends on its own after the run's remaining phases and a margin, and with this runner (its input closes).
            const seconds = Math.ceil(writerSeconds(run, i, opts) + 300)
            sidecar = startChild(process.execPath, [path.join(HERE, 'load-sidecar.cjs'), '--every-ms', String(opts.sidecarMs), '--seconds', String(seconds), '--exit-on-stdin-close'], 'writer', { stdin: 'pipe' })
            record.harnessPids.push(sidecar.pid)
          }
          if (!isBusy(phase.mode)) await stopSidecar()
          log(`settle ${phase.settle} s (${phase.mode})${phase.at !== undefined ? `, the reading at ${phase.at} s of the day` : ''}`)
          if (phase.at !== undefined) {
            // The day's readings are on the clock from when its first settle began, so one that ran long
            // does not move the next.
            if (!runRec.dayStartedAt) { runRec.dayStartedAt = Date.now(); save() }
            await sleep(Math.max(0, runRec.dayStartedAt + phase.at * 1000 - Date.now()))
          } else await sleep(phase.settle * 1000)
          // The bridge counters, for every session running now (again: only new sessions are added).
          if (opts.probes) runRec.bridge = await cdp.installBridge(PORT).catch((e) => ({ error: e.message }))
          runRec.state = await cdp.state(PORT).catch((e) => ({ error: e.message }))
          log('  page: ' + JSON.stringify({ terminals: runRec.state.terminals, runningTab: runRec.state.runningTab, focus: runRec.state.focus, motion: runRec.state.motion }))
        },
        window: () => windowReadings(run, phase, runRec),
        frames: () => framesOf(phase.tag, phase.frames),
        draw: () => drawReadings(phase),
        heap: () => heapReadings(),
        save: (w) => saveWindow(w, runRec),
        after: async () => {
          if (phase.focus === 'unfocused') runRec[`refocus-${phase.tag}`] = await setFocus('focused')
          if (phase.profile) await profiles(phase, runRec)
          if (phase.ab) await abTest(phase, runRec)
        },
      })
    }
  } catch (e) {
    runRec.errors.push(e.message)
    log(`run ${run.id} failed: ${e.message}`)
  } finally {
    await stopSidecar()
    await switchOff().catch(() => {})
    if (logPoll) clearInterval(logPoll)
    if (logTally) { try { runRec.logEnd = logTally.snapshot() } catch { /* not read */ } logTally = null }
    if (startsWatcher) { startsWatcher.kill(); await startsWatcher.done }
    // The tree before the stop: what of it is still alive afterwards is ended by pid and start time.
    tree = rec ? appTree(rec).concat(terminals ? heldTrees(stage, runRec.started) : []) : []
    runRec.treeAtStop = tree.length
    try {
      const said = String(launch(['stop'])).split(/\r?\n/).find((l) => /taskkill exited/.test(l))
      if (said) runRec.stopNote = said.trim()
    } catch (e) { runRec.stopWarning = e.message }
    runRec.ended = Date.now()
    // The freezes the app recorded during the run (2.1.3-beta.34): its
    // freezes.jsonl beside app.log in the stage's data folder.
    runRec.freezes = FRZ.readFreezes(path.join(stage.DATA, 'debug'), runRec.started, runRec.ended)
    if (runRec.freezes.count) log(`  freezes: ${FRZ.freezeCell(runRec.freezes)}`)
    save()
  }
  await waitClean(stage, runRec.started, runRec, tree)
}

/**
 * The page focused or not, as main does it (main-inspector.cjs focus): 'focused' shows and focuses
 * the window (and closes the helper window an unfocused window may have opened; the focused window
 * also holds the page's focus emulation, runPhase); 'unfocused' takes the focus, and opens a small
 * second window to take it when the page still says it has it. Returns what was done and what the
 * page says after.
 */
async function setFocus(want) {
  const did = []
  const page = async () => { const st = await cdp.state(PORT).catch(() => null); return st ? { focus: st.focus, motion: st.motion } : null }
  try {
    if (want === 'focused') {
      did.push('close-helper', await mainInspector.focus('close-helper', INSPECT))
      did.push('focus', await mainInspector.focus('focus', INSPECT))
    } else {
      did.push('blur', await mainInspector.focus('blur', INSPECT))
      await sleep(1000)
      const after = await page()
      if (after && after.focus) did.push('helper', await mainInspector.focus('helper', INSPECT))
    }
  } catch (e) { did.push('error', e.message) }
  await sleep(1000)
  const out = { want, did, page: await page() }
  log('  focus: ' + JSON.stringify(out))
  return out
}

/**
 * The restore reading (--restore-at, 2.1.3-beta.42, WAIT42 PR 7; lib/restore.cjs): N sessions saved and the app started again. Main's restore
 * probe goes in at once (every pty:spawn call and each session's first output; a timer in main for its holds), the window's first show is
 * taken, Resume is pressed, and the restore is given RESTORE_START_WAIT_SEC to begin more than the tab in front by itself (a build with the Restoring
 * cover does); a build that does not has each tab opened, one every RESTORE_STEP_MS, as a fast clicker opens them. The end is every session's first output
 * (or its start answered) and, where a cover was seen, the cover gone. The level is read RESTORE_AFTER_SEC after the end, from the sampler's
 * rows every 2 s. Nothing here changes what the app does but the counters the probe wraps (README.md, "The restore reading").
 */
async function doRestore(run, stage) {
  log(`== run ${run.id}: ${run.n} sessions saved and started again`)
  const runRec = newRunRec(run)
  record.runs.push(runRec)
  save()
  let rec = null
  let tree = []
  let s = null
  try {
    gen(['--n', String(run.n), '--mode', 'idle', '--off', 'none', '--load', loadOf(run, opts)])
    launch(['start', '--port', String(PORT)])
    rec = S.readLaunchRecord(stage)
    runRec.appPid = rec.pid
    runRec.appStartedAt = Date.parse(rec.startedAt)
    G.checkStagedApp(S, rec, [PORT, INSPECT])
    runRec.restoreProbe = await mainInspector.installRestoreProbe(INSPECT)
    log('  restore probe installed: ' + runRec.restoreProbe)
    const shown = await mainInspector.waitShown({ timeoutMs: 120000 }, INSPECT)
    if (!shown.firstVisible) throw new Error('the window did not show within 120 s')
    const shownAt = shown.firstVisible.now
    // Every 2 s from the first show, long enough for the whole reading (it is stopped when the reading is done).
    s = sampler(`restore-n${run.n}`, 480, 2)
    runRec.resume = await cdp.resume(120, PORT)
    log('  resume: ' + JSON.stringify(runRec.resume))
    if (!runRec.resume || !runRec.resume.clicked) throw new Error('the Resume sessions window did not come: ' + JSON.stringify(runRec.resume))
    const resumedAt = Date.now()
    const read = () => mainInspector.readRestoreProbe(INSPECT).catch(() => null)
    let probe = null
    // The app begins the sessions by itself when it starts a second one (the tab in front always starts: a build that starts only that one waits
    // for a click on the rest, and one start seen is not "by itself": the first run of this reading took it for that and opened nothing).
    for (let i = 0; i < RESTORE_START_WAIT_SEC * 4; i++) {
      probe = await read()
      if (probe && R.beganByItself(probe.spawns.length, run.n)) break
      await sleep(250)
    }
    let startedBy = probe && R.beganByItself(probe.spawns.length, run.n) ? 'app' : null
    if (!startedBy) {
      startedBy = 'clicks'
      runRec.opened = await cdp.openAllSessions(run.n, { stepMs: RESTORE_STEP_MS }, PORT).catch((e) => ({ error: e.message }))
      log('  opened: ' + JSON.stringify(runRec.opened))
    }
    runRec.startedBy = startedBy
    log(`  sessions begun by: ${startedBy}`)
    let coverSeenAt = null
    let coverGoneAt = null
    let endAt = null
    for (const until = Date.now() + RESTORE_END_WAIT_SEC * 1000; Date.now() < until;) {
      probe = await read()
      const back = probe ? probe.spawns.filter((x) => x.first !== null || x.t1 !== null).length : 0
      const cover = await cdp.coverState(PORT).catch(() => null)
      if (cover === true && coverSeenAt === null) coverSeenAt = Date.now()
      if (cover === false && coverSeenAt !== null && coverGoneAt === null) coverGoneAt = Date.now()
      if (back >= run.n && cover !== true) { endAt = Date.now(); break }
      await sleep(500)
    }
    log(endAt === null ? '  the restore did not end in time' : `  restore ended ${Math.round((endAt - shownAt) / 100) / 10} s after the window showed`)
    if (endAt !== null) await sleep(RESTORE_AFTER_SEC * 1000)
    probe = (await read()) || probe
    await mainInspector.stopRestoreProbe(INSPECT).catch(() => {})
    runRec.liveSessions = liveSessions(stage, runRec.started)
    s.child.kill()
    await s.child.done
    const parsed = A.parseSampleText(fs.readFileSync(path.join(OUT, s.file), 'utf8'))
    const series = R.appSeries(parsed.rows, { stageRoot: stage.ROOT, since: runRec.appStartedAt - 2000, bucketMs: 2000 })
    const reading = R.readRestore({
      n: run.n, shownAt, resumedAt, endAt, startedBy, live: runRec.liveSessions, cover: { seen: coverSeenAt !== null, seenAt: coverSeenAt, goneAt: coverGoneAt },
      spawns: probe && probe.spawns, wrapped: probe && probe.wrapped, lag: probe && probe.lag, series,
    })
    writeJson(`restore-${run.id}.json`, { ...reading, raw: { shownAt, resumedAt, endAt, spawns: probe && probe.spawns, wrapped: probe && probe.wrapped, lag: probe && probe.lag, series } })
    runRec.restore = { file: `restore-${run.id}.json` }
    log('  restore: ' + JSON.stringify({ shownToEndMs: reading.shownToEndMs, startedBy, live: reading.live, flight: reading.flight, memory: reading.memory, holds: reading.holds && { over: reading.holds.over, longestMs: reading.holds.longestMs } }))
    if (endAt === null) throw new Error(`the restore did not end within ${RESTORE_END_WAIT_SEC} s`)
    if (runRec.liveSessions < run.n) throw new Error(`only ${runRec.liveSessions} of ${run.n} sessions are running`)
  } catch (e) {
    runRec.errors.push(e.message)
    log(`run ${run.id} failed: ${e.message}`)
  } finally {
    if (s) { try { s.child.kill() } catch { /* ended */ } }
    tree = rec ? appTree(rec) : []
    runRec.treeAtStop = tree.length
    try {
      const said = String(launch(['stop'])).split(/\r?\n/).find((l) => /taskkill exited/.test(l))
      if (said) runRec.stopNote = said.trim()
    } catch (e) { runRec.stopWarning = e.message }
    runRec.ended = Date.now()
    runRec.freezes = FRZ.readFreezes(path.join(stage.DATA, 'debug'), runRec.started, runRec.ended)
    save()
  }
  await waitClean(stage, runRec.started, runRec, tree)
}

/**
 * The cold starts: each starts the app with the process-start watcher listening (watch-starts.ps1),
 * polls main until its window shows and then checks the app on both ports (coldStart), keeps the
 * watcher's trace of the first START_WINDOW_SEC, then stops the app and waits for a clean machine.
 * No session is resumed: the start alone is measured. lib/probes.cjs turns each trace into its
 * figures.
 */
async function doStarts(run, stage) {
  log(`== run ${run.id}: ${run.starts} cold starts at N=${run.n}`)
  const runRec = { id: run.id, kind: 'starts', n: run.n, off: 'none', started: Date.now(), windows: [], profiles: [], ab: [], errors: [], leftovers: [], starts: [] }
  record.runs.push(runRec)
  save()
  try { gen(['--n', String(run.n), '--mode', 'idle', '--off', 'none', '--load', 'off']) } catch (e) { runRec.errors.push(e.message); save(); return }
  for (let i = 1; i <= run.starts; i++) {
    const since = Date.now()
    const file = path.join(OUT, `starts-${i}.jsonl`)
    const one = { i, trace: path.basename(file) }
    let rec = null
    try {
      const watcher = startChild('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'watch-starts.ps1'), '-Out', file, '-DurationSec', String(START_WATCH_SEC)], 'starts', { killAfterMs: (START_WATCH_SEC + 60) * 1000 })
      record.harnessPids.push(watcher.pid)
      // Armed once its header is written; the app is started only then.
      let armed = false
      for (let k = 0; k < ARM_WAIT_SEC * 2 && !armed; k++) {
        armed = fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('"kind":"header"')
        if (!armed) await sleep(500)
      }
      if (!armed) throw new Error('the process-start watcher did not start listening')
      one.launchedAt = Date.now()
      // Main's inspector is attached to as soon as it answers and the app is checked straight after
      // its window shows: checking first would put seconds of Windows queries inside the start
      // being timed (coldStart).
      await coldStart(one, {
        launch: () => startChild(process.execPath, [path.join(STAGE_DIR, 'launch.js'), 'start', '--port', String(PORT)], 'launch', { killAfterMs: 180000 }).done,
        shown: () => mainInspector.waitShown({ timeoutMs: 90000, pollMs: 50 }, INSPECT),
        check: () => {
          rec = S.readLaunchRecord(stage)
          if (Date.parse(rec.startedAt) < since - 2000) throw new Error('launch.js recorded no new start')
          return G.checkStagedApp(S, rec, [PORT, INSPECT])
        },
      })
      one.mainPid = rec.pid
      one.watcherExit = await watcher.done
      one.figures = P.startFigures({ mainPid: rec.pid, launchedAt: one.launchedAt, trace: P.parseStartTrace(fs.readFileSync(file, 'utf8')), shown: one.shown, windowMs: START_WINDOW_SEC * 1000 })
      log('  start: ' + JSON.stringify({ shownMs: one.figures.shownMs, shownByMs: one.figures.shownByMs, source: one.figures.source, regSpawns: one.figures.regSpawns, children: one.figures.children, trace: one.figures.traceSource }))
    } catch (e) {
      one.error = e.message
      runRec.errors.push(`start ${i}: ${e.message}`)
      log(`  start ${i} failed: ${e.message}`)
    }
    const tree = rec ? appTree(rec) : []
    try { launch(['stop']) } catch (e) { one.stopWarning = e.message }
    runRec.starts.push(one)
    save()
    await waitClean(stage, since, runRec, tree)
  }
  runRec.ended = Date.now()
  runRec.freezes = FRZ.readFreezes(path.join(stage.DATA, 'debug'), runRec.started, runRec.ended)
  save()
}

/** The product version of the build at `exe` (its file's version resource), or null. */
function productVersion(exe) {
  try {
    const ps = '(Get-Item -LiteralPath $env:CCC_PERF_EXE).VersionInfo.ProductVersion'
    return execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { env: { ...process.env, CCC_PERF_EXE: exe }, encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim() || null
  } catch { return null }
}

async function cli() {
  try { opts = parseOptions(process.argv.slice(2)) } catch (e) { throw new S.StageRefusal(e.message) }
  const runs = planMatrix(opts)
  const mins = Math.round(planSeconds(runs, opts) / 60)
  if (opts.dryRun) {
    for (const r of runs) console.log(r.kind === 'starts' ? `${r.id}: ${r.starts} cold starts at N=${r.n}` : `${r.id}: N=${r.n} off=${r.off} ${r.phases.map((p) => `${p.tag}(settle ${p.settle}, window ${p.window}${p.focus ? ', ' + p.focus : ''}${p.frames ? ', frames ' + p.frames : ''}${p.profile ? ', profile ' + p.profile : ''}${p.ab ? ', A/B/A ' + p.ab : ''}${p.draw && p.draw.trace ? ', trace ' + p.draw.trace : ''})`).join(' then ')}`)
    if (opts.load) console.log(`load: ${opts.load}`)
    if (opts.day) console.log(`day: ${opts.dayMinutes} min, readings at ${[...opts.dayReadAt, opts.dayMinutes].join(', ')} min, then ${opts.dayRestMinutes} min at rest`)
    console.log(`about ${mins} min`)
    return
  }
  const machine = process.platform === 'win32' ? G.machineModel() : {}
  const processor = process.platform === 'win32' ? G.processorName() : null
  const refusal = G.testVmRefusal({ platform: process.platform, env: process.env, drawing: opts.drawing, ...machine })
  if (refusal) throw new S.StageRefusal(refusal)
  const stage = S.resolveStage(process.env)
  stageRoot = stage.ROOT
  if (!opts.prepare) S.ensureMarker(stage.ROOT, { create: false })
  // The build to measure: launch.js starts CCC_STAGE_APP_EXE when it is set.
  if (opts.appExe) {
    if (!fs.existsSync(opts.appExe)) throw new S.StageRefusal(`no app at ${opts.appExe}`)
    process.env.CCC_STAGE_APP_EXE = opts.appExe
  }
  if (appProcesses()) throw new S.StageRefusal('an app instance is already running: one app at a time')
  for (const p of [PORT, INSPECT]) { const o = S.portOwnerPid(p); if (o !== null) throw new S.StageRefusal(o === undefined ? `could not tell whether port ${p} is free` : `port ${p} is in use (pid ${o})`) }
  const out = G.resultsDir(S, stage, opts.out, stamp())
  // The sampler appends: a results folder from an earlier run would mix two runs' samples.
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new S.StageRefusal(`the results folder ${out} is not empty: give a new one`)
  if (opts.prepare) {
    if (!opts.appVersion) throw new S.StageRefusal('--prepare needs --app-version (the installed build)')
    seed(['--app-version', opts.appVersion, '--dom-terminals'])
  }
  OUT = out
  fs.mkdirSync(OUT, { recursive: true })
  const exe = process.env.CCC_STAGE_APP_EXE ? path.resolve(process.env.CCC_STAGE_APP_EXE) : null
  record = { started: Date.now(), options: opts, label: opts.label, app: { exe, productVersion: exe ? productVersion(exe) : null }, ports: { cdp: PORT, inspect: INSPECT }, stageRoot: stage.ROOT, checkout: checkout(), machine: G.machineKind({ env: process.env, ...machine, processor }), harnessPids: [process.pid], plan: runs, runs: [] }
  save()
  log(`perf matrix: ${runs.length} runs, about ${mins} min; results in ${OUT}; checkout ${record.checkout.commit || '?'}${record.checkout.changed ? ' (with changes)' : ''}`)
  try {
    if (opts.prepare) {
      log('prepare: first start and stop, then re-seed')
      const since = Date.now()
      launch(['start', '--port', String(PORT)])
      await sleep(15000)
      const rec = S.readLaunchRecord(stage)
      const tree = appTree(rec)
      record.prepare = { leftovers: [] }
      try { launch(['stop']) } catch (e) { record.prepare.stopWarning = e.message }
      await waitClean(stage, since, record.prepare, tree)
      seed(['--app-version', opts.appVersion, '--reuse-backup', '--dom-terminals'])
    }
    for (const run of runs) await (run.kind === 'starts' ? doStarts(run, stage) : run.kind === 'restore' ? doRestore(run, stage) : doRun(run, stage))
  } catch (e) {
    record.aborted = e.message
    log('ABORTED: ' + e.message)
  } finally {
    record.finished = Date.now()
    save()
    log(`DONE ${record.aborted ? 'aborted' : 'complete'}: node scripts/perf/report.cjs "${OUT}"`)
  }
}

if (require.main === module) {
  cli().catch((e) => {
    if (e instanceof S.StageRefusal) { console.error('refusing: ' + e.message); process.exit(2) }
    console.error(e && e.stack ? e.stack : e)
    process.exit(1)
  })
}
