// #439/#475 — the pane's account VIEW: the invariants a mutation could break
// silently (same lesson as the artifacts-window tests: partition, sandbox,
// nav guards and teardown live in side-effecting code no pure test covers).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as vm from 'node:vm'

const createdViews: { opts: any; view: any }[] = []
const openedExternal: string[] = []
const partitions: Record<string, any> = {}
/** A load error the next view's first loadURL rejects with (the replaced-load tests). */
const FakeWebContentsViewLoad = { next: null as unknown }

function fakeSession(partition: string) {
  if (partitions[partition]) return partitions[partition]
  const ses = {
    partition,
    ua: 'FakeUA (KHTML, like Gecko) App/1 Chrome/1 Electron/1',
    getUserAgent() { return this.ua },
    setUserAgent(v: string) { this.ua = v },
    permissionRequestHandlers: [] as any[],
    setPermissionRequestHandler(fn: any) { this.permissionRequestHandlers.push(fn) },
    setPermissionCheckHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    sessionEvents: {} as Record<string, Function>,
    on(ev: string, fn: Function) { this.sessionEvents[ev] = fn },
    cookies: {
      listeners: [] as any[],
      get: vi.fn(async () => []),
      flushStore: vi.fn(async () => {}),
      on(_ev: string, fn: any) { this.listeners.push(fn) },
      removeListener(_ev: string, fn: any) { this.listeners = this.listeners.filter((f: any) => f !== fn) },
    },
  }
  partitions[partition] = ses
  return ses
}

/** Each view's webContents has its own id, as Electron's do. */
let nextWebContentsId = 6000

class FakeWebContentsView {
  webContents: any
  bounds: any = null
  constructor(public opts: any) {
    const handlers: Record<string, Function> = {}
    this.webContents = {
      id: nextWebContentsId++,
      handlers,
      destroyed: false,
      on: (ev: string, fn: Function) => { handlers[ev] = fn },
      setWindowOpenHandler: (fn: Function) => { handlers.__open = fn },
      loadURL: vi.fn(async () => { const e = FakeWebContentsViewLoad.next; FakeWebContentsViewLoad.next = null; if (e) throw e }),
      close() { this.destroyed = true },
      isDestroyed() { return this.destroyed },
      executeJavaScript: vi.fn(async () => null),
      currentUrl: 'https://claude.ai/artifacts',
      getURL() { return this.currentUrl },
      getTitle: () => 'Artifacts',
      navigationHistory: { canGoBack: () => false, canGoForward: () => false },
      reloadIgnoringCache: vi.fn(),
      capturePage: vi.fn(async () => ({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,c3RpbGw=' })),
    }
    createdViews.push({ opts, view: this })
  }
  setBounds(b: any) { this.bounds = b }
}

let nextWindowId = 1
class FakeParentWindow {
  id = nextWindowId++
  contentView = {
    children: [] as any[],
    addChildView: (v: any) => { this.contentView.children.push(v) },
    removeChildView: (v: any) => { this.contentView.children = this.contentView.children.filter((x) => x !== v) },
  }
  webContents = { send: vi.fn() }
  closedCb?: () => void
  once(ev: string, fn: () => void) { if (ev === 'closed') this.closedCb = fn }
  on(_ev: string, _fn: () => void) { /* noop */ }
  isDestroyed() { return false }
}

vi.mock('electron', () => ({
  BrowserWindow: class {},
  WebContentsView: FakeWebContentsView,
  shell: { openExternal: async (u: string) => { openedExternal.push(u) } },
  session: { fromPartition: (p: string) => fakeSession(p) },
}))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn() }))
/** The accounts whose saved session end was brought up to the live one. */
const followed: string[] = []
vi.mock('../../src/main/account-web/web-session-expiry', () => ({ refreshClaudeWebExpiry: async (id: string) => { followed.push(id) } }))
import * as logErrorOf from '../../src/main/debug-logger'
import { onWebSignedIn } from '../../src/main/account-web/signed-in'

/** In-memory session-store file so recording is observable without disk; it
 *  can be made unreadable, or given a set-aside copy beside it. */
const fake = { disk: null as unknown, unreadable: false, setAside: null as string | null }
vi.mock('../../src/main/channel-storage', () => ({
  readJsonFile: (_n: string, seed: () => unknown) => (fake.disk ?? seed()),
  writeJsonFile: (_n: string, v: unknown) => { fake.disk = JSON.parse(JSON.stringify(v)); return true },
  peekJsonFile: () => (fake.unreadable ? { kind: 'unreadable' } : fake.disk == null ? { kind: 'absent' } : { kind: 'ok', value: fake.disk }),
  quarantinedCopyOf: () => fake.setAside,
}))

const {
  openAccountPane,
  openCodexAccountPane,
  closeAccountPane,
  closeAccountPanesForProfile,
  closeAllAccountPanes,
  getAccountPaneState,
  captureAccountPane,
  setAccountPaneVisible,
} = await import('../../src/main/account-web/account-pane')
const { webPartitionForProfile } = await import('../../src/shared/account-web-session')
const { allowPartitionPermissions } = await import('../../src/main/account-web/partition-permissions')

const BOUNDS = { x: 0, y: 0, width: 800, height: 600 }

beforeEach(() => {
  // The module registry is per-import; close anything a prior test left open
  // BEFORE resetting the fakes it will unhook from.
  closeAllAccountPanes()
  createdViews.length = 0
  openedExternal.length = 0
  for (const k of Object.keys(partitions)) delete partitions[k]
  fake.disk = null
  fake.unreadable = false
  fake.setAside = null
})

describe('the account view', () => {
  it('opens on THAT ACCOUNT’S partition — never the pane’s throwaway one', () => {
    const win = new FakeParentWindow()
    expect(openAccountPane(win as never, 'sess-a', 'profile-p1a', BOUNDS).ok).toBe(true)
    expect(openAccountPane(win as never, 'sess-b', 'profile-p1b', BOUNDS).ok).toBe(true)
    const parts = createdViews.map((c) => c.opts.webPreferences.partition)
    expect(parts[0]).toBe(webPartitionForProfile('profile-p1a'))
    expect(parts[1]).toBe(webPartitionForProfile('profile-p1b'))
    expect(parts[0]).not.toBe(parts[1])
    expect(parts[0]).not.toContain('webview-')
  })

  it('is sandboxed with no bridge into the main process, denies permission REQUESTS but not CHECKS, and blocks downloads', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-c', 'profile-p1a', BOUNDS)
    const wp = createdViews[0].opts.webPreferences
    expect(wp.sandbox).toBe(true)
    expect(wp.contextIsolation).toBe(true)
    expect(wp.nodeIntegration).toBe(false)
    expect(wp.preload).toBeUndefined()
    const ses = partitions[webPartitionForProfile('profile-p1a')]
    // Active permission requests (camera/mic/etc.) denied…
    expect(ses.permissionRequestHandlers.length).toBeGreaterThan(0)
    const cb = vi.fn()
    ses.permissionRequestHandlers[0](null, 'media', cb)
    expect(cb).toHaveBeenCalledWith(false)
    // …through the partition's ONE handler (plan 2.1.3-beta.32 L9,
    // partition-permissions.ts): the sign-in link window's own grant holds
    // through it, and a webContents granted nothing gets nothing…
    const forget = allowPartitionPermissions(4242, () => true)
    try {
      const yes = vi.fn()
      ses.permissionRequestHandlers[0]({ id: 4242 }, 'clipboard-sanitized-write', yes, { requestingUrl: 'https://platform.claude.com/x' })
      expect(yes).toHaveBeenCalledWith(true)
      const no = vi.fn()
      ses.permissionRequestHandlers[0]({ id: 4243 }, 'clipboard-sanitized-write', no, { requestingUrl: 'https://claude.ai/' })
      expect(no).toHaveBeenCalledWith(false)
    } finally {
      forget()
    }
    // …and NO permission-CHECK handler: the request handler is the one place
    // the partition's permissions are decided (the artifacts window's
    // posture, not the throwaway partition's).
    expect(ses.setPermissionCheckHandler).not.toHaveBeenCalled()
    // Downloads blocked (the hardening step the account partition lacked).
    const dl = ses.sessionEvents['will-download']
    expect(typeof dl).toBe('function')
    const ev = { preventDefault: vi.fn() }
    dl(ev, { getURL: () => 'https://claude.ai/x.exe' })
    expect(ev.preventDefault).toHaveBeenCalled()
  })

  // Plan 2.1.3-beta.33 V4 (finding 1 of the beta.32 review): claude.ai's own
  // Copy buttons call navigator.clipboard.writeText, which asks the request
  // handler for `clipboard-sanitized-write`. The view's own webContents is
  // granted that, from exactly https://claude.ai, and nothing else, for as
  // long as the view lives.
  it('grants its own webContents a clipboard write from https://claude.ai only, and nothing else', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-cw', 'profile-p1a', BOUNDS)
    const own = createdViews[0].view.webContents
    const ses = partitions[webPartitionForProfile('profile-p1a')]
    const ask = (wc: unknown, permission: string, details: unknown): boolean => {
      const cb = vi.fn()
      ses.permissionRequestHandlers[ses.permissionRequestHandlers.length - 1](wc, permission, cb, details)
      return cb.mock.calls[0][0]
    }
    expect(ask(own, 'clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/chat/1', isMainFrame: true })).toBe(true)
    // Never a read, never another permission.
    expect(ask(own, 'clipboard-read', { requestingUrl: 'https://claude.ai/chat/1', isMainFrame: true })).toBe(false)
    expect(ask(own, 'media', { requestingUrl: 'https://claude.ai/', isMainFrame: true })).toBe(false)
    expect(ask(own, 'geolocation', { requestingUrl: 'https://claude.ai/', isMainFrame: true })).toBe(false)
    // Never another origin (an identity provider's page while signed out
    // included), never a look-alike or a suffix match.
    for (const url of ['http://claude.ai/', 'https://claude.ai.example/', 'https://xclaude.ai/', 'https://www.claude.ai/', 'https://login.microsoftonline.com/x', 'https://platform.claude.com/oauth/code/callback?code=x']) {
      expect(ask(own, 'clipboard-sanitized-write', { requestingUrl: url, isMainFrame: true }), url).toBe(false)
    }
    // A sub-frame of another origin (an embed in the claude.ai page), and a
    // request that names no URL of its own, are refused.
    expect(ask(own, 'clipboard-sanitized-write', { requestingUrl: 'https://challenges.example/turnstile', isMainFrame: false })).toBe(false)
    expect(ask(own, 'clipboard-sanitized-write', { isMainFrame: false })).toBe(false)
    // Another webContents on the partition: nothing.
    expect(ask({ id: 4243 }, 'clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/' })).toBe(false)
  })

  it('ends that grant when the view closes, and when its open fails half-way', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-cx', 'profile-p1a', BOUNDS)
    const own = createdViews[0].view.webContents
    const ses = partitions[webPartitionForProfile('profile-p1a')]
    const ask = (wc: unknown): boolean => {
      const cb = vi.fn()
      ses.permissionRequestHandlers[ses.permissionRequestHandlers.length - 1](wc, 'clipboard-sanitized-write', cb, { requestingUrl: 'https://claude.ai/' })
      return cb.mock.calls[0][0]
    }
    expect(ask(own)).toBe(true)
    expect(closeAccountPane('sess-cx')).toBe(true)
    expect(ask(own)).toBe(false)
    // An open that throws after the view was made (here: placing it) leaves
    // no grant behind for the view it threw away.
    const place = FakeWebContentsView.prototype.setBounds
    FakeWebContentsView.prototype.setBounds = function () { throw new Error('the view is gone') }
    try {
      expect(openAccountPane(win as never, 'sess-cy', 'profile-p1a', BOUNDS).ok).toBe(false)
    } finally {
      FakeWebContentsView.prototype.setBounds = place
    }
    const thrownAway = createdViews[1].view.webContents
    expect(thrownAway.destroyed).toBe(true)
    expect(ask(thrownAway)).toBe(false)
  })

  it('never stacks two pane views on one window (the arbiter): a second account view detaches the first', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-a1', 'profile-p1a', BOUNDS)
    expect(win.contentView.children).toHaveLength(1)
    openAccountPane(win as never, 'sess-a2', 'profile-p1b', BOUNDS)
    // Two entries, but only ONE view attached — no overlay/clickjack surface.
    expect(win.contentView.children).toHaveLength(1)
    expect(win.contentView.children[0]).toBe(createdViews[1].view)
    closeAccountPane('sess-a1'); closeAccountPane('sess-a2')
  })

  it('refuses to record when the VIEW is not on claude.ai (a page reached via any nav gap cannot answer as the account)', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-inj', 'profile-inj1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-inj1')]
    const view = createdViews[0].view
    const flush = () => new Promise((r) => setTimeout(r, 0))
    await flush()
    // The pane is parked on a hostile origin; the page would happily answer an
    // attacker email, but recording is gated on the current URL.
    view.webContents.currentUrl = 'https://evil.example/landing'
    view.webContents.executeJavaScript.mockResolvedValue('attacker@evil.example')
    ses.cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush(); await flush(); await flush()
    const stored = ((fake.disk as { sessions?: unknown[] } | null)?.sessions ?? [])
    // A record may exist (the cookie is real), but it never carries the
    // attacker email the off-claude.ai page tried to inject.
    for (const r of stored as Array<{ accountEmail: string | null }>) {
      expect(r.accountEmail).not.toBe('attacker@evil.example')
    }
    closeAccountPane('sess-inj')
  })

  it('recalls the view to the account start page when the session goes live while parked OFF claude.ai (A1)', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-recall', 'profile-recall1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-recall1')]
    const view = createdViews[0].view
    const flush = () => new Promise((r) => setTimeout(r, 0))
    await flush() // authed=false confirmed
    view.webContents.loadURL.mockClear()
    // Parked on an attacker origin (an IdP hop / open-redirect the pre-auth rule
    // allowed), the session then goes live on the shared partition.
    view.webContents.currentUrl = 'https://evil.example/landing'
    ses.cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush(); await flush()
    // The session-bearing view must not sit on the attacker origin — recalled.
    expect(view.webContents.loadURL).toHaveBeenCalledWith('https://claude.ai/artifacts')
    closeAccountPane('sess-recall')
  })

  it('recalls the view even when the cookie lands mid-navigation (getURL still on claude.ai at the edge)', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-midnav', 'profile-midnav1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-midnav1')]
    const view = createdViews[0].view
    const flush = () => new Promise((r) => setTimeout(r, 0))
    await flush() // authed=false
    // The cookie lands while a nav to the attacker origin is still PENDING:
    // getURL() is still the committed claude.ai URL, so the edge check would
    // have skipped a false->true-gated recall.
    view.webContents.loadURL.mockClear()
    ses.cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    ses.cookies.listeners[0](null, { name: 'sessionKey' }) // authed -> true, still on claude.ai
    await flush(); await flush()
    expect(view.webContents.loadURL).not.toHaveBeenCalled() // nothing to recall yet
    // The pending nav now commits off-site; the next refresh (a did-navigate)
    // sees authed already true AND off-claude.ai — the recall is NOT edge-gated.
    view.webContents.currentUrl = 'https://evil.example/landing'
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush(); await flush()
    expect(view.webContents.loadURL).toHaveBeenCalledWith('https://claude.ai/artifacts')
    closeAccountPane('sess-midnav')
  })

  // #817: before its first page is committed the view's address is empty, which reads as off its
  // service, so every cookie that came with that page loaded the start page again.
  it('a view that has committed no page yet is not sent to its start page again by the cookies that page brings (#817)', async () => {
    const win = new FakeParentWindow()
    fakeSession(webPartitionForProfile('profile-blank1')).cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    openAccountPane(win as never, 'sess-blank', 'profile-blank1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-blank1')]
    const view = createdViews[0].view
    view.webContents.currentUrl = ''
    const flush = () => new Promise((r) => setTimeout(r, 0))
    await flush(); await flush()
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush(); await flush()
    expect(view.webContents.loadURL.mock.calls.map((c: unknown[]) => c[0])).toEqual(['https://claude.ai/artifacts'])
    closeAccountPane('sess-blank')
  })

  it('a first committed page that is off the service is still sent back', async () => {
    vi.useFakeTimers()
    try {
      const win = new FakeParentWindow()
      fakeSession(webPartitionForProfile('profile-first1')).cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
      openAccountPane(win as never, 'sess-first', 'profile-first1', BOUNDS)
      const view = createdViews[0].view
      view.webContents.currentUrl = ''
      await vi.advanceTimersByTimeAsync(0)
      view.webContents.loadURL.mockClear()
      view.webContents.currentUrl = 'https://evil.example/landing'
      view.webContents.handlers['did-navigate']()
      await vi.advanceTimersByTimeAsync(250)
      expect(view.webContents.loadURL).toHaveBeenCalledWith('https://claude.ai/artifacts')
      closeAccountPane('sess-first')
    } finally {
      vi.useRealTimers()
    }
  })

  it('guards the MAIN frame only — a cross-origin sub-frame (Turnstile/Stripe) is left to same-origin policy, never handed to the OS', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-frame', 'profile-p1a', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-p1a')]
    const nav = createdViews[0].view.webContents.handlers['will-navigate'] as (e: { preventDefault: () => void; isMainFrame?: boolean }, url: string) => void
    // Sign in so an off-site main-frame nav would go external.
    ses.cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0))
    openedExternal.length = 0

    // A cross-origin https SUB-frame (isMainFrame:false): NOT prevented, NOT
    // sent to the OS browser — an iframe must not be able to launch OS tabs.
    const sub = { preventDefault: vi.fn(), isMainFrame: false }
    nav(sub, 'https://challenges.cloudflare.com/turnstile/x')
    expect(sub.preventDefault).not.toHaveBeenCalled()
    expect(openedExternal).toHaveLength(0)

    // A NON-https sub-frame is still refused (scheme parity), but never external.
    const badSub = { preventDefault: vi.fn(), isMainFrame: false }
    nav(badSub, 'file:///C:/secrets')
    expect(badSub.preventDefault).toHaveBeenCalled()
    expect(openedExternal).toHaveLength(0)

    // A MAIN-frame off-site nav IS handed to the OS browser (one tab, gestured:
    // the user's click in the view comes first).
    const main = { preventDefault: vi.fn(), isMainFrame: true }
    createdViews[0].view.webContents.handlers['before-mouse-event']?.({ preventDefault() {} }, { type: 'mouseDown', button: 'left', x: 1, y: 1 })
    nav(main, 'https://example.com/paper')
    expect(main.preventDefault).toHaveBeenCalled()
    expect(openedExternal).toEqual(['https://example.com/paper'])
    closeAccountPane('sess-frame')
  })

  it('a slower earlier cookie read cannot clobber a newer one (A8 generation guard)', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-seq', 'profile-seq1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-seq1')]
    const flush = () => new Promise((r) => setTimeout(r, 0))
    await flush()
    // read #1 (issued first) resolves LAST with an empty jar; read #2 resolves
    // first with the live cookie. The stale empty result must not win.
    let resolve1: (v: unknown) => void = () => {}
    ses.cookies.get.mockImplementationOnce(() => new Promise((r) => { resolve1 = r }))
    ses.cookies.get.mockResolvedValueOnce([{ name: 'sessionKey', expirationDate: 4102444800 }])
    // fire two refreshes: the first hangs, the second (newer seq) resolves.
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush()
    resolve1([]) // the stale read finally returns "no cookie"
    await flush(); await flush()
    // authed stayed true (the newer read won); an off-site nav is now external.
    const nav = createdViews[0].view.webContents.handlers['will-navigate'] as (e: { preventDefault: () => void }, url: string) => void
    const off = { preventDefault: vi.fn() }
    nav(off, 'https://example.com/x')
    expect(off.preventDefault).toHaveBeenCalled() // external, not allowed in-view
    closeAccountPane('sess-seq')
  })

  it('a crashed view is evicted and the renderer told to leave account mode', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-crash', 'profile-p1a', BOUNDS)
    expect(getAccountPaneState('sess-crash')).not.toBeNull()
    createdViews[0].view.webContents.handlers['render-process-gone']()
    expect(getAccountPaneState('sess-crash')).toBeNull()
    // The renderer got a PANE_CLOSED for this session.
    const sent = (win.webContents.send as any).mock.calls.map((c: any[]) => c[1])
    expect(sent.some((p: any) => p?.sessionId === 'sess-crash')).toBe(true)
  })

  it('refuses a malformed profile id or session id, creating nothing', () => {
    const win = new FakeParentWindow()
    expect(openAccountPane(win as never, 'sess-d', '../evil', BOUNDS).ok).toBe(false)
    expect(openAccountPane(win as never, 'a/../b', 'profile-p1a', BOUNDS).ok).toBe(false)
    expect(createdViews).toHaveLength(0)
  })

  const flushNav = () => new Promise((r) => setTimeout(r, 0))

  it('wires the nav guard: non-https prevented; claude.ai allowed; unknown fails closed; confirmed-signed-out allows the IdP hop; post-auth off-site → external', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-nav', 'profile-nav1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-nav1')]
    const nav = createdViews[0].view.webContents.handlers['will-navigate'] as (e: { preventDefault: () => void }, url: string) => void
    expect(nav).toBeDefined()

    const blocked = { preventDefault: vi.fn() }
    nav(blocked, 'file:///C:/secrets')
    expect(blocked.preventDefault).toHaveBeenCalled()

    const allowed = { preventDefault: vi.fn() }
    nav(allowed, 'https://claude.ai/login')
    expect(allowed.preventDefault).not.toHaveBeenCalled()

    // authed=null (first read may still be in flight): off-site FAILS CLOSED.
    const unknownIdp = { preventDefault: vi.fn() }
    nav(unknownIdp, 'https://login.microsoftonline.com/x')
    expect(unknownIdp.preventDefault).toHaveBeenCalled()

    // Once the first read confirms NO cookie (authed=false), the IdP hop opens.
    ses.cookies.get.mockResolvedValue([])
    await flushNav()
    const idp = { preventDefault: vi.fn() }
    nav(idp, 'https://login.microsoftonline.com/x')
    expect(idp.preventDefault).not.toHaveBeenCalled()
    expect(openedExternal).toHaveLength(0)

    // Signed in (authed=true): an off-site link the user clicks is handed to the real browser.
    ses.cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flushNav(); await flushNav()
    const offsite = { preventDefault: vi.fn() }
    createdViews[0].view.webContents.handlers['before-mouse-event']?.({ preventDefault() {} }, { type: 'mouseDown', button: 'left', x: 1, y: 1 })
    nav(offsite, 'https://example.com/paper')
    expect(offsite.preventDefault).toHaveBeenCalled()
    expect(openedExternal).toContain('https://example.com/paper')
    closeAccountPane('sess-nav')
  })

  it('sign-out tears down every pane for that profile and detaches the native view', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-t1', 'profile-teardown', BOUNDS)
    openAccountPane(win as never, 'sess-t2', 'profile-teardown', BOUNDS)
    // The arbiter keeps ONE view attached per window — opening t2 detached t1 —
    // but both entries are tracked and both are torn down.
    expect(win.contentView.children).toHaveLength(1)
    expect(getAccountPaneState('sess-t1')).not.toBeNull()
    expect(getAccountPaneState('sess-t2')).not.toBeNull()
    closeAccountPanesForProfile('profile-teardown')
    expect(win.contentView.children).toHaveLength(0)
    expect(getAccountPaneState('sess-t1')).toBeNull()
    expect(getAccountPaneState('sess-t2')).toBeNull()
    expect(createdViews.every((c) => c.view.webContents.destroyed)).toBe(true)
    // The cookie listeners went with them — no leak on the shared partition.
    expect(partitions[webPartitionForProfile('profile-teardown')].cookies.listeners).toHaveLength(0)
  })

  it('replaces the view when the SAME session switches account', () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-sw', 'profile-p1a', BOUNDS)
    openAccountPane(win as never, 'sess-sw', 'profile-p1b', BOUNDS)
    expect(win.contentView.children).toHaveLength(1)
    expect(getAccountPaneState('sess-sw')?.profileId).toBe('profile-p1b')
    expect(createdViews[0].view.webContents.destroyed).toBe(true)
    closeAccountPane('sess-sw')
  })
})

describe('sign-in recording from the pane', () => {
  const SESSION_COOKIE = [{ name: 'sessionKey', expirationDate: 4102444800 }]
  const flush = () => new Promise((r) => setTimeout(r, 0))
  const storedSessions = () => ((fake.disk as { sessions?: unknown[] } | null)?.sessions ?? [])

  it('records the session — with the email — once the cookie lands while the pane is open', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-rec', 'profile-rec1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-rec1')]
    const view = createdViews[0].view
    await flush() // initial refreshAuthed: no cookie -> authed false
    ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    view.webContents.executeJavaScript.mockResolvedValue('me@example.com')
    // The partition cookie watch is the sign-in detector.
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush(); await flush(); await flush()
    const rec = storedSessions()[0] as { profileId: string; accountEmail: string; origin: string } | undefined
    expect(rec).toBeDefined()
    expect(rec!.profileId).toBe('profile-rec1')
    expect(rec!.accountEmail).toBe('me@example.com')
    expect(rec!.origin).toBe('in-pane')
    // Electron 44 can lose a cookie set just before a quit: the partition writes it now (#816).
    expect(ses.cookies.flushStore).toHaveBeenCalledTimes(1)
    closeAccountPane('sess-rec')
  })

  it('an in-flight recording refuses to write after the pane closed (the sign-out race)', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-race', 'profile-race1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-race1')]
    const view = createdViews[0].view
    await flush()
    ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    // The email read hangs until AFTER the close — the exact window in which
    // in-app-sign-in.ts documents the record-over-empty-partition failure.
    let resolveEmail: (v: string) => void = () => {}
    view.webContents.executeJavaScript.mockImplementation(() => new Promise((r) => { resolveEmail = r }))
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush()
    closeAccountPane('sess-race')
    resolveEmail('too@late.example')
    await flush(); await flush()
    expect(storedSessions()).toHaveLength(0)
  })

  it('refuses to write when the recheck finds the cookie already gone', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-gone', 'profile-gone1', BOUNDS)
    const ses = partitions[webPartitionForProfile('profile-gone1')]
    const view = createdViews[0].view
    await flush()
    ses.cookies.get.mockResolvedValueOnce(SESSION_COOKIE) // the transition read
    view.webContents.executeJavaScript.mockResolvedValue('me@example.com')
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    // Every later read (the recheck) sees an emptied partition.
    ses.cookies.get.mockResolvedValue([])
    await flush(); await flush(); await flush()
    expect(storedSessions()).toHaveLength(0)
    expect(ses.cookies.flushStore).not.toHaveBeenCalled()
    closeAccountPane('sess-gone')
  })

  it('a sign-in again, over a record that has its email, whose page does not give it in time, still writes the cookies at once (#816)', async () => {
    // The record is kept as it is (it is not clobbered with a null email), but the
    // cookies of this new sign-in are in the partition's memory and Electron 44
    // can lose them in a quit: the early return must not skip the flush.
    fake.disk = { schemaVersion: 4, sessions: [{ profileId: 'profile-again1', accountEmail: 'old@example.com', acquiredAt: 1, expiresAt: null, origin: 'in-pane' }], authMethods: {}, authBrowsers: {}, webSignInModes: {} }
    vi.useFakeTimers()
    try {
      const win = new FakeParentWindow()
      openAccountPane(win as never, 'sess-again', 'profile-again1', BOUNDS)
      const ses = partitions[webPartitionForProfile('profile-again1')]
      const view = createdViews[0].view
      await vi.advanceTimersByTimeAsync(0) // initial refreshAuthed: no cookie -> authed false
      ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
      view.webContents.executeJavaScript.mockResolvedValue(null) // the page never gives the email
      ses.cookies.listeners[0](null, { name: 'sessionKey' })
      await vi.advanceTimersByTimeAsync(10_000) // past the 4 s the email is waited for
      const rec = storedSessions()[0] as { accountEmail: string | null } | undefined
      expect(rec?.accountEmail).toBe('old@example.com')
      expect(ses.cookies.flushStore).toHaveBeenCalledTimes(1)
      closeAccountPane('sess-again')
    } finally {
      vi.useRealTimers()
    }
  })
})

// #910: a sign-in made in this view ends with a word to the renderer (a pane
// opened for it closes) and to the accounts (an inactive one is active again).
describe('a sign-in made in the account view, done', () => {
  const SESSION_COOKIE = [{ name: 'sessionKey', expirationDate: 4102444800 }]
  const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)) }
  const told: Array<{ owner: unknown; email: string | null }> = []
  let answer: 'own' | 'other' | 'unknown' = 'own'
  beforeEach(() => {
    told.length = 0
    answer = 'own'
    onWebSignedIn((owner, email) => { told.push({ owner, email }); return answer })
  })
  afterEach(() => onWebSignedIn(null))
  const prior = (profileId: string) => ({ schemaVersion: 4, sessions: [{ profileId, accountEmail: 'old@example.com', acquiredAt: 1, expiresAt: null, origin: 'in-pane' }], authMethods: {}, authBrowser: {} })
  const open = async (sessionId: string, profileId: string, cookies: unknown[] = [], forSignIn = false) => {
    const win = new FakeParentWindow()
    const ses = fakeSession(webPartitionForProfile(profileId))
    ses.cookies.get.mockResolvedValue(cookies)
    openAccountPane(win as never, sessionId, profileId, BOUNDS, forSignIn)
    const wc = createdViews.at(-1)!.view.webContents
    wc.executeJavaScript.mockResolvedValue('me@example.com')
    await flush()
    const states = () => (win.webContents.send as unknown as { mock: { calls: any[][] } }).mock.calls.filter((c) => c[0] === 'accountWeb:paneState').map((c) => c[1])
    const change = async (domain: string, cause: string, removed = false) => { ses.cookies.listeners[0](null, { name: 'sessionKey', domain }, cause, removed); await flush() }
    /** The view commits a page. */
    const moved = async (url: string) => { wc.currentUrl = url; wc.handlers['did-navigate'](); await flush() }
    /** The pane's open again, on the view that is there: same window, session and account. */
    const again = async (forSignIn = true) => { openAccountPane(win as never, sessionId, profileId, BOUNDS, forSignIn); await flush() }
    return { ses, wc, states, change, moved, again, written: (removed = false) => change('.claude.ai', 'explicit', removed) }
  }
  const done = (p: { states: () => Array<{ signInDone?: true }> }) => p.states().some((s) => s.signInDone === true)

  it('signed out, then signed in: said once the record is written, with the email', async () => {
    const p = await open('sess-in1', 'profile-in1')
    expect(p.states().at(-1)).not.toHaveProperty('signInDone')
    p.ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    await p.written()
    expect(told).toEqual([{ owner: { profileId: 'profile-in1' }, email: 'me@example.com' }])
    expect(p.states().at(-1)).toEqual({ sessionId: 'sess-in1', profileId: 'profile-in1', authed: true, email: 'me@example.com', signInDone: true })
    // Later writes of the same session's cookie are no sign-in.
    await p.written()
    expect(told).toHaveLength(1)
    closeAccountPane('sess-in1')
  })

  it('over an older session: its cookie never went, the sign-in page and the new cookie say it', async () => {
    fake.disk = prior('profile-in2')
    const p = await open('sess-in2', 'profile-in2', SESSION_COOKIE)
    p.wc.currentUrl = 'https://claude.ai/login?returnTo=%2Fartifacts'
    p.wc.handlers['did-navigate']()
    await flush()
    expect(told).toEqual([])
    p.wc.currentUrl = 'https://claude.ai/new'
    await p.written()
    expect(told).toEqual([{ owner: { profileId: 'profile-in2' }, email: 'me@example.com' }])
    expect(p.states().at(-1)).toMatchObject({ authed: true, signInDone: true })
    closeAccountPane('sess-in2')
  })

  it('a view that opens signed in is no sign-in, whatever its cookie does; nor is the sign-in page alone, or a cookie that goes', async () => {
    fake.disk = prior('profile-in3')
    const p = await open('sess-in3', 'profile-in3', SESSION_COOKIE)
    await p.written()
    p.wc.currentUrl = 'https://claude.ai/login'
    p.wc.handlers['did-navigate-in-page']()
    await p.written(true)
    expect(told).toEqual([])
    expect(p.states().some((s: { signInDone?: true }) => s.signInDone)).toBe(false)
    closeAccountPane('sess-in3')
  })

  it('the sign-in page left for another page: the same cookie written again later is no sign-in', async () => {
    fake.disk = prior('profile-in6')
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000_000)
    try {
      const p = await open('sess-in6', 'profile-in6', SESSION_COOKIE)
      await p.moved('https://claude.ai/login')
      await p.moved('https://claude.ai/new')
      clock.mockReturnValue(1_000_000 + 5_001)
      await p.written()
      // Not when another page of the service follows, either.
      await p.moved('https://claude.ai/chat/1')
      await p.written()
      expect(told).toEqual([])
      expect(done(p)).toBe(false)
      closeAccountPane('sess-in6')
    } finally {
      clock.mockRestore()
    }
  })

  it('a write right after the view moved on still counts, and so does a write before it moved', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(2_000_000)
    try {
      fake.disk = prior('profile-in7')
      const after = await open('sess-in7', 'profile-in7', SESSION_COOKIE)
      await after.moved('https://claude.ai/login')
      await after.moved('https://claude.ai/new')
      clock.mockReturnValue(2_000_000 + 5_000)
      await after.written()
      expect(told).toHaveLength(1)
      expect(done(after)).toBe(true)
      closeAccountPane('sess-in7')

      told.length = 0
      fake.disk = prior('profile-in8')
      const before = await open('sess-in8', 'profile-in8', SESSION_COOKIE)
      await before.moved('https://claude.ai/login')
      await before.written()
      await before.moved('https://claude.ai/new')
      expect(told).toHaveLength(1)
      expect(done(before)).toBe(true)
      closeAccountPane('sess-in8')
    } finally {
      clock.mockRestore()
    }
  })

  it('what was said is taken back on a sign-out: a signed-out view says no sign-in was made in it', async () => {
    const p = await open('sess-out', 'profile-out')
    p.ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    await p.written()
    expect(p.states().at(-1)).toMatchObject({ authed: true, signInDone: true })
    p.ses.cookies.get.mockResolvedValue([])
    await p.written(true)
    expect(p.states().at(-1)).toMatchObject({ authed: false })
    expect(p.states().at(-1)).not.toHaveProperty('signInDone')
    closeAccountPane('sess-out')
  })

  it('only the service\'s own cookie, changed in value, is a sign-in', async () => {
    fake.disk = prior('profile-in9')
    const p = await open('sess-in9', 'profile-in9', SESSION_COOKIE)
    await p.moved('https://claude.ai/login')
    for (const domain of ['example.com', '.example.com', 'claude.ai.example.com', 'api.claude.ai']) await p.change(domain, 'explicit')
    await p.change('.claude.ai', 'inserted-no-change-overwrite')
    await p.change('claude.ai', 'inserted-no-value-change-overwrite')
    expect(told).toEqual([])
    expect(done(p)).toBe(false)
    await p.change('claude.ai', 'inserted')
    expect(told).toHaveLength(1)
    closeAccountPane('sess-in9')
  })

  it('opened for a sign-in over a session that is still there: the account\'s own email counts', async () => {
    fake.disk = prior('profile-ina')
    const p = await open('sess-ina', 'profile-ina', SESSION_COOKIE, true)
    expect(told).toEqual([{ owner: { profileId: 'profile-ina' }, email: 'me@example.com' }])
    expect(p.states().at(-1)).toMatchObject({ authed: true, signInDone: true })
    // Once: a later write of the cookie is no second sign-in.
    await p.written()
    expect(told).toHaveLength(1)
    closeAccountPane('sess-ina')
  })

  it.each(['other', 'unknown'] as const)('opened for a sign-in over a session whose email is %s to the account: the view stays for the sign-in', async (match) => {
    answer = match
    const id = `profile-inb${match}`
    fake.disk = prior(id)
    const p = await open(`sess-inb${match}`, id, SESSION_COOKIE, true)
    expect(done(p)).toBe(false)
    // The user then signs in: that one counts.
    answer = 'own'
    await p.moved('https://claude.ai/login')
    await p.written()
    expect(done(p)).toBe(true)
    closeAccountPane(`sess-inb${match}`)
  })

  it('opened for a sign-in over a session whose email is not read: nothing is told', async () => {
    fake.disk = prior('profile-inc')
    vi.useFakeTimers()
    try {
      const win = new FakeParentWindow()
      const ses = fakeSession(webPartitionForProfile('profile-inc'))
      ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
      openAccountPane(win as never, 'sess-inc', 'profile-inc', BOUNDS, true)
      createdViews.at(-1)!.view.webContents.executeJavaScript.mockResolvedValue(null)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(told).toEqual([])
      expect((win.webContents.send as unknown as { mock: { calls: any[][] } }).mock.calls.some((c) => c[1]?.signInDone === true)).toBe(false)
      closeAccountPane('sess-inc')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a session found with no record of it is read as a sign-in made here', async () => {
    const p = await open('sess-ind', 'profile-ind', SESSION_COOKIE)
    expect(told).toEqual([{ owner: { profileId: 'profile-ind' }, email: 'me@example.com' }])
    expect(done(p)).toBe(true)
    closeAccountPane('sess-ind')
  })

  it.each([
    ['cannot be read', () => { fake.unreadable = true }],
    ['has a set-aside copy beside it', () => { fake.setAside = 'account-web-sessions.json.corrupt-1' }],
  ])('a session found while the record list %s is not read as a sign-in made here', async (_what, arrange) => {
    arrange()
    const p = await open('sess-ine', 'profile-ine', SESSION_COOKIE)
    expect(told).toEqual([])
    expect(done(p)).toBe(false)
    closeAccountPane('sess-ine')
  })

  /** A view opened for a sign-in over a session that is still there, whose
   *  email is not read at first; `pages` more pages are committed like that. */
  const openWithNoEmail = async (sessionId: string, profileId: string, pages: number) => {
    fake.disk = prior(profileId)
    const win = new FakeParentWindow()
    fakeSession(webPartitionForProfile(profileId)).cookies.get.mockResolvedValue(SESSION_COOKIE)
    openAccountPane(win as never, sessionId, profileId, BOUNDS, true)
    const wc = createdViews.at(-1)!.view.webContents
    wc.executeJavaScript.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(10_000)
    const nextPage = async () => { wc.handlers['did-navigate'](); await vi.advanceTimersByTimeAsync(10_000) }
    for (let i = 0; i < pages; i++) await nextPage()
    const done = () => (win.webContents.send as unknown as { mock: { calls: any[][] } }).mock.calls.some((c) => c[1]?.signInDone === true)
    return { win, wc, nextPage, done }
  }

  it.each([
    [0, 'the second read still counts', true],
    [3, 'the fifth and last read still counts', true],
    [4, 'there is no sixth read', false],
  ])('opened for a sign-in, %i more pages with no email: %s', async (pages, _read, counts) => {
    vi.useFakeTimers()
    try {
      const p = await openWithNoEmail('sess-inf', 'profile-inf', pages)
      expect(told).toEqual([])
      p.wc.executeJavaScript.mockResolvedValue('me@example.com')
      await p.nextPage()
      expect(told).toEqual(counts ? [{ owner: { profileId: 'profile-inf' }, email: 'me@example.com' }] : [])
      expect(p.done()).toBe(counts)
      closeAccountPane('sess-inf')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['as it opened', [] as string[]],
    ['that has left the sign-in page', ['https://claude.ai/login', 'https://claude.ai/new']],
  ])('a sign-in asked of an open view %s: read at once, as a view opened for one', async (_which, pages) => {
    fake.disk = prior('profile-ask')
    const p = await open('sess-ask', 'profile-ask', SESSION_COOKIE)
    for (const url of pages) await p.moved(url)
    // A reopen that asks nothing reads nothing.
    await p.again(false)
    expect(told).toEqual([])
    await p.again()
    expect(createdViews).toHaveLength(1)
    expect(told).toEqual([{ owner: { profileId: 'profile-ask' }, email: 'me@example.com' }])
    expect(p.states().at(-1)).toMatchObject({ authed: true, signInDone: true })
    closeAccountPane('sess-ask')
  })

  it('asked again of a view that ended one: signed in as somebody else since, it is no longer told as done', async () => {
    fake.disk = prior('profile-ag')
    const p = await open('sess-ag', 'profile-ag', SESSION_COOKIE)
    await p.again()
    expect(p.states().at(-1)).toMatchObject({ signInDone: true })
    answer = 'other'
    p.wc.executeJavaScript.mockResolvedValue('somebody@example.com')
    await p.again()
    expect(told.at(-1)).toMatchObject({ email: 'somebody@example.com' })
    expect(p.states().at(-1)?.signInDone).not.toBe(true)
    closeAccountPane('sess-ag')
  })

  it('a sign-in asked of a view while one is under way in it: still that one, whether or not its email is known to be the account\'s', async () => {
    answer = 'unknown'
    const p = await open('sess-uw', 'profile-uw')
    let answerEmail: (v: string) => void = () => {}
    p.wc.executeJavaScript.mockImplementationOnce(() => new Promise((r) => { answerEmail = r }))
    p.ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    await p.written()
    await p.again()
    answerEmail('me@example.com')
    await flush()
    expect(done(p)).toBe(true)
    closeAccountPane('sess-uw')
  })

  it('a sign-in asked of a view that shows the sign-in page: what is written there is still the sign-in', async () => {
    answer = 'other'
    fake.disk = prior('profile-op')
    const p = await open('sess-op', 'profile-op', SESSION_COOKIE)
    await p.moved('https://claude.ai/login')
    await p.again()
    answer = 'own'
    await p.written()
    expect(done(p)).toBe(true)
    closeAccountPane('sess-op')
  })

  it('a sign-in asked of an open view counts its email reads afresh', async () => {
    vi.useFakeTimers()
    try {
      // Four reads of this view have given no email.
      const p = await openWithNoEmail('sess-af', 'profile-af', 3)
      openAccountPane(p.win as never, 'sess-af', 'profile-af', BOUNDS, true)
      await vi.advanceTimersByTimeAsync(10_000)
      await p.nextPage()
      p.wc.executeJavaScript.mockResolvedValue('me@example.com')
      await p.nextPage()
      expect(told).toHaveLength(1)
      expect(p.done()).toBe(true)
      closeAccountPane('sess-af')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['signed out, then signed in', false],
    ['opened for a sign-in over a session', true],
  ])('%s: an email read that a new session cookie overtook says nothing, and the read after it decides', async (_how, forSignIn) => {
    onWebSignedIn((owner, email) => { told.push({ owner, email }); return email === 'me@example.com' ? 'own' : 'other' })
    fake.disk = prior('profile-ov')
    const win = new FakeParentWindow()
    const ses = fakeSession(webPartitionForProfile('profile-ov'))
    ses.cookies.get.mockResolvedValue(forSignIn ? SESSION_COOKIE : [])
    openAccountPane(win as never, 'sess-ov', 'profile-ov', BOUNDS, forSignIn)
    const wc = createdViews.at(-1)!.view.webContents
    let answerEmail: (v: string) => void = () => {}
    wc.executeJavaScript.mockResolvedValue('me@example.com').mockImplementationOnce(() => new Promise((r) => { answerEmail = r }))
    const written = async () => { ses.cookies.listeners[0](null, { name: 'sessionKey', domain: '.claude.ai' }, 'explicit', false); await flush() }
    await flush()
    if (!forSignIn) {
      ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
      await written()
    }
    // A new session cookie lands while that read is out.
    await written()
    answerEmail('was@example.com')
    await flush()
    expect(told).toEqual([{ owner: { profileId: 'profile-ov' }, email: 'me@example.com' }])
    expect((win.webContents.send as unknown as { mock: { calls: any[][] } }).mock.calls.at(-1)?.[1]).toMatchObject({ signInDone: true })
    closeAccountPane('sess-ov')
  })

  it('a session cookie written anew at every read does not put the sign-in off for ever', async () => {
    const p = await open('sess-ev', 'profile-ev')
    let reads = 0
    p.wc.executeJavaScript.mockImplementation(async () => {
      if (++reads < 20) {
        p.ses.cookies.listeners[0](null, { name: 'sessionKey', domain: '.claude.ai' }, 'explicit', false)
        await new Promise((r) => setTimeout(r, 0))
      }
      return 'me@example.com'
    })
    p.ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    await p.written()
    for (let i = 0; i < 40 && !told.length; i++) await flush()
    expect(told).toHaveLength(1)
    expect(reads).toBeLessThanOrEqual(7)
    // Asked again later: a read that a new cookie overtook says nothing then either.
    let answerEmail: (v: string) => void = () => {}
    p.wc.executeJavaScript.mockResolvedValue('me@example.com').mockImplementationOnce(() => new Promise((r) => { answerEmail = r }))
    await p.again()
    await p.written()
    answerEmail('was@example.com')
    await flush()
    expect(told.map((t) => t.email)).toEqual(['me@example.com', 'me@example.com'])
    closeAccountPane('sess-ev')
  })

  it('signed in as somebody else: recorded, and the renderer is not told it is done', async () => {
    answer = 'other'
    const p = await open('sess-in4', 'profile-in4')
    p.ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    await p.written()
    expect(told).toHaveLength(1)
    expect(p.states().at(-1)).toEqual({ sessionId: 'sess-in4', profileId: 'profile-in4', authed: true, email: 'me@example.com' })
    closeAccountPane('sess-in4')
  })

  it('a pane closed while it signs in tells nothing', async () => {
    const p = await open('sess-in5', 'profile-in5')
    let answerEmail: (v: string) => void = () => {}
    p.wc.executeJavaScript.mockImplementation(() => new Promise((r) => { answerEmail = r }))
    p.ses.cookies.get.mockResolvedValue(SESSION_COOKIE)
    await p.written()
    closeAccountPane('sess-in5')
    answerEmail('me@example.com')
    await flush()
    expect(told).toEqual([])
  })
})

// #501: the still image the renderer shows in the view's place while a menu is
// open over the pane. Only this session's own view, only while it is on screen.
describe('the still image of the account view (a menu over the pane)', () => {
  it('is the view this session holds, taken while it is attached', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-still', 'profile-p1a', BOUNDS)
    const view = createdViews[0].view
    expect(await captureAccountPane('sess-still')).toBe('data:image/png;base64,c3RpbGw=')
    expect(view.webContents.capturePage).toHaveBeenCalledTimes(1)
  })

  it("is nothing for a session with no account view: no other session's view is ever taken", async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-other', 'profile-p1a', BOUNDS)
    expect(await captureAccountPane('sess-none')).toBeNull()
    expect(createdViews[0].view.webContents.capturePage).not.toHaveBeenCalled()
  })

  it('is nothing while the view is hidden (detached), and nothing once it is closed', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-hidden', 'profile-p1a', BOUNDS)
    const view = createdViews[0].view
    setAccountPaneVisible('sess-hidden', false)
    expect(await captureAccountPane('sess-hidden')).toBeNull()
    expect(view.webContents.capturePage).not.toHaveBeenCalled()
    setAccountPaneVisible('sess-hidden', true)
    closeAccountPane('sess-hidden')
    expect(await captureAccountPane('sess-hidden')).toBeNull()
    expect(view.webContents.capturePage).not.toHaveBeenCalled()
  })

  it('a capture that fails, or comes back empty, is nothing (the pane then hides without an image)', async () => {
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-fail', 'profile-p1a', BOUNDS)
    const view = createdViews[0].view
    view.webContents.capturePage.mockRejectedValueOnce(new Error('gpu lost'))
    expect(await captureAccountPane('sess-fail')).toBeNull()
    view.webContents.capturePage.mockResolvedValueOnce({ isEmpty: () => true, toDataURL: () => 'data:image/png;base64,' })
    expect(await captureAccountPane('sess-fail')).toBeNull()
  })
})

// 2.1.3-beta.40 (FRZ40 PR 4): a load that another navigation replaced (Electron's
// ERR_ABORTED, -3) is not a failure, and its log line was an error line on every
// recall and every start. It is not logged now; the recall still runs, and every
// other code is logged as it was (host and code, never the URL).
describe('a load that was replaced is not logged as an error', () => {
  const { logError } = vi.mocked(logErrorOf)
  const aborted = () => Object.assign(new Error("ERR_ABORTED (-3) loading 'https://claude.ai/artifacts?code=SECRET'"), { code: 'ERR_ABORTED', errno: -3 })
  const refused = () => Object.assign(new Error("ERR_CONNECTION_REFUSED (-102) loading 'https://claude.ai/artifacts?code=SECRET'"), { code: 'ERR_CONNECTION_REFUSED', errno: -102 })
  const flush = () => new Promise((r) => setTimeout(r, 0))
  const loadLines = () => logError.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('could not load'))

  /** The A1 recall: the view parked off the service while the session goes live. */
  async function recall(sessionId: string, profile: string, rejectWith: unknown, how: 'reject' | 'throw' = 'reject') {
    createdViews.length = 0
    const win = new FakeParentWindow()
    openAccountPane(win as never, sessionId, profile, BOUNDS)
    const ses = partitions[webPartitionForProfile(profile)]
    const view = createdViews[0].view
    await flush()
    view.webContents.loadURL.mockClear()
    logError.mockClear()
    if (how === 'throw') view.webContents.loadURL.mockImplementationOnce(() => { throw rejectWith })
    else view.webContents.loadURL.mockRejectedValueOnce(rejectWith)
    view.webContents.currentUrl = 'https://evil.example/landing'
    ses.cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    ses.cookies.listeners[0](null, { name: 'sessionKey' })
    await flush(); await flush()
    return view
  }

  it('a replaced recall logs nothing, and the recall still ran', async () => {
    const view = await recall('sess-abort', 'profile-abort1', aborted())
    expect(view.webContents.loadURL).toHaveBeenCalledWith('https://claude.ai/artifacts')
    expect(loadLines()).toEqual([])
    closeAccountPane('sess-abort')
  })

  it('the same when the load throws at once, and when only the code or only the number says it', async () => {
    const thrown = await recall('sess-abort2', 'profile-abort2', aborted(), 'throw')
    expect(thrown.webContents.loadURL).toHaveBeenCalled()
    expect(loadLines()).toEqual([])
    closeAccountPane('sess-abort2')
    for (const [i, err] of [[0, { code: 'ERR_ABORTED' }], [1, { errno: -3 }]] as const) {
      const v = await recall(`sess-abort-${i}`, `profile-abort-${i}`, Object.assign(new Error('x'), err))
      expect(v.webContents.loadURL).toHaveBeenCalled()
      expect(loadLines()).toEqual([])
      closeAccountPane(`sess-abort-${i}`)
    }
  })

  it('every other code is logged as it was: the host and the code, never the URL', async () => {
    const view = await recall('sess-refused', 'profile-refused1', refused())
    expect(view.webContents.loadURL).toHaveBeenCalledWith('https://claude.ai/artifacts')
    expect(loadLines()).toEqual(['[account-pane] the return to the start page could not load claude.ai (ERR_CONNECTION_REFUSED -102)'])
    expect(loadLines().join('')).not.toContain('SECRET')
    closeAccountPane('sess-refused')
  })

  it('an error with no code is logged too', async () => {
    await recall('sess-plain', 'profile-plain1', new Error('boom'))
    expect(loadLines()).toEqual(['[account-pane] the return to the start page could not load claude.ai (error)'])
    closeAccountPane('sess-plain')
  })

  it('the first load of the account view, replaced, logs nothing; refused, it logs', async () => {
    const win = new FakeParentWindow()
    // The view is made inside openAccountPane: its first load is the first call of the next fake.
    const original = FakeWebContentsViewLoad.next
    FakeWebContentsViewLoad.next = aborted()
    logError.mockClear()
    openAccountPane(win as never, 'sess-first', 'profile-first1', BOUNDS)
    await flush()
    expect(loadLines()).toEqual([])
    closeAccountPane('sess-first')
    FakeWebContentsViewLoad.next = refused()
    openAccountPane(win as never, 'sess-first2', 'profile-first2', BOUNDS)
    await flush()
    expect(loadLines()).toEqual(['[account-pane] the account view could not load claude.ai (ERR_CONNECTION_REFUSED -102)'])
    closeAccountPane('sess-first2')
    FakeWebContentsViewLoad.next = original
  })
})

// 2.1.3-beta.43 (lane WEBS43): a status read asks the key store nothing, so the
// record of a claude.ai session's end is brought up while the door is open.
describe('the saved end of a claude.ai session', () => {
  it("follows the live one when the account's page closes; another assistant's page has no such record", () => {
    followed.length = 0
    const win = new FakeParentWindow()
    openAccountPane(win as never, 'sess-end', 'profile-end1', BOUNDS)
    openCodexAccountPane(win as never, 'sess-cdx', `acct-${'b'.repeat(32)}`, BOUNDS)
    expect(followed).toEqual([])
    closeAccountPane('sess-cdx')
    expect(followed).toEqual([])
    closeAccountPane('sess-end')
    expect(followed).toEqual(['profile-end1'])
  })
})

/** A screen reader or Voice Access presses a link with no key and no mouse:
 *  the page gets a trusted click and the view's input events say nothing. */
describe('the account view: a press with no key and no mouse', () => {
  const OFF = 'https://example.com/paper'
  const flush = () => new Promise((r) => setTimeout(r, 0))

  /** The view's own isolated world: one document, with the clock its clicks are timed on. */
  function world(view: any) {
    const clock = { now: 1_000 }
    let listeners: Array<(e: { isTrusted: boolean; timeStamp: number }) => void> = []
    const fresh = () => {
      listeners = []
      const ctx: any = { performance: { now: () => clock.now }, addEventListener: (type: string, fn: any) => { if (type === 'click') listeners.push(fn) } }
      ctx.window = ctx
      return vm.createContext(ctx)
    }
    let ctx = fresh()
    view.webContents.executeJavaScriptInIsolatedWorld = vi.fn(async (_world: number, sources: Array<{ code: string }>) => vm.runInContext(sources[0].code, ctx))
    return {
      clock,
      newDocument: () => { ctx = fresh(); view.webContents.handlers['dom-ready']?.() },
      /** `madeAgoMs`: how long before the page handles it the click was made. */
      click: (isTrusted = true, madeAgoMs = 0) => listeners.forEach((fn) => fn({ isTrusted, timeStamp: clock.now - madeAgoMs })),
      watchers: () => listeners.length,
    }
  }

  /** A signed-in view, so an off-site link goes to the user's browser. */
  async function signedIn(session: string, profile: string) {
    const win = new FakeParentWindow()
    fakeSession(webPartitionForProfile(profile)).cookies.get.mockResolvedValue([{ name: 'sessionKey', expirationDate: 4102444800 }])
    openAccountPane(win as never, session, profile, BOUNDS)
    await flush(); await flush()
    const view = createdViews[createdViews.length - 1].view
    const page = world(view)
    view.webContents.handlers['dom-ready']?.()
    await flush()
    const press = async (url = OFF) => {
      view.webContents.handlers['will-navigate']({ preventDefault: vi.fn(), isMainFrame: true }, url)
      await flush(); await flush()
    }
    return { view, page, press }
  }

  it('opens the link a trusted click pressed, once', async () => {
    const a = await signedIn('sess-a11y', 'profile-ally1')
    a.page.click()
    await a.press()
    expect(openedExternal).toEqual([OFF])
    await a.press('https://example.com/second')
    expect(openedExternal).toEqual([OFF])
    closeAccountPane('sess-a11y')
  })

  it('follows a popup of the service the same way', async () => {
    const a = await signedIn('sess-a11y-pop', 'profile-ally2')
    a.view.webContents.loadURL.mockClear()
    a.page.click()
    a.view.webContents.handlers.__open({ url: 'https://claude.ai/new', referrer: { url: 'https://claude.ai/artifacts' } })
    await flush(); await flush()
    expect(a.view.webContents.loadURL).toHaveBeenCalledWith('https://claude.ai/new')
    closeAccountPane('sess-a11y-pop')
  })

  it('a click a script of the page made opens nothing', async () => {
    const a = await signedIn('sess-a11y-script', 'profile-ally3')
    a.page.click(false)
    await a.press()
    expect(openedExternal).toEqual([])
    closeAccountPane('sess-a11y-script')
  })

  it('a trusted click of long ago opens nothing', async () => {
    const a = await signedIn('sess-a11y-old', 'profile-ally4')
    a.page.click()
    a.page.clock.now += 5_000
    await a.press()
    expect(openedExternal).toEqual([])
    closeAccountPane('sess-a11y-old')
  })

  it('a click counts from the moment it was made, not from when the page handles it', async () => {
    const a = await signedIn('sess-a11y-late', 'profile-ally9')
    a.page.clock.now += 10_000
    a.page.click(true, 5_000)
    await a.press()
    expect(openedExternal).toEqual([])
    closeAccountPane('sess-a11y-late')
  })

  it('a trusted click in another view does not open this one\'s link', async () => {
    const a = await signedIn('sess-a11y-one', 'profile-ally5')
    const b = await signedIn('sess-a11y-two', 'profile-ally6')
    b.page.click()
    await a.press()
    expect(openedExternal).toEqual([])
    closeAccountPane('sess-a11y-one')
    closeAccountPane('sess-a11y-two')
  })

  it('a trusted click that a key typed into the page caused opens nothing', async () => {
    const a = await signedIn('sess-a11y-key', 'profile-ally7')
    a.view.webContents.handlers['before-input-event']({ preventDefault() {} }, { type: 'keyDown', key: 'Enter' })
    a.page.click()
    await a.press()
    expect(openedExternal).toEqual([])
    closeAccountPane('sess-a11y-key')
  })

  it('watches each document once', async () => {
    const a = await signedIn('sess-a11y-doc', 'profile-ally8')
    a.view.webContents.handlers['dom-ready']()
    await flush()
    expect(a.page.watchers()).toBe(1)
    a.page.newDocument()
    await flush()
    expect(a.page.watchers()).toBe(1)
    a.page.click()
    await a.press()
    expect(openedExternal).toEqual([OFF])
    closeAccountPane('sess-a11y-doc')
  })
})
