// @vitest-environment jsdom
/**
 * planning #512: TerminalView's glue for the tmux drag-select. The drag itself is
 * proved in tmux-drag-select.test.ts (the state machine) and
 * tmux-drag-select-xterm.test.ts (on xterm itself); this file mounts the REAL
 * TerminalView (xterm, IPC and the drag-select mocked) and proves that every
 * copy, and every "is anything selected", reads the drag-select's text rather
 * than xterm's own getSelection -- which holds the visible rows only, the
 * owner's report -- and that a wheel notch mid-drag is consumed.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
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
    wheelHandler: ((e: WheelEvent) => boolean) | null = null
    cleared = 0
    // What xterm itself holds: the visible rows only.
    ownSelection = ''
    pasted: string[] = []
    textarea: HTMLTextAreaElement | null = null
    // How often xterm's own listeners ran (a native copy, a right-click).
    ownCopyRuns = 0
    ownContextMenuRuns = 0
    buffer = {
      active: {
        type: 'alternate',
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
      this.host = el
      const xterm = el.ownerDocument.createElement('div')
      xterm.className = 'terminal xterm'
      const screen = el.ownerDocument.createElement('div')
      screen.className = 'xterm-screen'
      screen.getBoundingClientRect = () => ({ ...SCREEN, right: SCREEN.left + SCREEN.width, bottom: SCREEN.top + SCREEN.height, x: SCREEN.left, y: SCREEN.top, toJSON() { return {} } }) as DOMRect
      xterm.appendChild(screen)
      const textarea = el.ownerDocument.createElement('textarea')
      textarea.className = 'xterm-helper-textarea'
      xterm.appendChild(textarea)
      el.appendChild(xterm)
      this.element = xterm
      this.screen = screen
      this.textarea = textarea
      // xterm's own listeners on term.element, as @xterm/xterm 6.0.0 registers
      // them. A copy (CoreBrowserTerminal._initGlobal, Clipboard.copyHandler)
      // answers from xterm's selection, the visible rows; a right-click
      // (Clipboard.rightClickHandler) puts that selection in the helper
      // textarea and selects it, ready for a native Copy or Cut.
      xterm.addEventListener('copy', (ev) => {
        if (!this.ownSelection) return
        this.ownCopyRuns++
        ;(ev as ClipboardEvent).clipboardData?.setData('text/plain', this.ownSelection)
        ev.preventDefault()
      })
      xterm.addEventListener('contextmenu', () => {
        this.ownContextMenuRuns++
        textarea.value = this.ownSelection
        textarea.select()
      })
    }
    loadAddon() {}
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler(h: (e: WheelEvent) => boolean) { this.wheelHandler = h }
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste(text: string) { this.pasted.push(text) }
    clearSelection() { this.cleared++ }
    getSelection() { return this.ownSelection }
    dispose() {}
  }
  // The drag-select TerminalView installs: its text stands for the stitched
  // selection, longer than the screen.
  const drag = {
    text: '',
    dragging: false,
    // CCC holds a selection; a read can let it go (letGoOnRead), as a row that
    // no longer shows its checked text does.
    held: false,
    letGoOnRead: false,
    installed: [] as Array<{ term: unknown; scroller: unknown; opts: { newline: string; linuxPrimary?: boolean } }>,
    handle: {
      selectionText: () => {
        if (drag.letGoOnRead) drag.held = false
        return drag.text
      },
      owned: () => drag.held,
      clear: () => { drag.clears++ },
      dragging: () => drag.dragging,
      dispose: () => { drag.disposed++ },
    },
    clears: 0,
    disposed: 0,
  }
  const kb: { opts: any } = { opts: null }
  const menu: { props: any } = { props: null }
  const sessionState = {
    sessions: [
      { id: 's-1', label: 'one', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet' },
    ],
    activeSessionId: 's-1',
    updateSession: () => {},
  }
  return { MockTerminal, sessionState, state, SCREEN, drag, kb, menu }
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
vi.mock('../../../src/renderer/components/terminal/terminalKeybindings', () => ({
  installTerminalKeybindings: (opts: any) => {
    H.kb.opts = opts
    return () => {}
  },
}))
vi.mock('../../../src/renderer/components/terminal/tmuxDragSelect', () => ({
  installTmuxDragSelect: (term: unknown, scroller: unknown, opts: { newline: string; linuxPrimary?: boolean }) => {
    H.drag.installed.push({ term, scroller, opts })
    return H.drag.handle
  },
}))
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
// The menu renders as a marker and hands its props to the test.
vi.mock('../../../src/renderer/components/TerminalContextMenu', async () => {
  const R = await import('react')
  return {
    default: (props: any) => {
      H.menu.props = props
      return R.createElement('div', { 'data-testid': 'terminal-context-menu' })
    },
  }
})
vi.mock('../../../src/renderer/stores/settingsStore', () => {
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

Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
if (!(document as any).fonts) {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })
}

const copied: string[] = []
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: async (t: string) => { copied.push(t) }, readText: async () => '' },
  configurable: true,
})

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

// An output screen with the cursor on the last row: a right-click on row 0 is
// on output, not on the input area.
const SCREEN_ROWS = ['some output', ...Array<string>(23).fill('')]
const rowY = (row: number) => H.SCREEN.top + 20 * row + 10
const STITCHED = 'a line scrolled over\r\nanother\r\nthe anchor line'

const mount = async () => {
  H.state.lines = SCREEN_ROWS
  H.state.cursorRow = 23
  act(() => { root.render(React.createElement(TerminalView as any, { sessionId: 's-1', isActive: true })) })
  await settleMount()
  const term = H.MockTerminal.last
  expect(term?.screen).toBeTruthy()
  return term
}

const rightClick = async (target: Element, clientX: number, clientY: number) => {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX, clientY }))
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

beforeEach(() => {
  rafQueue = []
  installRaf()
  copied.length = 0
  H.drag.text = ''
  H.drag.dragging = false
  H.drag.held = false
  H.drag.letGoOnRead = false
  H.drag.installed.length = 0
  H.drag.clears = 0
  H.drag.disposed = 0
  H.kb.opts = null
  H.menu.props = null
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  H.MockTerminal.last = null
  delete (window as any).electronPlatform
})

describe('TerminalView: every copy reads the tmux drag-select\'s text (planning #512)', () => {
  it('installs the drag-select on the terminal, with the wheel controller and xterm\'s line break', async () => {
    const term = await mount()
    expect(H.drag.installed).toHaveLength(1)
    expect(H.drag.installed[0].term).toBe(term)
    // The #85 controller, the one the wheel steps through.
    expect(typeof (H.drag.installed[0].scroller as any).stepFromDrag).toBe('function')
    expect(H.drag.installed[0].opts.newline).toBe('\n')
  })

  it.each([
    ['no platform at all', undefined, false],
    ['win32', 'win32', false],
    ['darwin', 'darwin', false],
    ['linux', 'linux', true],
  ] as const)('keeps the primary selection (a middle click) on the drag-select\'s text on Linux only: %s', async (_name, platform, expected) => {
    if (platform) (window as any).electronPlatform = platform
    await mount()
    expect(H.drag.installed[0].opts.linuxPrimary).toBe(expected)
  })

  it('joins lines with CRLF on Windows, as xterm\'s own copy does there', async () => {
    ;(window as any).electronPlatform = 'win32'
    await mount()
    expect(H.drag.installed[0].opts.newline).toBe('\r\n')
  })

  it('Ctrl+Shift+C copies the drag-select\'s text, not only the rows xterm holds, and clears it through the drag-select', async () => {
    const term = await mount()
    term.ownSelection = 'the anchor line'
    H.drag.text = STITCHED
    expect(H.kb.opts.term.getSelection()).toBe(STITCHED)
    H.kb.opts.term.clearSelection()
    expect(H.drag.clears).toBe(1)
  })

  it('a right-click with a drag-select selection copies its text and clears it', async () => {
    const term = await mount()
    term.ownSelection = 'the anchor line'
    H.drag.text = STITCHED
    await rightClick(term.screen, 200, rowY(0))
    expect(copied).toEqual([STITCHED])
    expect(H.drag.clears).toBe(1)
  })

  it('the menu says nothing is selected when the drag-select holds nothing, and its Copy takes the drag-select\'s text', async () => {
    const term = await mount()
    // xterm still reports a selection the drag-select has dropped: not shown.
    term.ownSelection = 'stale'
    await rightClick(term.screen, 200, rowY(0))
    expect(H.menu.props).toBeTruthy()
    expect(H.menu.props.hasSelection).toBe(false)
    expect(copied).toEqual([])
    H.drag.text = STITCHED
    await act(async () => { await H.menu.props.onCopy() })
    expect(copied).toEqual([STITCHED])
    expect(H.drag.clears).toBe(1)
  })

  it('a right-click on the input area, with a drag-select selection the read let go, opens the menu: nothing is pasted blind', async () => {
    const term = await mount()
    // Held when the click came; the read finds a row that no longer shows its
    // text and lets the selection go, so what it returns is ''.
    H.drag.held = true
    H.drag.letGoOnRead = true
    H.drag.text = ''
    await rightClick(term.screen, 200, rowY(23))
    expect(term.pasted).toEqual([])
    expect(copied).toEqual([])
    expect(H.menu.props).toBeTruthy()
    expect(H.menu.props.hasSelection).toBe(false)
  })

  it('the same click with nothing held at all still pastes straight in (classic right-click)', async () => {
    const term = await mount()
    H.drag.held = false
    H.drag.text = ''
    await rightClick(term.screen, 200, rowY(23))
    expect(term.pasted).toEqual(['hello'])
    expect(H.menu.props).toBeNull()
  })

  it('a right-click on the input area with a selection the read keeps copies it, and pastes nothing', async () => {
    const term = await mount()
    H.drag.held = true
    H.drag.text = STITCHED
    await rightClick(term.screen, 200, rowY(23))
    expect(copied).toEqual([STITCHED])
    expect(term.pasted).toEqual([])
  })

  // The routes below reach the terminal as a DOM 'copy' event, not through
  // selectionText(): macOS Cmd+C (isCopyChord rejects the meta key, xterm passes
  // the key on, and the Edit menu's role 'copy' fires the event) and a click on
  // Edit > Copy (macOS only: the window is frameless elsewhere), and Ctrl+Insert
  // on Windows and Linux (not run). Ctrl+C at a focused terminal is ^C to the
  // PTY, never a copy event. xterm answers the event from ITS selection.
  describe('a native copy event (planning #512)', () => {
    /** What a native copy puts on the clipboard: every setData, and whether the event was claimed. */
    const nativeCopy = (target: Element) => {
      const set: Array<[string, string]> = []
      const ev = Object.assign(new Event('copy', { bubbles: true, cancelable: true }), {
        clipboardData: { setData: (type: string, data: string) => { set.push([type, data]) } },
      })
      target.dispatchEvent(ev)
      return { set, defaultPrevented: ev.defaultPrevented }
    }

    it('takes the drag-select\'s text, and xterm\'s own listener, which holds only the visible rows, never answers', async () => {
      const term = await mount()
      term.ownSelection = 'the anchor line'
      H.drag.held = true
      H.drag.text = STITCHED
      const got = nativeCopy(term.textarea)
      expect(got.set).toEqual([['text/plain', STITCHED]])
      expect(got.defaultPrevented).toBe(true)
      expect(term.ownCopyRuns).toBe(0)
    })

    it('with the selection the read let go (a row no longer shows its checked text) is an empty copy, never xterm\'s rows', async () => {
      const term = await mount()
      term.ownSelection = 'the anchor line'
      H.drag.held = true
      H.drag.letGoOnRead = true
      H.drag.text = ''
      const got = nativeCopy(term.textarea)
      expect(got.set).toEqual([['text/plain', '']])
      expect(got.defaultPrevented).toBe(true)
      expect(term.ownCopyRuns).toBe(0)
    })

    it('with nothing held is xterm\'s own, as before, even while the drag-select still has a text', async () => {
      const term = await mount()
      term.ownSelection = 'a selection of xterm\'s own'
      H.drag.held = false
      H.drag.text = STITCHED
      const got = nativeCopy(term.textarea)
      expect(got.set).toEqual([['text/plain', 'a selection of xterm\'s own']])
      expect(got.defaultPrevented).toBe(true)
      expect(term.ownCopyRuns).toBe(1)
    })

    it('a right-click reaches CCC\'s handler only: xterm\'s own right-click handler, which would put its visible rows in the helper textarea for a native Copy or Cut, never runs', async () => {
      const term = await mount()
      term.ownSelection = 'the anchor line'
      H.drag.held = true
      H.drag.text = STITCHED
      await rightClick(term.screen, 200, rowY(0))
      expect(copied).toEqual([STITCHED])
      expect(term.ownContextMenuRuns).toBe(0)
      expect(term.textarea.value).toBe('')
    })

    it('is claimed in the capture phase on the terminal\'s container, and released in the same phase', async () => {
      const add = EventTarget.prototype.addEventListener
      const remove = EventTarget.prototype.removeEventListener
      const added: Array<{ on: unknown; fn: unknown; capture: unknown }> = []
      const removed: Array<{ on: unknown; fn: unknown; capture: unknown }> = []
      const addSpy = vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, type: string, fn: any, opts?: any) {
        if (type === 'copy') added.push({ on: this, fn, capture: opts })
        return add.call(this, type, fn, opts)
      } as typeof add)
      const removeSpy = vi.spyOn(EventTarget.prototype, 'removeEventListener').mockImplementation(function (this: EventTarget, type: string, fn: any, opts?: any) {
        if (type === 'copy') removed.push({ on: this, fn, capture: opts })
        return remove.call(this, type, fn, opts)
      } as typeof remove)
      try {
        const term = await mount()
        const mine = added.filter((a) => a.on === term.host)
        expect(mine).toHaveLength(1)
        expect(mine[0].capture).toBe(true)
        act(() => { root.unmount() })
        root = createRoot(container)
        expect(removed.filter((r) => r.on === term.host)).toEqual([{ on: term.host, fn: mine[0].fn, capture: true }])
      } finally {
        addSpy.mockRestore()
        removeSpy.mockRestore()
      }
    })
  })

  it('a wheel notch while the drag is stepping tmux is consumed; otherwise the wheel is handled as before', async () => {
    const term = await mount()
    const ev = () => {
      const e = new WheelEvent('wheel', { deltaY: -100, cancelable: true })
      return { e, result: term.wheelHandler!(e) }
    }
    H.drag.dragging = true
    const during = ev()
    expect(during.result).toBe(false)
    expect(during.e.defaultPrevented).toBe(true)
    H.drag.dragging = false
    // A local session: the #85 controller is not armed, so xterm scrolls.
    const after = ev()
    expect(after.result).toBe(true)
    expect(after.e.defaultPrevented).toBe(false)
  })

  it('the drag-select goes with the terminal', async () => {
    await mount()
    act(() => { root.unmount() })
    root = createRoot(container)
    expect(H.drag.disposed).toBe(1)
  })
})
