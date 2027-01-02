// @vitest-environment jsdom
/**
 * What a start carries of a tab's slot (harnessOptions), through the REAL
 * TerminalView (xterm and IPC mocked): the entry of the tab's own assistant,
 * for an assistant that keeps its options there, here and on a machine, and
 * nothing of any other. Kite (tests/fixtures/third-harness) is the made-up
 * assistant that keeps its options in the slot; Claude Code and Codex keep
 * theirs in fields of their own, so their starts carry no slot. Also what a
 * tab keeps of main's answer when nothing was started.
 */
import React from 'react'
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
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
  /** What the window wrote on the tab's record. */
  const patches: Array<Record<string, unknown>> = []
  const sessionState: any = { sessions: [] as any[], activeSessionId: 's-1', updateSession: (_id: string, patch: Record<string, unknown>) => { patches.push(patch) }, removeSession: () => {}, getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id) }
  const spawned = new Set<string>()
  return { MockTerminal, sessionState, spawned, patches }
})

// The app's id list, opened to the made-up assistant's once the app's own two are composed, as its registration needs.
const ids = vi.hoisted(() => ({ opened: [] as string[], list: [] as string[] }))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  ids.list.push(...real.PROVIDER_IDS)
  const opened = (v: unknown): boolean => ids.opened.includes(v as string)
  return {
    ...real,
    PROVIDER_IDS: ids.list,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
    unknownAssistantOf: (v: unknown) => (opened(v) ? undefined : real.unknownAssistantOf(v)),
    unavailableAssistantOf: (e: Parameters<typeof real.unavailableAssistantOf>[0]) => (opened(e?.provider) ? undefined : real.unavailableAssistantOf(e)),
  }
})
vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: H.MockTerminal }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} proposeDimensions() { return { cols: 80, rows: 24 } } } }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class {} }))
vi.mock('../../../src/renderer/components/terminal/terminalWebgl', () => ({ installWebglWithRecovery: () => ({ dispose() {}, clearTextureAtlas: () => false, isActive: () => false }), createAtlasResync: () => () => {} }))
vi.mock('../../../src/renderer/components/terminal/atlasCoordinator', () => ({ atlasCoordinator: { register: () => () => {}, notifyCleared: () => {}, resyncIfBehind: () => {} } }))
vi.mock('../../../src/renderer/components/terminal/staleGlyphRepaint', () => ({
  createStaleGlyphRepainter: () => ({ schedule() {}, settle() {}, settleStrong() {}, strongIfStale() {}, dispose() {} }),
  shouldRepaintOnOutput: () => false, shouldSoftRepaintOnOutput: () => false, outputRepaintIntervalMs: () => 1000, ACTIVATION_MAX_STALE_MS: 1000, WHEEL_ACTIVE_MS: 100,
}))
vi.mock('../../../src/renderer/components/terminal/terminalTheme', () => ({ getTerminalTheme: () => ({ background: '#000000' }) }))
vi.mock('../../../src/renderer/components/terminal/terminalKeybindings', () => ({ installTerminalKeybindings: () => () => {} }))
vi.mock('../../../src/renderer/components/terminal/repaintRegistry', () => ({ registerRepainter: () => () => {}, requestResync: () => {}, scheduleBleedRepaints: () => {} }))
vi.mock('../../../src/renderer/components/terminal/geometryResync', () => ({ createGeometryResync: () => ({ fire() {}, dispose() {} }) }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({ useSessionStore: Object.assign((sel: any) => sel(H.sessionState), { getState: () => H.sessionState, subscribe: () => () => {} }) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/session-persistence', () => ({ persistLastUsedAccount: () => {}, persistSessionProviderAccount: () => Promise.resolve() }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: (id: string) => H.spawned.has(id), markSpawned: (id: string) => { H.spawned.add(id); return 1 }, markTakenOver: () => {},
  isCurrentSpawn: (id: string) => H.spawned.has(id), clearSpawned: (id: string) => { H.spawned.delete(id) }, killSessionPty: () => {},
}))
vi.mock('../../../src/renderer/components/SshFlowOverlay', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/resumePicker', () => ({ shouldUseResumePicker: () => false }))
vi.mock('../../../src/renderer/components/TerminalContextMenu', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const st = { settings: { terminal: {}, codexEnabled: true, codexAnswered: true, kiteEnabled: true, kiteAnswered: true } }
  return { useSettingsStore: Object.assign((sel: any) => sel(st), { getState: () => st, subscribe: () => () => {} }), DEFAULT_TERMINAL_SETTINGS: {}, gpuRenderingEnabled: () => false }
})
vi.mock('../../../src/renderer/stores/pasteHintStore', () => {
  const st = { show: () => {}, notify: () => {}, resolve: () => {} }
  return { usePasteHintStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/components/terminal', () => ({ ScrollToBottomButton: () => null }))
vi.mock('../../../src/renderer/hooks/useStatuslineSubscription', () => ({ useStatuslineSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useEffortSubscription', () => ({ useEffortSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useWatchdogSubscription', () => ({ useWatchdogSubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useAccountIdentitySubscription', () => ({ useAccountIdentitySubscription: () => {} }))
vi.mock('../../../src/renderer/hooks/useActiveTabEffect', () => ({ useActiveTabEffect: () => {} }))

const spawn = vi.fn((_id: string, _opts: Record<string, unknown>) => new Promise(() => {}))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: vi.fn(), resize: vi.fn(), spawn, onData: vi.fn(() => () => {}), onExit: vi.fn(() => () => {}), onPlanModeNote: vi.fn(() => () => {}), onUsualPathNote: vi.fn(() => () => {}) },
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
const req = (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length }
;(window as any).requestAnimationFrame = req
;(globalThis as any).requestAnimationFrame = req
;(window as any).cancelAnimationFrame = () => {}
;(globalThis as any).cancelAnimationFrame = () => {}

const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const windowCore = await import('../../../src/renderer/providers/core')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { kiteDescriptor } = await import('../../fixtures/third-harness/window')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { snapshot } = await import('./accounts-snapshot-harness')

beforeAll(() => {
  windowCore._resetRendererProviderRegistryForTest()
  composeRendererProviders()
  ids.opened.push('kite')
  ids.list.push('kite')
  windowCore.registerRendererProvider(kiteDescriptor)
  resetHostAccountsStore()
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
})

const SSH = { host: 'host.example', port: 22, username: 'dev', remotePath: '~/proj' }
const SLOT = { kite: { wind: 'gale' }, other: { a: 1 }, claude: { b: 2 }, codex: { c: 3 } }

/** The one request a tab with this record sends at its start. */
async function request(record: Record<string, unknown>, partner = false): Promise<Record<string, unknown>> {
  rafQueue = []
  spawn.mockClear()
  H.spawned.clear()
  const s: Record<string, any> = { id: 's-1', label: 'Maps', color: '#89b4fa', sessionType: 'local', workingDirectory: 'C:/proj', ...record }
  H.sessionState.sessions = [s]
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const props = partner
    ? { sessionId: 's-1-partner', cwd: 'C:/proj', shellOnly: true }
    : { sessionId: 's-1', cwd: s.sessionType === 'local' ? 'C:/proj' : undefined, ssh: s.sshConfig, shellOnly: s.shellOnly, provider: s.provider, codexOptions: s.codexOptions }
  try {
    act(() => { root.render(React.createElement(TerminalView as any, { ...props, isActive: true })) })
    for (let i = 0; i < 8; i++) await act(async () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)); await Promise.resolve() })
    expect(spawn.mock.calls.length).toBe(1)
    return spawn.mock.calls[0][1]
  } finally {
    act(() => { root.unmount() })
    container.remove()
  }
}

const on = (place: 'here' | 'machine'): Record<string, unknown> => (place === 'here' ? {} : { sessionType: 'ssh', sshConfig: SSH })

describe('what a start carries of a tab\'s slot', () => {
  // Mutants: send the record's whole slot, or send it as the record's fields; send nothing of it.
  it.each(['here', 'machine'] as const)('a Kite tab %s: the entry of Kite alone, as the tab holds it', async (place) => {
    const sent = await request({ provider: 'kite', harnessOptions: SLOT, ...on(place) })
    expect(sent.harnessOptions).toEqual({ kite: { wind: 'gale' } })
    expect(sent.provider).toBe('kite')
  })

  // Mutant: send an entry the record does not hold, as `{ kite: undefined }`.
  it.each([
    ['no slot', {}],
    ['a slot with no entry of Kite\'s', { harnessOptions: { other: { a: 1 } } }],
    ['a slot that is text', { harnessOptions: 'gale' }],
    ['a slot that is a list', { harnessOptions: [{ wind: 'gale' }] }],
  ])('a Kite tab with %s sends none', async (_name, over) => {
    expect(Object.hasOwn(await request({ provider: 'kite', ...over }), 'harnessOptions')).toBe(false)
  })

  // Mutant: send the entry of every assistant's tab, whether or not it keeps its options in the slot.
  it.each(['claude', 'codex', undefined] as const)('a tab of %s sends none, whatever the slot holds', async (provider) => {
    for (const place of ['here', 'machine'] as const) {
      const sent = await request({ provider, harnessOptions: SLOT, codexOptions: provider === 'codex' ? { permissionsPreset: 'standard' } : undefined, ...on(place) })
      expect(Object.hasOwn(sent, 'harnessOptions'), place).toBe(false)
    }
  })

  it('a Kite tab\'s partner terminal sends none', async () => {
    expect(Object.hasOwn(await request({ provider: 'kite', harnessOptions: SLOT }, true), 'harnessOptions')).toBe(false)
  })
})

describe('what a tab keeps of a start that started nothing', () => {
  // Mutant: hand the tab's harness what main's answer names, whether or not anything was started.
  it('none of what the answer names as launched', async () => {
    spawn.mockImplementationOnce(async () => ({ started: false, launched: { codexPreset: 'plan', cliVersion: '1' } }))
    H.patches.length = 0
    await request({ provider: 'codex', codexOptions: { permissionsPreset: 'standard' } })
    const noted = H.patches.filter((p) => 'launchedCodexPreset' in p)
    expect(noted).toEqual([{ launchedCodexPreset: undefined, launchedCliVersion: undefined }])
  })
})
