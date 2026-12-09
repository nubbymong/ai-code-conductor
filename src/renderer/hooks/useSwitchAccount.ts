import { useCallback } from 'react'
import { create } from 'zustand'
import { Session, useSessionStore } from '../stores/sessionStore'
import { persistLastUsedAccount, persistSessionProviderAccount } from '../session-persistence'
import { useRestartSession, type RestartOptions } from './useRestartSession'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { isAccountActive } from '../../shared/account-types'
import { stripSpoofableText } from '../../shared/safe-text'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useLaunchAckStore } from '../stores/launchAckStore'
import { sessionProviderAccount } from '../utils/accountChip'
import { noteSwitchOrigin, switchOrigin, forgetSwitchOrigin } from '../utils/switchOrigin'
import { useThroughHelper } from './useThroughHelper'
import { isHelperTab } from '../utils/sessionLaunch'
import { helperSwitchAsks, switchHelperTabAccount } from '../utils/helperSwitch'

/**
 * Guard for the mid-session account switch. A switch is only meaningful when
 * the chosen profile differs from the session's current one. `undefined` on
 * either side means "the default account" (no CLAUDE_CONFIG_DIR profile), so
 * undefined<->undefined is a no-op, and a real id replacing undefined (or
 * vice-versa) is a genuine switch.
 */
export function shouldSwitch(
  current: string | undefined,
  next: string | undefined,
): boolean {
  return (current ?? undefined) !== (next ?? undefined)
}

/** Sessions whose new account (P3.6) is still being saved: a second pick
 *  meanwhile is ignored. The guard ends as the restart begins; a pick after
 *  that is a switch of its own. */
const switching = new Set<string>()

/** A tab's restart, as useRestartSession gives it. */
type Restart = (overrides?: Partial<Session>, options?: RestartOptions) => boolean

/** planning #533: a Claude Code session (not a terminal): the one kind whose
 *  switch asks first, and whose screen may show Claude Code's "This session
 *  belongs to another account" prompt. */
export function isClaudeCodeTab(session: Pick<Session, 'provider' | 'shellOnly'> | null | undefined): boolean {
  return !!session && !session.shellOnly && (session.provider ?? 'claude') === 'claude'
}

/** An account as the switch's dialog and notes name it (a profile id;
 *  undefined: the default account). */
export function claudeAccountName(profileId: string | undefined): string {
  if (!profileId) return 'the default account'
  const p = useAccountProfilesStore.getState().profiles.find((x) => x.id === profileId)
  // The user's own text: no direction or control characters reach the words.
  const name = stripSpoofableText(p?.name ?? '', 120).trim() || stripSpoofableText(p?.accountEmail ?? '', 120).trim()
  return name || 'the other account'
}

/**
 * planning #533 (L5.1): the question a Switch Account asks before anything
 * is killed, for a Claude Code tab that is on a conversation: carry the
 * conversation to the other account, or start a new one there. `proceed`
 * runs the switch the way the hook that asked would have (its own restart),
 * carrying the conversation or not; Cancel (`clear`) changes nothing. One
 * question at a time; none is remembered (plan D23).
 */
export interface SwitchChoiceRequest {
  sessionId: string
  /** The account the tab is on, and the one it would switch to, by name. */
  fromName: string
  toName: string
  /** The account it would switch to, by its profile id (undefined: the
   *  default account): the question's dot is looked up by it, since two
   *  accounts can share a name. */
  toId?: string
  proceed: (carry: boolean) => void
}

interface SwitchChoiceState {
  request: SwitchChoiceRequest | null
  ask: (request: SwitchChoiceRequest) => void
  clear: () => void
}

export const useSwitchChoiceStore = create<SwitchChoiceState>((set) => ({
  request: null,
  ask: (request) => set({ request }),
  clear: () => set({ request: null }),
}))

/** planning #533: the dialog's answer. Cancel changes nothing; the other two
 *  run the switch, once, while its tab is still open. */
export function answerSwitchChoice(choice: 'carry' | 'new' | 'cancel'): void {
  const request = useSwitchChoiceStore.getState().request
  useSwitchChoiceStore.getState().clear()
  if (!request || choice === 'cancel') return
  if (!useSessionStore.getState().getSession(request.sessionId)) return
  request.proceed(choice === 'carry')
}

/** planning #533 (L5.4): the account each tab was last switched from by a
 *  carried switch (undefined: the default account), and the one it went to,
 *  so the end note can offer to switch back. */
const switchedFrom = new Map<string, { from: string | undefined; to: string | undefined }>()

/** The account to switch back to for the end note, while the tab is still on
 *  the account it was switched to and the switch back could go; null when
 *  the app did not switch it, it has moved since, or that account cannot be
 *  switched to now: removed or marked inactive since (the switch's own
 *  backstop), or, for a tab through the session helper, the machine's own
 *  sign-in, which its switch never goes to (utils/helperSwitch.ts). */
export function claudeSwitchBackTarget(session: Pick<Session, 'id' | 'profileId' | 'sshConfig'> | null | undefined): { from: string | undefined } | null {
  if (!session) return null
  const s = switchedFrom.get(session.id)
  if (!s || (s.to ?? undefined) !== (session.profileId ?? undefined)) return null
  if (!shouldSwitch(session.profileId, s.from)) return null
  if (s.from === undefined) {
    if (session.sshConfig) return null
  } else {
    const p = useAccountProfilesStore.getState().profiles.find((x) => x.id === s.from)
    if (!p || !isAccountActive(p)) return null
  }
  return { from: s.from }
}

/** planning #533 (L5.4): Switch Account of helper tab `session` to `to`
 *  (utils/helperSwitch.ts switchHelperTabAccount), noting where the tab came
 *  from when the switch carries the conversation of a Claude Code tab, so the
 *  end note can offer Switch back. Every route that switches such a tab with
 *  its conversation goes through here: the direct switch, and the
 *  not-signed-in notice's two ways on (the switch after a sign-in there, and
 *  "Use this account"), so the offer does not depend on the route. Noted only
 *  once the switch is under way (`switching`: not the notice, not nothing). */
export function switchHelperTabNoted(
  session: Session,
  to: string | undefined,
  restart: Parameters<typeof switchHelperTabAccount>[2],
  opts: Parameters<typeof switchHelperTabAccount>[3] = {},
): ReturnType<typeof switchHelperTabAccount> {
  const from = session.profileId
  const went = switchHelperTabAccount(session, to, restart, opts)
  if (went === 'switching' && opts.carry !== false && opts.newConversation !== true && isClaudeCodeTab(session)) switchedFrom.set(session.id, { from, to })
  return went
}

/** A closed tab's record goes with it (SwitchAccountTabHost, as it unmounts). */
export function forgetClaudeSwitchBack(sessionId: string): void {
  switchedFrom.delete(sessionId)
}

/** planning #533 (L5.4): "Switch back": the tab starts again on the account
 *  it was switched from, carrying its conversation (which never left it),
 *  through the checks a switch makes (claudeSwitchBackTarget). False when
 *  there is nothing to switch back to, or the switch back did not go (the
 *  record stays, so it can be pressed again). */
export function switchClaudeTabBack(session: Session, restart: Restart): boolean {
  const back = claudeSwitchBackTarget(session)
  if (!back) return false
  let went: boolean
  if (session.sshConfig) {
    went = back.from !== undefined && switchHelperTabAccount(session, back.from, restart) !== 'none'
  } else {
    void persistLastUsedAccount(session.id, back.from)
    went = restart({ profileId: back.from })
  }
  if (went) switchedFrom.delete(session.id)
  return went
}

/** planning #533 (L5.4): "Start a new conversation" on the account the tab is
 *  on now: no resume (useRestartSession's freshConversation). An SSH tab's
 *  next start would reconnect to the conversation it ran (the latch a run
 *  that reached its CLI sets), so the latch is let go as well, as the helper
 *  switch's new conversation does: the usual SSH path then starts its CLI
 *  with no --continue, and a helper tab's launch resumes none. */
export function startClaudeTabAfresh(session: Session, restart: Restart): boolean {
  const went = restart(session.sshConfig ? { sshReachedClaudeRunning: false } : undefined, { freshConversation: true })
  if (went) switchedFrom.delete(session.id)
  return went
}

/** Sessions whose "is it on a conversation?" read is out: a second pick meanwhile is ignored. */
const reading = new Set<string>()

/** planning #533 (L5.1): whether a local Claude Code tab is on a
 *  conversation: main's read of the conversation it would resume (the
 *  exact bind, else its durable record). Undefined when the app has no such
 *  read (the switch then goes on as before). */
function readsConversation(sessionId: string): Promise<boolean> | undefined {
  const read = window.electronAPI?.logsdb?.getResumeTarget
  if (typeof read !== 'function') return undefined
  return Promise.resolve()
    .then(() => read(sessionId))
    .then((t) => !!t && typeof t.uuid === 'string' && t.uuid !== '', () => false)
}

/**
 * Mid-session account switch (locked design: switch = respawn + resume).
 *
 * `CLAUDE_CONFIG_DIR` is read once at process start, so changing account on a
 * live session means: pin the new `profileId` on the session, then RESTART it
 * via the SAME path the Restart control uses. The respawn (TerminalView ->
 * pty.spawn) reads `session.profileId` and exports the matching config dir, and
 * the normal restart resume-picker flow brings the transcript back -- now under
 * the new account. No bespoke PTY teardown or resume logic here.
 *
 * Order matters: updateSession(profileId) MUST precede restart() so the
 * respawn sees the new id. We also pass `{ profileId }` through restart() as an
 * explicit override so the remove/re-add can never race the store update back
 * to the old value.
 *
 * P3.6 (row 22): a session of a provider whose sessions run under a registry
 * account (Codex) switches the same way, by parity: pin the new account
 * (`providerAccountId`) and save it, then Restart on it. Main's respawn of
 * the session carries the conversation it is on into the new account once
 * the old process has ended (kill, carry, spawn: pty:spawn, from main's own
 * record of this session, both accounts held for the copy) and resumes it
 * there by id (P3.5). When it did not come along whole, the section 5
 * fallback: the terminal says why and what the session did instead
 * (TerminalView, utils/launchNote).
 */
export function useSwitchAccount(
  session: Session | null | undefined,
): (sessionId: string, newProfileId: string | undefined) => void {
  const { restart } = useRestartSession(session, false)
  // 2.1.3-beta.20 section 5: whether main says this SSH tab runs through the
  // session helper now (a tab the helper keeps says so by its saved mark too).
  const throughHelper = useThroughHelper(session?.id ?? '', session?.sessionType === 'ssh' && !!session?.sshConfig)

  return useCallback(
    (sessionId, newProfileId) => {
      if (!session || session.id !== sessionId) return
      // Shell-only panes are refused: the add-account /login shell is pinned
      // to its new profile, and a switch would redirect the /login elsewhere.
      if (session.shellOnly) return
      // Defense-in-depth (BUG-13): today's SSH path runs under the remote
      // host's login, so it never switches a local account. A Claude tab
      // through the session helper does (2.1.3-beta.20 section 5): each
      // account signs in on that machine in a folder of its own.
      if (session.sshConfig && !isHelperTab(session, throughHelper)) return
      if (!isClaudeCodeTab(session)) {
        // 2.1.3-beta.25 plan phase 4: a Codex session on another machine switches
        // to a Codex account signed in on that machine (utils/helperSwitch.ts),
        // as a Claude Code tab there does.
        if (session.sshConfig) switchHelperTabAccount(session, newProfileId, restart)
        else switchProviderAccount(session, newProfileId, restart)
        return
      }
      // planning #533 (L5.1): Claude Code now stops a conversation resumed
      // on another account at its own prompt ("This session belongs to
      // another account", Exit selected). So before anything is killed, a
      // tab that is on a conversation asks: carry it (Claude Code then asks
      // to copy it, which shares its history with that account) or start a
      // new one there. Cancel changes nothing. The app never answers Claude
      // Code's prompt.
      const from = session.profileId
      const ask = (proceed: (carry: boolean) => void): void => {
        useSwitchChoiceStore.getState().ask({ sessionId, fromName: claudeAccountName(from), toName: claudeAccountName(newProfileId), toId: newProfileId, proceed })
      }
      if (session.sshConfig) {
        const run = (carry: boolean): void => {
          // The tab as it is now (the question may have been open a while).
          const live = useSessionStore.getState().getSession(sessionId) ?? session
          switchHelperTabNoted(live, newProfileId, restart, carry ? {} : { carry: false, newConversation: true })
        }
        // A tab through the helper that started: its next start carries on
        // with the conversation it is on there (or the newest in its
        // folder), so it asks, for a switch that would go ahead now or once
        // the account is signed in there (the notice keeps the answer).
        if (session.neverStarted !== true && helperSwitchAsks(session, newProfileId)) ask(run)
        else run(true)
        return
      }
      // 1. No-op when the chosen account is already the active one.
      if (!shouldSwitch(session.profileId, newProfileId)) return
      // 1b. Backstop: never switch TO an account that has been marked inactive.
      //     The switch surfaces already hide/disable it; this guards the hook so
      //     a stale menu or a programmatic call can't slip past. (undefined =>
      //     the default account, which has no profile row and is always allowed.)
      if (newProfileId) {
        const target = useAccountProfilesStore.getState().profiles.find((p) => p.id === newProfileId)
        if (target && !isAccountActive(target)) return
      }
      const run = (carry: boolean): void => {
        // 2. Pin the new profile (undefined => default account) AND flush it to disk
        //    eagerly so a crash can't lose the switch. updateSession runs
        //    synchronously inside, before restart() reads session.profileId.
        void persistLastUsedAccount(sessionId, newProfileId)
        // (#447's usage read of the picked account is gone with
        // nubbymong/aicc_planning#509: the respawned session reads that account
        // live on its own status line, and nothing the renderer asks reads usage.)
        // 3. Respawn via the existing Restart path, forcing the new profileId so
        //    the remount reads the new account; resume is inherited from Restart,
        //    or (planning #533) none at all for a new conversation.
        if (carry) {
          if (restart({ profileId: newProfileId })) switchedFrom.set(sessionId, { from, to: newProfileId })
        } else {
          restart({ profileId: newProfileId }, { freshConversation: true })
        }
      }
      // A restored tab not started yet is on the conversation it was saved on.
      const saved = !!session.resumeUuid && !!session.resumeCwd
      const onConversation = saved ? Promise.resolve(true) : readsConversation(sessionId)
      if (!onConversation) { run(true); return }
      if (reading.has(sessionId)) return
      reading.add(sessionId)
      void onConversation.then((on) => {
        reading.delete(sessionId)
        // The tab was closed, or switched by other means, while main was asked.
        const live = useSessionStore.getState().getSession(sessionId)
        if (!live || !shouldSwitch(live.profileId, newProfileId)) return
        if (on) ask(run)
        else run(true)
      })
    },
    [session, restart, throughHelper],
  )
}

/**
 * P3.6 (row 22): the switch for a session that runs under a registry account.
 * Refused before anything changes unless the target is another account of
 * the session's own provider that a launch could use now (active, not
 * blocked); the surfaces grey the rest, and main checks again. No usage read
 * is started for the pick: an account's allowance is read afresh only on the
 * Usage page's own asks (ADR-022), and the session reports its own.
 */
function switchProviderAccount(
  session: Session,
  nextId: string | undefined,
  restart: (overrides?: Partial<Session>) => boolean,
): void {
  const provider = session.provider ?? 'claude'
  const snapshot = useProviderAccountsStore.getState().snapshot
  if (!nextId || !snapshot || switching.has(session.id)) return
  const current = sessionProviderAccount({ provider, providerAccountId: session.providerAccountId }, snapshot)
  if (current && current.id === nextId) return
  const target = snapshot.accounts.find((a) => a.id === nextId && a.providerId === provider)
  if (!target || target.lifecycle !== 'active' || target.operationalState === 'blocked') return
  const sessionId = session.id
  switching.add(sessionId)
  void (async () => {
    try {
      // The pin as it is now, read live (a captured session may be stale):
      // what a refused restart puts back.
      const pinned = useSessionStore.getState().getSession(sessionId)?.providerAccountId
      // 1. Pin the new account and save it.
      await persistSessionProviderAccount(sessionId, target.id)
      // The account the tab is really on: an earlier switch's origin while
      // that switch's launch is still unanswered (ADR-009 lens B), else the
      // one it is on now. Taken before the restart, which forgets it.
      const earlier = switchOrigin(sessionId)
      const from = earlier ? earlier.from : session.providerAccountId
      // 2. Restart there. Main's respawn carries the conversation into it
      //    once the old process has ended, then resumes it by id (P3.5). A
      //    launch there that asks and is declined takes the tab back (VM
      //    finding V3; utils/switchOrigin).
      if (restart({ providerAccountId: target.id })) {
        noteSwitchOrigin(sessionId, from, target.id)
      } else {
        // Refused (the Multi Spawn rule): nothing moved, so the pin goes
        // back to what it was. An earlier switch's origin stays while that
        // switch's launch is still asking; any other is spent.
        if (!(earlier && useLaunchAckStore.getState().isPending(sessionId))) forgetSwitchOrigin(sessionId)
        await persistSessionProviderAccount(sessionId, pinned)
      }
    } finally {
      switching.delete(sessionId)
    }
  })()
}
