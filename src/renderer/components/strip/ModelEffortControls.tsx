// The status strip's Model and Effort controls (2.1.3-beta.38, lane PICKM38;
// ADR-053): two controls on every harness's bar, each a menu on the one menu
// part (ui/ItemMenu.tsx), fed by one member of the harness's descriptor
// (RendererProviderDescriptor.modelControl, shared/providers/model-control.ts).
// Nothing here knows a harness: its rows, its levels, the line a pick types or
// where a pick is saved are the member's. A harness without the member shows
// neither control.
//
// Mounted once in SessionStatusStrip.tsx, keyed by the session's view
// (sessionViewKey), so nothing it holds crosses tabs. What each control shows,
// and each tick, is read from the session's record; nothing is claimed: after
// a line is typed the control shows what the harness next reports, never the
// pick.
import { type MenuEntry, type MenuItem } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'
import { DEFAULT_CHOICE, type LevelChoice, type ModelChoice, type ModelReading } from '../../../shared/providers/model-control'

/** The fold of the Model menu that holds the older versions. */
export const MORE_VERSIONS = 'More versions'

/** One row of either menu: ticked when it is the one `ticked` names. */
function row(prefix: string, id: string, label: string, ticked: boolean, pick: (id: string) => void, end?: string): MenuItem {
  return { id: `${prefix}-${id}`, label, tick: ticked, run: () => pick(id), ...(end ? { end } : {}), testId: `${prefix}-menu-item`, attrs: { value: id } }
}

/** 15 the Model menu: Default first while the choice is for the next start,
 *  then the rows that are not older, in the harness's order, then one fold,
 *  More versions, holding the older rows in the harness's order (none when
 *  there is none), open at first when the model ticked is in it. One tick:
 *  the first row in this order that is the model the record reads. */
export function modelMenu(rows: readonly ModelChoice[], now: ModelReading, pick: (id: string) => void): MenuEntry[] {
  let ticked = false
  const tick = (id: string): boolean => {
    if (ticked || now.model === null || id !== now.model) return false
    ticked = true
    return true
  }
  const top: MenuEntry[] = []
  if (now.byDefault) top.push(row('model', DEFAULT_CHOICE, MENU_WORDS.default, tick(DEFAULT_CHOICE), pick))
  for (const r of rows) if (!r.older) top.push(row('model', r.id, r.label, tick(r.id), pick, r.end))
  const older = rows.filter((r) => r.older)
  if (older.length === 0) return top
  const inFold = older.map((r) => row('model', r.id, r.label, tick(r.id), pick, r.end))
  const open = inFold.some((e) => e.tick === true)
  return [...top, { id: 'model-more', label: MORE_VERSIONS, sub: inFold, ...(open ? { open: true } : {}), testId: 'model-menu-more' }]
}

/** 42 the Effort menu: Default first while the choice is for the next start,
 *  then only the levels the model runs, lightest first; the level the record
 *  reads ticked. */
export function effortMenu(levels: readonly LevelChoice[], now: ModelReading, pick: (id: string) => void): MenuEntry[] {
  let ticked = false
  const tick = (id: string): boolean => {
    if (ticked || now.level === null || id !== now.level) return false
    ticked = true
    return true
  }
  const out: MenuEntry[] = []
  if (now.byDefault) out.push(row('effort', DEFAULT_CHOICE, MENU_WORDS.default, tick(DEFAULT_CHOICE), pick))
  for (const l of levels) out.push(row('effort', l.id, l.label, tick(l.id), pick))
  return out
}
