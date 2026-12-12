// src/main/usage/usage-repair.ts
//
// The repair of what earlier builds filed (owner, 12 Dec 2026; ADR-041): its
// pure rule for removed accounts, apart from the stores that apply it, so a
// later keeper of per-session records can take it as it is. Electron-free:
// it imports nothing.
//
// Its callers, each once per build at start and each in its own try:
//  - account-usage.ts pruneRemovedAccountsUsage: the held readings
//    (usage-snapshots.json) of accounts no longer on the list;
//  - usage-history.ts UsageHistoryStore.pruneOrphans: their weekly histories.
// The other repair, of a weekly history by a whole reading of its own
// account, is usage-history.ts repairWeeklyHistory, a pure function beside
// the record it reads.

/**
 * The held ids that belong to no account on `listed` (the accounts list as it
 * read in full), in the order they are held. Null, so nothing is removed,
 * when the list could not be read (`listed` null) or names no account: a
 * list that failed to load, or one read before the accounts were set up,
 * never empties a store.
 */
export function orphansOf(held: Iterable<string>, listed: readonly string[] | null): string[] | null {
  if (!listed || listed.length === 0) return null
  const keep = new Set(listed)
  const out: string[] = []
  for (const id of held) if (!keep.has(id)) out.push(id)
  return out
}
