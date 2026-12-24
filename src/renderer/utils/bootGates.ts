/**
 * Boot-gate sequencing.
 *
 * First-launch gates each have an independent trigger (wipe detection IPC,
 * version compare, settings flags, staggered boot timers), so left alone they
 * mount simultaneously and stack — DOM order, not intent, decided who painted
 * on top. pickBootGate is the single priority chain: exactly one gate may
 * render at a time.
 *
 * Priority (highest first):
 *   1. logsWipe          — blocking + destructive decision; nothing shows
 *                          until detection has resolved AND any wipe is done.
 *   2. onboarding        — the full-screen harness, and since 2026-08-21 the
 *                          ONLY release-notes surface too (the `whatsNew`
 *                          modal gate is gone; a notes-only launch opens the
 *                          harness in its what's-new-only mode). Timer-free
 *                          pure appMeta predicate, so it needs no entry in the
 *                          *Due short-circuit below.
 *   3. training          — the live-app guided walkthrough (chained from the
 *                          harness finish; also the user-invoked help tour).
 *   4. guidedTour        — the GuidedTour overlay, armed by the harness
 *                          finishing with startTour.
 *   5. guidedConfig      — the first-config editor, opened from the
 *                          tour, the sidebar FirstRunCard or the empty state.
 *                          It launches a session, so a due loggingConsent
 *                          notice (8) is shown before it.
 *   6. githubOnboarding  — opened by its own effect 120ms after the gates
 *                          above clear.
 *   7. codexReconfirm    — "Do you use Codex?", asked once of everyone who
 *                          updates (owner decision 2026-09-26; see
 *                          onboarding/codex-reconfirm-gate.ts). Behind the
 *                          harness runs that decide how a session starts, and
 *                          ahead of the sessions and the release notes (2.1.3-
 *                          beta.42, #825): the restore starts sessions, and a
 *                          Codex one would only be refused while the question
 *                          is unanswered. A Yes hands the user to the Codex
 *                          setup page, which is the harness again (the
 *                          `onboarding` gate above).
 *   8. loggingConsent    — one-time notice, ahead of the sessions and the
 *                          release notes too: it says what a session that
 *                          starts will keep. App's effect for the GitHub page
 *                          waits while it is due.
 *   9. restoring / resume — 2.1.3-beta.42 (#825): the saved sessions come back BEFORE the release notes. `restoring` is the run that
 *                          brings every session back behind one cover (an unasked one after an update or a crash, or one under way
 *                          after the user pressed Resume), `resume` the Resume sessions window for the rest. They sit below the pages that decide how
 *                          a session starts (the first-run set-up, the Codex sign-in page, a machines page an upgrade still has to
 *                          ask, the Codex question, the indexing notice, the delete of old transcripts) and above the release notes,
 *                          the GitHub page and the one-time pages below them: the `*Due` short-circuit moved under them.
 *                          The notes' run is armed before a restore is offered at all (App arms it before it reads the saved sessions);
 *                          the GitHub page's config is read after them, so App's effect for it waits while a restore is offered or under
 *                          way, or the indexing notice is due: neither the run, the window nor the notice is swapped out for it.
 *  10. multiSpawnIntro   — the Allow Multi Spawn startup page (phase 5). LAST,
 *                          and both halves of that are deliberate. It must come
 *                          after the release notes, because it is the second
 *                          page of one upgrade story — and the `*Due`
 *                          short-circuit below is what makes it wait, since
 *                          `whatsNewDue` stays true until the harness stamps.
 *                          It must also come after `resume`, because its per-row
 *                          copy counts are read from the sessions this start
 *                          brought back; shown first it would count zero and
 *                          claim nothing was resumable.
 *  11. codexReplace     - "Replace this sign-in with a Codex account", shown
 *                          once to someone who chose the Codex sign-in already
 *                          on this computer in 2.1.1-beta.2 (O5; see
 *                          onboarding/codex-replace-gate.ts). App arms it from
 *                          the first accounts snapshot of a start, which can
 *                          land after the Resume sessions window is up: below it, so
 *                          it never takes the screen from a page already
 *                          showing. Its launch confirmations (held back while
 *                          it is up, launchDialogsSuppressed) come after it,
 *                          so an account added on it is there to pick.
 *  12. helloCodex       — the one-time Codex introduction (WP2 commit 6f),
 *                          outside onboarding. After everything above,
 *                          including the `*Due` short-circuit: it must never
 *                          cover a running setup. bootChain below asks this
 *                          chain whether it would be next; only then does
 *                          HelloCodexHost latch it open, and only once it is
 *                          open is it an input here.
 *
 * `resume` joined the chain on 2026-08-21. It and the Sentinel panel were the
 * two boot surfaces still OUTSIDE it, each with its own render condition — the
 * resume prompt of the time gated only on `bootGate !== 'onboarding'`, Sentinel on
 * nothing at all — which is why a launch could paint release notes, that prompt and
 * a findings panel on top of one another. Sentinel is not a gate (it owns no
 * turn in the sequence); it is simply suppressed while any gate is up, as is the
 * new-account prompt, and the pre-spawn account picker (#607) and launch
 * confirm are while any gate is (launchDialogsSuppressed).
 *
 * THE INVARIANT (#609): a gate this returns MUST render. Splitting the decision
 * — selecting a gate here while its render site ALSO tests something else — can
 * pick a surface that then paints nothing, and a chain that stops at a surface
 * nobody can answer never advances. That is exactly what happened: `resume` kept
 * the `!tourActive` condition it needed back when it rendered outside the chain,
 * while GuidedTour required `bootGate === null`, so a boot with saved sessions
 * AND a chained tour rendered neither and stranded `pendingRestore` — taking
 * every gate below it down too. The fix is the rule this module already states:
 * one authority. `tourActive` and `showGuidedConfig` are inputs now, not extra
 * conditions bolted onto a render site.
 */

export type BootGate =
  | 'logsWipe'
  | 'onboarding'
  | 'training'
  | 'guidedTour'
  | 'guidedConfig'
  | 'githubOnboarding'
  | 'codexReconfirm'
  | 'loggingConsent'
  | 'restoring'
  | 'resume'
  | 'multiSpawnIntro'
  | 'codexReplace'
  | 'helloCodex'

/**
 * The longest the release notes are held for the start-up load of the saved sessions (BootGateState.savedSessionsUnread). The load ends the hold
 * itself, read or failed; this ends it for one that never answers. Main's own wait inside the load is a few seconds.
 */
export const SAVED_SESSIONS_HOLD_MAX_MS = 20_000

export interface BootGateState {
  configLoaded: boolean
  /** null = wipe detection still running, 0 = nothing to wipe, >0 = wipe pending. */
  logsWipeBytes: number | null
  /** The harness is due: deriveOnboarding(...).due, a forced re-onboard, OR a
   *  release-notes-only run. Optional: absent === false. */
  onboardingDue?: boolean
  /** The harness run that is due only brings the release notes (harnessRun: kind 'notes', not ahead): it waits behind the restore. A full
   *  flow, the Codex sign-in page and a notes run that carries the machines page are not behind. Optional: absent === false. */
  onboardingBehind?: boolean
  /** The start-up load of the saved sessions is not over (not read, not failed, not given up on), so whether a restore comes first is not known:
   *  a run that only brings the release notes is not drawn yet. Optional: absent === false. */
  savedSessionsUnread?: boolean
  /** A restore run is due or under way, and its cover stands (App: an unasked restore waiting, or the run, its hold included). Optional:
   *  absent === false. */
  restoring?: boolean
  showTraining: boolean
  showTrainingAll: boolean
  /** The GuidedTour overlay is up. Optional: absent === false. */
  tourActive?: boolean
  /** The first-config editor is up. Optional: absent === false. */
  showGuidedConfig?: boolean
  showGitHubOnboarding: boolean
  loggingConsentSeen: boolean
  /** The one-time "Do you use Codex?" page is due (codexReconfirmDue in
   *  onboarding/codex-reconfirm-gate.ts). Optional: absent === false. */
  codexReconfirmDue?: boolean
  /** Saved sessions are waiting on a restore decision. Optional: absent === false. */
  resumePending?: boolean
  /** The Allow Multi Spawn startup page is due this launch — decided once at
   *  boot (decideMultiSpawnIntro) from meta read before anything stamped.
   *  Optional: absent === false. */
  multiSpawnIntroDue?: boolean
  /** The one-time "Replace this sign-in with a Codex account" page is armed
   *  this start and not yet left (codex-replace-gate.ts). Optional: absent
   *  === false. */
  codexReplaceDue?: boolean
  /** The Codex introduction's one-time takeover is open (latched by App once
   *  it was due and nothing was in its way). Optional: absent === false. */
  helloCodexOpen?: boolean
  /** shouldShowWhatsNew() — true before postConfigInit has armed the harness. */
  whatsNewDue: boolean
  /** isGitHubOnboardingDue() — true before the onboarding effect's 120ms timer fires. */
  githubOnboardingDue: boolean
}

export function pickBootGate(s: BootGateState): BootGate | null {
  if (!s.configLoaded) return null
  if (s.logsWipeBytes === null) return null
  if (s.logsWipeBytes > 0) return 'logsWipe'
  // The harness runs that decide how a session starts: the full first-run flow, the Codex sign-in page, a notes run that carries the machines
  // page. The run that only brings the release notes waits behind the restore (onboardingBehind, below).
  if (s.onboardingDue && !s.onboardingBehind) return 'onboarding'
  if (s.showTraining || s.showTrainingAll) return 'training'
  // Above the *Due short-circuit below: both are opened by a user action that
  // has already happened, so they must never be starved by a pending timer.
  if (s.tourActive) return 'guidedTour'
  // P3.12 round 2 (W9): the first-config dialog launches a session, so a
  // conversation indexing notice that is due comes first.
  if (s.showGuidedConfig) return s.loggingConsentSeen ? 'guidedConfig' : 'loggingConsent'
  if (s.showGitHubOnboarding) return 'githubOnboarding'
  // No tour-due wait (PR 4 VM final): nothing opens the tour by itself since
  // the onboarding page replaced its auto-open (2026-08-21), so waiting on an
  // unseen tour card held every gate below, the question about saved sessions included, for
  // good. The tour opens from the Feature Guide only, as the training gate.
  // Ahead of the sessions, as pages that decide how one starts (#825): the Codex question, then the indexing notice.
  if (s.codexReconfirmDue) return 'codexReconfirm'
  if (!s.loggingConsentSeen) return 'loggingConsent'
  // The sessions come back before the release notes: the run first (its cover), then the Resume sessions window for the rest, then the notes' run.
  if (s.restoring) return 'restoring'
  if (s.resumePending) return 'resume'
  // The notes' run. Not before the saved sessions are read: a restore found then comes first, and the notes would be drawn for a moment and taken away.
  if (s.onboardingDue) return s.savedSessionsUnread ? null : 'onboarding'
  // The flash guard for the pages below: a surface that is due and not yet armed holds them.
  if (s.whatsNewDue || s.githubOnboardingDue) return null
  if (s.multiSpawnIntroDue) return 'multiSpawnIntro'
  if (s.codexReplaceDue) return 'codexReplace'
  if (s.helloCodexOpen) return 'helloCodex'
  return null
}

/**
 * App's whole boot-chain decision, in one place so it can be tested as App
 * uses it: the gate that renders now, and the two answers the Codex
 * introduction's host needs. `helloCodexGatesClear`: every gate above the
 * takeover has had its turn, the *Due waits included (would the takeover be
 * next if it were open?). `helloCodexTurn`: the takeover is open and it is
 * its turn, so it renders.
 */
export function bootChain(s: BootGateState): { gate: BootGate | null; helloCodexGatesClear: boolean; helloCodexTurn: boolean } {
  const gate = pickBootGate(s)
  return {
    gate,
    helloCodexGatesClear: pickBootGate({ ...s, helloCodexOpen: true }) === 'helloCodex',
    helloCodexTurn: gate === 'helloCodex',
  }
}

/**
 * Whether the dialogs a launch can need before it starts -- the account
 * choice (AccountLaunchGate) and the confirm for an unverified sign-in
 * (LaunchAckConfirm) -- are held back by the gate on screen. They own no
 * turn in the chain, so a gate holds them back (their queue waits, nothing
 * is answered) and they surface once it clears: a restore starts its
 * sessions the moment the Resume sessions window is answered, and their
 * dialogs must not paint over the page after it (the Multi Spawn startup
 * page, #607). The window holds them back too (2.1.3-beta.43, #825): it
 * covers the whole app, so a dialog drawn then would be drawn under it and a
 * key would answer what nobody can see. No person can start a session while
 * it stands; what waits (the confirm of a tab brought back after a crash) is
 * asked once it is answered.
 */
export function launchDialogsSuppressed(gate: BootGate | null): boolean {
  return gate !== null
}

/** The Codex introduction as its host (HelloCodexHost) reads it: due, every gate above it has had its turn (bootChain's helloCodexGatesClear),
 *  and whether it is open already (the takeover or a replay). */
export interface IntroAtTheGates {
  due: boolean
  gatesClear: boolean
  open: boolean
}

/**
 * A page that is due and not yet drawn (2.1.3-beta.42, #825): the chain gives no turn for it (the flash guard in pickBootGate: the release notes
 * before they are armed, the GitHub page for the 120 ms before its own timer opens it; the Codex introduction, which its host's effect opens only
 * once the gates are clear), so nothing holds the launch dialogs, and it is about to cover the app all the same. The tab in front is not told it is
 * shown meanwhile (hooks/useTellFrontShown.ts).
 */
export function pageDueNotDrawn(turnGate: BootGate | null, s: Pick<BootGateState, 'whatsNewDue' | 'githubOnboardingDue'>, intro?: IntroAtTheGates): boolean {
  if (turnGate !== null) return false
  return s.whatsNewDue || s.githubOnboardingDue || (!!intro && intro.due && intro.gatesClear && !intro.open)
}

/**
 * What App knows when it says app:ready (2.1.3-beta.42, WAIT42 PR 6, #825): the two answers it holds before any boot gate is read, the
 * boot gates' own state, and whether the restoring turn's run is under way (PR 7: true from the run's start to its end, not for the hold).
 */
export interface AppReadyState {
  /** null while the setup state loads. */
  setupComplete: boolean | null
  /** The command-line set-up page is up. */
  needsCliSetup: boolean
  boot: BootGateState
  /** The restoring turn is the one that stands and its run is under way. */
  restoring: boolean
}

/**
 * The word the window says to the splash, as one pure function beside pickBootGate:
 *   null   nothing yet: the setup state, the config or the check for old transcripts is still loading
 *   false  no restore is under way: a screen that needs the user is due (the first-run set-up, the command-line set-up, any boot gate, or one
 *          that is a timer away), or there is nothing to restore
 *   true   a restore is under way and nothing needs the user first
 * The first word says the window is ready; the splash hands over on the last word it has when its time is up, and a restore never outranks a
 * screen that needs the user (a plain fade then, not the glide to a cover that would not be there). The restoring turn is the one gate that
 * says what its run says: true while it is under way, false from its end (its cover may stand a little longer), whatever is due after it.
 */
export function appReadyWord(s: AppReadyState): boolean | null {
  if (s.setupComplete === null) return null
  // The first-run set-up is returned early by App, before any boot gate is read.
  if (s.setupComplete === false) return false
  if (!s.boot.configLoaded || s.boot.logsWipeBytes === null) return null
  if (s.needsCliSetup) return false
  const gate = pickBootGate(s.boot)
  if (gate === 'restoring') return s.restoring
  if (gate !== null) return false
  // A gate whose own timer has not fired yet (the release notes, the GitHub page) is still a screen that needs the user.
  if (s.boot.whatsNewDue || s.boot.githubOnboardingDue) return false
  return s.restoring
}
