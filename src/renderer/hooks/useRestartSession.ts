import { useCallback } from 'react'
import { Session, useSessionStore } from '../stores/sessionStore'
import { killSessionPty, clearSpawned } from '../ptyTracker'
import { markSessionForResumePicker } from '../utils/resumePicker'
import { restartPicksConversation } from '../utils/launchAccount'
import { useAccountGateStore } from '../stores/accountGateStore'
import { spentCommand } from '../utils/commandTerminal'
import { restartLaunchRefusal } from './useLaunchConfig'
import { useConfigStore } from '../stores/configStore'
import { reportSpawnEnd } from '../utils/spawnEndNotice'
import { sshAuthGiveUpMemory } from '../stores/sshAuthGiveUp'
import { forgetSwitchOrigin } from '../utils/switchOrigin'
import { forgetFreshConversation, markFreshConversation } from '../utils/freshConversation'
import { partnerPtyIdOf, PARTNER_PLACES, type PartnerPlace } from '../../shared/multi-spawn-rule'

// Shared restart/recover logic for SessionHeader and the v2 bottom bar.
// Behaviour is identical to the inline functions that previously lived in
// SessionHeader -- extracted so both can share the EXACT same mechanism.

/** How a restart starts the session again. */
export interface RestartOptions {
  /** Open the resume picker so the user picks the conversation (canvas F7,
   *  "Restart and pick a conversation"). Absent, the provider's default
   *  applies (restartPicksConversation): some providers always offer it,
   *  others offer a plain "Restart" that carries on with the conversation
   *  the tab is on (main resumes it; P3.5). */
  pickConversation?: boolean
  /** planning #533 (L5.2; plan D32): start a new conversation. The resume
   *  picker is not marked, and the spawn that follows carries
   *  `freshConversation` (takeFreshConversation), for which main drops every
   *  resume target it would have used (src/main/fresh-conversation.ts). It
   *  can only remove a resume. Over pickConversation when both are given. */
  freshConversation?: boolean
}

/** planning #533 (L5.2): the one-shot mark a restart with
 *  `freshConversation` leaves; the terminal view's launch spends it
 *  (utils/freshConversation.ts). */
export { takeFreshConversation } from '../utils/freshConversation'

/** A tab whose launch started nothing is not its config's running copy, so
 *  restarting it launches the config, and it passes the Multi Spawn rule like
 *  any launch (restartLaunchRefusal). Refused: nothing is killed or remounted,
 *  the tab stays Not started, and the view showing it says why
 *  (utils/spawnEndNotice). True when refused. */
function refuseRestart(sessionId: string): boolean {
  const live = useSessionStore.getState().getSession(sessionId)
  const refusal = live ? restartLaunchRefusal(live, useConfigStore.getState().configs) : undefined
  if (refusal === undefined) return false
  reportSpawnEnd(sessionId, `\r\n\x1b[90mNot started: ${refusal}\x1b[0m`)
  return true
}

/**
 * The remount behind a Restart and a Recover: the session's record replaced
 * by a copy of itself with clean metadata and a new createdAt, which mounts
 * its views again. A plain function (2.1.3-beta.24, aicc_planning#473) so a
 * tab that starts again on its own takes the very same path
 * (utils/heldTerminalLost.ts).
 *
 * `ownViewOnly` (the recheck of aicc_planning#473: a session terminal that
 * starts again on its own while its partner terminal runs on, restartSessionNow
 * `keepPartner`): the same clean record, but changed in place, and only the
 * session terminal's own view is mounted again (sessionGeneration, its own key:
 * utils/tabViewKeys.ts). The tab keeps its createdAt, so the partner's view
 * keeps its output and nothing else in the tab is mounted again, and the tab
 * in front stays in front. A tab already closed is not added back.
 */
export function remountSession(session: Session, status: 'idle' | 'working', overrides?: Partial<Session>, options?: { ownViewOnly?: boolean }): void {
  const store = useSessionStore.getState()
  // Merge from the LIVE store record (not just the captured closure) so a
  // store mutation made immediately before restart -- e.g. switchAccount
  // setting profileId -- survives the remove/re-add. `overrides` lets the
  // caller force specific fields (profileId) even if the store read raced.
  const live = store.getSession(session.id)
  const merged = { ...session, ...live, ...overrides }
  if (options?.ownViewOnly) {
    if (!live) return
    // What taking the record out would forget, a Restart forgets here too
    // (sessionStore removeSession).
    sshAuthGiveUpMemory.clear(session.id)
    forgetSwitchOrigin(session.id)
    store.updateSession(session.id, { ...overrides, ...newRunFields(merged, status), sessionGeneration: (live.sessionGeneration ?? 0) + 1 })
    return
  }
  store.removeSession(session.id)
  store.addSession({ ...merged, id: session.id, ...newRunFields(merged, status), createdAt: Date.now() })
}

/** The fields a restarted session's record starts its new run with: the
 *  status, and the last run's own metadata cleared (remountSession). */
function newRunFields(merged: Session, status: 'idle' | 'working'): Partial<Session> {
  return {
    // A transient tab's command ran once and is not run again by a
    // Restart. TerminalView consumes it at spawn; this is the second
    // fence, for a captured record that still carries it.
    ...(merged.transient ? { terminalOptions: spentCommand(merged.terminalOptions) } : {}),
    status,
    // Clear stale metadata from previous run
    contextPercent: undefined,
    costUsd: undefined,
    needsAttention: false,
    modelName: undefined,
    // P3.8 round 4 (L1): the preset the last Codex run launched with was
    // that run's; the new run's spawn reports its own.
    launchedCodexPreset: undefined,
    // Graceful-fail: the previous run's live indicators must not linger on the
    // restarted card. Clearing effortLive re-hides the effort pill (and fastMode
    // the bolt) until the new run's first statusline tick confirms them.
    effortLive: undefined,
    fastMode: undefined,
    // The whole point of a remount is that a new PTY is about to exist.
    // Leaving the previous run's exit flag set would make every liveness
    // check (findAskSession's, the dock's dot) read the fresh session as
    // dead.
    ptyExited: undefined,
    // A tab whose last launch started nothing (neverStarted) stays Not
    // started through the remount, and so is not counted as running (the
    // sidebar, the Multi Spawn rule) until its new view starts it:
    // TerminalView clears it at its pre-spawn check, once the launch passes
    // the Multi Spawn rule and before the PTY starts (and it is set again if
    // main then starts nothing). A Restart pressed while the partner view
    // is shown remounts a main view that is hidden, and a hidden view starts
    // only when it is shown, so clearing it here would count a tab as running
    // that nothing had started. (`merged` carries it from the live record.)
    // #85: the wheel->tmux-scrollback translation is armed off this flag,
    // and a restart re-runs SSH connect, auth and remote setup before
    // anything decides whether tmux is in play this time. Left set, the
    // wheel would be writing tmux keys into a login shell or a password
    // prompt. Main re-pushes it when the new launch is actually wrapped.
    sshTmuxPersistent: undefined,
    // A restart re-runs the spawn effect. Ask Conductor's opening question
    // is one-shot: without this, restarting an Ask session would re-submit
    // whatever the user first typed. TerminalView also consumes it at spawn;
    // this is the second fence, because forceRemount merges the CAPTURED
    // session on top of nothing when the store read races.
    askPrompt: undefined,
    linesAdded: undefined,
    linesRemoved: undefined,
    inputTokens: undefined,
    // planning #525: the auto-compact level is the run's own, worked out
    // again from the new run's status line (an account switch comes through
    // here, and the new run may compact at another level).
    autoCompactLevel: undefined,
    autoCompactBounds: undefined,
    outputTokens: undefined,
    totalDurationMs: undefined,
    rateLimitCurrent: undefined,
    rateLimitCurrentResets: undefined,
    rateLimitWeekly: undefined,
    rateLimitWeeklyResets: undefined,
    rateLimitExtra: undefined,
    // Per-model usage buckets (statusline limits[], incl. the weekly Fable
    // bucket) are live indicators too -- omitting them left the previous
    // account's hit limit painted on the card after a mid-session switch
    // (which routes through this same remount) until a later tick overwrote
    // it. Clear them like the rateLimit* siblings.
    usageBuckets: undefined,
    usageUnavailable: undefined,
    // 2.1.3-beta.19 section 3: a helper tab's not-shown reasons are its
    // run's; the next start reads its account again.
    remoteAccountNotShown: undefined,
    remoteUsageNotShown: undefined,
    // 2.1.3-beta.35 (CXSB): the sandbox screen was the previous run's.
    sandboxState: undefined,
    // #266 MAJOR-4: the watchdog badge (waiting/gave-up) belongs to the
    // PREVIOUS run's watcher, which the restart tears down; main pushes a
    // fresh 'monitoring' state when the new run arms one.
    watchdog: undefined,
  }
}

/** The Restart of a session's partner terminal: only the partner's process
 *  is ended, and the session is mounted again so the partner starts anew.
 *  `alone` (2.1.3-beta.24, aicc_planning#473; a partner terminal whose held
 *  terminal was lost, utils/heldTerminalLost.ts): only the partner's own
 *  view is mounted again (its own key, partnerGeneration), so the session's
 *  view and its scrollback stay as they are, shown or not.
 *  `place` (Command buttons v1, ADR-040): which partner. This computer's
 *  partner of a session on another machine always starts again alone, by its
 *  own generation (herePartnerGeneration), so the session's view and its
 *  machine's partner stay as they are. */
export function restartPartnerNow(session: Session, overrides?: Partial<Session>, options?: { alone?: boolean; place?: PartnerPlace }): boolean {
  // The remount below re-keys the main view too. A main tab whose launch
  // started nothing keeps that flag through it, and the remounted view
  // checks the Multi Spawn rule before it starts it (TerminalView), so the
  // partner always restarts and the main tab never becomes a second copy.
  // Partner terminal: just kill partner PTY, leave main Claude untouched
  const place: PartnerPlace = options?.place ?? 'session'
  const partnerPtyId = partnerPtyIdOf(session.id, place)
  // Only kill the partner -- don't use killSessionPty which also kills main+partner.
  // A Restart's kill (P3.16a round 2, Q5): its exit is not the session's end.
  window.electronAPI.pty.kill(partnerPtyId, 'restart')
  // Clear partner from spawn tracker so it respawns on remount
  clearSpawned(partnerPtyId)
  if (options?.alone || place === 'here') {
    const store = useSessionStore.getState()
    const live = store.getSession(session.id)
    if (!live) return false
    store.updateSession(session.id, place === 'here'
      ? { ...overrides, herePartnerGeneration: (live.herePartnerGeneration ?? 0) + 1 }
      : { ...overrides, partnerGeneration: (live.partnerGeneration ?? 0) + 1 })
    return true
  }
  // Force re-mount by bumping createdAt. Merge the live store record +
  // overrides so a pre-restart store mutation (e.g. profileId) survives.
  // The status is the live record's too: an SSH partner pane's Retry
  // passes a snapshot of its session that can be minutes old (#86).
  const store = useSessionStore.getState()
  const live = store.getSession(session.id)
  store.removeSession(session.id)
  store.addSession({ ...session, ...live, ...overrides, id: session.id, status: live?.status ?? session.status, createdAt: Date.now() })
  return true
}

/** The Restart of a session (its main terminal): true when restarted, false
 *  when refused (refuseRestart). A plain function (2.1.3-beta.24,
 *  aicc_planning#473) for the same reason as remountSession. `keepPartner`:
 *  a partner terminal that still runs is left running (a tab that starts
 *  again on its own ends nothing the user still has), and so is its view:
 *  only the session's own view is mounted again (remountSession
 *  `ownViewOnly`). */
export function restartSessionNow(session: Session, overrides?: Partial<Session>, options?: RestartOptions & { keepPartner?: boolean }): boolean {
  if (refuseRestart(session.id)) return false
  // planning #533: a restart that starts a new conversation marks its spawn;
  // any other lets go of a mark a torn-down view never spent.
  const fresh = options?.freshConversation === true
  if (fresh) markFreshConversation(session.id)
  else forgetFreshConversation(session.id)
  // Kill the old PTY (also clears spawn tracker so new one will spawn). A
  // Restart's kill (P3.16a round 2, Q5): main does not take the exit as the
  // session's end, so a Restart pressed in the partner view, whose main
  // starts again only when its view is shown, logs no "session ended".
  killSessionPty(session.id, { restart: true, ...(options?.keepPartner ? { keepPartner: true } : {}) })
  // Mark the resume picker, unless this provider's plain "Restart" does not
  // open it (canvas F7). Either way main resumes the conversation the
  // session is on when it knows it -- over a picker a plain Restart marked,
  // never over an explicit "Restart and pick a conversation" (P3.5); with
  // none known, a Restart that marked the picker shows it, and a plain
  // Restart that did not starts a new conversation.
  // 2.1.3-beta.25 phase 2 (review round 2): a session on another machine is
  // marked only when the pick was asked for outright (a Codex session's "Restart
  // and pick a conversation"): main then opens its CLI's own list there
  // (remote-helper/index.ts), never the conversation the tab was on.
  // planning #533: a new conversation opens no picker either.
  const pick = fresh ? false : options?.pickConversation ?? restartPicksConversation(session.provider)
  const marks = session.sessionType === 'local' || (session.sessionType === 'ssh' && options?.pickConversation === true)
  if (marks && !session.shellOnly && pick) {
    markSessionForResumePicker(session.id)
  }
  // Restart (and switch, which routes through here) already determines the
  // account -- the re-spawn must NOT pop the pre-spawn account gate.
  useAccountGateStore.getState().markPredetermined(session.id)
  // Force re-mount with clean metadata: of the session's own view alone
  // while its partner runs on.
  remountSession(session, 'idle', overrides, options?.keepPartner ? { ownViewOnly: true } : undefined)
  return true
}

/** `partnerInView`: the partner in view, whose Restart this is (true: the
 *  session's own partner, as before Command buttons v1); false or null: the
 *  session's. */
export function useRestartSession(
  session: Session | null | undefined,
  partnerInView: boolean | PartnerPlace | null = false,
): { restart: (overrides?: Partial<Session>, options?: RestartOptions) => boolean; recover: () => void } {
  const forceRemount = useCallback(
    (status: 'idle' | 'working', overrides?: Partial<Session>) => {
      if (!session) return
      remountSession(session, status, overrides)
    },
    [session],
  )

  /** True when the session was restarted; false when there was none, or
   *  the restart was refused (refuseRestart). */
  const restart = useCallback((overrides?: Partial<Session>, options?: RestartOptions): boolean => {
    if (!session) return false
    if (!partnerInView) return restartSessionNow(session, overrides, options)
    return restartPartnerNow(session, overrides, partnerInView === 'here' ? { place: 'here' } : undefined)
  }, [session, partnerInView])

  const recover = useCallback(() => {
    if (!session) return
    if (refuseRestart(session.id)) return
    // planning #533: a Recover carries on as it always has.
    forgetFreshConversation(session.id)
    // Kill main and both partner PTYs (ignore errors -- process may already be
    // dead), as a Restart's kills (P3.16a round 2, Q5).
    window.electronAPI.pty.kill(session.id, 'restart')
    clearSpawned(session.id)
    for (const place of PARTNER_PLACES) {
      const partnerPtyId = partnerPtyIdOf(session.id, place)
      window.electronAPI.pty.kill(partnerPtyId, 'restart')
      clearSpawned(partnerPtyId)
    }
    // Show resume picker for Claude sessions
    if (session.sessionType === 'local' && !session.shellOnly) {
      markSessionForResumePicker(session.id)
    }
    // Recover preserves the current account -- skip the pre-spawn gate.
    useAccountGateStore.getState().markPredetermined(session.id)
    forceRemount('idle')
  }, [session, forceRemount])

  return { restart, recover }
}
