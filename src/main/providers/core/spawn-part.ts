// What reads the registry about a harness's launch part, and the types of the
// harness's own options part, which rides on it (the launch part itself, its
// parse and the adapter are ../spawn-part.ts).
import type { ClaudeLaunchHost } from '../../../shared/extra-args'
import type { ProviderId } from '../../../shared/providers'
import { PROVIDER_IDS } from '../../../shared/providers'
import type { SpawnPartContract } from '../types'
import { providerMembers, tryGetProvider } from './registry'

/** What the spawn's door knows of the launch for the extra CLI arguments
 *  rule: the kind of machine it
 *  runs on (`host`: the door resolves it before this step, as the launch
 *  does), and where to say why saved arguments were left out (`extraArgsLeftOut`,
 *  the rule's own reason; the door hands it to the tab, S34). */
export interface RestoredSpawnLaunch {
  readonly host?: ClaudeLaunchHost
  readonly extraArgsLeftOut?: (why: string) => void
}

/** What a harness gives main of its own options: where a config and a saved
 *  tab keep them, the fields an earlier version saved beside a record's others,
 *  and the checks of what a tab brought back asks with
 *  (sanitize-restored-spawn-options.ts, which floors or drops and never
 *  widens). It rides on the harness's launch part. */
export interface HarnessOptionsPart {
  readonly field: string
  /** Moved into the options of a record of this harness, and dropped from every record of a harness the app has. */
  readonly earlierFields?: readonly string[]
  /** Its options object in the request (a copy). `own`: the start is this harness's. */
  readonly restoredOptions?: (request: Record<string, any>, own: boolean, log: (msg: string) => void) => void
  /** Its fields beside that object, checked after every harness's object is. */
  readonly restoredFields?: (request: Record<string, any>, log: (msg: string) => void, launch: RestoredSpawnLaunch) => void
}

/** A launch part contract with the harness's options part, where it gives one. */
export type SpawnPartWithOptions<P extends object = object> = SpawnPartContract<P> & { readonly options?: HarnessOptionsPart }

/** The fields of a flat request that a harness's window may send (the window's
 *  part of the request, as the harness names it). */
export function windowPartOf(contract: SpawnPartContract, flat: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of contract.windowKeys) if (flat[k] !== undefined) out[k] = flat[k]
  return out
}

/** The door's check of a request's harness part: for each registered harness,
 *  the fields it owns are picked from the flat request and parsed by that
 *  harness (a harness that is not registered owns none). The harnesses are
 *  walked in the registry's own order (PROVIDER_IDS, as providerMembers walks
 *  them), so opening the id changes the two together. The session's own
 *  harness is also asked for the fields it cannot start without. Empty when the
 *  request is fine. */
export function requestPartProblems(request: unknown, sessionProvider: ProviderId): string[] {
  if (request === null || typeof request !== 'object') return []
  const flat = request as Record<string, unknown>
  const problems: string[] = []
  for (const id of PROVIDER_IDS) {
    const contract = tryGetProvider(id)?.spawnPart
    if (!contract) continue
    const picked = windowPartOf(contract, flat)
    const parsed = contract.parse(picked, 'window')
    if (!parsed.ok) problems.push(parsed.message)
    else if (id === sessionProvider) for (const k of contract.requires) if (picked[k] === undefined) problems.push(`${k} required when provider is "${id}"`)
  }
  return problems
}

/** Each registered harness's part for its own options, in the registry's order. */
export function harnessOptionsParts(): Array<readonly [ProviderId, HarnessOptionsPart]> {
  return PROVIDER_IDS.flatMap((id) => {
    const part = (tryGetProvider(id)?.spawnPart as SpawnPartWithOptions | undefined)?.options
    return part ? [[id, part] as const] : []
  })
}

/** The fields an earlier version saved beside a record's others, which a harness now keeps in its options. */
export function earlierOptionFields(): readonly string[] {
  return harnessOptionsParts().flatMap(([, part]) => part.earlierFields ?? [])
}

/** The variables a terminal tab carries: every registered provider that offers
 *  terminalTabEnv, asked in the registry's order, merged (a later one wins a
 *  name two give). A terminal tab starts no harness, so its shell names none. */
export function terminalTabEnvOf(settings: Readonly<Record<string, unknown>> | null, tab?: { readonly disableAutoMemory?: boolean }): Record<string, string> {
  const env: Record<string, string> = {}
  for (const { call } of providerMembers(['terminalTabEnv'])) Object.assign(env, call(settings, tab))
  return env
}

/** The NAME=value words an elevated terminal tab keeps through sudo: every
 *  registered provider that offers terminalTabKeeps, in the registry's order. */
export function terminalTabKeepsOf(env: Readonly<Record<string, string | undefined>>): string[] {
  return providerMembers(['terminalTabKeeps']).flatMap(({ call }) => call(env))
}
