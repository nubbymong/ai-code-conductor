// @vitest-environment jsdom
/**
 * Plan 2.1.3-beta.32, lane L9.1 (D50): TerminalView sets the
 * app's own linkHandler on every terminal's options, so a link a program
 * marks itself (OSC 8: Claude Code's sign-in address, fact F11) opens
 * through the same door as a link the app finds: http and https only (MACU42
 * pull request 1), never when its text shows another web address, no confirm
 * question, and a link that did not open says so in the tab's toast; and its hover feeds
 * the record "Copy link address" reads, so the menu copies the real target.
 * A sign-in tab's links go to its account's own door (L9.3).
 *
 * Harness: terminalview-console-repaint.test.tsx's mocks; the menu renders
 * its link as a marker; the found-link addon registers one provider so the
 * found-link door is reached too.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  const rows = { lines: [] as Array<{ text: string; wrapped?: boolean }> }
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    written: string[] = []
    providers: any[] = []
    buffer = {
      active: {
        type: 'normal', viewportY: 0, baseY: 0, cursorY: 0,
        get length() { return rows.lines.length },
        getLine: (y: number) => {
          const r = rows.lines[y]
          if (!r) return undefined
          const padded = r.text.padEnd(MockTerminal.last?.cols ?? 80, ' ')
          // The cells the marked link's text is read from (markedLinkShownText).
          return {
            isWrapped: r.wrapped === true,
            length: padded.length,
            getCell: (x: number) => (x < 0 || x >= padded.length ? undefined : {
              getChars: () => (padded[x] === ' ' ? '' : padded[x]),
              getWidth: () => 1,
              isInvisible: () => 0,
            }),
            translateToString: (trimRight?: boolean, start = 0, end = padded.length) => {
              const s = padded.slice(start, end)
              return trimRight ? s.replace(/\s+$/, '') : s
            },
          }
        },
      },
    }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) }; MockTerminal.last = this }
    open(el: HTMLElement) { this.element = el }
    loadAddon(addon: any) { addon?.activate?.(this) }
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    registerLinkProvider(p: any) { this.providers.push(p); return { dispose() {} } }
    refresh() {}
    paste() {}
    clearSelection() {}
    getSelection() { return '' }
    resize(cols: number, rows: number) { this.cols = cols; this.rows = rows }
    write(data: string, cb?: () => void) { this.written.push(data); cb?.() }
    writeln(data: string) { this.written.push(`${data}\r\n`) }
    dispose() {}
  }
  const sessionState: any = { sessions: [] as any[], activeSessionId: 's-1', updateSession: () => {} }
  return { MockTerminal, sessionState, rows, spawned: new Set<string>(), tokens: new Map<string, number>(), counter: { last: 0 } }
})

vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
    proposeDimensions() { return { cols: 80, rows: 24 } }
  },
}))
// The found-link addon, as far as the view sees it: it registers one provider.
vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: class {
    activate(t: any) { t.registerLinkProvider({ provideLinks: (_y: number, cb: (l: any[]) => void) => cb([{ text: 'x', range: { start: { x: 1, y: 1 }, end: { x: 1, y: 1 } }, activate: () => {} }]) }) }
  },
}))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() { return { dispose() {} } } clearTextureAtlas() {} dispose() {} } }))
vi.mock('../../../src/renderer/components/terminal/atlasCoordinator', () => ({
  atlasCoordinator: { register: () => () => {}, notifyCleared: () => {}, resyncIfBehind: () => {} },
}))
vi.mock('../../../src/renderer/components/terminal/staleGlyphRepaint', () => ({
  createStaleGlyphRepainter: () => ({ schedule() {}, settle() {}, settleStrong() {}, strongIfStale() {}, dispose() {} }),
  shouldRepaintOnOutput: () => false,
  shouldSoftRepaintOnOutput: () => false,
  outputRepaintIntervalMs: () => 1000,
  ACTIVATION_MAX_STALE_MS: 1000,
  WHEEL_ACTIVE_MS: 100,
}))
vi.mock('../../../src/renderer/components/terminal/terminalTheme', () => ({ getTerminalTheme: () => ({ background: '#000000' }) }))
vi.mock('../../../src/renderer/components/terminal/terminalKeybindings', () => ({ installTerminalKeybindings: () => () => {} }))
vi.mock('../../../src/renderer/components/terminal/repaintRegistry', () => ({
  registerRepainter: () => () => {},
  requestResync: () => {},
  scheduleBleedRepaints: () => {},
}))
vi.mock('../../../src/renderer/components/terminal/geometryResync', () => ({
  createGeometryResync: () => ({ fire() {}, dispose() {} }),
}))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState }),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/session-persistence', () => ({
  persistLastUsedAccount: () => {},
  persistSessionProviderAccount: () => Promise.resolve(),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: (id: string) => H.spawned.has(id),
  markSpawned: (id: string) => { H.spawned.add(id); const t = ++H.counter.last; H.tokens.set(id, t); return t },
  isCurrentSpawn: (id: string, t: number | undefined) => H.spawned.has(id) && t !== undefined && H.tokens.get(id) === t,
  clearSpawned: (id: string) => { H.spawned.delete(id); H.tokens.delete(id) },
  killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))
// The menu renders as a marker carrying the link it would copy.
vi.mock('../../../src/renderer/components/TerminalContextMenu', async () => {
  const R = await import('react')
  return { default: (p: { linkUri?: string }) => R.createElement('div', { 'data-testid': 'terminal-context-menu', 'data-link': p.linkUri ?? '' }) }
})
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const st = { settings: { terminal: {} } }
  return {
    useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st }),
    DEFAULT_TERMINAL_SETTINGS: {},
    gpuRenderingEnabled: () => false,
  }
})
// The tab's toast: what it was told, by tab.
const toasts: Array<{ tab: string; text: string }> = []
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = { show: () => {}, notify: (tab: string, n: { text: string }) => { toasts.push({ tab, text: n.text }) } }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/utils/inputDiagnostics', () => ({ installInputDiagnostics: () => () => {}, describeBytes: () => '' }))
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))

const openExternal = vi.fn(async () => {})
const openTerminalLink = vi.fn(async (_url: string, _sessionId: string) => ({ opened: true }))
const openSignInLink = vi.fn(async () => ({ ok: true, via: 'account' }))
const windowOpen = vi.fn()
const confirmAsk = vi.fn(() => true)
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    spawn: vi.fn(() => Promise.resolve({ started: true })),
    onData: vi.fn(() => () => {}),
    onReplayAtHolderSize: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
  },
  ptyIntegrity: { report: vi.fn() },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
  shell: { openExternal, openTerminalLink },
  accountWeb: { openSignInLink },
}
;(window as any).open = windowOpen
;(window as any).confirm = confirmAsk

Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })

let rafQueue: FrameRequestCallback[] = []
const installRaf = () => {
  const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length }
  ;(window as any).requestAnimationFrame = req
  ;(globalThis as any).requestAnimationFrame = req
  ;(window as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).cancelAnimationFrame = () => {}
}
const frame = () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)) }
const microtasks = async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')

const SIGN_IN = 'https://claude.ai/oauth/authorize?x-abcdefghijklmnopqrstuvw_xyzabcdefghijklm_nopq'
const LEFT = { button: 0, ctrlKey: false } as MouseEvent
const ROW = { start: { x: 1, y: 1 }, end: { x: SIGN_IN.length, y: 1 } }

let container: HTMLDivElement
let root: Root

async function mount(session: Record<string, unknown>) {
  H.sessionState.sessions = [{ id: 's-1', label: 'tab', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', shellOnly: true, ...session }]
  act(() => { root.render(React.createElement(TerminalView as any, { sessionId: 's-1', cwd: 'C:/proj', isActive: true, shellOnly: true })) })
  await act(async () => {
    frame()
    await microtasks()
    frame()
    await microtasks()
  })
  const term = H.MockTerminal.last
  expect(term, 'the terminal was made').toBeTruthy()
  return term
}
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) })
const shows = (text: string) => { H.rows.lines = [{ text }] }

beforeEach(() => {
  rafQueue = []
  installRaf()
  H.spawned.clear()
  H.tokens.clear()
  H.MockTerminal.last = null
  H.rows.lines = []
  openExternal.mockClear()
  openTerminalLink.mockClear()
  toasts.length = 0
  openSignInLink.mockClear()
  windowOpen.mockClear()
  confirmAsk.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('TerminalView: the app\'s own handler for marked links (D50)', () => {
  it('every terminal\'s options carry the app\'s linkHandler, for http and https links only', async () => {
    const term = await mount({})
    const h = term.options.linkHandler
    expect(h, 'options.linkHandler is set').toBeTruthy()
    expect(typeof h.activate).toBe('function')
    expect(typeof h.hover).toBe('function')
    expect(typeof h.leave).toBe('function')
    expect(h.allowNonHttpProtocols).toBe(false)
  })

  it('a marked link opens through the same door as a found link: once, on main\'s terminal-link channel with the tab\'s id, no confirm question, no window.open', async () => {
    const term = await mount({})
    shows(SIGN_IN)
    term.options.linkHandler.activate(LEFT, SIGN_IN, ROW)
    await settle()
    expect(openTerminalLink).toHaveBeenCalledExactlyOnceWith(SIGN_IN, 's-1')
    expect(openExternal).not.toHaveBeenCalled()
    expect(toasts).toEqual([])
    expect(confirmAsk).not.toHaveBeenCalled()
    expect(windowOpen).not.toHaveBeenCalled()
    // The found-link door is the same one.
    let found: any[] = []
    term.providers[0].provideLinks(1, (links: any[]) => { found = links })
    found[0].activate(LEFT, 'https://docs.example.org/a')
    await settle()
    expect(openTerminalLink).toHaveBeenLastCalledWith('https://docs.example.org/a', 's-1')
  })

  it('an http link, found or marked, opens the same way (a dev server\'s address)', async () => {
    const term = await mount({})
    shows('http://localhost:3000')
    term.options.linkHandler.activate(LEFT, 'http://localhost:3000/', { start: { x: 1, y: 1 }, end: { x: 21, y: 1 } })
    await settle()
    expect(openTerminalLink).toHaveBeenLastCalledWith('http://localhost:3000/', 's-1')
    let found: any[] = []
    term.providers[0].provideLinks(1, (links: any[]) => { found = links })
    found[0].activate(LEFT, 'http://localhost:5173')
    await settle()
    expect(openTerminalLink).toHaveBeenLastCalledWith('http://localhost:5173/', 's-1')
    expect(openTerminalLink).toHaveBeenCalledTimes(2)
    expect(openExternal).not.toHaveBeenCalled()
    expect(toasts).toEqual([])
  })

  it('a marked link whose text shows another web address is not opened', async () => {
    const term = await mount({})
    shows('https://claude.ai/login')
    term.options.linkHandler.activate(LEFT, 'https://example.org/steal', { start: { x: 1, y: 1 }, end: { x: 23, y: 1 } })
    await settle()
    expect(openExternal).not.toHaveBeenCalled()
    expect(openTerminalLink).not.toHaveBeenCalled()
    expect(windowOpen).not.toHaveBeenCalled()
    // Not in silence: the tab's toast says so.
    expect(toasts).toEqual([{ tab: 's-1', text: 'Not opened' }])
  })

  it('a link that is neither http nor https, found or marked, is not opened, and the tab says Not opened', async () => {
    const term = await mount({})
    for (const uri of ['file:///C:/Windows/system32/calc.exe', 'javascript:alert(1)', 'http://user:pass@docs.example.org/a']) {
      shows(uri)
      term.options.linkHandler.activate(LEFT, uri, { start: { x: 1, y: 1 }, end: { x: uri.length, y: 1 } })
    }
    let found: any[] = []
    term.providers[0].provideLinks(1, (links: any[]) => { found = links })
    found[0].activate(LEFT, 'file:///C:/x')
    await settle()
    expect(openExternal).not.toHaveBeenCalled()
    expect(openTerminalLink).not.toHaveBeenCalled()
    expect(windowOpen).not.toHaveBeenCalled()
    expect(toasts).toHaveLength(4)
    expect(new Set(toasts.map((t) => t.text))).toEqual(new Set(['Not opened']))
  })

  it('Copy link address takes the marked link\'s real target, not its text', async () => {
    const term = await mount({})
    shows('Sign in here')
    term.options.linkHandler.hover(LEFT, SIGN_IN, { start: { x: 1, y: 1 }, end: { x: 12, y: 1 } })
    await act(async () => {
      term.element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 }))
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    })
    const menu = document.querySelector('[data-testid="terminal-context-menu"]')
    expect(menu, 'the menu opened').not.toBeNull()
    expect(menu!.getAttribute('data-link')).toBe(SIGN_IN)
  })

  it('a sign-in tab\'s marked link goes to its account\'s own door, never the system browser (L9.3)', async () => {
    const term = await mount({ sessionType: 'ssh', remoteAccountSignIn: true, transient: true, profileId: 'profile-abc1', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } })
    shows(SIGN_IN)
    term.options.linkHandler.activate(LEFT, SIGN_IN, ROW)
    await settle()
    expect(openSignInLink).toHaveBeenCalledExactlyOnceWith('profile-abc1', SIGN_IN)
    expect(openExternal).not.toHaveBeenCalled()
  })
})
