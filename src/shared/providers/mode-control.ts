// A harness's mode control (2.1.3-beta.42, #847): what the session may do, as
// the harness itself says, and a way to change it in the running session.
//
// One optional member of the renderer descriptor (RendererProviderDescriptor
// .modeControl), set in each harness's own package. The status strip's one
// pill (components/strip/ModeControl.tsx) reads this member and nothing else:
// every mode, line and reading stays in the harness's package, and a harness
// without the member shows no pill. `current`, `modes` and `apply` are pure;
// `send` is the harness's existing typing door, as its model control's is
// (model-control.ts), and the answers are that control's.
//
// The reading never claims a safer mode than the session has: what the app
// asked for is never shown as what the session does once the session has said
// something else.
//
// No harness is named here.

import type { ModelApply, ModelSend, ModelSent } from './model-control'

/** A mode the harness offers, in its own order. */
export interface ModeChoice {
  readonly id: string
  readonly label: string
  /** What the menu row says of it, in the harness's words. */
  readonly hint: string
  /** A mode that asks no question, or that no sandbox holds. */
  readonly tone?: 'danger'
}

/** What the pill shows now. */
export interface ModeReading {
  /** A choice's id; null when the session is in none of them, or its mode is
   *  not known. */
  readonly id: string | null
  readonly label: string
  /** The reason behind what the pill shows. */
  readonly title: string
  readonly tone?: 'danger'
  /** Where it was read: the session's own record, the mode the run was
   *  started in, or the choice saved for the next start. */
  readonly from: 'session' | 'launch' | 'saved'
  /** The saved choice is applied at a start, not to this run. */
  readonly restart?: true
  /** Why the latest pick's line was not typed, where no pill was there to say
   *  it. Drawn after the pill. */
  readonly notSent?: string
}

/** The latest pick of the mode menu, as the harness's control keeps it on the
 *  session's record: what was asked for, and how it goes (a line being typed,
 *  one waiting for the running turn, typed, saved for the next start, or one
 *  refused, its line not typed). `why` holds the door's reason where no pill
 *  was there to say it. `n` names the pick: an answer that names an older one
 *  changes nothing. */
export interface ModePick {
  readonly n: number
  readonly mode: string
  readonly goes: 'typing' | 'turnEnd' | 'typed' | 'nextStart' | 'refused'
  readonly why?: string
}

/** What a pick does: the model control's answers. A line may be followed by
 *  one more (`then`), typed only when the first one was. `before`: what the
 *  record takes before anything is typed. `pick`: the name of this pick, which
 *  its answers carry back. `note`: what the strip says once it was typed. */
export type ModeApply<Patch> =
  | Exclude<ModelApply<Patch>, { readonly kind: 'line' } | { readonly kind: 'picker' }>
  | { readonly kind: 'picker'; readonly before?: Patch }
  | { readonly kind: 'line'; readonly line: string; readonly then?: string; readonly before: Patch; readonly pick: number; readonly note?: string }

export interface ModeControl<Rec, Patch> {
  readonly modes: (rec: Rec) => readonly ModeChoice[]
  readonly current: (rec: Rec) => ModeReading
  readonly apply: (rec: Rec, id: string) => ModeApply<Patch>
  /** The harness's existing typing door, for a line or its picker. `waiting`
   *  is told what to show while the line waits for the running turn. */
  readonly send: (rec: Rec, what: ModelSend, waiting?: (note: string) => void) => ModelSent | Promise<ModelSent>
  /** A line of pick `pick` waits for the running turn: what the record takes
   *  of that, or null where a later pick stands. */
  readonly waiting: (rec: Rec, pick: number) => Patch | null
  /** A line of pick `pick` was typed, or was not (`more`: another line of it
   *  follows; `unseen`: why it was not, given where no pill is there to say
   *  it): what the record takes, or null where a later pick stands, and then
   *  nothing of the answer is said or followed. */
  readonly answered: (rec: Rec, pick: number, typed: boolean, more?: boolean, unseen?: string) => Patch | null
  /** The record changed what the session itself says it may do (`before`: the
   *  record as it was): what the tab keeps of it for its next start, or null. */
  readonly observed?: (rec: Rec, before: Rec) => Patch | null
}
