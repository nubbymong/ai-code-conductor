/**
 * Drag to reorder inside one list of the sidebar (planning #542).
 *
 * A SCOPE is one list the sidebar draws: one group's rows, one section's loose
 * rows, or the unsectioned loose rows. Each of those lists is the store's flat
 * array filtered, so the array is the one source of order (beta.31 plan, D10):
 * the sidebar, the tab strip and the saved session set all read it.
 *
 * The bug class this exists to keep dead (see reorderLoose's history): a splice
 * of the flat array moves every row between the two ends by one index, so
 * dropping a row could change the order inside a group the user never touched.
 * Here only the SLOTS the scope's members hold are permuted: the members are
 * taken out of their slots in array order, put in their new order, and written
 * back into the same slots. Every row outside the scope keeps its index, so no
 * other list can change, by construction.
 *
 * Pure. Returns null when the drop is to be ignored, so the caller leaves the
 * store untouched:
 *   - the scope is unknown (undefined): the group or section the drag started
 *     in no longer exists, or no longer draws anything (a stale group id);
 *   - either end is outside the scope, or not in the list;
 *   - nothing would change (a drop on itself, or where the row already is).
 */

/** Where the dragged row lands: just above the target, or just below it. */
export type DropPlace = 'before' | 'after'

/**
 * Move `dragId` to just before or after `targetId`, inside the scope whose
 * member ids are `scopeIds`. With no `place`, the dragged row takes the
 * target's position (below it when moving down, above it when moving up), the
 * rule the loose-list drag has always had.
 */
export function reorderWithinScope<T extends { id: string }>(
  list: readonly T[],
  scopeIds: ReadonlySet<string> | undefined,
  dragId: string,
  targetId: string,
  place?: DropPlace,
): T[] | null {
  if (!scopeIds) return null
  if (dragId === targetId) return null
  // The slots the scope's members hold, in array order. Both ends must hold
  // one: an id outside the scope holds none, and neither does a scope id that
  // is not in the list (a stale member), so neither can move or be moved onto.
  const slots: number[] = []
  for (let i = 0; i < list.length; i++) if (scopeIds.has(list[i].id)) slots.push(i)
  const members = slots.map((i) => list[i])
  const from = members.findIndex((m) => m.id === dragId)
  const to = members.findIndex((m) => m.id === targetId)
  if (from === -1 || to === -1) return null
  const side: DropPlace = place ?? (from < to ? 'after' : 'before')
  const order = members.slice()
  const [moved] = order.splice(from, 1)
  const at = order.findIndex((m) => m.id === targetId)
  order.splice(side === 'before' ? at : at + 1, 0, moved)
  if (order.every((m, i) => m === members[i])) return null
  const next = list.slice()
  slots.forEach((slot, i) => { next[slot] = order[i] })
  return next
}

/**
 * The scope member next to `id` in array order (which is the order the list
 * shows): `step` -1 for the one above, +1 for the one below. Null at either end
 * of the scope, or when `id` is not a member. Alt+Up and Alt+Down use it.
 */
export function neighbourInScope<T extends { id: string }>(
  list: readonly T[],
  scopeIds: ReadonlySet<string> | undefined,
  id: string,
  step: -1 | 1,
): string | null {
  if (!scopeIds || !scopeIds.has(id)) return null
  const members = list.filter((x) => scopeIds.has(x.id))
  const at = members.findIndex((m) => m.id === id)
  if (at === -1) return null
  return members[at + step]?.id ?? null
}

/**
 * Alt+Up / Alt+Down: move `id` one place up or down inside its scope, by the
 * same slot permutation as a drag. Null at either end of the scope.
 */
export function moveWithinScope<T extends { id: string }>(
  list: readonly T[],
  scopeIds: ReadonlySet<string> | undefined,
  id: string,
  step: -1 | 1,
): T[] | null {
  const neighbour = neighbourInScope(list, scopeIds, id, step)
  if (!neighbour) return null
  return reorderWithinScope(list, scopeIds, id, neighbour, step < 0 ? 'before' : 'after')
}

/** The scopes one tab of the sidebar draws, looked up both ways. */
export interface ScopeIndex {
  /** The scope key of each row drawn. */
  keyOf: ReadonlyMap<string, string>
  /** The ids drawn in each scope, by scope key. */
  idsOf: ReadonlyMap<string, ReadonlySet<string>>
}

/**
 * Index the lists a tab draws, each given as its scope key and the ids it
 * draws. The sidebar builds the lists from the same values it renders, so a
 * row's scope is the list it is drawn in, whatever its stored group or section
 * id says (a group id that names a removed group draws the row loose, and so
 * puts it in the loose scope). An empty list is no scope at all, and a row
 * listed twice keeps the first scope it was given.
 */
export function scopeIndex(lists: Iterable<readonly [key: string, ids: Iterable<string>]>): ScopeIndex {
  const keyOf = new Map<string, string>()
  const idsOf = new Map<string, Set<string>>()
  for (const [key, ids] of lists) {
    for (const id of ids) {
      if (keyOf.has(id)) continue
      keyOf.set(id, key)
      let set = idsOf.get(key)
      if (!set) { set = new Set(); idsOf.set(key, set) }
      set.add(id)
    }
  }
  return { keyOf, idsOf }
}

/** Which half of the target row the pointer is over: the top half drops above it. */
export function dropPlaceAt(clientY: number, rect: { top: number; height: number }): DropPlace {
  return clientY < rect.top + rect.height / 2 ? 'before' : 'after'
}

/** The drop line: the row the pointer is over, and the side of it the dragged
 *  row would land on. */
export interface DropMark { id: string; place: DropPlace }

/**
 * The drop line after a dragover of row `id`: `place` is where a drop there
 * would land, or null when no drop is offered there, which clears the line
 * (the row under the pointer takes no drop, so no line is true anywhere). The
 * same mark comes back unchanged, so a dragover that fires many times a second
 * redraws nothing.
 */
export function nextDropMark(prev: DropMark | null, id: string, place: DropPlace | null): DropMark | null {
  if (!place) return null
  return prev?.id === id && prev.place === place ? prev : { id, place }
}

/** The drop line after the pointer leaves row `id`: cleared only when it is on
 *  that row, so a late leave of the last row cannot clear the line already on
 *  the next one. */
export function leaveDropMark(prev: DropMark | null, id: string): DropMark | null {
  return prev?.id === id ? null : prev
}
