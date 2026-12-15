// A builder test that still speaks in today's flat fields.
//
// A launch is the shared part and one harness part (SpawnOptions.harnessPart,
// src/main/providers/spawn-part.ts). Main folds the flat fields it has read
// into that shape in one place (foldFlatSpawn); these two functions do the same
// for a test, so each case keeps the fields it always named and every assertion
// is unchanged. They name no provider: the caller hands over the provider's own
// contract, builder or instance.
import { foldFlatSpawn } from '../../src/main/providers/spawn-part'
import type { SessionProvider, SpawnOptions, SpawnPartContract, SpawnShared } from '../../src/main/providers/types'

type Env = Readonly<Record<string, string>>
/** A test's flat fields, as the one adapter takes them (a test names what it needs; the adapter's typing is the app's). */
type Flat = SpawnShared & Readonly<Record<string, unknown>>

/** A builder of the launch line that takes the flat fields: the part's keys
 *  are folded into `harnessPart` first. `terminalEnvOf`, when given, is what the
 *  caller (pty-manager) does for a shell: the variables a terminal tab carries,
 *  read from the same fields. */
export function flatLaunch<R>(
  contract: SpawnPartContract,
  build: (launch: SpawnOptions, source?: NodeJS.ProcessEnv, terminalEnv?: Env) => R,
  terminalEnvOf?: (flat: Record<string, unknown>) => Record<string, string>,
): (flat: object, source?: NodeJS.ProcessEnv, terminalEnv?: Env) => R {
  return (flat, source, terminalEnv) => build(
    foldFlatSpawn(contract, flat as Flat),
    source,
    terminalEnv ?? (terminalEnvOf && (flat as { shellOnly?: boolean }).shellOnly === true ? terminalEnvOf(flat as Record<string, unknown>) : undefined),
  )
}

/** A provider's builder, called as pty-manager calls it: the flat fields folded
 *  by the provider's own contract, and, for a shell, the variables the provider
 *  says a terminal tab carries (SessionProvider.terminalTabEnv). */
export function flatBuild(provider: SessionProvider, flat: object, terminalEnv?: Env) {
  const shell = (flat as { shellOnly?: boolean }).shellOnly === true
  return provider.buildSpawnCommand(
    foldFlatSpawn(provider.spawnPart, flat as Flat),
    terminalEnv ?? (shell ? provider.terminalTabEnv?.(flat as Record<string, unknown>) : undefined),
  )
}

/** What a stand-in builder reads: the launch as the flat fields it was folded
 *  from (the shared part and the harness's part side by side), so a test that
 *  records or inspects what a launch asked its builder for keeps its
 *  assertions. The shape a real builder is given is the folded one; only a
 *  test's own double is handed this view. */
export function flatLaunchView(launch: SpawnOptions): Record<string, unknown> {
  const { harnessPart, ...shared } = launch
  return { ...shared, ...(harnessPart && typeof harnessPart === 'object' ? harnessPart as Record<string, unknown> : {}) }
}

/** A test's own builder (a stand-in that reads flat fields), made to take the
 *  folded launch a launch path hands a builder. */
export function standInBuilder<R>(read: (flat: Record<string, unknown>, ...rest: unknown[]) => R): (launch: SpawnOptions, ...rest: unknown[]) => R {
  return (launch, ...rest) => read(flatLaunchView(launch), ...rest)
}
