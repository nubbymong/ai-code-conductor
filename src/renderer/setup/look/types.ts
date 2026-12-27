// What the views of the two pages after an update are given (2.1.3-beta.45): plain values only. Nothing here reads a store or the bridge; the pages that
// hold the rules and the state fill these in and take the calls back.
import type { MachineKind } from '../../../shared/machine-kinds'
import type { UnsupportedSystem } from '../../../shared/unsupported-machine'
import type { CardState } from '../../components/sidebar/Badges'

/** A session as its card shows it. */
export interface SessionLook {
  id: string
  name: string
  /** Its own colour (hex). */
  color: string
  /** Its assistant's id, or `shell`. */
  harness: string
  machine: string
  contextPercent?: number
  account?: { name: string; color: string }
  model?: string
  effort?: string
  /** What it does once it is back; a session that waits is asleep. */
  state?: CardState
}

/** Where the set-up of one machine stands. */
export type MachineState =
  /** Before the press; `stopped` after a Stop. */
  | { kind: 'ready'; stopped?: boolean }
  /** Setting up: the step in words and how far, 0 to 1. */
  | { kind: 'working'; step: string; progress: number }
  /** The machine asks: a password, a key's passphrase, or a key file. `again`: the last answer was not taken. `file`: the key file chosen so far. */
  | { kind: 'ask'; what: 'password' | 'passphrase' | 'key'; again?: boolean; file?: string }
  | { kind: 'silent' }
  /** The helper could not be put there; what the machine said. */
  | { kind: 'helper'; said: string }
  /** No helper for its system. `asked`: the page on GitHub was opened. */
  | { kind: 'unsupported'; system: UnsupportedSystem; asked?: boolean }
  /** It is set up. `coming`: the sessions (by id) that are not back yet; they come back one by one. */
  | { kind: 'done'; coming?: readonly string[] }

export interface MachineLook {
  id: string
  /** Its name, as typed so far. */
  name: string
  user: string
  address: string
  /** Its system, once it answered: its own mark stands in place of the plain one. */
  os?: MachineKind
  /** The sessions that wait for it, as cards. */
  sessions: readonly SessionLook[]
  state: MachineState
}

/** What a machine's controls call. */
export interface MachineCalls {
  onName: (id: string, name: string) => void
  /** Set up, Try again. */
  onGo: (id: string) => void
  /** Go on, with what was typed or chosen. */
  onAnswer: (id: string, value: string) => void
  onBrowse: (id: string) => void
  onStop: (id: string) => void
  onAskGitHub: (id: string) => void
}

/** One assistant's row. Its mark and its name come from its own entry, by `id`; every word comes in. */
export interface AssistantLook {
  id: string
  /** The line under its name. */
  line: string
  version?: string
  /** Its state in words: Not signed in. */
  fact?: string
  /** A saved config that uses it. */
  uses?: { name: string; color: string }
  /** Its button; `busy`: the word of what runs, with `stop` beside it. */
  action?: { word: string; busy?: boolean; stop?: string }
  /** How far what runs is, 0 to 1. */
  progress?: number
  done?: boolean
}

/** The rows under this computer's name. */
export type SubLook =
  | { kind: 'transcripts'; done: boolean }
  /** `progress`: how far the deleting is, 0 to 1, while it runs. */
  | { kind: 'logs'; size: string; state: 'open' | 'deleting' | 'done'; progress?: number }
  | { kind: 'screen'; state: 'open' | 'how' | 'reopen' | 'done'; olderMac?: boolean }

/** The one blue button of page 2: the way on, one row's own button (by the row's id), or the foot's button for every machine at once (with its word). */
export type Blue = 'open' | { row: string } | { all: string }
