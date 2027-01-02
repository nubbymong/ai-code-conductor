// What reads the registry about a harness's launch part, and the types of the
// harness's own options part, which rides on it (the launch part itself, its
// parse and the adapter are ../spawn-part.ts).
import type { ClaudeLaunchHost } from '../../../shared/extra-args'
import type { ProviderId } from '../../../shared/providers'
import { PROVIDER_IDS } from '../../../shared/providers'
import type { HarnessOptions } from '../../../shared/providers/options'
import type { SpawnPartContract, SpawnPartParsed } from '../types'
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
  /** The field its options are kept in. None: they are kept in the slot (harnessOptions), under its id. */
  readonly field?: string
  /** Moved into the options of a record of this harness, and dropped from every record of a harness the app has. */
  readonly earlierFields?: readonly string[]
  /** Its options object in the request (a copy). `own`: the start is this harness's. What a harness that keeps its
   *  options in the slot leaves of its entry must pass the door's own rule too (slotEntryProblem), or the tab does not start. */
  readonly restoredOptions?: (request: Record<string, any>, own: boolean, log: (msg: string) => void) => void
  /** Its fields beside that object, checked after every harness's object is. */
  readonly restoredFields?: (request: Record<string, any>, log: (msg: string) => void, launch: RestoredSpawnLaunch) => void
  /** The request as its launch can run it: what it asks that the harness cannot
   *  run is left out, never widened, and `say` logs why. Asked of a start of
   *  this harness once the door has taken the request. */
  readonly runnable?: <T extends object>(request: T, say: (why: string) => void) => T
  /** What a start is noted as for the window (the tab's record of the choice it
   *  was started with), from the request as launched; undefined: nothing. */
  readonly launchedChoice?: (request: object) => object | undefined
}

/** A launch part contract with the harness's options part, where it gives one,
 *  and, for a harness that keeps its options in the slot, the check of its
 *  entry of a start (`at` names the entry in a refusal). */
export type SpawnPartWithOptions<P extends object = object> = SpawnPartContract<P> & {
  readonly options?: HarnessOptionsPart
  readonly parseEntry?: (entry: object, at: string) => SpawnPartParsed<object>
}

/** The limits of a start's entry of the slot: how many levels of objects and
 *  lists it may have (the entry is the first), and how big it may be (the
 *  characters of its names and text, and one for each value). */
export const SLOT_ENTRY_LIMITS = { levels: 5, size: 16_384 } as const

/** Why the door does not take an entry. It never holds a name or a value of it. */
class NotTaken extends Error {}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object') return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** A copy of `value` as plain data: objects, lists, text, finite numbers, true,
 *  false, null and nothing, under names no object already has, within
 *  SLOT_ENTRY_LIMITS (`room`: what is left of the size). Throws NotTaken. */
function plainCopy(value: unknown, level: number, room: { left: number }): unknown {
  const take = (n: number): void => {
    room.left -= n
    if (room.left < 0) throw new NotTaken(`is bigger than ${SLOT_ENTRY_LIMITS.size} characters`)
  }
  take(typeof value === 'string' ? value.length + 1 : 1)
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return value
  const list = Array.isArray(value)
  if (!list && !isPlainObject(value)) throw new NotTaken('holds something that is not plain data')
  if (level > SLOT_ENTRY_LIMITS.levels) throw new NotTaken(`is nested deeper than ${SLOT_ENTRY_LIMITS.levels} levels`)
  const read = (key: string | number): unknown => {
    const held = Object.getOwnPropertyDescriptor(value as object, key)
    if (held && !('value' in held)) throw new NotTaken('holds something that is not plain data')
    return plainCopy(held?.value, level + 1, room)
  }
  if (list) {
    // One at a time: a list that only says it is long is refused, never built.
    const out: unknown[] = []
    for (let i = 0; i < (value as unknown[]).length; i++) out.push(read(i))
    return out
  }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value as object)) {
    if (key === 'prototype' || key in Object.prototype) throw new NotTaken('holds a name every object already has')
    take(key.length)
    out[key] = read(key)
  }
  return out
}

/** The door's own rule for an entry of a start's slot, before its package is
 *  asked: a copy of the entry as plain data, or the rule it breaks (never a
 *  name or a value of it). */
function takenEntry(entry: unknown): { readonly copy: object } | { readonly why: string } {
  if (!isPlainObject(entry)) return { why: 'must be a plain object' }
  try {
    return { copy: plainCopy(entry, 1, { left: SLOT_ENTRY_LIMITS.size }) as object }
  } catch (err) {
    if (!(err instanceof NotTaken)) throw err
    return { why: err.message }
  }
}

/** Why the door does not take `entry` as an entry of a start's slot, whatever
 *  its package would make of it; undefined: the door's rule is met. */
export function slotEntryProblem(entry: unknown): string | undefined {
  const taken = takenEntry(entry)
  return 'why' in taken ? taken.why : undefined
}

/** The door's check of a start's slot (harnessOptions): nothing, or one entry,
 *  of the start's own harness, whose package keeps its options there and holds
 *  it to its own rules. `answered` is what the package made of it, and is what
 *  the start goes on with. A problem names the field and the rule, never a
 *  value, and only the start's own id is ever looked up or written. */
export function requestSlot(request: unknown, sessionProvider: ProviderId): { readonly problem?: string; readonly answered?: HarnessOptions } {
  const given: unknown = (request as { harnessOptions?: unknown } | null | undefined)?.harnessOptions
  if (given === undefined) return {}
  const refused = (why: string) => ({ problem: `harnessOptions: ${why}` })
  if (!isPlainObject(given)) return refused('must be a plain object')
  const names = Object.keys(given)
  if (names.length === 0) return {}
  if (names.length > 1) return refused('holds more than one entry')
  if (names[0] !== sessionProvider) return refused('holds an entry that is not of the assistant this start names')
  const parseEntry = (tryGetProvider(sessionProvider)?.spawnPart as SpawnPartWithOptions | undefined)?.parseEntry
  if (!parseEntry) return refused('the assistant this start names takes no entry')
  const at = `harnessOptions.${sessionProvider}`
  const taken = takenEntry(Object.getOwnPropertyDescriptor(given, sessionProvider)?.value)
  if ('why' in taken) return { problem: `${at}: ${taken.why}` }
  const parsed = parseEntry(taken.copy, at)
  return parsed.ok ? { answered: { [sessionProvider]: parsed.part } } : { problem: parsed.message }
}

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

/** The harness's part for its own options, where it is registered and gives one. */
export function harnessOptionsPartOf(id: ProviderId): HarnessOptionsPart | undefined {
  return (tryGetProvider(id)?.spawnPart as SpawnPartWithOptions | undefined)?.options
}

/** Each registered harness's part for its own options, in the registry's order. */
export function harnessOptionsParts(): Array<readonly [ProviderId, HarnessOptionsPart]> {
  return PROVIDER_IDS.flatMap((id) => {
    const part = harnessOptionsPartOf(id)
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
