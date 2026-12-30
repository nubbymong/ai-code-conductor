/**
 * 2.1.3-beta.42 (lane MACU42, PR 2, #787): what the real VisionManager and the
 * browser start give the on-demand start (vision-switch.ts; its own half is
 * vision-on-demand.test.ts):
 *
 *  - connectNow: one attempt to reach the browser, which the first call repeats
 *    while the browser comes up. Two at once make one connection (the heartbeat
 *    reconnects through the same one), and one that finds nothing says false;
 *  - the sessions that hold a page are listed, and the idle end remembers them
 *    just before it ends the browser: the next page command of such a session
 *    is told its page is gone, until it opens one again (a navigate clears it,
 *    a session's end clears it), and a browser-wide command is never held back by it;
 *  - the idle end is not a crash: with the manager stopped there is no config,
 *    so the heartbeat's relaunch (maybeAutoRelaunchBrowser) neither starts a
 *    browser nor counts an attempt;
 *  - a program that could not be run (the browser is not installed) is kept
 *    as the reason the start gives, until the next start begins.
 *
 * chrome-remote-interface and the operating system are replaced: nothing here
 * starts a program or opens a port.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const sys = vi.hoisted(() => ({ spawns: [] as Array<{ executable: string; args: string[] }>, children: [] as Array<{ emit: (ev: string, ...a: unknown[]) => boolean }>, present: new Set<string>() }))

vi.mock('child_process', async () => {
  const { EventEmitter: EE } = await import('events')
  return {
    spawn: (executable: string, args: string[]) => {
      sys.spawns.push({ executable, args })
      const child = Object.assign(new EE(), { pid: 4000 + sys.spawns.length, exitCode: null, signalCode: null, unref: () => {}, kill: () => true })
      sys.children.push(child)
      return child
    },
    execFile: () => { throw new Error('test: execFile must not run') },
    execFileSync: () => { throw new Error('test: execFileSync must not run') },
  }
})
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  const existsSync = (p: string) => sys.present.has(p)
  return { ...actual, existsSync, default: { ...actual, existsSync } }
})
vi.mock('net', () => ({
  Socket: class {
    private handlers: Record<string, (arg?: unknown) => void> = {}
    setTimeout() { /* noop */ }
    once(ev: string, cb: (arg?: unknown) => void) { this.handlers[ev] = cb; return this }
    connect() { queueMicrotask(() => this.handlers['error']?.(new Error('ECONNREFUSED'))) }
    destroy() { /* noop */ }
  },
}))
vi.mock('electron', () => ({
  app: { isPackaged: true, getAppPath: () => '/app', getPath: () => { throw new Error('test: no folder') } },
  BrowserWindow: class {},
  nativeImage: {},
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 19333 }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }))

const mgr = await import('../../../src/main/vision-manager')
const { VisionManager } = mgr

const realPlatform = process.platform
const fakePorts = {
  platform: 'linux' as NodeJS.Platform,
  systemRoot: undefined,
  run: async () => '',
  runSync: () => '',
  signal: () => {},
  exists: () => true,
  realpath: () => null,
  sleep: async () => { await new Promise((r) => setTimeout(r, 0)) },
  sleepSync: () => {},
  profileLock: () => 'free' as const,
  pidGone: () => true,
}

/** A fake chrome-remote-interface: a root client, a target client, and a browser that can be down. */
function makeCdp() {
  const state = { listening: true, calls: 0, gate: null as null | Promise<void>, nextTarget: 1, targets: [] as Array<{ id: string; type: string; url: string }> }
  const client = (targetId?: string) => ({
    on: () => {}, removeListener: () => {},
    Network: { enable: async () => {}, setBlockedURLs: async () => {} },
    Page: { getFrameTree: async () => ({ frameTree: { frame: { url: 'about:blank' } } }), enable: async () => {}, navigate: async ({ url }: { url: string }) => { const t = state.targets.find((x) => x.id === targetId); if (t) t.url = url }, frameNavigated: () => () => {}, loadEventFired: () => () => {}, javascriptDialogOpening: () => () => {}, captureScreenshot: async () => ({ data: '' }), reload: async () => {} },
    Runtime: { enable: async () => {}, evaluate: async () => ({ result: { value: 'x' } }) },
    Emulation: { setDeviceMetricsOverride: async () => {} },
    Input: { dispatchMouseEvent: async () => {}, dispatchKeyEvent: async () => {} },
    Target: {
      createBrowserContext: async () => ({ browserContextId: 'ctx' }),
      createTarget: async ({ url }: { url?: string }) => { const id = `t${state.nextTarget++}`; state.targets.push({ id, type: 'page', url: url ?? 'about:blank' }); return { targetId: id } },
      closeTarget: async ({ targetId: id }: { targetId: string }) => { state.targets = state.targets.filter((t) => t.id !== id) },
      disposeBrowserContext: async () => {},
    },
    close: async () => {},
  })
  const cdp: any = async (o?: { target?: string | { id: string } }) => {
    state.calls++
    if (state.gate) await state.gate
    if (!state.listening) throw new Error('connect ECONNREFUSED')
    return client(o?.target && !String(o.target).startsWith('/') ? (typeof o.target === 'string' ? o.target : o.target.id) : undefined)
  }
  cdp.List = async () => state.targets.map((t) => ({ ...t }))
  return { cdp, state }
}

const CONFIG = { enabled: true, browser: 'chrome' as const, debugPort: 9322, headless: true }

beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  sys.spawns.length = 0
  sys.children.length = 0
  sys.present = new Set(['/usr/bin/google-chrome'])
  mgr._setVisionOwnerPortsForTest(fakePorts)
  mgr._resetAutoRelaunchForTest()
  // Where the browser says it is (its profile folder's port file).
  mgr._setDevtoolsEndpointForTest(async () => ({ port: 9322, path: '/devtools/browser/test' }))
})

afterEach(async () => {
  await mgr.stopGlobalVision()
  mgr._setCdpForTest(null)
  mgr._setDevtoolsEndpointForTest(null)
  mgr._setVisionOwnerPortsForTest(null)
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
})

describe('connectNow: one attempt to reach the browser', () => {
  it('finds nothing while the browser is not up: false, and the manager says it is not connected', async () => {
    const fake = makeCdp()
    fake.state.listening = false
    mgr._setCdpForTest(fake.cdp)
    const m = new VisionManager(9322, 'chrome')
    await m.start(() => null)
    expect(m.isConnected()).toBe(false)
    expect(await m.connectNow()).toBe(false)
    expect(m.isConnected()).toBe(false)
    await m.stop()
  })

  it('connects when the browser has come up: true, connected', async () => {
    const fake = makeCdp()
    fake.state.listening = false
    mgr._setCdpForTest(fake.cdp)
    const m = new VisionManager(9322, 'chrome')
    await m.start(() => null)
    fake.state.listening = true
    expect(await m.connectNow()).toBe(true)
    expect(m.isConnected()).toBe(true)
    await m.stop()
  })

  it('two at once make one connection: both answer true', async () => {
    const fake = makeCdp()
    fake.state.listening = false
    mgr._setCdpForTest(fake.cdp)
    const m = new VisionManager(9322, 'chrome')
    await m.start(() => null)
    fake.state.listening = true
    let open: () => void = () => {}
    fake.state.gate = new Promise<void>((r) => { open = r })
    const before = fake.state.calls
    const a = m.connectNow()
    const b = m.connectNow()
    open()
    expect(await Promise.all([a, b])).toEqual([true, true])
    expect(fake.state.calls - before).toBe(1)
    await m.stop()
  })

  it('a manager that was stopped says false and connects to nothing', async () => {
    const fake = makeCdp()
    mgr._setCdpForTest(fake.cdp)
    const m = new VisionManager(9322, 'chrome')
    await m.start(() => null)
    await m.stop()
    const before = fake.state.calls
    expect(await m.connectNow()).toBe(false)
    expect(fake.state.calls).toBe(before)
  })
})

describe('the sessions that hold a page, and the pages the idle end takes', () => {
  async function started() {
    const fake = makeCdp()
    mgr._setCdpForTest(fake.cdp)
    await mgr.startGlobalVision(CONFIG, () => null)
    const m = mgr.getGlobalManager()!
    await m.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    await m.executeCommand({ command: 'navigate', args: ['http://b'], sessionId: 'B' })
    return m
  }

  it('lists the sessions that hold a page', async () => {
    const m = await started()
    expect(m.sessionIds().sort()).toEqual(['A', 'B'])
  })

  it('the idle end remembers them before the stop; each is told for a page command, and a navigate clears it', async () => {
    const m = await started()
    mgr.rememberPagesLostToIdleEnd()
    await mgr.stopGlobalVision()
    expect(m.sessionIds()).toEqual([])
    const words = mgr.pageLostWords('A', 'text')
    expect(words).toMatch(/15 minutes/)
    expect(words).toMatch(/vision_navigate/)
    // Still told for every page command until the session opens a page again.
    expect(mgr.pageLostWords('A', 'click')).toBe(words)
    expect(mgr.pageLostWords('A', 'navigate')).toBeNull()
    expect(mgr.pageLostWords('A', 'text')).toBeNull()
    // The other session's loss stands apart.
    expect(mgr.pageLostWords('B', 'eval')).toBe(words)
  })

  it('a browser-wide command, or a viewport, is never held back by it, and a call with no session is not told', async () => {
    await started()
    mgr.rememberPagesLostToIdleEnd()
    await mgr.stopGlobalVision()
    for (const command of ['status', 'tabs', 'setViewport']) expect(mgr.pageLostWords('A', command), command).toBeNull()
    expect(mgr.pageLostWords(null, 'text')).toBeNull()
    expect(mgr.pageLostWords('nobody', 'text')).toBeNull()
  })

  it('a session that ended is forgotten', async () => {
    await started()
    mgr.rememberPagesLostToIdleEnd()
    await mgr.stopGlobalVision()
    mgr.teardownVisionSession('A')
    expect(mgr.pageLostWords('A', 'text')).toBeNull()
    expect(mgr.pageLostWords('B', 'text')).not.toBeNull()
  })

  it('a stop that is not the idle end (Stop browser, the switch) takes no page into account', async () => {
    await started()
    await mgr.stopGlobalVision()
    expect(mgr.pageLostWords('A', 'text')).toBeNull()
  })

  it('a session\'s teardown tells the listener whether the session held a page, so the idle end is armed from it', async () => {
    const m = await started()
    const told: Array<[string, boolean]> = []
    const off = mgr.onVisionSessionTeardown((sessionId, heldPage) => { told.push([sessionId, heldPage]) })
    try {
      mgr.teardownVisionSession('A')
      mgr.teardownVisionSession('nobody')
      expect(told).toEqual([['A', true], ['nobody', false]])
      await vi.waitFor(() => expect(m.sessionIds()).toEqual(['B']))
    } finally {
      off()
    }
    // Once let go of, the listener hears nothing more.
    mgr.teardownVisionSession('B')
    expect(told).toHaveLength(2)
  })

  it('a listener that throws never stops the teardown', async () => {
    const m = await started()
    const off = mgr.onVisionSessionTeardown(() => { throw new Error('boom') })
    try {
      expect(() => mgr.teardownVisionSession('A')).not.toThrow()
      await vi.waitFor(() => expect(m.sessionIds()).toEqual(['B']))
    } finally {
      off()
    }
  })
})

describe('the idle end is not a crash', () => {
  it('once the manager is stopped the heartbeat\'s relaunch starts nothing and counts no attempt', async () => {
    mgr._setCdpForTest(makeCdp().cdp)
    await mgr.startGlobalVision(CONFIG, () => null)
    await mgr.stopGlobalVision()
    for (let i = 0; i < 6; i++) expect(mgr.maybeAutoRelaunchBrowser(9322), `tick ${i}`).toBe(false)
    expect(sys.spawns).toEqual([])
  })

  it('a browser that dies while the manager runs is still relaunched, with the breaker as before', async () => {
    mgr._setCdpForTest(makeCdp().cdp)
    await mgr.startGlobalVision(CONFIG, () => null)
    expect(mgr.maybeAutoRelaunchBrowser(9322)).toBe(true)
    await mgr.stopGlobalVision()
  })
})

describe('a program that could not be run', () => {
  const run = async (spawned: number) => {
    void mgr.launchBrowser('chrome', 9322, undefined, true).catch(() => {})
    const deadline = Date.now() + 3000
    while (Date.now() < deadline && sys.children.length < spawned) await new Promise((r) => setImmediate(r))
  }

  it('is kept as the reason, and the next start begins without it', async () => {
    expect(mgr.visionBrowserLaunchProblem()).toBeNull()
    await run(1)
    expect(sys.children).toHaveLength(1)
    sys.children[0].emit('error', new Error('spawn /usr/bin/google-chrome ENOENT'))
    expect(mgr.visionBrowserLaunchProblem()).toBe('spawn /usr/bin/google-chrome ENOENT')
    // The next start begins (its own end of the one before may still be going): the old reason is gone at once.
    void mgr.launchBrowser('chrome', 9322, undefined, true).catch(() => {})
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
    expect(mgr.visionBrowserLaunchProblem()).toBeNull()
  })
})
