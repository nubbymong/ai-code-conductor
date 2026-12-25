/**
 * 2.1.3-beta.39 (Agent tools, PR 1): the Vision switch governs Vision's
 * browser. Before, the browser started at every launch whatever the switch
 * said, and the switch only hid the 18 tools. Now:
 *
 *  - one pure rule, visionBrowserWanted: the master on and Vision not saved
 *    off, read through the checked read of the saved settings (a file that
 *    cannot be read leaves the master off: not wanted);
 *  - at boot the switch is READ (startVisionAtBoot), and, since beta.42 (#787),
 *    no browser is started: the first vision call starts it when it is wanted
 *    (vision-on-demand.test.ts holds the on-demand start itself);
 *  - a settings save compares wanted with what the app last acted on
 *    (applyVisionSwitch): wanted turned false stops the browser, turned true
 *    starts nothing (the next call does), and a save that does not change it
 *    does nothing, so a Stop browser pressed in Services is not undone by an
 *    unrelated save;
 *  - vision:launch (the Services menu's Start browser) and vision:start are
 *    refused, with their reason, while Vision is off, and the reason names the
 *    switch that is off (Vision, or Agent tools: the master);
 *  - a vision tool called while the browser is not there says why it is not
 *    (Vision is off, Agent tools are off), or how to start it.
 *
 * The browser itself is mocked: this pins what main is asked to start and stop.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const h = vi.hoisted(() => ({
  read: { outcome: 'absent', value: null } as { outcome: string; value: unknown },
  handlers: new Map<string, (...a: any[]) => any>(),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => { h.handlers.set(ch, fn) }, on: () => {} },
  BrowserWindow: class {},
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => null),
  readConfigChecked: vi.fn((name: string) => (name === 'settings' ? h.read : { value: null, outcome: 'absent' })),
  writeConfig: vi.fn(() => true),
  saveConfig: vi.fn(),
}))

vi.mock('../../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(async () => {}),
  onVisionSessionTeardown: vi.fn(() => () => {}),
  stopGlobalVision: vi.fn(async () => {}),
  isGlobalVisionRunning: vi.fn(() => false),
  getGlobalVisionStatus: vi.fn(() => ({ running: false })),
  getGlobalVisionConfig: vi.fn(),
  cleanupLegacyVisionMarkers: vi.fn(),
  getGlobalManager: vi.fn(() => null),
  launchBrowser: vi.fn(async () => ({ pid: 1234, command: 'chrome --headless=new' })),
  tryReconnectGlobalVision: vi.fn(),
  resetVisionRelaunchBreaker: vi.fn(),
}))

vi.mock('../../../src/main/update-watcher', () => ({
  isPackagedApp: () => false,
  getProjectRootPath: vi.fn(() => ''),
  hasSourcePath: vi.fn(() => false),
}))

vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: vi.fn(), logError: vi.fn(), logWarn: vi.fn(),
}))

const vm = await import('../../../src/main/vision-manager')
const log = await import('../../../src/main/debug-logger')
const cfg = await import('../../../src/main/config-manager')
const { visionBrowserWanted, visionBrowserOffReasonOf, holdVisionOffForDevRun, readConductorToolSwitches } = await import('../../../src/main/conductor-tools-switch')
const { VISION_OFF_REASON, TOOLS_OFF_REASON, visionBrowserOffReason, visionUnavailableWords } = await import('../../../src/shared/agent-tools')
const { visionUnavailable } = await import('../../../src/main/conductor-mcp-server')
const { registerVisionHandlers, _resetVisionLatchForTest } = await import('../../../src/main/ipc/vision-handlers')
const { VisionStartCancelledError } = await import('../../../src/main/vision-browser-owner')
/** The acting half, loaded where a test needs it. */
const acting = () => import('../../../src/main/vision-switch')

const saved = (settings: Record<string, unknown> | null, outcome = 'ok') => { h.read = { outcome, value: settings } }
const launches = () => vi.mocked(vm.launchBrowser).mock.calls.length
const starts = () => vi.mocked(vm.startGlobalVision).mock.calls.length
const stops = () => vi.mocked(vm.stopGlobalVision).mock.calls.length
const win = () => null
/** What a first vision call makes of the browser, with the fake manager the mock hands back (none): the launches are what main is asked for. */
const firstCall = async (sw: Awaited<ReturnType<typeof acting>>) => {
  const call = sw.beginVisionCall('s1', win)
  try { return await call.ready('navigate') } finally { call.end() }
}

beforeEach(async () => {
  vi.mocked(vm.launchBrowser).mockClear()
  vi.mocked(vm.startGlobalVision).mockClear()
  vi.mocked(vm.stopGlobalVision).mockClear()
  h.read = { outcome: 'absent', value: null }
  h.handlers.clear()
  _resetVisionLatchForTest()
  registerVisionHandlers(win)
  holdVisionOffForDevRun({}, false)
  try { (await acting())._resetVisionSwitchForTest() } catch { /* the acting half is not there yet */ }
})

// LEFT44 (f): `ccc --no-vision` sets CCC_DISABLE_VISION for a dev run. It holds Vision off there and nowhere else,
// and changes nothing the user saved.
describe('a dev run launched without vision', () => {
  const env = { CCC_DISABLE_VISION: '1' }
  const lines = () => vi.mocked(log.logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.includes('holds Vision off'))

  it.each([
    ['the user\'s switch on', { conductorTools: { vision: true } }],
    ['the user\'s switch off', { conductorTools: { vision: false } }],
    ['the user\'s switch never saved', {}],
  ])('holds Vision off with %s: the call gets the refusal of the switch being off, the browser is never started, and the switch is untouched', async (_name, settings) => {
    saved(settings)
    vi.mocked(log.logInfo).mockClear()
    vi.mocked(cfg.writeConfig).mockClear()
    vi.mocked(cfg.saveConfig).mockClear()
    holdVisionOffForDevRun(env, false)
    const sw = await acting()
    await sw.startVisionAtBoot(win)
    const answer = await firstCall(sw)
    expect(answer).toEqual({ ok: false, error: visionUnavailableWords(VISION_OFF_REASON) })
    expect(await h.handlers.get('vision:launch')!({}, 'chrome', 9222, undefined, true)).toEqual({ ok: false, error: VISION_OFF_REASON })
    expect([launches(), starts()]).toEqual([0, 0])
    expect(vi.mocked(cfg.writeConfig)).not.toHaveBeenCalled()
    expect(vi.mocked(cfg.saveConfig)).not.toHaveBeenCalled()
    expect(readConductorToolSwitches().switches?.vision).toBe((settings as { conductorTools?: { vision?: boolean } }).conductorTools?.vision)
    expect(lines()).toEqual(['[vision] This dev run holds Vision off (CCC_DISABLE_VISION): the switch you saved is not changed'])
  })

  it('a packaged app never reads the variable', async () => {
    saved({ conductorTools: { vision: true } })
    vi.mocked(log.logInfo).mockClear()
    holdVisionOffForDevRun(env, true)
    expect(visionBrowserWanted(readConductorToolSwitches())).toBe(true)
    const sw = await acting()
    await firstCall(sw)
    expect(launches()).toBe(1)
    expect(lines()).toEqual([])
  })

  it('a dev run with no variable, or another value, is as ever', () => {
    saved({ conductorTools: { vision: true } })
    for (const e of [{}, { CCC_DISABLE_VISION: '' }, { CCC_DISABLE_VISION: '0' }]) {
      holdVisionOffForDevRun(e, false)
      expect(visionBrowserWanted(readConductorToolSwitches())).toBe(true)
    }
  })

  it('main hands it the run\'s environment and whether it is packaged, before the vision handlers', () => {
    const src = readFileSync(resolve(__dirname, '..', '..', '..', 'src', 'main', 'index.ts'), 'utf8')
    const hold = src.indexOf('holdVisionOffForDevRun(process.env, app.isPackaged)')
    expect(hold).toBeGreaterThan(-1)
    expect(hold).toBeLessThan(src.indexOf('registerVisionHandlers(getWindow)'))
    // Nothing else reads the variable.
    expect(src).not.toContain('CCC_DISABLE_VISION')
  })
})

describe('the rule: the master on and Vision not saved off', () => {
  it.each([
    ['a fresh install (no file)', { master: true, switches: {} }, true],
    ['the master on, Vision saved on', { master: true, switches: { vision: true } }, true],
    ['Vision not saved at all, others off', { master: true, switches: { claudeReview: false, codexReview: false } }, true],
    ['Vision saved off', { master: true, switches: { vision: false } }, false],
    ['the master off', { master: false, switches: { vision: true } }, false],
    ['the master off and Vision off', { master: false, switches: { vision: false } }, false],
    ['settings that cannot be read (the master off, no switches)', { master: false, switches: null }, false],
  ])('%s', (_name, state, wanted) => {
    expect(visionBrowserWanted(state as never)).toBe(wanted)
  })

  it('the reasons are the words of the switch that is off', () => {
    expect(VISION_OFF_REASON).toBe('Vision is off')
    expect(TOOLS_OFF_REASON).toBe('Agent tools are off')
  })

  // The reason names the switch that is off: Vision when only it is, Agent
  // tools (the master) when the master is, whatever Vision's own switch says.
  it.each([
    ['both on', true, undefined, null],
    ['Vision saved on', true, true, null],
    ['Vision off', true, false, 'Vision is off'],
    ['the master off, Vision on', false, true, 'Agent tools are off'],
    ['the master off, Vision off', false, false, 'Agent tools are off'],
    ['the master off, Vision not saved', false, undefined, 'Agent tools are off'],
  ])('the shared reason, %s', (_name, master, vision, reason) => {
    expect(visionBrowserOffReason(master as boolean, vision as boolean | undefined)).toBe(reason)
  })

  it.each([
    ['a fresh install', { master: true, switches: {} }, null],
    ['Vision saved off', { master: true, switches: { vision: false } }, 'Vision is off'],
    ['the master off', { master: false, switches: { vision: true } }, 'Agent tools are off'],
    ['settings that cannot be read', { master: false, switches: null }, 'Agent tools are off'],
  ])('the reason main gives from a checked read, %s', (_name, state, reason) => {
    expect(visionBrowserOffReasonOf(state as never)).toBe(reason)
    expect(visionBrowserWanted(state as never)).toBe(reason === null)
  })
})

describe('at boot', () => {
  it('the master on, Vision on: no launch at boot; the first vision call makes one, then Vision started, on the resolved port', async () => {
    saved({})
    const sw = await acting()
    await sw.startVisionAtBoot(win)
    expect([launches(), starts()]).toEqual([0, 0])
    await firstCall(sw)
    expect(launches()).toBe(1)
    expect(starts()).toBe(1)
    expect(vi.mocked(vm.launchBrowser).mock.calls[0][1]).toBe(9322)
    expect(vi.mocked(vm.startGlobalVision).mock.calls[0][0]).toMatchObject({ debugPort: 9322 })
  })

  // A quit or a Stop that overtook the start (the real start is vision-start-race.test.ts):
  // the browser was not started, and a manager started now would relaunch it.
  it('a start that a stop or a quit overtook: the browser is not started, and Vision is not either', async () => {
    saved({})
    vi.useFakeTimers()
    try {
      vi.mocked(vm.launchBrowser).mockRejectedValueOnce(new VisionStartCancelledError())
      const sw = await acting()
      await sw.startVisionAtBoot(win)
      const call = firstCall(sw)
      await vi.advanceTimersByTimeAsync(11_000)
      expect((await call).ok).toBe(false)
    } finally { vi.useRealTimers() }
    expect(launches()).toBe(1)
    expect(starts()).toBe(0)
  })

  it('a fresh install (no settings file): no launch at boot, one at the first call', async () => {
    h.read = { outcome: 'absent', value: null }
    const sw = await acting()
    await sw.startVisionAtBoot(win)
    expect(launches()).toBe(0)
    await firstCall(sw)
    expect(launches()).toBe(1)
  })

  it('Vision saved off: no launch, nothing started', async () => {
    saved({ conductorTools: { vision: false } })
    await (await acting()).startVisionAtBoot(win)
    expect(launches()).toBe(0)
    expect(starts()).toBe(0)
  })

  it('the master off: no launch', async () => {
    saved({ conductorToolsEnabled: false })
    await (await acting()).startVisionAtBoot(win)
    expect(launches()).toBe(0)
    expect(starts()).toBe(0)
  })

  it.each(['failed', 'unparseable'])('settings that cannot be read (%s): no launch', async (outcome) => {
    saved(null, outcome)
    await (await acting()).startVisionAtBoot(win)
    expect(launches()).toBe(0)
    expect(starts()).toBe(0)
  })
})

describe('on a settings save', () => {
  it('Vision turned off after a boot that started it: one stop, and no launch', async () => {
    const sw = await acting()
    saved({})
    await sw.startVisionAtBoot(win)
    vi.mocked(vm.launchBrowser).mockClear()
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    expect(stops()).toBe(1)
    expect(launches()).toBe(0)
  })

  it('Vision turned on again: nothing is launched by the save; the next vision call launches, on the resolved port', async () => {
    const sw = await acting()
    saved({ conductorTools: { vision: false } })
    await sw.startVisionAtBoot(win)
    expect(launches()).toBe(0)
    saved({ conductorTools: { vision: true } })
    await sw.applyVisionSwitch(win)
    expect([launches(), starts(), stops()]).toEqual([0, 0, 0])
    await firstCall(sw)
    expect(launches()).toBe(1)
    expect(starts()).toBe(1)
    expect(vi.mocked(vm.launchBrowser).mock.calls[0][1]).toBe(9322)
    expect(stops()).toBe(0)
  })

  it('off, then on, then off: two stops, and no launch by any of the saves', async () => {
    const sw = await acting()
    saved({})
    await sw.startVisionAtBoot(win)
    vi.mocked(vm.launchBrowser).mockClear()
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    saved({})
    await sw.applyVisionSwitch(win)
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    expect([stops(), launches()]).toEqual([2, 0])
  })

  it('the master turned off stops it; turned on, it starts nothing, and the next call does', async () => {
    const sw = await acting()
    saved({})
    await sw.startVisionAtBoot(win)
    vi.mocked(vm.launchBrowser).mockClear()
    saved({ conductorToolsEnabled: false })
    await sw.applyVisionSwitch(win)
    expect(stops()).toBe(1)
    saved({ conductorToolsEnabled: true })
    await sw.applyVisionSwitch(win)
    expect(launches()).toBe(0)
    await firstCall(sw)
    expect(launches()).toBe(1)
  })

  it('an unrelated save changes nothing: a Stop browser pressed in Services is not undone', async () => {
    const sw = await acting()
    saved({})
    await sw.startVisionAtBoot(win)
    // The user presses Stop browser in Services: main's own stop, not the switch's.
    await vm.stopGlobalVision()
    vi.mocked(vm.launchBrowser).mockClear()
    vi.mocked(vm.startGlobalVision).mockClear()
    vi.mocked(vm.stopGlobalVision).mockClear()
    saved({ theme: 'light', conductorTools: { claudeReview: false } })
    await sw.applyVisionSwitch(win)
    await sw.applyVisionSwitch(win)
    expect([launches(), starts(), stops()]).toEqual([0, 0, 0])
  })

  it('a save with Vision off that stays off stops nothing more', async () => {
    const sw = await acting()
    saved({ conductorTools: { vision: false } })
    await sw.startVisionAtBoot(win)
    saved({ conductorTools: { vision: false }, theme: 'light' })
    await sw.applyVisionSwitch(win)
    expect([launches(), starts(), stops()]).toEqual([0, 0, 0])
  })

  it('a save before the boot read does nothing: the boot reads the saved switch itself', async () => {
    const sw = await acting()
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    expect([launches(), starts(), stops()]).toEqual([0, 0, 0])
    await sw.startVisionAtBoot(win)
    expect(launches()).toBe(0)
  })

  it('settings that cannot be read at a save read as the master off: the browser is stopped, and a call after a later good read starts it', async () => {
    const sw = await acting()
    saved({})
    await sw.startVisionAtBoot(win)
    vi.mocked(vm.launchBrowser).mockClear()
    saved(null, 'failed')
    await sw.applyVisionSwitch(win)
    expect(stops()).toBe(1)
    saved({})
    await sw.applyVisionSwitch(win)
    expect(launches()).toBe(0)
    await firstCall(sw)
    expect(launches()).toBe(1)
  })

  it('a stop that throws is logged and the next save still acts', async () => {
    const sw = await acting()
    saved({})
    await sw.startVisionAtBoot(win)
    vi.mocked(vm.launchBrowser).mockClear()
    vi.mocked(vm.stopGlobalVision).mockRejectedValueOnce(new Error('already gone'))
    saved({ conductorTools: { vision: false } })
    await expect(sw.applyVisionSwitch(win)).resolves.toBeUndefined()
    saved({})
    await sw.applyVisionSwitch(win)
    saved({ conductorTools: { vision: false } })
    await sw.applyVisionSwitch(win)
    expect(stops()).toBe(2)
  })
})

describe('vision:launch (the Services menu\'s Start browser)', () => {
  const launch = () => h.handlers.get('vision:launch')!({}, 'chrome', 9222, undefined, true)

  it('while Vision is off it is refused with its reason, and launches nothing', async () => {
    saved({ conductorTools: { vision: false } })
    expect(await launch()).toEqual({ ok: false, error: 'Vision is off' })
    expect(launches()).toBe(0)
    expect(starts()).toBe(0)
  })

  it('while the master is off it is refused too, and the reason names Agent tools', async () => {
    saved({ conductorToolsEnabled: false })
    expect(await launch()).toEqual({ ok: false, error: 'Agent tools are off' })
    expect(launches()).toBe(0)
  })

  it('settings that cannot be read: refused too (the master reads as off)', async () => {
    saved(null, 'failed')
    expect(await launch()).toEqual({ ok: false, error: 'Agent tools are off' })
    expect(launches()).toBe(0)
  })

  it('a start that a stop or a quit overtook says so, and starts nothing', async () => {
    saved({})
    vi.mocked(vm.launchBrowser).mockRejectedValueOnce(new VisionStartCancelledError())
    expect(await launch()).toEqual({ ok: false, error: 'the browser start was cancelled by a stop, a quit or a newer start' })
    expect(starts()).toBe(0)
  })

  it('while Vision is on, and on a fresh install, it launches', async () => {
    saved({ conductorTools: { vision: true } })
    expect((await launch()).ok).toBe(true)
    expect(launches()).toBe(1)
    h.read = { outcome: 'absent', value: null }
    expect((await launch()).ok).toBe(true)
    expect(launches()).toBe(2)
  })
})

// vision:start is the other door to the browser: it starts Vision's manager,
// and the manager's first failed heartbeat relaunches the browser. It is held
// by the same rule, so main's "Vision governs the browser" has no way round it.
describe('vision:start (the manager the heartbeat relaunches the browser from)', () => {
  const start = () => h.handlers.get('vision:start')!({})

  it('while Vision is off it is refused with its reason, and starts nothing', async () => {
    saved({ conductorTools: { vision: false } })
    expect(await start()).toEqual({ ok: false, error: 'Vision is off' })
    expect(starts()).toBe(0)
    expect(launches()).toBe(0)
  })

  it('while the master is off it is refused too, and the reason names Agent tools', async () => {
    saved({ conductorToolsEnabled: false })
    expect(await start()).toEqual({ ok: false, error: 'Agent tools are off' })
    expect(starts()).toBe(0)
  })

  it('settings that cannot be read: refused too', async () => {
    saved(null, 'failed')
    expect(await start()).toEqual({ ok: false, error: 'Agent tools are off' })
    expect(starts()).toBe(0)
  })

  it('while Vision is on it is not refused: it reaches its own answer', async () => {
    saved({})
    expect(await start()).toEqual({ ok: false, error: 'Vision not configured' })
  })
})

// A session started while Vision was on keeps its vision tools. When one is
// called after the switch went off, its answer must not send the user to a page
// that is gone (Settings > Vision) or to Start browser, which is refused.
describe('a vision tool called while the browser is not there', () => {
  const answer = () => JSON.parse(visionUnavailable().content[0].text) as { ok: boolean; error: string }

  it('Vision off: says Vision is off and names the Agent tools page', () => {
    saved({ conductorTools: { vision: false } })
    const a = answer()
    expect(a.ok).toBe(false)
    expect(a.error).toMatch(/^Vision is off\./)
    expect(a.error).toMatch(/Agent tools/)
    expect(a.error).not.toMatch(/Settings > Vision|Start browser/)
  })

  it('the master off: says Agent tools are off', () => {
    saved({ conductorToolsEnabled: false })
    const a = answer()
    expect(a.error).toMatch(/^Agent tools are off\./)
    expect(a.error).not.toMatch(/Settings > Vision|Start browser/)
  })

  it('Vision on and no browser: names Start browser in the MCP server row\'s menu in Services', () => {
    saved({})
    const a = answer()
    expect(a.error).toMatch(/^Vision not connected\./)
    expect(a.error).toMatch(/Start browser in the MCP server row's menu in Services/)
    expect(a.error).not.toMatch(/Settings > Vision/)
    expect(visionUnavailableWords(null)).toBe(a.error)
  })

  it('it is an error result', () => {
    saved({ conductorTools: { vision: false } })
    expect(visionUnavailable().isError).toBe(true)
  })
})
