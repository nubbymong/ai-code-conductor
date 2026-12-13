/**
 * The words of the update flow's machines page (2.1.3-beta.38, the upgrade
 * migration): closed maps from a row's state to its words (no sentence, no
 * full stop) and its actions (one to three words each). Words the app says
 * elsewhere are reused from there, so one state has one wording: Needs
 * helper and Install (the remote cutover's tab state), Added, Ended, Not
 * reachable and End (the Machines page's). The consent lines are the Add
 * panel's, unchanged (renderer/components/machines/words.ts).
 */
import { MACHINE_ACTIONS, MACHINE_REASON_WORDS, MACHINE_STATE_WORDS, MACHINE_WORDS, type MachineReasonCode } from './machine-reason-words'
import { REMOTE_ROUTE_ACTION_WORDS, REMOTE_ROUTE_STATES } from './remote-machines'

/** A machine row's state on the page. */
export type MoveRowState = 'needsHelper' | 'installing' | 'added' | 'notReached' | 'skipped' | 'refused'
/** A left-running session's state on the page. */
export type MoveLeftState = 'underTmux' | 'ending' | 'ended' | 'notReached' | 'needsSudo' | 'unavailable'
/** A row's action. */
export type MoveAction = 'install' | 'skip' | 'retry' | 'end'

export const MOVE_ACTION_WORDS: Readonly<Record<MoveAction, string>> = Object.freeze({
  install: REMOTE_ROUTE_ACTION_WORDS.install,
  skip: 'Skip',
  retry: REMOTE_ROUTE_ACTION_WORDS.retry,
  end: MACHINE_ACTIONS.end,
})

/** Each machine row state's words and actions. A refused row says its own
 *  reason's state (MACHINE_REASON_WORDS) and offers nothing. */
export const MOVE_ROW_STATES: Readonly<Record<Exclude<MoveRowState, 'refused'>, Readonly<{ state: string; actions: readonly MoveAction[] }>>> = Object.freeze({
  needsHelper: { state: REMOTE_ROUTE_STATES.notAdded.state, actions: ['install', 'skip'] },
  installing: { state: 'Installing', actions: [] },
  added: { state: MACHINE_WORDS.done.add, actions: [] },
  notReached: { state: MACHINE_STATE_WORDS.notReachable, actions: ['retry', 'skip'] },
  skipped: { state: 'Skipped', actions: [] },
})

/** A refused row's state: its reason's own. */
export function refusedState(code: MachineReasonCode | undefined): string {
  return (code ? MACHINE_REASON_WORDS[code].state : undefined) ?? 'Not available'
}

/** Each left-running session state's words and actions. `unavailable`: End ran
 *  nothing (the plan no longer offers that session, or the door refused), so
 *  it says what a refused machine row says when its reason has no state of
 *  its own (refusedState), and offers nothing. */
export const MOVE_LEFT_STATES: Readonly<Record<MoveLeftState, Readonly<{ state: string; actions: readonly MoveAction[] }>>> = Object.freeze({
  underTmux: { state: 'Under tmux', actions: ['end'] },
  ending: { state: 'Under tmux', actions: [] },
  ended: { state: MACHINE_WORDS.done.end, actions: [] },
  notReached: { state: MACHINE_STATE_WORDS.notReachable, actions: ['end'] },
  needsSudo: { state: 'Needs sudo', actions: [] },
  unavailable: { state: refusedState(undefined), actions: [] },
})

/** The page's own words: its heading, its sessions group, its two actions. */
export const MOVE_PAGE_WORDS = Object.freeze({
  heading: 'Machines',
  sessions: 'Sessions',
  installAll: 'Install all',
  continue: 'Continue',
})
