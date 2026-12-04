// The Accounts page's layout constants (nubbymong/aicc_planning#499), in one
// plain module: the page's components draw with them, and the e2e spec
// (tests/e2e/accounts-page.spec.ts) measures the real page against them. It
// imports nothing, so a Playwright spec can read it without the renderer.

/** How the page lays a line out, by the room it has (AccountsPage measures
 *  it). `wide`: Account, Usage, Sign-in, Web session, the menu. `narrow`:
 *  Sign-in and Web session folded into one two-line cell, and the open
 *  part's two blocks stacked. */
export type LedgerLayout = 'wide' | 'narrow'

/** The page body's width (its padding included) from which the wide layout
 *  takes over: from here the Usage column keeps its meters' 402 px and the
 *  open part's sign-in block the 440 px its widest layer needs on one line.
 *  Below it, Sign-in and Web session fold into one cell and the open part's
 *  blocks stack. */
export const WIDE_FROM_PX = 1150

/** The ledger's columns. The Usage column never goes under the 402 px its
 *  meters need (label 44, bar 96 at least, 68, Resets 164, three 10 px gaps),
 *  so a reset time is never cut; the Account column gives way first (its
 *  name and email truncate). At 1150 px of page body Sign-in and Web session
 *  are about 190 each, which with the menu give the open part's sign-in
 *  block the 440 px its widest layer needs on one line. */
export const USAGE_FLOOR_PX = 402
const LEDGER_COLS = 'grid-cols-[minmax(0,1.2fr)_minmax(402px,2.1fr)_minmax(0,1fr)_minmax(0,1fr)_28px]'
/** Narrow: the two sign-in columns fold into one, at least the 136 px its
 *  longest line ("Sign-in Ends in 12 days") needs. */
const LEDGER_COLS_NARROW = 'grid-cols-[minmax(0,1.2fr)_minmax(402px,2.1fr)_minmax(136px,0.8fr)_28px]'
/** The columns of each layout. */
export const LEDGER_TRACKS: Readonly<Record<LedgerLayout, string>> = { wide: LEDGER_COLS, narrow: LEDGER_COLS_NARROW }
/** The line's own inset: the open line's panel runs a little past the text. */
export const LEDGER_INSET = '-mx-3 px-3'
/** The gutter the chevron and the colour chip sit in, left of the text. */
export const ACCOUNT_GUTTER = 'pl-[34px]'

// The rule between lines (ROW_RULE) is the Machines page's too, and lives
// in components/rows/layout.ts (planning #518).

/** The meters' columns: label 44 px; the bar takes the room left with a
 *  96 px floor; "N% used" right-aligned in 68 px (room for an estimate's
 *  "~36% used"); then the Resets column (planning #518), RESETS_PX, under
 *  its own heading in the header row (RESETS_HEADING).
 *
 *  The Resets column says a day and a time at 12 px, as the figure beside
 *  it is: its longest phrase, a used-up window's "back tomorrow 12:59 pm",
 *  is 144.3 px in the page's Inter (its advance widths, the figures
 *  tabular), and the longest in a 24-hour clock, "back tomorrow 10:59",
 *  123.2; accounts-widths.test.ts measures every value it can show, in both
 *  clocks and every month, against this track. Its 36 px over the old 128
 *  px track came from the bar's floor (132 to 96), so the Usage floor (402
 *  px) and WIDE_FROM_PX stay. One template for every line, so bars, figures
 *  and reset times align down the page. */
export const RESETS_PX = 164
export const METER_COLS = 'grid-cols-[44px_minmax(96px,1fr)_68px_minmax(0,164px)]'
/** The header row's Usage cell lays its words on the same tracks: "Usage"
 *  (and the background check's wait) over the label, bar and figure, then
 *  "Resets" over the reset times. */
export const RESETS_HEADING = 'Resets'

/** The header row (Account, Usage and Resets, Sign-in, Web session): one
 *  24 px line with its rule, as it always was, and never shorter than its
 *  words. While the background check's wait shows, its words wrap to a
 *  second line wherever the tracks before Resets are narrower than "Usage"
 *  and the wait (228 px at the Usage floor, against about 302;
 *  accounts-widths.test.ts), and the row grows to 43 px with them (two 20
 *  px lines, 1 px above and below, the rule), its sticky background under
 *  both. A fixed height let the second line run over the rule and over the
 *  lines scrolling under the header. */
export const COLUMNS_ROW_PX = 24
export const COLUMNS_ROW_HEIGHT = 'min-h-6 py-px'

/** The open part's label track: one fixed width for every row. */
export const FORM_LABEL_TRACK = 'grid-cols-[96px_minmax(0,1fr)]'

/** A closed line's height (nubbymong/aicc_planning#517): one shape, 64 px,
 *  two 20 px lines with 12 px above and below, whatever the account says,
 *  but for one case: while a per-model window is at 90% or more it has a
 *  20 px line of its own, with its own reset (84 px; planning #518, so no
 *  line's reset is given up to name it). The refused or unchecked launch box
 *  under a line is not part of the line. */
export const LINE_HEIGHTS_PX: readonly number[] = [64]
/** A sign-in layer (and every one-line row of the open part): 28 px. */
export const FORM_ROW_PX = 28
