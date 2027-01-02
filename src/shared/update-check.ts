/**
 * What `update:check` answers (2.1.3-beta.36, lane RNU).
 *
 * It used to answer a boolean, and every check that could not reach GitHub
 * (no network, the hourly limit reached, a repository GitHub now answers with
 * a redirect the updater does not follow) answered `false`, which Settings
 * showed as Up to date. Now a check answers one of three states, and only a
 * check that really ran and found nothing newer is `none`:
 *
 *   - `available`: a newer release this machine can install;
 *   - `none`: GitHub answered and nothing newer is on the channel;
 *   - `failed`: the check could not ask, with a short reason.
 *
 * The renderer reads every answer through updateCheckResultFrom, so anything
 * that is not one of these shapes is a failed check, never Up to date.
 */

/** Why a check could not say whether a newer release is out. */
export type UpdateCheckFailure = 'unreachable' | 'rate-limited' | 'moved' | 'not-found' | 'empty' | 'error'

/** Every reason, for validation. */
export const UPDATE_CHECK_FAILURES: readonly UpdateCheckFailure[] = ['unreachable', 'rate-limited', 'moved', 'not-found', 'empty', 'error']

export type UpdateCheckResult =
  | { state: 'available' }
  | { state: 'none' }
  | { state: 'failed'; reason: UpdateCheckFailure }

/** `value` when it is one of the reasons, else 'error'. */
export function updateCheckFailureFrom(value: unknown): UpdateCheckFailure {
  return typeof value === 'string' && (UPDATE_CHECK_FAILURES as readonly string[]).includes(value)
    ? value as UpdateCheckFailure
    : 'error'
}

/** The reason a failed check carries: the `reason` of an error the updater
 *  threw for a check it could not make (github-update's
 *  UpdateCheckFailedError), else 'error'. Read by shape, not by class, so the
 *  IPC handler needs nothing from the updater module to read it. */
export function updateCheckFailureOf(err: unknown): UpdateCheckFailure {
  return updateCheckFailureFrom((err as { reason?: unknown } | null | undefined)?.reason)
}

/** A check the updater could not make, as the IPC handler reads it from the
 *  error it caught: the reason, and for the hourly limit when it resets
 *  (seconds since 1970; null when GitHub did not say). Null for any other
 *  error, so those stay errors in the log. Read by shape, as
 *  updateCheckFailureOf is: only the updater's own error (its name) with one of
 *  the fixed reasons counts, never an error that merely carries a `reason`. */
export function knownUpdateCheckFailure(err: unknown): { reason: UpdateCheckFailure; resetAt: number | null } | null {
  if (err === null || typeof err !== 'object') return null
  const e = err as { name?: unknown; reason?: unknown; resetAt?: unknown }
  if (e.name !== 'UpdateCheckFailedError') return null
  if (typeof e.reason !== 'string' || !(UPDATE_CHECK_FAILURES as readonly string[]).includes(e.reason)) return null
  const at = e.resetAt
  // A time a date can hold: the log line prints it as one.
  const resetAt = typeof at === 'number' && Number.isSafeInteger(at) && at > 0 && at <= 8_640_000_000_000 ? at : null
  return { reason: e.reason as UpdateCheckFailure, resetAt }
}

/** An update:check answer as the renderer may trust it. Anything that is not
 *  exactly one of the three shapes is a failed check (fail closed: a doubt is
 *  never shown as Up to date). */
export function updateCheckResultFrom(value: unknown): UpdateCheckResult {
  const state = (value as { state?: unknown } | null | undefined)?.state
  if (state === 'available') return { state: 'available' }
  if (state === 'none') return { state: 'none' }
  if (state === 'failed') return { state: 'failed', reason: updateCheckFailureFrom((value as { reason?: unknown }).reason) }
  return { state: 'failed', reason: 'error' }
}

/** One to three words for a failed check's reason, shown after Couldn't check. */
export const UPDATE_CHECK_FAILURE_LABEL: Readonly<Record<UpdateCheckFailure, string>> = {
  'unreachable': 'GitHub unreachable',
  'rate-limited': 'Rate limited',
  'moved': 'Repository moved',
  'not-found': 'Releases not found',
  'empty': 'No releases',
  'error': 'Check failed',
}

/** The project's Releases page, opened in the browser from a failed check.
 *  A fixed address: GitHub's web redirect carries it to the repository's
 *  current name. */
export const RELEASES_PAGE_URL = 'https://github.com/nubbymong/ai-code-conductor/releases'
