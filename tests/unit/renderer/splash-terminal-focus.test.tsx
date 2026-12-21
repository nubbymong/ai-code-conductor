// @vitest-environment jsdom
/**
 * No terminal takes the keyboard under the start screen (2.1.3-beta.42, WAIT42 PR 6, #825).
 *
 * A start that restores with nothing asked builds its front tab's terminal under the splash, and the terminal takes the focus on its own (its attach,
 * the tab becoming active, the window taking the keyboard). A blind Enter or Escape would then go into a session that cannot be seen. While the splash
 * is up (splash=1 in the window's address, and main has not said splash-gone) no terminal takes the focus on its own; at the word the front tab takes
 * it, as it would have, unless the user is typing in an input or a modal is up. A command chip's hand-off follows the user's own press and is not held.
 * A start with no splash in its address is as it was.
 *
 * The real TerminalView and the real useActiveTabEffect are drawn (xterm and the IPC mocked), with a controlled frame clock.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { SPLASH_HOLD_MAX_MS } from '../../../src/renderer/lib/splash-hold'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0 } }
    focus: any
    scrollToBottom = () => {}
    constructor(opts?: any) {
      this.options = { ...(opts ?? {}) }
      const calls: unknown[] = []
      const f: any = () => { calls.push(1) }
      f.calls = calls
      f.mockClear = () => { calls.length = 0 }
      this.focus = f
      MockTerminal.last = this
    }
    open(el: HTMLElement) { this.element = el }
    loadAddon() {}
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste() {}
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
  return { MockTerminal, sessionState }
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
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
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
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
  splash: {
    gone: () => splashIsGone,
    onGone: (cb: () => void) => { if (splashIsGone) cb(); else onSplashGone.add(cb); return () => { onSplashGone.delete(cb) } },
  },
}

// jsdom gaps: no layout, so initTerminal would spin on a 0x0 container.
Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO
// The terminal font is already loaded (check() true), as it is for every
// terminal after the first, so the view starts on its first frame (#313: only
// a terminal built before its font has loaded waits for it; that wait is
// covered in terminalview-font-wait.test.tsx).
if (!(document as any).fonts) {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true }, configurable: true })
}

// Controlled rAF so we can open/close a modal in the dispatch->frame window.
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

const focusCalls = () => (H.MockTerminal.last ? (H.MockTerminal.last.focus as any).calls : [])
const clearFocus = () => { (H.MockTerminal.last.focus as any).mockClear() }

const renderView = (props: Record<string, unknown>) => {
  act(() => { root.render(React.createElement(TerminalView as any, props)) })
}

const settleMount = async () => {
  // The init effect defers via rAF; fonts.ready then fitAndSpawn — drain a few rounds.
  for (let i = 0; i < 6; i++) {
    await act(async () => { flushRaf(); await Promise.resolve() })
  }
}

const addModal = () => {
  const m = document.createElement('div')
  m.setAttribute('role', 'dialog')
  m.setAttribute('aria-modal', 'true')
  document.body.appendChild(m)
  return m
}

const dispatchFocus = (sessionId: string) => {
  window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId } }))
}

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
  document.querySelectorAll('[aria-modal="true"]').forEach((n) => n.remove())
  H.MockTerminal.last = null
})

const mountActive = async () => {
  renderView({ sessionId: 's-1', isActive: true })
  await settleMount()
  expect(H.MockTerminal.last).toBeTruthy()
  ;(H.MockTerminal.last.focus as any).mockClear()
}


// The splash's door, as the preload gives it: the latch and the subscribers.
let splashIsGone = false
const onSplashGone = new Set<() => void>()
const told = (yes: boolean): void => { window.history.replaceState(null, '', yes ? '/?splash=1' : '/') }
/** Main says splash-gone: the preload latches it and tells every subscriber. */
const splashGone = async (): Promise<void> => {
  splashIsGone = true
  await act(async () => { for (const cb of [...onSplashGone]) cb() })
}

describe('a terminal does not take the keyboard while the splash is up', () => {
  beforeEach(() => { splashIsGone = false; onSplashGone.clear(); told(true) })
  afterEach(() => { told(false) })

  it('the front tab, built under the splash, takes no focus at its attach', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    expect(H.MockTerminal.last).toBeTruthy()
    expect(focusCalls().length).toBe(0)
  })

  it('a tab that becomes the active one under the splash (a restored tab brought to the front) takes no focus', async () => {
    renderView({ sessionId: 's-1', isActive: false })
    await settleMount()
    clearFocus()
    renderView({ sessionId: 's-1', isActive: true })
    flushRaf()
    expect(focusCalls().length).toBe(0)
  })

  it('a window that holds the keyboard under the splash (a system that cannot show it inactive) does not send it into the terminal', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    window.dispatchEvent(new Event('focus'))
    flushRaf()
    expect(focusCalls().length).toBe(0)
  })

  it('a command chip\'s hand-off follows the user\'s own press, so it is not held: the keyboard goes to the terminal that took the command', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    dispatchFocus('s-1')
    flushRaf()
    expect(focusCalls().length, 'the keyboard stayed on the pressed chip: the next Enter would press it again').toBe(1)
  })

  it('a command chip\'s hand-off still gives way to a modal at focus time, splash or not', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    dispatchFocus('s-1')
    addModal()
    flushRaf()
    expect(focusCalls().length).toBe(0)
  })

  it('a command chip\'s hand-off for another session\'s terminal is not this one\'s', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    dispatchFocus('s-2')
    flushRaf()
    expect(focusCalls().length).toBe(0)
  })

  it('at the word the front tab takes the keyboard, once', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    expect(focusCalls().length).toBe(0)
    await splashGone()
    expect(focusCalls().length, 'not before the frame').toBe(0)
    flushRaf()
    expect(focusCalls().length).toBe(1)
    flushRaf()
    expect(focusCalls().length, 'and not again').toBe(1)
  })

  it('at the word an input the user is typing in keeps the keyboard (a tab being renamed, a text field clicked into under the splash)', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      input.focus()
      expect(document.activeElement).toBe(input)
      await splashGone()
      flushRaf()
      expect(focusCalls().length, 'the terminal pulled the keyboard out of the input').toBe(0)
      expect(document.activeElement).toBe(input)
    } finally {
      input.remove()
    }
  })

  it.each([
    ['a textarea', () => document.createElement('textarea')],
    ['an editable element', () => { const d = document.createElement('div'); d.contentEditable = 'true'; d.tabIndex = 0; Object.defineProperty(d, 'isContentEditable', { value: true }); return d }],
  ])('at the word %s the user is typing in keeps the keyboard too', async (_name, make) => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    const el = make()
    document.body.appendChild(el)
    try {
      el.focus()
      expect(document.activeElement).toBe(el)
      await splashGone()
      flushRaf()
      expect(focusCalls().length).toBe(0)
    } finally {
      el.remove()
    }
  })

  it('at the word the terminal\'s own helper textarea does not count as an input the user is working in: the front tab takes the keyboard', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    const own = document.createElement('textarea')
    own.className = 'xterm-helper-textarea'
    document.body.appendChild(own)
    try {
      own.focus()
      await splashGone()
      flushRaf()
      expect(focusCalls().length).toBe(1)
    } finally {
      own.remove()
    }
  })

  it('at the word a modal that is up keeps the keyboard', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    addModal()
    await splashGone()
    flushRaf()
    expect(focusCalls().length).toBe(0)
  })

  it('at the word a tab that is not the front one takes nothing', async () => {
    renderView({ sessionId: 's-1', isActive: false })
    await settleMount()
    await splashGone()
    flushRaf()
    expect(focusCalls().length).toBe(0)
  })

  it('the front tab built after the word takes the keyboard at its attach, as always', async () => {
    splashIsGone = true
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    expect(focusCalls().length).toBeGreaterThan(0)
  })

  it('a word that never comes lets go at the window\'s own backstop, and the front tab takes the keyboard then', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      renderView({ sessionId: 's-1', isActive: true })
      await settleMount()
      expect(focusCalls().length).toBe(0)
      await act(async () => { vi.advanceTimersByTime(SPLASH_HOLD_MAX_MS + 1000) })
      flushRaf()
      expect(focusCalls().length).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a start with no splash is as it was', () => {
  beforeEach(() => { splashIsGone = false; onSplashGone.clear(); told(false) })

  it('the front tab takes the focus at its attach', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    expect(focusCalls().length).toBeGreaterThan(0)
  })

  it('the window taking the keyboard and a command chip\'s hand-off focus the terminal', async () => {
    renderView({ sessionId: 's-1', isActive: true })
    await settleMount()
    clearFocus()
    window.dispatchEvent(new Event('focus'))
    flushRaf()
    expect(focusCalls().length).toBe(1)
    dispatchFocus('s-1')
    flushRaf()
    expect(focusCalls().length).toBe(2)
  })
})
