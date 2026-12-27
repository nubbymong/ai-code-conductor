// @vitest-environment jsdom
/**
 * 2.1.3-beta.31 lane L5r (L5.3, and the hidden-output
 * batching): the account-prompt check reads every Claude Code tab's screen,
 * hidden tabs too. A read that went through the queue's ordinary screen read
 * wrote what the tab had queued and kept the tab writing each chunk at once
 * for SCREEN_READ_LIVE_MS, so a hidden tab read every 3 s never batched at
 * all. The check's read is now quiet (quietScreenRead): the tab keeps its
 * batches, and the prompt on a hidden tab is still found within the 3 s it
 * was found in before.
 *
 * Mounts the REAL TerminalView (xterm and IPC mocked, after
 * terminalview-hidden-output.test.tsx) beside the REAL SwitchAccountTabHost.
 * The terminal's screen is a headless xterm that parses what the view writes,
 * on a later task as xterm does, so the screen the check reads is the one the
 * output drew.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Terminal as HeadlessTerminal } from '@xterm/headless'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

type LogEntry = [string, ...unknown[]]

const H = vi.hoisted(() => {
  /** Every write to a terminal, in the order it happened. */
  const log: LogEntry[] = []
  /** The headless xterm class, set once the module has loaded. */
  const xterm: { Headless: any } = { Headless: null }
  class MockTerminal {
    static last: any = null
    options: any
    element: HTMLElement | null = null
    disposed = false
    /** The screen: a headless xterm that parses each write on a later task
     *  and then calls its callback, as xterm does. */
    inner: any
    focus = () => {}
    constructor(opts?: any) {
      this.options = { ...(opts ?? {}) }
      this.inner = new xterm.Headless({ cols: 80, rows: 24, scrollback: 0, allowProposedApi: true })
      MockTerminal.last = this
    }
    get cols() { return this.inner.cols }
    get rows() { return this.inner.rows }
    get buffer() { return this.inner.buffer }
    onTitleChange() { return { dispose() {} } }
    open(el: HTMLElement) { this.element = el }
    loadAddon() {}
    onData() { return { dispose() {} } }
    onScroll() { return { dispose() {} } }
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    registerLinkProvider() { return { dispose() {} } }
    refresh() {}
    resize(c: number, r: number) { this.inner.resize(c, r) }
    paste() {}
    clearSelection() {}
    getSelection() { return '' }
    scrollToBottom() {}
    write(s: string, parsed?: () => void) {
      log.push(['write', s])
      this.inner.write(s, parsed)
    }
    writeln(s: string) {
      log.push(['writeln', s])
      this.inner.writeln(s)
    }
    dispose() { this.disposed = true; this.inner.dispose() }
  }
  const sessionState: any = {
    sessions: [] as any[],
    activeSessionId: 's-other',
    updateSession: () => {},
    getSession: (id: string) => sessionState.sessions.find((x: any) => x.id === id),
  }
  const spawned = new Set<string>()
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  return { MockTerminal, xterm, sessionState, spawned, tokens, counter, log, reads: 0 }
})
H.xterm.Headless = HeadlessTerminal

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
  useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState, subscribe: () => () => {} }),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
// The reads of a tab's screen, counted: what the check reads, and when.
vi.mock('../../../src/renderer/components/terminal/screenRegistry', async (orig) => {
  const real = await orig<typeof import('../../../src/renderer/components/terminal/screenRegistry')>()
  return { ...real, readSessionScreen: (id: string) => { H.reads++; return real.readSessionScreen(id) } }
})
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
  markTakenOver: () => {},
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
  const st = { show: () => {}, resolve: () => {} }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))

let sendData: ((data: string) => void) | null = null
/** Every listener to the tab's output (the view's, and the account check's), as the preload's channel keeps them. */
const dataListeners = new Set<(data: string) => void>()
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    spawn: vi.fn(() => new Promise(() => {})),
    onData: vi.fn((_id: string, cb: (data: string) => void) => {
      dataListeners.add(cb)
      sendData = (data) => { for (const listener of [...dataListeners]) listener(data) }
      return () => { dataListeners.delete(cb); if (dataListeners.size === 0) sendData = null }
    }),
    onExit: vi.fn(() => () => {}),
  },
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
const {
  SwitchAccountTabHost,
  ACCOUNT_PROMPT_POLL_MS,
  ACCOUNT_PROMPT_FOUND_HIDDEN_MS,
  ACCOUNT_PROMPT_POLL_HIDDEN_MS,
  accountPromptHiddenPollMs,
} = await import('../../../src/renderer/components/SwitchAccountChoice')
const { HIDDEN_OUTPUT_FLUSH_MS } = await import('../../../src/renderer/components/terminal/hiddenOutputQueue')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { setupActiveListeners, teardownActiveListeners } = await import('../../../src/renderer/stores/activeStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { snapshot } = await import('./accounts-snapshot-harness')

/** How soon the prompt on a hidden tab was found before L5r: the 3 s hidden
 *  read, on a tab its reads kept writing each chunk at once. L5r keeps it. */
const FOUND_HIDDEN_BEFORE_MS = 3000

// Claude Code's account prompt and its ready prompt box, as output that
// clears the screen and draws them (the rows of switch-account-choice.test.tsx).
const CLEAR = '\x1b[2J\x1b[H'
const draw = (rows: string[]) => CLEAR + rows.join('\r\n')
const RULE = '\u2500'.repeat(79)
const PROMPT = draw([
  RULE,
  ' This session belongs to another account',
  '',
  ' Started as    work-at-example',
  ' Logged in as  home-at-example',
  '',
  ' \u276f Exit Claude Code',
  '   Change login',
  '   Copy to home-at-example and continue',
  '',
  ' Enter to confirm \u00b7 Esc to exit',
])

let container: HTMLDivElement
let root: Root

const claudeSession = { id: 's-1', label: 'api-server', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: '' }

/** The tab: its terminal view and, beside it as App mounts it, its Switch
 *  Account host. `shown`: the active tab (App's tabShown, and the view's
 *  isActive). */
const render = (shown: boolean, host = true) => {
  act(() => {
    root.render(
      <>
        <TerminalView key="a" sessionId="s-1" cwd="C:/proj" isActive={shown} provider="claude" />
        {host && <SwitchAccountTabHost sessionId="s-1" shown={shown} />}
      </>,
    )
  })
}
const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
}
/** The listeners to the tab's output before its Switch Account host is mounted: the view's, and the activity store's. */
let listenersBeforeHost = 0

/** Mount the tab of a running Claude Code session, watched by the activity store as App sets it up. The view settles on real
 *  timers; the host mounts on fake ones (Date and performance too: the live
 *  window after a read runs on performance.now()), so its reads are the
 *  test's to time. Time 0 is the host's first read. */
const mount = async (shown: boolean) => {
  H.sessionState.sessions = [claudeSession]
  H.sessionState.activeSessionId = shown ? 's-1' : 's-other'
  H.spawned.add('s-1')
  render(shown, false)
  await settle()
  expect(sendData, 'the view listens for the PTY output').not.toBeNull()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
  setupActiveListeners()
  listenersBeforeHost = dataListeners.size
  render(shown, true)
  H.log.length = 0
}
const send = (data: string) => act(() => { sendData!(data) })
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const writes = () => H.log.filter((e) => e[0] === 'write').map((e) => String(e[1]))
const note = () => document.body.querySelector('[data-testid="claude-account-prompt-note"]')

beforeEach(() => {
  rafQueue = []
  installRaf()
  sendData = null
  dataListeners.clear()
  H.log.length = 0
  H.sessionState.updateSession = vi.fn()
  H.spawned.clear()
  H.tokens.clear()
  H.MockTerminal.last = null
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useLaunchAckStore.setState({ queue: [] })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [] })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  teardownActiveListeners()
  vi.useRealTimers()
  container.remove()
})

describe('a hidden Claude Code tab with the account-prompt check mounted (L5r)', () => {
  it('keeps its output batched across several of the check\'s reads, and the check still finds the prompt', async () => {
    await mount(false)
    // 12 s of output, a chunk every 100 ms: several reads of the check (it
    // reads a hidden tab at least every 3 s), each of which, before L5r, made
    // the tab write each chunk at once.
    const SPAN_MS = 12_000
    const STEP_MS = 100
    for (let t = 0; t < SPAN_MS; t += STEP_MS) {
      send(`c${t / STEP_MS} `)
      advance(STEP_MS)
    }
    const chunksIn = (w: string) => (w.match(/c\d+ /g) ?? []).length
    // One batch per flush interval, each holding the interval's ten chunks;
    // no chunk written on its own.
    expect(writes().filter((w) => chunksIn(w) === 1), 'chunks written on their own').toEqual([])
    expect(writes()).toHaveLength(SPAN_MS / HIDDEN_OUTPUT_FLUSH_MS)
    expect(writes().every((w) => chunksIn(w) === HIDDEN_OUTPUT_FLUSH_MS / STEP_MS)).toBe(true)
    expect(writes().join('')).toBe(Array.from({ length: SPAN_MS / STEP_MS }, (_, i) => `c${i} `).join(''))
    // The check was reading all along: the prompt drawn now is found in time,
    // and its output is a batch too.
    expect(note()).toBeNull()
    const before = writes().length
    send(PROMPT)
    advance(FOUND_HIDDEN_BEFORE_MS)
    expect(note(), 'the prompt found on the hidden tab').not.toBeNull()
    expect(writes().slice(before)).toEqual([PROMPT])
  })
})

describe('the prompt on a hidden tab is found as soon as before L5r (within 3 s)', () => {
  // Drawn at each moment of a 3 s cycle after the host's first read: the
  // worst case is output queued just too late for one read, so its batch
  // lands after it.
  it.each([0, 250, 500, 750, 1000, 1001, 1250, 1500, 1750, 2000, 2001, 2250, 2500, 2750, 3000])('drawn %i ms after the first read', async (at) => {
    await mount(false)
    advance(at)
    expect(note()).toBeNull()
    send(PROMPT)
    advance(FOUND_HIDDEN_BEFORE_MS)
    expect(note(), `drawn at ${at} ms, not found by ${at + FOUND_HIDDEN_BEFORE_MS} ms`).not.toBeNull()
  })
})

describe('the tab in front keeps its 1 s read (L5r)', () => {
  it.each([0, 500, 999])('the prompt drawn %i ms after a read is found within a second', async (at) => {
    await mount(true)
    expect(ACCOUNT_PROMPT_POLL_MS).toBe(1000)
    advance(at)
    send(PROMPT)
    // The tab in front writes each chunk at once (#303): no batch here.
    expect(writes()).toEqual([PROMPT])
    advance(1000)
    expect(note()).not.toBeNull()
  })
})

describe('the read period of a hidden tab has a floor (L5r)', () => {
  // HIDDEN_OUTPUT_FLUSH_MS lives in hiddenOutputQueue.ts, owned by #303. The
  // hidden period is the found-within bound less that interval: with no floor,
  // a flush interval of 3000 or more gives a setInterval period of 0 or less,
  // and every hidden Claude Code tab is read almost continuously.
  it('is 2 s today: the 3 s bound less the 1 s a hidden screen can lag', () => {
    expect(accountPromptHiddenPollMs(ACCOUNT_PROMPT_FOUND_HIDDEN_MS, HIDDEN_OUTPUT_FLUSH_MS)).toBe(2000)
    expect(ACCOUNT_PROMPT_POLL_HIDDEN_MS).toBe(2000)
  })

  it.each([2000, 2500, 3000, 3500, 10000])('stays at the period of the front tab when the flush interval is %i ms', (flush) => {
    expect(accountPromptHiddenPollMs(ACCOUNT_PROMPT_FOUND_HIDDEN_MS, flush)).toBe(ACCOUNT_PROMPT_POLL_MS)
  })

  it('is never below the period of the front tab, whatever the flush interval', () => {
    for (let flush = 0; flush <= 20000; flush += 250) {
      expect(accountPromptHiddenPollMs(ACCOUNT_PROMPT_FOUND_HIDDEN_MS, flush), `flush ${flush} ms`).toBeGreaterThanOrEqual(ACCOUNT_PROMPT_POLL_MS)
    }
  })

  it('the pair keeps the 3 s found-within bound: a flush interval raised past 2000 ms fails here, to be reconsidered', () => {
    expect(ACCOUNT_PROMPT_FOUND_HIDDEN_MS).toBe(FOUND_HIDDEN_BEFORE_MS)
    expect(
      ACCOUNT_PROMPT_POLL_HIDDEN_MS + HIDDEN_OUTPUT_FLUSH_MS,
      'the prompt on a hidden tab is no longer found within the bound: the read period is at its floor, and the screen lags by the flush interval',
    ).toBeLessThanOrEqual(ACCOUNT_PROMPT_FOUND_HIDDEN_MS)
  })
})

describe('a read with no screen to read keeps what the last read found (L5r)', () => {
  it('output queued just before the tab is shown: the note stays up while xterm parses it', async () => {
    await mount(false)
    send(PROMPT)
    advance(FOUND_HIDDEN_BEFORE_MS)
    expect(note()).not.toBeNull()
    // Claude Code draws its prompt again (a resize, say) and the tab is
    // shown before the batch is due: showing it writes the batch, and the
    // read on showing finds xterm still parsing it (no screen).
    send(PROMPT)
    advance(100)
    H.sessionState.activeSessionId = 's-1'
    render(true)
    expect(writes().at(-1)).toBe(PROMPT)
    expect(note(), 'the note kept through the read with no screen').not.toBeNull()
    // Once xterm has parsed it, the reads see the prompt again.
    advance(ACCOUNT_PROMPT_POLL_MS)
    expect(note()).not.toBeNull()
  })
})

// 2.1.3-beta.43: a hidden tab whose output has stopped is not read again until it prints. What the last read found stands.
describe('a hidden tab that prints nothing is not read again', () => {
  const EXIT_SHOWN = () => document.body.querySelector('[data-testid="claude-account-prompt-end"]')

  it('stops reading a silent hidden tab, and finds the prompt it prints within 3 s', async () => {
    await mount(false)
    advance(5_000)
    H.reads = 0
    advance(60_000)
    expect(H.reads, 'reads of a silent hidden tab').toBe(0)
    send(PROMPT)
    advance(FOUND_HIDDEN_BEFORE_MS)
    expect(note(), 'the prompt found on the hidden tab').not.toBeNull()
    // Quiet again: no more reads, and the note stands.
    advance(5_000)
    H.reads = 0
    advance(60_000)
    expect(H.reads).toBe(0)
    expect(note()).not.toBeNull()
  })

  it('still knows Claude Code ended at the question it found before the silence', async () => {
    await mount(false)
    send(PROMPT)
    advance(FOUND_HIDDEN_BEFORE_MS)
    expect(note()).not.toBeNull()
    // A minute of nothing, to just after a look.
    advance(61_000)
    // Claude Code's last frame blanks the screen (on the tab's screen before the next look), and its run ends.
    send(CLEAR)
    advance(ACCOUNT_PROMPT_POLL_HIDDEN_MS)
    expect(note(), 'the blank screen was read').toBeNull()
    H.sessionState.sessions = [{ ...claudeSession, ptyExited: true }]
    render(false)
    expect(EXIT_SHOWN(), 'the end note').not.toBeNull()
  })

  it('starts with nothing found when the tab\'s session starts again, though nothing more has printed', async () => {
    await mount(false)
    send(PROMPT)
    advance(FOUND_HIDDEN_BEFORE_MS)
    expect(note()).not.toBeNull()
    advance(61_000)
    // The new run's screen is blank, and it has printed nothing yet.
    act(() => { H.MockTerminal.last.inner.reset() })
    H.sessionState.sessions = [{ ...claudeSession, createdAt: 2 }]
    render(false)
    expect(note(), 'the new run was read').toBeNull()
    // Claude Code of the new run ends: it was not at the question.
    advance(ACCOUNT_PROMPT_POLL_HIDDEN_MS)
    H.sessionState.sessions = [{ ...claudeSession, createdAt: 2, ptyExited: true }]
    render(false)
    expect(EXIT_SHOWN(), 'no end note of the question').toBeNull()
  })

  it('adds no listener of its own to the tab\'s output', async () => {
    await mount(false)
    expect(dataListeners.size).toBe(listenersBeforeHost)
  })

  it('reads a tab the activity store does not watch every time', async () => {
    await mount(false)
    teardownActiveListeners()
    advance(5_000)
    H.reads = 0
    advance(60_000)
    expect(H.reads).toBe(60_000 / ACCOUNT_PROMPT_POLL_HIDDEN_MS)
  })

  it('reads the tab in front every time, printing or not', async () => {
    await mount(true)
    H.reads = 0
    advance(10_000)
    expect(H.reads).toBe(10_000 / ACCOUNT_PROMPT_POLL_MS)
  })
})
