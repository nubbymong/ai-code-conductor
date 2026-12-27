// The state vocabulary (2.1.3-beta.42, lane FMAP): the one place that says what
// a state word means. A word is listed once, so one word means one thing
// everywhere. Where the app draws a state from a table of its own words
// (CARD_STATE_SAY, LINK_WORDS, TOAST_WORDS), an element names the table and its
// key, and the judge checks the table's word is this word. It grows with each
// layer mapped.
export const STATES = {
  'open': { word: 'open', means: 'the tab in front' },
  'sleeping': { word: 'sleeping', means: 'the session has said nothing for a while; its tab steps back' },
  'ended': { word: 'ended', means: "the session's process has ended; its tab steps back" },
  'pinned': { word: 'pinned', means: 'a page kept as a tab of its own' },
  'not-pinned': { word: 'not pinned', means: 'a page that is only in the page tab' },
  'needs-you': { word: 'needs you', means: 'waits for an answer from you' },
  'error': { word: 'error', means: 'the session hit an error' },
  'disconnected': { word: 'disconnected', means: 'its link to the session is lost or off' },
  'watchdog-retry': { word: 'Watchdog retry', means: 'the Watchdog is retrying for you' },
  'watchdog-gave-up': { word: 'Watchdog gave up', means: 'the Watchdog stopped retrying' },
  'attaching': { word: 're-attaching', means: 'a kept session is being joined again' },
  'restarting': { word: 'restarting', means: 'the session starts again' },
  'canvas-waiting': { word: 'canvas waiting', means: 'a canvas review is waiting on you' },
  'decision-unsent': { word: 'decision unsent', means: 'a canvas decision has not reached the agent' },
  'decision-failed': { word: 'decision failed', means: 'a canvas decision could not reach the agent' },
  'channel': { word: 'channel', means: 'the session loads a channel, so messages can arrive that nobody typed' },
  'left-out': { word: 'left out', means: 'a saved argument was left out of the start' },
  'not-started': { word: 'did not start', means: 'the newest session of the account was refused before it started' },
  'started-unchecked': { word: 'started unchecked', means: 'the newest session of the account started with something not checked' },
  'ticked': { word: 'ticked', means: 'chosen: the press brings it back' },
  'unticked': { word: 'not ticked', means: 'left out of the press' },
  'approving': { word: 'approve in your browser', means: 'a sign-in waits for your approval in the browser' },
  'chosen': { word: 'chosen', means: 'the one of a few that the answer takes' },
  'not-chosen': { word: 'not chosen', means: 'one of a few that the answer does not take' },
  'switch-waiting': { word: 'switch waiting', means: 'a switch to another account waits for the work to end' },
  'on-account': { word: 'on this account', means: 'the account the session runs on' },
  'ready': { word: 'ready', means: 'installed, supported and signed in' },
  'not-installed': { word: 'not installed', means: 'the program is not on this computer' },
  'not-signed-in': { word: 'not signed in', means: 'no account is signed in' },
  'held': { word: 'held', means: 'a button waits for what the page still needs' },
  'signing-in': { word: 'signing in', means: 'a sign-in of the account is open in a tab' },
  'working': { word: 'working', means: 'the agent is at work' },
  'idle': { word: 'idle', means: 'nothing is running and nothing is asked' },
  'shown': { word: 'shown', means: 'its words or figures are on screen, and change by themselves' },
} as const satisfies Readonly<Record<string, { word: string; means: string }>>

export type StateId = keyof typeof STATES
