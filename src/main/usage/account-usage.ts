// The usage of every Claude Code account profile, as the Account usage page
// and a helper tab's strip show it:
//  - The page shows what main holds (accountUsageNow): for an account a
//    session uses, that session's own status line figure, live
//    (inSessionUsage); for an idle account, its newest reading, its last
//    session's or its last background check's.
//  - The background checker (usage-checker.ts, started by main) reads an
//    idle account from Anthropic, one at a time and hours apart, and only
//    with the access token the account's credentials file already holds,
//    while it is still valid (fetchAccountUsage). Every call it makes waits
//    out a rate limit (usage-rate-limit.ts).
//  - The page asks for a read only through Refresh (ACCOUNTS_USAGE_REFRESH,
//    readUsageOnAsk; owner, 12 Dec 2026): one idle, active account whose
//    judged window is past its reset with no newer reading (No reading since
//    reset), or whose newest reading is old (over 6 hours, 2.1.3-beta.45:
//    usage-labels.ts oldReading), outside the checker's spacing but at most
//    once a minute per account, never while a rate limit pauses the host, and by the checker's
//    own read (the stored sign-in, never renewed). Main decides all of it.
// A session launched without the app's status line reports no figure, so its
// account is checked as one no session uses (setLiveUsageSessionReports).
//
// Each account profile has its own OAuth credentials file (its isolated home),
// so we can read that account's access token and call the same usage endpoint
// the live statusline uses — no PTY, no fake session.
//
// The app never renews a sign-in. Only Claude
// Code writes the credentials file: it renews an account's sign-in itself,
// under its own lock, when a session opens on that account. A refresh token
// works once, so a renewal by the app whose new pair never reached the file
// would have left Claude Code's next renewal refused and the account signed
// out; the app's own renewal is gone, the token request and the write-back
// both. An idle account whose access token has lapsed is not read at all: its
// card shows its last reading, each window past its reset not known (No
// reading since reset, never 0%), marked as an estimate, until a session
// opens on it. The card asks the user to sign
// in again ("Sign in again", needs-login) only when that is the one way back:
// no sign-in at all, or a profile signed in to the same account as another,
// or to a different account than its label.
// Anything else that kept a fresh figure from loading is tried again at a
// later background check, after a back-off (usage-checker.ts), never in a loop.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { listProfiles, getProfileConfigDir, readProfileAccountEmail, profileClaudeConfigDir, readProfilesStrict } from '../account-profiles'
import { isAccountActive } from '../../shared/account-types'
import type { AccountProfile } from '../../shared/account-types'
import { getClaudeProfileId, sessionsOnProfile, noteRemoteSessionProfile, noteStatusLineAccount, remoteSessionsOnProfile } from '../claude-account-identity'
import { parseUsage } from './usage-buckets'
import { loadSnapshots, saveSnapshots, type UsageSnapshot } from './usage-snapshots'
import { usageHistory, weeklyReadingOf } from './usage-history'
import { heldProfileFor } from './remote-tab-usage'
import { helperFrameMayBeFiled } from './helper-frame-check'
import { orphansOf } from './usage-repair'
import { USAGE_HOST, usageHostPauses } from './usage-rate-limit'
import { UsageChecker, IDLE_CHECK_INTERVAL_MS, type CheckOutcome, type CheckSchedule } from './usage-checker'
import { USAGE_DETAIL_RENEWING, USAGE_DETAIL_NOT_SIGNED_IN, USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_WRONG_ACCOUNT, USAGE_DETAIL_NO_READING, usageSignInProblem, type UsageSignInProblem, type AccountUsage, type UsageBucket, type CreditsInfo, type UsageRefreshOutcome, type UsageRefreshRequest, type UsageRefreshResult } from '../../shared/usage-types'
import type { ProviderAccountUsageView } from '../../shared/providers'
import { newestReadingAt, noReadingSinceReset, oldReading, withWindowTime } from '../../shared/usage-labels'
import type { RunAccount } from './run-ended'
import { judgedBucket } from '../../shared/sentinel-account-pick'
import { isValidProfileId } from '../../shared/profile-id'
import { isOpaqueId } from '../../shared/providers/ids'
import { logInfo, logWarn } from '../debug-logger'

export type { AccountUsage } from '../../shared/usage-types'

/** What a profile's credentials file says of its sign-in: read only, nothing in
 *  the usage path writes it. */
export interface UsageCredentials {
  token: string | null
  expiresAt: number
  /** The credentials file we actually read/parsed. Read only: nothing in the
   *  usage path writes it. */
  credsPath: string | null
  /** True when the account has credential material (a refresh/access token) or a
   *  credentials file we just couldn't parse this instant. Only when this is FALSE
   *  do we treat the account as genuinely signed out (and show a "Sign in" prompt). */
  signedIn: boolean
}

export type RawResult =
  | { ok: true; data: unknown }
  | { ok: false; httpStatus: number | null; retryAfterMs: number | null }

/** Claude Code's own read of Anthropic's usage (providers/claude/usage-read.ts;
 *  HDEF39 PR 2): the access token an account's credentials file holds, and the
 *  one GET to the usage host with it (401 -> token lapsed, 429 -> the caller
 *  pauses the host, usage-rate-limit.ts). The composition root hands it over,
 *  so this module holds neither a credentials read nor a request. */
export interface ClaudeUsageRead {
  token(profileId: string, isPrimary: boolean): Promise<UsageCredentials>
  fetch(token: string): Promise<RawResult>
}

let claudeRead: ClaudeUsageRead | null = null
let saidNoReader = false
/** The composition root hands the package's reader over, once (null: none). */
export function setClaudeUsageRead(read: ClaudeUsageRead | null): void {
  claudeRead = read
  saidNoReader = false
}

/** With no reader handed over (never in the running app) nothing is read and
 *  nothing is sent; the log says so once, with no account named, so a wiring
 *  that lost the reader is found by its line and not by a card that never fills. */
function noReaderHandedOver(): void {
  if (saidNoReader) return
  saidNoReader = true
  logWarn('[usage] the usage module was handed no usage reader (the composition root hands it over): no account\'s usage is read')
}

/** A profile's stored sign-in, read by the package's reader. With no reader
 *  handed over nothing is known: not a sign-out. */
async function storedSignIn(profileId: string, isPrimary: boolean): Promise<UsageCredentials> {
  if (claudeRead) return claudeRead.token(profileId, isPrimary)
  noReaderHandedOver()
  return { token: null, expiresAt: 0, credsPath: null, signedIn: true }
}

/** One GET of the usage host with `token`, by the package's reader. */
async function usageFromHost(token: string): Promise<RawResult> {
  if (claudeRead) return claudeRead.fetch(token)
  noReaderHandedOver()
  return { ok: false, httpStatus: null, retryAfterMs: null }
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

/** The newest reading per profile, whatever brought it:
 *  a background check, a session's status line, a tab through the session
 *  helper, or a status line cache file adopted at start. When a later read
 *  can't complete but the account is still signed in (lapsed token, 429,
 *  network blip), these figures are shown flagged stale instead of blanking
 *  the card: the newest reading, never an older one.
 *
 *  Backed by usage-snapshots.json (see usage-snapshots.ts): the same map,
 *  rehydrated once per process, written through on every background check
 *  and, a little later (SNAPSHOT_SAVE_DELAY_MS), on every session reading, so
 *  the next start shows the newest figure the app saw. */
const lastGoodUsage = new Map<string, UsageSnapshot>()

let snapshotsLoaded = false
let cachesAdopted = false

/** Rehydrate from disk once per process, on first use; a figure already held
 *  that is newer (a session reading before the first use) stays. Then, once
 *  Claude Code is on, the status line cache files are adopted (adoptStatusLineCaches). */
function hydrateSnapshots(): void {
  if (!snapshotsLoaded) {
    snapshotsLoaded = true
    for (const [id, snap] of loadSnapshots()) {
      const held = lastGoodUsage.get(id)
      if (!held) lastGoodUsage.set(id, snap)
      else if (snap.fetchedAt > held.fetchedAt) lastGoodUsage.set(id, mergeReadings(snap, held))
      else lastGoodUsage.set(id, mergeReadings(held, snap))
    }
  }
  if (!cachesAdopted && claudeAccountDataAllowed()) {
    cachesAdopted = true
    adoptStatusLineCaches()
  }
}

/** When a figure's credits were read: their own time, or the figure's. */
function creditsAt(s: UsageSnapshot): number {
  return s.creditsFetchedAt ?? s.fetchedAt
}

/**
 * A newer reading over an older one: the newer
 * one's windows, then each window the newer does not report taken from the
 * older with that window's own time (`readingAt`), so a session's 5-hour and
 * weekly windows do not drop the weekly limits by model an earlier full
 * reading had. The credits are the newer one's, else the older one's with
 * their own time. Exported for the tests.
 */
export function mergeReadings(newer: UsageSnapshot, older: UsageSnapshot | undefined): UsageSnapshot {
  if (!older) return newer
  const keys = new Set(newer.buckets.map((b) => b.key))
  const kept = older.buckets
    .filter((b) => !keys.has(b.key))
    .map((b) => withWindowTime(b, older.fetchedAt))
  const out: UsageSnapshot = { buckets: kept.length > 0 ? [...newer.buckets, ...kept] : newer.buckets, fetchedAt: newer.fetchedAt }
  if (newer.credits) {
    out.credits = newer.credits
    if (newer.creditsFetchedAt !== undefined) out.creditsFetchedAt = newer.creditsFetchedAt
  } else if (older.credits) {
    out.credits = older.credits
    out.creditsFetchedAt = creditsAt(older)
  }
  return out
}

/**
 * File one reading of a profile as its newest.
 * `whole`: a background check's answer, every window the account has (it
 * replaces the held figure, credits and all); else a session's reading, only
 * the windows its status line carries (merged over the held figure). A reading
 * older than the one held only fills the windows the held one lacks.
 */
function rememberReading(profileId: string, reading: UsageSnapshot, whole: boolean): void {
  hydrateSnapshots()
  const held = lastGoodUsage.get(profileId)
  if (!held || reading.fetchedAt >= held.fetchedAt) lastGoodUsage.set(profileId, whole ? reading : mergeReadings(reading, held))
  else lastGoodUsage.set(profileId, mergeReadings(held, reading))
}

/** How long a session's reading waits before the snapshots are written: a
 *  status line updates every few seconds, the file need not. */
export const SNAPSHOT_SAVE_DELAY_MS = 30_000

let snapshotSaveTimer: ReturnType<typeof setTimeout> | null = null

/** Write the snapshots once SNAPSHOT_SAVE_DELAY_MS has passed (one write for
 *  every reading in that time). The timer never keeps the app running. */
function saveSnapshotsSoon(): void {
  if (snapshotSaveTimer !== null) return
  snapshotSaveTimer = setTimeout(() => { snapshotSaveTimer = null; saveSnapshots(lastGoodUsage) }, SNAPSHOT_SAVE_DELAY_MS)
  try { (snapshotSaveTimer as { unref?: () => void }).unref?.() } catch { /* not unref-able */ }
}

/** Write the snapshots now, in place of any write still to come. */
function saveSnapshotsNow(): void {
  if (snapshotSaveTimer !== null) { clearTimeout(snapshotSaveTimer); snapshotSaveTimer = null }
  saveSnapshots(lastGoodUsage)
}

/** The largest status line cache file adopted: a usage answer is a few KB. */
const STATUS_LINE_CACHE_MAX_BYTES = 256 * 1024

/** The key the status line script names an account's cache file by
 *  (statusline-gather.ts SHIM_GATHER_JS cacheKey). */
export function statusLineCacheKey(email: string): string {
  return String(email || 'default').toLowerCase().replace(/[^a-z0-9]/g, '_')
}

/**
 * At start: each active profile's status line
 * cache file (`<its Claude Code folder>/ccc-usage-cache-<key>.json`, the
 * usage answer the status line script last read for that account, written
 * when it read it) is adopted as the profile's reading when it is newer than
 * the figure held. Only the file named by the profile's own email; a regular
 * file, not a link, no larger than STATUS_LINE_CACHE_MAX_BYTES, not dated in
 * the future, with windows to show. It holds no sign-in: only the answer.
 * Nothing is sent.
 */
function adoptStatusLineCaches(now: number = Date.now()): void {
  let adopted = false
  let profiles: AccountProfile[] = []
  try { profiles = listProfiles() } catch { profiles = [] }
  for (const p of profiles) {
    if (!isAccountActive(p) || typeof p.accountEmail !== 'string' || !p.accountEmail) continue
    let file: string
    try { file = path.join(profileClaudeConfigDir(p.id), `ccc-usage-cache-${statusLineCacheKey(p.accountEmail)}.json`) } catch { continue }
    let at: number
    try {
      const st = fs.lstatSync(file)
      if (!st.isFile() || st.size > STATUS_LINE_CACHE_MAX_BYTES) continue
      at = st.mtimeMs
    } catch { continue }
    if (!Number.isFinite(at) || at > now) continue
    const held = lastGoodUsage.get(p.id)
    if (held && held.fetchedAt >= at) continue
    let parsed: ReturnType<typeof parseUsage>
    try { parsed = parseUsage(JSON.parse(fs.readFileSync(file, 'utf8'))) } catch { continue }
    if (parsed.buckets.length === 0) continue
    const snap: UsageSnapshot = { buckets: parsed.buckets, fetchedAt: at }
    if (parsed.credits) snap.credits = parsed.credits
    lastGoodUsage.set(p.id, snap)
    adopted = true
  }
  if (adopted) saveSnapshotsNow()
}

// -- The rate limit pause, told to the status line scripts (#509) --

/** The file beside each account's status line cache that tells its status
 *  line script a rate limit pause holds (statusline-gather.ts): the pause's
 *  end, epoch ms, and nothing else (no token, no account). */
export const USAGE_PAUSE_FILE = 'ccc-usage-pause.json'

/** The folders the status line scripts on this computer keep their usage
 *  cache in: each active profile's Claude Code folder, and the user's own
 *  ~/.claude (a session in the default home). */
function statusLineFolders(): string[] {
  const dirs = new Set<string>()
  let profiles: AccountProfile[] = []
  try { profiles = listProfiles() } catch { profiles = [] }
  for (const p of profiles) {
    if (!isAccountActive(p)) continue
    try { dirs.add(profileClaudeConfigDir(p.id)) } catch { /* no folder */ }
  }
  try { dirs.add(path.join(os.homedir(), '.claude')) } catch { /* no home */ }
  return [...dirs]
}

/** Write the pause's end beside every status line cache (null: take the files
 *  away), so the scripts send nothing while it holds. A folder that is not
 *  there is not made; the old file is removed before the new one is created
 *  owner-only and exclusive, as the script writes its cache. Never throws. */
function writeUsagePauseFiles(until: number | null): void {
  for (const dir of statusLineFolders()) {
    try { if (!fs.statSync(dir).isDirectory()) continue } catch { continue }
    const file = path.join(dir, USAGE_PAUSE_FILE)
    try { fs.rmSync(file, { force: true }) } catch { continue }
    if (until === null) continue
    try { fs.writeFileSync(file, JSON.stringify({ pausedUntil: until }), { mode: 0o600, flag: 'wx' }) } catch { /* the script reads as before */ }
  }
}

usageHostPauses.onChange((host, until) => { if (host === USAGE_HOST) writeUsagePauseFiles(until) })

/** The furthest off a pause carried over a restart may end. The service names
 *  its own time with no cap, but a file that names one this far off was not
 *  written by a rate limit, and holds nothing. */
const ADOPTED_PAUSE_MAX_MS = 30 * 24 * 60 * 60_000

/** One folder's pause file: when its pause ends (epoch ms), or null for none,
 *  one already over, one too far off, or a file that is not a plain file of
 *  ours (a link, a large file, not JSON). Never throws. */
function readPauseFile(dir: string, now: number): number | null {
  try {
    const file = path.join(dir, USAGE_PAUSE_FILE)
    const st = fs.lstatSync(file)
    if (!st.isFile() || st.size > 4096) return null
    const v = (JSON.parse(fs.readFileSync(file, 'utf8')) as { pausedUntil?: unknown } | null)?.pausedUntil
    return typeof v === 'number' && Number.isFinite(v) && v > now && v - now <= ADOPTED_PAUSE_MAX_MS ? v : null
  } catch { return null }
}

/**
 * At start: the pause files outlive the app and
 * the pause in memory does not, so a restart in the middle of a long
 * Retry-After would send the next background check into the limit again while
 * the status line scripts still held off. The latest end the files name is
 * carried over as this run's pause (HostPauses.adopt: told again to every
 * folder, with its one log line saying it was carried over, and the back-off
 * left at its first step, since a restart is no new rate limit); with none
 * still to run, every old file is taken away. Nothing of an account is read:
 * the files hold the pause's end and nothing else. With Claude Code switched
 * off, nothing is read or written.
 */
function adoptPauseFiles(now: number = Date.now()): void {
  if (!claudeAccountDataAllowed()) return
  let until: number | null = null
  for (const dir of statusLineFolders()) {
    const v = readPauseFile(dir, now)
    if (v !== null && (until === null || v > until)) until = v
  }
  if (until !== null) usageHostPauses.adopt(USAGE_HOST, until, 'a rate limit the earlier run was under')
  else writeUsagePauseFiles(null)
}

// -- An account a session uses reads live from that session (plan P2) --
//
// An account with a session open already has its usage on screen: that
// session's status line carries the rate limits Claude Code reports on each
// update, and the watcher fans the buckets out (`recordLiveUsageForSession`,
// wired to the status line's fan-out through setStatuslineUsageSink in
// main/index). The page takes that figure and nothing else for the account:
// no request of any kind, the primary as any other, and the background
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
// (noteHelperTabSession, its 5-hour and weekly windows its reading) and that
// has sent a status in this run and this start (noteHelperTabStatus: with the
// app's status line off such a tab is sent none, and holds nothing). The other
// things that hold a profile (the sign-in probe, headless and Insights runs,
// cloud agents, a plain shell under the account) report no status line, so an
// account only they hold is idle for the page. A session launched without the
// app's status line reports nothing, so its account is idle for the page too.

interface LiveUsageEntry {
  buckets: UsageBucket[]
  fetchedAt: number
}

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

/** Sessions a report that was not filed has been logged for: one line per
 *  session, so a session reporting every few seconds cannot fill the log.
 *  Bounded like the maps above; cleared when full. */
const remoteNotFiledLogged = new Set<string>()

/** Say once per session why a report from a
 *  session with no local profile was not filed, so the drop leaves a line in
 *  the log. Neither the email nor any path is written. */
function noteRemoteNotFiled(sessionId: string, why: string): void {
  if (remoteNotFiledLogged.has(sessionId)) return
  if (remoteNotFiledLogged.size >= LIVE_SESSIONS_MAX) remoteNotFiledLogged.clear()
  remoteNotFiledLogged.add(sessionId)
  try { logInfo(`[account-usage] session ${sessionId} (no local profile): its usage is not filed under an account, because ${why}. Later reports of this session are not logged.`) } catch { /* the log must not break the fan-out */ }
}

/** File a reading a session delivered, under the profile it runs on: the
 *  session's own, and the profile's newest reading, kept in the snapshots
 *  (every reading the app sees is kept, so an
 *  idle account's card and the next start show the newest one). The
 *  session's entry is set again, not updated in place, so the map keeps the
 *  order of the last report and the bound drops the session that reported
 *  longest ago, never one still reporting. */
function fileLiveReading(sessionId: string, profileId: string, buckets: UsageBucket[], now: number): void {
  const entry = { buckets, fetchedAt: now }
  rememberReading(profileId, { buckets, fetchedAt: now }, false)
  saveSnapshotsSoon()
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
 *    then counts as open on the profile (noteRemoteSessionProfile). Its
 *    report carries no transcript path (the SSH shim sends none), so none is
 *    asked for. A tab through the session
 *    helper never reaches here: its frames' bars are this computer's own
 *    reading, which the fan-out keeps from the sink (session-signals/status.ts
 *    usageIsThisComputers); its own windows come in by recordHelperTabUsage.
 *    A report that is not filed says why once per session in the log
 *    (noteRemoteNotFiled), with neither the email nor any path.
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
    if (typeof accountEmail !== 'string' || !accountEmail) { noteRemoteNotFiled(sessionId, 'its status line names no account email'); return }
    profileId = profileForReportedEmail(sessionId, accountEmail)
    // An account this computer does not hold (a switch on that machine) is
    // forgotten: the session no longer counts as open on the earlier one.
    noteRemoteSessionProfile(sessionId, profileId ?? '')
    noteStatusLineAccount(sessionId, profileId)
    // The session's own status line named its account: it reports (PARI42 D18).
    if (profileId) noteHelperTabStatus(sessionId)
    if (!profileId) { noteRemoteNotFiled(sessionId, 'no account profile on this computer has the email its status line names'); return }
  }
  fileLiveReading(sessionId, profileId, clean, now)
}

// -- A tab through the session helper on another machine (#509) --
//
// Such a tab runs Claude Code on that machine's own sign-in of an account
// this computer holds (session-signals/helper-status.ts setHelperAccount found the
// profile with the email the tab's start read). It is a session open on that
// account: the page counts the account In use and the background checker
// never queues it. Its frames carry the 5-hour and weekly windows Claude Code
// there reports to its status line (and nothing else of the account's usage:
// no per-model window, no credits), and those are the session's live reading.
// Display only, as for an SSH tab: the tab uses none of this profile's own
// sign-in.

/** A helper tab's session is open on the account of `profileId` here, or,
 *  with null, ended (the tab ended, or a new start of it moved it to another
 *  account). Either way the tab's earlier reading goes: a new start of it,
 *  on the same account too, waits for its own session's first reading
 *  (its earlier one stays the account's last reading, in the snapshots). */
export function noteHelperTabSession(tabId: string, profileId: string | null): void {
  if (typeof tabId !== 'string' || !tabId) return
  noteRemoteSessionProfile(tabId, typeof profileId === 'string' ? profileId : '')
  liveUsageBySession.delete(tabId)
  helperRefusalLogged.delete(tabId)
  // PARI42 D18: a new start, or the end, takes back what the earlier start's status said: the tab reports again from its first status.
  statusSeenOnMachine.delete(tabId)
}

/** The tabs on other machines that have sent a status of their own in this run and this start (PARI42 D18). With the app's status
 *  line off, a session on a machine runs on the user's own status line and is sent none: it reports no usage, and the account it
 *  runs on is read by the background check like one a local session launched without the app's status line runs on. Memory only,
 *  so an app restart holds none; set by a status of the tab (noteHelperTabStatus, a window of it recordHelperTabUsage, a session's
 *  own report recordLiveUsageForSession) and cleared by the tab's next start or end (noteHelperTabSession). */
const statusSeenOnMachine = new Set<string>()

/** The tab has sent a status (a status line frame, with or without a window in it, also the one its holder kept and replays at an
 *  attach): it reports, so the account it is open on is held by it from now (openSessionsOn), until its next start or end. */
export function noteHelperTabStatus(tabId: string): void {
  if (typeof tabId !== 'string' || !tabId) return
  if (statusSeenOnMachine.has(tabId)) return
  // Bounded: the one marked first goes (insertion order: a status of a tab already marked does not move it, and its next status after
  // it went sets it again), so a tab that has reported counts again at its next status.
  if (statusSeenOnMachine.size >= LIVE_SESSIONS_MAX) { const first = statusSeenOnMachine.values().next().value; if (first !== undefined) statusSeenOnMachine.delete(first) }
  statusSeenOnMachine.add(tabId)
}

/** Helper tabs a refused frame has been logged for: one line per start of
 *  a tab, so a tab reporting every few seconds cannot fill the log. */
const helperRefusalLogged = new Set<string>()

/** Say once per start of a tab that a frame of it was not filed, and why:
 *  the tab's id and the reason only, never an email or a figure. */
function noteHelperFrameRefused(tabId: string, why: string): void {
  if (helperRefusalLogged.has(tabId)) return
  if (helperRefusalLogged.size >= LIVE_SESSIONS_MAX) helperRefusalLogged.clear()
  helperRefusalLogged.add(tabId)
  try { logInfo(`[account-usage] helper tab ${tabId}: a frame was not filed under its account, because ${why}. Later refusals of this start are not logged.`) } catch { /* the log must not break the fan-out */ }
}

/** The windows a helper tab's frame reported (remote-tab-usage.ts
 *  helperFrameBuckets), as its session's live reading of the account it is
 *  open on. Nothing is filed for a tab not open on that profile (one that
 *  ended, or moved to another account), or with no window to show.
 *
 *  Nor (owner, 12 Dec 2026) for a frame that cannot be the account's: one
 *  account has one reset per live window, so a frame whose 5-hour or weekly
 *  window resets more than a few minutes from the same window of the
 *  account's held reading, both still ahead, is another account's (the
 *  tab's first frames after its CLI there signed in as another account),
 *  and the whole frame is refused (reset-agreement.ts). A tab that attached
 *  to a kept session with no launch kept for it (remote-helper/
 *  tab-launch-account.ts) files a frame only when it agrees: a window both
 *  carry, both resets ahead, within a few minutes of each other; with
 *  nothing to compare, nothing is filed. The first frame that agrees files,
 *  and the tab's frames are filed as any other's from then on. */
export function recordHelperTabUsage(tabId: string, profileId: string, buckets: unknown, now: number = Date.now()): void {
  if (typeof tabId !== 'string' || !tabId || typeof profileId !== 'string' || !profileId) return
  if (!Array.isArray(buckets)) return
  const clean = buckets.filter(isLiveBucket)
  if (clean.length === 0) return
  if (!remoteSessionsOnProfile(profileId).includes(tabId)) return
  noteHelperTabStatus(tabId) // a frame with windows is a status
  hydrateSnapshots()
  // The checks are one function handed the held reading (usage/helper-frame-check.ts), as every provider's source uses them.
  if (!helperFrameMayBeFiled(tabId, clean, lastGoodUsage.get(profileId)?.buckets, now, (why) => noteHelperFrameRefused(tabId, why))) return
  fileLiveReading(tabId, profileId, clean, now)
}

/** A window's own time in the figure it is part of: its own (`readingAt`), else the figure's; a window of a time not known is older
 *  than any. */
function windowTimeIn(b: UsageBucket, figure: number): number {
  if (b.timeUnknown === true) return Number.NEGATIVE_INFINITY
  return typeof b.readingAt === 'number' ? b.readingAt : figure
}

/** A machine's saved copy over the figure held, window by window (PARI42 PR 8, scope 5.4): each by its own time, the newer wins and
 *  the older only fills what the other lacks, and the credits by theirs. By the figure's time as a whole, a working tab's frames,
 *  a few seconds apart, would freeze the copy's windows and credits at the first one filed. */
function mergeCopy(held: UsageSnapshot | undefined, copy: UsageSnapshot): UsageSnapshot {
  if (!held) return copy
  const fetchedAt = Math.max(held.fetchedAt, copy.fetchedAt)
  const byKey = new Map<string, { b: UsageBucket; at: number }>(held.buckets.map((b) => [b.key, { b, at: windowTimeIn(b, held.fetchedAt) }]))
  for (const b of copy.buckets) {
    const had = byKey.get(b.key)
    if (!had || copy.fetchedAt > had.at) byKey.set(b.key, { b, at: copy.fetchedAt })
  }
  const out: UsageSnapshot = { buckets: [...byKey.values()].map(({ b, at }) => (at < fetchedAt ? withWindowTime(b, at) : b)), fetchedAt }
  const mine = held.credits ? { credits: held.credits, at: creditsAt(held) } : undefined
  const theirs = copy.credits ? { credits: copy.credits, at: copy.fetchedAt } : undefined
  const kept = theirs && (!mine || theirs.at > mine.at) ? theirs : mine
  if (kept) {
    out.credits = kept.credits
    if (kept.at !== fetchedAt) out.creditsFetchedAt = kept.at
  }
  return out
}

/**
 * 2.1.3-beta.42 (PARI42 PR 8, scope 5.4): the saved copy of the limits the tab's machine keeps (both of its account names agreed),
 * filed under the account the tab is open on by a frame's own checks, with the copy's own time, `at`, window by window (mergeCopy):
 * an older copy never replaces a newer window, and a newer one renews its windows and credits however often the tab's frames file
 * theirs. It is no status of the tab's (PARI42 D18) and no live reading of the session's.
 */
export function recordHelperTabCopy(tabId: string, profileId: string, reading: { buckets: unknown; credits?: CreditsInfo; at: number }, now: number = Date.now()): void {
  if (typeof tabId !== 'string' || !tabId || typeof profileId !== 'string' || !profileId) return
  if (!Array.isArray(reading.buckets) || !Number.isFinite(reading.at)) return
  const clean = reading.buckets.filter(isLiveBucket)
  if (clean.length === 0) return
  if (!remoteSessionsOnProfile(profileId).includes(tabId)) return
  hydrateSnapshots()
  if (!helperFrameMayBeFiled(tabId, clean, lastGoodUsage.get(profileId)?.buckets, now, (why) => noteHelperFrameRefused(tabId, why))) return
  const buckets = clean.map(({ readingAt: _at, ...b }) => b)
  const copy: UsageSnapshot = { buckets, fetchedAt: Math.min(reading.at, now), ...(reading.credits ? { credits: reading.credits } : {}) }
  lastGoodUsage.set(profileId, mergeCopy(lastGoodUsage.get(profileId), copy))
  saveSnapshotsSoon()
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
 *  machines that report as its account (SSH tabs and helper tabs) and have
 *  sent a status in this run and this start. One question for both lists
 *  (PARI42 D18): does the session report a status line? */
function openSessionsOn(profileId: string): string[] {
  const reports = (sid: string, onMachine: boolean): boolean => {
    if (onMachine) return statusSeenOnMachine.has(sid)
    try { return sessionReports(sid) !== false } catch { return true }
  }
  return [
    ...sessionsOnProfile(profileId).filter((sid) => reports(sid, false)),
    ...remoteSessionsOnProfile(profileId).filter((sid) => reports(sid, true)),
  ]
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
 *  model) rather than losing them each time the tab reports. A window none
 *  of them reports is taken from the profile's newest reading, with its own
 *  time (withLastCredits, mergeReadings). */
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
    for (const b of r.buckets) {
      if (keys.has(b.key)) continue
      keys.add(b.key)
      // The window keeps its own time, else the time of the reading it came
      // from (PARI42 D2, usage-labels.ts withWindowTime): without it the
      // window would pose as read when the newest session's figure was. Said
      // only when older than that figure.
      const timed = withWindowTime(b, r.fetchedAt)
      more.push(typeof timed.readingAt === 'number' && timed.readingAt < best.fetchedAt ? timed : b)
    }
  }
  return more.length === 0 ? best : { buckets: [...best.buckets, ...more], fetchedAt: best.fetchedAt }
}

export interface ShownFigure {
  buckets: UsageBucket[]
  fetchedAt: number
  credits?: CreditsInfo
  /** When the credits were fetched, set only when that is not `fetchedAt`. */
  creditsFetchedAt?: number
}

/** An open session's figure, with each window it does not report taken from
 *  the profile's newest reading (its own time on it), and the last fetched
 *  credits beside it (a delivered figure has none), with the time of that
 *  fetch. */
function withLastCredits(profileId: string, f: LiveUsageEntry): ShownFigure {
  const last = lastGoodUsage.get(profileId)
  const merged = mergeReadings({ buckets: f.buckets, fetchedAt: f.fetchedAt }, last ? { buckets: last.buckets, fetchedAt: last.fetchedAt } : undefined)
  const shown: ShownFigure = { buckets: merged.buckets, fetchedAt: f.fetchedAt }
  if (last?.credits) { shown.credits = last.credits; shown.creditsFetchedAt = creditsAt(last) }
  return shown
}

/** The newest figure the page has for a profile:
 *  the newest reading main holds, whatever brought it (a session's status
 *  line, a background check, a cache file adopted at start), or undefined
 *  for none. Its credits carry their own time when that is not the
 *  figure's. */
function newestFigure(profileId: string): ShownFigure | undefined {
  const last = lastGoodUsage.get(profileId)
  if (!last) return undefined
  const shown: ShownFigure = { buckets: last.buckets, fetchedAt: last.fetchedAt }
  if (last.credits) {
    shown.credits = last.credits
    if (creditsAt(last) !== last.fetchedAt) shown.creditsFetchedAt = creditsAt(last)
  }
  return shown
}

/** The figure an open session delivered, live, with each window it does not
 *  report taken from the profile's newest reading and the last fetched credits
 *  beside it, or undefined with none open (the package's `live`: memory only). */
export function liveUsageFigure(profileId: string): ShownFigure | undefined {
  const live = openSessionFigure(profileId)
  return live ? withLastCredits(profileId, live) : undefined
}

/** The newest reading the app holds for a profile, whatever brought it, or
 *  undefined for none (the package's `lastSeen`: memory only). */
export function lastSeenUsageFigure(profileId: string): ShownFigure | undefined {
  return newestFigure(profileId)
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
 * nothing is written), else the newest older figure with its time
 * (`sessionReading` false, `stale`), else `waiting`.
 */
async function inSessionUsage(base: AccountUsage, profileId: string, isPrimary: boolean): Promise<AccountUsage> {
  const live = openSessionFigure(profileId)
  if (live) return okOf(base, withLastCredits(profileId, live), { inSession: true, sessionReading: true, stale: false })
  const creds = await storedSignIn(profileId, isPrimary)
  if (!creds.signedIn) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_NOT_SIGNED_IN }
  const figure = newestFigure(profileId)
  if (figure) return okOf(base, figure, { inSession: true, sessionReading: false, stale: true })
  return { ...base, status: 'waiting', inSession: true, sessionReading: false, detail: "waiting for its session's first reading" }
}

/** Test seam: the live cache is module state and outlives a test file otherwise. */
export function _resetLiveUsageForTest(): void { liveUsageBySession.clear(); remoteProfileCache.clear(); remoteNotFiledLogged.clear(); helperRefusalLogged.clear(); statusSeenOnMachine.clear() }

/** Test seam: reset the hydrate latch + last-good map so a test can seed fresh
 *  snapshots. Without it the once-per-process hydrate keeps the first test's view. */
export function _resetSnapshotsForTest(): void {
  lastGoodUsage.clear()
  snapshotsLoaded = false
  cachesAdopted = false
  if (snapshotSaveTimer !== null) { clearTimeout(snapshotSaveTimer); snapshotSaveTimer = null }
}

/** Pure decision: given the account's signed-in state, whether its token was
 *  usable, the fetch result (if we made one), and any cached usage, produce the
 *  AccountUsage to show. Exported + pure so the whole state matrix is unit-tested.
 *
 *  `needs-login` (the card's "Sign in again") means the user must sign in, and
 *  is set only for: no sign-in at all, or a duplicate or wrong-account profile
 *  (`signInProblem`), each with its shared detail constant
 *  (shared/usage-types.ts). Every other way a fresh figure did not load is the
 *  signed-in hint (USAGE_DETAIL_RENEWING) or the last figure, stale, tried
 *  again at a later background check. */
export function resolveUsageOutcome(
  base: AccountUsage,
  input: { signedIn: boolean; tokenUsable: boolean; fetch?: RawResult; signInProblem?: UsageSignInProblem },
  cached: { buckets: UsageBucket[]; credits?: CreditsInfo; fetchedAt: number } | undefined,
): AccountUsage {
  if (!input.signedIn) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_NOT_SIGNED_IN }
  // The card names the accounts (signInProblem) and offers the sign-in that
  // clears it: as its own account for a duplicate, as its label otherwise.
  if (input.signInProblem?.kind === 'duplicate') return { ...base, status: 'needs-login', detail: USAGE_DETAIL_DUPLICATE, signInProblem: input.signInProblem }
  if (input.signInProblem?.kind === 'wrong-account') return { ...base, status: 'needs-login', detail: USAGE_DETAIL_WRONG_ACCOUNT, signInProblem: input.signInProblem }

  const staleOr = (fallback: AccountUsage): AccountUsage =>
    cached
      ? { ...base, status: 'ok', stale: true, buckets: cached.buckets, credits: cached.credits, fetchedAt: cached.fetchedAt }
      : fallback

  // Signed in, with no fresh figure: Claude Code renews the sign-in when a
  // session next opens on the account (the app never does).
  // This is the check's own record only: the
  // page shows an idle account's last reading, or that it has none yet.
  const refreshHint: AccountUsage = { ...base, status: 'error', detail: USAGE_DETAIL_RENEWING }

  // Signed in but no usable token, or we never fetched -> can't fetch live; show
  // last-known usage, else the signed-in hint. Never "Sign in".
  if (!input.tokenUsable || !input.fetch) return staleOr(refreshHint)

  const res = input.fetch
  if (!res.ok) {
    // A 401/403 on a signed-in account: the token was refused -> the signed-in hint.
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

/** The kinds of failed usage read already logged in this run. */
const readFailuresLogged = new Set<string>()

/** One log line the first time a usage read fails in a way (an HTTP status,
 *  or no answer) in this run, and none after it: never a line per account per
 *  try, and never an account id, an email or a token. */
function noteReadFailed(httpStatus: number | null): void {
  const kind = httpStatus === null ? 'no answer' : `HTTP ${httpStatus}`
  if (readFailuresLogged.has(kind)) return
  readFailuresLogged.add(kind)
  try { logWarn(`[account-usage] a background usage read failed (${kind}); the account keeps its newest reading. Later failures of this kind are not logged.`) } catch { /* the log must not break a read */ }
}

/** A token within 60 s of its expiry is treated as unusable, so a request that
 *  would 401 is not spent. */
function tokenUsableNow(creds: Pick<UsageCredentials, 'token' | 'expiresAt'>): boolean {
  return !!creds.token && !(creds.expiresAt > 0 && creds.expiresAt < Date.now() + 60_000)
}

/** The credentials files a profile's sign-in is read from, in order: its own,
 *  then, for the primary, the user's own ~/.claude (as the package's usage read does: providers/claude/usage-read.ts). */
function credentialFilesOf(profileId: string, isPrimary: boolean): string[] {
  const files = [path.join(getProfileConfigDir(profileId), '.claude', '.credentials.json')]
  if (isPrimary) files.push(path.join(os.homedir(), '.claude', '.credentials.json'))
  return files
}

/** What a credentials file said of its access token, by the file's size and
 *  time: whether there is one, and its expiry. Nothing else of it is kept. */
const storedExpiry = new Map<string, { stamp: string; token: boolean; expiresAt: number }>()

/**
 * Whether the profile's stored access token is still valid now:
 * the first of its credentials files there is,
 * read for whether it holds an access token and when it expires, nothing
 * more, and only again once the file changes. False with no file, one that
 * cannot be read, or a token that has lapsed (the 60 s guard of
 * tokenUsableNow). Read only, and sync, for the background check's queue: an
 * account whose token lapsed is not queued, and its card is an estimate.
 */
function storedTokenValid(profileId: string, isPrimary: boolean): boolean {
  for (const file of credentialFilesOf(profileId, isPrimary)) {
    let stamp: string
    try { const st = fs.statSync(file); stamp = `${st.size}:${st.mtimeMs}` } catch { continue }
    let seen = storedExpiry.get(file)
    if (!seen || seen.stamp !== stamp) {
      try {
        const oauth = (JSON.parse(fs.readFileSync(file, 'utf8')) as { claudeAiOauth?: { accessToken?: unknown; expiresAt?: unknown } })?.claudeAiOauth
        seen = { stamp, token: typeof oauth?.accessToken === 'string' && oauth.accessToken.length > 0, expiresAt: typeof oauth?.expiresAt === 'number' ? oauth.expiresAt : 0 }
      } catch { return false }
      storedExpiry.set(file, seen)
    }
    return tokenUsableNow({ token: seen.token ? 'present' : null, expiresAt: seen.expiresAt })
  }
  return false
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
 * The bucket labels of the saved figures (usage-snapshots.json: every reading
 * the app saw, sessions' too), once each, in first-seen order: what the Settings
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
  return out
}

/**
 * Each active profile's newest figure, as the Account usage page draws its
 * cards at once before their fresh reads land:
 * its newest reading (newestFigure), marked stale and with its own time. Read-only: no credential file, no request, and only the profile list's own names (no home is read). With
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
 * the app): signed-out, duplicate or
 * wrong-account -> needs-login; signed-in but not readable -> last-known
 * (stale) or the signed-in hint; success -> fresh.
 * A usage read only, with the access token the credentials file holds, and
 * only while that token is still valid: nothing renews a sign-in and nothing
 * writes the credentials file (only Claude Code does, when a session opens on
 * the account). Every call waits out a rate limit (usage-rate-limit.ts):
 * nothing is sent while the host is paused, and a 429 pauses it for every
 * caller, never retried at once. An account a running session uses is not
 * read at all: it shows that session's figure (inSessionUsage).
 */
export async function fetchAccountUsage(profileId: string): Promise<AccountUsage> {
  return (await readAccountUsage(profileId)).usage
}

/** One background check's result, with what went out for it: `tried` when
 *  a usage read was asked for (signed in, a valid token), and `fetched` its
 *  answer (undefined when a rate limit pause held it back). */
interface AccountRead {
  usage: AccountUsage
  tried: boolean
  fetched?: RawResult
}

async function readAccountUsage(profileId: string): Promise<AccountRead> {
  const done = (usage: AccountUsage | Promise<AccountUsage>): Promise<AccountRead> => Promise.resolve(usage).then((u) => ({ usage: u, tried: false }))
  const profiles = listProfiles()
  const profile = profiles.find((p) => p.id === profileId)
  // D5: Claude Code switched off (or its setting unreadable) reads nothing:
  // before the credential file is located, before any GET.
  if (!claudeAccountDataAllowed()) return done(offUsage(profile, profileId))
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
  if (!profile) return done({ ...base, detail: 'unknown profile' })

  // Parked account: list it, but send nothing: a request for a card that only
  // needs to say "inactive" burns one against the rate limit. Return before
  // the stored sign-in read and the fetch so none of that runs.
  if (!active) return done({ ...base, status: 'inactive' })

  // An account a running session uses (plan P2): its usage
  // is that session's own status line figure, so it is never fetched, the
  // primary as any other, whatever the figure's age, its credits or whether
  // one has arrived yet (inSessionUsage).
  if (hasRunningSession(profileId)) return done(inSessionUsage(base, profileId, isPrimary))

  const creds = await storedSignIn(profileId, isPrimary)
  const signedIn = creds.signedIn
  const token = creds.token
  // 60s skew guard: a token within 60s of expiry is treated as unusable so we
  // don't burn a request that will 401. A lapsed token is not renewed: the
  // account keeps its last reading until a session opens on it.
  const tokenUsable = tokenUsableNow(creds)

  // A profile signed in to the same account as another, or to a different
  // account than its label, must be signed in again (as its own account): no
  // request. A profile with no sign-in at all says that first.
  const problem = signedIn ? signInProblemOf(profileId) : null
  if (problem) return done(resolveUsageOutcome(base, { signedIn, tokenUsable: false, signInProblem: problem }, undefined))

  let fetched: RawResult | undefined
  const tried = signedIn && tokenUsable && !!token
  if (signedIn && tokenUsable && token) {
    const t = token
    fetched = await readUsageThroughPause(() => usageFromHost(t))
    // A rate limit has its one line for the pause (usage-rate-limit.ts);
    // any other failure one line per kind per run, naming no account.
    if (fetched && !fetched.ok && fetched.httpStatus !== 429) noteReadFailed(fetched.httpStatus)
  }

  // A failed read falls back to the newest reading held, whatever brought it.
  const result = resolveUsageOutcome(base, { signedIn, tokenUsable, fetch: fetched }, lastGoodUsage.get(profileId))
  if (result.status === 'ok' && !result.stale) {
    const snap: UsageSnapshot = { buckets: result.buckets, fetchedAt: result.fetchedAt }
    if (result.credits) snap.credits = result.credits
    rememberReading(profileId, snap, true)
    repairHistoryWith(profileId, snap)
    saveSnapshotsNow()
  }
  return fetched ? { usage: result, tried, fetched } : { usage: result, tried }
}

// -- Repair of what earlier builds filed (owner, 12 Dec 2026) --

/** The build the repairs below are kept for: each runs once per build. Main
 *  sets it at start; with none set, neither runs. */
let repairBuild: string | null = null

/** Main, at start: the running build (null: no repair runs). */
export function setUsageRepairBuild(build: string | null): void {
  repairBuild = typeof build === 'string' && build.length > 0 ? build : null
}

/** A whole reading of the profile: its weekly history repaired with it, once
 *  per build, before the reading is counted (usage-history.ts
 *  repairWeeklyHistory). Never throws. */
function repairHistoryWith(profileId: string, snap: UsageSnapshot): void {
  const build = repairBuild
  if (!build) return
  try {
    const reading = weeklyReadingOf(snap.buckets, snap.fetchedAt)
    if (reading && usageHistory().repairWith({ source: 'profile', id: profileId }, reading, build)) logInfo(`[account-usage] ${profileId}: its weekly history was repaired by a whole reading`)
  } catch { /* a history not repaired never stops a reading */ }
}

/**
 * At start, once per build: the held readings and the histories of app
 * profiles no longer on the accounts list go. Only when the list read in full
 * and names at least one account (a list that could not be read, or an empty
 * one, removes nothing); a registry account's history is left alone. The
 * build is kept in usage-history.json. Answers how many held readings went,
 * or null when nothing ran. Never throws.
 */
export function pruneRemovedAccountsUsage(): number | null {
  const build = repairBuild
  if (!build) return null
  try {
    const listed = readProfilesStrict()
    const ids = listed ? listed.map((p) => (p && typeof p === 'object' && typeof p.id === 'string' ? p.id : '')).filter((id) => id.length > 0) : null
    // The one rule (usage-repair.ts orphansOf): nothing on a list that could
    // not be read or names no account.
    if (!ids || orphansOf([], ids) === null) return null
    const history = usageHistory()
    if (history.orphansPrunedFor(build)) return null
    hydrateSnapshots()
    const orphans = orphansOf([...lastGoodUsage.keys()], ids) ?? []
    for (const id of orphans) lastGoodUsage.delete(id)
    const gone = orphans.length
    if (gone > 0) saveSnapshotsNow()
    const histories = history.pruneOrphans(ids, build)
    if (histories === null) return null
    logInfo(`[account-usage] start repair: ${gone} held reading(s) and ${histories} history record(s) of removed accounts dropped`)
    return gone
  } catch (err) {
    logWarn(`[account-usage] the start repair did not run: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

/** An app profile that was removed: its held reading and its history go.
 *  Never throws. */
export function forgetAccountUsage(profileId: string): void {
  try {
    hydrateSnapshots()
    if (lastGoodUsage.delete(profileId)) saveSnapshotsNow()
  } catch { /* the start repair drops it */ }
  usageHistory().forget({ source: 'profile', id: profileId })
}

// -- What the page shows: what main holds, never a request (#509) --

/** When the profile's sign-in was last written (epoch ms), or null when no
 *  credentials file of it can be read: its own file, and, for the primary,
 *  the user's own ~/.claude one too, whichever was written later (a sign-in
 *  outside the app is the primary's sign-in too).
 *  Stat only: nothing in them is read. */
function signInWrittenAt(profileId: string): number | null {
  let isPrimary = false
  try { isPrimary = !!listProfiles().find((p) => p.id === profileId)?.isPrimary } catch { isPrimary = false }
  let newest: number | null = null
  for (const file of credentialFilesOf(profileId, isPrimary)) {
    try {
      const m = fs.statSync(file).mtimeMs
      if (Number.isFinite(m) && (newest === null || m > newest)) newest = m
    } catch { /* not there */ }
  }
  return newest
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
 * profile, each read now); else its newest reading, its last
 * session's or its last check's, whichever is newer (`stale`: a last reading,
 * not a live one; the page reads each window past its reset as not known,
 * No reading since reset, never 0%), else
 * no reading yet; with where it stands in the background check's queue.
 */
async function idleUsage(base: AccountUsage, profileId: string, isPrimary: boolean, queue: ReadonlyMap<string, CheckSchedule>, problems?: SignInProblemLookup): Promise<AccountUsage> {
  const creds = await storedSignIn(profileId, isPrimary)
  if (!creds.signedIn) return { ...base, status: 'needs-login', detail: USAGE_DETAIL_NOT_SIGNED_IN }
  const problem = signInProblemOf(profileId, problems)
  if (problem) return resolveUsageOutcome(base, { signedIn: true, tokenUsable: false, signInProblem: problem }, undefined)
  const figure = newestFigure(profileId)
  const sched = queue.get(profileId)
  const extra: Partial<AccountUsage> = {}
  if (sched) {
    extra.nextCheckAt = sched.nextCheckAt
    if (sched.rateLimitedUntil !== undefined) extra.rateLimitedUntil = sched.rateLimitedUntil
  }
  // No check will read it (#509): its token has lapsed (nothing but Claude
  // Code renews it, when a session opens on it), or the service refused its
  // sign-in and nothing is sent until that is written again. Its figure is an
  // estimate from its last reading; with no reading at all, the card says it
  // reads when a session opens on it (not that the background check will).
  if (!tokenUsableNow(creds) || awaitingSignIn(profileId)) extra.estimate = true
  // A Refresh found its sign-in lapsed, or refused by the service: said
  // until the sign-in is written again, so the line offers Sign in
  // (readUsageOnAsk).
  const lapsed = lapsedOnAsk.get(profileId)
  if (lapsed !== undefined) {
    if ((!tokenUsableNow(creds) || awaitingSignIn(profileId)) && !signInChangedSince(profileId, lapsed)) extra.signInLapsed = true
    else lapsedOnAsk.delete(profileId)
  }
  if (figure) return okOf(base, figure, { stale: true, ...extra })
  return { ...noReading(base), ...extra }
}

/**
 * What the Account usage page (and a helper tab's strip) shows for one
 * profile now, from what main holds alone: never a request and never a
 * background check started (#509). Off, parked, in use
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

/** The profiles the checker may read now:
 *  Claude Code on, active, no session open on them, and a stored access
 *  token that is still valid (storedTokenValid). An account whose token has
 *  lapsed is never queued: nothing renews it but Claude Code, when a session
 *  opens on it. */
function checkCandidates(): string[] {
  if (!claudeAccountDataAllowed()) return []
  hydrateSnapshots()
  return listProfiles()
    .filter((p) => isAccountActive(p) && !hasRunningSession(p.id) && storedTokenValid(p.id, !!p.isPrimary))
    .map((p) => p.id)
}

/** One check, as the checker counts it (usage-checker.ts CheckOutcome): a
 *  fresh reading is `ok`; a read refused for its sign-in (HTTP 401 or 403)
 *  is `refused`; one that drew a rate limit is `rate-limited`; one that
 *  went out and failed otherwise is `failed`; an account that must sign in
 *  again is `needs-login`; nothing sent because a pause held is `paused`;
 *  an account that stopped being one to read (a session opened on it, its
 *  token lapsed, it was parked or Claude Code switched off) is `skipped`. */
async function checkOne(profileId: string): Promise<CheckOutcome> {
  if (hasRunningSession(profileId)) return 'skipped'
  return checkOutcomeOf(await readAccountUsage(profileId))
}

/** What one read of a profile came to, for the checker. */
function checkOutcomeOf({ usage: r, tried, fetched }: AccountRead): CheckOutcome {
  if (r.status === 'needs-login') return 'needs-login'
  if (!tried || r.inSession) return 'skipped'
  if (!fetched) return 'paused'
  if (fetched.ok) return r.status === 'ok' && !r.stale ? 'ok' : 'failed'
  if (fetched.httpStatus === 401 || fetched.httpStatus === 403) return 'refused'
  if (fetched.httpStatus === 429) return 'rate-limited'
  return 'failed'
}

// -- Idle accounts of another provider, in the same queue (#509) --

// -- Refresh: one account read on the user's ask (owner, 12 Dec 2026) --

/** The least time between two Refresh reads of one account. */
export const ASKED_READ_FLOOR_MS = 60_000
/** The words of a refused Refresh request. */
export const ASKED_READ_INVALID = 'That request was not understood, so nothing was read.'
const ASKED_NOT_FOUND = 'That account is not on this computer.'
const ASK_KEYS = new Set(['source', 'id'])
/** The Refresh under way per account (`<source>:<id>`): a second ask joins it. */
const askedReads = new Map<string, Promise<UsageRefreshResult>>()
/** When each account's last Refresh read went out. */
const askedReadAt = new Map<string, number>()
/** Profiles a Refresh found with a lapsed sign-in, with when: the page says
 *  so until the sign-in is written again (idleUsage). */
const lapsedOnAsk = new Map<string, number>()

/** A Refresh request as it was sent, checked: the store, and the id in that
 *  store's shape; exact keys. Null for anything else. */
export function usageAskOf(raw: unknown): UsageRefreshRequest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const keys = Object.keys(r)
  if (keys.length !== ASK_KEYS.size || keys.some((k) => !ASK_KEYS.has(k))) return null
  if (r.source === 'profile' ? !isValidProfileId(r.id) : r.source === 'registry' ? !isOpaqueId(r.id, 'account') : true) return null
  return { source: r.source as UsageRefreshRequest['source'], id: r.id as string }
}

/** Whether a reading is one Refresh is for (the card's two states, cards.ts
 *  canRefresh, by the shared rules): the window the account is judged by past
 *  its reset with no newer reading, or its newest figure old. */
function toReadAgain(buckets: readonly UsageBucket[], readAt: number | undefined, now: number): boolean {
  return noReadingSinceReset(judgedBucket(buckets, now), now) || oldReading(newestReadingAt(buckets, readAt), now)
}

/**
 * Refresh (ACCOUNTS_USAGE_REFRESH): one account's usage read now, on the
 * user's ask, outside the background checker's pacing. It decides
 * everything here: the request checked; one read per account at a time (a
 * second ask gets the first's answer); only an active account, not in use,
 * whose held reading is in one of its states (toReadAgain); at most one
 * read per account per ASKED_READ_FLOOR_MS; nothing while a rate limit pauses
 * its host (a pause of the background checks that began for a failed read
 * holds no Refresh); never a sign-in renewal, and never a sign-in the service refused
 * sent again before it is written again (either is said as a lapsed sign-in,
 * and the page offers Sign in). A reading is stored whole and counted into the history
 * where any check's is, and the checker is told, so it does not read the
 * account again inside its interval. Answers the account's present view.
 * Never rejects.
 */
export async function readUsageOnAsk(raw: unknown, now: number = Date.now()): Promise<UsageRefreshResult> {
  const req = usageAskOf(raw)
  if (!req) return { ok: false, code: 'invalid', error: ASKED_READ_INVALID }
  const key = `${req.source}:${req.id}`
  const running = askedReads.get(key)
  if (running) return running
  const tooSoon = (): boolean => {
    const last = askedReadAt.get(key)
    return last !== undefined && now - last >= 0 && now - last < ASKED_READ_FLOOR_MS
  }
  const run = (async (): Promise<UsageRefreshResult> => {
    try {
      return req.source === 'profile' ? await askedProfileRead(req.id, key, now, tooSoon) : await askedRegistryRead(req.id, key, now, tooSoon)
    } catch (err) {
      logWarn(`[account-usage] a Refresh of ${req.id} did not complete: ${err instanceof Error ? err.message : String(err)}`)
      return { ok: true, outcome: 'unavailable' }
    } finally {
      askedReads.delete(key)
    }
  })()
  askedReads.set(key, run)
  return run
}

async function askedProfileRead(profileId: string, key: string, now: number, tooSoon: () => boolean): Promise<UsageRefreshResult> {
  const profile = listProfiles().find((p) => p.id === profileId)
  if (!profile) return { ok: false, code: 'not-found', error: ASKED_NOT_FOUND }
  const answer = async (outcome: UsageRefreshOutcome): Promise<UsageRefreshResult> => ({ ok: true, outcome, usage: await accountUsageNow(profileId, accountUsageQueue()) })
  if (!claudeAccountDataAllowed()) return answer('unavailable')
  hydrateSnapshots()
  const held = newestFigure(profileId)
  if (!isAccountActive(profile) || hasRunningSession(profileId) || !held || !toReadAgain(held.buckets, held.fetchedAt, now)) return answer('not-in-state')
  // The service refused its sign-in at a read (a check's or a Refresh's):
  // that sign-in is not sent again until it is written again (the background checker's rule, usage-checker.ts), so
  // nothing goes out, and the line offers Sign in.
  if (awaitingSignIn(profileId)) { lapsedOnAsk.set(profileId, now); return answer('sign-in-lapsed') }
  if (tooSoon()) return answer('too-soon')
  if (usageHostPauses.pausedUntil(USAGE_HOST) !== null) return answer('paused')
  const read = await readAccountUsage(profileId)
  const outcome = checkOutcomeOf(read)
  if (read.tried) askedReadAt.set(key, now)
  checkerOf().noteCheck(profileId, outcome, now)
  if (outcome === 'ok') { lapsedOnAsk.delete(profileId); return answer('read') }
  if (outcome === 'needs-login') return answer('sign-in-lapsed')
  // Refused for its sign-in (HTTP 401 or 403): the checker now holds it
  // until the sign-in is written again; said as a lapsed sign-in.
  if (outcome === 'refused') { lapsedOnAsk.set(profileId, now); return answer('sign-in-lapsed') }
  if (outcome === 'paused') return answer('paused')
  // Nothing went out: its stored sign-in has lapsed (nothing here renews it).
  if (!read.tried && outcome === 'skipped' && read.usage.status !== 'inactive' && !read.usage.inSession) {
    lapsedOnAsk.set(profileId, now)
    return answer('sign-in-lapsed')
  }
  return answer(outcome === 'skipped' ? 'not-in-state' : 'unavailable')
}

async function askedRegistryRead(accountId: string, key: string, now: number, tooSoon: () => boolean): Promise<UsageRefreshResult> {
  const src = providerUsageSource
  if (!src?.view) return { ok: true, outcome: 'unavailable' }
  // What the page shows for it, with nothing read.
  const held = await src.view(accountId)
  if (!held) return { ok: false, code: 'not-found', error: ASKED_NOT_FOUND }
  if (held.status !== 'ok' || held.source === 'live' || held.readable === false || !toReadAgain(held.buckets, held.readingAt, now)) return { ok: true, outcome: 'not-in-state', view: held }
  if (tooSoon()) return { ok: true, outcome: 'too-soon', view: held }
  if (usageHostPauses.rateLimitedUntil(PROVIDER_USAGE_HOST) !== null) return { ok: true, outcome: 'paused', view: held }
  // The background check's own read of the account (checkProviderOne), with
  // no wait for a younger reading: the state says its newest is from before
  // its reset, or old. Its answer says whether anything went out.
  let r: ProviderReadOutcome
  try { r = await src.read(accountId, 0) } catch { r = 'failed' }
  const id = PROVIDER_ID_PREFIX + accountId
  // What it says of the host is kept before anything else is waited for. A
  // read that failed: its host's back-off, as a check's; a pause under way by
  // now stays as it is, however often the user asks.
  if (r === 'ok') {
    usageHostPauses.succeeded(PROVIDER_USAGE_HOST)
    usageHostPauses.lift(PROVIDER_USAGE_HOST, 'a Refresh was answered')
  } else if (r !== 'skipped') providerReadFailed(id, r, now, usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST) !== null)
  const seen = await src.view(accountId).catch(() => null)
  const view = seen ?? held
  // Nothing went out (it stopped being one to read): no check is counted,
  // and the minute's floor does not start.
  if (r === 'skipped') return { ok: true, outcome: view.status === 'not-signed-in' ? 'sign-in-lapsed' : 'not-in-state', view }
  askedReadAt.set(key, now)
  if (r === 'ok') {
    checkerOf().noteCheck(id, 'ok', now)
    // With no view after it, the one from before is not said as fresh figures.
    return { ok: true, outcome: seen ? 'read' : 'unavailable', view }
  }
  const lapsed = view.status === 'not-signed-in'
  checkerOf().noteCheck(id, lapsed ? 'needs-login' : 'failed', now)
  return { ok: true, outcome: lapsed ? 'sign-in-lapsed' : 'unavailable', view }
}

/** Test seam: forget every Refresh (its flights, its floor, its lapsed marks). */
export function _resetAskedReadsForTest(): void { askedReads.clear(); askedReadAt.clear(); lapsedOnAsk.clear() }

/** What one read of another provider's account came to. `rate-limited`: the
 *  service answered that it is asked too often. */
export type ProviderReadOutcome = 'ok' | 'skipped' | 'transient' | 'rate-limited' | 'failed'

/** Where the idle accounts of another provider (Codex today) come from for
 *  the background check: the accounts service, wired by main
 *  (setProviderUsageSource). Its read is a usage read only, isolated to the
 *  account, its helper shut down after it (accounts-service.ts
 *  backgroundUsageRead). */
export interface ProviderUsageSource {
  /** Its idle accounts that may be read now; never one in use. */
  candidates(): string[]
  /** When the newest reading it holds of the account is from, or null. */
  lastReadingAt(accountId: string): number | null
  /** One read; `skipped` when nothing was read. Never rejects. */
  read(accountId: string, freshMs: number): Promise<ProviderReadOutcome>
  /** The account's usage as the page shows it, with nothing read; null for
   *  an account it does not have. What a Refresh judges the state by and
   *  answers (readUsageOnAsk); its read is `read`, the check's own. */
  view?(accountId: string): Promise<ProviderAccountUsageView | null>
}

let providerUsageSource: ProviderUsageSource | null = null

/** Main wires the accounts service here (null: none). */
export function setProviderUsageSource(source: ProviderUsageSource | null): void {
  providerUsageSource = source
}

/** The pause key for another provider's reads (Codex reads its usage from
 *  chatgpt.com): its own, apart from Anthropic's, so one never holds the
 *  other. */
export const PROVIDER_USAGE_HOST = 'Codex (chatgpt.com)'

/** A provider account in the checker's queue, apart from a Claude Code profile id. */
const PROVIDER_ID_PREFIX = 'provider:'
const isProviderEntry = (id: string): boolean => id.startsWith(PROVIDER_ID_PREFIX)
const providerAccountOf = (id: string): string => id.slice(PROVIDER_ID_PREFIX.length)

function providerCandidates(): string[] {
  const src = providerUsageSource
  if (!src) return []
  try { return src.candidates().filter((id) => typeof id === 'string' && id.length > 0).map((id) => PROVIDER_ID_PREFIX + id) } catch { return [] }
}

/** One check of another provider's idle account: nothing while its own pause
 *  holds; a reading resets its back-off; any failure pauses its reads on
 *  the back-off ladder (15 minutes doubling to 4 hours), never retried at
 *  once, and the card keeps its last reading with its time. A check a run
 *  made due (`ranAt`) reads unless a session's reading is newer than the run. */
async function checkProviderOne(accountId: string, ranAt?: number): Promise<CheckOutcome> {
  const src = providerUsageSource
  if (!src) return 'skipped'
  if (usageHostPauses.pausedUntil(PROVIDER_USAGE_HOST) !== null) return 'paused'
  const began = Date.now()
  let r: ProviderReadOutcome
  try { r = await src.read(accountId, ranAt === undefined ? IDLE_CHECK_INTERVAL_MS : Math.max(0, Date.now() - ranAt)) } catch { r = 'failed' }
  if (r === 'ok') { usageHostPauses.succeeded(PROVIDER_USAGE_HOST); return 'ok' }
  if (r === 'skipped') return 'skipped'
  providerReadFailed(PROVIDER_ID_PREFIX + accountId, r, began)
  return r === 'rate-limited' ? r : 'failed'
}

/** A read of another provider's account that went out (at `began`) and
 *  failed, a check's or a Refresh's: its host's back-off ladder, as a rate
 *  limit where the service said so. A failure leaves a pause the caller
 *  found (`pausedNow`) as it is, and pauses nothing where the account was
 *  signed in again since: it was the earlier sign-in's. */
function providerReadFailed(id: string, r: 'transient' | 'rate-limited' | 'failed', began: number, pausedNow = false): void {
  if (r === 'rate-limited') { usageHostPauses.rateLimited(PROVIDER_USAGE_HOST, null, 'a Codex usage read, HTTP 429'); return }
  if (pausedNow || checkerOf().signedInSince(id, began)) return
  usageHostPauses.failed(PROVIDER_USAGE_HOST, r === 'transient' ? 'a Codex usage read could not complete' : 'a Codex usage read failed')
}

let checker: UsageChecker | null = null
/** Told at each checker turn (main wires the throwaway expiry here). */
let checkerTurnHook: (() => void) | null = null

/** Main: what each background checker turn also does (null: nothing). */
export function setUsageCheckerTurnHook(hook: (() => void) | null): void {
  checkerTurnHook = hook
}

function checkerOf(): UsageChecker {
  if (!checker) {
    checker = new UsageChecker({
      candidates: () => [...checkCandidates(), ...providerCandidates()],
      lastReadingAt: (id) => {
        if (!isProviderEntry(id)) return newestFigure(id)?.fetchedAt ?? null
        try { return providerUsageSource?.lastReadingAt(providerAccountOf(id)) ?? null } catch { return null }
      },
      signInChangedSince: (id, at) => !isProviderEntry(id) && signInChangedSince(id, at),
      check: (id, ranAt) => (isProviderEntry(id) ? checkProviderOne(providerAccountOf(id), ranAt) : checkOne(id)),
      // Every Claude Code account reads from one host, and another
      // provider's from its own: each pause holds only its own accounts.
      pausedUntil: (id) => usageHostPauses.pausedUntil(isProviderEntry(id) ? PROVIDER_USAGE_HOST : USAGE_HOST),
      turned: () => { checkerTurnHook?.() },
    })
  }
  return checker
}

/** A run of the app's own used an account with no session and ended (#904,
 *  run-ended.ts): it is due for the background read, by the checker's rules.
 *  An account the program's own list mirrors is read by that list's id. */
export function markRunUsed(account: RunAccount): void {
  if (account.signedIn) markSignedIn(account.accountId)
  else if (account.profileId) checkerOf().markRan(account.profileId)
  else if (account.accountId) checkerOf().markRan(PROVIDER_ID_PREFIX + account.accountId)
}

/** The user signed an account in again, or added it (#929): where the check
 *  may read it, a pause left by failed reads ends and the account is due for a
 *  read. (A Claude Code account's own rule is signInChangedSince.) */
function markSignedIn(accountId: string | undefined): void {
  if (!accountId || !providerCandidates().includes(PROVIDER_ID_PREFIX + accountId)) return
  usageHostPauses.lift(PROVIDER_USAGE_HOST, 'an account was signed in')
  checkerOf().markSignedIn(PROVIDER_ID_PREFIX + accountId)
}

/** Start the background checker (main, once the status line sink is wired),
 *  after taking over any rate limit pause the earlier run left in the status
 *  line folders (adoptPauseFiles). */
export function startAccountUsageChecker(): void {
  adoptPauseFiles()
  checkerOf().start()
}

/** Stop it and its timer (main, on quit), and write any session reading
 *  still waiting to be saved, so no timer outlives the quit. */
export function stopAccountUsageChecker(): void {
  checker?.stop()
  if (snapshotSaveTimer !== null) saveSnapshotsNow()
}

/** Whether the background check holds the profile back until its sign-in is
 *  written again (its read was refused). */
function awaitingSignIn(profileId: string): boolean {
  try { return checker ? checker.dueAt(profileId) === Infinity : false } catch { return false }
}

/** Each idle profile's place in the checker's queue now (none before it starts). */
function accountUsageQueue(): ReadonlyMap<string, CheckSchedule> {
  try { return checker ? checker.queueNow() : new Map() } catch { return new Map() }
}

/** Test seam: the checker main would start, with its state. */
export function _usageCheckerForTest(): UsageChecker { return checkerOf() }
/** Test seam: drop the checker and every host pause. */
export function _resetUsageCheckerForTest(): void { checker?.stop(); checker = null; usageHostPauses.reset(); storedExpiry.clear(); readFailuresLogged.clear() }
