// @vitest-environment jsdom
/**
 * Plan 2.1.3-beta.32 D53 (planning #563): every copy path of the REAL
 * TerminalView (xterm and IPC mocked; harness: terminalview-right-click-area's)
 * copies through smart copy with the tab's own row of the table, and the menu
 * carries "Copy one line". lib/smartCopy.ts is tested on F15's frames in
 * smart-copy.test.ts; here its two calls are stand-ins that say which row they
 * were handed, so a path that still copies xterm's own text, or hands the
 * wrong row, fails here.
 *
 * The three paths: the copy shortcut (terminalKeybindings' getSelection), a
 * right-click with a selection, and the menu's Copy. A tab that runs no CLI
 * (Terminal only) hands no row. "Copy as shown" (xterm's own text) is offered
 * only in a tab with a row, and copies exactly what the stand-in xterm holds.
 *
 * The menu is the real TerminalContextMenu, its props noted. A selection
 * reaches it only by Shift+right-click (on macOS Shift+Ctrl+click too): a
 * plain right-click on a selection copies it. So every menu test here makes
 * its selection BEFORE the click, goes through the real contextmenu handler,
 * and clicks the real menu's button, which a disabled item would not fire.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  // The .xterm-screen box: 24 rows of 20 px, inside the host div's padding.
  const SCREEN = { left: 18, top: 8, width: 800, height: 480 }
  const state = { lines: [] as string[], cursorRow: 0, selection: '' }
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    host: HTMLElement | null = null
    screen: HTMLElement | null = null
    cleared = 0
    /** Mousedowns xterm's own element heard. */
    mouseDowns = 0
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
      this.host = el
      const xterm = el.ownerDocument.createElement('div')
      xterm.className = 'terminal xterm'
      const screen = el.ownerDocument.createElement('div')
      screen.className = 'xterm-screen'
      screen.getBoundingClientRect = () => ({ ...SCREEN, right: SCREEN.left + SCREEN.width, bottom: SCREEN.top + SCREEN.height, x: SCREEN.left, y: SCREEN.top, toJSON() { return {} } }) as DOMRect
      xterm.appendChild(screen)
      // xterm 6.0's selection on its element's mousedown, the LEFT button only
      // (SelectionService.handleMouseDown): a plain one starts a new
      // selection, dropping the old; a Shift one moves its end.
      xterm.addEventListener('mousedown', (e: MouseEvent) => {
        this.mouseDowns++
        if (e.button !== 0) return
        state.selection = e.shiftKey && state.selection ? 'MOVED' : ''
      })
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
    paste() {}
    clearSelection() { this.cleared++; state.selection = '' }
    getSelection() { return state.selection }
    dispose() {}
  }
  const sessionState = {
    sessions: [
      { id: 's-1', label: 'one', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', model: 'sonnet' },
    ],
    activeSessionId: 's-1',
    updateSession: () => {},
  }
  /** What the keybindings were installed with, and the menu's last props. */
  const seen: { keys: any; menu: any } = { keys: null, menu: null }
  return { MockTerminal, sessionState, state, SCREEN, seen }
})

vi.mock('../../../src/renderer/lib/smartCopy', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/renderer/lib/smartCopy')>()
  const rowName = (wrap: unknown) => (wrap === real.CLAUDE_CODE_WRAP ? 'claude-code' : wrap === real.SECOND_CLI_WRAP ? 'second' : wrap === undefined ? 'none' : 'other')
  return {
    ...real,
    copySelection: (term: { getSelection(): string }, wrap: unknown) => `smart[${rowName(wrap)}]:${term.getSelection()}`,
    copySelectionOneLine: (term: { getSelection(): string }) => `one-line:${term.getSelection()}`,
  }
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
  installTerminalKeybindings: (opts: unknown) => { H.seen.keys = opts; return () => {} },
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
vi.mock('../../../src/renderer/components/TerminalContextMenu', async (importOriginal) => {
  const R = await import('react')
  const real = await importOriginal<typeof import('../../../src/renderer/components/TerminalContextMenu')>()
  return { default: (props: any) => { H.seen.menu = props; return R.createElement(real.default, props) } }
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

const written: string[] = []
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: { writeText: vi.fn(async (text: string) => { written.push(text) }), readText: vi.fn(async () => '') },
})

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

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => { flushRaf(); await Promise.resolve() })
  }
}

/** The provider that is not the default one: the second CLI's tab. */
const SECOND_PROVIDER = PROVIDER_IDS.find((id) => id !== DEFAULT_PROVIDER_ID)

const mount = async (props: Record<string, unknown>) => {
  H.state.lines = ['an answer', ...Array<string>(23).fill('')]
  H.state.cursorRow = 20
  act(() => { root.render(React.createElement(TerminalView as any, { sessionId: 's-1', isActive: true, ...props })) })
  await settle()
  const term = H.MockTerminal.last
  expect(term?.screen).toBeTruthy()
  return term
}

const ticks = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) }

/** A mousedown on the output's first row. */
const mouseDown = async (term: any, init: MouseEventInit) => {
  await act(async () => {
    term.screen.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 200, clientY: H.SCREEN.top + 10, ...init }))
    await ticks()
  })
}

/** A right-click on the output's first row (not the input area); `init` adds
 *  the keys held. */
const rightClick = async (term: any, init: MouseEventInit = {}) => {
  await act(async () => {
    term.screen.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 200, clientY: H.SCREEN.top + 10, ...init }))
    await ticks()
  })
}

/** The whole gesture as a browser sends it: its mousedown, then contextmenu. */
const gesture = async (term: any, init: MouseEventInit) => {
  await mouseDown(term, init)
  await rightClick(term, init)
}

/** The open menu's item with this label, or null. The menu is the one menu
 *  part (2.1.3-beta.38), drawn on the page itself: read from the document. */
const menuItem = (label: string): HTMLButtonElement | null =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')).find((b) => b.querySelector('.svc-mi-l')?.textContent === label) ?? null
const menuOpen = () => document.querySelector('[data-testid="terminal-ctx-repaint"]') !== null
/** A real click on a menu item (a disabled one fires nothing). */
const click = async (button: HTMLButtonElement | null) => {
  expect(button).not.toBeNull()
  await act(async () => { button!.click(); await ticks() })
}

beforeEach(() => {
  rafQueue = []
  installRaf()
  written.length = 0
  H.state.selection = ''
  H.seen.keys = null
  H.seen.menu = null
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  H.MockTerminal.last = null
})

describe('TerminalView: every copy path copies through smart copy with the tab\'s row (D53)', () => {
  const tabs: Array<[string, Record<string, unknown>, string]> = [
    ['a Claude Code tab', { provider: DEFAULT_PROVIDER_ID }, 'claude-code'],
    ['a tab saved before providers (no provider: the default one)', {}, 'claude-code'],
    ['the second CLI\'s tab', { provider: SECOND_PROVIDER }, 'second'],
    ['a Terminal only tab: no row, xterm\'s own text', { shellOnly: true }, 'none'],
  ]

  it('xterm is told to force a selection with Option on macOS, as Shift does elsewhere (the menu names the key)', async () => {
    const term = await mount({ provider: DEFAULT_PROVIDER_ID })
    expect(term.options.macOptionClickForcesSelection).toBe(true)
  })

  it('there is one provider besides the default one: the second CLI\'s, whose tab is tried below', () => {
    expect(SECOND_PROVIDER).toBeTypeOf('string')
    expect(PROVIDER_IDS).toHaveLength(2)
  })

  for (const [name, props, row] of tabs) {
    it(`${name}: the copy shortcut`, async () => {
      await mount(props)
      H.state.selection = 'SEL'
      expect(H.seen.keys.term.getSelection()).toBe(`smart[${row}]:SEL`)
    })

    it(`${name}: a right-click with a selection copies it, and opens no menu`, async () => {
      const term = await mount(props)
      H.state.selection = 'SEL'
      await rightClick(term)
      expect(written).toEqual([`smart[${row}]:SEL`])
      expect(term.cleared).toBe(1)
      expect(H.seen.menu).toBeNull()
      expect(menuOpen()).toBe(false)
    })

    // Planning #563: Shift+right-click keeps a selection for the menu, the
    // only way its copy items get one.
    it(`${name}: Shift+right-click on a selection opens the menu with it kept: nothing copied, nothing cleared`, async () => {
      const term = await mount(props)
      H.state.selection = 'SEL'
      await gesture(term, { button: 2, shiftKey: true })
      expect(menuOpen()).toBe(true)
      expect(H.seen.menu.hasSelection).toBe(true)
      expect(written).toEqual([])
      expect(term.cleared).toBe(0)
      expect(H.state.selection).toBe('SEL')
      expect(menuItem('Copy')?.disabled).toBe(false)
      expect(menuItem('Copy one line')?.disabled).toBe(false)
      if (row === 'none') expect(menuItem('Copy as shown')).toBeNull()
      else expect(menuItem('Copy as shown')?.disabled).toBe(false)
    })

    it(`${name}: Shift+right-click on a selection, then the menu's Copy`, async () => {
      const term = await mount(props)
      H.state.selection = 'SEL'
      await gesture(term, { button: 2, shiftKey: true })
      await click(menuItem('Copy'))
      expect(written).toEqual([`smart[${row}]:SEL`])
      expect(term.cleared).toBe(1)
      expect(menuOpen()).toBe(false)
    })

    it(`${name}: Shift+right-click on a selection, then Copy one line`, async () => {
      const term = await mount(props)
      H.state.selection = 'SEL'
      await gesture(term, { button: 2, shiftKey: true })
      await click(menuItem('Copy one line'))
      expect(written).toEqual(['one-line:SEL'])
      expect(term.cleared).toBe(1)
      expect(menuOpen()).toBe(false)
    })

    // "Copy as shown": xterm's own text, only in a tab smart copy joins rows
    // in (a Terminal only tab already copies as shown).
    it(`${name}: Shift+right-click on a selection, then Copy as shown${row === 'none' ? ' (not offered)' : ': xterm\'s own text'}`, async () => {
      const term = await mount(props)
      H.state.selection = 'SEL'
      await gesture(term, { button: 2, shiftKey: true })
      expect(menuOpen()).toBe(true)
      if (row === 'none') {
        expect(H.seen.menu.onCopyAsShown).toBeUndefined()
        expect(menuItem('Copy as shown')).toBeNull()
        return
      }
      await click(menuItem('Copy as shown'))
      expect(written).toEqual(['SEL'])
      expect(term.cleared).toBe(1)
      expect(menuOpen()).toBe(false)
    })
  }
})

describe('macOS: Ctrl+click is the right-click, and its left mousedown is kept from xterm on a selection (#563)', () => {
  const w = window as unknown as { electronPlatform?: string }
  let was: string | undefined
  beforeEach(() => { was = w.electronPlatform; w.electronPlatform = 'darwin' })
  afterEach(() => { if (was === undefined) delete w.electronPlatform; else w.electronPlatform = was })

  it('Shift+Ctrl+click on a selection opens the menu with it kept, and Copy as shown copies it', async () => {
    const term = await mount({ provider: DEFAULT_PROVIDER_ID })
    H.state.selection = 'SEL'
    await gesture(term, { button: 0, ctrlKey: true, shiftKey: true })
    // xterm never heard the mousedown, so it moved no end of the selection.
    expect(term.mouseDowns).toBe(0)
    expect(H.state.selection).toBe('SEL')
    expect(H.seen.menu.hasSelection).toBe(true)
    expect(written).toEqual([])
    await click(menuItem('Copy as shown'))
    expect(written).toEqual(['SEL'])
  })

  it('a plain Ctrl+click on a selection copies it, as a right-click does, and opens no menu', async () => {
    const term = await mount({ provider: DEFAULT_PROVIDER_ID })
    H.state.selection = 'SEL'
    await gesture(term, { button: 0, ctrlKey: true })
    expect(term.mouseDowns).toBe(0)
    expect(written).toEqual(['smart[claude-code]:SEL'])
    expect(menuOpen()).toBe(false)
  })

  it('a Ctrl+click with nothing selected, a plain click and a right button still reach xterm', async () => {
    const term = await mount({ provider: DEFAULT_PROVIDER_ID })
    await mouseDown(term, { button: 0, ctrlKey: true })
    expect(term.mouseDowns).toBe(1)
    H.state.selection = 'SEL'
    await mouseDown(term, { button: 2 })
    expect(term.mouseDowns).toBe(2)
    expect(H.state.selection).toBe('SEL')
    // A plain click is xterm's: it drops the selection, as it does.
    await mouseDown(term, { button: 0 })
    expect(term.mouseDowns).toBe(3)
    expect(H.state.selection).toBe('')
  })

  it('on Windows, Ctrl + a left mousedown on a selection is xterm\'s: no context-menu gesture there', async () => {
    w.electronPlatform = 'win32'
    const term = await mount({ provider: DEFAULT_PROVIDER_ID })
    H.state.selection = 'SEL'
    await mouseDown(term, { button: 0, ctrlKey: true })
    expect(term.mouseDowns).toBe(1)
  })
})
