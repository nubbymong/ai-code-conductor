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
  /** The mode picked and not yet read from the session, by its label. */
  readonly asked?: string
}

/** What a pick does: the model control's answers. A line may be followed by
 *  one more (`then`), typed only when the first one was. `asked`: the mode
 *  the line asks for, kept on the record until the session says it. `before`:
 *  what the record takes before the line is typed; `keep`: once it was typed.
 *  `note`: what the strip says of it then. */
export type ModeApply<Patch> =
  | Exclude<ModelApply<Patch>, { readonly kind: 'line' }>
  | { readonly kind: 'line'; readonly line: string; readonly then?: string; readonly before?: Patch; readonly keep?: Patch; readonly asked: string; readonly note?: string }

export interface ModeControl<Rec, Patch> {
  readonly modes: (rec: Rec) => readonly ModeChoice[]
  readonly current: (rec: Rec) => ModeReading
  readonly apply: (rec: Rec, id: string) => ModeApply<Patch>
  /** The harness's existing typing door, for a line or its picker. `waiting`
   *  is told what to show while the line waits for the running turn. */
  readonly send: (rec: Rec, what: ModelSend, waiting?: (note: string) => void) => ModelSent | Promise<ModelSent>
  /** The record changed what the session itself says it may do (`before`: the
   *  record as it was): what the tab keeps of it for its next start, or null. */
  readonly observed?: (rec: Rec, before: Rec) => Patch | null
}
