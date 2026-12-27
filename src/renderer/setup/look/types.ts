// What the views of the two pages after an update are given (2.1.3-beta.45): plain values only. Nothing here reads a store or the bridge; the pages that
// hold the rules and the state fill these in and take the calls back. A machine's set-up is said in the words of its record (../machine-setup.ts).
import type { ReactElement } from 'react'
import type { MachineKind } from '../../../shared/machine-kinds'
import type { RemoteSignInQuestion } from '../../../shared/remote-sign-in'
import type { CardState } from '../../components/sidebar/Badges'
import type { MachineState } from '../machine-setup'

export type { MachineState }

/** Draws the card of a session that is back from its live tab; the page gives it, as this folder reads no store. */
export type BackCard = (props: { s: SessionLook; machine: string }) => ReactElement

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

/** What ssh asks while a step runs. `again`: the answer before was not taken. */
export interface MachineQuestionLook {
  kind: RemoteSignInQuestion['kind']
  again: boolean
}

export interface MachineLook {
  id: string
  /** Its name, as typed so far. */
  name: string
  /** The name the field goes back to when it is left empty. */
  fallback?: string
  user: string
  address: string
  /** Its system, once it answered: its own mark stands in place of the plain one. */
  os?: MachineKind
  /** The sessions that wait for it, as cards. */
  sessions: readonly SessionLook[]
  state: MachineState
  question?: MachineQuestionLook | null
  /** A Stop can hold now. */
  canStop?: boolean
  /** How far a set-up is, 0 to 1. */
  progress?: number
  /** Once set up: the sessions (by id) that are not back yet. */
  coming?: readonly string[]
  /** Once set up: those that ended, or could not start: neither back nor on the way. */
  gone?: readonly string[]
  /** Not supported: the page on GitHub was opened. */
  asked?: boolean
  /** The key file chosen so far. */
  keyFile?: string
  /** Once set up: how a card that is back is drawn. */
  card?: BackCard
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
  /** What is said under the row: what a press will run, a restart that may help. */
  notes?: readonly string[]
  /** The command a press runs, and the lines a run printed. */
  command?: string
  lines?: readonly string[]
  /** Other ways to sign in. */
  ways?: ReadonlyArray<{ id: string; title: string }>
}

/** The rows under this computer's name. */
export type SubLook =
  | { kind: 'transcripts'; done: boolean }
  /** `progress`: how far the deleting is, 0 to 1, while it runs, where it is known. */
  | { kind: 'logs'; size: string; state: 'open' | 'deleting' | 'done'; progress?: number }
  | { kind: 'screen'; state: 'open' | 'how' | 'reopen' | 'blocked' | 'done'; olderMac?: boolean }

/** The one blue button of page 2: the way on, one row's own button (by the row's id), or the foot's button for every machine at once (with its word). */
export type Blue = 'open' | { row: string } | { all: string }
