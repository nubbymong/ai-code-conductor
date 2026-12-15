// The launch part of a harness (the harness definition, SpawnOptions split).
// Provider-neutral and light on imports (zod and types), so a package takes it
// without the registry; the two functions that read the registry are
// core/spawn-part.ts.
//
// A launch is two things: what every harness shares (SpawnShared, the keys
// below) and the one field the harness's own part rides in (SpawnOptions.
// harnessPart). The core reads the first and never the second: the session's
// own package parses its part (SessionProvider.spawnPart), refuses a field that
// is not its own by name, and refuses a field the app builds itself when the
// window sent it. Nothing here names a harness; a harness gives its schema and
// its keys through defineSpawnPart.
//
// The window still sends today's flat request (PR 3 changes neither the window
// nor the saved data). foldFlatSpawn is the one adapter that turns flat fields
// into a launch (the shared fields and the part), and requestPartProblems is
// the door's check of the part (core/spawn-part.ts): each registered harness's
// own fields, picked from the flat request, parsed by that harness.
import { z } from 'zod'
import type { SpawnOptions, SpawnPartContract, SpawnPartOrigin, SpawnPartParsed, SpawnShared } from './types'

/** Exactly the keys of the shared part of a launch (tests/unit/main/
 *  spawn-parts.test.ts holds the list). A key a harness alone reads is not one
 *  of these: it is in that harness's part. */
export const SPAWN_SHARED_KEYS = [
  'sessionId', 'provider', 'cwd', 'cols', 'rows', 'ssh', 'shellOnly', 'elevated', 'fullyQualifiedLookup', 'signIn',
  'terminalSecret', 'commandSecrets', 'configLabel', 'useResumePicker', 'model', 'effortLevel', 'hostColorScheme', 'askPrompt',
] as const satisfies readonly (keyof SpawnShared)[]

type AssertTrue<T extends true> = T
/** A compile error when a key of SpawnShared is missing from SPAWN_SHARED_KEYS. */
export type SpawnSharedKeysComplete = AssertTrue<[Exclude<keyof SpawnShared, (typeof SPAWN_SHARED_KEYS)[number]>] extends [never] ? true : false>

const SHARED = new Set<string>(SPAWN_SHARED_KEYS)

/** What a harness gives to say what its launch part is. */
export interface SpawnPartDefinition {
  /** The harness's name in a refusal ("Claude Code"). */
  readonly owner: string
  /** The fields the window may send, and the schema each is held to. */
  readonly window: z.ZodObject
  /** The fields the app builds itself (never from the window). */
  readonly mainKeys: readonly string[]
  /** The window fields a launch of this harness cannot start without. */
  readonly requires?: readonly string[]
}

const quoted = (names: readonly string[]): string => names.map((n) => `"${n}"`).join(', ')

/** A harness's part contract. The parse:
 *  - nothing given is an empty part;
 *  - a field that is not one of the harness's own is refused, by name;
 *  - from the window, a field the app builds itself is refused, by name, and
 *    each value that is kept is held to the harness's schema;
 *  - from main, the fields are the app's own and are taken as they are. */
export function defineSpawnPart<P extends object>(def: SpawnPartDefinition): SpawnPartContract<P> {
  const windowKeys = Object.keys(def.window.shape)
  const keys = [...windowKeys, ...def.mainKeys]
  const refuse = (refused: string[], message: string): SpawnPartParsed<P> => ({ ok: false, refused, message })
  return {
    owner: def.owner,
    keys,
    windowKeys,
    requires: def.requires ?? [],
    parse(raw: unknown, origin: SpawnPartOrigin = 'main'): SpawnPartParsed<P> {
      if (raw === undefined || raw === null) return { ok: true, part: {} as P }
      if (typeof raw !== 'object' || Array.isArray(raw)) return refuse([], `the ${def.owner} launch part must be an object`)
      const given = Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== undefined)
      const foreign = given.map(([k]) => k).filter((k) => !keys.includes(k))
      if (foreign.length) return refuse(foreign, `${quoted(foreign)} ${foreign.length === 1 ? 'is' : 'are'} not ${def.owner} launch ${foreign.length === 1 ? 'field' : 'fields'}`)
      if (origin === 'window') {
        const appOwn = given.map(([k]) => k).filter((k) => !windowKeys.includes(k))
        if (appOwn.length) return refuse(appOwn, `${quoted(appOwn)} ${appOwn.length === 1 ? 'is' : 'are'} set by the app, never by the window`)
        const checked = def.window.safeParse(Object.fromEntries(given))
        if (!checked.success) {
          const refused = [...new Set(checked.error.issues.map((i) => String(i.path[0] ?? '')).filter(Boolean))]
          return refuse(refused, checked.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)).join('; '))
        }
        return { ok: true, part: checked.data as P }
      }
      return { ok: true, part: Object.fromEntries(given) as P }
    },
  }
}

/** The fields of a flat request that a harness's window may send (the window's
 *  part of the request, as the harness names it). */
export function windowPartOf(contract: SpawnPartContract, flat: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of contract.windowKeys) if (flat[k] !== undefined) out[k] = flat[k]
  return out
}

/** The one adapter for today's flat fields: the shared keys of `flat` stay where
 *  they are, the keys of `contract` become the launch's part, and a key that is
 *  neither is dropped. The part is not checked here (the door checked the
 *  window's, and main builds the rest). */
export function foldFlatSpawn(contract: SpawnPartContract, flat: object): SpawnOptions {
  const shared: Record<string, unknown> = {}
  const part: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(flat)) {
    if (SHARED.has(k)) shared[k] = v
    else if (v !== undefined && contract.keys.includes(k)) part[k] = v
  }
  return { ...shared, harnessPart: part } as unknown as SpawnOptions
}
