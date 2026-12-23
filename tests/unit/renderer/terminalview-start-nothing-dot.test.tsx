// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 1): a start that main refused is never
 * green in the header. TerminalView says how each start ended into the tab's
 * link store (stores/tabLinkStore.ts `nothing`): a start main answered with
 * `started: false` (a provider that is off, a copy of a config already
 * running, a partner terminal with no session), a route note main sent for a
 * reason that started nothing (a machine not checked, no helper build, a
 * password the helper cannot use), and the flow state main pushes with
 * `nothing: true` for every start through the helper it refused (a KEPT
 * tab's included, which has no route note), are a refusal, which the header
 * draws as a ring. A note about a tab that DID start (attached to its session
 * under tmux) and a start that began are no refusal; the next start clears it.
 *
 * A start that fails at its hold, whatever the kind, reaches the window as a
 * note and an exit (the spawn has already answered as started); 2.1.3-beta.42
 * (lane REACH41, PR 3) main says how it ended in the flow state it pushes,
 * so the dot is never green for it: a machine that was not reached (it did not
 * answer) is `nothing` with `unreached`, red; one that answered and refused at
 * the hold (a helper file that fails its hash check, a launcher that refused, a
 * refused sign-in, an account folder that cannot be used, a holder that did
 * not start) is `nothing` alone, a ring. A tab that waited for its machine
 * and attached says `clear`. Tested below, last.
 *
 * The harness is terminalview-extra-args-left-out.test.tsx's: a mock
 * terminal, the stores and the spawn tracker mocked, main's IPC a stub whose
 * spawn answers as main does. Only the tab link store is the real one.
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
  return { MockTerminal, calls, updates, sessionState, spawned, tokens, counter }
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
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  useRestartSession: () => ({ restart: () => {} }),
  restartSessionNow: () => true,
  restartPartnerNow: () => true,
}))
vi.mock('../../../src/renderer/session-persistence', () => ({
  persistLastUsedAccount: () => {},
  persistSessionState: () => Promise.resolve(),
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
// Lane L19 recheck MINOR 2: a start's note is the tab's toast (the store's
// notify), never a bar above the terminal; each one given is recorded.
const hintNotes = vi.hoisted(() => ({ list: [] as Array<{ id: string; text: string; origin?: string; queue?: boolean; untilSeen?: boolean }> }))
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = {
    show: () => {},
    notify: (id: string, n: Record<string, unknown>) => { hintNotes.list.push({ id, ...n } as never) },
    resolve: () => {},
    // What a tab's Conversation not found toast reads to know it is up (it keeps nothing here, so nothing listens for a prompt).
    notices: {} as Record<string, unknown>,
    held: {} as Record<string, unknown>,
    queued: {} as Record<string, unknown>,
  }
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

/** What main answers the next start with. */
let ANSWER: unknown = { started: true }
/** A note main sends while an SSH tab's start is under way (#531's usual path). */
let usualPathCb: ((note: string) => void) | undefined
/** Main's flow-state pushes for a tab (the helper's start, its NOTHING_STARTED_FLOW among them), by the id the view listened for. */
const flowCbs = new Map<string, (msg: Record<string, unknown>) => void>()
const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => Promise.resolve(ANSWER))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    spawn,
    onData: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
    onReplayAtHolderSize: vi.fn(() => () => {}),
    onHeldTerminalLost: vi.fn(() => () => {}),
    onUsualPathNote: vi.fn((_id: string, cb: (note: string) => void) => { usualPathCb = cb; return () => {} }),
  },
  logsdb: { getResumeTarget: vi.fn(async () => null) },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: {
    onSessionInfo: vi.fn(() => () => {}),
    onFlowState: vi.fn((id: string, cb: (msg: Record<string, unknown>) => void) => { flowCbs.set(id, cb); return () => { flowCbs.delete(id) } }),
  },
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
const { dotOf, noteStartIssued, useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { routeNoteOf } = await import('../../../src/shared/remote-machines')

let container: HTMLDivElement
let root: Root
let mounts = 0

/** A Claude Code tab's view mounted and its start settled. */
const mounted = async (props: Record<string, unknown> = {}, beforeAnswer?: () => void) => {
  mounts++
  act(() => { root.render(React.createElement(TerminalView as any, { key: `s-1-${mounts}`, sessionId: 's-1', cwd: 'C:/proj', isActive: true, provider: 'claude', shellOnly: false, ...props })) })
  await act(async () => {
    frame() // initTerminal
    await microtasks()
    beforeAnswer?.()
    frame() // fitAndSpawn
    await microtasks()
  })
}

beforeEach(() => {
  rafQueue = []
  installRaf()
  spawn.mockClear()
  ANSWER = { started: true }
  usualPathCb = undefined
  flowCbs.clear()
  hintNotes.list.length = 0
  useTabLinkStore.setState({ links: {}, nothing: {} })
  H.calls.length = 0
  H.updates.length = 0
  H.spawned.clear()
  H.tokens.clear()
  H.MockTerminal.last = null
  H.sessionState.activeSessionId = 's-1'
  H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude' }]
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const SSH = { host: 'build-box', port: 22, username: 'u', remotePath: '/home/u/proj' }
const sshSession = () => { H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: '/home/u/proj', color: '#89b4fa', sessionType: 'ssh', provider: 'claude' }] }
const nothing = () => useTabLinkStore.getState().nothing['s-1']
const REFUSED = { started: false, refused: { code: 'provider-off', providerId: 'claude', message: 'Claude Code is off' } }

describe('a start that started nothing is marked for the header\'s dot', () => {
  it('main answered started: false: a refusal, on this computer and on a machine', async () => {
    ANSWER = REFUSED
    await mounted()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(nothing()).toBe('refused')
    useTabLinkStore.setState({ links: {}, nothing: {} })
    sshSession()
    await mounted({ cwd: undefined, ssh: SSH })
    expect(nothing()).toBe('refused')
  })

  it('a start that started is no refusal', async () => {
    ANSWER = { started: true }
    await mounted()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(nothing()).toBeUndefined()
  })

  it('a spawn that threw is one too: nothing came of it', async () => {
    spawn.mockRejectedValueOnce(new Error('spawn failed'))
    await mounted()
    expect(nothing()).toBe('refused')
  })

  it('main\'s route note for a reason that started nothing is a refusal, the one a tab that started (under tmux) is not', async () => {
    sshSession()
    ANSWER = { started: true }
    // Main says it while the start is under way, so after the spawn was issued (which clears the last start's reading).
    await mounted({ cwd: undefined, ssh: SSH })
    expect(nothing()).toBeUndefined()
    act(() => { usualPathCb?.(routeNoteOf('notChecked', 'its last Check did not pass')) })
    expect(nothing()).toBe('refused')
    useTabLinkStore.setState({ links: {}, nothing: {} })
    for (const note of [routeNoteOf('configUnderTmux', 'it is under tmux'), routeNoteOf('restoredUnmarked', 'it is under tmux'), 'This start took the usual SSH path.', 'notAKey: something']) {
      await mounted({ cwd: undefined, ssh: SSH })
      act(() => { usualPathCb?.(note) })
      expect(nothing(), note).toBeUndefined()
    }
  })

  it('a note about a partner terminal is not its tab\'s', async () => {
    sshSession()
    await mounted({ sessionId: 's-1-partner', cwd: undefined, ssh: SSH })
    act(() => { usualPathCb?.(routeNoteOf('notChecked', 'x')) })
    expect(nothing()).toBeUndefined()
    expect(useTabLinkStore.getState().nothing['s-1-partner']).toBeUndefined()
  })

  it('the next start clears it', async () => {
    ANSWER = REFUSED
    await mounted()
    expect(nothing()).toBe('refused')
    ANSWER = { started: true }
    await mounted()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(nothing()).toBeUndefined()
  })
})

/**
 * What main pushes (SSH_FLOW_STATE) for every start through the helper that
 * started nothing: index.ts startsNothing, notStarted, helperOnlyNotStarted,
 * machinesUnavailableNotStarted and the sign-in tab's own, each with
 * `nothing: true`. A route note (above) is sent for some of them only: never
 * for a KEPT tab's, whose note is its own sentence and whose step is the
 * kept session's, so the flow state is the one word that reaches the window
 * for every one of them.
 */
const NOTHING_FLOW = { state: 'through-helper', nothing: true }
const KEPT_ID = { did: '0123456789abcdef0123456789abcdef' }
const keptSession = () => { H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: '/home/u/proj', color: '#89b4fa', sessionType: 'ssh', provider: 'claude', remoteVia: 'helper' }] }
const dot = () => dotOf(useTabLinkStore.getState().links['s-1'], useTabLinkStore.getState().nothing['s-1'])
/** A kept tab's start leaves its link attaching until the first output lands; a refused one's note IS that output (index.ts noteOutput), so the link has settled by the time its refusal is read. */
const outputLanded = () => act(() => { useTabLinkStore.getState().set('s-1', null) })

describe('a tab whose start main refused says so by its flow state, kept or not', () => {
  it('a KEPT tab refused by its route (a wrong hash, a launcher that refused: no route note for it): a refusal, and its dot is a ring, never green', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    expect(dot()).toBe('ok')
    act(() => { flowCbs.get('s-1')?.(NOTHING_FLOW) })
    expect(nothing()).toBe('refused')
    expect(dot()).toBe('off')
  })

  it('a tab that is not kept (a plain terminal, a helper-only provider, a sign-in tab): the same', async () => {
    sshSession()
    await mounted({ cwd: undefined, ssh: SSH })
    act(() => { flowCbs.get('s-1')?.(NOTHING_FLOW) })
    expect(dot()).toBe('off')
  })

  it('a start that started (its flow state carries the machine that keeps it, or how the helper holds it) is no refusal', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    for (const msg of [{ state: 'through-helper', kept: KEPT_ID }, { state: 'through-helper', anchored: true }, { state: 'through-helper', noReattach: true }, { state: 'claude-running' }]) {
      act(() => { flowCbs.get('s-1')?.(msg) })
      expect(nothing(), JSON.stringify(msg)).toBeUndefined()
      expect(dot()).toBe('ok')
    }
  })

  it('a partner terminal\'s refusal is not its tab\'s', async () => {
    keptSession()
    await mounted({ sessionId: 's-1-partner', cwd: undefined, ssh: SSH })
    act(() => { flowCbs.get('s-1-partner')?.(NOTHING_FLOW) })
    expect(nothing()).toBeUndefined()
    expect(useTabLinkStore.getState().nothing['s-1-partner']).toBeUndefined()
  })

  it('a refusal is a refusal even after the tab\'s own start came back, and the next start clears it', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    act(() => { flowCbs.get('s-1')?.(NOTHING_FLOW) })
    expect(dot()).toBe('off')
    act(() => { noteStartIssued('s-1', 99) })
    expect(dot()).toBe('ok')
  })

  it('a tab that waits for its machine\'s helper update (its flow state says nothing started too) is grey while it waits, never a ring, and green when its start goes on', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    // Main's `updating` word first (utils/helperUpdate.ts: the tab's link is attaching), then the wait's flow state.
    act(() => { useTabLinkStore.getState().set('s-1', 'attaching') })
    act(() => { flowCbs.get('s-1')?.({ ...NOTHING_FLOW, kept: KEPT_ID }) })
    expect(dot()).toBe('wait')
    // The update ended and the tab starts again by itself: a new start clears the reading, and the link settles with it.
    act(() => { noteStartIssued('s-1', 100) })
    act(() => { useTabLinkStore.getState().set('s-1', null) })
    expect(dot()).toBe('ok')
  })
})

describe('a start that failed at its hold, by its flow state (REACH41 PR 3): red where the machine was not reached, a ring where it answered and refused', () => {
  it('not reached: red, not a ring, and the link does not hide it', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    act(() => { flowCbs.get('s-1')?.({ ...NOTHING_FLOW, kept: KEPT_ID, unreached: true }) })
    expect(nothing()).toBe('unreached')
    expect(dot()).toBe('down')
    // The kept mark the same push carries is still taken.
    expect(dot()).not.toBe('ok')
  })

  it('answered and refused: a ring, never red', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    act(() => { flowCbs.get('s-1')?.({ ...NOTHING_FLOW, kept: KEPT_ID }) })
    expect(nothing()).toBe('refused')
    expect(dot()).toBe('off')
  })

  it('a machine reached after it was not (the tab attached): the reading is cleared, and the dot is green', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    act(() => { flowCbs.get('s-1')?.({ ...NOTHING_FLOW, kept: KEPT_ID, unreached: true }) })
    expect(dot()).toBe('down')
    act(() => { flowCbs.get('s-1')?.({ state: 'through-helper', kept: KEPT_ID, clear: true }) })
    expect(nothing()).toBeUndefined()
    expect(dot()).toBe('ok')
  })

  it('a refusal said after not reaching it does not soften it, and a clear of a refusal that is not about reaching leaves it (the next start clears it)', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    outputLanded()
    act(() => { flowCbs.get('s-1')?.({ ...NOTHING_FLOW, unreached: true }) })
    act(() => { flowCbs.get('s-1')?.(NOTHING_FLOW) })
    expect(nothing()).toBe('unreached')
  })

  it('a partner terminal\'s reading is not its tab\'s', async () => {
    keptSession()
    await mounted({ cwd: undefined, ssh: SSH })
    act(() => { flowCbs.get('s-1-partner')?.({ ...NOTHING_FLOW, unreached: true }) })
    expect(useTabLinkStore.getState().nothing['s-1-partner']).toBeUndefined()
  })
})
