// The limits read's contract (2.1.3-beta.42, PARI42 PR 8; docs/remote/helper-protocol.md section 15, "The limits read"): the
// names and bounds, the helper's own (helper/src/limits.rs), and the one strict reader of its answer. The answer comes from a
// machine the app does not trust: a member of another name or type, a figure outside 0 to 100, a text over its bound or with a
// control character, or a report over 8 KiB gives nothing at all, never a part of it.

export const HELPER_LIMITS_CAP = 'limits'
export const HELPER_LIMITS_READ = 'limits.read'
export const HELPER_LIMITS_REPORT = 'limits.report'
/** The field mode's name for the same object, for a holder from before the capability. */
export const HELPER_LIMITS_FIELD_KEY = 'usageLimits'
/** The field mode's name for how a CLI is signed in: one of the two words below (PARI42 D15). */
export const HELPER_SIGN_IN_METHOD_KEY = 'signIn.method'
export const HELPER_SIGN_IN_API_KEY = 'apiKey'
export const HELPER_SIGN_IN_ACCOUNT = 'account'
export const HELPER_LIMITS_MAX = 16
export const HELPER_LIMITS_TEXT_BYTES = 128
export const HELPER_LIMITS_REPORT_MAX_BYTES = 8 * 1024
export const HELPER_LIMITS_PATH_BYTES = 1024
/** The first helper whose field mode has the two names above (the installed helper's version on the machine). */
export const HELPER_LIMITS_VERSION = '0.5.0'

export interface HelperLimit {
  group: string
  kind: string | null
  percent: number
  resetsAt: string | null
  severity: string | null
  model: string | null
}

export interface HelperLimitsExtra {
  is_enabled: boolean
  utilization: number | null
  used_credits: number | null
  monthly_limit: number | null
  /** How many decimal places the amounts above are written with, and their currency's three letters; null when the file does
   *  not say (read as two decimals of dollars, as a usage answer is). */
  decimal_places: number | null
  currency: string | null
}

export interface HelperLimitsCopy {
  /** When the CLI read it, by the machine's clock, in milliseconds. */
  at: number
  accountUuid: string
  limits: HelperLimit[]
  extra: HelperLimitsExtra | null
}

export interface HelperLimitsAccount {
  uuid: string
  email: string
}

export interface HelperLimitsReport {
  /** The machine's clock when it answered, in milliseconds. */
  now: number
  copy: HelperLimitsCopy | null
  account: HelperLimitsAccount | null
}

type Json = Record<string, unknown>

/** The most decimal places the extra usage may say (helper/src/limits.rs MAX_DECIMAL_PLACES). */
const DECIMAL_PLACES_MAX = 8

/** An object with exactly these members, or null. */
function closed(v: unknown, members: readonly string[]): Json | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const keys = Object.keys(v)
  return keys.length === members.length && members.every((k) => keys.includes(k)) ? (v as Json) : null
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/

function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && utf8Bytes(v) <= HELPER_LIMITS_TEXT_BYTES && !CONTROL_RE.test(v)
const textOrNull = (v: unknown): v is string | null => v === null || isText(v)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const amountOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)
const placesOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= DECIMAL_PLACES_MAX)
const currencyOrNull = (v: unknown): v is string | null => v === null || (typeof v === 'string' && /^[A-Za-z]{3}$/.test(v))

function limitOf(v: unknown): HelperLimit | null {
  const m = closed(v, ['group', 'kind', 'percent', 'resetsAt', 'severity', 'model'])
  if (!m || !isText(m.group) || !textOrNull(m.kind) || !textOrNull(m.resetsAt) || !textOrNull(m.severity) || !textOrNull(m.model)) return null
  if (typeof m.percent !== 'number' || !Number.isFinite(m.percent) || m.percent < 0 || m.percent > 100) return null
  return { group: m.group, kind: m.kind, percent: m.percent, resetsAt: m.resetsAt, severity: m.severity, model: m.model }
}

function extraOf(v: unknown): HelperLimitsExtra | null {
  const m = closed(v, ['is_enabled', 'utilization', 'used_credits', 'monthly_limit', 'decimal_places', 'currency'])
  if (!m || typeof m.is_enabled !== 'boolean' || !amountOrNull(m.utilization) || !amountOrNull(m.used_credits) || !amountOrNull(m.monthly_limit)) return null
  if (!placesOrNull(m.decimal_places) || !currencyOrNull(m.currency)) return null
  return { is_enabled: m.is_enabled, utilization: m.utilization, used_credits: m.used_credits, monthly_limit: m.monthly_limit, decimal_places: m.decimal_places, currency: m.currency }
}

/** The copy, or `undefined` for one of another shape (null is a copy there is none of). */
function copyOf(v: unknown): HelperLimitsCopy | null | undefined {
  if (v === null) return null
  const m = closed(v, ['at', 'accountUuid', 'limits', 'extra'])
  if (!m || !isTime(m.at) || !isText(m.accountUuid) || !Array.isArray(m.limits) || m.limits.length > HELPER_LIMITS_MAX) return undefined
  const limits = m.limits.map(limitOf)
  if (limits.some((l) => l === null)) return undefined
  const extra = m.extra === null ? null : extraOf(m.extra)
  if (m.extra !== null && extra === null) return undefined
  return { at: m.at, accountUuid: m.accountUuid, limits: limits as HelperLimit[], extra }
}

function accountOf(v: unknown): HelperLimitsAccount | null | undefined {
  if (v === null) return null
  const m = closed(v, ['uuid', 'email'])
  return m && isText(m.uuid) && isText(m.email) ? { uuid: m.uuid, email: m.email } : undefined
}

function bodyOf(m: Json): HelperLimitsReport | null {
  const copy = copyOf(m.copy)
  const account = accountOf(m.account)
  if (!isTime(m.now) || copy === undefined || account === undefined) return null
  return { now: m.now, copy, account }
}

/** The holder's `limits.report` as it came, with its size in bytes; null for anything else. */
export function readLimitsReport(message: unknown, size: number): HelperLimitsReport | null {
  if (!(size <= HELPER_LIMITS_REPORT_MAX_BYTES)) return null
  const m = closed(message, ['t', 're', 'now', 'copy', 'account'])
  return m && m.t === HELPER_LIMITS_REPORT ? bodyOf(m) : null
}

/** The field mode's answer, one line of JSON (an older holder, PARI42 PR 8 scope 5.5); null for anything else. */
export function readLimitsObject(text: string): HelperLimitsReport | null {
  if (utf8Bytes(text) > HELPER_LIMITS_REPORT_MAX_BYTES) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const m = closed(parsed, ['now', 'copy', 'account'])
  return m ? bodyOf(m) : null
}
