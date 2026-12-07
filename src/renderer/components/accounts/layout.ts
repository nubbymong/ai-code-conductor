// The Accounts dashboard's layout constants (2.1.3-beta.31,
// nubbymong/aicc_planning#534, the approved v3 design), in one plain module:
// the page's components draw with them, and the e2e spec
// (tests/e2e/accounts-page.spec.ts) measures the real page against them. It
// imports nothing, so a Playwright spec can read it without the renderer.
//
// The page is three focus areas: the overview (one tile per provider), the
// list (one line per account, in its group), and the right bar (an account's
// details, add account, a saved view's editor). It fills the page body at any
// window width. The charts grow with the window up to a cap (the spark, a
// tile's column); past that the room goes to the name.

/** The gutter the colour chip and the provider's mark sit in, left of the
 *  name: the group headings and the column headings start where the names
 *  do. */
export const ACCOUNT_GUTTER = 'pl-[34px]'
export const ACCOUNT_GUTTER_PX = 34

/** The list's own inset: a line's hover and selected tint run a little past
 *  its text. */
export const LEDGER_INSET = '-mx-3 px-3'

/** One line per account: one shape, 40 px, whatever the account says. */
export const LINE_PX = 40
export const LINE_HEIGHTS_PX: readonly number[] = [LINE_PX]

/** The spark: as wide as the window allows up to SPARK_MAX_PX, never under
 *  SPARK_MIN_PX; SPARK_HEIGHT_PX tall. */
export const SPARK_MIN_PX = 84
export const SPARK_MAX_PX = 196
export const SPARK_HEIGHT_PX = 20
/** The day's rise that fills a spark's height: 30% of the weekly allowance
 *  in one day (open point 10: one fixed scale, so sparks compare down the
 *  page and a weekly reset breaks nothing; a heavier day is drawn full). */
export const SPARK_FULL_RISE = 30
/** The days a spark shows, oldest to today. */
export const SPARK_DAYS = 7

/** The line's tracks: the name (it takes the room the spark leaves, and
 *  never less than NAME_MIN_PX: the gutter and a short name), the sessions
 *  pill, the spark (it grows to its cap first), the usage dot and its one
 *  figure, the sign-in dot. Written out whole so Tailwind sees it; each fixed
 *  track holds its column heading whole (accounts-widths.test.ts). With the
 *  right bar open, every track keeps its floor from a page body of
 *  LIST_FLOOR_PAGE_PX (the e2e spec measures from there). */
export const NAME_MIN_PX = 112
export const PILL_PX = 48
export const FIGURE_PX = 104
export const SIGN_IN_PX = 52
export const LINE_TRACKS = 'grid-cols-[minmax(112px,1fr)_48px_minmax(84px,196px)_104px_52px]'
/** The narrowest page the list is measured at (tests/e2e/accounts-page.spec.ts):
 *  a 1280 px window with the sessions sidebar at its widest. */
export const LIST_FLOOR_PAGE_PX = 860

/** The column headings over the list: one 24 px line. */
export const COLUMNS_ROW_PX = 24

/** An overview tile's chart: TILE_CHART_PX tall, one column per account,
 *  each TILE_COLUMN_MAX_PX wide at most, in a slot TILE_SLOT_MAX_PX wide at
 *  most. A column is the same width in every tile: the page works the slot
 *  out once, for the tile with the most accounts. */
export const TILE_CHART_PX = 48
export const TILE_COLUMN_MAX_PX = 24
export const TILE_SLOT_MAX_PX = 48
/** The narrowest slot: with more accounts than fit a tile at that, the
 *  chart scrolls sideways inside its tile. */
export const TILE_SLOT_MIN_PX = 8
/** A tile's chart width: the tiles share the overview's row, and each
 *  chart is at most this wide. */
export const TILE_CHART_MAX_PX = 360

/** A window's row in the right bar: its label, the dot, "N% used", and the
 *  hours to its reset (one big number, rounded up; the exact time is its
 *  tooltip). Written out whole so Tailwind sees it. */
export const WINDOW_COLS = 'grid-cols-[minmax(0,1fr)_12px_84px_56px]'

/** The bar's form: a quiet label track and its value, one row each. The
 *  track holds its longest label ("Other machines") whole
 *  (accounts-widths.test.ts). */
export const FORM_LABEL_TRACK = 'grid-cols-[88px_minmax(0,1fr)]'
/** A form row of the bar: 28 px, a 20 px line of text or a 24 px control. */
export const FORM_ROW_PX = 28

/** A throwaway's days left show on its line from this many days out, in red
 *  from THROWAWAY_RED_DAYS (open point 6). */
export const THROWAWAY_SHOWN_DAYS = 7
export const THROWAWAY_RED_DAYS = 1
