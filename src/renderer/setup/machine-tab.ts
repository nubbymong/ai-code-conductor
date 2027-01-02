// What the tab of a session on a machine that is not set up says (2.1.3-beta.45, rulings R4 and R7 of the approved
// drawing): the machine's own name, what is missing, and the button that goes on. One place for these words: the toast
// main's route note raises (lib/routeStateToast.ts) and the notices a set-up's record sends say the same. Pure.
import type { MachineState } from './machine-setup'
import {
  GO_ON, MAY_STILL_RUN, SET_UP_AND_START, TRY_AGAIN, notSetUp, setUpWaiting, tabAsksPassphrase, tabAsksPassword, tabHelperFailed, tabNoAnswer, tabNoKey, tabUnsupported,
} from './update-words'

/** The giver of a terminal's route note: the start note's, so a newer note of the same terminal takes its place. */
export const routeNoteOrigin = (ptyId: string): string => `start:${ptyId}`

export interface MachineTabNotice {
  text: string
  /** The line under it: an older persistent session may still run on the machine. */
  hint?: string
  /** The button's word; null while nothing waits for a press. */
  action: string | null
}

export interface MachineTabFacts {
  name: string
  state: MachineState
  /** ssh asks for this now, while a step runs. */
  asks: 'password' | 'passphrase' | null
  /** The config keeps its session on the machine (SSH Persistent). */
  persistent: boolean
}

/** Null once the machine is set up: there is nothing to say. */
export function machineTabNotice({ name, state, asks, persistent }: MachineTabFacts): MachineTabNotice | null {
  if (state.kind === 'done') return null
  if (state.kind === 'working') {
    if (asks) return { text: asks === 'passphrase' ? tabAsksPassphrase(name) : tabAsksPassword(name), action: GO_ON }
    return { text: setUpWaiting(name), action: null }
  }
  if (state.kind === 'password') return { text: tabAsksPassword(name), action: GO_ON }
  if (state.kind === 'key') return { text: tabNoKey(name), action: GO_ON }
  if (state.kind === 'passphrase') return { text: tabAsksPassphrase(name), action: TRY_AGAIN }
  if (state.kind === 'silent') return { text: tabNoAnswer(name), action: TRY_AGAIN }
  if (state.kind === 'helper') return { text: tabHelperFailed(name), action: TRY_AGAIN }
  if (state.kind === 'unsupported') return { text: tabUnsupported(name), action: null }
  return { text: notSetUp(name), ...(persistent ? { hint: MAY_STILL_RUN } : {}), action: SET_UP_AND_START }
}
