// An assistant's own options on a config and on a saved tab: where they are,
// and the one pair of functions that reads and writes them. An assistant whose
// package names a field of its own (Claude Code and Codex do, the fields they
// have always had) keeps them there; every other keeps them in
// `harnessOptions`, under its id. The entries of that slot are written one at a
// time, so another assistant's, one this version does not have included, stays
// as it was read.

/** Options by assistant id, for the assistants with no field of their own. */
export type HarnessOptions = Readonly<Record<string, unknown>>

const slotOf = (record: object | undefined): HarnessOptions | undefined => {
  const slot = (record as { harnessOptions?: unknown } | undefined)?.harnessOptions
  return slot && typeof slot === 'object' && !Array.isArray(slot) ? (slot as HarnessOptions) : undefined
}

/** What `record` holds as the options of the assistant `id`, as it is; `field`: the one its package names, when it names one. */
export function readOptions<T = Record<string, unknown>>(record: object | undefined, id: string, field: string | undefined): T | undefined {
  if (field !== undefined) return (record as Record<string, unknown> | undefined)?.[field] as T | undefined
  const slot = slotOf(record)
  return slot && Object.hasOwn(slot, id) ? (slot[id] as T) : undefined
}

/** The slot with the entry of the assistant `id` alone, as a start carries it; nothing when `record` holds none for it. */
export function ownEntry(record: object | undefined, id: string): { harnessOptions?: HarnessOptions } {
  const entry = readOptions<unknown>(record, id, undefined)
  return entry === undefined ? {} : { harnessOptions: { [id]: entry } }
}

/**
 * The change to `record` that makes `options` the options of the assistant
 * `id`. A named field is written as given, so it is present even when it holds
 * nothing. In the slot, no options is no entry, and a slot with no entry left
 * is no slot.
 */
export function writeOptions(record: object | undefined, id: string, field: string | undefined, options: unknown): Record<string, unknown> {
  if (field !== undefined) return { [field]: options }
  const slot = slotOf(record)
  if (options === undefined && !(slot && Object.hasOwn(slot, id))) return {}
  const next: Record<string, unknown> = { ...slot }
  if (options === undefined) delete next[id]
  else next[id] = options
  return { harnessOptions: Object.keys(next).length > 0 ? next : undefined }
}
