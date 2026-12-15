// The two things about a harness's launch part that need the registry (the
// part itself, its parse and the adapter are ../spawn-part.ts).
import type { ProviderId } from '../../../shared/providers'
import { PROVIDER_IDS } from '../../../shared/providers'
import type { SpawnPartContract } from '../types'
import { providerMembers, tryGetProvider } from './registry'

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

/** The variables a terminal tab carries: every registered provider that offers
 *  terminalTabEnv, asked in the registry's order, merged (a later one wins a
 *  name two give). A terminal tab starts no harness, so its launch names none. */
export function terminalTabEnvOf(settings: Readonly<Record<string, unknown>> | null): Record<string, string> {
  const env: Record<string, string> = {}
  for (const { call } of providerMembers(['terminalTabEnv'])) Object.assign(env, call(settings))
  return env
}
