// The usage of every Claude Code account profile, as the Account usage page
// and a helper tab's strip show it (nubbymong/aicc_planning#509):
//  - The page never sends a request. It shows what main holds
//    (accountUsageNow): for an account a session uses, that session's own
//    status line figure, live (inSessionUsage); for an idle account, its
//    newest reading, its last session's or its last background check's.
//  - Only the background checker (usage-checker.ts, started by main) reads an
//    idle account from Anthropic, one at a time and hours apart, and only
//    it renews a lapsed sign-in (fetchAccountUsage). Every call it makes
//    waits out a rate limit (usage-rate-limit.ts).
// A session launched without the app's status line reports no figure, so its
// account is checked as one no session uses (setLiveUsageSessionReports).
//
// Each account profile has its own OAuth credentials file (its isolated home),
// so we can read that account's access token and call the same usage endpoint
// the live statusline uses — no PTY, no fake session.
//
// Accounts stay signed in (the refresh token is long-lived); only the short-lived
// access token lapses between sessions. When it lapses we mint a fresh one from
// the refresh token ourselves (see refreshProfileToken) so an idle-but-signed-in
// account still shows live usage without opening a session. That refresh is
// heavily guarded (below) because refresh tokens ROTATE — a careless refresh that
// raced Claude Code's own refresh, or failed to persist, would log the account out.
// The primary account, and an account whose sign-in folder has no owner-only
// verdict yet, are renewed by Claude Code itself instead (`claude auth status`,
// setClaudeCliRenewal). The card asks the user to sign in again ("Sign in
// again", needs-login) only when that is the one way back: no sign-in at all,
// a refresh token the service refused as expired or revoked (invalid_grant), a
// profile signed in to the same account as another, or to a different account
// than its label (nubbymong/aicc_planning#444). Anything else that kept a fresh
// figure from loading is tried again at a later background check, after a
// back-off (usage-checker.ts), never in a loop.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { listProfiles, getProfileConfigDir, readProfileAccountEmail, atomicWriteSecure, hardenCredentialFile, credentialFoldersVerdict, CREDENTIAL_FOLDER_REFUSAL, syncPrimaryCredentialsWithGlobal } from '../account-profiles'
import { isAccountActive } from '../../shared/account-types'
import type { AccountProfile } from '../../shared/account-types'
import { isProfileInUseByLiveSession, getClaudeProfileId, sessionsOnProfile, noteRemoteSessionProfile, remoteSessionsOnProfile } from '../claude-account-identity'
import { noteProfileRefreshInFlight } from '../profile-consumers'
import { parseUsage } from './usage-buckets'
import { loadSnapshots, saveSnapshots, type UsageSnapshot } from './usage-snapshots'
import { heldProfileFor } from './remote-tab-usage'
import { USAGE_HOST, TOKEN_HOST, parseRetryAfter, usageHostPauses } from './usage-rate-limit'
import { UsageChecker, type CheckOutcome, type CheckSchedule } from './usage-checker'
import { USAGE_DETAIL_RENEWING, USAGE_DETAIL_NOT_SIGNED_IN, USAGE_DETAIL_EXPIRED, USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_WRONG_ACCOUNT, USAGE_DETAIL_NO_READING, usageSignInProblem, type UsageSignInProblem, type AccountUsage, type UsageBucket, type CreditsInfo } from '../../shared/usage-types'
import { logWarn, logInfo } from '../debug-logger'

export type { AccountUsage } from '../../shared/usage-types'

interface StoredCreds {
  token: string | null
  expiresAt: number
  refreshToken: string | null
  /** The credentials file we actually read/parsed — where a refresh writes back. */
  credsPath: string | null
  /** True when the account has credential material (a refresh/access token) or a
   *  credentials file we just couldn't parse this instant. Only when this is FALSE
   *  do we treat the account as genuinely signed out (and show a "Sign in" prompt). */
  signedIn: boolean
}

/** Claude Code's public OAuth client id — used for the refresh_token grant. If it
 *  ever changes, refresh just gets rejected (no rotation, no harm) and we fall back
 *  to showing last-known usage / the "open a session" hint. */
const OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Read a profile's OAuth tokens + expiry + signed-in state from its isolated
 *  credentials file (falling back to global ~/.claude for the primary account).
 *  Retries a couple of times on a read/parse failure: Claude Code rewrites this
 *  file on its own token refresh, and a single read can catch it mid-write — a
 *  transient parse failure would otherwise masquerade as "not signed in". Async
 *  only for the retry backoff. Never throws. */
async function readProfileToken(profileId: string, isPrimary: boolean): Promise<StoredCreds> {
  const candidates = [path.join(getProfileConfigDir(profileId), '.claude', '.credentials.json')]
  if (isPrimary) candidates.push(path.join(os.homedir(), '.claude', '.credentials.json'))
  let fileSeen = false
  for (const p of candidates) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let raw: string
      try {
        raw = fs.readFileSync(p, 'utf8')
      } catch (e) {
        // Missing at this path -> try the next candidate. Any other read error
        // (e.g. a rename gap during Claude's refresh) gets one brief retry.
        if ((e as NodeJS.ErrnoException)?.code === 'ENOENT' || attempt >= 2) break
        await sleep(60)
        continue
      }
      fileSeen = true
      try {
        const c = JSON.parse(raw) as { claudeAiOauth?: { accessToken?: unknown; refreshToken?: unknown; expiresAt?: unknown } }
        const oauth = c.claudeAiOauth
        const token = typeof oauth?.accessToken === 'string' ? oauth.accessToken : null
        const refreshToken = typeof oauth?.refreshToken === 'string' && oauth.refreshToken.length > 0 ? oauth.refreshToken : null
        const expiresAt = typeof oauth?.expiresAt === 'number' ? oauth.expiresAt : 0
        return { token, expiresAt, refreshToken, credsPath: p, signedIn: !!token || !!refreshToken }
      } catch {
        // Parsed nothing — likely caught the file mid-rewrite. Brief retry.
        if (attempt < 2) await sleep(60)
      }
    }
  }
  // Never parsed a token. A credentials file that EXISTS but wouldn't parse is a
  // transient read, not a sign-out, so keep signedIn true to avoid a false "Sign
  // in"; only a genuinely absent file is treated as signed out.
  return { token: null, expiresAt: 0, refreshToken: null, credsPath: null, signedIn: fileSeen }
}

export type RawResult =
  | { ok: true; data: unknown }
  | { ok: false; httpStatus: number | null; retryAfterMs: number | null }

/** GET api.anthropic.com/api/oauth/usage with a bearer token. Resolves the
 *  parsed JSON, or an { httpStatus, retryAfterMs } marker on a non-2xx (so
 *  401 -> token lapsed, 429 -> the caller pauses the host, usage-rate-limit.ts;
 *  it is never sent again at once). */
async function fetchUsageRaw(token: string): Promise<RawResult> {
  const https = await import('https')
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: USAGE_HOST,
        path: '/api/oauth/usage',
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + token,
          'anthropic-beta': 'oauth-2025-04-20',
          'User-Agent': 'claude-code/2.1.34',
        },
        timeout: 8000,
      },
      (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => {
          const status = res.statusCode ?? null
          if (status && status >= 200 && status < 300) {
            try { resolve({ ok: true, data: JSON.parse(body) }) }
            catch { resolve({ ok: false, httpStatus: status, retryAfterMs: null }) }
          } else {
            resolve({ ok: false, httpStatus: status, retryAfterMs: parseRetryAfter(res.headers['retry-after'], Date.now()) })
          }
        })
      },
    )
    req.on('error', () => resolve({ ok: false, httpStatus: null, retryAfterMs: null }))
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, httpStatus: null, retryAfterMs: null }) })
    req.end()
  })
}

/**
 * One usage read through the host's rate limit pause (usage-rate-limit.ts):
 * nothing is sent while the usage host is paused (undefined: no read made);
 * a 429 pauses it, once, for every caller, and is never retried here; a
 * success resets its back-off. Exported for the tests, with the read itself
 * injectable.
 */
export async function readUsageThroughPause(read: () => Promise<RawResult>): Promise<RawResult | undefined> {
  if (usageHostPauses.pausedUntil(USAGE_HOST) !== null) return undefined
  const res = await read()
  if (res.ok) usageHostPauses.succeeded(USAGE_HOST)
  else if (res.httpStatus === 429) usageHostPauses.rateLimited(USAGE_HOST, res.retryAfterMs, 'usage read, HTTP 429')
  return res
}

// ── Token refresh ─────────────────────────────────────────────────────────
//
// Minting a fresh access token from the refresh token. This is the ONLY way to
// read usage for an account that's been idle long enough for its access token to
// lapse, without opening a session. It is guarded at the call site (fetchAccountUsage):
// only for signed-in accounts, only when the token is actually lapsed, and only when
// NO live session exists for the profile (so it can't race Claude Code's own refresh
// and rotate the token out from under a running session).

/** The app's renewal posts where Claude Code itself does (its TOKEN_URL),
 *  with the same client id (nubbymong/aicc_planning#444): TOKEN_HOST, from
 *  usage-rate-limit.ts, whose pause it waits out. */
const TOKEN_PATH = '/v1/oauth/token'
/** An answer larger than this is not read further (it then reads as one that
 *  cannot be parsed, and is tried again). A real one is a few hundred bytes. */
const TOKEN_BODY_MAX = 64 * 1024

/** What the token address answered, read by its HTTP status alone and, for a
 *  400 or 401, its OAuth `error` code alone. The body itself is never kept,
 *  returned or logged, except a 2xx's parsed data, which holds the new tokens.
 *  - `renewed`: a 2xx with a JSON body (parseRefreshResponse checks its tokens);
 *  - `expired`: a 400 or 401 whose error is invalid_grant, the service's answer
 *    for a refresh token that has expired or been revoked: the user must sign in;
 *  - `retry`: anything else (a redirect, a server error, a rate limit, a
 *    network failure or time-out, another refusal, a body that cannot be
 *    parsed). Not proof the sign-in is gone: tried again at a later
 *    background check, never shown as expired. A 429 carries the wait its
 *    Retry-After header names (`retryAfterMs`), for the pause. */
export type TokenAnswer =
  | { kind: 'renewed'; data: unknown }
  | { kind: 'expired'; httpStatus: number }
  | { kind: 'retry'; httpStatus: number | null; retryAfterMs?: number | null }

/** Pure: classify one answer of the token address (see TokenAnswer). `httpStatus`
 *  null is a network failure or a time-out. Exported for the tests. */
export function classifyTokenAnswer(httpStatus: number | null, body: string): TokenAnswer {
  if (httpStatus === null) return { kind: 'retry', httpStatus: null }
  if (httpStatus >= 200 && httpStatus < 300) {
    try { return { kind: 'renewed', data: JSON.parse(body) } } catch { return { kind: 'retry', httpStatus } }
  }
  if (httpStatus === 400 || httpStatus === 401) {
    let code: unknown
    try {
      const parsed: unknown = JSON.parse(body)
      code = parsed && typeof parsed === 'object' ? (parsed as { error?: unknown }).error : undefined
    } catch { code = undefined }
    if (code === 'invalid_grant') return { kind: 'expired', httpStatus }
  }
  return { kind: 'retry', httpStatus }
}

/** POST the token address (TOKEN_HOST) with a refresh_token grant. The refresh
 *  token travels only in the TLS body. */
async function postTokenRefresh(refreshToken: string): Promise<TokenAnswer> {
  const https = await import('https')
  const payload = JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: OAUTH_CLIENT_ID })
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: TOKEN_HOST,
        path: TOKEN_PATH,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'User-Agent': 'claude-code/2.1.34',
        },
        timeout: 10_000,
      },
      (res) => {
        let body = ''
        let overflow = false
        res.on('data', (c) => {
          if (overflow) return
          body += c
          if (body.length > TOKEN_BODY_MAX) { overflow = true; body = '' }
        })
        res.on('end', () => {
          const status = typeof res.statusCode === 'number' ? res.statusCode : null
          // An answer too large to read is one that cannot be parsed: retried.
          const answer: TokenAnswer = overflow ? { kind: 'retry', httpStatus: status } : classifyTokenAnswer(status, body)
          // A rate limit names its wait in a header, never in the body.
          if (answer.kind === 'retry' && status === 429) answer.retryAfterMs = parseRetryAfter(res.headers['retry-after'], Date.now())
          resolve(answer)
        })
      },
    )
    req.on('error', () => resolve({ kind: 'retry', httpStatus: null }))
    req.on('timeout', () => { req.destroy(); resolve({ kind: 'retry', httpStatus: null }) })
    req.write(payload)
    req.end()
  })
}

/** The fields a renewal persists. `refreshTokenExpiresAt` is the NEW refresh
 *  token's expiry (epoch ms), present only when the answer names one. */
export interface RefreshedTokens {
  accessToken: string
  refreshToken: string
  expiresAt: number
  refreshTokenExpiresAt?: number
}

/** Pure parse of a token-refresh response into the fields we persist. Exported +
 *  `now` injectable for testing. Returns null unless BOTH new tokens are present
 *  (a rotation that dropped the refresh token would be unsafe to persist).
 *  `refresh_token_expires_in` (seconds) becomes refreshTokenExpiresAt, the
 *  date the "Forced sign-in in N days" countdown reads (shared/account-auth.ts),
 *  so after the app's renewal it counts down for the new token, as after the
 *  CLI's own. */
export function parseRefreshResponse(
  data: unknown,
  now: number = Date.now(),
): RefreshedTokens | null {
  if (!data || typeof data !== 'object') return null
  const o = data as Record<string, unknown>
  const accessToken = typeof o.access_token === 'string' && o.access_token.length > 0 ? o.access_token : null
  const refreshToken = typeof o.refresh_token === 'string' && o.refresh_token.length > 0 ? o.refresh_token : null
  const expiresIn = typeof o.expires_in === 'number' ? o.expires_in : null
  if (!accessToken || !refreshToken) return null
  const out: RefreshedTokens = { accessToken, refreshToken, expiresAt: expiresIn ? now + expiresIn * 1000 : 0 }
  const refreshIn = o.refresh_token_expires_in
  if (typeof refreshIn === 'number' && Number.isFinite(refreshIn) && refreshIn > 0) out.refreshTokenExpiresAt = now + refreshIn * 1000
  return out
}

/** Atomically write refreshed tokens back into the credentials file, preserving
 *  every other field in `claudeAiOauth`. temp-file + rename so the file is never
 *  observed half-written by a concurrently-starting Claude.
 *
 *  Rotation safety: re-reads the file and ABORTS (returning false, file untouched)
 *  when its refresh token is no longer the one we spent on the grant — another
 *  writer (a /login completing in a login shell, or Claude's own refresh) rotated
 *  the lineage mid-flight, and theirs is NEWER; overwriting would destroy a live
 *  sign-in. Transient write errors are retried: the server-side rotation already
 *  happened, so giving up too easily would strand the account on a dead token.
 *
 *  Written only while the folder that holds the file still has a passing
 *  owner-only verdict in this run (the one checked before the refresh began):
 *  a folder replaced meanwhile is not written into.
 *
 *  The refresh token's expiry is the new token's (refreshTokenExpiresAt from
 *  the answer). An answer that rotates the token and names no expiry leaves
 *  none rather than the spent token's, which would count down, and turn red,
 *  for a token no longer in use; one that hands back the same refresh token
 *  keeps the expiry in force (nubbymong/aicc_planning#444). */
async function writeRefreshedCreds(
  credsPath: string,
  spentRefreshToken: string,
  t: RefreshedTokens,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!credentialFoldersVerdict([path.dirname(credsPath)]).ok) {
      logWarn('[account-usage] the sign-in folder no longer has a passing owner-only check; the refreshed token was not written')
      return false
    }
    try {
      const raw = fs.readFileSync(credsPath, 'utf8')
      const c = JSON.parse(raw) as { claudeAiOauth?: Record<string, unknown> }
      const current = c.claudeAiOauth?.refreshToken
      if (typeof current === 'string' && current.length > 0 && current !== spentRefreshToken) {
        logWarn('[account-usage] credentials rotated by another writer during refresh — keeping theirs, discarding ours')
        return false
      }
      const oauth: Record<string, unknown> = { ...(c.claudeAiOauth ?? {}), accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: t.expiresAt }
      if (t.refreshTokenExpiresAt !== undefined) oauth.refreshTokenExpiresAt = t.refreshTokenExpiresAt
      // A rotated token with no expiry named: the spent one's date is not its.
      // The same refresh token handed back: the expiry in force is still its own.
      else if (t.refreshToken !== spentRefreshToken) delete oauth.refreshTokenExpiresAt
      c.claudeAiOauth = oauth
      atomicWriteSecure(credsPath, JSON.stringify(c, null, 2), 0o600)
      // This path had no re-assert, unlike account-profiles' writeCredentialFile.
      // Keep the two credential writers symmetric so neither is a lone weak point.
      hardenCredentialFile(credsPath)
      return true
    } catch (e) {
      if (attempt < 2) { await sleep(100); continue }
      logWarn(`[account-usage] failed to persist refreshed token after retries: ${(e as Error)?.message ?? e}`)
    }
  }
  return false
}

/** What one renewal came to: the new access token, or none, and whether the
 *  service said the sign-in itself has expired (the only failure that asks
 *  the user to sign in again). `rateLimited`: not sent, or answered 429, while
 *  the token host is paused (usage-rate-limit.ts). */
type Renewal =
  | { ok: true; accessToken: string; expiresAt: number }
  | { ok: false; expired: boolean; rateLimited?: boolean }

/** Per-profile in-flight guard so two concurrent checks never double-refresh
 *  the same account and rotate twice. */
const refreshInFlight = new Map<string, Promise<Renewal>>()

/** The refresh token the credentials file holds now, or null when it cannot
 *  be read (never logged). */
function refreshTokenNowIn(credsPath: string): string | null {
  try {
    const c = JSON.parse(fs.readFileSync(credsPath, 'utf8')) as { claudeAiOauth?: { refreshToken?: unknown } }
    const rt = c.claudeAiOauth?.refreshToken
    return typeof rt === 'string' && rt.length > 0 ? rt : null
  } catch { return null }
}

/** Mint + persist a fresh access token for a profile. On any failure the
 *  credentials are untouched (a failed refresh NEVER logs the account out);
 *  `expired` is set only for the service's invalid_grant on the very refresh
 *  token the file still holds: one another writer replaced meanwhile is theirs,
 *  live, and the answer is only about the spent one. */
async function refreshProfileToken(profileId: string, refreshToken: string, credsPath: string): Promise<Renewal> {
  const existing = refreshInFlight.get(profileId)
  if (existing) return existing
  // nubbymong/aicc_planning#509: nothing goes to the token host while a rate
  // limit pauses it: no token is spent and nothing is written (checked before
  // the in-flight guard registers, so no consumer waits on a renewal that
  // never runs).
  if (usageHostPauses.pausedUntil(TOKEN_HOST) !== null) return { ok: false, expired: false, rateLimited: true }
  const run = (async (): Promise<Renewal> => {
    const res = await postTokenRefresh(refreshToken)
    if (res.kind === 'expired') {
      if (refreshTokenNowIn(credsPath) !== refreshToken) {
        logWarn(`[account-usage] token refresh refused for profile=${profileId} after another writer renewed it; keeping theirs`)
        return { ok: false, expired: false }
      }
      logWarn(`[account-usage] sign-in expired for profile=${profileId} (http=${res.httpStatus} invalid_grant); it must be signed in again`)
      return { ok: false, expired: true }
    }
    if (res.kind === 'retry') {
      // A rate limit pauses every call to the token host, with one log line
      // for the pause (usage-rate-limit.ts), not one per account.
      if (res.httpStatus === 429) {
        usageHostPauses.rateLimited(TOKEN_HOST, res.retryAfterMs ?? null, 'sign-in renewal, HTTP 429')
        return { ok: false, expired: false, rateLimited: true }
      }
      logWarn(`[account-usage] token refresh not completed for profile=${profileId} (http=${res.httpStatus ?? 'none'}); tried again at a later background check`)
      return { ok: false, expired: false }
    }
    usageHostPauses.succeeded(TOKEN_HOST)
    const parsed = parseRefreshResponse(res.data)
    if (!parsed) { logWarn(`[account-usage] token refresh response unparseable for profile=${profileId}`); return { ok: false, expired: false } }
    // Persist the ROTATED tokens immediately (a Claude spawning right now re-reads
    // this file for its own refresh, so landing the new lineage fast is what keeps
    // it signed in). writeRefreshedCreds aborts instead when ANOTHER writer rotated
    // mid-flight — their sign-in is newer than our rotation, keep theirs.
    if (!(await writeRefreshedCreds(credsPath, refreshToken, parsed))) return { ok: false, expired: false }
    logInfo(`[account-usage] refreshed access token for profile=${profileId}`)
    return { ok: true, accessToken: parsed.accessToken, expiresAt: parsed.expiresAt }
  })()
  refreshInFlight.set(profileId, run)
  // #49: publish the rotation so a consumer that starts NOW (a session, a
  // headless run, a cloud agent) waits for the new lineage to land instead of
  // reading a credential file whose refresh token this POST is about to spend.
  // Registered synchronously with the guard check that let us get here, so no
  // consumer can slip between "not in use" and "rotating".
  noteProfileRefreshInFlight(profileId, run)
  try { return await run } finally { refreshInFlight.delete(profileId) }
}

/** Last successful usage per profile. When a later fetch can't complete but the
 *  account is still signed in (lapsed token, 429 burst, network blip), we show
 *  these last-known figures flagged stale instead of blanking the card.
 *
 *  This used to be memory-only and was cleared on restart, which meant the one
 *  case it was most wanted in -- reopening the app and picking an account before
 *  any session has run -- was the one case it could not serve. It is now backed
 *  by usage-snapshots.json (see usage-snapshots.ts): the same map, rehydrated
 *  once per process and written through on every success. Nothing about the
 *  DECISION changes -- `resolveUsageOutcome` already models "stale figures with
 *  an age" and the UI already renders `stale` + `fetchedAt`. */
const lastGoodUsage = new Map<string, UsageSnapshot>()

let snapshotsLoaded = false

/** Rehydrate from disk once per process, on first use. */
function hydrateSnapshots(): void {
  if (snapshotsLoaded) return
  snapshotsLoaded = true
  for (const [id, snap] of loadSnapshots()) lastGoodUsage.set(id, snap)
}

// -- An account a session uses reads live from that session (plan P2; aicc_planning#378, #509) --
//
// An account with a session open already has its usage on screen: that
// session's status line carries the rate limits Claude Code reports on each
// update, and the watcher fans the buckets out (`recordLiveUsageForSession`,
// wired to the status line's fan-out through setStatuslineUsageSink in
// main/index). The page takes that figure and nothing else for the account:
// no GET and no token refresh, the primary as any other, and the background
// checker never queues it. The page shows (inSessionUsage):
//  - the newest figure its open sessions delivered, live, however long ago
//    the session's last update was: an idle session's account is not used,
//    so its figure still holds (#509: the 90-second expiry that turned an
//    idle session's card into "Last updated 10 min ago" is gone);
//  - before any of its open sessions has delivered one (no turn yet), it says
//    it is waiting for its session's first reading (`sessionReading` false)
//    and keeps the newest older figure with its time, or `waiting` with none;
//  - the status line carries no credits figure (its `rateLimitExtra` has no
//    currency), so the credits row shows the last fetched credits with the
//    time of that fetch, or no row.
// With several sessions on one account the newest reading wins.
//
// "A session open" is a Claude Code session on the profile now
// (sessionsOnProfile) that was launched with the app's status line
// (setLiveUsageSessionReports), or a session on another machine (an SSH tab)
// whose status line names this profile's account (remoteSessionsOnProfile;
// such a session runs on that machine's own sign-in and no local profile id,
// so its figure is matched by the email its status line reports), or a tab
// through the session helper there whose start read this profile's account
// (noteHelperTabSession, its 5-hour and weekly windows its reading). The other
// things that hold a profile (the sign-in probe, headless and Insights runs,
// cloud agents, a plain shell under the account) report no status line, so an
// account only they hold is idle for the page; the token refresh still waits
// for every one of them (isProfileInUseByLiveSession, at the refresh in
// fetchAccountUsage). A session launched without the app's status line reports
// nothing, so its account is idle for the page too.

interface LiveUsageEntry {
  buckets: UsageBucket[]
  fetchedAt: number
}

/** Latest session-delivered usage per profile, from any session: what an
 *  idle account's card shows after its last session ended, when that is
 *  newer than its last background check. */
const liveUsageByProfile = new Map<string, LiveUsageEntry>()

/** Latest delivered usage per session, with the profile it was filed under:
 *  what an account in use shows (the newest of its open sessions'). */
const liveUsageBySession = new Map<string, LiveUsageEntry & { profileId: string }>()

/** A delivered bucket, defensively -- the local bridge file is trusted, but a
 *  malformed record must not paint wrong numbers on the account page. */
function isLiveBucket(v: unknown): v is UsageBucket {
  if (!v || typeof v !== 'object') return false
  const b = v as Record<string, unknown>
  return typeof b.key === 'string' && typeof b.label === 'string' && typeof b.group === 'string'
    && typeof b.percent === 'number' && Number.isFinite(b.percent) && typeof b.resetsAt === 'string'
}

/** Which profile's folder a transcript lies in (the Tokenomics folder rule,
 *  profileOfTranscript), set by main; unset, nothing is recorded. */
let transcriptProfileOf: ((transcriptPath: string) => string | undefined) | null = null
export function setLiveUsageTranscriptProfile(resolve: ((transcriptPath: string) => string | undefined) | null): void {
  transcriptProfileOf = resolve
}

/** The most sessions the maps below keep an entry for: past it, the one that
 *  reported longest ago goes. */
const LIVE_SESSIONS_MAX = 256

/** The account profile a session on another machine reports as: the one
 *  whose email is the email its status line names, cached per session and
 *  email so a status tick does not read the profile list each time. A miss
 *  is not kept: an account added here while the session reports is matched
 *  at its next report. */
const remoteProfileCache = new Map<string, { email: string; profileId: string }>()

function profileForReportedEmail(sessionId: string, email: string): string | undefined {
  const cached = remoteProfileCache.get(sessionId)
  if (cached && cached.email === email) return cached.profileId
  let profileId: string | undefined
  try { profileId = heldProfileFor(email, listProfiles()) } catch { profileId = undefined }
  remoteProfileCache.delete(sessionId)
  if (!profileId) return undefined
  remoteProfileCache.set(sessionId, { email, profileId })
  // Bounded: an entry per session seen; the oldest goes past the bound.
  if (remoteProfileCache.size > LIVE_SESSIONS_MAX) { const first = remoteProfileCache.keys().next().value; if (first !== undefined) remoteProfileCache.delete(first) }
  return profileId
}

/** File a reading a session delivered, under the profile it runs on: the
 *  profile's newest session reading, and the session's own. The session's
 *  entry is set again, not updated in place, so the maps keep the order of
 *  the last report and the bound drops the session that reported longest
 *  ago, never one still reporting. */
function fileLiveReading(sessionId: string, profileId: string, buckets: UsageBucket[], now: number): void {
  const entry = { buckets, fetchedAt: now }
  liveUsageByProfile.set(profileId, entry)
  liveUsageBySession.delete(sessionId)
  liveUsageBySession.set(sessionId, { ...entry, profileId })
  if (liveUsageBySession.size > LIVE_SESSIONS_MAX) { const first = liveUsageBySession.keys().next().value; if (first !== undefined) liveUsageBySession.delete(first) }
}

/**
 * Record the usage a live session just delivered, keyed by the PROFILE it runs
 * under (the primary's as any other's):
 *  - a session on this computer, only when its transcript lies in that
 *    profile's folder (profileOfTranscript); a write from the session's
 *    previous run under another profile (Switch account keeps the session id)
 *    is not filed;
 *  - a session with no local profile (an SSH tab, on its machine's own
 *    sign-in), under the profile whose email is the one its status line
 *    reports (`accountEmail`), when this computer holds one; that session
 *    then counts as open on the profile (noteRemoteSessionProfile).
 * An empty or all-malformed set is ignored (nothing to show). `hasCredits` is
 * not kept: the status line has no credits figure to show, so the credits row
 * comes from the last fetch (see newestFigure).
 */
export function recordLiveUsageForSession(sessionId: string, buckets: unknown, hasCredits: boolean, transcriptPath?: unknown, now: number = Date.now(), accountEmail?: unknown): void {
  if (typeof sessionId !== 'string' || !sessionId) return
  if (!Array.isArray(buckets)) return
  const clean = buckets.filter(isLiveBucket)
  if (clean.length === 0) return
  const localProfile = getClaudeProfileId(sessionId)
  let profileId: string | undefined
  if (localProfile) {
    let owner: string | undefined
    try { owner = typeof transcriptPath === 'string' && transcriptProfileOf ? transcriptProfileOf(transcriptPath) : undefined } catch { owner = undefined }
    if (owner !== localProfile) return
    profileId = localProfile
  } else {
    // A session's own report carries its transcript path. A frame of a tab
    // through the session helper carries none (the bars it shows are the
    // reading main holds, statusline-watcher.ts dispatchHelperStatus), so it
    // is never filed here: its own windows come in by recordHelperTabUsage.
    if (typeof transcriptPath !== 'string' || !transcriptPath) return
    if (typeof accountEmail !== 'string' || !accountEmail) return
    profileId = profileForReportedEmail(sessionId, accountEmail)
    // An account this computer does not hold (a switch on that machine) is
    // forgotten: the session no longer counts as open on the earlier one.
    noteRemoteSessionProfile(sessionId, profileId ?? '')
    if (!profileId) return
  }
  fileLiveReading(sessionId, profileId, clean, now)
}

// -- A tab through the session helper on another machine (#509) --
//
// Such a tab runs Claude Code on that machine's own sign-in of an account
// this computer holds (statusline-watcher.ts setHelperAccount found the
// profile with the email the tab's start read). It is a session open on that
// account: the page counts the account In use and the background checker
// never queues it. Its frames carry the 5-hour and weekly windows Claude Code
// there reports to its status line (and nothing else of the account's usage:
// no per-model window, no credits), and those are the session's live reading.
// Display only, as for an SSH tab: the tab uses none of this profile's own
// sign-in, so the renewal guards (isProfileInUseByLiveSession) do not read it.

/** A helper tab's session is open on the account of `profileId` here, or,
 *  with null, ended (the tab ended, or a new start of it moved it to another
 *  account): its reading then goes with it. */
export function noteHelperTabSession(tabId: string, profileId: string | null): void {
  if (typeof tabId !== 'string' || !tabId) return
  noteRemoteSessionProfile(tabId, typeof profileId === 'string' ? profileId : '')
  if (!profileId) liveUsageBySession.delete(tabId)
}

/** The windows a helper tab's frame reported (remote-tab-usage.ts
 *  helperFrameBuckets), as its session's live reading of the account it is
 *  open on. Nothing is filed for a tab not open on that profile (one that
 *  ended, or moved to another account), or with no window to show. */
export function recordHelperTabUsage(tabId: string, profileId: string, buckets: unknown, now: number = Date.now()): void {
  if (typeof tabId !== 'string' || !tabId || typeof profileId !== 'string' || !profileId) return
  if (!Array.isArray(buckets)) return
  const clean = buckets.filter(isLiveBucket)
  if (clean.length === 0) return
  if (!remoteSessionsOnProfile(profileId).includes(tabId)) return
  fileLiveReading(tabId, profileId, clean, now)
}

/** Whether a session reports usage on the app's status line: false for one
 *  launched without it (per-session-settings.ts
 *  sessionLaunchedWithoutAppStatusLine), set by main. Unset, or for a session
 *  it does not know, every session counts as reporting. */
let sessionReports: (sessionId: string) => boolean = () => true
export function setLiveUsageSessionReports(fn: ((sessionId: string) => boolean) | null): void {
  sessionReports = fn ?? (() => true)
}

/** The sessions open on the profile that report usage on a status line: this
 *  computer's launched with the app's status line, and those on other
 *  machines that report as its account (SSH tabs and helper tabs). */
function openSessionsOn(profileId: string): string[] {
  const local = sessionsOnProfile(profileId).filter((sid) => {
    try { return sessionReports(sid) !== false } catch { return true }
  })
  return [...local, ...remoteSessionsOnProfile(profileId)]
}

/** Whether a session is open on the profile: the page then shows the
 *  account from that session alone (inSessionUsage), and the background
 *  checker never queues it. */
function hasRunningSession(profileId: string): boolean {
  return openSessionsOn(profileId).length > 0
}

/** The newest figure the profile's open sessions delivered, or undefined
 *  before the first. A window the newest does not report is taken from the
 *  newest of the others that does: a helper tab reports only its 5-hour and
 *  weekly windows, so with a session on this computer open on the same
 *  account the card keeps that session's other windows (the weekly limits by
 *  model) rather than losing them each time the tab reports. */
function openSessionFigure(profileId: string): LiveUsageEntry | undefined {
  const readings: LiveUsageEntry[] = []
  for (const sid of openSessionsOn(profileId)) {
    const e = liveUsageBySession.get(sid)
    if (!e || e.profileId !== profileId) continue
    readings.push(e)
  }
  if (readings.length === 0) return undefined
  // Newest first; of two at the same time, the first found.
  readings.sort((a, b) => b.fetchedAt - a.fetchedAt)
  const best = readings[0]
  const keys = new Set(best.buckets.map((b) => b.key))
  const more: UsageBucket[] = []
  for (const r of readings.slice(1)) {
    for (const b of r.buckets) if (!keys.has(b.key)) { keys.add(b.key); more.push(b) }
  }
  return more.length === 0 ? best : { buckets: [...best.buckets, ...more], fetchedAt: best.fetchedAt }
}

interface ShownFigure {
  buckets: UsageBucket[]
  fetchedAt: number
  credits?: CreditsInfo
  /** When the credits were fetched, set only when that is not `fetchedAt`. */
  creditsFetchedAt?: number
}

/** A figure with the last fetched credits beside it (a delivered figure has
 *  none), with the time of that fetch. */
function withLastCredits(profileId: string, f: LiveUsageEntry): ShownFigure {
  const last = lastGoodUsage.get(profileId)
  const shown: ShownFigure = { buckets: f.buckets, fetchedAt: f.fetchedAt }
  if (last?.credits) { shown.credits = last.credits; shown.creditsFetchedAt = last.fetchedAt }
  return shown
}

/** The newest figure the page has for a profile: the one its sessions last
 *  delivered, or the last one fetched (usage-snapshots.json), whichever is
 *  newer, or undefined for none. A delivered figure has no credits, so it
 *  takes the last fetched credits, with the time of that fetch. */
function newestFigure(profileId: string): ShownFigure | undefined {
  const live = liveUsageByProfile.get(profileId)
  const last = lastGoodUsage.get(profileId)
  if (live && (!last || live.fetchedAt >= last.fetchedAt)) return withLastCredits(profileId, live)
  if (!last) return undefined
  const shown: ShownFigure = { buckets: last.buckets, fetchedAt: last.fetchedAt }
  if (last.credits) shown.credits = last.credits
  return shown
}

/** An `ok` reading of a figure. */
function okOf(base: AccountUsage, f: ShownFigure, extra: Partial<AccountUsage>): AccountUsage {
  const out: AccountUsage = { ...base, status: 'ok', buckets: f.buckets, fetchedAt: f.fetchedAt, ...extra }
  if (f.credits) out.credits = f.credits
  if (f.creditsFetchedAt !== undefined) out.creditsFetchedAt = f.creditsFetchedAt
  return out
}

/**
 * What the page shows for an account a session uses, with no request of any
 * kind (see the block comment above): the newest figure its open sessions
 * delivered, live (`sessionReading` true); before the first, Not signed in
 * when the account has no sign-in at all (its credentials file is read,
 * nothing is refreshed), else the newest older figure with its time
 * (`sessionReading` false, `stale`), else `waiting`.
 */
async function inSessionUsage(base: AccountUsage, profileId: string, isPrimary: boolean): Promise<AccountUsage> {
  const live = openSessionFigure(profileId)
  if (live) return okOf(base, withLastCredits(profileId, live), { inSession: true, sessionReading: true, stale: false })
  const creds = await readProfileToken(profileId, isPrimary)
  if (!creds.signedIn) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_NOT_SIGNED_IN }
  const figure = newestFigure(profileId)
  if (figure) return okOf(base, figure, { inSession: true, sessionReading: false, stale: true })
  return { ...base, status: 'waiting', inSession: true, sessionReading: false, detail: "waiting for its session's first reading" }
}

/** Test seam: the live cache is module state and outlives a test file otherwise. */
export function _resetLiveUsageForTest(): void { liveUsageByProfile.clear(); liveUsageBySession.clear(); remoteProfileCache.clear() }

/** Test seam: reset the hydrate latch + last-good map so a test can seed fresh
 *  snapshots. Without it the once-per-process hydrate keeps the first test's view. */
export function _resetSnapshotsForTest(): void { lastGoodUsage.clear(); lastCheckResult.clear(); snapshotsLoaded = false }

/** Pure decision: given the account's signed-in state, whether its token was
 *  usable, the fetch result (if we made one), and any cached usage, produce the
 *  AccountUsage to show. Exported + pure so the whole state matrix is unit-tested.
 *
 *  `needs-login` (the card's "Sign in again") means the user must sign in, and
 *  is set only for: no sign-in at all; a sign-in the service refused as expired
 *  or revoked, or a primary Claude Code says is signed out (`expired`); a
 *  duplicate or wrong-account profile (`signInProblem`), each with its shared
 *  detail constant (shared/usage-types.ts). Every other way a fresh figure did not load is the
 *  signed-in hint (detail "signed in, refreshing") or the last figure, stale,
 *  tried again at a later background check. */
export function resolveUsageOutcome(
  base: AccountUsage,
  input: { signedIn: boolean; tokenUsable: boolean; fetch?: RawResult; expired?: boolean; signInProblem?: UsageSignInProblem },
  cached: { buckets: UsageBucket[]; credits?: CreditsInfo; fetchedAt: number } | undefined,
): AccountUsage {
  if (!input.signedIn) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_NOT_SIGNED_IN }
  // The card names the accounts (signInProblem) and offers the sign-in that
  // clears it: as its own account for a duplicate, as its label otherwise.
  if (input.signInProblem?.kind === 'duplicate') return { ...base, status: 'needs-login', detail: USAGE_DETAIL_DUPLICATE, signInProblem: input.signInProblem }
  if (input.signInProblem?.kind === 'wrong-account') return { ...base, status: 'needs-login', detail: USAGE_DETAIL_WRONG_ACCOUNT, signInProblem: input.signInProblem }
  if (input.expired) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_EXPIRED }

  const staleOr = (fallback: AccountUsage): AccountUsage =>
    cached
      ? { ...base, status: 'ok', stale: true, buckets: cached.buckets, credits: cached.credits, fetchedAt: cached.fetchedAt }
      : fallback

  // The app renews a lapsed sign-in itself, in its background check (or
  // Claude Code does, for the primary): nothing for the user to open. Since
  // nubbymong/aicc_planning#509 this is the check's own record only: the page
  // shows an idle account's last reading, or that it has none yet.
  const refreshHint: AccountUsage = { ...base, status: 'error', detail: USAGE_DETAIL_RENEWING }

  // Signed in but no usable token, or we never fetched -> can't fetch live; show
  // last-known usage, else the refreshing hint. Never "Sign in".
  if (!input.tokenUsable || !input.fetch) return staleOr(refreshHint)

  const res = input.fetch
  if (!res.ok) {
    // A 401/403 on a signed-in account means the token lapsed just now -> refreshing.
    if (res.httpStatus === 401 || res.httpStatus === 403) return staleOr(refreshHint)
    // 429-after-retries / network error -> last-known if we have it, else the error.
    return staleOr({ ...base, status: 'error', detail: res.httpStatus ? `HTTP ${res.httpStatus}` : 'network error' })
  }
  const parsed = parseUsage(res.data)
  return { ...base, status: 'ok', stale: false, buckets: parsed.buckets, credits: parsed.credits }
}

/** Usage track MP3, D5: whether Claude Code's usage may be read now. Set at
 *  start from main's launch rule (provider-launch-gate.ts,
 *  providerProbeRefusal), injected rather than imported for the same reason
 *  as setClaudeCliProbeAllowed: that rule's accounts graph must not load
 *  here. Set before the usage handlers are registered; until then usage is
 *  read as it always was. An answer that throws is a no (fail closed). */
let usageAllowed: () => boolean = () => true

export function setClaudeAccountDataAllowed(allowed: () => boolean): void {
  usageAllowed = allowed
}

/** Whether anything of Claude Code may be read for the usage surfaces now
 *  (the Account usage page and the credential state it and Insights show). */
export function claudeAccountDataAllowed(): boolean {
  try { return usageAllowed() === true } catch { return false }
}

/** How a lapsed sign-in the app does not renew itself is renewed: the primary
 *  account's (its sign-in is kept in step with the user's own ~/.claude, which
 *  Claude Code outside the app also uses) and one whose sign-in folder has no
 *  owner-only verdict yet in this run (the first open after a start). Main sets
 *  it to readClaudeCliAuth: Claude Code's own `claude auth status` in the
 *  account's home, with no window and no shell, a 10 s limit, the account held
 *  while it runs and any renewal under way waited for. Never `claude -p`, which
 *  bills a model call. Injected for the same reason as setClaudeAccountDataAllowed
 *  (that module's launch graph must not load here). Unset, those accounts are
 *  not renewed by the background check (the card keeps its last reading; a
 *  terminal in the account renews it, as before). Its answer is not read: the credentials file is,
 *  afterwards. */
let cliRenewal: ((profileId: string) => Promise<unknown>) | null = null

export function setClaudeCliRenewal(renew: ((profileId: string) => Promise<unknown>) | null): void {
  cliRenewal = renew
}

/** Which profiles must sign in again although they hold a sign-in: one
 *  signed in to the same account as another active, signed-in profile, or to a
 *  different account than its label. Set by main to readClaudeSignInProblem
 *  (account-auth-info.ts), built on the cross-check the page's banners read.
 *  Unset, an answer that throws, or one of the wrong shape, is no problem. */
let signInProblem: ((profileId: string) => UsageSignInProblem | null) | null = null

export function setClaudeSignInProblem(check: ((profileId: string) => UsageSignInProblem | null) | null): void {
  signInProblem = check
}

/** The same check for every profile at once, for a pass over all of them
 *  (the page's stream): main sets it to readClaudeSignInProblems, which reads
 *  the profile list and every profile's files once and answers for each, so
 *  a pass reads them once rather than once per account. Unset, or one that
 *  throws, the pass asks the one-profile check per account. */
let signInProblems: (() => (profileId: string) => UsageSignInProblem | null) | null = null

export function setClaudeSignInProblems(readAll: (() => (profileId: string) => UsageSignInProblem | null) | null): void {
  signInProblems = readAll
}

/** A profile's sign-in problem: through `lookup` (a pass's one read of every
 *  profile) when given, else the one-profile check. */
type SignInProblemLookup = (profileId: string) => UsageSignInProblem | null

function signInProblemOf(profileId: string, lookup?: SignInProblemLookup): UsageSignInProblem | null {
  try { return usageSignInProblem(lookup ? lookup(profileId) : signInProblem ? signInProblem(profileId) : null) } catch { return null }
}

/** One read of every profile's sign-in problem for a pass, or undefined (the
 *  pass then asks per account). */
function signInProblemsNow(): SignInProblemLookup | undefined {
  if (!signInProblems) return undefined
  try {
    const lookup = signInProblems()
    return typeof lookup === 'function' ? lookup : undefined
  } catch { return undefined }
}

/** A token within 60 s of its expiry is treated as unusable, so a request that
 *  would 401 is not spent. */
function tokenUsableNow(creds: Pick<StoredCreds, 'token' | 'expiresAt'>): boolean {
  return !!creds.token && !(creds.expiresAt > 0 && creds.expiresAt < Date.now() + 60_000)
}

/** The primary's sign-in brought in step with the user's own ~/.claude
 *  (syncPrimaryCredentialsWithGlobal: freshest wins, both sides checked to be
 *  the primary account), as a session on the primary does at its start and its
 *  end. Best-effort. */
function syncPrimarySignIn(): void {
  try { syncPrimaryCredentialsWithGlobal() } catch { /* best-effort, as at a session's start and end */ }
}

/** Which way a lapsed sign-in is renewed: the app's own POST for an account
 *  whose sign-in folder passed the owner-only check this run; Claude Code's
 *  `claude auth status` for the primary and for a folder with no verdict yet;
 *  none for a refused folder. The primary's folder is not asked here: its
 *  credentials file may be the global one, and the status probe checks the
 *  account's own folders before it runs. */
function renewalRoute(isPrimary: boolean, credsPath: string): 'app' | 'cli' | null {
  if (isPrimary) return 'cli'
  const folder = credentialFoldersVerdict([path.dirname(credsPath)])
  if (folder.ok) return 'app'
  return folder.message === CREDENTIAL_FOLDER_REFUSAL ? null : 'cli'
}

/** Whether an answer of the CLI renewal is Claude Code's own `auth status`
 *  saying the account is not signed in (readClaudeCliAuth: `source`
 *  'cli-status', `authenticated` false). An answer from the credential-file
 *  fallback, a "not checked" one, or anything else is not. */
function cliSaysSignedOut(answer: unknown): boolean {
  if (!answer || typeof answer !== 'object') return false
  const a = answer as { authenticated?: unknown; source?: unknown }
  return a.source === 'cli-status' && a.authenticated === false
}

/**
 * Renew a lapsed sign-in through Claude Code itself (cliRenewal), then read
 * the credentials file again. For the primary its sign-in is first brought in
 * step with the user's own ~/.claude (a fresher token there is used, and the
 * CLI never spends a refresh token that one already replaced), and afterwards
 * the renewed one goes back there, so Claude Code outside the app stays signed
 * in. `cliSignedOut`: Claude Code's own answer was "not signed in", for the
 * sign-in the app then reads (the profile's own file, not ~/.claude's). Null
 * when no route is set: nothing ran.
 *
 * Residual window (nubbymong/aicc_planning#444 review; owed to the pre-stable
 * ADR-009 pass): after the first sync the profile and ~/.claude hold the same
 * refresh token. Once `auth status` renews it in the profile's home, ~/.claude
 * holds the spent one until the second sync, which runs as soon as the CLI
 * returns: normally well under a second, at most its 10 s limit. A Claude Code
 * outside the app that renews from ~/.claude in that window, or at the same
 * moment as the CLI here, spends the same token and can lose its sign-in. It is
 * the exposure a session on the primary already has (its start and end sync
 * the same way). Not narrowed further by syncing while the CLI runs: a file
 * caught mid-write there could let the older global copy win the freshest-wins
 * sync and overwrite the renewed token.
 */
async function renewThroughCli(profileId: string, isPrimary: boolean): Promise<{ creds: StoredCreds; cliSignedOut: boolean } | null> {
  const renew = cliRenewal
  if (!renew) return null
  if (isPrimary) {
    syncPrimarySignIn()
    const synced = await readProfileToken(profileId, true)
    if (!synced.signedIn || tokenUsableNow(synced)) return { creds: synced, cliSignedOut: false }
  }
  let answer: unknown
  try { answer = await renew(profileId) } catch { answer = undefined /* the CLI did not answer: nothing renewed */ }
  // Straight back into ~/.claude, before anything else runs (see above).
  if (isPrimary) syncPrimarySignIn()
  const creds = await readProfileToken(profileId, isPrimary)
  // `auth status` ran in the profile's own home, so its "not signed in" is
  // about that home only. With no credentials file there the primary's read
  // falls back to ~/.claude, whose sign-in the CLI never saw: its answer is
  // then not taken as the account signing out (review P4-8).
  const ownFile = path.join(getProfileConfigDir(profileId), '.claude', '.credentials.json')
  return { creds, cliSignedOut: creds.credsPath === ownFile && cliSaysSignedOut(answer) }
}

/** An account's `off` result: names from the profile list only, nothing read. */
function offUsage(profile: AccountProfile | undefined, profileId: string): AccountUsage {
  return {
    profileId,
    email: profile?.accountEmail || null,
    name: profile?.name || 'Account',
    isPrimary: !!profile?.isPrimary,
    active: profile ? isAccountActive(profile) : true,
    status: 'off',
    buckets: [],
    fetchedAt: Date.now(),
  }
}

const KNOWN_LABELS_MAX = 64
const KNOWN_LABEL_MAX_LENGTH = 64

/**
 * The bucket labels of the saved figures (usage-snapshots.json) and the live
 * ones sessions delivered, once each, in first-seen order: what the Settings
 * toggles list, with no network call and no credential read (usage track MP3).
 * Bounded: at most 64 labels of at most 64 characters.
 */
export function knownUsageLabels(): string[] {
  hydrateSnapshots()
  const out: string[] = []
  const add = (buckets: UsageBucket[]) => {
    for (const b of buckets) {
      const l = typeof b?.label === 'string' ? b.label : ''
      if (!l || l.length > KNOWN_LABEL_MAX_LENGTH || out.includes(l)) continue
      if (out.length >= KNOWN_LABELS_MAX) return
      out.push(l)
    }
  }
  for (const snap of lastGoodUsage.values()) add(snap.buckets)
  for (const live of liveUsageByProfile.values()) add(live.buckets)
  return out
}

/**
 * Each active profile's newest figure, as the Account usage page draws its
 * cards at once before their fresh reads land (nubbymong/aicc_planning#445):
 * the figure its sessions last delivered, or the last one fetched
 * (usage-snapshots.json), whichever is newer (newestFigure), marked stale and
 * with its own time. Read-only: no credential file, no token refresh, no
 * request, and only the profile list's own names (no home is read). With
 * Claude Code switched off (D5) nothing is read and the answer is none; a
 * parked profile is never read, so it has none here either.
 */
export function lastKnownUsage(): AccountUsage[] {
  if (!claudeAccountDataAllowed()) return []
  hydrateSnapshots()
  const out: AccountUsage[] = []
  for (const p of listProfiles()) {
    if (!isAccountActive(p)) continue
    const figure = newestFigure(p.id)
    if (!figure) continue
    const row: AccountUsage = {
      profileId: p.id,
      email: p.accountEmail || null,
      name: p.name || 'Account',
      isPrimary: !!p.isPrimary,
      active: true,
      status: 'ok',
      stale: true,
      buckets: figure.buckets,
      fetchedAt: figure.fetchedAt,
    }
    if (figure.credits) row.credits = figure.credits
    if (figure.creditsFetchedAt !== undefined) row.creditsFetchedAt = figure.creditsFetchedAt
    out.push(row)
  }
  return out
}

/**
 * One background check of one profile (usage-checker.ts is its one caller in
 * the app; nubbymong/aicc_planning#509): signed-out, expired, duplicate or
 * wrong-account -> needs-login; signed-in but not readable -> last-known
 * (stale) or the renewing hint; success -> fresh.
 * Renews a lapsed token (guarded) so an idle account's figure can be read
 * without opening a session. Every call waits out a rate limit on its host
 * (usage-rate-limit.ts): nothing is sent to a paused host, and a 429 pauses it
 * for every caller, never retried at once. An account a running session uses
 * is not read at all: it shows that session's figure (inSessionUsage).
 *
 * `noRefresh` suppresses the single-use refresh-token rotation entirely (#447):
 * a lapsed token then simply falls back to the last-known snapshot; a valid
 * token still reads. Never rotates, so it is always safe next to a spawn.
 */
export async function fetchAccountUsage(profileId: string, opts?: { noRefresh?: boolean }): Promise<AccountUsage> {
  const profiles = listProfiles()
  const profile = profiles.find((p) => p.id === profileId)
  // D5: Claude Code switched off (or its setting unreadable) reads nothing:
  // before the credential file is located, before any refresh, before any GET.
  if (!claudeAccountDataAllowed()) return offUsage(profile, profileId)
  hydrateSnapshots()
  const isPrimary = !!profile?.isPrimary
  const active = profile ? isAccountActive(profile) : true
  const base: AccountUsage = {
    profileId,
    email: profile?.accountEmail || readProfileAccountEmail(profileId),
    name: profile?.name || 'Account',
    isPrimary,
    active,
    status: 'error',
    buckets: [],
    fetchedAt: Date.now(),
  }
  if (!profile) return { ...base, detail: 'unknown profile' }

  // Parked account: list it, but do NO network poll and NO token refresh. A
  // refresh rotates the single-use token — doing that to an account the user
  // deliberately parked is the opposite of parked, and burns a request against
  // the IP burst limit for a card that only needs to say "inactive". Return
  // before readProfileToken/refresh/fetch so none of that runs.
  if (!active) return { ...base, status: 'inactive' }

  // An account a running session uses (plan P2; aicc_planning#378): its usage
  // is that session's own status line figure, so it is never fetched, the
  // primary as any other: no GET and no refresh, whatever the figure's age,
  // its credits or whether one has arrived yet (inSessionUsage).
  if (hasRunningSession(profileId)) return inSessionUsage(base, profileId, isPrimary)

  const creds = await readProfileToken(profileId, isPrimary)
  let signedIn = creds.signedIn
  let token = creds.token
  let expiresAt = creds.expiresAt
  // 60s skew guard: a token within 60s of expiry is treated as unusable so we
  // don't burn a request that will 401.
  let tokenUsable = tokenUsableNow(creds)

  // A profile signed in to the same account as another, or to a different
  // account than its label, must be signed in again (as its own account): no
  // renewal (a renewal in one duplicate spends the other's refresh token) and
  // no request. A profile with no sign-in at all says that first.
  const problem = signedIn ? signInProblemOf(profileId) : null
  if (problem) return noteCheck(profileId, resolveUsageOutcome(base, { signedIn, tokenUsable: false, signInProblem: problem }, undefined))

  // Auto-refresh a lapsed token so an idle-but-signed-in account still shows live
  // usage without opening a session. GUARDS (all must hold): signed in, we have a
  // refresh token + the creds path to write back, the token is actually lapsed,
  // and no live session is using this profile. Refresh tokens rotate
  // (single-use), so a careless refresh here logs the account out:
  //  - The PRIMARY is never renewed by the app's own POST: its credentials are
  //    shared with the global ~/.claude (credsPath can literally BE the global
  //    file), which `claude` runs OUTSIDE CCC read — rotating under them strands
  //    every external terminal. Claude Code renews it instead (`claude auth
  //    status`, renewThroughCli), with its sign-in synced with the global one
  //    before and after, as a session on the primary is (renewThroughCli names
  //    the short window that leaves, owed to the pre-stable ADR-009 pass).
  //    Non-primary profiles live in CCC-managed isolated homes, so their only
  //    consumers are things CCC knows about, and the live-session guard below
  //    covers them.
  //  - isProfileInUseByLiveSession covers interactive sessions (the identity
  //    maps) AND every registered consumer in profile-consumers.ts: the
  //    `claude auth status` probe (#258), and since #48 the headless spawner,
  //    Insights runs, cloud agents and the profile-pinned shell-only shells
  //    (plain shells + the add-account /login shell) -- each of which reads,
  //    and can rotate, the profile's token for as long as it runs.
  //  - The other ordering (#49) is closed by the refresh itself: it publishes
  //    its in-flight promise (noteProfileRefreshInFlight) and a consumer that
  //    starts mid-rotation waits for it (waitForProfileRefresh) before reading
  //    the credential file.
  //  - The app's POST rewrites the account's sign-in, so it runs only when the
  //    folder that holds it has passed the app's owner-only check in this run
  //    (credentialFoldersVerdict, which only reads the verdict; with none yet it
  //    starts the check). A refused folder: no token is spent and nothing is
  //    written; the card falls back as with noRefresh. A folder with no verdict
  //    yet (the first open after a start) is renewed by Claude Code instead,
  //    which waits for the check itself before it runs in the account's home.
  //  - #509: while a rate limit pauses the token host, neither route runs (the
  //    app's POST checks the pause itself, refreshProfileToken; Claude Code's
  //    `auth status` renews at the same host, so it waits too).
  let expired = false
  if (!opts?.noRefresh && !tokenUsable && signedIn && creds.refreshToken && creds.credsPath && !isProfileInUseByLiveSession(profileId)) {
    const route = renewalRoute(isPrimary, creds.credsPath)
    if (route === 'app') {
      const refreshed = await refreshProfileToken(profileId, creds.refreshToken, creds.credsPath)
      if (refreshed.ok) {
        token = refreshed.accessToken
        expiresAt = refreshed.expiresAt
        tokenUsable = true
      } else {
        expired = refreshed.expired
      }
    } else if (route === 'cli' && usageHostPauses.pausedUntil(TOKEN_HOST) === null) {
      const renewal = await renewThroughCli(profileId, isPrimary)
      const after = renewal?.creds
      if (after && !after.signedIn) {
        // Claude Code found no sign-in left in the account's home.
        signedIn = false
      } else if (after && tokenUsableNow(after)) {
        token = after.token
        expiresAt = after.expiresAt
        tokenUsable = true
      } else if (renewal?.cliSignedOut && isPrimary) {
        // Claude Code itself says the primary is not signed in and its token
        // is still lapsed: nothing renews it, so the user must sign in. A
        // folder with no verdict yet is not judged here: the next read renews
        // it through the app's own POST, whose answer is the one read.
        expired = true
      }
    }
  }

  let fetched: RawResult | undefined
  if (signedIn && tokenUsable && token) {
    const t = token
    fetched = await readUsageThroughPause(() => fetchUsageRaw(t))
    // A rate limit has its one line for the pause (usage-rate-limit.ts).
    if (fetched && !fetched.ok && fetched.httpStatus && fetched.httpStatus !== 401 && fetched.httpStatus !== 403 && fetched.httpStatus !== 429) {
      logWarn(`[account-usage] fetch failed profile=${profileId} http=${fetched.httpStatus}`)
    }
  }

  const result = resolveUsageOutcome(base, { signedIn, tokenUsable, fetch: fetched, expired }, lastGoodUsage.get(profileId))
  if (result.status === 'ok' && !result.stale) {
    lastGoodUsage.set(profileId, { buckets: result.buckets, credits: result.credits, fetchedAt: result.fetchedAt })
    saveSnapshots(lastGoodUsage)
  }
  return noteCheck(profileId, result)
}

// -- What the page shows: what main holds, never a request (#509) --

/** The last background check's answer per profile, for a card that must sign
 *  in again: kept in memory only, and set aside once the account's sign-in
 *  is written after it (a sign-in again). */
const lastCheckResult = new Map<string, { at: number; result: AccountUsage }>()

function noteCheck(profileId: string, result: AccountUsage): AccountUsage {
  lastCheckResult.set(profileId, { at: Date.now(), result })
  return result
}

/** When the profile's credentials file was last written (epoch ms), or null
 *  when it cannot be read. Stat only: nothing in it is read. */
function signInWrittenAt(profileId: string): number | null {
  try { return fs.statSync(path.join(getProfileConfigDir(profileId), '.claude', '.credentials.json')).mtimeMs } catch { return null }
}

/** Whether the profile's sign-in was written after `at`. */
function signInChangedSince(profileId: string, at: number): boolean {
  const written = signInWrittenAt(profileId)
  return written !== null && written > at
}

/** The shared constant a card shows for an idle account with no reading yet. */
function noReading(base: AccountUsage): AccountUsage {
  return { ...base, status: 'error', detail: USAGE_DETAIL_NO_READING }
}

/**
 * What the page shows for an idle account, with no request (#509): its sign-in
 * state from its own files (no sign-in at all, a duplicate or wrong-account
 * profile, each read now), or the last check's answer that its sign-in has
 * expired, while nothing was written to its sign-in since (only the service
 * says that, so only a check knows it); else its newest reading, its last
 * session's or its last check's, whichever is newer (`stale`: a last reading,
 * not a live one; the page reads each window past its reset as 0% used), else
 * no reading yet; with where it stands in the background check's queue.
 */
async function idleUsage(base: AccountUsage, profileId: string, isPrimary: boolean, queue: ReadonlyMap<string, CheckSchedule>, problems?: SignInProblemLookup): Promise<AccountUsage> {
  const creds = await readProfileToken(profileId, isPrimary)
  if (!creds.signedIn) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_NOT_SIGNED_IN }
  const problem = signInProblemOf(profileId, problems)
  if (problem) return resolveUsageOutcome(base, { signedIn: true, tokenUsable: false, signInProblem: problem }, undefined)
  const figure = newestFigure(profileId)
  const last = lastCheckResult.get(profileId)
  if (last && last.result.status === 'needs-login' && last.result.detail === USAGE_DETAIL_EXPIRED
    && (!figure || figure.fetchedAt < last.at) && !signInChangedSince(profileId, last.at)) {
    return { ...base, status: 'needs-login', detail: USAGE_DETAIL_EXPIRED }
  }
  const sched = queue.get(profileId)
  const extra: Partial<AccountUsage> = {}
  if (sched) {
    extra.nextCheckAt = sched.nextCheckAt
    if (sched.rateLimitedUntil !== undefined) extra.rateLimitedUntil = sched.rateLimitedUntil
  }
  if (figure) return okOf(base, figure, { stale: true, ...extra })
  return { ...noReading(base), ...extra }
}

/**
 * What the Account usage page (and a helper tab's strip) shows for one
 * profile now, from what main holds alone: never a request, never a token
 * renewal, and never a background check started (#509). Off, parked, in use
 * (inSessionUsage) or idle (idleUsage).
 */
export async function accountUsageNow(profileId: string, queue?: ReadonlyMap<string, CheckSchedule>, problems?: SignInProblemLookup): Promise<AccountUsage> {
  const profile = listProfiles().find((p) => p.id === profileId)
  if (!claudeAccountDataAllowed()) return offUsage(profile, profileId)
  hydrateSnapshots()
  const isPrimary = !!profile?.isPrimary
  const active = profile ? isAccountActive(profile) : true
  const base: AccountUsage = {
    profileId,
    email: profile?.accountEmail || readProfileAccountEmail(profileId),
    name: profile?.name || 'Account',
    isPrimary,
    active,
    status: 'error',
    buckets: [],
    fetchedAt: Date.now(),
  }
  if (!profile) return { ...base, detail: 'unknown profile' }
  if (!active) return { ...base, status: 'inactive' }
  if (hasRunningSession(profileId)) return inSessionUsage(base, profileId, isPrimary)
  return idleUsage(base, profileId, isPrimary, queue ?? accountUsageQueue(), problems)
}

/** Every profile's usage now, in listProfiles order (accountUsageNow). */
export async function allAccountsUsageNow(): Promise<AccountUsage[]> {
  const out: AccountUsage[] = []
  await streamAccountsUsageNow((usage) => out.push(usage))
  return out
}

/**
 * Every profile's usage now, each handed to `onResult` in listProfiles order
 * as it is read (the page's stream, plan P3). Nothing goes on the network,
 * so nothing is paced. The sign-in problems are read once for the pass
 * (setClaudeSignInProblems), not once per account. `shouldContinue`, when
 * given, is asked before each account: a caller that no longer wants the
 * rest stops the loop there.
 */
export async function streamAccountsUsageNow(
  onResult: (usage: AccountUsage) => void,
  opts: { shouldContinue?: () => boolean } = {},
): Promise<void> {
  hydrateSnapshots()
  const queue = accountUsageQueue()
  // Read when the first idle account needs it: off, parked and in-use
  // accounts never ask, so a pass of those reads no sign-in at all.
  let problems: SignInProblemLookup | undefined
  let problemsRead = false
  const lookup: SignInProblemLookup = (id) => {
    if (!problemsRead) { problemsRead = true; problems = signInProblemsNow() }
    return problems ? problems(id) : (signInProblem ? signInProblem(id) : null)
  }
  for (const p of listProfiles()) {
    if (opts.shouldContinue && !opts.shouldContinue()) return
    onResult(await accountUsageNow(p.id, queue, lookup))
  }
}

// -- The background checker (#509) --

/** The profiles the checker may read now: Claude Code on, active, and no
 *  session open on them. */
function checkCandidates(): string[] {
  if (!claudeAccountDataAllowed()) return []
  hydrateSnapshots()
  return listProfiles().filter((p) => isAccountActive(p) && !hasRunningSession(p.id)).map((p) => p.id)
}

/** One check, as the checker counts it: a fresh reading is `ok`; an account
 *  that must sign in again (no sign-in, one the service refused as expired,
 *  a duplicate or wrong-account profile) is `needs-login`, not checked again
 *  until its sign-in is written or IDLE_CHECK_INTERVAL_MS has passed; a check
 *  that ran into a rate limit pause is the host's, not the account's;
 *  anything else failed (the account's own back-off). An account that took a
 *  session meanwhile is not read and counts as `ok` until its next turn. */
async function checkOne(profileId: string): Promise<CheckOutcome> {
  if (hasRunningSession(profileId)) return 'ok'
  const r = await fetchAccountUsage(profileId)
  if (r.status === 'ok' && !r.stale) return 'ok'
  if (r.status === 'off' || r.status === 'inactive' || r.inSession) return 'ok'
  if (r.status === 'needs-login') return 'needs-login'
  if (usageHostPauses.anyPausedUntil() !== null) return 'rate-limited'
  return 'failed'
}

let checker: UsageChecker | null = null

function checkerOf(): UsageChecker {
  if (!checker) {
    checker = new UsageChecker({
      candidates: checkCandidates,
      lastReadingAt: (id) => newestFigure(id)?.fetchedAt ?? null,
      signInChangedSince,
      check: checkOne,
      pausedUntil: () => usageHostPauses.anyPausedUntil(),
    })
  }
  return checker
}

/** Start the background checker (main, once the status line sink is wired). */
export function startAccountUsageChecker(): void {
  checkerOf().start()
}

/** Stop it and its timer (main, on quit). */
export function stopAccountUsageChecker(): void {
  checker?.stop()
}

/** Each idle profile's place in the checker's queue now (none before it starts). */
function accountUsageQueue(): ReadonlyMap<string, CheckSchedule> {
  try { return checker ? checker.queueNow() : new Map() } catch { return new Map() }
}

/** Test seam: the checker main would start, with its state. */
export function _usageCheckerForTest(): UsageChecker { return checkerOf() }
/** Test seam: drop the checker and every host pause. */
export function _resetUsageCheckerForTest(): void { checker?.stop(); checker = null; usageHostPauses.reset() }
