// Performance harness (scripts/perf, see README.md): turn run-matrix.cjs results folders into the
// per-service tables. Reads only those folders; writes report.md and report.json into each, and prints
// them. Runs anywhere (it starts nothing), so the folders can be copied off the VM first.
//
//   node scripts/perf/report.cjs <results folder> [<results folder> ...] [--service-map <file>] [--functions a,b]
//
// With two or more folders (the same grid run again), the first folder's report.md also gets each
// cell's spread across the runs, which is the noise any difference between cells is read against,
// and the ablations read once against every folder's all-on windows together (each folder's own
// table then leaves the verdict out; one folder's two all-on windows are too few for a noise figure).
// --functions names functions whose self and inclusive time each CPU profile reports (B2 judges
// `RateLimitBar` self time and B3 `handleSelectionChanged` inclusive time, in a 90 s renderer
// profile: run the grid with --profile 90 for those).
//
// A folder from the beta.33 probes grid (run-matrix.cjs --probes) also gets "The beta.33 probes":
// every probe figure per window (lib/probes.cjs windowFigures) and the cold starts. Two builds
// side by side:
//
//   node scripts/perf/report.cjs --before <results folder> --after <results folder>
//
// writes compare.md and compare.json into the after folder (and prints them): each figure of each
// window both builds measured, before, after and the change, and the cold starts.
//
// Three builds side by side, for the stable release notes (2.1.3-beta.40, OPT40 PR 1):
//
//   node scripts/perf/report.cjs --builds <build folder> <build folder> [<build folder>] [--out stable-notes.md] [--quick]
//
// Each build folder holds that build's results folders (the CI job's layout: probes-1, probes-2 and
// day, each a run-matrix.cjs results folder, the probes with --n 1,10,25 and the day with --day).
// It writes one table, in the order the folders are given: the app's processor at rest and with 10 and
// with 25 working tabs, its memory after the start and after the day, the MB an hour it grew from
// minute 30 to the end, and the log lines and file calls an hour, each cell the mean of the build's
// runs with their spread; a cell a build cannot give reads "not measured", never 0. --quick marks a
// shortened plan's table as not to be quoted. The table is stable-notes.md (and stable-notes.json).
//
// CPU comes from the sampler's cycle counts for every process (QueryProcessCycleTime, charged
// exactly), mean and p95 alike. A cell without them is marked: `a` when it is the app's own figure
// (app.getAppMetrics between the window's two snapshots, its own processes only), `w` when it is
// Windows' tick-sampled time, which can read low or high for processes that run in short
// timer-driven bursts (lib/aggregate.cjs has the measured cases: console hosts 0.03 against 3.44
// from their cycles, the GPU process 6.14 against 3.66). A results folder from before the sampler
// read cycles shows every cell marked.
'use strict'

const fs = require('fs')
const path = require('path')
const A = require('./lib/aggregate.cjs')
const C = require('./lib/classify-process.cjs')
const P = require('./lib/probes.cjs')
const HP = require('./lib/hook-pairs.cjs')
const { freezeCell } = require('./lib/freezes.cjs')
const DRAW = require('./lib/drawing.cjs')
const RS = require('./lib/restore.cjs')
const TERM = require('./lib/terminals.cjs')

/** A processor's name with its whitespace squeezed. */
const squeeze = (n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ').trim() : '')
/** The processor a results folder was measured on: the name the sampler's headers carry (cpuName), else the run record's,
 *  and the MHz Windows reports. Either may be missing (a folder from before the name was read has the MHz only). */
function processorOf(record, headers, rate) {
  const named = (headers || []).map((h) => squeeze(h && h.cpuName)).find(Boolean)
  return { name: named || squeeze(record && record.machine && record.machine.processor) || null, mhz: (rate && rate.mhz) || null }
}
/** What tells two processors apart: the name, and only the name (null when it was not recorded). A clock does not name a
 *  processor: an EPYC 9V74 and an EPYC 9V45 both report 2,596 MHz, so equal clocks are no proof of one processor. */
const processorKey = (p) => squeeze(p && p.name) || null
/** A processor as the table names it; one known by its clock only says so ("2596 MHz (name not recorded)"). */
const processorLabel = (p) => { const n = squeeze(p && p.name); return n && p.mhz ? `${n} (${p.mhz} MHz)` : n || (p && p.mhz ? `${p.mhz} MHz (name not recorded)` : null) }
/** The processors of a list of folders' processors, in the order met: one for each name, and one for each folder whose
 *  processor has no name (its clock is not a name, so two such folders are not taken as one); none recorded are left out. */
function distinctProcessors(list) {
  const seen = new Set()
  const out = []
  for (const p of list || []) {
    const k = processorKey(p)
    if (k !== null) { if (!seen.has(k)) { seen.add(k); out.push(p) } } else if (p && p.mhz) out.push(p)
  }
  return out
}
/** The processors a build's probes (or day) ran on, as one phrase: "Name (2445 MHz)", or "a and b" for two, or "not recorded".
 *  The same label said twice (two folders known by the same clock) is said once. */
const processorPhrase = (list) => (list && list.length ? [...new Set(list.map(processorLabel))].join(' and ') : 'not recorded')
/** Whether the builds' probes can be shown to have run on one processor: 'differ' when they ran on more than one named
 *  processor (a build whose own two runs were on two counts too); 'unproven' when a processor with no name stands among two or
 *  more (its clock may be another processor's); null when they did, or when there is nothing to compare. A build with none
 *  recorded is not compared. */
function probesProcessorsState(builds) {
  const all = distinctProcessors(builds.flatMap((b) => (b.processors && b.processors.probes) || []))
  const named = new Set(all.map(processorKey).filter((k) => k !== null))
  if (named.size > 1) return 'differ'
  return all.length > named.size && all.length > 1 ? 'unproven' : null
}

/** What kind of run a run.json is: the day (--day), what draws the window (--drawing), plain terminals (--terminals), the probes grid (--probes) or the B1 grid. */
function runKind(record) {
  const o = (record && record.options) || {}
  return o.day ? 'day' : o.drawing ? 'drawing' : o.terminals ? 'terminals' : o.probes ? 'probes' : 'grid'
}

/** The main-profile functions the probes read in every profile (inclusive ms per second): the
 *  Services publish, every .claude.json read and parse, and the identity poll's own per-session
 *  recheck (an async function: its frame is the one the read runs in once its stat resolves). */
const PROBE_FUNCTIONS = Object.freeze(['pushDiagnostics', 'readEmailFromFile', 'recheckSessionIdentityAsync'])

/** Which group a role's CPU adds to: the app's own processes (with the session helper and the
 *  vision browser it starts), the terminals the sessions run in (shell, console host, CLI and its
 *  probes), or neither (confounders and the harness itself). */
function groupOf(role) {
  if (/^(main|renderer|renderer-other|gpu|network|utility.*|crashpad|helper|helper-hold|vision-chrome)$/.test(role)) return 'app'
  if (/^(pty-host|shell|fake-claude|node)$/.test(role)) return 'terminals'
  return null
}
/** The roles the app's own process list covers. */
const isElectronRole = (role) => /^(main|renderer|renderer-other|gpu|network|utility.*)$/.test(role)
const ROLE_ORDER = Object.keys(C.ROLE_LABEL)
const roleLabel = (r) => C.ROLE_LABEL[r] || r
const byRoleOrder = (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)
const ok = (x) => (x && !x.error ? x : null)

/** What classifies a window's processes: the app's own lists from its snapshots, its Services rows. */
function contextOf(w, record, extra = []) {
  const page = (x) => (x && x.page && Array.isArray(x.page.services) ? x.page.services : [])
  const snaps = [ok(w.mainStart), ok(w.mainEnd), ...extra.map(ok)].filter(Boolean)
  return C.contextFrom({
    appMetrics: snaps.flatMap((s) => s.appMetrics || []),
    webContents: snaps.flatMap((s) => s.webContents || []),
    services: w.renderer ? [...page(w.renderer.start), ...page(w.renderer.end)] : [],
    stageRoot: record.stageRoot,
  })
}

/** A window's process rows: each one's role, or null when it is neither in the app's process tree
 *  nor a process always reported: Defender, WMI, the harness, and the staging root's own session
 *  helper and vision browser (their command lines name the root; another install's are not ours),
 *  with what each of that root's holders runs (its console hosts, shells and CLIs): a holder is
 *  started detached, so its parent is gone and they are not in main's own tree. */
function roleFunction(parsed, ctx, record, runRec) {
  // harnessPids holds the number of each process the harness started at any time of the run, and Windows gives a number out again:
  // the app's tree, its holders' and what names the staging root keep their own role. The window's own sampler is alive all through it.
  const sampler = parsed.header && parsed.header.samplerPid
  const harness = new Set((record.harnessPids || []).filter(Boolean))
  const procs = new Map()
  for (const r of parsed.rows) {
    const k = A.procKey(r)
    if (!procs.has(k)) procs.set(k, { ...r })
    else if (typeof r.cmd === 'string') procs.get(k).cmd = r.cmd
  }
  const list = [...procs.values()]
  const mainPid = C.findMainPid(list, runRec && runRec.appPid)
  const tree = mainPid ? C.processTree(list, mainPid) : new Set()
  const root = String(record.stageRoot || '').toLowerCase()
  const namesRoot = (row) => !!root && String(row.cmd || '').toLowerCase().includes(root)
  for (const row of list) {
    if (!namesRoot(row) || C.classifyProcess(row, ctx) !== 'helper-hold') continue
    for (const pid of C.processTree(list, row.pid)) tree.add(pid)
  }
  const always = /^(msmpeng\.exe|wmiprvse\.exe)$/i
  return (row) => {
    if (sampler && row.pid === sampler) return 'harness'
    const role = C.classifyProcess(row, ctx)
    if (tree.has(row.pid)) return role
    if ((role === 'vision-chrome' || role === 'helper' || role === 'helper-hold') && namesRoot(row)) return role
    if (harness.has(row.pid)) return 'harness'
    if (always.test(row.name)) return role
    return null
  }
}

/** The samples of [from, to] by role. Only the range's own ticks: a sample file another run appended
 *  to must not add that run's processes as zeros. CPU from the cycle counts at `cyclesPerSec`: the
 *  results folder's one rate (A.cycleRate; null when the folder has none, and then Windows' own time).
 *  Without one given, the rate the file's own header read, which is only the right rate for a window
 *  read on a quiet machine: a window read under load reads it low and its percentages high. */
function analyseSamples(parsed, ctx, record, runRec, range, cyclesPerSec) {
  const roleOf = roleFunction(parsed, ctx, record, runRec)
  const own = parsed.header && Number(parsed.header.cyclesPerSec) > 0 ? Number(parsed.header.cyclesPerSec) : null
  return { header: parsed.header, roles: A.summarizeByRole(parsed.rows, { ...range, roleOf, cyclesPerSec: cyclesPerSec === undefined ? own : cyclesPerSec }).sort(byRoleOrder) }
}

/** CPU per role from the app's own figures between two snapshots, as a plain object; empty when
 *  either snapshot failed. */
function appCpu(a, b, ctx) {
  if (!ok(a) || !ok(b)) return {}
  return Object.fromEntries(A.appCpuByRole(a, b, (m) => C.roleOfAppMetric(m, ctx)))
}

/** The CPU a cell shows for a role, and where it came from: the sampler's cycle counts ('cycles'),
 *  the app's own figure for its own processes ('app'), or Windows' tick-sampled time ('windows',
 *  which can read low or high). { value: null, source: null } when there is none. */
function cpuOf(cell, role) {
  const r = (cell.roles || []).find((x) => x.role === role)
  if (r && r.cpuSource === 'cycles' && Number.isFinite(r.cpuMean)) return { value: r.cpuMean, source: 'cycles' }
  const app = cell.appCpu && Number.isFinite(cell.appCpu[role]) ? cell.appCpu[role] : null
  if (isElectronRole(role) && app !== null) return { value: app, source: 'app' }
  if (r && Number.isFinite(r.cpuMean)) return { value: r.cpuMean, source: 'windows' }
  if (app !== null) return { value: app, source: 'app' }
  return { value: null, source: null }
}

/** A group's CPU: the sum over its roles, each role once (sampled or only in the app's figures), and
 *  the sources the sum is made of. */
function groupCpu(cell, group) {
  const roles = new Set((cell.roles || []).map((r) => r.role).filter((r) => groupOf(r) === group))
  for (const r of Object.keys(cell.appCpu || {})) if (groupOf(r) === group) roles.add(r)
  let value = 0
  const sources = new Set()
  for (const r of roles) {
    const c = cpuOf(cell, r)
    if (c.value !== null) { value += c.value; sources.add(c.source) }
  }
  return { value, sources: [...sources].sort() }
}

const MARK = Object.freeze({ cycles: '', app: ' a', windows: ' w' })
/** A CPU cell for a table: the value, then its source's mark when it is not the cycle counts. */
const markCpu = (c, d = 2) => (c.value === null ? '-' : A.fixed(c.value, d) + (MARK[c.source] || ''))
// A group none of whose roles gave a reading is not 0: it was not measured.
const markGroup = (g, d = 2) => (g.sources.length ? A.fixed(g.value, d) + g.sources.map((s) => MARK[s] || '').join('') : 'not measured')
/** A group's value for the repeat figures: null when no role of it gave a reading. */
const groupValue = (cell, group) => { const g = groupCpu(cell, group); return g.sources.length ? g.value : null }

/** The pids of the processes in a sample the app owns (a role of its own or its terminals' group), as roleOf gives them. */
function appPidsOf(parsed, roleOf) {
  const pids = new Set()
  for (const row of parsed.rows) if (groupOf(roleOf(row)) !== null) pids.add(row.pid)
  return [...pids]
}

/** The CLIs seen running at once in a window, fewest to most, from its roles; null when no CLI row was seen. */
function sessionsLiveOf(roles) {
  const cli = (roles || []).find((r) => r.role === 'fake-claude')
  return cli ? { min: cli.minConcurrent || 0, max: cli.maxConcurrent || 0 } : null
}
const sessionsLiveWord = (cell) => (!cell.sessionsLive ? 'not measured' : cell.sessionsLive.min === cell.sessionsLive.max ? String(cell.sessionsLive.min) : `${cell.sessionsLive.min} to ${cell.sessionsLive.max}`)

/**
 * Whether a window had all its tabs: the CLIs seen running were never fewer than the tabs it was meant
 * to have (cell.n). A window with fewer, or with no CLI row to count, is not a figure for that many tabs
 * (a tab that died would make the build look cheaper). A cell that records no tabs has nothing to compare.
 */
function tabsAllLive(cell) {
  if (!cell || !Number.isFinite(cell.n) || cell.n <= 0) return true
  return !!cell.sessionsLive && cell.sessionsLive.min >= cell.n
}
const CPU_NOTE = 'Unmarked CPU is from the sampler\'s cycle counts (QueryProcessCycleTime), mean and p95 alike. `a`: the app\'s own figure (app.getAppMetrics), where the samples had no cycle count. `w`: Windows\' tick-sampled time, which can read low or high for processes that run in short timer-driven bursts (on the VM at N=25 busy, console hosts 0.03 against 3.44 from their cycles, the GPU process 6.14 against 3.66).'

/** The runs that failed, and the planned runs that never started (the grid was cut short). */
function failedRuns(record) {
  // A cold-starts run measures starts, not windows.
  const measured = (r) => (r.kind === 'starts' ? (r.starts || []).some((x) => x && x.figures) : r.kind === 'restore' ? !!r.restore : r.windows && r.windows.length)
  const out = (record.runs || []).filter((r) => (r.errors && r.errors.length) || !measured(r))
    .map((r) => ({ id: r.id, n: r.n, off: r.off, windows: (r.windows || []).length, errors: r.errors || [] }))
  const ran = new Set((record.runs || []).map((r) => r.id))
  for (const p of record.plan || []) if (!ran.has(p.id)) out.push({ id: p.id, n: p.n, off: p.off, windows: 0, errors: ['not run'] })
  return out
}

/**
 * The Tokenomics worker's full sweeps expected in [from, to]. It walks every transcript at start-up,
 * then again once 5 minutes have passed since the last walk began (checked every 5 s), so walk k
 * begins about k x 5 min after the app started: no earlier than appStart + k x 300 s, no later than
 * that plus the start-up (up to 20 s) and 5 s per walk. 'in' when that whole span is inside the
 * window, 'edge' when it straddles an end. An estimate from the schedule: the app does not report
 * when a walk ran.
 */
function expectedSweeps(appStartedAt, from, to, { periodMs = 300000, startupMs = 20000, perWalkMs = 5000 } = {}) {
  const out = []
  if (!Number.isFinite(appStartedAt) || !(to > from)) return out
  for (let k = 1; appStartedAt + k * periodMs <= to; k++) {
    const earliest = appStartedAt + k * periodMs
    const latest = earliest + startupMs + k * perWalkMs
    if (latest < from) continue
    out.push({ k, earliest, latest, where: earliest >= from && latest <= to ? 'in' : 'edge' })
  }
  return out
}
const sweepWord = (s) => (!s.length ? 'no' : s.some((x) => x.where === 'in') ? 'yes' : 'edge')

/**
 * The A/B/A's parts: as is, with prefers-reduced-motion: reduce, and as is again (a record from
 * before the third part has two). Each part's CPU from the samples in its own time range (an
 * interval that spans a switch belongs to neither part) and from the app's figures between the
 * marks around it; its renderer figures from its own Performance readings. The reduced part is
 * valid only when the page took the emulation.
 */
function abParts(ab, parsed, ctx, record, runRec, cyclesPerSec) {
  const r = ab.result || {}
  const m = r.marks || {}
  const part = (name, from, to, a, b, metrics) => {
    const cell = { roles: analyseSamples(parsed, ctx, record, runRec, { from, to }, cyclesPerSec).roles, appCpu: appCpu(a, b, ctx) }
    return {
      name, from, to,
      renderer: metrics && metrics.start && metrics.end ? A.perfMetricsDelta(metrics.start.metrics, metrics.end.metrics) : null,
      rendererCpu: cpuOf(cell, 'renderer'), gpuCpu: cpuOf(cell, 'gpu'), mainCpu: cpuOf(cell, 'main'),
      valid: name !== 'reduced' || r.reduceMatched !== false,
    }
  }
  const parts = [part('as is', ab.from, ab.switchAt, m.start, m.switch, r.asIs)]
  if (r.asIs2 && ab.backAt) {
    parts.push(part('reduced', ab.switchAt, ab.backAt, m.switch, m.back, r.reduced))
    parts.push(part('as is again', ab.backAt, ab.to, m.back, m.end, r.asIs2))
  } else {
    parts.push(part('reduced', ab.switchAt, ab.to, m.switch, m.end, r.reduced))
  }
  return parts
}

/** All-on windows a noise figure needs. Two can agree by chance: on the VM one run's two read 0.04
 *  apart and the next run's 1.31. */
const MIN_NOISE_WINDOWS = 3
/** An ablation window: kind 'ablation', or an older record's '-off-' tags. */
const isAblation = (c) => c.kind === 'ablation' || (!c.kind && /-off-/.test(c.tag))

/** The all-on windows' app totals, their mean and spread (max - min; null with one), and whether
 *  there are enough of them for the spread to be read as the noise. */
function allOnNoise(refs) {
  const totals = refs.map((c) => groupCpu(c, 'app').value)
  const spread = totals.length > 1 ? Math.max(...totals) - Math.min(...totals) : null
  return { totals, refMean: A.mean(totals), spread, enough: totals.length >= MIN_NOISE_WINDOWS }
}
/** Whether a saving is larger than the spread: null for an all-on row, and with too few windows. */
const pastNoise = (saved, noise) => (saved === null || !noise.enough ? null : Math.abs(saved) > noise.spread)

/** One results folder's ablation windows: the all-on windows, their mean and spread, and each
 *  switched-off window's saving against that mean, with whether the saving is larger than the
 *  spread (null with fewer than MIN_NOISE_WINDOWS all-on windows). Null without an all-on window. */
function ablationSummary(cells) {
  const abl = cells.filter(isAblation)
  const refs = abl.filter((c) => c.off === 'none')
  if (!refs.length) return null
  const noise = allOnNoise(refs)
  const rows = abl.map((c) => {
    const total = groupCpu(c, 'app')
    const saved = c.off === 'none' ? null : noise.refMean - total.value
    return { cell: c, total, saved, aboveNoise: pastNoise(saved, noise) }
  })
  return { refs, ...noise, rows }
}

/** Several runs of the same grid (each a list of cells): every run's all-on windows pooled into one
 *  mean and spread, and per switched-off service its app total in each run (null where a run has no
 *  such window), their mean, its saving against the pooled mean, and whether that saving is larger
 *  than the pooled spread (null with fewer than MIN_NOISE_WINDOWS all-on windows in all). Null
 *  without an all-on window. */
function pooledAblation(runs) {
  const refs = runs.flatMap((cells, run) => cells.filter((c) => isAblation(c) && c.off === 'none').map((cell) => ({ run, cell })))
  if (!refs.length) return null
  const noise = allOnNoise(refs.map((r) => r.cell))
  const offs = []
  for (const cells of runs) for (const c of cells) if (isAblation(c) && c.off !== 'none' && !offs.includes(c.off)) offs.push(c.off)
  const rows = offs.map((off) => {
    const perRun = runs.map((cells) => { const c = cells.find((x) => isAblation(x) && x.off === off); return c ? groupCpu(c, 'app') : null })
    const mean = A.mean(perRun.filter(Boolean).map((g) => g.value))
    const saved = noise.refMean - mean
    return { off, runs: perRun, mean, saved, aboveNoise: pastNoise(saved, noise) }
  })
  return { refs, ...noise, rows }
}

/** The verdict a table shows for a saving. */
const verdictWord = (row) => (row.saved === null ? '-' : row.aboveNoise === null ? 'too few all-on windows for a noise figure' : row.aboveNoise ? (row.saved < 0 ? 'yes (it cost more off)' : 'yes') : 'no')

/** Main's CPU profile split: services, garbage collection, native ('(program)'), not attributed, as
 *  percents of the JS thread's busy time. */
function mainProfileSplit(p) {
  const busy = p.totalMs - p.idleMs
  const services = Object.values(p.byService || {}).reduce((s, v) => s + v, 0)
  const pct = (v) => (busy > 0 ? (v / busy) * 100 : null)
  return { busyMs: busy, servicesPct: pct(services), gcPct: pct(p.gcMs), programPct: pct(p.programMs), unattributedPct: pct(p.unattributedMs) }
}

/** The rows a cell is summarised by in the repeat table: the two totals, then each role. */
function cellFigures(cell) {
  const out = { 'App total': groupValue(cell, 'app'), 'Terminals total': groupValue(cell, 'terminals') }
  for (const r of cell.roles || []) if (groupOf(r.role)) out[roleLabel(r.role)] = cpuOf(cell, r.role).value
  for (const r of Object.keys(cell.appCpu || {})) if (groupOf(r) && !(roleLabel(r) in out)) out[roleLabel(r)] = cpuOf(cell, r).value
  return out
}

/** Per window tag and row, across several runs of the same grid (each a list of cells): every run's
 *  value, their mean and their spread (max - min). Only tags every run has. */
function repeatSpread(runs) {
  const tags = (runs[0] || []).map((c) => c.tag).filter((t) => runs.every((cells) => cells.some((c) => c.tag === t)))
  const rows = new Map()
  for (const tag of tags) {
    const figs = runs.map((cells) => cellFigures(cells.find((c) => c.tag === tag)))
    for (const label of Object.keys(figs[0])) {
      const values = figs.map((f) => f[label]).filter(Number.isFinite)
      if (!rows.has(label)) rows.set(label, {})
      rows.get(label)[tag] = { values, mean: A.mean(values), spread: values.length > 1 ? Math.max(...values) - Math.min(...values) : null }
    }
  }
  return { tags, rows: [...rows.entries()].map(([label, byTag]) => ({ label, byTag })) }
}

/** A main CPU profile's figures per second, for the probes: the JS thread's busy ms, each service's
 *  ms (0 for a service the profile has no time in) and the probe functions' inclusive ms. */
function profileRates(p, serviceIds = []) {
  if (!p || !p.main || !(p.main.totalMs > 0)) return {}
  const secs = p.main.totalMs / 1000
  const byService = Object.fromEntries(serviceIds.map((id) => [id, 0]))
  for (const [id, ms] of Object.entries(p.main.byService || {})) byService[id] = ms / secs
  const fn = (p.probeFunctions && p.probeFunctions.byName) || {}
  return {
    mainBusyPct: p.mainBusyPct,
    mainJsMsPerSec: (p.main.totalMs - p.main.idleMs) / secs,
    byServiceMsPerSec: byService,
    functionsMsPerSec: Object.fromEntries(Object.entries(fn).map(([k, v]) => [k, v.inclusiveMs / secs])),
  }
}

/** One window's probe figures (lib/probes.cjs windowFigures): the window record as run-matrix wrote
 *  it, its cell (CPU from the cycle counts or as marked, renderer metrics) and its profile. */
function cellProbeFigures(w, cell, profile, serviceIds = []) {
  const rp = (cell.roles || []).find((x) => x.role === 'renderer')
  return P.windowFigures(w, {
    cpu: { app: groupCpu(cell, 'app').value, main: cpuOf(cell, 'main').value, renderer: cpuOf(cell, 'renderer').value, gpu: cpuOf(cell, 'gpu').value },
    perf: cell.renderer,
    rendererPrivateMb: rp && Number.isFinite(rp.privateMb) ? rp.privateMb : null,
    profile: profileRates(profile, serviceIds),
  })
}

/** A time as ms since the epoch: a number as it is, a date string parsed (an older record). */
const msOf = (v) => (typeof v === 'number' ? v : Date.parse(v))

/** One results folder as cells, profiles and A/Bs (nothing written). */
function analyseFolder(dir, serviceMap, { functions = [] } = {}) {
  const record = JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8'))
  const sourcesFile = path.join(dir, 'main-sources.json')
  const topOf = fs.existsSync(sourcesFile) ? A.topLevelNamer(JSON.parse(fs.readFileSync(sourcesFile, 'utf8'))) : null
  const json = {
    dir, appVersion: record.options && record.options.appVersion, checkout: record.checkout || null, started: record.started, finished: record.finished,
    aborted: record.aborted || null, header: null, windows: [], profiles: [], ab: [], failed: failedRuns(record), cleanup: [],
    probes: !!(record.options && record.options.probes), label: record.label || null, app: record.app || null, load: (record.options && record.options.load) || null, probeSetup: [], starts: null,
    kind: runKind(record), machine: record.machine || null, processor: null, day: null, hooks: null,
  }
  // Each file is read once. The cycle counter's rate is one for the folder (one machine): the highest of the
  // sampler headers of every window's and A/B's sample file (A.cycleRate), read before any window is analysed.
  const jsonCache = new Map()
  const readJson = (file) => { if (!jsonCache.has(file)) jsonCache.set(file, JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))); return jsonCache.get(file) }
  const samplesCache = new Map()
  const readSamples = (file) => { if (!samplesCache.has(file)) samplesCache.set(file, A.parseSampleText(fs.readFileSync(path.join(dir, file), 'utf8'))); return samplesCache.get(file) }
  const sampleFiles = new Set()
  for (const runRec of record.runs) {
    if (runRec.kind === 'starts') continue
    for (const wref of runRec.windows) sampleFiles.add(readJson(wref.file).samples)
    for (const abRef of runRec.ab) sampleFiles.add(readJson(abRef.file).samples)
  }
  sampleFiles.delete(undefined)
  const rate = A.cycleRate([...sampleFiles].flatMap((file) => readSamples(file).headers))
  json.cycleRate = rate
  json.processor = processorOf(record, [...sampleFiles].flatMap((file) => readSamples(file).headers), rate)
  const raw = new Map()
  for (const runRec of record.runs) {
    json.cleanup.push({ id: runRec.id, stopWarning: runRec.stopWarning || null, stopNote: runRec.stopNote || null, treeAtStop: runRec.treeAtStop, leftovers: runRec.leftovers || [], freezes: runRec.freezes || null })
    if (json.probes && runRec.kind !== 'starts' && runRec.kind !== 'restore') json.probeSetup.push({ id: runRec.id, reactHook: runRec.reactHook || null, mainProbe: runRec.mainProbe === undefined ? null : runRec.mainProbe, bridge: runRec.bridge || null })
    // The hooks off/on pairs (OPT40 PR 8): a run of its own, read for what a hook event costs; its windows are in no other table.
    if (runRec.kind === 'hooks') {
      json.hooks = HP.hooksFigures(runRec, (tag) => { const ref = runRec.windows.find((x) => x.tag === tag); return ref ? readJson(ref.file) : null })
      continue
    }
    // The restore reading (2.1.3-beta.42, WAIT42 PR 7): a run of its own, read for the starts in flight, the memory peak and main's holds; no window.
    if (runRec.kind === 'restore') {
      if (runRec.restore) { try { const { raw, ...figures } = readJson(runRec.restore.file); json.restore = figures } catch (e) { json.restore = null; json.restoreError = e.message } }
      continue
    }
    if (runRec.kind === 'starts') {
      json.starts = { n: runRec.n, ...P.startSummary((runRec.starts || []).map((x) => x && x.figures)), errors: (runRec.starts || []).filter((x) => x && x.error).map((x) => `start ${x.i}: ${x.error}`) }
      continue
    }
    for (const wref of runRec.windows) {
      const w = readJson(wref.file)
      raw.set(w.tag, w)
      const ctx = contextOf(w, record)
      const parsed = readSamples(w.samples)
      const a = analyseSamples(parsed, ctx, record, runRec, { from: w.from, to: w.to }, rate.perSec)
      json.header = json.header || a.header
      const queryMs = A.mean(parsed.ticks.filter((t) => t.t >= w.from && t.t <= w.to).map((t) => Number(t.queryMs)))
      // The day's first reading names the processes of the app already running (holders, helper, terminals): the tree its process starts are counted under.
      const appPids = json.kind === 'day' ? appPidsOf(parsed, roleFunction(parsed, ctx, record, runRec)) : null
      json.windows.push({
        tag: w.tag, kind: w.kind || null, n: w.n, mode: w.mode, focus: w.focus || null, off: w.off, from: w.from, to: w.to,
        sessionsLive: sessionsLiveOf(a.roles),
        ...(appPids ? { appPids } : {}),
        roles: a.roles, appCpu: appCpu(w.mainStart, w.mainEnd, ctx), renderer: rendererDelta(w), services: serviceRows(w),
        sweeps: expectedSweeps(msOf(w.appStartedAt !== undefined ? w.appStartedAt : runRec.appStartedAt), w.from, w.to),
        queryMs, cyclesPerSec: (a.header && a.header.cyclesPerSec) || null,
        resources: (ok(w.mainEnd) && w.mainEnd.resources) || {}, mainMem: ok(w.mainEnd) && w.mainEnd.mem,
        framesMadePerSec: w.draw && w.draw.counts && w.draw.counts.kinds ? w.draw.counts.kinds.commit.perSec : null,
        framesDrawnPerSec: w.draw && w.draw.counts && w.draw.counts.kinds ? w.draw.counts.kinds.frames.perSec : null,
        page: w.renderer && w.renderer.end && w.renderer.end.page ? { terminals: w.renderer.end.page.terminals, runningTab: w.renderer.end.page.runningTab } : null,
        errors: runRec.errors,
      })
    }
    // The terminals part (lib/terminals.cjs): each run's one window read by its parts, or why it has none.
    if (runRec.kind === 'terminals') {
      const w = raw.get((runRec.windows[0] || {}).tag)
      const parsed = w && readSamples(w.samples)
      json.terminals = (json.terminals || []).concat({ n: runRec.n, errors: runRec.errors, ...(w ? TERM.reading(parsed, roleFunction(parsed, contextOf(w, record), record, runRec), w, rate.perSec, runRec.n) : { problems: [] }) })
    }
    for (const p of runRec.profiles) {
      const readProfile = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
      const mainProfile = p.main ? readProfile(p.main) : null
      const rendererProfile = p.renderer ? readProfile(p.renderer) : null
      const main = mainProfile ? A.attributeProfile(mainProfile, serviceMap, { topOf }) : null
      const renderer = rendererProfile ? A.attributeProfile(rendererProfile, { services: [] }, {}) : null
      const busyPct = (x) => (x && x.totalMs > 0 ? ((x.totalMs - x.idleMs) / x.totalMs) * 100 : null)
      let mainProcessCpu = null
      if (p.marks && fs.existsSync(path.join(dir, p.marks))) {
        const marks = JSON.parse(fs.readFileSync(path.join(dir, p.marks), 'utf8'))
        const cpu = appCpu(marks.mainStart, marks.mainEnd, C.contextFrom({}))
        mainProcessCpu = Number.isFinite(cpu.main) ? cpu.main : null
      }
      json.profiles.push({
        tag: p.tag, mainBusyPct: busyPct(main), rendererBusyPct: busyPct(renderer), mainProcessCpu, main, renderer,
        functions: functions.length ? { main: mainProfile ? A.functionTimes(mainProfile, functions) : null, renderer: rendererProfile ? A.functionTimes(rendererProfile, functions) : null } : null,
        probeFunctions: mainProfile ? A.functionTimes(mainProfile, PROBE_FUNCTIONS) : null,
      })
    }
    for (const abRef of runRec.ab) {
      const ab = readJson(abRef.file)
      if (!ab.result || ab.result.error || !ab.switchAt) { json.ab.push({ tag: ab.tag, error: (ab.result && ab.result.error) || 'no switch time' }); continue }
      const w = readJson(`window-${ab.tag}.json`)
      const m = ab.result.marks || {}
      const ctx = contextOf(w, record, [m.start, m.switch, m.back, m.end])
      const parsed = readSamples(ab.samples)
      json.ab.push({ tag: ab.tag, reduceMatched: ab.result.reduceMatched, parts: abParts(ab, parsed, ctx, record, runRec, rate.perSec) })
    }
  }
  // Every window's probe figures, once its profile (taken after it) is read.
  const serviceIds = (serviceMap.services || []).map((x) => x.id)
  for (const cell of json.windows) {
    const w = raw.get(cell.tag)
    cell.pageFocus = P.windowPageFocus(w)
    cell.probes = cellProbeFigures(w, cell, json.profiles.find((p) => p.tag === cell.tag), serviceIds)
  }
  if (json.kind === 'day') json.day = analyseDay(dir, record, json, raw)
  if (json.kind === 'drawing') json.drawing = analyseDrawing(record, json, raw)
  return { record, json }
}

/** The figures a drawing reading is judged by (lib/drawing.cjs FIGURES): the window's and the GPU process's processor, which
 *  together are the one a switch is judged on (draw), the window's counters, the counts of its short trace, the terminal
 *  output messages that reached the window (`rates`: lib/probes.cjs bridgeRates of the window's two readings) and the
 *  console hosts of the tabs. A window some of whose tabs had no live terminal gives no processor or memory figure, as in
 *  the table for stable. */
function drawingFigures(c, counts, rates = null) {
  const cpu = (role) => (tabsAllLive(c) ? cpuOf(c, role).value : null)
  const host = (c.roles || []).find((r) => r.role === 'pty-host')
  const rate = (key) => (rates && Number.isFinite(rates[key]) ? rates[key] : null)
  const [renderer, gpu] = [cpu('renderer'), cpu('gpu')]
  return {
    draw: Number.isFinite(renderer) && Number.isFinite(gpu) ? renderer + gpu : null, renderer, gpu, main: cpu('main'), app: appCpuValue(c),
    layouts: c.renderer ? c.renderer.layoutsPerSec : null, styles: c.renderer ? c.renderer.recalcStylesPerSec : null,
    commits: counts && counts.kinds ? counts.kinds.commit.perSec : null, frames: counts && counts.kinds ? counts.kinds.frames.perSec : null,
    arrivals: rate('dataCallsPerSessionPerSec'), gap1: rate('dataUnder1PerSessionPerSec'), gap4: rate('dataUnder4PerSessionPerSec'), gap17: rate('dataUnder17PerSessionPerSec'),
    hostMb: tabsAllLive(c) && c.n > 0 && host && Number.isFinite(host.privateMb) ? host.privateMb / c.n : null, hostCpu: cpu('pty-host'),
  }
}

/** A drawing run's readings (lib/drawing.cjs), one entry for each count of tabs. A window some of whose tabs had
 *  no live terminal gives no processor figure, as in the table for stable. */
function analyseDrawing(record, json, raw) {
  return (record.runs || []).filter((r) => r.kind === 'drawing').map((runRec) => {
    const cells = json.windows.filter((c) => c.kind === 'drawing' && c.n === runRec.n)
    const drawOf = (c) => (raw.get(c.tag) || {}).draw || {}
    const ratesOf = (c) => { const r = (raw.get(c.tag) || {}).renderer; return r && r.start && r.end ? P.bridgeRates(r.start.probes, r.end.probes) : null }
    const first = cells.length ? drawOf(cells[0]) : {}
    return {
      build: json.label || json.appVersion || 'this build', n: runRec.n,
      readings: cells.map((c) => ({ tag: c.tag, switch: drawOf(c).switch || null, figures: drawingFigures(c, drawOf(c).counts, ratesOf(c)) })),
      notApplied: runRec.notApplied || [], trace: first.trace || null, causes: first.causes || null, layers: first.layers || null,
      errors: [...(runRec.errors || []), ...cells.map((c) => drawOf(c).error).filter(Boolean)],
    }
  })
}

/** The day's figures (lib/probes.cjs dayFigures) from its analysed windows and their records, with the
 *  process-start trace the run kept (read when it is there). */
function analyseDay(dir, record, json, raw) {
  const runRec = (record.runs || []).find((r) => r.kind === 'day') || {}
  const readings = json.windows.map((cell) => {
    const w = raw.get(cell.tag) || {}
    return { tag: cell.tag, mode: cell.mode, from: cell.from, to: cell.to, tabsAll: tabsAllLive(cell), appPids: cell.appPids || [], privateMb: appPrivateMb(cell), heap: w.heap || null, log: w.log || null, mainEnd: w.mainEnd || null }
  })
  let starts = null
  if (runRec.startsTrace && fs.existsSync(path.join(dir, runRec.startsTrace))) starts = P.parseStartTrace(fs.readFileSync(path.join(dir, runRec.startsTrace), 'utf8'))
  const plan = ((record.plan || []).find((r) => r.kind === 'day') || { phases: [] }).phases
  const plannedBusy = plan.filter((p) => p.mode === 'busy').length || null
  return { ...P.dayFigures(readings, { starts, mainPid: runRec.appPid || null, plannedBusy }), errors: runRec.errors || [], startsError: runRec.startsError || null }
}

function rendererDelta(w) {
  const r = w.renderer
  if (!r || r.error || !r.start || !r.end) return null
  return A.perfMetricsDelta(r.start.metrics, r.end.metrics)
}

function serviceRows(w) {
  const s = w.renderer && w.renderer.end && w.renderer.end.page && w.renderer.end.page.services
  const s0 = w.renderer && w.renderer.start && w.renderer.start.page && w.renderer.start.page.services
  if (!Array.isArray(s)) return []
  const start = new Map((Array.isArray(s0) ? s0 : []).map((x) => [x.id, x]))
  const wall = (w.renderer.end.t - w.renderer.start.t) / 1000
  return s.map((x) => {
    const before = start.get(x.id)
    const files = (y) => (y && y.measured && Number.isFinite(y.measured.filesTouchedLastScan) ? y.measured.filesTouchedLastScan : null)
    return {
      id: x.id, state: x.state, host: x.host, pid: x.pid,
      eventsPerSec: before && Number.isFinite(x.eventsTotal) && Number.isFinite(before.eventsTotal) ? (x.eventsTotal - before.eventsTotal) / wall : null,
      measuredCpu: x.measured && Number.isFinite(x.measured.cpuPercent) ? x.measured.cpuPercent : null,
      filesLastScanStart: files(before), filesLastScan: files(x),
      stalls: x.mainLoopStallsLastMin,
    }
  })
}

/** The sentence that says which cycle rate a folder's CPU figures use, and why (A.cycleRate): the counter has one
 *  rate on a machine, and a window's own reading of it reads low when the machine was busy. */
function rateSentence(rate) {
  if (!rate || !rate.perSec) return "not measured (an older sampler), so CPU is Windows' tick-sampled time"
  const mc = (v) => A.fixed(v / 1e6, 0)
  if (rate.source === 'mhz') return `one rate for the whole folder: Windows reports ${rate.mhz} MHz and no window read within 2 % of it (the highest read ${mc(rate.highest)} million cycles a second, while the machine was busy), so the processor's own ${mc(rate.perSec)} million cycles a second is used`
  const which = rate.windows === 1 ? "the one window's reading" : `the highest of its ${rate.windows} windows' readings`
  const low = rate.lowest < rate.highest ? ` (the lowest read ${mc(rate.lowest)}, while the machine was busy)` : ''
  return `one rate for the whole folder: ${which}, ${mc(rate.perSec)} million cycles a second${low}${rate.mhz ? `; Windows reports ${rate.mhz} MHz` : ''}`
}

/** report.md for one folder. pooledWith: { runs, first } when it is one of several folders, whose
 *  ablation verdict the first folder's report gives once for all of them. */
function renderFolder(record, json, serviceMap, { functions = [], pooledWith = null } = {}) {
  const md = []
  const f0 = (v) => A.fixed(v, 0)
  const f1 = (v) => A.fixed(v, 1)
  const f2 = (v) => A.fixed(v, 2)
  const h = json.header || {}
  const co = json.checkout || {}
  md.push(`# Service overhead: AI Code Conductor ${json.appVersion || '(version not recorded)'}`)
  md.push('')
  md.push(`Measured ${new Date(record.started).toISOString().slice(0, 16).replace('T', ' ')} UTC on the Windows test VM: ${h.logicalCpus || '?'} logical CPUs, ${h.memMb || '?'} MB, ${h.os || '?'}. Harness at commit ${co.commit || '(not recorded)'}${co.changed ? ' with local changes' : ''}. The installed app ran in session 0 from SSH, on a README staging root, with the fake Claude CLI (scripts/readme-shots/stage/fake-claude.js).${json.aborted ? ` The run was cut short: ${json.aborted}.` : ''}`)
  md.push('')
  md.push(`CPU is a percent of ONE core (100 = one core busy all the time; the VM has ${h.logicalCpus || '?'}), the mean over each window, summed over every process of the row. ${CPU_NOTE} The sampler reads every ${h.intervalSec || '?'} s; its cycle counter: ${rateSentence(json.cycleRate)}. Idle: the fake CLIs rest at their prompt. Busy: each redraws a spinner every 120 ms and writes its status file every 2 s${json.load ? ` (with the probes' load knobs, ${json.load}, at their rates instead: "The beta.33 probes" below)` : ''}, and one transcript line per session is appended every ${(record.options && record.options.sidecarMs) || '?'} ms.`)
  md.push('')
  md.push('Caveats: session 0 forces DOM terminals (`--dom-terminals`) and the VM has no GPU (software GL), so renderer and GPU figures are not comparable to a desktop with WebGL terminals. The fake CLI is not Claude Code (no hook events, its own output rate), so read the numbers as relative between windows, not absolute. Defender is on but the VM does not reproduce desktop file churn; I/O ops/s (read + write operations, which include pipe and socket I/O, not only files) is the proxy.')
  md.push('')

  if (json.failed.length) {
    md.push('## Runs that failed')
    md.push('')
    md.push(A.markdownTable([
      { label: 'Run', align: 'left', get: (r) => r.id },
      { label: 'Windows measured', get: (r) => r.windows },
      { label: 'Errors', align: 'left', get: (r) => r.errors.join('; ') || '(none recorded)' },
    ], json.failed))
    md.push('')
  }

  const cells = json.windows
  const roleSet = new Set()
  for (const cell of cells) { for (const r of cell.roles) roleSet.add(r.role); for (const r of Object.keys(cell.appCpu || {})) roleSet.add(r) }
  const roles = [...roleSet].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b))
  const profileOf = (tag) => json.profiles.find((p) => p.tag === tag) || {}
  md.push('## CPU per process (mean, % of one core)')
  md.push('')
  const pivotCols = [{ label: 'Process', align: 'left', get: (r) => r.label }, ...cells.map((cell) => ({ label: cell.tag, get: (r) => r[cell.tag] }))]
  const row = (label, f) => ({ label, ...Object.fromEntries(cells.map((cell) => [cell.tag, f(cell)])) })
  const pivotRows = [
    row('**App total (Electron, helper, vision)**', (cell) => markGroup(groupCpu(cell, 'app'))),
    row('**Terminals total (shell, console host, CLI)**', (cell) => markGroup(groupCpu(cell, 'terminals'))),
    ...roles.map((role) => row(roleLabel(role), (cell) => markCpu(cpuOf(cell, role)))),
    row('Sessions live (CLIs running at once, fewest to most)', (cell) => sessionsLiveWord(cell)),
    row('Main JS thread busy % (CPU profile, where taken)', (cell) => f1(profileOf(cell.tag).mainBusyPct)),
    row('Renderer main thread busy % (CDP task time)', (cell) => f1(cell.renderer && cell.renderer.taskBusyPct)),
    row('Tokenomics full sweep in the window (estimated)', (cell) => sweepWord(cell.sweeps)),
  ]
  md.push(A.markdownTable(pivotCols, pivotRows))
  md.push('')
  md.push(CPU_NOTE + ' The sweep row is estimated from the worker\'s 5-minute schedule and the app\'s start (yes: inside the window; edge: it may fall at either end).')
  md.push('')

  md.push('## Each window')
  for (const cell of cells) {
    md.push('')
    md.push(`### ${cell.tag} (N=${cell.n}, ${cell.mode}${cell.off !== 'none' ? `, ${cell.off} off` : ''})`)
    md.push('')
    const rowsOf = [...cell.roles]
    for (const r of Object.keys(cell.appCpu || {})) if (!rowsOf.some((x) => x.role === r)) rowsOf.push({ role: r })
    rowsOf.sort(byRoleOrder)
    md.push(A.markdownTable([
      { label: 'Process', align: 'left', get: (r) => roleLabel(r.role) },
      { label: 'Count', get: (r) => r.processes },
      { label: 'CPU %', get: (r) => markCpu(cpuOf(cell, r.role)) },
      { label: 'p95 %', get: (r) => (Number.isFinite(r.cpuP95) ? f2(r.cpuP95) + (r.cpuSource === 'cycles' ? '' : MARK.windows) : '-') },
      { label: 'App figure %', get: (r) => (isElectronRole(r.role) && cell.appCpu ? f2(cell.appCpu[r.role]) : '') },
      { label: 'Windows tick %', get: (r) => f2(r.cpuTickMean) },
      { label: 'Private MB', get: (r) => f0(r.privateMb) },
      { label: 'I/O ops/s', get: (r) => f1(r.ioOpsPerSec) },
      { label: 'Handles', get: (r) => f0(r.handles) },
      { label: 'Threads', get: (r) => f0(r.threads) },
    ], rowsOf))
    const r = cell.renderer
    const notes = []
    if (r) notes.push(`renderer: main thread busy ${f1(r.taskBusyPct)} % (script ${f1(r.scriptBusyPct)} %), ${f1(r.layoutsPerSec)} layouts/s, ${f1(r.recalcStylesPerSec)} style recalcs/s, JS heap ${f0(r.heapMb)} MB, ${f0(r.nodes)} DOM nodes`)
    if (cell.page) notes.push(`page: ${cell.page.terminals} terminals, Running tab "${cell.page.runningTab}"`)
    if (cell.mainMem) notes.push(`main JS heap ${f0(cell.mainMem.heapUsedMb)} MB`)
    notes.push(`Tokenomics full sweep: ${cell.sweeps.length ? cell.sweeps.map((s) => `walk ${s.k} ${s.where === 'in' ? 'inside' : 'possibly at an end'}, ${f0((s.earliest - cell.from) / 1000)} to ${f0((s.latest - cell.from) / 1000)} s into the window`).join('; ') : 'none expected'}`)
    if (Number.isFinite(cell.queryMs)) notes.push(`the sampler's process query took ${f0(cell.queryMs)} ms on average (each row is stamped at its middle)`)
    md.push('')
    md.push(notes.join('; ') + '.')
    const svc = cell.services.filter((s) => s.id)
    if (svc.length) {
      md.push('')
      md.push(A.markdownTable([
        { label: 'Services row', align: 'left', get: (s) => s.id },
        { label: 'State', align: 'left', get: (s) => s.state },
        { label: 'Host', align: 'left', get: (s) => s.host },
        { label: 'Events/s', get: (s) => A.fixed(s.eventsPerSec, 2) },
        { label: 'Own CPU figure %', get: (s) => f1(s.measuredCpu) },
        { label: 'Files last scan (start, end)', get: (s) => (s.filesLastScan === null && s.filesLastScanStart === null ? '-' : `${s.filesLastScanStart === null ? '-' : s.filesLastScanStart}, ${s.filesLastScan === null ? '-' : s.filesLastScan}`) },
        { label: 'Main stalls/min', get: (s) => s.stalls },
      ], svc))
    }
    if (cell.errors && cell.errors.length) { md.push(''); md.push('Errors in this run: ' + cell.errors.join('; ')) }
  }

  if (json.profiles.length) {
    md.push('')
    md.push('## Main process by service (CPU profile)')
    md.push('')
    md.push('The profile covers main\'s JavaScript thread only. The rest of the main process\'s CPU (Chromium\'s browser-process threads for I/O, IPC and the thread pool, and any Node worker threads) is not attributed by this harness. Each heading gives the whole process\'s CPU in the window before the profile next to the thread\'s busy share in the profile, and the whole process\'s CPU while it was profiled, which includes the profiler\'s own sampling.')
    const label = (id) => ((serviceMap.services || []).find((s) => s.id === id) || {}).label || id
    for (const p of json.profiles) {
      if (!p.main) continue
      const busy = p.main.totalMs - p.main.idleMs
      const secs = p.main.totalMs / 1000
      const split = mainProfileSplit(p.main)
      const before = cells.find((c) => c.tag === p.tag)
      md.push('')
      md.push(`### ${p.tag}: main process ${before ? markCpu(cpuOf(before, 'main')) : '-'} % of a core in the window; its JS thread ${f1(p.mainBusyPct)} % busy in the profile (${f1(busy / secs)} ms per second; the whole process read ${f2(p.mainProcessCpu)} % while profiled, the profiler included)`)
      md.push('')
      md.push(`Of the JS thread's busy time: services ${f1(split.servicesPct)} %, garbage collection ${f1(split.gcPct)} %, native outside JS ${f1(split.programPct)} %, not attributed ${f1(split.unattributedPct)} %.`)
      md.push('')
      const rows = Object.entries(p.main.byService).map(([id, ms]) => ({ id, ms }))
      rows.push({ id: '(not attributed)', ms: p.main.unattributedMs }, { id: '(garbage collection)', ms: p.main.gcMs }, { id: '(program: native, outside JS)', ms: p.main.programMs })
      rows.sort((a, b) => b.ms - a.ms)
      md.push(A.markdownTable([
        { label: 'Service', align: 'left', get: (x) => label(x.id) },
        { label: 'ms per s', get: (x) => A.fixed(x.ms / secs, 2) },
        { label: '% of the JS thread busy', get: (x) => f1(busy > 0 ? (x.ms / busy) * 100 : null) },
      ], rows))
      md.push('')
      md.push('Top frames not attributed: ' + (p.main.topUnattributed.slice(0, 8).map((f) => `${f.frame} (${f0(f.ms)} ms)`).join('; ') || 'none') + '.')
    }
    md.push('')
    md.push('## Renderer CPU profile: top self time')
    for (const p of json.profiles) {
      if (!p.renderer) continue
      const secs = p.renderer.totalMs / 1000
      md.push('')
      md.push(`### ${p.tag}: busy ${f1(p.rendererBusyPct)} % of the thread (GC ${A.fixed(p.renderer.gcMs / secs, 1)} ms/s, native ${A.fixed(p.renderer.programMs / secs, 1)} ms/s)`)
      md.push('')
      md.push(A.markdownTable([
        { label: 'Frame', align: 'left', get: (x) => x.frame },
        { label: 'ms per s', get: (x) => A.fixed(x.ms / secs, 2) },
      ], p.renderer.topSelf.slice(0, 12)))
    }
    if (functions.length) {
      md.push('')
      md.push(`## Named functions (--functions)`)
      md.push('')
      const fnRows = []
      for (const p of json.profiles) for (const which of ['renderer', 'main']) {
        const t = p.functions && p.functions[which]
        if (!t) continue
        for (const name of functions) fnRows.push({ tag: p.tag, which, name, secs: t.totalMs / 1000, ...t.byName[name] })
      }
      md.push(A.markdownTable([
        { label: 'Profile', align: 'left', get: (x) => `${x.tag} ${x.which} (${f0(x.secs)} s)` },
        { label: 'Function', align: 'left', get: (x) => x.name },
        { label: 'Self ms', get: (x) => f1(x.selfMs) },
        { label: 'Inclusive ms', get: (x) => f1(x.inclusiveMs) },
        { label: 'Self ms per s', get: (x) => f2(x.secs > 0 ? x.selfMs / x.secs : null) },
        { label: 'Inclusive ms per s', get: (x) => f2(x.secs > 0 ? x.inclusiveMs / x.secs : null) },
      ], fnRows))
    }
  }

  if (json.ab.length) {
    md.push('')
    md.push('## Always-on animations: prefers-reduced-motion A/B/A')
    md.push('')
    const abRows = json.ab.filter((x) => !x.error).flatMap((x) => x.parts.map((p) => ({ tag: x.tag, ...p })))
    md.push(A.markdownTable([
      { label: 'Window', align: 'left', get: (x) => x.tag },
      { label: 'Part', align: 'left', get: (x) => x.name + (x.valid ? '' : ' (not valid: the page did not take reduce)') },
      { label: 'Renderer CPU %', get: (x) => markCpu(x.rendererCpu) },
      { label: 'GPU CPU %', get: (x) => markCpu(x.gpuCpu) },
      { label: 'Main CPU %', get: (x) => markCpu(x.mainCpu) },
      { label: 'Renderer thread busy %', get: (x) => f1(x.renderer && x.renderer.taskBusyPct) },
      { label: 'Style recalcs/s', get: (x) => f1(x.renderer && x.renderer.recalcStylesPerSec) },
    ], abRows))
    md.push('')
    md.push('Each part is cut by its own times; a sampler interval that spans a switch belongs to neither part. The two as-is parts bracket the reduced one, so drift over the parts shows as a difference between them.')
    for (const x of json.ab.filter((y) => y.error)) md.push(`\n${x.tag}: A/B failed (${x.error}).`)
  }

  const abl = ablationSummary(cells)
  if (abl) {
    // With several folders the verdict is read once, against every folder's all-on windows together.
    const pooled = pooledWith && pooledWith.runs > 1
    md.push('')
    md.push(`## Ablations (N=${abl.refs[0].n} busy, one service switched off per run)`)
    md.push('')
    md.push(A.markdownTable([
      { label: 'Run', align: 'left', get: (x) => (x.cell.off === 'none' ? `all services on (${x.cell.tag})` : `${x.cell.off} off`) },
      { label: 'App total CPU %', get: (x) => markGroup(x.total) },
      { label: pooled ? 'Saved vs this folder\'s all on' : 'Saved vs all on', get: (x) => (x.saved === null ? '-' : f2(x.saved)) },
      ...(pooled ? [] : [{ label: 'Outside the all-on spread', align: 'left', get: (x) => verdictWord(x) }]),
      { label: 'Main %', get: (x) => markCpu(cpuOf(x.cell, 'main')) },
      { label: 'Renderer %', get: (x) => markCpu(cpuOf(x.cell, 'renderer')) },
      { label: 'GPU %', get: (x) => markCpu(cpuOf(x.cell, 'gpu')) },
    ], abl.rows))
    md.push('')
    const n = abl.totals.length
    const here = n === 1 ? 'One all-on window' : `The ${n} all-on windows average ${f2(abl.refMean)} and differ by ${f2(abl.spread)}`
    md.push(pooled
      ? `${here} in this folder. Whether a saving clears the noise is read once, against the all-on windows of all ${pooledWith.runs} folders together: see "Ablations across the ${pooledWith.runs} runs" in the report of ${pooledWith.first}.`
      : abl.enough
        ? `${here}: a saving no larger than that is within the noise.`
        : `${here}: too few all-on windows for a noise figure (at least ${MIN_NOISE_WINDOWS}; two can agree by chance). Run the grid again and give report.cjs both results folders.`)
  }

  if (json.probes) md.push(...renderProbes(json))

  if (json.cleanup.length) md.push(...renderCleanup(json.cleanup))
  return md
}

/** "Clean-up between runs": how each run's app was stopped, what was left,
 *  and (2.1.3-beta.34) the freezes the app recorded during the run
 *  (lib/freezes.cjs; a dash for a run recorded before the count existed). */
function renderCleanup(cleanup) {
  return ['', '## Clean-up between runs', '', A.markdownTable([
    { label: 'Run', align: 'left', get: (c) => c.id },
    { label: 'launch.js stop', align: 'left', get: (c) => c.stopWarning || c.stopNote || 'ended the app' },
    { label: 'App processes recorded before the stop', get: (c) => (Number.isFinite(c.treeAtStop) ? c.treeAtStop : '-') },
    { label: 'Left after the stop and ended by the harness', align: 'left', get: (c) => (c.leftovers || []).map((l) => `${l.name} ${l.pid} (${l.outcome})`).join(', ') || 'none' },
    { label: 'Freezes', align: 'left', get: (c) => freezeCell(c.freezes) },
  ], cleanup)]
}

/** A figure as its table shows it: its decimals, or '-' when there is none. */
const figure = (v, digits) => A.fixed(v, digits)

/** "The beta.33 probes" for one folder: every figure per window, the cold starts and what the
 *  probes could not install. */
function renderProbes(json) {
  const md = ['', '## The beta.33 probes', '']
  const app = json.app || {}
  md.push(`Build ${app.productVersion || json.appVersion || '(version not recorded)'}${json.label ? ` (${json.label})` : ''}${app.exe ? `, ${path.basename(app.exe)}` : ''}. Fake CLI load: ${json.load || 'off'}. Each column is one window; a dash is a figure the window has no reading for (a counter that went back, a probe not installed, no profile at that window). CPU is % of one core, as above.`)
  md.push('')
  const cells = json.windows.filter((c) => c.probes)
  md.push(A.markdownTable([
    { label: 'Figure', align: 'left', get: (r) => r.label },
    ...cells.map((c) => ({ label: c.tag, get: (r) => figure(c.probes[r.key], r.digits) })),
  ], P.FIGURES.map(([key, label, digits]) => ({ key, label, digits }))))
  if (cells.length) {
    md.push('')
    md.push('### The page\'s focus in each window')
    md.push('')
    md.push('Whether the page had focus (`document.hasFocus()`), then its motion mark (`data-window-motion`: `unfocused` or `hidden` where the page pauses its always-on motion, since beta.32). The VM runs the app in session 0, where its window never has the input focus: a window that does not emulate focus is measured with the page unfocused, so its renderer and GPU figures are an unfocused window\'s, not the focused cost. Only the focused window emulates focus, held from its settle to the end of its frames; it held only if the page still read focused as the hold was let go.')
    md.push('')
    const pf = (c) => c.pageFocus || {}
    md.push(A.markdownTable([
      { label: 'Page focus', align: 'left', get: (r) => r.label },
      ...cells.map((c) => ({ label: c.tag, get: (r) => r.get(pf(c)) })),
    ], [
      { label: 'At the window\'s start', get: (x) => P.focusWord(x.start) },
      { label: 'At the window\'s end', get: (x) => P.focusWord(x.end) },
      { label: 'As the frame trace started', get: (x) => P.focusWord(x.framesStart) },
      { label: 'As the frame trace ended', get: (x) => P.focusWord(x.framesEnd) },
      { label: 'Focus emulation held', get: (x) => P.holdWord(x) },
    ]))
  }
  const setup = (json.probeSetup || []).filter((x) => !x.reactHook || x.reactHook.error || !x.reactHook.react || (x.mainProbe && x.mainProbe.error) || (x.bridge && x.bridge.error))
  if (setup.length) {
    md.push('')
    md.push('Probes not (fully) installed: ' + setup.map((x) => `${x.id}: ${[!x.reactHook ? 'no React hook' : x.reactHook.error ? `React hook ${x.reactHook.error}` : !x.reactHook.react ? 'React hook absent after the reload' : '', x.mainProbe && x.mainProbe.error ? `main ${x.mainProbe.error}` : '', x.bridge && x.bridge.error ? `bridge ${x.bridge.error}` : ''].filter(Boolean).join(', ')}`).join('; ') + '.')
  }
  if (json.starts) {
    const st = json.starts
    md.push('')
    md.push(`### Cold starts (N=${st.n} sessions saved, none resumed)`)
    md.push('')
    md.push(A.markdownTable([
      { label: 'Start', align: 'left', get: (x) => x.label },
      { label: 'Process start to window shown, ms', get: (x) => figure(x.shownMs, 0) },
      { label: 'Already shown at the first poll, by ms', get: (x) => figure(x.shownMs === null ? x.shownByMs : null, 0) },
      { label: 'Timed from', align: 'left', get: (x) => x.source || '-' },
      { label: 'Poll resolution, ms', get: (x) => figure(x.resolutionMs, 0) },
      { label: 'reg.exe in the first 20 s', get: (x) => figure(x.regSpawns, 0) },
      { label: 'All children in the first 20 s', get: (x) => figure(x.children, 0) },
      { label: 'Start trace', align: 'left', get: (x) => x.traceSource || '-' },
    ], [...st.each.map((x, i) => ({ label: String(i + 1), ...x })), { label: '**median**', shownMs: st.shownMsMedian, regSpawns: st.regSpawnsMedian, children: st.childrenMedian }]))
    if (st.shownUnmeasured) { md.push(''); md.push(`${st.shownUnmeasured} of the ${st.starts} starts found the window already shown at their first poll (main's inspector answered only after it showed): their time is only a bound, and the median leaves them out.`) }
    if (st.errors.length) { md.push(''); md.push('Starts that failed: ' + st.errors.join('; ') + '.') }
  }
  if (json.hooks) md.push(...hooksSection(json.hooks))
  return md
}

/** The waits of an event at the CLI as a sentence part: "program 20 and 31 ms (130 events); shell 38 and 61 ms (80 events)", or not measured where there are none. */
function waitText(waits) {
  const parts = Object.entries(waits || {}).map(([route, w]) => `${route} ${w.p50} and ${w.p95} ms (${w.n} events)`)
  return parts.length ? parts.join('; ') : 'not measured'
}

/** The tabs the hooks run of the builds had: "10", or "4 or 10" where two runs differ; the plan's ten where no build has one. */
function hookTabs(builds) {
  const ns = [...new Set(builds.flatMap((b) => (b.hooks || []).map((h) => (h ? h.n : null))).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
  return ns.length ? ns.join(' or ') : '10'
}

/** The hooks off/on pairs of one folder (a run of its own): each pair's busy cores of the whole machine with the events held and sent, and what the events cost. */
function hooksSection(h) {
  const rows = h.pairs.map((p, i) => ({ label: i === 0 ? 'off then on' : 'on then off (turned round)', p }))
  const md = ['', `### Hook events (N=${h.n} working tabs, ${h.rate === null ? 'hook events at a rate that was not read,' : `${h.rate} hook events a second each`} in the hooks on windows)`, '']
  md.push(A.markdownTable([
    { label: 'Pair', align: 'left', get: (r) => r.label },
    { label: 'Machine busy, hooks held (cores)', get: (r) => (r.p ? figure(r.p.coresOff, 2) : 'not measured') },
    { label: 'Machine busy, hooks sent (cores)', get: (r) => (r.p ? figure(r.p.coresOn, 2) : 'not measured') },
    { label: 'Hook events a second sent', get: (r) => (r.p && r.p.eventsPerSec !== null ? figure(r.p.eventsPerSec, 2) : 'not measured') },
    { label: 'Processor seconds an hour', get: (r) => (r.p ? figure(r.p.secPerHour, 0) : 'not measured') },
    { label: 'Milliseconds an event', get: (r) => (r.p && r.p.msPerEvent !== null ? figure(r.p.msPerEvent, 1) : 'not measured') },
  ], rows))
  md.push('', `Windows of ${h.windowSec === null ? 'an unread length' : `about ${figure(h.windowSec, 0)} s`} on a machine of ${h.cpus === null ? 'an unread number of' : h.cpus} logical CPUs; Windows Defender's live check was ${h.defender === true ? 'on' : h.defender === false ? 'off' : 'not read'}. A pair that could not be read is left out, and where none could the cell says not measured.`)
  md.push('', `Wait of an event at the stand-in CLI, from the start of its hook process to its end, middle and 95th percentile (the hooks on windows): ${waitText(h.waits)}.`)
  return md
}

/** The before and after builds' probes side by side (two analysed folders' json). */
function compareFolders(before, after) {
  const cells = (j) => j.windows.filter((c) => c.probes).map((c) => ({ tag: c.tag, figures: c.probes }))
  const windows = P.compareRows(cells(before), cells(after))
  const sb = before.starts
  const sa = after.starts
  const starts = sb || sa
    ? [['shownMsMedian', 'Process start to window shown, ms (median)', 0], ['shownUnmeasured', 'Starts with the window already shown at the first poll (a bound only, not in the median)', 0], ['regSpawnsMedian', 'reg.exe in the first 20 s (median)', 0], ['childrenMedian', 'All children in the first 20 s (median)', 0]]
      .map(([key, label, digits]) => ({ key, label, digits, before: sb ? sb[key] : null, after: sa ? sa[key] : null, ...P.change(sb ? sb[key] : null, sa ? sa[key] : null) }))
    : []
  const side = (j) => ({ dir: j.dir, label: j.label, version: (j.app && j.app.productVersion) || j.appVersion || null, load: j.load, starts: j.starts ? j.starts.starts : 0 })
  // The page's focus at each window's start and as its frames started, where the builds differ:
  // a figure measured focused on one side and unfocused on the other does not compare.
  const focusOf = (j) => new Map(j.windows.filter((c) => c.probes).map((c) => { const f = c.pageFocus || {}; return [c.tag, `${P.focusWord(f.start)}${f.framesStart ? `; frames ${P.focusWord(f.framesStart)}` : ''}`] }))
  const fb = focusOf(before)
  const fa = focusOf(after)
  const focusDiffers = [...fb.keys()].filter((t) => fa.has(t) && fb.get(t) !== fa.get(t)).map((tag) => ({ tag, before: fb.get(tag), after: fa.get(tag) }))
  // A focus hold that did not hold, in either build: that window's figures are not the focused
  // cost even when both builds lost it the same way, which focusDiffers cannot see.
  const holdOf = (j) => new Map(j.windows.filter((c) => c.probes).map((c) => [c.tag, c.pageFocus || {}]))
  const hb = holdOf(before)
  const ha = holdOf(after)
  const focusNotHeld = [...new Set([...hb.keys(), ...ha.keys()])].filter((t) => (hb.get(t) || {}).held === false || (ha.get(t) || {}).held === false).map((tag) => ({ tag, before: P.holdWord(hb.get(tag)), after: P.holdWord(ha.get(tag)) }))
  return { before: side(before), after: side(after), windows, starts, focusDiffers, focusNotHeld }
}

/** compare.md: the side-by-side tables. */
function renderCompare(c) {
  const name = (s, d) => `${s.label || d} ${s.version || '(version not recorded)'}`
  const b = name(c.before, 'before')
  const a = name(c.after, 'after')
  const pct = (r) => (r.pct === null ? '-' : `${r.pct > 0 ? '+' : ''}${A.fixed(r.pct, 0)} %`)
  const md = [`# The beta.33 probes: ${b} against ${a}`, '']
  md.push(`Before: ${path.basename(c.before.dir || '')} (load ${c.before.load || 'off'}). After: ${path.basename(c.after.dir || '')} (load ${c.after.load || 'off'}). Lower is better for every figure but "Renderer data calls per main PTY chunk", which says how main's output reaches the renderer. A change is read against the noise: run each build twice and give report.cjs both folders for the spread.`)
  if (c.before.load !== c.after.load) md.push('', `**The two runs had different fake CLI load (${c.before.load || 'off'} against ${c.after.load || 'off'}): their figures do not compare.**`)
  if ((c.focusDiffers || []).length) md.push('', `**The page's focus (has focus, motion mark) differed between the builds: ${c.focusDiffers.map((f) => `${f.tag} before ${f.before}, after ${f.after}`).join('; ')}. Their renderer, GPU and frame figures there do not compare.**`)
  if ((c.focusNotHeld || []).length) md.push('', `**The focus emulation did not hold through ${c.focusNotHeld.map((f) => `${f.tag} (held: before ${f.before}, after ${f.after})`).join('; ')}. The renderer, GPU and frame figures there are not the focused cost.**`)
  const tags = [...new Set(c.windows.rows.map((r) => r.tag))]
  for (const tag of tags) {
    md.push('', `## ${tag}`, '')
    md.push(A.markdownTable([
      { label: 'Figure', align: 'left', get: (r) => r.label },
      { label: b, get: (r) => figure(r.before, r.digits) },
      { label: a, get: (r) => figure(r.after, r.digits) },
      { label: 'Change', get: (r) => (r.diff === null ? '-' : `${r.diff > 0 ? '+' : ''}${A.fixed(r.diff, r.digits)}`) },
      { label: 'Change %', get: pct },
    ], c.windows.rows.filter((r) => r.tag === tag)))
  }
  if (c.starts.length) {
    md.push('', '## Cold starts', '')
    md.push(A.markdownTable([
      { label: 'Figure', align: 'left', get: (r) => r.label },
      { label: b, get: (r) => figure(r.before, r.digits) },
      { label: a, get: (r) => figure(r.after, r.digits) },
      { label: 'Change', get: (r) => (r.diff === null ? '-' : `${r.diff > 0 ? '+' : ''}${A.fixed(r.diff, r.digits)}`) },
      { label: 'Change %', get: pct },
    ], c.starts))
  }
  if (c.windows.onlyBefore.length || c.windows.onlyAfter.length) md.push('', `Windows only one build has: ${[...c.windows.onlyBefore.map((t) => `${t} (before)`), ...c.windows.onlyAfter.map((t) => `${t} (after)`)].join(', ')}.`)
  return md
}

/** The spread table for several folders' cells. */
function renderSpread(folders) {
  const sp = repeatSpread(folders.map((f) => f.json.windows))
  const md = ['', `## The same grid run ${folders.length} times: mean and spread per cell`, '']
  md.push(`Each cell is the mean of the runs (% of one core), then in brackets the spread between them (largest minus smallest), which is the noise a difference between cells is read against. Runs: ${folders.map((f) => `${path.basename(f.json.dir)} at ${(f.json.checkout && f.json.checkout.commit) || '?'}`).join('; ')}.`)
  md.push('')
  md.push(A.markdownTable([
    { label: 'Process', align: 'left', get: (r) => r.label },
    ...sp.tags.map((t) => ({ label: t, get: (r) => (r.byTag[t] ? `${A.fixed(r.byTag[t].mean, 2)} (${A.fixed(r.byTag[t].spread, 2)})` : '-') })),
  ], sp.rows))
  const p = pooledAblation(folders.map((f) => f.json.windows))
  if (p) {
    const f2 = (v) => A.fixed(v, 2)
    const names = folders.map((f) => path.basename(f.json.dir))
    md.push('', `## Ablations across the ${folders.length} runs (N=${p.refs[0].cell.n} busy)`, '')
    md.push(`Every folder's all-on windows together: ${p.refs.map((r) => `${markGroup(groupCpu(r.cell, 'app'))} (${names[r.run]} ${r.cell.tag})`).join(', ')}. They average ${f2(p.refMean)}${p.spread === null ? '' : ` and differ by ${f2(p.spread)}`}: ${p.enough ? 'a saving no larger than that is within the noise' : `too few all-on windows for a noise figure (at least ${MIN_NOISE_WINDOWS})`}. Each service's app total is the mean of its runs, and its saving is read against that average.`)
    md.push('')
    md.push(A.markdownTable([
      { label: 'Switched off', align: 'left', get: (x) => x.off },
      ...names.map((name, i) => ({ label: `App total % (${name})`, get: (x) => (x.runs[i] ? markGroup(x.runs[i]) : '-') })),
      { label: 'Mean', get: (x) => f2(x.mean) },
      { label: 'Saved vs all on', get: (x) => f2(x.saved) },
      { label: 'Outside the all-on spread', align: 'left', get: (x) => verdictWord(x) },
    ], p.rows))
  }
  return md
}

// ---- The stable-notes table (--builds) ----

/** The app's CPU in a window, % of one core, or null when the window gave none (never 0 for a window
 *  that has no process figure). */
function appCpuValue(cell) {
  if (!cell || !tabsAllLive(cell)) return null
  const g = groupCpu(cell, 'app')
  return g.sources.length ? g.value : null
}

/** The app's private memory in a window, MB, summed over its own processes (the terminals are not the
 *  app's); null when no role of the app has a reading. */
function appPrivateMb(cell) {
  if (!cell) return null
  const mbs = (cell.roles || []).filter((r) => groupOf(r.role) === 'app' && Number.isFinite(r.privateMb)).map((r) => r.privateMb)
  return mbs.length ? mbs.reduce((a, b) => a + b, 0) : null
}

/** The runs' values as { runs, mean, spread (largest minus smallest, null for one) }; null when none is a number. */
function summarise(values) {
  const v = (values || []).filter(Number.isFinite)
  if (!v.length) return null
  return { runs: v.length, mean: A.mean(v), spread: v.length > 1 ? Math.max(...v) - Math.min(...v) : null }
}

const SPREAD_LIMIT = 0.25
/** The spread is a quarter of the mean or more: the figure is not to be quoted. */
const tooNoisy = (s) => !!s && s.spread !== null && s.mean !== 0 && s.spread >= Math.abs(s.mean) * SPREAD_LIMIT

const windowOf = (json, tag) => ((json && json.windows) || []).find((c) => c.tag === tag)
/** A run's day, unless it lost tabs: with fewer CLIs than tabs it is not the day it claims to be, and would read as a saving. */
const dayOf = (j) => (j && j.day && !(j.day.tabsLost || []).length ? j.day : null)
const workingReadings = (day) => ((day && day.readings) || []).filter((r) => r.mode === 'busy')
/** The rows of the table and of the lines beside it: where each run's value comes from. */
const STABLE_ROWS = Object.freeze([
  { key: 'cpuRest', label: 'Processor at rest, 10 tabs open (% of one core, the app)', digits: 1, from: 'probes', get: (j) => appCpuValue(windowOf(j, 'n10-idle')) },
  { key: 'cpu10', label: 'Processor with 10 working tabs (% of one core, the app)', digits: 1, from: 'probes', get: (j) => appCpuValue(windowOf(j, 'n10-busy')) },
  { key: 'cpu25', label: 'Processor with 25 working tabs (% of one core, the app)', digits: 1, from: 'probes', get: (j) => appCpuValue(windowOf(j, 'n25-busy')) },
  // The hooks off/on pairs: the whole machine's busy time with hooks on less hooks off, ten working tabs at HOOKS_RATE hook events a second each. A pair whose window
  // gave no reading is not measured, never 0.
  { key: 'hookCpu', label: 'Processor seconds an hour for hook events (the whole machine, {tabs} working tabs)', digits: 0, from: 'hooks', pairs: (h) => h.pairs.map((p) => (p ? p.secPerHour : null)) },
  { key: 'hookMs', label: 'Milliseconds of processor a hook event costs (the whole machine)', digits: 1, from: 'hooks', pairs: (h) => h.pairs.map((p) => (p ? p.msPerEvent : null)) },
  { key: 'memStart', label: 'Memory after start (private MB, the app)', digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).startMb : null) },
  { key: 'memEnd', label: 'Memory after the day (private MB, the app)', digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).endMb : null) },
  { key: 'mbPerHour', label: 'MB an hour from minute 30 to the end of the day', digits: 1, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).mbPerHour : null) },
  { key: 'logPerHour', label: 'Lines added to app.log an hour', digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).logLinesPerHour : null) },
  { key: 'filePerHour', label: 'File calls an hour', digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).fileCallsPerHour : null) },
])
/** How often the window draws: counts, not times, so they do not depend on the runner's processor and a build is
 *  held to them from one dispatch to the next. A frame made is one the window's main thread committed; a frame drawn
 *  one whose picture changed. Both: 2.1.2 makes a frame on every refresh with ten working tabs and draws 37 of them
 *  (run 50152256698), so frames made alone would not tell it from a build that draws them all. */
const drawCell = (j, tag, get) => { const c = windowOf(j, tag); return c && tabsAllLive(c) ? get(c) : null }
const DRAW_ROWS = Object.freeze([1, 10].flatMap((n) => [
  { key: `frames${n}`, label: `Frames the window makes a second, ${n} working tab${n === 1 ? '' : 's'}`, digits: 1, from: 'probes', get: (j) => drawCell(j, `n${n}-busy`, (c) => c.framesMadePerSec) },
  { key: `drawn${n}`, label: `Frames the window draws a second, ${n} working tab${n === 1 ? '' : 's'}`, digits: 1, from: 'probes', get: (j) => drawCell(j, `n${n}-busy`, (c) => c.framesDrawnPerSec) },
  { key: `layouts${n}`, label: `Layouts a second, ${n} working tab${n === 1 ? '' : 's'}`, digits: 1, from: 'probes', get: (j) => drawCell(j, `n${n}-busy`, (c) => (c.renderer ? c.renderer.layoutsPerSec : null)) },
]))
/** A build draws more than the one it is held against when a count is over it by a tenth and by two a second, and by
 *  more than the spread of either build's runs (a figure that comes and goes by that much does not tell a build from
 *  another). It is held against 2.1.2 when that is in the table, wherever it stands, else against the first build. */
const DRAWS_MORE = Object.freeze({ share: 1.1, perSec: 2 })
const DRAW_BASELINE = '2.1.2'
/**
 * The guard over the counts of a table: { against, more, unread, judged }. `more` is each count of a build that is over
 * the one it is held against; `unread` is each row some build has no reading for (its builds named): a pair with a
 * missing side is not judged, which is not the same as drawing no more; `judged` is how many pairs were.
 */
function drawGuard(rows, builds) {
  const found = builds.findIndex((b) => b.label === DRAW_BASELINE || b.version === DRAW_BASELINE)
  const at = found < 0 ? 0 : found
  const more = []
  const unread = []
  let judged = 0
  for (const r of rows) {
    const missing = builds.filter((b, i) => !r.cells[i]).map((b) => b.label)
    if (missing.length) unread.push({ label: r.label, builds: missing })
    const base = r.cells[at]
    if (!base) continue
    r.cells.forEach((c, i) => {
      if (i === at || !c) return
      judged++
      const gap = c.mean - base.mean
      if (c.mean > base.mean * DRAWS_MORE.share && gap > DRAWS_MORE.perSec && gap > Math.max(base.spread || 0, c.spread || 0)) more.push({ label: r.label, build: builds[i].label, mean: c.mean, base: base.mean })
    })
  }
  return { against: builds[at] ? builds[at].label : null, more, unread, judged }
}
/** What else the day counted, beside the table. */
const EXTRA_ROWS = Object.freeze([
  { key: 'fileSync', label: "File calls an hour that held main's thread (the synchronous forms)", digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).fileSyncCallsPerHour : null) },
  { key: 'fileFd', label: 'Calls an hour on an open file (read, write, flush, close), counted apart from the file calls', digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).fileFdCallsPerHour : null) },
  { key: 'fileSyncMs', label: "Milliseconds an hour main's thread was held by file calls", digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).fileSyncMsPerHour : null) },
  { key: 'messages', label: 'Messages to the window a second', digits: 1, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).messagesPerSec : null) },
  { key: 'hookEvents', label: 'Hook events that reached the window a second', digits: 1, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).hookEventsPerSec : null) },
  { key: 'started', label: 'Processes started an hour under the app (helpers and held sessions included), at the day\'s load of 2 hook events a second a tab', digits: 1, from: 'day', get: (j) => (dayOf(j) && dayOf(j).processesStarted ? dayOf(j).processesStarted.perHour : null) },
  { key: 'memRest', label: 'Memory after 10 minutes at rest (private MB, the app)', digits: 0, from: 'day', get: (j) => (dayOf(j) ? dayOf(j).restMb : null) },
  { key: 'rendererHeapStart', label: "The window's heap after start, after a forced collection (MB)", digits: 0, from: 'day', get: (j) => { const r = workingReadings(dayOf(j))[0]; return r ? r.rendererHeapMb : null } },
  { key: 'rendererHeapEnd', label: "The window's heap after the day, after a forced collection (MB)", digits: 0, from: 'day', get: (j) => { const r = workingReadings(dayOf(j)).slice(-1)[0]; return r ? r.rendererHeapMb : null } },
  { key: 'mainHeapStart', label: "Main's heap after start, after a forced collection (MB)", digits: 0, from: 'day', get: (j) => { const r = workingReadings(dayOf(j))[0]; return r ? r.mainHeapMb : null } },
  { key: 'mainHeapEnd', label: "Main's heap after the day, after a forced collection (MB)", digits: 0, from: 'day', get: (j) => { const r = workingReadings(dayOf(j)).slice(-1)[0]; return r ? r.mainHeapMb : null } },
])

/** A build's cell for a row: its runs' summary and how many runs there should have been. */
function stableCell(build, row) {
  // A hooks row has one value for each pair of windows (two a run): spread between the pairs; a pair with no reading is expected and missing.
  if (row.from === 'hooks') {
    const vals = (build.hooks || []).flatMap((h) => row.pairs(h))
    const s = summarise(vals)
    return s ? { ...s, expected: vals.length } : null
  }
  const runs = row.from === 'probes' ? build.probes : build.day
  const s = summarise((runs || []).map((j) => row.get(j)))
  return s ? { ...s, expected: (runs || []).length } : null
}

/** The table as data: the builds in the order given, then each row's cell per build. */
function stableTable(builds) {
  const processorState = probesProcessorsState(builds)
  const unlike = processorState !== null
  const mark = (row, c) => (unlike && (row.from === 'probes' || row.from === 'hooks') && c ? { ...c, unlike: true } : c)
  const tabs = hookTabs(builds)
  const rows = (list) => list.map((row) => ({ key: row.key, label: row.label.replace('{tabs}', tabs), digits: row.digits, cells: builds.map((b) => mark(row, stableCell(b, row))) }))
  return { builds: builds.map((b) => ({ label: b.label || b.version || '?', version: b.version || null, processors: b.processors || null })), processorsDiffer: unlike, processorState, rows: rows(STABLE_ROWS), extras: rows(EXTRA_ROWS) }
}

/** The table for stable and, beside it, how often the window draws and the guard over those counts (drawGuard). Built from stableTable's
 *  table, not inside it: a lane beside this one (the hooks off/on pairs) edits stableTable's lines, and each keeps its own. The counts carry
 *  no processor mark (they follow the load); the guard over them says so itself (renderDrawGuard). */
function stableTableDrawn(builds) {
  const table = stableTable(builds)
  const draws = DRAW_ROWS.map((row) => ({ key: row.key, label: row.label, digits: row.digits, cells: builds.map((b) => stableCell(b, row)) }))
  return { ...table, draws, drawGuard: drawGuard(draws, table.builds) }
}

/** A cell as the table shows it: "not measured" for none; the mean with the spread of two or more runs,
 *  "one run", or how many of the expected runs it has; a star when the spread is a quarter of the mean or more;
 *  and "(!)" when it is a processor cell and the builds' probes did not all run on the same processor. */
function stableText(c, digits) {
  if (!c) return 'not measured'
  const mean = A.fixed(c.mean, digits)
  const unlike = c.unlike ? ' (!)' : ''
  if (c.runs < c.expected) return `${mean} (${c.runs} of ${c.expected} runs)${unlike}`
  if (c.runs === 1) return `${mean} (one run)${unlike}`
  return `${mean} (spread ${A.fixed(c.spread, digits)})${tooNoisy(c) ? ' *' : ''}${unlike}`
}

/** The kind of machine the builds were measured on, from their runs' records. */
function machineLine(builds) {
  const kinds = [...new Set(builds.flatMap((b) => b.machines || []))]
  if (!kinds.length) return 'Measured on: not recorded.'
  if (kinds.length === 1) return `Measured on: ${kinds[0]}.`
  return `Measured on: ${kinds.join(', ')} (the builds were not all measured on the same kind of machine: their figures do not compare).`
}

/** How often the window draws, as the table for stable shows it: the counts, and the guard over them (drawGuard) in words:
 *  who draws more, who it could not judge, or that none draws more of the figures it read. */
function renderDrawGuard(t, count) {
  const lower = (label) => label.charAt(0).toLowerCase() + label.slice(1)
  const md = ['', '## How often the window draws', '', 'Counts, not times: they follow the load and the display\'s refresh rate rather than the processor, so compare them across the builds of this table. A table from another dispatch is a pointer only.', '', A.markdownTable([
    { label: 'Figure', align: 'left', get: (r) => r.label },
    ...t.builds.map((b, i) => ({ label: b.label, get: (r) => stableText(r.cells[i], r.digits) })),
  ], t.draws)]
  const g = t.drawGuard
  if (!t.draws.some((r) => r.cells.some(Boolean))) return [...md, '', "The window's drawing was not read in any build, so the guard could not run."]
  if (g.more.length) md.push('', `**Draws more than ${g.against}:** ${g.more.map((m) => `${m.build}, ${lower(m.label)}: ${A.fixed(m.mean, 1)} against ${A.fixed(m.base, 1)}`).join('; ')}. The drawing part (\`perf_parts: drawing\`) says what asks for it.`)
  else if (g.judged > 0) md.push('', `No build draws more than ${g.against} by more than a tenth, two a second and the spread of either build's runs${g.unread.length ? ', in the figures that were read' : ''}.`)
  if (g.unread.length) md.push('', `Not read, so not judged: ${g.unread.map((u) => `${lower(u.label)} (${u.builds.join(', ')})`).join('; ')}.`)
  if (count > 1 && t.processorState !== null) md.push('', "(!) The guard above compares builds whose probes ran on processors that differ or cannot be shown to be the same, and a count also follows the processor when the window's main thread cannot keep up: read it as a pointer to the drawing part, not as a verdict.")
  return md
}

/** stable-notes.md: the table, and beside it what it is and is not. */
function renderStable(builds, { quick = false } = {}) {
  const t = stableTableDrawn(builds)
  const md = ['# Stable notes: the app\'s processor, memory, log and file calls, build against build', '']
  if (quick) md.push('**A quick check of the harness: these figures are not to be quoted.** The plan was shortened to see that it runs.', '')
  md.push(machineLine(builds), '')
  for (const [part, word] of [['probes', 'probes'], ['day', 'days']]) {
    if (!builds.some((b) => b.processors && b.processors[part] && b.processors[part].length)) continue
    md.push(`Processors of the ${word}: ${builds.map((b) => `${b.label || b.version} ${processorPhrase(b.processors && b.processors[part])}`).join('; ')}.`, '')
  }
  md.push(A.markdownTable([
    { label: 'Figure', align: 'left', get: (r) => r.label },
    ...t.builds.map((b, i) => ({ label: b.label, get: (r) => stableText(r.cells[i], r.digits) })),
  ], t.rows))
  // The section is in every table whose builds ran the probes, with the counts as they were read: a table that read none says the guard could not run.
  if (builds.some((b) => (b.probes || []).length)) md.push(...renderDrawGuard(t, builds.length))
  if (t.processorState === 'differ') md.push('', `(!) The builds' probes did not all run on the same processor (${builds.map((b) => `${b.label || b.version} ${processorPhrase(b.processors && b.processors.probes)}`).join('; ')}), so their processor cells do not compare: the same build under the same load has read up to 30 % apart between dispatches, even at the same clock (scripts/perf/README.md), and the spread beside a cell is two runs on one runner, which cannot show it.`)
  if (t.processorState === 'unproven') md.push('', `(!) The builds' probes cannot be shown to have run on the same processor (${builds.map((b) => `${b.label || b.version} ${processorPhrase(b.processors && b.processors.probes)}`).join('; ')}): a processor whose name was not recorded is known by its clock only, and two processors can report the same clock (an EPYC 9V74 and an EPYC 9V45 both report 2,596 MHz), so their processor cells do not compare: the same build under the same load has read up to 30 % apart between dispatches, even at the same clock (scripts/perf/README.md), and the spread beside a cell is two runs on one runner, which cannot show it.`)
  const noisy = t.rows.flatMap((r) => r.cells.map((c, i) => (tooNoisy(c) ? `${r.label} (${t.builds[i].label})` : null))).filter(Boolean)
  if (noisy.length) md.push('', '* The spread of the runs is a quarter of the mean or more: not a figure to quote. ' + noisy.join('; ') + '.')
  // Windows and days in which fewer CLIs ran than the tabs they should have had are not quoted: a tab that died would make the build look cheaper.
  const lostWindows = builds.map((b) => ({ label: b.label || b.version, tags: [...new Set((b.probes || []).flatMap((j) => (j.windows || []).filter((w) => !tabsAllLive(w)).map((w) => w.tag)))] })).filter((x) => x.tags.length)
  for (const x of lostWindows) md.push('', `${x.label}: ${x.tags.join(', ')} had fewer CLIs running than tabs, so its processor figure is not quoted.`)
  const lostDays = builds.map((b) => ({ label: b.label || b.version, tags: [...new Set((b.day || []).flatMap((j) => (j.day && j.day.tabsLost) || []))] })).filter((x) => x.tags.length)
  for (const x of lostDays) md.push('', `${x.label} lost tabs in its day (${x.tags.join(', ')}): fewer CLIs were running than tabs, so its day figures are not quoted.`)
  // The processes started are given only when the watcher covered the stretch; where it did not, the reason is here.
  for (const b of builds) {
    const why = [...new Set((b.day || []).map((j) => j.day && (j.day.startsNote || j.day.startsError)).filter(Boolean))]
    if (why.length) md.push('', `${b.label || b.version}: processes started not measured: ${why.join('; ')}.`)
  }
  // The hook events that reached the window: a build that got under half of what the busiest did had a
  // lighter day, so its log, file and memory figures do not compare with theirs.
  const hookRow = t.extras.find((r) => r.key === 'hookEvents')
  const hookRates = hookRow ? hookRow.cells.map((c) => (c ? c.mean : null)) : []
  const hookMost = Math.max(0, ...hookRates.filter((v) => v !== null))
  const hookLight = t.builds.filter((b, i) => hookRates[i] !== null && hookRates[i] < hookMost / 2).map((b) => b.label)
  if (hookMost > 0 && hookLight.length) md.push('', `The day's figures are not like for like: ${hookLight.join(', ')} got fewer than half the hook events a second that the busiest build did ("Hook events that reached the window a second" below), so its log, file and memory figures carry a lighter load. The stand-in sends its hook events as the settings file the build gives it says (a POST to an http hook, or one start of the helper's hook command for a held session), so a build that got fewer was given a file that names neither, or the events did not arrive.`)
  md.push('', 'Each processor cell is the mean of the build\'s two probe runs (10 tabs at rest, 10 and 25 tabs working), with the spread between them (largest minus smallest), in % of one core. "The app" in a row is the Electron processes (main, the window, graphics, network and utility), the session helper and its holders, and the vision browser it starts; the shells, console hosts and CLIs of the sessions are not in it. Memory and the hourly counts come from the day: one run of 10 tabs working for two hours, each at 30 pieces of output, 2 status updates and 2 hook events a second. Memory is the private memory of those processes in a one-minute reading; the MB an hour and the hourly counts are from the end of the reading at minute 30 to the end of the last reading, counted from outside the app, the same way for every build. The stand-in CLI sends its hook events as its own settings file says (a POST to an http hook, or one start of the helper\'s hook command for a held session: the shell form through the shell as Claude Code starts it, the program form directly), so a build whose file names neither gets none.')
  // The hooks rows say what they are, and whether Defender's live check was on, for each build.
  const hookNotes = builds.map((b) => ({ b, h: (b.hooks || [])[0] || null }))
  const withRate = hookNotes.find((x) => x.h && typeof x.h.rate === 'number')
  const withWindow = hookNotes.find((x) => x.h && x.h.windowSec)
  const rateWords = withRate ? `${withRate.h.rate} hook events a second` : 'hook events at a rate that was not read'
  const windowWords = withWindow ? `about ${A.fixed(withWindow.h.windowSec, 0)} s` : 'window as long as the run says'
  md.push('', `The two hook rows come from a run of their own (kind hooks): ${hookTabs(builds)} working tabs, each sending ${rateWords} in a hooks on window and none in a hooks off window, two pairs of windows (off then on, then on then off: the order turned round), each ${windowWords}. A pair is the whole machine's busy time (kernel plus user less idle, every process in it, the short ones a hook event starts too) with hooks on less hooks off: times 3600 it is the processor seconds an hour, and over the events a second the stand-ins sent in the on window it is the milliseconds an event. The spread is between the two pairs; a window that gave no reading, or a hooks off window that was not off, leaves its pair out ("not measured", never 0). The stand-in starts a shell-form hook command through Git's bash (four processes an event on Windows) and a program-form one directly (two), as Claude Code does.`)
  for (const { b, h } of hookNotes) md.push(`- ${b.label || b.version}: ${h ? `Defender's live check was ${h.defender === true ? 'on' : h.defender === false ? 'off' : 'not read'}; the machine has ${h.cpus || '?'} logical CPUs.${h.waits && Object.keys(h.waits).length ? ` Wait of an event at the CLI, middle and 95th percentile: ${waitText(h.waits)}.` : ''}` : 'no hooks off/on run.'}`)
  md.push('', 'The processor cells come from the probes, which send no hook events (their load is status updates and output only), so no probes or day processor cell holds what a hook event costs. The day\'s sampler reads every 5 s and counts a process only when two readings hold it, so the short processes a hook event starts are in no processor cell: they are counted ("Processes started an hour under the app") and not costed there; their cost is in the two hook rows, the whole machine\'s processor with the hook events held and sent. A build whose hook route starts a process for an event (a build that holds a session through the session helper; from 2.1.3-beta.43 a Claude Code session there starts none for the two events of a tool call) is charged for them there, and only there.')
  md.push('', 'A processor figure compares only with the other builds of the same probes leg (one runner, one dispatch), never with a table from another dispatch: the same build has read up to 30 % apart between dispatches, even at the same clock.')
  md.push('', 'The runner draws terminals without a graphics card, so the window\'s figures compare builds and are not those of a desktop; Windows only.')
  md.push('', '## Also counted by the day', '')
  md.push(A.markdownTable([
    { label: 'Figure', align: 'left', get: (r) => r.label },
    ...t.builds.map((b, i) => ({ label: b.label, get: (r) => stableText(r.cells[i], r.digits) })),
  ], t.extras))
  const tops = builds.map((b) => ({ label: b.label || b.version, tops: ((b.day || []).find((j) => dayOf(j)) || {}).day }))
  const top = (list, name, unit, none) => (list && list.length ? list.slice(0, 5).map((x) => `${x[name]} ${A.fixed(x[unit], unit === 'perSec' ? 1 : 0)}${unit === 'perSec' ? ' a second' : ' an hour'}`).join('; ') : none ? 'none' : 'not measured')
  md.push('', '## Commonest, minute 30 to the end of the day', '')
  for (const b of tops) {
    const tp = (b.tops && b.tops.tops) || null
    md.push(`- ${b.label}: file names ${top(tp && tp.files, 'name', 'perHour')}. Log lines ${b.tops && b.tops.logLinesPerHour === 0 ? 'none' : top(tp && tp.logShapes, 'shape', 'perHour')}. Messages to the window ${top(tp && tp.messages, 'kind', 'perSec')}. Processes started ${top(tp && tp.started, 'name', 'perHour', !!(b.tops && b.tops.processesStarted && b.tops.processesStarted.total === 0))}.`)
  }
  return md
}

/** One build folder as the table takes it: its results folders (each an immediate folder with a run.json)
 *  analysed, the probes runs and the day runs apart, the label, the version and the machines. */
function readBuild(dir, serviceMap) {
  const subs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'run.json'))).map((d) => d.name).sort()
  const analysed = subs.map((s) => analyseFolder(path.join(dir, s), serviceMap).json)
  const first = analysed[0] || {}
  return {
    label: first.label || path.basename(dir),
    version: (first.app && first.app.productVersion) || first.appVersion || null,
    machines: [...new Set(analysed.map((j) => j.machine && j.machine.kind).filter(Boolean))],
    // The processors of the probes and of the day, as each results folder's own readings say: the builds' tables do not compare across them.
    processors: { probes: distinctProcessors(analysed.filter((j) => j.kind === 'probes').map((j) => j.processor)), day: distinctProcessors(analysed.filter((j) => j.kind === 'day').map((j) => j.processor)) },
    probes: analysed.filter((j) => j.kind === 'probes'),
    drawing: analysed.filter((j) => j.kind === 'drawing').flatMap((j) => j.drawing.map((r) => ({ ...r, build: first.label || path.basename(dir) }))),
    day: analysed.filter((j) => j.kind === 'day'),
    terminals: analysed.flatMap((j) => j.terminals || []),
    // The restore reading of each probes run that had one (the same run twice on one runner).
    restore: analysed.map((j) => j.restore).filter(Boolean),
    // The probes' hooks off/on pairs, where the run had them.
    hooks: analysed.filter((j) => j.kind === 'probes' && j.hooks).map((j) => j.hooks),
    folders: subs,
  }
}

function buildsCli(argv) {
  const valueOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const out = path.resolve(valueOf('--out') || 'stable-notes.md')
  const dirs = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out' && argv[i - 1] !== '--service-map')
  if (dirs.length < 1 || dirs.length > 3 || dirs[0] !== argv[argv.indexOf('--builds') + 1]) throw new Error('usage: report.cjs --builds <build folder> [<build folder> [<build folder>]] [--out stable-notes.md] [--quick]')
  const serviceMap = JSON.parse(fs.readFileSync(valueOf('--service-map') || path.join(__dirname, 'service-map.json'), 'utf8'))
  const builds = dirs.map((d) => readBuild(path.resolve(d), serviceMap))
  const drawing = builds.flatMap((b) => b.drawing)
  // A dispatch of the drawing part alone has no cell of the table for stable: its own tables stand alone.
  const terminals = builds.some((b) => b.terminals.length)
  const alone = builds.every((b) => !b.probes.length && !b.day.length)
  const drawingOnly = drawing.length > 0 && alone
  const own = drawingOnly ? 'What draws the window' : terminals && alone ? 'Plain terminals' : null
  const md = own ? [`# ${own}: ${builds.map((b) => b.label).join(', ')}`, '', ...(argv.includes('--quick') ? ['A quick check: the harness runs. Not to be quoted.', ''] : [])] : renderStable(builds, { quick: argv.includes('--quick') })
  md.push(...TERM.render(builds))
  // The restore reading, build against build (WAIT42 PR 7), where a build's probes had one.
  md.push(...RS.renderRestore(builds))
  if (drawing.length) md.push('', ...DRAW.renderDrawing(drawing))
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, md.join('\n') + '\n')
  fs.writeFileSync(out.replace(/\.md$/, '') + '.json', JSON.stringify({ table: stableTableDrawn(builds), builds: builds.map((b) => ({ label: b.label, version: b.version, machines: b.machines, processors: b.processors, folders: b.folders })), ...(terminals ? { terminals: builds.map((b) => ({ label: b.label, runs: b.terminals })) } : {}), ...(drawing.length ? { drawing: drawing.map((r) => ({ ...r, ...DRAW.compareSwitches(r.readings) })) } : {}) }, null, 1))
  console.log(md.join('\n'))
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--builds')) return buildsCli(argv)
  const valueOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const dirs = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')))
  const serviceMap = JSON.parse(fs.readFileSync(valueOf('--service-map') || path.join(__dirname, 'service-map.json'), 'utf8'))
  const functions = String(valueOf('--functions') || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (argv.includes('--before') || argv.includes('--after')) {
    const before = valueOf('--before')
    const after = valueOf('--after')
    if (!before || !after || before.startsWith('--') || after.startsWith('--') || dirs.length) throw new Error('usage: report.cjs --before <results folder> --after <results folder>')
    const c = compareFolders(analyseFolder(path.resolve(before), serviceMap).json, analyseFolder(path.resolve(after), serviceMap).json)
    const md = renderCompare(c)
    fs.writeFileSync(path.join(path.resolve(after), 'compare.json'), JSON.stringify(c, null, 1))
    fs.writeFileSync(path.join(path.resolve(after), 'compare.md'), md.join('\n') + '\n')
    console.log(md.join('\n'))
    return
  }
  if (!dirs.length) dirs.push('.')
  const folders = dirs.map((d) => analyseFolder(path.resolve(d), serviceMap, { functions }))
  const pooledWith = folders.length > 1 ? { runs: folders.length, first: path.basename(folders[0].json.dir) } : null
  folders.forEach((f, i) => {
    const md = renderFolder(f.record, f.json, serviceMap, { functions, pooledWith })
    if (f.json.drawing) md.push('', ...DRAW.renderDrawing(f.json.drawing))
    if (f.json.terminals) md.push(...TERM.render([{ label: f.json.label || path.basename(f.json.dir), terminals: f.json.terminals }]))
    if (f.json.restore) md.push(...RS.renderRestore([{ label: f.json.label || path.basename(f.json.dir), restore: [f.json.restore] }]))
    if (i === 0 && folders.length > 1) md.push(...renderSpread(folders))
    fs.writeFileSync(path.join(f.json.dir, 'report.json'), JSON.stringify(f.json, null, 1))
    fs.writeFileSync(path.join(f.json.dir, 'report.md'), md.join('\n') + '\n')
    console.log(md.join('\n'))
  })
}

module.exports = { analyseFolder, rateSentence, sessionsLiveOf, sessionsLiveWord, tabsAllLive, renderCleanup, groupOf, isElectronRole, roleFunction, analyseSamples, appCpu, cpuOf, groupCpu, markCpu, markGroup, failedRuns, expectedSweeps, abParts, ablationSummary, pooledAblation, verdictWord, mainProfileSplit, repeatSpread, profileRates, cellProbeFigures, renderProbes, compareFolders, renderCompare, PROBE_FUNCTIONS, runKind, appCpuValue, appPrivateMb, summarise, stableTable, stableTableDrawn, drawGuard, drawingFigures, renderStable }

if (require.main === module) {
  try { main() } catch (e) { console.error(e && e.stack ? e.stack : e); process.exit(1) }
}
