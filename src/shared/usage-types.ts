// Shared usage-overview types (main producer, renderer consumer). Kept free of
// any Node/DOM imports so both processes can import it.

export type UsageSeverity = 'normal' | 'warning' | 'critical' | string

export interface UsageBucket {
  /** Stable-ish key for React lists + de-dupe (kind + model label). */
  key: string
  /** Display label: "5h", "Weekly", or the model name ("Fable", "Sonnet"). */
  label: string
  /** 'session' | 'weekly' — used for ordering + grouping. */
  group: string
  /** 0-100. */
  percent: number
  /** ISO reset timestamp, or '' when absent. */
  resetsAt: string
  /** API-provided colour hint; the renderer may map this or use its own ramp. */
  severity: UsageSeverity
  /** When this window's figure was read (epoch ms): its own time, which the
   *  window carries wherever it is known (usage-labels.ts withWindowTime, the
   *  one rule). A window a newer reading did not report is kept from an older
   *  one with its own age; a helper tab's own windows have the time their
   *  frame came (session-signals/helper-status.ts); a window of a provider
   *  that reports several limits has the time of its own limit's report (the
   *  provider's readingToBuckets). The strip, the footer and the Accounts page
   *  say how old the figure is from it ("3h old", usage-labels.ts windowShown). */
  readingAt?: number
  /** True when the time of this window's figure is not known: the status a
   *  machine kept and sent again after an attach or a link that came back
   *  (session-signals/helper-status.ts), which may be hours old. Drawn muted
   *  with no age (usage-labels.ts windowShown); never filed. One optional
   *  flag, kept by the bucket checkers as any other boolean. */
  timeUnknown?: boolean
}

export interface CreditsInfo {
  /** ISO-4217 currency (e.g. "GBP", "USD"). */
  currency: string
  /** Remaining balance in major units, when the API reports a cap/limit/balance. */
  remaining: number | null
  /** Used credits in major units. */
  used: number
  /** Cap/limit in major units, when set. */
  limit: number | null
  /** Whether paid credit is currently active for this account. */
  enabled: boolean
  /** e.g. "out_of_credits" — shown when disabled so the user knows why. */
  disabledReason?: string
}

export interface ParsedUsage {
  buckets: UsageBucket[]
  /** Present ONLY when the account has paid credit enabled (user "added cash"). */
  credits?: CreditsInfo
}

/**
 * One allowance window of a provider reading, already validated: whatever
 * produced it dropped anything it could not trust (usage track MP2).
 */
export interface AllowanceWindow {
  /** Length in minutes (300 = 5 hours, 10080 = a week); null when not reported. */
  windowMinutes: number | null
  /** Share used, 0-100. */
  usedPercent: number
  /** When the window resets, epoch ms; null when not reported. */
  resetsAt: number | null
}

/** One metered limit of an account and its windows (at least one is set). */
export interface AllowanceLimit {
  /** The provider's id for the limit; the account-wide default comes first. */
  limitId: string
  /** The display name the provider gives a separate limit, or null. */
  limitName: string | null
  /** When THIS limit was last reported, epoch ms; null when unknown. A
   *  session that moved to another model's limit leaves this one's figure
   *  behind, with its own, older time. */
  readingAt: number | null
  primary: AllowanceWindow | null
  secondary: AllowanceWindow | null
}

/** An account's credits as one reading reports them: a count of the
 *  provider's own credits, NOT money (P3.1 evidence answer 7; ADR-023), so it
 *  is not a `CreditsInfo` and carries no currency. Validated: a flag that is
 *  not a boolean drops the whole of it, a balance that is not a plain decimal
 *  becomes null; nothing is repaired. `balance` is null when the reading
 *  names none. */
export interface AllowanceCredits {
  hasCredits: boolean
  unlimited: boolean
  balance: number | null
}

/** An account's allowances as one reading, provider-neutral. */
export interface AllowanceReading {
  limits: AllowanceLimit[]
  /** The plan as the provider reports it ('plus', 'pro', ...), from the known list only. */
  planType: string | null
  /** How old the reading is as a whole, epoch ms: the OLDEST of its limits'
   *  times (the event time for a session's transcript, the read time for a
   *  live read), so an "as of" built on it never looks fresher than any
   *  figure it shows; null when unknown. */
  readingAt: number | null
  /** The account's credits count. Three states: a figure; `null`, "none now"
   *  (the newest account-wide report says the account has none, or its credits
   *  were unusable); and no key at all, no statement. The credits are the
   *  newest account-wide report's, the one the main bars come from, so a null
   *  clears an older figure in a merge and no statement leaves it. A merged
   *  reading never carries null: it has a figure or no key. */
  credits?: AllowanceCredits | null
}

// ChatGPT plans as a ChatGPT sign-in reports them: the PlanType list of the
// app-server schema, identical in CLI 0.153.4, 0.155.1 and 0.157.1. CLI
// 0.170.0 adds promax, sci and sci_plus, and 0.180.0 hc_consumption, law and
// finserv, named here as those CLIs' own display names give them. 'unknown' is left out on
// purpose: an unknown plan shows no pill rather than the word "Unknown".
const PLAN_LABELS: Readonly<Record<string, string>> = Object.freeze({
  free: 'Free',
  go: 'Go',
  plus: 'Plus',
  pro: 'Pro',
  prolite: 'Pro Lite',
  promax: 'Pro (Max)',
  team: 'Team',
  self_serve_business_prolite: 'Business',
  self_serve_business_usage_based: 'Business',
  business: 'Business',
  ent26: 'Enterprise',
  hc_consumption: 'Enterprise',
  law: 'Enterprise',
  finserv: 'Enterprise',
  enterprise_cbp_automation: 'Enterprise',
  enterprise_cbp_usage_based: 'Enterprise',
  enterprise: 'Enterprise',
  edu: 'Edu',
  edu_plus: 'Edu Plus',
  edu_pro: 'Edu Pro',
  sci: 'Academic Researchers',
  sci_plus: 'Academic Researchers Plus',
})

/** The plan pill's text for a reported plan type, or null when the plan is
 *  missing or not one this build knows (unknown stays unknown). */
export function planLabelFor(planType: unknown): string | null {
  if (typeof planType !== 'string' || !Object.prototype.hasOwnProperty.call(PLAN_LABELS, planType)) return null
  return PLAN_LABELS[planType]
}

// 'inactive' = the account is parked (isAccountActive false): the usage page
// still lists it, greyed, but it is never network-polled or token-refreshed and
// offers no sign-in. See fetchAccountUsage's early return.
// 'off' = the provider is switched off, or its setting could not be read
// (D5 of the usage UX): nothing was read for the account, no credential, no
// refresh and no request.
// 'waiting' = a running session uses the account and has not reported a figure
// yet, and none was fetched before: the account is not fetched while a session
// uses it, so the card waits for the session.
export type AccountUsageStatus = 'ok' | 'needs-login' | 'error' | 'inactive' | 'off' | 'waiting'

/** The `detail` of an `error` reading whose account is signed in and whose
 *  fresh figure did not load because its sign-in is being renewed. Main sets
 *  it (usage/account-usage.ts, resolveUsageOutcome) on a background check's
 *  answer; the page shows no Refreshing
 *  state (it asks for a read only through Refresh, on an account whose reading
 *  is more than 6 hours old or says No reading since reset), so the card shows
 *  the account's last reading instead. */
export const USAGE_DETAIL_RENEWING = 'signed in, refreshing'

/** The `detail` of an `error` reading of an idle account that has no reading
 *  at all yet: the background check reads it, or, with `estimate` set (no
 *  check will), a session that opens on it does.
 *  Main sets it (usage/account-usage.ts accountUsageNow) and the card compares
 *  with it exactly. */
export const USAGE_DETAIL_NO_READING = 'no reading yet'

// The `detail` of a `needs-login` reading (the card's "Sign in again"), one per
// reason the user must sign in. Main sets them
// (resolveUsageOutcome) and the card names the reason from them, compared
// exactly, so neither side can reword one alone.
/** No sign-in is stored for the account. */
export const USAGE_DETAIL_NOT_SIGNED_IN = 'not signed in'
/** The service refused the stored sign-in as expired or revoked (invalid_grant),
 *  or Claude Code said the primary account is no longer signed in. */
export const USAGE_DETAIL_EXPIRED = 'session expired'
/** Signed in to the same account as another active, signed-in profile. */
export const USAGE_DETAIL_DUPLICATE = 'duplicate account'
/** Signed in to a different account than the profile's label. */
export const USAGE_DETAIL_WRONG_ACCOUNT = 'wrong account'

/** Why a profile that holds a sign-in must still sign in again, carried on its
 *  reading so the card can name it and the sign-in tab can say which account
 *  to choose:
 *  - `duplicate`: its home is signed in to `account`, as are the homes of the
 *    other active, signed-in profiles `profileIds` (each renewal in one spends
 *    the others' sign-in); cleared by signing this one in as its own account;
 *  - `wrong-account`: its home is signed in as `signedInAs` but it is labelled
 *    `labelledAs`; cleared by signing it in as `labelledAs`. */
export type UsageSignInProblem =
  | { kind: 'duplicate'; account: string; profileIds: string[] }
  | { kind: 'wrong-account'; signedInAs: string; labelledAs: string }

/** A UsageSignInProblem of the right shape, or null (a malformed one from
 *  anywhere is no problem rather than a wrong card). */
export function usageSignInProblem(v: unknown): UsageSignInProblem | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.kind === 'duplicate' && typeof o.account === 'string' && o.account.length > 0
    && Array.isArray(o.profileIds) && o.profileIds.length > 0 && o.profileIds.every((id) => typeof id === 'string')) {
    return { kind: 'duplicate', account: o.account, profileIds: [...(o.profileIds as string[])] }
  }
  if (o.kind === 'wrong-account' && typeof o.signedInAs === 'string' && o.signedInAs.length > 0
    && typeof o.labelledAs === 'string' && o.labelledAs.length > 0) {
    return { kind: 'wrong-account', signedInAs: o.signedInAs, labelledAs: o.labelledAs }
  }
  return null
}

export interface AccountUsage {
  profileId: string
  email: string | null
  name: string
  isPrimary: boolean
  status: AccountUsageStatus
  buckets: UsageBucket[]
  credits?: CreditsInfo
  /** epoch ms when this data was fetched. */
  fetchedAt: number
  /** short reason for a non-ok status (for the UI hint). */
  detail?: string
  /** With `needs-login` and USAGE_DETAIL_DUPLICATE or
   *  USAGE_DETAIL_WRONG_ACCOUNT: the accounts the card names. */
  signInProblem?: UsageSignInProblem
  /** True when `status: 'ok'` figures are served from cache — a live refresh
   *  couldn't complete but the account is still signed in. With `inSession`,
   *  the figure is older than the page shows as current and was not updated
   *  since: nothing was tried, so it is not a refresh that failed. */
  stale?: boolean
  /** True when a running session uses the account: the page never fetches it
   *  then and shows that session's figure, or the last one
   *  fetched before it, whichever is newer. */
  inSession?: boolean
  /** With `inSession`: true when the figure is
   *  one its open session delivered on its status line (live, however long
   *  ago its last update was); false while no open session has delivered one
   *  yet, so the figure shown, if any, is an older one, with its own time. */
  sessionReading?: boolean
  /** An idle account's place in the background check's queue:
   *  about when it is next read, epoch ms.
   *  Absent for an account in use, parked or off, or before the check starts. */
  nextCheckAt?: number
  /** Set while a rate limit pauses the background check this idle account is
   *  due for: when the pause ends, epoch ms. The card counts down to it. */
  rateLimitedUntil?: number
  /** True on an idle account no background check will read: its stored
   *  sign-in has lapsed, or the service refused it. The app renews no
   *  sign-in, so the figure is its last reading, each window past its reset
   *  not known ("No reading since reset", never 0%), until a session opens
   *  on the account and Claude Code renews it. With no reading at all
   *  (USAGE_DETAIL_NO_READING) it says that the account reads when a session
   *  next opens on it, not that the background check reads it. */
  estimate?: boolean
  /** When `credits` were fetched, set only when that is not `fetchedAt`: a
   *  session's figure carries no credits, so its card shows the last fetched
   *  ones, with their own time. */
  creditsFetchedAt?: number
  /** Whether the account is active (selectable). False = parked: the page greys
   *  it and offers no sign-in, and it is not polled/refreshed. Undefined is
   *  treated as active by the renderer, so a main process that predates this
   *  field never greys a card. Mirrors AccountProfile.active / isAccountActive. */
  active?: boolean
  /** A Refresh found the account's stored sign-in lapsed, and no sign-in has
   *  been written since: nothing was read, and the card offers Sign in in
   *  place of Refresh. Absent: not so. */
  signInLapsed?: true
}

/** What the Accounts page asks Refresh for (ACCOUNTS_USAGE_REFRESH): one
 *  account, by its store and id. Exact keys. */
export interface UsageRefreshRequest {
  source: 'profile' | 'registry'
  id: string
}

/** What a Refresh came to: `read`, a reading was taken; any other, no new
 *  reading, and why: the account is not in the state (`not-in-state`), one
 *  was read in the last minute (`too-soon`), a rate limit pauses the host
 *  (`paused`; a pause after failed reads holds no Refresh), its stored
 *  sign-in has lapsed (`sign-in-lapsed`), or the read did not give one
 *  (`unavailable`). A second ask while a Refresh of the account runs gets
 *  that Refresh's answer. */
export type UsageRefreshOutcome = 'read' | 'not-in-state' | 'too-soon' | 'paused' | 'sign-in-lapsed' | 'unavailable'

/** Refresh's answer: the outcome, and the account's present view (an app
 *  profile's AccountUsage, or a registry account's usage view), which the
 *  page merges as it merges any other. A refused request carries why. */
export type UsageRefreshResult =
  | { ok: true; outcome: UsageRefreshOutcome; usage?: AccountUsage; view?: import('./providers').ProviderAccountUsageView }
  | { ok: false; code: 'invalid' | 'untrusted-sender' | 'not-found'; error: string }
