/**
 * 2.1.3-beta.42 (lane MACU42, PR 2, #787): Vision's browser starts when a vision
 * tool is first used, not at launch, and ends after 15 minutes with no vision
 * call. Before, the boot started it 1.5 s after the window loaded whenever the
 * Vision switch wanted it (about a dozen processes and some hundreds of
 * megabytes for a person who never used it, and on a Mac a second Google Chrome
 * the user did not start).
 *
 * What this holds, with the browser itself replaced by a fake that counts what
 * main asks of it (the real start is vision-start-race.test.ts, the real manager
 * is vision-manager-on-demand.test.ts):
 *
 *  - the boot starts no browser, whatever the switch says; a settings save that
 *    turns Vision on starts none either;
 *  - the first vision call starts one and is answered; a second call finds it;
 *  - two calls at once start one;
 *  - a call that comes while the browser is ending gets a fresh one, after the end;
 *  - the idle end: 15 minutes with no call and none running (the PC's sleep is
 *    not counted), a call that is still running keeps it, and a page the end
 *    took is said to be gone, once, to the session that had it;
 *  - a page held by a session the app shows working (the session list's own
 *    working, local or remote alike) keeps it: the end comes 15 minutes after
 *    the later of the last call and the last moment such a session was at
 *    work, and the end of the last session holding a page arms it;
 *  - the relaunch breaker is re-armed by the idle end and by each start, so the
 *    end is never read as a crash;
 *  - Stop browser, the Vision switch and the quit during a start: the call that
 *    waits for it says so, and nothing is left running;
 *  - a start that fails, or that does not answer, says what went wrong.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const f = vi.hoisted(() => ({
  read: { outcome: 'absent', value: null } as { outcome: string; value: unknown },
  /** A manager exists (startGlobalVision ran and no stop has come since). */
  running: false,
  /** The browser answers. */
  connected: false,
  /** What the next attempt to connect finds. */
  canConnect: true,
  launches: 0,
  starts: 0,
  stops: 0,
  resets: 0,
  remembered: 0,
  /** The sessions that hold a page now. */
  sessions: new Set<string>(),
  order: [] as string[],
  launchGate: null as null | { promise: Promise<void>; release: () => void },
  stopGate: null as null | { promise: Promise<void>; release: () => void },
  launchError: null as null | Error,
  problem: null as string | null,
  lost: new Set<string>(),
  /** What the switch asked to be told when a session's vision state is torn down (teardownVisionSession). */
  teardown: null as null | ((sessionId: string, heldPage: boolean) => void),
}))

const gate = () => {
  let release: () => void = () => {}
  const promise = new Promise<void>((resolve) => { release = resolve })
  return { promise, release }
}

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  BrowserWindow: class {},
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => '/app' },
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => null),
  readConfigChecked: vi.fn((name: string) => (name === 'settings' ? f.read : { value: null, outcome: 'absent' })),
  writeConfig: vi.fn(() => true),
  saveConfig: vi.fn(),
}))

vi.mock('../../../src/main/vision-manager', async () => {
  const { VisionStartCancelledError: Cancelled } = await import('../../../src/main/vision-browser-owner')
  const manager = {
    isConnected: () => f.connected,
    connectNow: async () => { if (f.canConnect) f.connected = true; return f.connected },
    sessionIds: () => [...f.sessions],
  }
  return {
    // A start a stop came to while it made ready is overtaken, as the real one is (vision-manager startGeneration).
    launchBrowser: vi.fn(async () => {
      const stopsThen = f.stops
      f.launches++
      f.order.push('launch')
      if (f.launchGate) await f.launchGate.promise
      if (f.stops !== stopsThen) throw new Cancelled()
      if (f.launchError) throw f.launchError
      return { pid: 1, command: 'chrome' }
    }),
    startGlobalVision: vi.fn(async () => { f.starts++; f.order.push('start'); f.running = true; f.connected = false }),
    stopGlobalVision: vi.fn(async () => {
      f.stops++
      f.order.push('stop')
      if (f.stopGate) await f.stopGate.promise
      f.running = false
      f.connected = false
      f.sessions.clear()
    }),
    getGlobalManager: vi.fn(() => (f.running ? manager : null)),
    isGlobalVisionRunning: vi.fn(() => f.running),
    getGlobalVisionStatus: vi.fn(() => ({ running: f.running, connected: f.connected, browser: 'chrome', mcpPort: 19333 })),
    getGlobalVisionConfig: vi.fn(),
    cleanupLegacyVisionMarkers: vi.fn(),
    tryReconnectGlobalVision: vi.fn(),
    resetVisionRelaunchBreaker: vi.fn(() => { f.resets++ }),
    visionBrowserLaunchProblem: vi.fn(() => f.problem),
    rememberPagesLostToIdleEnd: vi.fn(() => { f.remembered++; for (const s of f.sessions) f.lost.add(s) }),
    pageLostWords: vi.fn((sid: string | null, command: string) => {
      if (!sid || !f.lost.has(sid)) return null
      if (command === 'navigate') { f.lost.delete(sid); return null }
      return ['status', 'tabs', 'setViewport'].includes(command) ? null : 'PAGE-GONE'
    }),
    onVisionSessionTeardown: vi.fn((listener: (sessionId: string, heldPage: boolean) => void) => { f.teardown = listener }),
  }
})

vi.mock('../../../src/main/update-watcher', () => ({
  isPackagedApp: () => false,
  getProjectRootPath: vi.fn(() => ''),
  hasSourcePath: vi.fn(() => false),
}))

const log = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: log.info, logError: log.error, logWarn: vi.fn(),
}))

const sw = await import('../../../src/main/vision-switch')
const { VisionStartCancelledError, VisionPortHeldError } = await import('../../../src/main/vision-browser-owner')
const vm = await import('../../../src/main/vision-manager')

const MIN = 60_000
const win = () => null
const saved = (settings: Record<string, unknown> | null, outcome = 'ok') => { f.read = { outcome, value: settings } }
const answered = (r: { ok: boolean }) => r.ok
let nextSession = 0
const sid = () => `s${++nextSession}`

/** One vision call, as a tool handler makes it: begin, wait for the browser, run, end. */
async function call(session: string | null, command = 'navigate', run: () => Promise<void> = async () => {}) {
  const c = sw.beginVisionCall(session, win)
  try {
    const ready = await c.ready(command)
    if (ready.ok) await run()
    return ready
  } finally {
    c.end()
  }
}
/** Lets every queued step and timer of the start run. */
async function settle(ms = 0) { await vi.advanceTimersByTimeAsync(ms) }

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  Object.assign(f, { read: { outcome: 'absent', value: null }, running: false, connected: false, canConnect: true, launches: 0, starts: 0, stops: 0, resets: 0, remembered: 0, launchGate: null, stopGate: null, launchError: null, problem: null })
  f.sessions.clear()
  f.lost.clear()
  f.order.length = 0
  log.info.mockClear()
  log.error.mockClear()
  sw._resetVisionSwitchForTest()
})

afterEach(() => {
  f.launchGate?.release()
  f.stopGate?.release()
  vi.useRealTimers()
})

describe('the boot starts no browser', () => {
  it('Vision on: no launch, nothing started, the browser reads Idle', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    expect([f.launches, f.starts]).toEqual([0, 0])
    expect(sw.visionBrowserState()).toBe('idle')
  })

  it('a settings save that turns Vision on starts none either', async () => {
    saved({ conductorTools: { vision: false } })
    await sw.startVisionAtBoot(win)
    expect(sw.visionBrowserState()).toBe('off')
    saved({ conductorTools: { vision: true } })
    await sw.applyVisionSwitch(win)
    expect([f.launches, f.starts]).toEqual([0, 0])
    expect(sw.visionBrowserState()).toBe('idle')
  })

  it('the 15 minutes pass with no call: nothing is ended, nothing was started', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    await settle(30 * MIN)
    expect([f.launches, f.starts, f.stops]).toEqual([0, 0, 0])
  })
})

describe('the first vision call starts the browser and is answered', () => {
  it('one launch, then Vision started, then the call is answered once the browser answers', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    const ran = vi.fn(async () => {})
    f.canConnect = false
    const result = call(sid(), 'navigate', ran)
    await settle(1000)
    expect(sw.visionBrowserState()).toBe('starting')
    expect(ran).not.toHaveBeenCalled()
    f.canConnect = true
    await settle(300)
    expect(await result).toEqual({ ok: true })
    expect(ran).toHaveBeenCalledOnce()
    expect(f.order).toEqual(['launch', 'start'])
    expect(sw.visionBrowserState()).toBe('running')
  })

  it('the first call of a person who never pressed anything works the same before the boot read', async () => {
    saved({})
    const result = call(sid())
    await settle(300)
    expect(await result).toEqual({ ok: true })
    expect([f.launches, f.starts]).toEqual([1, 1])
    // The save that follows sees what the call acted on: Vision turned off ends it.
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    expect(f.stops).toBe(1)
  })

  it('a second call, and a call from another session, find it: no second start', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    const first = call(sid())
    await settle(300)
    await first
    expect(await call(sid())).toEqual({ ok: true })
    expect(await call(sid(), 'text')).toEqual({ ok: true })
    expect([f.launches, f.starts]).toEqual([1, 1])
  })

  it('re-arms the relaunch breaker for the start, so an earlier crash loop does not hold it back', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    const r = call(sid())
    await settle(300)
    await r
    expect(f.resets).toBeGreaterThanOrEqual(1)
  })

  it('every vision tool counts as a first call: status too', async () => {
    saved({})
    const r = call(sid(), 'status')
    await settle(300)
    expect(await r).toEqual({ ok: true })
    expect(f.launches).toBe(1)
  })
})

describe('two calls at once start one', () => {
  it('both are answered, with one launch and one start', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchGate = gate()
    const a = call(sid())
    const b = call(sid(), 'text')
    await settle(0)
    f.launchGate.release()
    await settle(300)
    expect(await a).toEqual({ ok: true })
    expect(await b).toEqual({ ok: true })
    expect([f.launches, f.starts]).toEqual([1, 1])
  })

  it('a call that comes while the start is waiting for the browser joins it', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.canConnect = false
    const a = call(sid())
    await settle(1000)
    const b = call(sid(), 'text')
    f.canConnect = true
    await settle(500)
    expect(await a).toEqual({ ok: true })
    expect(await b).toEqual({ ok: true })
    expect([f.launches, f.starts]).toEqual([1, 1])
  })
})

describe('the idle end', () => {
  const started = async (session = sid()) => {
    saved({})
    await sw.startVisionAtBoot(win)
    const r = call(session)
    await settle(300)
    await r
    return session
  }

  it('15 minutes after the last call: the browser is ended once, and reads Idle', async () => {
    await started()
    await settle(14 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
    expect(sw.visionBrowserState()).toBe('idle')
  })

  it('a call within the 15 minutes puts the end back to 15 minutes after it', async () => {
    await started()
    await settle(10 * MIN)
    await call(sid(), 'text')
    await settle(10 * MIN)
    expect(f.stops).toBe(0)
    await settle(6 * MIN)
    expect(f.stops).toBe(1)
  })

  it('calls every 10 minutes keep it for hours: a page kept across calls is still there', async () => {
    const s = await started()
    f.sessions.add(s)
    for (let i = 0; i < 12; i++) {
      await settle(10 * MIN)
      expect(await call(s, 'text')).toEqual({ ok: true })
    }
    expect([f.launches, f.stops]).toEqual([1, 0])
    expect(f.sessions.has(s)).toBe(true)
  })

  it('a call that is still running at 15 minutes keeps it, and the end comes 15 minutes after that call ends', async () => {
    await started()
    const c = sw.beginVisionCall(sid(), win)
    expect((await c.ready('wait')).ok).toBe(true)
    await settle(40 * MIN)
    expect(f.stops).toBe(0)
    c.end()
    await settle(14 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
  })

  it('the second session is busy, the first idle: the browser stays, and the first keeps its page', async () => {
    const idle = await started()
    f.sessions.add(idle)
    const busy = sid()
    for (let i = 0; i < 6; i++) {
      await settle(10 * MIN)
      await call(busy, 'text')
    }
    expect(f.stops).toBe(0)
    expect(f.sessions.has(idle)).toBe(true)
  })

  it('the PC\'s sleep is not idle time: the 15 minutes start again at the wake', async () => {
    await started()
    await settle(9 * MIN)
    // The PC sleeps: the clocks run on (as they do on Windows) and the app is told at the wake.
    vi.setSystemTime(Date.now() + 8 * 60 * MIN)
    sw.noteVisionResume()
    await settle(14 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
  })

  it('a timer that fires long after its time is a wake, even when no resume came first: the 15 minutes start again', async () => {
    await started()
    await settle(9 * MIN)
    // The PC sleeps 8 hours and the timer's clock runs on through it, so at the wake the timer is overdue, and it runs
    // before the system's resume event (or no resume event comes at all). noteVisionResume is not called.
    vi.setSystemTime(Date.now() + 8 * 60 * MIN)
    await settle(7 * MIN)
    expect(f.stops).toBe(0)
    await settle(13 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
  })

  it('a timer that fires on time, or a few seconds late, is no wake: the end comes at 15 minutes', async () => {
    await started()
    await settle(14 * MIN)
    vi.setSystemTime(Date.now() + 30_000)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
  })

  it('the end is not a crash: the breaker is re-armed by it, and no launch follows it', async () => {
    await started()
    const before = f.resets
    await settle(16 * MIN)
    expect(f.stops).toBe(1)
    expect(f.resets).toBeGreaterThan(before)
    await settle(60 * MIN)
    expect(f.launches).toBe(1)
    expect(f.order).toEqual(['launch', 'start', 'stop'])
  })

  it('the pages it took are remembered before the stop, and the next page call of that session is told, until it opens a page again', async () => {
    const s = await started()
    f.sessions.add(s)
    await settle(16 * MIN)
    expect(f.remembered).toBe(1)
    expect(f.order.indexOf('stop')).toBeGreaterThan(-1)
    const again = call(s, 'text')
    await settle(300)
    expect(await again).toEqual({ ok: false, error: 'PAGE-GONE' })
    // The browser was started again for it, and the next calls go on.
    expect(f.launches).toBe(2)
    expect(await call(s, 'navigate')).toEqual({ ok: true })
  })

  it('the end of a session that held no page is not a loss to tell', async () => {
    await started()
    await settle(16 * MIN)
    const r = call(sid(), 'text')
    await settle(300)
    expect(await r).toEqual({ ok: true })
  })
})

describe('a page held by a session at work keeps the browser (the session list\'s working, local or remote)', () => {
  // The main session's ruling of 21 Dec 2026 on the plan's second condition: a page an agent opened holds the browser
  // while the session that opened it is at work, as the session list shows it (the window says which sessions it draws
  // working: noteVisionSessionsAtWork). The end comes 15 minutes after the later of the last vision call and the last
  // moment a session holding a page was at work.
  const holding = async (session = sid()) => {
    saved({})
    await sw.startVisionAtBoot(win)
    const r = call(session, 'navigate')
    await settle(300)
    await r
    f.sessions.add(session)
    return session
  }

  it('a page held by a working session keeps the browser past the 15 minutes', async () => {
    const s = await holding()
    sw.noteVisionSessionsAtWork([s])
    await settle(40 * MIN)
    expect(f.stops).toBe(0)
    expect(f.sessions.has(s)).toBe(true)
  })

  it('the same session going idle lets it end 15 minutes later', async () => {
    const s = await holding()
    sw.noteVisionSessionsAtWork([s])
    await settle(40 * MIN)
    sw.noteVisionSessionsAtWork([])
    await settle(14 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
    expect(f.remembered).toBe(1)
  })

  it.each([
    ['a session on this computer', 'tab-on-this-computer'],
    // Its vision calls come through the tool stream into the same server, pinned by its tab's id, and the window draws
    // its card working by the same id: nothing in main tells the two apart.
    ['a session on another machine', 'tab-on-another-machine'],
  ])('%s: its working counts the same, and its end comes the same 15 minutes after it stops', async (_where, tab) => {
    const s = await holding(tab)
    sw.noteVisionSessionsAtWork(['someone-else', s])
    await settle(30 * MIN)
    expect(f.stops).toBe(0)
    sw.noteVisionSessionsAtWork(['someone-else'])
    await settle(14 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
  })

  it('a session at work that holds no page does not keep it', async () => {
    await holding()
    sw.noteVisionSessionsAtWork(['works-but-holds-no-page'])
    await settle(16 * MIN)
    expect(f.stops).toBe(1)
  })

  it('a holder that stops working before the 15 minutes are up puts the end at 15 minutes after it stopped', async () => {
    const s = await holding()
    sw.noteVisionSessionsAtWork([s])
    await settle(5 * MIN)
    sw.noteVisionSessionsAtWork([])
    await settle(14 * MIN)
    expect(f.stops).toBe(0)
    await settle(2 * MIN)
    expect(f.stops).toBe(1)
  })

  it('the end of the last session holding a page arms the end, 15 minutes after it (teardownVisionSession)', async () => {
    // Between two re-arms: the working holder was re-armed at 15 minutes (due again at 30), and its session ends at 25.
    // Without the teardown's note the idle timer due at 30 finds no page holder left and ends the browser then; with it
    // the end stands at 25 + 15 = 40 minutes, so a version of noteVisionSessionEnded that does nothing is red here.
    const s = await holding()
    sw.noteVisionSessionsAtWork([s])
    await settle(25 * MIN)
    expect(f.stops).toBe(0)
    // The session ends: its page is torn down before the window has drawn it ended.
    f.sessions.delete(s)
    expect(f.teardown, 'the switch listens for a session\'s teardown').toBeTypeOf('function')
    f.teardown!(s, true)
    await settle(14 * MIN)
    expect(f.stops, 'no end at 39 minutes: the 15 minutes count from the teardown at 25').toBe(0)
    await settle(2 * MIN)
    expect(f.stops, 'the end by 41 minutes').toBe(1)
  })

  it('a teardown that held a page moves the end by itself, with the window\'s list never sent', async () => {
    // Apart from the window's list: nothing was ever at work, the browser stands due at 15 minutes, and a holder's
    // teardown at 10 puts the end at 25.
    const s = await holding()
    await settle(10 * MIN)
    f.sessions.delete(s)
    f.teardown!(s, true)
    await settle(14 * MIN)
    expect(f.stops, 'no end at 24 minutes').toBe(0)
    await settle(2 * MIN)
    expect(f.stops, 'the end by 26 minutes').toBe(1)
  })

  it('the end of a session that held no page moves nothing', async () => {
    await holding()
    await settle(10 * MIN)
    f.teardown!('held-nothing', false)
    await settle(6 * MIN)
    expect(f.stops).toBe(1)
  })

  it('a browser the person started stays, whatever the window says', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    sw.noteVisionStartedByUser()
    f.running = true
    f.connected = true
    sw.noteVisionSessionsAtWork([])
    await settle(60 * MIN)
    expect(f.stops).toBe(0)
  })
})

describe('a call while the browser is ending', () => {
  it('is answered by a fresh browser, started after the end', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    const first = call(sid())
    await settle(300)
    await first
    f.stopGate = gate()
    await settle(16 * MIN)
    expect(f.order).toEqual(['launch', 'start', 'stop'])
    expect(sw.visionBrowserState()).not.toBe('running')
    const late = call(sid(), 'navigate')
    await settle(100)
    // It waits for the end: nothing was launched while the old browser was still going.
    expect(f.launches).toBe(1)
    f.stopGate.release()
    await settle(500)
    expect(await late).toEqual({ ok: true })
    expect(f.order).toEqual(['launch', 'start', 'stop', 'launch', 'start'])
  })

  it('a call that came just before the timer is not cut off: the end finds it running and leaves', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    const first = call(sid())
    await settle(300)
    await first
    await settle(14 * MIN + 59_000)
    const c = sw.beginVisionCall(sid(), win)
    expect((await c.ready('navigate')).ok).toBe(true)
    await settle(5_000)
    expect(f.stops).toBe(0)
    c.end()
  })
})

describe('Stop browser, the switch and the quit during a start', () => {
  it('Stop browser pressed while the browser is making ready: the call says it was stopped, and nothing runs', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchGate = gate()
    const r = call(sid())
    await settle(0)
    sw.noteVisionStoppedByUser()
    await vm.stopGlobalVision()
    f.launchGate.release()
    await settle(500)
    const answer = await r
    expect(answered(answer)).toBe(false)
    expect((answer as { error: string }).error).toMatch(/Stop browser|stopped/i)
    expect(sw.visionBrowserState()).toBe('stopped')
  })

  it('after Stop browser a vision call starts nothing: it says to press Start browser, as it did', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    sw.noteVisionStoppedByUser()
    const r = await call(sid())
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/Start browser in the MCP server row's menu in Services/)
    expect(f.launches).toBe(0)
  })

  it('Start browser pressed clears the stop: the next call is answered, and the idle end leaves it: it is the person\'s', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    sw.noteVisionStoppedByUser()
    sw.noteVisionStartedByUser()
    f.running = true
    f.connected = true
    expect(await call(sid())).toEqual({ ok: true })
    expect(f.launches).toBe(0)
    await settle(60 * MIN)
    expect(f.stops).toBe(0)
    // Services draws it Running, with its own hover line: it stays until Stop browser.
    expect(sw.visionBrowserState()).toBe('held')
    // Stop browser, as ever, ends it.
    sw.noteVisionStoppedByUser()
    expect(sw.visionBrowserState()).toBe('stopped')
  })

  it('the Vision switch turned off while it makes ready: the call says Vision is off, and the browser is ended', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.canConnect = false
    f.launchGate = gate()
    const r = call(sid())
    await settle(0)
    saved({ conductorTools: { vision: false } })
    const applied = sw.applyVisionSwitch(win)
    f.launchGate.release()
    await settle(500)
    await applied
    const answer = await r
    expect(answered(answer)).toBe(false)
    expect((answer as { error: string }).error).toMatch(/^Vision is off\./)
    expect(f.running).toBe(false)
    expect(f.stops).toBe(1)
    expect(sw.visionBrowserState()).toBe('off')
  })

  it('a quit that overtakes the start: the call says the start was cancelled, and no manager is left', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchError = new VisionStartCancelledError()
    const r = call(sid())
    // It waits a short while for a Start browser that may have overtaken it, then says it was cancelled.
    await settle(11_000)
    const answer = await r
    expect(answered(answer)).toBe(false)
    expect((answer as { error: string }).error).toMatch(/cancelled/)
    expect(f.starts).toBe(0)
    expect(f.running).toBe(false)
  })

  it('a Start browser that overtakes the call\'s start does not fail the call: the browser it made answers it', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchError = new VisionStartCancelledError()
    const r = call(sid())
    await settle(0)
    // The user's own start comes up meanwhile.
    sw.noteVisionStartedByUser()
    f.running = true
    f.connected = true
    await settle(1000)
    expect(await r).toEqual({ ok: true })
  })
})

describe('a start that fails says what went wrong', () => {
  it('a launch that throws: the reason is the answer, and the browser reads Idle again', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchError = new Error('spawn Google Chrome ENOENT')
    f.canConnect = false
    const r = call(sid())
    await settle(300)
    const answer = await r
    expect(answered(answer)).toBe(false)
    expect((answer as { error: string }).error).toContain('could not be started')
    expect((answer as { error: string }).error).toContain('spawn Google Chrome ENOENT')
    // Nothing is left to retry in the background: the next call starts afresh.
    expect([f.stops, f.running]).toEqual([1, false])
    expect(sw.visionBrowserState()).toBe('idle')
  })

  it('the profile folder in use: the answer names it', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchError = new VisionPortHeldError('/tmp/chrome-debug-9322')
    const r = call(sid())
    await settle(300)
    const answer = await r
    expect((answer as { error: string }).error).toContain('/tmp/chrome-debug-9322')
  })

  it('a browser that starts and never answers: the call waits the 30 seconds and says so', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.canConnect = false
    const r = call(sid())
    await settle(29_000)
    let settled = false
    void r.then(() => { settled = true })
    await settle(0)
    expect(settled).toBe(false)
    await settle(2_000)
    const answer = await r
    expect(answered(answer)).toBe(false)
    expect((answer as { error: string }).error).toMatch(/did not answer within 30 s/)
    // The browser that did not answer is ended, so the next call starts a clean one.
    expect([f.stops, sw.visionBrowserState()]).toEqual([1, 'idle'])
  })

  it('a program that could not be run says why before the 30 seconds are up', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.canConnect = false
    f.problem = 'spawn Google Chrome ENOENT'
    const r = call(sid())
    await settle(1_000)
    const answer = await r
    expect(answered(answer)).toBe(false)
    expect((answer as { error: string }).error).toContain('spawn Google Chrome ENOENT')
    expect(f.stops).toBe(1)
  })

  it('the next call tries again: one failed start does not shut the door', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    f.launchError = new Error('boom')
    f.canConnect = false
    const a = call(sid())
    await settle(300)
    expect((await a).ok).toBe(false)
    f.launchError = null
    f.canConnect = true
    f.running = false
    const b = call(sid())
    await settle(300)
    expect(await b).toEqual({ ok: true })
  })
})

describe('Vision off: a call starts nothing and says which switch is off', () => {
  it.each([
    ['Vision', { conductorTools: { vision: false } }, /^Vision is off\./],
    ['Agent tools', { conductorToolsEnabled: false }, /^Agent tools are off\./],
  ])('%s off', async (_name, settings, words) => {
    saved(settings)
    await sw.startVisionAtBoot(win)
    const r = await call(sid())
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(words)
    expect([f.launches, f.starts]).toEqual([0, 0])
  })

  it('settings that cannot be read read as the master off', async () => {
    saved(null, 'failed')
    const r = await call(sid())
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/^Agent tools are off\./)
    expect(f.launches).toBe(0)
  })
})

describe('the state Services reads', () => {
  it('Idle, Starting, Running, and Idle again; Stopped after Stop browser; Off with the switch', async () => {
    saved({})
    await sw.startVisionAtBoot(win)
    const seen: string[] = [sw.visionBrowserState()]
    const changed = vi.fn(() => { seen.push(sw.visionBrowserState()) })
    sw.onVisionBrowserChange(changed)
    const r = call(sid())
    await settle(300)
    await r
    await settle(16 * MIN)
    expect(seen.filter((s, i) => i === 0 || s !== seen[i - 1])).toEqual(['idle', 'starting', 'running', 'idle'])
    sw.noteVisionStoppedByUser()
    expect(sw.visionBrowserState()).toBe('stopped')
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    expect(sw.visionBrowserState()).toBe('off')
  })
})
