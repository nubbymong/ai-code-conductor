// Plan 2.1.3-beta.32, lane L9.3: the CLI's sign-in address,
// shown in a sign-in tab, opens in that ACCOUNT'S OWN window, on its own
// persistent partition, so the browser's session for another account never
// takes the sign-in. Two accounts never share one. Any other link, and any
// address that window cannot take now, opens in the system browser.
//
// Each test uses a DISTINCT profile id where a window is made: one window is
// kept per account, so a reused id would return the kept one and record
// nothing new.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const created: { opts: any; win: any }[] = []
const openedExternal: string[] = []
const permissionHandlers: any[] = []
const clearing = new Set<string>()

let nextWebContentsId = 100

class FakeWindow {
  webContents: any
  loaded: string[] = []
  shown = 0
  private destroyed = false
  private closedCb?: () => void
  constructor(public opts: any) {
    const handlers: Record<string, Function> = {}
    const sessionEvents: Record<string, Function> = {}
    this.webContents = {
      id: nextWebContentsId++,
      handlers,
      on: (ev: string, fn: Function) => { handlers[ev] = fn },
      setWindowOpenHandler: (fn: Function) => { handlers.__open = fn },
      session: {
        events: sessionEvents,
        ua: '',
        getUserAgent: () => 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) claude-conductor/2.1.3 Chrome/140.0.0.0 Electron/43.0.0 Safari/537.36',
        setUserAgent(ua: string) { this.ua = ua },
        setPermissionRequestHandler: (fn: any) => permissionHandlers.push(fn),
        on: (ev: string, fn: Function) => { sessionEvents[ev] = fn },
      },
    }
    created.push({ opts, win: this })
  }
  show() { this.shown++ }
  focus() {}
  isDestroyed() { return this.destroyed }
  close() { this.destroyed = true; this.closedCb?.() }
  destroy() { this.destroyed = true; this.closedCb?.() }
  on(ev: string, fn: () => void) { if (ev === 'closed') this.closedCb = fn }
  /** Whether the size was already held when it first loaded. */
  heldAtLoad?: boolean
  async loadURL(u: string) { this.heldAtLoad ??= !!this.webContents.handlers['content-bounds-updated']; this.loaded.push(u) }
}

vi.mock('electron', () => ({
  BrowserWindow: FakeWindow,
  shell: { openExternal: async (u: string) => { openedExternal.push(u) } },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }), getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) },
  session: { fromPartition: vi.fn(() => ({ cookies: { set: vi.fn() }, clearStorageData: vi.fn() })) },
}))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn() }))
// The private window (private-window.ts): by default it cannot open here
// (no default browser known), so the normal browser takes the link with that
// reason; a test that wants it to open says so.
const privateWin = vi.hoisted(() => ({ open: vi.fn(async (_u: unknown): Promise<{ ok: true; family: string } | { ok: false; reason: string }> => ({ ok: false, reason: 'default browser not known' })) }))
vi.mock('../../src/main/account-web/private-window', () => ({
  openPrivateWindow: (u: unknown) => privateWin.open(u),
  PRIVATE_WINDOW_REASONS: { notStarted: 'private window did not start' },
}))
const NOT_KNOWN = 'default browser not known'
vi.mock('../../src/main/account-web/sign-in', () => ({
  isClaudeWebClearing: (id: string) => clearing.has(id),
  WEB_SESSION_CLEARING_REASON: "this account's web session is being cleared",
}))

const { openSignInLink, isClaudeSignInHref, closeSignInLinkWindow, signInLinkNavAllowed, signInLinkFitsAccountWindow, signInWindowMayUse, _resetSignInLinkWindowsForTest } = await import('../../src/main/account-web/sign-in-link')
const { denyPartitionPermissions, _resetPartitionPermissionsForTest } = await import('../../src/main/account-web/partition-permissions')
const { webPartitionForProfile } = await import('../../src/shared/account-web-session')
const { onRemoteSignInDone, notifyRemoteSignInDone, _resetRemoteSignInDoneForTest } = await import('../../src/main/account-web/remote-sign-in-done')
const { logInfo, logError } = await import('../../src/main/debug-logger')
const { setWindowsOver } = await import('../../src/main/account-web/window-place')

/** The app's window, as the place helper reads it. */
const APP_AT = () => ({ isDestroyed: () => false, isMinimized: () => false, getBounds: () => ({ x: 100, y: 100, width: 1200, height: 800 }) }) as never
/** The engine's content-bounds-updated: whether the change would go ahead. */
const movesFromInside = (handlers: Record<string, Function>): boolean => {
  const e = { preventDefault: vi.fn() }
  handlers['content-bounds-updated']?.(e, { x: 0, y: 0, width: 3000, height: 2000 })
  return e.preventDefault.mock.calls.length === 0
}

/** The CLI's sign-in address as fact F11 recorded it (its id masked). */
const SIGN_IN = 'https://claude.ai/oauth/authorize?code=true&client_id=MASKED-CLIENT&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=MASKED-STATE'

beforeEach(() => {
  created.length = 0; openedExternal.length = 0; permissionHandlers.length = 0
  clearing.clear()
  privateWin.open.mockClear()
  privateWin.open.mockImplementation(async () => ({ ok: false, reason: NOT_KNOWN }))
  _resetSignInLinkWindowsForTest()
  _resetPartitionPermissionsForTest()
  setWindowsOver(() => null)
  vi.mocked(logInfo).mockClear()
  vi.mocked(logError).mockClear()
})

const logLines = (): string[] => [...vi.mocked(logInfo).mock.calls, ...vi.mocked(logError).mock.calls].map((c) => c.map(String).join(' '))
const settle = () => new Promise((r) => setTimeout(r, 0))

describe('which address is the CLI\'s sign-in address', () => {
  it('https://claude.ai/oauth/authorize, with its query', () => {
    expect(isClaudeSignInHref(SIGN_IN)).toBe(true)
    expect(isClaudeSignInHref('https://www.claude.ai/oauth/authorize?x=1')).toBe(true)
    expect(isClaudeSignInHref('https://claude.ai./oauth/authorize/')).toBe(true)
  })

  it('nothing else: another scheme, host, port, user part or path', () => {
    for (const bad of [
      'http://claude.ai/oauth/authorize?x',
      'https://claude.ai.example.org/oauth/authorize?x',
      'https://example.org/oauth/authorize?x',
      'https://evil.claude.ai.example.org/oauth/authorize',
      'https://claude.ai:8443/oauth/authorize?x',
      'https://user@claude.ai/oauth/authorize?x',
      'https://claude.ai/oauth/authorize/more',
      'https://claude.ai/login',
      'https://claude.ai/',
      'not a url',
    ]) expect(isClaudeSignInHref(bad), bad).toBe(false)
  })
})

describe('the sign-in address opens in its account\'s own window', () => {
  it('on THAT account\'s partition, never another\'s, and never the system browser', async () => {
    expect(await openSignInLink('profile-la1', SIGN_IN, { known: true })).toEqual({ ok: true, via: 'account' })
    await settle()
    expect(created).toHaveLength(1)
    expect(created[0].opts.webPreferences.partition).toBe(webPartitionForProfile('profile-la1'))
    expect(created[0].win.loaded).toEqual([SIGN_IN])
    expect(openedExternal).toEqual([])
  })

  it('two accounts: two windows, two partitions', () => {
    openSignInLink('profile-la2', SIGN_IN, { known: true })
    openSignInLink('profile-la3', SIGN_IN, { known: true })
    const parts = created.map((c) => c.opts.webPreferences.partition)
    expect(parts).toEqual([webPartitionForProfile('profile-la2'), webPartitionForProfile('profile-la3')])
    expect(parts[0]).not.toBe(parts[1])
  })

  it('the same account again: its one window loads the new address and comes forward', async () => {
    openSignInLink('profile-la4', SIGN_IN, { known: true })
    openSignInLink('profile-la4', `${SIGN_IN}&again=1`, { known: true })
    await settle()
    expect(created).toHaveLength(1)
    expect(created[0].win.loaded).toEqual([SIGN_IN, `${SIGN_IN}&again=1`])
    expect(created[0].win.shown).toBe(1)
  })

  it('is sandboxed, with no bridge into main', () => {
    openSignInLink('profile-la5', SIGN_IN, { known: true })
    const wp = created[0].opts.webPreferences
    expect(wp.sandbox).toBe(true)
    expect(wp.contextIsolation).toBe(true)
    expect(wp.nodeIntegration).toBe(false)
    expect(wp.webviewTag).toBe(false)
    expect(wp.preload).toBeUndefined()
  })

  it('denies every permission, blocks downloads, opens no window of its own, and follows https only', () => {
    openSignInLink('profile-la6', SIGN_IN, { known: true })
    const { win } = created[0]
    const cb = vi.fn()
    permissionHandlers[0](null, 'clipboard-read', cb)
    expect(cb).toHaveBeenCalledWith(false)
    const dl = { preventDefault: vi.fn() }
    win.webContents.session.events['will-download'](dl, { getURL: () => 'https://files.example/x.zip' })
    expect(dl.preventDefault).toHaveBeenCalled()
    expect(win.webContents.handlers.__open({ url: 'https://claude.ai/x' })).toEqual({ action: 'deny' })
    for (const ev of ['will-navigate', 'will-redirect']) {
      const ok = { preventDefault: vi.fn() }
      win.webContents.handlers[ev](ok, 'https://claude.ai/oauth/code/callback?code=x')
      expect(ok.preventDefault, ev).not.toHaveBeenCalled()
      for (const bad of ['http://localhost:54545/callback?code=x', 'file:///C:/x', 'javascript:alert(1)']) {
        const no = { preventDefault: vi.fn() }
        win.webContents.handlers[ev](no, bad)
        expect(no.preventDefault, `${ev} ${bad}`).toHaveBeenCalled()
      }
    }
    expect(signInLinkNavAllowed('https://claude.ai/')).toBe(true)
    expect(signInLinkNavAllowed('http://claude.ai/')).toBe(false)
  })

  // The fixer round's MINOR 4: the CLI's code page has a Copy button
  // (navigator.clipboard.writeText: clipboard-sanitized-write). This window,
  // and only it, may write the clipboard, from Anthropic's own https pages.
  it('grants its own webContents a clipboard write from Anthropic\'s https pages, and nothing else', () => {
    openSignInLink('profile-la14', SIGN_IN, { known: true })
    const { win } = created[0]
    const ask = (wc: unknown, permission: string, requestingUrl: string): boolean => {
      const cb = vi.fn()
      permissionHandlers[permissionHandlers.length - 1](wc, permission, cb, { requestingUrl })
      return cb.mock.calls[0][0]
    }
    const own = win.webContents
    expect(ask(own, 'clipboard-sanitized-write', 'https://platform.claude.com/oauth/code/callback?code=x')).toBe(true)
    expect(ask(own, 'clipboard-sanitized-write', 'https://console.anthropic.com/oauth/code/callback?code=x')).toBe(true)
    expect(ask(own, 'clipboard-sanitized-write', 'https://claude.ai/oauth/authorize?x')).toBe(true)
    // Never a read, never another permission, never another host or scheme.
    expect(ask(own, 'clipboard-read', 'https://platform.claude.com/oauth/code/callback')).toBe(false)
    expect(ask(own, 'media', 'https://claude.ai/')).toBe(false)
    expect(ask(own, 'clipboard-sanitized-write', 'https://login.microsoftonline.com/x')).toBe(false)
    expect(ask(own, 'clipboard-sanitized-write', 'https://claude.ai.example.org/x')).toBe(false)
    expect(ask(own, 'clipboard-sanitized-write', 'https://notclaude.ai/x')).toBe(false)
    expect(ask(own, 'clipboard-sanitized-write', 'http://platform.claude.com/x')).toBe(false)
    expect(ask(own, 'clipboard-sanitized-write', 'https://platform.claude.com:8443/x')).toBe(false)
    // Another webContents on the same partition that holds no grant of this window's own
    // (a surface's grant is by its own id): nothing.
    expect(ask({ id: 99_999 }, 'clipboard-sanitized-write', 'https://claude.ai/')).toBe(false)
  })

  it('keeps that grant when another surface installs the partition\'s handler after it, and loses it when it closes', () => {
    openSignInLink('profile-la15', SIGN_IN, { known: true })
    const { win } = created[0]
    const ses = win.webContents.session
    // The artifacts window (or the pane, or the in-app sign-in) opens on the same account.
    denyPartitionPermissions(ses)
    const latest = (): ((wc: unknown, p: string, cb: (ok: boolean) => void, d: unknown) => void) => permissionHandlers[permissionHandlers.length - 1]
    const write = (): boolean => {
      const cb = vi.fn()
      latest()(win.webContents, 'clipboard-sanitized-write', cb, { requestingUrl: 'https://platform.claude.com/oauth/code/callback' })
      return cb.mock.calls[0][0]
    }
    expect(write()).toBe(true)
    closeSignInLinkWindow('profile-la15')
    expect(write()).toBe(false)
  })

  it('signInWindowMayUse: the one permission, from the sign-in\'s own sites', () => {
    expect(signInWindowMayUse('clipboard-sanitized-write', 'https://www.claude.ai/x')).toBe(true)
    expect(signInWindowMayUse('clipboard-sanitized-write', 'https://claude.com/x')).toBe(true)
    expect(signInWindowMayUse('clipboard-sanitized-write', 'https://user@claude.ai/x')).toBe(false)
    expect(signInWindowMayUse('clipboard-sanitized-write', 'not a url')).toBe(false)
    expect(signInWindowMayUse('notifications', 'https://claude.ai/')).toBe(false)
  })

  it('shows claude.ai a plain Chrome user agent, as the in-app sign-in window does', () => {
    openSignInLink('profile-la7', SIGN_IN, { known: true })
    const ua = created[0].win.webContents.session.ua as string
    expect(ua).toContain('Chrome/')
    expect(ua).not.toMatch(/Electron|claude-conductor/)
  })

  it('logs the host only: never the address\'s path or query', async () => {
    openSignInLink('profile-la8', SIGN_IN, { known: true })
    await settle()
    const lines = logLines()
    expect(lines.length).toBeGreaterThan(0)
    for (const l of lines) expect(l).not.toMatch(/oauth|authorize|MASKED|\?|client_id/)
  })

  it('a cleared account\'s window is destroyed; the next address makes a new one', () => {
    openSignInLink('profile-la9', SIGN_IN, { known: true })
    closeSignInLinkWindow('profile-la9')
    expect(created[0].win.isDestroyed()).toBe(true)
    openSignInLink('profile-la9', SIGN_IN, { known: true })
    expect(created).toHaveLength(2)
    expect(() => closeSignInLinkWindow('profile-none')).not.toThrow()
  })

  // The fixer round's MAJOR 2: the window is the app window's child (as the
  // artifacts window is), so it never keeps the app running after its window.
  it('opens over the app, never larger than it opens, and keeps its size', () => {
    setWindowsOver(APP_AT)
    openSignInLink('profile-la20', SIGN_IN, { known: true })
    const { opts, win } = created[0]
    expect(opts).toMatchObject({ x: 200, y: 90, width: 1000, height: 820, maxWidth: 1000, maxHeight: 820, maximizable: false, fullscreenable: false })
    expect(movesFromInside(win.webContents.handlers)).toBe(false)
    expect(win.heldAtLoad).toBe(true)
  })

  it('is the app window\'s child; a parent already gone is not used', () => {
    const app = { isDestroyed: () => false }
    openSignInLink('profile-la10', SIGN_IN, { known: true, parent: app as never })
    expect(created[0].opts.parent).toBe(app)
    openSignInLink('profile-la11', SIGN_IN, { known: true, parent: { isDestroyed: () => true } as never })
    expect(created[1].opts.parent).toBeUndefined()
  })

  it('a sign-in that ended signed in closes its account\'s window, and only that one', () => {
    _resetRemoteSignInDoneForTest()
    onRemoteSignInDone(closeSignInLinkWindow)
    try {
      openSignInLink('profile-la12', SIGN_IN, { known: true })
      openSignInLink('profile-la13', SIGN_IN, { known: true })
      notifyRemoteSignInDone('profile-la12')
      expect(created[0].win.isDestroyed()).toBe(true)
      expect(created[1].win.isDestroyed()).toBe(false)
    } finally {
      _resetRemoteSignInDoneForTest()
    }
  })
})

describe('everything else: a private window where one opens, else the normal browser with its reason', () => {
  it('another link from a sign-in tab', async () => {
    expect(await openSignInLink('profile-lb1', 'https://docs.example.org/setup', { known: true })).toEqual({ ok: true, via: 'system', reason: NOT_KNOWN })
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual(['https://docs.example.org/setup'])
  })

  // The fixer round's MINOR 5: an embedded window cannot finish a managed
  // workstation's SSO (#209/#216), so an SSO account's address goes where its
  // claude.ai sign-in goes, the user's own browser.
  it('the sign-in address of an account that signs in with SSO; every other method gets its window', async () => {
    expect(await openSignInLink('profile-lb6', SIGN_IN, { known: true, method: 'sso' })).toEqual({ ok: true, via: 'system', reason: NOT_KNOWN })
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual([SIGN_IN])
    expect(logLines().some((l) => l.includes('signs in with SSO'))).toBe(true)
    expect(await openSignInLink('profile-lb7', SIGN_IN, { known: true, method: 'claudeai' })).toEqual({ ok: true, via: 'account' })
    expect(await openSignInLink('profile-lb8', SIGN_IN, { known: true, method: 'console' })).toEqual({ ok: true, via: 'account' })
    expect(created).toHaveLength(2)
    expect(signInLinkFitsAccountWindow('sso')).toBe(false)
    for (const m of ['claudeai', 'console', undefined] as const) expect(signInLinkFitsAccountWindow(m), String(m)).toBe(true)
  })

  it('the sign-in address for an account this computer does not hold', async () => {
    expect(await openSignInLink('profile-lb2', SIGN_IN, { known: false })).toEqual({ ok: true, via: 'system', reason: NOT_KNOWN })
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual([SIGN_IN])
  })

  it('the sign-in address while its account\'s web session is being cleared', async () => {
    clearing.add('profile-lb3')
    expect(await openSignInLink('profile-lb3', SIGN_IN, { known: true })).toEqual({ ok: true, via: 'system', reason: NOT_KNOWN })
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual([SIGN_IN])
  })

  it('an id that names no partition: never a window, the system browser', async () => {
    expect(await openSignInLink('../profile-lb4', SIGN_IN, { known: true })).toEqual({ ok: true, via: 'system', reason: NOT_KNOWN })
    expect(created).toHaveLength(0)
  })

  it('a non-https address opens nowhere', async () => {
    for (const bad of ['http://claude.ai/oauth/authorize?x', 'file:///C:/x', 'javascript:alert(1)', '', 42]) {
      expect(await openSignInLink('profile-lb5', bad, { known: true })).toEqual({ ok: false, error: 'not an https address' })
    }
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual([])
  })
})

// The sign-in guard (owner, 12 Dec 2026): the door prefers the account's own
// window, then a private window of the default browser, then the normal
// browser with one short reason. A registry account has no window here.
describe('the door: the account\'s own window, then a private window, then the normal browser', () => {
  it('a link that is not the account window\'s opens in a private window, not the normal browser', async () => {
    privateWin.open.mockImplementation(async () => ({ ok: true, family: 'chrome' }))
    expect(await openSignInLink('profile-lc1', 'https://docs.example.org/setup', { known: true })).toEqual({ ok: true, via: 'private' })
    expect(await openSignInLink('profile-lc2', SIGN_IN, { known: true, method: 'sso' })).toEqual({ ok: true, via: 'private' })
    expect(await openSignInLink('profile-lc3', SIGN_IN, { known: false })).toEqual({ ok: true, via: 'private' })
    expect(privateWin.open.mock.calls.map((c) => c[0])).toEqual(['https://docs.example.org/setup', SIGN_IN, SIGN_IN])
    expect(openedExternal).toEqual([])
    expect(created).toHaveLength(0)
  })

  it('the account\'s own window comes first: a private window is not asked', async () => {
    privateWin.open.mockImplementation(async () => ({ ok: true, family: 'chrome' }))
    expect(await openSignInLink('profile-lc4', SIGN_IN, { known: true })).toEqual({ ok: true, via: 'account' })
    expect(privateWin.open).not.toHaveBeenCalled()
  })

  it('a registry account\'s link never touches a Claude partition, even a claude.ai address: a private window', async () => {
    privateWin.open.mockImplementation(async () => ({ ok: true, family: 'firefox' }))
    expect(await openSignInLink('acct-0123456789abcdef', 'https://auth.openai.com/oauth/authorize?x=1', { known: false, kind: 'registry' })).toEqual({ ok: true, via: 'private' })
    expect(await openSignInLink('profile-lc5', SIGN_IN, { known: true, kind: 'registry' })).toEqual({ ok: true, via: 'private' })
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual([])
  })

  it('a sign-in tab on this computer never takes the account\'s own window, even for a held account\'s claude.ai address: a private window', async () => {
    privateWin.open.mockImplementation(async () => ({ ok: true, family: 'edge' }))
    expect(await openSignInLink('profile-lc8', SIGN_IN, { known: true, kind: 'local' })).toEqual({ ok: true, via: 'private' })
    expect(privateWin.open.mock.calls.map((c) => c[0])).toEqual([SIGN_IN])
    expect(created).toHaveLength(0)
    expect(openedExternal).toEqual([])
  })

  it('no private window: the normal browser, and the answer says why', async () => {
    privateWin.open.mockImplementation(async () => ({ ok: false, reason: 'Safari has no private window switch' }))
    expect(await openSignInLink('profile-lc6', 'https://docs.example.org/x', { known: true })).toEqual({ ok: true, via: 'system', reason: 'Safari has no private window switch' })
    expect(openedExternal).toEqual(['https://docs.example.org/x'])
  })

  it('a private opener that throws still opens the link in the normal browser', async () => {
    privateWin.open.mockImplementation(async () => { throw new Error('boom') })
    expect(await openSignInLink('profile-lc7', 'https://docs.example.org/y', { known: true })).toEqual({ ok: true, via: 'system', reason: 'private window did not start' })
    expect(openedExternal).toEqual(['https://docs.example.org/y'])
  })

  it('never logs the link', async () => {
    await openSignInLink('profile-lc8', SIGN_IN, { known: false })
    for (const l of logLines()) { expect(l).not.toContain('MASKED'); expect(l).not.toContain('oauth/authorize') }
  })
})
