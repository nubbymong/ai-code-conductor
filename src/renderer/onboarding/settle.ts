import { useAppMetaStore } from '../stores/appMetaStore'
import { useGitHubStore } from '../stores/githubStore'
import { STEPS, ONBOARDING_VERSION } from './steps'
import { markWhatsNewSeen } from './whats-new-gate'

declare const __APP_VERSION__: string

// Atomic finish: mark the whole flow complete and stamp What's New as seen in
// one pass. After this, deriveOnboarding returns due:false (every step is in
// completedSteps and onboardingCompletedVersion matches).
export function settleOnboardingFinish(): void {
  const appVersion = __APP_VERSION__
  const completedSteps: Record<string, string> = {}
  for (const s of STEPS) completedSteps[s.id] = appVersion
  useAppMetaStore.getState().update({
    completedSteps,
    onboardingCompletedVersion: ONBOARDING_VERSION,
    // App version at completion: a crossed release line is read from it (see
    // shouldReonboardForVersion).
    onboardingAppVersion: appVersion,
  })
  markWhatsNewSeen()
  // Nothing in this build reads this stamp. An earlier build does: with it
  // written, its GitHub window stays away after going back.
  void useGitHubStore.getState().updateConfig({ seenOnboardingVersion: appVersion }).catch(() => {})
}

/**
 * Finish for the WHAT'S-NEW-ONLY run: the harness opened purely to deliver the
 * release notes to someone who has already completed the flow.
 *
 * Deliberately narrower than `settleOnboardingFinish`. That one stamps EVERY
 * step in `STEPS` as complete, which is correct after a full walk and wrong
 * here: a user who skipped Codex sign-in has still not done it, and marking it
 * done because they read the release notes would silently retire a setup step
 * they never saw.
 */
export function settleWhatsNewOnly(): void {
  useAppMetaStore.getState().update({ onboardingAppVersion: __APP_VERSION__ })
  markWhatsNewSeen()
}
