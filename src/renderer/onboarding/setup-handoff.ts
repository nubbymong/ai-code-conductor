// WP2 commit 6e: App's start-up and setup wiring for a Codex-only user, kept
// out of App so it can be run and tested as behaviour (App itself cannot be
// rendered in a unit test: it boots the whole app).
//
//   - finishSetup: what happens when a setup screen ends, first run and
//     version change alike. "Use Codex only" saves Claude Code off and Codex
//     on, and hands this run to the Codex setup page: a fresh install meets
//     it in the full flow anyway (after the assistants page); an upgrader,
//     who never sees the assistants page, gets it on its own or inside the
//     run that is due. The hand-off is in memory only: a later start does not
//     show the page again.
//   - harnessRun: whether the onboarding harness is due, and whether it
//     opens for the Codex setup page alone.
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
// finds the CLI not ready offers the step again (aicc_planning#456).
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
  // CLI step it would ask for has just been offered (aicc_planning#456).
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
}

export function harnessRun(s: HarnessRunInput): { due: boolean; codexSetupOnly: boolean } {
  return {
    due: s.fullFlowDue || s.whatsNewOnly || s.codexSetupHandOff,
    // Alone only when nothing else is due; otherwise the page joins that run.
    codexSetupOnly: s.codexSetupHandOff && !s.fullFlowDue && !s.whatsNewOnly,
  }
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
