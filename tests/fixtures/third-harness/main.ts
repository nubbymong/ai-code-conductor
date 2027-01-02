// Kite: a made-up assistant, written against the provider contract only. It is
// not part of the app, and nothing under src/ knows it. The test
// tests/unit/architecture/third-harness.test.ts registers it the way the app
// registers its own and asks at the surfaces of its table whether it is carried
// there. It takes the contract's types and the spawn-part helper, and no other
// assistant's code, so whatever a surface cannot do for it is something the app
// decides by name.
//
// Every item of the harness checklist is claimed by members (no built-in row,
// no gap). Nothing here starts a program or reads a disk: the operations answer
// as a made-up CLI would.
import { z } from 'zod'
import type { ProviderCapabilities, ProviderId } from '../../../src/shared/providers'
import type { HarnessCell, HarnessClaim, HarnessPlacedCells } from '../../../src/shared/providers/harness'
import type { ProviderPackage } from '../../../src/main/providers/core/package'
import type { SessionProvider } from '../../../src/main/providers/types'
import { defineSpawnPart } from '../../../src/main/providers/spawn-part'

/** The one cast of this file: an assistant's id is one of two words today. */
export const KITE_ID = 'kite' as ProviderId

/** Kite's own options of a start, as the window would send them. */
export interface KiteSpawnPart {
  readonly kiteOptions?: { readonly wind?: string }
}

const spawnPart = defineSpawnPart<KiteSpawnPart>({
  owner: 'Kite',
  window: z.object({ kiteOptions: z.object({ wind: z.string().max(100).optional() }).strict().optional() }),
  mainKeys: [],
})

const session: SessionProvider = {
  id: KITE_ID,
  displayName: 'Kite',
  resolveBinary: () => ({ cmd: 'kite', args: [] }),
  buildSpawnCommand: () => ({ cmd: 'kite', args: [], env: {} }),
  spawnPart,
  detectUiRunning: (data) => data.includes('kite>'),
  exitKeys: [{ data: '\u0003', atMs: 0 }],
  attentionHooks: { ownCallWindowMs: 2000 },
  // The words of its own events: which asks the user, which shows someone acting, and which is a finished turn waiting.
  eventMeaning: (e) => ({ KiteApprovalRequested: 'asks', KiteToolRan: 'acting', KiteTurnWaiting: 'waits' } as const)[e.event as string as 'KiteToolRan'] ?? null,
  // Its hooks and a held tab's tools: both go by the launch its holder runs, and its hook files are its own to write again.
  heldHookKinds: ['KiteApprovalRequested', 'KiteToolRan', 'KiteTurnWaiting'],
  rewriteSessionHooks: () => null,
  removeSessionHooks: () => {},
  heldToolLaunch: (_sessionId, launch, relay) => ({ args: [...(typeof launch.args === 'string' ? [launch.args] : launch.args), '--tools-relay', relay.helperPath] }),
  // Its screen is its holder's to read: nothing of it is parsed here.
  runScreen: { open: () => {}, feed: () => {}, resize: () => {}, close: () => {}, has: () => false },
  clipboardPaste: {
    key: () => ({ bytes: '\u0016', chord: 'Ctrl+V', from: 'default' }),
    readsCopiedFile: () => false,
    formats: () => ['png'],
  },
  localLaunch: {
    start: (request, core) => ({
      ptyProcess: core.spawnAgentPty(
        { sessionId: request.sessionId, kind: request.id },
        '/opt/kite/bin/kite',
        ['--session', request.sessionId],
        { name: 'xterm-256color', cols: request.cols, rows: request.rows, cwd: request.resolvedCwd, env: { TERM: 'xterm-256color' } },
      ),
      launchedAt: Date.now(),
    }),
  },
  remoteLaunch: {
    helperOnly: true,
    hostReads: () => [],
    launch: (_options, machine) => ({ program: `${machine.home}/.kite/bin/kite`, args: [], env: {}, files: [], statusKeep: [], hookKeep: ['event'] }),
  },
  lifecycle: {
    bind: () => {},
    keptAccount: () => null,
    takeOver: () => undefined,
    serveUnseen: () => {},
    unbind: () => {},
    describe: () => ({}),
  },
  ingestSessionTelemetry: () => ({ stop: () => {} }),
  listHistorySessions: async () => [],
  resumeCommand: (sessionId) => ({ cmd: 'kite', args: ['resume', sessionId] }),
  configureMcpServer: async () => {},
}

const yes = { state: 'supported' } as const
const unsaid = { state: 'unknown' } as const
const capabilities: ProviderCapabilities = {
  'cli.discovery': yes,
  'install.recipes': yes,
  'auth.browser': yes,
  'auth.device': unsaid,
  'auth.apiKey': unsaid,
  'auth.status': yes,
  'auth.logout': yes,
  'auth.retireReplaced': unsaid,
  'realm.isolated': yes,
  'account.labelFields': unsaid,
  'account.usage': yes,
  'session.launch': yes,
  'session.history': yes,
  'session.cloud': unsaid,
  'session.ssh': yes,
}

const one = (...members: string[]): HarnessCell => ({ members })
const everywhere = (...members: string[]): HarnessPlacedCells => ({ local: one(...members), helperHere: one(...members), helperThere: one(...members) })

const harness: HarnessClaim = {
  level: 'full',
  items: {
    name: one('displayName', 'descriptor.displayName'),
    icon: one('descriptor.icon'),
    launchLine: one('session.buildSpawnCommand'),
    options: one('session.spawnPart', 'descriptor.configForm'),
    tab: { local: one('session.lifecycle.describe'), helperHere: one('session.lifecycle.bind'), helperThere: one('session.remoteLaunch.launch') },
    restartClose: everywhere('session.exitKeys'),
    status: { local: one('session.eventMeaning', 'session.detectUiRunning'), helperHere: one('session.eventMeaning', 'session.heldHookKinds'), helperThere: one('session.eventMeaning', 'session.remoteLaunch.launch') },
    events: { local: one('session.removeSessionHooks'), helperHere: one('session.heldHookKinds', 'session.rewriteSessionHooks'), helperThere: one('session.remoteLaunch.launch') },
    statusLine: everywhere('session.ingestSessionTelemetry'),
    modelEffort: everywhere('descriptor.modelControl'),
    imagePaste: everywhere('session.clipboardPaste'),
    agentTools: { local: one('session.configureMcpServer'), helperHere: one('session.heldToolLaunch'), helperThere: one('session.remoteLaunch.launch') },
    accountIsolation: everywhere('realmFolders.prepare'),
    settings: everywhere('settings.compose'),
    mode: everywhere('descriptor.modeControl'),
    signIn: everywhere('auth.login'),
    weeklyUsage: everywhere('usage.live'),
    tokenomics: one('pricing.price'),
    switchCarry: everywhere('realmFolders.copyConversation'),
    resume: everywhere('session.resumeCommand'),
    sentinel: everywhere('setup.versionCheck.raised'),
  },
}

const PRICE = { inputPer1M: 1, cachedInputPer1M: 0.1, outputPer1M: 4 }

export const kitePackage: ProviderPackage = {
  id: KITE_ID,
  displayName: 'Kite',
  session,
  capabilities,
  harness,
  ambientAuthVariables: ['KITE_API_KEY'],
  ownedLaunchVariables: ['KITE_HOME'],
  enablement: { settingsKey: 'kiteEnabled', absent: 'undecided', answeredKey: 'kiteAnswered' },
  settings: {
    file: 'settings.json',
    accountFolder: '',
    whole: true,
    instructions: null,
    choices: [],
    compose: (user) => ({ text: user, leftOut: [], own: [] }),
  },
  setup: {
    discover: async () => ({ state: 'found', executable: 'kite', version: '1.0.0', compatibility: 'supported', checkedAt: 0 }),
    installRecipes: () => [],
    supportedVersions: { minimum: '1.0.0' },
    versionCheck: { raised: () => [], retired: () => [] },
  },
  auth: {
    status: async () => ({ ok: true, state: 'signed-in' }),
    logout: async () => ({ ok: true }),
    login: async () => ({ ok: true, state: 'signed-in' }),
  },
  review: { run: async () => ({ ok: true, text: 'no findings' }) },
  insights: { run: async () => ({ ok: true, text: 'no findings' }), turnSandbox: () => 'read-only' },
  realms: { realmEnvPatch: (realm) => ({ set: { KITE_HOME: realm.authRealmId } }) },
  realmFolders: {
    prepare: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
    copyConversation: async () => ({ ok: true, carried: 'copied' }),
  },
  usage: { live: async () => ({ ok: true, reading: null }), lastSeen: async () => ({ ok: true, reading: null }) },
  pricing: {
    savedAs: 'kite-prices.json',
    keys: () => ['kite-small'],
    price: (model) => (model === 'kite-small' ? PRICE : null),
    cachedInputPer1M: (p) => p.cachedInputPer1M ?? p.inputPer1M,
    parseList: () => new Map(),
    parseSaved: () => new Map(),
    serialize: () => ({}),
    setLive: () => {},
  },
}
