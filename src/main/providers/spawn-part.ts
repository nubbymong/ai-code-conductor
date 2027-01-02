// The launch part of a harness (the harness definition, SpawnOptions split).
// Provider-neutral and light on imports (zod and types), so a package takes it
// without the registry; what reads the registry, and the types of a harness's
// own options part, are core/spawn-part.ts.
//
// A launch is two things: what every harness shares (SpawnShared, the keys
// below) and the one field the harness's own part rides in (SpawnOptions.
// harnessPart). The core reads the first and never the second: the session's
// own package parses its part (SessionProvider.spawnPart), refuses a field that
// is not its own by name, and, for a part that is not the app's own, refuses a
// field the app builds itself by name. (The door never hands it such a field:
// it picks only the keys the window may send, so a request's app-only key is
// left out, never refused. What keeps the window from setting one is that main
// builds the part from its own values; a key the request shares by name, as a
// restored tab's resume target does, is held by the shared schema and worked
// out again by main.)
// Nothing here names a harness; a harness gives its schema and its keys through
// defineSpawnPart.
//
// The window still sends today's flat request (PR 3 changes neither the window
// nor the saved data). foldFlatSpawn is the one adapter that turns flat fields
// into a launch (the shared fields and the part), and requestPartProblems is
// the door's check of the part (core/spawn-part.ts, with windowPartOf): each
// registered harness's own fields, picked from the flat request, parsed by that
// harness.
import { z } from 'zod'
import type { SpawnOptions, SpawnPartContract, SpawnPartOrigin, SpawnPartParsed, SpawnShared } from './types'
import type { HarnessOptionsPart, SpawnPartWithOptions } from './core'

/** Exactly the keys of the shared part of a launch (tests/unit/main/
 *  spawn-parts.test.ts holds the list). A key a harness alone reads is not one
 *  of these: it is in that harness's part. */
export const SPAWN_SHARED_KEYS = [
  'sessionId', 'provider', 'cwd', 'cols', 'rows', 'ssh', 'configLabel', 'useResumePicker', 'model', 'effortLevel',
  'hostColorScheme', 'askPrompt',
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
  /** What main keeps of the harness's own options and holds them to. */
  readonly options?: HarnessOptionsPart
  /** The schema of the harness's entry of a start's slot, for one that keeps its options there (harnessOptions). */
  readonly entry?: z.ZodType<object>
}

const quoted = (names: readonly string[]): string => names.map((n) => `"${n}"`).join(', ')

/** A harness's check of its entry of the slot. A refusal names the field by its
 *  path and the rule it breaks; a name that is not a plain word is left out of
 *  the path, and a field the schema does not take is not named. */
const entryCheck = (schema: z.ZodType<object>) => (entry: object, at: string): SpawnPartParsed<object> => {
  const checked = schema.safeParse(entry)
  if (checked.success) return { ok: true, part: checked.data }
  const named = (p: PropertyKey): string => (typeof p === 'number' || (typeof p === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(p)) ? String(p) : '?')
  const message = checked.error.issues
    .map((i) => `${[at, ...i.path.map(named)].join('.')}: ${i.code === 'unrecognized_keys' ? 'holds a field it does not take' : i.message}`)
    .join('; ')
  return { ok: false, refused: [], message }
}

/** A harness's part contract. The parse:
 *  - nothing given is an empty part;
 *  - a field that is not one of the harness's own is refused, by name;
 *  - unless the caller says the part is the app's own ('main'), a field the app
 *    builds itself is refused, by name, and each value that is kept is held to
 *    the harness's schema. The origin is required, and anything but 'main' is
 *    held to the strict check, so a caller that leaves it out is never given
 *    the unchecked one;
 *  - from main, the fields are the app's own and are taken as they are. */
export function defineSpawnPart<P extends object>(def: SpawnPartDefinition): SpawnPartWithOptions<P> {
  const windowKeys = Object.keys(def.window.shape)
  const keys = [...windowKeys, ...def.mainKeys]
  const refuse = (refused: string[], message: string): SpawnPartParsed<P> => ({ ok: false, refused, message })
  return {
    owner: def.owner,
    keys,
    windowKeys,
    requires: def.requires ?? [],
    ...(def.options ? { options: def.options } : {}),
    ...(def.entry ? { parseEntry: entryCheck(def.entry) } : {}),
    parse(raw: unknown, origin: SpawnPartOrigin): SpawnPartParsed<P> {
      if (raw === undefined || raw === null) return { ok: true, part: {} as P }
      if (typeof raw !== 'object' || Array.isArray(raw)) return refuse([], `the ${def.owner} launch part must be an object`)
      const given = Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== undefined)
      const foreign = given.map(([k]) => k).filter((k) => !keys.includes(k))
      if (foreign.length) return refuse(foreign, `${quoted(foreign)} ${foreign.length === 1 ? 'is' : 'are'} not ${def.owner} launch ${foreign.length === 1 ? 'field' : 'fields'}`)
      if (origin !== 'main') {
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

/** The one adapter for today's flat fields: the shared keys of `flat` stay where
 *  they are, the keys of `contract` become the launch's part, and a key that is
 *  neither is dropped. The part is not checked here (the door checked the
 *  window's, and main builds the rest). The shared keys are typed (SpawnShared),
 *  so a wrong type or a missing session id fails the compile as it did when the
 *  caller built a SpawnOptions itself; the harness's keys ride beside them
 *  untyped, because each harness names its own. */
export function foldFlatSpawn(contract: SpawnPartContract, flat: SpawnShared & Readonly<Record<string, unknown>>): SpawnOptions {
  const shared: Record<string, unknown> = {}
  const part: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(flat)) {
    if (SHARED.has(k)) shared[k] = v
    else if (v !== undefined && contract.keys.includes(k)) part[k] = v
  }
  return { ...shared, harnessPart: part } as unknown as SpawnOptions
}
