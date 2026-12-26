// @vitest-environment jsdom
/**
 * Public issue 908: a session that was started again and runs is never taken for ended by the end of the run the Restart replaced.
 *
 * The real view, the real restart, the real session store and spawn tracker. Main is a stand-in that says an exit when the case says
 * so, naming the start it ends as the view named it at its spawn. The real one can say the replaced run's end after the new start's
 * answer: the answer to pty:spawn and the pty:exit event travel on two separate pipes, so neither is promised to arrive first.
 * The tab is rendered as App renders it: its view keyed by sessionViewKey, so a restart mounts a new one.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import { partnerPtyIdOf } from '../../../src/shared/multi-spawn-rule'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
  /** Everything written to any terminal. */
  const written: string[] = []
  class MockTerminal {
    options: any
    cols = 80
    rows = 24
    element: HTMLElement | null = null
    buffer = { active: { type: 'normal', viewportY: 0, baseY: 0, length: 0, cursorY: 0, getLine: (_y: number) => undefined } }
    focus = () => {}
    scrollToBottom = () => {}
    constructor(opts?: any) { this.options = { ...(opts ?? {}) } }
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
    write(data: unknown) { written.push(String(data)) }
    writeln(data: unknown) { written.push(String(data)) }
    dispose() {}
  }
  return { MockTerminal, written }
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
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false, markSessionForResumePicker: () => {} }))

// What main says of an exit, by who listens.
const exitListeners = new Set<{ id: string; cb: (code: number, startMark?: string) => void }>()
const dataListeners = new Set<{ id: string; cb: (data: string) => void }>()
function subscribe<T>(set: Set<T>, item: T): () => void { set.add(item); return () => { set.delete(item) } }

const spawn = vi.fn(async (_id: string, _opts: Record<string, unknown>): Promise<unknown> => ({ started: true }))
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window.electronAPI ?? {}),
  session: { save: vi.fn(async () => true), clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  logsdb: { getResumeTarget: async () => null },
  pty: {
    write: vi.fn(),
    kill: vi.fn(),
    resize: vi.fn(),
    spawn,
    onData: (id: string, cb: (data: string) => void) => subscribe(dataListeners, { id, cb }),
    onExit: (id: string, cb: (code: number, startMark?: string) => void) => subscribe(exitListeners, { id, cb }),
    onPlanModeNote: vi.fn(() => () => {}),
    onUsualPathNote: vi.fn(() => () => {}),
    tabsRestored: vi.fn(),
    tabsComingBack: vi.fn(),
  },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: vi.fn(() => () => {}) },
  machines: { remote: { onHelperUpdate: vi.fn(() => () => {}) } },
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
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useTerminalSizeWaitStore, useStartNowStore } = await import('../../../src/renderer/components/terminal/coveredPane')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { sessionViewKey } = await import('../../../src/renderer/utils/tabViewKeys')
const { clearSpawned, markSpawned, currentSpawnToken } = await import('../../../src/renderer/ptyTracker')
const { startMarkOf } = await import('../../../src/renderer/utils/spawnExitHold')
const { snapshot } = await import('./accounts-snapshot-harness')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()

const OWN = { host: 'far.example', port: 22, username: 'dev', remotePath: '~/work', hasPassword: false }
const HERE = {
  id: 's-1', configId: 'cfg-1', label: 'api-server', workingDirectory: '~/work', color: '#89B4FA', identityColorKey: IDENTITY_COLOR_KEYS[0],
  sessionType: 'local', provider: DEFAULT_PROVIDER_ID, status: 'idle', createdAt: 1, model: '',
}
const FAR = { ...HERE, sessionType: 'ssh', sshConfig: OWN, remoteVia: 'helper', remoteDid: 'd'.repeat(32) }
const PARTNER = partnerPtyIdOf('s-1', 'session')
const TAB_KINDS: Array<[string, typeof HERE]> = [['on this computer', HERE], ['on another machine', FAR as unknown as typeof HERE]]

let container: HTMLDivElement
let root: Root
/** Bumped to mount the tab's view again with no Restart. */
let mounts = 0
/** Which view the case renders. */
let partnerShown = false

const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
}

function Tab() {
  const s = useSessionStore((st) => st.sessions.find((x) => x.id === 's-1'))
  if (!s) return null
  if (partnerShown) {
    return React.createElement(TerminalView as any, { key: `${PARTNER}-${s.createdAt}-${mounts}`, sessionId: PARTNER, configId: s.configId, cwd: s.workingDirectory, shellOnly: true, isActive: true })
  }
  return React.createElement(TerminalView as any, { key: `${sessionViewKey(s)}#${mounts}`, sessionId: s.id, configId: s.configId, ssh: s.sshConfig, isActive: true, provider: s.provider })
}
const render = (): void => { act(() => { root.render(React.createElement(Tab, { key: 'tab' })) }) }

/** The tab's first start, answered. */
async function running(record: typeof HERE = HERE): Promise<void> {
  useSessionStore.setState({ sessions: [{ ...record } as never], activeSessionId: 's-1', isRestoring: false })
  render()
  await settle()
  expect(spawn).toHaveBeenCalledTimes(1)
}

const restart = (): void => { act(() => { restartSessionNow(useSessionStore.getState().getSession('s-1')!) }) }
/** What the view named its n-th start (0 the first). */
const markOf = (n: number): string | undefined => spawn.mock.calls[n][1].startMark as string | undefined
/** Main says the run of the start so named ended. */
const mainSaysExit = (id: string, code: number, startMark: string | undefined): void => {
  act(() => { for (const l of [...exitListeners]) if (l.id === id) l.cb(code, startMark) })
}
/** Main writes a line of its own into the tab's terminal. */
const mainWrites = (id: string, data: string): void => { act(() => { for (const l of [...dataListeners]) if (l.id === id) l.cb(data) }) }
const session = () => useSessionStore.getState().getSession('s-1')!
const said = (part: string): number => H.written.filter((w) => w.includes(part)).length

/** A start whose answer the case gives when it says. */
function heldStart(): { answer: (v: unknown) => void; fail: (e: unknown) => void } {
  const held = {} as { answer: (v: unknown) => void; fail: (e: unknown) => void }
  spawn.mockImplementationOnce(() => new Promise((resolve, reject) => { held.answer = resolve; held.fail = reject }))
  return held
}

const REFUSED = { started: false, refused: { code: 'provider-off', providerId: DEFAULT_PROVIDER_ID, message: 'The assistant is off.' } }

beforeEach(() => {
  rafQueue = []
  installRaf()
  spawn.mockReset()
  spawn.mockImplementation(async () => ({ started: true }))
  H.written.length = 0
  exitListeners.clear()
  dataListeners.clear()
  mounts = 0
  partnerShown = false
  clearSpawned('s-1')
  clearSpawned(PARTNER)
  useStartNowStore.setState({ ids: {} })
  useTerminalSizeWaitStore.setState({ waiting: {} })
  useTabLinkStore.setState({ links: {}, nothing: {} })
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: false })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(async () => undefined) })
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useCommandBarStore.setState({ reconcile: vi.fn() })
  useConfigStore.setState({
    configs: [{ id: 'cfg-1', label: 'api-server', workingDirectory: '~/work', color: '#89B4FA', sessionType: 'local', provider: DEFAULT_PROVIDER_ID } as never],
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('the end of the run a Restart replaced, told late, does not end the new run', () => {
  it.each(TAB_KINDS)('a tab %s: after the new start has answered', async (_where, record) => {
    await running(record)
    restart()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    mainSaysExit('s-1', 1, markOf(0))
    expect(session().ptyExited, 'a running session reads as ended').toBeFalsy()
    expect(said('Process exited')).toBe(0)
  })

  it.each(TAB_KINDS)('a tab %s: at a view mounted again after the new start began', async (_where, record) => {
    await running(record)
    restart()
    await settle()
    mounts++
    render()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    mainSaysExit('s-1', 1, markOf(0))
    expect(session().ptyExited, 'a running session reads as ended').toBeFalsy()
    expect(said('Process exited')).toBe(0)
  })

  it('a view still waiting to start, whose tab another view has started meanwhile, drops the held one', async () => {
    await running()
    restart()
    // One frame: the new view listens for exits, and has not started yet.
    act(() => { flushRaf() })
    expect(exitListeners.size).toBe(1)
    expect(spawn).toHaveBeenCalledTimes(1)
    mainSaysExit('s-1', 1, markOf(0))
    markSpawned('s-1')
    await settle()
    expect(spawn, 'this view starts nothing').toHaveBeenCalledTimes(1)
    expect(session().ptyExited, 'a running session reads as ended').toBeFalsy()
    expect(said('Process exited')).toBe(0)
  })

  // The same view, where the run another view started has ended and main tells the replaced run's end after it: the
  // held end of the session's current start is not replaced by the earlier one's.
  it('a view still waiting to start, whose tab another view has started, keeps that run\'s end over the replaced one\'s', async () => {
    await running()
    restart()
    act(() => { flushRaf() })
    markSpawned('s-1')
    mainSaysExit('s-1', 7, startMarkOf(currentSpawnToken('s-1')!))
    mainSaysExit('s-1', 1, markOf(0))
    await settle()
    expect(spawn, 'this view starts nothing').toHaveBeenCalledTimes(1)
    expect(session().ptyExited, 'an ended session reads as running').toBe(true)
    expect(said('[Process exited with code 7]')).toBe(1)
    expect(said('Process exited')).toBe(1)
  })

  // The same view again, where the tracker is cleared before it looks, so it starts the tab itself: what it held before
  // its own pty:spawn is another start's, never its own.
  it('a view that held another start\'s end and then starts the tab itself does not end its running start', async () => {
    await running()
    restart()
    act(() => { flushRaf() })
    markSpawned('s-1')
    mainSaysExit('s-1', 7, startMarkOf(currentSpawnToken('s-1')!))
    clearSpawned('s-1')
    await settle()
    expect(spawn, 'this view starts its own').toHaveBeenCalledTimes(2)
    expect(session().ptyExited, 'a running session reads as ended').toBeFalsy()
    expect(said('Process exited')).toBe(0)
  })

  it('that view keeps the end of its own start when it is told before the answer', async () => {
    await running()
    const start = heldStart()
    restart()
    act(() => { flushRaf() })
    markSpawned('s-1')
    mainSaysExit('s-1', 7, startMarkOf(currentSpawnToken('s-1')!))
    clearSpawned('s-1')
    await settle()
    expect(spawn, 'this view starts its own').toHaveBeenCalledTimes(2)
    mainSaysExit('s-1', 5, markOf(1))
    await act(async () => { start.answer({ started: true }) })
    await settle()
    expect(session().ptyExited, 'an ended session reads as running').toBe(true)
    expect(said('[Process exited with code 5]')).toBe(1)
    expect(said('Process exited')).toBe(1)
  })

  it('a partner terminal', async () => {
    partnerShown = true
    await running()
    restart()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(spawn.mock.calls[1][0]).toBe(PARTNER)
    mainSaysExit(PARTNER, 1, markOf(0))
    expect(said('Process exited'), 'a running terminal is told it exited').toBe(0)
  })
})

describe('what still ends a tab', () => {
  it.each(TAB_KINDS)('a tab %s: a run that ends by itself, at once', async (_where, record) => {
    await running(record)
    mainSaysExit('s-1', 1, markOf(0))
    expect(session().ptyExited).toBe(true)
    expect(said('[Process exited with code 1]')).toBe(1)
  })

  it('the new run of a Restart, when it ends itself', async () => {
    await running()
    restart()
    await settle()
    mainSaysExit('s-1', 0, markOf(1))
    expect(session().ptyExited).toBe(true)
    expect(said('[Process exited with code 0]')).toBe(1)
  })

  it('an exit that names no start', async () => {
    await running()
    mainSaysExit('s-1', 1, undefined)
    expect(session().ptyExited).toBe(true)
  })

  it('a Restart whose new start is refused: once, with its own words, the old end told first', async () => {
    await running()
    const start = heldStart()
    restart()
    await settle()
    mainSaysExit('s-1', 1, markOf(0))
    await act(async () => { start.answer(REFUSED) })
    await settle()
    expect(session().ptyExited).toBe(true)
    expect(said('Not started.')).toBe(1)
    expect(said('Process exited')).toBe(0)
  })

  it.each([['the replaced run\'s', 0], ['the refused start\'s own', 1]])('a Restart whose new start is refused: once, with its own words, %s end told last', async (_which, start) => {
    await running()
    spawn.mockImplementationOnce(async () => REFUSED)
    restart()
    await settle()
    mainSaysExit('s-1', 1, markOf(start))
    expect(session().ptyExited).toBe(true)
    expect(said('Not started.')).toBe(1)
    expect(said('Process exited'), 'the tab is ended a second time').toBe(0)
  })

  // Main answers the start as started and refuses it after a wait: it writes why, and the one exit that follows, the
  // replaced process's, names the refused start.
  it('a Restart whose new start is refused after it was answered: once, its reason on screen', async () => {
    await running()
    restart()
    await settle()
    mainWrites('s-1', 'The assistant is off.')
    mainSaysExit('s-1', 3, markOf(1))
    await settle()
    expect(session().ptyExited, 'a refused start reads as running').toBe(true)
    expect(said('The assistant is off.')).toBe(1)
    expect(said('[Process exited with code 3]')).toBe(1)
  })

  it('a Restart whose new start fails, the old end told first', async () => {
    await running()
    const start = heldStart()
    restart()
    await settle()
    mainSaysExit('s-1', 1, markOf(0))
    await act(async () => { start.fail(new Error('no such program')) })
    await settle()
    expect(session().ptyExited).toBe(true)
  })

  it('a Restart whose new start fails, the old end told last', async () => {
    await running()
    spawn.mockImplementationOnce(async () => { throw new Error('no such program') })
    restart()
    await settle()
    mainSaysExit('s-1', 1, markOf(0))
    expect(session().ptyExited).toBe(true)
  })

  it('the new run of a Restart that ends before the answer to its start arrives', async () => {
    await running()
    const start = heldStart()
    restart()
    await settle()
    mainSaysExit('s-1', 1, markOf(1))
    mainSaysExit('s-1', 0, markOf(0))
    await act(async () => { start.answer({ started: true }) })
    await settle()
    expect(session().ptyExited, 'an ended session reads as running').toBe(true)
    expect(said('[Process exited with code 1]')).toBe(1)
  })

  it('a start that answered and then failed, told by its own exit', async () => {
    await running()
    restart()
    await settle()
    mainSaysExit('s-1', -1, markOf(1))
    expect(session().ptyExited).toBe(true)
    expect(said('[Process exited with code -1]')).toBe(1)
  })
})
