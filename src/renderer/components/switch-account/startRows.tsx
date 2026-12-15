// The accounts of the Start session dialog (2.1.3-beta.38, lane PICKA38):
// the approved Switch account v3 rows (9 Dec 2026, canvas 3cf08e6d), drawn
// by the same parts (SwitchRows.tsx), in the same two groups (model.ts
// switchGroups), on the one menu part (ui/ItemMenu.tsx). A follow-up of
// that design, so no canvas round of its own.
//
// Pure: the accounts a start may pick and the Switch account list's rows for
// the tab in, the rows and the menu's entries out. A row takes from its
// Switch account row only what a row draws: the name and the role, the
// colour, the share with its band and hover, the hours with their hover,
// and whether the account is in use; and, for an account not signed in on
// this computer, the word Switch account shows for it there, in the share's
// place. Nothing here allows or refuses a press: every account a start may
// pick is a row, and a press picks it.
import React from 'react'
import { menuLabel, type MenuEntry } from '../ui/ItemMenu'
import { SIGN_IN, SIGNING_IN } from '../accounts/words'
import { PROFILES_PROVIDER } from '../accounts/ledger'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import { switchGroups, switchRows, type SwitchGroupId, type SwitchRow } from './model'
import { GROUP_WORDS, ResetHours, RowDot, RowName, rowTickColour, SharePill } from './SwitchRows'

/** One account of the dialog: what its Switch account row draws. */
export type StartRow = Pick<SwitchRow, 'key' | 'id' | 'name' | 'role' | 'colourKey' | 'used' | 'approx' | 'band' | 'usedTitle' | 'hours' | 'hoursTitle' | 'inUse'> & {
  /** Not signed in on this computer: Switch account's word for it there
   *  (Sign in, or Signing in while its sign-in tab runs), drawn where the
   *  share is. Null otherwise. */
  state: string | null
}
export interface StartGroup { id: SwitchGroupId; rows: StartRow[] }

/** An account a start may pick, by the name Switch account's own list gives
 *  it, and the colour the stores hold for it (its row's name and dot when the
 *  list has no line for it). */
export interface StartAccount { id: string; label: string; colourKey?: IdentityColorKey | null }

const startRow = (r: SwitchRow): StartRow => ({
  key: r.key,
  id: r.id,
  name: r.name,
  role: r.role,
  colourKey: r.colourKey,
  used: r.used,
  approx: r.approx,
  band: r.band,
  usedTitle: r.usedTitle,
  hours: r.hours,
  hoursTitle: r.hoursTitle,
  inUse: r.inUse,
  state: r.action === 'sign-in' ? SIGN_IN : r.action === 'signing-in' ? SIGNING_IN : null,
})

/** The dialog's accounts, in Switch account's two groups: one row for each
 *  account a start may pick (`accounts`, never fewer), from the list's row
 *  for it (`rows`; null while the list has none). An account the list has
 *  no row for is drawn as the list draws an account it has no line for: by
 *  its name alone, with no figure; its dot takes the colour the stores hold,
 *  and it comes after every listed row it ties with. */
export function startGroups(accounts: readonly StartAccount[], rows: readonly SwitchRow[] | null): StartGroup[] {
  const listed = new Map((rows ?? []).map((r) => [r.id, r] as const))
  const missing = accounts.filter((a) => !listed.has(a.id))
  const colourOf = new Map(missing.map((a) => [a.id, a.colourKey ?? null] as const))
  // Past every listed row's own order, which can run past the list's size.
  const after = Math.max(-1, ...Array.from(listed.values(), (r) => r.order)) + 1
  const alone = switchRows({
    allowed: missing.map((a) => ({ id: a.id, label: a.label, current: false, disabled: false })),
    items: [],
    providerId: PROFILES_PROVIDER,
    source: 'profile',
    place: { kind: 'here', signingIn: new Set() },
    now: 0,
  }).map((r, n) => ({ ...r, colourKey: colourOf.get(r.id) ?? r.colourKey, order: after + n }))
  const byId = new Map([...listed, ...alone.map((r) => [r.id, r] as const)])
  return switchGroups(accounts.map((a) => byId.get(a.id)!), false).map((g) => ({ id: g.id, rows: g.rows.map(startRow) }))
}

/** One account's row: its dot, its name and role, `mark` (the shortcut's
 *  words) beside them, its share (or its state word) and its hours. The
 *  menu, the account control and the shortcut draw it. */
export function StartRowParts({ row, colour, mark, testId }: { row: StartRow; colour: string; mark?: string; testId: string }) {
  return (
    <>
      <RowDot colour={colour} />
      <RowName row={row} />
      {mark && <span className="shrink-0 text-[10px] uppercase tracking-wide whitespace-nowrap" style={{ color: 'var(--text-muted)' }} data-testid={`${testId}-mark`}>{mark}</span>}
      {row.state === null
        ? <SharePill row={row} testId={`${testId}-week`} />
        : <span className="shrink-0 text-center text-[10px] leading-4 whitespace-nowrap" style={{ width: 48, color: 'var(--text-muted)' }} data-testid={`${testId}-state`}>{row.state}</span>}
      <ResetHours row={row} testId={`${testId}-reset`} />
    </>
  )
}

/** The Account menu (menu 41): each group's name, then its rows; the
 *  selection ticked, its tick in the account's colour as Switch account v3
 *  draws it (RowTick). A press picks the account, and nothing else: it signs
 *  nothing in, switches no tab and starts nothing. */
export function startMenu(groups: readonly StartGroup[], selected: string, act: { pick: (id: string) => void; colourOf: (row: StartRow) => string }): MenuEntry[] {
  return groups.flatMap((g): MenuEntry[] => [
    menuLabel(`group-${g.id}`, GROUP_WORDS[g.id], undefined, `account-launch-group-${g.id}`),
    ...g.rows.map((r): MenuEntry => {
      const colour = act.colourOf(r)
      return {
        id: r.key,
        label: r.name,
        tick: r.id === selected,
        tickColour: rowTickColour(colour),
        run: () => act.pick(r.id),
        testId: `account-launch-row-${r.id}`,
        content: <StartRowParts row={r} colour={colour} testId={`account-launch-row-${r.id}`} />,
      }
    }),
  ])
}
