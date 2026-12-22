// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#854): one right click does one thing in a tab whose assistant
 * acts on its own right press. terminal-input.test.ts proves the rule and the
 * signs of a copy; this file mounts the REAL TerminalView (xterm and IPC
 * mocked, the real provider packages composed) and proves the glue: what
 * reaches the program, what the app copies, and when its menu opens. After the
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
    }
    loadAddon() {}
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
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
    updateSession: () => {},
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
  const st = { show: () => {} }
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
  clipboard: { readText: vi.fn(async () => 'hello') },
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

interface Tab { platform?: string; version?: string; provider?: 'claude' | 'codex'; ssh?: boolean; lit?: Array<[number, number, number]>; tracking?: string }

const mount = async (tab: Tab = {}) => {
  const provider = tab.provider ?? 'codex'
  ;(window as any).electronPlatform = tab.platform ?? 'win32'
  H.state.lines = ROWS
  H.state.cursorRow = 3
  H.state.lit = tab.lit ?? []
  H.state.tracking = tab.tracking ?? 'any'
  H.state.selection = ''
  H.state.link = null
  Object.assign(H.sessionState.sessions[0], { provider, launchedCliVersion: tab.version, sessionType: tab.ssh ? 'ssh' : 'local' })
  const ssh = tab.ssh ? { host: 'box', port: 22, username: 'someone', remotePath: '/w' } : undefined
  viewProps = { sessionId: 's-1', isActive: true, provider, ssh }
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

  it('the handler never takes the write for itself', async () => {
    const term = await mount({ ssh: true })
    expect(term.osc[52]('c;aGVsbG8=')).toBe(false)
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

  it('a Claude Code tab opens the menu, watches no clipboard write and keeps nothing from the program', async () => {
    const term = await mount({ provider: 'claude', version: '0.160.0' })
    const { reachedProgram } = await rightClick(term, { shiftKey: true })
    expect(reachedProgram).toBe(true)
    expect(menuOpen()).toBe(true)
    expect(term.osc[52]).toBeUndefined()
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
