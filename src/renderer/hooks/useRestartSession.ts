import { useCallback } from 'react'
import { NEW_RUN_CLEARED, Session, useSessionStore } from '../stores/sessionStore'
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
import { forgetFreshConversation, markFreshConversation, startsNewConversation } from '../utils/freshConversation'
import { forgetAttachOnly, markAttachOnly } from '../utils/attachOnly'
import { useStartNowStore } from '../components/terminal/coveredPane'
import { wouldAskTab } from '../lib/restore-run-app'
import { partnerPtyIdOf, type PartnerPlace } from '../../shared/multi-spawn-rule'

// Shared restart logic for SessionHeader and the v2 bottom bar. 2.1.3-beta.42 (REACH41 PR 3): the Recover this file also had (a second way to start a tab, with no caller) is gone: a tab's own Restart is the one way a program is started again.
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
  /** L5.2; plan D32: start a new conversation. The resume
   *  picker is not marked, and the spawn that follows carries
   *  `freshConversation` (takeFreshConversation), for which main drops every
   *  resume target it would have used (src/main/fresh-conversation.ts). It
   *  can only remove a resume. Over pickConversation when both are given. */
  freshConversation?: boolean
  /** 2.1.3-beta.42 (lane REACH41, PR 4): the start this Restart makes can only attach: it marks the spawn that follows
   *  (utils/attachOnly.ts), so it carries `attachOnly` and main never holds or launches. Only the start that follows a helper
   *  update the app's own try ran sets it (utils/helperUpdate.ts); a Restart the user presses never does, and lets go of a
   *  mark no spawn spent. */
  attachOnly?: boolean
  /** A Switch account's Restart: the conversation goes on, whatever the config's New conversation each time says. */
  keepConversation?: boolean
}

/** L5.2: the one-shot mark a restart with
 *  `freshConversation` leaves; the terminal view's launch spends it
 *  (utils/freshConversation.ts). */
export { takeFreshConversation } from '../utils/freshConversation'

/** A tab whose launch started nothing is not its config's running copy, so
 *  restarting it launches the config, and it passes the Multi Spawn rule like
 *  any launch (restartLaunchRefusal). Refused: nothing is killed or remounted,
 *  the tab stays Not started, and the view showing it says why
 *  (utils/spawnEndNotice). True when refused. */
export function refuseRestart(sessionId: string): boolean {
  const live = useSessionStore.getState().getSession(sessionId)
  const refusal = live ? restartLaunchRefusal(live, useConfigStore.getState().configs) : undefined
  if (refusal === undefined) return false
  reportSpawnEnd(sessionId, `\r\n\x1b[90mNot started: ${refusal}\x1b[0m`)
  return true
}

/**
 * The remount behind a Restart and a Recover: the session's record replaced
 * by a copy of itself with clean metadata and a new createdAt, which mounts
 * its views again. A plain function (2.1.3-beta.24) so a
 * tab that starts again on its own takes the very same path
 * (utils/heldTerminalLost.ts).
 *
 * `ownViewOnly` (a session terminal that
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
 *  status, and the last run's own metadata cleared (remountSession) by the
 *  one list an Ask revive clears too (sessionStore NEW_RUN_CLEARED). */
function newRunFields(merged: Session, status: 'idle' | 'working'): Partial<Session> {
  return {
    // A transient tab's command ran once and is not run again by a
    // Restart. TerminalView consumes it at spawn; this is the second
    // fence, for a captured record that still carries it.
    ...(merged.transient ? { terminalOptions: spentCommand(merged.terminalOptions) } : {}),
    status,
    ...NEW_RUN_CLEARED,
  }
}

/** The Restart of a session's partner terminal: only that partner's process
 *  is ended, and only its own view is mounted again, by its own key (the
 *  place's generation: partnerGeneration for the session's machine's partner,
 *  herePartnerGeneration for this computer's of a session on another machine,
 *  Command buttons v1, ADR-040). The session's view and its scrollback, and
 *  the other partner, stay as they are, shown or not: a session on another
 *  machine has two partners and a restart of one never touches the other.
 *  A main tab whose launch started nothing is not touched either, so the
 *  partner restarts and the main tab never becomes a second copy. The session
 *  record is read live (an SSH partner pane's Retry holds a snapshot that can
 *  be minutes old). False when the tab is gone. */
export function restartPartnerNow(session: Session, overrides?: Partial<Session>, options?: { place?: PartnerPlace }): boolean {
  const place: PartnerPlace = options?.place ?? 'session'
  const partnerPtyId = partnerPtyIdOf(session.id, place)
  // Only kill the partner -- don't use killSessionPty which also kills main+partner.
  // A Restart's kill (P3.16a round 2, Q5): its exit is not the session's end.
  window.electronAPI.pty.kill(partnerPtyId, 'restart')
  // Clear partner from spawn tracker so it respawns on remount
  clearSpawned(partnerPtyId)
  const store = useSessionStore.getState()
  const live = store.getSession(session.id)
  if (!live) return false
  store.updateSession(session.id, place === 'here'
    ? { ...overrides, herePartnerGeneration: (live.herePartnerGeneration ?? 0) + 1 }
    : { ...overrides, partnerGeneration: (live.partnerGeneration ?? 0) + 1 })
  return true
}

/** The Restart of a session (its main terminal): true when restarted, false
 *  when refused (refuseRestart). A plain function (2.1.3-beta.24)
 *  for the same reason as remountSession. `keepPartner`:
 *  a partner terminal that still runs is left running (a tab that starts
 *  again on its own ends nothing the user still has), and so is its view:
 *  only the session's own view is mounted again (remountSession
 *  `ownViewOnly`). */
export function restartSessionNow(session: Session, overrides?: Partial<Session>, options?: RestartOptions & { keepPartner?: boolean }): boolean {
  if (refuseRestart(session.id)) return false
  // A restart that starts a new conversation marks its spawn;
  // any other lets go of a mark a torn-down view never spent.
  // A config that starts a new conversation each time does so for every Restart
  // but a Switch account's, one that picks a conversation and one that only
  // attaches.
  const asked = options?.freshConversation === true
  const byConfig = !asked && options?.pickConversation !== true && options?.attachOnly !== true
    && options?.keepConversation !== true && overrides?.carryConversation !== true && startsNewConversation(session)
  const fresh = asked || byConfig
  // By the config: 'when-started', so a session only attached to keeps its conversation.
  if (fresh) markFreshConversation(session.id, byConfig ? 'when-started' : true)
  else forgetFreshConversation(session.id)
  // 2.1.3-beta.42 (REACH41 PR 4): the same one-shot rule for a start that can only attach.
  if (options?.attachOnly === true) markAttachOnly(session.id)
  else forgetAttachOnly(session.id)
  // Kill the old PTY (also clears spawn tracker so new one will spawn). A
  // Restart's kill (P3.16a round 2, Q5): main does not take the exit as the
  // session's end, so a Restart pressed in the partner view logs no "session
  // ended", whether the main view then starts at once behind the partner or,
  // when its start would ask the user something, only when it is shown.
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
  // A new conversation opens no picker either.
  const pick = fresh ? false : options?.pickConversation ?? restartPicksConversation(session.provider)
  const marks = session.sessionType === 'local' || (session.sessionType === 'ssh' && options?.pickConversation === true)
  if (marks && !session.shellOnly && pick) {
    markSessionForResumePicker(session.id)
  }
  // Restart (and switch, which routes through here) already determines the
  // account -- the re-spawn must NOT pop the pre-spawn account gate.
  //
  // 2.1.3-beta.42 (#820): except a resumed session answered Not now. Nothing
  // chose its account then, so a plain Restart (its Start) leaves the account
  // for the dialog to ask again; a Restart that names the account itself (a
  // Switch account passes its profileId) has chosen it, and does not ask. The
  // first Restart takes the mark off, so until the view it mounts has reached
  // its decision the store holds the wait (askAgain): a second Restart, from
  // any of the many things that restart a tab, still asks, and never reads the
  // missing mark as an account already chosen (review finding 7).
  const gate = useAccountGateStore.getState()
  const answeredNotNow = gate.isNotNow(session.id) || gate.isAskAgain(session.id)
  gate.clearNotNow(session.id)
  if (answeredNotNow && !(overrides !== undefined && 'profileId' in overrides)) gate.armAskAgain(session.id)
  else gate.markPredetermined(session.id)
  // Force re-mount with clean metadata: of the session's own view alone
  // while its partner runs on.
  remountSession(session, 'idle', overrides, options?.keepPartner ? { ownViewOnly: true } : undefined)
  // #877: a restarted tab starts whether it is shown or not. The view it mounts waits for a size only a shown tab has, so App lays the tab out behind
  // the shown one meanwhile (terminal/coveredPane.ts). One that would ask the user something waits for its click, as a restored tab does.
  if (!wouldAskTab(session.id)) useStartNowStore.getState().start([session.id])
  return true
}

/** `partnerInView`: this is the Restart of the session's machine's partner,
 *  the one that connects (an SSH partner pane's Retry, TerminalView); false or
 *  null: the session's. This computer's partner has no connection to retry,
 *  and starts again alone when its held terminal is lost
 *  (utils/heldTerminalLost.ts). */
export function useRestartSession(
  session: Session | null | undefined,
  partnerInView: boolean | null = false,
): { restart: (overrides?: Partial<Session>, options?: RestartOptions) => boolean } {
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
    return restartPartnerNow(session, overrides)
  }, [session, partnerInView])

  return { restart }
}
