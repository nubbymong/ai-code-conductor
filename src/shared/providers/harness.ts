// S2.7.3, the harness contract (owner change 1 of the one-session-record plan):
// what a harness OWES the app, written once as one checklist in three levels,
// and the type of the claim each provider package makes against it. Data and
// types only: the one judge of a claim is src/main/providers/core/harness.ts
// (harnessProblems), and the conformance test holds every registered package
// to its claim (tests/wp1/provider-conformance.test.ts).
//
// Not a capability. A capability (capabilities.ts) says what a build can do on
// a system; a level says what a harness owes the app. The two lists are kept
// apart and never merged.
//
// The checklist is 21 items. It is written to what a THIRD harness needs, not to
// what two did: the program's own config rows, its models and effort, an image
// pasted into its tab, the app's tools offered to it, its sign-in and its token
// prices are items too, and the items that were already there say how a harness
// may do them (a status from the program's own event stream, a usage that is no
// window, a launch that owns a side process). Nothing here is a program's own
// API: each harness's package owns that, and says which versions it supports.

/** The three levels, in order: each owes every item of the levels before it. */
export const HARNESS_LEVELS = ['basic', 'middle', 'full'] as const
export type HarnessLevel = (typeof HARNESS_LEVELS)[number]

/** Where a session of the harness runs: a tab on this computer, this computer
 *  through the session helper, and another machine through the helper. */
export const HARNESS_PLACES = ['local', 'helperHere', 'helperThere'] as const
export type HarnessPlace = (typeof HARNESS_PLACES)[number]

/** The closed checklist, the owner's list item by item. `places`: whether the
 *  item is owed at each place (a name, an icon, a launch line, the options and
 *  the token prices have none). */
export const HARNESS_ITEMS = [
  // Basic.
  { id: 'name', level: 'basic', places: false },
  { id: 'icon', level: 'basic', places: false },
  { id: 'launchLine', level: 'basic', places: false },
  /** The harness's own config rows (each row's id, kind, values, default and
   *  the launch field it fills) and the part of a launch they fill. */
  { id: 'options', level: 'basic', places: false },
  /** A tab on this computer, or on a machine through the helper. A launch may
   *  own one side process (a private server beside the terminal) that starts
   *  and ends with the tab (LaunchSideProcess). */
  { id: 'tab', level: 'basic', places: true },
  /** Restart and close: the side process ends with the tab, too. */
  { id: 'restartClose', level: 'basic', places: true },
  /** Working, Needs you and Done, from the program's own status: its hooks, or
   *  its own event stream (ProviderStatusStream), or, as a fallback, its screen. */
  { id: 'status', level: 'basic', places: true },
  // Middle adds.
  /** The program's events: its hooks, or its own event stream. */
  { id: 'events', level: 'middle', places: true },
  /** The status line: the model and the context used. */
  { id: 'statusLine', level: 'middle', places: true },
  /** The models and effort levels the harness runs, and how a pick applies: now,
   *  at the next start, or in the harness's own picker. */
  { id: 'modelEffort', level: 'middle', places: true },
  /** An image pasted or snapped into a tab reaches the program by its own
   *  route, or the gap is named. */
  { id: 'imagePaste', level: 'middle', places: true },
  /** The app's tools (Agent Canvas, Vision, Code review, Ask Conductor's app
   *  state) offered to each launch through the program's own MCP setup, with the
   *  session's own credential. */
  { id: 'agentTools', level: 'middle', places: true },
  // Full adds.
  { id: 'accountIsolation', level: 'full', places: true },
  /** The user's own settings of the program reach an account the app added, less what would change who signs in or
   *  where its work goes (ProviderSettingsPart, ADR-068). */
  { id: 'settings', level: 'full', places: true },
  /** The mode the session really runs in (what it may do without asking) is shown and changed in the running session, by the
   *  harness's own window member (ModeControl, mode-control.ts), or the gap is named. */
  { id: 'mode', level: 'full', places: true },
  /** Add an account, read whether it is signed in, sign it out. */
  { id: 'signIn', level: 'full', places: true },
  /** An account's allowance in windows, or a money budget or monthly allowance
   *  (ProviderUsageKind, on the package's usage reading), or none at all: a key
   *  paid per use is the per-token status the accounts view has, and a harness
   *  with no allowance (a local model) gives a reading with no window. A kind a
   *  view does not know is never drawn as zero. */
  { id: 'weeklyUsage', level: 'full', places: true },
  /** Token counts per turn, read from the harness's own record, and each
   *  model's price, or a declared basis with no price (a plan's allowance, a
   *  local model: HarnessPriceBasis, from the package's pricing operations):
   *  never a made-up zero. This computer's record, so no places. */
  { id: 'tokenomics', level: 'full', places: false },
  /** Switch account, with the conversation carried. */
  { id: 'switchCarry', level: 'full', places: true },
  /** Resume after a restart, a crash and an update. */
  { id: 'resume', level: 'full', places: true },
  { id: 'sentinel', level: 'full', places: true },
] as const satisfies ReadonlyArray<{ readonly id: string; readonly level: HarnessLevel; readonly places: boolean }>
export type HarnessItemId = (typeof HARNESS_ITEMS)[number]['id']

/** A row of the app's own code that does an item for a first-party harness
 *  today: the file (from the repository root, with forward slashes) and the
 *  name it exports. */
export interface HarnessBuiltIn {
  readonly file: string
  readonly export: string
}

/** The one gap name for an item the app's own code still does for a harness,
 *  where its package has no member that does it yet. A gap like any other for
 *  the judge; the conformance test pins a list of them of its own, with a
 *  ceiling that only goes down. A real gap (the harness does not do the item)
 *  is named for what is missing instead. */
export const HARNESS_SEAM_GAP = 'doneInAppCode'

/** How one item, or one item at one place, is done: exactly one of the
 *  package's own seam members (dotted paths from the package, such as
 *  `session.buildSpawnCommand`; or from the harness's window part, such as
 *  `descriptor.icon`, resolved on the window descriptor for the same id), a
 *  built-in row, or a known gap by name. */
export type HarnessCell =
  | { readonly members: readonly string[] }
  | { readonly builtIn: HarnessBuiltIn }
  | { readonly gap: string }

/** An item with places: one cell at each place. */
export type HarnessPlacedCells = Readonly<Record<HarnessPlace, HarnessCell>>

/** A package's claim: its level, and a cell (or a cell at each place) for
 *  every item at or below that level. */
export interface HarnessClaim {
  readonly level: HarnessLevel
  /** Declared by a first-party harness (the two the app ships), the only claims
   *  that may carry a built-in row: the judge refuses a built-in row in any
   *  other claim. It is a fact of the claim, not a test of the harness's id: a
   *  harness added to the registry is not first-party until its claim says so,
   *  and the conformance test pins which claims do. */
  readonly firstParty?: true
  readonly items: Readonly<Partial<Record<HarnessItemId, HarnessCell | HarnessPlacedCells>>>
}

/** What a session reads as, from any source: the three states the app shows.
 *  Two are the app's own words (AskSessionState in shared/ask-app-state.ts:
 *  working, needs-you). The finished state is spelled `done`, the word of the
 *  attention list the harness definition names (Working, Needs you, Done); the
 *  app's ask state calls the same state `idle`. The same three whether a
 *  harness's hooks, its own event stream or its screen say it. */
export const HARNESS_STATUSES = ['working', 'needs-you', 'done'] as const
export type HarnessStatus = (typeof HARNESS_STATUSES)[number]

/** What a model's price is, when a harness says so (the tokenomics item):
 *  - `perToken`: a price per million tokens, as every model is today. A model
 *    with no basis declared is this one, and no price known is unknown.
 *  - `allowance`: the model is paid for by a plan's allowance, so it has no
 *    price per token.
 *  - `none`: the model has no price (a local model).
 *  The last two are declared: Tokenomics shows the token counts and no price,
 *  never a price of zero. The app does not read a basis yet. */
export const HARNESS_PRICE_BASES = ['perToken', 'allowance', 'none'] as const
export type HarnessPriceBasis = (typeof HARNESS_PRICE_BASES)[number]

/** A harness's mark as data: a viewBox and a list of SVG paths, drawn in the
 *  current colour as strokes. The window draws every harness mark (the harness
 *  pill, the account's mark, the glyph beside a name) from it, and a harness
 *  with none draws the neutral mark. Data, never a component. */
export interface HarnessIcon {
  /** The SVG viewBox: `minX minY width height`. */
  readonly viewBox: string
  /** The stroke width, in viewBox units. */
  readonly strokeWidth: number
  /** The path data, each drawn as one stroked path. */
  readonly paths: readonly string[]
}
