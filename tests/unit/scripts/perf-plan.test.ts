/**
 * [host] The performance harness's plan and set-up (scripts/perf):
 * run-matrix.cjs's options (every one checked before anything starts), the
 * grid it plans (the ablations bracketed by two all-on runs) and its length;
 * the beta.33 probes grid (--probes: its own defaults, the focus and fill
 * windows, the cold starts, the build under test and its label);
 * gen-sessions.cjs's sessions (copies with their own ids, conversations and
 * transcripts), its atomic writes, and the start state it keeps and puts back
 * before every run; load-sidecar.cjs's options and transcript lines. And the
 * order a phase runs in (the focused window's focus emulation held from
 * before its focus change to after its frames, on a session of its own that
 * no window session switches off), and a cold start's order (main's inspector
 * attached to as soon as it answers, its polls read-only, the app checked
 * straight after).
 *
 * Pure functions and stand-ins (the CDP sessions, the inspector's list), except
 * one case that sets a staging layout up in its own temp folder (removed
 * after): nothing is started or connected to, and nothing outside that folder
 * is written.
 */
import { describe, it, expect, afterAll } from 'vitest'
import { createRequire } from 'module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync, readdirSync, rmSync, unlinkSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { runInNewContext } from 'vm'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'run-matrix.cjs'))
type Phase = { tag: string; mode: string; settle: number; window: number; profile: number; ab: number; focus?: string; frames?: number; heap?: boolean }
type Run = { id: string; kind: string; n: number; off: string; phases: Phase[]; starts?: number }
type Opts = Record<string, unknown> & { ns: number[]; ablate: string[]; ablateN: number; modeSettle: number; ablateSettle: number; settle: number; interval: number }
const M = req('./run-matrix.cjs') as {
  parseOptions: (argv: string[]) => Opts
  planMatrix: (o: Opts) => Run[]
  planSeconds: (runs: Run[], o: Opts) => number
  writerSeconds: (run: Run, from: number, o: Opts) => number
  stopScript: (rows: Array<{ pid: number; created: number }>) => string
  FOCUS_SETTLE: number
  FRAMES_SEC: number
  START_WATCH_SEC: number
  isBusy: (mode: string) => boolean
  loadOf: (run: Run, o: Opts) => string
  HOOKS_ORDER: ReadonlyArray<readonly [string, string]>
  HOOKS_RATE: number
  HOOKS_MODE_SETTLE: number
  newRunRec: (run: Run, now?: number) => Record<string, unknown>
  strayHelper: (rows: ProcRow[]) => string | null
  heldRows: (rows: ProcRow[], stage: { ROOT: string }, sinceMs: number) => ProcRow[]
}
type ProcRow = { pid: number; ppid: number; name: string; created: number; cmd: string }
type Session = { id: string; label?: string; customName?: string; resumeUuid: string; resumeCwd?: string; workingDirectory?: string; claudeOptions?: Record<string, unknown>; shellOnly?: boolean }
const Gs = req('./gen-sessions.cjs') as {
  planSessions: (templates: Session[], n: number) => Array<{ session: Session; from: string | null }>
  claudeTemplates: (sessions: unknown[]) => Session[]
  sessionIdFor: (i: number) => string
  uuidFor: (i: number) => string
  writeJsonAtomic: (file: string, value: unknown, fsx?: unknown) => void
  generate: (argv: string[], stage: Record<string, string>) => string[]
  parseLoadSpec: (spec: string, root: string) => Record<string, unknown>
}
const L = req('./load-sidecar.cjs') as {
  parseSidecarOptions: (argv: string[]) => { everyMs: number; seconds: number; exitOnStdinClose: boolean }
  assistantLine: (s: { cwd: string; resumeUuid: string }, parentUuid: string | null, n: number) => Record<string, any>
}
const S = createRequire(join(PERF, '..', 'readme-shots', 'stage', 'stage-root.js'))('./stage-root.js') as { MARKER: string; MARKER_TEXT: string }
const TERM = req('./lib/terminals.cjs') as { COMMAND: string; PRINTED: string }
const Cdp = req('./cdp-sample.cjs') as { printedScript: (want: string, stepMs: number) => string }
const Ci = req('./ci-measure.cjs') as {
  planLegs: (env: Record<string, string>) => { legs: Array<Record<string, unknown>> }
  matrixArgs: (o: Record<string, unknown>) => string[]
  runProbesLeg: (o: Record<string, unknown>, deps: Record<string, unknown>) => Promise<{ failures: string[] }>
}

describe("the runner's options", () => {
  it('has the plan\'s defaults: 5 min settles, 3 min windows, the three ablations at N=25', () => {
    const o = M.parseOptions([])
    expect(o.ns).toEqual([1, 10, 25])
    expect([o.settle, o.window, o.modeSettle, o.ablateSettle, o.interval]).toEqual([300, 180, 300, 300, 5])
    expect(o.ablate).toEqual(['tokenomics', 'logging', 'hooks'])
    expect(o.ablateN).toBe(25)
  })

  it.each([
    [['--n', '0'], /--n: 0 is not a whole number from 1 to 60/],
    [['--n', '2.5'], /--n: 2.5/],
    [['--n', '61'], /--n: 61/],
    [['--interval', '0'], /--interval must be a whole number of at least 1/],
    [['--interval', '1.5'], /--interval must be a whole number/],
    [['--ablate', 'tokenomic'], /--ablate: tokenomic is not one of none, tokenomics, logging, hooks/],
    [['--window', '5'], /must hold at least two --interval/],
    [['--setle', '30'], /unknown option --setle/],
    [['--n'], /--n needs a value/],
    [['--n', '--dry-run'], /--n needs a value/],
    [['--sidecar-ms', '100'], /--sidecar-ms must be a number of at least 200/],
    [['--settle', 'soon'], /--settle must be a number/],
    [['--ablate-n', '99'], /--ablate-n: 99/],
  ])('refuses %j before anything starts', (argv, message) => {
    expect(() => M.parseOptions(argv as string[])).toThrow(message as RegExp)
  })
})

describe('the planned grid', () => {
  const o = M.parseOptions([])

  it('runs idle then busy for each N, with profiles and the A/B/A at N=25 only', () => {
    const runs = M.planMatrix(o).filter((r) => r.kind === 'grid')
    expect(runs.map((r) => r.id)).toEqual(['n1', 'n10', 'n25'])
    expect(runs[0].phases.map((p) => [p.tag, p.mode, p.settle, p.window, p.profile, p.ab])).toEqual([['n1-idle', 'idle', 300, 180, 0, 0], ['n1-busy', 'busy', 300, 180, 0, 0]])
    expect(runs[2].phases.map((p) => [p.profile, p.ab])).toEqual([[60, 60], [60, 60]])
  })

  it('brackets the ablations with two all-on runs, so their spread is the noise', () => {
    const abl = M.planMatrix(o).filter((r) => r.kind === 'ablation')
    expect(abl.map((r) => [r.id, r.off, r.n])).toEqual([
      ['n25-off-none', 'none', 25], ['n25-off-tokenomics', 'tokenomics', 25], ['n25-off-logging', 'logging', 25], ['n25-off-hooks', 'hooks', 25], ['n25-off-none-again', 'none', 25],
    ])
    expect(abl.map((r) => r.phases[0].tag)).toEqual(['n25-busy-off-none', 'n25-busy-off-tokenomics', 'n25-busy-off-logging', 'n25-busy-off-hooks', 'n25-busy-off-none-again'])
    expect(new Set(M.planMatrix(o).flatMap((r) => r.phases.map((p) => p.tag))).size).toBe(11)
  })

  it('skips the ablations with --ablate none, and tells its length', () => {
    const none = M.parseOptions(['--ablate', 'none'])
    expect(M.planMatrix(none).some((r) => r.kind === 'ablation')).toBe(false)
    const full = M.planSeconds(M.planMatrix(o), o)
    expect(M.planSeconds(M.planMatrix(none), none)).toBeLessThan(full)
    expect(Math.round(full / 60)).toBeGreaterThan(90)
    expect(Math.round(full / 60)).toBeLessThan(130)
  })

  it("keeps the transcript writer running for the rest of a run's phases", () => {
    const [n1] = M.planMatrix(o)
    expect(M.writerSeconds(n1, 1, o)).toBe(300 + 180)
    const n25 = M.planMatrix(o).find((r) => r.id === 'n25')!
    expect(M.writerSeconds(n25, 1, o)).toBe(300 + 180 + 60 + 10 + 15 + 3 * 60 + 10)
  })
})

describe('the beta.33 probes grid (--probes)', () => {
  const o = M.parseOptions(['--probes'])

  it("has its own defaults: N 1, 8 and 25, one-minute windows, a profile at every N, the read's load, no A/B or ablations", () => {
    expect(o.ns).toEqual([1, 8, 25])
    expect([o.settle, o.window, o.modeSettle, o.interval, o.profile]).toEqual([120, 60, 60, 5, 60])
    expect([o.profileAt, o.abAt, o.ablate, o.focusAt, o.fillAt, o.starts]).toEqual([[1, 8, 25], [], [], [8], [25], 5])
    expect(o.load).toBe('status=2,chunks=30,profile-mb=2.5,profile-every=10')
    // An option still overrides its default; the profiles follow --n.
    const p = M.parseOptions(['--probes', '--n', '2,4', '--focus-at', '4', '--fill-at', 'none', '--starts', '0', '--load', 'off'])
    expect([p.ns, p.profileAt, p.focusAt, p.fillAt, p.starts, p.load]).toEqual([[2, 4], [2, 4], [4], [], 0, null])
  })

  it('leaves the B1 grid as it was: no load, no focus or fill windows, no starts', () => {
    const b1 = M.parseOptions([])
    expect([b1.probes, b1.load, b1.focusAt, b1.fillAt, b1.starts, b1.appExe, b1.label]).toEqual([false, null, [], [], 0, null, null])
    expect(M.planMatrix(b1).every((r) => r.kind !== 'starts' && r.phases.every((p) => !p.focus && !p.frames && p.mode !== 'fill'))).toBe(true)
  })

  it('adds the focus windows after busy at --focus-at, the fill window at --fill-at, and the cold starts at the middle N', () => {
    const runs = M.planMatrix(o)
    expect(runs.map((r) => [r.id, r.kind])).toEqual([['n1', 'grid'], ['n8', 'grid'], ['n25', 'grid'], ['hooks-n10', 'hooks'], ['starts', 'starts']])
    expect(runs[0].phases.map((p) => [p.tag, p.mode, p.settle, p.window, p.profile, p.ab])).toEqual([['n1-idle', 'idle', 120, 60, 60, 0], ['n1-busy', 'busy', 60, 60, 60, 0]])
    expect(runs[1].phases.slice(2).map((p) => [p.tag, p.mode, p.focus, p.settle, p.frames, p.profile])).toEqual([
      ['n8-busy-focused', 'busy', 'focused', M.FOCUS_SETTLE, M.FRAMES_SEC, 0],
      ['n8-busy-unfocused', 'busy', 'unfocused', M.FOCUS_SETTLE, M.FRAMES_SEC, 0],
    ])
    // The fill window starts as the fill does: no settle.
    expect(runs[2].phases.slice(2).map((p) => [p.tag, p.mode, p.settle, p.window])).toEqual([['n25-fill', 'fill', 0, 60]])
    expect([runs[4].n, runs[4].starts, runs[4].phases]).toEqual([8, 5, []])
  })

  it("counts the focus windows' frames and the cold starts in its length and the transcript writer's", () => {
    const runs = M.planMatrix(o)
    const n8 = runs.find((r) => r.id === 'n8')!
    // From busy: its settle, window, profile and short trace (20 s and about 8 to read it), then each focus window's settle, window and frames.
    expect(M.writerSeconds(n8, 1, o)).toBe(60 + 60 + 60 + 10 + 28 + 2 * (M.FOCUS_SETTLE + 60 + M.FRAMES_SEC + 10))
    const without = M.parseOptions(['--probes', '--starts', '0'])
    expect(M.planSeconds(runs, o) - M.planSeconds(M.planMatrix(without), without)).toBe(5 * (M.START_WATCH_SEC + 60))
  })

  it.each([
    [['--app-exe', 'AI Code Conductor.exe'], /--app-exe is the full path of the app's .exe/],
    [['--app-exe', 'C:/Program Files/AI Code Conductor/readme.txt'], /--app-exe is the full path/],
    [['--label', 'after build'], /--label is a short name/],
    [['--label', '../x'], /--label is a short name/],
    [['--probes', '--focus-at', '10'], /--focus-at: 10 is not one of the --n counts \(1, 8, 25\)/],
    [['--fill-at', '25', '--n', '1'], /--fill-at: 25 is not one of the --n counts/],
    [['--load', 'chunks=999'], /--load: chunksPerSec 999 is outside the range/],
    [['--load', 'profile-mb=2'], /profile-mb and profile-every go together/],
    [['--starts', '1.5'], /--starts must be a whole number/],
    [['--probes', 'yes'], /unknown option yes/],
  ])('refuses %j before anything starts', (argv, message) => {
    expect(() => M.parseOptions(argv as string[])).toThrow(message as RegExp)
  })

  it('takes the build under test and its label as given', () => {
    const p = M.parseOptions(['--probes', '--app-exe', 'C:/builds/candidate/AI Code Conductor.exe', '--label', 'after'])
    expect([p.appExe, p.label]).toEqual(['C:/builds/candidate/AI Code Conductor.exe', 'after'])
  })
})

describe('ending what a run left behind', () => {
  it('hands PowerShell one pid:start string per process, so a single leftover is not flattened into two numbers', () => {
    // @(@(7840,1763330000000)) is two numbers to PowerShell, not one pair: the loop then ended nothing.
    expect(M.stopScript([{ pid: 7840, created: 1_763_330_000_000 }])).toMatch(/^foreach \(\$w in @\('7840:1763330000000'\)\) \{ \$id, \$at = \$w -split ':';/)
    const two = M.stopScript([{ pid: 1, created: 2 }, { pid: 3, created: 4 }])
    expect(two).toContain("@('1:2','3:4')")
    // Only the same process: its start time is compared before it is stopped.
    expect(two).toMatch(/ToUnixTimeMilliseconds\(\) -eq \[long\]\$at\) \{ Stop-Process -Id \$id -Force/)
    expect(two).not.toMatch(/\$pid\b/i) // $PID is PowerShell's own, read-only
  })
})

describe('the sessions gen-sessions writes', () => {
  const T = (i: number): Session => ({ id: `seed${i}`, label: `seed ${i}`, resumeUuid: `0000000${i}-aaaa-4bbb-8ccc-dddddddddddd`, resumeCwd: `C:\\dev\\p${i}`, claudeOptions: { model: 'fable' } })

  it('keeps only Claude sessions with a conversation as templates', () => {
    const list = [T(1), { ...T(2), shellOnly: true }, { ...T(3), claudeOptions: undefined }, { ...T(4), resumeUuid: '' }, null, T(5)]
    expect(Gs.claudeTemplates(list).map((s) => s.id)).toEqual(['seed1', 'seed5'])
  })

  it('writes N sessions: the templates, then copies with their own ids and conversations, each pointing at its template', () => {
    const plan = Gs.planSessions([T(1), T(2), T(3), T(4)], 25)
    expect(plan).toHaveLength(25)
    expect(plan.slice(0, 4).map((p) => [p.session.id, p.from])).toEqual([['seed1', null], ['seed2', null], ['seed3', null], ['seed4', null]])
    const copies = plan.slice(4)
    expect(copies.every((p, i) => p.from === T(((i + 4) % 4) + 1).resumeUuid)).toBe(true)
    expect(new Set(plan.map((p) => p.session.id)).size).toBe(25)
    expect(new Set(plan.map((p) => p.session.resumeUuid)).size).toBe(25)
    expect(copies[0].session.customName).toBe('seed 1 5')
    for (const p of copies) {
      expect(p.session.resumeUuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(p.session.id).toMatch(/^[0-9a-f]{24}$/)
    }
    expect([Gs.uuidFor(7), Gs.sessionIdFor(7)]).toEqual([Gs.uuidFor(7), Gs.sessionIdFor(7)])
    expect(() => Gs.planSessions([], 3)).toThrow(/no Claude session/)
  })

  it('writes JSON through a temporary file and a rename, trying again while the file is held', () => {
    const calls: string[] = []
    let held = 2
    const fsx = {
      writeFileSync: (p: string) => { calls.push('write ' + p) },
      renameSync: (a: string, b: string) => { calls.push(`rename ${a} -> ${b}`); if (held-- > 0) throw Object.assign(new Error('busy'), { code: 'EPERM' }) },
    }
    Gs.writeJsonAtomic('C:\\x\\fake-stage.json', { mode: 'idle' }, fsx)
    const tmp = `C:\\x\\fake-stage.json.${process.pid}.tmp`
    expect(calls).toEqual([`write ${tmp}`, `rename ${tmp} -> C:\\x\\fake-stage.json`, `rename ${tmp} -> C:\\x\\fake-stage.json`, `rename ${tmp} -> C:\\x\\fake-stage.json`])
    const fails = { writeFileSync: () => undefined, renameSync: () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }) } }
    expect(() => Gs.writeJsonAtomic('C:\\x\\y.json', {}, fails)).toThrow(/gone/)
  })
})

describe('the start state every run is put back to', () => {
  const root = mkdtempSync(join(tmpdir(), 'ccc-perf-gen-'))
  afterAll(() => { rmSync(root, { recursive: true, force: true }) })
  const stage = { ROOT: root, DATA: join(root, 'data'), RES: join(root, 'data', 'resources'), HOME: join(root, 'data', 'home'), NPM_BIN: join(root, 'data', 'fake-bin'), RUNNER: join(root, 'runner') }
  const U1 = '6d3f2a41-8c9e-4b17-9f52-0a1b2c3d4e5f'
  const projects = join(stage.HOME, '.claude', 'projects', 'C--dev-web')
  const transcript = (uuid: string) => join(projects, `${uuid}.jsonl`)
  const write = (p: string, text: string) => { mkdirSync(resolve(p, '..'), { recursive: true }); writeFileSync(p, text) }
  write(join(root, S.MARKER), S.MARKER_TEXT)
  write(join(stage.RES, 'CONFIG', 'session-state.json'), JSON.stringify({ sessions: [{ id: 's1', label: 'web', resumeUuid: U1, resumeCwd: 'C:\\dev\\web', claudeOptions: { model: 'fable' } }, { id: 't1', label: 'shell', shellOnly: true }] }))
  write(join(stage.RES, 'CONFIG', 'settings.json'), '{}')
  write(join(stage.NPM_BIN, 'fake-stage.json'), JSON.stringify({ statusDir: 'S', home: 'H' }))
  write(transcript(U1), `{"sessionId":"${U1}","n":1}\n`)
  write(join(stage.DATA, 'transcripts.db'), 'as seeded')

  it('keeps it on the first run and puts the transcripts and databases back on every later one', () => {
    Gs.generate(['--n', '3', '--mode', 'idle', '--off', 'none'], stage)
    const copy1 = transcript(Gs.uuidFor(1))
    expect(readFileSync(copy1, 'utf8')).toBe(`{"sessionId":"${Gs.uuidFor(1)}","n":1}\n`)
    expect(existsSync(transcript(Gs.uuidFor(2)))).toBe(true)
    // The run's writer grows the transcripts; the app fills its databases.
    appendFileSync(transcript(U1), '{"grown":1}\n')
    appendFileSync(copy1, '{"grown":1}\n')
    writeFileSync(join(stage.DATA, 'transcripts.db'), 'grown')
    writeFileSync(join(stage.DATA, 'tokenomics.db'), 'grown')
    writeFileSync(join(stage.DATA, 'tokenomics.db-wal'), 'grown')

    Gs.generate(['--n', '2', '--off', 'tokenomics'], stage)
    expect(readFileSync(transcript(U1), 'utf8')).toBe(`{"sessionId":"${U1}","n":1}\n`)
    expect(readFileSync(copy1, 'utf8')).toBe(`{"sessionId":"${Gs.uuidFor(1)}","n":1}\n`)
    // N=2 has one copy: the other run's second copy is gone with its transcript.
    expect(existsSync(transcript(Gs.uuidFor(2)))).toBe(false)
    expect(readFileSync(join(stage.DATA, 'transcripts.db'), 'utf8')).toBe('as seeded')
    expect(existsSync(join(stage.DATA, 'tokenomics.db'))).toBe(false)
    expect(existsSync(join(stage.DATA, 'tokenomics.db-wal'))).toBe(false)
    const fake = JSON.parse(readFileSync(join(stage.NPM_BIN, 'fake-stage.json'), 'utf8'))
    expect(fake).toEqual({ statusDir: 'S', home: 'H', mode: 'idle', copies: { [Gs.uuidFor(1)]: U1 } })
    expect(JSON.parse(readFileSync(join(stage.RES, 'CONFIG', 'settings.json'), 'utf8'))).toEqual({ tokenomicsEnabled: false, loggingEnabled: true, hooksEnabled: true })
    expect(JSON.parse(readFileSync(join(stage.RES, 'CONFIG', 'session-state.json'), 'utf8')).sessions.map((s: Session) => s.id)).toEqual(['s1', Gs.sessionIdFor(1)])
    // Every write went through a rename: no temporary file is left.
    expect(readdirSync(stage.NPM_BIN).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('writes N plain terminals from the seeded terminal-only session, each with its own id and the command that proves it, and no CLI copy', () => {
    Gs.generate(['--terminals', '12'], stage)
    const saved = JSON.parse(readFileSync(join(stage.RES, 'CONFIG', 'session-state.json'), 'utf8'))
    expect(saved.activeSessionId).toBe(saved.sessions[0].id)
    expect([saved.sessions.length, new Set(saved.sessions.map((s: Session) => s.id)).size, new Set(saved.sessions.map((s: Session) => s.customName)).size]).toEqual([12, 12, 12])
    for (const s of saved.sessions) expect([s.shellOnly, s.resumeUuid, s.terminalOptions.command]).toEqual([true, undefined, TERM.COMMAND])
    expect(JSON.parse(readFileSync(join(stage.NPM_BIN, 'fake-stage.json'), 'utf8')).copies).toEqual({})
    // The typed line does not hold what it prints: only a shell that ran it can show that.
    expect(TERM.COMMAND).not.toContain(TERM.PRINTED)
    expect(() => Gs.generate(['--terminals', '2', '--n', '2'], stage)).toThrow(/--terminals and --n are two lists/)
    expect(() => Gs.generate(['--terminals', '0'], stage)).toThrow(/whole number from 1 to 60/)
  })

  it('refuses a root an older harness set up (no kept start state)', () => {
    unlinkSync(join(stage.RUNNER, 'perf-pristine', '.done'))
    expect(() => Gs.generate(['--n', '2'], stage)).toThrow(/older harness/)
  })

  it('refuses a mode, a service or a count it does not know, writing nothing', () => {
    expect(() => Gs.generate(['--mode', 'asleep'], stage)).toThrow(/--mode is idle or busy/)
    expect(() => Gs.generate(['--off', 'watchdog'], stage)).toThrow(/--off is none, tokenomics, logging, hooks/)
    expect(() => Gs.generate(['--n', '0'], stage)).toThrow(/--n is a whole number from 1 to 60/)
    expect(() => Gs.generate(['--load', 'chunks=1000'], stage)).toThrow(/--load: chunksPerSec 1000 is outside the range/)
  })

  it('writes the busy-nohooks mode (busy with the hook events held) into fake-stage.json, and the hooks rate of a hooks run, and still refuses a mode it does not know', () => {
    Gs.generate(['--load', 'status=2,chunks=30,hooks=0.54', '--mode', 'busy-nohooks'], stage)
    const fake = JSON.parse(readFileSync(join(stage.NPM_BIN, 'fake-stage.json'), 'utf8'))
    expect(fake.mode).toBe('busy-nohooks')
    expect(fake.load).toEqual({ statusPerSec: 2, chunksPerSec: 30, hooksPerSec: 0.54, root })
    Gs.generate(['--mode', 'busy'], stage)
    expect(JSON.parse(readFileSync(join(stage.NPM_BIN, 'fake-stage.json'), 'utf8')).mode).toBe('busy')
    expect(() => Gs.generate(['--mode', 'busy-nohook'], stage)).toThrow(/--mode is idle or busy \(or fill, or busy-nohooks: busy with no hook event sent\), not busy-nohook/)
  })

  it('writes the load knobs into fake-stage.json with the staging root, takes them out with --load off, and knows fill', () => {
    Gs.generate(['--load', 'status=2,chunks=30,profile-mb=2.5,profile-every=10,fill=10000', '--mode', 'fill'], stage)
    const fake = JSON.parse(readFileSync(join(stage.NPM_BIN, 'fake-stage.json'), 'utf8'))
    expect(fake.load).toEqual({ statusPerSec: 2, chunksPerSec: 30, profileJsonBytes: 2_621_440, profileJsonEverySec: 10, fillLines: 10000, root })
    expect(fake.mode).toBe('fill')
    expect([fake.statusDir, fake.home]).toEqual(['S', 'H'])
    Gs.generate(['--load', 'off'], stage)
    expect('load' in JSON.parse(readFileSync(join(stage.NPM_BIN, 'fake-stage.json'), 'utf8'))).toBe(false)
    expect(readdirSync(stage.NPM_BIN).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })
})

describe('the load spec (gen-sessions --load)', () => {
  it('reads each key into the knob the fake CLI takes', () => {
    expect(Gs.parseLoadSpec('status=2, chunks=30', 'R')).toEqual({ statusPerSec: 2, chunksPerSec: 30, root: 'R' })
    expect(Gs.parseLoadSpec('profile-mb=3,profile-every=10', 'R')).toEqual({ profileJsonBytes: 3 * 1024 * 1024, profileJsonEverySec: 10, root: 'R' })
    expect(Gs.parseLoadSpec('fill=250', '')).toEqual({ fillLines: 250, root: '' })
    expect(Gs.parseLoadSpec('status=2,chunks=30,hooks=2', 'R')).toEqual({ statusPerSec: 2, chunksPerSec: 30, hooksPerSec: 2, root: 'R' })
  })

  it.each([
    ['', /names no knob/],
    ['speed=2', /speed is not one of status, chunks, profile-mb, profile-every, fill, hooks/],
    ['status', /status needs a number/],
    ['status=fast', /status needs a number, not "fast"/],
    ['status=0', /statusPerSec 0 is outside the range/],
    ['hooks=0', /hooksPerSec 0 is outside the range/],
    ['hooks=21', /hooksPerSec 21 is outside the range/],
    ['hooks=fast', /hooks needs a number, not "fast"/],
    ['chunks=241', /chunksPerSec 241 is outside the range/],
    ['fill=0', /fillLines 0 is outside the range/],
    ['profile-mb=2.5', /profile-mb and profile-every go together/],
    ['profile-every=10', /profile-mb and profile-every go together/],
  ])('refuses %j', (spec, message) => {
    expect(() => Gs.parseLoadSpec(spec as string, 'R')).toThrow(message as RegExp)
  })

  it('refuses the profile rewrite without a staging root', () => {
    expect(() => Gs.parseLoadSpec('profile-mb=2.5,profile-every=10', '')).toThrow(/needs the staging root/)
  })
})

describe("the transcript writer's options and lines", () => {
  it('refuses a value that is not a number or is below its floor, instead of hammering the files', () => {
    expect(L.parseSidecarOptions([])).toEqual({ everyMs: 5000, seconds: 0, exitOnStdinClose: false })
    expect(L.parseSidecarOptions(['--every-ms', '250', '--seconds', '900', '--exit-on-stdin-close'])).toEqual({ everyMs: 250, seconds: 900, exitOnStdinClose: true })
    expect(() => L.parseSidecarOptions(['--every-ms', 'fast'])).toThrow(/--every-ms must be a number of at least 200, not fast/)
    expect(() => L.parseSidecarOptions(['--every-ms', '100'])).toThrow(/at least 200/)
    expect(() => L.parseSidecarOptions(['--seconds', '-1'])).toThrow(/--seconds must be a number of at least 0/)
    expect(() => L.parseSidecarOptions(['--seconds'])).toThrow(/--seconds/)
  })

  it("writes an assistant line in Claude Code's shape, chained to the one before", () => {
    const s = { cwd: 'C:\\dev\\web', resumeUuid: '6d3f2a41-8c9e-4b17-9f52-0a1b2c3d4e5f' }
    const a = L.assistantLine(s, null, 1)
    const b = L.assistantLine(s, a.uuid, 2)
    expect([a.type, a.sessionId, a.cwd, a.parentUuid, b.parentUuid]).toEqual(['assistant', s.resumeUuid, s.cwd, null, a.uuid])
    expect(a.uuid).not.toBe(b.uuid)
    for (const k of ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']) expect(Number.isInteger(a.message.usage[k])).toBe(true)
    expect(a.message.content[0].text).toContain('step 1')
  })
})

type Rec = Record<string, any>
type Ops = { holdFocus: () => Promise<Rec>; setFocus: (want: string) => Promise<void>; settle: (p: Phase) => Promise<void>; window: (p: Phase) => Promise<Rec>; frames: (p: Phase) => Promise<Rec>; save: (w: Rec) => Promise<void>; after: (p: Phase) => Promise<void> }
type StartOps = { launch: () => Promise<number>; shown: () => Promise<Rec>; check: () => Rec }
const Mr = req('./run-matrix.cjs') as { runPhase: (phase: Phase, ops: Ops) => Promise<Rec>; coldStart: (one: Rec, ops: StartOps) => Promise<Rec> }
const Cs = req('./cdp-sample.cjs') as {
  heapAfterGc: (cdp: { send: (method: string, params?: Rec) => Promise<Rec> }) => Promise<Rec>
  pageHeapAfterGc: (p: number, o: { open: () => Promise<unknown> }) => Promise<Rec>
  holdFocus: (p: number, o: { open: () => Promise<unknown>; settleMs?: number }) => Promise<{ page: Rec; release: () => Promise<Rec> }>
  measureWindow: (seconds: number, p: number, o: { open: () => Promise<unknown> }) => Promise<Rec>
}
const Mi = req('./main-inspector.cjs') as {
  waitShown: (o: Rec, p: number) => Promise<Rec>
  withMain: (fn: (cdp: unknown) => Promise<unknown>, p?: number) => Promise<unknown>
  mainEval: (cdp: { send: (method: string, params: Rec) => Promise<Rec> }, body: string) => Promise<unknown>
}

describe("a phase's order: the focused window holds the page's focus through its frames", () => {
  /** Stand-in steps: each records itself, and whether the focus hold was on as it ran. */
  const steps = (holdError: string | null = null) => {
    const said: string[] = []
    const saved: Rec[] = []
    let held = false
    const on = (s: string) => said.push(s + (held ? ' (held)' : ''))
    const ops: Ops = {
      holdFocus: async () => {
        said.push('hold')
        if (holdError) return { error: holdError, page: null, release: async () => null }
        held = true
        return { page: { focus: true, motion: null }, release: async () => { held = false; said.push('release'); return { focus: true, motion: null } } }
      },
      setFocus: async (want) => { on(`focus ${want}`) },
      settle: async () => { on('settle') },
      window: async (p) => { on('window'); return { tag: p.tag } },
      frames: async () => { on('frames'); return { drawn: 290 } },
      save: async (w) => { on('save'); saved.push(w) },
      after: async () => { on('after') },
    }
    return { ops, said, saved }
  }
  const phase = (focus?: string): Phase => ({ tag: `n8-busy${focus ? '-' + focus : ''}`, mode: 'busy', settle: 30, window: 60, profile: 0, ab: 0, ...(focus ? { focus, frames: 5 } : {}) })

  it('holds the emulation from before the focus change through the settle, the window and the frames, and lets go before the save', async () => {
    const s = steps()
    const w = await Mr.runPhase(phase('focused'), s.ops)
    expect(s.said).toEqual(['hold', 'focus focused (held)', 'settle (held)', 'window (held)', 'frames (held)', 'release', 'save', 'after'])
    expect(w).toMatchObject({ frames: { drawn: 290 }, focusHold: { error: null, atHold: { focus: true, motion: null }, atRelease: { focus: true, motion: null } } })
    expect(s.saved[0]).toBe(w)
  })

  it('holds nothing for the unfocused window or a plain one, and traces frames only where the plan has them', async () => {
    const u = steps()
    await Mr.runPhase(phase('unfocused'), u.ops)
    expect(u.said).toEqual(['focus unfocused', 'settle', 'window', 'frames', 'save', 'after'])
    const p = steps()
    const w = await Mr.runPhase(phase(), p.ops)
    expect(p.said).toEqual(['settle', 'window', 'save', 'after'])
    expect(w.focusHold).toBeUndefined()
  })

  it('records a hold that could not start, and lets the hold go when the window fails', async () => {
    const s = steps('CDP: connect timed out')
    const w = await Mr.runPhase(phase('focused'), s.ops)
    expect(w.focusHold).toEqual({ error: 'CDP: connect timed out', atHold: null, atRelease: null })
    const f = steps()
    f.ops.window = async () => { throw new Error('the sampler did not start') }
    await expect(Mr.runPhase(phase('focused'), f.ops)).rejects.toThrow('the sampler did not start')
    expect(f.said).toEqual(['hold', 'focus focused (held)', 'settle (held)', 'release'])
  })
})

describe("main's own inspector: one client, for the harness, the stage's launcher and the guide's recorder", () => {
  it('runs a body in main with its own require, waits for it and gives what it returns; what it throws is an error', async () => {
    const sent: [string, Rec][] = []
    const cdp = { send: async (method: string, params: Rec) => { sent.push([method, params]); return { result: { value: 'given' } } } }
    await expect(Mi.mainEval(cdp, 'return await 1')).resolves.toBe('given')
    expect(sent).toEqual([['Runtime.evaluate', expect.objectContaining({ awaitPromise: true, returnByValue: true, includeCommandLineAPI: true })]])
    expect(String(sent[0][1].expression)).toMatch(/^\(async \(\) => \{ const require = .*return await 1 \}\)\(\)$/s)
    const refused = { send: async () => ({ exceptionDetails: { exception: { description: 'Error: it is not there' } } }) }
    await expect(Mi.mainEval(refused, 'x')).rejects.toThrow('main: Error: it is not there')
    expect(typeof Mi.withMain).toBe('function')
  })
})

describe("the focus hold's own session, and a window's", () => {
  /** A stand-in CDP session on the page: what is sent to it, and the page's focus under emulation. */
  const session = () => {
    const sent: string[] = []
    let closed = false
    let emulating = false
    const cdp = {
      send: async (method: string, params: Rec = {}) => {
        if (closed) throw new Error('CDP: connection closed')
        sent.push(method === 'Emulation.setFocusEmulationEnabled' ? `${method} ${params.enabled}` : method)
        if (method === 'Emulation.setFocusEmulationEnabled') emulating = params.enabled
        if (method === 'Runtime.evaluate') return { result: { value: { focus: emulating, motion: emulating ? null : 'unfocused', visibility: 'visible' } } }
        if (method === 'Performance.getMetrics') return { metrics: [] }
        return {}
      },
      close: () => { closed = true; sent.push('close') },
    }
    return { cdp, sent }
  }

  it('keeps its session open with the emulation on until release, then switches it off and closes it, once', async () => {
    const s = session()
    const h = await Cs.holdFocus(0, { open: async () => s.cdp, settleMs: 0 })
    expect(h.page).toEqual({ focus: true, motion: null, visibility: 'visible' })
    expect(s.sent).toEqual(['Emulation.setFocusEmulationEnabled true', 'Runtime.evaluate'])
    const before = await h.release()
    expect(before).toEqual({ focus: true, motion: null, visibility: 'visible' })
    expect(s.sent.slice(2)).toEqual(['Runtime.evaluate', 'Emulation.setFocusEmulationEnabled false', 'close'])
    expect(await h.release()).toBe(before)
    expect(s.sent).toHaveLength(5)
  })

  it("never touches the emulation in a window's own session, so the hold outlives the window", async () => {
    const s = session()
    const w = await Cs.measureWindow(0, 0, { open: async () => s.cdp })
    expect(w.kind).toBe('renderer-window')
    expect(s.sent.filter((m) => m.startsWith('Emulation.'))).toEqual([])
    expect(s.sent.at(-1)).toBe('close')
  })
})

describe("a cold start: main attached to at once, the app checked straight after", () => {
  it("attaches as soon as main's inspector answers, with nothing asked first, and its polls only read main's clock, uptime and windows", async () => {
    const said: string[] = []
    const sent: Rec[] = []
    let lists = 0
    const deps = {
      // The inspector does not answer at first (main has not opened it yet), then does.
      getJson: async () => { lists++; said.push('list'); if (lists < 3) throw new Error('connect ECONNREFUSED'); return [{ webSocketDebuggerUrl: 'ws://127.0.0.1:1/main' }] },
      connect: async () => {
        said.push('attach')
        let n = 0
        return { send: async (method: string, params: Rec) => { n++; said.push('poll'); sent.push({ method, ...params }); return { result: { value: { now: 1000 + n * 50, up: 400 + n * 50, visible: n >= 3 } } } }, close: () => { said.push('close') } }
      },
    }
    const r = await Mi.waitShown({ timeoutMs: 5000, pollMs: 1, deps }, 0)
    expect(said).toEqual(['list', 'list', 'list', 'attach', 'poll', 'poll', 'poll', 'close'])
    expect(r).toMatchObject({ firstVisible: { now: 1150, up: 550 }, lastHidden: { now: 1100, up: 500 }, attachedUp: 450 })
    // The exception rests on this: every poll is one evaluate, and it only reads.
    expect(sent.map((x) => x.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate'])
    for (const x of sent) {
      const body = /^\(async \(\) => \{ const require = [^;]+; (.*) \}\)\(\)$/.exec(x.expression)
      expect(body && body[1]).toBe("const { BrowserWindow } = require('electron'); return { now: Date.now(), up: process.uptime() * 1000, visible: BrowserWindow.getAllWindows().some((w) => w.isVisible()) }")
    }
  })

  /** Stand-in steps of one cold start: each records itself. */
  const startSteps = (refuse: string | null = null) => {
    const said: string[] = []
    const ops = {
      launch: () => { said.push('launch'); return new Promise<number>((r) => setTimeout(() => { said.push('launched'); r(0) }, 1)) },
      shown: async () => { said.push('shown'); return { firstVisible: { now: 1150, up: 550 }, lastHidden: { now: 1100, up: 500 }, attachedUp: 450 } },
      check: () => { said.push('check'); if (refuse) throw new Error(refuse); return { pid: 4242 } },
    }
    return { ops, said }
  }

  it('starts the app, waits for its window with nothing checked first, then checks the app on both ports', async () => {
    const s = startSteps()
    const one: Rec = { i: 1 }
    expect(await Mr.coldStart(one, s.ops)).toEqual({ pid: 4242 })
    expect(s.said).toEqual(['launch', 'shown', 'launched', 'check'])
    expect(one).toEqual({ i: 1, shown: { firstVisible: { now: 1150, up: 550 }, lastHidden: { now: 1100, up: 500 }, attachedUp: 450 }, launchExit: 0 })
  })

  it('fails the start when the check refuses the app, keeping what was polled', async () => {
    const s = startSteps('port 9229 is not held by the app launch.js started (pid 4242; held by pid 5555)')
    const one: Rec = { i: 1 }
    await expect(Mr.coldStart(one, s.ops)).rejects.toThrow(/not held by the app launch.js started/)
    expect(s.said).toEqual(['launch', 'shown', 'launched', 'check'])
    expect(one.shown).toMatchObject({ firstVisible: { now: 1150, up: 550 } })
  })
})

describe('the day (--day, OPT40 PR 1): ten tabs working for two hours, read four times', () => {
  const o = M.parseOptions(['--day'])
  const runs = M.planMatrix(o)

  it('plans one run of ten tabs, and nothing else: no grid, no ablations, no cold starts', () => {
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ id: 'day', kind: 'day', n: 10, off: 'none' })
    expect(o.ns).toEqual([10])
    expect(runs[0].phases).toHaveLength(4)
  })

  it('works its tabs at 30 pieces of output, 2 status ticks and 2 hook events a second each, through the probes', () => {
    expect(o.load).toBe('status=2,chunks=30,hooks=2')
    expect(o.probes).toBe(true)
    expect([o.profileAt, o.abAt, o.ablate, o.focusAt, o.fillAt, o.starts]).toEqual([[], [], [], [], [], 0])
  })

  it('reads at 5 minutes, at 30, at the end of two hours, and after 10 minutes at rest', () => {
    const phases = runs[0].phases
    expect(phases.map((p) => p.tag)).toEqual(['day-5m', 'day-30m', 'day-2h', 'day-rest'])
    expect(phases.map((p) => p.mode)).toEqual(['busy', 'busy', 'busy', 'idle'])
    // Each reading is a window with the heap read after a forced collection, and no profile.
    expect(phases.every((p) => p.heap === true && p.profile === 0 && p.ab === 0 && p.window === 60)).toBe(true)
    // From the moment the tabs began to work: each reading starts at its time, the last ends at two hours.
    let at = 0
    const starts: number[] = []
    const ends: number[] = []
    for (const p of phases.slice(0, 3)) { at += p.settle; starts.push(at); at += p.window; ends.push(at) }
    expect(starts).toEqual([5 * 60, 30 * 60, 2 * 3600 - 60])
    expect(ends[2]).toBe(2 * 3600)
    expect(phases[3].settle).toBe(10 * 60)
  })

  it('keeps the transcript writer through the whole day, and says how long it takes', () => {
    expect(M.writerSeconds(runs[0], 0, o)).toBe(2 * 3600 + 10 * 60 + 60)
    const minutes = Math.round(M.planSeconds(runs, o) / 60)
    expect(minutes).toBeGreaterThan(130)
    expect(minutes).toBeLessThan(160)
  })

  it('takes its length and readings from options, in minutes, and refuses a plan whose readings do not fit', () => {
    const q = M.parseOptions(['--day', '--day-minutes', '12', '--day-read-at', '2,6', '--day-rest', '2', '--window', '30'])
    const phases = M.planMatrix(q)[0].phases
    expect(phases.map((p) => p.tag)).toEqual(['day-2m', 'day-6m', 'day-12m', 'day-rest'])
    expect(phases[3].settle).toBe(120)
    for (const [argv, message] of [
      [['--day', '--day-read-at', '30,5'], /--day-read-at must go up/],
      [['--day', '--day-read-at', '5,119.5'], /--day-read-at: .* is too near the end/],
      [['--day', '--day-read-at', '5,200'], /--day-read-at: 200 is not before --day-minutes \(120\)/],
      [['--day', '--day-minutes', '0'], /--day-minutes must be/],
      [['--day', '--day-rest', 'soon'], /--day-rest must be a number/],
    ] as Array<[string[], RegExp]>) expect(() => M.parseOptions(argv), argv.join(' ')).toThrow(message)
  })

  it('leaves every other plan as it was: no heap reading, no day option changing a grid', () => {
    expect(M.planMatrix(M.parseOptions([])).flatMap((r) => r.phases).some((p) => p.heap)).toBe(false)
    expect(M.planMatrix(M.parseOptions(['--probes'])).flatMap((r) => r.phases).some((p) => p.heap)).toBe(false)
    expect(() => M.parseOptions(['--day-minutes', '30'])).toThrow(/--day-minutes needs --day/)
  })
})

describe("a phase reads the heap after the window, where its plan says to", () => {
  const steps = () => {
    const said: string[] = []
    const ops: Ops & { heap?: (p: Phase) => Promise<Rec> } = {
      holdFocus: async () => { said.push('hold'); return { page: null, release: async () => null } },
      setFocus: async () => { said.push('focus') },
      settle: async () => { said.push('settle') },
      window: async (p) => { said.push('window'); return { tag: p.tag } },
      frames: async () => { said.push('frames'); return {} },
      heap: async () => { said.push('heap'); return { renderer: { usedMb: 80 } } },
      save: async () => { said.push('save') },
      after: async () => { said.push('after') },
    }
    return { ops, said }
  }
  const phase = (heap?: boolean): Phase => ({ tag: 'day-5m', mode: 'busy', settle: 300, window: 60, profile: 0, ab: 0, ...(heap ? { heap } : {}) })

  it('collects and reads after the window, before it is saved, and puts it in the window record', async () => {
    const s = steps()
    const w = await Mr.runPhase(phase(true), s.ops)
    expect(s.said).toEqual(['settle', 'window', 'heap', 'save', 'after'])
    expect(w.heap).toEqual({ renderer: { usedMb: 80 } })
  })

  it('reads nothing in a phase that does not ask, and a reading that fails is kept as the failure, never as a number', async () => {
    const s = steps()
    await Mr.runPhase(phase(), s.ops)
    expect(s.said).toEqual(['settle', 'window', 'save', 'after'])
    const f = steps()
    f.ops.heap = async () => { throw new Error('the page did not answer') }
    const w = await Mr.runPhase(phase(true), f.ops)
    expect(w.heap).toEqual({ error: 'the page did not answer' })
    expect(f.said).toEqual(['settle', 'window', 'save', 'after'])
  })
})

describe('the heap after a forced collection (cdp-sample.cjs heapAfterGc)', () => {
  const cdpWith = (usage: Rec | Error) => {
    const said: string[] = []
    return {
      said,
      send: async (method: string) => {
        said.push(method)
        if (method === 'Runtime.getHeapUsage') { if (usage instanceof Error) throw usage; return usage }
        return {}
      },
    }
  }

  it('collects first, then reads the heap in MB, in that order', async () => {
    const c = cdpWith({ usedSize: 100 * 1048576, totalSize: 160 * 1048576 })
    const h = await Cs.heapAfterGc(c)
    expect(c.said).toEqual(['HeapProfiler.enable', 'HeapProfiler.collectGarbage', 'Runtime.getHeapUsage'])
    expect(h).toMatchObject({ usedMb: 100, totalMb: 160 })
    expect(typeof h.at).toBe('number')
  })

  it('refuses to give a number when the heap could not be read, instead of zero', async () => {
    await expect(Cs.heapAfterGc(cdpWith(new Error('no heap')))).rejects.toThrow('no heap')
    await expect(Cs.heapAfterGc(cdpWith({}))).rejects.toThrow(/heap usage/)
  })

  it("reads the app page's through a session of its own, closed after", async () => {
    const c = Object.assign(cdpWith({ usedSize: 5 * 1048576, totalSize: 6 * 1048576 }), { closed: 0, close() { this.closed++ } })
    const h = await Cs.pageHeapAfterGc(9333, { open: async () => c })
    expect(h).toMatchObject({ usedMb: 5, totalMb: 6 })
    expect(c.closed).toBe(1)
  })
})

describe('the process-start watcher gets as long to arm as a loaded runner needs', () => {
  it('waits for its header as long as ARM_WAIT_SEC, in the day and in the cold starts alike: it took 29 of the 30 s it was given (run 50031233490), and the next one took more', () => {
    const W = M as unknown as { ARM_WAIT_SEC: number }
    expect(W.ARM_WAIT_SEC).toBeGreaterThanOrEqual(120)
    const src = readFileSync(join(PERF, 'run-matrix.cjs'), 'utf8')
    expect(src).not.toMatch(/k < 60\b/)
    expect(src.match(/k < ARM_WAIT_SEC \* 2/g)).toHaveLength(2)
  })
})

// OPT40 PR 8 (lane HOOK40 PR 1): the hooks off/on pairs. A run of its own at ten tabs: the stand-ins send hook events in the
// "on" windows and hold them in the "off" windows, two pairs with the order turned round in the second, each window read for
// the whole machine's busy time. Every other run keeps its load, so the processor cells stay comparable with older builds.
describe('the hooks off/on pairs (--hooks-at)', () => {
  const probes = () => M.parseOptions(['--probes'])
  const hooksRun = (o: Opts) => M.planMatrix(o).find((r) => r.kind === 'hooks')

  it('is in the probes plan at ten tabs by default and in no other plan: not the B1 grid, not the day', () => {
    expect(probes().hooksAt).toEqual([10])
    expect(M.parseOptions([]).hooksAt).toEqual([])
    expect(M.parseOptions(['--day']).hooksAt).toEqual([])
    expect(hooksRun(M.parseOptions([]))).toBeUndefined()
    expect(hooksRun(M.parseOptions(['--day']))).toBeUndefined()
    // The CI probes leg's own arguments (scripts/perf/ci-measure.cjs) carry it with no change to them.
    expect(M.planMatrix(M.parseOptions(['--probes', '--n', '1,10,25', '--focus-at', 'none'])).map((r) => r.id)).toEqual(['n1', 'n10', 'n25', 'hooks-n10', 'starts'])
  })

  it('has four windows in the order off, on, on, off, hooks held in the off ones, each read for the machine', () => {
    const r = hooksRun(probes())!
    expect([r.id, r.kind, r.n, r.off]).toEqual(['hooks-n10', 'hooks', 10, 'none'])
    expect(M.HOOKS_ORDER).toEqual([['off', 'busy-nohooks'], ['on', 'busy'], ['on-2', 'busy'], ['off-2', 'busy-nohooks']])
    expect(r.phases.map((p) => [p.tag, p.mode])).toEqual([['n10-hooks-off', 'busy-nohooks'], ['n10-hooks-on', 'busy'], ['n10-hooks-on-2', 'busy'], ['n10-hooks-off-2', 'busy-nohooks']])
    expect(r.phases.every((p) => (p as Phase & { machineCpu?: boolean }).machineCpu === true && p.profile === 0 && p.ab === 0 && !p.focus)).toBe(true)
    // The first settle is the run's own (the app has just started); the later ones are a switch of mode's, short (the CLI reads its mode every 2 s).
    expect(M.HOOKS_MODE_SETTLE).toBe(20)
    expect(r.phases.map((p) => p.settle)).toEqual([120, 20, 20, 20])
    // A quick run's own mode settle is shorter still and is kept.
    expect(hooksRun(M.parseOptions(['--probes', '--mode-settle', '5']))!.phases.map((p) => p.settle)).toEqual([120, 5, 5, 5])
  })

  it('reads a window as long as the probes\' own (so the run fits the leg\'s 40 minutes), and says its rate: 0.54 hook events a second a tab', () => {
    const r = hooksRun(probes())!
    expect(r.phases.map((p) => p.window)).toEqual([60, 60, 60, 60])
    expect((r as Run & { hooks?: number }).hooks).toBe(0.54)
    expect(M.HOOKS_RATE).toBe(0.54)
    const o = M.parseOptions(['--probes', '--hooks-rate', '0.2', '--hooks-window', '90'])
    const r2 = hooksRun(o)! as Run & { hooks?: number }
    expect([r2.hooks, r2.phases[0].window]).toEqual([0.2, 90])
    // A short quick run (the CI quick plan) gives a short hooks window too.
    expect(hooksRun(M.parseOptions(['--probes', '--window', '20']))!.phases[0].window).toBe(20)
  })

  // Review finding (HOOK40 PR 1): the run record never carried the rate, so the report read "?" and its notes fell back to a literal 0.54.
  it('puts the rate of a hooks run on the record the run writes (the one the report reads), and no other run\'s record carries one', () => {
    const r = hooksRun(probes())!
    const rec = M.newRunRec(r, 1234)
    expect(rec).toMatchObject({ id: 'hooks-n10', kind: 'hooks', n: 10, off: 'none', started: 1234, windows: [], profiles: [], ab: [], errors: [], leftovers: [], hooks: 0.54 })
    expect(M.newRunRec(hooksRun(M.parseOptions(['--probes', '--hooks-rate', '0.2']))!).hooks).toBe(0.2)
    const grid = M.planMatrix(probes()).find((x) => x.kind === 'grid')!
    expect('hooks' in M.newRunRec(grid)).toBe(false)
    expect(M.newRunRec(grid)).toMatchObject({ id: grid.id, kind: 'grid', n: grid.n })
  })

  it('moves with --hooks-at, and none takes it out', () => {
    expect(hooksRun(M.parseOptions(['--probes', '--hooks-at', 'none']))).toBeUndefined()
    const two = M.planMatrix(M.parseOptions(['--probes', '--hooks-at', '4,10'])).filter((r) => r.kind === 'hooks')
    expect(two.map((r) => [r.id, r.n])).toEqual([['hooks-n4', 4], ['hooks-n10', 10]])
    expect(M.parseOptions(['--hooks-at', '10']).hooksAt).toEqual([10])
  })

  it.each([
    [['--probes', '--hooks-rate', '0.05'], /--hooks-rate must be a number of at least 0.1/],
    [['--probes', '--hooks-rate', '25'], /--hooks-rate is at most 20/],
    [['--probes', '--hooks-window', '5'], /--hooks-window \(5 s\) must hold at least two --interval/],
    [['--probes', '--hooks-at', '0'], /--hooks-at: 0 is not a whole number from 1 to 60/],
    [['--probes', '--hooks-at', '61'], /--hooks-at: 61/],
    [['--probes', '--hooks-rate'], /--hooks-rate needs a value/],
  ])('refuses %j before anything starts', (argv, message) => {
    expect(() => M.parseOptions(argv)).toThrow(message)
  })

  it('gives the hooks run its rate on top of the probes\' load and every other run the load it had, so the other cells compare with older builds', () => {
    const o = probes()
    const runs = M.planMatrix(o)
    expect(M.loadOf(runs.find((r) => r.kind === 'hooks')!, o)).toBe('status=2,chunks=30,profile-mb=2.5,profile-every=10,hooks=0.54')
    for (const r of runs.filter((x) => x.kind !== 'hooks')) expect(M.loadOf(r, o), r.id).toBe('status=2,chunks=30,profile-mb=2.5,profile-every=10')
    // No load given (--load off): the hooks run has just its rate; a B1 run has 'off'.
    const off = M.parseOptions(['--probes', '--load', 'off'])
    expect(M.loadOf(hooksRun(off)!, off)).toBe('hooks=0.54')
    const b1 = M.parseOptions([])
    expect(M.loadOf(M.planMatrix(b1)[0], b1)).toBe('off')
    // What gen-sessions.cjs takes it as.
    expect(Gs.parseLoadSpec(M.loadOf(hooksRun(o)!, o), 'R')).toMatchObject({ hooksPerSec: 0.54, statusPerSec: 2, chunksPerSec: 30 })
  })

  it('counts busy-nohooks as a busy mode (the transcript writer runs through it) and idle and fill as not', () => {
    expect([M.isBusy('busy'), M.isBusy('busy-nohooks'), M.isBusy('idle'), M.isBusy('fill')]).toEqual([true, true, false, false])
  })

  it('adds its windows to the plan\'s length: the four settles and windows', () => {
    const o = probes()
    const without = M.parseOptions(['--probes', '--hooks-at', 'none'])
    const extra = M.planSeconds(M.planMatrix(o), o) - M.planSeconds(M.planMatrix(without), without)
    // A start and stop (120 s), the first settle and window, and three more of a mode settle and window, each with its sampler interval: under ten minutes of the 40 a probes run has in the CI leg.
    expect(extra).toBe(120 + (120 + 60 + 5) + 3 * (20 + 60 + 5))
    expect(extra).toBeLessThan(10 * 60)
  })
})

describe("the session helper of a terminals run", () => {
  const row = (pid: number, ppid: number, name: string, cmd = '', created = 2000) => ({ pid, ppid, name, created, cmd })

  it('refuses a run while a session helper from before it is still running, and asks before the app is started', () => {
    expect(M.strayHelper([row(7, 4, 'aicc-helper.exe', 'aicc-helper.exe hold'), row(8, 4, 'conhost.exe')])).toBe('a session helper is still running from before this run (pid 7)')
    expect(M.strayHelper([row(8, 4, 'conhost.exe')])).toBeNull()
    expect(readFileSync(join(PERF, 'run-matrix.cjs'), 'utf8')).toContain('if (terminals) noStrayHelper()')
  })

  it("takes with this run's holders what they run, which the app's own tree does not hold, and no other holder's", () => {
    const held = (pid: number, store: string) => row(pid, 4, 'aicc-helper.exe', `"C:\\h\\aicc-helper.exe" hold --store ${store}`)
    const rows = [held(300, 'C:\\stage\\s'), row(310, 300, 'conhost.exe'), row(311, 310, 'powershell.exe'), held(301, 'C:\\other\\s'), row(320, 301, 'conhost.exe')]
    expect(M.heldRows(rows, { ROOT: 'C:\\stage' }, 1000).map((r) => r.pid)).toEqual([300, 310, 311])
    expect(M.heldRows(rows, { ROOT: 'C:\\stage' }, 3000)).toEqual([])
  })
})

describe('the terminals part (--terminals)', () => {
  it('opens 12 and then 25 plain terminals, each left two minutes and then read for three, as a run of its own', () => {
    const o = M.parseOptions(['--terminals'])
    expect([o.ns, o.settle, o.window, o.probes]).toEqual([[12, 25], 120, 180, false])
    expect(M.planMatrix(o).map((r) => [r.id, r.kind, r.n, r.off, r.phases.map((p) => [p.tag, p.mode, p.settle, p.window])])).toEqual([
      ['terminals-n12', 'terminals', 12, 'none', [['n12-rest', 'idle', 120, 180]]],
      ['terminals-n25', 'terminals', 25, 'none', [['n25-rest', 'idle', 120, 180]]],
    ])
    for (const other of ['--probes', '--day', '--drawing']) expect(() => M.parseOptions(['--terminals', other]), other).toThrow(/--terminals is a run of its own/)
  })

  it('is one leg for all the builds, both rounds on one runner, and runs the grid with --terminals', () => {
    const { legs } = Ci.planLegs({ PERF_PARTS: 'terminals', PERF_BUILDS: '2.1.3-beta.43,candidate', WINDOWS_INSTALLER: 'true' })
    expect(legs.map((l) => [l.id, l.part, l.builds, l.rounds, l.runs, l.timeoutMinutes])).toEqual([['terminals', 'terminals', '2.1.3-beta.43 candidate', 2, 4, 135]])
    const args = (quick: boolean) => Ci.matrixArgs({ part: 'terminals', quick, version: '1.0.0', exe: 'C:\\a.exe', label: 'x', out: 'o' }).slice(9)
    expect([args(false), args(true)]).toEqual([['--terminals'], ['--terminals', '--settle', '20', '--window', '30']])
  })

  it('starts its leg with one pass on the first build that opens 12 terminals and keeps nothing', async () => {
    const turns = async (part: string) => {
      const seen: unknown[][] = []
      await Ci.runProbesLeg({ part, order: ['A', 'B'], rounds: 2, temp: 'C:\\t', keep: 'C:\\k', env: {} }, {
        getInstaller: async () => 'i.exe', installBuild: async () => ({ exe: 'C:\\a.exe', version: '1.0.0' }), uninstallBuild: async () => undefined,
        measureRun: (o: Record<string, unknown>) => { seen.push([o.build, o.warm === true, o.keep ?? null]) }, removeRoot: () => undefined, log: () => undefined,
      })
      return seen
    }
    expect(await turns('terminals')).toEqual([['A', true, null], ['A', false, 'C:\\k\\A'], ['B', false, 'C:\\k\\B'], ['A', false, 'C:\\k\\A'], ['B', false, 'C:\\k\\B']])
    expect(await turns('probes')).toHaveLength(4)
    expect(Ci.matrixArgs({ part: 'terminals', warm: true, version: '1.0.0', exe: 'C:\\a.exe', label: 'x', out: 'o' }).slice(9)).toEqual(['--terminals', '--n', '12', '--settle', '20', '--window', '30'])
  })

  it('counts each terminal that shows what it printed once, and no other', async () => {
    const rows = ['CCCPERF-41CCCPERF-42CCCPERF-43', 'PS C:\\dev> 1..3', 'CCCPERF-43'].map((textContent) => ({ textContent }))
    const card = { click: () => undefined }
    const document = { querySelectorAll: (sel: string) => (sel === 'button.session-card' ? [card, card, card] : rows) }
    expect(await runInNewContext(Cdp.printedScript(TERM.PRINTED, 0), { document, setTimeout })).toBe(2)
  })
})
