// @vitest-environment jsdom
/**
 * The wiring the review asked to pin: a terminal view sets
 * up the one listener for held terminals that could not be attached again
 * (utils/heldTerminalLost.ts), so main's notice, then the terminal's exit,
 * starts the tab again through its own Restart; the exit is then quiet (no
 * exit line) and leaves the spawn tracker for that Restart's own kill. An
 * exit with no notice before it ends the terminal as it always did. The view
 * of the terminal that started again said one note above the terminal,
 * outside its buffer, once its start had started a process (VM finding V1:
 * on Windows a new PTY's first frame clears a line written in the
 * terminal). Lost again within a minute, nothing starts, and that note said
 * so in place of the one that said it was started again,
 * for a Terminal only tab and for a Claude Code session alike. Since
 * 2.1.3-beta.32 (lane L19) it says so in the tab's toast, out
 * of the status line: Disconnected, with Reconnect (the tab's own Restart of
 * that terminal); the terminal's last line keeps the words, and the toast's
 * hover (lane L15, second review round: a state and one word of action, the
 * owner's rule) is the same sentence. A terminal that
 * started again and worked says nothing at all.
 *
 * The harness is terminalview-replay-at-holder-size.test.tsx's: a mock
 * terminal that records its writes, the stores and the spawn tracker mocked,
 * main's IPC a stub. The Restart is a spy; heldTerminalLost.ts is the real
 * one (its own rules: held-terminal-lost.test.ts).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  /** In order: every write and line the terminal was given. */
  const calls: string[] = []
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined } }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) }; MockTerminal.last = this }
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
    resize(cols: number, rows: number) { this.cols = cols; this.rows = rows }
    write(data: string, cb?: () => void) { calls.push(`write ${data}`); cb?.() }
    writeln(line: string) { calls.push(`writeln ${line}`) }
    dispose() {}
  }
  const updates: Array<[string, Record<string, unknown>]> = []
  const sessionState: any = {
    sessions: [] as any[],
    activeSessionId: 's-1',
    updateSession: (id: string, patch: Record<string, unknown>) => { updates.push([id, patch]) },
    getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id),
  }
  const spawned = new Set<string>()
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  /** Each channel's callback the view or the listener subscribed. */
  const subs: { exit?: (code: number) => void; data?: (data: string) => void; lost?: (id: string) => void; retry?: (w: { sessionId: string; terminal: number; word: string }) => void } = {}
  const restartSessionNow = vi.fn((_s: unknown, _o: unknown, _p: unknown) => true)
  const restartPartnerNow = vi.fn((_s: unknown, _o: unknown, _p: unknown) => true)
  return { MockTerminal, calls, updates, sessionState, spawned, tokens, counter, subs, restartSessionNow, restartPartnerNow }
})

vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() { const t = H.MockTerminal.last; if (t) { t.cols = 93; t.rows = 27 } }
    proposeDimensions() { return { cols: 93, rows: 27 } }
  },
}))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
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
// The tab's own Restart, as the lost terminal calls it (spies).
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  useRestartSession: () => ({ restart: () => {} }),
  restartSessionNow: H.restartSessionNow,
  restartPartnerNow: H.restartPartnerNow,
}))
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
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const st = { settings: { terminal: {} } }
  return {
    useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st }),
    DEFAULT_TERMINAL_SETTINGS: {},
    gpuRenderingEnabled: () => false,
  }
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
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    spawn,
    onData: vi.fn((_id: string, cb: (data: string) => void) => { H.subs.data = cb; return () => { if (H.subs.data === cb) H.subs.data = undefined } }),
    onExit: vi.fn((_id: string, cb: (code: number) => void) => { H.subs.exit = cb; return () => { if (H.subs.exit === cb) H.subs.exit = undefined } }),
    onReplayAtHolderSize: vi.fn(() => () => {}),
    onHeldTerminalLost: vi.fn((cb: (id: string) => void) => { H.subs.lost = cb; return () => {} }),
    onLinkRetry: vi.fn((cb: (w: { sessionId: string; terminal: number; word: string }) => void) => { H.subs.retry = cb; return () => {} }),
    // 2.1.3-beta.42 (REACH41 PR 3): the press goes to main's door, whose `restart` answer runs the tab's own Restart.
    reconnectHeld: vi.fn(async () => 'restart'),
  },
  logsdb: { getResumeTarget: vi.fn(async () => null) },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
}

Element.prototype.getBoundingClientRect = function () {
  return { width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON() { return {} } } as DOMRect
}
class RO { constructor(_cb: () => void) {} observe() {} unobserve() {} disconnect() {} }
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
const microtasks = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const { _resetLostTerminalsForTest, LOST_AGAIN_NOTES } = await import('../../../src/renderer/utils/heldTerminalLost')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { _resetKeptLinksForTest } = await import('../../../src/renderer/utils/keptLink')
const { TabToast } = await import('../../../src/renderer/components/TabToast')
/** The tab's toast notice. */
const toast = () => usePasteHintStore.getState().notices['s-1']
/** The tab's toast as it draws the notice: its words, its action, and
 *  whether it has a More menu (review MINOR, fix round 1: the approved
 *  mockup's Disconnected row has none). */
function drawnToast(): { text: string | null; action: string | null; more: boolean } {
  const strip = document.createElement('div')
  document.body.appendChild(strip)
  const r = createRoot(strip)
  act(() => { r.render(React.createElement(TabToast, { sessionId: 's-1' })) })
  const at = (id: string) => strip.querySelector(`[data-testid="${id}"]`)
  const out = { text: at('tab-toast-text')?.textContent ?? null, action: at('tab-toast-action')?.textContent ?? null, more: !!at('tab-toast-more') }
  act(() => { r.unmount() })
  strip.remove()
  return out
}

/** The hover of the tab's toast, as it draws it (its title), or null. */
function drawnHover(): string | null {
  const strip = document.createElement('div')
  document.body.appendChild(strip)
  const r = createRoot(strip)
  act(() => { r.render(React.createElement(TabToast, { sessionId: 's-1' })) })
  const out = strip.querySelector('[data-testid="tab-toast"]')?.getAttribute('title') ?? null
  act(() => { r.unmount() })
  strip.remove()
  return out
}

let container: HTMLDivElement
let root: Root
let mounts = 0

/** The view mounted (a new key each time, as a Restart's remount gives it)
 *  and its start settled. A Terminal only tab's, unless told otherwise. */
const mounted = async (props: Record<string, unknown> = { shellOnly: true }) => {
  mounts++
  act(() => { root.render(React.createElement(TerminalView as any, { key: `s-1-${mounts}`, sessionId: 's-1', cwd: 'C:/proj', isActive: true, ...props })) })
  await act(async () => {
    frame() // initTerminal
    await microtasks()
    frame() // fitAndSpawn
    await microtasks()
  })
}
const lostNotice = (id: string) => act(() => { H.subs.lost!(id) })
const exitOf = (code: number) => act(() => { H.subs.exit!(code) })
const exitLines = () => H.calls.filter((c) => /exited|lost this (terminal|session)/.test(c))
/** The sentence of the tab's start note on show in its toast (lane L19
 *  recheck MINOR 2: no longer a bar above the terminal), or null. */
const noteText = () => {
  const n = usePasteHintStore.getState().notices['s-1']
  return n && String(n.origin).startsWith('start:') ? n.text : null
}

beforeEach(() => {
  rafQueue = []
  installRaf()
  spawn.mockClear()
  H.restartSessionNow.mockClear()
  H.restartPartnerNow.mockClear()
  H.calls.length = 0
  H.updates.length = 0
  H.spawned.clear()
  H.tokens.clear()
  H.MockTerminal.last = null
  H.subs.exit = undefined
  H.subs.data = undefined
  H.subs.lost = undefined
  H.subs.retry = undefined
  _resetLostTerminalsForTest()
  _resetKeptLinksForTest()
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  useTabLinkStore.setState({ links: {} })
  H.sessionState.activeSessionId = 's-1'
  H.sessionState.sessions = [{ id: 's-1', label: 'shell', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', shellOnly: true }]
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('a terminal view and a held terminal that could not be attached again', () => {
  it('the view sets up the one listener; the notice, then the exit, starts the tab again once through its own Restart, with no exit line and the spawn tracker left for that Restart\'s kill', async () => {
    await mounted()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(H.spawned.has('s-1')).toBe(true)
    expect(H.subs.lost).toBeTypeOf('function')
    lostNotice('s-1')
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(1)
    expect(H.restartSessionNow.mock.calls[0][0]).toMatchObject({ id: 's-1', shellOnly: true })
    expect(H.restartSessionNow.mock.calls[0][2]).toEqual({ pickConversation: false, keepPartner: true })
    expect(exitLines()).toEqual([])
    expect(H.spawned.has('s-1')).toBe(true)
    expect(H.updates).toContainEqual(['s-1', { ptyExited: true }])
  })

  it('a spawn that throws clears the link the start set before it, so its failure line is not left in a held-back screen (lane L15, second review round, MINOR)', async () => {
    // The app's own Restart of a lost terminal left it restarting; a start's first output would end that, and none comes.
    useTabLinkStore.getState().set('s-1', 'restarting')
    spawn.mockImplementationOnce(() => Promise.reject(new Error('spawn failed: the program was not found')))
    await mounted()
    expect(H.calls.some((c) => c.includes('\x1b[31m'))).toBe(true)
    expect(useTabLinkStore.getState().links['s-1']).toBeUndefined()
  })

  it('an exit with no notice before it starts nothing: the usual exit line, and the spawn tracker cleared', async () => {
    await mounted()
    exitOf(0)
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).not.toHaveBeenCalled()
    expect(exitLines().some((c) => c.includes('[Process exited with code 0]'))).toBe(true)
    expect(H.spawned.has('s-1')).toBe(false)
  })

  it('the view of the terminal that started again says nothing: no toast, nothing in the terminal, no bar above it (lane L15, second review round; the owner\'s rule)', async () => {
    await mounted()
    lostNotice('s-1')
    exitOf(-1)
    expect(noteText()).toBeNull()
    // The Restart's kill clears the tracker, and its remount mounts a new view.
    H.spawned.clear()
    H.calls.length = 0
    await mounted()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(noteText()).toBeNull()
    expect(toast()).toBeUndefined()
    expect(usePasteHintStore.getState().queued['s-1']).toBeUndefined()
    expect(drawnToast()).toEqual({ text: null, action: null, more: false })
    expect(H.calls.some((c) => /session helper lost/.test(c))).toBe(false)
    expect(container.querySelector('[data-testid="switch-note"]')).toBeNull()
    expect(container.querySelector('[role="status"]')).toBeNull()
  })

  it('a start after a loss that also left the saved arguments out says only that: one note in the toast (a state and a few words)', async () => {
    await mounted()
    lostNotice('s-1')
    exitOf(-1)
    H.spawned.clear()
    const leftOut = 'The saved extra CLI arguments were left out at start: a reason.'
    spawn.mockImplementationOnce(() => Promise.resolve({ started: true, extraArgsLeftOut: leftOut } as never))
    await mounted()
    expect(noteText()).toBe(leftOut)
    expect(usePasteHintStore.getState().queued['s-1']).toBeUndefined()
    expect(drawnToast()).toEqual({ text: 'CLI arguments left out', action: null, more: false })
  })

  it('a Terminal only tab lost again within a minute: the tab\'s toast says Disconnected with Reconnect and the sentence as its hover, and the terminal\'s line says it was not restarted; nothing starts', async () => {
    await mounted()
    lostNotice('s-1')
    exitOf(-1)
    await act(async () => { await microtasks() })
    H.spawned.clear()
    await mounted()
    expect(noteText()).toBeNull()
    // Its new holder is lost too, well within the minute.
    H.calls.length = 0
    lostNotice('s-1')
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(1)
    expect(noteText()).toBeNull()
    expect(toast()).toMatchObject({ text: 'Disconnected', tone: 'error', icon: 'off', ms: null })
    expect(toast()!.copy).toBeUndefined()
    expect(toast()!.action!.label).toBe('Reconnect')
    expect(drawnToast()).toEqual({ text: 'Disconnected', action: 'Reconnect', more: false })
    // A state and one word of action; the sentence of the loss is its hover.
    expect(toast()!.title).toBe(LOST_AGAIN_NOTES.terminal)
    expect(drawnHover()).toBe(LOST_AGAIN_NOTES.terminal)
    // The line in the terminal says the words, in brackets.
    expect(exitLines().some((c) => c.includes(`[${LOST_AGAIN_NOTES.terminal}]`))).toBe(true)
    expect(H.spawned.has('s-1')).toBe(false)
    // Reconnect is the tab's own Restart, leaving a partner that runs running.
    act(() => { toast()!.action!.run() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(2)
    expect(H.restartSessionNow.mock.calls[1][0]).toMatchObject({ id: 's-1' })
    expect(H.restartSessionNow.mock.calls[1][2]).toEqual({ keepPartner: true })
    expect(H.restartPartnerNow).not.toHaveBeenCalled()
  })

  it('a partner terminal lost again within a minute: the toast is its tab\'s, and Reconnect restarts the partner alone', async () => {
    await mounted({ shellOnly: true, sessionId: 's-1-partner' })
    lostNotice('s-1-partner')
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(H.restartPartnerNow).toHaveBeenCalledTimes(1)
    H.spawned.clear()
    await mounted({ shellOnly: true, sessionId: 's-1-partner' })
    lostNotice('s-1-partner')
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(H.restartPartnerNow).toHaveBeenCalledTimes(1)
    expect(toast()).toMatchObject({ text: 'Disconnected', icon: 'off' })
    expect(toast()!.copy).toBeUndefined()
    expect(toast()!.title).toBe(LOST_AGAIN_NOTES.terminal)
    expect(usePasteHintStore.getState().notices['s-1-partner']).toBeUndefined()
    act(() => { toast()!.action!.run() })
    expect(H.restartPartnerNow).toHaveBeenCalledTimes(2)
    expect(H.restartPartnerNow.mock.calls[1][2]).toEqual({ place: 'session' })
    expect(H.restartSessionNow).not.toHaveBeenCalled()
  })

  /**
   * Recheck NIT 3 (round 2): the toast of a tab's own terminal lost again is said on the tab's
   * session run alone (created at, session generation), as the Disconnected of keptLink.ts and
   * heldLink.ts is. A restart of its partner terminal does not resolve it while the tab's own
   * terminal is still lost; a restart of the session itself does. A partner terminal's own
   * Disconnected keeps the whole run: Reconnect restarts that partner, which must resolve it.
   */
  const lostAgain = async (props: Record<string, unknown>, id = 's-1') => {
    await mounted(props)
    lostNotice(id)
    exitOf(-1)
    await act(async () => { await microtasks() })
    H.spawned.clear()
    await mounted(props)
    lostNotice(id)
    exitOf(-1)
    await act(async () => { await microtasks() })
  }
  const tabOfRun = (over: Record<string, unknown> = {}) => ({ id: 's-1', label: 'shell', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', shellOnly: true, createdAt: 1, sessionGeneration: 2, partnerGeneration: 5, ...over })

  it('a session\'s own terminal lost again: the toast is raised on the session run alone, so a restart of its partner terminal leaves it', async () => {
    H.sessionState.sessions = [tabOfRun()]
    await lostAgain({ shellOnly: true })
    expect(toast()).toMatchObject({ text: 'Disconnected', run: '1/2' })
    expect(drawnToast().text).toBe('Disconnected')
    // Its partner terminal restarts: the tab's whole run moves on, its own terminal is still lost.
    H.sessionState.sessions = [tabOfRun({ partnerGeneration: 6, herePartnerGeneration: 1 })]
    expect(drawnToast()).toEqual({ text: 'Disconnected', action: 'Reconnect', more: false })
    expect(toast()).toBeDefined()
  })

  it('a restart of the session itself resolves it: the run it was raised in has moved on', async () => {
    H.sessionState.sessions = [tabOfRun()]
    await lostAgain({ shellOnly: true })
    expect(drawnToast().text).toBe('Disconnected')
    H.sessionState.sessions = [tabOfRun({ sessionGeneration: 3 })]
    expect(drawnToast().text).toBeNull()
  })

  it('a partner terminal lost again keeps the tab\'s whole run: a restart of that partner resolves it', async () => {
    H.sessionState.sessions = [tabOfRun()]
    await lostAgain({ shellOnly: true, sessionId: 's-1-partner' }, 's-1-partner')
    expect(toast()).toMatchObject({ text: 'Disconnected', run: '1/2/5' })
    H.sessionState.sessions = [tabOfRun({ partnerGeneration: 6 })]
    expect(drawnToast().text).toBeNull()
  })

  it('a Claude Code session held by the helper lost again within a minute: the toast says Disconnected with the sentence as its hover (it was not restarted; Restart), and the line in the terminal says the same words, naming the session too', async () => {
    H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude' }]
    const getResumeTarget = (globalThis as any).window.electronAPI.logsdb.getResumeTarget as ReturnType<typeof vi.fn>
    getResumeTarget.mockResolvedValueOnce({ uuid: '11111111-2222-4333-8444-555555555555', cwd: 'C:/proj' })
    const agent = { shellOnly: false, provider: 'claude' }
    await mounted(agent)
    expect(spawn).toHaveBeenCalledTimes(1)
    lostNotice('s-1')
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(1)
    H.spawned.clear()
    await mounted(agent)
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(noteText()).toBeNull()
    H.calls.length = 0
    lostNotice('s-1')
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(1)
    expect(noteText()).toBeNull()
    expect(toast()).toMatchObject({ text: 'Disconnected', tone: 'error', icon: 'off', ms: null })
    expect(drawnToast()).toEqual({ text: 'Disconnected', action: 'Reconnect', more: false })
    expect(drawnHover()).toBe(LOST_AGAIN_NOTES.session)
    expect(exitLines().some((c) => c.includes(`[${LOST_AGAIN_NOTES.session}]`))).toBe(true)
    expect(exitLines().some((c) => c.includes('lost this terminal'))).toBe(false)
    expect(H.spawned.has('s-1')).toBe(false)
  })

  it('a decision whose exit reached no view (a pane not shown then) is forgotten once the new view\'s start has started a process: a later exit of the new run ends it as usual', async () => {
    await mounted()
    lostNotice('s-1')
    // The exit went to no view; the Restart's kill and remount follow.
    H.spawned.clear()
    await mounted()
    expect(spawn).toHaveBeenCalledTimes(2)
    exitOf(0)
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(1)
    expect(exitLines().some((c) => c.includes('[Process exited with code 0]'))).toBe(true)
    expect(H.spawned.has('s-1')).toBe(false)
  })
})

/**
 * 2.1.3-beta.40 (issue 805): a terminal of a tab on another machine, kept by
 * its machine's session helper, whose re-attach gave up says `gaveup` on
 * pty:linkRetry and then exits with -1 (the loss). The view sets up the one
 * listener (utils/keptLink.ts), the tab is Disconnected (link off, the
 * toast), and the exit of that loss writes no `[Process exited with code -1]`
 * line: main's own line, which says Reconnect, is the terminal's only words.
 * An exit of -1 with no such word before it is an exit like any other.
 */
describe('a kept far tab whose re-attach gave up', () => {
  const farTab = () => ({
    id: 's-1', label: 'far', workingDirectory: '~/work', color: '#89b4fa', createdAt: 1, sessionType: 'ssh', provider: 'claude', remoteVia: 'helper',
    sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' },
  })
  const gaveUp = (terminal = 1) => act(() => { H.subs.retry!({ sessionId: 's-1', terminal, word: 'gaveup' }) })
  const lineOfExit = (code: number) => exitLines().some((c) => c.includes(`[Process exited with code ${code}]`))

  it('the view listens; gaveup then the exit of the loss: the tab is Disconnected with Reconnect, and no exit line is written', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    expect(H.subs.retry).toBeTypeOf('function')
    gaveUp()
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(exitLines()).toEqual([])
    expect(H.updates).toContainEqual(['s-1', { ptyExited: true }])
    expect(useTabLinkStore.getState().links['s-1']).toBe('off')
    expect(drawnToast()).toEqual({ text: 'Disconnected', action: 'Reconnect', more: false })
    // Nothing starts by itself: Reconnect is the user's.
    expect(H.restartSessionNow).not.toHaveBeenCalled()
    expect(H.spawned.has('s-1')).toBe(false)
  })

  it('an exit of -1 with no word before it ends the terminal as it always did: its exit line', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(lineOfExit(-1)).toBe(true)
    expect(useTabLinkStore.getState().links['s-1']).toBeUndefined()
    expect(toast()).toBeUndefined()
  })

  it('a tab its machine does not keep says nothing of Disconnected: its exit line stays', async () => {
    H.sessionState.sessions = [{ ...farTab(), remoteNotKept: true }]
    await mounted()
    gaveUp()
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(lineOfExit(-1)).toBe(true)
    expect(toast()).toBeUndefined()
  })

  it('an exit of any code, after the word that gave the tab up, adds no line: it is the exit of the terminal that said so', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    gaveUp()
    exitOf(0)
    await act(async () => { await microtasks() })
    expect(exitLines()).toEqual([])
    expect(useTabLinkStore.getState().links['s-1']).toBe('off')
  })

  it('an exit of any code with no word before it keeps its line', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    exitOf(0)
    await act(async () => { await microtasks() })
    expect(lineOfExit(0)).toBe(true)
  })

  /**
   * Review MAJOR 1 (round 2): the path of a Reconnect pressed while the machine
   * is still down, as main sends it. The press starts the tab again; its
   * start fails on ssh, so main's driver says `gaveup` with the new terminal's
   * number (helper-pty.ts endOpenRetry), then writes the NoticePty's text, which
   * names the steps (remote-helper/session.ts direct()), and that notice's
   * process ends with code 1, not -1. The text is the one kept-sessions.test.ts
   * pins in main ("a kept tab whose start fails"). Nothing under Disconnected
   * may send the user to a Restart that is held back, or write an exit line.
   */
  const NOTICE_TEXT = '\r\n[This tab could not start through the session helper on pi.lan: ssh: connect to host pi.lan port 22: Connection timed out. Press Check on the Machines page, then Reconnect; a session it keeps there is listed on that page, with End.]\r\n'
  const writtenText = () => H.calls.filter((c) => c.startsWith('write ')).join('')

  it('a Reconnect that finds its machine still down: gaveup, the notice text, exit 1 ends at Disconnected again, Reconnect live, naming Reconnect and writing no exit line', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    gaveUp(1)
    exitOf(-1)
    await act(async () => { await microtasks() })
    act(() => { toast()!.action!.run() })
    await act(async () => { await microtasks() })
    expect(H.restartSessionNow).toHaveBeenCalledTimes(1)
    expect(H.restartSessionNow.mock.calls[0][2]).toEqual({ keepPartner: true })
    // The Restart's kill clears the tracker, and its remount mounts a new view, whose first attach fails too.
    H.spawned.clear()
    H.calls.length = 0
    await mounted()
    gaveUp(2)
    act(() => { H.subs.data!(NOTICE_TEXT) })
    exitOf(1)
    await act(async () => { await microtasks() })
    // What the terminal shows: main's notice, which says Reconnect; no Restart step, no exit line.
    expect(writtenText()).toContain('then Reconnect')
    expect(writtenText()).not.toContain('then Restart')
    expect(exitLines()).toEqual([])
    expect(H.calls.some((c) => c.includes('Process exited'))).toBe(false)
    expect(useTabLinkStore.getState().links['s-1']).toBe('off')
    expect(drawnToast()).toEqual({ text: 'Disconnected', action: 'Reconnect', more: false })
  })

  /**
   * Recheck NIT 1 (round 2): the quiet exit is for the terminal that gave up, in the run it
   * gave up in. The title bar's Reconnect (lib/linkRetry.ts reconnectPart, then Check, then
   * restartSessionNow) starts the tab again with no press of this tab's own, so its entry stays;
   * a start that starts nothing (a NoticePty with no retry to say) says no word either. The
   * notice's exit 1 of that start is of the next run and keeps its exit line.
   */
  it('the title bar\'s Reconnect, then a start that starts nothing: its notice\'s exit 1, in the next run, writes its exit line', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    gaveUp(1)
    exitOf(-1)
    await act(async () => { await microtasks() })
    expect(exitLines()).toEqual([])
    // restartSessionNow of the tab keeping its partner (the title bar's): the session's run moves on, no word follows.
    H.sessionState.sessions = [{ ...farTab(), sessionGeneration: 1 }]
    H.spawned.clear()
    H.calls.length = 0
    await mounted()
    act(() => { H.subs.data!(NOTICE_TEXT) })
    exitOf(1)
    await act(async () => { await microtasks() })
    expect(lineOfExit(1)).toBe(true)
  })

  it('a Reconnect press, then the next terminal\'s gaveup and exit 1 in the run it started: still no exit line', async () => {
    H.sessionState.sessions = [farTab()]
    await mounted()
    gaveUp(1)
    exitOf(-1)
    await act(async () => { await microtasks() })
    act(() => { toast()!.action!.run() })
    // The press's restart moved the session's run on, as restartSessionNow does.
    H.sessionState.sessions = [{ ...farTab(), sessionGeneration: 1 }]
    H.spawned.clear()
    H.calls.length = 0
    await mounted()
    gaveUp(2)
    act(() => { H.subs.data!(NOTICE_TEXT) })
    exitOf(1)
    await act(async () => { await microtasks() })
    expect(exitLines()).toEqual([])
    expect(useTabLinkStore.getState().links['s-1']).toBe('off')
  })

  /**
   * Review NIT 4 (round 2): an exit held while this view's own start has not
   * settled ends the tab through settleOwnStart, which wrote
   * processExitLine without asking whether the tab is Disconnected. Here the
   * view hears the exit while it still waits to start (another path then
   * started the session's PTY), so its start settles with nothing started
   * here and the held exit ends the tab.
   */
  it('an exit held while the view has not started, settled afterwards, adds no line under Disconnected', async () => {
    H.sessionState.sessions = [farTab()]
    mounts++
    act(() => { root.render(React.createElement(TerminalView as any, { key: `s-1-${mounts}`, sessionId: 's-1', cwd: 'C:/proj', isActive: true, shellOnly: false })) })
    await act(async () => { frame(); await microtasks() }) // initTerminal: the exit hold is made, waiting to start
    // Something else started the session's PTY meanwhile: this view will spawn nothing.
    H.spawned.add('s-1')
    gaveUp(1)
    exitOf(-1) // held
    expect(exitLines()).toEqual([])
    await act(async () => { frame(); await microtasks() }) // fitAndSpawn: the hold settles with the held exit
    expect(spawn).not.toHaveBeenCalled()
    expect(exitLines()).toEqual([])
    expect(H.updates).toContainEqual(['s-1', { ptyExited: true }])
    expect(useTabLinkStore.getState().links['s-1']).toBe('off')
  })

  it('the same held exit with no word before it keeps its line', async () => {
    H.sessionState.sessions = [farTab()]
    mounts++
    act(() => { root.render(React.createElement(TerminalView as any, { key: `s-1-${mounts}`, sessionId: 's-1', cwd: 'C:/proj', isActive: true, shellOnly: false })) })
    await act(async () => { frame(); await microtasks() })
    H.spawned.add('s-1')
    exitOf(-1)
    await act(async () => { frame(); await microtasks() })
    expect(lineOfExit(-1)).toBe(true)
  })
})
