/**
 * Remote step 1 (2.1.3-beta.17, plan section A2; ADR-030 S24 and S25): the
 * Linux machines a user adds on the Machines page, as the renderer sees them.
 * Nothing here names a path on this computer, a process id or a credential.
 */
import type { MachineKind } from './machine-kinds'
import type { MachineReasonCode } from './machine-reason-words'
import type { MachineToolsReading } from './machine-tools'

/** The setting (Settings, General, under Terminal; Windows; off unless saved true). */
export const REMOTE_SESSIONS_SETTING = 'remoteSessionsThroughHelper'

/** The switch's description (Settings, General, under Terminal): what goes
 *  through the helper, and each thing such a tab does not have yet (plan
 *  finding 6; 2.1.3-beta.18 section 3.2: its status line, hooks and the
 *  Conductor's tools go through the helper too; 2.1.3-beta.19: arm64
 *  machines, the account and its limits, and SSH Persistent tabs kept until
 *  they are ended; 2.1.3-beta.20 sections 3 and 5: the tab runs on its
 *  config's account, signed in on that machine, and Switch Account moves
 *  it; 2.1.3-beta.25, aicc_planning#475: only a Check removes the settings
 *  a quit left, and names them; aicc_planning#481 phase 3: what a Codex
 *  config has there, and from phase 5 its account name, its limits by
 *  model while this computer has a current reading of its account, and
 *  image paste too). Short paragraphs, one blank line apart (the Settings
 *  page shows them with whitespace-pre-line; 2.1.3-beta.19 release smoke):
 *  which tabs go through, what goes through with them, SSH against SSH
 *  Persistent, and what the preview does not take yet. */
export const REMOTE_SWITCH_TEXT = [
  'Preview, off by default. A Claude Code tab whose saved config signs in by key or with its saved password, with no container, to a Linux, Mac or Windows machine you added and checked on the Machines page, runs through the session helper there: nothing is typed into the host\'s shell to set it up or start it, and a dropped connection comes back within two minutes with what you missed. Its post-connect command runs first, in the machine\'s login shell in your home folder, and Claude Code then starts in the session\'s folder with what the command exported; where the command fails or you stop it with Ctrl-C, Claude Code is not started and the tab leaves you at your shell there (end a command that can fail for a harmless reason with ; true). A sudo the command calls by that name is answered with the config\'s saved sudo password through the helper, once, never typed into the terminal; a sudo that asks after that (a wrong saved password, or a second sudo on a machine that asks for every one) asks in the terminal. A post-connect command that opens a shell or a session of its own (su, sudo -i, ssh, a tmux attach and the like), one on a Linux machine or a Mac whose login shell is outside the sh family (bash, zsh, sh, dash, ksh, mksh, ash or yash), or one whose config saves a sudo password while the command calls no sudo by that name (its sudo is inside a script, or called by its full path (/usr/bin/sudo)) keeps the usual SSH path, which starts Claude Code inside a shell the command opened and types the saved sudo password at any sudo prompt.',
  'Its status line, its hooks (the attention mark, the Watchdog) and the Conductor\'s tools (the Agent Canvas, the browser, and image paste and Snap) go through the helper too, and no address or token of this computer is sent to the host: the session\'s own settings go in ~/.aicc on that machine and are removed when its session ends; ones left by quitting the app or by a dropped connection are removed at the next Check on the Machines page, and its message says how many sessions\' files it removed. A config that names an account starts on that account\'s sign-in on that machine (its own sign-in there, or the machine\'s own sign-in when that is the same account) and starts nothing until that account is signed in there: sign it in on that machine from the machine\'s card on the Machines page. Switch Account moves the tab to another account, with its conversation; a config with no account starts on the machine\'s own sign-in. Its status line names the account the tab runs on, and shows the weekly limits by model and extra usage when this computer holds that account and has a current reading for it; otherwise it says not available. Prompt buttons and broadcast type into it as into any Claude Code tab.',
  'A tab whose Connection is SSH ends its session when you close it or quit, and Restart on such a tab carries on with the conversation it was on (a tab you close and open again starts a new one: type /resume there to pick the earlier one up). An SSH Persistent tab (the default for a config that never chose a Connection) runs through the helper too. On a machine whose logind does not end your processes when you log out, it is kept there until you end it: close it and choose Leave running, quit the app or update it, and the next start brings it back where it was; End, in its tab\'s close question or on the Machines page, ends it. On a machine whose logind ends them, it is not kept (its card says so): it ends when you close it, quit or lose the connection, and its next start carries on with its conversation. On one whose logind gave the Check no answer, it keeps the usual SSH path, and a Codex session there is not kept. A config with a session still under tmux keeps the usual SSH path until that session is ended. A Terminal only tab, and the partner terminal beside any SSH tab (on the machine itself, also for a container config), go through the helper on such a machine too, whatever their Connection, and end when you close them: the machine\'s login shell, in your home folder (a partner: in the session\'s folder), with nothing typed into it. A Terminal only tab\'s post-connect command runs first in that login shell and leaves you at the shell after it; one whose config runs in a container enters it after that command (the container\'s own sudo answered the same way), and when you leave the container a line says you are back on the machine, at your shell there. Such a tab keeps the usual SSH path where the machine\'s login shell is not of the sh family (bash, zsh, sh, dash, ksh, mksh, ash or yash), or where it has a post-connect command and its config saves a sudo password while neither that command nor its container entry calls sudo by that name. A config whose Runtime settings the app does not accept (a container name or folder it refuses) keeps the usual SSH path for any tab, which refuses it and says why.',
  'Not through the helper yet: a Claude Code or Codex session in a container (Claude Code keeps the usual SSH path, and a Codex session starts nothing and says what to change), and a code review on any machine but a Linux x86-64 one (a Codex review asked for from a Claude Code tab through the helper, and a Claude review asked for from a Codex session there, run on the machine, on Linux x86-64 so far). On a Windows machine a post-connect command runs in its SSH shell, the few the session helper cannot run there keep the usual SSH path and say why, and its card says whether SSH Persistent tabs are kept there. A config that keeps a password signs in with it through the helper too: the app answers ssh\'s own password prompt for that machine, once for each connection, and only on a host key this computer already knows (open an SSH tab to it once with the setting off, to accept its key). It keeps the usual SSH path (a Codex config starts nothing) where the app cannot do that: the app\'s folder has a letter outside plain ASCII in its name and Windows keeps no plain short name for it, or this computer\'s ssh is older than OpenSSH 8.4. In those two cases nothing is asked, a key\'s passphrase included: use a key with no passphrase, or one the ssh agent holds. A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check. A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove on the Machines page or open a tab there; tick Keep to have the app hold it in memory for the rest of the run, so a reconnect can use it. A Codex config runs through the helper only, on its Codex account signed in on the machine (with no account, on the machine\'s own Codex sign-in), with its post-connect command first as for Claude Code, its terminal, its conversation across Restart, the Conductor\'s tools, its hooks, its status line, the Watchdog, prompt buttons and broadcast, Compact, the model pill, Plan mode, its account name, the limits by model of its Codex account while this computer has a current reading of that account, and image paste and Snap; where the helper cannot take it, nothing starts and the tab says what to change. Every other SSH tab, and every new Claude Code or terminal tab while this is off, runs the usual way. Applies to tabs opened after the change.',
].join('\n\n')

/** Which tabs go through the helper, and why another does not (plan finding
 *  5; 2.1.3-beta.19 section 1.2: SSH Persistent too, until it is ended), how
 *  accounts sign in on a machine, and what the preview still lacks. Until
 *  2.1.3-beta.22 each checked machine's card said it, and each card said how
 *  accounts sign in there; from 2.1.3-beta.23 (aicc_planning#464) the
 *  section says it once, behind How remote tabs work beside its title. */
export const REMOTE_ROUTE_POINTS: readonly string[] = [
  'A Claude Code or Codex config that signs in by key or with its saved password, with no container, runs its tabs through the session helper on a checked machine. Its post-connect command runs first in the machine\'s login shell, and the assistant then starts in the session\'s folder; where the command fails or is stopped, the tab leaves you at your shell there (end a command that can fail for a harmless reason with ; true). A command that opens a shell or a session of its own (su, sudo -i, ssh, a tmux attach and the like) keeps the usual SSH path for Claude Code, and starts nothing for Codex.',
  'A Terminal only tab (one whose config runs in a container too: it enters the container after its post-connect command, and a line says when you are back on the machine), and the partner terminal beside any SSH tab (on the machine itself, also for a container config), go through it too on the same sign-in, and end when you close them. A Terminal only tab\'s post-connect command runs first in the machine\'s login shell too. A sudo a post-connect command calls by that name, and a container\'s own sudo, are answered with the config\'s saved sudo password, once; a sudo that asks after that asks in the terminal. Any tab\'s post-connect command keeps the usual SSH path when that shell is not of the sh family (bash, zsh, sh, dash, ksh, mksh, ash or yash), or when its config saves a sudo password while the command calls no sudo by that name (its sudo is inside a script, or called by its full path (/usr/bin/sudo)). A Codex session, which has no usual path, starts nothing on a shell outside the sh family and says what to change; with a sudo not called by name it goes through the helper all the same, and that sudo asks in the terminal.',
  'With Connection set to SSH it ends when you close it. SSH Persistent (the default for a config that never chose) runs until you end it: close it and choose Leave running, quit the app, or lose the connection, and it waits there for you. Not on a machine whose logind ends your processes when you log out (its card says SSH Persistent tabs are not kept there): it ends when you close it, quit or lose the connection, and its next start carries on with its conversation. On one whose logind gave the Check no answer, it keeps the usual SSH path, and a Codex session there is not kept.',
  'A config with a session still under tmux keeps the usual SSH path until that session is ended.',
  'Each account signs in once on a machine, by its own CLI\'s sign-in (Claude Code\'s, or Codex\'s device code, which you approve in a browser), and stays signed in there. Remote Control works for Claude Code.',
  'Not through the helper yet: a Claude Code or Codex session in a container (Claude Code keeps the usual SSH path, and a Codex session starts nothing and says what to change), and a code review on any machine but a Linux x86-64 one (a Codex review asked for from a Claude Code tab through the helper, and a Claude review asked for from a Codex session there, run on the machine, on Linux x86-64 so far). On a Windows machine a post-connect command runs in its SSH shell, the few the session helper cannot run there keep the usual SSH path and say why, and its card says whether SSH Persistent tabs are kept there. A config that keeps a password signs in with it through the helper too: the app answers ssh\'s own password prompt for that machine, once for each connection, and only on a host key this computer already knows (open an SSH tab to it once with the setting off, to accept its key). It keeps the usual SSH path (a Codex config starts nothing) where the app cannot do that: the app\'s folder has a letter outside plain ASCII in its name and Windows keeps no plain short name for it, or this computer\'s ssh is older than OpenSSH 8.4. In those two cases nothing is asked, a key\'s passphrase included: use a key with no passphrase, or one the ssh agent holds. A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check. A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove on the Machines page or open a tab there; tick Keep to have the app hold it in memory for the rest of the run, so a reconnect can use it.',
  'A Codex config runs through the helper only, on its Codex account signed in on the machine (with no account, on the machine\'s own Codex sign-in): where the helper cannot take it, nothing starts and the tab says what to change.',
]

/** A machine's card reads not checked, with this line, while the machine
 *  holds another session helper file than this build of the app carries
 *  (after an update): a new tab there takes the usual path until Check
 *  installs this one, and a tab whose session the helper keeps there starts
 *  nothing and names that step (2.1.3-beta.19 section 1.2). The file is
 *  compared by its SHA-256, so it can differ under the same version number
 *  (2.1.3-beta.18 to beta.19: 0.1.0 both), and the line never
 *  says another version (nor a newer one: an older app can carry it too). */
export const REMOTE_OTHER_HELPER = 'this build of the app carries a different session helper file; press Check to install it; until then a new tab there takes the usual SSH path, and a tab whose session the helper keeps there opens again after that Check and a Restart'

/** 2.1.3-beta.29 (plan decision D7): the card's line for a machine of a host
 *  table row with no vendor CLI build (no row of the table is one while the
 *  32-bit ARM Linux row is on HOLD: plan step L5.11) where its Check found
 *  neither CLI. Such a machine passes its Check on the helper's
 *  self-test; only plain terminals run through the helper there, and none is
 *  kept (machines.ts views). */
export const REMOTE_NO_CLI_NOTE = 'Claude Code and Codex have no build for this system. Terminal only tabs and the partner terminal run through the session helper here, and end when their tab closes.'

/** 2.1.3-beta.30 (plan step L5.8; planning #531): the card's line for a
 *  machine whose last Check passed but found no Claude Code on the PATH of
 *  its login shell (another assistant there passed it). Its Claude Code tabs
 *  do not go through the session helper (a tab takes the usual SSH path, or
 *  starts nothing and says so on the tab where only the helper may take
 *  it); the owner's rule: a fallback says why on the tab or on the card. */
export const REMOTE_NO_CLAUDE_NOTE = 'Its last Check found no Claude Code on the PATH of its login shell, so Claude Code tabs here do not go through the session helper. Press Check once it is there.'
/** 2.1.3-beta.30 (screens S3 and S5): where the app's folder is on a
 *  machine, in the words its card and its answers use: under the local
 *  application data folder on a Windows machine, ~/.aicc on any other. */
export function remoteAiccFolder(windows: boolean): string {
  return windows ? 'AppData\\Local\\aicc' : '~/.aicc'
}

/** The same line on a Windows machine, which has no login shell: its probe
 *  looks on the logon's Path and in the usual install folders. */
export const REMOTE_NO_CLAUDE_NOTE_WINDOWS = 'Its last Check found no Claude Code on its Path or in the usual places, so Claude Code tabs here do not go through the session helper. Press Check once it is there.'

/**
 * 2.1.3-beta.38 (the remote cutover, lane CUT38): what each reason a remote
 * tab's route gives does to the tab (main's remote-helper/route.ts
 * ROUTE_WHY has one key for each, and words for the log). One class each:
 *
 * - `machine`: the machine (or the config's saved password) is not ready.
 *   Nothing starts, and the tab says the state and the one action that
 *   mends it.
 * - `helper`: once a reason the tab went the old way; from the cutover it
 *   goes through the session helper all the same, and the difference is a
 *   known issue with its workaround in the Feature Guide. No rule gives it.
 * - `refused`: the old path refuses it too. Nothing starts.
 * - `notYet`: a shape the session helper cannot run yet, or a session that
 *   already runs under tmux. It starts on the old path, as before the
 *   cutover, with no switch and no choice, and says so on the tab every
 *   time. `lift` names the lane that moves it to the helper. The list can
 *   only shrink; the old path's deletion waits until it is empty.
 *
 * A tab the helper keeps, and a tab of an assistant that runs on other
 * machines through the helper only, start nothing for every reason.
 */
export type RemoteRouteClass = 'machine' | 'helper' | 'refused' | 'notYet'

export interface RemoteRouteReasonRow {
  class: RemoteRouteClass
  /** A `notYet` reason's lift: the lane, then what it builds. */
  lift?: string
}

export const REMOTE_ROUTE_REASONS = Object.freeze({
  notAdded: { class: 'machine' },
  notChecked: { class: 'machine' },
  cleanUpUnknown: { class: 'machine' },
  noHelper: { class: 'machine' },
  oldHelper: { class: 'machine' },
  passwordSaved: { class: 'machine' },
  windowsShell: { class: 'machine' },
  launch: { class: 'machine' },
  sudoNotByName: { class: 'helper' },
  windowsSudo: { class: 'helper' },
  cleanUpUnread: { class: 'helper' },
  containerUnread: { class: 'refused' },
  container: { class: 'notYet', lift: 'CONT: a CLI tab in a container through the session helper' },
  windowsContainer: { class: 'notYet', lift: 'CONT: a container entry on a Windows machine' },
  postCommandShell: { class: 'notYet', lift: 'SHELL: a post-connect command in a login shell outside the sh family' },
  windowsPostCommandShell: { class: 'notYet', lift: 'WINPC: a post-connect command in any Windows ssh shell' },
  windowsGitBashCli: { class: 'notYet', lift: 'WINPC: the session helper starts the CLI after a Git Bash command itself' },
  windowsCmdLine: { class: 'notYet', lift: 'WINPC: a cmd.exe command that takes the rest of its line' },
  windowsCmdPercent: { class: 'notYet', lift: 'WINPC: a cmd.exe command with % expanded as typed' },
  postCommandOpens: { class: 'notYet', lift: 'OPENS: the CLI started inside the shell its post-connect command opens' },
  password: { class: 'notYet', lift: 'ASKP: a password sign-in where the app\'s own askpass cannot run (an ssh older than 8.4, a folder name the Windows ssh cannot start)' },
  sessionUnderTmux: { class: 'notYet', lift: 'MIG38: a left-running tmux session ended without the old code; until then it moves when its session ends' },
  restoredUnmarked: { class: 'notYet', lift: 'MIG38: a left-running tmux session ended without the old code; until then it moves when its session ends' },
  configUnderTmux: { class: 'notYet', lift: 'MIG38: a left-running tmux session ended without the old code; until then it moves when its session ends' },
} as const satisfies Record<string, RemoteRouteReasonRow>)

/** A reason a remote tab's route gives (REMOTE_ROUTE_REASONS' keys). */
export type RemoteRouteReason = keyof typeof REMOTE_ROUTE_REASONS

/** Whether `v` is a reason key. */
export function isRemoteRouteReason(v: unknown): v is RemoteRouteReason {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(REMOTE_ROUTE_REASONS, v)
}

/** The reasons that still start on the old path (`notYet`), in the map's
 *  order: the list the old path's deletion waits on, until it is empty. */
export const REMOTE_NOT_YET: readonly RemoteRouteReason[] = Object.freeze((Object.keys(REMOTE_ROUTE_REASONS) as RemoteRouteReason[]).filter((k) => REMOTE_ROUTE_REASONS[k].class === 'notYet'))

/** The most UTF-16 units a usual-path note may hold (usualPathNoteOf; the
 *  preload drops a longer one). */
export const REMOTE_USUAL_PATH_NOTE_MAX = 1000

/**
 * 2.1.3-beta.30 (plan step L5.8; planning #531): the one line above an SSH
 * tab's terminal when its start took the usual SSH path while "Remote
 * sessions through the session helper" is on (remote-helper/index.ts sends
 * it on pty:usualPathNote; TerminalView shows it where a Switch account's
 * note goes). The owner, 5 Dec 2026, on a Claude Code tab that fell back to
 * tmux with its reason only in the log: "THe ux was prety bad doesnt tell
 * you what was happening". `why` is the route's reason as its log line says
 * it (route.ts ROUTE_WHY, or why a launch could not be made, such as a
 * machine whose Check found no Claude Code). Bounded to
 * REMOTE_USUAL_PATH_NOTE_MAX, never cutting a character in two. Its lead
 * says which path the tab took, never that it started: the usual path
 * refuses some tabs too (ROUTE_WHY.containerUnread), and says why itself.
 */
export function usualPathNoteOf(why: string): string {
  const reason = String(why ?? '').trim().replace(/[\s.]+$/, '') || 'the session helper could not take it'
  const line = `This tab took the usual SSH path, not the session helper, because ${reason}.`
  if (line.length <= REMOTE_USUAL_PATH_NOTE_MAX) return line
  let cut = REMOTE_USUAL_PATH_NOTE_MAX - 3
  const last = line.charCodeAt(cut - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1
  return `${line.slice(0, cut)}...`
}

/** One added machine, for its card. */
export interface RemoteMachineView {
  /** 2.1.3-beta.23 (aicc_planning#464): the mark its card leads with
   *  (machine-kinds.ts machineKind), from its OS and what its last Check
   *  read. Main and the page ship in one build, so main always says it. */
  kind: MachineKind
  /** Its system by name and version, as its last Check read it ("Rocky Linux
   *  9.5"); "Linux" until a Check of this build reads it. */
  os: string
  /** Its architecture as the app names it ("x86-64", "arm64"). */
  arch: string
  /** The board it names, shortened (machine-kinds.ts boardName): a Raspberry
   *  Pi's model. Absent where the machine names none. */
  board?: string
  /** When an Add or a Check last had an answer from it (ms since the epoch);
   *  absent when no record of that is kept. */
  lastSeen?: number
  /** False when its last Check could not reach it at all. */
  reachable: boolean
  /** The device id: what Check and Remove take. */
  did: string
  /** The saved config's name it was added from. */
  label: string
  /** How its notices name it (main's machineName): its label, then
   *  `user@host:port`; its Remove question names it so too (PR 763 fix
   *  round 9). */
  name: string
  /** `user@host:port`. */
  target: string
  /** Its last check passed and it holds this build's helper: tabs may go
   *  through the helper there (one holding another reads false, with
   *  REMOTE_OTHER_HELPER as its detail). */
  checked: boolean
  /** When it was last checked (ms since the epoch), and what that said. */
  lastCheck: { at: number; ok: boolean; detail?: string }
  /** 2.1.3-beta.32 (plan D57): the short code beside `lastCheck.detail`, whose
   *  line the page draws (machine-reason-words.ts); absent where the reason
   *  has none (the page then draws the detail as data). */
  lastCheckCode?: MachineReasonCode
  /** The part of `lastCheck.detail` that is data, after the code's line; with
   *  no code, a failed Check's whole detail as data. Bounded to one line
   *  (reasonDataText). */
  lastCheckData?: string
  /** 2.1.3-beta.32 (plan D39, D43; planning #551): the machine's own name, as
   *  its last passing Check read it (hostname, ComputerName or
   *  LocalHostName): one line, no control characters, at most
   *  REMOTE_MACHINE_NAME_MAX. Absent until a Check of this build reads it. */
  hostName?: string
  /** 2.1.3-beta.32 (plan D39): the user named it (rename). A Check never
   *  replaces a name the user set; absent or false: the shown name follows
   *  the host's own name. */
  customName?: boolean
  /** 2.1.3-beta.32 (plan D41; planning #551): how the machine signs in.
   *  Absent on a machine added from a saved config before this beta. */
  signIn?: RemoteSignInKind
  /** 2.1.3-beta.32 (plan D34; planning #535): its tools reading, as old as
   *  its last Check. Absent where its helper has no tools mode or the mode
   *  failed (its Check still passes). */
  tools?: MachineToolsReading
  helperVersion: string
  /** planning #498: the version of Claude Code, and of Codex, its last Check
   *  found there (the CLI a tab there runs); absent where that Check found
   *  none or did not read its version. Shown on the card, so which version
   *  is on that machine is answered without opening a shell there. */
  claudeVersion?: string
  codexVersion?: string
  /** How many open tabs go through the helper there now. */
  inUse: number
  /** Why SSH Persistent tabs are not kept there (2.1.3-beta.19 section 1.2;
   *  from planning #489 they go through the helper not kept where its logind
   *  ends a user's processes at logout), or keep the usual SSH path (its
   *  logind gave the Check no answer, where a Codex one is not kept; or its
   *  last check did not read logind); absent where they are kept until
   *  ended. */
  persistentNote?: string
  /** 2.1.3-beta.32 (plan D57): the short code beside `persistentNote`. */
  persistentCode?: MachineReasonCode
  /** 2.1.3-beta.30 (screen S3): how the card shows persistentNote: `warn`
   *  for a line that says they are not kept, or keep the usual path; `none`
   *  (muted) for a Windows machine's line that says they are kept. Present
   *  whenever persistentNote is. */
  persistentTone?: 'warn' | 'none'
  /** 2.1.3-beta.30 (screen S3): the rest of a Windows machine's not-kept
   *  line (why, and what a tab does next), shown as its tooltip and read by
   *  a screen reader, never as text on the card; absent on any other line. */
  persistentMore?: string
  /** 2.1.3-beta.30 (screen S3): a Windows machine's ssh shell, as its system
   *  line names it (windowsShellName); absent on any other machine. */
  shell?: string
  /** 2.1.3-beta.30 (plan C4): REMOTE_WSL_NOTE, on a WSL distribution added
   *  through its own ssh server; absent anywhere else. */
  wslNote?: string
  /** 2.1.3-beta.29 (plan decision D7): REMOTE_NO_CLI_NOTE, on a machine of a
   *  row with no vendor CLI build where its Check found neither CLI; absent
   *  anywhere else. */
  noCliNote?: string
  /** 2.1.3-beta.30 (planning #531): REMOTE_NO_CLAUDE_NOTE, on a machine of a
   *  row with a vendor CLI build whose last Check passed and found no Claude
   *  Code; absent anywhere else. */
  noClaudeNote?: string
}

/** 2.1.3-beta.30 (plan C4): the card's line for a Linux distribution of WSL
 *  added through its own ssh server. */
export const REMOTE_WSL_NOTE = 'This is a WSL distribution: its sessions last only while Windows keeps the distribution running.'

/** 2.1.3-beta.30 (screen S3): a Windows machine's ssh shell (its OpenSSH
 *  DefaultShell, as host-flavour.ts names it), as its card's system line
 *  says it after "SSH shell". */
export function windowsShellName(shell: string): string {
  return shell === 'cmd' ? 'cmd.exe' : shell === 'powershell' ? 'Windows PowerShell' : shell === 'pwsh' ? 'PowerShell 7' : shell === 'git-bash' ? 'Git Bash' : shell
}

/** 2.1.3-beta.30 (plan C12, screen S4): the question's own lines for a
 *  Windows machine, under "Install the session helper on <name>?". */
export const WINDOWS_CONSENT_LEAD: readonly string[] = Object.freeze([
  'Three files go into a private folder in your account\'s local application data folder there.',
  'The app puts them there with PowerShell commands.',
])

/** 2.1.3-beta.30 (screen S4): the system line of the card being added when
 *  its config's remote OS is set to Windows and no probe has read it yet. */
export const WINDOWS_REMOTE_OS_SET = 'Remote OS set to Windows'

/** planning #498: the CLIs' versions a machine's last Check found there, one
 *  for each it found, in the card's order (planning #518: each is a fact of
 *  its own on the card's facts line). */
export function machineCliList(m: Pick<RemoteMachineView, 'claudeVersion' | 'codexVersion'>): string[] {
  const named = [m.claudeVersion ? `Claude Code ${m.claudeVersion}` : '', m.codexVersion ? `Codex ${m.codexVersion}` : '']
  return named.filter((s) => s !== '')
}

/** planning #498: a machine card's line of the CLIs' versions its last Check
 *  found there ("Claude Code 2.1.332 " + middle dot + " Codex 0.157.1"), or ''
 *  when it found neither. */
export function machineCliVersions(m: Pick<RemoteMachineView, 'claudeVersion' | 'codexVersion'>): string {
  return machineCliList(m).join(` ${String.fromCharCode(0xb7)} `)
}

/** One session the session helper keeps on a machine, as list mode reads it
 *  (2.1.3-beta.19 section 1.2), for the machine's card. */
export interface RemoteKeptSession {
  /** The helper's session id: what End takes. */
  sid: string
  /** The app session id its holder was started for (the holder's label),
   *  or null when the label names none. */
  appSessionId: string | null
  /** Kept until it is ended (an SSH Persistent tab's); false: its away
   *  clock ends it two minutes after its tab goes (a plain SSH tab's). */
  untilEnded: boolean
  /** A tab is attached to it now. */
  attached: boolean
  /** Its program still runs. */
  running: boolean
  /** 2.1.3-beta.31 (nubbymong/aicc_planning#534): the account the app started
   *  it on, from the app's own record of its sessions (shared/account-types.ts
   *  SessionAccountEntry) by `appSessionId`. Missing when the record names
   *  none: such a session is not counted on the Accounts page. */
  accountId?: string
  /** 2.1.3-beta.31 (#534): its tab's title, from the same record. Missing
   *  when the record names none. */
  title?: string
  /** 2.1.3-beta.32 (plan section 3.4; planning #540): when the helper started
   *  it (ms since the epoch), from the holder's own record. Missing where
   *  the record gives none. */
  startedAt?: number
}

/** One machine's sessions, from one list exec, or why they were not read.
 *  2.1.3-beta.32 (plan D57): `whyCode`, optional, is the short code beside
 *  `why` ('sessions-not-listed' with the cause as data, or a closer code). */
export type RemoteMachineSessions =
  | { did: string; ok: true; sessions: RemoteKeptSession[] }
  | { did: string; ok: false; why: string; whyCode?: MachineReasonCode; whyData?: string }

/** Every added machine's sessions (the Machines page, at start-up and when it opens). */
export interface RemoteSessionsState {
  machines: RemoteMachineSessions[]
}

/** A saved SSH config the Add list offers, and whether it can be added. */
export interface RemoteAddCandidate {
  configId: string
  label: string
  target: string
  addable: boolean
  /** Why it cannot be, when it cannot. */
  why?: string
  /** 2.1.3-beta.32 (plan D57): the short code beside `why`. */
  whyCode?: MachineReasonCode
  /** The part of `why` that is data, after the code's line (a target's or a
   *  password's problem), bounded to one line (reasonDataText). */
  whyData?: string
}

/** Everything the Machines page shows of remote machines. */
export interface RemoteMachinesState {
  /** Remote sessions through the helper exist on this computer's OS (Windows). */
  available: boolean
  /** The switch, as saved. */
  switchOn: boolean
  /** The host helpers this build carries (one per row of the helper table
   *  it has a file for: each by its row's id and name), or why there is none. */
  bundled: { ok: true; version: string; files: Array<{ id: string; name: string; size: number; sha12: string }> } | { ok: false; why: string }
  machines: RemoteMachineView[]
  candidates: RemoteAddCandidate[]
  /** 2.1.3-beta.32 (plan D57): the short code beside `bundled.why` (the list's
   *  state above the machines). */
  bundledCode?: MachineReasonCode
  /** 2.1.3-beta.32 (plan D40; planning #540, #551): the Add list by machine,
   *  one entry per user and address, each with the saved configs that reach
   *  it as its quiet second part. Absent until main gives it. */
  addMachines?: RemoteAddMachine[]
}

/** The question asked before anything goes to a machine, or why it cannot be
 *  asked. The card of the machine being added asks it ("Install the session
 *  helper on <config's name>?"), with `details` (2.1.3-beta.23) under
 *  Details: what goes there, each file's size, and its SHA-256
 *  (machines.ts consentDetails). 2.1.3-beta.30 (plan C12, screen S4): a
 *  question for a Windows machine says `system` and its own lines (`lead`,
 *  WINDOWS_CONSENT_LEAD); `systemNote` is the card's system line before any
 *  probe (WINDOWS_REMOTE_OS_SET); a question asked again, once the machine
 *  turned out to be the other system, says what the probe read (`seen`) and
 *  why it is asked again (`again`). */
export interface RemoteConsentAsk {
  ok: true
  token: string
  target: string
  details: string[]
  system?: 'windows'
  lead?: string[]
  systemNote?: string
  seen?: { kind: MachineKind; os: string; arch: string }
  again?: string
  /** 2.1.3-beta.32 (plan D57): the short code beside `again`. */
  againCode?: MachineReasonCode
}
/** The question, or why it cannot be asked. 2.1.3-beta.32 (plan D57): a
 *  refusal's optional `messageCode` is the short code beside `message`
 *  ('remote-not-available', an Add list code), with `messageData` the part
 *  that is data (with no code, the whole message), bounded to one line. */
export type RemoteConsent = RemoteConsentAsk | { ok: false; message: string; messageCode?: MachineReasonCode; messageData?: string }

/** 2.1.3-beta.20 section 3.1.8: Remove's options. Remove signs out each
 *  account signed in on the machine while it answers, then removes the
 *  helper. `forget`: the machine did not answer and the user chose to remove
 *  it anyway; the app forgets it without reaching it (its `~/.aicc` stays,
 *  and the answer names the accounts still signed in there and where to end
 *  each). */
export interface RemoteRemoveOptions {
  forget?: boolean
}

/** What an Add, a Check or a Remove did, in a plain sentence. */
export interface RemoteActionResult {
  ok: boolean
  message: string
  /** 2.1.3-beta.20 section 5: a Remove that could not reach the machine
   *  (nothing was signed out or removed there). The card then asks again in
   *  the not-answering words, with Remove anyway (RemoteRemoveOptions.forget). */
  notAnswering?: true
  /** 2.1.3-beta.30 (plan C12, screen S4): an Add whose machine is not the
   *  system its question was for: nothing was sent, and this is the question
   *  asked again, which the card being added shows in place of the first. */
  again?: RemoteConsentAsk
  /** 2.1.3-beta.32 (plan D57): the short code beside `message`; absent where
   *  the reason has none (the page then draws the message as data). */
  messageCode?: MachineReasonCode
  /** The part of `message` that is data, after the code's line; with no code,
   *  the whole message as data (an ssh error, another machine's output).
   *  Bounded to one line either way (reasonDataText, plan D57, A16). */
  messageData?: string
  /** 2.1.3-beta.32 (plan D39): an Add that worked names the machine it added,
   *  so the page can rename it at once. */
  did?: string
}

/** What main sends the SSH flow overlay when a tab starts through the session
 *  helper, and answers its catch-up until the tab is closed or started again
 *  (a start that failed included): it has no SSH flow, and the overlay hides
 *  (SshFlowOverlay.tsx). */
export const SSH_THROUGH_HELPER = 'through-helper'

/** A device id, as Check and Remove take it. */
export const REMOTE_DID_RE = /^[0-9a-f]{32}$/
/** A consent token, as Add takes it. */
export const REMOTE_TOKEN_RE = /^[0-9a-f]{32}$/

/** 2.1.3-beta.32 (plan D41; planning #551): how a machine signs in. `key`: the
 *  user's own ssh keys and agent, as every saved config signs in today, or
 *  (step L5.5) a key file of the machine's own, given to ssh by its path.
 *  `password`: kept in the app's credential store under the machine's id,
 *  never in its record; refused where the store is not available (D56). */
export type RemoteSignInKind = 'key' | 'password'

/** 2.1.3-beta.32 (step L5.5; planning #551): the longest key file path Connect
 *  takes (ssh-exec.ts keyFileProblem holds the rest of its rule). */
export const REMOTE_KEY_FILE_MAX = 1024

/** The longest name a machine may have, its own or the user's (D39; the
 *  probe's host name is cut to it). */
export const REMOTE_MACHINE_NAME_MAX = 80
/** The longest address Connect takes: a host name or an IP address. */
export const REMOTE_ADDRESS_MAX = 253
/** The ssh port Connect takes, 1 to this. */
export const REMOTE_PORT_MAX = 65535

/**
 * 2.1.3-beta.32 (plan D38, D41; planning #551): Connect, the first of Add's two
 * steps. The machine itself: its address, the user (remote-names.ts
 * REMOTE_USER_MAX), the port and how it signs in. Main checks them by the
 * patterns Add uses today, makes the first connection, and runs one read-only
 * look; nothing is written there before the user's yes to the install
 * question.
 *
 * Step L5.5 (the approved mockup v3's Add panel): the preload sends these
 * seven fields only (plan A8, A9). With `signIn: 'key'`, `keyFile` is a key
 * file's path on this computer, kept in the machine's record (a path, not a
 * secret) and given to every ssh to that machine as `-i <path>` and
 * `IdentitiesOnly=yes`, each one argument, through the one place that builds
 * ssh's arguments (ssh-exec.ts execArgv); the app never opens or reads the
 * file. With `signIn: 'password'`, `password` is the one the user typed in
 * the Add panel (bounded by signInAnswerProblem): main holds it in memory for
 * Connect's first contact, where the askpass answers ssh's own question with
 * it, and Add keeps it in the credential store under the machine's id (D41,
 * D56); it is never in the record, a log line or an answer to the window.
 * With none typed, ssh's question comes up in the app window as before
 * (REMOTE_SIGN_IN_ASK and REMOTE_SIGN_IN_ANSWER). `fromConfig`: the saved
 * config the form was filled from; with Password and no password typed,
 * Connect takes that config's saved password, read from the credential store
 * at the ssh, only where its address, user and port are the request's, and
 * only on a host key this computer already knows, as every saved password.
 */
export interface RemoteConnectRequest {
  /** A host name or an IP address, at most REMOTE_ADDRESS_MAX characters. */
  host: string
  user: string
  /** 1 to REMOTE_PORT_MAX. */
  port: number
  signIn: RemoteSignInKind
  /** With Key: a key file's path on this computer, at most
   *  REMOTE_KEY_FILE_MAX characters. Absent: the user's own keys and agent. */
  keyFile?: string
  /** With Password: the password typed in the Add panel. Absent: ssh asks. */
  password?: string
  /** The saved config's id Fill from config used (its saved password, above). */
  fromConfig?: string
}

/** What a Connect read of the machine (D38): its system, and its own name. */
export interface RemoteConnectSeen {
  /** `user@host:port`. */
  target: string
  /** The machine's own name: one line, no control characters, at most
   *  REMOTE_MACHINE_NAME_MAX. Absent where it named none. The question always
   *  shows the user and address beside it. */
  hostName?: string
  kind: MachineKind
  os: string
  arch: string
}

/**
 * Connect's answer. A machine not added yet: what it read, and the install
 * question on its one-time token, which Add takes as today. A machine already
 * added (D40: the same user, address and port before contact; the same host
 * key and user after it): that machine, for Open, and what was read if
 * contact was made. Or why it could not connect. `kind` tells the two
 * answers that connected apart: narrow on it, never on a field's presence.
 */
export type RemoteConnectAnswer =
  | { ok: true; kind: 'new'; seen: RemoteConnectSeen; ask: RemoteConsentAsk }
  | { ok: true; kind: 'existing'; existing: { did: string; name: string }; seen?: RemoteConnectSeen }
  | { ok: false; message: string; messageCode?: MachineReasonCode; messageData?: string }

/** 2.1.3-beta.32 (plan D40; planning #540, #551): one entry of the Add list,
 *  one per user and address, never one per saved config. */
export interface RemoteAddMachine {
  /** `user@host:port`. */
  target: string
  host: string
  user: string
  port: number
  /** The saved SSH configs that reach it, inactive ones included, by id and
   *  name. Picking one only fills the form in. */
  configs: Array<{ configId: string; label: string }>
  /** The added machine at that user and address, if it is added already. */
  did?: string
}
