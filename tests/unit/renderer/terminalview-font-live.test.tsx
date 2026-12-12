// @vitest-environment jsdom
/**
 * 2.1.3-beta.37 lane TFONT: a terminal font change in Settings > Appearance >
 * Terminal (font family, Font Size, Line Height, and the weight on the same
 * path) reaches the terminals already open. Before the fix TerminalView read
 * the font settings once, when it built the xterm terminal, so a committed
 * change reached only a terminal opened after it: the user moved the slider
 * and the session in front of them stayed as it was.
 *
 * What a commit must do to an open terminal: set its font options, then ONE
 * fit and, when the fit changed its size, ONE size to main, per terminal per
 * commit (commits closer together than the 80 ms settle wait, as a quick drag
 * that commits each step makes, are applied once, at the last value; commits
 * further apart each get their own fit, so the one-size-per-drag guarantee
 * rests on a slider that commits on release). A commit and its revert inside
 * that wait leave the terminal as it was: no fit, no size. The terminal itself, its
 * scrollback and its cursor are kept. A tab that is hidden takes the font at
 * once and sends its size when it is shown; a terminal before its first fit
 * starts at the new font's size; a face not loaded yet is waited for first, as
 * a new terminal waits for its face. A change of any other setting does
 * nothing to a terminal.
 *
 * Harness: terminalview-hidden-before-fit.test.tsx's mocks, with three
 * changes. The settings store is a real zustand store, so a commit reaches
 * the view as the app's does. Each terminal's screen is a headless xterm (as
 * in account-prompt-hidden-tab.test.tsx), so its scrollback, its cursor and
 * the font options it is given are xterm's own (headless refuses a line
 * height under 1, as xterm does). The fit addon fits the pane by the cell the
 * terminal's font options make (8 px wide at 13 px on the WebGL renderer,
 * 20 px tall at 13 px and line height 1.2), and counts its fits.
 *
 * Guards that pass on the old view by design: a new terminal starts with the
 * settings committed before it; a change of another setting does nothing; a
 * view torn down before its commit is applied does nothing after.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Terminal as HeadlessTerminal } from '@xterm/headless'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  /** The headless xterm class, set once the module has loaded. */
  const xterm: { Headless: any } = { Headless: null }
  /** The font options a terminal is given; each one set is also set on its
   *  headless screen, which checks it as xterm does. */
  const FONT_KEYS = new Set(['fontFamily', 'fontSize', 'fontWeight', 'fontWeightBold', 'lineHeight'])
  class MockWebgl {
    static built = 0
    constructor() { MockWebgl.built++ }
    onContextLoss() { return { dispose() {} } }
    clearTextureAtlas() { H.atlasClears++ }
    dispose() { H.webglLoaded = false }
  }
  class MockTerminal {
    static all: MockTerminal[] = []
    options: any
    /** Every option set on the live terminal after it was built, by name. */
    optionSets: string[] = []
    fits = 0
    resets = 0
    disposed = false
    element: HTMLElement | null = null
    inner: any
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) {
      const own: any = { ...(opts ?? {}) }
      this.inner = new xterm.Headless({ cols: 80, rows: 24, scrollback: 10000, allowProposedApi: true })
      for (const k of FONT_KEYS) if (own[k] !== undefined) this.inner.options[k] = own[k]
      this.options = new Proxy(own, {
        set: (target, key, value) => {
          if (FONT_KEYS.has(String(key))) this.inner.options[String(key)] = value
          target[key as string] = value
          this.optionSets.push(String(key))
          return true
        },
      })
      MockTerminal.all.push(this)
    }
    get cols() { return this.inner.cols }
    get rows() { return this.inner.rows }
    get buffer() { return this.inner.buffer }
    onTitleChange() { return { dispose() {} } }
    open(el: HTMLElement) { this.element = el }
    resize(cols: number, rows: number) { this.inner.resize(cols, rows) }
    loadAddon(addon: any) {
      if (addon instanceof MockWebgl) H.webglLoaded = true
      addon?.activate?.(this)
    }
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    paste() {}
    clearSelection() {}
    getSelection() { return '' }
    reset() { this.resets++ }
    clear() { this.resets++ }
    write(s: string, parsed?: () => void) { this.inner.write(s, parsed) }
    writeln(s: string) { this.inner.writeln(s) }
    dispose() { this.disposed = true; this.inner.dispose() }
  }
  const sessionState: any = {
    sessions: [] as any[],
    activeSessionId: 's-1',
    updateSession: () => {},
    getSession: (id: string) => sessionState.sessions.find((x: any) => x.id === id),
  }
  const spawned = new Set<string>()
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  const settings = { gpu: true }
  /** The panes' laid-out size: 0x0 while their tab is hidden (display: none). */
  const rect = { width: 824, height: 540 }
  /** The terminal settings before any commit (the app's defaults). */
  const baseTerminal = { fontFamily: 'JetBrains Mono', fontSize: 13, fontWeight: 450, lineHeight: 1.2, cursorStyle: 'bar', cursorBlink: true }
  return { xterm, MockTerminal, MockWebgl, sessionState, spawned, tokens, counter, settings, rect, baseTerminal, webglLoaded: false, atlasClears: 0 }
})
H.xterm.Headless = HeadlessTerminal

vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
// As @xterm/addon-fit 0.11.0: a pane with no size gives no dimensions, so a
// fit changes nothing; a pane with a size gets the columns and rows its cell
// fits, and the terminal is resized only when they changed. The cell comes
// from the terminal's font options, as xterm's measure does.
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    term: any = null
    activate(t: any) { this.term = t }
    dispose() {}
    fit() {
      const t = this.term
      if (!t) return
      t.fits++
      if (H.rect.width === 0 || H.rect.height === 0) return
      const size = t.options.fontSize ?? 13
      const lineHeight = t.options.lineHeight ?? 1.2
      const cellW = (H.webglLoaded ? 8 : 8.86) * (size / 13)
      const cellH = 20 * (size / 13) * (lineHeight / 1.2)
      const cols = Math.floor(H.rect.width / cellW)
      const rows = Math.floor(H.rect.height / cellH)
      if (cols !== t.cols || rows !== t.rows) t.resize(cols, rows)
    }
    proposeDimensions() { return { cols: 80, rows: 24 } }
  },
}))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: H.MockWebgl }))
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
  currentSpawnToken: (id: string) => H.tokens.get(id),
  killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
// A real zustand store: a commit (setState) reaches every view that listens,
// as Settings' save does in the app.
vi.mock('../../../src/renderer/stores/settingsStore', async () => {
  const { create } = await import('zustand')
  const useSettingsStore = create(() => ({ settings: { debugMode: false, terminal: { ...H.baseTerminal } } as any }))
  return {
    useSettingsStore,
    DEFAULT_TERMINAL_SETTINGS: { ...H.baseTerminal },
    gpuRenderingEnabled: () => H.settings.gpu,
  }
})
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = { show: () => {}, notify: () => {}, resolve: () => {} }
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

const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => Promise.resolve({ started: true }))
const resize = vi.fn((_id: string, _cols: number, _rows: number) => {})
/** Each view's output listener, by session: what main sends the terminal. */
const dataListeners = new Map<string, (data: string) => void>()
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize,
    spawn,
    tabShown: () => {},
    onData: vi.fn((id: string, cb: (data: string) => void) => { dataListeners.set(id, cb); return () => { if (dataListeners.get(id) === cb) dataListeners.delete(id) } }),
    onExit: vi.fn(() => () => {}),
  },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}

Element.prototype.getBoundingClientRect = function () {
  const { width, height } = H.rect
  return { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
/** The views' resize observers, fired by hand (a size change, as the browser would). */
let observers: Array<() => void> = []
class RO {
  constructor(cb: () => void) { observers.push(cb) }
  observe() {} unobserve() {} disconnect() {}
}
;(globalThis as any).ResizeObserver = RO
;(window as any).ResizeObserver = RO

/** document.fonts: every face loaded (check true) unless a test says which
 *  family is still loading; a load of that family waits for the test. */
let loadingFamily: string | null = null
let releaseLoad: (() => void) | null = null
const fontsStub = {
  ready: Promise.resolve(),
  check: (spec: string) => loadingFamily === null || !spec.includes(loadingFamily),
  load: (spec: string) => {
    if (loadingFamily === null || !spec.includes(loadingFamily)) return Promise.resolve([])
    return new Promise((resolve) => {
      const prev = releaseLoad
      releaseLoad = () => { prev?.(); resolve([]) }
    })
  },
}
Object.defineProperty(document, 'fonts', { value: fontsStub, configurable: true })

let rafQueue: FrameRequestCallback[] = []
const installRaf = () => {
  const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length }
  ;(window as any).requestAnimationFrame = req
  ;(globalThis as any).requestAnimationFrame = req
  ;(window as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).cancelAnimationFrame = () => {}
}
/** One frame: what was queued for it runs; what it queues waits for the next. */
const frame = () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)) }
const microtasks = async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')

let container: HTMLDivElement
let root: Root

const LOCAL_SHELL = { id: 's-1', label: 'shell', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', shellOnly: true }
const SSH_SHELL = { id: 's-2', label: 'remote shell', workingDirectory: '/home/dev', color: '#a6e3a1', sessionType: 'ssh', provider: 'claude', shellOnly: true }
/** An SSH tab that runs through the session helper on its machine. */
const HELPER_SHELL = { ...SSH_SHELL, id: 's-3', label: 'helper shell', remoteVia: 'helper' }
const SSH_PROPS = { host: 'build-host', port: 22, username: 'dev', remotePath: '/home/dev' }

/** The views on screen: each session's TerminalView, active unless hidden. */
const renderViews = (views: Array<{ id: string; ssh?: typeof SSH_PROPS; isActive: boolean }>) => {
  act(() => {
    root.render(React.createElement(React.Fragment, null, ...views.map((v) =>
      React.createElement(TerminalView as any, { key: v.id, sessionId: v.id, cwd: 'C:/proj', isActive: v.isActive, shellOnly: true, ssh: v.ssh })),
    ))
  })
}
const mountOne = (isActive = true) => {
  H.sessionState.sessions = [LOCAL_SHELL]
  renderViews([{ id: 's-1', isActive }])
}
/** Frames, each with the promise work it queues, until the terminals are built and fitted. */
const frames = async (n: number) => { for (let i = 0; i < n; i++) await act(async () => { frame(); await microtasks() }) }
/** Longer than the view's own wait before it applies a commit (and the 80 ms resize debounce). */
const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 150)); await microtasks() }) }
/** A commit of terminal settings, as Settings' save makes it. */
const commit = (terminal: Record<string, unknown>) => {
  act(() => {
    const st = (useSettingsStore as any).getState()
    ;(useSettingsStore as any).setState({ settings: { ...st.settings, terminal: { ...st.settings.terminal, ...terminal } } })
  })
}
const commitOther = (settings: Record<string, unknown>) => {
  act(() => {
    const st = (useSettingsStore as any).getState()
    ;(useSettingsStore as any).setState({ settings: { ...st.settings, ...settings } })
  })
}
const term = (i = 0) => H.MockTerminal.all[i]
const spawnedSizes = () => spawn.mock.calls.map((c) => [c[0], c[1].cols, c[1].rows])
/** Each resize observer fires, and its 80 ms debounce runs out. */
const fireObservers = async () => {
  await act(async () => {
    observers.forEach((cb) => cb())
    await new Promise((r) => setTimeout(r, 120))
  })
}
/** Output from main to a session's terminal, parsed by its headless screen. */
const output = async (id: string, data: string) => {
  await act(async () => {
    dataListeners.get(id)?.(data)
    await new Promise((r) => setTimeout(r, 30))
  })
}
const bufferText = (t: any): string[] => {
  const b = t.buffer.active
  const out: string[] = []
  for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? '')
  return out
}

beforeEach(() => {
  rafQueue = []
  observers = []
  installRaf()
  spawn.mockClear()
  resize.mockClear()
  dataListeners.clear()
  H.spawned.clear()
  H.tokens.clear()
  H.settings.gpu = true
  H.webglLoaded = false
  H.atlasClears = 0
  H.MockWebgl.built = 0
  H.MockTerminal.all = []
  H.rect.width = 824
  H.rect.height = 540
  loadingFamily = null
  releaseLoad = null
  ;(useSettingsStore as any).setState({ settings: { debugMode: false, terminal: { ...H.baseTerminal } } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

/** One local shell tab on screen, started at 103x27 (13 px, line height 1.2). */
const startedOne = async () => {
  mountOne()
  await frames(3)
  expect(spawnedSizes()).toEqual([['s-1', 103, 27]])
  resize.mockClear()
  term().fits = 0
  term().optionSets = []
}

describe('a committed terminal font change reaches the terminals already open', () => {
  it('a committed Font Size: the open terminal takes it, fits once, and main gets its new size once', async () => {
    await startedOne()
    commit({ fontSize: 16 })
    await settle()
    expect(term().options.fontSize).toBe(16)
    expect(term().inner.options.fontSize, 'xterm itself has it').toBe(16)
    expect(term().fits, 'one fit').toBe(1)
    expect(resize.mock.calls, 'one size to main, the 16 px cell\'s').toEqual([['s-1', 83, 21]])
    expect(H.MockTerminal.all, 'the same terminal, not a new one').toHaveLength(1)
  })

  it('a committed Line Height: the open terminal takes it, fits once, and main gets its new size once', async () => {
    await startedOne()
    commit({ lineHeight: 1.5 })
    await settle()
    expect(term().options.lineHeight).toBe(1.5)
    expect(term().fits).toBe(1)
    expect(resize.mock.calls).toEqual([['s-1', 103, 21]])
  })

  it('a committed font family: the open terminal takes it (with the fallbacks after it) and fits once; a size that did not change is not sent', async () => {
    await startedOne()
    commit({ fontFamily: 'Fira Code' })
    await settle()
    expect(term().options.fontFamily).toMatch(/^'Fira Code', 'JetBrains Mono', /)
    expect(term().fits).toBe(1)
    expect(resize.mock.calls, 'the cell kept its size here: nothing to send').toEqual([])
  })

  it('a committed weight takes the same path', async () => {
    await startedOne()
    commit({ fontWeight: 500 })
    await settle()
    expect(term().options.fontWeight).toBe(500)
    expect(term().fits).toBe(1)
  })

  it('every open terminal, a local tab, an SSH tab and a helper tab alike: one fit and one size each, per commit', async () => {
    H.sessionState.sessions = [LOCAL_SHELL, SSH_SHELL, HELPER_SHELL]
    renderViews([{ id: 's-1', isActive: true }, { id: 's-2', ssh: SSH_PROPS, isActive: true }, { id: 's-3', ssh: SSH_PROPS, isActive: true }])
    await frames(3)
    expect(spawnedSizes().sort()).toEqual([['s-1', 103, 27], ['s-2', 103, 27], ['s-3', 103, 27]])
    expect(spawn.mock.calls.find((c) => c[0] === 's-3')?.[1].remoteVia, 'the third tab runs through the helper').toBe('helper')
    resize.mockClear()
    for (const t of H.MockTerminal.all) t.fits = 0

    commit({ fontSize: 16 })
    await settle()
    expect(H.MockTerminal.all.map((t) => t.options.fontSize)).toEqual([16, 16, 16])
    expect(H.MockTerminal.all.map((t) => t.fits), 'one fit per terminal').toEqual([1, 1, 1])
    expect(resize.mock.calls.slice().sort(), 'one size per terminal').toEqual([['s-1', 83, 21], ['s-2', 83, 21], ['s-3', 83, 21]])

    resize.mockClear()
    commit({ lineHeight: 1.5 })
    await settle()
    expect(H.MockTerminal.all.map((t) => t.fits), 'and one more each for the next commit').toEqual([2, 2, 2])
    expect(resize.mock.calls.slice().sort()).toEqual([['s-1', 83, 17], ['s-2', 83, 17], ['s-3', 83, 17]])
  })

  it('commits closer together than a refit (a slider that commits each step) are applied once, at the last value: one fit, one size', async () => {
    await startedOne()
    commit({ fontSize: 14 })
    commit({ fontSize: 15 })
    commit({ fontSize: 16 })
    await settle()
    expect(term().options.fontSize).toBe(16)
    expect(term().fits).toBe(1)
    expect(resize.mock.calls).toEqual([['s-1', 83, 21]])
    expect(term().optionSets.filter((k) => k === 'fontSize'), 'the size set once, not per step').toEqual(['fontSize'])
  })

  it('a commit and its revert inside one wait leave the terminal as it was: no option set, no fit, no size', async () => {
    await startedOne()
    // Two commits, each its own render (not one batched act, which would never
    // change the view's font key), the second back to the size the terminal has.
    commit({ fontSize: 16 })
    commit({ fontSize: 13 })
    await settle()
    expect(term().options.fontSize).toBe(13)
    expect(term().optionSets, 'no option set').toEqual([])
    expect(term().fits, 'nothing to refit').toBe(0)
    expect(resize.mock.calls, 'nothing sent').toEqual([])
  })

  it('the scrollback and the cursor are kept: the same terminal, never reset, every line still in its buffer, the cursor where it was', async () => {
    await startedOne()
    let text = ''
    for (let i = 0; i < 300; i++) text += `line ${i}\r\n`
    await output('s-1', text + 'PS> abc')
    const before = bufferText(term())
    const b0 = term().buffer.active
    expect(before.filter((l) => l.startsWith('line '))).toHaveLength(300)
    expect(b0.getLine(b0.baseY + b0.cursorY).translateToString(true)).toBe('PS> abc')
    expect(b0.cursorX).toBe(7)

    commit({ fontSize: 16 })
    await settle()
    expect(resize.mock.calls).toEqual([['s-1', 83, 21]])
    expect(H.MockTerminal.all, 'not rebuilt').toHaveLength(1)
    expect(term().disposed).toBe(false)
    expect(term().resets, 'never reset or cleared').toBe(0)
    const after = bufferText(term())
    for (let i = 0; i < 300; i++) expect(after, `line ${i} kept`).toContain(`line ${i}`)
    const b1 = term().buffer.active
    expect(b1.getLine(b1.baseY + b1.cursorY).translateToString(true), 'the cursor on its line').toBe('PS> abc')
    expect(b1.cursorX, 'and at its column').toBe(7)
  })

  it('no glyph atlas is cleared for it: xterm takes the new font\'s atlas itself', async () => {
    await startedOne()
    commit({ fontSize: 16 })
    await settle()
    expect(H.atlasClears).toBe(0)
  })

  it('a tab that is hidden takes the font at once and sends nothing; shown, main gets its new size once', async () => {
    await startedOne()
    H.rect.width = 0
    H.rect.height = 0
    renderViews([{ id: 's-1', isActive: false }])
    await fireObservers() // the pane lost its size
    resize.mockClear()
    commit({ fontSize: 16 })
    await settle()
    expect(term().options.fontSize, 'taken while hidden').toBe(16)
    expect(resize.mock.calls, 'nothing from a hidden pane').toEqual([])
    H.rect.width = 824
    H.rect.height = 540
    renderViews([{ id: 's-1', isActive: true }])
    await fireObservers() // shown
    expect(resize.mock.calls).toEqual([['s-1', 83, 21]])
  })

  it('before its first fit: a commit sends main nothing, and the terminal starts at the new font\'s size', async () => {
    mountOne()
    await act(async () => { frame(); await microtasks() }) // built; its fit frame waits
    expect(H.MockTerminal.all).toHaveLength(1)
    expect(spawn).not.toHaveBeenCalled()
    commit({ fontSize: 16 })
    await settle()
    expect(resize.mock.calls).toEqual([])
    await frames(3)
    expect(spawnedSizes()).toEqual([['s-1', 83, 21]])
    expect(resize.mock.calls).toEqual([])
  })

  it('a face not loaded yet is waited for, as a new terminal waits for its face: the terminal takes it once it has loaded, with one fit', async () => {
    await startedOne()
    loadingFamily = 'Fira Code'
    commit({ fontFamily: 'Fira Code' })
    await settle()
    expect(term().options.fontFamily, 'not before its face has loaded').toMatch(/^'JetBrains Mono'/)
    expect(term().fits).toBe(0)
    await act(async () => { releaseLoad?.(); await microtasks(); await new Promise((r) => setTimeout(r, 0)) })
    expect(term().options.fontFamily).toMatch(/^'Fira Code'/)
    expect(term().fits).toBe(1)
  })

  it('a new terminal starts with the settings committed before it (as before)', async () => {
    commit({ fontFamily: 'Fira Code', fontSize: 16, lineHeight: 1.4 })
    mountOne()
    await frames(3)
    const opts = term().options
    expect(opts.fontSize).toBe(16)
    expect(opts.lineHeight).toBe(1.4)
    expect(opts.fontFamily).toMatch(/^'Fira Code', /)
    expect(opts.fontWeight).toBe(450)
    expect(spawnedSizes()).toEqual([['s-1', 83, 18]])
    expect(resize.mock.calls).toEqual([])
  })

  it('a change of another setting does nothing to an open terminal: no option set, no fit, no size', async () => {
    await startedOne()
    commitOther({ debugMode: true })
    commit({ cursorBlink: false })
    await settle()
    expect(term().optionSets).toEqual([])
    expect(term().fits).toBe(0)
    expect(resize.mock.calls).toEqual([])
  })

  it('a view torn down before its commit is applied does nothing after', async () => {
    await startedOne()
    commit({ fontSize: 16 })
    act(() => { root.unmount() })
    await settle()
    expect(resize.mock.calls).toEqual([])
    expect(term().fits).toBe(0)
    root = createRoot(container)
  })
})
