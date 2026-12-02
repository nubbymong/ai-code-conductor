// @vitest-environment jsdom
/**
 * aicc_planning#497: TerminalView's right-click handler pastes blind ONLY when
 * the click lands on the input area (the cursor's row, or the box drawn around
 * it). terminal-input.test.ts proves the pure pieces (isClickOnInputArea,
 * clickBufferRow, contextMenuClickRow, resolveContextMenuIntent); this file
 * mounts the REAL TerminalView (xterm and IPC mocked) and proves the one line of
 * glue that hands the click's row to the resolver. A handler that passes the
 * cursor's row instead of the clicked row, or drops the row, pastes on a click
 * at the top right of the terminal again (the owner's report) and fails here.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const RULE = '\u2500'.repeat(40)
const POINTER = '\u276f'

const H = vi.hoisted(() => {
  // The .xterm-screen box: 24 rows of 20 px, inside the host div's padding.
  const SCREEN = { left: 18, top: 8, width: 800, height: 480 }
  const state = { lines: [] as string[], cursorRow: 0 }
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    host: HTMLElement | null = null
    screen: HTMLElement | null = null
    pasted: string[] = []
    buffer = {
      active: {
        type: 'normal',
        viewportY: 0,
        baseY: 0,
        get length() { return state.lines.length },
        get cursorY() { return state.cursorRow },
        getLine: (y: number) => (y >= 0 && y < state.lines.length ? { translateToString: () => state.lines[y] } : undefined),
      },
    }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) {
      this.options = { ...(opts ?? {}) }
      MockTerminal.last = this
    }
    open(el: HTMLElement) {
      // xterm's DOM, as far as the handler reads it: the terminal element inside
      // the host div, the screen inside that.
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
    clearSelection() {}
    getSelection() { return '' }
    dispose() {}
  }
  const sessionState = {
    sessions: [
      { id: 's-1', label: 'one', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet' },
    ],
    activeSessionId: 's-1',
    updateSession: () => {},
  }
  return { MockTerminal, sessionState, state, SCREEN }
})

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
  // One line of text on the clipboard: a paste the handler takes straight in.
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

const settleMount = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => { flushRaf(); await Promise.resolve() })
  }
}

// Claude Code's screen: output, then its prompt between two rules with the
// cursor on the prompt row, then its footer. Each row is 20 px from y = 8.
const SCREEN_ROWS = [
  'PS C:\\work> claude', // 0
  'an answer', // 1
  '', // 2
  RULE, // 3 box top
  `${POINTER} fix the tests`, // 4 prompt row, the cursor on it
  RULE, // 5 box bottom
  '  ? for shortcuts', // 6 footer
  ...Array<string>(17).fill(''),
]
const rowY = (row: number) => H.SCREEN.top + 20 * row + 10

const mount = async () => {
  H.state.lines = SCREEN_ROWS
  H.state.cursorRow = 4
  act(() => { root.render(React.createElement(TerminalView as any, { sessionId: 's-1', isActive: true })) })
  await settleMount()
  const term = H.MockTerminal.last
  expect(term?.screen).toBeTruthy()
  return term
}

const rightClick = async (target: Element, clientX: number, clientY: number) => {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX, clientY }))
    // The handler awaits the clipboard read before it pastes.
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

const menuOpen = () => document.querySelector('[data-testid="terminal-context-menu"]') !== null

beforeEach(() => {
  rafQueue = []
  installRaf()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  H.MockTerminal.last = null
})

describe('TerminalView right-click: a blind paste only on the input area (aicc_planning#497)', () => {
  it('a right-click on the prompt row pastes straight in, no menu', async () => {
    const term = await mount()
    await rightClick(term.screen, 200, rowY(4))
    expect(term.pasted).toEqual(['hello'])
    expect(menuOpen()).toBe(false)
  })

  it('a right-click on a border of the box around the prompt pastes too', async () => {
    const term = await mount()
    await rightClick(term.screen, 200, rowY(5))
    expect(term.pasted).toEqual(['hello'])
    expect(menuOpen()).toBe(false)
  })

  it('a right-click at the top right of the terminal (output) opens the menu and pastes nothing', async () => {
    const term = await mount()
    await rightClick(term.screen, H.SCREEN.left + H.SCREEN.width - 5, rowY(0))
    expect(term.pasted).toEqual([])
    expect(menuOpen()).toBe(true)
  })

  it('a right-click on the footer under the box opens the menu and pastes nothing', async () => {
    const term = await mount()
    await rightClick(term.screen, 200, rowY(6))
    expect(term.pasted).toEqual([])
    expect(menuOpen()).toBe(true)
  })

  it('a right-click on the host div\'s padding (outside .xterm-screen) opens the menu and pastes nothing', async () => {
    const term = await mount()
    // Above the screen's top edge, in the 8 px of padding, level with nothing.
    await rightClick(term.host, 200, 3)
    expect(term.pasted).toEqual([])
    expect(menuOpen()).toBe(true)
  })
})
