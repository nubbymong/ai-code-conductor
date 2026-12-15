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

/** The three levels, in order: each owes every item of the levels before it. */
export const HARNESS_LEVELS = ['basic', 'middle', 'full'] as const
export type HarnessLevel = (typeof HARNESS_LEVELS)[number]

/** Where a session of the harness runs: a tab on this computer, this computer
 *  through the session helper, and another machine through the helper. */
export const HARNESS_PLACES = ['local', 'helperHere', 'helperThere'] as const
export type HarnessPlace = (typeof HARNESS_PLACES)[number]

/** The closed checklist, the owner's list item by item. `places`: whether the
 *  item is owed at each place (a name, an icon and a launch line have none). */
export const HARNESS_ITEMS = [
  // Basic.
  { id: 'name', level: 'basic', places: false },
  { id: 'icon', level: 'basic', places: false },
  { id: 'launchLine', level: 'basic', places: false },
  /** A tab on this computer, or on a machine through the helper. */
  { id: 'tab', level: 'basic', places: true },
  /** Restart and close. */
  { id: 'restartClose', level: 'basic', places: true },
  /** Working, Needs you and Done, from the program's own status when it reports it. */
  { id: 'status', level: 'basic', places: true },
  // Middle adds.
  /** Hooks: the program's events. */
  { id: 'events', level: 'middle', places: true },
  /** The status line: the model and the context used. */
  { id: 'statusLine', level: 'middle', places: true },
  // Full adds.
  { id: 'accountIsolation', level: 'full', places: true },
  { id: 'weeklyUsage', level: 'full', places: true },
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

/** How one item, or one item at one place, is done: exactly one of the
 *  package's own seam members (dotted paths from the package, such as
 *  `session.buildSpawnCommand`), a built-in row, or a known gap by name. */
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
