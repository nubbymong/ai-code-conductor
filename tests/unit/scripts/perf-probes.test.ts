/**
 * [host] The beta.33 probes of the performance harness (scripts/perf/lib/page-probes.cjs and
 * scripts/perf/lib/probes.cjs; README.md, "The beta.33 probes").
 *
 * The counters the harness installs in the app run here against stand-ins: the preload bridge's
 * listeners (Services pushes and their size, status-line updates and terminal data per session),
 * the React DevTools hook stand-in (commits, and only the fibers a commit re-rendered: a subtree
 * that bailed out keeps its children's objects and is not walked), and main's counted
 * fs.readFileSync (only .claude.json reads, every other read untouched). Then the arithmetic over
 * recorded readings: rates, a counter that went back or was installed again read as no figure, the
 * frames of one renderer in a trace, the processes the app started in a cold start's first 20 s,
 * one window's figures (no fiber figure while a walk threw), the page's focus through each window,
 * and the before and after builds side by side.
 *
 * Then the figures OPT40 PR 1 adds, counted from outside so a build that has no log of
 * its own gives them too (2.1.2 has none): every file call of main by file name (the
 * synchronous forms that hold its thread, the callback forms, the promises' forms; a
 * call that throws counts and throws; each wrapped once; a call inside another counts
 * once), the messages main sends the window by kind, the lines added to app.log an
 * hour and their commonest shapes, and the hourly rates they become. A build that
 * gives no reading gives "not measured", never 0.
 *
 * Pure functions and stand-ins only: nothing is started, read from or written to disk.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { readFileSync } from 'fs'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'report.cjs'))
type Reading = { t: number; bridge: Record<string, any> | null; react: Record<string, number> | null }
const P = req('./lib/page-probes.cjs') as {
  installBridgeProbe: (win: Record<string, any>, ids: string[]) => { installedAt: number; health: boolean; status: boolean; sessions: number }
  installReactProbe: (win: Record<string, any>) => boolean
  readPageProbes: (win: Record<string, any>) => Reading
  installMainProbe: (fsMod: Record<string, any>, g: Record<string, any>, clock?: () => number) => number
  readMainProbe: (g: Record<string, any>) => { installedAt: number; claudeJson: { reads: number; bytes: number; ms: number } } | null
  call: (fn: (...a: any[]) => unknown, raw?: string[], json?: unknown[]) => string
}
const Q = req('./lib/probes.cjs') as Record<string, any>
const AL = req('./lib/applog.cjs') as {
  shapeOf: (line: string) => string
  createLogTally: (dir: string, fsx?: unknown, clock?: () => number) => { snapshot: () => Record<string, any> }
}
type Files = { calls: number; sync: number; async: number; promise: number; syncMs: number; byName: Record<string, number>; fd: number; fdByName: Record<string, number> }
type MainReading = { installedAt: number; claudeJson: { reads: number; bytes: number; ms: number }; files: Files; messages: { total: number; byChannel: Record<string, number>; wrapped: number } }
const readMain = (g: Record<string, any>) => P.readMainProbe(g) as unknown as MainReading

/** A stand-in for window.electronAPI: each onUpdate / onData keeps its listener, so a case can emit. */
function bridgeStub() {
  const listeners: Record<string, Array<(d: unknown) => void>> = {}
  const on = (ch: string) => (cb: (d: unknown) => void) => { (listeners[ch] = listeners[ch] || []).push(cb); return () => undefined }
  const api = {
    serviceHealth: { onUpdate: on('health') },
    statusline: { onUpdate: on('status') },
    pty: { onData: (id: string, cb: (d: unknown) => void) => on('data:' + id)(cb) },
  }
  const emit = (ch: string, d: unknown) => { for (const cb of listeners[ch] || []) cb(d) }
  return { win: { electronAPI: api } as Record<string, any>, emit, listeners }
}

describe('the bridge counters in the app window', () => {
  it('counts Services pushes with their size as JSON, status updates per session and terminal data per session', () => {
    const { win, emit } = bridgeStub()
    expect(P.installBridgeProbe(win, ['a', 'b'])).toMatchObject({ health: true, status: true, sessions: 2 })
    const snap = { capturedAt: 1, services: [{ id: 'hooks', state: 'running' }] }
    emit('health', snap)
    emit('health', snap)
    emit('status', { sessionId: 'a', costUsd: 1 })
    emit('status', { sessionId: 'a', costUsd: 2 })
    emit('status', { sessionId: 'b' })
    emit('status', {})
    emit('data:a', 'hello')
    emit('data:a', 'x')
    emit('data:b', new Uint8Array(7))
    emit('data:c', 'not counted')
    const r = P.readPageProbes(win)
    const size = JSON.stringify(snap).length
    expect(r.bridge!.health).toEqual({ n: 2, chars: 2 * size, max: size })
    expect(r.bridge!.status).toEqual({ n: 4, bySession: { a: 2, b: 1, '?': 1 } })
    expect(r.bridge!.data).toEqual({ a: { n: 2, chars: 6 }, b: { n: 1, chars: 7 } })
    expect(r.react).toBeNull()
  })

  // DRAW43: how the output of one piece reaches the window shows in how soon each message follows the one before.
  it('counts, per session, the terminal data messages that came within 1, 4 and 17 ms of the one before', () => {
    const { win, emit } = bridgeStub()
    let now = 0
    win.performance = { now: () => now }
    P.installBridgeProbe(win, ['a', 'b'])
    // a: the first, then 0.5 ms, 2 ms, 16 ms, 17 ms and 40 ms after the one before; b between them counts on its own.
    for (const [at, id] of [[100, 'a'], [100.5, 'a'], [101, 'b'], [102.5, 'a'], [118.5, 'a'], [135.5, 'a'], [175.5, 'a'], [200, 'b']] as Array<[number, string]>) {
      now = at
      emit('data:' + id, 'x')
    }
    const r = P.readPageProbes(win)
    expect(r.bridge!.gaps).toEqual({ a: { under1: 1, under4: 2, under17: 3 }, b: { under1: 0, under4: 0, under17: 0 } })
    expect(r.bridge!.data.a).toEqual({ n: 6, chars: 6 })
  })

  it('installs once: a second call adds only the sessions it has not seen, never a second listener', () => {
    const { win, listeners } = bridgeStub()
    P.installBridgeProbe(win, ['a'])
    const again = P.installBridgeProbe(win, ['a', 'c'])
    expect(again.sessions).toBe(2)
    expect([listeners.health.length, listeners.status.length, listeners['data:a'].length, listeners['data:c'].length]).toEqual([1, 1, 1, 1])
  })

  it('runs where it is sent: the expression carries the function and its arguments', () => {
    const expr = P.call(P.installBridgeProbe, ['window'], [['a"b']])
    expect(expr.startsWith('(function installBridgeProbe(win, sessionIds)')).toBe(true)
    expect(expr.endsWith(')(window, ["a\\"b"])')).toBe(true)
    // It runs as it stands: no name from the module's scope.
    const { win, emit } = bridgeStub()
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('window', `return ${P.call(P.installBridgeProbe, ['window'], [['z']])}`)(win)
    emit('data:z', 'abc')
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    expect(new Function('window', `return ${P.call(P.readPageProbes, ['window'])}`)(win).bridge.data).toEqual({ z: { n: 1, chars: 3 } })
  })
})

type Fiber = { name: string; flags: number; child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null }
const fiber = (name: string, flags: number, alternate: Fiber | null, children: Fiber[] = []): Fiber => {
  const f: Fiber = { name, flags, child: null, sibling: null, alternate }
  children.forEach((c, i) => { if (i === 0) f.child = c; else children[i - 1].sibling = c })
  return f
}

describe('the React hook stand-in', () => {
  // The commit before: root > App > (Sidebar > (Row1, Row2), Terminal > Screen).
  const screen = fiber('Screen', 1, null)
  const before = {
    row1: fiber('Row1', 1, null), row2: fiber('Row2', 1, null), screen,
  }
  const oldSidebar = fiber('Sidebar', 1, null, [before.row1, before.row2])
  const oldTerminal = fiber('Terminal', 1, null, [screen])
  const oldApp = fiber('App', 1, null, [oldSidebar, oldTerminal])
  const oldRoot = fiber('Root', 0, null, [oldApp])

  /** This commit: the Sidebar and both rows re-render, a chip mounts under Row1, the Terminal bails
   *  out (its child is the old Screen object, whose old PerformedWork flag must not count). */
  function update() {
    const chip = fiber('Chip', 1, null)
    const row1 = fiber('Row1', 1, before.row1, [chip])
    const row2 = fiber('Row2', 1, before.row2)
    const sidebar = fiber('Sidebar', 1, oldSidebar, [row1, row2])
    const terminal = fiber('Terminal', 0, oldTerminal)
    terminal.child = screen
    const app = fiber('App', 0, oldApp, [sidebar, terminal])
    const root = fiber('Root', 0, oldRoot, [app])
    return { current: root }
  }

  it('counts each commit, the fibers it re-rendered and the ones it mounted, walking only what changed', () => {
    const win: Record<string, any> = {}
    expect(P.installReactProbe(win)).toBe(true)
    const hook = win.__REACT_DEVTOOLS_GLOBAL_HOOK__
    expect([hook.supportsFiber, hook.isDisabled]).toEqual([true, false])
    const id = hook.inject({ version: '19' })
    // The first commit mounts everything: 7 fibers, all new.
    hook.onCommitFiberRoot(id, { current: oldRoot })
    expect(win.__cccReact).toEqual({ commits: 1, fibers: 7, mounts: 7, renderers: 1, errors: 0 })
    hook.onCommitFiberRoot(id, update())
    // Sidebar, Row1, Row2 rendered and Chip mounted (4); Root, App and the bailed-out Terminal did
    // not render, and the old Screen under it is not walked.
    expect(win.__cccReact).toEqual({ commits: 2, fibers: 11, mounts: 8, renderers: 1, errors: 0 })
  })

  it('counts a walk that throws as an error and keeps counting commits', () => {
    const win: Record<string, any> = {}
    P.installReactProbe(win)
    const broken = { current: { get alternate(): never { throw new Error('torn') } } }
    win.__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot(1, broken)
    expect(win.__cccReact).toMatchObject({ commits: 1, errors: 1 })
  })

  it('leaves a real DevTools hook alone', () => {
    const real = { supportsFiber: true }
    const win: Record<string, any> = { __REACT_DEVTOOLS_GLOBAL_HOOK__: real }
    expect(P.installReactProbe(win)).toBe(false)
    expect(win.__REACT_DEVTOOLS_GLOBAL_HOOK__).toBe(real)
    expect(win.__cccReact).toBeUndefined()
  })
})

describe("main's counted .claude.json reads", () => {
  function fsStub() {
    const seen: Array<{ file: string; self: unknown; rest: unknown[] }> = []
    const fsMod: Record<string, any> = {}
    fsMod.readFileSync = function (this: unknown, file: string, ...rest: unknown[]) { seen.push({ file, self: this, rest }); return file.endsWith('.json') ? 'x'.repeat(100) : Buffer.alloc(3) }
    return { fsMod, seen }
  }

  it('counts the reads of a .claude.json, their bytes and the time the read took, and passes every read through', () => {
    const { fsMod, seen } = fsStub()
    const g: Record<string, any> = {}
    let t = 0
    P.installMainProbe(fsMod, g, () => (t += 2.5))
    expect(fsMod.readFileSync('C:\\stage\\acct\\.claude.json', 'utf8')).toHaveLength(100)
    expect(fsMod.readFileSync('/home/a/.CLAUDE.json', 'utf8')).toHaveLength(100)
    expect(fsMod.readFileSync('C:\\stage\\settings.json', 'utf8')).toHaveLength(100)
    expect(fsMod.readFileSync('C:\\stage\\x.claude.json.bak')).toHaveLength(3)
    expect(P.readMainProbe(g)!.claudeJson).toEqual({ reads: 2, bytes: 200, ms: 5, offThread: 0 })
    expect(seen.map((s) => s.file)).toEqual(['C:\\stage\\acct\\.claude.json', '/home/a/.CLAUDE.json', 'C:\\stage\\settings.json', 'C:\\stage\\x.claude.json.bak'])
    expect(seen[0].rest).toEqual(['utf8'])
    expect(seen[0].self).toBe(fsMod)
  })

  // 2.1.3-beta.43: the account identity poll reads with fs.promises.readFile. Counted, or an after figure reads 0
  // and proves nothing.
  it('counts an off-thread read of a .claude.json too, with its bytes, and adds no thread time for it', async () => {
    const { fsMod } = fsStub()
    const asked: string[] = []
    fsMod.promises = { readFile: async (file: string) => { asked.push(file); if (file.includes('gone')) throw new Error('ENOENT'); return 'x'.repeat(300) } }
    const g: Record<string, any> = {}
    let t = 0
    P.installMainProbe(fsMod, g, () => (t += 2.5))
    await expect(fsMod.promises.readFile('C:\\stage\\acct\\.claude.json', 'utf8')).resolves.toHaveLength(300)
    await expect(fsMod.promises.readFile('C:\\stage\\settings.json')).resolves.toHaveLength(300)
    await expect(fsMod.promises.readFile('C:\\gone\\.claude.json')).rejects.toThrow('ENOENT')
    expect(P.readMainProbe(g)!.claudeJson).toEqual({ reads: 1, bytes: 300, ms: 0, offThread: 1 })
    expect(asked).toHaveLength(3)
    const snap = (at: number, claudeJson: { reads: number; bytes: number; ms: number; offThread: number }) => ({ t: at, probe: { installedAt: 1, claudeJson } })
    const r = Q.identityReadRates(snap(0, { reads: 0, bytes: 0, ms: 0, offThread: 0 }), snap(60_000, { reads: 5, bytes: 5 * 1024, ms: 8, offThread: 3 }))!
    expect(r.reads).toBe(5)
    expect(r.msPerRead, 'over the two reads that held the thread').toBe(4)
    expect(Q.identityReadRates(snap(0, { reads: 0, bytes: 0, ms: 0, offThread: 0 }), snap(60_000, { reads: 3, bytes: 0, ms: 0, offThread: 3 }))!.msPerRead).toBeNull()
  })

  it('wraps once however often it is installed', () => {
    const { fsMod } = fsStub()
    const g: Record<string, any> = {}
    P.installMainProbe(fsMod, g, () => 0)
    const wrapped = fsMod.readFileSync
    P.installMainProbe(fsMod, g, () => 0)
    expect(fsMod.readFileSync).toBe(wrapped)
    fsMod.readFileSync('C:\\a\\.claude.json')
    expect(P.readMainProbe(g)!.claudeJson.reads).toBe(1)
    expect(P.readMainProbe({})).toBeNull()
  })
})

const reading = (t: number, bridge: Record<string, any> | null, react: Record<string, number> | null = null): Reading => ({ t, bridge, react })
const bridgeAt = (health: [number, number], status: Record<string, number>, data: Record<string, [number, number]>, installedAt = 1) => ({
  installedAt, health: { n: health[0], chars: health[1], max: 0 },
  status: { n: Object.values(status).reduce((a, b) => a + b, 0), bySession: status },
  data: Object.fromEntries(Object.entries(data).map(([id, [n, chars]]) => [id, { n, chars }])),
})

describe('the rates from two readings', () => {
  it('turns the bridge counters into pushes a minute and their size, status and data rates per session', () => {
    const a = reading(0, bridgeAt([10, 10 * 40960], { s1: 5, s2: 5 }, { s1: [100, 10240], s2: [50, 0] }))
    const b = reading(60_000, bridgeAt([70, 70 * 40960], { s1: 125, s2: 5, s3: 60 }, { s1: [1900, 10240 + 60 * 20480], s2: [50, 0], s3: [9, 9] }))
    const r = Q.bridgeRates(a, b)
    expect(r.servicesPushesPerMin).toBeCloseTo(60, 9)
    expect(r.servicesKbPerPush).toBeCloseTo(40, 9)
    expect(r.servicesKbPerMin).toBeCloseTo(2400, 9)
    expect(r.statusPerSec).toBeCloseTo(3, 9)
    // s1 and s3 sent updates in the window; s2 did not.
    expect(r.statusSessions).toBe(2)
    expect(r.statusPerSessionPerSec).toBeCloseTo(1.5, 9)
    // s3 was not counted at the start: s1 30 calls/s and 20 KB/s, s2 none.
    expect(r.dataSessions).toBe(2)
    expect(r.dataCallsPerSessionPerSec).toBeCloseTo(15, 9)
    expect(r.dataKbPerSessionPerSec).toBeCloseTo(10, 9)
  })

  it('turns the gap counts into messages a second a session that came within 1, 4 and 17 ms of the one before', () => {
    const at = (n: number, under1: number, under4: number, under17: number) => ({ installedAt: 1, health: { n: 0, chars: 0, max: 0 }, status: { n: 0, bySession: {} }, data: { s1: { n, chars: 0 }, s2: { n, chars: 0 } }, gaps: { s1: { under1, under4, under17 }, s2: { under1: 0, under4: 0, under17: 0 } } })
    const r = Q.bridgeRates(reading(0, at(0, 0, 0, 0)), reading(10_000, at(400, 100, 120, 160)))
    expect(r.dataCallsPerSessionPerSec).toBeCloseTo(40, 9)
    expect(r.dataUnder1PerSessionPerSec).toBeCloseTo(5, 9)
    expect(r.dataUnder4PerSessionPerSec).toBeCloseTo(6, 9)
    expect(r.dataUnder17PerSessionPerSec).toBeCloseTo(8, 9)
    // A reading with no gap counts gives none, never zero.
    const bare = { installedAt: 1, health: { n: 0, chars: 0, max: 0 }, status: { n: 0, bySession: {} }, data: { s1: { n: 0, chars: 0 } } }
    expect(Q.bridgeRates(reading(0, bare), reading(10_000, bare)).dataUnder1PerSessionPerSec).toBeNull()
  })

  it('gives no figure across a reload (installed again) or with no time between the readings', () => {
    const a = reading(0, bridgeAt([10, 100], {}, {}, 1))
    expect(Q.bridgeRates(a, reading(60_000, bridgeAt([20, 200], {}, {}, 2)))).toBeNull()
    expect(Q.bridgeRates(a, reading(0, bridgeAt([20, 200], {}, {}, 1)))).toBeNull()
    expect(Q.bridgeRates(a, reading(60_000, null))).toBeNull()
    // A counter that went back reads as no figure, not a negative one.
    expect(Q.bridgeRates(a, reading(60_000, bridgeAt([5, 50], {}, {}, 1))).servicesPushesPerMin).toBeNull()
  })

  it("reads main's chunks per session from the Services PTY block, and the renderer's calls per chunk", () => {
    const ptyA = [{ sessionId: 's1', chunksFromPty: 100, bytesFromPty: 0 }, { sessionId: 's2', chunksFromPty: 500, bytesFromPty: 0 }, { sessionId: 'old', chunksFromPty: 9, bytesFromPty: 9 }]
    const ptyB = [{ sessionId: 's1', chunksFromPty: 1300, bytesFromPty: 60 * 15360 }, { sessionId: 's2', chunksFromPty: 400, bytesFromPty: 0 }, { sessionId: 'new', chunksFromPty: 50, bytesFromPty: 1 }]
    const m = Q.mainChunkRates(ptyA, ptyB, 60)
    // s2 went back (its mount restarted the count): left out; 'old' ended, 'new' began.
    expect(m.sessions).toBe(1)
    expect(m.chunksPerSessionPerSec).toBeCloseTo(20, 9)
    expect(m.kbPerSessionPerSec).toBeCloseTo(15, 9)
    expect(Q.callsPerChunk({ perSession: { s1: { callsPerSec: 30 } } }, m)).toBeCloseTo(1.5, 9)
    expect(Q.callsPerChunk({ perSession: { x: { callsPerSec: 30 } } }, m)).toBeNull()
    expect(Q.mainChunkRates(ptyA, [], 60)).toBeNull()
  })

  it('reads React commits and fibers a second, and fibers per commit', () => {
    const r = Q.reactRates(reading(0, null, { commits: 10, fibers: 100, mounts: 5, errors: 0 }), reading(10_000, null, { commits: 110, fibers: 3100, mounts: 5, errors: 0 }))
    expect([r.commitsPerSec, r.fibersPerSec, r.fibersPerCommit, r.mountsPerSec]).toEqual([10, 300, 30, 0])
    expect(Q.reactRates(reading(0, null, { commits: 10, fibers: 100 }), reading(10_000, null, { commits: 2, fibers: 3 }))).toBeNull()
    expect(Q.reactRates(reading(0, null, null), reading(10_000, null, { commits: 2, fibers: 3 }))).toBeNull()
  })

  it('gives no fiber figure when a walk threw in the window (its commit counted, its fibers not), keeping the commits', () => {
    const r = Q.reactRates(reading(0, null, { commits: 10, fibers: 100, mounts: 5, errors: 0 }), reading(10_000, null, { commits: 110, fibers: 3000, mounts: 5, errors: 2 }))
    expect([r.commitsPerSec, r.fibersPerSec, r.fibersPerCommit, r.mountsPerSec, r.walkErrors]).toEqual([10, null, null, null, 2])
    // An error count that cannot be read (it went back) is no clean walk either.
    expect(Q.reactRates(reading(0, null, { commits: 10, fibers: 100, mounts: 5, errors: 3 }), reading(10_000, null, { commits: 110, fibers: 3100, mounts: 5, errors: 1 })).fibersPerSec).toBeNull()
    // And the window's figures show it: the walks that threw, and no fibers.
    const w = { renderer: { start: { t: 0, probes: reading(0, null, { commits: 10, fibers: 100, mounts: 0, errors: 0 }) }, end: { t: 10_000, probes: reading(10_000, null, { commits: 110, fibers: 3000, mounts: 0, errors: 2 }) } } }
    const f = Q.windowFigures(w, {})
    expect([f.reactCommitsPerSec, f.reactFibersPerSec, f.reactFibersPerCommit, f.reactWalkErrors]).toEqual([10, null, null, 2])
  })

  it("reads main's .claude.json reads a minute, KB and ms per read", () => {
    const snap = (t: number, reads: number, bytes: number, ms: number, installedAt = 7) => ({ t, probe: { installedAt, claudeJson: { reads, bytes, ms } } })
    const r = Q.identityReadRates(snap(0, 4, 4 * 2_621_440, 40), snap(120_000, 28, 28 * 2_621_440, 40 + 24 * 12.5))
    expect(r.readsPerMin).toBeCloseTo(12, 9)
    expect(r.kbPerRead).toBeCloseTo(2560, 9)
    expect(r.msPerRead).toBeCloseTo(12.5, 9)
    expect(Q.identityReadRates(snap(0, 4, 0, 0), snap(60_000, 9, 0, 0, 8))).toBeNull()
    expect(Q.identityReadRates({ t: 0 }, snap(60_000, 9, 0, 0))).toBeNull()
  })
})

describe('frames and cold starts', () => {
  it("counts one renderer's frames in a trace, as the window-motion e2e does", () => {
    const ev = (name: string, pid: number) => ({ name, pid, ph: 'X' })
    const events = [ev('DrawFrame', 40), ev('DrawFrame', 40), ev('BeginFrame', 40), ev('Commit', 40), ev('DrawFrame', 41), ev('DrawFrame', 40)]
    expect(Q.countFrames(events, 40)).toEqual({ drawn: 3, begun: 1, committed: 1 })
    expect(Q.countFrames({ traceEvents: events }, 41)).toEqual({ drawn: 1, begun: 0, committed: 0 })
    expect(Q.countFrames(null, 40)).toEqual({ drawn: 0, begun: 0, committed: 0 })
  })

  const TRACE = [
    '\uFEFF{"kind":"header","source":"Win32_ProcessStartTrace","armedAt":999}',
    '{"kind":"start","t":1000,"pid":500,"ppid":400,"name":"AI Code Conductor.exe"}',
    '{"kind":"start","t":1200,"pid":501,"ppid":500,"name":"reg.exe"}',
    'not json',
    '{"kind":"start","t":1300,"pid":502,"ppid":500,"name":"reg.exe"}',
    '{"kind":"start","t":1350,"pid":503,"ppid":500,"name":"cmd.exe"}',
    '{"kind":"start","t":1360,"pid":504,"ppid":503,"name":"REG.EXE"}',
    '{"kind":"start","t":1400,"pid":505,"ppid":77,"name":"reg.exe"}',
    '{"kind":"start","t":25000,"pid":506,"ppid":500,"name":"reg.exe"}',
  ].join('\r\n')

  it("counts the reg.exe the app started in its first 20 s, its own children's included, and no one else's", () => {
    const trace = Q.parseStartTrace(TRACE)
    expect(trace.header.source).toBe('Win32_ProcessStartTrace')
    expect(trace.starts).toHaveLength(7)
    const kids = Q.appChildren(trace.starts, 500, 1000, 21000)
    expect(kids).toEqual({ total: 4, names: { 'reg.exe': 3, 'cmd.exe': 1 } })
  })

  it('times the start to the window shown from the trace, or from main\'s uptime without it, with the poll\'s resolution', () => {
    const trace = Q.parseStartTrace(TRACE)
    const shown = { firstVisible: { now: 3450, up: 2400 }, lastHidden: { now: 3400, up: 2350 } }
    expect(Q.startFigures({ mainPid: 500, launchedAt: 900, trace, shown })).toMatchObject({ shownMs: 2450, source: 'trace', resolutionMs: 50, regSpawns: 3, children: 4, traceSource: 'Win32_ProcessStartTrace' })
    const noTrace = Q.startFigures({ mainPid: 500, launchedAt: 900, trace: { header: null, starts: [] }, shown })
    expect(noTrace).toMatchObject({ shownMs: 2400, shownByMs: 2400, source: 'uptime', resolutionMs: 50, regSpawns: 0 })
    expect(Q.startFigures({ mainPid: 500, launchedAt: 900, trace, shown: null }).shownMs).toBeNull()
  })

  it("gives no time, only a bound, when the first poll already found the window shown (main's inspector answered only after it)", () => {
    const trace = Q.parseStartTrace(TRACE)
    const late = { firstVisible: { now: 3450, up: 2400 }, lastHidden: null }
    expect(Q.startFigures({ mainPid: 500, launchedAt: 900, trace, shown: late })).toMatchObject({ shownMs: null, shownByMs: 2450, source: 'trace', resolutionMs: null })
    expect(Q.startFigures({ mainPid: 500, launchedAt: 900, trace: { header: null, starts: [] }, shown: late })).toMatchObject({ shownMs: null, shownByMs: 2400, source: 'uptime' })
    // The bound is left out of the median and counted, so a late first poll never reads as a slow start.
    const s = Q.startSummary([{ shownMs: 2000, shownByMs: 2000 }, { shownMs: null, shownByMs: 9000 }, { shownMs: 2400, shownByMs: 2400 }, { shownMs: null, shownByMs: null }])
    expect([s.starts, s.shownMsMedian, s.shownUnmeasured]).toEqual([4, 2200, 1])
  })

  it('takes the median over the starts', () => {
    const s = Q.startSummary([{ shownMs: 3000, regSpawns: 6, children: 7 }, { shownMs: 2000, regSpawns: 6, children: 7 }, null, { shownMs: 2600, regSpawns: 8, children: 9 }, { shownMs: 2400, regSpawns: 6, children: 7 }])
    expect([s.starts, s.shownMsMedian, s.shownUnmeasured, s.regSpawnsMedian, s.childrenMedian]).toEqual([4, 2500, 0, 6, 7])
    expect(Q.median([])).toBeNull()
    expect(Q.median([5, Number.NaN, 1, 3])).toBe(3)
  })
})

describe("a window's figures, and the before and after builds side by side", () => {
  const page = (t: number, pushes: number, chunks: number, calls: number, commits: number) => ({
    t,
    probes: { t, bridge: bridgeAt([pushes, pushes * 40960], { s1: pushes }, { s1: [calls, calls * 100] }), react: { commits, fibers: commits * 40, mounts: 0, errors: 0 } },
    page: { pty: [{ sessionId: 's1', chunksFromPty: chunks, bytesFromPty: chunks * 100 }] },
  })
  const window = {
    renderer: { start: page(0, 0, 0, 0, 0), end: page(60_000, 60, 1800, 1800, 600) },
    mainStart: { t: 0, probe: { installedAt: 3, claudeJson: { reads: 0, bytes: 0, ms: 0 } } },
    mainEnd: { t: 60_000, probe: { installedAt: 3, claudeJson: { reads: 6, bytes: 6 * 2048, ms: 30 } } },
    frames: { drawn: 41, begun: 50, committed: 45 },
  }

  it('puts every probe of one window into one flat set of named figures', () => {
    const f = Q.windowFigures(window, {
      cpu: { app: 30, main: 6, renderer: 20, gpu: 4 },
      perf: { scriptBusyPct: 1.5, taskBusyPct: 3, recalcStylesPerSec: 12, layoutsPerSec: 4, heapMb: 80 },
      profile: { mainBusyPct: 1.2, mainJsMsPerSec: 12, byServiceMsPerSec: { identity: 0.8, 'pty-output': 2 }, functionsMsPerSec: { pushDiagnostics: 0.5, readEmailFromFile: 0.7, recheckSessionIdentityAsync: 0.6 } },
      rendererPrivateMb: 400,
    })
    expect(f).toMatchObject({
      servicesPushesPerMin: 60, servicesKbPerPush: 40, statusPerSec: 1, mainChunksPerSessionPerSec: 30, dataCallsPerSessionPerSec: 30, callsPerChunk: 1,
      reactCommitsPerSec: 10, reactFibersPerSec: 400, reactFibersPerCommit: 40, reactWalkErrors: 0, scriptMsPerSec: 15, taskMsPerSec: 30, recalcStylesPerSec: 12,
      appCpu: 30, mainCpu: 6, rendererCpu: 20, gpuCpu: 4, mainJsMsPerSec: 12, identityMsPerSec: 0.8, identityRecheckMsPerSec: 0.6, outputPathMsPerSec: 2,
      servicesPublishMsPerSec: 0.5, identityParseMsPerSec: 0.7, identityReadsPerMin: 6, identityMsPerRead: 5, identityKbPerRead: 2, framesIn5s: 41, rendererPrivateMb: 400,
    })
    expect(f.mainCpuOutsideJs).toBeCloseTo(4.8, 9)
    // Every figure has a row in the tables, and no row names a figure that is not there.
    expect(Object.keys(f).sort()).toEqual(Q.FIGURES.map((x: [string]) => x[0]).sort())
  })

  it('leaves a figure out where the window has no reading, rather than reading it as zero', () => {
    const f = Q.windowFigures({ renderer: { start: { t: 0 }, end: { t: 60_000 } } }, {})
    expect(Object.values(f).every((v) => v === null)).toBe(true)
  })

  it("reads the page's focus through every window: its start and end, its frame trace, and the focused window's hold", () => {
    const at = (focus: boolean, motion: string | null) => ({ focus, motion, visibility: 'visible' })
    const plain = { renderer: { start: { t: 0, page: at(false, 'unfocused') }, end: { t: 60_000, page: at(false, 'unfocused') } } }
    expect(Q.windowPageFocus(plain)).toEqual({ start: { focus: false, motion: 'unfocused' }, end: { focus: false, motion: 'unfocused' }, framesStart: null, framesEnd: null, held: null, holdLost: null })
    const focused = { ...plain, renderer: { start: { t: 0, page: at(true, null) }, end: { t: 60_000, page: at(true, null) } }, frames: { drawn: 290, pageAtStart: at(true, null), pageAtEnd: at(true, null) }, focusHold: { error: null, atHold: at(true, null), atRelease: at(true, null) } }
    expect(Q.windowPageFocus(focused)).toEqual({ start: { focus: true, motion: null }, end: { focus: true, motion: null }, framesStart: { focus: true, motion: null }, framesEnd: { focus: true, motion: null }, held: true, holdLost: null })
    expect(Q.windowPageFocus({ ...focused, focusHold: { error: 'CDP: connect timed out' } })).toMatchObject({ held: false, holdLost: 'failed' })
    // A reading that failed is no reading.
    expect(Q.windowPageFocus({ frames: { pageAtStart: { error: 'closed' } } }).framesStart).toBeNull()
    expect(Q.windowPageFocus(undefined)).toEqual({ start: null, end: null, framesStart: null, framesEnd: null, held: null, holdLost: null })
    expect([Q.focusWord({ focus: true, motion: null }), Q.focusWord({ focus: false, motion: 'hidden' }), Q.focusWord(null)]).toEqual(['yes, no mark', 'no, hidden', '-'])
  })

  it('says the hold held only when the page still read focused as it was let go: started without an error is not enough', () => {
    const at = (focus: boolean, motion: string | null) => ({ focus, motion, visibility: 'visible' })
    const frames = { drawn: 4, pageAtStart: at(true, null), pageAtEnd: at(false, 'unfocused') }
    // Chromium dropped the emulation part-way: the hold started cleanly, the page read unfocused at the release.
    const lost = { frames, focusHold: { error: null, atHold: at(true, null), atRelease: at(false, 'unfocused') } }
    expect(Q.windowPageFocus(lost)).toMatchObject({ held: false, holdLost: 'lost' })
    // No reading at the release (the evaluate failed, or none came back): not shown to have held.
    expect(Q.windowPageFocus({ frames, focusHold: { error: null, atHold: at(true, null), atRelease: { error: 'CDP: connection closed' } } })).toMatchObject({ held: false, holdLost: 'not read' })
    expect(Q.windowPageFocus({ frames, focusHold: { error: null, atHold: at(true, null), atRelease: null } })).toMatchObject({ held: false, holdLost: 'not read' })
    expect([true, false, null].map((h) => Q.holdWord({ held: h, holdLost: h === false ? 'lost' : null }))).toEqual(['yes', 'no (lost)', '-'])
    expect([Q.holdWord(Q.windowPageFocus(lost)), Q.holdWord({ held: false }), Q.holdWord(undefined)]).toEqual(['no (lost)', 'no (failed)', '-'])
  })

  it('pairs each figure of each window both builds measured, with the change, and lists the windows only one has', () => {
    const before = [{ tag: 'n8-idle', figures: { servicesPushesPerMin: 60, appCpu: 10, framesIn5s: null } }, { tag: 'n25-busy', figures: { appCpu: 30 } }]
    const after = [{ tag: 'n8-idle', figures: { servicesPushesPerMin: 1, appCpu: 9, framesIn5s: 20 } }, { tag: 'n8-busy-focused', figures: { appCpu: 5 } }]
    const c = Q.compareRows(before, after)
    expect(c.onlyBefore).toEqual(['n25-busy'])
    expect(c.onlyAfter).toEqual(['n8-busy-focused'])
    const row = (key: string) => c.rows.find((r: { key: string }) => r.key === key)
    expect(row('servicesPushesPerMin')).toMatchObject({ tag: 'n8-idle', before: 60, after: 1, diff: -59 })
    expect(row('servicesPushesPerMin').pct).toBeCloseTo(-98.333, 2)
    expect(row('appCpu')).toMatchObject({ before: 10, after: 9, diff: -1, pct: -10 })
    // Measured on one side only: shown, with no change.
    expect(row('framesIn5s')).toMatchObject({ before: null, after: 20, diff: null, pct: null })
    // In the table's order.
    const order = Q.FIGURES.map((x: [string]) => x[0])
    expect(c.rows.map((r: { key: string }) => order.indexOf(r.key))).toEqual([...c.rows.map((r: { key: string }) => order.indexOf(r.key))].sort((x: number, y: number) => x - y))
    expect(Q.change(0, 5)).toEqual({ diff: 5, pct: null })
  })
})

describe("main's counted file calls, by file name, on the thread or not", () => {
  /** A stand-in for fs: every function records what it was called with and returns something of its own. */
  function fsStub() {
    const seen: Array<{ fn: string; self: unknown; args: unknown[] }> = []
    const rec = (fn: string, ret: unknown = fn + ':ret') => function (this: unknown, ...args: unknown[]) { seen.push({ fn, self: this, args }); return ret }
    const fsMod: Record<string, any> = {}
    for (const n of ['readFileSync', 'writeFileSync', 'appendFileSync', 'statSync', 'existsSync', 'openSync', 'readdirSync', 'lstatSync', 'accessSync', 'mkdirSync', 'unlinkSync', 'renameSync', 'copyFileSync', 'rmSync']) fsMod[n] = rec(n)
    for (const n of ['readFile', 'writeFile', 'stat', 'lstat', 'open', 'readdir', 'access', 'mkdir', 'unlink', 'rename', 'copyFile', 'rm']) fsMod[n] = rec(n, undefined)
    fsMod.promises = {}
    for (const n of ['readFile', 'writeFile', 'stat', 'open', 'readdir', 'access', 'mkdir', 'rename']) fsMod.promises[n] = rec('promises.' + n, Promise.resolve('p'))
    fsMod.realpathSync = Object.assign(rec('realpathSync'), { native: rec('realpathSync.native') })
    return { fsMod, seen }
  }
  const install = (fsMod: Record<string, any>, g: Record<string, any> = {}, now = () => 0) => { P.installMainProbe(fsMod, g, now); return g }

  it('counts the synchronous forms, the callback forms and the promises\' forms apart, each by the file name', () => {
    const { fsMod } = fsStub()
    const g = install(fsMod)
    fsMod.readFileSync('C:\\data\\settings.json', 'utf8')
    fsMod.readFileSync('/home/a/settings.json')
    fsMod.statSync('C:\\data\\debug\\app.log')
    fsMod.existsSync('C:\\data\\sessions')
    fsMod.openSync('C:\\data\\debug\\app.log', 'a')
    fsMod.readFile('C:\\data\\settings.json', () => undefined)
    fsMod.stat('C:\\data\\debug\\app.log', () => undefined)
    fsMod.promises.readFile('C:\\data\\transcripts.db')
    fsMod.promises.stat('C:\\data\\settings.json')
    fsMod.realpathSync('C:\\data\\x')
    fsMod.realpathSync.native('C:\\data\\x')
    const f = readMain(g).files
    expect(f).toMatchObject({ calls: 11, sync: 7, async: 2, promise: 2 })
    expect(f.byName).toEqual({ 'settings.json': 4, 'app.log': 3, sessions: 1, 'transcripts.db': 1, x: 2 })
  })

  it('counts a call that throws, and throws what it threw; keeps what each call returns, its arguments and its this', () => {
    const { fsMod, seen } = fsStub()
    const boom = Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    fsMod.statSync = function () { throw boom }
    const g = install(fsMod)
    expect(() => fsMod.statSync('C:\\gone.json', { throwIfNoEntry: true })).toThrow(boom)
    expect(fsMod.readFileSync('C:\\a\\b.json', 'utf8')).toBe('readFileSync:ret')
    expect(seen.at(-1)).toMatchObject({ fn: 'readFileSync', args: ['C:\\a\\b.json', 'utf8'] })
    expect(seen.at(-1)!.self).toBe(fsMod)
    expect(fsMod.promises.readFile('C:\\a\\c.json')).toBeInstanceOf(Promise)
    expect(fsMod.realpathSync.native).toBeTypeOf('function')
    const f = readMain(g).files
    expect(f.byName['gone.json']).toBe(1)
    expect(f.sync).toBe(2)
    expect(f.promise).toBe(1)
  })

  it('names a file given as a Buffer, a URL, or a descriptor, and keeps the table bounded', () => {
    const { fsMod } = fsStub()
    const g = install(fsMod)
    fsMod.readFileSync(Buffer.from('C:\\a\\buf.json'))
    fsMod.readFileSync(new URL('file:///C:/a/url%20file.json'))
    fsMod.readFileSync(7)
    fsMod.readFileSync(undefined)
    for (let i = 0; i < 3500; i++) fsMod.statSync('C:\\many\\file-' + i + '.json')
    const f = readMain(g).files
    expect(f.byName['buf.json']).toBe(1)
    expect(f.byName['url file.json']).toBe(1)
    expect(f.byName['(fd)']).toBe(1)
    expect(f.byName['(other)']).toBe(1)
    expect(Object.keys(f.byName).length).toBeLessThanOrEqual(3001)
    expect(f.calls).toBe(3504)
    // Past the bound the name is "(other names)", and the total still counts every call.
    expect(f.byName['(other names)']).toBeGreaterThan(0)
  })

  it('counts a call made inside another counted call once, and wraps once however often it is installed', () => {
    const { fsMod } = fsStub()
    // fs.writeFile opens the file through fs.open, as Node does.
    fsMod.writeFile = function (file: string, _d: unknown, cb: () => void) { fsMod.open(file, 'w', () => undefined); cb() }
    const g = install(fsMod)
    const wrapped = fsMod.readFileSync
    install(fsMod, g)
    expect(fsMod.readFileSync).toBe(wrapped)
    fsMod.writeFile('C:\\a\\out.json', 'x', () => undefined)
    expect(readMain(g).files).toMatchObject({ calls: 1, async: 1 })
    fsMod.readFileSync('C:\\a\\out.json')
    expect(readMain(g).files.calls).toBe(2)
  })

  it('times the synchronous calls, the time the thread was held, and not the callback or promise forms', () => {
    const { fsMod } = fsStub()
    let t = 0
    const g = install(fsMod, {}, () => (t += 4))
    fsMod.readFileSync('C:\\a\\b.json')
    fsMod.readFileSync('C:\\a\\b.json')
    fsMod.readFile('C:\\a\\b.json', () => undefined)
    expect(readMain(g).files.syncMs).toBe(8)
  })

  it('leaves a function the stand-in does not have alone, and still counts the .claude.json reads as before', () => {
    const fsMod: Record<string, any> = { readFileSync: () => 'x'.repeat(10) }
    const g = install(fsMod)
    expect(fsMod.promises).toBeUndefined()
    fsMod.readFileSync('C:\\p\\.claude.json')
    expect(readMain(g).claudeJson).toMatchObject({ reads: 1, bytes: 10 })
    expect(readMain(g).files.byName['.claude.json']).toBe(1)
  })
})

// Review finding: the probe's synchronous list had 19 of the app's own 31 (src/main/main-thread-timing.ts FS_SYNC). The
// calls left out (fsync, write, read, close, chmod...) are the ones only the newer builds make: atomic-write.ts flushes with
// fsyncSync on main's thread in beta.39 and 2.1.2 has none, so the milliseconds a build held the thread read low for the
// build that pays them. A descriptor call is counted in a count of its own (one file call stays one per open), and its
// time is always in syncMs.
describe("main's synchronous file calls are all seen, and the time the thread was held with them", () => {
  const appList = () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'main-thread-timing.ts'), 'utf8')
    const body = /export const FS_SYNC = \[([^\]]*)\] as const/.exec(src)![1]
    return [...body.matchAll(/'(\w+)'/g)].map((m) => m[1])
  }
  it('wraps every synchronous fs call the app times itself, so the two lists cannot drift apart', () => {
    const names = appList()
    expect(names.length).toBe(31)
    const fsMod: Record<string, any> = {}
    const originals: Record<string, unknown> = {}
    for (const n of names) { originals[n] = () => undefined; fsMod[n] = originals[n] }
    P.installMainProbe(fsMod, {}, () => 0)
    expect(names.filter((n) => fsMod[n] === originals[n])).toEqual([])
  })

  /** fs stand-ins whose every call takes 1 ms of a clock the test advances, and an openSync that gives out descriptors. */
  function fdStub() {
    const fsMod: Record<string, any> = {}
    let fd = 2
    fsMod.openSync = () => ++fd
    for (const n of appList()) if (n !== 'openSync') fsMod[n] = () => undefined
    // fs.writeFileSync opens, writes and closes through the module's own functions, as Node does.
    fsMod.writeFileSync = function (file: string) { const d = fsMod.openSync(file); fsMod.writeSync(d, 'x'); fsMod.closeSync(d) }
    for (const n of ['write', 'read', 'fsync', 'fdatasync', 'close', 'fstat', 'ftruncate', 'chmod', 'cp', 'mkdtemp', 'rmdir', 'symlink']) fsMod[n] = () => undefined
    fsMod.promises = { chmod: () => Promise.resolve(), cp: () => Promise.resolve(), mkdtemp: () => Promise.resolve(), rmdir: () => Promise.resolve(), symlink: () => Promise.resolve() }
    let t = 0
    const g: Record<string, any> = {}
    P.installMainProbe(fsMod, g, () => (t += 1))
    return { fsMod, g }
  }

  it('holds the thread through an open, a write, a flush and a close: all four are in the time, one of them is a file call', () => {
    const { fsMod, g } = fdStub()
    const fd = fsMod.openSync('C:/data/settings.json.tmp', 'wx')
    fsMod.writeSync(fd, Buffer.alloc(1024 * 1024))
    fsMod.fsyncSync(fd)
    fsMod.closeSync(fd)
    const f = readMain(g).files
    expect(f.syncMs).toBe(4)
    expect(f).toMatchObject({ calls: 1, sync: 1, fd: 3 })
    // The descriptor calls are named by the file the open gave the descriptor to.
    expect(f.fdByName).toEqual({ 'settings.json.tmp': 3 })
    expect(f.byName).toEqual({ 'settings.json.tmp': 1 })
  })

  it('names a descriptor it was not given by an open it saw (fd), and forgets a descriptor at its close', () => {
    const { fsMod, g } = fdStub()
    fsMod.fsyncSync(99)
    const fd = fsMod.openSync('C:/data/a.json', 'r')
    fsMod.readSync(fd, Buffer.alloc(8))
    fsMod.closeSync(fd)
    fsMod.fstatSync(fd)
    expect(readMain(g).files.fdByName).toEqual({ '(fd)': 2, 'a.json': 2 })
  })

  it('counts each of the twelve forms the first list left out', () => {
    const { fsMod, g } = fdStub()
    for (const n of ['chmodSync', 'cpSync', 'mkdtempSync', 'rmdirSync', 'symlinkSync']) fsMod[n]('C:/data/' + n)
    for (const n of ['readSync', 'writeSync', 'fsyncSync', 'fdatasyncSync', 'fstatSync', 'ftruncateSync', 'closeSync']) fsMod[n](5)
    const f = readMain(g).files
    expect(f).toMatchObject({ calls: 5, sync: 5, fd: 7, syncMs: 12 })
    expect(Object.keys(f.byName).sort()).toEqual(['chmodSync', 'cpSync', 'mkdtempSync', 'rmdirSync', 'symlinkSync'])
  })

  it('counts the callback and promise forms of the same calls, and does not time them', () => {
    const { fsMod, g } = fdStub()
    for (const n of ['chmod', 'cp', 'mkdtemp', 'rmdir', 'symlink']) fsMod[n]('C:/data/' + n, () => undefined)
    for (const n of ['write', 'read', 'fsync', 'fdatasync', 'close', 'fstat', 'ftruncate']) fsMod[n](5, () => undefined)
    for (const n of ['chmod', 'cp', 'mkdtemp', 'rmdir', 'symlink']) fsMod.promises[n]('C:/data/' + n)
    const f = readMain(g).files
    expect(f).toMatchObject({ calls: 10, async: 5, promise: 5, fd: 7, syncMs: 0 })
  })

  it('counts a descriptor call made inside another counted call once, as a part of it', () => {
    const { fsMod, g } = fdStub()
    fsMod.writeFileSync('C:/data/one.json', 'x')
    expect(readMain(g).files).toMatchObject({ calls: 1, sync: 1, fd: 0, syncMs: 1 })
  })

  it('keeps the descriptor names bounded', () => {
    const { fsMod, g } = fdStub()
    for (let i = 0; i < 3500; i++) { const fd = fsMod.openSync('C:/many/f-' + i); fsMod.fsyncSync(fd); fsMod.closeSync(fd) }
    expect(Object.keys(readMain(g).files.fdByName).length).toBeLessThanOrEqual(3001)
    expect(readMain(g).files.fd).toBe(7000)
  })
})

describe('the messages main sends the window, by kind', () => {
  function electronStub() {
    const sent: Array<{ channel: string; args: unknown[]; self: unknown }> = []
    class WebContents { send(channel: string, ...args: unknown[]) { sent.push({ channel, args, self: this }); return 'sent' } }
    const wcs = [new WebContents(), new WebContents()]
    return { sent, wcs, electron: { webContents: { getAllWebContents: () => wcs } } }
  }
  const SID = 'a1b2c3d4e5f60718293a4b5c'
  const install = (electron: unknown, g: Record<string, any> = {}) => { P.installMainProbe({ readFileSync: () => '' }, g, () => 0, electron); return g }

  it('counts every send by its channel, with the ids of sessions folded into one kind, and sends it on unchanged', () => {
    const { electron, wcs, sent } = electronStub()
    const g = install(electron)
    expect(wcs[0].send('pty:data:' + SID, 'abc', 1)).toBe('sent')
    wcs[1].send('pty:data:' + 'f'.repeat(24), 'def')
    wcs[0].send('serviceHealth:update', { a: 1 })
    wcs[0].send('statusline:update', {})
    wcs[1].send('statusline:update', {})
    wcs[0].send('x:6d3f2a41-8c9e-4b17-9f52-0a1b2c3d4e5f:y')
    const m = readMain(g).messages
    expect(m.total).toBe(6)
    expect(m.byChannel).toEqual({ 'pty:data:<id>': 2, 'serviceHealth:update': 1, 'statusline:update': 2, 'x:<id>:y': 1 })
    expect(sent[0]).toMatchObject({ channel: 'pty:data:' + SID, args: ['abc', 1] })
    expect(sent[0].self).toBe(wcs[0])
  })

  it('wraps once however often it is installed, and counts nothing where there is no electron to look at', () => {
    const { electron, wcs } = electronStub()
    const g = install(electron)
    install(electron, g)
    wcs[0].send('a')
    expect(readMain(g).messages.total).toBe(1)
    const g2 = install(undefined)
    expect(readMain(g2).messages).toEqual({ total: 0, byChannel: {}, wrapped: 0 })
  })

  // Review finding: with no window wrapped (none listed yet, or a send that would not be wrapped) the counter stayed 0 and the
  // table read 0.0 messages a second: a missing reading shown as an improvement.
  it('keeps how many send functions it wrapped, and gives no message rate when it wrapped none', () => {
    const { electron } = electronStub()
    expect(readMain(install(electron)).messages.wrapped).toBe(1)
    const none = install({ webContents: { getAllWebContents: () => [] } })
    expect(readMain(none).messages.wrapped).toBe(0)
    class Frozen { send() { return 1 } }
    Object.freeze(Frozen.prototype)
    const frozen = install({ webContents: { getAllWebContents: () => [new Frozen()] } })
    expect(readMain(frozen).messages.wrapped).toBe(0)
    const snap = (g: Record<string, any>, t: number) => ({ t, probe: readMain(g) })
    expect(Q.messageRates(snap(none, 0), snap(none, 10_000))).toBeNull()
    expect(Q.messageRates(snap(frozen, 0), snap(frozen, 10_000))).toBeNull()
    // A wrapped window that was sent nothing is a count of 0, not a missing one.
    const quiet = install(electronStub().electron)
    expect(Q.messageRates(snap(quiet, 0), snap(quiet, 10_000))).toMatchObject({ perSec: 0, hookPerSec: 0 })
  })
})

describe('the lines added to app.log, and their commonest shapes', () => {
  /** A stand-in for fs over one folder of files held in memory. */
  function logFs(files: Record<string, string>) {
    const f = { ...files }
    const key = (p: string) => p.replace(/\\/g, '/').split('/').pop() as string
    return {
      files: f,
      statSync: (p: string) => { if (!(key(p) in f)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return { size: Buffer.byteLength(f[key(p)]) } },
      openSync: (p: string) => { if (!(key(p) in f)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return key(p) },
      readSync: (fd: string, buf: Buffer, off: number, len: number, pos: number) => { const b = Buffer.from(f[fd]).subarray(pos, pos + len); b.copy(buf, off); return b.length },
      closeSync: () => undefined,
    }
  }
  const line = (n: number, msg: string) => `[2026-12-17T10:00:${String(n % 60).padStart(2, '0')}.123Z] [INFO] ${msg}\n`

  it('turns a line into the shape that says what it is: no time, no numbers, no ids, no paths', () => {
    expect(AL.shapeOf('[2026-12-17T10:00:01.123Z] [INFO] [hooks] feed ok sid=a1b2c3d4e5f60718293a4b5c took 12 ms path=C:\\Users\\x\\data\\app.log')).toBe('[INFO] [hooks] feed ok sid=<id> took # ms path=<path>')
    expect(AL.shapeOf('2026-12-17 10:00:01 WARN the agent turn 7 reads open again')).toBe('WARN the agent turn # reads open again')
    expect(AL.shapeOf('x'.repeat(300)).length).toBeLessThanOrEqual(120)
  })

  it('leaves out the fields a line ends with, so one event is one shape whichever tab it is about', () => {
    const exit = (id: string, fields: string) => AL.shapeOf(line(1, `[pty] Session ${id} exited | ${fields}`))
    const one = exit('2f48bd02c1a94e7755d03b1a', 'machine="Build box" config="C:\\work\\shop" start=3 session=2f48bd02 account=Work feature=sessions.terminal')
    expect(one).toBe('[INFO] [pty] Session <id> exited')
    expect(exit('9ac1ffeec1a94e7755d03b1a', 'machine=this-computer session=9ac1ffee account=Home feature=sessions.terminal')).toBe(one)
    // A bar that begins no field is the line's own words.
    expect(AL.shapeOf(line(1, 'a table | with | bars'))).toBe('[INFO] a table | with | bars')
  })

  it('counts the lines added since it began, and ranks the commonest shapes', () => {
    const fsx = logFs({ 'app.log': line(0, 'old line before the run') })
    const tally = AL.createLogTally('C:\\data\\debug', fsx, () => 1000)
    const a = tally.snapshot()
    expect(a).toMatchObject({ lines: 0, rotations: 0, missing: false })
    for (let i = 0; i < 6; i++) fsx.files['app.log'] += line(i, `the agent turn ${i} reads open again`)
    for (let i = 0; i < 3; i++) fsx.files['app.log'] += line(i, `sign-in check ${i} for acct-${i}`)
    fsx.files['app.log'] += '[2026-12-17T10:00:09.000Z] [INFO] half a li'
    const b = tally.snapshot()
    expect(b.lines).toBe(9)
    expect(b.shapes).toMatchObject({ '[INFO] the agent turn # reads open again': 6, '[INFO] sign-in check # for acct-#': 3 })
    // The unfinished line is counted when it is finished, once.
    fsx.files['app.log'] += 'ne\n'
    expect(tally.snapshot().lines).toBe(10)
  })

  it('says not measured, never zero, for a build with no app.log or a log that rotated through the window', () => {
    const none = AL.createLogTally('C:\\data\\debug', logFs({}), () => 1).snapshot()
    expect(none).toMatchObject({ missing: true })
    expect(Q.logRates(none, none)).toBeNull()
    const fsx = logFs({ 'app.log': line(0, 'a') + line(1, 'b') + line(2, 'c') })
    const tally = AL.createLogTally('C:\\data\\debug', fsx, () => 1)
    const a = tally.snapshot()
    fsx.files['app.log'] = line(5, 'fresh')
    const b = tally.snapshot()
    expect(b.rotations).toBe(1)
    expect(Q.logRates(a, b)).toBeNull()
  })
})

describe('the hourly rates of the new counters', () => {
  const files = (calls: number, sync: number, syncMs: number, byName: Record<string, number>) => ({ calls, sync, async: calls - sync, promise: 0, syncMs, byName })
  const main = (t: number, f: ReturnType<typeof files>, total: number, byChannel: Record<string, number>, installedAt = 5) => ({ t, probe: { installedAt, claudeJson: { reads: 0, bytes: 0, ms: 0 }, files: f, messages: { total, byChannel, wrapped: 1 } } })

  it('turns two readings of main into file calls an hour, the part that held its thread, its time, and the commonest names', () => {
    const a = main(0, files(100, 60, 10, { 'settings.json': 40, 'app.log': 10 }), 0, {})
    const b = main(60_000, files(160, 90, 40, { 'settings.json': 90, 'app.log': 20, 'sessions.json': 5 }), 0, {})
    const r = Q.fileCallRates(a, b)
    expect(r).toMatchObject({ callsPerHour: 3600, syncPerHour: 1800, asyncPerHour: 1800, syncMsPerHour: 1800 })
    expect(r.top.map((x: { name: string }) => x.name)).toEqual(['settings.json', 'app.log', 'sessions.json'])
    expect(r.top[0]).toEqual({ name: 'settings.json', perHour: 3000 })
  })

  it('turns two readings into messages a second and by kind', () => {
    const a = main(0, files(0, 0, 0, {}), 100, { 'pty:data:<id>': 90, 'serviceHealth:update': 10 })
    const b = main(10_000, files(0, 0, 0, {}), 700, { 'pty:data:<id>': 640, 'serviceHealth:update': 60 })
    const r = Q.messageRates(a, b)
    expect(r.perSec).toBe(60)
    expect(r.top[0]).toEqual({ kind: 'pty:data:<id>', perSec: 55 })
    // No hook event among them: counted, and none (the counter ran), never "not measured".
    expect(r.hookPerSec).toBe(0)
  })

  it('counts the hook events that reached the window a second, whatever else is commoner', () => {
    const a = main(0, files(0, 0, 0, {}), 100, { 'pty:data:<id>': 90, 'hooks:event': 4 })
    const b = main(10_000, files(0, 0, 0, {}), 700, { 'pty:data:<id>': 640, 'hooks:event': 44 })
    expect(Q.messageRates(a, b).hookPerSec).toBe(4)
  })

  it('turns the descriptor calls into an hourly count of their own, apart from the file calls', () => {
    const a = main(0, { ...files(100, 60, 10, {}), fd: 0, fdByName: {} }, 0, {})
    const b = main(60_000, { ...files(160, 90, 40, {}), fd: 30, fdByName: { 'settings.json': 30 } }, 0, {})
    expect(Q.fileCallRates(a, b)).toMatchObject({ callsPerHour: 3600, fdPerHour: 1800 })
    // A build whose counters never held one (or an older probe) has none, which is a count and not a missing one.
    expect(Q.fileCallRates(main(0, files(1, 1, 0, {}), 0, {}), main(1000, files(2, 1, 0, {}), 0, {})).fdPerHour).toBe(0)
  })

  it('gives no rate across a reinstall, with no time between, or from a build with no counter', () => {
    const a = main(0, files(1, 1, 1, {}), 1, {}, 5)
    expect(Q.fileCallRates(a, main(1000, files(2, 1, 1, {}), 1, {}, 6))).toBeNull()
    expect(Q.fileCallRates(a, main(0, files(2, 1, 1, {}), 1, {}, 5))).toBeNull()
    expect(Q.fileCallRates(a, { t: 1000, probe: { installedAt: 5, claudeJson: { reads: 0, bytes: 0, ms: 0 } } })).toBeNull()
    expect(Q.messageRates(a, { t: 1000, probe: null })).toBeNull()
  })

  it('puts them in a window\'s flat figures, null where nothing was read, and never a zero for a missing log', () => {
    const w = {
      mainStart: main(0, files(0, 0, 0, {}), 0, {}),
      mainEnd: main(60_000, files(60, 30, 6, { 'a.json': 60 }), 60, { x: 60 }),
      log: { start: { t: 0, lines: 10, shapes: {}, rotations: 0, missing: false }, end: { t: 60_000, lines: 70, shapes: { 'a b #': 60 }, rotations: 0, missing: false } },
    }
    const f = Q.windowFigures(w, {})
    expect(f).toMatchObject({ fileCallsPerHour: 3600, fileSyncCallsPerHour: 1800, fileSyncMsPerHour: 360, messagesPerSec: 1, logLinesPerHour: 3600 })
    const bare = Q.windowFigures({ mainStart: w.mainStart, mainEnd: w.mainEnd, log: { start: { missing: true }, end: { missing: true } } }, {})
    expect(bare.logLinesPerHour).toBeNull()
    expect(Q.windowFigures({}, {}).fileCallsPerHour).toBeNull()
  })
})

describe("the day's figures: what grew from the reading at minute 30 to the end", () => {
  const files = (calls: number, sync: number, syncMs: number, byName: Record<string, number>) => ({ calls, sync, async: calls - sync, promise: 0, syncMs, byName })
  const snap = (t: number, f: ReturnType<typeof files>, total: number, byChannel: Record<string, number>) => ({ t, probe: { installedAt: 5, claudeJson: { reads: 0, bytes: 0, ms: 0 }, files: f, messages: { total, byChannel, wrapped: 1 } } })
  const T0 = 1_800_000_000_000
  const MIN = 60_000
  const log = (t: number, lines: number, shapes: Record<string, number> = {}) => ({ t, lines, bytes: lines * 100, shapes, rotations: 0, missing: false })
  /** One reading as report.cjs hands it over: the window's times, the app's private MB, the heaps, the log and main's counters at its end. */
  const reading = (tag: string, mode: string, minute: number, privateMb: number | null, o: Record<string, any> = {}) => ({
    tag, mode, from: T0 + minute * MIN, to: T0 + (minute + 1) * MIN, privateMb,
    heap: { renderer: { usedMb: 70 + minute / 10 }, main: { usedMb: 40 + minute / 20 } },
    log: { start: log(T0 + minute * MIN, 0), end: log(T0 + (minute + 1) * MIN, minute * 10) },
    mainEnd: snap(T0 + (minute + 1) * MIN, files(minute * 100, minute * 40, minute, { 'settings.json': minute * 60, 'app.log': minute * 40 }), minute * 30, { 'pty:data:<id>': minute * 25, 'serviceHealth:update': minute * 5, 'hooks:event': minute * 2 }),
    ...o,
  })
  const day = () => [
    reading('day-5m', 'busy', 5, 1000),
    reading('day-30m', 'busy', 30, 1200),
    reading('day-2h', 'busy', 119, 1500),
    reading('day-rest', 'idle', 140, 1400),
  ]
  const starts = (mainPid: number, rows: Array<[number, number, number, string]>, o: { armedAt?: number; lastSeen?: number | null } = {}) => ({ header: { source: 'Win32_ProcessStartTrace', armedAt: o.armedAt ?? T0 }, lastSeen: o.lastSeen === undefined ? T0 + 130 * MIN : o.lastSeen, starts: rows.map(([t, pid, ppid, name]) => ({ t, pid, ppid, name })) })

  it('is the MB an hour from the reading at minute 30 to the end, from the app\'s private memory, with the memory after the start and after the day', () => {
    const f = Q.dayFigures(day(), { starts: null, mainPid: 1 })
    expect(f).toMatchObject({ startMb: 1000, baseMb: 1200, endMb: 1500, restMb: 1400 })
    // 300 MB over the 89 minutes from the end of the 30-minute window to the end of the last.
    expect(f.hours).toBeCloseTo(89 / 60, 6)
    expect(f.mbPerHour).toBeCloseTo(300 / (89 / 60), 6)
    expect(f.readings.map((r: { tag: string }) => r.tag)).toEqual(['day-5m', 'day-30m', 'day-2h', 'day-rest'])
  })

  it('reads the heaps after a forced collection at each reading and what each grew an hour', () => {
    const f = Q.dayFigures(day(), { starts: null, mainPid: 1 })
    const renderer = f.readings.map((r: { rendererHeapMb: number }) => r.rendererHeapMb)
    ;[70.5, 73, 81.9, 84].forEach((v, i) => expect(renderer[i]).toBeCloseTo(v, 6))
    expect(f.readings[0].mainHeapMb).toBeCloseTo(40.25, 6)
    expect(f.rendererHeapMbPerHour).toBeCloseTo((81.9 - 73) / (89 / 60), 6)
    expect(f.mainHeapMbPerHour).toBeCloseTo((40 + 119 / 20 - (40 + 30 / 20)) / (89 / 60), 6)
  })

  it('counts the log lines, the file calls and the messages an hour over the same stretch', () => {
    const f = Q.dayFigures(day(), { starts: null, mainPid: 1 })
    // 30-minute window ended at minute 31, the last at minute 120: 89 minutes.
    expect(f.logLinesPerHour).toBeCloseTo(((119 - 30) * 10) / (89 / 60), 6)
    expect(f.fileCallsPerHour).toBeCloseTo(((119 - 30) * 100) / (89 / 60), 6)
    expect(f.fileSyncCallsPerHour).toBeCloseTo(((119 - 30) * 40) / (89 / 60), 6)
    expect(f.messagesPerSec).toBeCloseTo(((119 - 30) * 30) / (89 * 60), 6)
    expect(f.hookEventsPerSec).toBeCloseTo(((119 - 30) * 2) / (89 * 60), 6)
    expect(f.tops.files[0]).toMatchObject({ name: 'settings.json' })
    expect(f.tops.messages[0]).toMatchObject({ kind: 'pty:data:<id>' })
  })

  it('counts what the app started in that stretch, by name, from the process-start trace, and not what the harness did', () => {
    const base = T0 + 31 * MIN
    const trace = starts(10, [
      [base - 1000, 11, 10, 'reg.exe'],
      [base + 1000, 12, 10, 'reg.exe'],
      [base + 2000, 13, 12, 'conhost.exe'],
      [base + 3000, 14, 10, 'powershell.exe'],
      [base + 4000, 99, 4, 'powershell.exe'],
      [T0 + 121 * MIN, 15, 10, 'reg.exe'],
    ])
    const f = Q.dayFigures(day(), { starts: trace, mainPid: 10 })
    expect(f.processesStarted).toEqual({ total: 3, perHour: 3 / (89 / 60), names: { 'reg.exe': 1, 'conhost.exe': 1, 'powershell.exe': 1 } })
  })

  // Review finding: the table gave 141,431 processes started an hour without saying which; the names were already counted.
  it('gives the commonest processes started, an hour, by name and biggest first, over the same stretch', () => {
    const base = T0 + 31 * MIN
    const trace = starts(10, [
      [base + 1000, 11, 10, 'aicc-helper.exe'], [base + 1100, 12, 10, 'aicc-helper.exe'], [base + 1200, 13, 10, 'aicc-helper.exe'],
      [base + 2000, 14, 10, 'conhost.exe'], [base + 2100, 15, 10, 'conhost.exe'],
      [base + 3000, 16, 10, 'reg.exe'],
      [base + 4000, 99, 4, 'powershell.exe'],
    ])
    const f = Q.dayFigures(day(), { starts: trace, mainPid: 10 })
    const hours = 89 / 60
    expect(f.tops.started).toEqual([{ name: 'aicc-helper.exe', perHour: 3 / hours }, { name: 'conhost.exe', perHour: 2 / hours }, { name: 'reg.exe', perHour: 1 / hours }])
    // The five commonest only, and none when the starts were not measured.
    const many = starts(10, ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n, i) => [base + 1000 + i, 20 + i, 10, `${n}.exe`] as [number, number, number, string]))
    expect(Q.dayFigures(day(), { starts: many, mainPid: 10 }).tops.started.length).toBe(5)
    expect(Q.dayFigures(day(), { starts: null, mainPid: 10 }).tops.started).toEqual([])
  })

  // Review finding: the figure was unreliable over 90 minutes. A pid stays in the tree after its process ended, so a reused pid pulled
  // in strangers (cvtres.exe under a foreign csc.exe, in the quick day); the tree began at main alone, so what a long-lived child
  // (a holder, the helper) started was never counted; and a watcher that stopped early gave a lower figure, not not measured.
  it('does not count a stranger whose parent pid an ended process of the tree once had', () => {
    const base = T0 + 31 * MIN
    const trace = starts(10, [
      [base + 1000, 4688, 10, 'conhost.exe'],
      [base + 2000, 4688, 77, 'csc.exe'],
      [base + 3000, 5000, 4688, 'cvtres.exe'],
      [base + 4000, 5001, 10, 'reg.exe'],
    ])
    expect(Q.dayFigures(day(), { starts: trace, mainPid: 10 }).processesStarted).toMatchObject({ total: 2, names: { 'conhost.exe': 1, 'reg.exe': 1 } })
    expect(Q.appChildren(trace.starts, 10, base, base + MIN)).toEqual({ total: 2, names: { 'conhost.exe': 1, 'reg.exe': 1 } })
  })

  it('counts what a long-lived child of the app starts: from the processes the samples knew, and from the starts before the stretch', () => {
    const rows: Array<[number, number, number, string]> = [
      [500, 301, 300, 'conhost.exe'],
      [2000, 302, 301, 'pwsh.exe'],
      [2100, 303, 300, 'aicc-helper.exe'],
      [2200, 304, 77, 'reg.exe'],
    ]
    const trace = starts(10, rows)
    // 300 is a holder that was running before the watcher: the samples know it.
    expect(Q.appChildren(trace.starts, 10, 1000, 5000, [300])).toEqual({ total: 2, names: { 'pwsh.exe': 1, 'aicc-helper.exe': 1 } })
    expect(Q.appChildren(trace.starts, 10, 1000, 5000)).toEqual({ total: 0, names: {} })
    const f = Q.dayFigures([{ ...reading('day-5m', 'busy', 5, 1000), appPids: [300] }, reading('day-30m', 'busy', 30, 1200), reading('day-2h', 'busy', 119, 1500)], { starts: starts(10, [[T0 + 40 * MIN, 400, 300, 'aicc-helper.exe'], [T0 + 41 * MIN, 401, 400, 'conhost.exe']]), mainPid: 10 })
    expect(f.processesStarted).toMatchObject({ total: 2, names: { 'aicc-helper.exe': 1, 'conhost.exe': 1 } })
  })

  it('reads the last time the watcher was heard, from its ticks and its starts', () => {
    const t = Q.parseStartTrace(['{"kind":"header","source":"Win32_ProcessStartTrace","armedAt":999}', '{"kind":"tick","t":5000}', '{"kind":"start","t":7000,"pid":1,"ppid":2,"name":"a.exe"}', '{"kind":"tick","t":6000}'].join('\n'))
    expect(t.lastSeen).toBe(7000)
    expect(Q.parseStartTrace('').lastSeen).toBeNull()
    expect(Q.parseStartTrace('{"kind":"header","armedAt":1}').lastSeen).toBeNull()
  })

  it('says not measured, with the reason, when the watcher stopped before the end of the stretch or armed after its start', () => {
    const rows: Array<[number, number, number, string]> = [[T0 + 40 * MIN, 12, 10, 'reg.exe']]
    const early = Q.dayFigures(day(), { starts: starts(10, rows, { lastSeen: T0 + 60 * MIN }), mainPid: 10 })
    expect(early.processesStarted).toBeNull()
    expect(early.startsNote).toMatch(/stopped|ended/i)
    const late = Q.dayFigures(day(), { starts: starts(10, rows, { armedAt: T0 + 45 * MIN }), mainPid: 10 })
    expect(late.processesStarted).toBeNull()
    expect(late.startsNote).toMatch(/armed after/i)
    const none = Q.dayFigures(day(), { starts: starts(10, rows, { lastSeen: null }), mainPid: 10 })
    expect(none.processesStarted).toBeNull()
    // A watcher heard to the end of the day gives the figure and no note.
    const whole = Q.dayFigures(day(), { starts: starts(10, rows), mainPid: 10 })
    expect(whole.processesStarted).toMatchObject({ total: 1 })
    expect(whole.startsNote).toBeNull()
    // No trace at all is not a note: it was not asked for.
    expect(Q.dayFigures(day(), { starts: null, mainPid: 10 }).startsNote).toBeNull()
  })

  it('says not measured, never zero, where a reading or a counter is missing', () => {
    const f = Q.dayFigures([reading('day-5m', 'busy', 5, null), reading('day-30m', 'busy', 30, 1200, { log: { start: { missing: true }, end: { missing: true } }, mainEnd: { error: 'inspector refused' } }), reading('day-2h', 'busy', 119, 1500)], { starts: null, mainPid: 1 })
    expect(f.startMb).toBeNull()
    expect(f.restMb).toBeNull()
    expect(f.logLinesPerHour).toBeNull()
    expect(f.fileCallsPerHour).toBeNull()
    expect(f.processesStarted).toBeNull()
    expect(f.mbPerHour).toBeCloseTo(300 / (89 / 60), 6)
    // One working reading is no stretch: no growth, and no rate.
    const one = Q.dayFigures([reading('day-2h', 'busy', 119, 1500)], { starts: null, mainPid: 1 })
    expect([one.mbPerHour, one.hours, one.fileCallsPerHour, one.baseMb]).toEqual([null, null, null, null])
    expect(one.endMb).toBe(1500)
    expect(Q.dayFigures([], { starts: null, mainPid: 1 }).endMb).toBeNull()
  })

  it('names the readings in which fewer CLIs ran than the tabs the day should have had, so a day that lost tabs is known', () => {
    expect(Q.dayFigures(day(), { starts: null, mainPid: 1 }).tabsLost).toEqual([])
    const d = day()
    d[1] = { ...d[1], tabsAll: false }
    d[3] = { ...d[3], tabsAll: false }
    expect(Q.dayFigures(d, { starts: null, mainPid: 1 }).tabsLost).toEqual(['day-30m', 'day-rest'])
  })

  it('keeps a heap reading that failed as a failure, never as a number', () => {
    const d = day()
    d[2] = reading('day-2h', 'busy', 119, 1500, { heap: { renderer: { error: 'the page did not answer' }, main: { usedMb: 44 } } })
    const f = Q.dayFigures(d, { starts: null, mainPid: 1 })
    expect(f.readings[2].rendererHeapMb).toBeNull()
    expect(f.readings[2].mainHeapMb).toBe(44)
    expect(f.rendererHeapMbPerHour).toBeNull()
  })
})

describe("a day that stopped before its end gives no end figure", () => {
  const MIN = 60_000
  const T0 = 1_800_000_000_000
  const r = (tag: string, minute: number, mb: number) => ({ tag, mode: 'busy', from: T0 + minute * MIN, to: T0 + (minute + 1) * MIN, privateMb: mb, heap: null, log: null, mainEnd: null })

  it('does not call the last reading it has the end of the day when the plan had more working readings', () => {
    const got = [r('day-5m', 5, 1000), r('day-30m', 30, 1200)]
    const stopped = Q.dayFigures(got, { starts: null, mainPid: 1, plannedBusy: 3 })
    expect(stopped).toMatchObject({ startMb: 1000, endMb: null, baseMb: null, mbPerHour: null, hours: null })
    // The same readings of a plan of two are a whole day.
    expect(Q.dayFigures(got, { starts: null, mainPid: 1, plannedBusy: 2 })).toMatchObject({ startMb: 1000, baseMb: 1000, endMb: 1200 })
    // No plan given: what there is.
    expect(Q.dayFigures(got, { starts: null, mainPid: 1 }).endMb).toBe(1200)
  })
})
