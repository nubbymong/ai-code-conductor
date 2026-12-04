// The Machines page's list of other machines (2.1.3-beta.23, aicc_planning#464,
// the approved mockup "machines-464" v2 with v3's toolbar): what each card's
// status says, how the list filters and sorts, what its count says, and the
// one line a card's accounts fold to. Pure: no store, no bridge, no clock but
// the one handed in.
import type { MachineKind } from '../../shared/machine-kinds'
import type { HostAccountSignIn, HostMachineAccounts } from '../../shared/host-accounts'

/** The kinds the Kind filter offers, in its order. A Linux distribution with
 *  a mark of its own is Linux; a Raspberry Pi is its own, whatever it runs. */
export type MachineFamily = 'windows' | 'macos' | 'linux' | 'pi'
export const MACHINE_FAMILIES: ReadonlyArray<{ id: MachineFamily; label: string }> = [
  { id: 'windows', label: 'Windows' },
  { id: 'macos', label: 'macOS' },
  { id: 'linux', label: 'Linux' },
  { id: 'pi', label: 'Raspberry Pi' },
]

const FAMILY_OF: Readonly<Record<MachineKind, MachineFamily | null>> = {
  windows: 'windows', macos: 'macos', ubuntu: 'linux', rocky: 'linux', debian: 'linux', fedora: 'linux', linux: 'linux', pi: 'pi', unknown: null,
}

/** The Kind filter's kind for a mark; null for one not known yet. */
export function familyOf(kind: MachineKind): MachineFamily | null {
  return FAMILY_OF[kind] ?? null
}

/** The dot beside a row's state on the page's cards: fine (`ok`), needs a
 *  look (`warn`), kept for you (`info`), or none of those (`none`: a hollow
 *  dot). */
export type RowTone = 'ok' | 'warn' | 'info' | 'none'

/** A card's status, as the Status filter reads it: reached at its last
 *  Check (`ok`, whether or not it passed), not reached (`down`), or the
 *  machine being added (`new`). */
export type ListStatus = 'ok' | 'down' | 'new'
export type StatusFilter = 'all' | ListStatus
export const STATUS_FILTERS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ok', label: 'Reachable' },
  { id: 'down', label: 'Not reachable' },
  { id: 'new', label: 'Not added yet' },
]

export type MachineSort = 'seen' | 'name' | 'kind'
export const MACHINE_SORTS: ReadonlyArray<{ id: MachineSort; label: string }> = [
  { id: 'seen', label: 'Last seen' },
  { id: 'name', label: 'Name' },
  { id: 'kind', label: 'Kind' },
]

/** What the list sorts and filters a card by. */
export interface ListedMachine {
  key: string
  /** Its name (the saved config's). */
  name: string
  /** `user@host:port`. */
  address: string
  kind: MachineKind
  /** Its system by name ("Rocky Linux 9.5"). */
  os: string
  status: ListStatus
  lastSeen?: number
}

export interface MachineFilter {
  text: string
  family: MachineFamily | 'all'
  status: StatusFilter
}

export const NO_FILTER: MachineFilter = { text: '', family: 'all', status: 'all' }

/** Any filter is set (Clear is offered). */
export function filtering(f: MachineFilter): boolean {
  return f.text.trim() !== '' || f.family !== 'all' || f.status !== 'all'
}

/** The card shows under the filter: its name or address holds the text (any
 *  case), it is of the kind, and it has the status. */
export function matchesFilter(m: ListedMachine, f: MachineFilter): boolean {
  const t = f.text.trim().toLowerCase()
  if (t && !m.name.toLowerCase().includes(t) && !m.address.toLowerCase().includes(t)) return false
  if (f.family !== 'all' && familyOf(m.kind) !== f.family) return false
  return f.status === 'all' || m.status === f.status
}

const FAMILY_ORDER = new Map<MachineFamily | null, number>(MACHINE_FAMILIES.map((x, i) => [x.id, i]))
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/**
 * The list in its order: Last seen (the default) puts the machine that
 * answered most recently first and one never seen after every seen one; Name
 * is by name; Kind is by the Kind filter's order, then by system, then by
 * name. Ties go by name, then key. The machine being added is always last.
 */
export function sortMachines<T extends ListedMachine>(list: readonly T[], by: MachineSort): T[] {
  return [...list].sort((a, b) => {
    const added = Number(a.status === 'new') - Number(b.status === 'new')
    if (added !== 0) return added
    if (by === 'seen') {
      const x = a.lastSeen ?? -1
      const y = b.lastSeen ?? -1
      if (x !== y) return y - x
    } else if (by === 'kind') {
      const k = (FAMILY_ORDER.get(familyOf(a.kind)) ?? 99) - (FAMILY_ORDER.get(familyOf(b.kind)) ?? 99)
      if (k !== 0) return k
      const o = byText(a.os, b.os)
      if (o !== 0) return o
    }
    return byText(a.name, b.name) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  })
}

/** The count beside the section's title: every card ("12"), or how many of
 *  them the filters show ("3 of 12"). */
export function listCountText(shown: number, total: number): string {
  // Planning #518 (section 6): the count joins the section's title ("Other
  // machines 3"); while a filter hides some, "3 of 12". A screen reader hears
  // "machines" after it (RemoteMachinesSection).
  if (shown === total) return `${total}`
  return `${shown} of ${total}`
}

const DAY = 24 * 60 * 60_000
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

/**
 * When a machine last answered, after "Seen" or "Last seen": "just now"
 * within two minutes, the time today ("10:31"), "yesterday", "3 days ago"
 * within a week, then the date ("14 Nov", with its year in another year).
 */
export function seenText(at: number, now: number): string {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime()) || at <= 0) return 'at an unknown time'
  if (Math.abs(now - at) < 2 * 60_000) return 'just now'
  const days = Math.round((midnight(now) - midnight(at)) / DAY)
  if (days <= 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return d.toLocaleDateString([], sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The address a card shows: `user@host`, with `:port` only when it is not 22. */
export function shortAddress(target: string): string {
  return target.endsWith(':22') ? target.slice(0, -3) : target
}

/** One account's sign-in on a machine, for the folded line. */
export type AccountMark = 'in' | 'out' | 'unknown'

/** Signed in there (its own folder, or the machine's own sign-in), not
 *  signed in (or as another account), or not read. The state alone decides,
 *  as the account's row does (machineAccountLine): a folder there that the
 *  app on another computer made changes the row's words only while the
 *  account is not signed in, which reads `out` here too, and the machine's
 *  own sign-in as the account reads Signed in on the row whoever made it. */
export function accountMark(a: Pick<HostAccountSignIn, 'state'> | undefined, read: HostMachineAccounts | undefined): AccountMark {
  if (!read || !read.ok || !a) return 'unknown'
  if (a.state === 'signed-in-here' || a.state === 'machine-own') return 'in'
  if (a.state === 'not-signed-in' || a.state === 'someone-else') return 'out'
  return 'unknown'
}

function names(list: readonly string[]): string {
  if (list.length <= 1) return list[0] ?? ''
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

/**
 * The one line a card's accounts fold to (the mockup's): "Work and Personal
 * signed in", "Work signed in, Personal not", "No account signed in", or
 * "Accounts unknown" when the machine's accounts were not read. An account
 * not read while others were reads "not read yet".
 */
export function accountsSummary(entries: ReadonlyArray<{ name: string; mark: AccountMark }>): string {
  const of = (m: AccountMark) => entries.filter((e) => e.mark === m).map((e) => e.name)
  const signedIn = of('in')
  const out = of('out')
  const unknown = of('unknown')
  if (entries.length === 0 || unknown.length === entries.length) return 'Accounts unknown'
  if (signedIn.length === 0 && unknown.length === 0) return 'No account signed in'
  const parts: string[] = []
  if (signedIn.length > 0) parts.push(`${names(signedIn)} signed in`)
  if (out.length > 0) parts.push(signedIn.length > 0 ? `${names(out)} not` : `${names(out)} not signed in`)
  if (unknown.length > 0) parts.push(`${names(unknown)} not read yet`)
  return parts.join(', ')
}
