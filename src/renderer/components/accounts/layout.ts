// The Accounts page's layout constants (2.1.3-beta.32,
// nubbymong/aicc_planning#534, the approved "Accounts page" mockup v1, canvas
// 583a78fb501131b78882fb78), in one plain module: the page's components draw
// with them, and the e2e spec (tests/e2e/accounts-page.spec.ts) measures the
// real page against them. It imports nothing, so a Playwright spec can read
// it without the renderer.
//
// The page is two focus areas: the list (the contexts over each group's
// title and count, then its cards, two to a row) and the right bar (an
// account's details, add account, a saved view's editor). The list is a
// container (ACCOUNTS_CONTAINER): its cards answer to its own width, so two
// cards hold a row down to a 1280 px window with the bar open, and one card
// takes the row under CARD_TWO_COLUMNS_MIN_PX.

/** The list's container: the card grid's widths are its own. */
export const ACCOUNTS_CONTAINER = '@container/accts'
/** The narrowest list that holds two cards to a row; under it, one. The
 *  mockup drew 500; measured in Inter, two cards each with the usage mark at
 *  its narrowest (METER_MIN_PX), the widest figure ("~100 %"), the widest
 *  reset ("Resets 168 h") and the sign-in need a list of 567
 *  (accounts-widths.test.ts), so the row splits at 570 (550 while a card
 *  drew beta.31's dot; lane L7's review, F2, put the mockup's mark in). A
 *  1280 px window with the bar open (a 624 px list) keeps its two (the e2e
 *  measures it). The split awaits the owner's word (the mockup said 500). */
export const CARD_TWO_COLUMNS_MIN_PX = 570
/** From CARD_TWO_COLUMNS_MIN_PX up to this, two cards still share a row: a
 *  card keeps its figures and gives up its spark, on tighter padding. From
 *  here the figure ("~100 %" after the mark) fits the room its track gets. */
export const CARD_TIGHT_MAX_PX = 610
/** Under this, a figure drops its " used" (the number and "%" stay). */
export const CARD_FIGURE_WORD_MIN_PX = 700
/** One group's cards: two to a row, one under CARD_TWO_COLUMNS_MIN_PX.
 *  Written out whole so Tailwind sees it. */
export const CARD_GRID = 'grid grid-cols-2 gap-[10px] @max-[570px]/accts:grid-cols-1'
/** The gap between two cards, either way. */
export const CARD_GAP_PX = 10
/** A card: its two rows (the name, 20 px; the figures, 28 px), 10 px apart,
 *  in 14 by 16 px of padding and a 1 px border; 12 by 14 px in the tight
 *  band. Every card is the same height, whatever the account says. */
export const CARD_PAD = 'px-4 py-3.5 @min-[570px]/accts:@max-[610px]/accts:px-3.5 @min-[570px]/accts:@max-[610px]/accts:py-3'
export const CARD_HEIGHT_PX = 2 * 14 + 20 + 10 + 28 + 2
export const CARD_HEIGHT_TIGHT_PX = 2 * 12 + 20 + 10 + 28 + 2
/** The figures row: the usage, the reset, the spark, the sign-in; in the
 *  tight band the spark goes. Written out whole so Tailwind sees them. */
export const CARD_TRACKS = 'grid-cols-[minmax(84px,146px)_92px_minmax(0,1fr)_max-content] @min-[570px]/accts:@max-[610px]/accts:grid-cols-[minmax(0,max-content)_max-content_minmax(0,1fr)]'
/** The spark's slot, gone in the tight band. */
export const CARD_SPARK = '@min-[570px]/accts:@max-[610px]/accts:hidden'
/** A figure's " used", gone under CARD_FIGURE_WORD_MIN_PX. */
export const CARD_FIGURE_WORD = '@max-[700px]/accts:hidden'
/** A group's title and count start 2 px in from the cards' edge. */
export const GROUP_HEADING_GUTTER = 'pl-0.5'

/** The spark: as wide as its card allows up to SPARK_MAX_PX, never under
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

/** A card's usage mark (UsageMeter, the mockup's `.um`): 46 px wide, giving
 *  way down to 20 px where its card is tight. */
export const METER_MAX_PX = 46
export const METER_MIN_PX = 20
/** A window's row in the right bar (the mockup's `.win`, 28 px): its
 *  label; its one-rail mark and "N% used"; the hours to its reset (one big
 *  number, rounded up; the exact time is its tooltip). Over the rows, one
 *  head row says "Resets in" over the hours. The mockup drew the middle
 *  track 112 px; the mark, "~100" and "% used" need 120 in Inter
 *  (accounts-widths.test.ts), so 122. Written out whole so Tailwind sees it. */
export const WINDOW_COLS = 'grid-cols-[minmax(0,1fr)_122px_44px]'
/** The middle track's own two (the mockup's `.wu`): the mark, the figure. */
export const WINDOW_USED_COLS = 'grid-cols-[30px_minmax(0,1fr)]'

/** The bar's form: a quiet label track and its value, one row each. The
 *  track holds its longest label ("Organisation") whole
 *  (accounts-widths.test.ts). */
export const FORM_LABEL_TRACK = 'grid-cols-[88px_minmax(0,1fr)]'
/** A form row of the bar: 28 px, a 20 px line of text or a 24 px control. */
export const FORM_ROW_PX = 28

/** A throwaway's days left show on its card from this many days out, in red
 *  from THROWAWAY_RED_DAYS (open point 6). */
export const THROWAWAY_SHOWN_DAYS = 7
export const THROWAWAY_RED_DAYS = 1
