// @vitest-environment jsdom
/**
 * planning #508: a session's context reading jumped to 100% while the real
 * context was far lower (pictures pasted, workflow agents running): the strip
 * read "194k / 1.0m" beside a full red bar and "100%", and the sidebar card
 * read 100%, until the next status line put 19% back.
 *
 * The cause: the view read the terminal's text for a context figure on every
 * session, and a Claude Code terminal's text is the conversation (the bridge
 * prints one space where Claude Code's status line would be), so "100% used"
 * in an agent's output or a reply became the session's reading. The same
 * parse set the session's cost and its 5h and 7d figures from that text
 * ("$5", "5h: 80%"), which an agent session's status line carries already.
 * This file mounts the REAL TerminalView (xterm and IPC mocked, after
 * terminalview-hidden-output.test.tsx) and feeds it that output.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  class MockTerminal {
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined } }
    focus = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) } }
    onTitleChange() { return { dispose() {} } }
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
    scrollToBottom() {}
    write(_s: unknown, parsed?: () => void) { if (parsed) parsed() }
    writeln() {}
    dispose() {}
  }
  const sessionState: any = { sessions: [] as any[], activeSessionId: 's-1', updateSession: () => {} }
  const spawned = new Set<string>()
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  return { MockTerminal, sessionState, spawned, tokens, counter }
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

let sendData: ((data: string) => void) | null = null
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    spawn: vi.fn(() => new Promise(() => {})),
    onData: vi.fn((_id: string, cb: (data: string) => void) => { sendData = cb; return () => { if (sendData === cb) sendData = null } }),
    onExit: vi.fn(() => () => {}),
  },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => '') },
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

let rafQueue: FrameRequestCallback[] = []
const installRaf = () => {
  const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length }
  ;(window as any).requestAnimationFrame = req
  ;(globalThis as any).requestAnimationFrame = req
  ;(window as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).cancelAnimationFrame = () => {}
}
const flushRaf = () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)) }

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { snapshot } = await import('./accounts-snapshot-harness')

const ESC = String.fromCharCode(0x1b)
/** The view's parse interval (TerminalView scheduleParse). */
const PARSE_MS = 250

/** The session as the status line left it at the owner's moment: 194k of a
 *  1.0m window, 19% (Claude Code's own used_percentage for that count). */
const reading = { contextPercent: 19, inputTokens: 194_000, contextWindowSize: 1_000_000 }

/** What a Claude Code terminal shows while a workflow agent reviews the
 *  Accounts page: the agent's line and the reply, dim text and all. Its
 *  figures are the page's, not the session's context. */
const agentOutput =
  `${ESC}[2m  | ${ESC}[22mAgent (accounts review): the Fable weekly bar reads 100% used${ESC}[K\r\n` +
  `The Max account card shows 42% used of its 5-hour window.\r\n`

let container: HTMLDivElement
let root: Root
let updateSession: ReturnType<typeof vi.fn>

const mount = async (session: Record<string, unknown>, props: Record<string, unknown>) => {
  H.sessionState.sessions = [{ id: 's-1', label: 'api-server', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', model: '', ...session }]
  H.spawned.add('s-1') // onto a PTY already running: no spawn
  act(() => {
    root.render(React.createElement(TerminalView as any, { sessionId: 's-1', cwd: 'C:/proj', isActive: true, ...props }))
  })
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
  expect(sendData, 'the view listens for the PTY output').not.toBeNull()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  updateSession.mockClear()
}
const send = (data: string) => act(() => { sendData!(data) })
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
/** Every context figure the view wrote to the session record. */
const contextWrites = () => updateSession.mock.calls
  .filter(([id, u]) => id === 's-1' && u && Object.prototype.hasOwnProperty.call(u, 'contextPercent'))
  .map(([, u]) => u.contextPercent)

const STATUS_FIELDS = ['costUsd', 'rateLimitCurrent', 'rateLimitWeekly'] as const
/** Every cost, 5h and 7d figure the view wrote to the session record. */
const statusWrites = () => updateSession.mock.calls
  .filter(([id, u]) => id === 's-1' && u && STATUS_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(u, k)))
  .map(([, u]) => Object.fromEntries(STATUS_FIELDS.filter((k) => Object.prototype.hasOwnProperty.call(u, k)).map((k) => [k, u[k]])))

/** The session's cost and limits as its status line left them. */
const statusFigures = { costUsd: 1.25, rateLimitCurrent: 12, rateLimitWeekly: 30 }

/** A workflow agent's line about the usage page in the conversation: a
 *  context-shaped figure, which triggers the parse, beside the page's cost
 *  and 5h and 7d figures. None of them is this session's. */
const agentUsageLine = 'Agent (usage review): the Max card reads 100% used, $5.00 this week, 5h: 80% and 7d: 60%.\r\n'

beforeEach(() => {
  rafQueue = []
  installRaf()
  sendData = null
  updateSession = vi.fn()
  H.sessionState.updateSession = updateSession
  H.sessionState.activeSessionId = 's-1'
  H.spawned.clear()
  H.tokens.clear()
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useLaunchAckStore.setState({ queue: [] })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [] })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  vi.useRealTimers()
  container.remove()
})

describe('the context meter and the terminal text (planning #508)', () => {
  it("a Claude Code session: an agent's \"100% used\" in its terminal is not its context reading", async () => {
    await mount({ provider: 'claude', ...reading }, { provider: 'claude' })
    send(agentOutput)
    advance(PARSE_MS)
    expect(contextWrites()).toEqual([])
  })

  it("a Codex session: its footer's \"N% context left\" is not taken over its status line's reading", async () => {
    await mount({ provider: 'codex', contextPercent: 12, inputTokens: 30_000, contextWindowSize: 258_400 }, { provider: 'codex' })
    // The P3.8 VM capture: the composer's hint row, right-aligned footer.
    send(`${ESC}[2mtab to queue message${ESC}[22m${ESC}[145X${ESC}[2m${ESC}[145C100% context left${ESC}[22m  `)
    advance(PARSE_MS)
    expect(contextWrites()).toEqual([])
  })

  // The only sessions the old parse still gave a share (shellOnly) show no
  // context figure anywhere: the strip returns early for them and the card
  // hides the figure and the meter row. The status line is the only writer.
  it("a terminal-only session's text sets no context share either: the status line is the only writer", async () => {
    await mount({ shellOnly: true }, { shellOnly: true })
    send('build step 3 | 45% context\r\n')
    advance(PARSE_MS)
    expect(contextWrites()).toEqual([])
  })

  it("a terminal-only session's context-shaped figure still triggers its cost, 5h and 7d parse, as it always did", async () => {
    await mount({ shellOnly: true }, { shellOnly: true })
    send('build step 3 | 45% context | $0.12 | 5h: 80% | 7d: 60%\r\n')
    advance(PARSE_MS)
    expect(statusWrites()).toEqual([{ costUsd: 0.12, rateLimitCurrent: 80, rateLimitWeekly: 60 }])
  })
})

describe("an agent session's cost and 5h and 7d figures are its status line's (planning #508)", () => {
  it("a Claude Code session: an agent's \"$5.00\" and \"5h: 80%\" in its terminal change neither figure", async () => {
    await mount({ provider: 'claude', ...reading, ...statusFigures }, { provider: 'claude' })
    send(agentUsageLine)
    advance(PARSE_MS)
    expect(statusWrites()).toEqual([])
    expect(contextWrites()).toEqual([])
  })

  it('a Claude Code session over SSH (the usual path, its status line by the sentinel): the same', async () => {
    const sshConfig = { host: 'build-box', port: 22, username: 'dev', remotePath: '/srv/app' }
    await mount({ provider: 'claude', sessionType: 'ssh', sshConfig, ...reading, ...statusFigures }, { provider: 'claude', ssh: sshConfig })
    send(agentUsageLine)
    advance(PARSE_MS)
    expect(statusWrites()).toEqual([])
  })

  it("a Codex session: the conversation's \"$5.00\" and \"5h: 80%\" beside its footer change neither figure", async () => {
    await mount({ provider: 'codex', contextPercent: 12, inputTokens: 30_000, contextWindowSize: 258_400, ...statusFigures }, { provider: 'codex' })
    // The conversation's line, then the footer ("N% context left") that
    // Codex redraws on every turn, which triggers the parse.
    send(`The plan costs $5.00 a month; the 5h: 80% and 7d: 60% bars are the page's.\r\n${ESC}[2mtab to queue message${ESC}[22m${ESC}[145X${ESC}[2m${ESC}[145C88% context left${ESC}[22m  `)
    advance(PARSE_MS)
    expect(statusWrites()).toEqual([])
    expect(contextWrites()).toEqual([])
  })
})

// beta.33 lane S1: only a terminal tab's output is read as text. The gate in
// the data handler is the only thing that keeps an agent session's output
// from the prompt timer of the attention dot (its other guard was dropped as
// always true), so it is pinned here.
describe('only a terminal tab\'s output is read as text (beta.33 lane S1)', () => {
  /** A reply that ends in a question: the shape the attention timer reads. */
  const promptLine = 'Do you want to proceed with the plan?\r\n'
  const ATTENTION_MS = 2000
  const attentionWrites = () => updateSession.mock.calls.filter(([id, u]) => id === 's-1' && u && u.needsAttention === true)

  it('a terminal tab on a background tab: a prompt in its output marks it as needing attention', async () => {
    H.sessionState.activeSessionId = 'another-tab'
    await mount({ shellOnly: true }, { shellOnly: true })
    send(promptLine)
    advance(PARSE_MS + ATTENTION_MS)
    expect(attentionWrites()).toHaveLength(1)
  })

  it('a Claude Code session on a background tab: the same words in its output mark nothing', async () => {
    H.sessionState.activeSessionId = 'another-tab'
    await mount({ provider: 'claude' }, { provider: 'claude' })
    send(promptLine)
    advance(PARSE_MS + ATTENTION_MS)
    expect(attentionWrites()).toEqual([])
  })

  it('a Codex session on a background tab: the same words in its output mark nothing', async () => {
    H.sessionState.activeSessionId = 'another-tab'
    await mount({ provider: 'codex' }, { provider: 'codex' })
    send(promptLine)
    advance(PARSE_MS + ATTENTION_MS)
    expect(attentionWrites()).toEqual([])
  })
})
