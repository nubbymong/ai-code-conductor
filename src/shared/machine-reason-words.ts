/**
 * 2.1.3-beta.32 (plan v3.2 D57, D36 and section 3.4's two tables; section 3.10):
 * the Machines page's short words.
 *
 * Main's reasons are sentences, for the log and for the lines a tab prints,
 * and they stay as they are. Each known one gets a short code beside its
 * sentence (main sets it, lane L5), and the page draws the code's line from
 * this file (lane L6), never main's sentence. A reason with no code is text
 * the app cannot know in advance (a system error, an ssh error, another
 * machine's output): the page draws the state's word, then that text as data,
 * on one line (reasonDataText), with the whole text in its hover and the log.
 *
 * Lane L6 and lane L15 read this file. Step L0.1 changes its words only where
 * the approved mockup's words differ (D4); lane L5 only adds a code it finds
 * missing.
 *
 * The owner's rule for UI text (8 Dec 2026): no explanatory
 * sentences; a state word or a short line, plus one to three word actions.
 * Every line here is at most 60 characters with no full stop at its end
 * (tests/unit/shared/machine-reason-words.test.ts).
 */
import type { HelperState } from './machines'
import { REMOTE_ROUTE_ACTION_WORDS, REMOTE_ROUTE_STATES, type RemoteMachineView } from './remote-machines'

/** Where the page draws a code's line. */
export type MachineReasonPlace =
  /** Above the list of other machines (the Add area). */
  | 'list'
  /** This computer's helper state, on its card and at the top of its bar. */
  | 'helper'
  /** A row of the bar's Software section: "<row>: <line>". */
  | 'software'
  /** A row of the bar's Connection section: "<row>: <line>". */
  | 'connection'
  /** Under "Needs Check", at the top of a machine's bar. */
  | 'needs-check'
  /** The notice at the foot of the bar, after an action. */
  | 'action'
  /** The helper's own update on a machine: on the tab that
   *  waits for it, and on the machine's card. */
  | 'helper-update'
  /** Adding a machine: the Add list's entry, Connect's answer, and the
   *  install question asked again (plan D38, D40). */
  | 'add'
  /** A machine's tools row in its bar, where its stamps go (D34, D55). */
  | 'tools'

/** Every reason code. */
export const MACHINE_REASON_CODES = Object.freeze([
  // Above the list (remote-machines-handlers.ts, remote-helper/manifest.ts).
  'remote-not-available',
  'remote-state-unread',
  'no-host-helper',
  'changed-host-helper',
  // This computer's helper (session-helper/manager.ts, install.ts).
  'helper-not-installed',
  'helper-no-version',
  'helper-copy-differs',
  'helper-not-set-up',
  // The self-test (manager.ts, machines-handlers.ts).
  'self-test-passed',
  'self-test-no-answer',
  'self-test-failed',
  'self-test-not-available',
  // An action's answer (manager.ts, machines-handlers.ts, shared/machines.ts).
  'not-held',
  'already-showing',
  'no-answer',
  // 2.1.3-beta.42 (MACP41 stage 8): the Machines page's Copy command, where the clipboard refuses.
  'not-copied',
  'not-signed-out',
  'resumes-in-tab',
  'app-updating',
  'refused',
  // A machine's notes (shared/remote-machines.ts).
  'other-helper',
  'no-cli-build',
  'no-claude',
  'wsl',
  // A machine's SSH Persistent line (remote-helper/machines.ts persistentNote):
  // one code for each of its notes (persistentReasonCode).
  'persistent-off',
  'persistent-kept',
  'persistent-usual-path',
  'persistent-unknown',
  'sessions-not-listed',
  // The helper upgrades itself (lane L15).
  'helper-updating',
  'helper-update-failed',
  // Adding a machine (remote-helper/machines.ts candidates and askAgain;
  // Connect, plan D38, D40, D56).
  'added-already',
  'target-refused',
  'password-not-usable',
  'password-no-store',
  'other-system',
  // This computer's tools reading (D55).
  'tools-not-read',
  // 2.1.3-beta.32 lane L5 (plan D39, D57): a machine no longer on the list, and a name Rename did not take.
  'machine-not-listed',
  'name-refused',
  // 2.1.3-beta.32 lane L5's fix round (D57): the Add flow's and an action's
  // known sentences that had no code: a machine busy with an Add or another
  // action, a saved config that is not there, a build with no helper for the
  // system the question was for, and a question that expired.
  'being-added',
  'machine-busy',
  'config-not-found',
  'no-system-helper',
  'question-expired',
  // 2.1.3-beta.32 step L5.5 (the approved mockup's Add panel): a key file
  // path, or a password typed there, that Connect does not take.
  'key-file-refused',
  'password-refused',
] as const)

export type MachineReasonCode = (typeof MACHINE_REASON_CODES)[number]

export interface MachineReasonWords {
  readonly place: MachineReasonPlace
  /** The state's word the page draws first, where the code sets the state
   *  ("Not available"). Absent where the spot's own state word stands. */
  readonly state?: string
  /** The row's name, for a row of Software or Connection. Absent on such a
   *  row when `eachAssistant` is set. */
  readonly row?: string
  /** One row for each assistant, each under that assistant's own name. */
  readonly eachAssistant?: true
  /** The one short line. Where the state's word says it all, the line is that
   *  word, and the page draws it once. */
  readonly line: string
  /** The line is followed by text the app cannot know in advance (a system
   *  error, the names of failed checks), drawn as data (reasonDataText). */
  readonly withData?: true
  /** The one action, one to three words, where there is one. */
  readonly action?: string
}

/** Freezes each entry, then the table: every reader draws the same words,
 *  and none of them can change them for the others. */
function frozenTable<K extends string>(table: Record<K, MachineReasonWords>): Readonly<Record<K, MachineReasonWords>> {
  for (const w of Object.values(table) as MachineReasonWords[]) Object.freeze(w)
  return Object.freeze(table)
}

/**
 * D57's table (section 3.4, "Reasons from main"), and the two states of
 * the helper's own update (section 3.10). The comment before each names
 * main's text the code stands beside.
 */
export const MACHINE_REASON_WORDS: Readonly<Record<MachineReasonCode, MachineReasonWords>> = frozenTable<MachineReasonCode>({
  // REMOTE_NOT_AVAILABLE (ipc/remote-machines-handlers.ts).
  'remote-not-available': { place: 'list', state: 'Not available', line: 'No folder for the machine list' },
  // REMOTE_STATE_UNREAD (ipc/remote-machines-handlers.ts).
  'remote-state-unread': { place: 'list', state: 'Not read', line: 'The machine list did not load', action: 'Refresh' },
  // NO_HOST_HELPER (remote-helper/manifest.ts).
  'no-host-helper': { place: 'list', state: 'Not available', line: 'No helper for other machines in this build' },
  // CHANGED_HOST_HELPER (remote-helper/manifest.ts).
  'changed-host-helper': { place: 'list', state: 'Not available', line: 'A helper file was changed: reinstall the app' },
  // HELPER_SENTENCES.notInstalled (session-helper/manager.ts): the state says it.
  'helper-not-installed': { place: 'helper', line: 'Not installed' },
  // HELPER_SENTENCES.noVersion.
  'helper-no-version': { place: 'helper', state: 'Failed', line: 'The helper gave no version' },
  // The InstallError of kind `mismatch` (session-helper/install.ts), set from
  // the kind, never from the message.
  'helper-copy-differs': { place: 'helper', state: 'Failed', line: 'Helper copy differs: reinstall the app' },
  // "The session helper could not be set up: ...", and a copy that failed:
  // the system's own error follows as data.
  'helper-not-set-up': { place: 'helper', state: 'Failed', line: 'Not set up', withData: true },
  // The self-test's three answers (manager.ts runSelfTest). Passed shows its time.
  'self-test-passed': { place: 'software', row: 'Self-test', line: 'Passed' },
  'self-test-no-answer': { place: 'software', row: 'Self-test', line: 'No answer' },
  // The failed checks' names follow as data.
  'self-test-failed': { place: 'software', row: 'Self-test', line: 'Failed', withData: true },
  // HELPER_SENTENCES.selfTestUnavailable, MACHINES_NOT_READY_SELF_TEST
  // (ipc/machines-handlers.ts). The action is not offered while the helper is
  // not running.
  'self-test-not-available': { place: 'software', row: 'Self-test', line: 'Not available' },
  // HELPER_SENTENCES.notHeld, MACHINES_BAD_ID.
  'not-held': { place: 'action', line: 'No longer held' },
  // HELPER_SENTENCES.alreadyShowing.
  'already-showing': { place: 'action', line: 'Already in a tab' },
  // HELPER_SENTENCES.noAnswer, MACHINES_NO_ANSWER (shared/machines.ts), and a
  // status that did not answer.
  'no-answer': { place: 'action', line: 'No answer' },
  // The page's Copy command, where the clipboard refuses or the window has none (renderer only; main never sends it).
  'not-copied': { place: 'action', line: 'Not copied' },
  // The page's Sign out, where the machine must be asked about first and its bar is no longer open (renderer only).
  'not-signed-out': { place: 'action', line: 'Not signed out' },
  // HELPER_SENTENCES.agentNotReattached.
  'resumes-in-tab': { place: 'action', line: 'Resumes in its own tab' },
  // HELPER_SENTENCES.updating (the app's own update).
  'app-updating': { place: 'action', line: 'Updating: re-attach after' },
  // MACHINES_NOT_APP.
  'refused': { place: 'action', line: 'Refused' },
  // REMOTE_OTHER_HELPER (shared/remote-machines.ts).
  'other-helper': { place: 'needs-check', state: 'Needs Check', line: 'Helper file differs from this build', action: 'Check' },
  // REMOTE_NO_CLI_NOTE: a row for each assistant.
  'no-cli-build': { place: 'software', eachAssistant: true, line: 'No build' },
  // REMOTE_NO_CLAUDE_NOTE and REMOTE_NO_CLAUDE_NOTE_WINDOWS.
  'no-claude': { place: 'software', row: 'Claude Code', line: 'Not found' },
  // REMOTE_WSL_NOTE.
  'wsl': { place: 'connection', row: 'Sessions', line: 'End with WSL' },
  // The SSH Persistent row (section 3.4's words, a machine's notes), one code
  // for each persistentNote (remote-helper/machines.ts). Not kept there: a
  // Linux machine whose logind ends your processes, or a Windows machine that
  // ends a session with its connection.
  'persistent-off': { place: 'connection', row: 'SSH Persistent', line: 'Off' },
  // WINDOWS_KEPT_NOTE: a Windows machine keeps them (persistentTone none).
  'persistent-kept': { place: 'connection', row: 'SSH Persistent', line: 'Kept' },
  // Logind gave the Check no answer. 2.1.3-beta.38 (the remote cutover,
  // ADR-046): such a tab goes through the session helper not kept (it kept
  // the usual SSH path until then); the route state's words
  // (shared/remote-machines.ts REMOTE_ROUTE_STATES.cleanUpUnread). The code
  // keeps its name.
  'persistent-usual-path': { place: 'connection', row: 'SSH Persistent', line: REMOTE_ROUTE_STATES.cleanUpUnread.state },
  // The last Check did not read logind. 2.1.3-beta.38: such a tab starts
  // nothing until a Check (REMOTE_ROUTE_STATES.cleanUpUnknown), where it
  // kept the usual SSH path until then.
  'persistent-unknown': { place: 'connection', row: 'SSH Persistent', line: REMOTE_ROUTE_STATES.cleanUpUnknown.state, action: REMOTE_ROUTE_ACTION_WORDS.check },
  // A machine whose sessions were not listed (RemoteMachineSessions, ok false).
  'sessions-not-listed': { place: 'connection', row: 'Sessions', line: 'Not listed' },
  // The helper installs itself after an app update.
  'helper-updating': { place: 'helper-update', line: 'Updating helper' },
  // 2.1.3-beta.38: the same state as a tab's route (REMOTE_ROUTE_STATES.oldHelper).
  'helper-update-failed': { place: 'helper-update', line: REMOTE_ROUTE_STATES.oldHelper.state, action: REMOTE_ROUTE_ACTION_WORDS.retry },
  // Adding a machine. 'Added already.' (candidates), and Connect's duplicate
  // (D40), which offers Open on the machine already added. Step L0.1 (D4): the
  // approved mockup draws Connect's duplicate "Already added as <name>", Open.
  // The line keeps to the words all four slots can carry; Connect's slot adds
  // " as <name>" from RemoteConnectAnswer.existing.name.
  'added-already': { place: 'add', line: 'Already added', action: 'Open' },
  // 'It cannot be added: <targetProblem>.' (candidates), and Connect's own
  // check of the same patterns: the problem follows as data.
  'target-refused': { place: 'add', state: 'Not available', line: 'Address, user or port refused', withData: true },
  // 'It signs in with a password, which the session helper cannot use from
  // this app now: <why>.' (candidates): the why follows as data.
  'password-not-usable': { place: 'add', state: 'Not available', line: 'Password sign-in not usable here', withData: true },
  // D56: Connect refuses Password where the credential store is not
  // available; Key still works.
  'password-no-store': { place: 'add', state: 'Not available', line: 'Password needs a credential store' },
  // askAgainText (RemoteConsentAsk.again): the machine is another system, so
  // the question is asked again for its own files; the question's `seen`
  // names the system.
  'other-system': { place: 'add', state: 'Other system', line: 'Nothing installed yet' },
  // ThisComputerToolsAnswer, ok false (D55): no stamps, the row reads Not read.
  'tools-not-read': { place: 'tools', line: 'Not read' },
  // Lane L5 (D57): 'That machine is not on this computer's list.' (any action
  // on a machine since removed), and Rename's 'That name was not taken:
  // <problem>.' (D39), whose problem follows as data.
  'machine-not-listed': { place: 'action', line: 'Not on the list' },
  'name-refused': { place: 'action', line: 'Name not taken', withData: true },
  // Lane L5's fix round (D57). 'That machine is being added already.' (Add
  // and Connect while an Add of that user and address runs).
  'being-added': { place: 'add', line: 'Being added' },
  // 'That machine is busy with another action.' (Check while another runs).
  'machine-busy': { place: 'action', line: 'Busy with another action' },
  // 'That saved config is not an SSH config this computer has.' (the Add
  // list's question for a config since deleted or changed).
  'config-not-found': { place: 'add', state: 'Not available', line: 'Saved config not found' },
  // 'This build of the app carries no session helper for a Windows machine'
  // or 'for a Linux machine or a Mac' (the question for one system only).
  'no-system-helper': { place: 'add', state: 'Not available', line: 'No helper for that system in this build' },
  // MACHINE_TEXT.noConsent: the question was not answered within its ten
  // minutes, so nothing was sent; Add asks it again.
  'question-expired': { place: 'add', line: 'Question expired', action: 'Add again' },
  // Step L5.5: 'That key file cannot be given to ssh: <keyFileProblem>.'
  // (Connect), whose problem follows as data.
  'key-file-refused': { place: 'add', line: 'Key file not taken', withData: true },
  // Step L5.5: 'That password cannot be given to ssh: <why>.' (Connect: one
  // with a line break, or over 1024 bytes); the why follows as data, never
  // the password.
  'password-refused': { place: 'add', line: 'Password not taken', withData: true },
})

/** A machine's notes whose field alone names its code: the field's presence
 *  is the code beside its text. */
export const MACHINE_NOTE_CODES: Readonly<Partial<Record<keyof RemoteMachineView, MachineReasonCode>>> = Object.freeze({
  wslNote: 'wsl',
  noCliNote: 'no-cli-build',
  noClaudeNote: 'no-claude',
})

/** Whether logging out ends your processes on a machine, as main reads it
 *  (remote-helper/machines.ts LogoutCleanUp): `off` keeps SSH Persistent
 *  tabs, `on` ends them; from 2.1.3-beta.38 (the remote cutover) `unread`
 *  (logind gave no answer) takes them through the session helper not kept,
 *  and `unknown` (no Check read it) starts nothing until a Check. */
export type PersistentCleanUp = 'on' | 'off' | 'unknown' | 'unread'

/** The code beside a machine's SSH Persistent line, from the same reading as
 *  persistentNote: null where the card has no such line (a Linux machine or a
 *  Mac that keeps the tabs). A Windows machine always has one. */
export function persistentReasonCode(windows: boolean, cleanUp: PersistentCleanUp): MachineReasonCode | null {
  if (windows) return cleanUp === 'off' ? 'persistent-kept' : 'persistent-off'
  if (cleanUp === 'on') return 'persistent-off'
  if (cleanUp === 'unread') return 'persistent-usual-path'
  if (cleanUp === 'unknown') return 'persistent-unknown'
  return null
}

/** True for a known code; main sets only these, and the page draws nothing
 *  else as a code. */
export function isMachineReasonCode(x: unknown): x is MachineReasonCode {
  return typeof x === 'string' && (MACHINE_REASON_CODES as readonly string[]).includes(x)
}

/** The codes whose row is one per assistant (`eachAssistant`): their text
 *  needs that assistant's name. */
export const MACHINE_ASSISTANT_REASON_CODES = Object.freeze(['no-cli-build'] as const)
export type MachineAssistantReasonCode = (typeof MACHINE_ASSISTANT_REASON_CODES)[number]

/** The text a code's line shows: "<row>: <line>" on a row, the line alone
 *  elsewhere. An assistant's row takes that assistant's name, and is null
 *  without one (blank included), so the page never draws a row that names no
 *  assistant: a code that may be such a row types as string | null. */
export function machineReasonText(code: Exclude<MachineReasonCode, MachineAssistantReasonCode>, assistant?: string): string
export function machineReasonText(code: MachineReasonCode, assistant?: string): string | null
export function machineReasonText(code: MachineReasonCode, assistant?: string): string | null {
  const w = MACHINE_REASON_WORDS[code]
  if (w.eachAssistant) {
    const name = typeof assistant === 'string' ? assistant.trim() : ''
    return name ? `${name}: ${w.line}` : null
  }
  return w.row ? `${w.row}: ${w.line}` : w.line
}

/** The most characters a reason's data text keeps (reasonDataText). The page
 *  holds it to one line and cuts it there; its hover has the whole text. */
export const MACHINE_REASON_DATA_MAX = 400

const ELLIPSIS = String.fromCharCode(0x2026)

/**
 * A reason with no code, as the page draws it (D57): text from a system
 * error or from another machine, on one line, with no full stop at its end,
 * and no longer than MACHINE_REASON_DATA_MAX (never cutting a character in
 * two). Format characters (a direction override, a zero-width space) are
 * dropped, so text from another machine cannot reorder what the page shows.
 * Drawn as plain text, never as markup.
 */
export function reasonDataText(text: unknown): string {
  const one = String(text ?? '').replace(/\p{Cf}+/gu, '').replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim().replace(/[\s.]+$/, '')
  if (one.length <= MACHINE_REASON_DATA_MAX) return one
  let cut = MACHINE_REASON_DATA_MAX - 1
  const last = one.charCodeAt(cut - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1
  return `${one.slice(0, cut).trimEnd()}${ELLIPSIS}`
}

/**
 * Section 3.4's other table ("The words", D36): what the page draws where
 * today's code or the ticket put a sentence. Where the approved mockup draws
 * the spot, the mockup wins (step L0.1).
 */
export const HELPER_STATE_WORDS: Readonly<Record<HelperState, string>> = Object.freeze({
  ready: 'Ready',
  'not-installed': 'Not installed',
  starting: 'Starting',
  failed: 'Failed',
})

/** Another machine's state, on its card and at the top of its bar, and the
 *  page's contexts, each with its count. */
export const MACHINE_STATE_WORDS = Object.freeze({
  ready: 'Ready',
  reachable: 'Reachable',
  needsCheck: 'Needs Check',
  unreachable: 'Unreachable',
} as const)

export const MACHINE_CONTEXT_WORDS: readonly string[] = Object.freeze(['All', 'Reachable', 'Needs Check', 'Unreachable'])

/** The page's actions, each one to three words. */
export const MACHINE_ACTIONS = Object.freeze({
  refresh: 'Refresh',
  check: 'Check',
  addMachine: 'Add a machine',
  goToTab: 'Go to tab',
  reattach: 'Re-attach',
  end: 'End',
  remove: 'Remove',
  removeAnyway: 'Remove anyway',
  signOut: 'Sign out',
  keepIt: 'Keep it',
  /** 2.1.3-beta.42 (MACP41 stage 8): a Setup row's two actions. */
  checkAgain: 'Check again',
  copyCommand: 'Copy command',
  /** 2.1.3-beta.42 (MACP41 stage 9): a tab notice's way to the machine's page. */
  openMachines: 'Open Machines',
} as const)

export const MACHINE_WORDS = Object.freeze({
  /** This computer's helper status while it is read, and a read that failed
   *  (with its one reason line, and Refresh). */
  reading: 'Reading',
  notRead: 'Not read',
  /** The Software row where the helper cannot outlive the app. */
  outlivesRow: 'Outlives the app',
  outlivesNo: 'No',
  /** This computer's empty list, and the list while its helper is not ready. */
  noSessions: 'No sessions',
  notAvailable: 'Not available',
  /** No other machines (with Add a machine). */
  noMachines: 'No other machines',
  /** Removing a machine that does not answer: its one reason line. */
  removeUnreachable: 'Unreachable: its helper stays there',
  /** A tool that is installed and not running. */
  notRunning: 'Not running',
  /** A tool whose counts could not be read in time. */
  notVisible: 'Not visible',
  /** The notice after an action that worked: one word. */
  done: Object.freeze({ check: 'Checked', remove: 'Removed', add: 'Added', end: 'Ended', signOut: 'Signed out', rename: 'Renamed', copy: 'Copied' } as const),
} as const)

/** "Last seen 08:15": a machine's Software row, with Check, and so its time
 *  under Unreachable (the time as the page formats it). The time is when
 *  the machine last answered (RemoteMachineView.lastSeen). Step L0.1 (D4):
 *  the approved Accounts and Machines mockup v3 draws "Last seen" where the
 *  plan wrote "Last Check"; the function keeps the plan's name. */
export function lastCheckLine(time: string): string {
  return `Last seen ${time}`
}

/** How old a machine's stamps are: "Checked yesterday", "Seen 3 Dec". */
export function checkedLine(when: string): string {
  return `Checked ${when}`
}
export function seenLine(when: string): string {
  return `Seen ${when}`
}

/** The accounts signed in on a machine, as a count that expands. */
export function accountsSignedInLine(n: number): string {
  return n === 1 ? '1 account signed in' : `${n} accounts signed in`
}
/** The same count under Remove's question where another entry is the same computer: nothing is signed out. */
export function accountsStaySignedInLine(n: number): string {
  return n === 1 ? '1 account stays signed in' : `${n} accounts stay signed in`
}

/** The questions: End and Remove ("Keep it" focused), and Sign out of the
 *  machine's own sign-in. */
export function endQuestion(name: string): string {
  return `End ${name}?`
}
export function removeQuestion(name: string): string {
  return `Remove ${name}?`
}
export function signOutQuestion(account: string): string {
  return `Sign out ${account}?`
}

/**
 * 2.1.3-beta.42 (lane MACP41, stage 8, #814): what a machine needs, in the Setup
 * section of its bar (the approved mockup "Machine setup and Left running" v1,
 * its section 3). One entry for each need of the table (the 33 rows of
 * shared/machine-setup-rows.ts SETUP_TABLE) that is ever drawn.
 *
 * - `name` is the label of its row, and its name in the quiet line Works while
 *   it works; `worksName` is that name where what was read is not the whole
 *   ability ("No idle sleep": the Check read the sleep setting, not that the
 *   machine stays awake).
 * - `state` is what the Check read, in the machine's terms; `stateTimed` is
 *   the same with the time the machine said ({time} is filled by sleepTimeText),
 *   used only where the Check kept the time. No state says what happens to a
 *   session: that is NOT SHOWN.
 * - A place is the exact spot on that machine, in that system's own words: a
 *   path of steps (the last is drawn strong) or one command (drawn with Copy
 *   command). `lead` says when the place applies; `hover` holds what does not
 *   fit a line. Nothing here names a user, an address or anything a machine
 *   printed.
 * A new word goes in this table, never inline in the page.
 */
export type SetupNeedId =
  | 'mac.connect' | 'mac.stay-awake' | 'mac.image-paste' | 'mac.paste-asks' | 'mac.hooks' | 'mac.containers'
  | 'windows.connect' | 'windows.connect-key' | 'windows.keep' | 'windows.stay-awake' | 'windows.hooks' | 'windows.containers'
  | 'linux.keep' | 'linux.stay-awake' | 'linux.containers'

export interface SetupPlaceWords {
  readonly lead?: string
  readonly path?: readonly string[]
  readonly command?: string
  readonly hover?: string
}

export interface SetupWords {
  readonly name: string
  readonly hover?: string
  readonly worksName?: string
  /** The hover of its name in Works, where what was read is narrower than the name says ("No idle sleep": the plugged-in value); else `hover`. */
  readonly worksHover?: string
  readonly state?: string
  readonly stateTimed?: string
  readonly places?: readonly SetupPlaceWords[]
}

function frozenSetupWords(table: Record<SetupNeedId, SetupWords>): Readonly<Record<SetupNeedId, SetupWords>> {
  for (const w of Object.values(table)) {
    for (const p of w.places ?? []) { if (p.path) Object.freeze(p.path); Object.freeze(p) }
    if (w.places) Object.freeze(w.places)
    Object.freeze(w)
  }
  return Object.freeze(table)
}

/** What the Check read of a Mac's and a Windows PC's sleep: the plugged-in value, not the battery's. */
const PLUGGED_IN = 'The value for when it is plugged in'

export const MACHINE_SETUP_WORDS: Readonly<Record<SetupNeedId, SetupWords>> = frozenSetupWords({
  // Mac. Connect names what is needed only when it works: a Mac that does not answer says its reason through the failure's own words.
  'mac.connect': { name: 'Connect' },
  'mac.stay-awake': {
    name: 'Stay awake',
    worksName: 'No idle sleep',
    // No stateTimed: pmset's sleep is the system's idle timer, which macOS keeps at 1 minute while the display decides when the Mac
    // sleeps, so its number is not when the Mac sleeps (review of stage 8, MINOR 1). The row says what was read and never a time.
    state: 'Sleeps when idle',
    // The Energy pane is a desktop Mac's; a laptop has the setting under Battery, Options. The record cannot tell them apart, so both
    // places are drawn (as Image paste draws its two), and the switch's own name, over the 60-character line rule, is the laptop place's
    // hover (review of stage 8, MINOR 3).
    places: [
      { path: ['System Settings', 'Energy', 'Prevent automatic sleeping when the display is off'] },
      { lead: 'On a laptop', path: ['System Settings', 'Battery', 'Options'], hover: 'Prevent automatic sleeping on power adapter when the display is off' },
    ],
    worksHover: PLUGGED_IN,
  },
  'mac.image-paste': {
    name: 'Image paste',
    hover: 'Image paste and Snap',
    state: 'Nobody signed in',
    places: [
      { path: ["Mac's own screen", 'Sign in'] },
      { lead: 'After a restart', path: ['System Settings', 'Users & Groups', 'Automatically log in as'], hover: 'Not with FileVault on, on a managed Mac, or with an Apple Account password' },
    ],
  },
  // 2.1.3-beta.44: what macOS asks on the Mac's own screen before a paste.
  'mac.paste-asks': {
    name: 'Image paste',
    hover: 'Image paste and Snap',
    state: 'macOS may ask',
    places: [
      { lead: 'If macOS asks, accept it on that Mac', path: ['On its own screen, or through Screen Sharing'] },
      { lead: 'The setting on that Mac', path: ['System Settings', 'Privacy and Security', 'Paste from Other Apps'] },
    ],
  },
  'mac.hooks': { name: 'Status line and hooks' },
  'mac.containers': { name: 'Containers' },
  // Windows.
  'windows.connect': {
    name: 'Connect',
    state: 'Does not start itself',
    places: [{ path: ['Services', 'OpenSSH SSH Server', 'Startup type', 'Automatic'] }],
  },
  'windows.connect-key': { name: 'Connect with a key' },
  'windows.keep': { name: 'Session kept', hover: 'Keep the session after a disconnect' },
  'windows.stay-awake': {
    name: 'Stay awake',
    worksName: 'No idle sleep',
    state: 'Sleeps when idle',
    stateTimed: 'Sleeps after {time}',
    places: [{
      path: ['Settings', 'System', 'Power & battery', 'Screen, sleep, & hibernate timeouts', 'Make my device sleep after'],
      hover: PLUGGED_IN,
    }],
    worksHover: PLUGGED_IN,
  },
  'windows.hooks': { name: 'Status line and hooks' },
  'windows.containers': { name: 'Containers' },
  // Linux.
  'linux.keep': { name: 'Session kept', hover: 'Keep the session after a disconnect' },
  'linux.stay-awake': {
    name: 'Stay awake',
    // logind's own term, with no verb: the Check reads an idle action that suspends and one that powers off, halts, reboots or kexecs the
    // machine as the same state, so no word says which (review of stage 8, MINOR 2). The same words with and without a time.
    state: 'Idle action on',
    stateTimed: 'Idle action: {time}',
    places: [
      { path: ['/etc/systemd/logind.conf', 'IdleAction=ignore'] },
      { lead: 'On a GNOME desktop', path: ['Power', 'Power Saving Options', 'Automatic Suspend'] },
    ],
  },
  'linux.containers': { name: 'Containers' },
})

/**
 * 2.1.3-beta.42 (lane MACP41, stage 9, #814): the two needs no Check can read (the setup table's failure-words rows, whose
 * connection working already proves them), named with their place beside the built words of a refusal (shared/
 * machine-setup-rows.ts refusalPlaceOf). Each leads with what to check, never with a cause. A Mac's second place is its
 * firewall: a connection that is not answered may be its block-all setting.
 */
export const MACHINE_REFUSAL_PLACES: Readonly<Record<'mac.connect' | 'windows.connect-key', readonly Readonly<SetupPlaceWords>[]>> = Object.freeze({
  'mac.connect': Object.freeze([
    Object.freeze({ lead: 'Check Remote Login', path: Object.freeze(['System Settings', 'General', 'Sharing', 'Remote Login']) }),
    Object.freeze({ lead: 'Check the firewall', path: Object.freeze(['System Settings', 'Network', 'Firewall']) }),
  ]),
  'windows.connect-key': Object.freeze([
    Object.freeze({ lead: 'For an administrator, check the key file', path: Object.freeze(['C:\\ProgramData\\ssh\\administrators_authorized_keys']) }),
  ]),
})

/**
 * The time a Check read for a sleep, in the words a person sets it in: whole
 * minutes ("10 min"), whole hours from two ("2 h"), else seconds ("45 s").
 * Only a whole number of seconds the Check kept is given to it.
 */
export function sleepTimeText(seconds: number): string {
  if (seconds % 3600 === 0 && seconds >= 7200) return `${seconds / 3600} h`
  if (seconds % 60 === 0) return `${seconds / 60} min`
  return `${seconds} s`
}
