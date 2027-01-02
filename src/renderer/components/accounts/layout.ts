// The Accounts page's layout constants (2.1.3-beta.33 lane V2, the approved
// "Accounts page" mockup v2, canvas ba7f756cc922d4c5915f4098; first the v1
// mockup of 2.1.3-beta.32), in one plain module: the page's components draw
// with them, and the e2e spec (tests/e2e/accounts-page.spec.ts) measures the
// real page against them. It imports nothing, so a Playwright spec can read
// it without the renderer.
//
// The page is two focus areas: the list (the contexts over each group's
// title and count, then its cards) and the right bar (an account's details,
// add account, a saved view's editor). v2 (the owner, 2026-12-09: "the two
// column is still too wide"): a card has one width, CARD_WIDTH_PX, and never
// stretches. The cards stand in two left-aligned columns of that width where
// the PAGE is wide enough for two and the open bar beside them, else in one;
// the page's own width decides (ACCOUNTS_PAGE_CONTAINER), never the room the
// bar leaves, so opening or closing the bar never moves a card.

/** The page's container: the columns answer to the page's own width. */
export const ACCOUNTS_PAGE_CONTAINER = '@container/apage'
/** A card's one width, and the gap between two. */
export const CARD_WIDTH_PX = 360
export const CARD_GAP_PX = 10
/** The list's padding each side (px-6) and its scrollbar (styles.css), and
 *  the bar's width (RightBar RIGHT_BAR_WIDTH): what two columns need beside
 *  the open bar. */
export const LIST_PAD_PX = 24
export const LIST_SCROLLBAR_PX = 6
export const BAR_WIDTH_PX = 352
/** The narrowest page that holds two columns of cards with the bar open
 *  (2 x 360 + 10 + 2 x 24 + 6 + 352 = 1136: a 1432 px window beside the
 *  sidebar's default width and the rail); under it, one column. */
export const CARD_TWO_COLUMNS_PAGE_PX = 2 * CARD_WIDTH_PX + CARD_GAP_PX + 2 * LIST_PAD_PX + LIST_SCROLLBAR_PX + BAR_WIDTH_PX
/** One group's cards: one 360 px column, two from CARD_TWO_COLUMNS_PAGE_PX
 *  of page, left aligned. Written out whole so Tailwind sees it. */
export const CARD_GRID = 'grid grid-cols-[360px] gap-[10px] justify-start @min-[1136px]/apage:grid-cols-[repeat(2,360px)]'
/** The pie a card and the bar's Usage rows draw (the mockup's `.pie`). */
export const PIE_PX = 30
/** A card: its two rows (the name, 20 px; the figures, as tall as the pie),
 *  10 px apart, in 14 by 16 px of padding and a 1 px border. Every card is
 *  the same height, whatever the account says. */
export const CARD_PAD = 'px-4 py-3.5'
export const CARD_ROWS = 'grid-rows-[20px_30px]'
export const CARD_HEIGHT_PX = 2 * 14 + 20 + 10 + PIE_PX + 2
/** The figures row (the mockup's `.a2`): the week's part (the pie, the
 *  figure, the 5h mark), the reset, the sign-in. The week's part keeps
 *  CARD_WEEK_MIN_PX: the room of the pie, the widest share that can stand
 *  with the 5h mark ("~99%") and the mark, so Resets starts at one place on
 *  every card. The mockup's 117 px is that measure in its browser; in the
 *  app's Inter it is 117.4 px, so 120 (accounts-widths.test.ts measures
 *  it). Written out whole so Tailwind sees it. */
export const CARD_WEEK_MIN_PX = 120
export const CARD_TRACK_GAP_PX = 14
export const CARD_TRACKS = 'grid-cols-[minmax(120px,max-content)_max-content_minmax(0,1fr)] gap-x-3.5'
/** A group's title and count start 2 px in from the cards' edge. */
export const GROUP_HEADING_GUTTER = 'pl-0.5'

/** A window's row in the right bar (the mockup v2's `.win`): its label in
 *  the bar's own label track (FORM_LABEL_TRACK's 88 px, the same 12 px gap),
 *  so the pie starts where the bar's other values start; the pie and the
 *  figure; the hours to its reset (one big number, rounded up; the exact
 *  time is its tooltip). Over the rows, one head row says "Resets in" over
 *  the hours. Each row is as tall as the pie and its air (WINDOW_ROW_PX).
 *  Written out whole so Tailwind sees it. */
export const WINDOW_COLS = 'grid-cols-[88px_minmax(0,1fr)_44px]'
export const WINDOW_ROW_PX = PIE_PX + 6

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
