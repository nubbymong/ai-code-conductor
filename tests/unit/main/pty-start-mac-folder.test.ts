/**
 * On a Mac, a tab on this computer in a folder macOS guards waits for the app's
 * notice before it starts, held by the session directory's pending start like
 * every other wait: the tab counts as starting, and a close, a Restart, a sweep
 * of every PTY or a newer start of it takes the wait back, so nothing starts
 * once the notice is answered. The REAL pty:spawn and the REAL pty-manager,
 * with node-pty faked; only the notice is stood in for.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import * as os from 'os'
import * as path from 'path'
import * as fs from 'fs'

const h = vi.hoisted(() => ({
  ptys: [] as Array<{ kill: () => void }>,
  handlers: new Map<string, (...a: any[]) => any>(),
  listeners: new Map<string, (...a: any[]) => any>(),
  told: [] as Array<{ what: string; done: () => void }>,
  resDir: '' as string,
}))

vi.mock('node-pty', () => ({
  spawn: () => {
    const p = { kill: vi.fn() }
    h.ptys.push(p)
    return { pid: 1, process: 'x', onData: () => ({ dispose: () => {} }), onExit: () => ({ dispose: () => {} }), write: () => {}, resize: () => {}, kill: p.kill }
  },
}))
vi.mock('../../../src/main/mac-permission', () => {
  const wait = (what: string) => new Promise<void>((done) => { h.told.push({ what, done }) })
  return {
    guardedFolder: (dir: string) => dir.includes('Documents'),
    beforeFolder: (dir: unknown) => (typeof dir === 'string' && dir.includes('Documents') ? wait(dir) : null),
    beforeLocalNetwork: (host: unknown) => (typeof host === 'string' && host.endsWith('.lan') ? wait(host) : null),
  }
})
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-mac-wait-res-'))
  h.resDir = dir
  return { getResourcesDirectory: () => dir, getDataDirectory: () => dir, registerSetupHandlers: () => {}, writeCliSetupPty: () => {} }
})
vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), on: () => {}, quit: () => {} },
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => any) => { h.handlers.set(ch, fn) }, on: (ch: string, fn: (...a: any[]) => any) => { h.listeners.set(ch, fn) } },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, registerCodexReviewSession: () => {}, registerClaudeReviewSession: () => {}, unregisterCodexReviewSession: () => {}, releaseMcpSessionProvider: () => {}, disposeCodexReviewUsage: () => {} }))
vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (() => ({ providerCapability: () => ({ enabled: true }), getProvider: () => ({ buildSpawnCommand: () => ({ cmd: 'pwsh', args: [], env: {} }), prepareSessionHooks: () => null, ingestSessionTelemetry: () => ({ stop: () => {} }) }) }))()))
await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
vi.mock('../../../src/main/providers/claude/spawn', () => ({ resolveClaudeBinary: () => ({ cmd: 'claude', source: 'system' }), resolveHostColorScheme: () => 'dark' }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-plugin', () => ({ ensureCanvasPlugin: () => null }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({ writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {} }))
vi.mock('../../../src/main/claude-account-identity', () => ({ captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null }))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => false }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/config-manager', async (orig) => ({ ...(await orig<any>()), readConfig: () => ({}), getConfigDir: () => os.tmpdir() }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, localLaunchRefusal: () => null, prepareLaunch: async () => ({ ok: false, message: 'n/a' }) }) }))

// Nothing real may start: the process layer must be the fake above.
const nodePty = await import('node-pty')
if (!String((nodePty as any).spawn).includes('h.ptys.push')) throw new Error('node-pty is not mocked: abort')
const { killPty, killAllPty, isSessionLiveOrStarting } = await import('../../../src/main/pty-manager')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const fakeWin = { isDestroyed: () => false, webContents: { send: () => {} } }
registerPtyHandlers(() => fakeWin as never)
if (typeof h.handlers.get('pty:spawn') !== 'function') throw new Error('ipcMain was not captured: abort')

const realPlatform = process.platform
const on = (platform: string) => Object.defineProperty(process, 'platform', { value: platform, configurable: true })
const spawn = h.handlers.get('pty:spawn')!
/** A start as the window asks it, with the app taken to run on a Mac for the call itself. */
const start = (id: string, over: Record<string, unknown> = {}) => {
  on('darwin')
  try { return Promise.resolve(spawn({}, id, { cwd: '/Users/sam/Documents/app', shellOnly: true, ...over })) } finally { on(realPlatform) }
}
const closeTab = (id: string, reason?: string) => h.listeners.get('pty:kill')!({}, id, reason)
// A macrotask boundary: every promise reaction of the answer has run by then (no real wait).
const tick = () => new Promise<void>((r) => setTimeout(r, 0))
const answerAll = async () => { h.told.splice(0).forEach((t) => t.done()); await tick() }
const S = (n: number) => `ac${String(n).padStart(22, '0')}`

afterAll(() => {
  on(realPlatform)
  const dir = h.resDir
  if (dir && path.basename(dir).startsWith('ccc-mac-wait-res-') && path.resolve(path.dirname(dir)) === path.resolve(os.tmpdir())) {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* best effort */ }
  }
})

beforeEach(() => {
  h.told.length = 0
  for (let i = 1; i < 10; i++) { try { killPty(S(i)) } catch { /* none */ } }
  h.ptys = []
})

describe('a start in a folder macOS guards', () => {
  it('waits for the notice, counting as starting, then starts', async () => {
    const end = start(S(1))
    await tick()
    expect(h.told.map((t) => t.what)).toEqual(['/Users/sam/Documents/app'])
    expect(isSessionLiveOrStarting(S(1))).toBe(true)
    expect(h.ptys).toHaveLength(0)
    await answerAll()
    await end
    expect(h.ptys).toHaveLength(1)
  })

  it('a sweep of every PTY takes the wait back: nothing starts once the notice is answered', async () => {
    const end = start(S(2))
    await tick()
    killAllPty()
    expect(isSessionLiveOrStarting(S(2))).toBe(false)
    await answerAll()
    await end
    expect(h.ptys).toHaveLength(0)
  })

  it('a tab closed while it waits starts nothing', async () => {
    const end = start(S(3))
    await tick()
    closeTab(S(3))
    await answerAll()
    await end
    expect(h.ptys).toHaveLength(0)
  })

  it('a Restart takes the wait back, and the start that follows runs once', async () => {
    const first = start(S(4))
    await tick()
    closeTab(S(4), 'restart')
    const second = start(S(4))
    await tick()
    await answerAll()
    await Promise.all([first, second])
    expect(h.ptys).toHaveLength(1)
  })

  it('a second start of the tab while the first waits: one start', async () => {
    const first = start(S(5))
    const second = start(S(5))
    await tick()
    await answerAll()
    await Promise.all([first, second])
    expect(h.ptys).toHaveLength(1)
  })

  it('a tab on another machine waits for the local network notice, counting as starting', async () => {
    const end = start(S(7), { cwd: os.tmpdir(), ssh: { host: 'box.lan', port: 22, username: 'builder', remotePath: '~' } }).catch((e: Error) => e)
    await tick()
    expect(h.told.map((t) => t.what)).toEqual(['box.lan'])
    expect(isSessionLiveOrStarting(S(7))).toBe(true)
    killPty(S(7))
    await answerAll()
    await end
    expect(h.ptys).toHaveLength(0)
  })

  it('on a Mac, the notice comes after the connection is checked against the saved config', async () => {
    const end = start(S(8))
    await tick()
    expect(h.told).toHaveLength(1)
    const no = await start(S(8), { cwd: os.tmpdir(), configId: 'nope', shellOnly: false, ssh: { host: 'box.lan', port: 22, username: 'builder', remotePath: '~' } }).catch((e: Error) => e)
    expect(String(no)).toContain('SSH spawn refused')
    expect(h.told.map((t) => t.what)).toEqual(['/Users/sam/Documents/app'])
    expect(isSessionLiveOrStarting(S(8))).toBe(true)
    await answerAll()
    await end
    expect(h.ptys).toHaveLength(1)
  })

  it('a folder macOS does not guard starts at once', async () => {
    await start(S(6), { cwd: os.tmpdir() })
    expect(h.told).toEqual([])
    expect(h.ptys).toHaveLength(1)
  })
})
