/**
 * [host] The performance harness's report logic (scripts/perf/report.cjs):
 * which CPU figure a cell shows and where it came from (the sampler's cycle
 * counts, the app's own figure, or Windows' tick-charged time, marked), the
 * group totals without counting a role twice, which sampled processes are the
 * app's, the reduced-motion A/B/A parts cut at their switches (the app's
 * figures from the marks, a failed mark falling back with its source said),
 * the ablations read against the spread of their all-on windows (every run's
 * together, and no verdict from fewer than three windows), the runs
 * that failed, the estimated Tokenomics sweeps, main's profile split and the
 * spread of a grid run twice; and the beta.33 probes: a window's figures from
 * its cell and profile, the probes table, the page's focus in every window, a
 * cold-starts run, and the before and after builds side by side (flagged where
 * their load or the page's focus differed).
 *
 * And the stable-notes table (OPT40 PR 1; report.cjs --builds): three builds side by side in the
 * order given, each cell the mean of its runs with their spread, a cell a build cannot give saying
 * "not measured" and never 0, a spread of a quarter of the mean or more flagged, and the words that
 * go beside the table (the kind of machine, the runner's missing graphics card, Windows only).
 *
 * Pure functions on in-memory data, and report.cjs started with this Node on folders the test makes in
 * the temp folder and removes: no other program, no link, no access list.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { spawnSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'report.cjs'))
type Cpu = { value: number | null; source: string | null }
type Role = { role: string; cpuMean: number | null; cpuSource: string | null; [k: string]: unknown }
type Cell = { tag: string; kind?: string | null; off?: string; n?: number; roles: Role[]; appCpu: Record<string, number> }
const R = req('./report.cjs') as {
  groupOf: (role: string) => string | null
  cpuOf: (cell: Cell, role: string) => Cpu
  groupCpu: (cell: Cell, group: string) => { value: number; sources: string[] }
  markCpu: (c: Cpu) => string
  markGroup: (g: { value: number; sources: string[] }) => string
  roleFunction: (parsed: unknown, ctx: Record<string, unknown>, record: Record<string, unknown>, runRec: Record<string, unknown>) => (row: Record<string, unknown>) => string | null
  abParts: (ab: Record<string, unknown>, parsed: unknown, ctx: Record<string, unknown>, record: Record<string, unknown>, runRec: Record<string, unknown>, cyclesPerSec?: number | null) => Array<{ name: string; rendererCpu: Cpu; gpuCpu: Cpu; mainCpu: Cpu; valid: boolean }>
  ablationSummary: (cells: Cell[]) => { refMean: number; spread: number | null; enough: boolean; rows: Array<{ cell: Cell; saved: number | null; aboveNoise: boolean | null }> } | null
  pooledAblation: (runs: Cell[][]) => { totals: number[]; refMean: number; spread: number | null; enough: boolean; rows: Array<{ off: string; runs: Array<{ value: number } | null>; mean: number; saved: number; aboveNoise: boolean | null }> } | null
  verdictWord: (row: { saved: number | null; aboveNoise: boolean | null }) => string
  failedRuns: (record: Record<string, unknown>) => Array<{ id: string; windows: number; errors: string[] }>
  expectedSweeps: (appStartedAt: number, from: number, to: number) => Array<{ k: number; earliest: number; latest: number; where: string }>
  mainProfileSplit: (p: Record<string, unknown>) => { busyMs: number; servicesPct: number; gcPct: number; programPct: number; unattributedPct: number }
  repeatSpread: (runs: Cell[][]) => { tags: string[]; rows: Array<{ label: string; byTag: Record<string, { values: number[]; mean: number; spread: number | null }> }> }
  sessionsLiveOf: (roles: Array<Record<string, unknown>>) => { min: number; max: number } | null
  sessionsLiveWord: (cell: { sessionsLive: { min: number; max: number } | null }) => string
  tabsAllLive: (cell: Record<string, unknown> | undefined) => boolean
}
const MATRIX = createRequire(join(PERF, 'run-matrix.cjs'))('./run-matrix.cjs') as {
  parseOptions: (argv: string[]) => Record<string, unknown>
  planMatrix: (o: Record<string, unknown>) => Array<{ id: string; kind: string; n: number; off: string; hooks?: number }>
  newRunRec: (run: unknown) => Record<string, unknown>
}
/** The hooks run of the probes plan as run-matrix.cjs plans it (extra arguments: --hooks-rate 0.31, --hooks-at 8). */
const plannedHooksRun = (argv: string[] = []) => MATRIX.planMatrix(MATRIX.parseOptions(['--probes', ...argv])).find((r) => r.kind === 'hooks')!
const C = req('./lib/classify-process.cjs') as { contextFrom: (o: Record<string, unknown>) => Record<string, unknown> }
const A = req('./lib/aggregate.cjs') as { normalizeRow: (raw: Record<string, unknown>) => Record<string, unknown> }

const role = (r: string, cpuMean: number | null, cpuSource: string | null): Role => ({ role: r, cpuMean, cpuSource })

describe('the CPU a cell shows, and where it came from', () => {
  const cell: Cell = {
    tag: 'n25-busy',
    roles: [role('renderer', 30, 'cycles'), role('main', 1.5, 'windows'), role('gpu', 4, 'mixed'), role('pty-host', 0.1, 'windows'), role('fake-claude', 2, 'cycles')],
    appCpu: { renderer: 29, main: 7.5, 'utility:ccc-tokenomics': 0.6 },
  }

  it('takes the cycle counts when every interval had them', () => {
    expect(R.cpuOf(cell, 'renderer')).toEqual({ value: 30, source: 'cycles' })
    expect(R.cpuOf(cell, 'fake-claude')).toEqual({ value: 2, source: 'cycles' })
  })

  it("falls back to the app's figure for its own processes, and says so", () => {
    expect(R.cpuOf(cell, 'main')).toEqual({ value: 7.5, source: 'app' })
    // Some intervals without cycles: not a cycle figure.
    expect(R.cpuOf({ ...cell, appCpu: { gpu: 4.4 } }, 'gpu')).toEqual({ value: 4.4, source: 'app' })
    // Only in the app's figures (no sample row).
    expect(R.cpuOf(cell, 'utility:ccc-tokenomics')).toEqual({ value: 0.6, source: 'app' })
  })

  it("falls back to Windows' ticks, and says so, where the app has no figure", () => {
    expect(R.cpuOf(cell, 'pty-host')).toEqual({ value: 0.1, source: 'windows' })
    // A failed snapshot leaves no app figure: the Electron role is then Windows', marked as such.
    expect(R.cpuOf({ ...cell, appCpu: {} }, 'main')).toEqual({ value: 1.5, source: 'windows' })
    expect(R.cpuOf(cell, 'vision-chrome')).toEqual({ value: null, source: null })
  })

  it('marks every cell that is not from the cycle counts', () => {
    expect(R.markCpu({ value: 30, source: 'cycles' })).toBe('30.00')
    expect(R.markCpu({ value: 7.5, source: 'app' })).toBe('7.50 a')
    expect(R.markCpu({ value: 0.1, source: 'windows' })).toBe('0.10 w')
    expect(R.markCpu({ value: null, source: null })).toBe('-')
  })

  it('sums a group over its roles, each once, and lists the sources in the sum', () => {
    // app: renderer 30 (cycles) + main 7.5 (app) + gpu 4 (Windows, no app figure) + tokenomics 0.6 (app only).
    const app = R.groupCpu(cell, 'app')
    expect(app.value).toBeCloseTo(42.1, 6)
    expect(app.sources).toEqual(['app', 'cycles', 'windows'])
    expect(R.markGroup(app)).toBe('42.10 a w')
    const terminals = R.groupCpu(cell, 'terminals')
    expect(terminals.value).toBeCloseTo(2.1, 6)
    expect(R.markGroup(terminals)).toBe('2.10 w')
    expect(R.groupOf('wmi')).toBeNull()
    expect(R.groupOf('node')).toBe('terminals')
  })
})

describe("which sampled processes are the app's", () => {
  const STAGE = 'C:\\Users\\User\\b7p-run'
  const APP = 'C:\\Programs\\AI Code Conductor\\AI Code Conductor.exe'
  const HELPER = 'C:\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe'
  const p = (pid: number, ppid: number, name: string, created: number, cmd: string) => A.normalizeRow({ kind: 'p', t: 1, pid, ppid, name, created, user: 0, kernel: 0, cmd })
  const parsed = {
    header: { samplerPid: 9001 },
    rows: [
      p(100, 4, 'AI Code Conductor.exe', 1_000, `"${APP}" --user-data-dir=${STAGE}\\data\\electron-userdata`),
      p(110, 100, 'AI Code Conductor.exe', 1_100, `"${APP}" --type=renderer`),
      p(900, 100, 'node.exe', 500, 'node old.js'), // its parent id is 100 from before the app started
      p(300, 4, 'aicc-helper.exe', 2_000, `"${HELPER}" hold --store ${STAGE}\\data\\home\\AppData\\Local\\aicc-helper\\store --session 1`),
      p(301, 4, 'aicc-helper.exe', 2_000, `"${HELPER}" hold --store C:\\Users\\User\\AppData\\Local\\aicc-helper\\store --session 2`),
      // What the holder runs: its console host, the shell in it and the CLI. The holder was started detached, so its parent is gone
      // and none of them is in the app's own process tree; the one under another install's holder is not ours.
      p(310, 300, 'conhost.exe', 2_100, 'conhost.exe 0x4'),
      p(311, 310, 'pwsh.exe', 2_200, 'pwsh.exe -NoLogo'),
      p(312, 311, 'node.exe', 2_300, 'node ' + STAGE + '\\fake-claude.js --resume abc'),
      p(320, 301, 'conhost.exe', 2_100, 'conhost.exe 0x4'),
      p(5, 4, 'MsMpEng.exe', 10, ''),
      p(6, 4, 'WmiPrvSE.exe', 10, 'C:\\Windows\\system32\\wbem\\wmiprvse.exe'),
      p(400, 4, 'chrome.exe', 2_500, `"chrome.exe" --user-data-dir=${STAGE}\\data\\tmp\\chrome-debug-9222 --headless=new`),
      p(401, 4, 'chrome.exe', 2_500, '"chrome.exe" --type=renderer'),
      p(9001, 4, 'powershell.exe', 3_000, 'powershell -File sample-processes.ps1'),
      p(9002, 4, 'node.exe', 3_000, 'node run-matrix.cjs'),
      // The helper's tray process: its parent is gone, so only the staging root on its command line makes it ours.
      p(500, 4, 'aicc-helper.exe', 2_000, `"${HELPER}" tray --store ${STAGE}\\data\\home\\AppData\\Local\\aicc-helper\\store --app-pid 100`),
    ],
  }
  const roleOf = R.roleFunction(parsed, C.contextFrom({ stageRoot: STAGE }), { stageRoot: STAGE, harnessPids: [9002] }, { appPid: 100 })
  const of = (pid: number) => roleOf(parsed.rows.find((r) => r.pid === pid)!)

  it('keeps the app tree and drops a process whose parent id is stale', () => {
    expect([of(100), of(110), of(900)]).toEqual(['main', 'renderer', null])
  })

  it("keeps the staging root's own helper and vision browser, not another install's or another Chrome", () => {
    expect([of(300), of(301), of(400), of(401)]).toEqual(['helper-hold', null, 'vision-chrome', null])
  })

  it("keeps what a held session runs, under the staging root's own holder and not another install's", () => {
    // Review finding: the holder is detached, so its CLI, shell and console host were left out and a window read 0 sessions live.
    expect([of(310), of(311), of(312), of(320)]).toEqual(['pty-host', 'shell', 'fake-claude', null])
  })

  it('always keeps Defender, WMI and the harness (by pid)', () => {
    expect([of(5), of(6), of(9001), of(9002)]).toEqual(['defender', 'wmi', 'harness', 'harness'])
  })

  it("counts a process of the app under its own role when a harness process had its pid at another time: Windows gives the number out again", () => {
    // What kept the 25 tab figure from a build: a CLI, a shell or a holder of the app carried the number a harness process (the runner, the transcript writer, the
    // machine-cpu reader or the start watcher) had at some time of the run, before or after it, so it was left out of the window and one session read as not running.
    // The window's own sampler is alive all through it, and stays the harness's. The tray process and the vision browser are ours by the staging root they name.
    const again = R.roleFunction(parsed, C.contextFrom({ stageRoot: STAGE }), { stageRoot: STAGE, harnessPids: [9002, 110, 300, 312, 400, 500] }, { appPid: 100 })
    expect([110, 300, 312, 400, 500, 9001, 9002].map((pid) => again(parsed.rows.find((r) => r.pid === pid)!))).toEqual(['renderer', 'helper-hold', 'fake-claude', 'vision-chrome', 'helper', 'harness', 'harness'])
  })
})

describe('the reduced-motion A/B/A parts', () => {
  const t0 = 1_763_330_000_000
  const HZ = 1e9
  const APP = 'C:\\Programs\\AI Code Conductor\\AI Code Conductor.exe'
  // The renderer at 10 % before the first switch, 4 % while reduced, 10 % again after the second;
  // ticks every 5 s, the switches half way between two ticks.
  const ticks = Array.from({ length: 14 }, (_, k) => t0 + k * 5_000)
  const switchAt = t0 + 22_500
  const backAt = t0 + 42_500
  const rate = (t: number) => (t <= switchAt ? 0.1 : t <= backAt ? 0.04 : 0.1)
  let cyc = 0
  const rows = ticks.flatMap((t, k) => {
    if (k > 0) cyc += rate(t) * 5 * HZ
    return [
      A.normalizeRow({ kind: 'p', t, pid: 100, ppid: 4, name: 'AI Code Conductor.exe', created: 1_000, user: 0, kernel: 0, cyc: 1e9, tc: t, ...(k === 0 ? { cmd: `"${APP}"` } : {}) }),
      A.normalizeRow({ kind: 'p', t, pid: 110, ppid: 100, name: 'AI Code Conductor.exe', created: 1_100, user: k * 1e5, kernel: 0, cyc, tc: t, ...(k === 0 ? { cmd: `"${APP}" --type=renderer` } : {}) }),
    ]
  })
  const metrics = (busy: number) => ({ start: { metrics: [{ name: 'Timestamp', value: 0 }, { name: 'TaskDuration', value: 0 }] }, end: { metrics: [{ name: 'Timestamp', value: 20 }, { name: 'TaskDuration', value: busy }] } })
  // The app's own figures at each mark (cumulative CPU seconds of the renderer).
  const mark = (t: number, cpuSec: number) => ({ t, appMetrics: [{ pid: 100, type: 'Browser', creationTime: 1_000, cpuSec: 1 }, { pid: 110, type: 'Tab', creationTime: 1_100, cpuSec }] })
  const marks = { start: mark(t0, 0), switch: mark(switchAt, 2.25), back: mark(backAt, 3.05), end: mark(t0 + 65_000, 5.3) }
  const ab = { from: t0, switchAt, backAt, to: t0 + 65_000, result: { reduceMatched: true, asIs: metrics(4), reduced: metrics(2), asIs2: metrics(4), marks } }
  const ctx = C.contextFrom({})
  const record = { stageRoot: 'C:\\x' }

  it('cuts each part at its switches: an interval that spans one belongs to neither', () => {
    const parts = R.abParts(ab, { header: { cyclesPerSec: HZ }, rows }, ctx, record, { appPid: 100 })
    expect(parts.map((x) => x.name)).toEqual(['as is', 'reduced', 'as is again'])
    // Read across a switch, a part would mix 10 % and 4 %.
    expect(parts[0].rendererCpu).toEqual({ value: expect.closeTo(10, 6), source: 'cycles' })
    expect(parts[1].rendererCpu).toEqual({ value: expect.closeTo(4, 6), source: 'cycles' })
    expect(parts[2].rendererCpu).toEqual({ value: expect.closeTo(10, 6), source: 'cycles' })
    expect(parts.every((x) => x.valid)).toBe(true)
  })

  it("takes each part's app figure from the marks around it when the samples have no cycle counts", () => {
    const noCycles = rows.map((r) => ({ ...r, cycles: NaN }))
    const parts = R.abParts(ab, { header: {}, rows: noCycles }, ctx, record, { appPid: 100 })
    // 2.25 s over 22.5 s, 0.8 s over 20 s, 2.25 s over 22.5 s.
    expect(parts.map((x) => x.rendererCpu)).toEqual([{ value: expect.closeTo(10, 6), source: 'app' }, { value: expect.closeTo(4, 6), source: 'app' }, { value: expect.closeTo(10, 6), source: 'app' }])
  })

  it("falls back to Windows' figure, and says so, when a mark failed", () => {
    const failed = { ...ab, result: { ...ab.result, marks: { ...marks, switch: { error: 'inspector gone' } } } }
    const parts = R.abParts(failed, { header: {}, rows: rows.map((r) => ({ ...r, cycles: NaN })) }, ctx, record, { appPid: 100 })
    expect(parts[0].rendererCpu.source).toBe('windows')
    expect(parts[1].rendererCpu.source).toBe('windows')
    expect(parts[2].rendererCpu.source).toBe('app')
  })

  it('marks the reduced part not valid when the page did not take the emulation, and reads an older two-part record', () => {
    const parts = R.abParts({ ...ab, result: { ...ab.result, reduceMatched: false } }, { header: { cyclesPerSec: HZ }, rows }, ctx, record, { appPid: 100 })
    expect(parts[1].valid).toBe(false)
    const old = R.abParts({ from: t0, switchAt, to: t0 + 45_000, result: { reduceMatched: true, asIs: metrics(4), reduced: metrics(2) } }, { header: { cyclesPerSec: HZ }, rows }, ctx, record, { appPid: 100 })
    expect(old.map((x) => x.name)).toEqual(['as is', 'reduced'])
  })
})

describe('the ablations, read against their all-on windows', () => {
  const cell = (tag: string, off: string, renderer: number, kind: string | undefined = 'ablation'): Cell => ({ tag, kind, off, n: 25, roles: [role('renderer', renderer, 'cycles')], appCpu: {} })
  const cells = [
    cell('n25-busy', 'none', 99, 'grid'), // a grid window, not an ablation
    cell('n25-busy-off-none', 'none', 40),
    cell('n25-busy-off-tokenomics', 'tokenomics', 39),
    cell('n25-busy-off-logging', 'logging', 37.5),
    cell('n25-busy-off-hooks', 'hooks', 40.5),
    cell('n25-busy-off-none-again', 'none', 42),
    cell('n25-busy-off-none-third', 'none', 41),
  ]

  it('takes the mean of the all-on windows as the reference and their spread as the noise', () => {
    const s = R.ablationSummary(cells)!
    expect(s.refMean).toBeCloseTo(41, 6)
    expect(s.spread).toBeCloseTo(2, 6)
    expect(s.enough).toBe(true)
    const by = Object.fromEntries(s.rows.filter((r) => r.cell.off !== 'none').map((r) => [r.cell.off, r]))
    expect(by.tokenomics.saved).toBeCloseTo(2, 6)
    expect(by.tokenomics.aboveNoise).toBe(false) // not larger than the spread
    expect(by.logging.saved).toBeCloseTo(3.5, 6)
    expect(by.logging.aboveNoise).toBe(true)
    expect(by.hooks.aboveNoise).toBe(false)
    expect(s.rows).toHaveLength(6)
    expect([R.verdictWord(by.tokenomics), R.verdictWord(by.logging), R.verdictWord(by.hooks)]).toEqual(['no', 'yes', 'no'])
    expect(R.verdictWord({ saved: -3.5, aboveNoise: true })).toBe('yes (it cost more off)')
    expect(R.verdictWord(s.rows.find((r) => r.cell.off === 'none')!)).toBe('-')
  })

  // The VM's two runs (installed 2.1.3-beta.6, harness 1588c81b): the all-on windows' app totals,
  // 35.29 and 35.25 in run 1, 34.57 and 33.26 in run 2. Run 1's Tokenomics-off window, 34.71, saves
  // 0.56 against run 1's own two, which agree within 0.04 by chance. Run 2's Tokenomics-off total
  // is a constructed value: it is set to 33.355, not the VM's 33.77, so that the two runs' mean
  // also saves 0.56. The VM's own pooled Tokenomics saving is in CONTEXT.d/2026-11-17-perf-harness.md.
  const run1 = [cell('n25-busy-off-none', 'none', 35.29), cell('n25-busy-off-tokenomics', 'tokenomics', 34.71), cell('n25-busy-off-none-again', 'none', 35.25)]
  const run2 = [cell('n25-busy-off-none', 'none', 34.57), cell('n25-busy-off-tokenomics', 'tokenomics', 33.355), cell('n25-busy-off-none-again', 'none', 33.26)]

  it("gives no verdict from one run's two all-on windows: too few for a noise figure", () => {
    const s = R.ablationSummary(run1)!
    expect(s.spread).toBeCloseTo(0.04, 6)
    expect(s.enough).toBe(false)
    const tok = s.rows.find((r) => r.cell.off === 'tokenomics')!
    expect(tok.saved).toBeCloseTo(0.56, 6)
    expect(tok.aboveNoise).toBeNull()
    expect(R.verdictWord(tok)).toBe('too few all-on windows for a noise figure')
  })

  it("reads several runs' savings against every run's all-on windows together: a constructed saving of 0.56 against the VM's spread of 2.03 is no", () => {
    const p = R.pooledAblation([run1, run2])!
    expect(p.totals).toEqual([35.29, 35.25, 34.57, 33.26])
    expect(p.refMean).toBeCloseTo(34.5925, 6)
    expect(p.spread).toBeCloseTo(2.03, 6)
    expect(p.enough).toBe(true)
    expect(p.rows).toHaveLength(1)
    const tok = p.rows[0]
    expect(tok.off).toBe('tokenomics')
    expect(tok.runs.map((r) => r && r.value)).toEqual([34.71, 33.355])
    expect(tok.saved).toBeCloseTo(0.56, 6)
    expect(tok.aboveNoise).toBe(false)
    expect(R.verdictWord(tok)).toBe('no')
  })

  it('pools a service a run lacks from the runs that have it, and needs three all-on windows in all', () => {
    const p = R.pooledAblation([run1, [cell('n25-busy-off-none', 'none', 34.57), cell('n25-busy-off-none-again', 'none', 33.26), cell('n25-busy-off-logging', 'logging', 31)]])!
    const by = Object.fromEntries(p.rows.map((r) => [r.off, r]))
    expect(by.tokenomics.runs.map((r) => r && r.value)).toEqual([34.71, null])
    expect(by.tokenomics.mean).toBeCloseTo(34.71, 6)
    expect(by.logging.saved).toBeCloseTo(3.5925, 6)
    expect(R.verdictWord(by.logging)).toBe('yes')
    // Two runs of an older record, one all-on window each: two in all, no verdict.
    const two = R.pooledAblation([run1.slice(0, 2), run2.slice(0, 2)])!
    expect(two.enough).toBe(false)
    expect(two.rows[0].aboveNoise).toBeNull()
    expect(R.pooledAblation([[cell('n1-idle', 'none', 1, 'grid')]])).toBeNull()
  })

  it('has no noise figure with one all-on window, and reads an older record by its tags', () => {
    const old = cells.slice(0, 5).map((c) => ({ ...c, kind: undefined }))
    const s = R.ablationSummary(old)!
    expect(s.spread).toBeNull()
    expect(s.refMean).toBeCloseTo(40, 6)
    expect(s.rows.every((r) => r.aboveNoise === null)).toBe(true)
    expect(R.ablationSummary([cell('n1-idle', 'none', 1, 'grid')])).toBeNull()
  })
})

describe('the runs that failed', () => {
  it('lists a run with errors, a run with no window, and a planned run that never started', () => {
    const record = {
      plan: [{ id: 'n1' }, { id: 'n10' }, { id: 'n25' }, { id: 'n25-off-none' }],
      runs: [
        { id: 'n1', windows: [{}, {}], errors: [] },
        { id: 'n10', windows: [], errors: ['only 3 of 10 sessions started'] },
        { id: 'n25', windows: [], errors: [] },
      ],
    }
    expect(R.failedRuns(record)).toEqual([
      { id: 'n10', n: undefined, off: undefined, windows: 0, errors: ['only 3 of 10 sessions started'] },
      { id: 'n25', n: undefined, off: undefined, windows: 0, errors: [] },
      { id: 'n25-off-none', n: undefined, off: undefined, windows: 0, errors: ['not run'] },
    ])
  })
})

describe('the estimated Tokenomics sweeps', () => {
  const start = 1_000_000
  const s = (sec: number) => start + sec * 1000

  it('expects a walk about every 5 minutes from the start, with a growing slack', () => {
    // Window 330 s to 510 s after the start: walk 1 (300 to 325 s) ends before it.
    expect(R.expectedSweeps(start, s(330), s(510))).toEqual([])
    // Window 350 s to 530 s... walk 2 is at 600 s at the earliest: none.
    expect(R.expectedSweeps(start, s(350), s(530))).toEqual([])
    // Window 560 s to 740 s: walk 2 (600 to 630 s) inside.
    expect(R.expectedSweeps(start, s(560), s(740))).toEqual([{ k: 2, earliest: s(600), latest: s(630), where: 'in' }])
    // Window 610 s to 790 s: walk 2 may have begun just before it.
    expect(R.expectedSweeps(start, s(610), s(790)).map((x) => x.where)).toEqual(['edge'])
    expect(R.expectedSweeps(NaN, s(0), s(1))).toEqual([])
  })
})

describe("main's profile split", () => {
  it('gives services, garbage collection, native and not attributed as shares of the busy time', () => {
    const split = R.mainProfileSplit({ totalMs: 1_000, idleMs: 800, gcMs: 20, programMs: 40, unattributedMs: 20, byService: { statusline: 80, tokenomics: 40 } })
    expect(split.busyMs).toBe(200)
    expect([split.servicesPct, split.gcPct, split.programPct, split.unattributedPct]).toEqual([60, 10, 20, 10])
  })
})

describe('a grid run twice', () => {
  const cell = (tag: string, renderer: number, cli: number): Cell => ({ tag, roles: [role('renderer', renderer, 'cycles'), role('fake-claude', cli, 'cycles')], appCpu: {} })

  it('gives each cell the mean and spread of its runs, for the tags every run has', () => {
    const sp = R.repeatSpread([[cell('n1-idle', 1, 0.1), cell('n25-busy', 40, 2)], [cell('n1-idle', 1.4, 0.1), cell('n25-busy', 43, 2.5), cell('extra', 1, 1)]])
    expect(sp.tags).toEqual(['n1-idle', 'n25-busy'])
    const app = sp.rows.find((r) => r.label === 'App total')!
    expect(app.byTag['n25-busy']).toEqual({ values: [40, 43], mean: 41.5, spread: 3 })
    expect(app.byTag['n1-idle'].spread).toBeCloseTo(0.4, 6)
    expect(sp.rows.find((r) => r.label === 'Terminals total')!.byTag['n25-busy'].spread).toBeCloseTo(0.5, 6)
    expect(sp.rows.map((r) => r.label)).toContain('Renderer (app window)')
  })
})

type ProbeJson = Record<string, any>
type Compare = { before: Record<string, unknown>; after: Record<string, unknown>; windows: { rows: Array<Record<string, any>>; onlyBefore: string[]; onlyAfter: string[] }; starts: Array<Record<string, any>>; focusDiffers: Array<{ tag: string; before: string; after: string }>; focusNotHeld: Array<{ tag: string; before: string; after: string }> }
const RP = req('./report.cjs') as {
  profileRates: (p: Record<string, any> | null, serviceIds?: string[]) => Record<string, any>
  cellProbeFigures: (w: Record<string, any>, cell: Record<string, any>, profile: Record<string, any> | undefined, serviceIds?: string[]) => Record<string, number | null>
  renderProbes: (json: ProbeJson) => string[]
  compareFolders: (before: ProbeJson, after: ProbeJson) => Compare
  renderCompare: (c: Compare) => string[]
  PROBE_FUNCTIONS: string[]
}

describe('a cold-starts run among the runs that failed', () => {
  it('counts a starts run as measured by its starts, not its (absent) windows', () => {
    const record = {
      plan: [{ id: 'starts' }],
      runs: [{ id: 'starts', kind: 'starts', windows: [], errors: [], starts: [{ i: 1, figures: { shownMs: 2000 } }] }],
    }
    expect(R.failedRuns(record)).toEqual([])
    const none = { plan: [], runs: [{ id: 'starts', kind: 'starts', windows: [], errors: [], starts: [{ i: 1, error: 'did not arm' }] }] }
    expect(R.failedRuns(none).map((r) => r.id)).toEqual(['starts'])
  })
})

describe('the beta.33 probes in the report', () => {
  const profile = {
    tag: 'n8-busy',
    mainBusyPct: 4,
    main: { totalMs: 60_000, idleMs: 57_600, byService: { identity: 120, 'pty-output': 600 } },
    probeFunctions: { totalMs: 60_000, byName: { pushDiagnostics: { selfMs: 10, inclusiveMs: 30 }, readEmailFromFile: { selfMs: 50, inclusiveMs: 90 }, recheckSessionIdentityAsync: { selfMs: 5, inclusiveMs: 72 } } },
  }

  it("turns a main profile into ms per second: the JS thread, each service (0 where it has none) and the probe functions", () => {
    expect(RP.PROBE_FUNCTIONS).toEqual(['pushDiagnostics', 'readEmailFromFile', 'recheckSessionIdentityAsync'])
    const r = RP.profileRates(profile, ['identity', 'statusline'])
    expect(r.mainJsMsPerSec).toBeCloseTo(40, 9)
    expect(r.byServiceMsPerSec).toEqual({ identity: 2, statusline: 0, 'pty-output': 10 })
    expect(r.functionsMsPerSec).toEqual({ pushDiagnostics: 0.5, readEmailFromFile: 1.5, recheckSessionIdentityAsync: 1.2 })
    expect(RP.profileRates(null)).toEqual({})
    expect(RP.profileRates({ main: { totalMs: 0 } })).toEqual({})
  })

  it("feeds a window's cell and profile into its figures: CPU from the cell, account identity and the poll from the profile", () => {
    const cell = {
      tag: 'n8-busy',
      roles: [role('main', 3, 'cycles'), { ...role('renderer', 20, 'cycles'), privateMb: 350 }, role('gpu', 5, 'cycles'), role('fake-claude', 9, 'cycles')],
      appCpu: {},
      renderer: { scriptBusyPct: 2, taskBusyPct: 4, recalcStylesPerSec: 30, layoutsPerSec: 6, heapMb: 90 },
    }
    const f = RP.cellProbeFigures({ renderer: { start: { t: 0 }, end: { t: 60_000 } } }, cell, profile, ['identity', 'statusline'])
    expect([f.appCpu, f.mainCpu, f.rendererCpu, f.gpuCpu, f.rendererPrivateMb]).toEqual([28, 3, 20, 5, 350])
    expect([f.scriptMsPerSec, f.taskMsPerSec, f.recalcStylesPerSec]).toEqual([20, 40, 30])
    expect([f.identityMsPerSec, f.identityRecheckMsPerSec, f.statuslineMsPerSec, f.outputPathMsPerSec, f.servicesPublishMsPerSec, f.identityParseMsPerSec]).toEqual([2, 1.2, 0, 10, 0.5, 1.5])
    expect(f.mainCpuOutsideJs).toBeCloseTo(-1, 9)
    // No profile at that window: its figures are missing, not zero.
    expect(RP.cellProbeFigures({}, cell, undefined, ['identity']).identityMsPerSec).toBeNull()
  })

  const yes = { focus: true, motion: null }
  const no = { focus: false, motion: 'unfocused' }
  /** The page's focus in a window as the VM gives it: the focused window held focused through its frames, every other unfocused. */
  const focusIn = (tag: string) => (tag.endsWith('-focused')
    ? { start: yes, end: yes, framesStart: yes, framesEnd: yes, held: true }
    : { start: no, end: no, framesStart: tag.endsWith('-unfocused') ? no : null, framesEnd: tag.endsWith('-unfocused') ? no : null, held: null })
  const folder = (label: string, version: string, figures: Record<string, Record<string, number | null>>, starts: Record<string, any> | null, load = 'status=2,chunks=30', focus = focusIn): ProbeJson => ({
    dir: `/results/${label}`, label, app: { productVersion: version, exe: 'C:/x/AI Code Conductor.exe' }, appVersion: null, load, probes: true,
    windows: Object.entries(figures).map(([tag, probes]) => ({ tag, focus: /-(un)?focused$/.test(tag) ? tag.replace(/^.*-/, '') : null, pageFocus: focus(tag), probes })),
    starts, probeSetup: [{ id: 'n8', reactHook: { reloaded: true, react: { commits: 3 } }, mainProbe: 1, bridge: { sessions: 8 } }, { id: 'n25', reactHook: { reloaded: false, react: null }, mainProbe: { error: 'inspector closed' }, bridge: null }],
  })
  // `unmeasured`: the second start's first poll already found the window shown (a bound, no time).
  const starts = (shown: number, reg: number, unmeasured = 0) => ({
    n: 8, starts: 2, shownMsMedian: shown, shownUnmeasured: unmeasured, regSpawnsMedian: reg, childrenMedian: reg + 2, errors: [],
    each: [
      { shownMs: shown, shownByMs: shown, source: 'trace', resolutionMs: 50, regSpawns: reg, children: reg + 2, traceSource: 'Win32_ProcessStartTrace' },
      unmeasured
        ? { shownMs: null, shownByMs: 7300, source: 'trace', resolutionMs: null, regSpawns: reg, children: reg + 2, traceSource: 'Win32_ProcessStartTrace' }
        : { shownMs: shown, shownByMs: shown, source: 'trace', resolutionMs: 50, regSpawns: reg, children: reg + 2, traceSource: 'Win32_ProcessStartTrace' },
    ],
  })

  it('shows every figure per window in one folder, and says what the probes could not install', () => {
    const md = RP.renderProbes(folder('before', '2.1.3-beta.32', { 'n8-idle': { servicesPushesPerMin: 60, appCpu: 12.346 }, 'n8-busy-focused': { framesIn5s: 300 } }, starts(2400, 9))).join('\n')
    expect(md).toContain('## The beta.33 probes')
    expect(md).toContain('Build 2.1.3-beta.32 (before)')
    expect(md).toMatch(/\| Services pushes per minute \(renderer\) \| 60\.0 \| - \|/)
    expect(md).toMatch(/\| App CPU, % of one core \(cycles\) \| 12\.35 \| - \|/)
    expect(md).toMatch(/\| Frames drawn in 5 s \(tracing\) \| - \| 300 \|/)
    expect(md).toContain('n25: React hook absent after the reload, main inspector closed')
    expect(md).not.toContain('n8: ')
    expect(md).toMatch(/\| 1 \| 2400 \| - \| trace \| 50 \| 9 \| 11 \| Win32_ProcessStartTrace \|/)
    expect(md).toMatch(/\| \*\*median\*\* \| 2400 \| - \| - \| - \| 9 \| 11 \| - \|/)
    expect(md).not.toContain('already shown at their first poll')
  })

  it('shows a start whose first poll already found the window shown as a bound, not a time, and says the median leaves it out', () => {
    const md = RP.renderProbes(folder('before', '2.1.3-beta.32', { 'n8-idle': { appCpu: 9 } }, starts(2400, 9, 1))).join('\n')
    expect(md).toMatch(/\| Start \| Process start to window shown, ms \| Already shown at the first poll, by ms \| Timed from \|/)
    expect(md).toMatch(/\| 2 \| - \| 7300 \| trace \| - \| 9 \| 11 \| Win32_ProcessStartTrace \|/)
    expect(md).toContain("1 of the 2 starts found the window already shown at their first poll (main's inspector answered only after it showed): their time is only a bound, and the median leaves them out.")
  })

  it("shows the page's focus for every window, not only the focus windows, and says the plain windows ran unfocused on the VM", () => {
    const md = RP.renderProbes(folder('before', '2.1.3-beta.32', { 'n8-idle': { appCpu: 9 }, 'n8-busy': { appCpu: 12 }, 'n8-busy-focused': { framesIn5s: 300 }, 'n8-busy-unfocused': { framesIn5s: 4 } }, null)).join('\n')
    expect(md).toContain("### The page's focus in each window")
    expect(md).toContain('a window that does not emulate focus is measured with the page unfocused')
    expect(md).toMatch(/\| Page focus \| n8-idle \| n8-busy \| n8-busy-focused \| n8-busy-unfocused \|/)
    expect(md).toMatch(/\| At the window's start \| no, unfocused \| no, unfocused \| yes, no mark \| no, unfocused \|/)
    expect(md).toMatch(/\| At the window's end \| no, unfocused \| no, unfocused \| yes, no mark \| no, unfocused \|/)
    expect(md).toMatch(/\| As the frame trace started \| - \| - \| yes, no mark \| no, unfocused \|/)
    expect(md).toMatch(/\| As the frame trace ended \| - \| - \| yes, no mark \| no, unfocused \|/)
    expect(md).toMatch(/\| Focus emulation held \| - \| - \| yes \| - \|/)
    expect(md).toContain('it held only if the page still read focused as the hold was let go')
  })

  it('says no (lost) for a hold that started but whose page read unfocused at the release, and flags it in the compare even when both builds lost it', () => {
    const figs = { 'n8-busy': { appCpu: 10 }, 'n8-busy-focused': { framesIn5s: 4 } }
    // Chromium dropped the emulation part-way, the same way in both builds: the page focus rows agree.
    const lost = (tag: string) => (tag.endsWith('-focused') ? { start: yes, end: no, framesStart: yes, framesEnd: no, held: false, holdLost: 'lost' } : focusIn(tag))
    const md = RP.renderProbes(folder('before', '2.1.3-beta.32', figs, null, 'status=2,chunks=30', lost)).join('\n')
    expect(md).toMatch(/\| Focus emulation held \| - \| no \(lost\) \|/)
    const c = RP.compareFolders(folder('before', '2.1.3-beta.32', figs, null, 'status=2,chunks=30', lost), folder('after', '2.1.3-beta.33', figs, null, 'status=2,chunks=30', lost))
    expect(c.focusDiffers).toEqual([])
    expect(c.focusNotHeld).toEqual([{ tag: 'n8-busy-focused', before: 'no (lost)', after: 'no (lost)' }])
    expect(RP.renderCompare(c).join('\n')).toContain('**The focus emulation did not hold through n8-busy-focused (held: before no (lost), after no (lost)). The renderer, GPU and frame figures there are not the focused cost.**')
    // Held in both: nothing flagged.
    const held = RP.compareFolders(folder('before', '2.1.3-beta.32', figs, null), folder('after', '2.1.3-beta.33', figs, null))
    expect(held.focusNotHeld).toEqual([])
    expect(RP.renderCompare(held).join('\n')).not.toContain('did not hold')
  })

  it("says where the page's focus differed between the builds, where their renderer and frame figures do not compare", () => {
    const figs = { 'n8-busy': { appCpu: 10 }, 'n8-busy-focused': { framesIn5s: 300 } }
    const before = folder('before', '2.1.3-beta.32', figs, null)
    const same = RP.compareFolders(before, folder('after', '2.1.3-beta.33', figs, null))
    expect(same.focusDiffers).toEqual([])
    expect(RP.renderCompare(same).join('\n')).not.toContain('do not compare')
    // The after build's hold failed: its focused window was measured unfocused.
    const failed = (tag: string) => (tag.endsWith('-focused') ? { start: no, end: no, framesStart: no, framesEnd: no, held: false } : focusIn(tag))
    const c = RP.compareFolders(before, folder('after', '2.1.3-beta.33', figs, null, 'status=2,chunks=30', failed))
    expect(c.focusDiffers).toEqual([{ tag: 'n8-busy-focused', before: 'yes, no mark; frames yes, no mark', after: 'no, unfocused; frames no, unfocused' }])
    expect(RP.renderCompare(c).join('\n')).toContain("**The page's focus (has focus, motion mark) differed between the builds: n8-busy-focused before yes, no mark; frames yes, no mark, after no, unfocused; frames no, unfocused. Their renderer, GPU and frame figures there do not compare.**")
  })

  it('sets the before and after builds side by side, with the change, and says when their load differs', () => {
    const before = folder('before', '2.1.3-beta.32', { 'n8-idle': { servicesPushesPerMin: 60, appCpu: 10 }, 'n25-busy': { appCpu: 30 } }, starts(2400, 9))
    const after = folder('after', '2.1.3-beta.33', { 'n8-idle': { servicesPushesPerMin: 2, appCpu: 8 }, 'n8-busy-focused': { appCpu: 5 } }, starts(1800, 0, 1))
    const c = RP.compareFolders(before, after)
    expect(c.windows.rows.map((r) => [r.tag, r.key, r.before, r.after])).toEqual([['n8-idle', 'appCpu', 10, 8], ['n8-idle', 'servicesPushesPerMin', 60, 2]])
    expect(c.starts.map((r) => [r.key, r.before, r.after, r.diff])).toEqual([['shownMsMedian', 2400, 1800, -600], ['shownUnmeasured', 0, 1, 1], ['regSpawnsMedian', 9, 0, -9], ['childrenMedian', 11, 2, -9]])
    const md = RP.renderCompare(c).join('\n')
    expect(md).toContain('# The beta.33 probes: before 2.1.3-beta.32 against after 2.1.3-beta.33')
    expect(md).toMatch(/\| App CPU, % of one core \(cycles\) \| 10\.00 \| 8\.00 \| -2\.00 \| -20 % \|/)
    expect(md).toMatch(/\| Services pushes per minute \(renderer\) \| 60\.0 \| 2\.0 \| -58\.0 \| -97 % \|/)
    expect(md).toMatch(/\| reg\.exe in the first 20 s \(median\) \| 9 \| 0 \| -9 \| -100 % \|/)
    expect(md).toContain('Windows only one build has: n25-busy (before), n8-busy-focused (after).')
    expect(md).not.toContain('do not compare')
    const other = RP.renderCompare(RP.compareFolders(before, folder('after', '2.1.3-beta.33', {}, null, 'off'))).join('\n')
    expect(other).toContain('The two runs had different fake CLI load (status=2,chunks=30 against off): their figures do not compare.')
  })
})

describe('a window with no session row says so, and a window that lost tabs is not quoted', () => {
  const live = (min: number, max: number) => ({ role: 'fake-claude', minConcurrent: min, maxConcurrent: max })
  it('reads the sessions live from the CLI row, and says not measured, never 0, when there is none', () => {
    expect(R.sessionsLiveOf([live(10, 10), { role: 'main' }])).toEqual({ min: 10, max: 10 })
    expect(R.sessionsLiveOf([{ role: 'main' }, { role: 'renderer' }])).toBeNull()
    expect(R.sessionsLiveOf([])).toBeNull()
    expect(R.sessionsLiveWord({ sessionsLive: { min: 10, max: 10 } })).toBe('10')
    expect(R.sessionsLiveWord({ sessionsLive: { min: 9, max: 10 } })).toBe('9 to 10')
    expect(R.sessionsLiveWord({ sessionsLive: null })).toBe('not measured')
  })

  it('says not measured for a group none of whose roles gave a reading, and leaves it out of the repeat figures', () => {
    const none: Cell = { tag: 'n10-busy', roles: [role('main', 3, 'cycles')], appCpu: {} }
    expect(R.markGroup(R.groupCpu(none, 'terminals'))).toBe('not measured')
    const spread = R.repeatSpread([[none], [none]])
    expect(spread.rows.find((r) => r.label === 'Terminals total')!.byTag['n10-busy'].values).toEqual([])
    expect(spread.rows.find((r) => r.label === 'App total')!.byTag['n10-busy'].values).toEqual([3, 3])
  })

  it('compares the CLIs seen running with the tabs the window should have: fewer, or none seen, is not a figure for that window', () => {
    const w = (n: number | undefined, sessionsLive: { min: number; max: number } | null) => ({ tag: 'n10-busy', n, sessionsLive, roles: [], appCpu: {} })
    expect(R.tabsAllLive(w(10, { min: 10, max: 10 }))).toBe(true)
    expect(R.tabsAllLive(w(10, { min: 10, max: 11 }))).toBe(true)
    expect(R.tabsAllLive(w(10, { min: 9, max: 10 }))).toBe(false)
    expect(R.tabsAllLive(w(25, null))).toBe(false)
    // No expectation recorded (an older record, a hand-made cell): nothing to compare.
    expect(R.tabsAllLive(w(undefined, null))).toBe(true)
    expect(R.tabsAllLive(undefined)).toBe(true)
  })
})

describe('the stable-notes table: three builds side by side', () => {
  type Run = { windows?: Cell[]; day?: Record<string, any> }
  type Build = { label: string; version: string | null; machines?: string[]; probes: Run[]; day: Run[] }
  const S = R as unknown as {
    appCpuValue: (cell: Cell | undefined) => number | null
    appPrivateMb: (cell: Cell | undefined) => number | null
    summarise: (values: Array<number | null | undefined>) => { runs: number; mean: number; spread: number | null } | null
    stableTable: (builds: Build[]) => { builds: Array<{ label: string }>; rows: Array<{ key: string; label: string; cells: Array<{ runs: number; mean: number; spread: number | null; expected: number } | null> }> }
    stableTableDrawn: (builds: Build[]) => Record<string, unknown>
    renderStable: (builds: Build[], o?: Record<string, unknown>) => string[]
    runKind: (record: Record<string, unknown>) => string
  }
  const cellOf = (tag: string, cpu: number | null, privateMb = 100): Cell => ({ tag, roles: cpu === null ? [] : [{ role: 'main', cpuMean: cpu, cpuSource: 'cycles', privateMb }], appCpu: {} })
  const probes = (rest: number | null, ten: number | null, twentyFive: number | null | undefined): Run => ({
    windows: [cellOf('n10-idle', rest), cellOf('n10-busy', ten), ...(twentyFive === undefined ? [] : [cellOf('n25-busy', twentyFive)])],
  })
  const day = (o: Record<string, number | null> = {}): Run => ({ day: { startMb: 900, endMb: 1500, mbPerHour: 120, logLinesPerHour: 5000, fileCallsPerHour: 90000, fileSyncCallsPerHour: 30000, fileSyncMsPerHour: 4000, messagesPerSec: 80, hookEventsPerSec: 20, processesStarted: { total: 12, perHour: 8, names: { 'reg.exe': 12 } }, restMb: 1400, readings: [], tops: { files: [], messages: [], logShapes: [] }, ...o } })
  const build = (label: string, version: string, runs: Run[], days: Run[], machines = ['GitHub-hosted runner']): Build => ({ label, version, machines, probes: runs, day: days })
  const three = () => [
    build('2.1.2', '2.1.2', [probes(10, 20, 40), probes(11, 22, 44)], [day()]),
    build('2.1.3-beta.39', '2.1.3-beta.39', [probes(8, 16, 30), probes(8.5, 16.4, 30.5)], [day({ mbPerHour: 80 })]),
    build('candidate', '2.1.3-beta.40', [probes(6, 12, 20), probes(6.2, 12.2, 20.2)], [day({ mbPerHour: 40 })]),
  ]
  const table = (builds: Build[]) => S.renderStable(builds, {}).join('\n')
  const rowOf = (md: string, start: string) => md.split('\n').find((l) => l.startsWith('| ' + start)) || ''

  it('takes the app\'s CPU and private memory of a window, and nothing where the window gave none', () => {
    expect(S.appCpuValue(cellOf('x', 12.5))).toBe(12.5)
    expect(S.appCpuValue(cellOf('x', null))).toBeNull()
    expect(S.appCpuValue(undefined)).toBeNull()
    expect(S.appPrivateMb(cellOf('x', 1, 640))).toBe(640)
    expect(S.appPrivateMb(cellOf('x', null))).toBeNull()
    // The terminals are not the app's.
    const roles = [{ ...role('main', 1, 'cycles'), privateMb: 200 }, { ...role('renderer', 1, 'cycles'), privateMb: 300 }, { ...role('fake-claude', 1, 'cycles'), privateMb: 500 }]
    expect(S.appPrivateMb({ tag: 'x', roles, appCpu: {} })).toBe(500)
  })

  it('drops the processor cell of a window that lost tabs, so fewer live tabs never read as a saving', () => {
    const lost: Cell = { ...cellOf('n10-busy', 5), n: 10, sessionsLive: { min: 6, max: 10 } } as Cell
    const whole: Cell = { ...cellOf('n10-busy', 20), n: 10, sessionsLive: { min: 10, max: 10 } } as Cell
    expect(S.appCpuValue(lost)).toBeNull()
    expect(S.appCpuValue(whole)).toBe(20)
    const b: Build = { label: 'x', version: 'x', probes: [{ windows: [lost] }, { windows: [whole] }], day: [] }
    const md = table([b])
    expect(md).toMatch(/\| Processor with 10 working tabs \(% of one core, the app\) \| 20\.0 \(1 of 2 runs\) \|/)
    // And the table says which window it left out, and why.
    expect(md).toMatch(/x: n10-busy had fewer CLIs running than tabs, so its processor figure is not quoted/)
  })

  it("does not quote a day in which tabs were lost: its memory and counts read not measured, and a line names the readings", () => {
    const lost = (o: Record<string, number | null> = {}): Run => ({ day: { ...day(o).day!, tabsLost: ['day-30m', 'day-2h'] } })
    const md = table([build('2.1.2', '2.1.2', [probes(10, 20, 40)], [lost()]), build('2.1.3-beta.39', '2.1.3-beta.39', [probes(8, 16, 30)], [day()])])
    expect(rowOf(md, 'Memory after the day')).toContain('| not measured | 1500 (one run) |')
    expect(rowOf(md, 'File calls an hour')).toContain('| not measured | 90000 (one run) |')
    expect(md).toMatch(/2\.1\.2 lost tabs in its day \(day-30m, day-2h\)/)
    // A day with no lost tab is quoted as before.
    expect(table(three())).not.toContain('lost tabs in its day')
  })

  it('says why the processes started are not measured for a build whose watcher stopped, or did not arm', () => {
    const noted = (o: Record<string, unknown>): Run => ({ day: { ...day().day!, processesStarted: null, ...o } })
    const md = table([build('2.1.2', '2.1.2', [probes(10, 20, 40)], [noted({ startsNote: 'the watcher stopped 41 minutes before the end of the day' })]), build('2.1.3-beta.39', '2.1.3-beta.39', [probes(8, 16, 30)], [noted({ startsError: 'the process-start watcher did not start listening' })]), build('candidate', 'c', [probes(6, 12, 20)], [day()])])
    expect(rowOf(md, 'Processes started an hour under the app')).toContain('| not measured | not measured | 8.0 (one run) |')
    expect(md).toContain('2.1.2: processes started not measured: the watcher stopped 41 minutes before the end of the day.')
    expect(md).toContain('2.1.3-beta.39: processes started not measured: the process-start watcher did not start listening.')
    expect(md).not.toContain('candidate: processes started not measured')
  })

  // Review finding: the sentence meant for the stable notes called the processor and memory cells "the app's own processes", but
  // the figure also holds the session helper, its holders and the vision browser (196 to 232 MB of the quick day's 937 to 1,399).
  it('says what is in the figure it calls the app, and does not call it the app\'s own processes', () => {
    const md = table(three())
    expect(md).toContain('"The app" in a row is the Electron processes')
    expect(md).toContain('the session helper and its holders')
    expect(md).toContain('the vision browser')
    expect(md).toMatch(/shells, console hosts and CLIs of the sessions are not in it/)
    expect(md).not.toContain("the app's own processes")
  })

  // Review finding (the recheck's, the escalated review's): the table's words said the stand-in's processor cost was "a little lower than
  // the real one", but no processor cell holds a hook event's cost at all: the probes send none, and the day's sampler counts a process
  // only when two readings of 5 s hold it, so the short processes a hook event starts (about 39 a second in a held session) read 0.01 %.
  it('says that no probes or day processor cell holds the cost of a hook event or of the short processes it starts, only their number, and where it is costed', () => {
    const md = table(three())
    expect(md).toContain('The processor cells come from the probes, which send no hook events')
    expect(md).toContain('no probes or day processor cell holds what a hook event costs')
    expect(md).toContain('the short processes a hook event starts are in no processor cell: they are counted ("Processes started an hour under the app") and not costed there')
    expect(md).not.toMatch(/a little lower/)
    // Review finding (HOOK40 PR 1): the notes said, beside the two hook rows that cost them, that no cell holds the cost and that a build is "not charged for it".
    expect(md).not.toContain('no processor cell holds what a hook event costs')
    expect(md).not.toContain('not charged for it in the processor rows')
    expect(md).toContain('their cost is in the two hook rows')
  })

  // Review finding (HOOK40 PR 1): the sentence still said the stand-in starts the helper's hook command "without the shell", which is now only
  // the program form's: the shell form goes through the shell, four processes an event on Windows.
  it('says the stand-in starts the shell form through the shell and the program form directly, not "without the shell" of both', () => {
    const md = table(three())
    expect(md).not.toContain('but without the shell')
    expect(md).toContain("one start of the helper's hook command for a held session: the shell form through the shell as Claude Code starts it, the program form directly")
  })

  // Review finding (the recheck's): for 2.1.2 the table said "Processes started not measured." beside its own row, "0.0 an hour". The
  // process-start watcher was heard to the end and the answer was none; "not measured" is for a day whose watcher was not.
  it('lists the commonest processes started beside the commonest file names, log lines and messages', () => {
    const withStarted = (started: unknown, processesStarted: unknown): Build => ({ label: 'a', version: 'a', machines: ['GitHub-hosted runner'], probes: [], day: [{ day: { ...day().day!, processesStarted, tops: { files: [], messages: [], logShapes: [], started } } }] })
    const md = table([withStarted([{ name: 'aicc-helper.exe', perHour: 70500 }, { name: 'conhost.exe', perHour: 70400 }], { total: 141, perHour: 140900, names: {} })])
    expect(md).toContain('Processes started aicc-helper.exe 70500 an hour; conhost.exe 70400 an hour.')
  })

  it('says none for the processes started when the day was watched to its end and the build started none, and not measured when it was not watched', () => {
    const withStarted = (processesStarted: unknown): Build => ({ label: 'a', version: 'a', machines: ['GitHub-hosted runner'], probes: [], day: [{ day: { ...day().day!, processesStarted, tops: { files: [], messages: [], logShapes: [], started: [] } } }] })
    // Measured, and none: the row above says 0.0 an hour, so the line below must not say it was not measured.
    const none = table([withStarted({ total: 0, perHour: 0, names: {} })])
    expect(none).toContain('Processes started none.')
    expect(none).not.toContain('Processes started not measured.')
    expect(rowOf(none, 'Processes started an hour under the app')).toContain('0.0 (one run)')
    // Not measured: the watcher stopped or did not arm, so there is no figure; a build in that state is never read as none.
    for (const missing of [null, undefined]) {
      const md = table([withStarted(missing)])
      expect(md).toContain('Processes started not measured.')
      expect(md).not.toContain('Processes started none.')
    }
  })

  it('is the mean of the runs with their spread, from the values it has', () => {
    expect(S.summarise([10, 11])).toEqual({ runs: 2, mean: 10.5, spread: 1 })
    expect(S.summarise([7])).toEqual({ runs: 1, mean: 7, spread: null })
    expect(S.summarise([null, 7, undefined, Number.NaN])).toEqual({ runs: 1, mean: 7, spread: null })
    expect(S.summarise([])).toBeNull()
    expect(S.summarise([null, null])).toBeNull()
  })

  it('puts the builds in the order given, one column each, with the ten rows the notes quote (the two hook rows after the processor rows)', () => {
    const t = S.stableTable(three())
    expect(t.builds.map((b) => b.label)).toEqual(['2.1.2', '2.1.3-beta.39', 'candidate'])
    expect(t.rows.map((r) => r.key)).toEqual(['cpuRest', 'cpu10', 'cpu25', 'hookCpu', 'hookMs', 'memStart', 'memEnd', 'mbPerHour', 'logPerHour', 'filePerHour'])
    const md = table(three())
    expect(md).toContain('| Figure | 2.1.2 | 2.1.3-beta.39 | candidate |')
    const reversed = table(three().reverse())
    expect(reversed).toContain('| Figure | candidate | 2.1.3-beta.39 | 2.1.2 |')
  })

  it('gives each processor cell as the mean of the two runs with their spread, the day\'s as one run', () => {
    const md = table(three())
    expect(rowOf(md, 'Processor at rest')).toContain('| 10.5 (spread 1.0) | 8.3 (spread 0.5) | 6.1 (spread 0.2) |')
    expect(rowOf(md, 'Processor with 10 working tabs')).toContain('| 21.0 (spread 2.0) |')
    expect(rowOf(md, 'Processor with 25 working tabs')).toContain('| 42.0 (spread 4.0) |')
    expect(rowOf(md, 'MB an hour')).toContain('| 120.0 (one run) | 80.0 (one run) | 40.0 (one run) |')
    expect(rowOf(md, 'Lines added to app.log an hour')).toContain('5000 (one run)')
    expect(rowOf(md, 'File calls an hour')).toContain('90000 (one run)')
    expect(rowOf(md, 'Memory after start')).toContain('900 (one run)')
    expect(rowOf(md, 'Memory after the day')).toContain('1500 (one run)')
  })

  it('says not measured where a build cannot give the cell, and never a zero', () => {
    const builds = three()
    // No 25-tab window, no reading of the log or of the file calls, no app CPU in its idle window.
    builds[0] = build('2.1.2', '2.1.2', [probes(null, 20, undefined), probes(null, 22, undefined)], [day({ logLinesPerHour: null, fileCallsPerHour: null, startMb: null })])
    const md = table(builds)
    expect(rowOf(md, 'Processor at rest')).toMatch(/\| not measured \| 8\.3/)
    expect(rowOf(md, 'Processor with 25 working tabs')).toMatch(/\| not measured \| 30\.3/)
    expect(rowOf(md, 'Lines added to app.log an hour')).toMatch(/\| not measured \| 5000/)
    expect(rowOf(md, 'File calls an hour')).toMatch(/\| not measured \| 90000/)
    expect(rowOf(md, 'Memory after start')).toMatch(/\| not measured \| 900/)
    // A build with no day run at all, and no probes run at all, is not measured throughout, not zero.
    const bare = [build('2.1.2', '2.1.2', [], []), three()[2]]
    const bareMd = table(bare)
    for (const l of bareMd.split('\n').filter((x) => /^\| (Processor|Memory|MB an hour|Lines|File calls)/.test(x))) {
      expect(l, l).toMatch(/\| not measured \|/)
      expect(l).not.toMatch(/\| 0(\.0+)? ?(\(|\|)/)
    }
  })

  // 2.1.3-beta.40, DRAW40: how often the window draws, in every table, so that the next build that draws more is seen.
  describe('how often the window draws', () => {
    const at = (n: number, layouts: number | null, frames: number | null) => ({ tag: `n${n}-busy`, n, sessionsLive: { min: n, max: n }, roles: [], appCpu: {}, renderer: layouts === null ? null : { layoutsPerSec: layouts }, framesMadePerSec: frames, framesDrawnPerSec: frames === null ? null : frames / 2 })
    const draws = (label: string, one: [number | null, number | null], ten: [number | null, number | null]) => build(label, label, [1, 2].map(() => ({ kind: 'probes', windows: [at(1, ...one), at(10, ...ten)] })) as never, [day()])

    it('has a row for the frames and one for the layouts at 1 and at 10 working tabs, and names each that is more than a tenth over the first build', () => {
      const md = table([draws('2.1.2', [31.2, 30], [39.7, 34]), draws('candidate', [72, 64.1], [42, 64.2])])
      expect(rowOf(md, 'Layouts a second, 1 working tab')).toBe('| Layouts a second, 1 working tab | 31.2 (spread 0.0) | 72.0 (spread 0.0) |')
      expect(rowOf(md, 'Frames the window makes a second, 10 working tabs')).toBe('| Frames the window makes a second, 10 working tabs | 34.0 (spread 0.0) | 64.2 (spread 0.0) |')
      const line = md.split('\n').find((l) => l.startsWith('**Draws more than'))!
      expect(line).toBe('**Draws more than 2.1.2:** candidate, frames the window makes a second, 1 working tab: 64.1 against 30.0; candidate, frames the window draws a second, 1 working tab: 32.0 against 15.0; candidate, layouts a second, 1 working tab: 72.0 against 31.2; candidate, frames the window makes a second, 10 working tabs: 64.2 against 34.0; candidate, frames the window draws a second, 10 working tabs: 32.1 against 17.0. The drawing part (`perf_parts: drawing`) says what asks for it.')
      // 42 is within a tenth of 39.7.
      expect(line).not.toContain('layouts a second, 10 working tabs')
      // Frames drawn are their own row: a build that makes as many frames as the first but draws more of them is named too.
      expect(rowOf(md, 'Frames the window draws a second, 10 working tabs')).toBe('| Frames the window draws a second, 10 working tabs | 17.0 (spread 0.0) | 32.1 (spread 0.0) |')
      expect(line).toContain('candidate, frames the window draws a second, 10 working tabs: 32.1 against 17.0')
    })

    const lineOf = (md: string, start: string) => md.split('\n').find((l) => l.startsWith(start))
    const unreadLine = (md: string) => lineOf(md, 'Not read, so not judged:')

    it('says so when none does, and says none of what it could not judge', () => {
      const all = table([draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [30, 31], [38, 33])])
      expect(lineOf(all, 'No build draws')).toBe('No build draws more than 2.1.2 by more than a tenth, two a second and the spread of either build\'s runs.')
      expect(unreadLine(all)).toBeUndefined()
    })

    it('never takes a cell that was not read for one that draws less: the line names what was not judged and claims no clean result', () => {
      const md = table([draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [30, 31], [null, null])])
      expect(rowOf(md, 'Layouts a second, 10 working tabs')).toContain('| not measured |')
      expect(lineOf(md, 'No build draws')).toBe('No build draws more than 2.1.2 by more than a tenth, two a second and the spread of either build\'s runs, in the figures that were read.')
      expect(unreadLine(md)).toBe('Not read, so not judged: frames the window makes a second, 10 working tabs (candidate); frames the window draws a second, 10 working tabs (candidate); layouts a second, 10 working tabs (candidate).')
    })

    it('judges nothing when the build it is held against has no reading, and says that instead of a clean result', () => {
      const md = table([draws('2.1.2', [null, null], [null, null]), draws('candidate', [72, 64], [78, 64])])
      expect(lineOf(md, 'No build draws')).toBeUndefined()
      expect(lineOf(md, '**Draws more')).toBeUndefined()
      expect(unreadLine(md)).toContain('layouts a second, 1 working tab (2.1.2)')
      expect(unreadLine(md)!.split('; ')).toHaveLength(6)
    })

    it('keeps its section when the probes ran and no count was read, and says the guard could not run; a table with no probes has none', () => {
      const md = table([draws('2.1.2', [null, null], [null, null])])
      expect(md).toContain('## How often the window draws')
      expect(md).toContain("The window's drawing was not read in any build, so the guard could not run.")
      expect(rowOf(md, 'Layouts a second, 1 working tab')).toContain('| not measured |')
      expect(table([build('2.1.2', '2.1.2', [], [day()])])).not.toContain('How often the window draws')
    })

    it('counts follow the load, not the processor: no star on a cell for builds that ran on two, and the guard says it is a pointer then', () => {
      const two = [draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [72, 64], [78, 64])].map((b, i) => ({ ...b, processors: { probes: [{ name: `Test CPU ${i}`, mhz: 2445 }], day: [] } }))
      const md = table(two as Build[])
      expect(md).toContain('(!) The builds')
      expect(rowOf(md, 'Layouts a second, 1 working tab')).not.toContain('(!)')
      expect(lineOf(md, '**Draws more than 2.1.2:**')).toBeDefined()
      expect(lineOf(md, '(!) The guard above')).toBe("(!) The guard above compares builds whose probes ran on processors that differ or cannot be shown to be the same, and a count also follows the processor when the window's main thread cannot keep up: read it as a pointer to the drawing part, not as a verdict.")
      // On one processor the note is not there.
      expect(lineOf(table([draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [72, 64], [78, 64])]), '(!) The guard above')).toBeUndefined()
    })

    it('says what its counts are held to: this table, not another dispatch', () => {
      const md = table([draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [72, 64], [78, 64])])
      expect(md).toContain('compare them across the builds of this table')
      expect(md).not.toContain('also compare with a table from another dispatch')
    })

    // The probes read each count once for each round, and a run's reading is a few seconds of a figure that comes and goes.
    const perRun = (label: string, runs: Array<[number, number]>) => build(label, label, runs.map(([layouts, frames]) => ({ kind: 'probes', windows: [at(1, 30, 30), at(10, layouts, frames)] })) as never, [day()])
    it('names a build only when it is over the first by more than either build\'s spread, as well as by a tenth and two a second', () => {
      // 2.1.2 read 40 and 60 frames a second at 10 tabs (mean 50, spread 20): a build at 59 is over a tenth and 2, not over its spread.
      const within = table([perRun('2.1.2', [[40, 40], [60, 60]]), perRun('candidate', [[58, 58], [60, 60]])])
      expect(lineOf(within, '**Draws more')).toBeUndefined()
      expect(lineOf(within, 'No build draws')).toBe('No build draws more than 2.1.2 by more than a tenth, two a second and the spread of either build\'s runs.')
      // At 71 it is.
      const over = table([perRun('2.1.2', [[40, 40], [60, 60]]), perRun('candidate', [[70, 70], [72, 72]])])
      expect(lineOf(over, '**Draws more than 2.1.2:**')).toContain('candidate, frames the window makes a second, 10 working tabs: 71.0 against 50.0')
      // The spread of the build that draws more counts as well.
      const wide = table([perRun('2.1.2', [[40, 40], [42, 42]]), perRun('candidate', [[40, 40], [80, 80]])])
      expect(lineOf(wide, '**Draws more')).toBeUndefined()
    })

    it('holds a build to a tenth AND two a second, so a small count is not named for a small step', () => {
      const small = table([draws('2.1.2', [10, 10], [10, 10]), draws('candidate', [11.5, 11.5], [11.5, 11.5])])
      expect(lineOf(small, 'No build draws')).toBe('No build draws more than 2.1.2 by more than a tenth, two a second and the spread of either build\'s runs.')
      const over = table([draws('2.1.2', [25, 25], [25, 25]), draws('candidate', [28, 28], [28, 28])])
      expect(lineOf(over, '**Draws more than 2.1.2:**')).toContain('candidate, layouts a second, 1 working tab: 28.0 against 25.0')
    })

    it('holds the build against 2.1.2 when it is in the table, wherever it stands, and against the first build when it is not', () => {
      const flipped = table([draws('candidate', [72, 64], [78, 64]), draws('2.1.2', [31, 30], [39, 34])])
      // The candidate stands first, and it is the candidate that is named, against 2.1.2.
      expect(lineOf(flipped, '**Draws more than 2.1.2:**')).toContain('candidate, layouts a second, 1 working tab: 72.0 against 31.0')
      expect(lineOf(flipped, 'No build draws')).toBeUndefined()
      const named = table([draws('2.1.3-beta.39', [31, 30], [39, 34]), draws('2.1.2', [30, 30], [38, 34]), draws('candidate', [72, 64], [78, 64])])
      expect(lineOf(named, '**Draws more than 2.1.2:**')).toContain('candidate, layouts a second, 1 working tab: 72.0 against 30.0')
      expect(lineOf(named, '**Draws more than 2.1.2:**')).not.toContain('2.1.3-beta.39,')
      const noBaseline = table([draws('2.1.3-beta.39', [31, 30], [39, 34]), draws('candidate', [72, 64], [78, 64])])
      expect(lineOf(noBaseline, '**Draws more than 2.1.3-beta.39:**')).toBeDefined()
    })

    it('writes the guard into the data of stable-notes.json: whom it held, who was named, and what was not read', () => {
      const guard = (builds: Build[]) => S.stableTableDrawn(builds).drawGuard
      expect(guard([draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [72, 64], [null, null])])).toMatchObject({
        against: '2.1.2',
        more: [{ build: 'candidate', label: 'Frames the window makes a second, 1 working tab', mean: 64, base: 30 }, { build: 'candidate', label: 'Frames the window draws a second, 1 working tab', mean: 32, base: 15 }, { build: 'candidate', label: 'Layouts a second, 1 working tab', mean: 72, base: 31 }],
        unread: [{ label: 'Frames the window makes a second, 10 working tabs', builds: ['candidate'] }, { label: 'Frames the window draws a second, 10 working tabs', builds: ['candidate'] }, { label: 'Layouts a second, 10 working tabs', builds: ['candidate'] }],
        judged: 3,
      })
    })

    // A lane beside this one (the hooks off/on pairs) edits stableTable too: the counts and the guard are built beside it, from its table, so
    // the lines of stableTable are the lane base's and a merge that keeps both sides has nothing to settle there.
    it('builds the counts and the guard beside stableTable and not inside it', () => {
      const builds = [draws('2.1.2', [31, 30], [39, 34]), draws('candidate', [72, 64], [78, 64])]
      const plain = S.stableTable(builds) as unknown as Record<string, unknown>
      expect(Object.keys(plain)).not.toContain('draws')
      expect(Object.keys(plain)).not.toContain('drawGuard')
      const drawn = S.stableTableDrawn(builds)
      expect(drawn).toMatchObject({ builds: plain.builds, rows: plain.rows, extras: plain.extras, processorsDiffer: plain.processorsDiffer })
      expect((drawn.draws as unknown[]).length).toBe(6)
    })
  })

  it('says how many runs a cell has when one of them could not be read', () => {
    const builds = three()
    builds[1] = build('2.1.3-beta.39', '2.1.3-beta.39', [probes(8, 16, 30), probes(null, 16.4, 30.5)], [day()])
    expect(rowOf(table(builds), 'Processor at rest')).toContain('8.0 (1 of 2 runs)')
  })

  it('flags a spread of a quarter of the mean or more, and says what the flag means', () => {
    const builds = three()
    // Spread 2 on a mean of 5: more than a quarter. 2.1 on 20: less.
    builds[0] = build('2.1.2', '2.1.2', [probes(4, 20, 40), probes(6, 22.1, 44)], [day()])
    const md = table(builds)
    expect(rowOf(md, 'Processor at rest')).toContain('5.0 (spread 2.0) *')
    expect(rowOf(md, 'Processor with 10 working tabs')).not.toContain('*')
    expect(md).toMatch(/\* The spread of the runs is a quarter of the mean or more: not a figure to quote/)
    expect(table(three())).not.toMatch(/The spread of the runs is a quarter/)
  })

  // Review finding (escalated): each build's probes ran on a runner of their own, the table said only "GitHub-hosted runner", and
  // the spread beside a cell is two runs on ONE runner, so a processor cell moved with the runner drawn and nothing showed it. The
  // table names the processor of each build's probes and days, and stars the processor cells when the probes did not all run on the
  // same one. Review finding (the recheck's): a clock does not name a processor (an EPYC 9V74 and an EPYC 9V45 both report 2,596
  // MHz, and the same build read 132.0 and 171.1 on 2,596 MHz in two dispatches), so where only the clock is known the table says
  // "name not recorded" and does not take equal clocks as one processor.
  describe('the processor each build ran on', () => {
    const on = (probesOn: Array<{ name?: string | null; mhz?: number | null }>, dayOn: Array<{ name?: string | null; mhz?: number | null }> = probesOn) => ({ probes: probesOn.map((p) => ({ name: null, mhz: null, ...p })), day: dayOn.map((p) => ({ name: null, mhz: null, ...p })) })
    const withProc = (b: Build, processors: ReturnType<typeof on>): Build => ({ ...b, processors } as Build)
    const two = (a: ReturnType<typeof on>, b: ReturnType<typeof on>) => [withProc(build('2.1.2', '2.1.2', [probes(10, 20, 40), probes(11, 22, 44)], [day()]), a), withProc(build('2.1.3-beta.39', '2.1.3-beta.39', [probes(8, 16, 30), probes(8.5, 16.4, 30.5)], [day()]), b)]
    const NOT_REC = ' (name not recorded)'

    it("names each build's processor for the probes and for the day, beside the kind of machine", () => {
      const md = table(two(on([{ name: 'Test CPU A', mhz: 2445 }], [{ name: 'Test CPU A', mhz: 2445 }]), on([{ name: 'Test CPU B', mhz: 2596 }], [{ name: 'Test CPU C', mhz: 2300 }])))
      expect(md).toContain('Processors of the probes: 2.1.2 Test CPU A (2445 MHz); 2.1.3-beta.39 Test CPU B (2596 MHz).')
      expect(md).toContain('Processors of the days: 2.1.2 Test CPU A (2445 MHz); 2.1.3-beta.39 Test CPU C (2300 MHz).')
      expect(md).toContain('Measured on: GitHub-hosted runner.')
    })

    it('prints "name not recorded" beside a clock whose processor has no name, for the probes and for the day', () => {
      const md = table(two(on([{ mhz: 2445 }], [{ mhz: 2445 }]), on([{ mhz: 2596 }], [{ mhz: 2300 }])))
      expect(md).toContain(`Processors of the probes: 2.1.2 2445 MHz${NOT_REC}; 2.1.3-beta.39 2596 MHz${NOT_REC}.`)
      expect(md).toContain(`Processors of the days: 2.1.2 2445 MHz${NOT_REC}; 2.1.3-beta.39 2300 MHz${NOT_REC}.`)
    })

    it("stars the processor cells, and says why, when the builds' probes did not run on the same processor", () => {
      const md = table(two(on([{ name: 'Test CPU A', mhz: 2445 }]), on([{ name: 'Test CPU B', mhz: 2596 }])))
      for (const start of ['Processor at rest', 'Processor with 10 working tabs', 'Processor with 25 working tabs']) {
        const cells = rowOf(md, start).split('|').slice(2, 4)
        expect(cells.every((c) => c.includes(' (!)')), start).toBe(true)
      }
      // The memory and the counts of the day are not processor cells.
      for (const start of ['Memory after start', 'MB an hour', 'Lines added to app.log an hour', 'File calls an hour']) expect(rowOf(md, start), start).not.toContain('(!)')
      expect(md).toMatch(/\(!\) The builds' probes did not all run on the same processor \(2\.1\.2 Test CPU A \(2445 MHz\); 2\.1\.3-beta\.39 Test CPU B \(2596 MHz\)\), so their processor cells do not compare/)
    })

    it('stars nothing when the probes ran on one processor, whatever the days ran on', () => {
      const a = { name: 'Test CPU A', mhz: 2596 }
      const md = table(two(on([a], [{ name: 'Test CPU A', mhz: 2445 }]), on([a], [{ name: 'Test CPU C', mhz: 2300 }])))
      expect(md).not.toContain('(!)')
      expect(md).toContain('Processors of the days: 2.1.2 Test CPU A (2445 MHz); 2.1.3-beta.39 Test CPU C (2300 MHz).')
    })

    it('tells processors apart by their name only: two builds with the same clock and no name are not shown to share a processor', () => {
      const a = (name: string) => on([{ name, mhz: 2445 }])
      expect(table(two(a('Test CPU A'), a('Test CPU B')))).toContain('(!) The builds')
      expect(table(two(a('Test CPU A'), a('Test CPU A')))).not.toContain('(!)')
      expect(table(two(a('Test CPU A'), on([{ name: '  Test  CPU A ', mhz: 2445 }])))).not.toContain('(!)')
      expect(table(two(a('Test CPU A'), a('Test CPU A')))).toContain('Processors of the probes: 2.1.2 Test CPU A (2445 MHz); 2.1.3-beta.39 Test CPU A (2445 MHz).')
      // The finding's case: both folders hold only 2,596 MHz, which an EPYC 9V74 and an EPYC 9V45 both report. The same clock
      // is no proof of one processor: the cells are starred, and the line says the name was not recorded.
      const md = table(two(on([{ mhz: 2596 }]), on([{ mhz: 2596 }])))
      expect(rowOf(md, 'Processor with 10 working tabs').split('|').slice(2, 4).every((c) => c.includes(' (!)'))).toBe(true)
      expect(md).toMatch(/\(!\) The builds' probes cannot be shown to have run on the same processor/)
      expect(md).toContain('a processor whose name was not recorded is known by its clock only, and two processors can report the same clock')
      expect(md).not.toContain('did not all run on the same processor')
      // A named processor beside one known by its clock only: the clock may be another processor's, so it is not shown either.
      const mixed = table(two(on([{ name: 'Test CPU A', mhz: 2596 }]), on([{ mhz: 2596 }])))
      expect(mixed).toMatch(/\(!\) The builds' probes cannot be shown to have run on the same processor \(2\.1\.2 Test CPU A \(2596 MHz\); 2\.1\.3-beta\.39 2596 MHz \(name not recorded\)\)/)
      // Two names are two processors, whatever else is missing: that is the plainer line.
      expect(table(two(on([{ name: 'Test CPU A', mhz: 2596 }, { mhz: 2596 }]), a('Test CPU B')))).toContain('did not all run on the same processor')
      // One probes folder, known by its clock only, has nothing to be compared with.
      expect(table([withProc(build('2.1.2', '2.1.2', [probes(10, 20, 40)], [day()]), on([{ mhz: 2596 }]))])).not.toContain('(!)')
    })

    it('stars them when one build\'s own two probe runs were on two processors', () => {
      const md = table(two(on([{ name: 'Test CPU A', mhz: 2445 }, { name: 'Test CPU B', mhz: 2596 }]), on([{ name: 'Test CPU B', mhz: 2596 }])))
      expect(rowOf(md, 'Processor with 10 working tabs')).toContain('(!)')
      expect(md).toContain('2.1.2 Test CPU A (2445 MHz) and Test CPU B (2596 MHz)')
      // The same, known by the clock only: two clocks, two processors, each said to have no name.
      const bare = table(two(on([{ mhz: 2445 }, { mhz: 2596 }]), on([{ mhz: 2596 }])))
      expect(rowOf(bare, 'Processor with 10 working tabs')).toContain('(!)')
      expect(bare).toContain(`2.1.2 2445 MHz${NOT_REC} and 2596 MHz${NOT_REC}`)
    })

    it('does not star what it cannot compare: a build whose processor was not recorded is named so', () => {
      const md = table(two(on([]), on([{ mhz: 2596 }])))
      expect(md).not.toContain('(!)')
      expect(md).toContain(`Processors of the probes: 2.1.2 not recorded; 2.1.3-beta.39 2596 MHz${NOT_REC}.`)
      // Nothing recorded anywhere: no line at all, as before.
      expect(table(three())).not.toContain('Processors of the probes')
    })

    // Review finding (the recheck's): the README, the table's note and the fragment said the same build read "up to a fifth apart on
    // two processors", and gave beta.39 on 2,596 MHz twice as 134 and 132. The recheck's own run read 132.0 and 171.1 at 2,596 MHz
    // (2.1.2: 79.0 and 97.6), 30 % apart between two dispatches at one clock. A processor figure compares only with the other
    // builds of the same probes leg.
    it("says the same build has read up to 30 % apart between dispatches, even at the same clock, and that a processor figure compares only within one probes leg", () => {
      const md = table(two(on([{ name: 'Test CPU A', mhz: 2445 }]), on([{ name: 'Test CPU B', mhz: 2596 }])))
      expect(md).toContain('has read up to 30 % apart between dispatches, even at the same clock')
      expect(md).not.toMatch(/a fifth/)
      for (const m of [md, table(three())]) {
        expect(m).toContain('A processor figure compares only with the other builds of the same probes leg')
        expect(m).toContain("never with a table from another dispatch")
      }
    })
  })

  it('writes beside the table what it was measured on, and what the figures are and are not', () => {
    const md = table(three())
    expect(md).toContain('Measured on: GitHub-hosted runner.')
    expect(md).toContain("The runner draws terminals without a graphics card, so the window's figures compare builds and are not those of a desktop; Windows only.")
    expect(md).toMatch(/minute 30 to the end/)
    const mixed = table([build('a', '1', [probes(1, 2, 3)], [day()], ['Hyper-V test VM']), build('b', '2', [probes(1, 2, 3)], [day()], ['GitHub-hosted runner'])])
    expect(mixed).toMatch(/not all measured on the same kind of machine/)
    expect(table([build('a', '1', [probes(1, 2, 3)], [day()], [])])).toContain('Measured on: not recorded')
  })

  it('lists beside it what else the day counted: file calls on the thread, messages, processes started, the heaps', () => {
    const md = table(three())
    expect(md).toMatch(/File calls an hour that held main's thread/)
    expect(rowOf(md, 'Messages to the window a second')).toContain('80.0 (one run)')
    expect(rowOf(md, 'Hook events that reached the window a second')).toContain('20.0 (one run)')
    expect(rowOf(md, 'Processes started an hour under the app')).toContain('8.0 (one run)')
    expect(rowOf(md, 'Memory after 10 minutes at rest')).toContain('1400 (one run)')
  })

  it('tells a day from a probes run by what the run recorded, and a quick check from the real thing', () => {
    expect(S.runKind({ options: { day: true, probes: true } })).toBe('day')
    expect(S.runKind({ options: { probes: true } })).toBe('probes')
    expect(S.runKind({ options: {} })).toBe('grid')
    expect(S.runKind({})).toBe('grid')
    const quick = S.renderStable(three(), { quick: true }).join('\n')
    expect(quick).toMatch(/A quick check of the harness: these figures are not to be quoted/)
    expect(table(three())).not.toMatch(/quick check/)
  })
})

// 2.1.3-beta.40, DRAW40: the figure a drawing run's switches are judged by is the window and the GPU process together.
describe('the figures a drawing reading is judged by', () => {
  const D = req('./lib/drawing.cjs') as { compareSwitches: (r: unknown[]) => { rows: Array<Record<string, any>> } }
  const figures = (R as unknown as { drawingFigures: (cell: Record<string, unknown>, counts: Record<string, unknown> | null) => Record<string, number | null> }).drawingFigures
  const reading = (renderer: number | null, gpu: number | null, live = true) => ({ tag: 'n10-as-is-1', n: 10, sessionsLive: { min: live ? 10 : 7, max: 10 }, roles: [role('renderer', renderer, 'cycles'), role('gpu', gpu, 'cycles'), role('main', 3, 'cycles')], appCpu: {}, renderer: { layoutsPerSec: 72, recalcStylesPerSec: 90 } })
  const counts = { kinds: { commit: { perSec: 64 }, frames: { perSec: 63 } } }

  it('is the window and the GPU process together, with the counts of its trace', () => {
    expect(figures(reading(80, 40), counts)).toMatchObject({ draw: 120, renderer: 80, gpu: 40, main: 3, layouts: 72, styles: 90, commits: 64, frames: 63 })
  })

  it('is not read when either process gave none, or a tab had no live terminal, and the counts are not read without a trace', () => {
    expect(figures(reading(80, null), counts).draw).toBeNull()
    expect(figures(reading(null, 40), counts).draw).toBeNull()
    expect(figures(reading(80, 40, false), counts)).toMatchObject({ draw: null, renderer: null, gpu: null })
    expect(figures(reading(80, 40), null)).toMatchObject({ draw: 120, commits: null, frames: null })
  })

  // DRAW43: the terminal engine shows in what reaches the window and in what the console hosts cost.
  it('carries the messages that reached the window and the console hosts of the tabs', () => {
    const cell = { ...reading(80, 40), roles: [...reading(80, 40).roles, { ...role('pty-host', 6, 'cycles'), privateMb: 55 }] }
    const rates = { dataCallsPerSessionPerSec: 40, dataUnder1PerSessionPerSec: 5, dataUnder4PerSessionPerSec: 6, dataUnder17PerSessionPerSec: 8 }
    const f = (figures as unknown as (c: unknown, n: unknown, b: unknown) => Record<string, number | null>)(cell, counts, rates)
    expect(f).toMatchObject({ arrivals: 40, gap1: 5, gap4: 6, gap17: 8, hostMb: 5.5, hostCpu: 6 })
    // No counts from the window and no console host seen: not read, never zero.
    expect(figures(reading(80, 40), counts)).toMatchObject({ arrivals: null, gap1: null, hostMb: null, hostCpu: null })
  })

  it('lets a switch that took both away count as proved against the readings on either side of it', () => {
    const at = (sw: string | null, c: ReturnType<typeof reading>) => ({ switch: sw, figures: figures(c, counts) })
    const { rows } = D.compareSwitches([at(null, reading(80, 40)), at('no-effects', reading(60, 20)), at(null, reading(84, 38))])
    expect(rows[0].figures.draw).toEqual({ asIs: 121, off: 80, taken: 41, spread: 2 })
    expect(rows[0].verdict).toBe('proved')
  })
})

describe('the stable-notes table: a day that did not carry the same load', () => {
  type Run = { day?: Record<string, any> }
  type Build = { label: string; version: string | null; machines?: string[]; probes: Run[]; day: Run[] }
  const S = R as unknown as { renderStable: (builds: Build[], o?: Record<string, unknown>) => string[] }
  const day = (hook: number | null): Run => ({ day: { startMb: 900, endMb: 1500, mbPerHour: 120, logLinesPerHour: 5000, fileCallsPerHour: 90000, messagesPerSec: 80, hookEventsPerSec: hook, restMb: 1400, readings: [], tops: { files: [], messages: [], logShapes: [] } } })
  const build = (label: string, hook: number | null, days = [day(hook)]): Build => ({ label, version: label, machines: ['GitHub-hosted runner'], probes: [], day: days })
  const md = (builds: Build[]) => S.renderStable(builds, {}).join('\n')
  const NOTE = /not like for like/

  it('says so, naming the build, when a build got far fewer hook events than another: its log, file and memory figures carry a lighter load', () => {
    const out = md([build('2.1.2', 20), build('2.1.3-beta.39', 0)])
    expect(out).toMatch(NOTE)
    const line = out.split('\n').find((l) => NOTE.test(l)) || ''
    expect(line).toContain('2.1.3-beta.39')
    expect(line).not.toContain('2.1.2 ')
    // Below half of the most any build got.
    expect(md([build('a', 20), build('b', 9)])).toMatch(NOTE)
    expect(md([build('a', 20), build('b', 11)])).not.toMatch(NOTE)
  })

  it('stays quiet when the hook events were alike, when none was counted anywhere, and for a build with no day', () => {
    expect(md([build('a', 20), build('b', 19.8), build('c', 20.1)])).not.toMatch(NOTE)
    expect(md([build('a', null), build('b', null)])).not.toMatch(NOTE)
    expect(md([build('a', 0), build('b', 0)])).not.toMatch(NOTE)
    expect(md([build('a', 20), build('b', 0, [])])).not.toMatch(NOTE)
  })

  it('says "none" for a log that gained no line over the stretch, and "not measured" only for a log that was not read', () => {
    const withLog = (lines: number | null): Build => ({ label: 'a', version: 'a', machines: ['GitHub-hosted runner'], probes: [], day: [{ day: { ...(day(20).day as Record<string, unknown>), logLinesPerHour: lines, tops: { files: [], messages: [], logShapes: [] } } }] })
    expect(md([withLog(0)])).toMatch(/Log lines none\./)
    expect(md([withLog(null)])).toMatch(/Log lines not measured\./)
    expect(md([withLog(0)])).not.toMatch(/Log lines not measured/)
  })

  it('shows a build whose hook events were not counted as not measured, never as none', () => {
    const row = md([build('a', 20), build('b', null)]).split('\n').find((l) => l.startsWith('| Hook events that reached the window a second')) || ''
    expect(row).toContain('20.0 (one run)')
    expect(row).toContain('not measured')
  })
})

const HZ = 2588e6
const APP = '"C:\\Programs\\AI Code Conductor\\AI Code Conductor.exe" --user-data-dir=C:\\stage\\data\\electron-userdata'
type Win = { tag: string; header: Record<string, unknown> | null }

/** A results folder with one run and a window for each header: the same process, a main using 10 % of the machine's true rate. */
function folder(root: string, name: string, wins: Win[], options: Record<string, unknown> = { probes: true }, label: string = name): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  const refs: Array<{ file: string }> = []
  for (const w of wins) {
    const lines: string[] = []
    if (w.header) lines.push(JSON.stringify({ kind: 'header', tag: w.tag, t: 0, samplerPid: 9001, intervalSec: 5, durationSec: 10, logicalCpus: 4, memMb: 8192, ...w.header }))
    for (let k = 0; k <= 2; k++) {
      lines.push(JSON.stringify({ kind: 'tick', t: k * 5000, k, n: 1, queryMs: 5, cycleMs: 1 }))
      lines.push(JSON.stringify({ kind: 'p', t: k * 5000, pid: 100, ppid: 4, name: 'AI Code Conductor.exe', created: 1000, user: 0, kernel: 0, priv: 100e6, ws: 100e6, handles: 10, threads: 10, rops: 0, wops: 0, cyc: k * 0.1 * 5 * HZ, tc: k * 5000, ...(k === 0 ? { cmd: APP } : {}) }))
    }
    writeFileSync(join(dir, `samples-${w.tag}.jsonl`), lines.join('\n') + '\n')
    writeFileSync(join(dir, `window-${w.tag}.json`), JSON.stringify({ tag: w.tag, run: 'r', kind: 'grid', n: 0, mode: 'busy', off: 'none', from: 0, to: 10000, samples: `samples-${w.tag}.jsonl` }))
    refs.push({ file: `window-${w.tag}.json` })
  }
  writeFileSync(join(dir, 'run.json'), JSON.stringify({ started: 1, options, label, stageRoot: 'C:\\stage', machine: { kind: 'GitHub-hosted runner' }, plan: [], runs: [{ id: 'r', n: 1, appPid: 100, windows: refs, profiles: [], ab: [] }] }))
  return dir
}

describe('one cycle rate for a whole results folder', () => {
  // The cycle counter has one rate on a machine. The sampler measures it again at the start of every window, on a thread that
  // spins, and a busy machine takes the core from that thread: the reading comes out low, and every percentage of that window
  // comes out high. The report therefore uses one rate for a folder (one machine): the highest any of its windows read.
  const F = R as unknown as {
    analyseFolder: (dir: string, serviceMap: Record<string, unknown>) => { json: Record<string, any> }
  }
  const CR = (A as unknown as { cycleRate: (headers: Array<Record<string, unknown> | null>) => { perSec: number | null; source: string | null; highest: number | null; lowest: number | null; mhz: number | null; windows: number } }).cycleRate
  const mainCpu = (json: Record<string, any>, tag: string) => json.windows.find((c: Cell) => c.tag === tag).roles.find((r: Role) => r.role === 'main').cpuMean as number

  it('gives two windows with the same cycle counts the same figure, whatever their own headers read', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-rate-'))
    try {
      const dir = folder(root, 'probes-1', [{ tag: 'rest', header: { cyclesPerSec: HZ, mhz: 2596 } }, { tag: 'busy', header: { cyclesPerSec: 1814e6, mhz: 2596 } }])
      const { json } = F.analyseFolder(dir, { services: [] })
      // Read with its own header, the second window said 14.27 and the first 10.
      expect(mainCpu(json, 'rest')).toBeCloseTo(10, 6)
      expect(mainCpu(json, 'busy')).toBeCloseTo(10, 6)
      expect(json.cycleRate).toMatchObject({ perSec: HZ, source: 'highest', highest: HZ, lowest: 1814e6, windows: 2 })
      // Each window's own reading is kept, as it was read.
      expect(json.windows.map((c: Cell & { cyclesPerSec: number }) => c.cyclesPerSec)).toEqual([HZ, 1814e6])
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('never carries a rate from one results folder to another: each is its own machine', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-rate-'))
    try {
      const a = F.analyseFolder(folder(root, 'a', [{ tag: 'w', header: { cyclesPerSec: HZ, mhz: 2596 } }]), { services: [] }).json
      const b = F.analyseFolder(folder(root, 'b', [{ tag: 'w', header: { cyclesPerSec: 2300e6, mhz: 2300 } }, { tag: 'x', header: { cyclesPerSec: 1900e6, mhz: 2300 } }]), { services: [] }).json
      expect([a.cycleRate.perSec, b.cycleRate.perSec]).toEqual([HZ, 2300e6])
      // The same counts at 2300e6 cycles a second are 11.252 %, not 10: a figure is the folder's own.
      expect(mainCpu(a, 'w')).toBeCloseTo(10, 6)
      expect(mainCpu(b, 'w')).toBeCloseTo((10 * HZ) / 2300e6, 6)
      expect(mainCpu(b, 'x')).toBeCloseTo((10 * HZ) / 2300e6, 6)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('takes the highest of the headers, or the processor\'s own MHz when the highest is more than 2 % under it (no window was read at rest)', () => {
    const at = (cyclesPerSec: number | null, mhz: number | null) => ({ kind: 'header', ...(cyclesPerSec === null ? {} : { cyclesPerSec }), ...(mhz === null ? {} : { mhz }) })
    // The readings of the runs so far: 0.3 to 1.1 % under the processor's MHz at rest.
    expect(CR([at(2588e6, 2596), at(2055e6, 2596)])).toMatchObject({ perSec: 2588e6, source: 'highest', mhz: 2596 })
    expect(CR([at(2436e6, 2445)])).toMatchObject({ perSec: 2436e6, source: 'highest' })
    // Every window read under load: the highest is more than 2 % under the MHz, so the MHz stands in, and says so.
    expect(CR([at(2098e6, 2300), at(740e6, 2300)])).toMatchObject({ perSec: 2300e6, source: 'mhz', highest: 2098e6, mhz: 2300 })
    // Exactly at the line: 2 % under is still the highest.
    expect(CR([at(2254e6, 2300)])).toMatchObject({ perSec: 2254e6, source: 'highest' })
    // No MHz: the highest stands. No reading at all: none, and the CPU is Windows' time as before.
    expect(CR([at(2098e6, null)])).toMatchObject({ perSec: 2098e6, source: 'highest', mhz: null })
    expect(CR([at(null, 2300), null, { kind: 'header', cyclesPerSec: 0 }])).toMatchObject({ perSec: null, source: null })
    expect(CR([])).toMatchObject({ perSec: null, source: null, windows: 0 })
  })

  it('uses the processor\'s MHz for a folder whose windows were all read under load, and writes the rate and where it came from into report.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-rate-'))
    try {
      const dir = folder(root, 'busy', [{ tag: 'a', header: { cyclesPerSec: 2098e6, mhz: 2588 } }, { tag: 'b', header: { cyclesPerSec: 740e6, mhz: 2588 } }])
      const r = spawnSync(process.execPath, [join(PERF, 'report.cjs'), dir], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      const json = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
      expect(json.cycleRate).toMatchObject({ perSec: 2588e6, source: 'mhz', highest: 2098e6, mhz: 2588 })
      const md = readFileSync(join(dir, 'report.md'), 'utf8')
      expect(md).toMatch(/one rate for the whole folder/)
      expect(md).toMatch(/no window read within 2 % of it/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it("says how the rate was chosen: the highest of the windows' own readings, and the lowest beside it", () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-rate-'))
    try {
      const dir = folder(root, 'two', [{ tag: 'a', header: { cyclesPerSec: HZ, mhz: 2596 } }, { tag: 'b', header: { cyclesPerSec: 1814e6, mhz: 2596 } }])
      expect(spawnSync(process.execPath, [join(PERF, 'report.cjs'), dir], { encoding: 'utf8' }).status).toBe(0)
      const md = readFileSync(join(dir, 'report.md'), 'utf8')
      expect(md).toContain("one rate for the whole folder: the highest of its 2 windows' readings, 2588 million cycles a second (the lowest read 1814, while the machine was busy)")
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it("cuts the A/B/A parts with the folder's rate too, not the header of the file they were read from", () => {
    const t0 = 1_763_330_000_000
    const ticks = Array.from({ length: 6 }, (_, k) => t0 + k * 5_000)
    let cyc = 0
    const rows = ticks.flatMap((t, k) => {
      if (k > 0) cyc += 0.1 * 5 * HZ
      return [A.normalizeRow({ kind: 'p', t, pid: 100, ppid: 4, name: 'AI Code Conductor.exe', created: 1_000, user: 0, kernel: 0, cyc, tc: t, ...(k === 0 ? { cmd: '"C:\\Programs\\AI Code Conductor\\AI Code Conductor.exe"' } : {}) })]
    })
    const ab = { from: t0, switchAt: t0 + 12_500, to: t0 + 25_000, result: { reduceMatched: true, asIs: { start: { metrics: [] }, end: { metrics: [] } }, reduced: { start: { metrics: [] }, end: { metrics: [] } }, marks: {} } }
    const parts = R.abParts(ab, { header: { cyclesPerSec: 1814e6 }, rows }, C.contextFrom({}), { stageRoot: 'C:\\x' }, { appPid: 100 }, HZ)
    expect(parts[0].mainCpu).toEqual({ value: expect.closeTo(10, 6), source: 'cycles' })
    // Without the folder's rate the file's own header is read, as before.
    expect(R.abParts(ab, { header: { cyclesPerSec: 1814e6 }, rows }, C.contextFrom({}), { stageRoot: 'C:\\x' }, { appPid: 100 })[0].mainCpu.value).toBeCloseTo(14.27, 1)
  })

  // Review finding (the recheck's): the test above calls abParts with a rate it was handed. Where analyseFolder calls abParts it passes
  // the folder's rate; drop that argument and the A/B/A reads its own file's header, and no test failed. The table does not quote an
  // A/B/A (this part runs on the test VM), so this reads one out of a folder whose headers differ, through analyseFolder itself.
  it("reads an A/B/A out of a folder whose headers differ with the folder's rate, not the header of the A/B/A's own sample file", () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-rate-'))
    try {
      // The window was read on a quiet machine (HZ); the A/B/A's own samples were read under load (1814e6 a second).
      const dir = folder(root, 'ab', [{ tag: 'abw', header: { cyclesPerSec: HZ, mhz: 2596 } }])
      const lines = [JSON.stringify({ kind: 'header', tag: 'ab-abw', t: 0, samplerPid: 9001, intervalSec: 5, durationSec: 20, logicalCpus: 4, memMb: 8192, cyclesPerSec: 1814e6, mhz: 2596 })]
      for (let k = 0; k <= 4; k++) {
        lines.push(JSON.stringify({ kind: 'tick', t: k * 5000, k, n: 1, queryMs: 5, cycleMs: 1 }))
        lines.push(JSON.stringify({ kind: 'p', t: k * 5000, pid: 100, ppid: 4, name: 'AI Code Conductor.exe', created: 1000, user: 0, kernel: 0, priv: 100e6, ws: 100e6, handles: 10, threads: 10, rops: 0, wops: 0, cyc: k * 0.1 * 5 * HZ, tc: k * 5000, ...(k === 0 ? { cmd: APP } : {}) }))
      }
      writeFileSync(join(dir, 'samples-ab.jsonl'), lines.join('\n') + '\n')
      const empty = { start: { metrics: [] }, end: { metrics: [] } }
      writeFileSync(join(dir, 'ab-abw.json'), JSON.stringify({ tag: 'abw', samples: 'samples-ab.jsonl', from: 0, switchAt: 10000, to: 20000, result: { reduceMatched: true, asIs: empty, reduced: empty, marks: {} } }))
      const rec = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'))
      rec.runs[0].ab = [{ file: 'ab-abw.json' }]
      writeFileSync(join(dir, 'run.json'), JSON.stringify(rec))
      const { json } = F.analyseFolder(dir, { services: [] })
      expect(json.cycleRate).toMatchObject({ perSec: HZ, source: 'highest', lowest: 1814e6, windows: 2 })
      expect(json.ab).toHaveLength(1)
      const parts = json.ab[0].parts as Array<{ name: string; mainCpu: Cpu }>
      expect(parts.map((p) => p.name)).toEqual(['as is', 'reduced'])
      // The same cycle counts in each part: 10 % of the folder's rate. Read with the file's own header they would say 14.27.
      for (const p of parts) expect(p.mainCpu).toEqual({ value: expect.closeTo(10, 6), source: 'cycles' })
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})

describe('report.cjs --builds, run as the CI job runs it', () => {
  const REPORT = resolve(__dirname, '../../../scripts/perf/report.cjs')
  const run = (args: string[]) => spawnSync(process.execPath, [REPORT, ...args], { encoding: 'utf8' })

  it('makes the folder the table goes in, as the job names one that is not there yet, and says "not measured" for a build with no readings', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-report-cli-'))
    try {
      const build = join(root, '2.1.2')
      mkdirSync(build)
      const out = join(root, 'not', 'there', 'yet', 'stable-notes.md')
      const r = run(['--builds', build, '--out', out])
      expect(r.status, r.stderr).toBe(0)
      expect(existsSync(out)).toBe(true)
      expect(readFileSync(out, 'utf8')).toContain('not measured')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it("reads each build's processor from its sampler headers, names it beside the table and stars the processor cells when the builds ran on two", () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-proc-'))
    try {
      const a = join(root, 'a')
      const b = join(root, 'b')
      folder(a, 'probes-1', [{ tag: 'n10-busy', header: { cyclesPerSec: HZ, mhz: 2445, cpuName: 'Test CPU A' } }], { probes: true }, 'a')
      folder(b, 'probes-1', [{ tag: 'n10-busy', header: { cyclesPerSec: HZ, mhz: 2596, cpuName: 'Test CPU B' } }], { probes: true }, 'b')
      const out = join(root, 'out', 'stable-notes.md')
      const r = run(['--builds', a, b, '--out', out])
      expect(r.status, r.stderr).toBe(0)
      const md = readFileSync(out, 'utf8')
      expect(md).toContain('Processors of the probes: a Test CPU A (2445 MHz); b Test CPU B (2596 MHz).')
      expect(md).toContain("(!) The builds' probes did not all run on the same processor")
      expect(md.split('\n').find((l) => l.startsWith('| Processor with 10 working tabs'))).toMatch(/10\.0 \(one run\) \(!\) \| 10\.0 \(one run\) \(!\) \|/)
      // On one processor there is neither the line of stars nor the stars.
      const c = join(root, 'c')
      folder(c, 'probes-1', [{ tag: 'n10-busy', header: { cyclesPerSec: HZ, mhz: 2596, cpuName: 'Test CPU B' } }], { probes: true }, 'c')
      const out2 = join(root, 'out2', 'stable-notes.md')
      expect(run(['--builds', b, c, '--out', out2]).status).toBe(0)
      expect(readFileSync(out2, 'utf8')).not.toContain('(!)')
      // The folder's own run record names it too, for a sampler without the name.
      const d = join(root, 'd')
      const dd = folder(d, 'probes-1', [{ tag: 'n10-busy', header: { cyclesPerSec: HZ, mhz: 2596 } }], { probes: true }, 'd')
      const rec = JSON.parse(readFileSync(join(dd, 'run.json'), 'utf8'))
      writeFileSync(join(dd, 'run.json'), JSON.stringify({ ...rec, machine: { ...rec.machine, processor: 'Test CPU D' } }))
      const out3 = join(root, 'out3', 'stable-notes.md')
      expect(run(['--builds', d, '--out', out3]).status).toBe(0)
      expect(readFileSync(out3, 'utf8')).toContain('Processors of the probes: d Test CPU D (2596 MHz).')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  // 2.1.3-beta.40, DRAW40: a dispatch of the drawing part alone.
  it('puts the builds side by side for what draws the window, frames and layouts a second, with no table for stable when only that part ran', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-draw-'))
    const metrics = (t: number, layouts: number) => ({ t: t * 1000, metrics: [{ name: 'Timestamp', value: t }, { name: 'LayoutCount', value: layouts }, { name: 'RecalcStyleCount', value: layouts }] })
    const drawing = (name: string, layoutsPerSec: number) => {
      const build = join(root, name)
      const dir = folder(build, 'drawing-1', ['n1-as-is-1', 'n1-still-meters', 'n1-as-is-2'].map((tag) => ({ tag, header: { cyclesPerSec: HZ, mhz: 2596 } })), { probes: true, drawing: true }, name)
      const rec = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'))
      Object.assign(rec.runs[0], { kind: 'drawing', n: 1, notApplied: ['no-sidebar'] })
      writeFileSync(join(dir, 'run.json'), JSON.stringify(rec))
      for (const { file } of rec.runs[0].windows) {
        const w = JSON.parse(readFileSync(join(dir, file), 'utf8'))
        const sw = w.tag.includes('as-is') ? null : 'still-meters'
        const rate = sw ? 12 : layoutsPerSec
        writeFileSync(join(dir, file), JSON.stringify({ ...w, kind: 'drawing', n: 1, renderer: { start: metrics(0, 0), end: metrics(10, rate * 10) }, draw: { switch: sw, counts: { kinds: { commit: { perSec: rate }, frames: { perSec: 18 } } }, ...(w.tag.endsWith('-1') ? { layers: { count: 9, drawn: 4, megapixels: 1.5 } } : {}) } }))
      }
      return build
    }
    try {
      const out = join(root, 'out', 'stable-notes.md')
      const r = run(['--builds', drawing('2.1.2', 31), drawing('candidate', 72), '--out', out])
      expect(r.status, r.stderr).toBe(0)
      const md = readFileSync(out, 'utf8')
      expect(md).toMatch(/^# What draws the window: 2\.1\.2, candidate/)
      expect(md).toContain('| layouts/s | 31.0 (31.0 to 31.0) | 72.0 (72.0 to 72.0) |')
      expect(md).toContain('| frames made/s | 31.0 (31.0 to 31.0) | 72.0 (72.0 to 72.0) |')
      expect(md).toContain('| frames drawn/s | 18.0 (18.0 to 18.0) | 18.0 (18.0 to 18.0) |')
      expect(md).toContain('Not read, this build has nothing for it to take away: sidebar hidden.')
      expect(md).toContain('Layers drawn: 4 of 9, 1.5 million pixels.')
      expect(md).not.toContain('Processor with 10 working tabs')
      const json = JSON.parse(readFileSync(out.replace(/\.md$/, '.json'), 'utf8'))
      expect(json.drawing.map((d: { build: string; n: number; asIs: { layouts: { mean: number } } }) => [d.build, d.n, d.asIs.layouts.mean])).toEqual([['2.1.2', 1, 31], ['candidate', 1, 72]])
      expect(json.drawing[1].rows[0].figures.layouts).toMatchObject({ asIs: 72, off: 12, taken: 60, spread: 0 })
      // A drawing run beside the probes adds its tables under the one for stable and never counts as a probes run.
      const both = drawing('both', 72)
      folder(both, 'probes-1', [{ tag: 'n10-busy', header: { cyclesPerSec: HZ, mhz: 2596 } }], { probes: true }, 'both')
      const out2 = join(root, 'out2', 'stable-notes.md')
      expect(run(['--builds', both, '--out', out2]).status).toBe(0)
      const md2 = readFileSync(out2, 'utf8')
      expect(md2.split('\n').find((l) => l.startsWith('| Processor with 10 working tabs'))).toContain('(one run)')
      expect(md2).toContain('## What draws the window')
      // The probes' busy windows carry the same short trace: the frames made and drawn are read from it, each from its own count.
      const probesBuild = join(root, 'probes-only')
      const pdir = folder(probesBuild, 'probes-1', [{ tag: 'n1-busy', header: { cyclesPerSec: HZ, mhz: 2596 } }], { probes: true }, 'probes-only')
      const pw = JSON.parse(readFileSync(join(pdir, 'window-n1-busy.json'), 'utf8'))
      writeFileSync(join(pdir, 'window-n1-busy.json'), JSON.stringify({ ...pw, renderer: { start: metrics(0, 0), end: metrics(10, 400) }, draw: { switch: null, counts: { kinds: { commit: { perSec: 64 }, frames: { perSec: 21 } } } } }))
      const out3 = join(root, 'out3', 'stable-notes.md')
      expect(run(['--builds', probesBuild, '--out', out3]).status).toBe(0)
      const md3 = readFileSync(out3, 'utf8')
      expect(md3.split('\n').find((l) => l.startsWith('| Frames the window makes a second, 1 working tab'))).toContain('| 64.0 (one run) |')
      expect(md3.split('\n').find((l) => l.startsWith('| Frames the window draws a second, 1 working tab'))).toContain('| 21.0 (one run) |')
      expect(md3.split('\n').find((l) => l.startsWith('| Layouts a second, 1 working tab'))).toContain('| 40.0 (one run) |')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('refuses no build folder and more than three', () => {
    expect(run(['--builds']).status).not.toBe(0)
    expect(run(['--builds', 'a', 'b', 'c', 'd']).status).not.toBe(0)
  })
})

// OPT40 PR 8 (lane HOOK40 PR 1): what a hook event costs, read from the hooks off/on pairs of a probes run: two rows in the stable
// table (processor seconds an hour, milliseconds an event), "not measured" where no pair could be read, never 0, and the rate the
// day's processes-started row was read at.
describe('the hooks off/on rows', () => {
  type HookBuild = { label: string; version: string; machines: string[]; probes: unknown[]; day: unknown[]; hooks?: Array<Record<string, unknown>> }
  const S = R as unknown as { renderStable: (builds: HookBuild[], o?: Record<string, unknown>) => string[]; stableTable: (builds: HookBuild[]) => { rows: Array<{ key: string; cells: Array<{ runs: number; mean: number; spread: number | null; expected: number } | null> }> } }
  const pair = (secPerHour: number | null, msPerEvent: number | null = null) => (secPerHour === null ? null : { coresOff: 2, coresOn: 2 + secPerHour / 3600, secPerHour, eventsPerSec: 5.4, msPerEvent })
  const hooks = (pairs: Array<ReturnType<typeof pair>>, over: Record<string, unknown> = {}) => ({ n: 10, rate: 0.54, windowSec: 120, cpus: 4, defender: true, pairs, ...over })
  const build = (label: string, h?: Array<Record<string, unknown>>): HookBuild => ({ label, version: label, machines: ['GitHub-hosted runner'], probes: [], day: [], ...(h ? { hooks: h } : {}) })
  const md = (builds: HookBuild[]) => S.renderStable(builds, {}).join('\n')
  const rowOf = (text: string, start: string) => text.split('\n').find((l) => l.startsWith('| ' + start)) || ''

  it('shows the processor seconds an hour and the milliseconds an event of each build, the mean of its two pairs with their spread', () => {
    const text = md([build('2.1.2', [hooks([pair(100, 5.0), pair(110, 5.5)])]), build('candidate', [hooks([pair(40, 2.0), pair(42, 2.2)])])])
    expect(rowOf(text, 'Processor seconds an hour for hook events')).toContain('| 105 (spread 10) | 41 (spread 2) |')
    expect(rowOf(text, 'Milliseconds of processor a hook event costs')).toContain('| 5.3 (spread 0.5) | 2.1 (spread 0.2) |')
  })

  it('says not measured for a build with no hooks run, and for one whose pairs both failed: never 0', () => {
    const text = md([build('2.1.2'), build('beta', [hooks([null, null])]), build('candidate', [hooks([pair(40, 2.0), pair(42, 2.2)])])])
    const row = rowOf(text, 'Processor seconds an hour for hook events')
    expect(row).toContain('| not measured | not measured | 41 (spread 2) |')
    expect(row).not.toMatch(/\| 0(\.0)? /)
    expect(rowOf(text, 'Milliseconds of processor a hook event costs')).toContain('| not measured | not measured |')
  })

  it('says "1 of 2 runs" where one pair of a build failed, and the milliseconds not measured where its events were not counted', () => {
    const text = md([build('candidate', [hooks([pair(40, 2.0), null])]), build('beta', [hooks([pair(80, null), pair(90, null)])])])
    expect(rowOf(text, 'Processor seconds an hour for hook events')).toContain('| 40 (1 of 2 runs) | 85 (spread 10) |')
    expect(rowOf(text, 'Milliseconds of processor a hook event costs')).toContain('| 2.0 (1 of 2 runs) | not measured |')
  })

  it('keeps a negative reading as it is (noise is not a zero)', () => {
    const text = md([build('candidate', [hooks([pair(-30, -1.5), pair(20, 1)])])])
    expect(rowOf(text, 'Processor seconds an hour for hook events')).toContain('| -5 (spread 50)')
  })

  it('says what the two rows are, at what rate, and whether Defender\'s live check was on, for each build', () => {
    const text = md([build('2.1.2', [hooks([pair(100, 5)], { defender: false })]), build('candidate', [hooks([pair(40, 2)], { defender: true })]), build('old')])
    expect(text).toContain('each sending 0.54 hook events a second in a hooks on window and none in a hooks off window')
    expect(text).toContain('two pairs of windows (off then on, then on then off: the order turned round)')
    expect(text).toContain('about 120 s')
    expect(text).toContain("- 2.1.2: Defender's live check was off; the machine has 4 logical CPUs.")
    expect(text).toContain("- candidate: Defender's live check was on; the machine has 4 logical CPUs.")
    expect(text).toContain('- old: no hooks off/on run.')
    expect(text).toContain('every process in it, the short ones a hook event starts too')
  })

  it('names the tabs of the hooks run in the row, not a fixed ten: a run at 8 tabs reads 8 working tabs, two runs at 4 and 10 read both', () => {
    const at = (n: number) => build('b' + n, [hooks([pair(40, 2)], { n })])
    expect(rowOf(md([at(8)]), 'Processor seconds an hour for hook events')).toMatch(/^\| Processor seconds an hour for hook events \(the whole machine, 8 working tabs\) \|/)
    expect(rowOf(md([at(4), at(10)]), 'Processor seconds an hour for hook events')).toContain('(the whole machine, 4 or 10 working tabs)')
    expect(md([at(8)])).toContain('(kind hooks): 8 working tabs, each sending 0.54 hook events a second')
    // No hooks run in any build: the plan's own ten.
    expect(rowOf(md([build('x')]), 'Processor seconds an hour for hook events')).toContain('(the whole machine, 10 working tabs)')
  })

  it('does not make up the rate when the run did not record it: it says not read (never the 0.54 of the plan)', () => {
    const text = md([build('candidate', [hooks([pair(40, 2)], { rate: null })])])
    expect(text).not.toContain('0.54')
    expect(text).toContain('each sending hook events at a rate that was not read in a hooks on window and none in a hooks off window')
    // And with no hooks run at all there is no rate to name either.
    expect(md([build('x')])).not.toContain('0.54')
  })

  it("adds each build's wait of an event at the CLI (middle and 95th percentile) to its line, where its run has one, and says nothing where it has none", () => {
    const waits = { shell: { n: 80, p50: 38, p95: 61 }, program: { n: 50, p50: 14, p95: 30 } }
    const text = md([build('beta', [hooks([pair(100, 5)], { waits })]), build('old')])
    expect(text).toContain("- beta: Defender's live check was on; the machine has 4 logical CPUs. Wait of an event at the CLI, middle and 95th percentile: shell 38 and 61 ms (80 events); program 14 and 30 ms (50 events).")
    expect(text).toContain('- old: no hooks off/on run.')
    expect(md([build('c', [hooks([pair(40, 2)], { waits: {} })])])).toContain("- c: Defender's live check was on; the machine has 4 logical CPUs.\n")
  })

  it("says the rate the day's processes-started row was read at", () => {
    const text = md([build('candidate')])
    expect(rowOf(text, 'Processes started an hour under the app')).toContain("at the day's load of 2 hook events a second a tab")
  })

  it("marks the hook rows (!) when the builds' probes did not all run on the same processor, as the processor rows are", () => {
    const processors = (name: string) => [{ name, mhz: 2300 }]
    const withProc = (b: HookBuild, name: string) => ({ ...b, processors: { probes: processors(name) } }) as unknown as HookBuild
    const text = md([withProc(build('a', [hooks([pair(40, 2)])]), 'Xeon A'), withProc(build('b', [hooks([pair(41, 2)])]), 'EPYC B')])
    expect(rowOf(text, 'Processor seconds an hour for hook events')).toContain('(!)')
  })
})

describe('a hooks run in a results folder', () => {
  const F = R as unknown as { analyseFolder: (dir: string, serviceMap: Record<string, unknown>) => { json: Record<string, any> } }
  const sum = (sent: number) => ({ files: 10, routes: { program: { sent, waits: { 20: sent } } }, dropped: 0, byKind: {} })
  const cpu = (busySec: number, over: Record<string, unknown> = {}) => ({ cpus: 4, seconds: 112, idleSec: 448 - busySec, kernelSec: 200, userSec: 248, busySec, defenderRealtime: false, ...over })
  /** A window of the hooks run: the machine busy `cores` cores, `events` hook events sent between the two readings of the records. */
  const win = (tag: string, mode: string, cores: number, events: number, over: Record<string, unknown> = {}) => ({
    tag, run: 'hooks-n10', kind: 'hooks', n: 10, mode, off: 'none', from: 0, to: 120000,
    machineCpu: cpu(cores * 112, over), hookRecord: { start: sum(500), end: sum(500 + events), spanMs: 120_000 },
  })

  const hooksFolder = (root: string, windows: Array<ReturnType<typeof win>>, argv: string[] = []) => {
    const dir = join(root, 'hooks')
    mkdirSync(dir, { recursive: true })
    for (const w of windows) writeFileSync(join(dir, `window-${w.tag}.json`), JSON.stringify(w))
    writeFileSync(join(dir, 'run.json'), JSON.stringify({
      started: 1, options: { probes: true }, label: 'candidate', stageRoot: 'C:\\stage', machine: { kind: 'GitHub-hosted runner' }, plan: [],
      // The run record as run-matrix.cjs writes it (newRunRec), not as a test would type it: the rate is in it only if the matrix puts it there.
      runs: [{ ...MATRIX.newRunRec(plannedHooksRun(argv)), appPid: 100, windows: windows.map((w) => ({ tag: w.tag, mode: w.mode, file: `window-${w.tag}.json` })) }],
    }))
    return dir
  }
  const four = () => [
    win('n10-hooks-off', 'busy-nohooks', 1.0, 0), win('n10-hooks-on', 'busy', 1.2, 65),
    win('n10-hooks-on-2', 'busy', 1.3, 65), win('n10-hooks-off-2', 'busy-nohooks', 1.05, 0),
  ]

  it('reads the two pairs into json.hooks, and the stable table\'s inputs are the probes run\'s', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-hooks-'))
    try {
      const { json } = F.analyseFolder(hooksFolder(root, four()), { services: [] })
      expect(json.kind).toBe('probes')
      expect(json.hooks.n).toBe(10)
      expect(json.hooks.rate).toBe(0.54)
      expect(json.hooks.defender).toBe(false)
      expect(json.hooks.pairs).toHaveLength(2)
      expect(json.hooks.pairs[0].secPerHour).toBeCloseTo(0.2 * 3600, 6)
      expect(json.hooks.pairs[1].secPerHour).toBeCloseTo(0.25 * 3600, 6)
      // 65 events over 120 s: 0.5417 a second; 0.2 cores over that is 369 ms an event.
      expect(json.hooks.pairs[0].eventsPerSec).toBeCloseTo(65 / 120, 9)
      expect(json.hooks.pairs[0].msPerEvent).toBeCloseTo(200 / (65 / 120), 6)
      // The hooks windows are in no other table.
      expect(json.windows.map((c: Cell) => c.tag)).toEqual([])
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('leaves out the pair whose machine reading failed, says not measured where none is left, and writes a section a reader can follow', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-hooks-'))
    try {
      const w = four()
      w[3] = { ...w[3], machineCpu: { error: 'machine-cpu.ps1 exited 1' } as never }
      const { json } = F.analyseFolder(hooksFolder(root, w), { services: [] })
      expect(json.hooks.pairs[0]).not.toBeNull()
      expect(json.hooks.pairs[1]).toBeNull()
      const dir = join(root, 'hooks')
      expect(spawnSync(process.execPath, [join(PERF, 'report.cjs'), dir], { encoding: 'utf8' }).status).toBe(0)
      const md = readFileSync(join(dir, 'report.md'), 'utf8')
      expect(md).toContain('### Hook events (N=10 working tabs, 0.54 hook events a second each in the hooks on windows)')
      expect(md).toMatch(/\| off then on \| 1\.00 \| 1\.20 \| 0\.54 \| 720 \| 369\.2 \|/)
      expect(md).toMatch(/\| on then off \(turned round\) \| not measured \| not measured \| not measured \| not measured \| not measured \|/)
      expect(md).toContain("Windows Defender's live check was off")
      // The wait of an event at the CLI (plan 7.5), from the on windows' own records: 65 events of 20 ms in each of the two.
      expect(md).toContain('Wait of an event at the stand-in CLI, from the start of its hook process to its end, middle and 95th percentile (the hooks on windows): program 20 and 20 ms (130 events).')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('reads the rate from the run record the matrix writes: --hooks-rate 0.31 is 0.31 in the json and in the report, not a guess', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-hooks-'))
    try {
      const dir = hooksFolder(root, four(), ['--hooks-rate', '0.31'])
      const { json } = F.analyseFolder(dir, { services: [] })
      expect(json.hooks.rate).toBe(0.31)
      expect(spawnSync(process.execPath, [join(PERF, 'report.cjs'), dir], { encoding: 'utf8' }).status).toBe(0)
      const md = readFileSync(join(dir, 'report.md'), 'utf8')
      expect(md).toContain('### Hook events (N=10 working tabs, 0.31 hook events a second each in the hooks on windows)')
      expect(md).not.toMatch(/\? hook events a second/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('says "a rate that was not read" in the heading where the run record has none (a record from before newRunRec), never a "?"', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-hooks-'))
    try {
      const dir = hooksFolder(root, four())
      const rec = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) as { runs: Array<Record<string, unknown>> }
      for (const r of rec.runs) delete r.hooks
      writeFileSync(join(dir, 'run.json'), JSON.stringify(rec))
      const { json } = F.analyseFolder(dir, { services: [] })
      expect(json.hooks.rate).toBeNull()
      expect(spawnSync(process.execPath, [join(PERF, 'report.cjs'), dir], { encoding: 'utf8' }).status).toBe(0)
      const md = readFileSync(join(dir, 'report.md'), 'utf8')
      expect(md).toContain('### Hook events (N=10 working tabs, hook events at a rate that was not read, in the hooks on windows)')
      expect(md).not.toMatch(/\? hook events a second/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('leaves out a pair whose hooks off window was not off', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-hooks-'))
    try {
      const w = four()
      w[0] = win('n10-hooks-off', 'busy-nohooks', 1.0, 60)
      const { json } = F.analyseFolder(hooksFolder(root, w), { services: [] })
      expect(json.hooks.pairs[0]).toBeNull()
      expect(json.hooks.pairs[1]).not.toBeNull()
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})

describe('the terminals part in the report', () => {
  const REPORT = resolve(__dirname, '../../../scripts/perf/report.cjs')
  const HOLD = '"C:\\stage\\data\\home\\aicc-helper.exe" hold --store C:\\stage\\data\\store'
  /** A results folder of one terminals run: the app, `held` holders each with a console host and a shell, and Defender. */
  const terminalsFolder = (dir: string, held: number, n: number, errors: string[] = [], appMb = 100, cycles = true) => {
    mkdirSync(dir, { recursive: true })
    const procs: Array<[number, number, string, number, string]> = [[100, 4, 'AI Code Conductor.exe', appMb, APP], [5, 4, 'MsMpEng.exe', 900, '']]
    for (let i = 0; i < held; i++) procs.push([300 + i, 4, 'aicc-helper.exe', 2, HOLD], [310 + i, 300 + i, 'conhost.exe', 5, 'conhost.exe'], [320 + i, 310 + i, 'powershell.exe', 50, 'powershell.exe'])
    const lines = [JSON.stringify({ kind: 'header', t: 0, samplerPid: 9001, ...(cycles ? { cyclesPerSec: HZ } : {}) })]
    for (const k of [0, 1, 2]) {
      lines.push(JSON.stringify({ kind: 'tick', t: k * 5000, k }))
      for (const [pid, ppid, name, mb, cmd] of procs) lines.push(JSON.stringify({ kind: 'p', t: k * 5000, pid, ppid, name, created: 1000 + pid, user: 0, kernel: 0, priv: mb * 1024 * 1024, ...(cycles ? { cyc: k * (pid === 320 ? 0.02 : 0) * 5 * HZ } : {}), tc: k * 5000, ...(k === 0 ? { cmd } : {}) }))
    }
    writeFileSync(join(dir, 'samples-n.jsonl'), lines.join('\n') + '\n')
    writeFileSync(join(dir, 'window-n.json'), JSON.stringify({ tag: 'n', n, mode: 'idle', from: 0, to: 10000, samples: 'samples-n.jsonl' }))
    const windows = errors.length ? [] : [{ tag: 'n', file: 'window-n.json' }]
    writeFileSync(join(dir, 'run.json'), JSON.stringify({ started: 1, options: { terminals: true }, label: dir.split(/[\\/]/).at(-2), stageRoot: 'C:\\stage', runs: [{ id: 'r', kind: 'terminals', n, appPid: 100, windows, errors, profiles: [], ab: [] }] }))
  }

  it('gives each build the two readings and their middle, by group, and no figure for a reading in which a terminal was missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-terminals-'))
    try {
      terminalsFolder(join(root, 'old', 'terminals-1'), 2, 2)
      terminalsFolder(join(root, 'old', 'terminals-2'), 1, 2)
      terminalsFolder(join(root, 'new', 'terminals-1'), 2, 2)
      terminalsFolder(join(root, 'new', 'terminals-2'), 2, 2, ['only 1 of 2 terminals showed their output'])
      const out = join(root, 'out', 'stable-notes.md')
      const r = spawnSync(process.execPath, [REPORT, '--builds', join(root, 'old'), join(root, 'new'), '--out', out], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      const md = readFileSync(out, 'utf8')
      expect(md.split('\n')[0]).toBe('# Plain terminals: old, new')
      const row = (label: string) => md.split('\n').find((l) => l.startsWith(`| ${label} |`))
      // Defender is in no figure; old's second reading has one shell of two, so it gives none.
      expect(row('The whole, private MB')).toBe('| The whole, private MB | 214.0 (one reading) | 214.0 (one reading) |')
      expect(row('The session helper and its holders, private MB')).toBe('| The session helper and its holders, private MB | 4.0 (one reading) | 4.0 (one reading) |')
      expect(row('The shells, processes')).toBe('| The shells, processes | 2 (one reading) | 2 (one reading) |')
      expect(row('The shells, processor %')).toBe('| The shells, processor % | 2.00 (one reading) | 2.00 (one reading) |')
      expect(md).toContain('old, 2 terminals, no figure from one reading: only 1 of 2 shells ran through the window.')
      expect(md).toContain('new, 2 terminals, no figure from one reading: only 1 of 2 terminals showed their output.')
      expect(md).toContain('Counted: ')
      expect(md).toContain('after one pass of 12 terminals that is not counted.')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it("writes a build's two good readings and their middle into one cell", () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-terminals-two-'))
    try {
      terminalsFolder(join(root, 'two', 'terminals-1'), 2, 2)
      terminalsFolder(join(root, 'two', 'terminals-2'), 2, 2, [], 108)
      const out = join(root, 'out', 'stable-notes.md')
      const r = spawnSync(process.execPath, [REPORT, '--builds', join(root, 'two'), '--out', out], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      const rows = readFileSync(out, 'utf8').split('\n')
      expect(rows).toContain('| The whole, private MB | 214.0, 222.0 (middle 218.0) |')
      expect(rows).toContain("| The app's own processes, private MB | 100.0, 108.0 (middle 104.0) |")
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it("marks a processor figure that is from Windows' own time, and the middle it is part of", () => {
    const root = mkdtempSync(join(tmpdir(), 'perf-terminals-time-'))
    try {
      terminalsFolder(join(root, 'two', 'terminals-1'), 2, 2)
      terminalsFolder(join(root, 'two', 'terminals-2'), 2, 2, [], 100, false)
      const out = join(root, 'out', 'stable-notes.md')
      const r = spawnSync(process.execPath, [REPORT, '--builds', join(root, 'two'), '--out', out], { encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      const md = readFileSync(out, 'utf8')
      expect(md.split('\n')).toContain('| The shells, processor % | 2.00, 0.00 w (middle 1.00 w) |')
      expect(md).toContain("A figure marked w is from Windows' own time")
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('takes a helper process that cannot be told from another as a failed reading', () => {
    const rows = [{ t: 0, pid: 700, ppid: 4, name: 'aicc-helper.exe', created: 1, privateBytes: 1 }]
    const problems = (role: string | null, more: object = {}) => req('./lib/terminals.cjs').reading({ rows: rows.map((r) => ({ ...r, ...more })) }, () => role, { from: 0, to: 0 }, HZ, 0).problems
    expect(problems(null)).toContain('a session helper process could not be told from another')
    // The harness starts no helper: one that names no staging root and carries a number the harness once had cannot be told either.
    expect(problems('harness', { cmd: 'aicc-helper.exe tray' })).toContain('a session helper process could not be told from another')
  })
})
