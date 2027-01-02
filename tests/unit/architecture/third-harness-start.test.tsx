// @vitest-environment jsdom
/**
 * A start of the made-up assistant (tests/fixtures/third-harness) from end to
 * end, with the options its tab keeps: the request the REAL TerminalView sends,
 * the REAL pty:spawn handler, the REAL PTY manager, and Kite's own package,
 * here and on a machine, and main's answer back on the tab. Nothing starts:
 * node-pty and the session helper's start on a machine are stood in, and each
 * records what it was given.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import React from 'react'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({
  /** The app's id list as the mock hands it out: one array, opened to the made-up assistant's once the window's own two are composed. */
  ids: [] as string[],
  opened: [] as string[],
  root: '',
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  /** What a terminal on this computer was started as: the program and its arguments. */
  here: [] as Array<{ file: string; args: string[] }>,
  /** What a start on a machine was launched as. */
  there: [] as Array<{ program: string; args: readonly string[]; asked: Record<string, unknown> }>,
}))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS)
  const opened = (v: unknown): boolean => h.opened.includes(v as string)
  return {
    ...real,
    PROVIDER_IDS: h.ids,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
    unknownAssistantOf: (v: unknown) => (opened(v) ? undefined : real.unknownAssistantOf(v)),
    unavailableAssistantOf: (e: Parameters<typeof real.unavailableAssistantOf>[0]) => (opened(e?.provider) ? undefined : real.unavailableAssistantOf(e)),
  }
})

// ── Main's side ─────────────────────────────────────────────────────────────
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { isPackaged: false, getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string[]) => {
    h.here.push({ file, args: [...args] })
    return { pid: 4545, cols: 80, rows: 24, process: file, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {}, pause() {}, resume() {}, clear() {} }
  },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => path.join(h.root, 'resources'), getDataDirectory: () => path.join(h.root, 'resources'), registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: () => {}, report: () => {} }) }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/canvas/canvas-session-link', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-session-link')>()),
  noteSessionSpawnForCanvas: () => {},
}))
const SSH = { host: 'host.example', port: 22, username: 'dev', remotePath: '~/proj' }
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? { kiteEnabled: true } : name === 'configs' ? [{ id: 'cfg-1', label: 'Maps', sessionType: 'ssh', multiSpawn: true, sshConfig: { host: 'host.example', port: 22, username: 'dev', remotePath: '~/proj' } }] : null),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => path.join(h.root, 'resources'),
}))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ localLaunchRefusal: () => null, launchRefusal: () => null, remoteLaunchRefusal: () => null }) }))
// The session helper's start on a machine: the package's remote launch is asked through the app's own builder.
vi.mock('../../../src/main/remote-helper', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper')>()
  return {
    ...real,
    remoteHelperPty: (_win: unknown, sid: string, options: { provider?: string }, cols: number, rows: number) => {
      const via = core.tryGetProvider(options.provider as never)!.remoteLaunch!
      let asked: Record<string, unknown> = {}
      const recording = new Proxy(via, { get: (t, k) => (k === 'launch' ? (...a: Parameters<typeof via.launch>) => { asked = a[0] as never; return t.launch(...a) } : Reflect.get(t, k)) })
      const machine = {
        did: 'machine-1', host: 'host.example', port: 22, user: 'dev', label: 'Build box', addedAt: 0, os: 'linux', arch: 'x64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
        claudePath: '/home/dev/.local/bin/claude', path: '/usr/bin', lang: 'en_GB.UTF-8',
        helper: { path: '/home/dev/.aicc/helper', version: '1', sha256: 'a'.repeat(64), folder: '/home/dev/.aicc' }, check: { at: 0, ok: true },
      }
      const plan = real.remoteLaunchOf(recording, machine as never, options as never, null, () => false, sid, cols, rows)
      h.there.push({ program: plan.first.program, args: plan.first.args, asked })
      throw new Error('recorded at the launch')
    },
  }
})

// ── The window's side ───────────────────────────────────────────────────────
const W = vi.hoisted(() => {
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
  const sessionState: any = { sessions: [] as any[], activeSessionId: '', updateSession: (_id: string, patch: Record<string, unknown>) => { patches.push(patch) }, removeSession: () => {}, getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id) }
  const spawned = new Set<string>()
  return { MockTerminal, sessionState, spawned, patches }
})
vi.mock('@xterm/xterm/css/xterm.css', () => ({ default: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: W.MockTerminal }))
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
vi.mock('../../../src/renderer/stores/sessionStore', () => ({ useSessionStore: Object.assign((sel: any) => sel(W.sessionState), { getState: () => W.sessionState, subscribe: () => () => {} }) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/session-persistence', () => ({ persistLastUsedAccount: () => {}, persistSessionProviderAccount: () => Promise.resolve() }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => {
  const st = { profiles: [] }
  return { useAccountProfilesStore: Object.assign((sel: any) => sel(st), { getState: () => st }) }
})
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ forgetSessionBrowserProfile: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({
  hasSpawned: (id: string) => W.spawned.has(id), markSpawned: (id: string) => { W.spawned.add(id); return 1 }, markTakenOver: () => {},
  isCurrentSpawn: (id: string) => W.spawned.has(id), clearSpawned: (id: string) => { W.spawned.delete(id) }, killSessionPty: () => {},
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

/** The window's start, handed to main's door as IPC would hand it (a copy); main's answer goes back to the window. */
const sent = vi.fn((id: string, opts: Record<string, unknown>): Promise<unknown> => Promise.resolve(h.handlers.get('pty:spawn')!({}, id, structuredClone(opts))))
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: vi.fn(), resize: vi.fn(), spawn: sent, onData: vi.fn(() => () => {}), onExit: vi.fn(() => () => {}), onPlanModeNote: vi.fn(() => () => {}), onUsualPathNote: vi.fn(() => () => {}) },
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

// The window composes its own two while the id list is its own; then the list is opened and Kite registered on both sides.
const { default: TerminalView } = await import('../../../src/renderer/components/TerminalView')
const windowCore = await import('../../../src/renderer/providers/core')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { kiteDescriptor } = await import('../../fixtures/third-harness/window')
windowCore._resetRendererProviderRegistryForTest()
composeRendererProviders()
h.opened.push('kite')
h.ids.push('kite')
windowCore.registerRendererProvider(kiteDescriptor)
const core = await import('../../../src/main/providers/core')
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { createCodexPackage } = await import('../../../src/main/providers/codex')
const { kitePackage } = await import('../../fixtures/third-harness/main')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { killPty } = await import('../../../src/main/pty-manager')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { snapshot } = await import('../renderer/accounts-snapshot-harness')

let project = ''
beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kite-start-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  fs.mkdirSync(path.join(h.root, 'resources'), { recursive: true })
  core._resetProviderRegistryForTest()
  for (const pkg of [createClaudePackage(), createCodexPackage(), kitePackage]) core.registerProviderPackage(pkg)
  registerPtyHandlers(() => ({ isDestroyed: () => false, webContents: { send: () => {} } }) as never)
  resetHostAccountsStore()
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true })
})
afterAll(() => {
  core._resetProviderRegistryForTest()
  windowCore._resetRendererProviderRegistryForTest()
  fs.rmSync(h.root, { recursive: true, force: true })
})

/** A Kite tab with this record, started by the window; main's answer, once the window has taken it in. */
async function start(id: string, over: Record<string, unknown>): Promise<unknown> {
  const record: Record<string, any> = { id, label: 'Maps', color: '#89b4fa', provider: 'kite', configId: 'cfg-1', harnessOptions: { kite: { wind: 'gale' }, other: { a: 1 } }, ...over }
  rafQueue = []
  sent.mockClear()
  W.spawned.clear()
  W.patches.length = 0
  W.sessionState.sessions = [record]
  W.sessionState.activeSessionId = record.id
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const local = record.sessionType === 'local'
  try {
    act(() => { root.render(React.createElement(TerminalView as any, { sessionId: record.id, cwd: local ? record.workingDirectory : undefined, ssh: record.sshConfig, provider: record.provider, configId: record.configId, isActive: true })) })
    for (let i = 0; i < 8; i++) await act(async () => { const q = rafQueue; rafQueue = []; q.forEach((cb) => cb(0)); await Promise.resolve() })
    expect(sent.mock.calls.length).toBe(1)
    let answer: unknown
    await act(async () => { answer = await (sent.mock.results[0].value as Promise<unknown>) })
    return answer
  } finally {
    act(() => { root.unmount() })
    container.remove()
  }
}

/** What the tab kept of the course its run was started on. */
const keptCourse = (): unknown[] => W.patches.filter((p) => 'kiteLaunchedCourse' in p).map((p) => p.kiteLaunchedCourse)

const here = (): Record<string, unknown> => ({ sessionType: 'local', workingDirectory: project })
const there = (): Record<string, unknown> => ({ sessionType: 'ssh', workingDirectory: '~/proj', sshConfig: SSH })

describe('a start of the made-up assistant carries its tab\'s own options to its program', () => {
  // Mutants: the window sends no entry; main's door drops it; the launch is not handed it.
  it('here', async () => {
    h.here.length = 0
    await start('kite-here', here())
    killPty('kite-here')
    expect(h.here).toEqual([{ file: '/opt/kite/bin/kite', args: ['--session', 'kite-here', '--wind', 'gale'] }])
  })

  it('on a machine', async () => {
    h.there.length = 0
    await expect(start('kite-there', there())).rejects.toThrow('recorded at the launch')
    expect(h.there).toHaveLength(1)
    expect(h.there[0].program).toBe('/home/dev/.kite/bin/kite')
    expect(h.there[0].args).toEqual(['--wind', 'gale'])
    expect(h.there[0].asked.harnessOptions).toEqual({ kite: { wind: 'gale' } })
  })
})

describe('the made-up assistant says what a start can run, what it was started with, and what its tab keeps of that', () => {
  // Mutants: main notes no choice of a package with a slot; the window asks its descriptor nothing, or hands it no word of the package's.
  it('here: its program is given the course, main answers it, and its tab keeps it', async () => {
    h.here.length = 0
    const answer = await start('kite-brisk', { ...here(), harnessOptions: { kite: { wind: 'gale', course: 'brisk' } } })
    killPty('kite-brisk')
    expect(h.here.map((s) => s.args)).toEqual([['--session', 'kite-brisk', '--wind', 'gale', '--course', 'brisk']])
    expect(answer).toMatchObject({ launched: { kiteCourse: 'brisk' } })
    expect(keptCourse()).toEqual(['brisk'])
  })

  // Mutants: main asks no package what it can run; the choice is noted from the request as it was sent.
  it('a course its program cannot run is left out, and the choice noted is the one that ran', async () => {
    h.here.length = 0
    const answer = await start('kite-still', { ...here(), harnessOptions: { kite: { wind: 'still', course: 'brisk' } } })
    killPty('kite-still')
    expect(h.here.map((s) => s.args)).toEqual([['--session', 'kite-still', '--wind', 'still']])
    expect(answer).toMatchObject({ launched: { kiteCourse: 'calm' } })
    expect(keptCourse()).toEqual(['calm'])
  })

  it('on a machine too, a course its program cannot run is left out', async () => {
    h.there.length = 0
    await expect(start('kite-still-there', { ...there(), harnessOptions: { kite: { wind: 'still', course: 'brisk' } } })).rejects.toThrow('recorded at the launch')
    expect(h.there.map((s) => s.args)).toEqual([['--wind', 'still']])
  })
})
