/** An object made by a literal or Object.create(null): no class, no Date. */
function isPlainObject(o: object): boolean {
  const proto = Object.getPrototypeOf(o)
  return proto === Object.prototype || proto === null
}

/**
 * Equality for a session record: updateSession's no-op guard (stores/sessionStore.ts) and the readers that compare records
 * (sessionsOn.ts). Kept beside the store, not in it, so a reader of records needs nothing of the store but the list.
 *
 * A statusline tick carries `usageBuckets` and `rateLimitExtra` as objects deserialised afresh from IPC, so `!==` called
 * every tick a change and replaced the sessions array, re-rendering every usage bar in the window from every session's
 * ticks. Plain arrays and objects are compared by value; anything else (functions, class instances, Dates) only by
 * identity. Past depth 6 a value counts as changed, so a deep payload is never skipped and a cyclic one cannot recurse
 * forever.
 */
export function sameStatusValue(a: unknown, b: unknown, depth = 0): boolean {
  if (a === b) return true
  if (depth > 6 || a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameStatusValue(a[i], b[i], depth + 1)) return false
    return true
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false
  const ak = Object.keys(a)
  const bk = Object.keys(b)
  if (ak.length !== bk.length) return false
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false
    if (!sameStatusValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], depth + 1)) return false
  }
  return true
}
