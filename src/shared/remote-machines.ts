/**
 * Remote step 1 (2.1.3-beta.17, plan section A2; ADR-030 S24 and S25): the
 * Linux machines a user adds on the Machines page, as the renderer sees them.
 * Nothing here names a path on this computer, a process id or a credential.
 */
import type { ContainerEntryView } from './container-entries'
import type { MachineKind } from './machine-kinds'
import type { MachineReasonCode } from './machine-reason-words'
import type { MachineToolsReading } from './machine-tools'

/** The setting an earlier build saved for its remote sessions switch
 *  (Settings, General, under Terminal). 2.1.3-beta.38 (the remote cutover,
 *  ADR-046): the switch is gone and nothing reads this key (a source scan,
 *  tests/unit/architecture/no-remote-switch.test.ts, holds that); a value an
 *  earlier build saved stays in the settings file untouched, changing
 *  nothing, and no migration rewrites it. The name stays here for that scan
 *  and for the record. */
export const REMOTE_SESSIONS_SETTING = 'remoteSessionsThroughHelper'

/** Which tabs go through the helper, and why another does not (plan finding
 *  5; 2.1.3-beta.19 section 1.2: SSH Persistent too, until it is ended), how
 *  accounts sign in on a machine, and what the preview still lacks. Until
 *  2.1.3-beta.22 each checked machine's card said it, and each card said how
 *  accounts sign in there; from 2.1.3-beta.23 the
 *  section says it once, behind How remote tabs work beside its title.
 *  2.1.3-beta.38 (the remote cutover): with no switch, and only the NOT-YET
 *  shapes (REMOTE_NOT_YET) on the usual SSH path. 2.1.3-beta.39 (lane LEG39):
 *  that list is empty, so no tab takes the usual SSH path; a shape the helper
 *  cannot run starts nothing and says its state. */
export const REMOTE_ROUTE_POINTS: readonly string[] = [
  'A Claude Code or Codex config that signs in by key or with its saved password runs its tabs through the session helper on a checked machine. Its post-connect command runs first in the machine\'s login shell, and the assistant then starts in the session\'s folder; where the command fails or is stopped, the tab leaves you at your shell there (end a command that can fail for a harmless reason with ; true). On a machine whose csh is Debian\'s own csh package (the Berkeley csh, not tcsh), a builtin that fails in the command or a Ctrl-C ends the tab instead (see Known issues and workarounds). A command that opens a shell of the same user on the same machine (nix develop, nix-shell, poetry shell, pipenv shell, scl enable, a plain bash, zsh or sh), as the last thing it does, has the assistant start inside that shell, as its own command (a command that fails or is stopped there ends the tab with its status and what it printed, and Restart tries again); a command that opens any other shell or session (su, sudo -i, ssh, a tmux or screen attach and the like), or a shell the command can skip (after || or after a test with &&), starts nothing, and the tab says Opens a shell, with Edit config (add that machine, or that user on it, as a machine of its own); so does a shell of that table on a machine whose login shell is fish, csh or tcsh, which read the command as their own text (give that user a login shell of the sh family, bash or zsh, or add a user of that machine who has one as a machine of its own). A config that runs in a container (Runs on set to Container, a container saved under its machine, or a docker or podman exec line in its post-connect command) runs through the session helper the app places in the container, on a Linux machine, a Mac or a Windows machine with a Linux container: nothing of the app stays in the container once its last tab ends, a config with a post-connect command of its own beside Runs on set to Container runs that command on the machine first, as a step of its own, and enters the container only when it ends with exit status 0 (a failed command says Command failed, with Retry, and starts nothing in the container), and a container that is not running, is not there, is not a Linux one, or whose engine the machine cannot run for it starts nothing and says which.',
  'A Terminal only tab, and the partner terminal beside any SSH tab (on the machine itself, also for a container config), go through it too on the same sign-in, and end when you close them; a Terminal only tab whose config runs in a container is that container\'s login shell, and it ends when that shell ends. A Terminal only tab\'s post-connect command runs first in the machine\'s login shell too (a container config\'s command runs there too, as the step before its container). A sudo a post-connect command calls by that name is answered with the config\'s saved sudo password, once, on a machine; for a container config the saved sudo password is the container engine\'s only, read by the machine\'s sudo and goes nowhere else; a sudo that asks after that, or one the command does not call by that name (inside a script, or by its full path (/usr/bin/sudo)), asks in the terminal. Any tab\'s post-connect command runs in its machine\'s login shell too, whatever that shell is: fish, csh and tcsh run it as that shell reads it, and any other login shell outside the sh family (bash, zsh, sh, dash, ksh, mksh, ash and yash are in it; nu and xonsh are not) runs it through the machine\'s own sh; a sudo on fish, csh or tcsh asks in the terminal.',
  'With Connection set to SSH it ends when you close it. SSH Persistent (the default for a config that never chose) runs until you end it: close it and choose Leave running, quit the app, or lose the connection, and it waits there for you. Not on a machine whose logind ends your processes when you log out (its card says SSH Persistent tabs are not kept there): it ends when you close it, quit or lose the connection, and its next start carries on with its conversation. On one whose logind gave the Check no answer, it goes through the helper not kept; on one whose logind no Check of this build read, it starts nothing until you press Check.',
  'A tab whose own session still runs under tmux (an older version left it running, or the app brought the tab back with no mark of the session helper) goes through the helper too: it attaches to that session and says Under tmux, with End.',
  'Each account signs in once on a machine, by its own CLI\'s sign-in (Claude Code\'s, or Codex\'s device code, which you approve in a browser), and stays signed in there. Remote Control works for Claude Code.',
  'Not through the helper yet: an account of its own and a code review run on the machine for a tab in a container (it runs on the container\'s own sign-in), and a code review on any machine but a Linux x86-64 one (a Codex review asked for from a Claude Code tab through the helper, and a Claude review asked for from a Codex session there, run on the machine, on Linux x86-64 so far). On a Windows machine a post-connect command runs in its SSH shell, the few the session helper cannot run there start nothing and say why, and its card says whether SSH Persistent tabs are kept there. A config that keeps a password signs in with it through the helper too: the app answers ssh\'s own password prompt for that machine, once for each connection, and only on a host key this computer already knows (Add on the Machines page accepts it at the machine\'s first connection). Where the app cannot do that, nothing starts and the tab says its state: No password sign-in, with Edit config (the app\'s folder has a letter outside plain ASCII in its name, Windows keeps no plain short name for it, and the app could not make its owner-only copy of the program in a folder of plain ASCII), or Update ssh, with Check (this computer\'s Windows ssh is older than OpenSSH 8.4; off Windows an older ssh signs in too). In those two cases nothing is asked, a key\'s passphrase included: use a key with no passphrase, or one the ssh agent holds. A password the machine refused is not sent again, and nothing is asked for that machine, until you correct it in the config or press Check. A key with a passphrase, or a password for a machine none of whose configs keeps a saved password the app can use, is asked for in a dialog when you press Add, Check or Remove on the Machines page or open a tab there; tick Keep to have the app hold it in memory for the rest of the run, so a reconnect can use it.',
  'A Codex config runs through the helper only, on its Codex account signed in on the machine (with no account, on the machine\'s own Codex sign-in): where the helper cannot take it, nothing starts and the tab says what to change.',
]

/** A machine's card reads not checked, with this line, while the machine
 *  holds another session helper file than this build of the app carries
 *  (after an update): the next tab started there installs this one first
 *  (2.1.3-beta.32, lane L15), as Check does; where that update failed, a tab
 *  there starts nothing until it is tried again (2.1.3-beta.38, the remote
 *  cutover: no usual path). The file is
 *  compared by its SHA-256, so it can differ under the same version number
 *  (2.1.3-beta.18 to beta.19: 0.1.0 both), and the line never
 *  says another version (nor a newer one: an older app can carry it too). */
export const REMOTE_OTHER_HELPER = 'this build of the app carries a different session helper file; the next tab started there installs it, or press Check to install it now'

/** 2.1.3-beta.29 (plan decision D7): the card's line for a machine of a host
 *  table row with no vendor CLI build (no row of the table is one while the
 *  32-bit ARM Linux row is on HOLD: plan step L5.11) where its Check found
 *  neither CLI. Such a machine passes its Check on the helper's
 *  self-test; only plain terminals run through the helper there, and none is
 *  kept (machines.ts views). */
export const REMOTE_NO_CLI_NOTE = 'Claude Code and Codex have no build for this system. Terminal only tabs and the partner terminal run through the session helper here, and end when their tab closes.'

/** 2.1.3-beta.30 (plan step L5.8): the card's line for a
 *  machine whose last Check passed but found no Claude Code on the PATH of
 *  its login shell (another assistant there passed it). Its Claude Code tabs
 *  do not go through the session helper (from 2.1.3-beta.38 such a tab
 *  starts nothing and says so on the tab; it took the usual SSH path before);
 *  the owner's rule: a fallback says why on the tab or on the card. */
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
 *   known issue with its workaround in the Feature Guide. Three of them
 *   (REMOTE_UNDER_TMUX_REASONS) are given by a rule (route.ts Route.tmux):
 *   the tab is attached to its session under tmux, in a state of its own.
 *   No rule gives any other.
 * - `refused`: nothing starts, and the tab says its state. The old path
 *   refuses it too (`containerUnread`), or it is a shape no way is built
 *   to run (`postCommandOpens`, from 2.1.3-beta.39: a shell the session
 *   helper cannot start the assistant inside).
 * - `notYet`: a shape the session helper cannot run yet. (Until
 *   2.1.3-beta.39, a session that already runs under tmux was one.) It starts
 *   on the old path, as before the
 *   cutover, with no switch and no choice, and says so on the tab every
 *   time. `lift` names the lane that moves it to the helper. The list can
 *   only shrink; the old path's deletion waits until it is empty.
 *
 * A tab the helper keeps, and a tab of an assistant that runs on other
 * machines through the helper only, start nothing for every reason. The
 * second says the state below for a `machine` or `refused` reason, as every
 * other tab does; a kept tab says its own step (End its kept session first).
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
  // 2.1.3-beta.39 (containers under machines): a container tab runs through the session helper placed in
  // the container; each of these four starts nothing and says its state. The container's own facts are
  // read at the start, so the first is given by the route (the machine keeps no entry of that name) and
  // the other three by the start.
  containerNotFound: { class: 'machine' },
  containerStopped: { class: 'machine' },
  containerNotSupported: { class: 'machine' },
  containerNoEngine: { class: 'machine' },
  // A container that needs sudo, with no saved sudo password or one the machine's sudo refused: the config is what mends it.
  containerSudo: { class: 'machine' },
  // 2.1.3-beta.39 (lane CPC39): a container config's own command runs on the machine first, as a step of its own (2.1.2 ran it there, then
  // the container step); one that does not succeed starts nothing in the container. Given by the start, not by a route rule.
  containerCommandFailed: { class: 'machine' },
  // 2.1.3-beta.39 (lane LEG39, PR 2): `postCommandShell` is lifted: fish and the csh family run a post-connect command through wrappers
  // of their own, any other login shell through the machine's sh (remote-helper/session.ts FISH_POST_CONNECT, CSH_POST_CONNECT).
  // 2.1.3-beta.39 (lane LEG39, PR 4): lifted. A command that opens a shell of a closed table (nix develop, nix-shell, poetry shell, pipenv
  // shell, scl enable, a plain bash, zsh or sh) goes through the helper with the CLI made that shell's own command (shared/post-connect-shape.ts
  // postCommandOpensRewrite); any other starts nothing, and the tab says Opens a shell.
  postCommandOpens: { class: 'refused' },
  // 2.1.3-beta.39 (lane LEG39, PR 5): lifted. A password sign-in the app's askpass cannot run starts nothing and says its state: the
  // app's own cause (no program, a folder name the Windows ssh cannot start with no copy to use, no sign-in plugged in) is `password`;
  // an ssh older than 8.4 where the older askpass rule is not used (a Windows ssh, not probed) is `oldSsh`. Both are given by the route (route.ts).
  password: { class: 'machine' },
  oldSsh: { class: 'machine' },
  // 2.1.3-beta.39 (lane LEG39, PR 1): lifted. The helper attaches to the session (remote-helper/tmux-reattach.ts).
  sessionUnderTmux: { class: 'helper' },
  restoredUnmarked: { class: 'helper' },
  configUnderTmux: { class: 'helper' },
} as const satisfies Record<string, RemoteRouteReasonRow>)

/** 2.1.3-beta.39 (lane LEG39, PR 1): the reasons of a tab attached to its
 *  session under tmux (route.ts Route.tmux): through the session helper, in
 *  the state Under tmux, with the action End (the tab's own session, ended
 *  where it runs). */
export const REMOTE_UNDER_TMUX_REASONS = ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux'] as const

/** One of REMOTE_UNDER_TMUX_REASONS. */
export type RemoteUnderTmuxReason = (typeof REMOTE_UNDER_TMUX_REASONS)[number]

/** Whether `reason` is one of REMOTE_UNDER_TMUX_REASONS. */
export function isUnderTmuxReason(reason: RemoteRouteReason): reason is RemoteUnderTmuxReason {
  return (REMOTE_UNDER_TMUX_REASONS as readonly string[]).includes(reason)
}

/** Whether a reason's note is about a tab that STARTED (on the usual path, a
 *  NOT-YET reason; or attached to its session under tmux): its toast is an
 *  info toast that goes once seen. A tab that started nothing keeps its
 *  toast until its Restart. */
export function routeNoteOfStartedTab(reason: RemoteRouteReason): boolean {
  return routeClassOf(reason) === 'notYet' || isUnderTmuxReason(reason)
}

/** A reason a remote tab's route gives (REMOTE_ROUTE_REASONS' keys). */
export type RemoteRouteReason = keyof typeof REMOTE_ROUTE_REASONS

/** A reason's class, typed as the whole union. The map's entries are literal, so with no key of class `notYet` (2.1.3-beta.39, LEG39: the
 *  list is empty) the compiler would call a test for that class unreachable; the old path's code still tests for it until it is deleted. */
export function routeClassOf(reason: RemoteRouteReason): RemoteRouteClass {
  return REMOTE_ROUTE_REASONS[reason].class
}

/** Whether `v` is a reason key. */
export function isRemoteRouteReason(v: unknown): v is RemoteRouteReason {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(REMOTE_ROUTE_REASONS, v)
}

/** The reasons that still start on the old path (`notYet`), in the map's
 *  order: the list the old path's deletion waits on, until it is empty. */
export const REMOTE_NOT_YET: readonly RemoteRouteReason[] = Object.freeze((Object.keys(REMOTE_ROUTE_REASONS) as RemoteRouteReason[]).filter((k) => routeClassOf(k) === 'notYet'))

/** 2.1.3-beta.38 (the remote cutover, ADR-046): what a tab's state offers,
 *  each wired in the window (TerminalView routeNoteToast): Install opens the
 *  Machines page's Add panel filled with the tab's config, where nothing
 *  connects until the user presses Connect and nothing is installed until
 *  they press Install there (the add flow's consent); Check runs its
 *  machine's Check, then the tab's Restart; Retry is the tab's Restart, which
 *  tries the helper update again; End ends the tab's session under tmux and
 *  closes the tab, as the close dialog's End does; Edit config opens the
 *  tab's config. */
export type RemoteRouteAction = 'install' | 'check' | 'retry' | 'end' | 'editConfig'

/** Each action's words, one to three words. */
export const REMOTE_ROUTE_ACTION_WORDS: Readonly<Record<RemoteRouteAction, string>> = Object.freeze({
  install: 'Install',
  check: 'Check',
  retry: 'Retry',
  end: 'End',
  editConfig: 'Edit config',
})

/** A reason's state on the tab: a state's words (no sentence, no full stop)
 *  and at most one action. */
export interface RemoteRouteState {
  state: string
  action: RemoteRouteAction | null
}

/** The state shared by every NOT-YET reason: the tab started on the usual
 *  SSH path (the old code), and says so every time. */
export const REMOTE_USUAL_PATH_STATE = 'Usual SSH path'

/** The state of a tab attached to its session under tmux (REMOTE_UNDER_TMUX_REASONS). */
export const REMOTE_UNDER_TMUX_STATE = 'Under tmux'

/**
 * 2.1.3-beta.38 (the remote cutover, ADR-046): the ONE closed map from a
 * route reason's key to the state its tab shows, never read from a sentence.
 * It feeds the tab's toast (state, action button, the full reason on its
 * title), the line in the terminal of a tab that started nothing
 * (routeStateLine), the update hand-over notice's states and the Machines
 * page's SSH Persistent row where they name the same state
 * (machine-reason-words.ts, renderer/lib/update-handover.ts). One state has
 * one wording and one action (tests/unit/remote-helper/route-states.test.ts).
 * A `helper` reason is given by no rule but the three under tmux (its tab
 * goes through the helper all the same); its state is for the surfaces that
 * name the difference.
 */
export const REMOTE_ROUTE_STATES: Readonly<Record<RemoteRouteReason, Readonly<RemoteRouteState>>> = Object.freeze({
  notAdded: { state: 'Needs helper', action: 'install' },
  notChecked: { state: 'Not checked', action: 'check' },
  cleanUpUnknown: { state: 'Not checked', action: 'check' },
  noHelper: { state: 'No helper build', action: null },
  oldHelper: { state: 'Helper update failed', action: 'retry' },
  passwordSaved: { state: 'Saved password not usable', action: 'editConfig' },
  windowsShell: { state: 'Shell not supported', action: 'check' },
  launch: { state: 'Launch not made', action: 'check' },
  sudoNotByName: { state: 'Sudo asks in terminal', action: null },
  windowsSudo: { state: 'Sudo asks in terminal', action: null },
  cleanUpUnread: { state: 'Not kept', action: null },
  containerUnread: { state: 'Runtime not valid', action: 'editConfig' },
  containerNotFound: { state: 'Not found', action: 'editConfig' },
  containerStopped: { state: 'Stopped', action: 'retry' },
  containerNotSupported: { state: 'Not supported', action: null },
  containerNoEngine: { state: 'No engine', action: 'check' },
  containerSudo: { state: 'Needs sudo password', action: 'editConfig' },
  containerCommandFailed: { state: 'Command failed', action: 'retry' },
  postCommandOpens: { state: 'Opens a shell', action: 'editConfig' },
  // 2.1.3-beta.39 (lane LEG39, PR 5): a password sign-in the app cannot run starts nothing; the config mends the first (a key, or the
  // cause its note names), Check reads the ssh again for the second.
  password: { state: 'No password sign-in', action: 'editConfig' },
  oldSsh: { state: 'Update ssh', action: 'check' },
  // 2.1.3-beta.39 (lane LEG39, PR 1): the tab is attached to its session
  // under tmux (the helper's holder runs tmux's attach): End ends that
  // session where it runs, and the tab's next start is a new session of the
  // helper's.
  sessionUnderTmux: { state: REMOTE_UNDER_TMUX_STATE, action: 'end' },
  restoredUnmarked: { state: REMOTE_UNDER_TMUX_STATE, action: 'end' },
  configUnderTmux: { state: REMOTE_UNDER_TMUX_STATE, action: 'end' },
} satisfies Record<RemoteRouteReason, RemoteRouteState>)

/** The line in the terminal of a tab that started nothing: its state, then
 *  its action's words ("Needs helper: Install"), or the state alone. */
export function routeStateLine(reason: RemoteRouteReason): string {
  const s = REMOTE_ROUTE_STATES[reason]
  return s.action ? `${s.state}: ${REMOTE_ROUTE_ACTION_WORDS[s.action]}` : s.state
}

/** The most UTF-16 units a route note may hold (routeNoteOf; the
 *  preload drops a longer one). */
export const REMOTE_USUAL_PATH_NOTE_MAX = 1000

/** The sentence a reason's note carries (its toast's title): the usual SSH
 *  path's, for a NOT-YET start; the attach's, for a tab under tmux; a
 *  start-nothing one's otherwise. */
function routeSentenceOf(reason: RemoteRouteReason, why: string): string {
  const said = String(why ?? '').trim().replace(/[\s.]+$/, '') || 'the session helper could not take it'
  if (isUnderTmuxReason(reason)) return `This tab is attached to its session under tmux, because ${said}.`
  return routeClassOf(reason) === 'notYet'
    ? `This tab took the usual SSH path, not the session helper, because ${said}.`
    : `This tab cannot start through the session helper now: ${said}.`
}

/**
 * 2.1.3-beta.30 (plan step L5.8): the one note an SSH tab gets
 * when its start took the usual SSH path (remote-helper/index.ts sends it on
 * pty:usualPathNote; TerminalView raises it as the tab's toast). The owner,
 * 5 Dec 2026, on a Claude Code tab that fell back to tmux with its reason
 * only in the log: "THe ux was prety bad doesnt tell you what was
 * happening". 2.1.3-beta.38 (the remote cutover, ADR-046): every NOT-YET
 * start, and every start that started nothing, gets it, led by its reason's
 * KEY: `<key>: <sentence>`; but a kept tab's, which says its step in the
 * terminal (its kept session's mend, End it), and a NOT-YET reason's on a
 * tab with no usual path of its own (a helper-only one, a sign-in tab),
 * whose state, Usual SSH path, would be false for it. The window reads the key
 * (routeNoteFrom) for the state and the action (REMOTE_ROUTE_STATES), never
 * the sentence, which is only the toast's title. `why` is the route's reason
 * as its log line says it. Bounded to REMOTE_USUAL_PATH_NOTE_MAX, never
 * cutting a character in two.
 */
export function routeNoteOf(reason: RemoteRouteReason, why: string): string {
  const line = `${reason}: ${routeSentenceOf(reason, why)}`
  if (line.length <= REMOTE_USUAL_PATH_NOTE_MAX) return line
  let cut = REMOTE_USUAL_PATH_NOTE_MAX - 3
  const last = line.charCodeAt(cut - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1
  return `${line.slice(0, cut)}...`
}

/** A note main sent (routeNoteOf), read: its reason key and its sentence;
 *  null for a note that does not lead with a reason key. */
export function routeNoteFrom(note: unknown): { reason: RemoteRouteReason; sentence: string } | null {
  if (typeof note !== 'string') return null
  const m = /^([A-Za-z]{1,40}): ([\s\S]+)$/.exec(note)
  if (!m || !isRemoteRouteReason(m[1])) return null
  return { reason: m[1], sentence: m[2] }
}

/** One added machine, for its card. */
export interface RemoteMachineView {
  /** 2.1.3-beta.39 (containers under machines): the containers saved under this machine, in the order
   *  saved: name, engine, sudo, mode, shell and the image. Never a time, an id, a folder or a secret.
   *  Absent where it has none. */
  containers?: ContainerEntryView[]
  /** 2.1.3-beta.23: the mark its card leads with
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
  /** 2.1.3-beta.32 (plan D39, D43): the machine's own name, as
   *  its last passing Check read it (hostname, ComputerName or
   *  LocalHostName): one line, no control characters, at most
   *  REMOTE_MACHINE_NAME_MAX. Absent until a Check of this build reads it. */
  hostName?: string
  /** 2.1.3-beta.32 (plan D39): the user named it (rename). A Check never
   *  replaces a name the user set; absent or false: the shown name follows
   *  the host's own name. */
  customName?: boolean
  /** 2.1.3-beta.32 (plan D41): how the machine signs in.
   *  Absent on a machine added from a saved config before this beta. */
  signIn?: RemoteSignInKind
  /** 2.1.3-beta.32 (plan D34): its tools reading, as old as
   *  its last Check. Absent where its helper has no tools mode or the mode
   *  failed (its Check still passes). */
  tools?: MachineToolsReading
  helperVersion: string
  /** The version of Claude Code, and of Codex, its last Check
   *  found there (the CLI a tab there runs); absent where that Check found
   *  none or did not read its version. Shown on the card, so which version
   *  is on that machine is answered without opening a shell there. */
  claudeVersion?: string
  codexVersion?: string
  /** How many open tabs go through the helper there now. */
  inUse: number
  /** Why SSH Persistent tabs are not kept there (2.1.3-beta.19 section 1.2;
   *  they go through the helper not kept where its logind
   *  ends a user's processes at logout), or kept the usual SSH path (its
   *  logind gave the Check no answer, where a Codex one was not kept; or its
   *  last check did not read logind) until 2.1.3-beta.38. From the remote
   *  cutover (ADR-046) the first goes through the helper not kept and the
   *  second starts nothing until a Check; absent where they are kept until
   *  ended. */
  persistentNote?: string
  /** 2.1.3-beta.32 (plan D57): the short code beside `persistentNote`. */
  persistentCode?: MachineReasonCode
  /** 2.1.3-beta.30 (screen S3): how the card shows persistentNote: `warn`
   *  for a line that says they are not kept, or start nothing; `none`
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
  /** 2.1.3-beta.30: REMOTE_NO_CLAUDE_NOTE, on a machine of a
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

/** The CLIs' versions a machine's last Check found there, one
 *  for each it found, in the card's order (each is a fact of
 *  its own on the card's facts line). */
export function machineCliList(m: Pick<RemoteMachineView, 'claudeVersion' | 'codexVersion'>): string[] {
  const named = [m.claudeVersion ? `Claude Code ${m.claudeVersion}` : '', m.codexVersion ? `Codex ${m.codexVersion}` : '']
  return named.filter((s) => s !== '')
}

/** A machine card's line of the CLIs' versions its last Check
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
  /** 2.1.3-beta.31: the account the app started
   *  it on, from the app's own record of its sessions (shared/account-types.ts
   *  SessionAccountEntry) by `appSessionId`. Missing when the record names
   *  none: such a session is not counted on the Accounts page. */
  accountId?: string
  /** 2.1.3-beta.31 (#534): its tab's title, from the same record. Missing
   *  when the record names none. */
  title?: string
  /** 2.1.3-beta.32 (plan section 3.4): when the helper started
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
  /** The host helpers this build carries (one per row of the helper table
   *  it has a file for: each by its row's id and name), or why there is none. */
  bundled: { ok: true; version: string; files: Array<{ id: string; name: string; size: number; sha12: string }> } | { ok: false; why: string }
  machines: RemoteMachineView[]
  candidates: RemoteAddCandidate[]
  /** 2.1.3-beta.32 (plan D57): the short code beside `bundled.why` (the list's
   *  state above the machines). */
  bundledCode?: MachineReasonCode
  /** 2.1.3-beta.32 (plan D40): the Add list by machine,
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

/** 2.1.3-beta.32 (plan D41): how a machine signs in. `key`: the
 *  user's own ssh keys and agent, as every saved config signs in today, or
 *  (step L5.5) a key file of the machine's own, given to ssh by its path.
 *  `password`: kept in the app's credential store under the machine's id,
 *  never in its record; refused where the store is not available (D56). */
export type RemoteSignInKind = 'key' | 'password'

/** 2.1.3-beta.32 (step L5.5): the longest key file path Connect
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
 * 2.1.3-beta.32 (plan D38, D41): Connect, the first of Add's two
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

/** 2.1.3-beta.32 (plan D40): one entry of the Add list,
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
