// Claude renderer provider package: public entry point (WP1, design 7.1).
// Descriptor and copy only; every action is a provider-neutral request.
import type { CardModelReading, RendererProviderDescriptor } from '../core'
import { defaultProviderActions } from '../core'
import type { Session } from '../../stores/sessionStore'
import type { ModelRegistry } from '../../../shared/model-registry'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { shortModelName } from './cli-options'
import { setupClaudeMarkerHost, typeAtClaudePrompt } from './prompt'
import { claudeRunningOnScreen, claudeTurnOnScreen, claudeUpdateInstalled } from '../../../shared/claude-screen'
import { claudeModelControl } from './model-control'
import { claudeConfigForm } from './config-form'
import { claudeOptionsPart } from './options'
import { CLAUDE_CODE_WRAP } from '../../lib/smartCopy'

/** Review finding 23 (2.1.3-beta.33 lane SB): a session card names a Claude Code session's model from its first draw as
 *  the status strip names it (the registry's label, so the alias "fable" reads "Fable 5"), not the raw alias it was
 *  started with; "default" names no model, and the pill is its logo alone. The level is the record's own. */
function cardModelOf(registry: ModelRegistry, session: Session): CardModelReading {
  const reading = session.modelName ?? session.model ?? undefined
  const name = reading ? shortModelName(reading, registry) : reading
  return { name: name && name !== 'default' ? name : null }
}

export const claudeDescriptor: RendererProviderDescriptor = {
  id: 'claude',
  displayName: 'Claude Code',
  shortName: 'Claude',
  maturity: 'stable',
  accentToken: 'peach',
  // Main's package says the same (providers/claude/enablement.ts): on unless it is switched off.
  enablement: { settingsKey: 'claudeEnabled', absent: 'on' },
  // Its session headers stay unmarked (the approved Ask Conductor provider mockup).
  headerMark: false,
  cardModel: (registry, record) => cardModelOf(registry, record as Session),
  // The harness's mark as data (HarnessIcon): every mark the window draws for Claude Code is drawn from it.
  icon: {
    viewBox: '0 0 24 24',
    strokeWidth: 2.5,
    paths: ['M12 2v8.5M12 13.5V22M2 12h8.5M13.5 12H22M4.93 4.93l6.01 6.01M13.06 13.06l6.01 6.01M19.07 4.93l-6.01 6.01M10.94 13.06l-6.01 6.01'],
  },
  copy: {
    enabledSubtitle: 'Anthropic’s Claude Code CLI, run in your own terminal sessions with per-account isolation.',
    cliMissing: 'We couldn’t find the Claude Code CLI',
    cliMissingHint: 'Install it from Anthropic’s official instructions, then re-check.',
    notSignedIn: 'Not signed in yet',
    signedInHint: 'Signed in through the Claude Code CLI itself; the Conductor never sees your password.',
  },
  setupSteps: [
    { id: 'detect', kind: 'detect', title: 'Find the Claude Code CLI', capability: 'cli.discovery' },
    { id: 'install', kind: 'install', title: 'Install or update the CLI', capability: 'install.recipes' },
    { id: 'auth', kind: 'auth', title: 'Sign in', capability: 'auth.browser' },
    { id: 'verify', kind: 'verify', title: 'Check the connection', capability: 'auth.status' },
  ],
  authMethods: [
    { method: 'browser', label: 'Sign in with Claude Code', capability: 'auth.browser' },
  ],
  // Main starts Claude Code in a sign-in tab, so
  // the user only signs in, when it asks or with /login.
  localSignInTab: true,
  // Main's floor is that of the managed launch, which is how a second account runs.
  versionFloorFromAccounts: 2,
  // 2.1.3-beta.42 (PARI42 PR 4, D28): on another machine its launch opens its own list for a pick (main's package: resumeArgs).
  remoteConversationList: true,
  // #875: the four Terminal switches reach its sessions (main's package reads each one at a launch).
  terminalSettings: {
    classicTerminalCopyPaste: true,
    clickableQuestions: true,
    disableBackgroundTasks: true,
    startClaudeInPowerShell: true,
  },
  // Claude Code's footer says "Update installed ... restart to
  // apply" once it has updated itself; 2.1.3-beta.34 (Restart session v2):
  // the status line's one Restart then says the update is waiting, on every
  // kind of tab, and its warning counts the background tasks a restart ends.
  updateInstalledOnScreen: claudeUpdateInstalled,
  backgroundTasksOnScreen: claudeRunningOnScreen,
  // Its footer counts what it keeps running while a turn is on too, what that turn started with it: read for every open
  // tab, so the card says its number.
  screenCountsRunning: true,
  // QWARN40: a turn running on its screen, which the close dialog lists and the Restart warning says.
  turnOnScreen: (lines, _title, silentAtLimit) => claudeTurnOnScreen(lines, silentAtLimit),
  // Its accounts are the app's account profiles, each told by the email its status line reports, and typed /login signs a
  // running tab in.
  accountProfiles: true,
  sessionSignInCommand: '/login',
  // On macOS its sign-in is the system's Keychain's one, whatever folder an account has.
  sharedSystemSignIn: {
    platforms: ['darwin'],
    reviewsUse: 'Claude reviews on macOS use your normal Claude sign-in.',
    reviewerCleared: 'Your earlier Claude reviewer was cleared: on macOS only the normal Claude sign-in can be the Claude reviewer.',
  },
  restartOpensConversationList: true,
  machineCliVersion: (machine) => (machine as Partial<RemoteMachineView>).claudeVersion,
  // 2.1.3-beta.38 (lane PICKM38): the status strip's Model and Effort: the
  // registry's models and levels, each pick typed as /model or /effort at
  // Claude Code's ready prompt, as the Model pill typed them.
  modelControl: claudeModelControl,
  // 2.1.3-beta.39 (the config editor): Claude Code's options, permissions and rows.
  options: claudeOptionsPart,
  boundByLogs: true,
  copyWrap: CLAUDE_CODE_WRAP,
  // A canvas marker into a Claude Code session is typed only at its ready, empty prompt, read from that session's
  // terminal in the window: main asks, and this answers (./prompt.ts).
  windowHost: setupClaudeMarkerHost,
  // Compact types its line into Claude Code only at its ready, empty prompt; otherwise nothing is typed and the
  // strip says why.
  compact: (sessionId) => {
    const typing = typeAtClaudePrompt(sessionId, '/compact')
    return typing.typed ? null : (typing.reason ?? null)
  },
  configForm: claudeConfigForm,
  actions: (ctx) => defaultProviderActions(claudeDescriptor, ctx),
}
