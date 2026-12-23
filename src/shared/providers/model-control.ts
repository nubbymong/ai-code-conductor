// A harness's model and effort control (2.1.3-beta.38, lane PICKM38; ADR-053).
//
// One optional member of the renderer descriptor (RendererProviderDescriptor
// .modelControl), set in each harness's own package. The status strip's two
// controls, Model and Effort (components/strip/ModelEffortControls.tsx), read
// this member and nothing else: every list, level, slug and command stays in
// the harness's package, and a harness without the member shows neither
// control. Each function is pure: of the registry main hands the window, the
// session's record and its run (on the record), except `send`, which is the
// harness's existing typing door.
//
// No harness is named here.

/** A model the harness offers, in its own order. */
export interface ModelChoice {
  /** What the harness's line or its options take. */
  readonly id: string
  /** Its name as the harness names it. */
  readonly label: string
  /** Shown under More versions, not on top. */
  readonly older: boolean
  /** Muted data at its end (the version an alias runs today). */
  readonly end?: string
}

/** A level the model runs, lightest first. */
export interface LevelChoice {
  readonly id: string
  readonly label: string
  /** A mode the harness keeps as a level of its own, in place of the others:
   *  its row stands last, under a line; applyLevel turns it on, and off when
   *  it is the level read. */
  readonly mode?: true
  /** One sentence, the row's hover. */
  readonly tip?: string
}

/** The id of Default: the harness's own choice, at the next start (both
 *  menus list it first while `byDefault`). */
export const DEFAULT_CHOICE = ''

/** What the session's record reads now. */
export interface ModelReading {
  /** The model ticked: a row's id, DEFAULT_CHOICE, or null when none is placed. */
  readonly model: string | null
  /** Its name as the harness names it, for the Model control; null when none is read. */
  readonly name: string | null
  /** The level ticked: a level's id, DEFAULT_CHOICE, or null when none is read. */
  readonly level: string | null
  /** The choice is for the next start: both menus list Default first. */
  readonly byDefault: boolean
  /** A press on either control opens the harness's own picker; no menu is drawn. */
  readonly picker: boolean
}

/** What a pick does: type one line at the harness's ready, empty prompt (and
 *  keep `keep` on the record once it is typed); open the harness's own
 *  picker; save it on the session's options for its next start; or nothing,
 *  with a state of 1 to 4 words. */
export type ModelApply<Patch> =
  | { readonly kind: 'line'; readonly line: string; readonly keep?: Patch }
  | { readonly kind: 'picker' }
  | { readonly kind: 'nextStart'; readonly save: Patch }
  | { readonly kind: 'refused'; readonly why: string }

/** What the typing door is handed. */
export type ModelSend = { readonly kind: 'line'; readonly line: string } | { readonly kind: 'picker' }

/** The door's answer: typed (with what drops a pending Enter, if one waits),
 *  or the door's own reason. */
export type ModelSent = { readonly typed: true; readonly cancel?: () => void } | { readonly typed: false; readonly reason: string | null }

/** Why a pick builds nothing: it is not a row or a level the menu drew, or
 *  it fails the harness's own check of what may be typed. */
export const NOT_OFFERED = 'Not offered'

export interface ModelControl<Registry, Rec, Patch> {
  /** The rows, in the harness's own order. */
  readonly models: (registry: Registry, rec: Rec) => readonly ModelChoice[]
  /** The levels the model the record reads runs, lightest first: every level
   *  of the harness when the model cannot be placed; none when it runs none. */
  readonly levels: (registry: Registry, rec: Rec) => readonly LevelChoice[]
  readonly current: (registry: Registry, rec: Rec) => ModelReading
  readonly applyModel: (registry: Registry, rec: Rec, id: string) => ModelApply<Patch>
  readonly applyLevel: (registry: Registry, rec: Rec, id: string) => ModelApply<Patch>
  /** The harness's existing typing door, for a line or its picker. `waiting`:
   *  told, in the words to show, when what was picked waits for the CLI's
   *  turn to end (#853); the answer comes once it has gone. */
  readonly send: (rec: Rec, what: ModelSend, waiting?: (note: string) => void) => ModelSent | Promise<ModelSent>
}
