/**
 * The claude.ai sign-in handlers (`accountWeb:*`) answer only the app's own
 * window, its main frame (ipc/trusted-sender.ts).
 *
 * Every registered channel is driven from the handler map itself, so a channel
 * added later without a row below fails the coverage case instead of going
 * unchecked. For each one:
 *   (a) the app window's main frame is answered, and the channel does its work;
 *   (b) another webContents is refused, and nothing it could act on is touched;
 *   (c) the app window's own webContents from a sub-frame (or no frame) is refused;
 *   (d) a destroyed window, or no window at all, is refused.
 * A refusal writes one log line that carries no part of the request.
 *
 * The pane and the artifacts window attach to the app window itself, never to
 * whichever window the request came from.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mainIndexSource, notAppMainFrameEvents } from '../helpers/app-window-events'

vi.mock('../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))

const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>()
/** What `BrowserWindow.fromWebContents` answers: deliberately NOT the app window. */
const elsewhere = { id: 'another-window' }
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: { fromWebContents: () => elsewhere },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }), getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) },
}))

const logs = vi.hoisted(() => ({ lines: [] as string[] }))
vi.mock('../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { logs.lines.push(a.map(String).join(' ')) },
  logWarn: (...a: unknown[]) => { logs.lines.push(a.map(String).join(' ')) },
  logError: (...a: unknown[]) => { logs.lines.push(a.map(String).join(' ')) },
  installGlobalErrorHandlers: () => {}, closeDebugLogger: () => {},
}))
vi.mock('../../src/main/data-paths', () => ({ getDataDirectory: () => 'C:/fake/data' }))

/** Everything a handler could act on. A refused request touches none of it. */
const acted = vi.hoisted(() => ({
  runSignIn: vi.fn(async () => ({ phase: 'idle' })),
  cancelSignIn: vi.fn(),
  clearWebSession: vi.fn(async () => {}),
  getSignInState: vi.fn(() => ({ phase: 'idle' })),
  detectAuthBrowsers: vi.fn(() => []),
  openArtifacts: vi.fn(() => ({ ok: true })),
  closeArtifacts: vi.fn(),
  openSignInLink: vi.fn(() => ({ ok: true, via: 'account' })),
  readClaudeCliAuth: vi.fn(async () => ({ authenticated: false })),
  claudeAuthCommand: vi.fn(() => 'claude auth login'),
  viewFor: vi.fn(() => ({ status: 'none' })),
  saveWebSession: vi.fn(() => true),
  removeWebSession: vi.fn(),
  setAuthMethod: vi.fn(),
  setAuthBrowser: vi.fn(),
  setWebSignInMode: vi.fn(),
  getAuthMethod: vi.fn(() => 'claudeai'),
  getAuthBrowser: vi.fn(() => 'edge'),
  getWebSignInMode: vi.fn(() => 'auto'),
  openAccountPane: vi.fn(() => ({ ok: true })),
  closeAccountPane: vi.fn(() => true),
  closeAccountPanesForProfile: vi.fn(),
  getAccountPaneState: vi.fn(() => ({ sessionId: 's1' })),
  reloadAccountPane: vi.fn(),
  captureAccountPane: vi.fn(async () => 'data:image/png;base64,AA=='),
  setAccountPaneBounds: vi.fn(),
  setAccountPaneVisible: vi.fn(),
  closeWebview: vi.fn(),
  listProfiles: vi.fn(() => [{ id: 'profile-known1' }]),
}))
vi.mock('../../src/main/account-web/sign-in', () => ({
  runSignIn: acted.runSignIn, cancelSignIn: acted.cancelSignIn, clearWebSession: acted.clearWebSession,
  getSignInState: acted.getSignInState, detectAuthBrowsers: acted.detectAuthBrowsers, discardSignInRun: vi.fn(),
  isClaudeWebClearing: vi.fn(() => false),
}))
vi.mock('../../src/main/account-web/artifacts', () => ({ openArtifacts: acted.openArtifacts, closeArtifacts: acted.closeArtifacts }))
vi.mock('../../src/main/account-web/sign-in-link', () => ({ openSignInLink: acted.openSignInLink }))
vi.mock('../../src/main/account-web/claude-cli-auth', () => ({ readClaudeCliAuth: acted.readClaudeCliAuth, claudeAuthCommand: acted.claudeAuthCommand }))
vi.mock('../../src/main/account-web/session-store', () => ({
  viewFor: acted.viewFor, saveWebSession: acted.saveWebSession, removeWebSession: acted.removeWebSession,
  setAuthMethod: acted.setAuthMethod, setAuthBrowser: acted.setAuthBrowser, setWebSignInMode: acted.setWebSignInMode,
  getAuthMethod: acted.getAuthMethod, getAuthBrowser: acted.getAuthBrowser, getWebSignInMode: acted.getWebSignInMode,
  getWebSession: vi.fn(() => undefined), refreshWebSessionExpiry: vi.fn(() => false),
  claudeWebStoreIsNewer: () => false, NEWER_WEB_STORE_REASON: 'written by a newer version of the app',
}))
vi.mock('../../src/main/account-web/account-pane', () => ({
  openAccountPane: acted.openAccountPane, closeAccountPane: acted.closeAccountPane,
  closeAccountPanesForProfile: acted.closeAccountPanesForProfile, getAccountPaneState: acted.getAccountPaneState,
  reloadAccountPane: acted.reloadAccountPane, captureAccountPane: acted.captureAccountPane, setAccountPaneBounds: acted.setAccountPaneBounds,
  setAccountPaneVisible: acted.setAccountPaneVisible,
}))
vi.mock('../../src/main/account-profiles', () => ({ listProfiles: acted.listProfiles }))
/** Whether the computer's key store answers (browser-store/door.ts). */
const door = vi.hoisted(() => ({ open: true, during: null as null | (() => void) }))
vi.mock('../../src/main/browser-store/door', () => ({ openKeyStore: async () => { door.during?.(); return door.open ? 'open' : 'refused' }, keyDoorOpen: () => door.open }))
vi.mock('../../src/main/webview-manager', () => ({ closeWebview: acted.closeWebview }))

const { registerAccountWebHandlers } = await import('../../src/main/ipc/account-web-handlers')
const { IPC } = await import('../../src/shared/ipc-channels')
const { overTheApp } = await import('../../src/main/account-web/window-place')

const PROFILE = 'profile-known1'
const BOUNDS = { x: 0, y: 0, width: 100, height: 100 }
const REFUSED = { ok: false, error: 'refused: not the app window' }

/** One row per channel: a valid request, and the work it does once answered. */
const ROWS: Record<string, { args: unknown[]; does: () => unknown }> = {
  [IPC.ACCOUNT_WEB_WEB_STATUS]: { args: [PROFILE], does: () => acted.viewFor },
  [IPC.ACCOUNT_WEB_STATUS]: { args: [PROFILE], does: () => acted.readClaudeCliAuth },
  [IPC.ACCOUNT_WEB_SIGN_IN]: { args: [PROFILE], does: () => acted.runSignIn },
  [IPC.ACCOUNT_WEB_SIGN_IN_STATE]: { args: [], does: () => acted.getSignInState },
  [IPC.ACCOUNT_WEB_CANCEL]: { args: [PROFILE], does: () => acted.cancelSignIn },
  [IPC.ACCOUNT_WEB_SIGN_OUT]: { args: [PROFILE], does: () => acted.clearWebSession },
  [IPC.ACCOUNT_WEB_SET_AUTH_METHOD]: { args: [{ profileId: PROFILE, method: 'sso' }], does: () => acted.setAuthMethod },
  [IPC.ACCOUNT_WEB_SET_AUTH_BROWSER]: { args: [{ profileId: PROFILE, browser: 'chrome' }], does: () => acted.setAuthBrowser },
  [IPC.ACCOUNT_WEB_OPEN_ARTIFACTS]: { args: [PROFILE], does: () => acted.openArtifacts },
  [IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK]: { args: [{ profileId: PROFILE, url: 'https://claude.ai/oauth/authorize?x' }], does: () => acted.openSignInLink },
  [IPC.ACCOUNT_WEB_SET_SIGN_IN_MODE]: { args: [{ profileId: PROFILE, mode: 'internal-pane' }], does: () => acted.setWebSignInMode },
  [IPC.ACCOUNT_WEB_PANE_OPEN]: { args: [{ sessionId: 's1', profileId: PROFILE, bounds: BOUNDS }], does: () => acted.openAccountPane },
  [IPC.ACCOUNT_WEB_PANE_CLOSE]: { args: ['s1'], does: () => acted.closeAccountPane },
  [IPC.ACCOUNT_WEB_PANE_BOUNDS]: { args: [{ sessionId: 's1', bounds: BOUNDS }], does: () => acted.setAccountPaneBounds },
  [IPC.ACCOUNT_WEB_PANE_VISIBLE]: { args: [{ sessionId: 's1', visible: false }], does: () => acted.setAccountPaneVisible },
  [IPC.ACCOUNT_WEB_PANE_RELOAD]: { args: ['s1'], does: () => acted.reloadAccountPane },
  [IPC.ACCOUNT_WEB_PANE_CAPTURE]: { args: ['s1'], does: () => acted.captureAccountPane },
  [IPC.ACCOUNT_WEB_PANE_GET_STATE]: { args: ['s1'], does: () => acted.getAccountPaneState },
}

const mainFrame = { name: 'main' }
const webContents = { mainFrame, send: vi.fn() }
let destroyed = false
const win = { isDestroyed: () => destroyed, webContents }
let current: typeof win | null = win

const APP = { sender: webContents, senderFrame: mainFrame }
/** Every frame shape that is not the app window's main frame. */
const FOREIGN = notAppMainFrameEvents(webContents)

const allActed = () => Object.entries(acted).filter(([, fn]) => fn.mock.calls.length > 0).map(([k]) => k)

beforeEach(() => {
  handlers.clear()
  for (const fn of Object.values(acted)) fn.mockClear()
  logs.lines.length = 0
  destroyed = false
  door.open = true
  door.during = null
  current = win
  registerAccountWebHandlers(() => current as never)
})

const call = (ch: string, event: unknown) => handlers.get(ch)!(event, ...ROWS[ch].args)

describe('accountWeb:* answers only the app window', () => {
  it('every registered channel has a row here (a new channel cannot go unchecked)', () => {
    const registered = [...handlers.keys()].sort()
    expect(registered.length).toBeGreaterThan(0)
    expect(registered).toEqual(Object.keys(ROWS).sort())
  })

  it('(a) the app window main frame is answered, and the channel does its work', async () => {
    for (const ch of Object.keys(ROWS)) {
      for (const fn of Object.values(acted)) fn.mockClear()
      const res = await call(ch, APP)
      expect(res, ch).not.toEqual(REFUSED)
      expect((res as { ok?: boolean }).ok, ch).toBe(true)
      expect((ROWS[ch].does() as { mock: { calls: unknown[] } }).mock.calls.length, ch).toBeGreaterThan(0)
    }
    expect(logs.lines.filter((l) => l.includes('not the app window'))).toEqual([])
  })

  it('(b, c) any other sender or frame is refused and nothing is touched', async () => {
    for (const ch of Object.keys(ROWS)) {
      for (const [shape, event] of FOREIGN) {
        expect(await call(ch, event), `${ch} from ${shape}`).toEqual(REFUSED)
      }
    }
    expect(allActed()).toEqual([])
  })

  it('(d) a destroyed window, or no window at all, is refused and nothing is touched', async () => {
    for (const ch of Object.keys(ROWS)) {
      destroyed = true
      expect(await call(ch, APP), `${ch} with the window destroyed`).toEqual(REFUSED)
      destroyed = false
      current = null
      expect(await call(ch, APP), `${ch} while there is no window`).toEqual(REFUSED)
      current = win
    }
    expect(allActed()).toEqual([])
  })

  it('a refusal writes one log line, which carries no part of the request', async () => {
    for (const ch of Object.keys(ROWS)) {
      logs.lines.length = 0
      await call(ch, FOREIGN[0][1])
      expect(logs.lines.length, ch).toBe(1)
      expect(logs.lines[0], ch).toMatch(/not the app window/)
      expect(logs.lines[0], ch).not.toContain(PROFILE)
      expect(logs.lines[0], ch).not.toContain('s1')
    }
  })
})

describe('the pane and the artifacts window attach to the app window', () => {
  it('paneOpen attaches to the app window, never to the window the request names as its sender', async () => {
    const res = await call(IPC.ACCOUNT_WEB_PANE_OPEN, APP)
    expect(res).toEqual({ ok: true })
    expect(acted.openAccountPane).toHaveBeenCalledTimes(1)
    const [parent] = acted.openAccountPane.mock.calls[0] as unknown[]
    expect(parent).toBe(win)
    expect(parent).not.toBe(elsewhere)
  })

  it('paneOpen says the view is for a sign-in only for a boolean true', async () => {
    for (const [said, passed] of [[undefined, false], [true, true], ['true', false], [1, false], [false, false]] as const) {
      acted.openAccountPane.mockClear()
      await handlers.get(IPC.ACCOUNT_WEB_PANE_OPEN)!(APP, { sessionId: 's1', profileId: PROFILE, bounds: BOUNDS, ...(said === undefined ? {} : { forSignIn: said }) })
      expect((acted.openAccountPane.mock.calls[0] as unknown[])[4], String(said)).toBe(passed)
    }
  })

  it('the windows these handlers open stand over the app window', () => {
    Object.assign(win, { isMinimized: () => false, getBounds: () => ({ x: 100, y: 100, width: 1200, height: 800 }) })
    expect(overTheApp(1000, 820)).toMatchObject({ x: 200, y: 90 })
  })

  it('openArtifacts parents on the app window', async () => {
    const res = await call(IPC.ACCOUNT_WEB_OPEN_ARTIFACTS, APP)
    expect(res).toEqual({ ok: true })
    expect(acted.openArtifacts).toHaveBeenCalledTimes(1)
    const [, parent] = acted.openArtifacts.mock.calls[0] as unknown[]
    expect(parent).toBe(win)
    expect(parent).not.toBe(elsewhere)
  })
})

// Plan 2.1.3-beta.32 (L9.3): a sign-in tab's link reaches main with the
// account it signs in; only an account this computer holds may get a window.
describe('openSignInLink tells main whether the account is held here', () => {
  const ask = (profileId: string, url: unknown) => handlers.get(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK)!(APP, { profileId, url })
  it('a held account: known; another: not known; a request that does not parse: refused, nothing done', async () => {
    await ask(PROFILE, 'https://claude.ai/oauth/authorize?x')
    await ask('profile-other1', 'https://claude.ai/oauth/authorize?x')
    expect(acted.openSignInLink.mock.calls).toEqual([
      [PROFILE, 'https://claude.ai/oauth/authorize?x', expect.objectContaining({ known: true })],
      ['profile-other1', 'https://claude.ai/oauth/authorize?x', expect.objectContaining({ known: false })],
    ])
    acted.openSignInLink.mockClear()
    for (const bad of [{ profileId: '../x', url: 'https://claude.ai/' }, { profileId: PROFILE, url: '' }, { profileId: PROFILE, url: 'x'.repeat(9000) }, { profileId: PROFILE }]) {
      expect(await handlers.get(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK)!(APP, bad)).toEqual({ ok: false, error: 'invalid request' })
    }
    expect(acted.openSignInLink).not.toHaveBeenCalled()
  })

  // The fixer round's MAJOR 2: the account's sign-in window is the app
  // window's child, as the artifacts window is.
  it('parents the account\'s window on the app window, never on the window the request names as its sender', async () => {
    await ask(PROFILE, 'https://claude.ai/oauth/authorize?x')
    const [, , opts] = acted.openSignInLink.mock.calls[0] as unknown as [string, string, { parent?: unknown }]
    expect(opts.parent).toBe(win)
    expect(opts.parent).not.toBe(elsewhere)
  })

  // The fixer round's MINOR 5: the account's own sign-in method, from the
  // store, decides between its window and the system browser (SSO).
  it('hands main the held account\'s sign-in method from the store; an account not held reads none', async () => {
    acted.getAuthMethod.mockReturnValueOnce('sso')
    await ask(PROFILE, 'https://claude.ai/oauth/authorize?x')
    await ask('profile-other1', 'https://claude.ai/oauth/authorize?x')
    const calls = acted.openSignInLink.mock.calls as unknown as Array<[string, string, { method?: string }]>
    expect(calls[0][2].method).toBe('sso')
    expect(acted.getAuthMethod).toHaveBeenCalledExactlyOnceWith(PROFILE)
    expect(calls[1][2]).not.toHaveProperty('method')
  })
})

// The sign-in guard (owner, 12 Dec 2026): the door also takes the link of an
// account the provider registry holds, by its registry id; never both ids,
// never another key, and the same trust check.
describe('openSignInLink takes a registry account too, strictly', () => {
  const REG = 'acct-0123456789abcdef'
  const call = (args: unknown) => handlers.get(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK)!(APP, args)
  it('a registry account: its id, never a partition (known false, kind registry, no method read)', async () => {
    await call({ accountId: REG, url: 'https://auth.openai.com/device' })
    expect(acted.openSignInLink.mock.calls).toEqual([[REG, 'https://auth.openai.com/device', { known: false, kind: 'registry' }]])
    expect(acted.getAuthMethod).not.toHaveBeenCalled()
  })

  it('a sign-in tab on this computer: its profile with `local`, never its window (known false, kind local, no method read)', async () => {
    await call({ profileId: PROFILE, url: 'https://claude.ai/oauth/authorize?x', local: true })
    expect(acted.openSignInLink.mock.calls).toEqual([[PROFILE, 'https://claude.ai/oauth/authorize?x', { known: false, kind: 'local' }]])
    expect(acted.getAuthMethod).not.toHaveBeenCalled()
  })

  it('both ids, an extra key, a profile id as the registry id or the other way round: refused, nothing done', async () => {
    for (const bad of [
      { profileId: PROFILE, url: 'https://claude.ai/', local: false },
      { profileId: PROFILE, url: 'https://claude.ai/', local: 'yes' },
      { profileId: PROFILE, url: 'https://claude.ai/', local: true, kind: 'registry' },
      { accountId: REG, url: 'https://claude.ai/', local: true },
      { profileId: REG, url: 'https://claude.ai/', local: true },
      { profileId: PROFILE, accountId: REG, url: 'https://claude.ai/' },
      { profileId: PROFILE, url: 'https://claude.ai/', kind: 'registry' },
      { accountId: REG, url: 'https://claude.ai/', extra: 1 },
      { accountId: PROFILE, url: 'https://claude.ai/' },
      { profileId: REG, url: 'https://claude.ai/' },
      { accountId: 'acct-XYZ', url: 'https://claude.ai/' },
      { accountId: REG, url: '' },
      { accountId: REG },
      null,
      'https://claude.ai/',
    ]) {
      expect(await call(bad), JSON.stringify(bad)).toEqual({ ok: false, error: 'invalid request' })
    }
    expect(acted.openSignInLink).not.toHaveBeenCalled()
  })

  it('refused from anywhere but the app window, for a registry account too', async () => {
    for (const [shape, event] of FOREIGN) {
      expect(await handlers.get(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK)!(event, { accountId: REG, url: 'https://x.example/' }), shape).toEqual(REFUSED)
    }
    expect(acted.openSignInLink).not.toHaveBeenCalled()
  })

  it('a door that throws answers a refusal, with no link in the log', async () => {
    acted.openSignInLink.mockImplementationOnce(() => { throw new Error('https://claude.ai/oauth/authorize?secret=1') })
    expect(await call({ accountId: REG, url: 'https://auth.openai.com/x?secret=1' })).toEqual({ ok: false, error: 'the link did not open' })
    expect(logs.lines.some((l) => l.includes('secret'))).toBe(false)
  })
})

describe('the handlers are wired to the app window', () => {
  // Pinned from main's source (comments removed): a getter that resolved to
  // no window, or to the window of one moment, would refuse the app itself.
  it('the app registers them once, with its own getter, which reads the window on every call', () => {
    const src = mainIndexSource()
    expect(src.split('registerAccountWebHandlers(').length - 1).toBe(1)
    const at = src.indexOf('registerAccountWebHandlers(')
    expect(src.slice(at)).toMatch(/^registerAccountWebHandlers\(\s*getWindow\s*\)/)
    // The nearest getter before the call is the app's own, and nothing in
    // between assigns another.
    const def = src.lastIndexOf('const getWindow = () => mainWindow', at)
    expect(def).toBeGreaterThan(-1)
    expect(src.slice(def + 'const getWindow'.length, at)).not.toMatch(/\bgetWindow\s*=[^=>]/)
    expect(src).toMatch(/^let mainWindow\b/m)
  })
})

describe('the key store is asked before a sign-in window opens', () => {
  it('a sign-in and the artifacts window are refused when it gives no key', async () => {
    door.open = false
    for (const ch of [IPC.ACCOUNT_WEB_SIGN_IN, IPC.ACCOUNT_WEB_OPEN_ARTIFACTS]) {
      expect(await call(ch, APP), ch).toEqual({ ok: false, error: "This computer's key store did not answer, so the page stays closed." })
    }
    expect(acted.runSignIn).not.toHaveBeenCalled()
    expect(acted.openArtifacts).not.toHaveBeenCalled()
  })

  it('looks at the account again after the wait: one removed while the question stood gets no sign-in window', async () => {
    door.during = () => { acted.listProfiles.mockReturnValueOnce([]) }
    expect(await call(IPC.ACCOUNT_WEB_SIGN_IN, APP)).toEqual({ ok: false, error: 'unknown account' })
    expect(acted.runSignIn).not.toHaveBeenCalled()
  })

  it('looks at the account again after the wait: one removed while the question stood gets no artifacts window', async () => {
    door.during = () => { acted.listProfiles.mockReturnValueOnce([]) }
    expect(await call(IPC.ACCOUNT_WEB_OPEN_ARTIFACTS, APP)).toEqual({ ok: false, error: 'unknown account' })
    expect(acted.openArtifacts).not.toHaveBeenCalled()
  })
})
