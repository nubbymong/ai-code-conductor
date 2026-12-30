// src/main/ipc/account-profiles-handlers.ts
import fs from 'node:fs'
import path from 'node:path'
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { ipcStreamEnd } from '../../shared/ipc-stream'
import {
  listProfiles, readProfilesStrict, upsertProfile, safeTeardownProfile, ProfilesUnreadableError, PROFILES_UNREADABLE,
  readProfileAccountEmail, getProfileConfigDir, isValidProfileId, createProfile,
  captureDetectedAccount, backupProfileHomeToCanonical, restoreProfileIdentityFromCanonical,
  readProfileCredentialStamp, startProfileStepsSettled,
} from '../account-profiles'
import { isAccountActive, localDay, withActive, withPassedDayApplied, type AccountProfile } from '../../shared/account-types'
import { getAccountIdentity, getDefaultAccountEmail, getWatchedProfileId, isProfileInUseByLiveSession, sessionsOnProfile, detectedNewAccountEmail } from '../claude-account-identity'
import { profileConsumerCount } from '../profile-consumers'
import { appWindowSender } from './trusted-sender'
import { allAccountsUsageNow, streamAccountsUsageNow, accountUsageNow, knownUsageLabels, lastKnownUsage, claudeAccountDataAllowed, forgetAccountUsage } from '../usage/account-usage'
import { readAllProfileAuthInfo, signedInAsOther } from '../account-auth-info'
import { logError, logWarn } from '../debug-logger'
import { clearWebSession } from '../account-web/sign-in'
import { removeWebSession } from '../account-web/session-store'
import { closeArtifacts } from '../account-web/artifacts'
import { closeAccountPanesForProfile } from '../account-web/account-pane'
import { listManagedLaunchReports } from '../managed-launch-diagnostics'
import { forgetAccountEverywhere } from '../config-accounts'
import { appSetupTokens } from '../setup-token'

const UNTRUSTED = { ok: false, code: 'untrusted-sender', error: 'That request was not accepted.' } as const
/** The answer to a user's account edit while the accounts list cannot be
 *  read: one fixed sentence that names the file, never its path. */
function unreadable(): { ok: false; error: string } {
  return { ok: false, error: PROFILES_UNREADABLE }
}

/** The saved accounts for an edit, read strictly (the entries that are
 *  profiles); a list that did not read is ProfilesUnreadableError, which
 *  `refusingUnreadable` answers for an edit the user asked for. */
function profilesForEdit(): AccountProfile[] {
  const all = readProfilesStrict()
  if (all === null) throw new ProfilesUnreadableError()
  return all.filter((x) => isValidProfileId(x?.id))
}

/**
 * The sign-in guard (owner, 12 Dec 2026): is the account's identity
 * (.claude.json, the email every check reads) older than its credentials?
 * Claude Code's /login writes the credentials first and the identity a moment
 * later, after it has read the new account's profile; between the two writes
 * the home holds the new account's token beside the old account's email, the
 * one state an email check cannot see through. Also true after a token
 * renewal, which writes the credentials alone. Stat only; false when either
 * file cannot be read.
 */
function identityBehindCredentials(id: string): boolean {
  try {
    const home = getProfileConfigDir(id)
    const identity = fs.statSync(path.join(home, '.claude.json')).mtimeMs
    const credentials = fs.statSync(path.join(home, '.claude', '.credentials.json')).mtimeMs
    return credentials > identity
  } catch {
    return false
  }
}

/** Runs an account edit the user asked for. A list that did not read, at the
 *  edit's own read or at the write's, is answered with that sentence instead
 *  of a rejected call, so the row shows it. */
function refusingUnreadable<T>(edit: () => T): T | { ok: false; error: string } {
  try { return edit() } catch (err) {
    if (!(err instanceof ProfilesUnreadableError)) throw err
    logWarn(`[account-profiles] an account edit was refused: ${err.message}`)
    return unreadable()
  }
}

/** What holds a profile, for a refusal the Accounts row turns into "Go to"
 *  buttons: the sessions on it (ids), and how many holders are not sessions
 *  (transient consumers such as the sign-in status probe). */
function holdersOf(profileId: string): { sessions?: string[]; unnamed?: number } {
  const sessions = sessionsOnProfile(profileId)
  const unnamed = profileConsumerCount(profileId)
  return { ...(sessions.length ? { sessions } : {}), ...(unnamed ? { unnamed } : {}) }
}

export function registerAccountProfilesHandlers(getWindow: () => BrowserWindow | null): void {
  // Every handler here answers the app's own window only, as the Accounts
  // handlers do (trusted-sender.ts); anything else is answered with the
  // untrusted-sender refusal.
  const trusted = appWindowSender(getWindow)
  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: any[]) => unknown): void => {
    ipcMain.handle(channel, (e, ...args) => (trusted(e) ? fn(e, ...args) : UNTRUSTED))
  }

  // Windows: the start's profile steps (the first account made from the
  // user's own sign-in among them) run once the sign-in folders are checked;
  // the list waits for them, so the window never reads it before they ran.
  handle(IPC.ACCOUNT_PROFILES_LIST, async () => {
    await startProfileStepsSettled()
    return listProfiles()
  })

  // Managed-launch preflight reports. This channel is what makes layer 4 of the
  // account-isolation hardening VISIBLE. Without it the preflight is
  // write-only: a session that started WITHOUT its isolation control looks
  // exactly like one that started with it, unless somebody opens app.log.
  // Read-only, and non-secret by construction -- a finding names the variables
  // and settings KEYS that were removed, never their values.
  // SCOPED TO ONE PROFILE. The buffer is process-wide and holds every account
  // that has launched, so handing all of it to a renderer leaked one account's
  // stripped settings keys and ambient variable names -- and its absolute
  // profile path, and therefore the OS username -- to another (MAJOR 5).
  handle(IPC.ACCOUNT_MANAGED_LAUNCH_REPORTS, (_e, profileId: unknown) => {
    try {
      if (typeof profileId !== 'string' || profileId.length === 0) return []
      return listManagedLaunchReports(profileId)
    } catch (err) {
      logError('[account-profiles] managedLaunchReports failed:', err)
      return []
    }
  })

  // Credential state per profile: days until a forced login, plus the identity
  // cross-check. Pure file reads, so it is safe to call on every panel open.
  // Usage track MP3 (D5): while Claude Code is switched off no credential
  // file is read; the answer is no accounts (Insights then shows no sign-in
  // warning). The rule is main's own, set at start (setClaudeAccountDataAllowed).
  // `quiet` (the Account usage page's re-read while it is on screen)
  // leaves out the duplicate warning, which the
  // page's opening read has already logged; anything else sent is not quiet.
  handle(IPC.ACCOUNT_PROFILES_AUTH_INFO, (_e, p?: unknown) => {
    try {
      if (!claudeAccountDataAllowed()) return []
      const quiet = !!p && typeof p === 'object' && (p as { quiet?: unknown }).quiet === true
      return readAllProfileAuthInfo({ quiet })
    } catch (err) {
      logError('[account-profiles] authInfo failed:', err)
      return []
    }
  })

  // All-accounts usage overview: what main holds for each profile, never a
  // request: an account in use reads live from
  // its session, an idle one shows its last reading, and only main's own
  // background check (usage-checker.ts) reads one from Anthropic. Nothing a
  // renderer sends can start that check.
  handle(IPC.ACCOUNT_USAGE_FETCH_ALL, () => allAccountsUsageNow())

  // Streaming variant (plan P3): the renderer opens a private reply channel and
  // passes its name; each account's usage is sent back on it AS IT RESOLVES, so
  // the page fills per-account skeleton rows in load order. Like the batch, it
  // sends what main holds and no request (#509). `channel` names only
  // where to send on the CALLER's own webContents (event.sender) -- it can reach
  // no other window -- but it is prefix-checked so a stray value cannot address an
  // unrelated ipcRenderer listener in this same renderer. The invoke resolves when
  // every account has been sent, so the caller knows the stream is complete.
  //
  // ONE stream per caller at a time (adversarial pass on #598): a renderer that
  // opens the usage page again while the previous stream is still pacing its
  // closed accounts has already discarded the old results (its gen-ref), so the
  // old loop stops at its next account instead of finishing a fan-out nobody
  // will read -- N reopenings were N parallel fan-outs against an endpoint that
  // rate-limits by IP. A destroyed sender stops its loop the same way.
  // Generations come from one counter that only grows: a sender's number
  // restarting at 1 once its entry is cleared would make an older stream,
  // still pacing, read as current again.
  const streamGenBySender = new Map<number, number>()
  let streamSeq = 0
  handle(IPC.ACCOUNT_USAGE_FETCH_ALL_STREAM, async (event, p: { channel?: unknown }) => {
    const channel = p?.channel
    if (typeof channel !== 'string' || !channel.startsWith('accountUsage:result:') || channel.length > 128) return
    const senderId = event.sender.id
    const gen = ++streamSeq
    streamGenBySender.set(senderId, gen)
    const live = () => !event.sender.isDestroyed() && streamGenBySender.get(senderId) === gen
    try {
      await streamAccountsUsageNow((usage) => {
        if (live()) event.sender.send(channel, usage)
      }, { shouldContinue: live })
    } finally {
      if (streamGenBySender.get(senderId) === gen) streamGenBySender.delete(senderId)
      // Usage track MP8 round 2 (VM): the end marker, last on the same
      // channel: the preload stops listening only once every result sent has
      // arrived (the reply travels another route, unordered against sends).
      try { if (!event.sender.isDestroyed()) event.sender.send(channel, ipcStreamEnd()) } catch { /* a renderer gone already */ }
    }
    // The stream ran: the preload waits for the end marker.
    return { ok: true }
  })
  // Usage track MP3: the labels Settings lists, from cached figures only (no
  // network, no credential read). Takes no input; a failure is no labels.
  handle(IPC.ACCOUNT_USAGE_KNOWN_LABELS, () => {
    try {
      return knownUsageLabels()
    } catch (err) {
      logError('[account-usage] knownLabels failed:', err instanceof Error ? err.message : String(err))
      return []
    }
  })
  // Each profile's last known figure, marked
  // stale, for the Account usage page to draw every card at once. Read-only:
  // takes no input (anything sent is ignored), reads cached figures only (no
  // network, no credential read; none while Claude Code is off, which
  // lastKnownUsage asks itself). A failure is no figures.
  handle(IPC.ACCOUNT_USAGE_LAST_KNOWN, () => {
    try {
      return lastKnownUsage()
    } catch (err) {
      logError('[account-usage] lastKnown failed:', err instanceof Error ? err.message : String(err))
      return []
    }
  })
  // One profile's usage now, from what main holds (accountUsageNow): never a
  // request and never a token renewal, whatever is sent: nothing this channel
  // does can rotate a token.
  handle(IPC.ACCOUNT_USAGE_FETCH_ONE, (_e, p: { id: string }) =>
    p && isValidProfileId(p.id) ? accountUsageNow(p.id) : null,
  )

  // Renderer pull: the reliable per-session account identity captured at spawn.
  handle(IPC.ACCOUNT_IDENTITY_GET, (_e, p: { sessionId: string }) => (p?.sessionId ? getAccountIdentity(p.sessionId) : null))

  handle(IPC.ACCOUNT_PROFILES_RENAME, (_e, p: { id: string; name: string }) => refusingUnreadable(() => {
    if (!p || !isValidProfileId(p.id)) return { ok: false }
    const prof = profilesForEdit().find((x) => x.id === p.id)
    if (!prof) return { ok: false }
    upsertProfile({ ...prof, name: String(p.name ?? '').trim().slice(0, 120) })
    return { ok: true }
  }))

  // Mark an account active/inactive. Inactive accounts stay listed but cannot be
  // chosen when switching a session's account (enforced in the switch surfaces
  // and, as a backstop, in useSwitchAccount).
  handle(IPC.ACCOUNT_PROFILES_SET_ACTIVE, (_e, p: { id: string; active: boolean }) => refusingUnreadable(() => {
    if (!p || !isValidProfileId(p.id) || typeof p.active !== 'boolean') return { ok: false }
    const profs = profilesForEdit()
    const prof = profs.find((x) => x.id === p.id)
    if (!prof) return { ok: false }
    // Already inactive: nothing to change (as the account registry treats it).
    if (p.active === false && !isAccountActive(prof)) return { ok: true }
    // The primary account is always active -- it can't be deleted either, and
    // keeping it selectable guarantees the switcher can never be left empty.
    if (prof.isPrimary && p.active === false) {
      return { ok: false, error: 'The primary account cannot be deactivated.' }
    }
    // Backstop for machines that never captured a primary (the default global was
    // never logged in): refuse to deactivate the LAST active account, otherwise
    // the switcher and the launch gate would have nothing selectable left.
    if (p.active === false && !profs.some((x) => x.id !== p.id && isAccountActive(x))) {
      return { ok: false, error: 'At least one account must stay active.' }
    }
    // Design 5.3 (WP1.16), as every provider's accounts: an account is not
    // made inactive while a live session runs on it -- the same check a
    // removal makes. The Accounts row names those sessions with Go to.
    // Sessions only: a transient consumer (the sign-in status probe each
    // Claude row starts when Accounts opens) is not a reason to refuse.
    // Checked at the moment of the request: a UX rule, not an isolation
    // boundary (a session may start right after).
    const running = p.active === false ? sessionsOnProfile(p.id) : []
    if (running.length) {
      return { ok: false, code: 'in-use', error: 'This account is in use by an open session. Close its sessions and try again.', sessions: running }
    }
    const next = withActive(prof, p.active)
    upsertProfile(p.active && !isAccountActive(prof) ? withPassedDayApplied(next, localDay(Date.now())) : next)
    return { ok: true }
  }))

  // ASYNC because the delete now AWAITS the web-session clear before it destroys
  // anything (#216). Losing the `async` here in a merge would make that await a
  // no-op returned to the caller and quietly restore the bug it fixed.
  handle(IPC.ACCOUNT_PROFILES_DELETE, async (_e, p: { id: string }) => {
    // safeTeardownProfile validates the id + asserts path containment + refuses a
    // reparse-point root; it throws on an invalid/escaping id.
    if (!p || !isValidProfileId(p.id)) return { ok: false, error: 'invalid profile id' }
    // R-006: refuse to delete a profile that a live session is running under -- the
    // profile dir is that session's active USERPROFILE/credential store, so a teardown
    // mid-recursion would half-destroy its creds (auth breaks, token refresh fails) and
    // leave the metadata pointing at a gutted dir. Ask the user to close it first.
    if (isProfileInUseByLiveSession(p.id)) {
      return { ok: false, code: 'in-use', error: 'This account is in use by an open session. Close its sessions and try again.', ...holdersOf(p.id) }
    }
    // Asked before anything is closed or cleared: with a list that cannot be
    // read the account could not be taken off it, so nothing of it is touched
    // and the sentence says so.
    if (readProfilesStrict() === null) return unreadable()
    // #216: the profile dir is not the whole account. This account's claude.ai
    // WEB session lives in an Electron partition, so without this a delete
    // leaves live cookies on disk indefinitely and an artifacts window open.
    //
    // CLEARED FIRST, AND AWAITED. Two orderings were wrong before this one.
    // Firing it off with `void` and dropping the record regardless left a live
    // session in `persist:claude-web-<id>` with nothing referencing it and
    // `ok: true` reported. Awaiting it AFTER safeTeardownProfile was no better:
    // that call already removes the profile dir and its metadata, so a failure
    // here returned "so it was not removed" about an account that was already
    // gone. Clearing before any destructive step is what makes that message
    // true, and it fails closed — the account survives to be deleted again.
    closeArtifacts(p.id)
    // The pane's account surfaces hold the same session (#439) — and the
    // in-use guard above does not cover them all: a session on another machine
    // signed in as account X shows X's view here while no session of this
    // computer runs on X, so a delete of X passes that guard with the view
    // still live.
    closeAccountPanesForProfile(p.id)
    try {
      await clearWebSession(p.id)
    } catch (err) {
      logError(`[account-profiles] could not clear the web session for ${p.id}:`, err)
      return {
        ok: false,
        error: `The account's claude.ai session could not be cleared, so the account was not removed: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
    // The clear above was awaited, and a session can spawn on this profile in
    // that time: check again before anything destructive, so the guard covers
    // the whole delete and not only its first instant. Fails closed: the web
    // session is gone, the account is not -- and its record goes with the
    // session it described, so the account does not survive claiming a web
    // session whose partition was just wiped.
    if (isProfileInUseByLiveSession(p.id)) {
      removeWebSession(p.id)
      // Its own code: the row keeps these words (what did happen) beside the sessions it names.
      return { ok: false, code: 'in-use-cleared', error: 'This account is in use by an open session. Its claude.ai sign-in was cleared; close its sessions and try again.', ...holdersOf(p.id) }
    }
    // Drop the record next to the clear that made it meaningless, rather than
    // after the teardown below: if that throws, the account survives with a
    // record claiming a web session whose partition has already been wiped.
    removeWebSession(p.id)
    // safeTeardownProfile can throw on a Windows file lock (e.g. an actively-rewritten
    // .claude.json) mid-recursion -- return a structured failure instead of rejecting
    // the invoke, so the renderer can surface it rather than swallowing the rejection.
    try {
      safeTeardownProfile(p.id)
    } catch (err) {
      logError(`[account-profiles] delete failed for ${p.id}:`, err)
      // The list stopped reading during the awaited clear. The removal reads
      // it before it removes anything, so the account is whole; its claude.ai
      // sign-in is not, and the answer says both.
      if (err instanceof ProfilesUnreadableError) {
        return { ok: false, error: 'The accounts list (profiles.json) could not be read, so the account was kept. Its claude.ai sign-in was cleared; try again.' }
      }
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
    // 2.1.3-beta.37 (crash recovery, phase 2): the account is gone, so no
    // config starts on it again (config-accounts.ts). Only here, once its
    // removal has succeeded; never when it is only made inactive.
    forgetAccountEverywhere(p.id)
    // Owner, 12 Dec 2026: a removed account's held reading and usage history
    // go with it. A removal never fails over them (the next start drops
    // what is left).
    try { forgetAccountUsage(p.id) } catch { /* the start repair drops them */ }
    // Its setup token goes too, with its dates and ticks.
    try { await appSetupTokens()?.forgetAccount(p.id) } catch { /* never fails a removal */ }
    return { ok: true }
  })

  handle(IPC.ACCOUNT_PROFILES_REFRESH_IDENTITY, (_e, p: { id: string }) => {
    if (!p || !isValidProfileId(p.id)) return { ok: false, email: null }
    const email = readProfileAccountEmail(p.id)
    let saved = true
    // The sign-in guard (owner, 12 Dec 2026): a sign-in on this computer is
    // checked against the account it was meant for as soon as it ends. An
    // account that already has a label and is now signed in as someone else
    // keeps its label (the account it is for), and its home is not backed up
    // over its own good copy: the label and the home then differ, so the
    // card reads Other account with Sign in (signInProblemOf, wrong-account)
    // and no reading is filed for it. The answer says so, by id only.
    if (email) {
      // A poll asks this every few seconds while a sign-in is open, and it
      // stops at the first email it is given. So when the accounts list cannot
      // be read just now, at the read here or at the write, the email is not
      // saved and no email is answered either: the poll asks again and that
      // ask saves it. Any other error is the caller's, as before. A list that
      // cannot be read at the read here holds no label to compare with, so
      // nothing is backed up either (the backup's own guard would read the
      // same empty list and let any account through).
      let prof: AccountProfile | undefined
      try {
        prof = profilesForEdit().find((x) => x.id === p.id)
      } catch (err) {
        if (!(err instanceof ProfilesUnreadableError)) throw err
        logWarn(`[account-profiles] refreshIdentity for ${p.id}: ${err.message}`)
        return { ok: true, email: null, configDir: getProfileConfigDir(p.id) }
      }
      if (signedInAsOther(prof?.accountEmail, email)) {
        logWarn(`[account-profiles] refreshIdentity for ${p.id}: signed in as another account than its label; the label is kept`)
        return { ok: true, email, otherAccount: true as const, configDir: getProfileConfigDir(p.id) }
      }
      try {
        if (prof) upsertProfile({ ...prof, accountEmail: email })
      } catch (err) {
        if (!(err instanceof ProfilesUnreadableError)) throw err
        logWarn(`[account-profiles] refreshIdentity for ${p.id}: ${err.message}`)
        saved = false
      }
      // Ensure the identity copy exists now (not just after the next restart),
      // so a later capture/restore has an identity to put back. It holds the
      // identity file alone, without token fields, and the backup's own email
      // check keeps another account's out.
      backupProfileHomeToCanonical(p.id)
    }
    return { ok: true, email: saved ? email : null, configDir: getProfileConfigDir(p.id) }
  })
  // rc.14 review F7: the re-auth poll needs to know whether the CREDENTIALS
  // changed, not whether an email exists -- an expired account still has its
  // email on disk, so refreshIdentity alone "completed" a login that never
  // happened. This returns a generation stamp (stat), a signed-in flag and when
  // the sign-in lapses (`expiresAt`, a time in ms or null); token contents
  // never cross the bridge.
  handle(IPC.ACCOUNT_PROFILES_CREDENTIAL_STAMP, (_e, p: { id: string }) => {
    if (!p || !isValidProfileId(p.id)) return { ok: false, stamp: null, signedIn: false }
    // identityBehind (the sign-in guard): the identity is older than the
    // credentials, so the poll waits a little for /login's second write.
    return { ok: true, ...readProfileCredentialStamp(p.id), identityBehind: identityBehindCredentials(p.id) }
  })
  handle(IPC.ACCOUNT_PROFILES_CREATE, (_e, p: { name?: string }) => createProfile(p?.name))
  handle(IPC.ACCOUNT_PROFILES_CAPTURE_DETECTED, (_e, p: { sessionId: string; name?: string }) => {
    if (!p || !p.sessionId) return null
    // Bug 2: the /login wrote the new account into the session's SHARED profile home.
    // Resolve that profile, capture the new account out of it into a fresh profile,
    // then put the source profile's IDENTITY back so its saved profile recovers.
    // Identity only: the app keeps no copy of a sign-in, so none goes back, and
    // the source account shows Sign in (owner decision, plan Q1).
    const profileId = getWatchedProfileId(p.sessionId)
    if (!profileId) return null
    // ADR-009 adversarial review (Lens B, R4): capture only when a new account
    // was ACTUALLY detected in this profile's home. getWatchedProfileId alone
    // means "some session watches this profile" -- so a renderer naming any
    // watched session id would otherwise capture that session's live account
    // and (since R4) wipe the source's credentials, a renderer-triggerable
    // forced sign-out. detectedNewAccountEmail is set only by the identity
    // watcher's own /login detection, which the renderer cannot forge.
    if (!detectedNewAccountEmail(profileId)) {
      logWarn(`[account-profiles] capture refused for session ${p.sessionId}: no new account is detected in profile ${profileId}`)
      return null
    }
    const np = captureDetectedAccount(profileId, p.name)
    if (np) { try { restoreProfileIdentityFromCanonical(profileId) } catch { /* best-effort */ } }
    return np
  })
  handle(IPC.ACCOUNT_GLOBAL_EMAIL_GET, () => getDefaultAccountEmail())
}
