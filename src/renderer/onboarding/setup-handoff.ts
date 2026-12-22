// WP2 commit 6e: App's start-up and setup wiring for a Codex-only user, kept
// out of App so it can be run and tested as behaviour (App itself cannot be
// rendered in a unit test: it boots the whole app).
//
//   - finishSetup: what happens when a setup screen ends, first run and
//     version change alike. "Use Codex only" saves Claude Code off and Codex
//     on, and hands this run to the Codex setup page: a fresh install meets
//     it in the full flow anyway (after the assistants page); an upgrader,
//     who never sees the assistants page, gets it as a run of its own, ahead
//     of the sessions (release notes that are due are a run after it), unless
//     the full flow is due, which carries it. The hand-off is in memory only: a
//     later start does not show the page again.
//   - harnessRun: whether the onboarding harness is due, which run it is
//     (the full flow, the Codex setup page alone, or the release notes),
//     and whether that run stays ahead of the restored sessions.
//   - cliSetupAtStart: whether a new version asks for the Claude CLI's
//     folder trust; never with Claude Code off (there is no Claude CLI to set
//     up), nor with a config already there, nor in a run whose setup screen
//     has just offered it.
import { applyFirstRunOutcome } from './save-provider-choice'
import { skipsClaudeCliSetup, type FirstRunOutcome, type ProviderChoiceView } from './provider-choice'

// A setup screen offered the Claude CLI step in this run: every one goes
// through it before it ends (the first-run screen as its second step, the
// version-change screen opens on it). Held in memory only, like the hand-offs
// in provider-choice.ts: a later start knows nothing of it, so one that still
// finds the CLI not ready offers the step again.
let cliStepOfferedThisRun = false

export interface SetupFinishSteps {
  /** First run only: load the config the setup pointed at, before anything
   *  is saved over it (see applyFirstRunOutcome). */
  loadConfig?: () => Promise<void>
  /** Open the onboarding harness for the Codex setup page, this run. */
  handOffCodexSetup: () => void
  /** Stamp this version's setup as done. */
  stampSetupVersion: () => void
  /** Close the setup screen. */
  close: () => void
}

export async function finishSetup(outcome: FirstRunOutcome | undefined, steps: SetupFinishSteps): Promise<void> {
  // Before the load, not with the stamp: the load is what lets App's start-up
  // run, and React runs it at once, inside the load, before the stamp below.
  // That start-up reads the meta from before the stamp; this tells it the
  // CLI step it would ask for has just been offered.
  cliStepOfferedThisRun = true
  if (steps.loadConfig) await steps.loadConfig()
  // Synchronous into the store (the save to disk follows), before the stamp
  // and before the start-up after it reads the settings.
  void applyFirstRunOutcome(outcome)
  if (outcome?.codexOnly) steps.handOffCodexSetup()
  steps.stampSetupVersion()
  steps.close()
}

export interface HarnessRunInput {
  /** The full flow is outstanding (deriveOnboarding). */
  fullFlowDue: boolean
  /** The release notes are due, on their own. */
  whatsNewOnly: boolean
  /** This run's "Use Codex only" (finishSetup). */
  codexSetupHandOff: boolean
  /** An upgrade's machines page is due (upgradeMoveDue): it is a page of the notes' run, and its answers decide how a session starts. */
  machinesPageDue?: boolean
}

export type HarnessKind = 'full' | 'handoff' | 'notes'

export interface HarnessRun {
  due: boolean
  /** Which run is due now: the full first-run flow (it carries the Codex page itself), the Codex setup page alone, or the release notes. */
  kind: HarnessKind | null
  /** The run stays ahead of the restored sessions: the full flow, the Codex page, and a notes run that carries the machines page. A notes
   *  run without it comes after the sessions (2.1.3-beta.42, #825). */
  ahead: boolean
  /** The Codex setup page alone. */
  codexSetupOnly: boolean
}

/**
 * Which harness run is due. The Codex sign-in page and the release notes are two runs, not one: the page decides how a session starts, so it
 * stays ahead of the restore, and the notes come after it (page, sessions, notes). The page's end leaves the notes armed, and the notes' run
 * does not show the page again. The full flow carries the Codex page itself (a fresh install meets it after the assistants page). With an
 * upgrade's machines page due, the notes' run stays ahead whole, notes and all (its answers decide how a session starts).
 */
export function harnessRun(s: HarnessRunInput): HarnessRun {
  if (s.fullFlowDue) return { due: true, kind: 'full', ahead: true, codexSetupOnly: false }
  if (s.codexSetupHandOff) return { due: true, kind: 'handoff', ahead: true, codexSetupOnly: true }
  if (s.whatsNewOnly) return { due: true, kind: 'notes', ahead: s.machinesPageDue === true, codexSetupOnly: false }
  return { due: false, kind: null, ahead: false, codexSetupOnly: false }
}

export async function cliSetupAtStart(s: {
  hasExistingConfig: boolean
  settings: ProviderChoiceView
  isCliReady: () => Promise<boolean>
}): Promise<'stamp' | 'ask'> {
  if (cliStepOfferedThisRun || s.hasExistingConfig || skipsClaudeCliSetup(s.settings)) return 'stamp'
  return (await s.isCliReady()) ? 'stamp' : 'ask'
}

/** Tests only: a new run, as a later start of the app is. */
export function resetSetupHandoffForTests(): void {
  cliStepOfferedThisRun = false
}
