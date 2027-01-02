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
import { closeSessionBatch } from '../utils/closeSessionBatch'
import { usePaneOcclusionStore } from '../stores/paneOcclusionStore'
import { openPage } from '../lib/openPage'
import type { ViewType } from '../types/views'

// Re-auth of an EXISTING account (its stored token expired). Same mechanism as
// useAddAccount — open a shell-only login session pinned to the profile and
// poll until /login rewrites the account's credentials — but targets the
// existing profileId instead of creating a new one. A full fresh login writes a
// complete credential set into that account's isolated home, so it sidesteps
// the rotating-refresh-token hazard of a silent refresh entirely. Starting
// claude in the tab also renews a sign-in that is still valid, which rewrites
// the credentials too and so completes the poll.
//
// #928: the tab closes, with its card, once the account is signed in, as a
// sign-in tab of another machine does (hostSignIn.ts signInTabEnd). While the
// identity on disk is older than the sign-in, it stays a sign-in tab until the
// identity is newer or RENEWAL_WAIT_MS has passed. It stays after a sign-in as
// another account, and with nothing signed in. Closing it while it is in front
// takes the user back to the page the sign-in was started from.
const POLL_MS = 4000
/** After this many looks (about 20 minutes) the watch looks every
 *  SLOW_POLL_MS. It lives as long as the tab does. */
const FAST_LOOKS = 300
const SLOW_POLL_MS = 30_000
/** How many polls a settled sign-in waits for its identity write (main's
 *  identityBehind) before it is judged as it reads (the sign-in guard). */
const IDENTITY_WAIT_POLLS = 3
/** How long after a sign-in was judged on an identity older than its
 *  credentials the identity write is still waited for. A token renewal writes
 *  the credentials alone, so there the identity stays older. /login writes the
 *  identity a moment after the credentials (the time between the two writes was
 *  not measured), and two minutes is far longer than a moment: an identity
 *  unmoved for that long is taken to be that of the same account. */
const RENEWAL_WAIT_MS = 2 * 60_000

/** `other`: the sign-in ended as another account than the profile's. */
type ReauthDone = (other?: boolean) => void

/** The sign-in an account's home holds, as one look read it (credentialStamp):
 *  the file's stamp, and when the sign-in lapses (ms; null when not told). */
interface Held { stamp: string | null; expiresAt: number | null }
const heldIn = (r: { stamp: string | null; expiresAt?: number | null } | null): Held => ({ stamp: r?.stamp ?? null, expiresAt: r?.expiresAt ?? null })

/** Is `now` a sign-in made since `before` was read? A time that has passed is
 *  never a finished sign-in. Where both looks tell when the sign-in lapses, a
 *  new one lapses at another time (a file rewritten around the one it held does
 *  not); where either does not, the file's stamp tells. */
function isNewSignIn(now: Held, before: Held): boolean {
  if (now.expiresAt !== null && now.expiresAt <= Date.now()) return false
  if (now.expiresAt !== null && before.expiresAt !== null) return now.expiresAt !== before.expiresAt
  return now.stamp !== before.stamp
}

/** No sign-in was written between the two looks. */
function sameSignIn(now: Held, before: Held): boolean {
  return now.stamp === before.stamp || (now.expiresAt !== null && now.expiresAt === before.expiresAt)
}

/** What a sign-in that reads as `res` comes to. `done`: the tab's work is
 *  finished. `other`: the caller hears another account than the profile's.
 *  A duplicate profile is finished by any address but the shared one; its
 *  label (`label`, as the tab opened) may itself be the shared address, so
 *  main's otherAccount alone tells neither. */
function judge(res: { email: string | null; otherAccount?: true }, problem: UsageSignInProblem | undefined, label: string): { done: boolean; other: boolean } {
  const other = res.otherAccount === true
  if (problem?.kind !== 'duplicate') return { done: !other, other }
  const shared = problem.account.toLowerCase()
  if ((res.email ?? '').toLowerCase() === shared) return { done: false, other: true }
  return { done: true, other: other && label.toLowerCase() !== shared }
}

/** Closes the tab the app is done with. One still in front gives way to the
 *  page the sign-in was started from before it goes, so no tab beside it comes
 *  to the front or takes the keyboard. */
function closeSignInTab(sessionId: string, from: ViewType): void {
  const inFront = useSessionStore.getState().activeSessionId === sessionId && usePaneOcclusionStore.getState().activeView === 'sessions'
  if (inFront && from !== 'sessions') openPage(from)
  closeSessionBatch([sessionId])
}

interface Watch {
  profileId: string
  sessionId: string
  /** The profile's account as the tab opened ('' when it has none). */
  accountLabel: string
  /** What was on screen as the sign-in was started. */
  from: ViewType
  onDone: ReauthDone
  problem?: UsageSignInProblem
  onNothing?: () => void
}

function pollForReauth({ profileId, sessionId, accountLabel, from, onDone, problem, onNothing }: Watch): void {
  // rc.14 review F7: an EXPIRED account still has its email
  // on disk, so "refreshIdentity returned an email" is true on the very first
  // tick and used to complete a re-auth that had not happened -- the login
  // guidance vanished after 4 s and a later real login was never observed.
  // Completion now also needs a NEW sign-in since the shell opened
  // (isNewSignIn), and one that reads as signed in. No token crosses the
  // bridge. An older preload without the stamp API keeps the old rule.
  const stampApi = window.electronAPI.accountProfiles.credentialStamp
  let baseline: Held | undefined // the sign-in judged last; undefined until the first read returns
  let baselineRead = false // that first read told what was on disk
  if (stampApi) {
    stampApi(profileId).then((r) => { baseline = heldIn(r); baselineRead = r?.ok === true }).catch(() => { baseline = heldIn(null) })
  }
  // The sign-in guard (owner, 12 Dec 2026): Claude Code's /login writes the
  // credentials and the account's identity as two writes, a moment apart. A
  // changed stamp is judged only once it has held for a whole poll (`seen`
  // is the stamp the poll before read), so the identity read beside it is
  // the finished sign-in's, never the old account's beside new credentials.
  // A settled stamp whose identity is still older than its credentials
  // (main's identityBehind) waits for the identity write, at most
  // IDENTITY_WAIT_POLLS polls, then is judged as it reads and the caller is
  // told. The tab stays as it opened and is judged again once the identity is
  // newer (`identityOwed`), or at `renewalDue` while it still is not.
  // The identity is asked only when there is something to judge (main saves
  // what it reads as it answers).
  // One tick runs at a time (`busy`), so "a poll later" is never two reads at
  // once.
  let seen: string | null | undefined
  let behindPolls = 0
  let identityOwed = false
  let renewalDue: number | undefined // when an owed identity is waited for no longer
  let told: 'done' | 'other' | undefined // what was said of the sign-in judged last
  let looks = 0
  let busy = false
  const look = async (): Promise<void> => {
    if (busy) return
    busy = true
    try { await tick() } finally { busy = false }
  }
  let timer = setInterval(look, POLL_MS)
  function say(other: boolean): void {
    try { if (other) onDone(true); else onDone() } catch { /* callback must not break the poll */ }
  }
  async function tick(): Promise<void> {
    if (++looks === FAST_LOOKS) { clearInterval(timer); timer = setInterval(look, SLOW_POLL_MS) }
    const exists = useSessionStore.getState().sessions.some((s) => s.id === sessionId)
    if (!exists) { clearInterval(timer); await lastLook(); return } // session closed -> one last look, then stop
    try {
      // The stamp is read BEFORE the identity (the sign-in guard): /login
      // writes the credentials, then the identity, so an identity read after
      // a stamp that says it is not behind is the finished sign-in's. Read
      // the other way round, the identity write could land between the two
      // reads and an old email pass for a new one.
      const now = stampApi ? await stampApi(profileId) : null
      const behind = now?.identityBehind === true
      let fresh = true
      let overdue = false // an owed identity has been waited for long enough
      if (stampApi) {
        const settled = !!now && now.stamp !== null && now.stamp === seen
        seen = now ? now.stamp : null
        if (!settled) behindPolls = 0
        // Not yet: no settled, signed-in file, or the first read still out.
        if (!now || !now.signedIn || baseline === undefined || !settled) return
        fresh = isNewSignIn(heldIn(now), baseline)
        overdue = !fresh && behind && renewalDue !== undefined && Date.now() >= renewalDue
        // Nothing to judge: no new sign-in, and no owed identity that is newer
        // now or overdue.
        if (!fresh && !overdue && !(identityOwed && !behind)) return
        if (fresh && behind && behindPolls < IDENTITY_WAIT_POLLS) { behindPolls++; return }
      }
      const res = await window.electronAPI.accountProfiles.refreshIdentity(profileId)
      if (!res || !res.email) return
      if (stampApi) {
        baseline = heldIn(now)
        identityOwed = behind
        // A new sign-in starts the wait; the judging at its end uses it up.
        renewalDue = behind && fresh ? Date.now() + RENEWAL_WAIT_MS : undefined
      }
      if (fresh) told = undefined
      const { done, other } = judge(res, problem, accountLabel)
      // Still a sign-in tab. Main kept the account's label, so its card reads
      // Other account with Sign in once it is read again, which is done now
      // (onDone), not at the next background read; the tab says so in one
      // word. A /login as the right account completes it as usual.
      if (!done) {
        if (told !== 'other') {
          if (res.otherAccount === true) usePasteHintStore.getState().notify(sessionId, { text: OTHER_ACCOUNT_WORD, tone: 'needs', ms: TOAST_MS.paste })
          // One word to the caller for one sign-in: none where it was already
          // told of as finished.
          if (told === undefined) say(true)
          told = 'other'
        }
        // An older preload with no stamp cannot tell the next sign-in from
        // this one: the watch ends here.
        if (!stampApi) clearInterval(timer)
        return
      }
      if (told !== 'done') {
        told = 'done'
        await useAccountProfilesStore.getState().hydrate()
        // An older preload with no stamp: the tab stays, no longer a sign-in tab.
        if (!stampApi) useSessionStore.getState().updateSession(sessionId, { needsLogin: false, label: res.email })
        // Before the tab goes: what waits for this sign-in reads whether the
        // tab is still in front (hostAccountsStore signInEnded).
        say(other)
      }
      // The identity read is older than the credentials, so it may not be this
      // sign-in's: the tab stays, as it opened, until the identity is newer or
      // the wait for it is over.
      if (behind && !overdue) return
      clearInterval(timer)
      // A tab whose sign-in no stamp told of (an older preload) stays.
      if (stampApi) closeSignInTab(sessionId, from)
    } catch { /* transient; keep polling */ }
  }
  // The sign-in guard: a tab closed before the poll judged a new sign-in (its
  // stamp had moved but not held for a whole poll, or the identity write was
  // still awaited) gets one last look, so a sign-in as another account still
  // reads Other account on its card at once, not at the next usage read. Only
  // for a new sign-in (or one whose identity was owed), one that reads as
  // signed in, and an identity not older than the credentials: a tab closed
  // with no sign-in asks nothing more, and a half-written sign-in is left to
  // the next read.
  async function lastLook(): Promise<void> {
    if (!stampApi || baseline === undefined) return
    try {
      const now = await stampApi(profileId)
      const fresh = isNewSignIn(heldIn(now), baseline)
      if (!fresh) {
        if (told === 'done') return // said already, and nothing newer
        if (!identityOwed) {
          // Nothing was signed in since the tab opened (or since the last Other account).
          if (baselineRead && now?.ok === true && sameSignIn(heldIn(now), baseline)) onNothing?.()
          return
        }
      }
      if (!now || !now.signedIn || now.stamp === null || now.identityBehind === true) return
      const res = await window.electronAPI.accountProfiles.refreshIdentity(profileId)
      if (!res || !res.email) return
      const { done, other } = judge(res, problem, accountLabel)
      if (!done && !fresh) { onNothing?.(); return } // said already to be another account
      if (!other) await useAccountProfilesStore.getState().hydrate()
      try { onDone(other) } catch { /* callback must not break the teardown */ }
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
 *  it, then run `onDone` (e.g. re-fetch usage) and close the tab once the login
 *  lands. Returns the new login session id; the caller should switch to the sessions view.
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
    const tabLabel = reauthTabLabel(profile.name, stored, aliases)
    // The page the sign-in is started from, read before the caller shows the sessions.
    const from = usePaneOcclusionStore.getState().activeView
    addSession({
      id: sessionId,
      label: tabLabel,
      workingDirectory: '',
      model: '',
      color: '#89B4FA',
      status: 'idle',
      createdAt: Date.now(),
      sessionType: 'local',
      shellOnly: true,
      // Never saved: a restart of the app does not bring the sign-in tab back.
      transient: true,
      provider: 'claude',
      profileId: profile.id,
      needsLogin: true,
      // The banner speaks of this account, not a new one (signInBanner.ts).
      signInAgain: true,
      ...(problem ? { signInProblem: problem } : {}),
    })
    pollForReauth({ profileId: profile.id, sessionId, accountLabel: stored?.accountEmail?.trim() ?? '', from, onDone: onDone ?? (() => {}), problem, onNothing })
    return sessionId
  }, [addSession])
}
