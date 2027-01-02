// WP1 renderer provider core: the RendererProviderDescriptor contract
// (design 7.1). A concrete renderer provider supplies identity/badge metadata,
// setup-step descriptors, provider-specific copy and capability-derived
// actions as provider-neutral requests. Shared Accounts/Setup/Settings
// components consume these view models; they never import a concrete store
// or a provider-specific IPC identifier.
import type { ProviderId, CapabilityKey, CapabilityPlatform, ProviderCapabilities, ProviderInstallation, ScopedCapabilityKey } from '../../../shared/providers'
import { resolveCapability } from '../../../shared/providers'
import { joinNames, type HostSignInWords } from '../../../shared/host-accounts'
import type { ModelControl } from '../../../shared/providers/model-control'
import type { ModeControl } from '../../../shared/providers/mode-control'
import type { ScreenRunning } from '../../../shared/hook-types'
import type { PlanModeWhy, RemoteUsageNotShown } from '../../../shared/types'
import type { ModelRegistry } from '../../../shared/model-registry'
import type { HarnessIcon } from '../../../shared/providers/harness'
import type { RendererConfigForm } from './config-form'
import type { OptionsPart } from './options'
import type { TuiWrap } from '../../lib/smartCopy'

/** A harness's model and effort control as the core holds it
 *  (shared/providers/model-control.ts): read from the registry main hands
 *  the window and a session's record. The core names no store (R1 of the
 *  dependency boundaries), so the record and its patch are left open here:
 *  each harness writes its member over the session's record
 *  (`SessionModelControl`, stores/sessionStore.ts), and the strip, which hands
 *  it that record, reads it back so.
 *
 *  The contract of that one cast (strip/ModelEffortControls.tsx): a harness's
 *  member is always written as `SessionModelControl` and registered here as
 *  it is, and the strip is its only reader. The compiler cannot check the
 *  cast, so a member written over another record shape would pass it and fail
 *  at its first read: the strip's tests mount each harness's real member
 *  (Claude Code's and Codex's) and a made-up third, which would. */
export type RendererModelControl = ModelControl<ModelRegistry, never, unknown>

/** A harness's mode control as the core holds it (shared/providers/mode-control.ts), with the record and its patch left open as
 *  RendererModelControl leaves them: each harness writes its member over the session's record (`SessionModeControl`,
 *  stores/sessionStore.ts), and its readers (the strip's pill, the status subscription) hand it that record. */
export type RendererModeControl = ModeControl<never, unknown>

/** The colours of the app's own palette an assistant's mark and pill can wear: each is `--color-<name>` in styles.css,
 *  defined for light and for dark. */
export const PALETTE_ACCENTS = ['lavender', 'blue', 'sapphire', 'sky', 'teal', 'green', 'yellow', 'peach', 'maroon', 'red', 'mauve', 'pink', 'flamingo', 'rosewater'] as const
export type PaletteAccent = (typeof PALETTE_ACCENTS)[number]

/** The saved setting that switches an assistant on or off, as main's package says the same (ProviderEnablementSpec;
 *  tests/wp1/provider-conformance.test.ts holds both). */
export interface AssistantEnablement {
  /** The setting that holds it: true is on, false is off. */
  readonly settingsKey: string
  /** What no value means: on, or not set up (the person has not said yet whether they use it). */
  readonly absent: 'on' | 'undecided'
  /** The setting that records that they have said, where one does. */
  readonly answeredKey?: string
}

/** What a session card says of a session's model, where the assistant reads it its own way. */
export interface CardModelReading {
  /** The model's name, or null: the pill shows none. */
  readonly name: string | null
  /** The level, or null for none. Absent: the session record's own, once a live reading has confirmed it. The card draws
   *  the levels it has a colour for (components/sidebar/Badges.tsx EFFORT_LEVELS); any other word is not shown. */
  readonly level?: string | null
}

/** One row of a tab's live screen, as the app's one screen reader reports it
 *  (the shape of shared/claude-screen.ts ScreenRow, written here so the core
 *  reaches no provider's own module): its text, and the same text with every
 *  dim cell as a space. */
export interface ProviderScreenRow {
  readonly text: string
  readonly typed: string
  readonly inverse?: string
}

/** What a harness's own plain right press does on its screen, and from which
 *  of its versions (2.1.3-beta.42, #854). One rule reads it
 *  (renderer/utils/terminalInput.ts programPress): where the program already
 *  copies and pastes by itself and draws nothing selected, the app opens no
 *  menu on that click; otherwise it opens it unless the press copied. A
 *  program pastes only the clipboard of the computer it runs on (never another
 *  machine's session), and only on a press with no Ctrl, Alt or Meta held.
 *  It copies with its own selection, which it draws in reverse video. */
export interface ProviderRightPress {
  /** From this version a plain right press with a selection copies it. */
  readonly copiesFrom: string
  /** From this version, on these systems (process.platform), a plain right
   *  press with nothing selected pastes the clipboard. */
  readonly pastes?: { readonly from: string; readonly platforms: readonly string[] }
}

/** #874: how far a harness's own screen moves for one wheel report, while it
 *  tracks the mouse, and from which of its versions that number of rows holds
 *  (not the version that first draws the screen). One rule reads it
 *  (components/terminal/wheelReports.ts): the terminal sends as many reports as
 *  match the rows its own scroll would move for the same event. An older
 *  version is left to the terminal's one report; a version the app has not read
 *  is taken to move this far. */
export interface ProviderWheelScroll {
  readonly rowsPerReport: number
  readonly from: string
}

/** #875: the settings of Settings, General, Terminal, one list, held by
 *  tests/unit/architecture/terminal-feel.test.ts. A new one there goes on one of
 *  these two. These act on a session's start or screen, and each assistant's
 *  package answers for each. */
export const ASSISTANT_TERMINAL_SETTINGS = ['classicTerminalCopyPaste', 'clickableQuestions', 'disableBackgroundTasks', 'startClaudeInPowerShell'] as const
export type AssistantTerminalSetting = (typeof ASSISTANT_TERMINAL_SETTINGS)[number]
/** These the app acts on itself, the same for every assistant's tabs; the font
 *  ones are on Settings, Font (terminalFontSize is the older name of the size,
 *  still saved beside it). */
export const EVERY_TERMINAL_SETTINGS = [
  'cursorStyle', 'cursorBlink', 'gpuRendering', 'fontFamily', 'fontSize', 'lineHeight', 'terminalFontSize',
] as const
/** true: the switch reaches the assistant's sessions. Else what it does
 *  instead, in a few words that follow its name. */
export type TerminalSettingAnswer = true | { readonly instead: string }

/** #875: the line under a Terminal switch: which assistants it reaches, then
 *  what each other one does instead. '' where it reaches every one. */
export function terminalSettingReach(assistants: readonly { readonly name: string; readonly answer: TerminalSettingAnswer }[]): string {
  const reached: string[] = []
  const others: string[] = []
  for (const { name, answer } of assistants) {
    if (answer === true) reached.push(name)
    else others.push(`${name} ${answer.instead}.`)
  }
  if (others.length === 0) return ''
  const only = reached.length ? [`${joinNames(reached)} only.`] : []
  return [...only, ...others].join(' ')
}

export type SetupStepKind = 'detect' | 'install' | 'auth' | 'verify'
export interface SetupStepDescriptor {
  id: string
  kind: SetupStepKind
  title: string
  /** The capability that must resolve enabled for the step to be offered. */
  capability?: CapabilityKey
}

export type RendererAuthMethod = 'browser' | 'device' | 'apiKey'
export interface AuthMethodDescriptor {
  method: RendererAuthMethod
  label: string
  capability: CapabilityKey
}

export interface ProviderCopy {
  enabledSubtitle: string
  cliMissing: string
  cliMissingHint: string
  notSignedIn: string
  signedInHint: string
  /** What its cost figures say of themselves, on the Tokenomics page. Absent: nothing. */
  costNote?: string
}

export interface ProviderActionContext {
  platform: CapabilityPlatform
  capabilities?: Partial<ProviderCapabilities>
  /** Owner-enabled experimental capabilities, provider-scoped (`codex:auth.device`). */
  experimentalEnabled?: readonly ScopedCapabilityKey[]
  installation?: Pick<ProviderInstallation, 'enabled' | 'discoveryState' | 'setupState'>
}

export type ProviderActionKind =
  | 'provider.recheck' | 'provider.install' | 'provider.enable' | 'provider.disable'
  | 'account.add' | 'account.login' | 'account.logout'

/** A provider-neutral request the shared UI can render and dispatch. It
 *  names an operation by kind and provider id; it carries no IPC channel,
 *  no path and no credential. */
export interface ProviderActionRequest {
  kind: ProviderActionKind
  providerId: ProviderId
  label: string
  method?: RendererAuthMethod
  enabled: boolean
  labelExperimental: boolean
  reason?: string
}

/** 2.1.3-beta.42 (#852): for a harness whose resumed conversation can keep
 *  rights of its own, what a start asks about them and what the tab's record
 *  keeps of it, from the record and whether the list of conversations is asked
 *  for. Called once, before the start is issued, so the record holds whatever
 *  becomes of the start. The record is left open here, as the model control's
 *  is: the harness writes its own fields on the session. */
export type ConversationRights = (record: object, list: boolean) => {
  /** What this start's spawn request takes, over the request as built. */
  readonly request: object
  /** What the record keeps. */
  readonly keep: object
}

/** A sign-in of the system that all of an assistant's accounts share. */
export interface SharedSystemSignIn {
  /** The systems (`window.electronPlatform`) it is so on. */
  readonly platforms: readonly string[]
  /** What the Accounts page says under its reviewer line there. */
  readonly reviewsUse: string
  /** What is said there once an earlier reviewer choice has been cleared. */
  readonly reviewerCleared: string
}

export interface RendererProviderDescriptor {
  readonly id: ProviderId
  readonly displayName: string
  /** The name the app's pages write it by, where that is not displayName: the name main's package gives it. Absent:
   *  displayName. (provider-names.ts assistantName reads the two.) */
  readonly pageName?: string
  readonly shortName: string
  readonly maturity: 'stable' | 'beta'
  /** The colour of its mark and its pill, one of the app's palette, so light and dark both hold it. */
  readonly accentToken: PaletteAccent
  /** The harness's mark as data: a viewBox and a list of SVG paths
   *  (HarnessIcon). Every mark the window draws for the harness (the pill, the
   *  account's mark, the glyph beside a name) is drawn from it, and a harness
   *  with none draws the neutral mark. */
  readonly icon?: HarnessIcon
  readonly copy: ProviderCopy
  readonly setupSteps: readonly SetupStepDescriptor[]
  /** Its switch: whether the window takes it as on, off or not set up. */
  readonly enablement: AssistantEnablement
  /** While it is off or not set up, a terminal only config of it is held too. Absent: such a config still starts (it
   *  runs a plain shell and nothing of the assistant). */
  readonly offHoldsTerminalConfigs?: true
  /** The session header wears its mark before a session's name. Absent: it does. */
  readonly headerMark?: false
  /** The Status line tab says that its settings apply to this assistant's sessions too, while it is in use or one of
   *  its sessions is in front. */
  readonly statusLineNote?: true
  /** How a session card names the model and level of a session of it: from the registry main hands the window and the
   *  session's record (left open, as for RendererModelControl). A terminal only tab is not asked. Absent: the model as
   *  the record holds it, and the level once a live reading has confirmed it. */
  readonly cardModel?: (registry: ModelRegistry, record: object) => CardModelReading
  readonly authMethods: readonly AuthMethodDescriptor[]
  /** An account signs in on this computer in a
   *  tab main starts the CLI in, so the add-account and re-auth tabs ask main
   *  to (pty:spawn's localAccountSignIn) and the user then only signs in,
   *  when the CLI asks or with its own sign-in command (signInBanner.ts
   *  signInTabStartsClaude). Main asks its own registry the same
   *  (SessionProvider.localSignInTab). Absent: such a tab is a plain shell. */
  readonly localSignInTab?: true
  /** 2.1.3-beta.45: from how many accounts on this computer a too old program is too old for use: below that nothing
   *  the person does needs the newer version (Claude Code's floor holds for running more than one account). Absent: the
   *  floor holds for any use. */
  readonly versionFloorFromAccounts?: number
  /** 2.1.3-beta.25 phase 2: a session of this provider
   *  on another machine runs through the session helper there only, never on
   *  the usual SSH path, so never under tmux (session-persistence.ts asks
   *  this at restore). Main asks its own registry the same
   *  (ProviderRemoteLaunch.helperOnly). Absent: the usual path is open to it. */
  readonly remoteHelperOnly?: true
  /** What the tab's record notes of main's answer to a start: `launched` is what this run was started with (absent:
   *  nothing was started, or nothing is told), its CLI's version and the words the package's launchedChoice gave.
   *  Not asked for a session that was kept. Absent: nothing is noted. */
  readonly startedRecord?: (start: { readonly launched: ({ readonly cliVersion?: string } & Readonly<Record<string, unknown>>) | undefined; readonly nothingStarted: boolean; readonly onMachine: boolean }) => object
  /** #852: absent, its resumed conversations take what the launch names. */
  readonly conversationRights?: ConversationRights
  /** #852: what a tab restored from a saved record comes back with of the above. */
  readonly restoredRights?: (record: object) => object
  /** 2.1.3-beta.42 (PARI42 PR 4, D28 and D40): its launch on another machine can open the CLI's own list of conversations for a
   *  pick (Restart and pick a conversation), as main's package says the same: its remote launch's `resumeArgs` for a pick are not
   *  empty (tests/wp1/provider-conformance.test.ts holds both). The Restart warning offers the choice on a tab on a machine for a
   *  harness that says so, whether or not its machine keeps the session (a Restart ends the CLI there first). Absent: none is
   *  offered there. */
  readonly remoteConversationList?: true
  /** 2.1.3-beta.25 plan phase 4, fix round 1: how a sentence says a sign-in
   *  of its accounts on another machine (shared/host-accounts.ts). Absent:
   *  Claude Code's words (utils/hostAccounts.ts DEFAULT_HOST_SIGN_IN_WORDS). */
  readonly remoteSignInWords?: HostSignInWords
  // -- How a tab is tied to its account. Every member is absent for an
  // assistant whose accounts are in the app's account list, with no name of
  // its own for a sign-in, no command, no sign-in shared with the system and
  // a Restart that goes on with the conversation.
  /** Its accounts are this computer's account profiles: a tab names the one
   *  it runs on by the profile's id (`profileId`), told by the email its
   *  status line reports, here and on a machine (main's package says the
   *  same of machines: RemoteAccounts.accountOption). Absent: a tab names an
   *  account of the app's account list (`providerAccountId`). There is one list
   *  of account profiles and a profile names no assistant, so one package alone
   *  may say this. Another package that keeps its accounts itself (main's
   *  accountsManagedBy 'package') has no answer here yet: the window reads its
   *  accounts as the app's list. */
  readonly accountProfiles?: true
  /** What its sign-in in a browser is called, where it has a name of its own. */
  readonly browserSignInName?: string
  /** The command that signs in to the program's own home in a terminal. */
  readonly homeSignInCommand?: string
  /** The command typed into a running tab of it to sign it in. */
  readonly sessionSignInCommand?: string
  /** Where all its accounts share one sign-in of the system, so no second one
   *  can be added or reviewed with there. */
  readonly sharedSystemSignIn?: SharedSystemSignIn
  /** A plain Restart of a tab of it opens its list of conversations. */
  readonly restartOpensConversationList?: true
  /** A tab of it carries the account's own report of its usage
   *  (`allowanceReported`, `allowanceCredits`): once that has come, a window
   *  it left out is not coming, and the account's credits are shown. */
  readonly accountUsageReport?: true
  /** Its own words for the note a tab on another machine shows in place of the
   *  limits it cannot show, where the shared ones do not hold for it. */
  readonly remoteUsageWords?: Readonly<Record<RemoteUsageNotShown, { label: string; title: string }>>
  /** The version of its CLI a machine's last Check found, read from the
   *  machine's record (shared/remote-machines.ts RemoteMachineView), which is
   *  left open here. */
  readonly machineCliVersion?: (machine: object) => string | undefined
  /** The harness's rule for its own notice that it installed
   *  an update which applies once it is started again, read from the tab's
   *  live screen (Claude Code's footer "Update installed ... restart to
   *  apply": shared/claude-screen.ts claudeUpdateInstalled). While it reads
   *  true, the status line's one Restart says an update is waiting
   *  (2.1.3-beta.34, Restart session v2), on every kind of tab. Absent: the
   *  harness has no such notice (Codex's asks for an install first, which a
   *  restart does not do); its update is read from versions instead. */
  readonly updateInstalledOnScreen?: (lines: readonly ProviderScreenRow[] | null | undefined) => boolean
  /** 2.1.3-beta.34 (Restart session v2, D3): what the harness's screen says it
   *  runs, which a restart ends (the warning's chip: `total`). null: its prompt
   *  is not on this screen, so a count the app holds stands. undefined: a
   *  question or a menu stands in the prompt's place, so the program is there
   *  and the count stands too. Absent: none is read. */
  readonly backgroundTasksOnScreen?: (lines: readonly ProviderScreenRow[] | null | undefined) => ScreenRunning | null | undefined
  /** The harness's events list what it keeps running only when a turn or an
   *  agent ends, and its screen counts it at any moment: read for every open
   *  tab (stores/activeStore.ts readTabScreen), a turn on or not, it raises and
   *  lowers the count, and where it says its own total (`whole`) that is the
   *  number. Absent: the events alone say it (or runningFromScreenOnly). */
  readonly screenCountsRunning?: true
  /** 2.1.3-beta.44: the harness's events list nothing of what it keeps
   *  running, so its screen's count is the count: read for every open tab
   *  (stores/activeStore.ts readTabScreen), it raises and lowers, and the
   *  session works while it is above none. Absent: its events say it, and the
   *  screen only lowers a count of a turn that has ended. */
  readonly runningFromScreenOnly?: true
  /** 2.1.3-beta.44: what the harness calls a shell it keeps running, one of
   *  them; the card's count says it so. Absent: a shell. */
  readonly shellCalled?: string
  /** 2.1.3-beta.44: what the harness's screen says of the session and the app
   *  keeps on its record (its footer's model, level and mode), read for every
   *  open tab (stores/activeStore.ts readTabScreen): the patch for the record,
   *  or null where nothing new is read. Absent: the harness says these
   *  elsewhere. */
  readonly footerShown?: (lines: readonly ProviderScreenRow[], sessionId: string, record: object) => object | null
  /** QWARN40: whether the harness's screen (and its window title, where it
   *  keeps one) shows a turn running. The close dialog and the Restart warning
   *  say "working" by it (renderer/lib/sessionSign.ts), where nothing in the
   *  app sets a session's status to working. Absent: the harness has no such
   *  rule, and output moving says it. `silentAtLimit`: the account ran out and
   *  the session has been neither heard nor printed for a minute, so a row that
   *  only says it waits for agents was left there and is no turn. */
  readonly turnOnScreen?: (lines: readonly ProviderScreenRow[] | null | undefined, title: string | null, silentAtLimit?: boolean) => boolean
  /** #854: what the harness's own plain right press does (ProviderRightPress).
   *  Absent: it does neither, and the app's right click is as before. */
  readonly rightPress?: ProviderRightPress
  /** #874: see ProviderWheelScroll. Absent: one report a wheel event, as the
   *  terminal sends by itself. */
  readonly wheelScroll?: ProviderWheelScroll
  /** #854 (ADR-069): the keys, held with Ctrl and in lowercase, that the harness
   *  copies on besides Ctrl+C. A copy it sends to the terminal
   *  is taken just after one (shared/program-clipboard.ts). */
  readonly copyKeys?: readonly string[]
  /** #875: for each Terminal setting that acts on a session's start or screen,
   *  whether it reaches this harness's sessions and, if not, what the harness
   *  does instead. The Settings page says it under the switch where an
   *  assistant in use is not reached. */
  readonly terminalSettings: Readonly<Record<AssistantTerminalSetting, TerminalSettingAnswer>>
  /** 2.1.3-beta.38 (lane PICKM38, ADR-053): the harness's models and levels,
   *  and how a pick of either is applied: the status strip's Model and Effort
   *  controls (components/strip/ModelEffortControls.tsx) read this alone.
   *  Absent: the strip shows neither control. */
  readonly modelControl?: RendererModelControl
  /** 2.1.3-beta.42 (#847): the mode the session really runs in and how it is changed: the status strip's one mode pill
   *  (components/strip/ModeControl.tsx) reads this alone. Absent: the strip shows no pill. */
  readonly modeControl?: RendererModeControl
  /** Where this harness's own options are on a config and a saved tab
   *  (providers/core/options.ts). Absent: its entry of `harnessOptions`. */
  readonly options?: OptionsPart
  /** The app's logs know which conversation a tab of it holds (logsdb.getResumeTarget), so a save before a quit asks them.
   *  Absent: they are not asked. */
  readonly boundByLogs?: true
  /** Its sessions on this computer run on the console host the app ships (main's package starts them so), not the one
   *  built into Windows, so the terminal puts a redraw after a resize back where it was (terminal/consoleRepaint.ts). */
  readonly shipsOwnConsole?: true
  /** How its program breaks a long line itself (lib/smartCopy.ts), which every copy of a tab of it reads. Absent: a copy
   *  is as the terminal holds it. */
  readonly copyWrap?: TuiWrap
  /** What the harness listens for in the window: called once, from the app's start (App.tsx), and armed once
   *  however often it is called. Absent: nothing. */
  readonly windowHost?: () => void
  /** The status strip's Compact on a tab of it: typed where the harness takes a command, answering with what was in
   *  the way, or null when it was sent; a promise where another process types it. Absent: the strip has no Compact. */
  readonly compact?: (sessionId: string) => string | null | Promise<string | null>
  /** What a hover says of one of the short notes the harness gives. Absent: the note itself. */
  readonly noteTitle?: (note: string) => string
  /** What the note above a tab says of a start that was asked for Plan mode and could not be put in it (main's
   *  pty:planModeNote). Absent: main sends none for it. */
  readonly planModeNote?: (why: PlanModeWhy) => string
  /** 2.1.3-beta.39 (the config editor): the harness's own part of the config
   *  editor (components/ConfigEditor.tsx): the rows of its options as data, the
   *  fields no row sets, and the rules its effort and extra arguments are held
   *  to. Absent: the editor draws it no tab. */
  readonly configForm?: RendererConfigForm
  /** A plain function (safe to pass as a prop); never depends on `this`. */
  readonly actions: (ctx: ProviderActionContext) => readonly ProviderActionRequest[]
}

/** The one capability-derived action rule every descriptor shares, so a
 *  provider cannot offer an action its declared capabilities do not back. */
export function defaultProviderActions(d: RendererProviderDescriptor, ctx: ProviderActionContext): ProviderActionRequest[] {
  const out: ProviderActionRequest[] = []
  const res = (key: CapabilityKey) => resolveCapability(ctx.capabilities, key, { providerId: d.id, platform: ctx.platform, experimentalEnabled: ctx.experimentalEnabled })
  const enabled = ctx.installation?.enabled !== false
  out.push({ kind: enabled ? 'provider.disable' : 'provider.enable', providerId: d.id, label: enabled ? `Turn ${d.shortName} off` : `Turn ${d.shortName} on`, enabled: true, labelExperimental: false })
  const discovery = res('cli.discovery')
  out.push({ kind: 'provider.recheck', providerId: d.id, label: `Re-check the ${d.shortName} CLI`, enabled: discovery.enabled, labelExperimental: discovery.labelExperimental, reason: discovery.reason })
  if (ctx.installation?.discoveryState === 'missing' || ctx.installation?.setupState === 'needs-install') {
    const install = res('install.recipes')
    out.push({ kind: 'provider.install', providerId: d.id, label: `Install the ${d.shortName} CLI`, enabled: install.enabled, labelExperimental: install.labelExperimental, reason: install.reason })
  }
  for (const m of d.authMethods) {
    const r = res(m.capability)
    out.push({ kind: 'account.login', providerId: d.id, method: m.method, label: m.label, enabled: r.enabled, labelExperimental: r.labelExperimental, reason: r.reason })
  }
  const logout = res('auth.logout')
  out.push({ kind: 'account.logout', providerId: d.id, label: 'Sign out', enabled: logout.enabled, labelExperimental: logout.labelExperimental, reason: logout.reason })
  return out
}
