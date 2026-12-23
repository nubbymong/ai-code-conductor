// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#854): one right click does one thing in a tab whose assistant
 * acts on its own right press. terminal-input.test.ts proves the rule and the
 * signs of a copy; this file mounts the REAL TerminalView (xterm and IPC
 * mocked, the real provider packages composed) and proves the glue: what
 * reaches the program, what the app copies, and when its menu opens (and, at the
 * end, what one wheel notch gives it, #874). After the
 * mount the clock is the test's own (setTimeout and performance.now faked), so
 * no assertion rests on how long a computer takes.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../../src/renderer/providers/compose-at-load'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  const SCREEN = { left: 18, top: 8, width: 800, height: 480 }
  const state = {
    lines: [] as string[],
    cursorRow: 0,
    /** Cells drawn in reverse video: [row, first, past last]. */
    lit: [] as Array<[number, number, number]>,
    tracking: 'any',
    selection: '',
    /** The link under the pointer, as the hover control reports it. */
    link: null as string | null,
    /** The toasts the view raised, by tab. */
    notices: [] as Array<[string, any]>,
  }
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    host: HTMLElement | null = null
    screen: HTMLElement | null = null
    pasted: string[] = []
    osc: Record<number, (data: string) => boolean> = {}
    parser = { registerOscHandler: (id: number, cb: (data: string) => boolean) => { this.osc[id] = cb; return { dispose() {} } } }
    get modes() { return { mouseTrackingMode: state.tracking, bracketedPasteMode: true } }
    buffer = {
      active: {
        type: 'alternate',
        viewportY: 0,
        baseY: 0,
        get length() { return state.lines.length },
        get cursorY() { return state.cursorRow },
        getLine: (y: number) => (y >= 0 && y < state.lines.length ? {
          isWrapped: false,
          translateToString: () => state.lines[y],
          getCell: (x: number) => (x >= 0 && x < 80 ? {
            getChars: () => state.lines[y][x] ?? '',
            getWidth: () => 1,
            isDim: () => 0,
            isInverse: () => (state.lit.some(([row, from, to]) => row === y && x >= from && x < to) ? 1 : 0),
          } : undefined),
        } : undefined),
      },
    }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) {
      this.options = { ...(opts ?? {}) }
      MockTerminal.last = this
    }
    open(el: HTMLElement) {
      this.host = el
      const xterm = el.ownerDocument.createElement('div')
      xterm.className = 'terminal xterm'
      const screen = el.ownerDocument.createElement('div')
      screen.className = 'xterm-screen'
      screen.getBoundingClientRect = () => ({ ...SCREEN, right: SCREEN.left + SCREEN.width, bottom: SCREEN.top + SCREEN.height, x: SCREEN.left, y: SCREEN.top, toJSON() { return {} } }) as DOMRect
      xterm.appendChild(screen)
      el.appendChild(xterm)
      this.element = xterm
      this.screen = screen
      // As the real xterm while the program tracks the mouse: the custom handler first, then one report.
      xterm.addEventListener('wheel', (e) => { if (this.wheel?.(e) !== false) this.dataOut?.('\u001b[<65;1;1M') })
      // As the real xterm gives a key to the program (onKey): not Ctrl+Insert,
      // nor a Ctrl+Shift chord (xterm-keys-given-to-program.test.ts).
      xterm.addEventListener('keydown', (e) => {
        const k = e as KeyboardEvent
        if (k.ctrlKey && (k.shiftKey || k.key === 'Insert')) return
        this.keyOut?.({ key: k.key, domEvent: k })
      })
    }
    keyOut: ((e: { key: string; domEvent: KeyboardEvent }) => void) | null = null
    onKey(cb: (e: { key: string; domEvent: KeyboardEvent }) => void) { this.keyOut = cb; return { dispose() {} } }
    loadAddon() {}
    dataOut: ((data: string) => void) | null = null
    onData(cb: (data: string) => void) {
      const before = this.dataOut
      this.dataOut = before ? (data) => { before(data); cb(data) } : cb
      return { dispose: () => { this.dataOut = before } }
    }
    input(data: string) { this.dataOut?.(data) }
    wheel: ((e: Event) => boolean) | null = null
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler(cb: (e: Event) => boolean) { this.wheel = cb }
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste(text: string) { this.pasted.push(text) }
    clearSelection() { state.selection = '' }
    getSelection() { return state.selection }
    getSelectionPosition() { return undefined }
    dispose() {}
  }
  const sessionState = {
    sessions: [{ id: 's-1', label: 'one', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'codex', model: '', launchedCliVersion: undefined as string | undefined }],
    activeSessionId: 's-1',
    updateSession: (id: string, patch: Record<string, unknown>) => { Object.assign(sessionState.sessions.find((s) => s.id === id) ?? {}, patch) },
  }
  return { MockTerminal, sessionState, state, SCREEN }
})

vi.mock('../../../src/renderer/components/terminal/terminalLinks', async (orig) => ({
  ...(await orig<object>()),
  createLinkHoverControl: () => ({ hover() {}, leave() {}, current: () => H.state.link, dispose() {} }),
}))
vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} proposeDimensions() { return { cols: 80, rows: 24 } } } }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class {} }))
vi.mock('../../../src/renderer/components/terminal/terminalWebgl', () => ({
  installWebglWithRecovery: () => ({ dispose() {}, clearTextureAtlas: () => false, isActive: () => false }),
  createAtlasResync: () => () => {},
}))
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
vi.mock('../../../src/renderer/session-persistence', () => ({ persistLastUsedAccount: () => {} }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/accountGateStore', () => {
  const st = { pendingBySession: {}, open: () => {}, close: () => {} }
  return { useAccountGateStore: Object.assign((sel: any) => sel(st), { getState: () => st }), GATE_CANCELLED: 'cancelled' }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: () => true,
  markSpawned: () => {},
  clearSpawned: () => {},
  killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))
vi.mock('../../../src/renderer/utils/sessionLaunch', () => ({ shouldGateAccountChoice: () => false, formatSpawnError: () => '' }))
// The menu renders as a marker, so a test can see that it opened.
vi.mock('../../../src/renderer/components/TerminalContextMenu', async () => {
  const R = await import('react')
  return { default: () => R.createElement('div', { 'data-testid': 'terminal-context-menu' }) }
})
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  // classicTerminalCopyPaste unset: classic mode, the default.
  const st = { settings: { terminal: {} } }
  return {
    useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st }),
    DEFAULT_TERMINAL_SETTINGS: {},
    gpuRenderingEnabled: () => false,
  }
})
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = { show: () => {}, notify: (id: string, notice: unknown) => { H.state.notices.push([id, notice]) } }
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

// window.electronAPI: setup.ts installed a base; extend with what TerminalView touches.
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    spawn: vi.fn(async () => true),
    onData: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
  },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => 'hello'), writeProgramCopy: vi.fn(async () => true) },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}

// jsdom gaps: no layout, so initTerminal would spin on a 0x0 container.
Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
if (!(document as any).fonts) {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })
}

let rafQueue: FrameRequestCallback[] = []
let rafId = 0
const installRaf = () => {
  const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return ++rafId }
  const cancel = () => {}
  ;(window as any).requestAnimationFrame = req
  ;(globalThis as any).requestAnimationFrame = req
  ;(window as any).cancelAnimationFrame = cancel
  ;(globalThis as any).cancelAnimationFrame = cancel
}
const flushRaf = () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)) }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')

let container: HTMLDivElement
let root: Root
let copied: string[] = []
/** The props of the mounted view, for a tab switched away from. */
let viewProps: Record<string, unknown> = {}

const settleMount = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => { flushRaf(); await Promise.resolve() })
  }
}

// Codex's screen: two lines of transcript and its composer, the cursor there.
const ROWS = ['the answer is here', 'second line of it', '', '> Ask Codex', ...Array<string>(20).fill('')]
/** The first word of the first row, selected as Codex draws a selection. */
const SELECTED: Array<[number, number, number]> = [[0, 0, 3]]

interface Tab { platform?: string; version?: string; provider?: 'claude' | 'codex'; ssh?: boolean; lit?: Array<[number, number, number]>; tracking?: string; shellOnly?: boolean }

const mount = async (tab: Tab = {}) => {
  const provider = tab.provider ?? 'codex'
  ;(window as any).electronPlatform = tab.platform ?? 'win32'
  H.state.lines = ROWS
  H.state.cursorRow = 3
  H.state.lit = tab.lit ?? []
  H.state.tracking = tab.tracking ?? 'any'
  H.state.selection = ''
  H.state.link = null
  H.state.notices = []
  Object.assign(H.sessionState.sessions[0], { provider, launchedCliVersion: tab.version, sessionType: tab.ssh ? 'ssh' : 'local', programCopyHinted: undefined })
  const ssh = tab.ssh ? { host: 'box', port: 22, username: 'someone', remotePath: '/w' } : undefined
  viewProps = { sessionId: 's-1', isActive: true, provider, ssh, shellOnly: tab.shellOnly }
  act(() => { root.render(React.createElement(TerminalView as any, viewProps)) })
  await settleMount()
  const term = H.MockTerminal.last
  expect(term?.screen).toBeTruthy()
  // From here on time moves only as the test moves it (pass).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
  return term
}

/** Another tab is chosen: this one stays mounted and is no longer the active one. */
const leaveTab = () => act(() => { root.render(React.createElement(TerminalView as any, { ...viewProps, isActive: false })) })

/** The clock moved on by `ms`, and whatever the app did in that time. */
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

/** A right click as Chromium sends it: the press, then the context menu. What
 *  reaches the screen element is what xterm would hand to the program. */
const rightClick = async (term: any, over: { shiftKey?: boolean; ctrlKey?: boolean; release?: { shiftKey?: boolean; ctrlKey?: boolean }; row?: number; between?: () => void; after?: () => void } = {}) => {
  let reached = 0
  const onDown = () => { reached += 1 }
  term.screen.addEventListener('mousedown', onDown)
  const at = { bubbles: true, cancelable: true, button: 2, clientX: 200, clientY: H.SCREEN.top + 20 * (over.row ?? 0) + 10, shiftKey: !!over.shiftKey, ctrlKey: !!over.ctrlKey }
  await act(async () => {
    term.screen.dispatchEvent(new MouseEvent('mousedown', at))
    over.between?.()
    // Windows sends the context menu on the button's release, by when a key
    // held at the press may be up.
    term.screen.dispatchEvent(new MouseEvent('contextmenu', { ...at, ...over.release }))
    over.after?.()
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0)
  })
  term.screen.removeEventListener('mousedown', onDown)
  return { reachedProgram: reached === 1 }
}

const menuOpen = () => document.querySelector('[data-testid="terminal-context-menu"]') !== null

beforeEach(() => {
  rafQueue = []
  installRaf()
  copied = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (t: string) => { copied.push(t) }), readText: vi.fn(async () => 'hello') } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  vi.useRealTimers()
  act(() => { root.unmount() })
  container.remove()
  H.MockTerminal.last = null
})

describe('a program that copies and pastes by itself (this computer, Windows and Linux)', () => {
  it.each(['win32', 'linux'])('a plain right click reaches it and opens no menu (%s)', async (platform) => {
    const term = await mount({ platform, version: '0.160.0' })
    const { reachedProgram } = await rightClick(term)
    await pass(2000)
    expect(reachedProgram).toBe(true)
    expect(menuOpen()).toBe(false)
    expect(term.pasted).toEqual([])
  })

  it('Shift and right click opens the menu and is kept from the program', async () => {
    const term = await mount({ version: '0.160.0' })
    const { reachedProgram } = await rightClick(term, { shiftKey: true })
    expect(reachedProgram).toBe(false)
    expect(menuOpen()).toBe(true)
  })

  it('an app selection (Shift and drag) is copied by the app, and the program is not pressed', async () => {
    const term = await mount({ version: '0.160.0' })
    H.state.selection = 'picked text'
    const { reachedProgram } = await rightClick(term)
    expect(reachedProgram).toBe(false)
    expect(copied).toEqual(['picked text'])
    expect(menuOpen()).toBe(false)
  })

  it('a link under the pointer opens no menu on a plain click either, and does on Shift', async () => {
    const term = await mount({ version: '0.160.0' })
    H.state.link = 'https://example.com/a'
    await rightClick(term)
    await pass(2000)
    expect(menuOpen()).toBe(false)
    await rightClick(term, { shiftKey: true })
    expect(menuOpen()).toBe(true)
  })

  it('with Ctrl held it pastes nothing, so the menu waits and opens when no copy shows', async () => {
    const term = await mount({ version: '0.160.0', lit: SELECTED })
    await rightClick(term, { ctrlKey: true })
    await pass(500)
    expect(menuOpen()).toBe(true)
  })
})

// The program may have a selection it copies on this press, or it may ignore the
// press (on its prompt, with the selection in the conversation above): the menu
// must still be there, so no click ends with nobody doing anything.
describe('a program that does both, with something drawn selected at the press', () => {
  it.each(['win32', 'linux'])('no menu when the press copied (%s)', async (platform) => {
    const term = await mount({ platform, version: '0.160.0', lit: SELECTED })
    const { reachedProgram } = await rightClick(term, { after: () => { setTimeout(() => { H.state.lit = [] }, 60) } })
    expect(reachedProgram).toBe(true)
    await pass(2000)
    expect(menuOpen()).toBe(false)
    expect(term.pasted).toEqual([])
  })

  it('the menu opens when the press copied nothing', async () => {
    const term = await mount({ version: '0.160.0', lit: SELECTED })
    const { reachedProgram } = await rightClick(term)
    expect(reachedProgram).toBe(true)
    await pass(300)
    expect(menuOpen()).toBe(false)
    await pass(200)
    expect(menuOpen()).toBe(true)
  })
})

describe('whose click it was is settled at the press, not at the release', () => {
  it('Shift let go before the release still opens the menu the press was taken for', async () => {
    const term = await mount({ version: '0.160.0' })
    const { reachedProgram } = await rightClick(term, { shiftKey: true, release: { shiftKey: false } })
    expect(reachedProgram).toBe(false)
    expect(menuOpen()).toBe(true)
  })

  it('Shift held only at the release leaves the program its press, with no menu over it', async () => {
    const term = await mount({ version: '0.160.0' })
    const { reachedProgram } = await rightClick(term, { release: { shiftKey: true } })
    await pass(2000)
    expect(reachedProgram).toBe(true)
    expect(menuOpen()).toBe(false)
  })

  it('Ctrl let go before the release does not leave a click the program ignores to the program', async () => {
    const term = await mount({ version: '0.160.0' })
    await rightClick(term, { ctrlKey: true, release: { ctrlKey: false } })
    await pass(2000)
    expect(menuOpen()).toBe(true)
  })
})

describe('a program that only copies (macOS, and a version before the paste)', () => {
  it.each([['darwin', '0.160.0'], ['win32', '0.157.1']])('no menu when the press took its highlight off (%s, %s)', async (platform, version) => {
    const term = await mount({ platform, version, lit: SELECTED })
    const { reachedProgram } = await rightClick(term, { after: () => { setTimeout(() => { H.state.lit = [] }, 60) } })
    expect(reachedProgram).toBe(true)
    await pass(300)
    expect(menuOpen()).toBe(false)
    await pass(2000)
    expect(menuOpen()).toBe(false)
  })

  it('the menu opens when the highlight stays, once the wait is over', async () => {
    const term = await mount({ platform: 'darwin', version: '0.160.0', lit: SELECTED })
    await rightClick(term)
    await pass(300)
    expect(menuOpen()).toBe(false)
    await pass(200)
    expect(menuOpen()).toBe(true)
  })

  it('the menu opens at once with nothing drawn selected', async () => {
    const term = await mount({ platform: 'darwin', version: '0.160.0' })
    await rightClick(term)
    expect(menuOpen()).toBe(true)
  })

  // The first wait (400 ms) runs out before the copy shows, and must still open
  // nothing: only the latest press decides.
  it('a second press drops the first wait: one menu decision, the latest', async () => {
    const term = await mount({ platform: 'darwin', version: '0.160.0', lit: SELECTED })
    await rightClick(term)
    await pass(200)
    await rightClick(term, { after: () => { setTimeout(() => { H.state.lit = [] }, 300) } })
    await pass(1000)
    expect(menuOpen()).toBe(false)
  })

  it('a tab left during the wait opens no menu', async () => {
    const term = await mount({ platform: 'darwin', version: '0.160.0', lit: SELECTED })
    await rightClick(term)
    await pass(100)
    leaveTab()
    await pass(1000)
    expect(menuOpen()).toBe(false)
  })
})

describe('a session on another machine', () => {
  // The window the user right clicks in has the focus, as a taken copy needs.
  beforeEach(() => { vi.spyOn(document, 'hasFocus').mockReturnValue(true) })
  afterEach(() => { vi.mocked(document.hasFocus).mockRestore() })

  it.each<[string, () => string]>([
    ['another selection', () => 'p;aGVsbG8='],
    ['more than the app takes', () => `c;${Buffer.from('a'.repeat(100_001)).toString('base64')}`],
  ])('the menu opens when the write on the press was not taken (%s)', async (_what, data) => {
    const term = await mount({ ssh: true, lit: SELECTED })
    await rightClick(term, { after: () => { setTimeout(() => term.osc[52](data()), 60) } })
    await pass(900)
    expect(menuOpen()).toBe(false)
    await pass(200)
    expect(menuOpen()).toBe(true)
  })

  it('no menu when the program wrote a clipboard on the press', async () => {
    const term = await mount({ ssh: true, lit: SELECTED })
    const { reachedProgram } = await rightClick(term, { after: () => { setTimeout(() => term.osc[52]('c;aGVsbG8='), 60) } })
    expect(reachedProgram).toBe(true)
    await pass(300)
    expect(menuOpen()).toBe(false)
    await pass(2000)
    expect(menuOpen()).toBe(false)
  })

  it('the menu opens when it wrote none, and a query is no write', async () => {
    const term = await mount({ ssh: true, lit: SELECTED })
    await rightClick(term, { after: () => { setTimeout(() => term.osc[52]('c;?'), 60) } })
    await pass(900)
    expect(menuOpen()).toBe(false)
    await pass(200)
    expect(menuOpen()).toBe(true)
  })

  // A write counts as the sign of a copy only where main wrote it.
  it('the menu opens when main refused the write on the press', async () => {
    vi.mocked((window as any).electronAPI.clipboard.writeProgramCopy).mockImplementationOnce(async () => false)
    const term = await mount({ ssh: true, lit: SELECTED })
    await rightClick(term, { after: () => { setTimeout(() => term.osc[52]('c;aGVsbG8='), 60) } })
    await pass(900)
    expect(menuOpen()).toBe(false)
    await pass(200)
    expect(menuOpen()).toBe(true)
  })

  it('the app takes the write itself, by its one rule (the copy cases below)', async () => {
    const term = await mount({ ssh: true })
    expect(term.osc[52]('c;aGVsbG8=')).toBe(true)
  })
})

describe('a version the app has not read (a tab brought back when the app opened)', () => {
  it('no menu when the press copied', async () => {
    const term = await mount({ lit: SELECTED })
    const { reachedProgram } = await rightClick(term, { after: () => { setTimeout(() => { H.state.lit = [] }, 60) } })
    expect(reachedProgram).toBe(true)
    await pass(2000)
    expect(menuOpen()).toBe(false)
  })

  it('the menu opens once the wait is over when the highlight stays', async () => {
    const term = await mount({ lit: SELECTED })
    await rightClick(term)
    await pass(300)
    expect(menuOpen()).toBe(false)
    await pass(200)
    expect(menuOpen()).toBe(true)
  })

  it('the menu opens at once with nothing drawn selected', async () => {
    const term = await mount()
    const { reachedProgram } = await rightClick(term)
    expect(reachedProgram).toBe(true)
    expect(menuOpen()).toBe(true)
  })
})

// Only a press the program acts on is noted: every other tab's context menu
// reads its own event and the screen as it is then, as it always did.
describe('a tab whose program does not act on the press reads the click as before', () => {
  it('a Claude Code tab: Shift held only at the release keeps the selection for the menu', async () => {
    const term = await mount({ provider: 'claude' })
    H.state.selection = 'picked text'
    await rightClick(term, { release: { shiftKey: true } })
    expect(menuOpen()).toBe(true)
    expect(copied).toEqual([])
  })

  it('a tab without mouse tracking: Shift held only at the release opens the menu, not a paste', async () => {
    const term = await mount({ version: '0.160.0', tracking: 'none' })
    await rightClick(term, { row: 3, release: { shiftKey: true } })
    expect(menuOpen()).toBe(true)
    expect(term.pasted).toEqual([])
  })

  it('mouse tracking that starts between the press and the menu: the press never reached the program, so the menu opens', async () => {
    const term = await mount({ version: '0.160.0', tracking: 'none' })
    await rightClick(term, { between: () => { H.state.tracking = 'any' } })
    await pass(2000)
    expect(menuOpen()).toBe(true)
  })
})

describe('everything else is as before', () => {
  it('a version before the copy opens the menu at once and presses the program', async () => {
    const term = await mount({ version: '0.155.1', lit: SELECTED })
    const { reachedProgram } = await rightClick(term)
    expect(reachedProgram).toBe(true)
    expect(menuOpen()).toBe(true)
  })

  it('a Claude Code tab opens the menu at once and keeps nothing from the program', async () => {
    const term = await mount({ provider: 'claude', version: '0.160.0' })
    const { reachedProgram } = await rightClick(term, { shiftKey: true })
    expect(reachedProgram).toBe(true)
    expect(menuOpen()).toBe(true)
  })

  it('a program that does not track the mouse is pasted into on the input line, as before', async () => {
    const term = await mount({ version: '0.160.0', tracking: 'none' })
    term.screen.getBoundingClientRect = () => ({ left: 18, top: 8, width: 800, height: 480, right: 818, bottom: 488, x: 18, y: 8, toJSON() { return {} } }) as DOMRect
    await act(async () => {
      term.screen.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 200, clientY: 8 + 20 * 3 + 10 }))
      for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0)
    })
    expect(term.pasted).toEqual(['hello'])
    expect(menuOpen()).toBe(false)
  })

  it('the menu key (no right button) opens the menu as before', async () => {
    const term = await mount({ version: '0.160.0' })
    await act(async () => {
      term.screen.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, clientX: 200, clientY: 100 }))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(menuOpen()).toBe(true)
  })
})

// #854 (ADR-069): a copy a program makes, on this computer or another machine,
// reaches this computer's clipboard (OSC 52), by the one rule of
// shared/program-clipboard.ts. Each limit has a case that fails without it.
describe('a copy a program sends to the terminal', () => {
  const b64 = (text: string): string => Buffer.from(text).toString('base64')
  const written = () => vi.mocked((window as any).electronAPI.clipboard.writeProgramCopy)
  const hinted = () => H.state.notices.filter(([, n]) => n.origin === 'program-copy')

  beforeEach(() => {
    written().mockClear()
    written().mockImplementation(async () => true)
    vi.mocked((window as any).electronAPI.pty.write).mockClear()
    vi.mocked((window as any).electronAPI.clipboard.readText).mockClear()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  })
  afterEach(() => { vi.mocked(document.hasFocus).mockRestore() })

  const press = (term: any, button = 0) => act(() => { term.screen.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button, clientX: 200, clientY: H.SCREEN.top + 10 })) })
  const release = (target: EventTarget, button = 0) => act(() => { target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button })) })
  const click = async (term: any) => { await press(term); await release(term.screen) }
  const keyDown = (term: any, key: string, over: Partial<KeyboardEventInit> = { ctrlKey: true }) => act(() => { term.screen.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...over })) })
  /** The program sends `data` of an OSC 52; true where the app took the sequence. */
  const sends = async (term: any, data: string): Promise<boolean> => {
    let handled = false
    await act(async () => { handled = term.osc[52](data); for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(0) })
    return handled
  }
  const copies = (term: any, text: string) => sends(term, `c;${b64(text)}`)

  it.each<[string, Tab]>([
    ['a plain terminal', { shellOnly: true }],
    ['Claude Code', { provider: 'claude' }],
    ['Codex here', { version: '0.160.0' }],
    ['Codex on another machine', { ssh: true }],
    ['a plain terminal on another machine', { shellOnly: true, ssh: true }],
  ])('%s: a write just after a mouse release in the tab reaches the clipboard, whole', async (_what, tab) => {
    const term = await mount(tab)
    await click(term)
    await pass(1500)
    expect(await copies(term, 'from the program\nsecond line')).toBe(true)
    expect(written().mock.calls).toEqual([['from the program\nsecond line']])
    expect(hinted()).toEqual([])
  })

  it('control characters other than tab and newline are taken out of it', async () => {
    const term = await mount()
    await click(term)
    await copies(term, 'ls\u001b[201~\r\n\techo\u0007')
    expect(written().mock.calls).toEqual([['ls[201~\n\techo']])
  })

  it('a right press is a gesture, before its release', async () => {
    const term = await mount({ ssh: true })
    await press(term, 2)
    await pass(100)
    await copies(term, 'x')
    expect(written()).toHaveBeenCalledTimes(1)
  })

  it('a release outside the tab of a press that began in it is a gesture (a drag past its edge)', async () => {
    const term = await mount()
    await press(term)
    await release(document.body)
    await copies(term, 'x')
    expect(written()).toHaveBeenCalledTimes(1)
  })

  it('a release in the tab of a press that began elsewhere is not', async () => {
    const term = await mount()
    await release(term.screen)
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it.each<[string, Tab, string]>([
    ['Ctrl+C', { ssh: true }, 'c'],
    ['Ctrl+C in a plain terminal', { shellOnly: true, ssh: true }, 'c'],
    ['Codex\'s own copy key, Ctrl+O', { ssh: true }, 'o'],
  ])('%s is a copy key', async (_what, tab, key) => {
    const term = await mount(tab)
    await keyDown(term, key)
    await copies(term, 'x')
    expect(written()).toHaveBeenCalledTimes(1)
  })

  it.each<[string, Tab, string, Partial<KeyboardEventInit>]>([
    ['Ctrl+O where the assistant declares no such key', { provider: 'claude' }, 'o', { ctrlKey: true }],
    ['Ctrl+O in a plain terminal', { shellOnly: true }, 'o', { ctrlKey: true }],
    ['Ctrl+Insert', { ssh: true }, 'Insert', { ctrlKey: true }],
    ['a plain letter', {}, 'c', {}],
    ['Enter', {}, 'Enter', {}],
    ['AltGr (Ctrl+Alt)', {}, 'c', { ctrlKey: true, altKey: true }],
  ])('%s is not', async (_what, tab, key, over) => {
    const term = await mount(tab)
    await keyDown(term, key, over)
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  // The rule of which input counts: what the program in the tab is given.
  const mouse = (target: EventTarget, type: 'mousedown' | 'mouseup', over: MouseEventInit = {}) =>
    act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 200, clientY: H.SCREEN.top + 10, ...over })) })
  const pressAndRelease = async (target: EventTarget, over: MouseEventInit = {}) => {
    await mouse(target, 'mousedown', over)
    await mouse(target, 'mouseup', over)
  }
  const chord = async (term: any, key: string, over: KeyboardEventInit) => {
    await keyDown(term, key, over)
    await pass(0)
  }
  const INPUTS: Array<{ what: string; counts: boolean; tab: Tab; input: (term: any) => Promise<void> }> = [
    { what: 'a click', counts: true, tab: { ssh: true }, input: (term) => pressAndRelease(term.screen) },
    { what: 'a middle click', counts: true, tab: { ssh: true }, input: (term) => pressAndRelease(term.screen, { button: 1 }) },
    { what: 'a press with Shift held, on a Mac', counts: true, tab: { ssh: true, platform: 'darwin' }, input: (term) => pressAndRelease(term.screen, { shiftKey: true }) },
    { what: 'a press with Alt held, not on a Mac', counts: true, tab: { ssh: true }, input: (term) => pressAndRelease(term.screen, { altKey: true }) },
    { what: 'a press with Shift held', counts: false, tab: { ssh: true }, input: (term) => pressAndRelease(term.screen, { shiftKey: true }) },
    { what: 'a press with Option held, on a Mac', counts: false, tab: { ssh: true, platform: 'darwin' }, input: (term) => pressAndRelease(term.screen, { altKey: true }) },
    { what: 'a click while the program does not use the mouse', counts: false, tab: { ssh: true, tracking: 'none' }, input: (term) => pressAndRelease(term.screen) },
    { what: 'a right press while the program does not use the mouse', counts: false, tab: { ssh: true, tracking: 'none' }, input: (term) => pressAndRelease(term.screen, { button: 2 }) },
    { what: 'a right press with nothing selected in a Claude Code tab, which opens the app\'s menu too', counts: true, tab: { ssh: true, provider: 'claude' }, input: (term) => pressAndRelease(term.screen, { button: 2 }) },
    { what: 'a right press on a selection of the app', counts: false, tab: { ssh: true, provider: 'claude' }, input: async (term) => { H.state.selection = 'picked text'; await pressAndRelease(term.screen, { button: 2 }) } },
    { what: 'a right press with Shift, which opens the app\'s menu', counts: false, tab: { ssh: true, platform: 'darwin', provider: 'claude' }, input: (term) => pressAndRelease(term.screen, { button: 2, shiftKey: true }) },
    { what: 'a press with Ctrl on a selection, on a Mac (the menu gesture)', counts: false, tab: { ssh: true, platform: 'darwin' }, input: async (term) => { H.state.selection = 'picked text'; await pressAndRelease(term.screen, { ctrlKey: true }) } },
    { what: 'a press on the frame around the terminal', counts: false, tab: { ssh: true }, input: (term) => pressAndRelease(term.host) },
    { what: 'a side button', counts: false, tab: { ssh: true }, input: (term) => pressAndRelease(term.screen, { button: 3 }) },
    { what: 'Ctrl+Shift+C on a selection of the app', counts: false, tab: { ssh: true }, input: async (term) => { H.state.selection = 'picked text'; await chord(term, 'C', { ctrlKey: true, shiftKey: true }); expect(copied).toEqual(['picked text']) } },
    { what: 'Ctrl+Insert', counts: false, tab: { ssh: true }, input: async (term) => { H.state.selection = 'picked text'; await chord(term, 'Insert', { ctrlKey: true }) } },
  ]

  it.each(INPUTS)('which input counts, row %#', async (row) => {
    const term = await mount(row.tab)
    await row.input(term)
    await copies(term, 'from the program')
    expect(written().mock.calls.length, row.what).toBe(row.counts ? 1 : 0)
  })

  // One press, one release: nothing is left waiting to count a later one.
  it('a release counts once: a later release elsewhere is none of this tab\'s', async () => {
    const term = await mount({ ssh: true })
    await click(term)
    await pass(2001)
    await release(document.body)
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('a release that never came is not waited for once the window has lost the focus', async () => {
    const term = await mount({ ssh: true })
    await press(term)
    await act(async () => { window.dispatchEvent(new FocusEvent('blur')) })
    await pass(60_000)
    await release(document.body)
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('nor once another press begins in the tab', async () => {
    const term = await mount({ ssh: true })
    await press(term)
    await pass(60_000)
    await mouse(term.screen, 'mousedown', { shiftKey: true })
    await mouse(term.screen, 'mouseup', { shiftKey: true })
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('nor once another press begins anywhere else in the window', async () => {
    const term = await mount({ ssh: true })
    await press(term)
    await pass(60_000)
    await mouse(document.body, 'mousedown')
    await mouse(document.body, 'mouseup')
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('what is copied goes to no log', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    vi.mocked((window as any).electronAPI.inputDebug.log).mockClear()
    try {
      const term = await mount({ ssh: true })
      await click(term)
      await copies(term, 'the secret of the program')
      await pass(2001)
      await copies(term, 'a second secret, dropped')
      expect(written()).toHaveBeenCalledTimes(1)
      const logged = JSON.stringify([...consoles.map((c) => c.mock.calls), vi.mocked((window as any).electronAPI.inputDebug.log).mock.calls])
      expect(logged).not.toContain('secret')
    } finally {
      consoles.forEach((c) => c.mockRestore())
    }
  })

  it('a copy key pressed outside the tab is not a gesture', async () => {
    const term = await mount({ ssh: true })
    act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'c', ctrlKey: true })) })
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('with no gesture it is dropped, and the tab says so once', async () => {
    const term = await mount({ ssh: true })
    expect(await copies(term, 'planted')).toBe(true)
    await copies(term, 'planted again')
    expect(written()).not.toHaveBeenCalled()
    expect(hinted()).toHaveLength(1)
    expect(hinted()[0][0]).toBe('s-1')
    expect(hinted()[0][1]).toMatchObject({ text: 'Copy not taken', tone: 'info', untilSeen: true })
    expect(JSON.stringify(hinted())).not.toContain('planted')
  })

  it('nothing the output brings about is a gesture: the terminal\'s own reports', async () => {
    const term = await mount()
    await act(async () => { term.dataOut('\u001b[I'); term.dataOut('\u001b[12;5R') })
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('more than two seconds after the gesture it is dropped', async () => {
    const term = await mount({ ssh: true })
    await click(term)
    await pass(2001)
    await copies(term, 'late')
    expect(written()).not.toHaveBeenCalled()
    expect(hinted()).toHaveLength(1)
  })

  it('a tab that is no longer in front takes nothing', async () => {
    const term = await mount({ ssh: true })
    await click(term)
    leaveTab()
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
    expect(hinted()).toHaveLength(1)
  })

  it('nor does a window that does not have the focus', async () => {
    const term = await mount({ ssh: true })
    await click(term)
    vi.mocked(document.hasFocus).mockReturnValue(false)
    await copies(term, 'x')
    expect(written()).not.toHaveBeenCalled()
  })

  it('a query is answered with nothing: no write, no answer, no read, no hint', async () => {
    const term = await mount({ ssh: true })
    await click(term)
    vi.mocked((window as any).electronAPI.pty.write).mockClear()
    expect(await sends(term, 'c;?')).toBe(true)
    await pass(100)
    expect(written()).not.toHaveBeenCalled()
    expect((window as any).electronAPI.pty.write).not.toHaveBeenCalled()
    expect((window as any).electronAPI.clipboard.readText).not.toHaveBeenCalled()
    expect((navigator.clipboard as any).readText).not.toHaveBeenCalled()
    expect(hinted()).toEqual([])
  })

  it.each([
    ['another selection', () => `p;${Buffer.from('x').toString('base64')}`],
    ['more than 100,000 bytes', () => `c;${Buffer.from('a'.repeat(100_001)).toString('base64')}`],
    ['no text', () => `c;${Buffer.from([0xff, 0xfe]).toString('base64')}`],
  ])('a write of %s is dropped, even just after a gesture', async (_what, data) => {
    const term = await mount({ ssh: true })
    await click(term)
    await sends(term, data())
    expect(written()).not.toHaveBeenCalled()
    expect(hinted()).toHaveLength(1)
  })

  it('a write main refused says so too', async () => {
    written().mockImplementation(async () => false)
    const term = await mount({ ssh: true })
    await click(term)
    await copies(term, 'x')
    expect(hinted()).toHaveLength(1)
  })

  // A program on this computer has the clipboard itself, so a copy it also
  // writes to the terminal is not lost: nothing is said of it there.
  it.each<[string, Tab]>([
    ['Codex', { version: '0.160.0' }],
    ['Claude Code', { provider: 'claude' }],
    ['a plain terminal', { shellOnly: true }],
  ])('in a tab on this computer (%s) a write not taken is dropped without a word', async (_what, tab) => {
    const term = await mount(tab)
    expect(await copies(term, 'no gesture')).toBe(true)
    await click(term)
    await sends(term, 'p;eA==')
    await pass(2001)
    await copies(term, 'late')
    expect(written()).not.toHaveBeenCalled()
    written().mockImplementation(async () => false)
    await click(term)
    await copies(term, 'main said no')
    expect(written()).toHaveBeenCalledTimes(1)
    expect(hinted()).toEqual([])
    expect(H.sessionState.sessions[0]).not.toMatchObject({ programCopyHinted: true })
  })
})

// #874: the wheel over a program that tracks the mouse. The view's part is which tab is given what its assistant states
// (components/terminal/wheelReports.ts counts; wheel-reports-xterm.test.ts runs it through the real xterm). The screen here
// is 480 px high over 24 rows: a notch is 2.5 rows, so two are 5.
describe('the wheel in a tab whose program tracks the mouse', () => {
  const notch = (term: any, over: WheelEventInit = {}) => {
    const event = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true, ...over })
    Object.defineProperty(event, 'wheelDeltaY', { value: -120 })
    term.screen.dispatchEvent(event)
  }
  /** The reports two notches give the program, as main is asked to write them. */
  const twoNotches = async (tab: Tab, over: WheelEventInit = {}): Promise<number> => {
    const term = await mount(tab)
    const write = (window as any).electronAPI.pty.write
    write.mockClear()
    notch(term, over)
    notch(term, over)
    return write.mock.calls.map((c: string[]) => c[1]).join('').split('\u001b[<65;').length - 1
  }

  it('a Codex tab is given the terminal\'s own distance', async () => {
    expect(await twoNotches({ version: '0.179.0' })).toBe(5)
  })

  it('a Codex tab on another machine, whose version is not read, the same', async () => {
    expect(await twoNotches({ ssh: true })).toBe(5)
  })

  it.each<[string, Tab, WheelEventInit]>([
    ['a Claude Code tab', { provider: 'claude', version: '2.1.356' }, {}],
    ['a plain or partner terminal, whatever its assistant', { shellOnly: true, version: '0.179.0' }, {}],
    ['a Codex before the version that draws its screen', { version: '0.155.1' }, {}],
    ['a Codex tab with Shift held', { version: '0.179.0' }, { shiftKey: true }],
  ])('%s: one report a notch, as before', async (_what, tab, over) => {
    expect(await twoNotches(tab, over)).toBe(2)
  })
})
