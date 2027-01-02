// @vitest-environment jsdom
/**
 * #848 (PR 5 of the window's memory plan): the REAL TerminalView wired to the earlier lines. The reader itself
 * (terminal/terminalReader.ts, real xterm) is held in terminal-reader.test.ts; here it is a stand-in that notes what the
 * view tells it and says what it has on view, so every way the view reaches it, and every action it hands to the
 * terminal on view, is held: what the tab is sent and writes itself, the sizes, the wheel and the scroll, typing and an
 * image paste, the program taking the screen, Shift+Page Up, copy, the right click, a program's mouse press, the Live
 * button, the row at the top, the toast and the unmount.
 *
 * Harness: terminalview-console-repaint.test.tsx's and terminalview-smart-copy.test.tsx's mocks.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  class MockTerminal {
    static last: any = null
    static all: any[] = []
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    selection = ''
    cleared = 0
    pages: number[] = []
    /** Mousedowns the terminal's element heard. */
    mouseDowns = 0
    modes = { mouseTrackingMode: 'none' }
    buffer = {
      active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined },
      normal: { viewportY: 0, baseY: 0, length: 0, getLine: (_y: number) => undefined },
      onBufferChange: (cb: () => void) => { this.bufferListeners.push(cb); return { dispose() {} } },
    }
    bufferListeners: Array<() => void> = []
    scrollListeners: Array<() => void> = []
    dataListeners: Array<(d: string) => void> = []
    keyHandler: ((e: KeyboardEvent) => boolean) | null = null
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) }; MockTerminal.last = this; MockTerminal.all.push(this) }
    open(el: HTMLElement) {
      const xterm = el.ownerDocument.createElement('div')
      xterm.className = 'terminal xterm'
      xterm.addEventListener('mousedown', () => { this.mouseDowns++ })
      el.appendChild(xterm)
      this.element = xterm
    }
    loadAddon() {}
    onData(cb: (d: string) => void) { this.dataListeners.push(cb); return { dispose() {} } }
    onScroll(cb: () => void) { this.scrollListeners.push(cb); return { dispose() {} } }
    attachCustomKeyEventHandler(cb: (e: KeyboardEvent) => boolean) { this.keyHandler = cb }
    attachCustomWheelEventHandler() {}
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste() {}
    hasSelection() { return this.selection !== '' }
    clearSelection() { this.cleared++; this.selection = '' }
    getSelection() { return this.selection }
    scrollPages(n: number) { this.pages.push(n) }
    resize(cols: number, rows: number) { this.cols = cols; this.rows = rows }
    /** The library's own state of its cursor, as the shows and hides of the output set it. */
    _core = { coreService: { isCursorHidden: false } }
    /** What was written to it. */
    written: string[] = []
    write(data: string, cb?: () => void) { this.written.push(data); cb?.() }
    writeln(_data: string) {}
    dispose() {}
  }
  const sessionState: any = { sessions: [] as any[], activeSessionId: 's-1', updateSession: () => {} }
  /** The stand-in readers, one per view made. */
  const readers: any[] = []
  const settings: any = { settings: { terminal: {}, loggingEnabled: true } }
  const seen: { keys: any; menu: any } = { keys: null, menu: null }
  const toasts: any[] = []
  const toggled: Array<[string, string]> = []
  const fit = { cols: 103, rows: 27 }
  const written: string[] = []
  return { MockTerminal, sessionState, readers, settings, seen, toasts, toggled, fit, written, images: [] as string[] }
})

vi.mock('../../../src/renderer/components/terminal/terminalReader', () => ({
  createEarlierReader: (host: any) => {
    const calls: unknown[][] = []
    const r = {
      host,
      calls,
      over: null as any,
      top: false,
      /** Whether the live terminal's top has something to say. */
      liveTop: false,
      scrolled: () => { calls.push(['scrolled']) },
      message: (raw: unknown) => { calls.push(['message', raw]) },
      output: (data: string, holder: unknown) => { calls.push(['output', data, holder]) },
      ownLine: (line: string) => { calls.push(['ownLine', line]) },
      noteResize: () => { calls.push(['noteResize']); H.written.push('reader noteResize') },
      sized: (c: number, rows: number) => { calls.push(['sized', c, rows]) },
      shown: () => r.over,
      atRow: () => r.top,
      atLiveTop: () => r.liveTop,
      shownAgain: () => { calls.push(['shownAgain']) },
      take: null as null | (() => void),
      close: () => { calls.push(['close']); if (r.over) { r.over = null; r.top = false; r.take?.(); r.take = null; host.changed() } },
      dispose: () => { calls.push(['dispose']) },
    }
    H.readers.push(r)
    return r
  },
}))
vi.mock('../../../src/renderer/utils/imagePaste', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportImagePaste: async (_id: string, chord: string) => { H.images.push(chord); return false },
}))
vi.mock('../../../src/renderer/lib/smartCopy', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/renderer/lib/smartCopy')>()
  return { ...real, copySelection: (t: { getSelection(): string }) => `smart:${t.getSelection()}`, copySelectionOneLine: (t: { getSelection(): string }) => `one:${t.getSelection()}` }
})
vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() { const t = H.MockTerminal.all[0]; if (t) { t.cols = H.fit.cols; t.rows = H.fit.rows } }
    proposeDimensions() { return { cols: H.fit.cols, rows: H.fit.rows } }
  },
}))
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
vi.mock('../../../src/renderer/stores/altPane', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toggleAltPane: (id: string, pane: string) => { H.toggled.push([id, pane]) },
}))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState }),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/session-persistence', () => ({ persistLastUsedAccount: () => {}, persistSessionProviderAccount: () => Promise.resolve() }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: () => true,
  markSpawned: () => {},
  isCurrentSpawn: () => true,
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
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: Object.assign((sel: any) => sel(H.settings), { getState: () => H.settings }),
  DEFAULT_TERMINAL_SETTINGS: {},
  gpuRenderingEnabled: () => false,
}))
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = {
    show: () => {},
    notify: (id: string, notice: unknown) => { H.toasts.push({ id, notice }) },
    resolve: (id: string, origin: string) => { H.toasts.push({ id, resolved: origin }) },
  }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', async () => {
  const R = await import('react')
  return { ScrollToBottomButton: (p: { onClick: () => void }) => R.createElement('button', { title: 'Scroll to bottom', onClick: p.onClick }) }
})
vi.mock('../../../src/renderer/components/terminal/lineSelectionKeep', () => ({ keepLineSelection: () => ({ dispose() {} }) }))
vi.mock('../../../src/renderer/components/terminal/lineStorage', () => ({ keepLinesAtWidth: () => ({ dispose() {} }) }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))

const dataListeners = new Map<string, (data: string) => void>()
const replayListeners = new Map<string, (notice: unknown) => void>()
const exitListeners = new Map<string, (code: number) => void>()
const earlierListeners = new Map<string, (message: unknown) => void>()
const resize = vi.fn((_id: string, c: number, r: number) => { H.written.push(`resize ${c}x${r}`) })
const earlier = vi.fn()
const write = vi.fn()
const clipboardWrite = vi.fn(async (_t: string) => {})
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write,
    resize,
    earlier,
    onEarlier: vi.fn((id: string, cb: (m: unknown) => void) => { earlierListeners.set(id, cb); return () => { earlierListeners.delete(id) } }),
    spawn: vi.fn(async () => ({ started: true })),
    onData: vi.fn((id: string, cb: (data: string) => void) => { dataListeners.set(id, cb); return () => { dataListeners.delete(id) } }),
    onReplayAtHolderSize: vi.fn((id: string, cb: (n: unknown) => void) => { replayListeners.set(id, cb); return () => { replayListeners.delete(id) } }),
    onExit: vi.fn((id: string, cb: (code: number) => void) => { exitListeners.set(id, cb); return () => { exitListeners.delete(id) } }),
  },
  ptyIntegrity: { report: vi.fn() },
  clipboard: { readText: vi.fn(async () => 'from the clipboard'), saveImage: vi.fn() },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}
Object.defineProperty(navigator, 'clipboard', { value: { writeText: clipboardWrite, readText: async () => '' }, configurable: true })

const pane = { width: 800, height: 600 }
Element.prototype.getBoundingClientRect = function () {
  return { width: pane.width, height: pane.height, top: 0, left: 0, right: pane.width, bottom: pane.height, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
const observers: Array<() => void> = []
class RO { constructor(cb: () => void) { observers.push(cb) } observe() {} unobserve() {} disconnect() {} }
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')

let container: HTMLDivElement
let root: Root

type Kind = { provider: string; shellOnly?: boolean; ssh?: boolean }
let shownAs: Record<string, unknown> = {}
/** The view rendered again with the tab in front, or not. */
const inFront = async (isActive: boolean): Promise<void> => {
  await act(async () => { root.render(React.createElement(TerminalView as any, { ...shownAs, isActive })); await microtasks(); frame(); await microtasks() })
}
const mount = async ({ provider, shellOnly = false, ssh = false }: Kind = { provider: 'claude' }) => {
  shownAs = { sessionId: 's-1', cwd: 'C:/proj', shellOnly, provider, ...(ssh ? { ssh: { host: 'box' } } : {}) }
  H.sessionState.sessions = [{
    id: 's-1', label: 'one', workingDirectory: 'C:/proj', color: '#89b4fa', provider, shellOnly,
    sessionType: ssh ? 'ssh' : 'local',
    ...(ssh ? { sshConfig: { host: 'box' } } : {}),
  }]
  act(() => {
    root.render(React.createElement(TerminalView as any, { sessionId: 's-1', cwd: 'C:/proj', isActive: true, shellOnly, provider, ...(ssh ? { ssh: { host: 'box' } } : {}) }))
  })
  await act(async () => { frame(); await microtasks(); frame(); await microtasks() })
}
const live = () => H.MockTerminal.all[0]
const reader = () => H.readers[0]
const did = (name: string) => reader().calls.filter((c: unknown[]) => c[0] === name)
/** The terminal's element (the pane's content). */
const host = () => live().element as HTMLElement
/** A reader on view, its terminal standing over the live one. */
const showReader = (top = false) => {
  const over = new H.MockTerminal()
  over.element = document.createElement('div')
  act(() => {
    reader().over = over
    reader().top = top
    const place = reader().host.open(over, true)
    place.show()
    reader().take = place.remove
    reader().host.changed()
  })
  return over
}
/** The live terminal's element with this size, or none (a tab not on screen). */
const sizeOfLive = (width: number, height: number): void => {
  const at = { offsetTop: 8, offsetLeft: 18, offsetWidth: width, offsetHeight: height }
  for (const [name, value] of Object.entries(at)) Object.defineProperty(host(), name, { configurable: true, get: () => value })
}
const liveButton = () => container.querySelector('button[title="Scroll to bottom"]') as HTMLButtonElement | null
const row = () => container.querySelector('[data-testid="earlier-row"]') as HTMLButtonElement | null

beforeEach(() => {
  rafQueue = []
  installRaf()
  ;(window as any).electronPlatform = 'win32'
  H.MockTerminal.all.length = 0
  H.MockTerminal.last = null
  H.readers.length = 0
  H.toasts.length = 0
  H.toggled.length = 0
  H.written.length = 0
  H.images.length = 0
  H.fit.cols = 103
  H.fit.rows = 27
  H.settings.settings.loggingEnabled = true
  pane.width = 800
  pane.height = 600
  observers.length = 0
  dataListeners.clear()
  replayListeners.clear()
  exitListeners.clear()
  earlierListeners.clear()
  earlier.mockClear()
  write.mockClear()
  clipboardWrite.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('the view tells the reader what the tab gets, and its sizes', () => {
  it('one reader for the tab, over the tab\'s own terminal; main\'s answer and the ask go by the tab\'s id', async () => {
    await mount()
    expect(H.readers).toHaveLength(1)
    expect(reader().host.live).toBe(live())
    reader().host.request(false)
    expect(earlier).toHaveBeenLastCalledWith('s-1', false)
    reader().host.request(true)
    expect(earlier).toHaveBeenLastCalledWith('s-1', true)
    earlierListeners.get('s-1')!({ kind: 'end', word: 'whole', alternate: false })
    expect(did('message')).toEqual([['message', { kind: 'end', word: 'whole', alternate: false }]])
  })

  it('a chunk as it came, a replay with its holder\'s size, and a line the window writes itself', async () => {
    await mount()
    act(() => { dataListeners.get('s-1')!('plain\x1b[?25l') })
    expect(did('output').at(-1)).toEqual(['output', 'plain\x1b[?25l', null])
    act(() => { replayListeners.get('s-1')!({ cols: 90, rows: 20, length: 6 }) })
    act(() => { dataListeners.get('s-1')!('replay') })
    expect(did('output').at(-1)).toEqual(['output', 'replay', { cols: 90, rows: 20, length: 6 }])
    await act(async () => { exitListeners.get('s-1')!(1); await microtasks() })
    expect(did('ownLine').length).toBeGreaterThan(0)
  })

  it('a size sent to the program marks the reader first; the tab\'s new size reaches it', async () => {
    await mount()
    H.written.length = 0
    pane.width = 140 * 8
    H.fit.cols = 140
    await act(async () => { observers.forEach((cb) => cb()); await sleep(120) })
    expect(H.written.slice(-2)).toEqual(['reader noteResize', 'resize 140x27'])
    expect(did('sized').at(-1)).toEqual(['sized', 140, 27])
  })
})

describe('what brings the earlier lines and what lets them go', () => {
  it('the person\'s wheel up and Shift+Page Up ask; the wheel down, a view moved by output and a program with the mouse do not', async () => {
    await mount()
    const at = host().parentElement!
    const turn = async (e: Event): Promise<void> => { await act(async () => { at.dispatchEvent(e); await sleep(5) }) }
    /** A key as xterm gives it to the tab's terminal. */
    const press = async (key: string, shiftKey = true): Promise<void> => { await act(async () => { live().keyHandler!(new KeyboardEvent('keydown', { key, shiftKey })); await sleep(5) }) }
    await turn(new WheelEvent('wheel', { deltaY: 100, bubbles: true }))
    expect(did('scrolled')).toHaveLength(0)
    await turn(new WheelEvent('wheel', { deltaY: -100, bubbles: true }))
    expect(did('scrolled')).toHaveLength(1)
    await press('PageUp')
    expect(did('scrolled')).toHaveLength(2)
    await press('PageDown')
    await press('PageUp', false)
    // A program that takes the mouse takes the wheel.
    live().modes.mouseTrackingMode = 'any'
    await turn(new WheelEvent('wheel', { deltaY: -100, bubbles: true }))
    live().modes.mouseTrackingMode = 'none'
    // Output that moves a view asks nothing.
    live().buffer.active.viewportY = 3
    live().buffer.active.baseY = 20
    act(() => { for (const cb of live().scrollListeners) cb() })
    await act(async () => { await sleep(5) })
    expect(did('scrolled')).toHaveLength(2)
  })

  it('typing, an image paste press and the program taking the whole screen let go; a report from the terminal does not', async () => {
    await mount()
    act(() => { for (const cb of live().dataListeners) cb('\x1b[I') })
    expect(did('close'), 'a focus report is no typing').toHaveLength(0)
    act(() => { for (const cb of live().dataListeners) cb('a') })
    expect(did('close')).toHaveLength(1)
    expect(write).toHaveBeenLastCalledWith('s-1', 'a')
    await act(async () => { await H.seen.keys.imagePaste.press('alt+v', true) })
    expect(did('close')).toHaveLength(2)
    expect(H.images).toEqual(['alt+v'])
    live().buffer.active.type = 'alternate'
    act(() => { for (const cb of live().bufferListeners) cb() })
    expect(did('close')).toHaveLength(3)
  })

  it('Shift+Page Up and Down move the earlier lines while they are on view, and go to the program without them', async () => {
    await mount()
    const key = (k: string, shiftKey = true) => new KeyboardEvent('keydown', { key: k, shiftKey })
    expect(live().keyHandler!(key('PageUp'))).toBe(true)
    const over = showReader()
    expect(live().keyHandler!(key('PageUp'))).toBe(false)
    expect(live().keyHandler!(key('PageDown'))).toBe(false)
    expect(over.pages).toEqual([-1, 1])
    expect(live().keyHandler!(key('PageUp', false))).toBe(true)
  })

  it('the Live button is up while they are on view, and takes them away', async () => {
    await mount()
    expect(liveButton()).toBeNull()
    showReader()
    expect(liveButton()).not.toBeNull()
    act(() => { liveButton()!.click() })
    expect(did('close')).toHaveLength(1)
    expect(liveButton()).toBeNull()
    expect(container.querySelector('[data-testid="earlier-reader"]')).toBeNull()
  })

  it('unmounting the view lets go of it for good', async () => {
    await mount()
    act(() => { root.unmount() })
    expect(did('dispose')).toHaveLength(1)
    expect(earlierListeners.size).toBe(0)
    root = createRoot(container)
  })
})

describe('copy, the right click and the mouse ask which terminal is on view', () => {
  it('the copy shortcut copies the earlier lines\' selection, and clears it there', async () => {
    await mount()
    live().selection = 'live words'
    const over = showReader()
    over.selection = 'earlier words'
    expect(H.seen.keys.term.getSelection()).toBe('smart:earlier words')
    H.seen.keys.term.clearSelection()
    expect([over.cleared, live().cleared]).toEqual([1, 0])
  })

  it('a right click over them copies a selection, else opens the menu, and never pastes', async () => {
    await mount()
    const over = showReader()
    over.selection = 'earlier words'
    await act(async () => {
      host().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }))
      await microtasks()
    })
    expect(clipboardWrite).toHaveBeenCalledWith('smart:earlier words')
    expect(over.cleared).toBe(1)
    expect(container.querySelector('[role="menu"]')).toBeNull()
    write.mockClear()
    await act(async () => {
      host().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }))
      await microtasks()
    })
    expect(H.seen.menu).not.toBeNull()
    expect(H.seen.menu.hasSelection).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  it('links in them are opened by the same door as the live terminal\'s', async () => {
    await mount()
    const over = showReader()
    const handler = (over.options as any).linkHandler
    expect(typeof handler?.activate).toBe('function')
    expect(typeof (live().options as any).linkHandler?.activate).toBe('function')
    // The pane itself, over the tab's terminal.
    expect(container.querySelector('[data-testid="earlier-reader"]')).not.toBeNull()
  })

  it('a program that takes the mouse gets no press from the earlier lines', async () => {
    await mount()
    live().modes.mouseTrackingMode = 'any'
    showReader()
    const before = write.mock.calls.length
    act(() => { host().dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 })) })
    act(() => { host().dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 2 })) })
    expect(write.mock.calls.length).toBe(before)
  })
})

describe('the terminal\'s own cursor', () => {
  it.each(['claude', 'codex'])('a %s tab: the tab\'s terminal and its earlier lines\' are each told to draw none', async (provider) => {
    await mount({ provider })
    for (const term of [live(), reader().host.make(10)]) {
      term._core.coreService.isCursorHidden = false
      expect(term._core.coreService.isCursorHidden).toBe(true)
      expect(term.written.join(''), 'nothing of the app\'s own goes into the output').not.toContain('\x1b[?25l')
    }
  })

  it('a plain terminal and its earlier lines keep theirs', async () => {
    await mount({ provider: 'claude', shellOnly: true })
    for (const term of [live(), reader().host.make(10)]) {
      expect(term._core.coreService.isCursorHidden).toBe(false)
      term._core.coreService.isCursorHidden = true
      term._core.coreService.isCursorHidden = false
      expect(term._core.coreService.isCursorHidden).toBe(false)
    }
  })
})

describe('the row at the top of the earlier lines, and the toast', () => {
  it('stands at their top, opens Transcripts; a session on another machine shows it dim with the reason', async () => {
    await mount()
    showReader(false)
    expect(row()).toBeNull()
    act(() => { reader().top = true; reader().host.changed() })
    expect(row()!.textContent).toBe('Earlier in this conversation')
    expect(row()!.title).toBe('Open transcripts')
    expect(row()!.style.opacity).toBe('1')
    act(() => { row()!.click() })
    expect(H.toggled).toEqual([['s-1', 'logs']])
  })

  it('dim, with the machine it is not read from, on a tab of another machine', async () => {
    await mount({ provider: 'claude', ssh: true })
    showReader(true)
    expect(row()!.style.opacity).toBe('0.5')
    expect(row()!.title).toBe('box: not read')
  })

  it('a plain terminal has no row; a session with the logs off has none; a second assistant has it too', async () => {
    await mount({ provider: 'claude', shellOnly: true })
    expect(reader().host.row()).toBe(false)
    act(() => { root.unmount() })
    H.readers.length = 0
    H.MockTerminal.all.length = 0
    root = createRoot(container)
    await mount({ provider: 'codex' })
    expect(reader().host.row()).toBe(true)
    H.settings.settings.loggingEnabled = false
    expect(reader().host.row()).toBe(false)
  })

  it('Loading while the ask takes long, taken away when it answers; a failed ask says so', async () => {
    await mount()
    act(() => { reader().host.loading(true) })
    expect(H.toasts.at(-1)).toMatchObject({ id: 's-1', notice: { text: 'Loading', origin: 'earlier' } })
    act(() => { reader().host.loading(false) })
    expect(H.toasts.at(-1)).toEqual({ id: 's-1', resolved: 'earlier' })
    act(() => { reader().host.failed() })
    expect(H.toasts.at(-1)).toMatchObject({ id: 's-1', notice: { text: 'Earlier lines not read' } })
  })
})

describe('where the earlier lines are laid, and when', () => {
  it('the box is not seen until it is shown, and says what it holds; a hidden one is laid at the live terminal\'s place at that moment', async () => {
    await mount()
    sizeOfLive(640, 432)
    let place!: { show(): void; remove(): void }
    act(() => { place = reader().host.open(new H.MockTerminal(), false) })
    const box = host().parentElement!.querySelector('div[data-earlier]') as HTMLElement
    expect([box.style.visibility, box.dataset.earlier, box.dataset.testid ?? null]).toEqual(['hidden', 'newest', null])
    sizeOfLive(700, 432)
    act(() => { place.show() })
    expect([box.style.visibility, box.dataset.testid, box.style.width, box.style.top, box.style.left]).toEqual(['', 'earlier-reader', '700px', '8px', '18px'])
    act(() => { place.remove() })
  })

  it('a tab shown again lays them over its terminal again, and tells the reader; a terminal with no size moves nothing', async () => {
    await mount()
    sizeOfLive(640, 432)
    showReader()
    const box = container.querySelector('[data-testid="earlier-reader"]') as HTMLElement
    expect(box.style.width).toBe('640px')
    await inFront(false)
    sizeOfLive(0, 0)
    await act(async () => { observers.forEach((cb) => cb()); await sleep(120) })
    expect([box.style.width, box.style.height]).toEqual(['640px', '432px'])
    const told = did('shownAgain').length
    sizeOfLive(910, 512)
    await inFront(true)
    expect([box.style.width, box.style.height]).toEqual(['910px', '512px'])
    expect(did('shownAgain').length).toBe(told + 1)
  })

  it('the reader is told whether the tab is in front', async () => {
    await mount()
    expect(reader().host.onScreen()).toBe(true)
    await inFront(false)
    expect(reader().host.onScreen()).toBe(false)
  })

  it('a frame is waited for, and given up on when none comes', async () => {
    await mount()
    let done = 0
    void reader().host.frame().then(() => { done++ })
    await microtasks()
    expect(done).toBe(0)
    await act(async () => { frame(); await sleep(5) })
    expect(done).toBe(1)
    vi.useFakeTimers()
    void reader().host.frame().then(() => { done++ })
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    expect(done).toBe(2)
  })

  it('the row keeps the width of the earlier lines after the tab\'s terminal changes size', async () => {
    await mount()
    sizeOfLive(640, 432)
    showReader()
    const box = container.querySelector('[data-testid="earlier-reader"]') as HTMLElement
    Object.defineProperty(box, 'offsetWidth', { configurable: true, get: () => parseFloat(box.style.width) })
    act(() => { reader().top = true; reader().host.changed() })
    expect(row()!.style.width).toBe('640px')
    sizeOfLive(910, 432)
    pane.width = 140 * 8
    H.fit.cols = 140
    await act(async () => { observers.forEach((cb) => cb()); await sleep(120) })
    expect(row()!.style.width).toBe('910px')
  })
})

describe('the frame the reader waits for', () => {
  it('while one reader takes the place of another, one box is named', async () => {
    await mount()
    showReader()
    showReader()
    expect(container.querySelectorAll('[data-testid="earlier-reader"]')).toHaveLength(1)
  })

  it('ends after the frame is drawn, so what follows is a task of its own', async () => {
    await mount()
    let done = false
    const wait = reader().host.frame().then(() => { done = true })
    frame()
    await microtasks()
    expect(done, 'not inside the frame itself').toBe(false)
    await wait
    expect(done).toBe(true)
  })
})

describe('the live terminal\'s top says that earlier output is not held', () => {
  const note = () => container.querySelector('[data-testid="earlier-note"]') as HTMLElement | null

  it('the row for the conversation where there is one, which opens Transcripts', async () => {
    await mount()
    sizeOfLive(640, 432)
    act(() => { reader().liveTop = true; reader().host.changed() })
    expect(row()!.textContent).toBe('Earlier in this conversation')
    expect(note()).toBeNull()
    act(() => { row()!.click() })
    expect(H.toggled).toEqual([['s-1', 'logs']])
    act(() => { reader().liveTop = false; reader().host.changed() })
    expect(row()).toBeNull()
  })

  it('else the line about earlier output', async () => {
    await mount({ provider: 'claude', shellOnly: true })
    sizeOfLive(640, 432)
    act(() => { reader().liveTop = true; reader().host.changed() })
    expect(note()!.textContent).toBe('[Earlier output of this terminal is no longer held, so it is not shown.]')
    expect(row()).toBeNull()
  })
})
