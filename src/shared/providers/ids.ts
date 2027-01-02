// WP1 provider core: provider ids and the opaque application-generated ids
// used for identities, groups, provider accounts and auth realms (design 5).
//
// Every id is validated before it is used in a path; file-system directory
// names are never derived from an email, display name or provider subject.
import type { ProviderId } from '../types'
import { stripSpoofableText } from '../safe-text'
export type { ProviderId } from '../types'

/** Every provider id, in display order. Exhaustive BY CONSTRUCTION: the map
 *  is keyed by `ProviderId`, so widening that union without listing the new id
 *  here is a compile error rather than a silent omission from `isProviderId`,
 *  `listProviderPackages()` and the composition roots. */
const PROVIDER_ID_ORDER: Readonly<Record<ProviderId, number>> = { claude: 0, codex: 1 }
export const PROVIDER_IDS: readonly ProviderId[] =
  (Object.keys(PROVIDER_ID_ORDER) as ProviderId[]).sort((a, b) => PROVIDER_ID_ORDER[a] - PROVIDER_ID_ORDER[b])

/** The provider a session runs when what started it names none: a config or
 *  a tab saved before the app had a second provider (SpawnOptions.provider's
 *  default, src/main/providers/types.ts). New code reads the default here.
 *  The older places that write the name in place are the ones the
 *  provider-name ratchet counts as defaulted ids; they move here as they
 *  are burned down. */
export const DEFAULT_PROVIDER_ID: ProviderId = 'claude'

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value)
}

/** The one question of an assistant this version does not have (2.1.3-beta.43):
 *  the id an entry names that this version does not know, as written, or
 *  undefined. An entry that names none (absent, null or empty) is a Claude
 *  entry, as before. A newer version of the app may have added the id, so what
 *  names it is left alone: shown by its own name, never started, never taken
 *  for an assistant of this version, and written back as it was read. */
export function unknownAssistantOf(provider: unknown): string | undefined {
  if (provider === undefined || provider === null || provider === '' || isProviderId(provider)) return undefined
  return String(provider)
}

/** The same question for an entry that would start something: a Terminal only
 *  entry is a terminal whatever it names, and starts as one. */
export function unavailableAssistantOf(entry: { provider?: unknown; shellOnly?: boolean } | null | undefined): string | undefined {
  return entry && entry.shellOnly !== true ? unknownAssistantOf(entry.provider) : undefined
}

/** An unknown assistant's id as it is shown: cleaned and cut. */
export function unknownAssistantName(id: string): string {
  return stripSpoofableText(id, 60).trim() || 'that assistant'
}

/** The tag such an entry wears, and the one sentence of it, in its tab, its
 *  config row and at a start that is refused. */
export const UNAVAILABLE_ASSISTANT_TAG = 'Not available'
export function unavailableAssistantMessage(id: string, what: 'session' | 'account' = 'session'): string {
  return `This version of the app does not have ${unknownAssistantName(id)}. Update the app to use this ${what}.`
}

/** Opaque id prefixes. The prefix names the record kind so a mismatched
 *  binding (an identity id where an account id is expected) is rejected by
 *  shape, before any lookup (WP1.42). */
export const ID_PREFIX = {
  identity: 'idn',
  group: 'grp',
  account: 'acct',
  realm: 'realm',
} as const
export type OpaqueIdKind = keyof typeof ID_PREFIX

// <prefix>-<16..64 lowercase hex chars>. Lowercase hex only: no user or
// provider-controlled string can ever satisfy it by accident, and it is safe
// as a directory name on every supported file system.
// Built from ID_PREFIX so a new kind cannot be added to the map above and
// then be rejected at runtime by a pattern nobody remembered to widen.
const OPAQUE_ID_RE = new RegExp('^(' + Object.values(ID_PREFIX).join('|') + ')-[0-9a-f]{16,64}$')

export function isOpaqueId(value: unknown, kind?: OpaqueIdKind): boolean {
  if (typeof value !== 'string' || !OPAQUE_ID_RE.test(value)) return false
  return kind ? value.startsWith(`${ID_PREFIX[kind]}-`) : true
}

/** Build an id from application-generated randomness (never from user data). */
export function makeOpaqueId(kind: OpaqueIdKind, hex: string): string {
  const id = `${ID_PREFIX[kind]}-${hex}`
  if (!isOpaqueId(id, kind)) throw new Error(`makeOpaqueId(${kind}): randomness must be 16..64 lowercase hex chars`)
  return id
}
