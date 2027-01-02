// The words of "after an update" (2.1.3-beta.45, the approved drawing), and which of page 1's lines a person reads.
// A line is tagged with the first version that brought what it says, so who reads it follows from the order of
// versions: a person from a stable release reads the five big ones, a person from a beta on the way to this release
// (the betas published as 2.1.3 among them) what came after theirs.
import { REMOTE_ROUTE_ACTION_WORDS } from '../../shared/remote-machines'
import { compareVersions } from '../../shared/version-order'
import type { Road } from './update-due'

export const APP_WAS = 'AI Code Conductor'
export const APP_WAS_FIRST = 'Claude Command Center'
/** The version that brought the name the app has now. */
export const NAME_BROUGHT_IN = '2.2.0-beta.1'
/** The version that dropped the first name. */
const FIRST_NAME_DROPPED_IN = '2.1.0-beta.6'

/** The name the person had the app under, or null when they know it by the one it has now. */
export function oldNameFor(seen: string | undefined): string | null {
  if (seen === undefined) return APP_WAS
  if (compareVersions(seen, NAME_BROUGHT_IN) >= 0) return null
  return compareVersions(seen, FIRST_NAME_DROPPED_IN) < 0 ? APP_WAS_FIRST : APP_WAS
}

export const SAME_APP = 'Same app, new name. Your sessions and settings came with you.'

export type PickId = 'needs' | 'machines' | 'away' | 'switch' | 'back' | 'here'

export interface Pick {
  id: PickId
  title: string
  words: string
  /** What a screen reader hears of the picture of this part. */
  say: string
}

export const PICKS: Readonly<Record<PickId, Pick>> = {
  needs: { id: 'needs', title: 'Session status', words: 'Shows which session needs you', say: 'The card of Checkout flow, with its mark, and the question it waits on' },
  machines: { id: 'machines', title: 'Machines', words: 'Linux, Mac and Windows, by name', say: 'The Machines page: the card of build-server, with its two sessions' },
  away: { id: 'away', title: 'Codex', words: 'Now on your other machines too', say: 'A Codex session at work on build-server, with its status line' },
  switch: { id: 'switch', title: 'Switch account', words: "Shows each account's week", say: 'The Switch account list above the status line' },
  back: { id: 'back', title: 'Sessions come back', words: 'They open again by themselves', say: 'The Restoring screen, with 6 of 6 sessions back' },
  here: { id: 'here', title: 'This computer', words: 'Your sessions show its name', say: "A session's header, with this computer's name" },
}

/** What a person from a beta on the way to this release reads, with the version that brought each. */
const SINCE: ReadonlyArray<{ id: PickId; words: string; arrived: string }> = [
  { id: 'needs', words: 'Sessions stay marked after an update', arrived: '2.1.3-beta.43' },
  { id: 'switch', words: "One list, with each account's week", arrived: '2.1.3-beta.44' },
  { id: 'back', words: 'Every tab is ready to use', arrived: '2.1.3-beta.43' },
  { id: 'here', words: 'Your sessions show its name', arrived: '2.2.0-beta.1' },
]

/** The most lines a person from a beta reads. */
const SINCE_MAX = 3

/** The lines page 1 lists, first one lit. */
export function picksFor(road: Road, seen: string | undefined): Pick[] {
  if (road === 'stable' || seen === undefined) return (['needs', 'machines', 'away', 'switch', 'back'] as const).map((id) => PICKS[id])
  return SINCE.filter((l) => compareVersions(l.arrived, seen) > 0).slice(0, SINCE_MAX).map((l) => ({ ...PICKS[l.id], words: l.words }))
}

export const FULL_LIST_LINK = 'Everything that changed'
export const WHATS_NEW = "What's new"
export const CONTINUE = 'Continue'
export const OPEN_SESSIONS = 'Open my sessions'
export const FINISH_HEADING = 'Finish setting up'
export const ALL_SET = "You're all set"
export const NAME_LINE = 'Name this computer. Your sessions show the name.'
export const THIS_COMPUTER = 'This computer'
export const HELPER_LINE = 'Adds a helper there that keeps your sessions running.'
export const WAITING_FOR = 'Waiting for it:'
export const COMING_BACK = 'Coming back:'
export const BACK_LABEL = 'Back:'
export const STAYS_SAVED = 'Stays in Saved:'
export const STAY_SAVED = 'Stay in Saved:'
export const SET_UP = 'Set up'
export const SET_UP_AND_START = REMOTE_ROUTE_ACTION_WORDS.install
export const SET_UP_BOTH = 'Set up both machines'
export const setUpAll = (n: number): string => `Set up all ${n} machines`
export const setUpWaiting = (name: string): string => `Setting up ${name}`
export const notSetUp = (name: string): string => `${name} is not set up`
export const MAY_STILL_RUN = 'It may still be running there. Set up brings it back.'
export const WINDOW_TITLE = 'Set up this machine'
export const UNSUPPORTED_TITLE = 'This machine is not supported'
// What the tab of a machine says while its set-up waits for the person or has failed (machine-tab.ts).
export const tabAsksPassword = (name: string): string => `${name} asks for a password`
export const tabAsksPassphrase = (name: string): string => `${name} asks for a key passphrase`
export const tabNoKey = (name: string): string => `${name}: none of your keys was taken`
export const tabNoAnswer = (name: string): string => `${name} does not answer`
export const tabHelperFailed = (name: string): string => `${name}: the helper could not be put there`
export const tabUnsupported = (name: string): string => `${name} is not supported`
export const MACHINE_NAME_LABEL = 'Machine name'
export const NAME_MAX = 40

// What a machine's row says of each step and failure.
export const SILENT = 'It does not answer. Check that it is on, then try again.'
export const passwordFor = (user: string, address: string): string => `Password for ${user} at ${address}`
export const BAD_PASSWORD = 'That password was not taken. Type it again.'
export const BAD_PASSPHRASE = 'That passphrase was not taken. Type it again.'
export const NO_KEY = 'None of your keys was taken. Choose a key file.'
/** `reason`: main's sentence for the refused step, the app's own words (machine-setup.ts failedState). */
export const helperFailed = (reason: string): string => `The helper could not be put there.${reason ? ` ${reason}.` : ''}`
export const PASSWORD_FIRST = 'Type the password first.'
export const PASSPHRASE_FIRST = 'Type the passphrase first.'
export const KEY_FIRST = 'Choose a key file first.'
export const TRY_AGAIN = 'Try again'
export const GO_ON = 'Go on'
export const STOPPED = 'Stopped. Set up goes on from here.'
export const STEP_CONNECTING = 'Connecting'
export const STEP_PASSWORD = 'Checking the password'
export const STEP_KEY = 'Trying the key'
export const STEP_HELPER = 'Adding the helper'
export const stepBringing = (n: number, name: string): string => (n === 1 ? `Bringing ${name} back` : `Bringing its ${n} sessions back`)

// The rows only an update has.
export const TRANSCRIPTS_TITLE = 'Transcripts'
export const TRANSCRIPTS_LINE = 'This app lists your conversations so you can search them. Settings can turn the list off.'
export const OK = 'OK'
export const LOGS_TITLE = 'Old terminal logs'
export const LOGS_LINE = 'Recorded by older versions and no longer read.'
export const DELETE = 'Delete'
export const deleteSize = (size: string): string => `Delete ${size}`
export const CANCEL = 'Cancel'
export const CLOSE = 'Close'
export const DELETED = 'Deleted'
export const SCREEN_TITLE = 'Screen recording'
export const SCREEN_LINE = 'Snap needs it to put a picture of your screen into a session.'
export const NOT_ALLOWED = 'Not allowed yet'
export const ALLOW = 'Allow'
export const OPEN_SETTINGS = 'Open System Settings'
export const QUIT_REOPEN = 'Quit and reopen'
export const screenHow = (appName: string, older: boolean): string =>
  `Switch on ${appName} under ${older ? 'Screen Recording' : 'Screen & System Audio Recording'}, then quit and reopen the app.`
export const TOO_OLD_FOR_TWO = 'Too old for more than one account'
export const usesIt = (name: string): string => `${name} uses it.`
export const codingAssistant = (publisher: string): string => `${publisher}'s coding assistant`

// The views' own words (the two pages, the window that sets up one machine and the tab of a machine not set up).
/** The line over the brand label, for a person who had the app under its old name. */
export const isNow = (oldName: string): string => `${oldName} is now`
export const BACK = 'Back'
export const STOP = 'Stop'
export const SETTING_UP = 'Setting up'
export const BROWSE = 'Browse'
export const PASSWORD_FIELD = 'Password'
export const KEY_FIELD = 'Key file'
export const passwordLabel = (user: string): string => `Password for ${user} on this machine`
export const keyLabel = (user: string): string => `Key file for ${user} on this machine`
export const userAt = (user: string, address: string): string => `${user} at ${address}`
export const COMPUTER_NAME_LABEL = "This computer's name"
export const THE_HELPER = 'The helper'
export const DONE = 'Done'
export const SESSIONS_WAIT = 'Sessions that wait for it'
export const SESSIONS_COMING = 'Sessions that are coming back'
export const SESSIONS_BACK = 'Sessions that are back'
export const SESSIONS_STAY = 'Sessions that stay in Saved'
export const pageOf = (n: number, of: number): string => `Page ${n} of ${of}`
export const DELETING = 'Deleting'
export const deletingSize = (size: string): string => `Deleting ${size}`
export const TRANSCRIPTS_DONE = 'This app lists your conversations so you can search them.'
export const LOGS_DONE = 'Recorded by older versions.'
export const savedConfig = (name: string): string => `A saved config: ${name}`
export const BLOCKED = 'Blocked'
// A key's passphrase (the drawing has no case for one).
export const PASSPHRASE_FIELD = 'Passphrase'
export const PASSPHRASE_LINE = 'Your key has a passphrase. Type it.'
export const passphraseLabel = (user: string): string => `Passphrase of the key for ${user} on this machine`
