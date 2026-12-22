// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (CDXR42 PR 2): a restored tab on another machine starts on its
 * own saved destination, with its own conversation.
 *
 * A tab's destination is a copy of its config's, written when the tab is started
 * from it, and nothing changes it on an open or saved tab. So editing a config
 * moves no restored tab: each starts where its conversation is, and needs no
 * check of which machine that was. The start names the conversation by its id
 * and folder only, so a machine removed and added again (a new machine id at
 * the same address) takes it too (remote-helper/conversation-from-status.test.ts).
 *
 * The path through the window is real here from the saved record: the restore,
 * the session store, the config store and the view's own start. App.tsx is not
 * mounted: its hand-over of the tab record's fields to the view (ssh is the
 * record's sshConfig) is repeated by the test, not run. The rule is one for
 * every assistant, so the tab here is the default assistant's.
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
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))
vi.mock('../../../src/renderer/hooks/useCursorLayerVisibility', () => ({ useCursorLayerVisibility: () => {} }))
vi.mock('../../../src/renderer/utils/inputDiagnostics', () => ({ installInputDiagnostics: () => () => {}, describeBytes: () => '' }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))

const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => new Promise<unknown>(() => {}))
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window.electronAPI ?? {}),
  session: { save: vi.fn(async () => true), clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  logsdb: { getResumeTarget: async () => null },
  pty: {
    write: vi.fn(),
    resize: vi.fn(),
    spawn,
    onData: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
    onPlanModeNote: vi.fn(() => () => {}),
    onUsualPathNote: vi.fn(() => () => {}),
    tabsRestored: vi.fn(),
    tabsComingBack: vi.fn(),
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
const { restoreSavedSessions } = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useAccountGateStore } = await import('../../../src/renderer/stores/accountGateStore')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { snapshot } = await import('./accounts-snapshot-harness')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()

const CONV = '0f8fad5b-d9cb-469f-a165-70867728950e'
/** Where the tab was started: the copy of its config's destination it is saved with. */
const OWN = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', hasPassword: false }
const RECORD: SavedSession = {
  id: 's-1', configId: 'cfg-1', label: 'api-server', workingDirectory: '~/work', color: '#89B4FA', identityColorKey: IDENTITY_COLOR_KEYS[0],
  sessionType: 'ssh', provider: DEFAULT_PROVIDER_ID, sshConfig: OWN,
  resumeUuid: CONV, resumeCwd: '/home/dev/work', remoteVia: 'helper', remoteDid: 'd'.repeat(32),
}
const saved = (): SessionState => ({ sessions: [RECORD], activeSessionId: 's-1', savedAt: 1_700_000_000_000 })

let container: HTMLDivElement
let root: Root

const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { flushRaf(); await Promise.resolve(); await Promise.resolve() })
}

beforeEach(() => {
  rafQueue = []
  installRaf()
  spawn.mockClear()
  useSessionStore.setState({ sessions: [], activeSessionId: null, isRestoring: true })
  useAccountGateStore.setState({ queue: [], predetermined: [], restored: [], notNowIds: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, updateSettings: vi.fn(async () => undefined) })
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
  useCommandBarStore.setState({ reconcile: vi.fn() })
  // The config now names another machine than the one the tab was started on.
  useConfigStore.setState({
    configs: [{
      id: 'cfg-1', label: 'api-server', workingDirectory: '~/work', color: '#89B4FA', sessionType: 'ssh', provider: DEFAULT_PROVIDER_ID,
      sshConfig: { ...OWN, host: 'pi.lan' },
    } as never],
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('a restored tab on another machine', () => {
  it('starts on its own saved destination with its own conversation, named by id and folder, though its config now names another machine', async () => {
    expect(await restoreSavedSessions(saved(), { current: true }, {})).toBe(true)
    const s = useSessionStore.getState().getSession('s-1')!
    // The view as App.tsx starts it: the destination and the rest are the tab's own record.
    act(() => {
      root.render(React.createElement(TerminalView as any, {
        sessionId: s.id, configId: s.configId, ssh: s.sshConfig, isActive: true, provider: s.provider,
      }))
    })
    await settle()
    expect(spawn).toHaveBeenCalledTimes(1)
    const opts = spawn.mock.calls[0][1]
    expect(opts.ssh).toMatchObject({ host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work' })
    expect(opts.remoteVia).toBe('helper')
    expect(opts.resume).toEqual({ uuid: CONV, cwd: '/home/dev/work' })
  })
})
