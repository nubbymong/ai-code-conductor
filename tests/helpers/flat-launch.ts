// A builder test that still speaks in today's flat fields.
//
// A launch is the shared part and one harness part (SpawnOptions.harnessPart,
// src/main/providers/spawn-part.ts). Main folds the flat fields it has read
// into that shape in one place (foldFlatSpawn); these functions do the same
// for a test, so each case keeps the fields it always named and every assertion
// is unchanged. A terminal tab (shellOnly) is no session: its shell is built by
// terminal-tab.ts from what a provider says every tab carries, as pty-manager
// builds it. They name no provider: the caller hands over the provider's own
// contract, builder or instance, and its terminal tab members.
import { buildTerminalShell, type TerminalShellOptions } from '../../src/main/terminal-tab'
import { foldFlatSpawn } from '../../src/main/providers/spawn-part'
import type { SessionProvider, SpawnOptions, SpawnPartContract, SpawnShared } from '../../src/main/providers/types'

/** A test's flat fields, as the one adapter takes them (a test names what it needs; the adapter's typing is the app's). */
type Flat = SpawnShared & Readonly<Record<string, unknown>>
type Built = { cmd: string; args: string[]; env: Record<string, string> }
/** What a provider offers a terminal tab (SessionProvider). */
export type TabMembers = Pick<SessionProvider, 'terminalTabEnv' | 'terminalTabKeeps' | 'signInTabPath'>

/** A terminal tab's shell, as pty-manager builds it: the variables the provider
 *  says every tab carries, read from the same flat fields. */
export function flatTerminalTab(tab: TabMembers, flat: object, source?: NodeJS.ProcessEnv): Built {
  const f = flat as Record<string, unknown>
  return buildTerminalShell(flat as TerminalShellOptions, {
    env: tab.terminalTabEnv?.(f, { disableAutoMemory: f.disableAutoMemory === true }) ?? {},
    keeps: (env) => tab.terminalTabKeeps?.(env) ?? [],
    signInPath: (from, platform) => tab.signInTabPath?.(from, platform) ?? null,
  }, source)
}

/** A builder of the launch line that takes the flat fields: the part's keys
 *  are folded into `harnessPart` first. A shell is a terminal tab, built from
 *  `tab` (flatTerminalTab). */
export function flatLaunch(
  contract: SpawnPartContract,
  build: (launch: SpawnOptions, source?: NodeJS.ProcessEnv) => Built,
  tab?: TabMembers,
): (flat: object, source?: NodeJS.ProcessEnv) => Built {
  return (flat, source) => (tab && (flat as { shellOnly?: boolean }).shellOnly === true
    ? flatTerminalTab(tab, flat, source)
    : build(foldFlatSpawn(contract, flat as Flat), source))
}

/** A provider's builder, called as pty-manager calls it: the flat fields folded
 *  by the provider's own contract; a shell is a terminal tab (flatTerminalTab). */
export function flatBuild(provider: SessionProvider, flat: object) {
  if ((flat as { shellOnly?: boolean }).shellOnly === true) return flatTerminalTab(provider, flat)
  return provider.buildSpawnCommand(foldFlatSpawn(provider.spawnPart, flat as Flat))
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
