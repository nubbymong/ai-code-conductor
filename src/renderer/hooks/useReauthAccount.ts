import { useCallback } from 'react'
import { generateId } from '../utils/id'
import { useSessionStore } from '../stores/sessionStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSettingsStore } from '../stores/settingsStore'
import { resolveAccountName } from '../../shared/account-chip-color'
import type { AccountProfile } from '../../shared/account-types'
import type { UsageSignInProblem } from '../../shared/usage-types'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_MS } from '../lib/tab-toast-words'
import { OTHER_ACCOUNT_WORD } from '../components/accounts/words'

// Re-auth of an EXISTING account (its stored token expired). Same mechanism as
// useAddAccount — open a shell-only login session pinned to the profile and
// poll until /login rewrites the account's credentials — but targets the
// existing profileId instead of creating a new one. A full fresh login writes a
// complete credential set into that account's isolated home, so it sidesteps
// the rotating-refresh-token hazard of a silent refresh entirely. Starting
// claude in the tab also renews a sign-in that is still valid, which rewrites
// the credentials too and so completes the poll.
const POLL_MS = 4000
const MAX_ATTEMPTS = 300 // ~20 min backstop; the session-gone check is the real bound
/** How many polls a settled sign-in waits for its identity write (main's
 *  identityBehind) before it is judged as it reads (the sign-in guard). */
const IDENTITY_WAIT_POLLS = 3

/** `other`: the sign-in ended as another account than the profile's. */
type ReauthDone = (other?: boolean) => void

function pollForReauth(profileId: string, sessionId: string, onDone: ReauthDone, onNothing?: () => void): void {
  let attempts = 0
  // rc.14 review F7: an EXPIRED account still has its email
  // on disk, so "refreshIdentity returned an email" is true on the very first
  // tick and used to complete a re-auth that had not happened -- the login
  // guidance vanished after 4 s and a later real login was never observed.
  // Completion now also needs the CREDENTIALS to have changed since the shell
  // opened, and to read as signed in. The stamp is stat-only (no token crosses
  // the bridge). An older preload without the stamp API keeps the old rule.
  const stampApi = window.electronAPI.accountProfiles.credentialStamp
  let baseline: string | null | undefined // undefined until the first read returns
  let baselineRead = false // that read told what was on disk
  if (stampApi) {
    stampApi(profileId).then((r) => { baseline = r ? r.stamp : null; baselineRead = r?.ok === true }).catch(() => { baseline = null })
  }
  // The sign-in guard (owner, 12 Dec 2026): Claude Code's /login writes the
  // credentials and the account's identity as two writes, a moment apart. A
  // changed stamp is judged only once it has held for a whole poll (`seen`
  // is the stamp the poll before read), so the identity read beside it is
  // the finished sign-in's, never the old account's beside new credentials.
  // A settled stamp whose identity is still older than its credentials
  // (main's identityBehind) waits for the identity write, at most
  // IDENTITY_WAIT_POLLS polls, then is judged as it reads. One tick runs at
  // a time (`busy`), so "a poll later" is never two reads at once.
  let seen: string | null | undefined
  let behindPolls = 0
  let busy = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try { await tick() } finally { busy = false }
  }, POLL_MS)
  async function tick(): Promise<void> {
    attempts++
    const exists = useSessionStore.getState().sessions.some((s) => s.id === sessionId)
    if (!exists) { clearInterval(timer); await lastLook(); return } // session closed -> one last look, then stop
    try {
      // The stamp is read BEFORE the identity (the sign-in guard): /login
      // writes the credentials, then the identity, so an identity read after
      // a stamp that says it is not behind is the finished sign-in's. Read
      // the other way round, the identity write could land between the two
      // reads and an old email pass for a new one.
      const now = stampApi ? await stampApi(profileId) : null
      const res = await window.electronAPI.accountProfiles.refreshIdentity(profileId)
      // Unchanged credentials (or a baseline not yet read) = still pending. Falls
      // through to the attempt backstop below rather than returning, so an
      // abandoned login tab stops polling after ~20 min like any other.
      let pending = false
      let stamp: string | null = null
      if (res && res.email && stampApi) {
        stamp = now ? now.stamp : null
        const settled = !!now && now.stamp !== null && now.stamp === seen
        seen = now ? now.stamp : null
        pending = !now || !now.signedIn || baseline === undefined || now.stamp === baseline || !settled
        if (!pending && now?.identityBehind === true && behindPolls < IDENTITY_WAIT_POLLS) { behindPolls++; pending = true }
        if (!settled) behindPolls = 0
      }
      // The sign-in ended as another account than this one. Main kept the
      // account's label, so its card reads Other account with Sign in once it
      // is read again, which is done now (onDone), not at the next background
      // read; the tab says so in one word. The tab stays a sign-in tab and
      // the watch goes on from this sign-in (its stamp is the new baseline):
      // a /login as the right account completes it as usual.
      if (res && res.email && !pending && res.otherAccount === true) {
        usePasteHintStore.getState().notify(sessionId, { text: OTHER_ACCOUNT_WORD, tone: 'needs', ms: TOAST_MS.paste })
        try { onDone(true) } catch { /* callback must not break the poll */ }
        // An older preload with no stamp cannot tell the next sign-in from
        // this one: the watch ends here, as it would have.
        if (!stampApi) { clearInterval(timer); return }
        baseline = stamp
      } else if (res && res.email && !pending) {
        clearInterval(timer)
        await useAccountProfilesStore.getState().hydrate()
        useSessionStore.getState().updateSession(sessionId, { needsLogin: false, label: res.email })
        try { onDone() } catch { /* callback must not break the poll teardown */ }
        return
      }
    } catch { /* transient; keep polling */ }
    if (attempts >= MAX_ATTEMPTS) clearInterval(timer)
  }
  // The sign-in guard: a tab closed before the poll judged a new sign-in (its
  // stamp had moved but not held for a whole poll, or the identity write was
  // still awaited) gets one last look, so a sign-in as another account still
  // reads Other account on its card at once, not at the next usage read. Only
  // when the credentials moved since the tab opened (or since the last Other
  // account), the account reads as signed in, and the identity is not older
  // than the credentials: a tab closed with no sign-in asks nothing more, and
  // a half-written sign-in is left to the next read, as before.
  async function lastLook(): Promise<void> {
    if (!stampApi || baseline === undefined) return
    try {
      const now = await stampApi(profileId)
      // Nothing was written since the tab opened (or since the last Other account): no sign-in was made.
      if (baselineRead && now?.ok === true && now.stamp === baseline) { onNothing?.(); return }
      if (!now || !now.signedIn || now.stamp === null || now.stamp === baseline || now.identityBehind === true) return
      const res = await window.electronAPI.accountProfiles.refreshIdentity(profileId)
      if (!res || !res.email) return
      if (res.otherAccount !== true) await useAccountProfilesStore.getState().hydrate()
      try { onDone(res.otherAccount === true) } catch { /* callback must not break the teardown */ }
    } catch { /* the next usage read shows it */ }
  }
}

/**
 * Tab label for a re-auth login shell. Exported for testing.
 *
 * `AccountProfile.name` is documented as defaulting to "Personal · <localpart>",
 * but in practice it can be an empty string — every profile on a real machine had
 * `name: ''`. The label used to be `profile.name` verbatim, so those accounts
 * opened a login tab with NO NAME AT ALL, which is unusable when you are signing
 * two accounts back in and have to tell the tabs apart. The email is the reliable
 * identifier, so it is the fallback rather than an afterthought.
 *
 * Prefixed because a bare account name is indistinguishable from an ordinary
 * session for that same account, and this tab is only good for one thing.
 */
export function reauthTabLabel(
  hint: string | undefined,
  profile: Pick<AccountProfile, 'name' | 'accountEmail'> | undefined,
  aliases: Record<string, string> | undefined
): string {
  const email = profile?.accountEmail?.trim() ?? ''
  const display =
    hint?.trim() ||
    profile?.name?.trim() ||
    (email ? resolveAccountName(email, profile?.name, aliases) : '') ||
    'account'
  return `Sign in: ${display}`
}

/** Open a login shell for an EXISTING account so the user can re-authenticate
 *  it, then run `onDone` (e.g. re-fetch usage) once the login lands. Returns the
 *  new login session id; the caller should switch to the sessions view.
 *  `problem`: why the Account usage card asked (a duplicate or wrong-account
 *  profile), for the tab's banner (signInBanner.ts). `onNothing`: the tab
 *  closed with nothing signed in there. */
export function useReauthAccount(): (profile: Pick<AccountProfile, 'id' | 'name'>, onDone?: ReauthDone, problem?: UsageSignInProblem, onNothing?: () => void) => string {
  const addSession = useSessionStore((s) => s.addSession)
  return useCallback((profile, onDone, problem, onNothing) => {
    const sessionId = generateId()
    // Resolved here rather than trusted from the caller: the label has to be
    // right no matter which entry point opened the login (the Insights banner,
    // the account-usage panel, or anything added later).
    const stored = useAccountProfilesStore.getState().profiles.find((p) => p.id === profile.id)
    const aliases = useSettingsStore.getState().settings.accountAliases
    addSession({
      id: sessionId,
      label: reauthTabLabel(profile.name, stored, aliases),
      workingDirectory: '',
      model: '',
      color: '#89B4FA',
      status: 'idle',
      createdAt: Date.now(),
      sessionType: 'local',
      shellOnly: true,
      provider: 'claude',
      profileId: profile.id,
      needsLogin: true,
      // The banner speaks of this account, not a new one (signInBanner.ts).
      signInAgain: true,
      ...(problem ? { signInProblem: problem } : {}),
    })
    pollForReauth(profile.id, sessionId, onDone ?? (() => {}), onNothing)
    return sessionId
  }, [addSession])
}
