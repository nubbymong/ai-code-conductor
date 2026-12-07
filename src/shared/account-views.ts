/**
 * Saved views on the Accounts page (nubbymong/aicc_planning#534; plan section
 * 3.1 and D22). A view is a name and a list of rules, all of which must hold.
 *
 * 2.1.3-beta.31, the beta's contract (lane L0): the shapes only. Lane L1 adds
 * the one pure matcher that the list and the view editor's live count both
 * use, and the settings key that keeps the views.
 */
import type { ProviderId } from './types'

/** One rule of a view. */
export type AccountViewRule =
  /** The account has a session running now (the page's merged count), or none. */
  | { kind: 'inUse'; is: boolean }
  /** What is left of its weekly window: at least, or at most, `percent` (0 to 100). */
  | { kind: 'weeklyLeft'; op: 'atLeast' | 'atMost'; percent: number }
  /** It belongs to this provider. */
  | { kind: 'provider'; providerId: ProviderId }
  /** It is a throwaway (shared/account-types.ts AccountProfile.throwaway), or not. */
  | { kind: 'throwaway'; is: boolean }
  /** A throwaway whose day comes within `days` days of today. */
  | { kind: 'expiresWithin'; days: number }
  /** D22: it may be picked for sessions (account-types.ts isAccountActive), or not. */
  | { kind: 'active'; is: boolean }

/** One saved view. */
export interface AccountView {
  /** Stable id, given when the view is first saved. */
  id: string
  name: string
  rules: AccountViewRule[]
}
