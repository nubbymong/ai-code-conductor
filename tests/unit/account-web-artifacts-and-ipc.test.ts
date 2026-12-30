// #216 — the surfaces an adversarial pass found had ZERO coverage.
//
// Mutation testing showed changes that shipped green: artifacts opening on a
// SHARED partition (cross-account bleed), artifacts with `sandbox: false`, and
// its navigation allowlist neutered. None is caught by the pure-function tests,
// because none lives in a pure function. These pin them.
//
// Each test uses a DISTINCT profile id: openArtifacts caches one window per
// profile, so reusing an id would return the cached window and record nothing —
// a test that silently stops asserting.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const created: { opts: any; win: any }[] = []
const openedExternal: string[] = []
const permissionHandlers: any[] = []
/** When set, the window's loadURL rejects with it (as Electron's does, the URL in the message). */
let loadFails: (Error & { code?: string; errno?: number }) | null = null
/** Each window's webContents has its own id, as Electron's do. */
let nextWebContentsId = 5000

class FakeWindow {
  webContents: any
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
        setPermissionRequestHandler: (fn: any) => permissionHandlers.push(fn),
        on: (ev: string, fn: Function) => { sessionEvents[ev] = fn },
      },
      loadURL: async () => {},
    }
    created.push({ opts, win: this })
  }
  focus() {}
  isDestroyed() { return this.destroyed }
  close() { this.destroyed = true; this.closedCb?.() }
  destroy() { this.destroyed = true; this.closedCb?.() }
  on(ev: string, fn: () => void) { if (ev === 'closed') this.closedCb = fn }
  // loadURL lives on the WINDOW, not on webContents — matching the real API the
  // code under test calls.
  /** Whether the size was already held when it first loaded. */
  heldAtLoad?: boolean
  async loadURL(_u: string) { this.heldAtLoad ??= !!this.webContents.handlers['content-bounds-updated']; if (loadFails) throw loadFails }
}

vi.mock('electron', () => ({
  BrowserWindow: FakeWindow,
  shell: { openExternal: async (u: string) => { openedExternal.push(u) } },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }), getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) },
  session: { fromPartition: vi.fn(() => ({ cookies: { set: vi.fn() }, clearStorageData: vi.fn() })) },
}))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn() }))
/** The accounts whose saved session end was brought up to the live one. */
const followed: string[] = []
vi.mock('../../src/main/account-web/web-session-expiry', () => ({ refreshClaudeWebExpiry: async (id: string) => { followed.push(id) } }))

const { openArtifacts, ARTIFACTS_URL } = await import('../../src/main/account-web/artifacts')
const { webPartitionForProfile } = await import('../../src/shared/account-web-session')
const { allowPartitionPermissions } = await import('../../src/main/account-web/partition-permissions')
const { safeExternalHttpsHref } = await import('../../src/shared/safe-url')
const { logError } = await import('../../src/main/debug-logger')
const { setWindowsOver } = await import('../../src/main/account-web/window-place')

/** The app's window, as the place helper reads it. */
const APP_AT = () => ({ isDestroyed: () => false, isMinimized: () => false, getBounds: () => ({ x: 100, y: 100, width: 1200, height: 800 }) }) as never
/** The engine's content-bounds-updated: whether the change would go ahead. */
const movesFromInside = (handlers: Record<string, Function>): boolean => {
  const e = { preventDefault: vi.fn() }
  handlers['content-bounds-updated']?.(e, { x: 0, y: 0, width: 3000, height: 2000 })
  return e.preventDefault.mock.calls.length === 0
}

beforeEach(() => {
  created.length = 0; openedExternal.length = 0; permissionHandlers.length = 0
  loadFails = null
  setWindowsOver(() => null)
  vi.mocked(logError).mockClear()
})

const errorLines = (): string[] => vi.mocked(logError).mock.calls.map((c) => c.map(String).join(' '))

describe('every window on an account partition blocks downloads', () => {
  it('the artifacts window blocks a download on its partition and logs the host only', () => {
    openArtifacts('profile-dl1')
    const ses = created[0].win.webContents.session
    const download = ses.events['will-download']
    expect(typeof download).toBe('function')
    const ev = { preventDefault: vi.fn() }
    download(ev, { getURL: () => 'https://files.example/export/page.html?sig=DOWNLOAD-VALUE#part' })
    expect(ev.preventDefault).toHaveBeenCalledTimes(1)
    const lines = errorLines().filter((l) => /download/.test(l))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('files.example')
    expect(lines[0]).not.toMatch(/DOWNLOAD-VALUE|page\.html|\/export|\?|#/)
  })

  it('a page load that fails is logged by host and code, never the URL', async () => {
    loadFails = Object.assign(new Error("ERR_ABORTED (-3) loading 'https://claude.ai/artifacts?code=LOAD-VALUE'"), { code: 'ERR_ABORTED', errno: -3 })
    openArtifacts('profile-dl2')
    await new Promise((r) => setTimeout(r, 0))
    const lines = errorLines().filter((l) => /could not load|failed to load/.test(l))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('claude.ai')
    expect(lines[0]).toContain('ERR_ABORTED -3')
    expect(lines[0]).not.toMatch(/LOAD-VALUE|\/artifacts|\?|loading '/)
  })
})

describe('the artifacts window', () => {
  it("brings the saved end of the account's session up to the live one as it closes", () => {
    followed.length = 0
    openArtifacts('profile-ends1')
    expect(followed).toEqual([])
    created[0].win.close()
    expect(followed).toEqual(['profile-ends1'])
  })

  it('opens over the app, may be enlarged by hand, and keeps the size it opened with', () => {
    setWindowsOver(APP_AT)
    openArtifacts('profile-over1')
    const { opts, win } = created[0]
    expect(opts).toMatchObject({ x: 100, y: 70, width: 1200, height: 860, fullscreenable: false })
    expect(opts).not.toHaveProperty('maxWidth')
    expect(opts).not.toHaveProperty('maxHeight')
    expect(opts).not.toHaveProperty('maximizable')
    expect(movesFromInside(win.webContents.handlers)).toBe(false)
    expect(win.heldAtLoad).toBe(true)
  })

  it('a window opened from it takes the same place and size, and keeps them', () => {
    setWindowsOver(APP_AT)
    openArtifacts('profile-over2')
    const { win } = created[0]
    const answer = win.webContents.handlers.__open({ url: ARTIFACTS_URL, features: 'width=3000,height=2000' })
    expect(answer).toEqual({ action: 'allow', overrideBrowserWindowOptions: { x: 100, y: 70, width: 1200, height: 860, fullscreenable: false } })
    const childHandlers: Record<string, Function> = {}
    win.webContents.handlers['did-create-window']({ webContents: { on: (ev: string, fn: Function) => { childHandlers[ev] = fn } } })
    expect(movesFromInside(childHandlers)).toBe(false)
  })

  it('opens on THAT ACCOUNT’S partition — never a shared one', () => {
    openArtifacts('profile-p1a')
    openArtifacts('profile-p1b')
    const parts = created.map((c) => c.opts.webPreferences.partition)
    expect(parts[0]).toBe(webPartitionForProfile('profile-p1a'))
    expect(parts[1]).toBe(webPartitionForProfile('profile-p1b'))
    // A shared partition here reintroduces exactly the cross-account bleed the
    // per-account model exists to prevent.
    expect(parts[0]).not.toBe(parts[1])
  })

  it('is sandboxed with no bridge into the main process', () => {
    openArtifacts('profile-p2')
    const wp = created[0].opts.webPreferences
    expect(wp.sandbox).toBe(true)
    expect(wp.contextIsolation).toBe(true)
    expect(wp.nodeIntegration).toBe(false)
    expect(wp.preload).toBeUndefined()
  })

  it('denies a permission request from a webContents it holds no grant for', () => {
    openArtifacts('profile-p3')
    expect(permissionHandlers).toHaveLength(1)
    const cb = vi.fn()
    permissionHandlers[0](null, 'media', cb)
    expect(cb).toHaveBeenCalledWith(false)
  })

  // Plan 2.1.3-beta.32 L9: the partition's ONE handler (partition-permissions.ts).
  // Opened after the account's sign-in link window, this window must not take
  // away that window's own grant (its code page's Copy), and a webContents
  // granted nothing gets nothing.
  it('installs the partition\'s one handler: another window\'s grant holds, and a webContents granted nothing gets nothing', () => {
    const forget = allowPartitionPermissions(4242, () => true)
    try {
      openArtifacts('profile-p3b')
      const yes = vi.fn()
      permissionHandlers[0]({ id: 4242 }, 'clipboard-sanitized-write', yes, { requestingUrl: 'https://platform.claude.com/x' })
      expect(yes).toHaveBeenCalledWith(true)
      const no = vi.fn()
      permissionHandlers[0]({ id: 4243 }, 'clipboard-sanitized-write', no, { requestingUrl: 'https://claude.ai/' })
      expect(no).toHaveBeenCalledWith(false)
    } finally {
      forget()
    }
  })

  // Plan 2.1.3-beta.33 V4 (finding 1 of the beta.32 review): claude.ai's own
  // Copy buttons call navigator.clipboard.writeText, which asks the request
  // handler for `clipboard-sanitized-write`. This window's own webContents is
  // granted that, from exactly https://claude.ai, and nothing else.
  it('grants its own webContents a clipboard write from https://claude.ai only, and nothing else', () => {
    openArtifacts('profile-p3c')
    const own = created[0].win.webContents
    const ask = (wc: unknown, permission: string, details: unknown): boolean => {
      const cb = vi.fn()
      permissionHandlers[permissionHandlers.length - 1](wc, permission, cb, details)
      return cb.mock.calls[0][0]
    }
    expect(ask(own, 'clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/artifacts', isMainFrame: true })).toBe(true)
    // Never a read, never another permission.
    expect(ask(own, 'clipboard-read', { requestingUrl: 'https://claude.ai/artifacts', isMainFrame: true })).toBe(false)
    expect(ask(own, 'media', { requestingUrl: 'https://claude.ai/', isMainFrame: true })).toBe(false)
    expect(ask(own, 'notifications', { requestingUrl: 'https://claude.ai/', isMainFrame: true })).toBe(false)
    // Never another origin: a scheme, a look-alike, a suffix match, the
    // sign-in code page's host (the sign-in link window's grant, not this one's).
    for (const url of ['http://claude.ai/', 'https://claude.ai.example/', 'https://xclaude.ai/', 'https://www.claude.ai/', 'https://platform.claude.com/oauth/code/callback?code=x', 'https://example.org/']) {
      expect(ask(own, 'clipboard-sanitized-write', { requestingUrl: url, isMainFrame: true }), url).toBe(false)
    }
    // A sub-frame of another origin inside the claude.ai page, and a request
    // that names no URL of its own, are refused.
    expect(ask(own, 'clipboard-sanitized-write', { requestingUrl: 'https://embed.example/frame', isMainFrame: false })).toBe(false)
    expect(ask({ id: own.id, getURL: () => 'https://claude.ai/artifacts' }, 'clipboard-sanitized-write', { isMainFrame: false })).toBe(false)
    // Another webContents on the partition: nothing.
    expect(ask({ id: 4243 }, 'clipboard-sanitized-write', { requestingUrl: 'https://claude.ai/' })).toBe(false)
  })

  it('ends that grant when the window closes', () => {
    openArtifacts('profile-p3d')
    const { win } = created[0]
    const ask = (): boolean => {
      const cb = vi.fn()
      permissionHandlers[permissionHandlers.length - 1](win.webContents, 'clipboard-sanitized-write', cb, { requestingUrl: 'https://claude.ai/' })
      return cb.mock.calls[0][0]
    }
    expect(ask()).toBe(true)
    win.destroy()
    expect(ask()).toBe(false)
  })

  it('refuses a profile id that is not the expected shape, opening nothing', () => {
    const r = openArtifacts('../evil')
    expect(r.ok).toBe(false)
    expect(created).toHaveLength(0)
  })

  it('opens at the artifacts page', () => {
    expect(ARTIFACTS_URL).toBe('https://claude.ai/artifacts')
  })
})

describe('artifacts navigation — this window holds a live session', () => {
  it('blocks navigation off claude.ai on BOTH will-navigate and will-redirect', () => {
    openArtifacts('profile-p4')
    const h = created[0].win.webContents.handlers
    // will-redirect matters independently: a 302 off claude.ai would otherwise
    // carry the session-bearing window off the allowlist with no will-navigate.
    for (const ev of ['will-navigate', 'will-redirect']) {
      expect(typeof h[ev]).toBe('function')
      const e = { preventDefault: vi.fn() }
      h[ev](e, 'https://evil.example/steal')
      expect(e.preventDefault).toHaveBeenCalled()
    }
  })

  it('allows navigation within claude.ai', () => {
    openArtifacts('profile-p5')
    const h = created[0].win.webContents.handlers
    const e = { preventDefault: vi.fn() }
    h['will-navigate'](e, 'https://claude.ai/artifacts/abc')
    expect(e.preventDefault).not.toHaveBeenCalled()
  })

  it('never hands a non-https scheme to the OS handler', () => {
    openArtifacts('profile-p6')
    const h = created[0].win.webContents.handlers
    // shell.openExternal is an OS-handler sink: file:, ms-msdt:, shell: reach
    // real handlers, and file://attacker-share/ is an NTLM leak. The repo has
    // safeExternalHttpsHref for exactly this; an inline copy that omits the
    // check is how a guarded sink becomes an unguarded one.
    for (const bad of ['file://attacker/share/x.lnk', 'ms-msdt:-id PCWDiagnostic', 'javascript:alert(1)']) {
      h['will-navigate']({ preventDefault: vi.fn() }, bad)
    }
    expect(openedExternal).toEqual([])

    h['will-navigate']({ preventDefault: vi.fn() }, 'https://example.com/ok')
    expect(openedExternal).toEqual(['https://example.com/ok'])
  })

  it('pins the underlying URL control', () => {
    expect(safeExternalHttpsHref('file://x/y')).toBeNull()
    expect(safeExternalHttpsHref('https://example.com/x')).toBe('https://example.com/x')
  })
})
