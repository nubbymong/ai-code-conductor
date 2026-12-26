/**
 * Boot-gate sequencing.
 *
 * First-launch gates each have an independent trigger (wipe detection IPC, the start's own marks, settings flags,
 * staggered boot timers), so left alone they mount simultaneously and stack -- DOM order, not intent, decided who
 * painted on top. pickBootGate is the single priority chain: exactly one gate may render at a time.
 *
 * Priority (highest first):
 *   1. logsWipe        -- blocking + destructive decision; nothing shows until detection has resolved AND any wipe is
 *                         done. Not on a start that shows "after an update": the old logs are a row of its page 2.
 *   2. setup           -- the one short setup of a computer the app was never used on (setup/due.ts).
 *   3. update          -- "after an update" (2.1.3-beta.45, setup/UpdateFlow.tsx): what is new, what is left to do,
 *                         then the sessions. The sessions that come back unasked start behind it.
 *   4. guidedConfig    -- the first-config editor, opened from the empty state. It launches a session, so a due
 *                         loggingConsent notice (5) is shown before it.
 *   5. loggingConsent  -- one-time notice, ahead of the sessions: it says what a session that starts will keep.
 *   6. restoring, 7. resume -- the saved sessions come back: `restoring` is the run that brings every session back
 *                         behind one cover, `resume` the Resume sessions window for the rest.
 *
 * Sentinel is not a gate (it owns no turn in the sequence); it is simply suppressed while any gate is up, as is the
 * new-account prompt, and the pre-spawn account picker (#607) and launch confirm are while any gate is
 * (launchDialogsSuppressed).
 *
 * THE INVARIANT (#609): a gate this returns MUST render. Splitting the decision -- selecting a gate here while its
 * render site ALSO tests something else -- can pick a surface that then paints nothing, and a chain that stops at a
 * surface nobody can answer never advances. One authority: `showGuidedConfig` is an input, not an extra condition
 * bolted onto a render site.
 */

export type BootGate =
  | 'logsWipe'
  | 'setup'
  | 'update'
  | 'guidedConfig'
  | 'loggingConsent'
  | 'restoring'
  | 'resume'

export interface BootGateState {
  configLoaded: boolean
  /** null = wipe detection still running, 0 = nothing to wipe, >0 = wipe pending. */
  logsWipeBytes: number | null
  /** The one short setup is due (setup/due.ts). Optional: absent === false. */
  setupDue?: boolean
  /** "After an update" is due (setup/update-due.ts). Optional: absent === false. */
  updateDue?: boolean
  /** Whether it is due is not yet decided (App decides as the start's marks are first read): nothing is drawn until
   *  then. Optional: absent === false. */
  updateUndecided?: boolean
  /** A restore run is due or under way, and its cover stands (App: an unasked restore waiting, or the run, its hold included). Optional:
   *  absent === false. */
  restoring?: boolean
  /** The first-config editor is up. Optional: absent === false. */
  showGuidedConfig?: boolean
  loggingConsentSeen: boolean
  /** Saved sessions are waiting on a restore decision. Optional: absent === false. */
  resumePending?: boolean
}

export function pickBootGate(s: BootGateState): BootGate | null {
  if (!s.configLoaded) return null
  if (s.logsWipeBytes === null || s.updateUndecided) return null
  if (s.logsWipeBytes > 0 && !s.updateDue) return 'logsWipe'
  if (s.setupDue) return 'setup'
  if (s.updateDue) return 'update'
  // Above the timers below: opened by a user action that has already happened. P3.12 round 2 (W9): the first-config
  // dialog launches a session, so a conversation indexing notice that is due comes first.
  if (s.showGuidedConfig) return s.loggingConsentSeen ? 'guidedConfig' : 'loggingConsent'
  if (!s.loggingConsentSeen) return 'loggingConsent'
  // The run first (its cover), then the Resume sessions window for the rest.
  if (s.restoring) return 'restoring'
  if (s.resumePending) return 'resume'
  return null
}

/**
 * Whether the dialogs a launch can need before it starts -- the account
 * choice (AccountLaunchGate) and the confirm for an unverified sign-in
 * (LaunchAckConfirm) -- are held back by the gate on screen. They own no
 * turn in the chain, so a gate holds them back (their queue waits, nothing
 * is answered) and they surface once it clears: a restore starts its
 * sessions the moment the Resume sessions window is answered, and their
 * dialogs must not paint over a page after it (#607). The window holds them
 * back too (2.1.3-beta.43, #825): it
 * covers the whole app, so a dialog drawn then would be drawn under it and a
 * key would answer what nobody can see. No person can start a session while
 * it stands; what waits (the confirm of a tab brought back after a crash) is
 * asked once it is answered.
 */
export function launchDialogsSuppressed(gate: BootGate | null): boolean {
  return gate !== null
}

/**
 * Whether a page may still be due and is not yet drawn (2.1.3-beta.42, #825): the chain gives no turn until it is
 * decided, so nothing holds the launch dialogs, and it may be about to cover the app all the same. The tab in front is
 * not told it is shown meanwhile (hooks/useTellFrontShown.ts).
 */
export function pageDueNotDrawn(turnGate: BootGate | null, s: Pick<BootGateState, 'updateUndecided'>): boolean {
  return turnGate === null && !!s.updateUndecided
}

/**
 * What App knows when it says app:ready (2.1.3-beta.42, WAIT42 PR 6, #825): the boot gates' own state, and whether the restoring turn's
 * run is under way (PR 7: true from the run's start to its end, not for the hold).
 */
export interface AppReadyState {
  boot: BootGateState
  /** The restoring turn is the one that stands and its run is under way. */
  restoring: boolean
}

/**
 * The word the window says to the splash, as one pure function beside pickBootGate:
 *   null   nothing yet: the config or the check for old transcripts is still loading
 *   false  no restore is under way: a screen that needs the user is due (the setup, any boot gate, or one
 *          that is a timer away), or there is nothing to restore
 *   true   a restore is under way and nothing needs the user first
 * The first word says the window is ready; the splash hands over on the last word it has when its time is up, and a restore never outranks a
 * screen that needs the user (a plain fade then, not the glide to a cover that would not be there). The restoring turn is the one gate that
 * says what its run says: true while it is under way, false from its end (its cover may stand a little longer), whatever is due after it.
 */
export function appReadyWord(s: AppReadyState): boolean | null {
  if (!s.boot.configLoaded || s.boot.logsWipeBytes === null) return null
  const gate = pickBootGate(s.boot)
  if (gate === 'restoring') return s.restoring
  if (gate !== null) return false
  // Not yet decided whether "after an update" is due: not said to be restoring.
  if (s.boot.updateUndecided) return false
  return s.restoring
}
