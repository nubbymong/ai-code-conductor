import { reorderWithinScope } from './reorderWithinScope'

/**
 * Reorder among the LOOSE configs — the ones in no section and no group.
 *
 * Drag-to-reorder used to apply to every config row and splice the flat
 * `configs` array. That array is the source of order for everything, but the
 * sidebar renders it filtered into sections and groups, so dropping a loose
 * config onto a grouped one moved it in the array and changed nothing visible —
 * or changed the order INSIDE a group the user had not touched.
 *
 * planning #542 makes every list the sidebar draws a drag scope (a group, a
 * section's loose list, the unsectioned loose list), so this is now the loose
 * list's case of reorderWithinScope: only the slots the loose configs hold are
 * permuted, and every grouped or sectioned config keeps its index, not only
 * its relative place. The moved config takes the target's position.
 *
 * No product code calls this any more: the sidebar calls reorderWithinScope for
 * every list. It stays only because docs/wp1/baseline-test-inventory.json pins
 * its test file, and removing a pinned file needs a mapping in the WP1 ledger.
 * Delete this module and tests/unit/renderer/reorder-loose.test.ts together,
 * with that mapping (planning #542, L9 cleanup).
 *
 * Pure: takes the whole config list plus which ids are loose. Returns null when
 * the drop should be ignored (either end is not loose, or nothing would
 * change), so the caller can leave the store untouched.
 */
export function reorderLoose<T extends { id: string }>(
  configs: readonly T[],
  looseIds: ReadonlySet<string>,
  dragId: string,
  targetId: string,
): T[] | null {
  return reorderWithinScope(configs, looseIds, dragId, targetId)
}
