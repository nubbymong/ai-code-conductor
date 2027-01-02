/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D11, place 2 of 3): the browser pane's door in main does not open an address that names the computer
 * it is read on for a tab on ANOTHER machine.
 *
 * The pane is a view of THIS computer's browser engine. An address such as localhost:3000 typed, clicked or pushed for a session on another
 * machine is that machine's dev server, not this computer's, so opening it here shows this computer's own service or nothing: the wrong
 * thing. MACU42 PR 1 gave the terminal's link door the rule (src/shared/terminal-link.ts isThisMachinesOwnAddress, decided from main's own
 * records of where a session runs); the pane's two doors (webview:open and webview:navigate) read the same rule and the same records, and
 * a refusal is the door's `false` (the same answer as a view that could not open), so nothing reaches the manager.
 *
 * What this holds, with the real handlers and the two real records mocked at their edge (the helper's record of its tabs, the saved
 * sessions):
 *  - an own address (any spelling the URL parser folds to localhost, 127/8, 0.0.0.0, [::1], a trailing dot, a decimal or short number, a
 *    name under .localhost, an IPv4 address inside an IPv6 one) for a session on a machine, by either record, opens and navigates nothing;
 *  - the same addresses for a session on this computer, and any other address for a session on a machine, go through as they did, with the
 *    normalised href;
 *  - a record that cannot be read refuses an own address (never opens it) and lets any other through;
 *  - a session neither record knows is read as on this computer, as the terminal's door reads it;
 *  - the channel for "is this reachable" (webview:check) has no session and is not changed: the window does not ask it for a tab on a machine.
 *
 * Red before the change: the doors took any http or https address for any session.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
  shell: { openExternal: vi.fn(() => Promise.resolve()) },
}))
const manager = {
  checkUrl: vi.fn(() => Promise.resolve({ reachable: true, status: 200 })),
  openWebview: vi.fn(() => Promise.resolve(true)),
  closeWebview: vi.fn(() => true),
  forgetWebviewProfile: vi.fn(),
  closeAllWebviews: vi.fn(),
  setWebviewBounds: vi.fn(),
  setWebviewVisible: vi.fn(),
  reloadWebview: vi.fn(),
  captureWebview: vi.fn(() => Promise.resolve(null)),
  navBackWebview: vi.fn(),
  navForwardWebview: vi.fn(),
  goHomeWebview: vi.fn(),
  navigateWebview: vi.fn(() => true),
  sweepLeftoverWebviewProfiles: vi.fn(() => Promise.resolve(0)),
}
vi.mock('../../../src/main/webview-manager', () => manager)
vi.mock('../../../src/main/account-web/account-pane', () => ({ closeAccountPane: vi.fn(), closeAllAccountPanes: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

// Main's two records, at their edge.
const records = vi.hoisted(() => ({
  helper: new Set<string>(),
  state: null as { sessions: Array<{ id: string; sessionType: 'local' | 'ssh' }> } | null,
  stateThrows: false,
}))
vi.mock('../../../src/main/remote-helper', () => ({ isRemoteHelperTab: (id: string) => records.helper.has(id) }))
vi.mock('../../../src/main/session-state', () => ({
  peekSessionState: () => {
    if (records.stateThrows) throw new Error('session-state.json did not parse')
    return records.state
  },
}))

const { registerWebviewHandlers } = await import('../../../src/main/ipc/webview-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')
registerWebviewHandlers(() => ({ id: 1 }) as never)

const call = (ch: string, ...args: unknown[]) => handlers.get(ch)!({}, ...args)
const BOUNDS = { x: 0, y: 0, width: 400, height: 300 }
const HERE = 'here-session'
const THERE = 'there-session'
const SAVED_THERE = 'saved-there-session'

beforeEach(() => {
  for (const f of Object.values(manager)) (f as ReturnType<typeof vi.fn>).mockClear()
  records.helper = new Set([THERE])
  records.state = { sessions: [{ id: HERE, sessionType: 'local' }, { id: SAVED_THERE, sessionType: 'ssh' }] }
  records.stateThrows = false
})

/** Every spelling of this computer's own address that main must read as one. */
const OWN = [
  'http://localhost:3000/',
  'http://LOCALHOST:3000/path?x=1',
  'http://localhost./',
  'https://localhost:8443/',
  'http://app.localhost:5173/',
  'http://127.0.0.1:3000/',
  'http://127.1/',
  'http://127.255.255.254:80/',
  'http://2130706433/',
  'http://0x7f000001/',
  'http://0.0.0.0:3000/',
  'http://[::1]:3000/',
  'http://[0:0:0:0:0:0:0:1]/',
  'http://[::]/',
  'http://[::ffff:127.0.0.1]:3000/',
]
/** Addresses of another computer, or ones that only look like this one's. */
const OTHER = [
  'https://example.com/',
  'http://192.168.1.20:3000/',
  'http://10.0.0.5/',
  'http://localhost.example.org/',
  'http://notlocalhost/',
  'https://example.com/localhost',
  'https://example.com/?next=http://localhost:3000',
]

describe('D11: webview:open and webview:navigate for a tab on another machine', () => {
  for (const [name, session] of [['the helper\'s record', THERE], ['the saved session\'s type', SAVED_THERE]] as const) {
    it(`an address of this computer's own opens nothing (${name})`, async () => {
      for (const url of OWN) {
        expect(await call(IPC.WEBVIEW_OPEN, session, url, BOUNDS), `open ${url}`).toBe(false)
        expect(await call(IPC.WEBVIEW_NAVIGATE, session, url), `navigate ${url}`).toBe(false)
      }
      expect(manager.openWebview).not.toHaveBeenCalled()
      expect(manager.navigateWebview).not.toHaveBeenCalled()
    })

    it(`any other address goes through as it did, with the normalised href (${name})`, async () => {
      for (const url of OTHER) {
        expect(await call(IPC.WEBVIEW_OPEN, session, url, BOUNDS), `open ${url}`).toBe(true)
        expect(await call(IPC.WEBVIEW_NAVIGATE, session, url), `navigate ${url}`).toBe(true)
      }
      expect(manager.openWebview).toHaveBeenCalledTimes(OTHER.length)
      expect(manager.navigateWebview).toHaveBeenCalledTimes(OTHER.length)
      expect(manager.navigateWebview).toHaveBeenLastCalledWith(session, new URL(OTHER[OTHER.length - 1]).href)
    })
  }

  it('a tab on this computer opens its own localhost, in every spelling', async () => {
    for (const url of OWN) {
      expect(await call(IPC.WEBVIEW_OPEN, HERE, url, BOUNDS), `open ${url}`).toBe(true)
      expect(await call(IPC.WEBVIEW_NAVIGATE, HERE, url), `navigate ${url}`).toBe(true)
    }
    expect(manager.openWebview).toHaveBeenCalledTimes(OWN.length)
    expect(manager.navigateWebview).toHaveBeenCalledTimes(OWN.length)
    expect(manager.openWebview.mock.calls[0]).toEqual([expect.anything(), HERE, new URL(OWN[0]).href, BOUNDS])
  })

  it('a session neither record knows is read as on this computer, as the terminal\'s door reads it', async () => {
    expect(await call(IPC.WEBVIEW_NAVIGATE, 'a-fresh-session', 'http://localhost:3000/')).toBe(true)
    expect(await call(IPC.WEBVIEW_OPEN, 'a-fresh-session', 'http://localhost:3000/', BOUNDS)).toBe(true)
  })

  it('a record that cannot be read refuses an own address and lets any other through', async () => {
    records.stateThrows = true
    expect(await call(IPC.WEBVIEW_NAVIGATE, HERE, 'http://localhost:3000/')).toBe(false)
    expect(await call(IPC.WEBVIEW_OPEN, HERE, 'http://127.0.0.1:3000/', BOUNDS)).toBe(false)
    expect(manager.navigateWebview).not.toHaveBeenCalled()
    expect(manager.openWebview).not.toHaveBeenCalled()
    expect(await call(IPC.WEBVIEW_NAVIGATE, HERE, 'https://example.com/')).toBe(true)
    expect(await call(IPC.WEBVIEW_OPEN, HERE, 'https://example.com/', BOUNDS)).toBe(true)
  })

  it('the helper\'s record alone is enough, and so is the saved type alone, while the other says nothing', async () => {
    records.state = null
    expect(await call(IPC.WEBVIEW_NAVIGATE, THERE, 'http://localhost:3000/')).toBe(false)
    records.helper = new Set()
    records.state = { sessions: [{ id: SAVED_THERE, sessionType: 'ssh' }] }
    expect(await call(IPC.WEBVIEW_NAVIGATE, SAVED_THERE, 'http://localhost:3000/')).toBe(false)
  })

  it('the gate that was there stays: a scheme that is not http or https, and a bad session id, never reach the manager', async () => {
    await expect(Promise.resolve().then(() => call(IPC.WEBVIEW_NAVIGATE, THERE, 'file:///etc/passwd'))).rejects.toThrow()
    await expect(Promise.resolve().then(() => call(IPC.WEBVIEW_NAVIGATE, 'a/../b', 'https://example.com/'))).rejects.toThrow()
    expect(manager.navigateWebview).not.toHaveBeenCalled()
  })

  it('webview:check has no session and is unchanged: it answers for any http or https address', async () => {
    expect(await call(IPC.WEBVIEW_CHECK, 'http://localhost:3000/')).toEqual({ reachable: true, status: 200 })
    expect(manager.checkUrl).toHaveBeenCalledTimes(1)
  })
})
