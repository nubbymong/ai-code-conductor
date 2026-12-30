/**
 * A browser start that is overtaken (vision-manager launchBrowser). A start
 * awaits the end of the previous browser, the removal of the old port file and,
 * on Windows, the session helper's answer, before it records its browser. A
 * quit, a Stop or the Vision setting switched off that lands during those
 * awaits finds nothing tracked to end, and the start then goes on and leaves a
 * headless browser running. A newer start that overlaps it overwrote its
 * tracking the same way.
 *
 * Here each of those lands at two points, with the awaits held open by the
 * fake OS: while the start is still before the helper (nothing may be started),
 * and, on Windows, while the helper has started the browser and its answer is
 * not read yet (that browser must be ended at once, by its own pid and
 * creation time, and no record may say it runs). A control lands nothing.
 *
 * child_process, fs and Electron are replaced and the OS is a fake process
 * table behind the injected OwnerPorts: nothing here starts a program.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import * as path from 'path'
import * as nodeOs from 'os'
import type { OwnerPorts } from '../../../src/main/vision-browser-owner'

interface Gate { promise: Promise<void>; release: () => void }

const sys = vi.hoisted(() => {
  const makeGate = (): { promise: Promise<void>; release: () => void } => {
    let release: () => void = () => {}
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
  }
  return {
    makeGate,
    platform: 'win32' as NodeJS.Platform,
    present: new Set<string>(),
    /** Running processes: pid -> creation time. */
    procs: new Map<number, string>(),
    nextPid: 5000,
    nextCreated: 134078000000000000,
    /** The user data folder: a real temp folder of this test, where the record goes. */
    userData: '',
    /** Holds every removal of the old port file until released: the start waits before the helper. */
    portFileGate: null as null | { promise: Promise<void>; release: () => void },
    /** How many of those removals are held. */
    parked: 0,
    /** Holds the helper's answer once it has started the browser. */
    helperGate: null as null | { promise: Promise<void>; release: () => void },
    /** Holds the Nth run of a program (the helper's end mode) until released. */
    runGate: null as null | { promise: Promise<void>; release: () => void },
    runGateAt: 0,
    runCount: 0,
    /** Every run of the helper's end mode fails, so an end cannot tell. */
    failRun: false,
    /** A browser holds the profile folder, and the scan by profile gets no answer. */
    folderHeld: false,
    /** Holds each wait between two looks at a held folder until released. */
    sleepGate: null as null | { promise: Promise<void>; release: () => void },
    /** How many of those waits began while held. */
    sleeping: 0,
    /** What the Vision switch reads. */
    wanted: true,
    execFiles: [] as Array<{ file: string; args: string[] }>,
    spawns: [] as Array<{ executable: string; args: string[] }>,
    runs: [] as Array<{ file: string; args: string[] }>,
    signals: [] as Array<[number, string]>,
  }
})
const log = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))

vi.mock('child_process', async () => {
  const { EventEmitter: EE } = await import('events')
  return {
    // The helper's start mode: the browser runs from here on; the answer comes
    // at once, or when a test lets it.
    execFile: (file: string, args: string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
      sys.execFiles.push({ file, args })
      const pid = sys.nextPid++
      const created = String(sys.nextCreated += 10)
      sys.procs.set(pid, created)
      const answer = () => cb(null, `{"pid":${pid},"created":"${created}"}\r\n`, '')
      if (sys.helperGate) void sys.helperGate.promise.then(answer)
      else setImmediate(answer)
      return new EE()
    },
    spawn: (executable: string, args: string[]) => {
      sys.spawns.push({ executable, args })
      const pid = sys.nextPid++
      sys.procs.set(pid, String(sys.nextCreated += 10))
      return Object.assign(new EE(), { pid, exitCode: null, signalCode: null, unref: () => {}, kill: () => { sys.procs.delete(pid); return true } })
    },
    execFileSync: () => { throw new Error('test: execFileSync must not run') },
  }
})
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  const existsSync = (p: string) => sys.present.has(p)
  return { ...actual, existsSync, default: { ...actual, existsSync } }
})
// The removal of the old port file, the last step before a start, waits when a test holds it.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const rm: typeof actual.rm = async (file, options) => {
    if (sys.portFileGate && String(file).endsWith('DevToolsActivePort')) { sys.parked++; await sys.portFileGate.promise }
    return actual.rm(file, options)
  }
  return { ...actual, rm, default: { ...actual, rm } }
})
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getAppPath: () => 'C:\\AICC\\resources\\app.asar',
    getPath: (name: string) => {
      if (name !== 'userData' || sys.userData === '') throw new Error(`test: no ${name} folder`)
      return sys.userData
    },
  },
  BrowserWindow: class {},
  nativeImage: {},
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 19333, startVisionBrowser: vi.fn(async () => {}) }))
vi.mock('../../../src/main/conductor-tools-switch', () => ({
  readConductorToolSwitches: () => ({ master: true, switches: {} }),
  skillsSwitchedOff: () => [],
  visionBrowserWanted: () => sys.wanted,
}))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: log.info, logError: log.error, logWarn: vi.fn() }))

const {
  launchBrowser, killSpawnedBrowser, stopGlobalVision, startGlobalVision, maybeAutoRelaunchBrowser, VisionManager,
  refuseVisionStartsAtQuit, _resetVisionQuitForTest, getGlobalManager, isGlobalVisionRunning,
  _setVisionOwnerPortsForTest, _setCdpForTest, _setDevtoolsEndpointForTest, _resetAutoRelaunchForTest, resetVisionRelaunchBreaker,
} = await import('../../../src/main/vision-manager')
const { startVisionAtBoot, applyVisionSwitch, _resetVisionSwitchForTest } = await import('../../../src/main/vision-switch')
const { _forgetCheckedHelperCopyForTest } = await import('../../../src/main/session-helper/install')
const realFs = await vi.importActual<typeof import('fs')>('fs')

const RESOURCES = 'C:\\AICC\\resources'
const HELPER = path.join(RESOURCES, 'helper', 'aicc-helper.exe')
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const LINUX_CHROME = '/usr/bin/google-chrome'
/** A process of another program that happens to be running: nothing may end it. */
const BYSTANDER = 9001
const BYSTANDER_CREATED = '134078999999999990'

/** The fake OS. Only the helper's end mode runs; it ends the pid only while its creation time is the one it is given. */
function answer(file: string, args: string[]): string {
  sys.runs.push({ file, args })
  expect(file, 'only the helper is run').toBe(HELPER)
  expect(args[0], 'only the end mode is run').toBe('end')
  const pid = Number(args[args.indexOf('--pid') + 1])
  const want = args[args.indexOf('--created') + 1]
  if (sys.procs.get(pid) === want) { sys.procs.delete(pid); return 'ended\r\n' }
  return 'left\r\n'
}
const fakePorts: OwnerPorts = {
  get platform() { return sys.platform },
  systemRoot: 'C:\\Windows',
  run: async (file, args) => {
    const n = ++sys.runCount
    if (sys.runGate && n === sys.runGateAt) await sys.runGate.promise
    if (sys.failRun) throw new Error('test: the end could not run')
    if (sys.folderHeld && file !== HELPER) throw new Error('test: the browsers could not be listed')
    await new Promise((res) => setTimeout(res, 1))
    return answer(file, args)
  },
  runSync: (file, args) => answer(file, args),
  signal: (pid, sig) => { sys.signals.push([pid, sig]); sys.procs.delete(Math.abs(pid)) },
  exists: () => true,
  realpath: () => null,
  sleep: async () => {
    if (sys.sleepGate) { sys.sleeping++; await sys.sleepGate.promise }
    await new Promise((r) => setTimeout(r, 0))
  },
  sleepSync: () => {},
  profileLock: () => (sys.folderHeld ? 'held' : 'free'),
  pidGone: (pid) => !sys.procs.has(pid),
}

const realPlatform = process.platform
const setPlatform = (p: NodeJS.Platform) => {
  sys.platform = p
  Object.defineProperty(process, 'platform', { value: p, configurable: true })
}
const INSTANCE_ROOTS = ['CCC_DEV_DATA_DIR', 'CCC_E2E_DATA_DIR'] as const
const savedRoots = Object.fromEntries(INSTANCE_ROOTS.map((n) => [n, process.env[n]]))

beforeAll(() => { (process as unknown as { resourcesPath: string }).resourcesPath = RESOURCES })
afterAll(() => {
  delete (process as unknown as { resourcesPath?: string }).resourcesPath
  for (const name of INSTANCE_ROOTS) {
    if (savedRoots[name] === undefined) delete process.env[name]
    else process.env[name] = savedRoots[name]
  }
})

beforeEach(async () => {
  setPlatform('win32')
  _setVisionOwnerPortsForTest(fakePorts)
  killSpawnedBrowser() // drop anything tracked by an earlier test
  _forgetCheckedHelperCopyForTest()
  _resetVisionSwitchForTest()
  _resetAutoRelaunchForTest()
  for (const name of INSTANCE_ROOTS) delete process.env[name]
  sys.userData = realFs.mkdtempSync(path.join(nodeOs.tmpdir(), 'aicc-vision-race-'))
  sys.present = new Set([HELPER, CHROME, LINUX_CHROME])
  sys.procs.clear()
  sys.procs.set(BYSTANDER, BYSTANDER_CREATED)
  sys.portFileGate = null
  sys.helperGate = null
  sys.runGate = null
  sys.runCount = 0
  sys.failRun = false
  sys.folderHeld = false
  sys.sleepGate = null
  sys.sleeping = 0
  sys.parked = 0
  sys.wanted = true
  sys.execFiles.length = 0
  sys.spawns.length = 0
  sys.runs.length = 0
  sys.signals.length = 0
  log.info.mockClear()
  // The boot's start has been made: the Vision switch last acted on "wanted".
  await startVisionAtBoot(() => null)
})

afterEach(() => {
  _setDevtoolsEndpointForTest(null)
  sys.sleepGate?.release()
  sys.portFileGate?.release()
  sys.helperGate?.release()
  sys.runGate?.release()
  sys.portFileGate = null
  sys.helperGate = null
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
  _setVisionOwnerPortsForTest(null)
  _setCdpForTest(null)
  const made = sys.userData
  sys.userData = ''
  if (made !== '' && path.basename(made).startsWith('aicc-vision-race-')) realFs.rmSync(made, { recursive: true, force: true })
})

const recordText = (): string | null => {
  try { return realFs.readFileSync(path.join(sys.userData, 'vision-started.json'), 'utf8') } catch { return null }
}
/** The browsers running now: every process but the bystander. */
const browsersRunning = (): number[] => [...sys.procs.keys()].filter((pid) => pid !== BYSTANDER)

type Outcome = { ok: true; pid: number } | { ok: false; name: string; message: string }
/** A start, with its outcome kept as it settles (a rejection is never unhandled). */
function begin(): Promise<Outcome> {
  return launchBrowser('chrome', 9222, undefined, true).then(
    (r): Outcome => ({ ok: true, pid: r.pid }),
    (e: unknown): Outcome => ({ ok: false, name: String((e as Error)?.name), message: String((e as Error)?.message) }),
  )
}
// Bounded by time, not by a number of turns: a start reads and writes real folders on the way.
async function until(cond: () => boolean): Promise<void> {
  const deadline = Date.now() + 3000
  while (!cond() && Date.now() < deadline) await new Promise((r) => setImmediate(r))
  expect(cond(), 'the awaited state came').toBe(true)
}
/** Park a start before the helper: the removal of the old port file is held. */
function holdPortFile(): Gate { const g = sys.makeGate(); sys.portFileGate = g; sys.parked = 0; return g }
/** Park a start at the helper: the browser is started, the answer is not read. */
function holdHelper(): Gate { const g = sys.makeGate(); sys.helperGate = g; return g }

/** What overtakes a start: each as the app makes it. */
const OVERTAKES: Array<[string, () => Promise<void>]> = [
  // before-quit: stopGlobalVision (not awaited) and the synchronous end, as index.ts does.
  ['an app quit', async () => { const stopping = stopGlobalVision(); killSpawnedBrowser(); await stopping }],
  // the exits that cannot wait (update install, SIGTERM): the synchronous end alone.
  ['a hard exit', async () => { killSpawnedBrowser() }],
  ['a Stop', async () => { await stopGlobalVision() }],
  // The Vision switch turned off: the acting half of the switch stops the browser.
  ['the Vision setting switched off', async () => { sys.wanted = false; await applyVisionSwitch(() => null) }],
]

describe('Windows: a start through the session helper that nothing overtakes (control)', () => {
  it('starts the browser, tracks it and records it', async () => {
    const outcome = await begin()
    expect(outcome.ok).toBe(true)
    expect(sys.execFiles).toHaveLength(1)
    expect(browsersRunning()).toHaveLength(1)
    expect(recordText()).toBe(`{"pid":${browsersRunning()[0]},"created":"${sys.procs.get(browsersRunning()[0])}"}\n`)
    killSpawnedBrowser()
    expect(browsersRunning()).toEqual([])
  })
})

describe.each(OVERTAKES)('Windows: %s lands during the awaits of a start', (_name, land) => {
  it('before the helper is asked: nothing is started, no record is made, and the start says it was cancelled', async () => {
    const gate = holdPortFile()
    const start = begin()
    await until(() => sys.parked > 0)
    await land()
    gate.release()
    const outcome = await start
    expect(sys.execFiles).toEqual([])
    expect(sys.spawns).toEqual([])
    expect(browsersRunning()).toEqual([])
    expect(recordText()).toBeNull()
    expect(sys.procs.get(BYSTANDER)).toBe(BYSTANDER_CREATED)
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
  })

  it('while the helper has started the browser and its answer is not read: that browser is ended at once, by its pid and creation time, and no record is made', async () => {
    const gate = holdHelper()
    const start = begin()
    await until(() => sys.execFiles.length === 1)
    const started = browsersRunning()
    expect(started).toHaveLength(1)
    await land()
    gate.release()
    const outcome = await start
    expect(browsersRunning()).toEqual([])
    expect(recordText()).toBeNull()
    expect(sys.procs.get(BYSTANDER)).toBe(BYSTANDER_CREATED)
    // Ended through the helper's end mode, for the pid and creation time this start made; never by its pid alone.
    expect(sys.runs.filter((r) => r.args.includes('--pid')).every((r) => r.args[r.args.indexOf('--pid') + 1] === String(started[0]))).toBe(true)
    expect(sys.signals).toEqual([])
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    // A quit after it has nothing left to end.
    sys.runs.length = 0
    killSpawnedBrowser()
    expect(sys.runs).toEqual([])
  })
})

describe('Windows: a newer start overtakes an older one', () => {
  it('before the helper: only the newer one starts a browser, and the record names it', async () => {
    const gate = holdPortFile()
    const first = begin()
    await until(() => sys.parked === 1)
    const second = begin()
    await until(() => sys.parked === 2)
    gate.release()
    const [a, b] = await Promise.all([first, second])
    expect(b.ok).toBe(true)
    expect(a).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(sys.execFiles).toHaveLength(1)
    expect(browsersRunning()).toEqual([(b as { pid: number }).pid])
    expect(recordText()).toBe(`{"pid":${(b as { pid: number }).pid},"created":"${sys.procs.get((b as { pid: number }).pid)}"}\n`)
    killSpawnedBrowser()
    expect(browsersRunning()).toEqual([])
  })

  it('while the older one waits for the helper: its browser is ended, the newer one runs, and the record names the newer one', async () => {
    const gate = holdHelper()
    const first = begin()
    await until(() => sys.execFiles.length === 1)
    const olderPid = browsersRunning()[0]
    const second = begin()
    await until(() => sys.execFiles.length === 2)
    gate.release()
    const [a, b] = await Promise.all([first, second])
    expect(b.ok).toBe(true)
    expect(a).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(browsersRunning()).toEqual([(b as { pid: number }).pid])
    expect(browsersRunning()).not.toContain(olderPid)
    expect(recordText()).toBe(`{"pid":${(b as { pid: number }).pid},"created":"${sys.procs.get((b as { pid: number }).pid)}"}\n`)
    killSpawnedBrowser()
    expect(browsersRunning()).toEqual([])
  })
})

describe('Windows: a start that waits for the previous browser to end', () => {
  // The older start's end of the previous browser is slow (a held answer); a
  // newer start runs through and starts its browser, which the record names.
  // The older one must not then go on to free the profile folder: its end of the
  // recorded browser would end the newer start's browser.
  it('is overtaken by a newer start: it does not end the browser the newer start made', async () => {
    const before = await begin()
    expect(before.ok).toBe(true)
    sys.runCount = 0
    sys.runGate = sys.makeGate()
    sys.runGateAt = 1
    const older = begin()
    await until(() => sys.runCount === 1)
    const newer = await begin()
    expect(newer.ok).toBe(true)
    sys.runGate.release()
    const outcome = await older
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    const made = (newer as { pid: number }).pid
    expect(browsersRunning()).toEqual([made])
    expect(recordText()).toBe(`{"pid":${made},"created":"${sys.procs.get(made)}"}\n`)
    killSpawnedBrowser()
    expect(browsersRunning()).toEqual([])
  })
})

describe('Windows: an end that cannot tell, for the browser of a start that was overtaken', () => {
  // The helper's end fails, so it is not known whether the browser still runs. It is then
  // tracked and recorded as any started browser is, so the quit or the next start ends it,
  // unless a browser of a NEWER start is tracked: that one is the wanted one.
  const recordOf = (pid: number): string => `{"pid":${pid},"created":"${sys.procs.get(pid)}"}\n`

  it('is tracked and recorded, and the quit ends it by its pid and creation time', async () => {
    const gate = holdHelper()
    const start = begin()
    await until(() => sys.execFiles.length === 1)
    const [started] = browsersRunning()
    const expected = recordOf(started)
    sys.failRun = true
    await stopGlobalVision()
    gate.release()
    expect(await start).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(browsersRunning(), 'its end could not tell, so it may still run').toEqual([started])
    expect(recordText()).toBe(expected)
    sys.failRun = false
    sys.runs.length = 0
    killSpawnedBrowser()
    expect(browsersRunning()).toEqual([])
    expect(recordText()).toBeNull()
    expect(sys.runs.every((r) => r.args[r.args.indexOf('--pid') + 1] === String(started))).toBe(true)
    expect(sys.procs.get(BYSTANDER)).toBe(BYSTANDER_CREATED)
  })

  it('is recorded while its end runs, so an exit in the middle of the end leaves the next start-up something to end it by', async () => {
    const gate = holdHelper()
    const start = begin()
    await until(() => sys.execFiles.length === 1)
    const [started] = browsersRunning()
    const expected = recordOf(started)
    sys.runCount = 0
    sys.runGate = sys.makeGate()
    sys.runGateAt = 1
    killSpawnedBrowser() // the quit's end: nothing is tracked yet, so it ends nothing
    gate.release()
    await until(() => sys.runCount === 1) // the overtaken start's own end is under way, held
    expect(recordText(), 'the record names the browser while its end has not answered').toBe(expected)
    sys.runGate.release()
    expect(await start).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(browsersRunning()).toEqual([])
    expect(recordText(), 'a definite answer removes it').toBeNull()
  })

  it('is neither tracked nor recorded over the browser of a newer start', async () => {
    const gate = holdHelper()
    const older = begin()
    await until(() => sys.execFiles.length === 1)
    const [olderPid] = browsersRunning()
    sys.helperGate = null // the newer start's answer comes at once
    const newer = await begin()
    expect(newer.ok).toBe(true)
    const newerPid = (newer as { pid: number }).pid
    sys.failRun = true
    gate.release()
    expect(await older).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(browsersRunning().sort()).toEqual([olderPid, newerPid].sort())
    expect(recordText(), 'the record names the newer start\'s browser').toBe(recordOf(newerPid))
    sys.failRun = false
    killSpawnedBrowser()
    expect(browsersRunning(), 'the quit ends the newer one, the tracked one').toEqual([olderPid])
    expect(recordText()).toBeNull()
  })

  it('takes the place of an older browser whose own end could not tell either', async () => {
    const first = await begin()
    expect(first.ok).toBe(true)
    const firstPid = (first as { pid: number }).pid
    sys.failRun = true
    await stopGlobalVision() // the first browser's end cannot tell: it stays tracked and recorded
    expect(recordText()).toBe(recordOf(firstPid))
    const gate = holdHelper()
    const start = begin() // cannot end the first either, then asks the helper
    await until(() => sys.execFiles.length === 2)
    const startedPid = browsersRunning().find((pid) => pid !== firstPid)!
    await stopGlobalVision() // overtakes it: its end cannot tell
    gate.release()
    expect(await start).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(recordText(), 'the newest browser that may still run is the one recorded').toBe(recordOf(startedPid))
    sys.failRun = false
    killSpawnedBrowser()
    expect(browsersRunning(), 'the quit ends the tracked one').toEqual([firstPid])
    expect(recordText()).toBeNull()
  })

  it('leaves the record of an older browser that is still tracked when the overtaken start\'s own end answers', async () => {
    // The older browser T's end could not tell, so it is tracked and recorded. The overtaken start's browser O is recorded over it
    // before O's end runs (T is not newer), and O's definite answer removes that record: T is then tracked with no record, and a quit
    // whose own end cannot tell, or an exit, leaves nothing for the next start-up to end it by. T's record has to be written again.
    const first = await begin()
    expect(first.ok).toBe(true)
    const firstPid = (first as { pid: number }).pid
    sys.failRun = true
    await stopGlobalVision() // T's end cannot tell: it stays tracked and recorded
    expect(recordText()).toBe(recordOf(firstPid))
    const gate = holdHelper()
    const start = begin() // cannot end T either, then asks the helper
    await until(() => sys.execFiles.length === 2)
    const startedPid = browsersRunning().find((pid) => pid !== firstPid)!
    await stopGlobalVision() // overtakes it; T's end cannot tell again
    gate.release()
    sys.failRun = false // the overtaken start's own end now answers
    expect(await start).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(browsersRunning(), 'the overtaken start\'s browser is ended, the older one may still run').toEqual([firstPid])
    expect(recordText(), 'the older browser is still tracked, so its record stands').toBe(recordOf(firstPid))
    killSpawnedBrowser()
    expect(browsersRunning(), 'the quit ends the tracked one').toEqual([])
    expect(recordText()).toBeNull()
    expect(startedPid).not.toBe(firstPid)
  })
})

describe.each([['win32', CHROME], ['linux', LINUX_CHROME]] as const)('%s: a start that begins after the quit began', (platform, chrome) => {
  // The boot's timers (1.5 s after the window loads, and the 8 s fallback) can fire once the quit
  // has begun and its end has run: a start then takes a number above the quit's, so nothing
  // overtakes it, and it would start a browser nothing ends.
  beforeEach(() => {
    _resetVisionQuitForTest()
    setPlatform(platform)
    sys.present = new Set([HELPER, chrome])
  })
  afterEach(() => { _resetVisionQuitForTest() })

  it('starts nothing, and says it was cancelled', async () => {
    const stopping = stopGlobalVision()
    refuseVisionStartsAtQuit()
    killSpawnedBrowser()
    await stopping
    const outcome = await begin()
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(sys.execFiles).toEqual([])
    expect(sys.spawns).toEqual([])
    expect(browsersRunning()).toEqual([])
    expect(recordText()).toBeNull()
  })

  it('starts nothing after an exit that skips the quit either (an update install, SIGTERM)', async () => {
    const { hardExitTeardown } = await import('../../../src/main/hard-exit')
    hardExitTeardown()
    expect(await begin()).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(sys.execFiles).toEqual([])
    expect(sys.spawns).toEqual([])
    expect(browsersRunning()).toEqual([])
  })

  it('is refused at once, before it takes a number or touches the port file', async () => {
    refuseVisionStartsAtQuit()
    const gate = holdPortFile()
    const outcome = await begin()
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(sys.parked, 'the old port file was not removed').toBe(0)
    gate.release()
  })

  it('a start that began before the quit is overtaken as before', async () => {
    const gate = holdPortFile()
    const start = begin()
    await until(() => sys.parked > 0)
    refuseVisionStartsAtQuit()
    killSpawnedBrowser()
    gate.release()
    expect(await start).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(browsersRunning()).toEqual([])
  })
})

describe.each([
  ['a Stop', async () => { await stopGlobalVision() }],
  ['the quit\'s end', async () => { killSpawnedBrowser() }],
] as const)('%s lands while the manager is still starting', (_name, land) => {
  // startGlobalVision assigns its manager only after manager.start, so a Stop that comes
  // meanwhile finds no manager to stop; the manager then took its place with its 30 s heartbeat
  // timer and its CDP socket, with no config, and vision read as running.
  it('stops that manager and does not keep it', async () => {
    const gate = sys.makeGate()
    let asked = 0
    _setCdpForTest(() => { asked++; return gate.promise.then(() => Promise.reject(new Error('no browser'))) })
    _setDevtoolsEndpointForTest(async () => ({ port: 9222, path: '/devtools/browser/test' }))
    const stopped = vi.spyOn(VisionManager.prototype, 'stop')
    try {
      const starting = startGlobalVision({ browser: 'chrome', debugPort: 9222, headless: true } as never, () => null)
      await until(() => asked === 1)
      await land()
      expect(stopped, 'the Stop had no manager to stop yet').not.toHaveBeenCalled()
      gate.release()
      await starting
      expect(stopped, 'the manager that was starting is stopped').toHaveBeenCalledTimes(1)
      expect(getGlobalManager()).toBeNull()
      expect(isGlobalVisionRunning()).toBe(false)
    } finally {
      gate.release()
      stopped.mockRestore()
      await stopGlobalVision()
    }
  })

  it('a start that nothing overtakes keeps its manager (control)', async () => {
    _setCdpForTest(() => Promise.reject(new Error('no browser')))
    try {
      await startGlobalVision({ browser: 'chrome', debugPort: 9222, headless: true } as never, () => null)
      expect(isGlobalVisionRunning()).toBe(true)
    } finally {
      await stopGlobalVision()
    }
  })
})

describe('a start that waits for a profile folder that is held', () => {
  // The launch looks again every 150 ms for up to 5 s. A start overtaken meanwhile must end
  // with the cancel at the next look, not go on polling and then say the folder is in use
  // (which startVisionBrowser logs as a failure of a vision that does start).
  beforeEach(() => {
    setPlatform('win32')
    sys.present = new Set([HELPER, CHROME])
    sys.folderHeld = true
    sys.sleepGate = sys.makeGate()
  })

  it('is cancelled at the next look by a Stop, and says so', async () => {
    const start = begin()
    await until(() => sys.sleeping === 1)
    await stopGlobalVision()
    sys.sleepGate!.release()
    const outcome = await start
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(sys.sleeping, 'no further wait after the Stop').toBe(1)
    expect(sys.execFiles).toEqual([])
    expect(sys.spawns).toEqual([])
  })

  it('still says the folder is in use when nothing overtakes it (control)', async () => {
    const start = begin()
    await until(() => sys.sleeping === 1)
    sys.sleepGate!.release()
    expect(await start).toMatchObject({ ok: false, name: 'VisionPortHeldError' })
  })
})

describe('the heartbeat relaunch that a Stop overtakes', () => {
  it('a relaunch started by the heartbeat is cancelled by a Stop before it starts the browser', async () => {
    _setCdpForTest(() => Promise.reject(new Error('no browser')))
    await startGlobalVision({ browser: 'chrome', debugPort: 9222, headless: true } as never, () => null)
    const gate = holdPortFile()
    expect(maybeAutoRelaunchBrowser(9222)).toBe(true)
    await until(() => sys.parked > 0)
    await stopGlobalVision()
    gate.release()
    // Let the cancelled relaunch settle.
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
    expect(sys.execFiles).toEqual([])
    expect(browsersRunning()).toEqual([])
    expect(recordText()).toBeNull()
  })
})

describe('the heartbeat relaunch that lands during a start the user made', () => {
  // Start browser re-arms auto-relaunch (vision:launch calls resetVisionRelaunchBreaker, which
  // clears the cooldown) and then starts. The heartbeat ticks every 30 s whatever is running, so
  // one can land while that start is still making ready: the relaunch must not begin, or it
  // takes a newer number and the user's own start is cancelled (and the browser it starts is
  // the relaunch's, with no word to the user).
  const startManager = async (): Promise<void> => {
    _setCdpForTest(() => Promise.reject(new Error('no browser')))
    await startGlobalVision({ browser: 'chrome', debugPort: 9222, headless: true } as never, () => null)
  }

  it('does not begin while the start is still running: the start succeeds and one browser runs', async () => {
    await startManager()
    resetVisionRelaunchBreaker()
    const gate = holdPortFile()
    const start = begin()
    await until(() => sys.parked > 0)
    expect(maybeAutoRelaunchBrowser(9222), 'the heartbeat tick that lands during the start').toBe(false)
    gate.release()
    const outcome = await start
    expect(outcome.ok).toBe(true)
    expect(sys.execFiles).toHaveLength(1)
    expect(browsersRunning()).toEqual([(outcome as { pid: number }).pid])
    expect(recordText()).toBe(`{"pid":${(outcome as { pid: number }).pid},"created":"${sys.procs.get((outcome as { pid: number }).pid)}"}\n`)
    killSpawnedBrowser()
    await stopGlobalVision()
  })

  it('begins again once the start has ended, whether it ended well or was cancelled', async () => {
    await startManager()
    resetVisionRelaunchBreaker()
    const gate = holdPortFile()
    const cancelled = begin()
    await until(() => sys.parked > 0)
    killSpawnedBrowser()
    gate.release()
    expect(await cancelled).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
    expect(maybeAutoRelaunchBrowser(9222), 'after the cancelled start, the heartbeat relaunches as before').toBe(true)
    await until(() => sys.execFiles.length === 1)
    killSpawnedBrowser()
    await stopGlobalVision()
  })
})

describe.each([['win32', CHROME], ['linux', LINUX_CHROME]] as const)('%s: a Stop whose manager stop is slow, and a start that begins after the Stop did', (platform, chrome) => {
  // A Stop awaits its manager's stop before it ends the browser it finds tracked. A Start browser
  // that begins in that time and completes first is wanted: the Stop must end only a browser made
  // by a start older than the Stop, never the newer start's.
  const holdManagerStop = (): { release: () => void; restore: () => void } => {
    const gate = sys.makeGate()
    const original = VisionManager.prototype.stop
    const spy = vi.spyOn(VisionManager.prototype, 'stop').mockImplementation(async function (this: InstanceType<typeof VisionManager>) {
      await gate.promise
      return original.call(this)
    })
    return { release: gate.release, restore: () => { gate.release(); spy.mockRestore() } }
  }
  const startManager = async (): Promise<void> => {
    _setCdpForTest(() => Promise.reject(new Error('no browser')))
    await startGlobalVision({ browser: 'chrome', debugPort: 9222, headless: true } as never, () => null)
  }
  beforeEach(() => {
    setPlatform(platform)
    sys.present = new Set([HELPER, chrome])
  })

  it('ends the browser an older start made (control)', async () => {
    const older = await begin()
    expect(older.ok).toBe(true)
    await startManager()
    await stopGlobalVision()
    expect(browsersRunning()).toEqual([])
    expect(recordText()).toBeNull()
  })

  it('leaves the browser that a start made after the Stop began, and ends it only at the quit', async () => {
    await startManager()
    const slow = holdManagerStop()
    try {
      const stopping = stopGlobalVision()
      const newer = await begin()
      expect(newer.ok).toBe(true)
      slow.release()
      await stopping
      const made = (newer as { pid: number }).pid
      expect(browsersRunning(), 'the newer start\'s browser still runs').toEqual([made])
      if (platform === 'win32') expect(recordText()).toBe(`{"pid":${made},"created":"${sys.procs.get(made)}"}\n`)
      expect(sys.procs.get(BYSTANDER)).toBe(BYSTANDER_CREATED)
      killSpawnedBrowser()
      expect(browsersRunning()).toEqual([])
      expect(recordText()).toBeNull()
    } finally {
      slow.restore()
    }
  })

  it('still ends the older start\'s browser and leaves the newer start\'s when both are there', async () => {
    const older = await begin()
    expect(older.ok).toBe(true)
    await startManager()
    const slow = holdManagerStop()
    try {
      const stopping = stopGlobalVision()
      const newer = await begin() // ends the older browser itself, as a relaunch does
      expect(newer.ok).toBe(true)
      slow.release()
      await stopping
      expect(browsersRunning()).toEqual([(newer as { pid: number }).pid])
    } finally {
      slow.restore()
    }
    killSpawnedBrowser()
    expect(browsersRunning()).toEqual([])
  })
})

describe.each([['linux', LINUX_CHROME], ['darwin', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']] as const)('%s: the plain spawn', (platform, chrome) => {
  beforeEach(() => {
    setPlatform(platform)
    sys.present = new Set([HELPER, chrome])
  })

  it('a start that nothing overtakes spawns the browser (control)', async () => {
    const outcome = await begin()
    expect(outcome.ok).toBe(true)
    expect(sys.spawns).toHaveLength(1)
    killSpawnedBrowser()
  })

  it.each(OVERTAKES)('%s lands during its awaits: nothing is spawned', async (_name, land) => {
    const gate = holdPortFile()
    const start = begin()
    await until(() => sys.parked > 0)
    await land()
    gate.release()
    const outcome = await start
    expect(sys.spawns).toEqual([])
    expect(browsersRunning()).toEqual([])
    expect(outcome).toMatchObject({ ok: false, name: 'VisionStartCancelledError' })
  })
})

describe('a look at the browser that is still waiting at the Stop', () => {
  it('starts no browser when it ends after the Stop', async () => {
    const http = await import('node:http')
    let looks = 0
    const frozen = http.createServer(() => { looks++ }) // takes the request and never answers
    await new Promise<void>((r) => frozen.listen(0, '127.0.0.1', r))
    const port = (frozen.address() as { port: number }).port
    let letClose: () => void = () => {}
    const closing = new Promise<void>((r) => { letClose = r })
    _setCdpForTest(async () => ({ on: () => {}, close: () => closing }))
    _setDevtoolsEndpointForTest(async () => ({ port, path: '/devtools/browser/test' }))
    expect((await begin()).ok).toBe(true)
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      await startGlobalVision({ browser: 'chrome', debugPort: 9222, headless: true } as never, () => null)
      vi.advanceTimersByTime(30_000)
      for (let i = 0; i < 300 && looks === 0; i++) await new Promise((r) => setTimeout(r, 10))
      expect(looks).toBe(1)
      const before = sys.execFiles.length
      const stopping = stopGlobalVision()
      frozen.closeAllConnections() // the look ends here, while the Stop waits for the browser's own connection
      await new Promise((r) => setTimeout(r, 200))
      const startedAfterStop = sys.execFiles.length - before
      letClose()
      await stopping
      await new Promise((r) => setTimeout(r, 50))
      expect({ startedAfterStop, running: browsersRunning().length, vision: isGlobalVisionRunning() }).toEqual({ startedAfterStop: 0, running: 0, vision: false })
    } finally {
      vi.useRealTimers(); letClose(); frozen.closeAllConnections(); frozen.close(); killSpawnedBrowser()
    }
  })
})
