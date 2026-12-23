// @vitest-environment jsdom
/**
 * #877: a tab the app starts again, through the real view.
 *
 * The restore, the session store, the view's own start, the helper update's words and the restore run are all real here. App.tsx is not mounted:
 * the tab is rendered as App renders it (the view keyed by sessionViewKey, so a restart mounts a new one), and a tab that is not shown has no
 * size unless App would lay it out behind the shown one (tabStartsNow).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { SavedSession, SessionState } from '../../../src/shared/types'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const H = vi.hoisted(() => {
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
    write() {}
    writeln() {}
    dispose() {}
  }
  return { MockTerminal }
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
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))
vi.mock('../../../src/renderer/utils/inputDiagnostics', () => ({ installInputDiagnostics: () => () => {}, describeBytes: () => '' }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))

// What main says and prints, by who listens. The app listens for a machine's helper update once, so these are never emptied between cases.
const flowListeners = new Set<{ id: string; cb: (msg: Record<string, unknown>) => void }>()
const dataListeners = new Set<{ id: string; cb: (data: string) => void }>()
const updateListeners = new Set<(n: Record<string, unknown>) => void>()
const flowSays = (id: string, msg: Record<string, unknown>): void => { for (const l of [...flowListeners]) if (l.id === id) l.cb(msg) }
const prints = (id: string): void => { for (const l of [...dataListeners]) if (l.id === id) l.cb('x') }
const helperSays = (n: Record<string, unknown>): void => { for (const cb of [...updateListeners]) cb(n) }
function subscribe<T>(set: Set<T>, item: T): () => void { set.add(item); return () => { set.delete(item) } }

const spawn = vi.fn(async (_id: string, _opts: Record<string, unknown>) => ({}))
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
    onExit: vi.fn(() => () => {}),
    onPlanModeNote: vi.fn(() => () => {}),
    onUsualPathNote: vi.fn(() => () => {}),
    tabsRestored: vi.fn(),
    tabsComingBack: vi.fn(),
  },
  inputDebug: { enabled: vi.fn(async () => false), log: vi.fn() },
  clipboard: { readText: vi.fn(async () => '') },
  ssh: { onSessionInfo: vi.fn(() => () => {}), onFlowState: (id: string, cb: (msg: Record<string, unknown>) => void) => subscribe(flowListeners, { id, cb }) },
  machines: { remote: { onHelperUpdate: (cb: (n: Record<string, unknown>) => void) => subscribe(updateListeners, cb) } },
}

/** Whether the tab is the one on screen. */
let shown = true
Element.prototype.getBoundingClientRect = function () {
  const sized = shown || tabStartsNow('s-1', false, useStartNowStore.getState().ids, useTerminalSizeWaitStore.getState().waiting)
  const width = sized ? 800 : 0
  const height = sized ? 600 : 0
  return { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON() { return {} } } as DOMRect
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
const { restoreSavedSessions } = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useTerminalSizeWaitStore, useStartNowStore, tabStartsNow } = await import('../../../src/renderer/components/terminal/coveredPane')
const { restartSessionNow } = await import('../../../src/renderer/hooks/useRestartSession')
const { sessionViewKey } = await import('../../../src/renderer/utils/tabViewKeys')
const { clearSpawned } = await import('../../../src/renderer/ptyTracker')
const app = await import('../../../src/renderer/lib/restore-run-app')
const { snapshot } = await import('./accounts-snapshot-harness')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()

const DID = 'd'.repeat(32)
const OWN = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', hasPassword: false }
const RECORD: SavedSession = {
  id: 's-1', configId: 'cfg-1', label: 'api-server', workingDirectory: '~/work', color: '#89B4FA', identityColorKey: IDENTITY_COLOR_KEYS[0],
  sessionType: 'ssh', provider: DEFAULT_PROVIDER_ID, sshConfig: OWN,
  resumeUuid: '0f8fad5b-d9cb-469f-a165-70867728950e', resumeCwd: '/home/dev/work', remoteVia: 'helper', remoteDid: DID,
}
const saved = (): SessionState => ({ sessions: [RECORD], activeSessionId: 's-1', savedAt: 1_700_000_000_000 })

let container: HTMLDivElement
let root: Root

const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
}

/** The tab as App renders it: its view mounted again by every restart. */
function Tab() {
  const s = useSessionStore((st) => st.sessions.find((x) => x.id === 's-1'))
  if (!s) return null
  return React.createElement(TerminalView as any, { key: sessionViewKey(s), sessionId: s.id, configId: s.configId, ssh: s.sshConfig, isActive: shown, provider: s.provider })
}

/** The restored tab, its view mounted: heard from before the restore lands, as App does it. */
async function restored(onScreen: boolean): Promise<void> {
  shown = onScreen
  await restoreSavedSessions(saved(), { current: true }, {})
  app.hearFirstOutput(['s-1'])
  act(() => { root.render(React.createElement(Tab)) })
  await settle()
}

/** What main says to a start that waits for its machine's helper update, in main's order (helper-update.ts waitForHelperUpdate, then
 *  index.ts helperUpdateWaitOf: the flow state of a wait, which has started nothing and refused nothing). */
function mainSaysItWaits(): void {
  act(() => { helperSays({ sessionId: 's-1', state: 'updating' }) })
  act(() => { flowSays('s-1', { state: 'through-helper', kept: { did: DID }, nothing: true, waits: true }) })
}

beforeEach(() => {
  rafQueue = []
  installRaf()
  spawn.mockClear()
  clearSpawned('s-1')
  app.resetRestoreRunForTests()
  useStartNowStore.setState({ ids: {} })
  useTerminalSizeWaitStore.setState({ waiting: {} })
  useTabLinkStore.setState({ links: {}, nothing: {} })
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(async () => undefined) })
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useCommandBarStore.setState({ reconcile: vi.fn() })
  useConfigStore.setState({
    configs: [{ id: 'cfg-1', label: 'api-server', workingDirectory: '~/work', color: '#89B4FA', sessionType: 'ssh', provider: DEFAULT_PROVIDER_ID, sshConfig: OWN } as never],
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  app.restoreRunner.release()
  act(() => { root.unmount() })
  container.remove()
})

describe('a tab that waits for its machine\'s helper update is not back until it has started', () => {
  it('reads updating through both of main\'s messages, is not back once updated, and is ready only at its output', async () => {
    await restored(true)
    expect(spawn).toHaveBeenCalledTimes(1)
    mainSaysItWaits()
    expect(app.readTab('s-1')).toBe('updating')
    let end: unknown = null
    const run = app.restoreRunner.run({ ids: ['s-1'], front: 's-1' }).then((e) => { end = e })
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    expect(end, 'the run does not end while the update is on').toBeNull()
    expect(app.restoreRunner.view()?.back).toBe(0)
    // The update passed: the tab's own restart, and until its new view has issued its start the tab is not back.
    act(() => { helperSays({ sessionId: 's-1', state: 'updated' }) })
    expect(spawn).toHaveBeenCalledTimes(1)
    // Not back, and its machine has answered: the update passed.
    expect(app.readTab('s-1')).toBe('answered')
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    // Started again and nothing printed yet: its machine took the update, so it has answered.
    expect(app.readTab('s-1')).toBe('answered')
    act(() => { prints('s-1') })
    expect(app.readTab('s-1')).toBe('ready')
    await act(async () => { await run })
    expect(end).toMatchObject({ total: 1, ready: 1, kept: 0 })
  })

  it.each([
    ['could not reach the machine', { unreachable: true }, 'unreached', 'unreached'],
    ['did not pass', { code: 'no-answer' }, 'ready', 'refused'],
  ])('a failed update that %s settles the tab', async (_name, extra, reading, mark) => {
    await restored(true)
    mainSaysItWaits()
    act(() => { helperSays({ sessionId: 's-1', state: 'failed', ...extra }) })
    expect(app.readTab('s-1')).toBe(reading)
    expect(useTabLinkStore.getState().nothing['s-1']).toBe(mark)
  })

  it('an update that waits on its machine reads not reached (main\'s own flow state says so), until it passes and the tab starts again', async () => {
    await restored(true)
    mainSaysItWaits()
    // helper-update.ts waitOnOwner: the dot's word, then the notice.
    act(() => { flowSays('s-1', { state: 'through-helper', kept: { did: DID }, nothing: true, unreached: true }) })
    act(() => { helperSays({ sessionId: 's-1', state: 'waiting' }) })
    expect(app.readTab('s-1')).toBe('unreached')
    act(() => { flowSays('s-1', { state: 'through-helper', kept: { did: DID }, clear: true }) })
    act(() => { helperSays({ sessionId: 's-1', state: 'updated', attachOnly: true }) })
    expect(app.readTab('s-1')).toBe('answered')
    await settle()
    act(() => { prints('s-1') })
    expect(app.readTab('s-1')).toBe('ready')
  })
})

describe('a restart the app makes', () => {
  const restart = (): void => { act(() => { restartSessionNow(useSessionStore.getState().getSession('s-1')!, undefined, { keepPartner: true }) }) }

  it('starts a tab that is not shown: its new view is laid out, spawns once more, and the start mark goes', async () => {
    await restored(false)
    expect(spawn, 'a hidden tab waits').toHaveBeenCalledTimes(0)
    act(() => { useStartNowStore.getState().start(['s-1']) })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    restart()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(useStartNowStore.getState().ids).toEqual({})
  })

  it('leaves no start mark on a tab that is shown: its new view never waits for a size, and takes the mark off at its fit', async () => {
    await restored(true)
    restart()
    await settle()
    expect(spawn).toHaveBeenCalledTimes(2)
    expect(useStartNowStore.getState().ids).toEqual({})
  })
})
