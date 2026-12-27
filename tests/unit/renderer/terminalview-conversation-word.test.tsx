// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (PARI42 PR 4, D4): a tab on a machine that was meant to carry on and has no conversation to carry on
 * with says Conversation not found, with Pick one, as a tab on this computer does.
 *
 * Main sends the one word on the tab's start-note channel (main/start-notes.ts, shared/resume-not-found.ts). TerminalView
 * took it for a tab on this computer only; a tab on a machine read every note as a route note or as free text. Now the
 * word is read first, whichever kind of tab it is, and is never a route's refusal (the header's dot is untouched); any
 * other text on a local tab is still no note.
 *
 * The harness is terminalview-start-nothing-dot.test.tsx's, whose mocks these are.
 *
 * Mutants this must catch: the word read only for a local tab; the word taken for a route note (a refusal in the dot, or
 * free text on a toast); the no-list word offering Pick one; a note that is not exactly one of the two words taken for it.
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
  markTakenOver: () => {},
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
const hintNotes = vi.hoisted(() => ({ list: [] as Array<{ id: string; text: string; origin?: string; queue?: boolean; untilSeen?: boolean }>, resolved: [] as Array<[string, string]> }))
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = {
    show: () => {},
    notify: (id: string, n: Record<string, unknown>) => { hintNotes.list.push({ id, ...n } as never) },
    resolve: (id: string, origin: string) => { hintNotes.resolved.push([id, origin]) },
    // What a tab's Conversation not found toast reads to know it is up (it keeps nothing here, so nothing listens for a prompt).
    notices: {} as Record<string, unknown>,
    held: {} as Record<string, unknown>,
    queued: {} as Record<string, unknown>,
  }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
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
  hintNotes.resolved.length = 0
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

const { RESUME_NOT_FOUND_NOTE, RESUME_NOT_FOUND_NO_LIST_NOTE } = await import('../../../src/shared/resume-not-found')
const words = () => hintNotes.list.filter((n) => n.text === 'Conversation not found')

describe('Conversation not found on a tab on a machine', () => {
  it('the word that offers Pick one: the tab\'s toast, with the action, on the start note\'s own giver, and no refusal in the dot', async () => {
    sshSession()
    await mounted({ cwd: undefined, ssh: SSH })
    act(() => { usualPathCb?.(RESUME_NOT_FOUND_NOTE) })
    expect(words()).toHaveLength(1)
    expect(words()[0]).toMatchObject({ id: 's-1', origin: 'start:s-1', queue: true, untilSeen: true, action: { label: 'Pick one' } })
    expect(nothing()).toBeUndefined()
    // Not a line of free text beside it.
    expect(hintNotes.list.filter((n) => n.text !== 'Conversation not found')).toEqual([])
  })

  it('the word with no list: the state alone, no action', async () => {
    sshSession()
    await mounted({ cwd: undefined, ssh: SSH })
    act(() => { usualPathCb?.(RESUME_NOT_FOUND_NO_LIST_NOTE) })
    expect(words()).toHaveLength(1)
    expect((words()[0] as { action?: unknown }).action).toBeUndefined()
  })

  it('a tab on this computer is told the same, and a text that is not exactly one of the two words is no word on either', async () => {
    await mounted()
    act(() => { usualPathCb?.(RESUME_NOT_FOUND_NOTE) })
    expect(words()).toHaveLength(1)
    hintNotes.list.length = 0
    for (const odd of ['conversation-not-found ', 'Conversation not found', 'conversation-not-found-x', 'conversation-not-found\n']) {
      act(() => { usualPathCb?.(odd) })
    }
    expect(words()).toEqual([])
    sshSession()
    await mounted({ cwd: undefined, ssh: SSH })
    hintNotes.list.length = 0
    act(() => { usualPathCb?.('conversation-not-found ') })
    // On a machine any other text is the start note it always was (its own words), never the Conversation not found toast.
    expect(words()).toEqual([])
  })
})

describe('what a tab on a machine says of its conversation\'s copy (2.1.3-beta.44)', () => {
  it('is no longer copied here once the tab goes the usual SSH way; a helper that has not answered changes nothing', async () => {
    H.sessionState.sessions = [{ id: 's-1', label: 'agent', workingDirectory: '~', color: '#89b4fa', sessionType: 'ssh', provider: 'claude', remoteConversations: true }]
    await mounted({ ssh: { host: 'h.example', port: 22, username: 'pat', remotePath: '~' } })
    const said = () => H.updates.filter(([, patch]) => 'remoteConversations' in patch).map(([, patch]) => patch.remoteConversations)
    act(() => { flowCbs.get('s-1')!({ state: 'through-helper', nothing: true }) })
    expect(said()).toEqual([])
    act(() => { flowCbs.get('s-1')!({ state: 'connected' }) })
    expect(said()).toEqual([undefined])
  })
})

// 2.1.3-beta.45: main's one word while a start waits for the check of its assistant's program.
describe('a start that waits for the check of its program', () => {
  // The name is the app's own (the one every Waiting for toast gives), so it needs no read of the accounts first.
  it('says Waiting for it in the tab\'s toast, held until the start answers', async () => {
    let answer = (_v: unknown): void => {}
    spawn.mockImplementationOnce(() => new Promise((r) => { answer = r }))
    await mounted()
    act(() => { usualPathCb?.('cli-check-waiting') })
    expect(hintNotes.list.map((n) => [n.id, n.text, n.origin, (n as { ms?: unknown }).ms])).toEqual([['s-1', 'Waiting for Claude Code', 'cli-check', 90_000]])
    hintNotes.resolved.length = 0
    await act(async () => { answer({ started: true }); await microtasks() })
    expect(hintNotes.resolved).toContainEqual(['s-1', 'cli-check'])
  })

  it('a start that answers takes its toast down by the store\'s own resolve, which keeps to what the check put up', async () => {
    await mounted()
    expect(hintNotes.resolved).toContainEqual(['s-1', 'cli-check'])
  })

  it('says nothing where the tab runs no assistant it can name', async () => {
    const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
    useProviderAccountsStore.setState({ snapshot: { providers: [{ providerId: 'claude', displayName: 'Claude Code' }], accounts: [] } as never })
    try {
      H.sessionState.sessions = [{ id: 's-1', label: 'shell', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', shellOnly: true }]
      await mounted()
      act(() => { usualPathCb?.('cli-check-waiting') })
      expect(hintNotes.list).toEqual([])
    } finally {
      useProviderAccountsStore.setState({ snapshot: null })
    }
  })
})
