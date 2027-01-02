// Kite, a made-up assistant (tests/fixtures/third-harness), registered the way
// the app registers its own and asked at the surfaces of the table below whether
// it is carried there. The surfaces of that table that do not carry it today are
// named, each with what mends it, in tests/wp1/third-harness-missing.json. That
// list only gets shorter: a listed surface that passes fails here until it is
// taken out, and a surface that is not listed must pass.
//
// NOT ASKED HERE. The table is not every surface a person meets with an
// assistant. It does not ask about its service status in the title bar
// (TitleBar.tsx, service-status.ts), the first-start and setup pages, usage and
// limits on cards, the list of conversations to resume, the model and mode
// pickers of a tab, or a review asked for from another machine. So an empty list
// of missing surfaces does not say that an assistant is carried at these: a row
// for each can come with the change that mends it. How a tab of Kite is tied to
// its account on this computer (the chip, Switch account, the reviewer's words,
// the sign-in's names, the usage popover, the footer card) is drawn and asked in
// tests/unit/renderer/third-harness-accounts.test.tsx.
//
// Each check drives the code of its surface and answers null (carried) or what
// happened instead. A check that throws fails this test: it is never counted as
// a missing surface. Where Codex can be put to the same check it must pass it,
// so a check cannot call every assistant missing. Where a surface takes a real
// program, terminal or window, its row says the part checked in its place.
//
// The app refuses Kite's id today. The one thing changed for Kite is the app's
// list of ids (src/shared/providers/ids.ts), opened to it after the two
// registration surfaces have been asked. The registries and everything else of
// a provider are the app's real ones. The other mocks keep a test from starting
// a program or reading this computer.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { KITE_ID, kitePackage } from '../../fixtures/third-harness/main'
import { kiteKeepingHomes } from '../../fixtures/third-harness/own-homes'
import type { AccountStartContext } from '../../../src/main/providers/core'
import { kiteDescriptor } from '../../fixtures/third-harness/window'

const h = vi.hoisted(() => ({
  /** Ids the app's id list is opened to, beside its own. */
  opened: [] as string[],
  /** The app's id list as the mock hands it out: one array, added to in place. */
  ids: [] as string[],
  root: '',
  spawns: [] as string[],
  /** The arguments each was started with. */
  argv: [] as string[][],
  /** What was typed into the terminals started. */
  writes: [] as string[],
  settings: {} as Record<string, unknown>,
  helperDeps: null as null | Record<string, Record<string, unknown> | undefined>,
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
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { isPackaged: false, getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string[]) => {
    h.spawns.push(file)
    h.argv.push([...args])
    return { pid: 4545, cols: 80, rows: 24, process: file, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write: (data: string) => { h.writes.push(data) }, resize() {}, kill() {}, pause() {}, resume() {}, clear() {} }
  },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => path.join(h.root, 'resources'), getDataDirectory: () => path.join(h.root, 'resources'), registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ injectHooks: () => {}, switchHooksToHelper: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {}, getLocalSessionSettingsPath: () => '', getLocalSessionMcpConfigPath: () => '',
  writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {}, switchMcpConfigToHelper: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null, getClaudeProfileId: () => undefined,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => true }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: (name: string) => (name === 'settings' ? h.settings : {}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => path.join(h.root, 'resources'),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getPrimaryProfileId: () => null,
  setupProfileLinks: () => {}, syncPrimaryCredentialsWithGlobal: () => {}, backupProfileHomeToCanonical: () => {},
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ localLaunchRefusal: () => null, launchRefusal: () => null }) }))
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/manager')>()),
  getSessionHelper: () => null,
  setSessionHelper: () => {},
  SessionHelperManager: class {
    constructor(deps: typeof h.helperDeps) { h.helperDeps = deps }
    start = async (): Promise<void> => {}
    onChange(): void {}
  },
}))

const mainCore = await import('../../../src/main/providers/core')
const windowCore = await import('../../../src/renderer/providers/core')

// ── The two registration surfaces, asked while the app's id list is its own ──
const registrationAnswers: Record<'registered-main' | 'registered-window', string | null> = {
  'registered-main': mainCore.packageRegistrationProblem(kitePackage),
  'registered-window': (() => {
    try {
      windowCore.registerRendererProvider(kiteDescriptor)
      windowCore._resetRendererProviderRegistryForTest()
      return null
    } catch (err) {
      const said = (err as Error).message
      if (!/unknown provider id/.test(said)) throw err
      return said
    }
  })(),
}
// The window composes its two descriptors by a list of its own, so before the
// ids are opened; Kite's is registered beside them, as the app registers one.
const { composeRendererProviders } = await import('../../../src/renderer/providers')
windowCore._resetRendererProviderRegistryForTest()
composeRendererProviders()
h.opened.push(KITE_ID)
h.ids.push(KITE_ID)
windowCore.registerRendererProvider(kiteDescriptor)

// Loaded after the list is opened: some of these read it as they load.
const { createClaudePackage } = await import('../../../src/main/providers/claude')
const { createCodexPackage } = await import('../../../src/main/providers/codex')
mainCore._resetProviderRegistryForTest()
mainCore.registerProviderPackage(createClaudePackage())
// Codex with a place for its accounts, as the app wires it (without one it has no sign-in or account folders).
mainCore.registerProviderPackage(createCodexPackage({ realms: { lookup: async () => null, mkdirSecure: async () => true } as never }))
mainCore.registerProviderPackage(kitePackage)
const { HARNESS_ITEMS } = await import('../../../src/shared/providers/harness')
const { spawnOptionsSchema, sessionIdSchema } = await import('../../../src/main/ipc/pty-handlers')
const { sanitizeRestoredSpawnOptions } = await import('../../../src/main/sanitize-restored-spawn-options')
const { openDraft, setValues, toConfig } = await import('../../../src/renderer/components/config-editor/draft')
const { harnessTabs } = await import('../../../src/renderer/components/config-editor/harness')
const { Groups } = await import('../../../src/renderer/components/config-editor/groups')
const { rowsFor, groupsFor, placeTable, GROUP_IDS } = await import('../../../src/renderer/components/config-editor/places')
const { summaryParts, summaries, holdsValue } = await import('../../../src/renderer/components/config-editor/summaries')
const { buildLaunchSession } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { migrateConfigToProviderShape } = await import('../../../src/main/config-manager')
const { buildSessionState, restoreSavedSessions } = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { saveProviderSwitch, managedListProviders } = await import('../../../src/renderer/stores/providerAccountsStore')
const { launchBlockedReason } = await import('../../../src/renderer/hooks/useLaunchConfig')
const { HarnessPill, harnessName } = await import('../../../src/renderer/components/sidebar/Badges')
const { routeAttentionEvent, _resetAttentionSourceForTest } = await import('../../../src/main/attention-source')
const { spawnPty, killPty, savedConfigLoggingOff } = await import('../../../src/main/pty-manager')
const { initSessionHelper } = await import('../../../src/main/session-helper/app-wiring')
const { remoteLaunchOf } = await import('../../../src/main/remote-helper')
const { issueMcpSessionToken, mcpSessionProvider, releaseMcpSessionProvider } = await import('../../../src/main/conductor-mcp-server')
const { agentToolRowOf } = await import('../../../src/main/conductor-tools-groups')
const { shouldRegisterRun } = await import('../../../src/main/logging/should-register-run')
const { LOGGING_CONSENT_VERSION } = await import('../../../src/shared/logging-consent-version')
const { getAllPricing } = await import('../../../src/main/tokenomics/tk-pricing')
const { figuresOf } = await import('../../../src/main/providers/compose-figures')
const { tkProvidersWithData } = await import('../../../src/renderer/components/tokenomics/tk-labels')
const { checkInsightsRunRequest } = await import('../../../src/main/ipc/insights-handlers')
const { isSentinelProvider } = await import('../../../src/shared/sentinel-types')
const { WatchdogManager } = await import('../../../src/main/watchdog/watchdog-manager')
const { askConductorProviderNow } = await import('../../../src/renderer/lib/askConductorGate')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { registryHostProviders } = await import('../../../src/renderer/utils/hostProviderAccounts')
const { accountHomeEnv } = await import('../../../src/main/start-preparation')
const { spawnClaudeHeadless } = await import('../../../src/main/claude-headless')
const { initCloudAgentManager, dispatchAgent, _resetCloudAgentLatchForTest } = await import('../../../src/main/cloud-agent-manager')
const { MANAGED_LAUNCH_REFUSAL } = await import('../../../src/main/launch-refusal')

/** The folders the variant of Kite that keeps its own accounts' homes says are its. */
const ownHomes = (): string => path.join(h.root, 'kite-homes')
/** `check` with that variant registered where Kite is, and Kite registered again after it. */
async function keepingItsOwnHomes<T>(check: () => T | Promise<T>): Promise<T> {
  const before = mainCore.listProviderPackages()
  const register = (packages: typeof before): void => {
    mainCore._resetProviderRegistryForTest()
    for (const p of packages) mainCore.registerProviderPackage(p)
  }
  register(before.map((p) => (p.id === KITE_ID ? kiteKeepingHomes(ownHomes()) : p)))
  try { return await check() } finally { register(before) }
}

interface Subject {
  id: string
  name: string
  /** The field of a config, of a tab and of a start request that keeps its own options; absent: its entry of `harnessOptions`. */
  field?: string
  /** Some of them. */
  options: Record<string, unknown>
  /** The test id of a row of its own in the config window. */
  rowTestId: string
  /** A word of those options, looked for wherever they are carried. */
  marker: string
  /** The setting that turns it on and off. */
  enabledKey: string
  /** The event its program sends when it asks the user something. */
  approval: string
  /** The tool another session asks for its review, and that tool's row on the Agent tools page. */
  reviewTool: string
  reviewRow: string
}

const KITE: Subject = {
  id: KITE_ID, name: 'Kite', options: { wind: 'kite-wind-marker' }, marker: 'kite-wind-marker', rowTestId: 'kite-gusts',
  enabledKey: 'kiteEnabled', approval: 'KiteApprovalRequested', reviewTool: 'kite_review', reviewRow: 'kiteReview',
}
const CODEX: Subject = {
  id: 'codex', name: 'Codex', field: 'codexOptions', options: { model: 'codex-model-marker', permissionsPreset: 'standard' }, marker: 'codex-model-marker', rowTestId: 'permissions-mode-select',
  enabledKey: 'codexEnabled', approval: 'PermissionRequest', reviewTool: 'codex_review', reviewRow: 'codexReview',
}

const ACCOUNT = `acct-${'a'.repeat(32)}`
const NO_MODELS = { models: [], families: [], schemaVersion: 1 } as never
const holds = (value: unknown, marker: string): boolean => (JSON.stringify(value) ?? '').includes(marker)
let project = ''
/** What main's door takes of a start request of `s` (pty:spawn's own checks, in its order), or why it refuses it. */
function takenAtTheDoor(s: Subject, asked: Record<string, unknown>): { taken: Record<string, unknown> } | { refused: string } {
  const kept = sanitizeRestoredSpawnOptions(asked, () => {}) as Record<string, unknown>
  sessionIdSchema.parse(`start-${s.id}`)
  const parsed = spawnOptionsSchema.safeParse(kept)
  if (!parsed.success) return { refused: parsed.error.issues.map((i) => i.message).join('; ') }
  const problems = mainCore.requestPartProblems(kept, s.id as never)
  const slot = mainCore.requestSlot(kept, s.id as never)
  if (problems.length || slot.problem) return { refused: [...problems, slot.problem].filter(Boolean).join('; ') }
  return { taken: s.field ? kept : { harnessOptions: slot.answered } }
}
/** A config or a tab of `s` holding its options, and what one keeps of them. */
const keeping = (s: Subject): Record<string, unknown> => (s.field ? { [s.field]: s.options } : { harnessOptions: { [s.id]: s.options } })
const keptIn = (record: Record<string, unknown>, s: Subject): unknown => (s.field ? record[s.field] : (record.harnessOptions as Record<string, unknown> | undefined)?.[s.id])
const where = (s: Subject): string => s.field ?? `harnessOptions.${s.id}`

/** A tab of `s` saved, then restored into an empty window: the tab saved, and the tab as it came back. */
async function savedAndRestored(s: Subject): Promise<{ saved: Record<string, unknown>; restored: Record<string, unknown> }> {
  const api = (globalThis as unknown as { window: { electronAPI: Record<string, unknown> } }).window.electronAPI
  Object.assign(api, {
    session: { save: async () => true, clear: async () => true },
    update: { restoreOutcomes: async () => [] },
    pty: { tabsComingBack: () => {}, tabsRestored: () => {}, kill: () => {} },
  })
  const tab = {
    id: `tab-${s.id}`, label: s.name, workingDirectory: 'C:/work', model: '', color: '#89B4FA', identityColorKey: 'blue',
    sessionType: 'local', status: 'idle', createdAt: 1, provider: s.id, ...keeping(s), providerAccountId: ACCOUNT,
  }
  useSessionStore.setState({ sessions: [tab as never], activeSessionId: tab.id })
  const state = buildSessionState()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  const done = await restoreSavedSessions(state, { current: false }, {})
  const restored = useSessionStore.getState().sessions.find((x) => x.id === tab.id)
  if (!done || !restored) throw new Error(`the saved ${s.name} tab did not come back at all`)
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  return { saved: state.sessions[0] as never, restored: restored as never }
}

interface Surface {
  id: string
  what: string
  /** Codex can be put to the same check, and must pass it. */
  control: boolean
  check: (s: Subject) => string | null | Promise<string | null>
}

const SURFACES: readonly Surface[] = [
  { id: 'registered-main', what: 'registered in the main process', control: false, check: () => registrationAnswers['registered-main'] },
  { id: 'registered-window', what: 'registered in the window', control: false, check: () => registrationAnswers['registered-window'] },
  {
    // The checks a start passes in main before anything is launched (pty:spawn), in its order.
    id: 'start-request', what: 'a start request accepted, with its own options', control: true,
    check: (s) => {
      const door = takenAtTheDoor(s, { provider: s.id, cwd: 'C:/work', ...keeping(s) })
      if ('refused' in door) return door.refused
      return holds(keptIn(door.taken, s), s.marker) ? null : 'its own options are dropped from the request'
    },
  },
  {
    id: 'start-request-account', what: 'a start request accepted for one of its accounts', control: true,
    check: (s) => {
      const parsed = spawnOptionsSchema.safeParse({ provider: s.id, cwd: 'C:/work', ...keeping(s), providerAccountId: ACCOUNT })
      return parsed.success ? null : parsed.error.issues.map((i) => i.message).join('; ')
    },
  },
  {
    // The Machines page lists each assistant whose accounts are in the app's list; main signs them in on a machine through
    // the accounts of the package's remote launch.
    id: 'machine-accounts', what: 'its accounts offered, and signed in, on another machine', control: true,
    check: (s) => {
      if (!registryHostProviders().includes(s.id as never)) return 'the Machines page does not list it'
      return mainCore.tryGetProvider(s.id as never)?.remoteLaunch?.accounts ? null : 'the Machines page lists it, and its package has no accounts to sign in there'
    },
  },
  {
    // The editor's draft and save, the config as main reads it back, and the editor opened on it again.
    id: 'config-options', what: 'its own options kept in a config', control: true,
    check: (s) => {
      const open = { registry: NO_MODELS, firstChoosable: s.id as never }
      const tab = harnessTabs({ codexEnabled: true, [s.enabledKey]: true } as never).find((t) => t.key === s.id)
      if (!tab || tab.held || tab.word !== s.name) return `the config editor does not offer ${s.name}: ${JSON.stringify(tab ?? null)}`
      const draft = setValues({ ...openDraft(undefined, open), label: 'Maps', folder: 'C:/work' }, NO_MODELS, { model: s.marker })
      const out = toConfig(draft, { registry: NO_MODELS, isEdit: false, platform: 'win32', systems: [], account: null, accountId: '', machineAccountId: '', entry: null, ackAccountId: undefined }).config as unknown as Record<string, unknown>
      if (out.provider !== s.id || !holds(keptIn(out, s), s.marker)) return `the editor's save writes no ${where(s)}`
      const read = migrateConfigToProviderShape(out) as Record<string, unknown>
      if (!holds(keptIn(read, s), s.marker)) return `main drops ${where(s)} reading the config`
      return openDraft(read as never, open).values[s.id]?.model === s.marker ? null : 'the editor opened again does not show what was saved'
    },
  },
  {
    // The window's own groups, drawn from a new config's draft as the window draws them.
    id: 'config-window-options', what: 'a row of its own options shown in the config window', control: true,
    check: (s) => {
      const draft = openDraft(undefined, { registry: NO_MODELS, firstChoosable: s.id as never })
      const drawn = renderToStaticMarkup(createElement(Groups, {
        d: draft, update: () => {}, rows: rowsFor(draft.harness, draft.where), groups: groupsFor(draft.harness, draft.where), lines: summaryParts(draft),
        problems: [], machine: undefined, target: '', held: false, onOpenMachine: () => {}, notes: [], chipNote: () => undefined, isNew: true, persistentReason: undefined, sudoSaved: false,
      }))
      return drawn.includes(`data-testid="${s.rowTestId}"`) ? null : `the window draws no row ${s.rowTestId}`
    },
  },
  {
    // The tab record a start is made from, built as the sidebar's start builds it.
    id: 'launched-tab-options', what: 'its own options on the tab a config starts', control: true,
    check: (s) => {
      const before = useSettingsStore.getState().settings
      useSettingsStore.setState({ settings: { ...before, [s.enabledKey]: true } as never })
      let tab: ReturnType<typeof buildLaunchSession>
      try {
        tab = buildLaunchSession({ id: 'cfg-maps', label: 'Maps', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: s.id, ...keeping(s) } as never)
      } finally { useSettingsStore.setState({ settings: before }) }
      if (!tab) return 'a config of it does not start'
      return holds(keptIn(tab as never, s), s.marker) ? null : `the tab a config starts has no ${where(s)}`
    },
  },
  {
    // What the window sends of a tab's options at a start, as main's door takes it for the package. The whole start, from
    // the window to the program, here and on a machine, is tests/unit/architecture/third-harness-start.test.tsx.
    id: 'start-tab-options', what: 'the options its tab keeps, handed to its package at a start', control: true,
    check: (s) => {
      const tab: Record<string, unknown> = { provider: s.id, ...keeping(s) }
      const door = takenAtTheDoor(s, { provider: s.id, cwd: 'C:/work', ...(s.field ? { [s.field]: tab[s.field] } : windowCore.sentOptions(s.id as never, tab)) })
      if ('refused' in door) return door.refused
      return holds(keptIn(door.taken, s), s.marker) ? null : `its package is not handed ${where(s)}`
    },
  },
  {
    // Main's reading of a saved config's switch for conversation logs, wherever the assistant keeps its options.
    id: 'logging-switch', what: 'its config\'s switch for conversation logs, turned off', control: true,
    check: (s) => {
      const config = (loggingEnabled: boolean) => [{ id: 'cfg-maps', ...keeping({ ...s, options: { ...s.options, loggingEnabled } }) }]
      if (savedConfigLoggingOff(config(false), 'cfg-maps', s.id as never) !== true) return `main does not read ${where(s)}.loggingEnabled`
      return savedConfigLoggingOff(config(true), 'cfg-maps', s.id as never) === false ? null : 'main reads it as off when it is on'
    },
  },
  // The two saved-tab rows save a tab and restore it through the app's own two functions.
  {
    id: 'saved-tab-options', what: 'its own options kept in a saved tab', control: true,
    check: async (s) => {
      const { saved, restored } = await savedAndRestored(s)
      if (!holds(keptIn(saved, s), s.marker)) return `the tab is saved without its ${where(s)}`
      return holds(keptIn(restored, s), s.marker) ? null : `the tab comes back without its ${where(s)}`
    },
  },
  {
    id: 'saved-tab-account', what: 'its account kept in a saved tab', control: true,
    check: async (s) => {
      const { saved, restored } = await savedAndRestored(s)
      if (saved.providerAccountId !== ACCOUNT) return 'the tab is saved without its account'
      return restored.providerAccountId === ACCOUNT ? null : 'the tab comes back without its account'
    },
  },
  {
    // The card's own pill, which the sidebar, the top bar and the account cards all draw.
    id: 'card-mark', what: 'its mark on a card', control: true,
    check: (s) => {
      const mark = windowCore.tryGetRendererProvider(s.id as never)?.icon?.paths[0]
      const drawn = renderToStaticMarkup(createElement(HarnessPill, { harness: s.id as never, label: s.name }))
      return mark && drawn.includes(`d="${mark}"`) ? null : 'a card does not draw its mark'
    },
  },
  // The name a card says, by the sidebar's own rule.
  {
    id: 'card-name', what: 'its name on a card', control: true,
    check: (s) => {
      const name = harnessName(s.id as never)
      return name === s.name ? null : `a card names it "${name}"`
    },
  },
  {
    // The accounts service's snapshot and the page's list of providers; drawing the page takes the window's stores and bridge.
    id: 'accounts-page', what: 'its accounts on the Accounts page', control: true,
    check: (s) => {
      const service = new mainCore.AccountsService({
        store: () => null, leases: new mainCore.ConsumerLeaseRegistry(), secrets: new mainCore.SecretHandleStore({ now: () => 0 }), packages: () => mainCore.listProviderPackages(),
        preference: () => 'on', experimentalEnabled: () => [], platform: 'win32', randomHex: () => 'a'.repeat(32), log: () => {},
      })
      const snapshot = service.snapshot()
      const view = snapshot.providers.find((p) => p.providerId === s.id)
      if (!view) return 'the accounts service does not name it'
      if (!view.managedAccounts) return 'main does not manage its accounts, though its package signs in and keeps account folders'
      return managedListProviders({ ...snapshot, registry: { mode: 'ready' } }).some((p) => p.providerId === s.id) ? null : 'the page does not list it'
    },
  },
  {
    id: 'on-off-setting', what: 'turned on and off in Settings', control: true,
    check: async (s) => {
      const written: Array<Record<string, unknown>> = []
      const before = useSettingsStore.getState().updateSettings
      useSettingsStore.setState({ updateSettings: (async (patch: Record<string, unknown>) => { written.push(patch); return true }) as never })
      try { await saveProviderSwitch(s.id as never, false) } finally { useSettingsStore.setState({ updateSettings: before }) }
      if (!written.some((p) => p[s.enabledKey] === false)) return `turning it off saves ${JSON.stringify(written)}, not ${s.enabledKey}`
      const blocked = (settings: Record<string, unknown>): boolean => launchBlockedReason({ provider: s.id as never }, settings as never) !== undefined
      if (!blocked({ [s.enabledKey]: false })) return 'switched off, it still starts'
      return blocked({ claudeEnabled: false, [s.enabledKey]: true }) ? 'switching Claude Code off stops it too' : null
    },
  },
  {
    // The router of a session's events, as the events gateway feeds it.
    id: 'needs-you', what: 'its question events raise Needs you', control: true,
    check: (s) => {
      const pushed: Array<[string, boolean, boolean | undefined]> = []
      _resetAttentionSourceForTest()
      try {
        routeAttentionEvent({ sessionId: `ask-${s.id}`, event: s.approval, payload: {}, ts: 0 } as never, {
          assistantOf: () => mainCore.tryGetProvider(s.id as never) ?? undefined,
          push: ((sid: string, needs: boolean, question?: boolean) => { pushed.push([sid, needs, question]) }) as never,
        })
      } finally { _resetAttentionSourceForTest() }
      return pushed.some(([, needs, question]) => needs && question) ? null : `its approval event, ${s.approval}, raises nothing`
    },
  },
  {
    // The PTY manager's real start, with node-pty recording: no program is run.
    id: 'start-here', what: 'a start on this computer', control: false,
    check: (s) => {
      const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never
      const sid = 'kite00000000000000000001'
      h.spawns.length = 0
      h.argv.length = 0
      spawnPty(win, sid, { provider: s.id, cwd: project, ...keeping(s) } as never)
      killPty(sid)
      return h.spawns.length === 1 && h.spawns[0].includes('kite') && holds(h.argv[0], s.marker) ? null : `the start ran ${JSON.stringify([h.spawns, h.argv])}`
    },
  },
  {
    // What the app hands the session helper at its start; a held start itself needs the helper program running.
    id: 'start-held', what: 'a start held by the session helper', control: true,
    check: (s) => {
      h.helperDeps = null
      initSessionHelper(() => {})
      const deps = h.helperDeps as Record<string, Record<string, unknown> | undefined> | null
      if (!deps) throw new Error('the session helper was not made')
      const lacking = ['hooks', 'tools', 'screens', 'takeOver'].filter((k) => !deps[k]?.[s.id])
      return lacking.length ? `the session helper is handed no ${lacking.join(', ')} for it` : null
    },
  },
  {
    // The launch built for a machine, asked of its package's remote launch; a real start needs the helper on that machine.
    id: 'start-on-machine', what: 'a start on another machine, with its own options', control: true,
    check: (s) => {
      const via = mainCore.tryGetProvider(s.id as never)?.remoteLaunch
      if (!via) return 'it has no remote launch'
      const asked: unknown[] = []
      const recording = new Proxy(via, { get: (t, k) => (k === 'launch' ? (...a: Parameters<typeof via.launch>) => { asked.push(a[0]); return t.launch(...a) } : Reflect.get(t, k)) })
      const machine = {
        did: 'machine-1', host: 'host.example', port: 22, user: 'dev', label: 'Build box', addedAt: 0, os: 'linux', arch: 'x64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
        claudePath: '/home/dev/.local/bin/claude', codex: { path: '/home/dev/.local/bin/codex', version: '0.155.1' }, path: '/usr/bin', lang: 'en_GB.UTF-8',
        helper: { path: '/home/dev/.aicc/helper', version: '1', sha256: 'a'.repeat(64), folder: '/home/dev/.aicc' }, check: { at: 0, ok: true },
      }
      const options = { provider: s.id, ssh: { host: 'host.example', port: 22, username: 'dev', remotePath: '~' }, ...keeping(s) }
      remoteLaunchOf(recording, machine as never, options as never, null, () => false, `machine-${s.id}`, 80, 24)
      if (asked.length === 0) throw new Error('the remote launch was not asked')
      return holds(keptIn(asked[0] as never, s), s.marker) ? null : `its remote launch is not given its ${where(s)}`
    },
  },
  {
    // The tools server's record of a session's assistant; serving takes a running server and a client.
    id: 'tools-server-session', what: 'its session known to the app\'s tools server', control: true,
    check: (s) => {
      const sid = `tools-${s.id}`
      issueMcpSessionToken(sid, s.id as never)
      const known = mcpSessionProvider(sid)
      releaseMcpSessionProvider(sid)
      return known === s.id ? null : `the tools server takes its session for ${String(known)}`
    },
  },
  // The tool groups the server serves from, as the Agent tools page draws them.
  {
    id: 'tools-server-review', what: 'its review offered by the app\'s tools server', control: true,
    check: (s) => {
      if (!mainCore.tryGetProviderPackage(s.id as never)?.review) throw new Error(`${s.name} has no review operation`)
      return agentToolRowOf(s.reviewTool) === s.reviewRow ? null : `there is no ${s.reviewTool} tool, so no session can ask for its review`
    },
  },
  // The gate a session passes to be logged; logging itself needs the log process.
  {
    id: 'logs', what: 'its sessions logged', control: true,
    check: (s) => (shouldRegisterRun({ provider: s.id as never }, { loggingEnabled: true, loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION })
      ? null : 'a session of it is not registered for logging'),
  },
  // The price list main builds from the packages.
  {
    id: 'tokenomics-priced', what: 'its models priced', control: true,
    check: (s) => {
      const model = mainCore.tryGetProviderPackage(s.id as never)?.pricing?.keys()[0]
      return model && getAllPricing()[model] ? null : 'its prices are not among the app\'s'
    },
  },
  // The readers the usage worker reads by. With a part listed for it, Kite's files go through the service, the worker,
  // the sums and the page (tests/unit/native/figures-third-assistant.native.test.ts).
  {
    id: 'tokenomics-read', what: 'its usage files read', control: true,
    check: (s) => (figuresOf(s.id) ? null : 'the usage worker has no reader for it'),
  },
  // The page's list of assistants that have data.
  {
    id: 'tokenomics-listed', what: 'listed in Tokenomics', control: true,
    check: (s) => (tkProvidersWithData([{ provider: s.id }] as never).includes(s.id as never) ? null : 'the Tokenomics page lists no such assistant'),
  },
  // The door a run request comes in by; a run itself starts the program.
  {
    id: 'insights', what: 'an Insights run on one of its accounts', control: true,
    check: (s) => {
      if (!mainCore.tryGetProviderPackage(s.id as never)?.insights) throw new Error(`${s.name} has no insights operation`)
      return checkInsightsRunRequest({ provider: s.id, profileId: ACCOUNT }) ? null : 'main refuses the run request'
    },
  },
  {
    // The door a Sentinel check of one assistant comes in by; the checks walk the same list. A real check runs its program.
    id: 'sentinel', what: 'checked by Sentinel', control: true,
    check: (s) => (isSentinelProvider(s.id) ? null : 'Sentinel checks no such assistant'),
  },
  // The real manager, switched on: whether a watcher starts for a session of it.
  {
    id: 'watchdog', what: 'watched by the Watchdog', control: true,
    check: (s) => {
      h.settings = { watchdog: { enabled: true } }
      const manager = new WatchdogManager({ getWindow: () => null, isSessionAlive: () => true, send: () => undefined })
      const sid = `watch-${s.id}`
      manager.startWatchdog(sid, { provider: s.id, ssh: false, shellOnly: false, ask: false })
      const watched = manager.isActive(sid)
      manager.stopWatchdog(sid)
      h.settings = {}
      return watched ? null : 'no watcher starts for its session'
    },
  },
  // For a variant of Kite that keeps its accounts' homes itself (own-homes.ts): the first two starts below take an
  // account's home from Claude Code's list, or an account from the app's registry. The third is given one of its homes,
  // and its package composes it (third-harness-own-homes.test.ts); what the run waits for before that, and holds, goes
  // by Claude Code's account ids.
  {
    // The home a plain terminal, a sign-in tab and a session of an account start in (start-preparation.ts).
    id: 'own-home-terminal', what: 'a terminal started on an account it keeps itself', control: false,
    check: () => keepingItsOwnHomes(() => {
      try {
        const made = accountHomeEnv({ sessionId: 'own-home-terminal', account: 'kite-one', env: { PATH: '' }, options: undefined, cwd: '' })
        return made.env.KITE_HOME === path.join(ownHomes(), 'kite-one') ? null : 'the start is given a home from Claude Code\'s list of accounts'
      } catch (e) {
        const said = (e as Error).message
        if (!said.startsWith(MANAGED_LAUNCH_REFUSAL)) throw e
        return said
      }
    }),
  },
  {
    // The door a cloud agent's request comes in by; a run itself starts the program.
    id: 'own-home-agent', what: 'a cloud agent on an account it keeps itself', control: false,
    check: () => keepingItsOwnHomes(async () => {
      h.settings = { kiteEnabled: true, kiteAnswered: true }
      _resetCloudAgentLatchForTest()
      initCloudAgentManager(() => null)
      try {
        const answer = await dispatchAgent({ name: 'Maps', description: 'Draw the maps', projectPath: project, provider: KITE_ID, profileId: 'kite-one' })
        if ('refused' in answer) return answer.refused.message
        if ('rejected' in answer) return String(answer.rejected)
        return answer.status === 'failed' ? String(answer.error) : null
      } finally { h.settings = {} }
    }),
  },
  {
    // The settings verdict is what is read here: the hold on the account and the wait for a renewal go by the same id
    // as it (profileIdFromHome). The composition refuses once asked, so the run starts no program.
    id: 'own-home-headless', what: 'a headless run on an account it keeps itself', control: false,
    check: () => keepingItsOwnHomes(async () => {
      const { accountHome } = mainCore.listProviderPackages().find((p) => p.id === KITE_ID)!
      const asked: AccountStartContext[] = []
      const composed = vi.spyOn(accountHome!, 'startEnv').mockImplementation((_env, _home, context) => {
        asked.push(context)
        throw new Error(`${MANAGED_LAUNCH_REFUSAL}: asked only what the run is composed with.`)
      })
      try {
        await spawnClaudeHeadless(['-p'], 1000, 'prompt', path.join(ownHomes(), 'kite-one'), undefined, { cwd: project })
      } finally { composed.mockRestore() }
      if (asked.length !== 1) return `its package was asked for the run's environment ${asked.length} times`
      return asked[0].projectGate ? null : 'the run is composed with no verdict of its folder\'s settings check, waits for no renewal and holds no account'
    }),
  },
  // The window's own rule for which assistant Ask Conductor runs on.
  {
    id: 'ask-conductor', what: 'chosen for Ask Conductor', control: true,
    check: (s) => {
      const got = askConductorProviderNow({ claudeEnabled: true, codexEnabled: true, [s.enabledKey]: true, askConductorProvider: s.id } as never)
      return got === s.id ? null : `chosen as its assistant, Ask Conductor runs on ${String(got)}`
    },
  },
  {
    // What the command row reads of the tab it serves.
    id: 'command-row', what: 'the command row of its tab', control: true,
    check: (s) => {
      const got = sessionCapabilities({ provider: s.id as never, sessionType: 'local' })
      return got.agent === s.id && got.agentName === s.name ? null : `the row takes its tab for ${got.agentName || 'no assistant'}`
    },
  },
]

const FILE = 'tests/wp1/third-harness-missing.json'
const LIST = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'wp1', 'third-harness-missing.json'), 'utf-8')) as {
  schema: string
  note: string
  missing: Record<string, string>
}

/** What is wrong with a surface's answer against the list: null for nothing. */
function verdict(surface: { id: string; what: string }, answer: string | null, listed: boolean): string | null {
  if (listed && answer === null) return `Kite passes "${surface.id}" (${surface.what}) now: take "${surface.id}" out of ${FILE}. That list only gets shorter.`
  if (!listed && answer !== null) return `Kite is not carried at "${surface.id}" (${surface.what}): ${answer}. Mend the surface so that it carries any assistant. ${FILE} only gets shorter.`
  return null
}

beforeAll(() => {
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'third-harness-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  fs.mkdirSync(path.join(h.root, 'resources'), { recursive: true })
})
afterAll(() => {
  mainCore._resetProviderRegistryForTest()
  windowCore._resetRendererProviderRegistryForTest()
})

describe('Kite is a whole assistant by the app\'s own judge', () => {
  // A member of Kite taken out (from its package, its window part or its claim) fails here.
  it('claims every item of the harness checklist, each by members that resolve', () => {
    expect(mainCore.harnessProblems(kitePackage, kiteDescriptor)).toEqual([])
    const cells = mainCore.claimCells(kitePackage.harness)
    expect(kitePackage.harness.level).toBe('full')
    expect([...new Set(cells.map((c) => c.item))]).toEqual(HARNESS_ITEMS.map((i) => i.id))
    expect(cells.filter((c) => !('members' in c.cell))).toEqual([])
  })
})

describe('the surfaces Kite must pass', () => {
  it.each(SURFACES.map((s) => [s.id, s] as const))('%s', async (_id, surface) => {
    if (surface.control) expect(await surface.check(CODEX), `the check of "${surface.id}" fails for Codex too, so it says nothing of Kite`).toBeNull()
    expect(verdict(surface, await surface.check(KITE), Object.hasOwn(LIST.missing, surface.id))).toBeNull()
  })

  it('the list of missing surfaces names surfaces of this table alone, each with what mends it', () => {
    expect(LIST.schema).toBe('third-harness-missing/1')
    expect(Object.keys(LIST).sort()).toEqual(['missing', 'note', 'schema'])
    const known = new Set(SURFACES.map((s) => s.id))
    expect(Object.keys(LIST.missing).filter((id) => !known.has(id)), `no surface of that name: take it out of ${FILE}`).toEqual([])
    expect(Object.values(LIST.missing).filter((v) => typeof v !== 'string' || v.trim() === '')).toEqual([])
    expect(new Set(SURFACES.map((s) => s.id)).size).toBe(SURFACES.length)
  })

  it('a listed surface that passes, and an unlisted one that does not, are each said with what to do', () => {
    const surface = { id: 'logs', what: 'its sessions logged' }
    expect(verdict(surface, null, true)).toContain(`take "logs" out of ${FILE}`)
    expect(verdict(surface, 'no run', false)).toContain('Kite is not carried at "logs" (its sessions logged): no run.')
    expect(verdict(surface, null, false)).toBeNull()
    expect(verdict(surface, 'no run', true)).toBeNull()
  })
})

// Kite's own rows, which no other assistant has: what a config holds of them, as
// the window reads and saves it. Their drawing and their presses are
// tests/unit/renderer/window-assistant-kite.test.tsx.
describe('what a config holds of Kite\'s own rows', () => {
  const open = { registry: NO_MODELS, firstChoosable: KITE_ID as never }
  type Initial = Parameters<typeof openDraft>[0]
  type Draft = ReturnType<typeof openDraft>
  /** What a save of the draft writes, as the file keeps it. */
  const saved = (draft: Draft, initial?: Initial): Record<string, unknown> => JSON.parse(JSON.stringify(toConfig(draft, {
    registry: NO_MODELS, isEdit: !!initial, initial, platform: 'win32', systems: [], account: null, accountId: '', machineAccountId: '', entry: null, ackAccountId: undefined,
  }).config))
  const slot = (file: Record<string, unknown>): Record<string, Record<string, unknown>> => file.harnessOptions as never
  const named = (draft: Draft): Draft => ({ ...draft, label: 'Maps', folder: 'C:/work' })
  /** The draft with some of Kite's own rows set, the others as they were. */
  const withRows = (draft: Draft, rows: Record<string, string | boolean>): Draft => setValues(draft, NO_MODELS, { more: { ...draft.values[KITE_ID].more, ...rows } })

  // Mutant: leave the rows with no `holds` out of what is read, or out of what is written.
  it('reads, saves and reads again a switch and a list of its own, and stores no switch that is on', () => {
    const off = saved(withRows(named(openDraft(undefined, open)), { gusts: false, course: 'brisk' }))
    expect(slot(off)[KITE_ID]).toMatchObject({ gusts: false, course: 'brisk', permission: 'ask' })
    const again = openDraft(off as never, open)
    expect(again.values[KITE_ID].more).toMatchObject({ gusts: false, course: 'brisk', tether: true, tail: true, shelf: true })
    const on = saved(withRows(again, { gusts: true, course: 'calm' }), off as never)
    expect(Object.keys(slot(on)[KITE_ID])).not.toContain('gusts')
    expect(Object.keys(slot(on)[KITE_ID])).not.toContain('course')
  })

  // Mutants: a group's line or the More line says nothing of a row only the assistant has; a row the place does not draw is said.
  it('says a changed value of a row of its own on its group\'s shut line, and the group holds a value', () => {
    const names = { groupName: () => undefined }
    const fresh = named(openDraft(undefined, open))
    expect(summaries(fresh, names)).toEqual({ permissions: 'Ask', secrets: 'None', startup: 'Default', session: 'transcripts indexed', organise: 'None' })
    for (const g of GROUP_IDS) expect(holdsValue(fresh, g), g).toBe(false)
    const changed = withRows(fresh, { course: 'brisk', tether: false, tail: false, gusts: false, shelf: false })
    expect(summaries(changed, names)).toEqual({
      permissions: 'Ask · Brisk', secrets: 'Tether off', startup: 'Tail off', session: 'transcripts indexed · Gusts off', organise: 'Shelf off',
    })
    // One row changed holds its own group and no other.
    for (const [row, value, group] of [['course', 'brisk', 'permissions'], ['tether', false, 'secrets'], ['tail', false, 'startup'], ['gusts', false, 'session'], ['shelf', false, 'organise']] as const) {
      expect(GROUP_IDS.filter((g) => holdsValue(withRows(fresh, { [row]: value }), g)), row).toEqual([group])
    }
    // An assistant with no permission list says its own rows alone, with no empty word before them.
    const form = kiteDescriptor.configForm as unknown as { rows: ReadonlyArray<{ row: string }> }
    const rows = form.rows
    form.rows = rows.filter((r) => r.row !== 'kite-mode')
    try { expect(summaries(changed, names).permissions).toBe('Brisk') } finally { form.rows = rows }
    // The row drawn on this computer alone is not said of a config on a machine.
    const away: Draft = { ...changed, where: 'machine' }
    expect(summaries(away, names).secrets).toBe('None')
    expect(holdsValue(away, 'secrets')).toBe(false)
  })

  // Mutant: write Kite's entry over the whole slot, or keep it for a config saved as another assistant.
  it('keeps another assistant\'s entry of harnessOptions, and drops its own from a config saved as Claude Code', () => {
    const held = { id: 'c1', label: 'Maps', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: KITE_ID, harnessOptions: { other: { a: 1 }, [KITE_ID]: { gusts: false } } }
    const asKite = saved(openDraft(held as never, open), held as never)
    expect(slot(asKite).other).toEqual({ a: 1 })
    expect(slot(asKite)[KITE_ID]).toMatchObject({ gusts: false })
    const asClaude = saved({ ...openDraft(held as never, open), harness: 'claude' }, held as never)
    expect(asClaude.provider).toBe('claude')
    expect(asClaude.harnessOptions).toEqual({ other: { a: 1 } })
  })

  // Mutant: read nothing of a start record whose assistant names no field.
  it('reads the model of a start record from its entry', () => {
    const kite = { id: KITE_ID as never, configForm: kiteDescriptor.configForm! }
    expect(windowCore.formValuesOfRecord(kite, { harnessOptions: { [KITE_ID]: { wind: 'gale' } } })).toEqual({ model: 'gale', effort: '' })
  })

  // Mutant: place an assistant with no field of its own anywhere but its entry of the slot.
  it('has each row\'s place in the editor\'s table, under its entry of harnessOptions', () => {
    const table = placeTable()
    for (const [field, row] of [['wind', 'field-model'], ['course', 'kite-course'], ['permission', 'kite-mode'], ['gusts', 'kite-gusts'], ['tether', 'kite-tether'], ['tail', 'kite-tail'], ['shelf', 'kite-shelf']]) {
      expect(table.get(`harnessOptions.${KITE_ID}.${field}`), field).toEqual({ row })
    }
  })
})

// Which way a start on this computer goes is read from the assistant's own
// package, through the app's real spawnPty: never from its name, and never
// from another package.
describe('Kite is started by its own package', () => {
  const win = { webContents: { send: () => {} }, isDestroyed: () => false } as never
  const sid = 'kite00000000000000000002'
  type Group = NonNullable<(typeof kitePackage.session)['localLaunch']>
  const own = kitePackage.session.localLaunch as Group
  /** Kite registered with `localLaunch` as its group, beside the app's own two. */
  function register(localLaunch: Group | undefined): void {
    mainCore._resetProviderRegistryForTest()
    mainCore.registerProviderPackage(createClaudePackage())
    mainCore.registerProviderPackage(createCodexPackage({ realms: { lookup: async () => null, mkdirSecure: async () => true } as never }))
    mainCore.registerProviderPackage({ ...kitePackage, session: { ...kitePackage.session, localLaunch } })
  }
  beforeEach(() => { h.spawns.length = 0; h.writes.length = 0; vi.useFakeTimers() })
  afterEach(() => { killPty(sid); vi.useRealTimers() })
  afterAll(() => register(own))

  // Mutation to prove this can fail: open the app's shell for it, the way
  // Claude Code is started.
  it('its group alone starts it: its own program, with nothing prepared for it and nothing typed', () => {
    const handed: unknown[] = []
    register({ start: (request, core) => { handed.push(request.prepared); return own.start(request, core) } })
    spawnPty(win, sid, { provider: KITE_ID, cwd: project } as never)
    vi.advanceTimersByTime(1000)
    expect(h.spawns).toEqual(['/opt/kite/bin/kite'])
    expect(handed).toEqual([undefined])
    expect(h.writes).toEqual([])
  })

  // Mutation to prove this can fail: ask for a preparation only of the
  // assistant the app names for it, and start any other without.
  it('with a preparation of its own, that is asked first, its start is handed what it answered, and the line it answers is typed', () => {
    const asked: string[] = []
    let handed: unknown
    register({
      prepare: () => { asked.push('prepare'); return { kind: 'ready', account: undefined, designatedWorktree: null, prepared: { wind: 'north' } as never } },
      start: (request, core) => {
        asked.push('start')
        handed = request.prepared
        return { ...own.start(request, core), typedLine: 'kite --resume' }
      },
    })
    spawnPty(win, sid, { provider: KITE_ID, cwd: project } as never)
    expect(asked).toEqual(['prepare', 'start'])
    expect(handed).toMatchObject({ wind: 'north' })
    expect(h.spawns).toEqual(['/opt/kite/bin/kite'])
    vi.advanceTimersByTime(1000)
    expect(h.writes).toEqual(['kite --resume\r'])
  })

  // Mutation to prove this can fail: open a terminal for an assistant whose
  // package has no group.
  it('with no local launch group it is refused, and nothing is started, not even a shell', () => {
    register(undefined)
    expect(() => spawnPty(win, sid, { provider: KITE_ID, cwd: project } as never)).toThrow(/is not one this app can start/)
    expect(h.spawns).toEqual([])
  })
})
