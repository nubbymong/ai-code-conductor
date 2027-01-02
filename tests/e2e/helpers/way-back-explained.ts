/**
 * The changes to the user's files that are right across the chain of
 * tests/e2e/way-back.spec.ts, each named from the source (which code writes it,
 * and what), the copies of a sign-in the new version takes away, and the app.log
 * error lines that are right to see on a runner. A change or a line that is not
 * here is a fault.
 */
import { FILE_NAMES, type AllowedLine, type Explained, type KeptCopy } from './way-back-judges'

const HYDRATE = 'src/renderer/stores/settingsStore.ts, hydrate'
/** A setting the new version has and the older ones do not: written with its default when the new version first saves. */
const newDefault = (part: RegExp, to: unknown): Explained => ({ kind: 'settings', how: 'added', part, to, why: `a setting of the new version, saved with its default (${HYDRATE}, DEFAULT_SETTINGS)` })

export const EXPLAINED: readonly Explained[] = [
  {
    kind: 'whole',
    how: 'added',
    part: /^lastButtonKind$/,
    why: 'the kind picked for a new button, written when the check makes its button (src/renderer/stores/commandBarStore.ts, setLastButtonKind)',
  },
  {
    // A setting of 2.1.x's command bar that the new version does not have: its bar is one row. Right only while
    // the buttons are all shown.
    kind: 'whole',
    how: 'gone',
    part: /^overflow$/,
    buttonsShown: true,
    why: 'the new version writes the command bar\'s settings without it (src/renderer/stores/commandBarStore.ts, coerceCommandBarUi)',
  },
  {
    // A stable new version leaves the channel as it was: the user never chose one.
    kind: 'settings',
    how: 'changed',
    part: /^updateChannel$/,
    to: 'beta',
    prerelease: true,
    why: 'a beta or rc build saves its own update channel where the user never chose one (src/shared/build-identity.ts, effectiveUpdateChannel)',
  },
  {
    kind: 'settings',
    how: 'added',
    part: /^statusPins\.\*$/,
    to: true,
    why: `an install that updates keeps every group of the title bar statuses pinned (src/renderer/stores/settingsStore.ts, migrateStatusPins)`,
  },
  { kind: 'settings', how: 'gone', part: /^conductorTools\.canvas$/, why: 'the saved switch of Agent Canvas is taken out, which is always on now (src/renderer/stores/settingsStore.ts, migrateCanvasAlwaysOn)' },
  { kind: 'settings', how: 'gone', part: /^debugMode$/, why: `the switch is gone, and what a file saved for it is left out (${HYDRATE})` },
  newDefault(/^logsView$/, 'chat'),
  newDefault(/^tokenomicsEnabled$/, true),
  newDefault(/^startClaudeInPowerShell$/, false),
  newDefault(/^commandPromptButtons$/, 'send'),
  // The two settings the new version leaves out, which an older version saves again when it runs.
  { kind: 'settings', how: 'added', part: /^debugMode$/, to: false, goingBack: true, why: 'the older version saves its own default of this setting again (its src/renderer/stores/settingsStore.ts, DEFAULT_SETTINGS)' },
  { kind: 'settings', how: 'added', part: /^conductorTools\.canvas$/, to: true, goingBack: true, why: 'the older version saves its own default of this setting again (its src/renderer/stores/settingsStore.ts, DEFAULT_SETTINGS)' },
]

/** The copies of a sign-in the new version takes away at its start, with the live sign-in files of the account each is a copy of. */
export const KEPT_COPIES: readonly KeptCopy[] = [
  ...(['first', 'second'] as const).map((role) => ({
    name: FILE_NAMES.keptSignIn(role),
    role,
    // The first account is the computer's own sign-in: both of its files have to be right.
    live: role === 'first' ? [FILE_NAMES.computerSignIn, FILE_NAMES.signIn(role)] : [FILE_NAMES.signIn(role)],
    by: 'src/main/account-profiles.ts, removeStoredSignInCopies',
  })),
  {
    name: FILE_NAMES.firstRunSignIn,
    role: 'first',
    live: [FILE_NAMES.computerSignIn, FILE_NAMES.signIn('first')],
    by: 'src/main/claude-backup.ts, removeSnapshotSignIns',
  },
]

/** Which code writes a file again with the same values. */
export const SAME_VALUES: ReadonlyArray<{ name: RegExp; why: string }> = [
  {
    name: /^the (first|second) account's kept settings file$/,
    why: 'the copy of an account\'s settings file is made again from the account\'s own file when a session ends (src/main/account-profiles.ts, backupProfileHomeToCanonical and writeCanonicalIdentity): the new version writes it as one line (stripIdentityTokens), and 2.1.x writes the file\'s own bytes',
  },
]

export const ALLOWED_LOG: readonly AllowedLine[] = [
  {
    line: /\[registry\] claude: reconcile not applied \(recovery\)/,
    which: 'old',
    // Back from the new version only, and only for this reason: a damaged or unreadable registry writes the same line.
    step: 2,
    needs: /\[registry\] recovery mode \(newer-schema\)/,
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
