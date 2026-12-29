/**
 * The browser start itself (startVisionBrowser, named startBrowserAtBoot until
 * 2.1.3-beta.42), which the first vision call makes (vision-switch.ts). P7.3: it ignores the
 * legacy GlobalVisionConfig.enabled value saved with the browser's own
 * settings, so a stale `enabled: false` there never keeps the browser down.
 *
 * 2.1.3-beta.39: WHETHER the browser is wanted is the Vision switch's rule,
 * decided by the caller (tests/unit/main/vision-follows-switch.test.ts); given
 * that it is wanted, this start launches the browser on the resolved port and
 * then starts Vision, whatever the legacy value says.
 *
 * The test does NOT spin up a real browser. It mocks startGlobalVision and
 * confirms it is invoked even when visionConfig.enabled is false (or absent).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const startGlobalVisionMock = vi.fn().mockResolvedValue(undefined)
const launchBrowserMock = vi.fn().mockReturnValue({ pid: 1234, command: 'chrome --headless=new' })
const readConfigMock = vi.fn()

vi.mock('../../../src/main/vision-manager', () => ({
  startGlobalVision: startGlobalVisionMock,
  stopGlobalVision: vi.fn(),
  isGlobalVisionRunning: vi.fn(() => false),
  getGlobalVisionConfig: vi.fn(),
  cleanupLegacyVisionMarkers: vi.fn(),
  getGlobalManager: vi.fn(() => null),
  launchBrowser: launchBrowserMock,
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: readConfigMock,
  // Add empty mocks for other config-manager exports if tsc complains during
  // implementation. The vi.mock factory must be a static object literal, so we
  // can't auto-merge with the real module -- list any missing exports here.
}))

// P7.7: mock isPackagedApp to return false (dev mode) so we can assert
// startVisionBrowser uses the dev lane's number (9322).
vi.mock('../../../src/main/update-watcher', () => ({
  isPackagedApp: () => false,
  getProjectRootPath: vi.fn(() => ''),
  hasSourcePath: vi.fn(() => false),
}))

// Import the REAL startVisionBrowser. We do NOT mock conductor-mcp-server
// because we want to exercise its actual implementation against the mocked
// vision-manager and config-manager. vi.mock hoisting ensures the mocks
// above intercept the static imports in conductor-mcp-server.ts (P7.7
// swapped dynamic imports for static).
const { startVisionBrowser } = await import('../../../src/main/conductor-mcp-server')

describe('conductor-mcp-server browser start, given the Vision switch wants it (P7.3)', () => {
  beforeEach(() => {
    startGlobalVisionMock.mockClear()
    launchBrowserMock.mockClear()
    readConfigMock.mockReset()
  })

  it('launches the browser, given it is wanted, when the legacy enabled=false is in the saved browser config', async () => {
    readConfigMock.mockReturnValue({ enabled: false, browser: 'chrome', debugPort: 9222 })
    await startVisionBrowser(() => null)
    expect(startGlobalVisionMock).toHaveBeenCalledTimes(1)
  })

  it('launches the browser, given it is wanted, when the saved browser config is missing entirely', async () => {
    readConfigMock.mockReturnValue(undefined)
    await startVisionBrowser(() => null)
    expect(startGlobalVisionMock).toHaveBeenCalledTimes(1)
  })

  it('launches the browser, given it is wanted, when enabled=true (status-quo path)', async () => {
    readConfigMock.mockReturnValue({ enabled: true, browser: 'chrome', debugPort: 9222 })
    await startVisionBrowser(() => null)
    expect(startGlobalVisionMock).toHaveBeenCalledTimes(1)
  })

  it('overrides debugPort with resolveCdpPort in dev mode (P7.7)', async () => {
    // saved config has stale 9222 but dev mode must override to 9322
    readConfigMock.mockReturnValue({ enabled: false, browser: 'chrome', debugPort: 9222 })
    await startVisionBrowser(() => null)
    expect(startGlobalVisionMock).toHaveBeenCalledTimes(1)
    const callArg = startGlobalVisionMock.mock.calls[0][0]
    expect(callArg.debugPort).toBe(9322)
  })

  // P7.7.1: regression -- the previous implementation only initialized
  // the CDP heartbeat; Chrome was never spawned, so the UI sat at
  // "Browser launching..." indefinitely. These tests pin that
  // launchBrowser is invoked (a) at all, (b) headless, (c) with the
  // build's lane number, and (d) BEFORE startGlobalVision so the
  // heartbeat has a real debug server to attach to.
  it('spawns the browser at boot (P7.7.1)', async () => {
    readConfigMock.mockReturnValue(undefined)
    await startVisionBrowser(() => null)
    expect(launchBrowserMock).toHaveBeenCalledTimes(1)
  })

  it('spawns the browser headless (P7.7.1)', async () => {
    readConfigMock.mockReturnValue({ browser: 'chrome' })
    await startVisionBrowser(() => null)
    const [browser, port, _url, headless] = launchBrowserMock.mock.calls[0]
    expect(browser).toBe('chrome')
    expect(port).toBe(9322)
    expect(headless).toBe(true)
  })

  it('honours headless=false when explicitly disabled in saved config (P7.7.1)', async () => {
    readConfigMock.mockReturnValue({ browser: 'chrome', headless: false })
    await startVisionBrowser(() => null)
    const headless = launchBrowserMock.mock.calls[0][3]
    expect(headless).toBe(false)
  })

  it('launches the browser BEFORE starting global vision (P7.7.1)', async () => {
    readConfigMock.mockReturnValue(undefined)
    await startVisionBrowser(() => null)
    const launchOrder = launchBrowserMock.mock.invocationCallOrder[0]
    const visionOrder = startGlobalVisionMock.mock.invocationCallOrder[0]
    expect(launchOrder).toBeLessThan(visionOrder)
  })

  it('swallows launchBrowser errors so boot still proceeds (P7.7.1)', async () => {
    readConfigMock.mockReturnValue(undefined)
    launchBrowserMock.mockImplementationOnce(() => { throw new Error('chrome not found') })
    await startVisionBrowser(() => null)
    expect(startGlobalVisionMock).toHaveBeenCalledTimes(1)
  })
})
