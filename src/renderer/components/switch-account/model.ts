// The Switch Account menu and dialog (2.1.3-beta.33;
// the approved "Switch Account menu and dialog" mockup v3, canvas
// 3cf08e6dd503d4b516a60166, and the owner's direction it implements, review
// R2 note a2): one list of accounts in two groups, the accounts not in use
// first, each group by its share used, the least used first.
//
// Each account reads as its Accounts page card does, from the same model:
// the ledger's line (accounts/ledger.ts), its figure and its reset
// (accounts/cards.ts cardUsage: the share used of the window it is judged
// by, #564, and the hours to that window's reset, one number rounded up),
// and In use from the same merge of the sessions (accounts/ledger.ts
// withDashboard). The band is the app's one rule for a share
// (usage-dots.tsx ragFor), so the pill and the page's dot never disagree.
//
// On the tab's machine an account is one of: signed in there (a press
// switches the tab to it), not signed in there (Sign in, or Signing in while
// its sign-in tab runs), not known there (a press goes the switch's own way,
// which reads the machine and says why when it cannot), or nothing to offer
// (inactive, blocked, or its folder there is another install's):
// that row is drawn, with the one reason line as its hover. No state words
// (the approved v3) and no Adopt here (owner, 2026-12-09: adoption is part of
// the first install, never offered later).
//
// Pure: the page's lines and the machine's last read in, the rows out.
import type { HostMachineAccounts } from '../../../shared/host-accounts'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { ProviderId } from '../../../shared/providers'
import { usageSignInProblem, type AccountUsage, type UsageSignInProblem } from '../../../shared/usage-types'
import { relAgo } from '../../../shared/usage-labels'
import { ACCOUNT_STATE_WORDS, type AccountMachineState } from '../../../shared/account-state-words'
import { ragFor, type RagState } from '../usage-dots'
import { cardRole, cardUsage } from '../accounts/cards'
import { signedInHere, type LedgerItem } from '../accounts/ledger'
import { canOfferSignInAgain } from '../../stores/providerAccountsStore'
import { stateOn } from '../accounts/machineRows'
import { CREDITS_WORD, FIGURE_WAITING, INACTIVE_WORD, NOT_READ, noReadingSinceResetTitle, shareTitle, USED_BY_ANOTHER_INSTALL } from '../accounts/words'

/** A share's band: the app's one rule (ragFor); `none` with no share. */
export type SwitchBand = RagState | 'none'

/** What a row offers on the tab's machine. `switch`: a press of the row
 *  switches the tab to it; `open`: the same press, for an account not known
 *  there (the switch's own route decides); `sign-in` and `signing-in`: its
 *  button; `none`: nothing, the reason is its hover. */
export type SwitchRowAction = 'switch' | 'open' | 'sign-in' | 'signing-in' | 'none'

export interface SwitchRow {
  /** `<provider>:<id>`, as the Accounts page keys an account. */
  key: string
  /** The account's id: a profile id, or a registry account id. */
  id: string
  providerId: ProviderId
  source: 'profile' | 'registry'
  name: string
  /** Its address, where it has one ('' with none): what tells apart two
   *  accounts of one name. */
  address: string
  /** Primary, or a provider's Default (the cards' role words). */
  role: string | null
  /** The account's identity colour, as its card draws it; null for an
   *  account the page has no line for (no colour known: drawn in the
   *  neutral one, never one made up). */
  colourKey: IdentityColorKey | null
  /** The share used of the window it is judged by; null with none. */
  used: number | null
  approx: boolean
  band: SwitchBand
  /** The pill's hover: "Weekly 20% used", or the page's word for no figure. */
  usedTitle: string
  /** Hours to that window's reset, rounded up; null with none to come. */
  hours: number | null
  /** The hours' hover: the exact day and time ("Resets Tue 14:00"). */
  hoursTitle: string
  /** Why a profile that holds a sign-in must still sign in again (a
   *  duplicate or wrong-account one), from the page's line for it: the sign-in
   *  tab's banner then names the account to choose, as the page's own
   *  sign-in again does. Null with none. */
  signInProblem: UsageSignInProblem | null
  /** The tab runs on it now. */
  current: boolean
  /** A session runs on it, on any computer (the page's In use). */
  inUse: boolean
  /** Signed in on the tab's machine: the menu lists only these. */
  ready: boolean
  action: SwitchRowAction
  /** Why a row offers nothing (or is not known there): its hover. */
  reason?: string
  /** Its place in the page's own order, for ties. */
  order: number
}

/** The band of a share (ragFor); `none` with no share. */
export function switchBand(used: number | null): SwitchBand {
  return used === null ? 'none' : ragFor(used)
}

/** The figure and the reset of an account, as its card shows them. No
 *  reading since reset (the shared rule: not known, never 0%) has no share:
 *  a dash, the words and the age as its hover, and it sorts after every
 *  account with one (switchOrder). */
export function switchFigure(item: LedgerItem, now: number): Pick<SwitchRow, 'used' | 'approx' | 'band' | 'usedTitle' | 'hours' | 'hoursTitle'> {
  const usage = cardUsage(item, now, false)
  const f = usage.figure
  if (f.kind === 'past') {
    return { used: null, approx: false, band: 'none', usedTitle: noReadingSinceResetTitle(f.at === null ? '' : relAgo(f.at, now)), hours: null, hoursTitle: usage.reset?.title ?? '' }
  }
  if (f.kind !== 'figure') {
    const word = f.kind === 'inactive' ? INACTIVE_WORD : f.kind === 'pending' ? FIGURE_WAITING : f.kind === 'credits' ? `${f.count} ${CREDITS_WORD}` : f.text
    return { used: null, approx: false, band: 'none', usedTitle: word, hours: null, hoursTitle: '' }
  }
  const reset = usage.reset
  return {
    used: f.used,
    approx: f.approx,
    band: switchBand(f.used),
    usedTitle: shareTitle(f.label, f.used, f.approx),
    hours: reset?.kind === 'hours' ? reset.hours : null,
    hoursTitle: reset?.title ?? '',
  }
}

/** Each profile's reading as the list takes it: what the page last showed,
 *  or main's last known one where that is newer (a sign-in just made reads
 *  newer than the page's line for it; a tie keeps the page's). */
export function mergeUsage(page: Readonly<Record<string, AccountUsage>>, known: Readonly<Record<string, AccountUsage>>): Record<string, AccountUsage> {
  const out: Record<string, AccountUsage> = { ...page }
  for (const [id, u] of Object.entries(known)) {
    const p = page[id]
    if (!p || u.fetchedAt > p.fetchedAt) out[id] = u
  }
  return out
}

/** Least used first, an account with no share after every share; then the
 *  sooner reset, none after any; then the page's own order. */
export function switchOrder(a: Pick<SwitchRow, 'used' | 'hours' | 'order'>, b: Pick<SwitchRow, 'used' | 'hours' | 'order'>): number {
  const byNull = (x: number | null, y: number | null): number => (x === null ? 1 : 0) - (y === null ? 1 : 0)
  return byNull(a.used, b.used)
    || (a.used ?? 0) - (b.used ?? 0)
    || byNull(a.hours, b.hours)
    || (a.hours ?? 0) - (b.hours ?? 0)
    || a.order - b.order
}

export type SwitchGroupId = 'free' | 'used'
export interface SwitchGroup { id: SwitchGroupId; rows: SwitchRow[] }

/** The two groups, each in switchOrder: the accounts not in use, then those
 *  in use. A group with no row is left out. `readyOnly`: the menu's list,
 *  the accounts signed in on the tab's machine. */
export function switchGroups(rows: readonly SwitchRow[], readyOnly: boolean): SwitchGroup[] {
  const shown = rows.filter((r) => !readyOnly || r.ready).slice().sort(switchOrder)
  const groups: SwitchGroup[] = [
    { id: 'free', rows: shown.filter((r) => !r.inUse) },
    { id: 'used', rows: shown.filter((r) => r.inUse) },
  ]
  return groups.filter((g) => g.rows.length > 0)
}

/** Where the tab runs, as the rows read it. */
export type SwitchPlace =
  /** This computer. `signingIn`: the accounts whose sign-in tab runs now. */
  | { kind: 'here'; signingIn: ReadonlySet<string> }
  /** Another machine, through the session helper: its last read (undefined
   *  while it has none, or the machine is not on the list). */
  | { kind: 'machine'; read: HostMachineAccounts | undefined; signingIn: ReadonlySet<string> }

/** What the switch's own list allows of an account (switchAccountItems):
 *  `disabled`, an account a switch refuses (inactive, blocked). */
export interface SwitchAllowed { id: string; current: boolean; disabled: boolean; state?: string }

const reasonOf = (state: AccountMachineState): string => ACCOUNT_STATE_WORDS[state].reason ?? ACCOUNT_STATE_WORDS[state].label

/** One account's state and action on the tab's machine. */
export function switchAction(item: LedgerItem | undefined, allowed: SwitchAllowed, place: SwitchPlace, now: number): Pick<SwitchRow, 'ready' | 'action' | 'reason'> {
  if (allowed.disabled) return { ready: false, action: 'none', reason: allowed.state ? `${allowed.state.charAt(0).toUpperCase()}${allowed.state.slice(1)}` : INACTIVE_WORD }
  if (place.kind === 'machine') {
    const state = stateOn(place.read, allowed.id)
    if (state === 'signed-in-here' || state === 'machine-own') return { ready: true, action: 'switch' }
    if (state === 'not-signed-in' || state === 'someone-else') {
      return { ready: false, action: place.signingIn.has(allowed.id) ? 'signing-in' : 'sign-in', ...(state === 'someone-else' ? { reason: reasonOf(state) } : {}) }
    }
    // A folder there that is the app's on another computer, or carries
    // another install's mark: no sign-in from here, and no Adopt in this
    // list. The first keeps D54's line; the second may be this computer's
    // own, so its line is one that is true either way (no earlier-install
    // word, the owner's rule of 2026-12-09).
    if (state === 'used-elsewhere') return { ready: false, action: 'none', reason: reasonOf('used-elsewhere') }
    if (state === 'earlier-install') return { ready: false, action: 'none', reason: USED_BY_ANOTHER_INSTALL }
    return { ready: false, action: 'open', reason: NOT_READ }
  }
  // This computer: the Accounts page's own rule for signed in here.
  if (!item) return { ready: false, action: 'open', reason: NOT_READ }
  if (signedInHere(item, now)) return { ready: true, action: 'switch' }
  if (item.source === 'profile') {
    // Its sign-in here not read yet: a press switches as it always did.
    if (!item.auth) return { ready: false, action: 'open', reason: NOT_READ }
    return { ready: false, action: place.signingIn.has(allowed.id) ? 'signing-in' : 'sign-in' }
  }
  // 2.1.3-beta.44: a registry account signed out here, one its provider can
  // sign in again, has Sign in (the sign-in Settings, Accounts opens). Any
  // other switches as its list always did, and the launch asks.
  const reg = item.registry
  if (reg && (reg.lastKnownAuthState === 'signed-out' || reg.lastKnownAuthState === 'expired') && canOfferSignInAgain(reg)) return { ready: false, action: 'sign-in' }
  return { ready: false, action: 'open' }
}

/** The rows of a tab's list: one per account the switch's own list offers
 *  (`allowed`, in its order), read from the page's line for it. An account
 *  the page has no line for (its list not read yet) is still a row, by the
 *  name the switch's list gives it, with no figure. */
export function switchRows(input: {
  allowed: ReadonlyArray<SwitchAllowed & { label: string; address?: string }>
  items: readonly LedgerItem[]
  providerId: ProviderId
  /** Where the provider's accounts live (LedgerItem.source). */
  source: 'profile' | 'registry'
  place: SwitchPlace
  now: number
}): SwitchRow[] {
  const { allowed, items, providerId, source, place, now } = input
  const byKey = new Map(items.map((it, i) => [it.key, { it, i }] as const))
  return allowed.map((a, n) => {
    const key = `${providerId}:${a.id}`
    const found = byKey.get(key)
    const it = found?.it
    const figure = it ? switchFigure(it, now) : { used: null, approx: false, band: 'none' as const, usedTitle: NOT_READ, hours: null, hoursTitle: '' }
    return {
      key,
      id: a.id,
      providerId,
      source,
      name: it?.name ?? a.label,
      address: a.address ?? '',
      role: it ? cardRole(it) : null,
      colourKey: it?.colourKey ?? null,
      ...figure,
      signInProblem: usageSignInProblem(it?.row?.signInProblem),
      current: a.current,
      inUse: it?.entry.inUse === true,
      ...switchAction(it, a, place, now),
      order: found ? found.i : items.length + n,
    }
  })
}
