// 2.1.3-beta.19 section 2: a Codex session starts by its
// package's local launch group (SessionProvider.localLaunch), and each
// provider's bindings, take-over, serving, unbind and description are its
// package's lifecycle object (SessionProvider.lifecycle). The PTY manager and
// the launch bindings find both on the provider the registry holds for the
// session. A test that stands the registry in with providers of its own wraps
// its mock with withProviderPackageParts: the provider it hands out for the
// Codex id gets the Codex package's real group and lifecycle object, and the
// one for the Claude Code id the Claude Code package's lifecycle object, so a
// launch runs the same bodies through the test's own builder, hooks,
// telemetry and run screen as it did when those bodies were core's. A
// provider that names a part of its own keeps it.
//
// The parts are loaded at the test's top level (loadProviderPackageParts),
// not in the registry mock's factory: their imports reach the registry, and
// loading them while that mock is still being made would wait on itself.
//
//   vi.mock('../../../src/main/providers', async () => (await import('../../helpers/provider-package-parts')).withProviderPackageParts(await (FACTORY)()))
//   await (await import('../../helpers/provider-package-parts')).loadProviderPackageParts()
//
// A launch is the shared part and one harness part (SpawnOptions.harnessPart),
// checked by the session's package (SessionProvider.spawnPart). A stand-in
// provider has no part of its own, so it gets its package's contract (to fold
// the flat fields into a part, as the launch paths do), and its builder, which
// is the test's own and reads flat fields, is handed the flat view of the
// launch (flatLaunchView): what it records is what it always recorded.
import { vi } from 'vitest'
import type { ProviderLifecycle, ProviderLocalLaunch, ProviderSignInTab, SessionProvider, SpawnOptions, SpawnPartContract } from '../../src/main/providers/types'
import { flatLaunchView } from './flat-launch'

const loaded: {
  localLaunch?: ProviderLocalLaunch
  claudeLocalLaunch?: ProviderLocalLaunch
  lifecycle: Record<string, ProviderLifecycle | undefined>
  spawnPart: Record<string, SpawnPartContract | undefined>
  terminalTabEnv?: (settings: Readonly<Record<string, unknown>> | null, tab?: { readonly disableAutoMemory?: boolean }) => Record<string, string>
  terminalTabKeeps?: (env: Readonly<Record<string, string | undefined>>) => string[]
  claudeStart?: typeof import('../../src/main/providers/claude/start')
  /** Each package's own word for what a hook event means (SessionProvider.eventMeaning). */
  eventMeaning: Record<string, SessionProvider['eventMeaning']>
} = { lifecycle: {}, spawnPart: {}, eventMeaning: {} }

/** Load the packages' parts; at the test's top level, after its mocks. */
export async function loadProviderPackageParts(): Promise<void> {
  const codexLaunch = await import('../../src/main/providers/codex/local-launch')
  const codexLifecycle = await import('../../src/main/providers/codex/lifecycle')
  const claudeLifecycle = await import('../../src/main/providers/claude/lifecycle')
  loaded.localLaunch = codexLaunch.CODEX_LOCAL_LAUNCH
  loaded.claudeLocalLaunch = (await import('../../src/main/providers/claude/local-launch')).CLAUDE_LOCAL_LAUNCH
  loaded.lifecycle.codex = codexLifecycle.CODEX_LIFECYCLE as ProviderLifecycle
  loaded.lifecycle.claude = claudeLifecycle.CLAUDE_LIFECYCLE as ProviderLifecycle
  // The launch parts come from the real modules even where the test mocks the
  // package's spawn module (the mock stands in the builder, not the contract).
  const claudeSpawn = await vi.importActual<typeof import('../../src/main/providers/claude/spawn')>('../../src/main/providers/claude/spawn')
  const codexSpawn = await vi.importActual<typeof import('../../src/main/providers/codex/spawn')>('../../src/main/providers/codex/spawn')
  loaded.spawnPart.claude = claudeSpawn.CLAUDE_SPAWN_PART
  loaded.spawnPart.codex = codexSpawn.CODEX_SPAWN_PART
  loaded.terminalTabEnv = claudeSpawn.claudeTerminalTabEnv
  loaded.terminalTabKeeps = claudeSpawn.elevatedKeptVariables
  loaded.claudeStart = await import('../../src/main/providers/claude/start')
  loaded.eventMeaning.claude = (await import('../../src/main/providers/claude/events')).claudeEventMeaning
  loaded.eventMeaning.codex = (await import('../../src/main/providers/codex/events')).codexEventMeaning
}

function need<T>(part: T | undefined): T {
  if (!part) throw new Error('loadProviderPackageParts() was not awaited at the top of this test file')
  return part
}

const localLaunch: ProviderLocalLaunch = Object.freeze({ start: (request, core) => need(loaded.localLaunch).start(request, core) })
const claudeLocalLaunch: ProviderLocalLaunch = Object.freeze({
  prepare: (request, core) => need(loaded.claudeLocalLaunch?.prepare)(request, core),
  start: (request, core) => need(loaded.claudeLocalLaunch).start(request, core),
})

/** S2.7: the lifecycle object's optional members (its run part, tab facts and records), each handed on when the package has it. */
const OPTIONAL_MEMBERS = [
  'partLease', 'takePartLease', 'holdLease', 'holdHooks', 'forgetHooks', 'gatewayTokenMinted', 'gatewayTokenDropped', 'holdsGatewayToken',
  'hookTranscript', 'hookEvent', 'unbindTelemetry', 'isAsk', 'dropAsk', 'keptConversation', 'keptConversationSource', 'contextRollout',
  'conversationsOpenElsewhere', 'conversationHeldElsewhere', 'notIndexedKeys', 'factsForTest', 'keptRunReportsMoves',
  // S2.7, second part: the Claude Code run part's and tab slot's.
  'noteRunFolder', 'noteTranscript', 'openNotIndexedWindows', 'keepResumeTarget', 'resumeTarget', 'dropResumeTarget', 'takeResumeTarget',
  'conversationFile',
] as const satisfies ReadonlyArray<keyof ProviderLifecycle>

function lifecycleOf(id: string): ProviderLifecycle {
  const of = (): ProviderLifecycle => need(loaded.lifecycle[id])
  const optional = Object.fromEntries(OPTIONAL_MEMBERS.map((name) => [name, (...a: unknown[]) => (of()[name] as ((...b: unknown[]) => unknown) | undefined)?.(...a)]))
  return Object.freeze<ProviderLifecycle>({
    ...optional,
    bind: (binding, core) => of().bind(binding, core),
    keptAccount: (take) => of().keptAccount(take),
    takeOver: (take, proc, kept, launchCwd, core) => of().takeOver(take, proc, kept, launchCwd, core),
    serveUnseen: (kept, provider, resolvedCwd, core) => of().serveUnseen(kept, provider, resolvedCwd, core),
    unbind: (sessionId, core) => of().unbind(sessionId, core),
    describe: (sessionId, core) => of().describe(sessionId, core),
  })
}
/** The package's contract, resolved when a launch folds into it (the parts are loaded after the registry mock is made). */
function spawnPartOf(id: string): SpawnPartContract {
  const of = (): SpawnPartContract => need(loaded.spawnPart[id])
  return Object.freeze<SpawnPartContract>({
    get owner() { return of().owner },
    get keys() { return of().keys },
    get windowKeys() { return of().windowKeys },
    get requires() { return of().requires },
    parse: (raw, origin) => of().parse(raw, origin),
  })
}
/** The Claude Code package's own members around a start (providers/claude/start.ts). */
const claudeStart = {
  signInTabLine: (tab: ProviderSignInTab) => need(loaded.claudeStart).claudeSignInTabLine(tab),
  startWaits: (start: { resumeList: boolean }) => need(loaded.claudeStart).claudeStartWaits(start),
  startsWithoutShell: (settings: () => Readonly<Record<string, unknown>> | null) => need(loaded.claudeStart).claudeStartsWithoutShell(settings),
}
const eventMeaningOf = (id: string): NonNullable<SessionProvider['eventMeaning']> => (e) => need(loaded.eventMeaning[id])(e)
const PARTS: Record<string, Record<string, unknown>> = {
  codex: { localLaunch, lifecycle: lifecycleOf('codex'), spawnPart: spawnPartOf('codex'), recordedByRolloutBinder: true, eventMeaning: eventMeaningOf('codex') },
  claude: { localLaunch: claudeLocalLaunch, lifecycle: lifecycleOf('claude'), spawnPart: spawnPartOf('claude'), recordedByTranscriptBinder: true, primaryAccountByDefault: true, writesTokenFiles: true, takesAskMod: true, eventMeaning: eventMeaningOf('claude'), ...claudeStart },
}

/** The registry mock `mod`, with each package's parts on the provider it
 *  hands out for that package's id. A mock with one of the two lookups gets
 *  the other from it (the launch bindings ask tryGetProvider at every
 *  teardown since 2.1.3-beta.19 section 2): getProvider throws where
 *  tryGetProvider answers null. */
export function withProviderPackageParts<M extends object>(mod: M): M {
  const out: Record<string, unknown> = { ...(mod as Record<string, unknown>) }
  const get = out.getProvider
  const tryGet = out.tryGetProvider
  if (typeof tryGet !== 'function' && typeof get === 'function') {
    out.tryGetProvider = (id: unknown) => { try { return (get as (id: unknown) => unknown)(id) ?? null } catch { return null } }
  }
  if (typeof get !== 'function' && typeof tryGet === 'function') {
    out.getProvider = (id: unknown) => {
      const provider: unknown = (tryGet as (id: unknown) => unknown)(id)
      if (!provider) throw new Error(`no provider registered for "${String(id)}"`)
      return provider
    }
  }
  // What each package gives main of its own options rides on its launch part (harnessOptionsParts, earlierOptionFields).
  const optionsParts = () => ['claude', 'codex'].flatMap((id) => {
    const part = (loaded.spawnPart[id] as { options?: { earlierFields?: readonly string[] } } | undefined)?.options
    return part ? [[id, part] as const] : []
  })
  if (typeof out.harnessOptionsParts !== 'function') out.harnessOptionsParts = optionsParts
  // Every package's word for an event, for the Needs you rule (an event the session's own says nothing of).
  if (typeof out.providerMembers !== 'function') {
    out.providerMembers = (members: readonly string[]) => (members.includes('eventMeaning') ? ['claude', 'codex'].map((id) => ({ id, member: 'eventMeaning', call: eventMeaningOf(id) })) : [])
  }
  if (typeof out.earlierOptionFields !== 'function') out.earlierOptionFields = () => optionsParts().flatMap(([, part]) => part.earlierFields ?? [])
  // What a terminal tab carries and keeps through sudo (terminalTabEnvOf, terminalTabKeepsOf): a mock that names none
  // gets the Claude Code package's.
  if (typeof out.terminalTabEnvOf !== 'function') {
    out.terminalTabEnvOf = (settings: Readonly<Record<string, unknown>> | null, tab?: { readonly disableAutoMemory?: boolean }) => loaded.terminalTabEnv?.(settings, tab) ?? {}
  }
  if (typeof out.terminalTabKeepsOf !== 'function') {
    out.terminalTabKeepsOf = (env: Readonly<Record<string, string | undefined>>) => loaded.terminalTabKeeps?.(env) ?? []
  }
  for (const name of ['getProvider', 'tryGetProvider']) {
    const lookup = out[name]
    if (typeof lookup !== 'function') continue
    out[name] = (id: unknown, ...rest: unknown[]) => {
      const provider: unknown = (lookup as (...a: unknown[]) => unknown)(id, ...rest)
      const parts = typeof id === 'string' && Object.hasOwn(PARTS, id) ? PARTS[id] : undefined
      if (parts && provider && typeof provider === 'object') {
        // A provider with no part of its own is a stand-in: its builder is the
        // test's, and reads the flat fields (see the top of this file).
        const standIn = !('spawnPart' in provider)
        for (const [key, value] of Object.entries(parts)) {
          if (!(key in provider)) Object.defineProperty(provider, key, { value, configurable: true, enumerable: true, writable: true })
        }
        const build = (provider as { buildSpawnCommand?: unknown }).buildSpawnCommand
        if (standIn && typeof build === 'function' && !(build as { flatView?: boolean }).flatView) {
          const flat = Object.assign(
            (launch: SpawnOptions, ...rest: unknown[]) => (build as (...a: unknown[]) => unknown).call(provider, flatLaunchView(launch), ...rest),
            { flatView: true },
          )
          Object.defineProperty(provider, 'buildSpawnCommand', { value: flat, configurable: true, enumerable: true, writable: true })
        }
      }
      return provider
    }
  }
  return out as M
}
