// @vitest-environment jsdom
/**
 * WP2 commit 6: a Codex session's launch, through the REAL TerminalView
 * (xterm and IPC mocked, the accounts, launch-confirm and account-gate stores
 * real).
 *
 *  - the session's saved providerAccountId reaches pty:spawn;
 *  - a later launch of a session bound to this computer's own ~/.codex asks
 *    first: declined -> nothing spawns; accepted -> the spawn carries
 *    acknowledgeRealmOnly: true for THAT account (the New session dialog's
 *    tick covers only the launch it started, and is used up by it);
 *  - main's refusals are said in plain words in the terminal;
 *  - the Restart pty:exit race (plan.md "For commit 6 (renderer)"): an exit
 *    that arrives before this view's own pty:spawn has settled belongs to the
 *    run it replaces and does not mark the live session exited; one after it
 *    does; and when this view's spawn starts nothing, a held exit ends it.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  class MockTerminal {
    static last: any = null
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined } }
    lines: string[] = []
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
    // ED2 (erase the viewport), as xterm applies it: what was written goes.
    write(s: unknown) { if (typeof s === 'string' && s.includes('\x1b[2J')) this.lines = [] }
    writeln(s: string) { this.lines.push(s) }
    dispose() {}
  }
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
  const sessionState: any = {
    sessions: [] as any[],
    activeSessionId: 's-1',
    updateSession: (id: string, patch: Record<string, unknown>) => { updates.push({ id, patch }) },
    getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id),
  }
  const spawned = new Set<string>()
  // The spawn tokens ptyTracker hands out (markSpawned) and checks (isCurrentSpawn).
  const tokens = new Map<string, number>()
  const counter = { last: 0 }
  const cleared: string[] = []
  /** The sessions whose start the view says took over a running one (markTakenOver). */
  const takenOver: string[] = []
  /** persistSessionProviderAccount calls: [sessionId, providerAccountId]. */
  const persisted: unknown[][] = []
  /** persistLastUsedAccount calls: [sessionId, profileId, options?]. */
  const lastUsed: unknown[][] = []
  /** Whether the launch asks for the list of conversations. */
  const usePicker = { on: false }
  return { MockTerminal, sessionState, updates, spawned, tokens, counter, cleared, takenOver, persisted, lastUsed, usePicker }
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
  persistLastUsedAccount: (...a: unknown[]) => { H.lastUsed.push(a) },
  persistSessionProviderAccount: (...a: unknown[]) => { H.persisted.push(a); return Promise.resolve() },
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: (id: string) => H.spawned.has(id),
  markSpawned: (id: string) => { H.spawned.add(id); const t = ++H.counter.last; H.tokens.set(id, t); return t },
  markTakenOver: (id: string) => { H.takenOver.push(id) },
  isCurrentSpawn: (id: string, t: number | undefined) => H.spawned.has(id) && t !== undefined && H.tokens.get(id) === t,
  clearSpawned: (id: string) => { H.spawned.delete(id); H.tokens.delete(id); H.cleared.push(id) },
  killSessionPty: () => {},
}))
// A marker, so a test can see whether an SSH tab shows its flow card.
vi.mock('../../../src/renderer/components/SshFlowOverlay', async () => {
  const R = await import('react')
  return { default: () => R.createElement('div', { 'data-testid': 'ssh-flow-overlay' }) }
})
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => H.usePicker.on }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  // The user said they use Codex: its sessions launch (a test turns a provider off).
  const st = { settings: { terminal: {}, codexEnabled: true, codexAnswered: true } }
  return {
    useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st }),
    DEFAULT_TERMINAL_SETTINGS: {},
    gpuRenderingEnabled: () => false,
  }
})
// Lane L19 recheck MINOR 2: a start's note is the tab's toast (the store's
// notify), never a bar above the terminal; each one given is recorded.
const hintNotes = vi.hoisted(() => ({ list: [] as Array<{ id: string; text: string; origin?: string; tone?: string; raw?: boolean; queue?: boolean; untilSeen?: boolean; run?: string; ms?: number | null }> }))
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = {
    show: () => {},
    notify: (id: string, n: Record<string, unknown>) => { hintNotes.list.push({ id, ...n } as never) },
    resolve: () => {},
  }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))

// pty:spawn calls are deferreds the test settles, one per call; pty:exit is a
// callback it fires at whichever view is listening now.
type Settle = { resolve: (v?: unknown) => void; reject: (e: unknown) => void }
const settles: Settle[] = []
const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => new Promise((resolve, reject) => { settles.push({ resolve, reject }) }))
let fireExit: ((code: number) => void) | null = null
/** Main's Plan mode note for a Codex tab on another machine, by the session it was listened for. */
const planNotes = new Map<string, (why: string) => void>()
/** Main's usual-path line for an SSH tab, by the session it was listened for. */
const usualNotes = new Map<string, (note: string) => void>()
/** The session's output, as main sends it to the view listening now. */
let sendData: ((data: string) => void) | null = null
/** Every listener on the session's output now (the view's own, and the link's), for output all of them hear. */
const dataListeners = new Set<(data: string) => void>()
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    spawn,
    onData: vi.fn((_id: string, cb: (data: string) => void) => { sendData = cb; dataListeners.add(cb); return () => { dataListeners.delete(cb); if (sendData === cb) sendData = null } }),
    onExit: vi.fn((_id: string, cb: (code: number) => void) => { fireExit = cb; return () => { if (fireExit === cb) fireExit = null } }),
    onPlanModeNote: vi.fn((id: string, cb: (why: string) => void) => { planNotes.set(id, cb); return () => { if (planNotes.get(id) === cb) planNotes.delete(id) } }),
    onUsualPathNote: vi.fn((id: string, cb: (note: string) => void) => { usualNotes.set(id, cb); return () => { if (usualNotes.get(id) === cb) usualNotes.delete(id) } }),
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
// The terminal font is already loaded (check() true), as it is for every
// terminal after the first, so the view starts on its first frame (#313: only
// a terminal built before its font has loaded waits for it; that wait is
// covered in terminalview-font-wait.test.tsx).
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
const { useLaunchAckStore, grantLaunchAcknowledgement, consumeLaunchAcknowledgement } = await import('../../../src/renderer/stores/launchAckStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { NOT_NOW_LINE } = await import('../../../src/renderer/utils/accountGateAnswers')
const { snapshot, provider, account, work, local } = await import('./accounts-snapshot-harness')
const { forgetSpawnEnd } = await import('../../../src/renderer/utils/spawnEndNotice')
const { noteSwitchOrigin, switchOrigin, forgetSwitchOrigin } = await import('../../../src/renderer/utils/switchOrigin')
const { markFreshConversation, takeFreshConversation } = await import('../../../src/renderer/utils/freshConversation')
const { noteStartCarried, startedFresh } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { resetHostAccountsStore, useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useTabLinkStore, EARLY_OUTPUT_GRACE_MS } = await import('../../../src/renderer/stores/tabLinkStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { _resetRendererProviderRegistryForTest } = await import('../../../src/renderer/providers/core')

let container: HTMLDivElement
let root: Root

function codexSession(over: Record<string, unknown> = {}) {
  return { id: 's-1', label: 'api-server', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'codex', model: '', codexOptions: { permissionsPreset: 'standard' }, ...over }
}

/** Mount the view (a new `key` is a remount: what a Restart does) and run it
 *  up to, not past, the frames that spawn. */
const mount = (session: Record<string, unknown>, key = 'a') => {
  H.sessionState.sessions = [session]
  act(() => {
    root.render(React.createElement(TerminalView as any, {
      key, sessionId: 's-1', cwd: 'C:/proj', isActive: true, provider: session.provider, codexOptions: session.codexOptions,
    }))
  })
}
/** Drain frames and microtasks until the view has done what it will. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
}
/** What a Restart does before the remount: killSessionPty clears the tracker. */
const restartTo = async (session: Record<string, unknown>, key: string) => {
  H.spawned.delete('s-1')
  mount(session, key)
  await settle()
}
const termLines = () => (H.MockTerminal.last?.lines ?? []).join('\n')
/** The start notes given to the tab's toast (P3.6's switch note, lane L19
 *  recheck MINOR 2), in order. */
const startNotes = () => hintNotes.list.filter((n) => n.id === 's-1' && String(n.origin).startsWith('start:'))
/** The newest start note's sentence, or null when none was given. */
const switchNote = () => startNotes().at(-1)?.text ?? null
/** Nothing in the view's own column says a note: no bar above the terminal. */
const noBar = () => {
  expect(container.querySelector('[data-testid="switch-note"]')).toBeNull()
  expect(container.querySelector('[role="status"]')).toBeNull()
}
const exitedMarks = () => H.updates.filter((u) => u.patch.ptyExited === true)
const answer = async (yes: boolean) => {
  const q = useLaunchAckStore.getState().queue
  await act(async () => { useLaunchAckStore.getState().answer(q[0].requestId, yes) })
}
const refused = (why: string) => new Error(`Error invoking remote method 'pty:spawn': Error: Codex session refused: ${why}`)

beforeEach(() => {
  // The view reads each assistant's switch and name from its package, composed as at start (some suites below empty the
  // registry after their cases).
  composeRendererProviders()
  rafQueue = []
  installRaf()
  spawn.mockClear()
  hintNotes.list.length = 0
  settles.length = 0
  fireExit = null
  sendData = null
  dataListeners.clear()
  H.updates.length = 0
  H.spawned.clear()
  H.tokens.clear()
  forgetSpawnEnd('s-1')
  H.cleared.length = 0
  H.takenOver.length = 0
  H.persisted.length = 0
  H.lastUsed.length = 0
  forgetSwitchOrigin('s-1')
  H.MockTerminal.last = null
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useLaunchAckStore.setState({ queue: [] })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe("a Codex session's account reaches pty:spawn", () => {
  it('sends the saved providerAccountId, with no acknowledgement for a managed account', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    const opts = spawn.mock.calls[0][1]
    expect(opts.providerAccountId).toBe('acc-work')
    expect(opts.acknowledgeRealmOnly).toBeUndefined()
    expect(useLaunchAckStore.getState().queue).toHaveLength(0)
  })

  it('an unbound session names no account (the provider default, as before)', async () => {
    mount(codexSession())
    await settle()
    expect(spawn.mock.calls[0][1].providerAccountId).toBeUndefined()
  })

  // 2.1.3-beta.42 (#853): Codex has no launch flag for Plan mode, so main types its /plan at the first ready prompt,
  // here as on another machine, and says when it could not (pty:planModeNote). The window types nothing.
  it("Plan mode: main's word that /plan was not typed shows the note, in the words of its reason; a launch writes nothing into the terminal", async () => {
    planNotes.clear()
    mount(codexSession({ codexOptions: { permissionsPreset: 'plan' } }))
    await settle()
    expect(planNotes.has('s-1')).toBe(true)
    await act(async () => { settles[0].resolve({ started: true, launched: { codexPreset: 'plan' } }) })
    await settle()
    expect(switchNote()).toBeNull()
    // Round 2 (PM1): the note says Plan mode is not on and the session is read-only.
    await act(async () => { planNotes.get('s-1')!('interrupted') })
    await settle()
    const { planModeNote } = await import('../../../src/renderer/lib/codexComposer')
    expect(switchNote()).toBe(planModeNote('interrupted'))
    expect(switchNote()).toMatch(/Plan mode is not on.*read-only/)
    // Lane L19 recheck MINOR 2: the tab's toast says it as a state and a few
    // words, for every why, the sentence on its title.
    const { wordsOfNote, hintText } = await import('../../../src/renderer/lib/tab-toast-words')
    const { PLAN_MODE_WHYS } = await import('../../../src/shared/types')
    for (const why of PLAN_MODE_WHYS) {
      const said = planModeNote(why)
      const w = wordsOfNote(said)
      expect({ text: w.text, hint: hintText(w.hint), title: w.title }, why).toEqual({ text: 'Plan mode not on', hint: 'read-only, type /plan', title: said })
    }
    act(() => { root.render(React.createElement('div')) })
    expect(planNotes.has('s-1')).toBe(false)
  })

  // P3.8 round 3 (PB1): each run records the preset main says it launched
  // with.
  it('records the preset each Codex run launched with, as main reports it', async () => {
    mount(codexSession({ codexOptions: { permissionsPreset: 'plan' } }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, launched: { codexPreset: 'standard' } }) })
    await settle()
    expect(H.updates.filter((u) => 'launchedCodexPreset' in u.patch).map((u) => u.patch.launchedCodexPreset)).toEqual(['standard'])
    await restartTo(codexSession({ codexOptions: { permissionsPreset: 'plan' } }), 'b')
    await act(async () => { settles[1].resolve({ started: true, launched: { codexPreset: 'plan' } }) })
    await settle()
    expect(H.updates.filter((u) => 'launchedCodexPreset' in u.patch).map((u) => u.patch.launchedCodexPreset)).toEqual(['standard', 'plan'])
    // Round 4 (L1): a launch that started nothing has no launched preset.
    await restartTo(codexSession({ codexOptions: { permissionsPreset: 'plan' } }), 'c')
    await act(async () => { settles[2].resolve({ started: false }) })
    await settle()
    expect(H.updates.filter((u) => 'launchedCodexPreset' in u.patch).map((u) => u.patch.launchedCodexPreset)).toEqual(['standard', 'plan', undefined])
  })

  // 2.1.3-beta.42 (#847; ADR-053): each run here records the version main's
  // launch resolved (the start's answer), for the strip's Model, Effort and
  // mode; a start that started nothing records none; a restored start that
  // launched anew records its own, not the one the tab had.
  it('records the version of the CLI each run here was started with, as main answers it; none for a start that started nothing', async () => {
    const versions = () => H.updates.filter((u) => 'launchedCliVersion' in u.patch).map((u) => u.patch.launchedCliVersion)
    mount(codexSession())
    await settle()
    await act(async () => { settles[0].resolve({ started: true, launched: { codexPreset: 'standard', cliVersion: '0.179.0' } }) })
    await settle()
    expect(versions()).toEqual(['0.179.0'])
    await restartTo(codexSession(), 'b')
    await act(async () => { settles[1].resolve({ started: false }) })
    await settle()
    expect(versions()).toEqual(['0.179.0', undefined])
    await restartTo(codexSession({ resumeUuid: '0f8fad5b-d9cb-469f-a165-70867728950e', resumeCwd: 'C:/proj', launchedCliVersion: '0.160.0' }), 'c')
    await act(async () => { settles[2].resolve({ started: true, launched: { codexPreset: 'standard', cliVersion: '0.179.0' } }) })
    await settle()
    expect(versions()).toEqual(['0.179.0', undefined, '0.179.0'])
  })

  // Main leaves the version out of its answer where the launch read none: the
  // tab of a launch here then holds none, not the one an earlier run saved.
  it('holds no version where a launch here read none', async () => {
    mount(codexSession({ launchedCliVersion: '0.160.0' }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, launched: { codexPreset: 'standard' } }) })
    await settle()
    expect(H.updates.filter((u) => 'launchedCliVersion' in u.patch).map((u) => u.patch.launchedCliVersion)).toEqual([undefined])
  })

  // A start main says took over a session the helper kept for this tab
  // (keptAtStart, ADR-048) launched nothing: the tab keeps the version it
  // saved for that run, though a newer one is installed now.
  it('keeps the version the tab saved where main says the session was kept', async () => {
    const versions = () => H.updates.filter((u) => 'launchedCliVersion' in u.patch).map((u) => u.patch.launchedCliVersion)
    mount(codexSession({ launchedCliVersion: '0.160.0' }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, keptAtStart: true }) })
    await settle()
    expect(versions()).toEqual([])
    await restartTo(codexSession(), 'b')
    await act(async () => { settles[1].resolve({ started: true, launched: { codexPreset: 'standard' }, keptAtStart: true }) })
    await settle()
    expect(versions()).toEqual([])
  })

  // #877: the tab's card is to have its status again before the restore cover counts it back, so the view says which starts took over a
  // session that runs on; a start that launched one says nothing.
  it('says a start took over a running session, and says nothing of one it launched', async () => {
    mount(codexSession())
    await settle()
    await act(async () => { settles[0].resolve({ started: true, launched: { codexPreset: 'standard' } }) })
    await settle()
    expect(H.takenOver).toEqual([])
    await restartTo(codexSession(), 'b')
    await act(async () => { settles[1].resolve({ started: true, keptAtStart: true }) })
    await settle()
    expect(H.takenOver).toEqual(['s-1'])
  })

  // #852 (beta.42): a start that took over a kept session launched nothing, so
  // the tab keeps the preset it had for that run.
  it('keeps the launched preset the tab had where main says the session was kept', async () => {
    const launched = () => H.updates.filter((u) => 'launchedCodexPreset' in u.patch).map((u) => u.patch.launchedCodexPreset)
    mount(codexSession({ launchedCodexPreset: 'unrestricted', codexOptions: { permissionsPreset: 'default' } }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, keptAtStart: true }) })
    await settle()
    expect(launched()).toEqual([])
    await restartTo(codexSession(), 'b')
    await act(async () => { settles[1].resolve({ started: true, launched: { codexPreset: 'standard' } }) })
    await settle()
    expect(launched()).toEqual(['standard'])
  })

  it('registers the terminal\'s live screen for the Codex footer reading, and removes it with the view', async () => {
    const { readSessionScreen } = await import('../../../src/renderer/components/terminal/screenRegistry')
    mount(codexSession())
    await settle()
    const screen = readSessionScreen('s-1')
    expect(Array.isArray(screen)).toBe(true)
    expect(screen).toHaveLength(24)
    act(() => { root.unmount() })
    root = createRoot(container)
    expect(readSessionScreen('s-1')).toBeNull()
  })

  it('a Claude session never sends one', async () => {
    mount(codexSession({ provider: 'claude', providerAccountId: 'acc-work', codexOptions: undefined }))
    await settle()
    expect(spawn.mock.calls[0][1].providerAccountId).toBeUndefined()
  })

  it('P3.6: a respawn on another account whose conversation did not come along whole says so once, above the terminal, from main\'s answer, cleaned as the terminal\'s lines are', async () => {
    mount(codexSession({ providerAccountId: 'acc-personal' }))
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    const RLO = String.fromCharCode(0x202e)
    await act(async () => { settles[0].resolve({ started: true, carry: { code: 'too-large', message: `Too large.${RLO}\u001b[2J`, resumed: false } }) })
    await settle()
    expect(switchNote()).toBe('Switched to Personal. Too large.  [2J This is a new conversation.')
    expect(startNotes()).toHaveLength(1)
    // Lane L19 recheck MINOR 2: in the tab's toast, read by its words, its
    // time starting once the tab is looked at; no bar above the terminal.
    expect(startNotes()[0]).toMatchObject({ tone: 'info', raw: true, queue: true, untilSeen: true, origin: 'start:s-1', ms: 7000 })
    expect(startNotes()[0].run).toBeTypeOf('string')
    noBar()
    expect(termLines()).not.toContain('Switched to')
    // Resumed from a copy already there: said as that, never a new conversation.
    await restartTo(codexSession({ providerAccountId: 'acc-personal' }), 'b')
    await act(async () => { settles[1].resolve({ started: true, carry: { code: 'conversation-differs', message: 'x', resumed: true } }) })
    await settle()
    expect(switchNote()).toContain('so the session carries on from that copy.')
    expect(switchNote()).not.toContain('This is a new conversation.')
    // Carried whole, or nothing to carry: nothing is said.
    await restartTo(codexSession({ providerAccountId: 'acc-personal' }), 'c')
    await act(async () => { settles[2].resolve(undefined) })
    await settle()
    expect(startNotes()).toHaveLength(2)
  })

  // P3.6 VM finding V1: on Windows the new PTY's first output is ConPTY's
  // first frame, which clears the screen; the note must outlive it.
  it('P3.6: the note outlives the new session\'s first output clearing the screen: it is the tab\'s toast, outside the terminal', async () => {
    mount(codexSession({ providerAccountId: 'acc-personal' }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, carry: { code: 'in-use', message: 'Another open session is on this conversation, so it was not carried over.', resumed: false } }) })
    await settle()
    const said = 'Switched to Personal. Another open session is on this conversation, so it was not carried over. This is a new conversation.'
    await act(async () => { sendData?.('\x1b[?25l\x1b[2J\x1b[m\x1b[2;1Hthe session\'s first screen') })
    await settle()
    expect(switchNote()).toBe(said)
    expect(termLines()).not.toContain('Switched to')
    noBar()
  })

  // P3.8 round 3 (CM): Codex's footer says how much context is LEFT, and it
  // once read as a full, red meter (the VM capture of 0.155.1's raw bytes).
  // A Codex session's reading is its status line's (the
  // rollout's share, tokens and window, as one), so the footer is no reading
  // at all: never a full meter, and never a second figure beside the first.
  it("takes no reading from Codex's \"100% context left\" footer", async () => {
    mount(codexSession())
    await settle()
    await act(async () => { settles[0].resolve({ started: true }) })
    await settle()
    const readings = () => H.updates.filter((u) => 'contextPercent' in u.patch).map((u) => u.patch.contextPercent)
    await act(async () => { sendData?.('\x1b[2mtab to queue message\x1b[22m\x1b[145X\x1b[2m\x1b[145C100% context left\x1b[22m  \r\n') })
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    expect(readings()).toEqual([])
  })

  // Lane L19 recheck MINOR 2: the P3.6 bar above the
  // terminal is gone, with its look (VM findings V4 and W1: its muted text,
  // and the corner it kept clear of the floating GitHub button). The note is
  // the tab's toast, read as a state and a few words, the sentence on its
  // title (lib/tab-toast-words.ts wordsOfNote; tab-toast-words.test.ts).
  it('P3.6: the note is the tab\'s toast in a few words, with its sentence on the title; nothing is drawn above the terminal', async () => {
    mount(codexSession({ providerAccountId: 'acc-personal' }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, carry: { code: 'too-large', message: 'Too large.', resumed: false } }) })
    await settle()
    const { wordsOfNote, hintText } = await import('../../../src/renderer/lib/tab-toast-words')
    const said = switchNote()!
    const w = wordsOfNote(said)
    expect({ text: w.text, hint: hintText(w.hint), title: w.title }).toEqual({ text: 'Conversation not carried', hint: 'new conversation', title: said })
    noBar()
  })
})

// 2.1.3-beta.25 plan phase 2: a Codex tab on another
// machine runs on that machine's own Codex sign-in, so no account of this
// computer is resolved or confirmed for it, whatever its saved one asks here.
describe('a Codex session on another machine', () => {
  const SSH = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~' }
  const mountCodexSsh = (session: Record<string, unknown>) => {
    H.sessionState.sessions = [session]
    act(() => {
      root.render(React.createElement(TerminalView as any, { key: 'cx-ssh', sessionId: 's-1', cwd: '~', isActive: true, provider: 'codex', codexOptions: session.codexOptions, ssh: SSH }))
    })
  }

  it('starts at once with its Codex options: no account named, nothing asked, even on a session bound to the sign-in already here', async () => {
    // With no package registered, as this case was written: a registered Codex package says its accounts sign in on
    // machines, and the tab then names its saved one (the suite on registry accounts below).
    _resetRendererProviderRegistryForTest()
    mountCodexSsh(codexSession({ sessionType: 'ssh', providerAccountId: 'acc-local' }))
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(0)
    expect(spawn).toHaveBeenCalledTimes(1)
    const opts = spawn.mock.calls[0][1]
    expect(opts.provider).toBe('codex')
    expect(opts.ssh).toMatchObject({ host: 'linux-box.lan' })
    expect(opts.codexOptions).toEqual({ permissionsPreset: 'standard' })
    expect(opts.providerAccountId).toBeUndefined()
    expect(opts.acknowledgeRealmOnly).toBeUndefined()
  })

  // #847: a machine's tab is told its version by its connection; the start's
  // answer names none and changes nothing.
  it('the start there leaves the version the connection told the tab', async () => {
    mountCodexSsh(codexSession({ sessionType: 'ssh', launchedCliVersion: '0.160.0' }))
    await settle()
    await act(async () => { settles[0].resolve({ started: true, launched: { codexPreset: 'standard' } }) })
    await settle()
    expect(H.updates.filter((u) => 'launchedCliVersion' in u.patch)).toEqual([])
  })

  // 2.1.3-beta.25 plan phase 3, fix round 1: main says when it could not type
  // a launch's /plan on another machine, and the note above the terminal says
  // so in the words a launch here uses; listened to from the view's start, and
  // no longer once the view is gone.
  it("main's word that /plan was not typed there shows the Plan mode note; nothing before it, and no listener once the view is gone", async () => {
    planNotes.clear()
    mountCodexSsh(codexSession({ sessionType: 'ssh', codexOptions: { permissionsPreset: 'plan' } }))
    await settle()
    expect(planNotes.has('s-1')).toBe(true)
    await act(async () => { settles[0].resolve({ started: true }) })
    await settle()
    expect(switchNote()).toBeNull()
    await act(async () => { planNotes.get('s-1')!('interrupted') })
    await settle()
    const { planModeNote } = await import('../../../src/renderer/lib/codexComposer')
    expect(switchNote()).toBe(planModeNote('interrupted'))
    act(() => { root.render(React.createElement('div')) })
    expect(planNotes.has('s-1')).toBe(false)
  })

})

// 2.1.3-beta.30 (the tab half): an SSH tab whose start took
// the usual SSH path while the session helper switch is on is told why on
// its own channel (remote-helper/index.ts, before the usual path starts), and
// the note above its terminal says so, outside its buffer. Listened to from
// the view's start, before the frames that spawn; no longer once it is gone.
describe('an SSH tab told it took the usual SSH path', () => {
  const SSH_TAB = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~' }
  const LINE = 'This tab took the usual SSH path, not the session helper, because its machine is not added on the Machines page.'
  const mountView = (props: Record<string, unknown>) => {
    H.sessionState.sessions = [{ id: 's-1', label: 'box', workingDirectory: '~', color: '#89b4fa', sessionType: props.ssh ? 'ssh' : 'local', model: '' }]
    act(() => {
      root.render(React.createElement(TerminalView as any, { key: 'usual-path', sessionId: 's-1', cwd: '~', isActive: true, ...props }))
    })
  }

  it("listens from the view's start, before its spawn; main's line shows above the terminal; no listener once the view is gone", async () => {
    usualNotes.clear()
    mountView({ ssh: SSH_TAB })
    // The view's first frame builds its terminal and listens; the frames that spawn come after it.
    await act(async () => { flushRaf() })
    expect(usualNotes.has('s-1')).toBe(true)
    expect(spawn).not.toHaveBeenCalled()
    expect(switchNote()).toBeNull()
    await act(async () => { usualNotes.get('s-1')!(LINE) })
    expect(switchNote()).toBe(LINE)
    expect(startNotes()).toHaveLength(1)
    noBar()
    act(() => { root.render(React.createElement('div')) })
    expect(usualNotes.has('s-1')).toBe(false)
  })

  it('a Terminal only SSH tab shows it too, as the app shows every note it writes: no control or direction character', async () => {
    usualNotes.clear()
    mountView({ ssh: SSH_TAB, shellOnly: true })
    await settle()
    await act(async () => { usualNotes.get('s-1')!(`${LINE}\u202e\x07`) })
    expect(switchNote()).not.toContain('\u202e')
    expect(switchNote()).not.toContain('\x07')
    expect(switchNote()?.startsWith(LINE)).toBe(true)
  })

  it('a tab on this computer shows no such line: its listener takes one word only (a conversation not found), never an SSH route note', async () => {
    usualNotes.clear()
    mountView({ cwd: 'C:/proj' })
    await settle()
    await act(async () => { usualNotes.get('s-1')?.(LINE) })
    expect(switchNote()).toBeNull()
    noBar()
  })
})

// 2.1.3-beta.25 plan phase 4, follow-up round: a Codex tab
// on another machine whose saved account this computer starts no session on
// now (inactive, archived or blocked) starts nothing, saying so as a launch
// here does, when it cannot attach to a session the helper keeps for it. A
// tab the helper keeps until it is ended (SSH Persistent, the default) may
// attach, which starts no CLI, so it goes to main, which attaches when a
// session is kept for it and otherwise refuses the account itself.
describe('a Codex tab on another machine, saved on an account this computer starts no session on now', () => {
  const SSH_PERSISTENT = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~' }
  const SSH_PLAIN = { ...SSH_PERSISTENT, detachable: false }
  const NOT_STARTED = 'Not started: This account needs attention. Open Accounts.'
  const mountMachineTab = (sshConfig: Record<string, unknown>, over: Record<string, unknown>) => {
    H.sessionState.sessions = [codexSession({ sessionType: 'ssh', sshConfig, ...over })]
    act(() => {
      root.render(React.createElement(TerminalView as any, { key: 'cx-machine', sessionId: 's-1', cwd: '~', isActive: true, provider: 'codex', codexOptions: { permissionsPreset: 'standard' }, ssh: sshConfig }))
    })
  }
  // Codex's accounts sign in on a machine as registry accounts: its package says so.
  beforeEach(() => { composeRendererProviders() })
  afterEach(() => { _resetRendererProviderRegistryForTest() })

  it.each([
    ['inactive', 'acc-parked'],
    ['archived', 'acc-gone'],
    ['blocked', 'acc-old'],
  ])('a plain SSH tab whose account is %s starts nothing and says the account needs attention', async (_why, id) => {
    mountMachineTab(SSH_PLAIN, { providerAccountId: id })
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(termLines()).toContain(NOT_STARTED)
  })

  it('a plain SSH tab on an account that may start goes on, naming it for main', async () => {
    mountMachineTab(SSH_PLAIN, { providerAccountId: 'acc-work' })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-work' })
    expect(termLines()).not.toContain('Not started')
  })

  it.each([
    ['inactive', 'acc-parked'],
    ['archived', 'acc-gone'],
    ['blocked', 'acc-old'],
  ])('an SSH Persistent tab whose account is %s goes to main, which attaches to the session kept for it or refuses', async (_why, id) => {
    mountMachineTab(SSH_PERSISTENT, { providerAccountId: id })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ provider: 'codex', providerAccountId: id })
    expect(termLines()).not.toContain('Not started')
  })

  it('so does one restored or re-attached with the session the helper keeps marked on it, and one whose Connection is set to SSH Persistent', async () => {
    mountMachineTab({ ...SSH_PERSISTENT, detachable: true }, { providerAccountId: 'acc-parked', remoteVia: 'helper', remoteDid: 'd'.repeat(32) })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-parked', remoteVia: 'helper' })
    expect(termLines()).not.toContain('Not started')
  })
})

describe("a later launch on this computer's own sign-in asks first", () => {
  // P3.6 VM finding V3: a Claude switch never asks at launch, so it has no
  // such Cancel; a Codex switch declined there goes back to where it was.
  it('a Switch account onto it, declined: the tab goes back to the account it was switched from, and says so; accepted or asked nothing, the origin is spent', async () => {
    noteSwitchOrigin('s-1', 'acc-work', 'acc-local')
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(1)
    await answer(false)
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(H.persisted).toEqual([['s-1', 'acc-work']])
    expect(termLines()).toMatch(/Not started: the launch was not confirmed, so the session is back on Work\. Restart the session to start it there\./)
    expect(switchOrigin('s-1')).toBeNull()
    // A declined launch that was no switch changes no account.
    await restartTo(codexSession({ providerAccountId: 'acc-local' }), 'b')
    await answer(false)
    await settle()
    expect(H.persisted).toHaveLength(1)
    // Accepted: the switch stands, and the origin is spent.
    noteSwitchOrigin('s-1', 'acc-work', 'acc-local')
    await restartTo(codexSession({ providerAccountId: 'acc-local' }), 'c')
    await answer(true)
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(switchOrigin('s-1')).toBeNull()
    expect(H.persisted).toHaveLength(1)
    // Onto an account that asks nothing: spent at once.
    noteSwitchOrigin('s-1', 'acc-local', 'acc-work')
    await restartTo(codexSession({ providerAccountId: 'acc-work' }), 'd')
    expect(switchOrigin('s-1')).toBeNull()
  })

  // Review F1: an origin is honoured only by the launch its switch was to.
  it('an origin left by a switch to another account: a declined launch here moves nothing, says the plain words, and spends it', async () => {
    noteSwitchOrigin('s-1', 'acc-work', 'acc-personal')
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    await answer(false)
    await settle()
    expect(H.persisted).toEqual([])
    expect(termLines()).toContain('Not started: the launch was not confirmed. Restart the session to be asked again.')
    expect(termLines()).not.toContain('back on')
    expect(switchOrigin('s-1')).toBeNull()
  })

  // Review F2: only an account that can still launch is gone back to.
  it('declined, and the account it came from can no longer be used (inactive, blocked, archived, gone): the default account instead, in words that say so', async () => {
    for (const [from, key] of [['acc-parked', 'p'], ['acc-old', 'o'], ['acc-gone', 'g'], ['acc-nope', 'n'], ['acc-claude-main', 'c']] as const) {
      H.persisted.length = 0
      noteSwitchOrigin('s-1', from, 'acc-local')
      await restartTo(codexSession({ providerAccountId: 'acc-local' }), key)
      await answer(false)
      await settle()
      expect(H.persisted, from).toEqual([['s-1', undefined]])
      expect(termLines(), from).toContain('Not started: the launch was not confirmed. The account the session was on can no longer be used, so it is on the default account, Work, now. Restart the session to start it there.')
    }
    // It came from the provider default: that is where it goes back.
    H.persisted.length = 0
    noteSwitchOrigin('s-1', undefined, 'acc-local')
    await restartTo(codexSession({ providerAccountId: 'acc-local' }), 'd')
    await answer(false)
    await settle()
    expect(H.persisted).toEqual([['s-1', undefined]])
    expect(termLines()).toContain('so the session is back on Work.')
  })

  it('declined: nothing spawns, and the terminal says why', async () => {
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    const q = useLaunchAckStore.getState().queue
    expect(q).toHaveLength(1)
    expect(q[0]).toMatchObject({ sessionId: 's-1', external: true, email: 'alex@example.com', unknown: false })
    await answer(false)
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(termLines()).toContain('Not started: the launch was not confirmed.')
    expect(exitedMarks()).toHaveLength(1)
    // Walk fix W3: a declined launch started nothing, so the tab is never
    // started and does not count as running.
    expect(H.updates.some((u) => u.patch.neverStarted === true)).toBe(true)
  })

  // 2.1.3-beta.33 (lane V1): a Restart pressed reads Restarting (the tab's
  // link, stores/tabLinkStore.ts) until the new start's first output; one
  // that started nothing (here, its launch declined) gives the screen back
  // at once, so the tab is never left Restarting with its screen held back.
  it('declined after a Restart: the tab no longer reads Restarting, its screen is not held back', async () => {
    act(() => { useTabLinkStore.getState().set('s-1', 'restarting') })
    try {
      mount(codexSession({ providerAccountId: 'acc-local' }))
      await settle()
      // Still asking: the Restart stands.
      expect(useTabLinkStore.getState().links['s-1']).toBe('restarting')
      await answer(false)
      await settle()
      expect(spawn).not.toHaveBeenCalled()
      expect(useTabLinkStore.getState().links['s-1']).toBeUndefined()
    } finally {
      act(() => { useTabLinkStore.getState().set('s-1', null) })
    }
  })

  it("accepted: the spawn carries THIS launch's acknowledgement for that account", async () => {
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    await answer(true)
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true })
  })

  it("the New session dialog's tick covers its own launch without asking, and is used up", async () => {
    grantLaunchAcknowledgement('s-1', 'acc-local')
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(0)
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true })
    expect(consumeLaunchAcknowledgement('s-1', 'acc-local')).toBe(false)
  })

  it('a tick given for another account does not count', async () => {
    grantLaunchAcknowledgement('s-1', 'acc-work')
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(useLaunchAckStore.getState().queue).toHaveLength(1)
  })

  // 2.1.3-beta.37 (ADR-041 decision 8): an unbound session whose default
  // needs confirming names that default only to carry the acknowledgement,
  // and its spawn says the account is the default's, so main's record of the
  // config's last account leaves it out (the config goes on following the
  // default). The acknowledgement is still this launch's only.
  it('an unbound session on a default that needs confirming: its spawn names the default for the acknowledgement and marks it as the default; the next launch asks again', async () => {
    useProviderAccountsStore.setState({ snapshot: snapshot({ accounts: [{ ...work, isProviderDefault: false }, { ...local, isProviderDefault: true }] }), loaded: true })
    grantLaunchAcknowledgement('s-1', 'acc-local')
    mount(codexSession())
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(0)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true, accountFromDefault: true })
    // A Restart: the tick covered the launch it was given for, and no more.
    await restartTo(codexSession(), 'b')
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(useLaunchAckStore.getState().queue).toHaveLength(1)
    await answer(true)
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(spawn.mock.calls[1][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true, accountFromDefault: true })
  })

  it('a session bound to that same account names it as its own: its spawn is not marked', async () => {
    useProviderAccountsStore.setState({ snapshot: snapshot({ accounts: [{ ...work, isProviderDefault: false }, { ...local, isProviderDefault: true }] }), loaded: true })
    grantLaunchAcknowledgement('s-1', 'acc-local')
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true })
    expect(spawn.mock.calls[0][1]).not.toHaveProperty('accountFromDefault')
  })

  it('with no account list (the snapshot fetch failed), a bound session still asks, and a yes names that account', async () => {
    useProviderAccountsStore.setState({ snapshot: null, loaded: true })
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(useLaunchAckStore.getState().queue[0]).toMatchObject({ sessionId: 's-1', unknown: true })
    await answer(true)
    await settle()
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-work', acknowledgeRealmOnly: true })
  })

  it('the account list arriving while that question is up: an account that needs nothing starts without asking', async () => {
    useProviderAccountsStore.setState({ snapshot: null, loaded: true })
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    expect(useLaunchAckStore.getState().queue[0]).toMatchObject({ unknown: true })
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true }) })
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(0)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].providerAccountId).toBe('acc-work')
    expect(spawn.mock.calls[0][1].acknowledgeRealmOnly).toBeUndefined()
    expect(exitedMarks()).toHaveLength(0)
  })

  it('the account list arriving while that question is up: an account that needs confirming is asked about in its own words', async () => {
    useProviderAccountsStore.setState({ snapshot: null, loaded: true })
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    const stale = useLaunchAckStore.getState().queue[0]
    expect(stale).toMatchObject({ unknown: true })
    await act(async () => { useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true }) })
    await settle()
    const q = useLaunchAckStore.getState().queue
    expect(q).toHaveLength(1)
    expect(q[0].requestId).not.toBe(stale.requestId)
    expect(q[0]).toMatchObject({ unknown: false, external: true, email: 'alex@example.com' })
    expect(spawn).not.toHaveBeenCalled()
    await answer(true)
    await settle()
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true })
  })

  it('a Restart while its confirm is up withdraws that question, and the new view asks afresh', async () => {
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    const first = useLaunchAckStore.getState().queue[0]
    await restartTo(codexSession({ providerAccountId: 'acc-local' }), 'b')
    const q = useLaunchAckStore.getState().queue
    expect(q).toHaveLength(1)
    expect(q[0].requestId).not.toBe(first.requestId)
    // The withdrawn question started nothing.
    expect(spawn).not.toHaveBeenCalled()
    await answer(true)
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})

describe("main's refusals, in plain words at the terminal", () => {
  it('lifecycle', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await act(async () => { settles[0].reject(refused('the account is inactive; activate it or choose another')) })
    expect(termLines()).toContain('Not started: This account needs attention. Open Accounts.')
    expect(termLines()).not.toContain('Process exited')
  })

  it("acknowledgement-required says 'on this computer' only for this computer's own sign-in", async () => {
    grantLaunchAcknowledgement('s-1', 'acc-local')
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    await act(async () => { settles[0].reject(refused('This sign-in is unverified: confirm that this launch may use it.')) })
    expect(termLines()).toContain('the Codex sign-in already on this computer')
  })

  it("acknowledgement-required for a managed unverified account names that account's sign-in", async () => {
    const managedUnverified = account({ id: 'acc-api', providerId: 'codex', identityId: 'id-work', unverified: true, identityAssurance: 'realm-only' })
    useProviderAccountsStore.setState({ snapshot: snapshot({ accounts: [managedUnverified] }), loaded: true })
    grantLaunchAcknowledgement('s-1', 'acc-api')
    mount(codexSession({ providerAccountId: 'acc-api' }))
    await settle()
    await act(async () => { settles[0].reject(refused('This sign-in is unverified: confirm that this launch may use it.')) })
    expect(termLines()).toContain("this account's unverified sign-in")
    expect(termLines()).not.toContain('on this computer')
  })

  it('"too old" only when discovery judged the CLI too old; otherwise "could not check"', async () => {
    const why = 'This Codex CLI version cannot be used for sign-in. Update it, then check it again in setup.'
    useProviderAccountsStore.setState({ snapshot: snapshot({ providers: [provider({ providerId: 'codex', displayName: 'Codex', version: '0.150.2', compatibility: 'too-old' })] }), loaded: true })
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await act(async () => { settles[0].reject(refused(why)) })
    expect(termLines()).toContain('Codex 0.150.2 is too old for this app. Update Codex, then Check again in Settings, Accounts.')
    useProviderAccountsStore.setState({ snapshot: snapshot({ providers: [provider({ providerId: 'codex', displayName: 'Codex', compatibility: 'unknown' })] }), loaded: true })
    await restartTo(codexSession({ providerAccountId: 'acc-work' }), 'b')
    await act(async () => { settles[1].reject(refused(why)) })
    expect(termLines()).toContain('This app could not check Codex. Open Accounts.')
    expect(termLines()).not.toContain('too old')
  })
})

describe('the Restart pty:exit race', () => {
  it('an exit before this view has even called pty:spawn does not mark the session exited', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    // One frame: the view is listening, its spawn is still frames away.
    await act(async () => { flushRaf() })
    expect(fireExit).not.toBeNull()
    expect(spawn).not.toHaveBeenCalled()
    fireExit!(-1)
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    await act(async () => { settles[0].resolve(undefined) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.cleared).toHaveLength(0)
    expect(termLines()).not.toContain('Process exited')
  })

  it('an exit while pty:spawn is in flight does not; one after it resolved does', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    fireExit!(1)
    expect(exitedMarks()).toHaveLength(0)
    await act(async () => { settles[0].resolve(undefined) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.spawned.has('s-1')).toBe(true)
    // The new PTY's own exit.
    act(() => { fireExit!(0) })
    expect(exitedMarks()).toHaveLength(1)
    expect(termLines()).toContain('[Process exited with code 0]')
  })

  // P3.15 round 1 (F3): under node-pty's bundled ConPTY a Codex session that
  // quits by itself can end before its exit code is known (the VM printed
  // "[Process exited with code undefined]"): the line then names no code.
  it('an exit with no known code says the process exited, never "undefined"; a known code is said as before', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await act(async () => { settles[0].resolve(undefined) })
    act(() => { fireExit!(undefined as unknown as number) })
    expect(exitedMarks()).toHaveLength(1)
    expect(termLines()).toContain('[Process exited]')
    expect(termLines()).not.toMatch(/exited with code (undefined|null)/)
  })

  it('a view that remounts onto a running PTY applies exits as they arrive', async () => {
    H.spawned.add('s-1')
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    act(() => { fireExit!(0) })
    expect(exitedMarks()).toHaveLength(1)
  })

  it('when main started nothing for this spawn, the held exit ends the session', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    fireExit!(-1)
    await act(async () => { settles[0].resolve({ started: false }) })
    expect(exitedMarks()).toHaveLength(1)
    expect(termLines()).toContain('[The launch was cancelled before the session started]')
  })

  it('when this spawn was refused, the held exit ends the session', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    fireExit!(1)
    await act(async () => { settles[0].reject(refused('This account is signing in again; try again when that finishes.')) })
    expect(exitedMarks()).toHaveLength(1)
    expect(termLines()).toContain('Not started: This account is signing in again.')
  })
})

describe('a replaced view never settles the live session (Restart during a preparation)', () => {
  it("the replaced view's { started: false } after the new PTY is live marks nothing", async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await restartTo(codexSession({ providerAccountId: 'acc-work' }), 'b')
    expect(spawn).toHaveBeenCalledTimes(2)
    await act(async () => { settles[1].resolve(undefined) })
    await act(async () => { settles[0].resolve({ started: false }) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.cleared).toHaveLength(0)
    expect(H.spawned.has('s-1')).toBe(true)
  })

  it("the replaced view's { started: false } while the new spawn is still in flight marks nothing", async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await restartTo(codexSession({ providerAccountId: 'acc-work' }), 'b')
    await act(async () => { settles[0].resolve({ started: false }) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.cleared).toHaveLength(0)
    await act(async () => { settles[1].resolve(undefined) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.spawned.has('s-1')).toBe(true)
  })

  it('a replaced view that held an exit and then fails marks nothing once the new PTY is live', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    fireExit!(1)
    await restartTo(codexSession({ providerAccountId: 'acc-work' }), 'b')
    await act(async () => { settles[1].resolve(undefined) })
    await act(async () => { settles[0].reject(refused('This account is signing in again; try again when that finishes.')) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.cleared).toHaveLength(0)
  })
})

describe('the branches where this view starts nothing', () => {
  it('an account gate already up for the session: no spawn, and a held exit ends it', async () => {
    void useAccountGateStore.getState().requestChoice('s-1', 'api-server', undefined)
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await act(async () => { flushRaf() })
    fireExit!(1)
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(exitedMarks()).toHaveLength(1)
  })

  it('an account gate already up, and no exit held: nothing is marked', async () => {
    void useAccountGateStore.getState().requestChoice('s-1', 'api-server', undefined)
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(exitedMarks()).toHaveLength(0)
    // Exits apply again: this view is not starting anything.
    act(() => { fireExit!(0) })
    expect(exitedMarks()).toHaveLength(1)
  })

  it('a launch confirm already queued for the session: no second question, no spawn, a held exit ends it', async () => {
    void useLaunchAckStore.getState().request({ sessionId: 's-1', sessionLabel: 'x', accountName: 'y', external: true, unknown: false })
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await act(async () => { flushRaf() })
    fireExit!(1)
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(useLaunchAckStore.getState().queue).toHaveLength(1)
    expect(exitedMarks()).toHaveLength(1)
  })

  it('something else started the PTY between mount and spawn: no spawn, and a held exit ends it', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await act(async () => { flushRaf() })
    fireExit!(1)
    H.spawned.add('s-1')
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(exitedMarks()).toHaveLength(1)
  })
})

describe('a view remounted without a Restart (a partner-terminal restart re-keys the main view)', () => {
  /** A remount that keeps the spawn tracker: the new view adopts the old
   *  view's in-flight spawn instead of starting its own. */
  const remountTo = async (key: string) => {
    mount(codexSession({ providerAccountId: 'acc-work' }), key)
    await settle()
  }

  it("the adopted spawn's refusal is said in the new view, and the session ends", async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await remountTo('b')
    expect(spawn).toHaveBeenCalledTimes(1)
    await act(async () => { settles[0].reject(refused('the account is inactive; activate it or choose another')) })
    expect(termLines()).toContain('Not started: This account needs attention. Open Accounts.')
    expect(exitedMarks()).toHaveLength(1)
    expect(H.spawned.has('s-1')).toBe(false)
  })

  it("the adopted spawn's { started: false } ends the session in the new view", async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await remountTo('b')
    await act(async () => { settles[0].resolve({ started: false }) })
    expect(termLines()).toContain('[The launch was cancelled before the session started]')
    expect(exitedMarks()).toHaveLength(1)
  })

  it('an adopted spawn that started a PTY ends nothing', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await remountTo('b')
    await act(async () => { settles[0].resolve(undefined) })
    expect(exitedMarks()).toHaveLength(0)
    expect(H.spawned.has('s-1')).toBe(true)
    // The adopted PTY's own exit reaches the new view.
    act(() => { fireExit!(0) })
    expect(exitedMarks()).toHaveLength(1)
  })
})

describe('a live session is never left flagged exited', () => {
  it('a spawn that starts a PTY clears a stale ptyExited on the session', async () => {
    mount(codexSession({ providerAccountId: 'acc-work', ptyExited: true }))
    await settle()
    await act(async () => { settles[0].resolve(undefined) })
    expect(H.updates.some((u) => 'ptyExited' in u.patch && u.patch.ptyExited === undefined)).toBe(true)
  })

  it('a spawn that starts nothing leaves the flag alone (nothing to clear)', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await act(async () => { settles[0].resolve(undefined) })
    expect(H.updates.some((u) => 'ptyExited' in u.patch && u.patch.ptyExited === undefined)).toBe(false)
  })

  it('a view remounted while hidden hears the refusal when it is first shown, and does not spawn again', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    // Remounted without a Restart while its pane is hidden: it has not
    // started (no frame yet), so nothing is listening when the refusal lands.
    mount(codexSession({ providerAccountId: 'acc-work' }), 'b')
    await act(async () => { settles[0].reject(refused('the account is inactive; activate it or choose another')) })
    // Shown: it starts, hears the kept refusal, says it and ends the session.
    await settle()
    expect(termLines()).toContain('Not started: This account needs attention. Open Accounts.')
    expect(exitedMarks().length).toBeGreaterThan(0)
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})

describe('WP2 6e: a transient tab (Run in a terminal) runs its command once', () => {
  const CMD = 'npm install -g @openai/codex'
  const tab = (over: Record<string, unknown> = {}) => ({
    id: 's-1', label: 'Install Codex', workingDirectory: '', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: '',
    shellOnly: true, transient: true, terminalOptions: { command: CMD, elevated: false }, ...over,
  })
  const mountShell = (session: Record<string, unknown>) => {
    H.sessionState.sessions = [session]
    act(() => {
      root.render(React.createElement(TerminalView as any, {
        key: 'shell', sessionId: 's-1', cwd: '', isActive: true, shellOnly: true, provider: 'claude', terminalOptions: session.terminalOptions,
      }))
    })
  }
  const optionPatches = () => H.updates.filter((u) => 'terminalOptions' in u.patch)

  it('the first spawn carries the command, and the session record loses it at once', async () => {
    mountShell(tab())
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].terminalOptions).toEqual({ command: CMD, elevated: false })
    expect(optionPatches()).toEqual([{ id: 's-1', patch: { terminalOptions: { elevated: false } } }])
  })

  it('a saved terminal-only config keeps its command (configuration, run on every launch)', async () => {
    mountShell(tab({ transient: undefined, configId: 'cfg-1' }))
    await settle()
    expect(spawn.mock.calls[0][1].terminalOptions).toEqual({ command: CMD, elevated: false })
    expect(optionPatches()).toEqual([])
  })
})

// WP2: main refuses every launch of a provider that is switched off
// (src/main/provider-launch-gate.ts). A restored session and a Restart both
// reach main through this view's ONE pty:spawn (a restore mounts the view
// with the saved exact-conversation target; a Restart remounts it), so a
// refusal is said in the tab, in main's own words plus what to do: no crash,
// no blank terminal, no retry loop, and the session is kept -- with its
// restore target back on the record, so a Restart once the provider is on
// resumes the same conversation. While the renderer already knows the
// provider is off, nothing is asked first (no sign-in confirmation, no
// account picker) and an SSH tab shows no "Connecting..." card.
describe('main refuses a launch because its provider is off', () => {
  const OFF = 'Claude Code is off. Turn it on in Settings, Accounts.'
  const OFF_TAB = 'Not started. Claude Code is off. Turn it on in Settings, Accounts, then Restart this tab.'
  const CODEX_OFF_TAB = 'Not started. Codex is off. Turn it on in Settings, Accounts, then Restart this tab.'
  const claudeOff = { started: false, refused: { code: 'provider-off', providerId: 'claude', message: OFF } }
  const codexOff = { started: false, refused: { code: 'provider-off', providerId: 'codex', message: 'Codex is off. Turn it on in Settings, Accounts.' } }
  const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
  const claudeSession = (over: Record<string, unknown> = {}) => codexSession({ provider: 'claude', codexOptions: undefined, ...over })
  const SSH = { host: 'build-box', port: 22, username: 'dev', remotePath: '~' }
  const mountSsh = (key = 'ssh') => {
    H.sessionState.sessions = [claudeSession({ sessionType: 'ssh' })]
    act(() => {
      root.render(React.createElement(TerminalView as any, { key, sessionId: 's-1', cwd: '~', isActive: true, provider: 'claude', ssh: SSH }))
    })
  }
  const overlay = () => container.querySelector('[data-testid="ssh-flow-overlay"]')
  let removeSession: ReturnType<typeof vi.fn>
  let settingsState: { settings: Record<string, unknown> }
  let profilesState: { profiles: unknown[] }
  beforeEach(async () => {
    removeSession = vi.fn()
    H.sessionState.removeSession = removeSession
    const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
    const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
    settingsState = (useSettingsStore as any).getState()
    profilesState = (useAccountProfilesStore as any).getState()
  })
  afterEach(() => {
    delete settingsState.settings.claudeEnabled
    settingsState.settings.codexEnabled = true
    profilesState.profiles = []
  })

  it('a restored session: pty:spawn carries its restore target; the refusal is said in the tab and the session is kept, target and all', async () => {
    mount(claudeSession({ resumeUuid: UUID, resumeCwd: 'C:/proj' }))
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].resume).toEqual({ uuid: UUID, cwd: 'C:/proj' })
    await act(async () => { settles[0].resolve(claudeOff) })
    await settle()
    expect(termLines()).toContain(OFF_TAB)
    expect(termLines()).not.toContain('Failed to launch')
    expect(exitedMarks()).toHaveLength(1)
    // Consumed for the spawn, then put back when main refused it.
    const targets = H.updates.filter((u) => 'resumeUuid' in u.patch).map((u) => u.patch.resumeUuid)
    expect(targets).toEqual([undefined, UUID])
    expect(H.updates.find((u) => u.patch.resumeUuid === UUID)!.patch.resumeCwd).toBe('C:/proj')
    expect(removeSession).not.toHaveBeenCalled()
    // No retry loop: one refusal, one spawn.
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('a Restart: the new view spawns through the same pty:spawn, and its refusal is said the same way', async () => {
    mount(claudeSession())
    await settle()
    await act(async () => { settles[0].resolve(undefined) })
    await restartTo(claudeSession(), 'b')
    expect(spawn).toHaveBeenCalledTimes(2)
    await act(async () => { settles[1].resolve(claudeOff) })
    await settle()
    expect(termLines()).toContain(OFF_TAB)
    expect(exitedMarks()).toHaveLength(1)
    expect(removeSession).not.toHaveBeenCalled()
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it("the state main could not read reads once, plainly, with what to do", async () => {
    mount(claudeSession())
    await settle()
    await act(async () => { settles[0].resolve({ started: false, refused: { code: 'provider-state-unknown', providerId: 'claude', message: 'This app could not read whether Claude Code is on. Check Settings, Accounts.' } }) })
    await settle()
    expect(termLines()).toContain('Not started. This app could not read whether Claude Code is on. Check Settings, Accounts, then Restart this tab.')
  })

  it('a Codex session refused because Codex is off says so, in the same words', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await act(async () => { settles[0].resolve(codexOff) })
    await settle()
    expect(termLines()).toContain(CODEX_OFF_TAB)
    expect(exitedMarks()).toHaveLength(1)
    expect(removeSession).not.toHaveBeenCalled()
  })

  // P3.13 round 1 (M7): main enforces the one-at-a-time rule from the SAVED config; when the
  // screen's toggle says Multi Spawn is on but the saved config says it is not (a save that did
  // not land), the refusal says "turn on Multi spawn" beside a toggle that is already on.
  describe('a copy main refused because the config is not Multi Spawn (already-running)', () => {
    const REFUSED = (label: string) => ({ started: false, refused: { code: 'already-running', providerId: 'claude', message: `${label} is already running. It isn't a Multi Spawn config, so it runs one at a time. Close the other copy, or turn on Multi spawn for it.` } })
    const cfg = { id: 'cfg-1', label: 'api-server', workingDirectory: 'C:/proj', color: '', sessionType: 'local', provider: 'claude', allowMultiSpawn: true }
    let loadAll: ReturnType<typeof vi.fn>
    const mountConfig = () => {
      H.sessionState.sessions = [claudeSession()]
      act(() => {
        root.render(React.createElement(TerminalView as any, { key: 'a', sessionId: 's-1', configId: 'cfg-1', cwd: 'C:/proj', isActive: true, provider: 'claude' }))
      })
    }
    const saved = (flag: unknown) => { loadAll = vi.fn(async () => ({ data: { configs: [{ ...cfg, allowMultiSpawn: flag }] }, needsMigration: false })); (window as any).electronAPI.config = { loadAll } }
    afterEach(() => { (useConfigStore as any).setState({ configs: [] }); delete (window as any).electronAPI.config })

    it('the tab says why, and a toggle the screen shows on is made the saved one', async () => {
      ;(useConfigStore as any).setState({ configs: [{ ...cfg }] })
      saved(false)
      mountConfig()
      await settle()
      await act(async () => { settles[0].resolve(REFUSED('api-server')) })
      await settle()
      expect(termLines()).toContain("Not started. api-server is already running. It isn't a Multi Spawn config, so it runs one at a time. Close the other copy, or turn on Multi spawn for it, then Restart this tab.")
      expect(loadAll).toHaveBeenCalledTimes(1)
      expect((useConfigStore as any).getState().configs[0].allowMultiSpawn).toBe(false)
      expect(exitedMarks()).toHaveLength(1)
    })

    it('a screen that already says it is not Multi Spawn reads nothing: the refusal is simply true', async () => {
      ;(useConfigStore as any).setState({ configs: [{ ...cfg, allowMultiSpawn: false }] })
      saved(false)
      mountConfig()
      await settle()
      await act(async () => { settles[0].resolve(REFUSED('api-server')) })
      await settle()
      expect(loadAll).not.toHaveBeenCalled()
      expect((useConfigStore as any).getState().configs[0].allowMultiSpawn).toBe(false)
    })

    it('a saved config that agrees with the screen changes nothing', async () => {
      ;(useConfigStore as any).setState({ configs: [{ ...cfg }] })
      saved(true)
      mountConfig()
      await settle()
      await act(async () => { settles[0].resolve(REFUSED('api-server')) })
      await settle()
      expect(loadAll).toHaveBeenCalledTimes(1)
      expect((useConfigStore as any).getState().configs[0].allowMultiSpawn).toBe(true)
    })

    it('a provider refusal is not this: nothing is re-read', async () => {
      ;(useConfigStore as any).setState({ configs: [{ ...cfg }] })
      saved(false)
      mountConfig()
      await settle()
      await act(async () => { settles[0].resolve(claudeOff) })
      await settle()
      expect(loadAll).not.toHaveBeenCalled()
      expect((useConfigStore as any).getState().configs[0].allowMultiSpawn).toBe(true)
    })
  })

  it('a refused launch marks its tab as never started, so it does not count as running; a later start clears it', async () => {
    mount(codexSession({ providerAccountId: 'acc-work' }))
    await settle()
    await act(async () => { settles[0].resolve(codexOff) })
    await settle()
    expect(H.updates.some((u) => u.patch.neverStarted === true)).toBe(true)
    // A Restart once Codex is on starts a PTY: the flag goes.
    await restartTo(codexSession({ providerAccountId: 'acc-work', neverStarted: true }), 'k2')
    await act(async () => { settles[1].resolve(undefined) })
    expect(H.updates.some((u) => 'neverStarted' in u.patch && u.patch.neverStarted === undefined)).toBe(true)
  })

  it('walk fix X3: a partner restart re-keys a Not started main tab; the remounted main view passes the Multi Spawn rule before it spawns (no second live copy)', async () => {
    const cfg = (over: Record<string, unknown> = {}) => ({ id: 'cfg-1', label: 'Web App', workingDirectory: 'C:/proj', color: '', sessionType: 'local', provider: 'claude', ...over })
    // The main tab as the partner restart hands it back: the live record,
    // Not started flag and all, with a new createdAt (so a new key); its own
    // spawn tracking was cleared when its launch started nothing.
    const stale = claudeSession({ configId: 'cfg-1', neverStarted: true, ptyExited: true, createdAt: 2 })
    const other = { ...claudeSession({ configId: 'cfg-1' }), id: 's-2' }
    try {
      // Its config runs elsewhere and is not a Multi Spawn config: nothing
      // spawns, and the tab stays Not started, saying why.
      useConfigStore.setState({ configs: [cfg()] as never })
      mount(stale, 's-1-main-2')
      H.sessionState.sessions = [stale, other]
      await settle()
      expect(spawn).not.toHaveBeenCalled()
      expect(termLines()).toContain("Not started: Web App is already running. It isn't a Multi Spawn config, so it runs one at a time.")
      expect(H.updates.some((u) => 'neverStarted' in u.patch && u.patch.neverStarted === undefined)).toBe(false)
      // A Multi Spawn config: it starts, and counts as running again.
      useConfigStore.setState({ configs: [cfg({ allowMultiSpawn: true })] as never })
      H.spawned.delete('s-1')
      mount(stale, 'b')
      H.sessionState.sessions = [stale, other]
      await settle()
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(H.updates.some((u) => 'neverStarted' in u.patch && u.patch.neverStarted === undefined)).toBe(true)
    } finally {
      useConfigStore.setState({ configs: [] })
    }
  })

  it('a launch main threw on (nothing started) is never started too', async () => {
    mount(claudeSession())
    await settle()
    await act(async () => { settles[0].reject(refused('no account')) })
    await settle()
    expect(H.updates.some((u) => u.patch.neverStarted === true)).toBe(true)
  })

  it('a restored Codex session while Codex is off asks no sign-in question: it goes to main, and the tab says Codex is off', async () => {
    useProviderAccountsStore.setState({ snapshot: snapshot({ providers: [provider({ providerId: 'codex', displayName: 'Codex', enabled: false, preference: 'off' })] }), loaded: true })
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(0)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].acknowledgeRealmOnly).toBeUndefined()
    // Its own account still rides along: should main have Codex on already,
    // the bound session runs on it, never on the default.
    expect(spawn.mock.calls[0][1].providerAccountId).toBe('acc-local')
    await act(async () => { settles[0].resolve(codexOff) })
    await settle()
    expect(termLines()).toContain(CODEX_OFF_TAB)
    expect(termLines()).not.toContain('not confirmed')
  })

  it('an unbound Codex session while Codex is off names no account (the provider default, as before)', async () => {
    useProviderAccountsStore.setState({ snapshot: snapshot({ providers: [provider({ providerId: 'codex', displayName: 'Codex', enabled: false, preference: 'off' })] }), loaded: true })
    mount(codexSession())
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].providerAccountId).toBeUndefined()
    expect(spawn.mock.calls[0][1].acknowledgeRealmOnly).toBeUndefined()
  })

  it('...while with Codex on, the same session asks first (the control)', async () => {
    mount(codexSession({ providerAccountId: 'acc-local' }))
    await settle()
    expect(useLaunchAckStore.getState().queue).toHaveLength(1)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('a Claude session while Claude Code is off opens no account picker, even with several accounts: it goes to main', async () => {
    profilesState.profiles = [{ id: 'p1' }, { id: 'p2' }]
    useProviderAccountsStore.setState({ snapshot: snapshot({ providers: [provider({ providerId: 'claude', displayName: 'Claude Code', enabled: false, preference: 'off' })] }), loaded: true })
    mount(claudeSession())
    await settle()
    expect(useAccountGateStore.getState().queue).toHaveLength(0)
    expect(spawn).toHaveBeenCalledTimes(1)
    await act(async () => { settles[0].resolve(claudeOff) })
    await settle()
    expect(termLines()).toContain(OFF_TAB)
  })

  it('...while with Claude Code on, several accounts open the picker first (the control)', async () => {
    profilesState.profiles = [{ id: 'p1' }, { id: 'p2' }]
    mount(claudeSession())
    await settle()
    expect(useAccountGateStore.getState().queue).toHaveLength(1)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('an SSH tab while Claude Code is off never shows the "Connecting..." card, before main answers or after', async () => {
    settingsState.settings.claudeEnabled = false
    mountSsh()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(overlay()).toBeNull()
    await act(async () => { settles[0].resolve(claudeOff) })
    await settle()
    expect(termLines()).toContain(OFF_TAB)
    expect(overlay()).toBeNull()
    expect(removeSession).not.toHaveBeenCalled()
  })

  it('an SSH tab main refused while the renderer still thought Claude Code was on: the card goes once main answers', async () => {
    mountSsh()
    await settle()
    await act(async () => { settles[0].resolve(claudeOff) })
    await settle()
    expect(termLines()).toContain(OFF_TAB)
    expect(overlay()).toBeNull()
  })

  it('an SSH tab with Claude Code on shows its card as before (the control)', async () => {
    mountSsh()
    await settle()
    expect(overlay()).not.toBeNull()
  })

  it('a nothing-started answer without a refusal still reads as a cancelled launch', async () => {
    mount(claudeSession())
    await settle()
    await act(async () => { settles[0].resolve({ started: false }) })
    expect(termLines()).toContain('[The launch was cancelled before the session started]')
    expect(termLines()).not.toContain('Not started.')
  })
})

// O9: a Claude session with two or more accounts asks which account to start
// on. The picker names the session by its work name (customName) when it has
// one, by the same rule as its log label, so the sessions of one config can be
// told apart when several resume together. And confirming a RESUMED session's
// own account pins that session only: the global "Most recent" account is left
// alone, so after a multi-session resume it is not just the last one answered.
describe('the account picker for a Claude session (O9)', () => {
  let profilesState: { profiles: unknown[] }
  const claudeSession = (over: Record<string, unknown> = {}) => codexSession({ provider: 'claude', codexOptions: undefined, ...over })
  beforeEach(async () => {
    const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
    profilesState = (useAccountProfilesStore as any).getState()
    profilesState.profiles = [
      { id: 'p1', name: 'Work', accountEmail: 'work@example.com', isPrimary: true, active: true },
      { id: 'p2', name: 'Home', accountEmail: 'home@example.com', isPrimary: false, active: true },
    ]
  })
  afterEach(() => { profilesState.profiles = [] })
  const head = () => useAccountGateStore.getState().queue[0]
  const answerGate = async (profileId: string) => {
    await act(async () => { useAccountGateStore.getState().resolveChoice(profileId) })
    await settle()
  }

  it('(i) queues the picker under the session\'s work name when it has one', async () => {
    mount(claudeSession({ label: 'api-server', customName: 'Billing fix' }))
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(head().sessionLabel).toBe('Billing fix')
  })

  it('(i) falls back to the config label when the work name is blank', async () => {
    mount(claudeSession({ label: 'api-server', customName: '   ' }))
    await settle()
    expect(head().sessionLabel).toBe('api-server')
  })

  it('a resumed session confirmed on its own pinned account: pinned, and the global most-recent account is not written', async () => {
    useAccountGateStore.setState({ restored: ['s-1'] })
    mount(claudeSession({ profileId: 'p2' }))
    await settle()
    expect(head().currentProfileId).toBe('p2')
    await answerGate('p2')
    expect(H.lastUsed).toEqual([['s-1', 'p2', { recordMostRecent: false }]])
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('a resumed session with no saved account, confirmed on the primary (the account it ran on): not written either', async () => {
    useAccountGateStore.setState({ restored: ['s-1'] })
    mount(claudeSession())
    await settle()
    await answerGate('p1')
    expect(H.lastUsed).toEqual([['s-1', 'p1', { recordMostRecent: false }]])
  })

  it('a resumed session moved to ANOTHER account: a real choice, recorded as most recent', async () => {
    useAccountGateStore.setState({ restored: ['s-1'] })
    mount(claudeSession({ profileId: 'p2' }))
    await settle()
    await answerGate('p1')
    expect(H.lastUsed).toEqual([['s-1', 'p1', { recordMostRecent: true }]])
  })

  it('a new session (not resumed) is always recorded as most recent, even on the account it carries', async () => {
    mount(claudeSession({ profileId: 'p2' }))
    await settle()
    await answerGate('p2')
    expect(H.lastUsed).toEqual([['s-1', 'p2', { recordMostRecent: true }]])
  })

  // 2.1.3-beta.42 (lane ASKS41, #820): a resumed session answered Not now
  // starts NOTHING. The tab stays, not started, with its conversation (the
  // restore target stays on its record, unspent), its saved account and its
  // place; it reads Not started as a tab whose start was refused does (the one
  // function that sets it, settleOwnStart); a Restart asks again.
  describe('Not now on a resumed session (#820)', () => {
    const resumed = (over: Record<string, unknown> = {}) => claudeSession({ profileId: 'p2', resumeUuid: 'conv-1', resumeCwd: 'C:/proj', ...over })
    const notNow = async () => {
      await act(async () => { useAccountGateStore.getState().notNow() })
      await settle()
    }
    const patchesOf = (key: string) => H.updates.filter((u) => u.id === 's-1' && key in u.patch)
    const startedNothing = () => {
      expect(spawn).not.toHaveBeenCalled()
      expect(H.spawned.has('s-1')).toBe(false)
      expect(H.persisted).toEqual([])
      expect(H.lastUsed).toEqual([])
    }

    it('asks first (the control), then Not now spawns nothing and records no account', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      expect(useAccountGateStore.getState().queue).toHaveLength(1)
      expect(spawn).not.toHaveBeenCalled()
      await notNow()
      startedNothing()
      expect(useAccountGateStore.getState().queue).toHaveLength(0)
    })

    it('the tab is Not started the way a refused start leaves it: neverStarted, ended, the line in the terminal, and the header link cleared', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await notNow()
      expect(patchesOf('neverStarted').some((u) => u.patch.neverStarted === true)).toBe(true)
      expect(exitedMarks().length).toBe(1)
      expect(termLines()).toContain(NOT_NOW_LINE)
      // The tab's own start is not held back for an output that never comes.
      expect(useTabLinkStore.getState().links['s-1'] ?? null).toBeNull()
    })

    it('its conversation, account and place are untouched: no write to the restore target, the account or the folder, and no spawn that could spend the target', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await notNow()
      for (const key of ['resumeUuid', 'resumeCwd', 'profileId', 'workingDirectory', 'customName', 'label', 'configId', 'providerAccountId']) {
        expect(patchesOf(key), key).toEqual([])
      }
      // The only things written are the Not started state.
      for (const u of H.updates) expect(Object.keys(u.patch).sort().every((k) => ['neverStarted', 'ptyExited'].includes(k)), JSON.stringify(u.patch)).toBe(true)
    })

    it('the restored mark stays (a lasting fact of the session), and no predetermined mark is left, so a start asks again', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await notNow()
      expect(useAccountGateStore.getState().wasRestored('s-1')).toBe(true)
      expect(useAccountGateStore.getState().predetermined).toEqual([])
      expect(useAccountGateStore.getState().isNotNow('s-1')).toBe(true)
    })

    it('a Restart asks the account again, and Launch then starts it on the conversation the tab kept', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await notNow()
      startedNothing()
      // What a Restart does: the mark off, no predetermined account, a new view.
      useAccountGateStore.getState().clearNotNow('s-1')
      await restartTo(resumed({ neverStarted: true, ptyExited: true, createdAt: 2 }), 'again')
      expect(useAccountGateStore.getState().queue).toHaveLength(1)
      expect(useAccountGateStore.getState().queue[0].currentProfileId).toBe('p2')
      expect(spawn).not.toHaveBeenCalled()
      await answerGate('p2')
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(spawn.mock.calls[0][1].resume).toEqual({ uuid: 'conv-1', cwd: 'C:/proj' })
    })

    it('Not now twice: the second answer is the same, nothing starts and the target is still on the record', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await notNow()
      useAccountGateStore.getState().clearNotNow('s-1')
      await restartTo(resumed({ neverStarted: true, ptyExited: true, createdAt: 2 }), 'again')
      await notNow()
      startedNothing()
      expect(patchesOf('resumeUuid')).toEqual([])
    })

    it('a view re-keyed after Not now (a partner-terminal restart, not a Restart of the session) starts nothing and asks nothing', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await notNow()
      H.updates.length = 0
      await restartTo(resumed({ neverStarted: true, ptyExited: true, createdAt: 2 }), 'rekeyed')
      expect(useAccountGateStore.getState().queue).toHaveLength(0)
      startedNothing()
      expect(termLines()).toContain(NOT_NOW_LINE)
    })

    it('a view torn down while the dialog was open: the remounted view asks nothing by itself, and Not now then starts nothing', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      expect(useAccountGateStore.getState().queue).toHaveLength(1)
      // The tab's view is mounted again with the dialog still up.
      await restartTo(resumed({ createdAt: 2 }), 'remounted')
      expect(useAccountGateStore.getState().queue).toHaveLength(1)
      expect(spawn).not.toHaveBeenCalled()
      await notNow()
      startedNothing()
      expect(useAccountGateStore.getState().queue).toHaveLength(0)
      expect(patchesOf('neverStarted').some((u) => u.patch.neverStarted === true)).toBe(true)
      expect(termLines()).toContain(NOT_NOW_LINE)
    })

    it('Not now answered while NO view is mounted: the view that mounts next starts nothing and asks nothing', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      act(() => { root.render(null) })
      await settle()
      await notNow()
      expect(useAccountGateStore.getState().isNotNow('s-1')).toBe(true)
      H.MockTerminal.last = null
      mount(resumed({ createdAt: 2 }), 'next')
      await settle()
      expect(useAccountGateStore.getState().queue).toHaveLength(0)
      startedNothing()
      expect(termLines()).toContain(NOT_NOW_LINE)
    })

    it('the account answered is unchanged by all of this: Launch spawns once with the account, and the resume target', async () => {
      useAccountGateStore.setState({ restored: ['s-1'] })
      mount(resumed())
      await settle()
      await answerGate('p2')
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(spawn.mock.calls[0][1].resume).toEqual({ uuid: 'conv-1', cwd: 'C:/proj' })
      expect(useAccountGateStore.getState().isNotNow('s-1')).toBe(false)
    })

    // Review finding 2: nothing in the dialog cancels a resumed session any
    // more, but the one answer that closes a tab must never close or start a
    // session the user chose to restore, whoever sends it. Red on e00b4b826,
    // where a cancelled restored session was started on its saved account.
    it('a RESTORED session whose gate is cancelled, by any caller, starts nothing and is never closed: it ends as Not now does', async () => {
      const removeSession = vi.fn()
      const before = H.sessionState.removeSession
      H.sessionState.removeSession = removeSession
      try {
        useAccountGateStore.setState({ restored: ['s-1'] })
        mount(resumed())
        await settle()
        await act(async () => { useAccountGateStore.getState().cancelChoice() })
        await settle()
        startedNothing()
        expect(removeSession).not.toHaveBeenCalled()
        expect(useAccountGateStore.getState().isNotNow('s-1')).toBe(true)
        expect(patchesOf('neverStarted').some((u) => u.patch.neverStarted === true)).toBe(true)
        expect(termLines()).toContain(NOT_NOW_LINE)
        expect(useAccountGateStore.getState().queue).toHaveLength(0)
      } finally {
        H.sessionState.removeSession = before
      }
    })

    it('a new session answered Cancel is not marked Not now (its tab is closed, as before)', async () => {
      mount(claudeSession({ profileId: 'p2' }))
      await settle()
      await act(async () => { useAccountGateStore.getState().cancelChoice() })
      await settle()
      expect(useAccountGateStore.getState().isNotNow('s-1')).toBe(false)
      expect(spawn).not.toHaveBeenCalled()
    })
  })
})

// A later launch on the account 2.1.1-beta.2 registered for the Codex sign-in
// already on this computer. The confirm asks yes or no and nothing else
// (2.1.3-beta.34: O5's third answer, "launch on another account instead",
// went with the confirm's in-place picker; its Use another account answers
// No and opens the Switch Account dialog). A launch never moves the session
// or its saved config to another account.
describe("a later launch on this computer's own sign-in", () => {
  const cfgBase = { id: 'cfg-1', label: 'api-server', workingDirectory: 'C:/proj', color: '', sessionType: 'local', provider: 'codex' }
  const mountWithConfig = (session: Record<string, unknown>, key = 'a') => {
    H.sessionState.sessions = [session]
    act(() => {
      root.render(React.createElement(TerminalView as any, { key, sessionId: 's-1', configId: 'cfg-1', cwd: 'C:/proj', isActive: true, provider: 'codex', codexOptions: session.codexOptions }))
    })
  }
  const savedConfig = () => (useConfigStore as any).getState().configs[0]
  beforeEach(() => { (window as any).electronAPI.config = { save: vi.fn(async () => true) } })
  afterEach(() => { (useConfigStore as any).setState({ configs: [] }); delete (window as any).electronAPI.config })

  it('asks yes or no, naming the account asked about; No starts nothing and moves neither the session nor its config', async () => {
    ;(useConfigStore as any).setState({ configs: [{ ...cfgBase, providerAccountId: 'acc-local' }] })
    mountWithConfig(codexSession({ providerAccountId: 'acc-local', configId: 'cfg-1' }))
    await settle()
    const q = useLaunchAckStore.getState().queue[0]
    expect(q).toMatchObject({ sessionId: 's-1', external: true, accountId: 'acc-local' })
    // No other answer is offered, nor anything a move would need.
    expect(Object.keys(q)).not.toContain('offerSwitch')
    expect(Object.keys(q)).not.toContain('resumesConversation')
    expect(Object.keys(useLaunchAckStore.getState())).not.toContain('switchAccount')
    await answer(false)
    await settle()
    expect(spawn).not.toHaveBeenCalled()
    expect(H.persisted).toEqual([])
    expect(savedConfig().providerAccountId).toBe('acc-local')
  })

  const RESUME_UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
  it("a restored tab launched as it is (Start) resumes its conversation on this computer's sign-in", async () => {
    mount(codexSession({ providerAccountId: 'acc-local', resumeUuid: RESUME_UUID, resumeCwd: 'C:/proj' }))
    await settle()
    expect(useLaunchAckStore.getState().queue[0]).toMatchObject({ external: true, accountId: 'acc-local' })
    await answer(true)
    await settle()
    expect(spawn.mock.calls[0][1]).toMatchObject({ providerAccountId: 'acc-local', acknowledgeRealmOnly: true, resume: { uuid: RESUME_UUID, cwd: 'C:/proj' } })
  })
})

// Plan 3.3, L5.2: a Switch Account's "Start a new
// conversation" marks its Restart (utils/freshConversation.ts), and this
// view's launch spends the mark. The spawn then carries freshConversation and
// no resume, a restored tab's target included, which goes for good (a
// refusal puts nothing back). Main drops every other target for it
// (tests/unit/main/fresh-conversation.test.ts). Unmarked, nothing changes.
describe('a launch its Restart marked to start a new conversation', () => {
  const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
  const claudeTab = (over: Record<string, unknown> = {}) => ({ id: 's-1', label: 'api-server', workingDirectory: 'C:/proj', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: '', ...over })
  const targets = () => H.updates.filter((u) => 'resumeUuid' in u.patch).map((u) => u.patch.resumeUuid)
  afterEach(() => { takeFreshConversation('s-1'); noteStartCarried('s-1', false) })

  it('sends freshConversation and no resume; the restored target goes, and a refusal does not put it back; the mark is spent', async () => {
    markFreshConversation('s-1')
    mount(claudeTab({ resumeUuid: UUID, resumeCwd: 'C:/proj' }))
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].freshConversation).toBe(true)
    expect(spawn.mock.calls[0][1].resume).toBeUndefined()
    expect(takeFreshConversation('s-1')).toBe(false)
    await act(async () => { settles[0].resolve({ started: false, refused: { code: 'provider-off', providerId: 'claude', message: 'Claude Code is off. Turn it on in Settings, Accounts.' } }) })
    await settle()
    expect(targets()).toEqual([undefined])
  })

  it('a Restart that starts a new conversation on a running tab sends it too; the next Restart, unmarked, does not', async () => {
    mount(claudeTab())
    await settle()
    await act(async () => { settles[0].resolve(undefined) })
    markFreshConversation('s-1')
    await restartTo(claudeTab(), 'b')
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(spawn.mock.calls[1][1].freshConversation).toBe(true)
    expect(spawn.mock.calls[1][1].resume).toBeUndefined()
    await act(async () => { settles[1].resolve(undefined) })
    await restartTo(claudeTab(), 'c')
    expect(spawn).toHaveBeenCalledTimes(3)
    expect('freshConversation' in spawn.mock.calls[2][1]).toBe(false)
  })

  // L5.2: a start through the session helper that asked for a new
  // conversation is noted as one (stores/hostAccountsStore), so the notice for
  // a start main then refuses for its account carries none and keeps the ask
  // (tests/unit/renderer/host-signin-notice.test.tsx).
  it('an SSH start that asks for a new conversation is noted as one; the next start that does not ask clears it', async () => {
    const SSH_BOX = { host: 'build-box', port: 22, username: 'dev', remotePath: '~' }
    const mountSshTab = (key: string) => {
      H.sessionState.sessions = [claudeTab({ sessionType: 'ssh', sshConfig: SSH_BOX })]
      act(() => {
        root.render(React.createElement(TerminalView as any, { key, sessionId: 's-1', cwd: '~', isActive: true, provider: 'claude', ssh: SSH_BOX }))
      })
    }
    markFreshConversation('s-1')
    mountSshTab('fresh-ssh-a')
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].freshConversation).toBe(true)
    expect(startedFresh('s-1')).toBe(true)
    await act(async () => { settles[0].resolve(undefined) })
    H.spawned.delete('s-1')
    mountSshTab('fresh-ssh-b')
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect('freshConversation' in spawn.mock.calls[1][1]).toBe(false)
    expect(startedFresh('s-1')).toBe(false)
  })

  // A config's New conversation each time: main may only attach to a session that runs, so the start carries what any start carries.
  it('\'when-started\' sends the saved conversation along, and a refusal puts it back on the tab', async () => {
    markFreshConversation('s-1', 'when-started')
    mount(claudeTab({ resumeUuid: UUID, resumeCwd: 'C:/proj' }))
    await settle()
    expect(spawn.mock.calls[0][1].freshConversation).toBe('when-started')
    expect(spawn.mock.calls[0][1].resume).toEqual({ uuid: UUID, cwd: 'C:/proj' })
    await act(async () => { settles[0].resolve({ started: false, refused: { code: 'provider-off', providerId: 'claude', message: 'Claude Code is off. Turn it on in Settings, Accounts.' } }) })
    await settle()
    expect(targets()).toEqual([undefined, UUID])
    expect(takeFreshConversation('s-1')).toBe(false)
  })

  it('unmarked, a restored tab resumes its target and sends no freshConversation', async () => {
    mount(claudeTab({ resumeUuid: UUID, resumeCwd: 'C:/proj' }))
    await settle()
    expect(spawn.mock.calls[0][1].resume).toEqual({ uuid: UUID, cwd: 'C:/proj' })
    expect('freshConversation' in spawn.mock.calls[0][1]).toBe(false)
  })
})

// 2.1.3-beta.33 (lane V1 review, MINOR 1): a Restart is pressed over a
// running PTY and pty:data has no spawn token, so the ended run's last bytes
// can reach the new view while the tab already reads Restarting. They must
// not end it: Restarting ends on output that comes after the tab's start
// came back (or, with nothing after, a short grace later).
describe('Restarting ends on the new start\'s own output', () => {
  const fireData = async (data: string) => { await act(async () => { for (const cb of [...dataListeners]) cb(data) }) }
  const linkNow = () => useTabLinkStore.getState().links['s-1']
  const restartingTab = async () => {
    act(() => { useTabLinkStore.getState().set('s-1', 'restarting') })
    mount(codexSession())
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
  }
  afterEach(() => { act(() => { useTabLinkStore.getState().set('s-1', null) }) })

  it('output before the start came back (the ended run\'s last bytes) does not end it; the first output after does', async () => {
    await restartingTab()
    await fireData('the ended run\'s last frame')
    expect(linkNow()).toBe('restarting')
    await act(async () => { settles[0].resolve({ started: true }) })
    await settle()
    expect(linkNow()).toBe('restarting')
    await fireData('the new start\'s first frame')
    expect(linkNow()).toBeUndefined()
  })

  it('output only before the start came back settles it a grace after the start did, so the screen is never held back for good', async () => {
    await restartingTab()
    await fireData('one frame, before the start came back')
    vi.useFakeTimers()
    try {
      await act(async () => { settles[0].resolve({ started: true }) })
      await settle()
      expect(linkNow()).toBe('restarting')
      await act(async () => { vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS - 1) })
      expect(linkNow()).toBe('restarting')
      await act(async () => { vi.advanceTimersByTime(1) })
      expect(linkNow()).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('no output before it: no timer, and a start that came back and said nothing stays Restarting', async () => {
    await restartingTab()
    vi.useFakeTimers()
    try {
      await act(async () => { settles[0].resolve({ started: true }) })
      await settle()
      await act(async () => { vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS * 4) })
      expect(linkNow()).toBe('restarting')
    } finally {
      vi.useRealTimers()
    }
  })

  // Lane V1 review (MINOR 2): the Restart button is inert while Restarting,
  // so a start whose process ended with nothing said must give it back.
  it('the new start\'s process ending before it said anything gives the tab back (Restart is inert while it reads Restarting); an exit that is the replaced run\'s does not', async () => {
    await restartingTab()
    // Before this view's own start came back: the run it replaces ended.
    await act(async () => { fireExit?.(0) })
    expect(linkNow()).toBe('restarting')
    await act(async () => { settles[0].resolve({ started: true }) })
    await settle()
    expect(linkNow()).toBe('restarting')
    await act(async () => { fireExit?.(1) })
    expect(linkNow()).toBeUndefined()
  })

  // Lane V1 recheck (MINOR 1): a view can mount onto a start it did not
  // issue (a partner-terminal restart re-keys the main view while the main
  // PTY lives on). It spawns nothing, so no answer of its own ever comes: it
  // must read the start's answer from the tab's record, or Restarting never
  // ends and the strip's Restart stays inert.
  describe('a view that takes over a start it did not issue', () => {
    const takeOver = async () => {
      act(() => { useTabLinkStore.getState().set('s-1', null); useTabLinkStore.getState().set('s-1', 'restarting') })
      mount(codexSession())
      await settle()
      expect(spawn).toHaveBeenCalledTimes(1)
      // Another view (a re-keyed one) takes the session over; the PTY lives on.
      mount(codexSession(), 'b')
      await settle()
      expect(spawn).toHaveBeenCalledTimes(1)
    }

    it('one that mounts onto a start already running ends Restarting on its first output', async () => {
      H.spawned.add('s-1')
      act(() => { useTabLinkStore.getState().set('s-1', null); useTabLinkStore.getState().set('s-1', 'restarting') })
      mount(codexSession())
      await settle()
      expect(spawn).not.toHaveBeenCalled()
      await fireData('the running CLI\'s frame')
      expect(linkNow()).toBeUndefined()
    })

    it('one that takes over a start still on its way holds output until that start comes back, then ends on the next', async () => {
      await takeOver()
      await fireData('the ended run\'s last frame')
      expect(linkNow()).toBe('restarting')
      // The issuing view is gone: its answer still lands the start.
      await act(async () => { settles[0].resolve({ started: true }) })
      await settle()
      expect(linkNow()).toBe('restarting')
      await fireData('the new start\'s first frame')
      expect(linkNow()).toBeUndefined()
    })

    it('with output only before that start came back, it settles a grace after, as the issuing view would have', async () => {
      await takeOver()
      await fireData('one frame, before the start came back')
      vi.useFakeTimers()
      try {
        await act(async () => { settles[0].resolve({ started: true }) })
        await settle()
        expect(linkNow()).toBe('restarting')
        await act(async () => { vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS - 1) })
        expect(linkNow()).toBe('restarting')
        await act(async () => { vi.advanceTimersByTime(1) })
        expect(linkNow()).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })

    // Lane V1 recheck round 2 (MINOR 1): a start that started nothing has no
    // process to give output, so nothing could ever end Restarting: the answer
    // itself gives the tab back (a frame that follows cannot come).
    it('a start that started nothing, answered to the gone view, gives the tab back at once: no output will come to end Restarting', async () => {
      await takeOver()
      await fireData('one frame, before the start came back')
      await act(async () => { settles[0].resolve({ started: false }) })
      await settle()
      expect(linkNow()).toBeUndefined()
      expect(spawn).toHaveBeenCalledTimes(1)
      // The view that took over said why, as before.
      expect(termLines()).toContain('[The launch was cancelled before the session started]')
    })

    it('a start that threw, answered to the gone view, gives the tab back at once too', async () => {
      await takeOver()
      await act(async () => { settles[0].reject(new Error('spawn exploded')) })
      await settle()
      expect(linkNow()).toBeUndefined()
      expect(spawn).toHaveBeenCalledTimes(1)
    })

    it('with no view left to say it, a start that started nothing still gives the tab back', async () => {
      act(() => { useTabLinkStore.getState().set('s-1', null); useTabLinkStore.getState().set('s-1', 'restarting') })
      mount(codexSession())
      await settle()
      expect(spawn).toHaveBeenCalledTimes(1)
      act(() => { root.unmount() })
      root = createRoot(container)
      await act(async () => { settles[0].resolve({ started: false }) })
      await settle()
      expect(linkNow()).toBeUndefined()
      expect(spawn).toHaveBeenCalledTimes(1)
    })

    // The tab is given back only for the start it is waiting on: a start a
    // Restart replaced answers nothing for the tab (isCurrentSpawn).
    it('the answer of a start a Restart replaced gives nothing back: the new start is still awaited', async () => {
      act(() => { useTabLinkStore.getState().set('s-1', null); useTabLinkStore.getState().set('s-1', 'restarting') })
      mount(codexSession())
      await settle()
      await restartTo(codexSession(), 'b')
      expect(spawn).toHaveBeenCalledTimes(2)
      await act(async () => { settles[0].resolve({ started: false }) })
      await settle()
      expect(linkNow()).toBe('restarting')
      await act(async () => { settles[1].resolve({ started: true }) })
      await settle()
      await fireData('the new start\'s first frame')
      expect(linkNow()).toBeUndefined()
    })

    it('with no view left to say it, a start that threw still gives the tab back', async () => {
      act(() => { useTabLinkStore.getState().set('s-1', null); useTabLinkStore.getState().set('s-1', 'restarting') })
      mount(codexSession())
      await settle()
      act(() => { root.unmount() })
      root = createRoot(container)
      await act(async () => { settles[0].reject(new Error('spawn exploded')) })
      await settle()
      expect(linkNow()).toBeUndefined()
    })
  })

  it('a tab that is only re-attaching ends on its first output, before or after the start came back (a kept session\'s replay may be first)', async () => {
    act(() => { useTabLinkStore.getState().set('s-1', 'attaching') })
    mount(codexSession())
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    await fireData('the kept session\'s replay')
    expect(linkNow()).toBeUndefined()
  })
})

// LOGS40 PR 3: the Logs page's "Start from this" opens a new conversation with words. They are the session's one-shot
// opening text (askPrompt), and the spawn says they are NOT a question to Ask Conductor with startFrom: main keeps the
// text for a session that is not Ask only under that flag. Both are spent at the spawn, so a Restart opens plain.
describe("Start from this: a session's opening text reaches pty:spawn under its flag", () => {
  const claudeStart = (over: Record<string, unknown> = {}) => codexSession({ provider: 'claude', codexOptions: undefined, ...over })
  const spent = () => H.updates.filter((u) => 'askPrompt' in u.patch)

  it('sends the words and the flag, and spends both', async () => {
    mount(claudeStart({ askPrompt: 'Continuing an earlier conversation.', startFrom: true }))
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ askPrompt: 'Continuing an earlier conversation.', startFrom: true, isAsk: false })
    expect(spent()).toHaveLength(1)
    expect(spent()[0].patch).toEqual({ askPrompt: undefined, startFrom: undefined })
  })

  it('an Ask session sends its question and no flag', async () => {
    mount(claudeStart({ askPrompt: 'How do I add a tab?', kind: 'ask' }))
    await settle()
    const opts = spawn.mock.calls[0][1]
    expect(opts.askPrompt).toBe('How do I add a tab?')
    expect(opts.isAsk).toBe(true)
    expect(opts).not.toHaveProperty('startFrom')
  })

  it('the flag without words sends nothing, and a plain launch sends neither', async () => {
    mount(claudeStart({ startFrom: true }))
    await settle()
    expect(spawn.mock.calls[0][1].askPrompt).toBeUndefined()
    expect(spawn.mock.calls[0][1]).not.toHaveProperty('startFrom')
    expect(spent()).toHaveLength(0)
  })

  it('a terminal-only tab carries no opening text, whatever the record holds', async () => {
    H.sessionState.sessions = [claudeStart({ askPrompt: 'words', startFrom: true, shellOnly: true })]
    act(() => { root.render(React.createElement(TerminalView as any, { key: 'a', sessionId: 's-1', cwd: 'C:/proj', isActive: true, provider: 'claude', shellOnly: true })) })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].askPrompt).toBeUndefined()
    expect(spawn.mock.calls[0][1]).not.toHaveProperty('startFrom')
  })
})

// 2.1.3-beta.42 (#852): a tab's record holds whether the app gave it full
// access, written before the start is issued, so it holds whatever becomes of
// that start; on Default every later start then asks that the conversation it
// resumes go on as Standard, here and on another machine.
describe('the full access a Codex tab was given', () => {
  beforeEach(() => { composeRendererProviders(); H.usePicker.on = false })
  afterEach(() => { _resetRendererProviderRegistryForTest(); H.usePicker.on = false })

  /** What the tab's record holds after the writes so far (the store mock records them and applies none). */
  const written = (): Record<string, unknown> => Object.assign({}, ...H.updates.filter((u) => 'fullAccessGiven' in u.patch).map((u) => ({ fullAccessGiven: u.patch.fullAccessGiven })))
  const asked = (n: number) => (spawn.mock.calls[n][1].codexOptions as Record<string, unknown>).resumePermissions
  const away = (over: Record<string, unknown> = {}) => codexSession({ sessionType: 'ssh', remoteVia: 'helper', remoteDid: 'a'.repeat(32), sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' }, ...over })
  const start = async (session: Record<string, unknown>, key: string) => {
    H.sessionState.sessions = [session]
    H.spawned.delete('s-1')
    act(() => { root.render(React.createElement(TerminalView as any, { key, sessionId: 's-1', cwd: 'C:/proj', isActive: true, provider: 'codex', codexOptions: session.codexOptions, ssh: session.sshConfig })) })
    await settle()
  }
  const answer = async (n: number, value: unknown) => {
    await act(async () => { settles[n].resolve(value) })
    await settle()
  }

  for (const [where, tab] of [['here', codexSession], ['on another machine', away]] as const) {
    it(`${where}: written before the start is issued, and Standard at every later start on Default, whatever the starts before came to`, async () => {
      const atIssue: unknown[] = []
      spawn.mockImplementationOnce((_id: string, _opts: Record<string, unknown>) => { atIssue.push(written()); return new Promise((resolve, reject) => { settles.push({ resolve, reject }) }) })
      await start(tab({ codexOptions: { permissionsPreset: 'unrestricted' } }), 'a')
      expect(atIssue).toEqual([{ fullAccessGiven: true }])
      expect(asked(0)).toBeUndefined()
      // It ends before its conversation loads.
      await answer(0, { started: false })
      await start(tab({ codexOptions: { permissionsPreset: 'default' }, ...written() }), 'b')
      expect(asked(1)).toBe('standard')
      await answer(1, { started: true, launched: { codexPreset: 'default' } })
      await start(tab({ codexOptions: { permissionsPreset: 'default' }, ...written() }), 'c')
      expect(asked(2)).toBe('standard')
      expect(written()).toEqual({ fullAccessGiven: true })
    })
  }

  it('a view replaced while the start is under way: the record is written all the same', async () => {
    await start(codexSession({ codexOptions: { permissionsPreset: 'unrestricted' } }), 'a')
    await start(codexSession({ codexOptions: { permissionsPreset: 'default' }, ...written() }), 'b')
    expect(asked(1)).toBe('standard')
    await answer(0, { started: true, launched: { codexPreset: 'unrestricted' } })
    expect(written()).toEqual({ fullAccessGiven: true })
  })

  it('a start from the list on Default asks for Standard, and keeps a no', async () => {
    H.usePicker.on = true
    await start(codexSession({ codexOptions: { permissionsPreset: 'default' }, fullAccessGiven: false }), 'a')
    expect(spawn.mock.calls[0][1].useResumePicker).toBe(true)
    expect(asked(0)).toBe('standard')
    expect(written()).toEqual({ fullAccessGiven: false })
  })

  it('a tab the app gave none asks nothing on Default, and a named choice asks nothing', async () => {
    await start(codexSession({ codexOptions: { permissionsPreset: 'default' }, fullAccessGiven: false }), 'a')
    expect(asked(0)).toBeUndefined()
    await start(codexSession({ codexOptions: { permissionsPreset: 'standard' }, fullAccessGiven: true }), 'b')
    expect(asked(1)).toBeUndefined()
    expect(written()).toEqual({ fullAccessGiven: true })
  })
})

// 2.1.3-beta.44: a new tab on a machine that names no account, where exactly one account may start there, starts on it without
// asking; it is no choice of the person's, so it is never the Most recent account. Made-up names only.
describe('a new Claude tab on a machine where one account may start', () => {
  const DID = 'd'.repeat(32)
  const SSH = { host: 'build-box', port: 22, username: 'dev', remotePath: '~' }
  const facts = { identity: 'jane@work.example', plan: null, tier: null, expiresAt: 1, credentials: true }
  let machines: string[] = []
  const read = (state: string, own: typeof facts | null) => useHostAccountsStore.getState().setAccounts({ machines: [{ did: DID, readAt: 1, ok: true, own, others: [], accounts: [{ profileId: 'w', state: state as never, facts: null, folder: false }] }] })
  const mountOnMachine = (over: Record<string, unknown> = {}) => {
    H.sessionState.sessions = [{ id: 's-1', label: 'api', workingDirectory: '~', color: '#89b4fa', sessionType: 'ssh', provider: 'claude', model: '', sshConfig: SSH, ...over }]
    act(() => {
      root.render(React.createElement(TerminalView as any, { key: 'cl-machine', sessionId: 's-1', cwd: '~', isActive: true, provider: 'claude', ssh: SSH }))
    })
  }
  /** This computer's accounts, as the gate and a machine's start read them. */
  let held: { profiles: unknown[] }
  beforeEach(async () => {
    held = ((await import('../../../src/renderer/stores/accountProfilesStore')).useAccountProfilesStore as any).getState()
    composeRendererProviders()
    resetHostAccountsStore()
    useHostAccountsStore.setState({ machines: [{ did: DID, target: 'dev@build-box:22', label: 'build', kind: 'linux' } as never] })
    held.profiles = [{ id: 'w', name: 'work', active: true }]
    machines = []
    ;(window as any).electronAPI.accounts = { setupToken: { state: async () => ({ making: null, keyStore: 'own', supported: ['w'], accounts: machines.length ? { w: { made: 1, until: Date.now() + 86_400_000, check: 'ok', machines, stands: 'ok' } } : {} }) } }
  })
  afterEach(() => {
    held.profiles = []
    delete (window as any).electronAPI.accounts
    _resetRendererProviderRegistryForTest()
  })

  it.each([
    ['ticked, with the machine\'s own sign-in in use', true, 'not-signed-in', facts],
    ['ticked, with no sign-in there at all', true, 'not-signed-in', null],
    ['signed in there, with no sign-in of the machine\'s own', false, 'signed-in-here', null],
  ])('starts on the account %s, without asking, and leaves the Most recent account alone', async (_why, tick, state, own) => {
    if (tick) machines = [DID]
    read(state, own)
    mountOnMachine()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ profileId: 'w' })
    expect(H.lastUsed).toEqual([['s-1', 'w', { recordMostRecent: false }]])
    expect(useAccountGateStore.getState().queue).toEqual([])
  })

  it('a tab that has started there before keeps the machine\'s own sign-in, with one ticked account there', async () => {
    machines = [DID]
    read('not-signed-in', facts)
    mountOnMachine({ remoteVia: 'helper', remoteDid: DID })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].profileId).toBeUndefined()
    expect(H.lastUsed).toEqual([])
  })

  it('a tab that names another account starts on that one, with only the other ticked there', async () => {
    held.profiles = [{ id: 'a', name: 'personal' }, { id: 'w', name: 'work', active: true }]
    machines = [DID]
    read('not-signed-in', facts)
    mountOnMachine({ profileId: 'a' })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1]).toMatchObject({ profileId: 'a' })
    expect(H.lastUsed).toEqual([])
    expect(useAccountGateStore.getState().queue).toEqual([])
  })

  it.each([
    ['signed in there beside the machine\'s own sign-in', {}],
    ['on a tab that was restored', { restored: true }],
  ])('starts on the machine\'s own sign-in, as before, for an account %s', async (_why, how) => {
    if ((how as { restored?: boolean }).restored) { machines = [DID]; useAccountGateStore.setState({ restored: ['s-1'] }) }
    read('signed-in-here', facts)
    mountOnMachine()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0][1].profileId).toBeUndefined()
    expect(H.lastUsed).toEqual([])
  })
})
