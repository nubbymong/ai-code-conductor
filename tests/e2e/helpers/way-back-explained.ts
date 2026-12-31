/**
 * The changes to the user's files that are right across the chain of
 * tests/e2e/way-back.spec.ts, each named from the source (which code writes it,
 * and what), and the app.log error lines that are right to see on a runner.
 * A change or a line that is not here is a fault.
 */
import type { AllowedLine, Explained } from './way-back-judges'

export const EXPLAINED: readonly Explained[] = [
  {
    kind: 'whole',
    how: 'added',
    part: /^lastButtonKind$/,
    why: 'the kind picked for a new button, written when the check makes its button (src/renderer/stores/commandBarStore.ts, setLastButtonKind)',
  },
  {
    // A setting of 2.1.x's command bar that the new version does not have: its bar is one row.
    kind: 'whole',
    how: 'gone',
    part: /^overflow$/,
    why: 'the new version writes the command bar\'s settings without it (src/renderer/stores/commandBarStore.ts, coerceCommandBarUi)',
  },
]

/** Who takes a file away, where the source says so. It is added to the fault's line, and the line stays a fault. */
export const REMOVED_BY: ReadonlyArray<{ name: RegExp; by: string }> = [
  { name: /^the first run's kept sign-in$/, by: 'the new version takes such a file away at its start: src/main/claude-backup.ts, removeSnapshotSignIns' },
  { name: /kept sign-in$/, by: 'the new version takes such a file away at its start: src/main/account-profiles.ts, removeStoredSignInCopies' },
]

export const ALLOWED_LOG: readonly AllowedLine[] = [
  {
    line: /\[registry\] claude: reconcile not applied \(recovery\)/,
    which: 'old',
    why: '2.1.2 does not write an account registry of a newer schema than its own, and says so (src/shared/providers/registry.ts, REGISTRY_SCHEMA_VERSION); the Claude accounts are judged on their own',
  },
  {
    line: /\[github-update\] Public API rate-limited \(resets at /,
    which: 'old',
    why: '2.1.2 asks GitHub for updates and logs the hourly limit as an error; a runner\'s shared address can have used it up (src/main/github-update.ts)',
  },
  {
    line: /\[github-update\] Public API rate-limited \(resets at /,
    which: 'older',
    why: '2.1.0 asks GitHub for updates and logs the hourly limit as an error; a runner\'s shared address can have used it up (src/main/github-update.ts)',
  },
  {
    line: /\] \[profiles\] session [0-9a-f]+: (the spawn after the wait failed|fresh deferred spawn failed with no PTY).*\baccount=Second\b/,
    os: 'darwin',
    which: 'new',
    why: 'on a Mac the new version starts no session on a second account and logs the start it refused (src/main/account-profiles.ts, MAC_NON_PRIMARY_REFUSAL)',
  },
]
