// src/main/claude-account-identity.ts
// Spawn-time Claude account capture, mirroring the Codex pattern in pty-manager.
// RELIABLE + drift-immune: read once at spawn from the session's profile (or the
// default ~/.claude.json for single-account sessions), never re-read. Fixes the
// v1.5.9 chip removal (whose source was the GLOBAL last-login at tick time).
import fs, { promises as fsp } from 'node:fs'; import path from 'node:path'
import { BrowserWindow } from 'electron'
import { readProfileAccountEmail, getProfileConfigDir, sharedRoot, listProfiles, isValidProfileId, backupProfileHomeToCanonicalOffThread, proveAccountIdentityFolder, credentialDirHardeningStartsIcacls, getAccountIdentityDir } from './account-profiles'
import { logWarn } from './debug-logger'
import { hasTransientProfileConsumer } from './profile-consumers'
import { IPC } from '../shared/ipc-channels'
import { colourForEmail } from './account-color'
import { canonicaliseEmail } from '../shared/account-chip-color'
import type { IdentityColorKey } from '../shared/identity-colors'
import { getLogSupervisor } from './logging/logging-service'
import { accountOf, currentRun, setAccount, setRunAccount, type TabAccount } from './sessions/session-directory'
import type { ProviderId } from '../shared/types'

const bySession = new Map<string, string>()
// S2.7.4: the sessions whose launch on this computer captured their account at
// spawn, alongside the email, with the provider it was captured for: held
// until the capture is let go of. The account itself (the profile, so
// Tokenomics can stamp a stable account key that survives a friendly-name or
// email change) is the tab's record's (session-directory.ts accountOf), read
// through runProfile below.
const captured = new Map<string, ProviderId>()

/** The account email a Claude identity file's text names (oauthAccount.emailAddress), or null. Throws on text that is
 *  not JSON. */
function emailOfIdentity(raw: string): string | null {
  const email = (JSON.parse(raw) as { oauthAccount?: { emailAddress?: unknown } })?.oauthAccount?.emailAddress
  return typeof email === 'string' && email ? email : null
}

export function getDefaultAccountEmail(): string | null {
  try {
    // The default account's identity lives in ~/.claude.json (home root), a
    // SIBLING of sharedRoot() (~/.claude) -- NOT a file inside it. Reading
    // sharedRoot()/.claude.json (the prior bug) always missed on real machines,
    // so the account chip stayed blank for every single-account user.
    // dirname(sharedRoot()) resolves to the home root in production and still
    // routes through the _setRootsForTest seam in tests.
    return emailOfIdentity(fs.readFileSync(path.join(path.dirname(sharedRoot()), '.claude.json'), 'utf8'))
  } catch { return null }
}

/** S2.7.4: the account a Claude Code launch on this computer runs on, as the
 *  tab's record keeps it: its profile, or (null) the default account. */
function launchAccount(profileId: string | undefined): TabAccount {
  return { provider: 'claude', id: profileId || null }
}

/** Capture once at spawn. profileId undefined => single-account/default.
 *  Reads the account's shared PROFILE home (Bug 2: sessions of an account share it). */
export function captureClaudeAccount(sessionId: string, profileId: string | undefined): void {
  // A capture under another profile than the one recorded (the default account
  // counting as one) is a new spawn of this session on that profile -- Switch
  // account restarts the same session id -- so the session now runs there: its
  // profile and account are read afresh, and every reader (live usage,
  // Tokenomics' local check, sessionsOnProfile) follows it.
  if ((bySession.has(sessionId) || captured.has(sessionId)) && (captured.has(sessionId) ? runProfile(sessionId) : undefined) !== profileId) {
    bySession.delete(sessionId)
    captured.delete(sessionId)
  }
  // Record the profileId first (before the email guard) so it is captured even on a
  // retry tick where the email read failed the first time. The first reading wins
  // within one profile. S2.7.4: the tab runs on this launch's account
  // (session-directory.ts accountOf).
  const account = launchAccount(profileId)
  captured.set(sessionId, account.provider)
  setAccount(sessionId, account)
  if (bySession.has(sessionId)) return // drift-immune: the first reading wins within one profile
  const email = profileId
    ? readProfileAccountEmail(profileId)
    : getDefaultAccountEmail()
  if (email) bySession.set(sessionId, email)
}
export function getClaudeAccount(sessionId: string): string | null { return bySession.get(sessionId) ?? null }
/** The profileId a session spawned under (undefined => default/single-account). */
export function getClaudeProfileId(sessionId: string): string | undefined { return captured.has(sessionId) ? runProfile(sessionId) : undefined }
export function getClaudeAccountMap(): ReadonlyMap<string, string> { return bySession }
/** The profile a session runs under, here or (as its status line or its start names one) on another machine. */
export function sessionAccountProfile(sessionId: string): string | undefined { return getClaudeProfileId(sessionId) ?? remoteProfileBySession.get(sessionId) }
/** What captureClaudeAccount took for the session (its account and profile), and nothing else: S2.6 H1, a run's own
 *  release when its process is gone and its tab goes on, so the account mark of a newer run of the tab on another
 *  machine (below) stays. */
export function forgetClaudeAccountCapture(sessionId: string): void { bySession.delete(sessionId); captured.delete(sessionId) }
/** The session's end: its capture, and the account mark it had on another machine. */
export function clearClaudeAccount(sessionId: string): void { forgetClaudeAccountCapture(sessionId); remoteProfileBySession.delete(sessionId) }

// A session on another machine (an SSH tab) runs
// on that machine's own sign-in, so it never enters the maps above. Its status
// line names the account it is signed in as, and when this computer holds an
// account profile with that email the Account usage page counts the account
// in use by it and reads its figure live from that status line
// (usage/account-usage.ts recordLiveUsageForSession). Display only: nothing of
// the profile's own sign-in is used by such a session, so the guards that keep
// a renewal off a profile in use (isProfileInUseByLiveSession) do not read
// this. Cleared with the rest when the session ends (clearClaudeAccount).
const remoteProfileBySession = new Map<string, string>()

/** Note that the session on another machine reports as the account of
 *  `profileId` here (the latest report wins); an empty `profileId` (it now
 *  reports an account this computer does not hold) forgets it. */
export function noteRemoteSessionProfile(sessionId: string, profileId: string): void {
  if (!sessionId) return
  if (profileId) remoteProfileBySession.set(sessionId, profileId)
  else remoteProfileBySession.delete(sessionId)
}

/** S2.7.4: a session whose launch here captured no account (an SSH tab, on
 *  its machine's own sign-in) runs on the account its status line names,
 *  under its run's provider: that profile's, or (none held here) no account
 *  known. A session that captured one (a tab on this computer's default
 *  account reports its email too) keeps its launch's. */
export function noteStatusLineAccount(sessionId: string, profileId: string | undefined): void {
  if (!sessionId || captured.has(sessionId)) return
  setRunAccount(sessionId, profileId)
}

/** The sessions on other machines that report as `profileId`'s account. */
export function remoteSessionsOnProfile(profileId: string): string[] {
  const out: string[] = []
  for (const [sid, pid] of remoteProfileBySession) if (pid === profileId) out.push(sid)
  return out
}

export function getAccountIdentity(sessionId: string): { email: string; colourKey: IdentityColorKey } | null {
  const email = bySession.get(sessionId)
  return email ? { email, colourKey: colourForEmail(email) } : null
}

/** Push the captured identity to all renderer windows (one-shot, at spawn). */
export function pushAccountIdentity(sessionId: string): void {
  const id = getAccountIdentity(sessionId)
  if (!id) return
  for (const w of BrowserWindow.getAllWindows()) {
    try { w.webContents.send(IPC.ACCOUNT_IDENTITY_UPDATE, { sessionId, email: id.email, colourKey: id.colourKey }) } catch { /* window destroyed */ }
  }
  // T11: backfill the account email on the session's latest open run so the logs
  // can be filtered and labelled by account. Identity may be null at spawn (the
  // account file isn't always written before PTY starts), so this wires the resolved
  // email into the log row the first time it becomes known — and again on any
  // subsequent /login change (the poll calls pushAccountIdentity on a change).
  if (id.email) getLogSupervisor()?.runAccount(sessionId, id.email)
}

// ---- mid-session account watch ---------------------------------------------
// The spawn-time capture above is "first capture wins" and never re-reads. But a
// user can change a session's account WITHOUT a respawn by running `/login` in
// the terminal -- that rewrites the session's own .claude.json (the profile dir
// for a profile session, or ~/.claude.json for the default account). We poll
// each live session's identity file and, on a real change, update the map and
// re-push so the status strip, the session-card account line, and the statusline
// chip all follow. The JSON is read and parsed once for each change of a file,
// however many sessions are on it (the default account's ~/.claude.json can be
// multi-MB).

const watched = new Map<string, string | undefined>() // sessionId -> profileId
const lastReadBySession = new Map<string, string>()   // sessionId -> the reading (IdentityRead.key) it was last compared with
// identity file -> what was last read of it (recheckSessionIdentityAsync): one read and one parse answer every session
// on the account.
interface IdentityRead { key: string; email: string | null }
const identityReads = new Map<string, IdentityRead>()
// profileId -> last seen `.credentials.json` mtime of that PROFILE home (rc.14
// review F6). A change with the email unchanged is a token ROTATION, and the
// identity copy (name, email and Claude Code state, never the sign-in) is
// refreshed then as well as at exit, so a restore after a /login in a long
// session puts back a recent one. Keyed by PROFILE, not session: several
// sessions on one account share one credential file, and one rotation must cost
// one backup, not one per session. Only ever observed by stat; never read here.
// profileId -> the last credential stamp seen, and whether it changed on the
// previous poll (armed = "back up once it has stopped moving"); and how the
// proof of the identity folder that the backup waits for has gone
// (followCredentialRotation): the polls in a row it was not given, and, once
// that reached ROTATION_PROOF_TRIES, the time before which it is not asked again.
interface RotationWatch { last: string; armed: boolean; unproven: number; holdUntil: number | null }
const rotationStampByProfile = new Map<string, RotationWatch>()
// profileId -> the email we last broadcast a "new account detected" prompt for.
// Sessions sharing a profile home all observe the same /login, so this dedups the
// prompt to one per (profile, email) instead of one per session.
const detectedByProfile = new Map<string, string>()
let pollTimer: ReturnType<typeof setInterval> | null = null
// One shared timer ticks every POLL_MS and stats each identity file a watched
// session is on (once a file; the JSON is read only when the file or the
// account's sign-in moved). A mid-session account switch is rare and not
// latency-critical, so 5s keeps the per-tick stats off the hot path without a
// perceptible delay -- 3s woke the main thread ~40% more often for no real
// benefit at scale.
const POLL_MS = 5000

/** Resolve the .claude.json that holds a session's account identity. For a profile
 *  session this is the account's shared profile home (Bug 2); for the default
 *  account it is ~/.claude.json. */
function identityFilePath(profileId: string | undefined): string {
  // Validate before the join. This runs on a 5s poll timer, so letting
  // getProfileConfigDir's throw escape here would take down the main process on
  // a bad id; an invalid one resolves the shared identity file instead.
  return isValidProfileId(profileId)
    ? path.join(getProfileConfigDir(profileId), '.claude.json')
    : path.join(path.dirname(sharedRoot()), '.claude.json')
}

/** Notify renderers that a session's /login authenticated an account not yet
 *  known as a profile, so the UI can offer to add + name it. */
function broadcastNewAccountDetected(sessionId: string, profileId: string, email: string): void {
  for (const w of BrowserWindow.getAllWindows()) {
    try { w.webContents.send(IPC.ACCOUNT_NEW_DETECTED, { sessionId, profileId, email }) } catch { /* window destroyed */ }
  }
}

/** The profileId a live session is watching -- used by the capture-detected IPC
 *  handler to read the right shared profile home. */
export function getWatchedProfileId(sessionId: string): string | undefined {
  return watched.has(sessionId) ? runProfile(sessionId) : undefined
}

/** S2.7.4: the profile the session's Claude Code run here is on: the tab's
 *  account (session-directory.ts accountOf) while it is this run's (its
 *  capture's provider, and the tab's run now is of that provider or there is
 *  none), the default account being no profile. Else the home its watch polls
 *  (the same profile, both taken at the launch's bind): the tab was closed
 *  while this run still ends (the close lets go of the field), a launch of
 *  another kind is the tab's run while this one still ends (a tab's kind is
 *  fixed by the app, so main alone is asked that), or the tab keeps no
 *  record. */
function runProfile(sessionId: string): string | undefined {
  const account = accountOf(sessionId)
  const kind = captured.get(sessionId)
  const run = currentRun(sessionId)
  if (account && kind !== undefined && account.provider === kind && (!run || run.agent === kind)) return account.id ?? undefined
  return watched.get(sessionId)
}

/** The email of a NEW account currently detected in this profile's shared home
 *  (a `/login` to a different account than the profile's known one), or null.
 *  Set when the new-account prompt is broadcast, cleared when the home returns
 *  to a known account.
 *
 *  ADR-009 adversarial review (Lens B, R4): the capture-detected IPC gates on
 *  this. Without it, a compromised renderer could name ANY watched session and
 *  the handler would capture that session's live account into a new profile and
 *  -- since R4 -- wipe the source's credentials, a renderer-triggerable forced
 *  sign-out. Capture may proceed only for a profile where a new account was
 *  actually detected. */
export function detectedNewAccountEmail(profileId: string): string | null {
  return detectedByProfile.get(profileId) ?? null
}

/** The live sessions running on `profileId` now (the active watchers and the
 *  spawn-captured map), each once -- the sessions a lifecycle refusal names.
 *  Unlike isProfileInUseByLiveSession it does not count transient consumers:
 *  the `claude auth status` probe every Claude row starts when Accounts
 *  opens would otherwise refuse Make inactive right after the page opens
 *  (P3.2 review). A removal still counts them (its teardown would pull the
 *  home out from under the probe). */
export function sessionsOnProfile(profileId: string): string[] {
  if (!profileId) return []
  // A session is on the profile it runs on now (S2.7.4: the tab's account,
  // runProfile), each session with a watch or a capture held asked once, in
  // the order the watches were started, then the captures.
  const out: string[] = []
  for (const sessionId of new Set([...watched.keys(), ...captured.keys()])) {
    if (runProfile(sessionId) === profileId) out.push(sessionId)
  }
  return out
}

/** True when `profileId` is in use by a live session OR a transient credential
 *  consumer -- i.e. that profile's home is the active USERPROFILE/credential
 *  store of something running now. Used to refuse a profile delete that would
 *  half-destroy a live account's creds (R-006) and to gate the usage page's auto
 *  token refresh (a rotation under a live consumer strands its token).
 *  Checks the active-watcher map (added at spawn, removed at exit), the
 *  spawn-captured map (cleared on exit), AND the transient-consumer registry
 *  (the `claude auth status` probe, #258 -- which spawns the CLI under a profile
 *  home and can rotate the token itself; it registers for its short duration).
 *  KNOWN GAP: SSH sessions never enter any of these (they spawn ssh.exe without
 *  account capture). Safe today because SSH sessions don't use account-home
 *  isolation -- nothing of theirs lives in the profile dir -- but if SSH ever
 *  gains profile binding this check must learn about it. */
export function isProfileInUseByLiveSession(profileId: string): boolean {
  if (!profileId) return false
  // The sessions on it now (sessionsOnProfile), so a refusal and the sessions
  // it names agree; then the transient consumers.
  if (sessionsOnProfile(profileId).length > 0) return true
  if (hasTransientProfileConsumer(profileId)) return true
  return false
}

/** The default account's sign-in file's time, as credentialRotationStamp is for a profile's ('' where there is none:
 *  macOS keeps the sign-in in the Keychain). Stat only. */
async function defaultCredentialStamp(): Promise<string> {
  try { return String((await fsp.stat(path.join(sharedRoot(), '.credentials.json'))).mtimeMs) } catch { return '' }
}

/**
 * Compare a session with its identity file; if the account email is another than the last captured one, update the map
 * and return the NEW email (else null).
 *
 * The file is looked at once a poll (`round` holds the poll's answers) and read once for each change, however many
 * sessions are on it: a kept reading answers only while a fresh stat (time and size) and the account's sign-in stamp
 * are those it was read at (Claude Code writes .credentials.json and then .claude.json: two writes that one clock tick
 * can leave with an equal stat); else the file is read, off the synchronous path. A read or a parse that failed is not
 * kept, nor is the reading of a file that is gone. The capture at a launch does not come here: it reads the file itself.
 */
export async function recheckSessionIdentityAsync(
  sessionId: string,
  profileId: string | undefined,
  round: Map<string, IdentityRead | null> = new Map(),
): Promise<string | null> {
  const watching = watched.has(sessionId)
  const file = identityFilePath(profileId)
  let now = round.get(file)
  if (now === undefined) {
    now = null
    try {
      const st = await fsp.stat(file)
      // A profile's stamp is the one the rotation follower read just before this, in the same poll.
      const stamp = isValidProfileId(profileId) ? rotationStampByProfile.get(profileId)?.last ?? '' : await defaultCredentialStamp()
      const key = `${st.mtimeMs}:${st.size}:${stamp}`
      const held = identityReads.get(file)
      now = held?.key === key ? held : { key, email: emailOfIdentity(await fsp.readFile(file, 'utf8')) }
      // The account's last watch may have ended while the file was read: nothing is kept of it then.
      if (accountWatched(profileId)) identityReads.set(file, now)
    } catch { identityReads.delete(file) }
    round.set(file, now)
  }
  // Not read: nothing is kept of it, so the next reading is compared whatever its stat.
  if (!now) { lastReadBySession.delete(sessionId); return null }
  // Its watch ended, or moved to another account (Switch account keeps the session's id), while the file was read.
  if (watching && (!watched.has(sessionId) || watched.get(sessionId) !== profileId)) return null
  if (lastReadBySession.get(sessionId) === now.key) return null
  lastReadBySession.set(sessionId, now.key)
  if (!now.email || bySession.get(sessionId) === now.email) return null
  bySession.set(sessionId, now.email) // mid-session change: bypass the first-capture guard
  return now.email
}

// In-flight guard: a slow disk can make a 5s poll tick outlast the interval, so
// the next tick must not start a second concurrent fan-out (overlapping stat
// storms + duplicate broadcasts). Set on entry, cleared in `finally`.
let recheckInFlight = false

/** The poll: every watched session compared with its identity file, off the synchronous path. */
export async function recheckAllAsync(): Promise<void> {
  if (recheckInFlight) return
  recheckInFlight = true
  try {
    await recheckAllAsyncInner()
  } finally {
    recheckInFlight = false
  }
}

async function recheckAllAsyncInner(): Promise<void> {
  // rc.15 review R2: the rotation follower runs ONCE per
  // DISTINCT profile per poll, before the per-session loop. Its state is per
  // profile, so calling it once per session let two sessions on one profile
  // arm the changed stamp and back it up inside the SAME poll -- the
  // "settled, not merely changed" barrier it exists to enforce, bypassed, and a
  // snapshot taken between the CLI's credential write and its identity write.
  for (const profileId of new Set([...watched.values()].filter((p): p is string => !!p))) {
    try { await followCredentialRotation(profileId) } catch { /* best-effort per profile; never abort the poll */ }
  }
  const round = new Map<string, IdentityRead | null>()
  for (const [sessionId, profileId] of [...watched]) {
    // Closed, or moved to another account, while this poll was on an earlier session: the next poll sees it as it is.
    if (!watched.has(sessionId) || watched.get(sessionId) !== profileId) continue
    // Guard the WHOLE per-session body (not just the stat) so a throw in
    // pushAccountIdentity/listProfiles/classify/broadcast can never abort the poll
    // or reject this promise (it's void'd in a setInterval -> would be an unhandled
    // rejection). One bad session is skipped; the rest still poll.
    try {
      const before = bySession.get(sessionId) ?? null
      const changed = await recheckSessionIdentityAsync(sessionId, profileId, round)
      if (!changed) continue
      pushAccountIdentity(sessionId)
      if (!profileId) continue // bare-global/default session: no profile context to detect against
      const known = listProfiles().map((p) => p.accountEmail).filter((e): e is string => !!e)
      if (classifyIdentityChange(sessionId, changed, before, known).kind === 'capture') {
        if (detectedByProfile.get(profileId) === changed) continue
        detectedByProfile.set(profileId, changed)
        broadcastNewAccountDetected(sessionId, profileId, changed)
      } else {
        detectedByProfile.delete(profileId)
      }
    } catch { /* best-effort per-session; never abort the poll or reject */ }
  }
}

/**
 * The stat stamp the rotation follower compares between polls: the credential
 * file's mtime. Stat-only -- the file's CONTENTS are never read here. null when
 * there is no credential file to follow. Deliberately NOT the identity file
 * (`.claude.json`) as well: that is the CLI's general state file, rewritten on
 * ordinary turns, and a stamp that included it would keep moving for as long
 * as the user is working -- starving the very backup this exists to deliver
 * (quality review of the #598 pass).
 */
async function credentialRotationStamp(profileId: string): Promise<string | null> {
  try { return String((await fsp.stat(path.join(getProfileConfigDir(profileId), '.claude', '.credentials.json'))).mtimeMs) } catch { return null }
}

/**
 * Keep the identity copy current through a mid-session token rotation
 * (rc.14 review F6). Stat-only: the first observation just
 * records the stamp; a later change re-snapshots the profile's `.claude.json`
 * into it. No sign-in is copied. `backupProfileHomeToCanonicalOffThread` is
 * EMAIL-GUARDED (as is the exit-time backup it follows), so a /login that
 * switched the home to a different account is refused there -- this only ever
 * lands the profile's own account.
 *
 * SETTLED, not merely changed (adversarial pass on #598): a change is backed up
 * only once the same stamp has been seen on the poll AFTER it appeared. The
 * CLI's /login rewrites `.credentials.json` and `.claude.json` (the email the
 * guard reads) as two separate writes: never snapshotting on the poll that
 * first sees the credential move gives the identity write a whole poll to land,
 * so the guard judges the finished picture. A rotation (one file, one write)
 * costs the same single backup, one poll later.
 */
async function followCredentialRotation(profileId: string): Promise<void> {
  const stamp = await credentialRotationStamp(profileId)
  if (stamp === null) return
  const seen = rotationStampByProfile.get(profileId)
  if (!seen) { rotationStampByProfile.set(profileId, { last: stamp, armed: false, unproven: 0, holdUntil: null }); return }
  if (stamp !== seen.last) { seen.last = stamp; seen.armed = true; return } // still moving: look again next poll
  if (!seen.armed) return
  // The backup writes into the account's identity folder, which Windows must
  // have shown owner-only first. That proof is asked HERE, ahead of the backup,
  // so the backup's own check finds the folder proven and WAITS for no icacls:
  // it used to start one and wait from this 5 s poll while the drive did not
  // answer (15 Dec 2026, 22.9 s). The wait for the program to end is off the
  // main thread, and since 2.1.3-beta.40 (FRZ40 pull request 2) so is its start
  // (the file thread starts it: execFile made the process on the calling
  // thread, 8 to 13 ms on a CI runner). The backup's own file reads and writes
  // are on the file thread too: the follower awaits them and makes no file call
  // of its own beyond the stat.
  // Nothing is written into a folder that was not proven: the poll after this
  // one asks again, three times, then once in ten minutes.
  if (seen.holdUntil !== null && performance.now() < seen.holdUntil) return
  const proven = await proveIdentityFolder(profileId)
  if (rotationStampByProfile.get(profileId) !== seen) return // the watch ended while the proof ran
  if (!proven) { noteRotationProofMissed(seen); return } // stays armed: the next ask is the poll's
  seen.unproven = 0
  seen.holdUntil = null
  // The credential may have moved while the proof ran: that is a change seen
  // now, so it is armed again and backed up only once the same stamp is seen
  // at the poll after it, as any change is.
  const after = await credentialRotationStamp(profileId)
  if (after === null || rotationStampByProfile.get(profileId) !== seen) return
  if (after !== seen.last) { seen.last = after; seen.armed = true; return }
  // The proof is good for ten minutes, and the stat above can last as long as a
  // stall does: a proof that lapsed meanwhile would make the backup's own check
  // start icacls and wait for it, from this timer. Nothing awaits between this
  // look and the backup. Lapsed: stay armed, the next poll proves again.
  if (credentialDirHardeningStartsIcacls(getAccountIdentityDir(profileId))) return
  seen.armed = false
  // The backup's reads are jobs of the file thread, which can be a stall apart. So after them, and before
  // anything is handed over, the watch is checked once more: an account removed meanwhile is not written
  // back. (A sign-in that moved meanwhile is the next poll's: no sign-in goes with what is written.)
  const confirm = async (): Promise<boolean> => rotationStampByProfile.get(profileId) === seen
  // A save of the backup ended without being written (the thread did not take it, the drive said an error,
  // the folder was not the proven one): nothing is kept of it, so the next backup reads the home again, in
  // a minute, not at every poll.
  const again = (): void => {
    if (rotationStampByProfile.get(profileId) !== seen) return
    seen.armed = true
    seen.holdUntil = performance.now() + ROTATION_UNANSWERED_RETRY_MS
  }
  let outcome: 'done' | 'nothing' | 'later' | 'unanswered' = 'done'
  try { outcome = await backupProfileHomeToCanonicalOffThread(profileId, { confirm, lost: again }) } catch { /* best-effort, like the exit-time backup */ }
  if (rotationStampByProfile.get(profileId) !== seen) return
  // The watch ended, or the folder's proof lapsed: nothing was written, and the next poll asks again.
  if (outcome === 'later') seen.armed = true
  // The drive or the thread did not answer a read: nothing was written and nothing was done the old way
  // on this thread (that would only have waited for the drive too); asked again in a minute.
  else if (outcome === 'unanswered') again()
}

/** After a backup that the drive or the thread did not answer (or whose save was lost), how long before it is asked again. */
const ROTATION_UNANSWERED_RETRY_MS = 60 * 1000
/** Polls in a row the proof may be asked at the poll's own pace. */
const ROTATION_PROOF_TRIES = 3
/** After that many misses, how long before it is asked again. */
const ROTATION_PROOF_RETRY_MS = 10 * 60 * 1000
/** The longest a poll waits for one proof; it goes on in the background and the
 *  next poll joins it. icacls has its own limit on each run, which is far
 *  under this. */
const ROTATION_PROOF_WAIT_MS = 30 * 1000
/** What is logged when the identity folder could not be shown owner-only: fixed
 *  words, once per process. */
export const ROTATION_PROOF_LOG =
  '[profiles] the backup of a signed-in account was not made: its folder could not be shown to be owner-only; it is asked again'
let rotationProofSaid = false

/** The profile's identity folder proven owner-only off the main thread, waited
 *  for at most ROTATION_PROOF_WAIT_MS. Never rejects. */
function proveIdentityFolder(profileId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ROTATION_PROOF_WAIT_MS)
    ;(timer as { unref?: () => void }).unref?.()
    proveAccountIdentityFolder(profileId).then(
      (ok) => { clearTimeout(timer); resolve(ok) },
      () => { clearTimeout(timer); resolve(false) },
    )
  })
}

function noteRotationProofMissed(seen: RotationWatch): void {
  seen.unproven++
  if (seen.unproven >= ROTATION_PROOF_TRIES) seen.holdUntil = performance.now() + ROTATION_PROOF_RETRY_MS
  if (rotationProofSaid) return
  rotationProofSaid = true
  logWarn(ROTATION_PROOF_LOG)
}

/** Start polling a live session's identity file for mid-session account changes. */
export function startWatchingAccountIdentity(sessionId: string, profileId: string | undefined): void {
  watched.set(sessionId, profileId)
  // S2.7.4: the launch's account. Its one caller is the bind, right after the capture (the same profile), so the value
  // is the capture's; kept for this module's own rule, from before the field: a session is on its watch's profile
  // when it has one, else its capture's (claude-account-watch.test.ts pins a watch started onto the default account
  // after a capture on a profile moving the in-use questions off that profile).
  setAccount(sessionId, launchAccount(profileId))
  if (!pollTimer) {
    pollTimer = setInterval(() => { void recheckAllAsync() }, POLL_MS)
    // Never keep the process alive just for this poll.
    if (typeof (pollTimer as { unref?: () => void }).unref === 'function') (pollTimer as { unref: () => void }).unref()
  }
}

/** Whether any watched session is on this account: what is kept of an account lives only while one is. */
function accountWatched(profileId: string | undefined): boolean {
  return [...watched.values()].includes(profileId)
}

/** Stop polling a session (called alongside clearClaudeAccount on PTY exit). */
export function stopWatchingAccountIdentity(sessionId: string): void {
  const profileId = watched.get(sessionId)
  watched.delete(sessionId)
  lastReadBySession.delete(sessionId)
  // The rotation stamp and the file's reading are per account: dropped only when no watched session is left on it, so
  // the next session starts with a fresh observation, and a removed account leaves nothing.
  if (!accountWatched(profileId)) {
    identityReads.delete(identityFilePath(profileId))
    if (profileId) rotationStampByProfile.delete(profileId)
  }
  if (watched.size === 0 && pollTimer) { clearInterval(pollTimer); pollTimer = null }
}

// ---- pure classifier (no side effects, fully unit-testable) ----------------

export type IdentityChange = { kind: 'refresh' | 'adopt' | 'capture' }

/** Classify what a session's identity-file change means. Pure + unit-testable.
 *  refresh = same account (token refresh); adopt = switched to an existing
 *  account; capture = switched to an email not yet known as a profile. */
export function classifyIdentityChange(
  _sessionId: string,
  newEmail: string,
  currentEmail: string | null,
  knownEmails: string[],
): IdentityChange {
  const ne = canonicaliseEmail(newEmail)
  if (currentEmail && canonicaliseEmail(currentEmail) === ne) return { kind: 'refresh' }
  if (knownEmails.some((e) => canonicaliseEmail(e) === ne)) return { kind: 'adopt' }
  return { kind: 'capture' }
}

/** Test seam. */
export function _resetClaudeAccounts(): void {
  bySession.clear()
  captured.clear()
  remoteProfileBySession.clear()
  watched.clear()
  lastReadBySession.clear()
  identityReads.clear()
  rotationStampByProfile.clear()
  detectedByProfile.clear()
  rotationProofSaid = false
  recheckInFlight = false
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
}

/** Alias for the async-poll test suite (same semantics, shorter name). */
export const _resetForTest = _resetClaudeAccounts

/** Test seam: exposes the in-flight guard state so a test can assert overlapping
 *  poll ticks do not run concurrently. */
export function __isRecheckInFlightForTest(): boolean { return recheckInFlight }

/** beta.34 S2.1.2: whether each of this module's
 *  per-session stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function identityStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return {
    // S2.7.4: the capture of a profile (its profile the tab's record's) under the name the ledger reads, and the
    // capture's own mark, which holds whatever the field and the watch say.
    bySession: bySession.has(sessionId), profileBySession: getClaudeProfileId(sessionId) !== undefined, remoteProfileBySession: remoteProfileBySession.has(sessionId),
    watched: watched.has(sessionId), captured: captured.has(sessionId),
  }
}
