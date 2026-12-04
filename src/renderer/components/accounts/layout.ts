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
 *  meters need (label 44, bar 132 at least, 68, reset 128, three 10 px gaps),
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

/** The rule between lines and above each group (nubbymong/aicc_planning#517):
 *  --border-strong, about 1.6:1 on --surface-stage, where --border-subtle was
 *  about 1.1:1 and the lines ran together. The open part's own hairline stays
 *  subtle, so the rule between accounts is the stronger one. */
export const ROW_RULE = 'var(--border-strong)'

/** The meters' columns: label 44 px; the bar, the column's subject, takes
 *  the room left with a 132 px floor; "N% used" right-aligned in 68 px (room
 *  for an estimate's "~36% used"); when it resets in 128 px, the longest
 *  reset ("resets 30 Dec 12:00 pm", 11 px) whole (less only when the page is
 *  too narrow for it). The figure's 8 px came from the bar's floor, so the
 *  Usage floor (402 px) and WIDE_FROM_PX stay. One template for every line,
 *  so bars and figures align down the page. */
export const METER_COLS = 'grid-cols-[44px_minmax(132px,1fr)_68px_minmax(0,128px)]'

/** The open part's label track: one fixed width for every row. */
export const FORM_LABEL_TRACK = 'grid-cols-[96px_minmax(0,1fr)]'

/** A closed line's height (nubbymong/aicc_planning#517): one shape, 64 px,
 *  two 20 px lines with 12 px above and below, whatever the account says.
 *  The refused or unchecked launch box under a line is the one exception,
 *  and is not part of the line. */
export const LINE_HEIGHTS_PX: readonly number[] = [64]
/** A sign-in layer (and every one-line row of the open part): 28 px. */
export const FORM_ROW_PX = 28
