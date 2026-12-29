// The status strip's layout classes (SessionStatusStrip.tsx, and the meters and
// the Copilot chip it draws), on their own so the 1280 px layout check
// (tests/e2e/session-strip-1280.spec.ts) builds its probe from the very classes
// the strip draws with, without loading the component and its stores. jsdom
// lays nothing out, so that check is the one that measures them.
//
// As the strip tightens, this is what gives way, in order:
//   1. the helper tab's note (REMOTE_USAGE_NOTE_CLASS) and a pill's note;
//   2. in the Copilot meter, the word "Copilot" and then the word "GitHub",
//      the line before the meter going with "GitHub", and its own bar, from
//      40 px to 24 px; its number, bar, warning mark and "Fix auth" stay;
//   3. the limits' reset times, a time of day before its day;
//   4. the limits' bars, from 64 px (40 beside the Copilot meter) to 24 px each;
//   5. the ages of old readings ("3h old");
//   6. the text row: the context track (64 px to 24 px), the window in
//      brackets, then, each whole, the duration, the lines changed, the cost
//      and the token figure;
//   7. the Copilot meter, whole; then the review count, whole.
// The context percentage and the limits' percentages are cut only after all of
// that. The extra usage and credits figures and a waiting or not-read meter
// keep their width. The parts of the limits' meters share one line, so the bars
// of a strip are of one length whichever readings are old.
//
// With room to spare, at every text size (Settings' Status bars size and the
// app's Size), every part is where it was before #922, to half a pixel, but for
// one thing: beside the Copilot meter the limits' bars are 40 px of the strip's
// own, as that meter's bar is.
// No word of a reset time, an age or the meter's name is cut: each is drawn in
// pieces (STRIP_PIECES_CLASS), and the room a piece leaves stays as space. The
// limits share the room for their reset times alike.

/** The strip itself: the account, the telemetry, a helper tab's note and
 *  the controls, side by side. */
export const STRIP_CLASS = 'min-h-7 shrink-0 flex items-center gap-3 px-3 text-xs border-t border-b'

/**
 * The strip's telemetry: the readings (STRIP_READINGS_CLASS: the text row and
 * the meters), then the review count and the Copilot meter.
 *
 * Its basis is its content (`flex-auto`), so where the strip is too narrow the
 * space comes off the items by how much each may shrink: the helper tab's note
 * beside it first (`shrink-[100000000]`, to three characters, `min-w-[3ch]`),
 * with no share of that left to the telemetry: a fraction of a px is enough to
 * leave a reset time out.
 *
 * It is one line high and wraps upwards (`flex-wrap-reverse`): what does not
 * fit beside the readings goes to a second line above, which is clipped away.
 * That is how the Copilot meter is left out whole, with no gap. The clip is
 * `overflow-*-clip`, not `hidden`: a clip is no scroll container, so keyboard
 * focus on a meter that is left out cannot scroll the row away. While that
 * button has the keyboard's focus the clip up and down is off, and the meter
 * is drawn above the strip. The padding, taken back by the margins, is room
 * for the focus rings.
 *
 * Where it holds the Copilot meter it sets the longest a limit's bar may be
 * (`--strip-limit-bar`, which the bar's column reads, 64 px where not set) to
 * 40 px, the length of that meter's own bar: the bars of one strip are of one
 * length, and the reset times have more room.
 */
export const STRIP_TELEMETRY_CLASS = 'flex flex-wrap-reverse content-start items-center gap-x-2 gap-y-1 flex-auto min-w-0 h-[calc(1.5rem+2px)] -my-0.5 py-0.5 -mx-0.5 px-0.5 overflow-x-clip overflow-y-clip has-[[data-ai-usage-chip]:focus-visible]:overflow-y-visible has-[[data-ai-usage-chip]]:[--strip-limit-bar:40px]'
export const REMOTE_USAGE_NOTE_CLASS = 'min-w-[3ch] truncate shrink-[100000000]'

/**
 * The text row: the model (where the strip shows it), the tokens, the context
 * meter, the cost, the lines and the duration, 8 px apart. It does not grow
 * (`flex-initial`), so the meters follow its last item. No text in it wraps
 * (`whitespace-nowrap`): a text that may wrap counts only its longest word in
 * the row's least width, and the row would be cut before the Copilot meter is
 * left out. With every item turned off it draws nothing (`empty:hidden`).
 */
export const STRIP_MIDDLE_ROW_CLASS = 'flex items-center gap-2 flex-initial min-w-0 overflow-hidden whitespace-nowrap empty:hidden'

/**
 * A box of pieces of text, each drawn whole or not at all, never with an
 * ellipsis: a wrapping box one line high whose first item is empty
 * (STRIP_FIGURES_HOLD_CLASS). A piece that does not fit moves to a second line,
 * which is clipped, and the room it leaves stays as space. The token figure, a
 * limit's reset time and age, and the Copilot meter's name are drawn this way.
 */
export const STRIP_PIECES_CLASS = 'flex flex-wrap content-start items-center h-4 overflow-y-clip min-w-0'

/**
 * The token figure, the row's first reading of the context and the last thing in
 * the row to give way, in a box of pieces. Its wrap counts nothing in the row's
 * least width, and the figure carries the row's gap after it (`mr-2`, taken
 * back by the wrap's `-mr-2`), so a box with no room leaves no gap. Once the
 * figure has given way the box may still take some of the room: a blank at the
 * row's start, before the context meter, which carries the box's title.
 */
export const STRIP_TOKEN_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] -mr-2 min-w-0'
export const STRIP_TOKEN_GIVE_CLASS = STRIP_PIECES_CLASS
export const STRIP_TOKEN_CLASS = 'tabular-nums shrink-0 mr-2'

/**
 * The context meter in the row. Its wrapper draws no box (`contents`), so the
 * track's box and the percentage are the row's own items; the percentage and
 * the figure before the meter keep their width.
 *
 * The box is a wrapping row, reversed, with the track first in its order: where
 * the session has an auto-compact level, the window in brackets (" (1.0m)") is
 * its other item, drawn where the figure ends. The track gives way first, to
 * its 24 px floor (`basis-6`, `min-w-6`); then the window moves to the box's
 * second line, which is clipped (`h-4`, `overflow-y-clip`). The figure's title
 * keeps the whole of it.
 *
 * The box sits in STRIP_CONTEXT_GIVE_WRAP_CLASS: a wrapping row's least width
 * is its widest item, a grid column's is the 32 px given here. In the row the
 * wrap counts that floor (`basis-8`) and grows to the box's content, so it
 * gives way before the last figures do.
 */
export const STRIP_CONTEXT_CLASS = 'contents'
export const STRIP_CONTEXT_GIVE_WRAP_CLASS = 'grid grid-cols-[minmax(2rem,max-content)] -ml-2 min-w-8 basis-8 grow max-w-max'
export const STRIP_CONTEXT_GIVE_CLASS = 'flex flex-row-reverse flex-wrap justify-end content-start items-center h-4 overflow-y-clip min-w-0'
export const STRIP_CONTEXT_WINDOW_CLASS = 'tabular-nums whitespace-pre shrink-0'
export const STRIP_CONTEXT_TRACK_CLASS = 'order-first w-16 basis-6 grow max-w-16 min-w-6 ml-2 my-1.25 h-1.5 rounded-full overflow-hidden'
export const STRIP_CONTEXT_PCT_CLASS = 'tabular-nums shrink-0'

/**
 * The row's last figures: the cost, the lines changed (+ and - as one item)
 * and the duration, in a wrapping row one line high. The last that still fit
 * stay; the rest move to a second line, which is clipped, so each is drawn
 * whole or not at all, and the box's title names all three. A line always
 * takes its first item, so the first is an empty one
 * (STRIP_FIGURES_HOLD_CLASS) and the cost can go too. The wrap around the box
 * counts nothing in the row's least width, and takes the row's free room before
 * the context box does (`basis-0`), so the token figure gives way only after it.
 */
export const STRIP_FIGURES_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] -ml-2 min-w-0 basis-0 grow-[1000000] max-w-max'
export const STRIP_FIGURES_GIVE_CLASS = 'flex flex-wrap content-start items-center gap-x-2 h-4 overflow-y-clip min-w-0'
export const STRIP_FIGURES_HOLD_CLASS = 'w-0 h-4 shrink-0'
export const STRIP_FIGURE_CLASS = 'tabular-nums shrink-0'
export const STRIP_LINES_CLASS = 'flex items-center gap-2 shrink-0'

/**
 * The text row and the meters. Its basis is its least width and it takes the
 * free room of the telemetry first (its grow is far the larger), so the Copilot
 * meter's name has room only once the readings are whole. With neither a row
 * nor meters it is not drawn.
 */
export const STRIP_READINGS_CLASS = 'flex items-center gap-2 h-[calc(1.25rem+2px)] min-w-0 basis-[min-content] grow-[1000000] max-w-max [&:not(:has(>:not(:empty)))]:hidden'

/**
 * The rate-limit meters. They give way before the text row
 * (`shrink-[100000000]`: the row's share of a shortfall rounds to nothing),
 * never below the least width of what they hold. No text in them wraps.
 *
 * A limit's meter draws no box of its own (STRIP_METER_CLASS), so this one line
 * holds the parts of all of them. The line has no gap: the 12 px before each
 * item after the first is a margin, on a meter's first part for a meter, so the
 * room inside a meter is its parts' own.
 */
export const STRIP_METERS_CLASS = 'flex items-center shrink-[100000000] whitespace-nowrap [&>*+*]:ml-3 [&>*+.contents>:first-child]:ml-3'

/**
 * A reset time that may give way to nothing, with an ellipsis, its time in the
 * meter's title. A flex item's least width counts its whole text whatever its
 * `min-w-0` says to its parent, so it sits in a grid column of
 * `minmax(0, max-content)`: the text's width with room, nothing without.
 */
export const RATE_LIMIT_RESET_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0'
export const RATE_LIMIT_RESET_CLASS = 'min-w-0 truncate tabular-nums'

/**
 * A limit's meter as the strip draws it (RateLimitBar `strip`; the footer and
 * every other place keep a fixed bar). It draws no box (`contents`): its parts
 * are items of the meters' line (STRIP_METERS_CLASS), and each carries the
 * meter's title from it. That line's room goes first to the readings' ages,
 * then to the bars, alike (from 24 px up to 64, or 40 beside the Copilot meter:
 * STRIP_TELEMETRY_CLASS), and last to the reset times, alike (`basis-0`), so
 * as the strip tightens the reset times give way, then the bars, then the ages
 * ("3h old"). An age and a reset time are each a box of pieces
 * (STRIP_PIECES_CLASS): a reset time on another day is "resets <day>" and then
 * its time, one for today a single piece, and the meter's title keeps the
 * whole.
 *
 * The 6 px between two parts (at the normal text size) is a part's own, so the
 * hover has no hole: the label's and the bar column's padding (`pr-1.5`), and
 * the first piece's margin in an age and a reset time, which goes with the
 * piece. The bar's column is as high as the line (`self-stretch`) and takes its
 * least, its basis and its longest from what it holds (the bar's column and that
 * padding), so no text size makes a length counted in px disagree with one
 * counted in rem.
 */
export const STRIP_METER_CLASS = 'contents'
export const STRIP_METER_LABEL_CLASS = 'text-subtext0 shrink-0 pr-1.5'
export const STRIP_METER_BAR_WRAP_CLASS = 'grid grid-cols-[minmax(24px,var(--strip-limit-bar,64px))] items-center self-stretch pr-1.5 min-w-min basis-[min-content] grow-[1000000] max-w-max'
export const STRIP_METER_BAR_CLASS = 'inline-block bg-surface1 rounded-sm overflow-hidden'
export const STRIP_METER_PCT_CLASS = 'text-subtext0 tabular-nums shrink-0'
export const STRIP_METER_AGE_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0'
export const STRIP_METER_AGE_CLASS = 'shrink-0 tabular-nums ml-1.5'
export const STRIP_METER_RESET_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0 basis-0 grow max-w-max'
export const STRIP_METER_RESET_CLASS = 'shrink-0 tabular-nums ml-1.5'
export const STRIP_METER_RESET_TIME_CLASS = 'shrink-0 tabular-nums whitespace-pre'

/**
 * With a review count, the readings and the count are one item of the telemetry,
 * as high as the readings, so the count is never on the second line, where the
 * Copilot meter's focus would show it. The count is whole or not at all, in a
 * wrapping box one line high as the token figure's, and gives only once the
 * readings are at their least width (`shrink-[100000000]`); the box takes back
 * the gap and the count brings it.
 */
export const STRIP_REVIEW_HOST_CLASS = 'flex items-center gap-x-2 h-[calc(1.25rem+2px)] min-w-0 basis-[min-content] grow-[1000000] max-w-max'
export const STRIP_REVIEW_GIVE_CLASS = `${STRIP_PIECES_CLASS} -ml-2 shrink-[100000000]`
export const STRIP_REVIEW_CLASS = 'tabular-nums shrink-0 whitespace-nowrap ml-2'

/**
 * The Copilot meter with the line before it, one item of the telemetry: it
 * starts at its least width and takes what the readings leave, up to its whole.
 * The name is a box of pieces, a word each, and the line is drawn with the
 * first (STRIP_CHIP_LINE_CLASS), so with neither word the line goes too. The
 * line's space is a grid column that goes after the name's; it draws the line
 * itself only where the meter draws no name in pieces (it is loading, or its
 * read failed). While its button has the keyboard's focus the unit has its own
 * background, for where it is drawn above the strip.
 */
export const STRIP_COPILOT_CLASS = 'relative z-20 flex items-center basis-[min-content] grow max-w-max rounded has-[:focus-visible]:bg-[var(--surface-raised)]'
export const STRIP_COPILOT_SEPARATOR_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0 self-stretch overflow-x-clip [&:has(+*_[data-chip-name])]:invisible'
export const STRIP_COPILOT_SEPARATOR_PAD_CLASS = 'flex pr-2'
export const STRIP_COPILOT_SEPARATOR_CLASS = 'w-px self-stretch my-1.5 mx-0.5 shrink-0'
/** AiUsageChip: the name (in a column that may go to nothing), the figure and the bar. */
export const STRIP_CHIP_CLASS = 'relative flex items-center shrink-[10000]'
export const STRIP_CHIP_BUTTON_CLASS = 'flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 tabular-nums transition-colors duration-150 focus-ring'
export const STRIP_CHIP_LABEL_CLASS = 'flex items-center shrink-[10000]'
export const STRIP_CHIP_NAME_WRAP_CLASS = RATE_LIMIT_RESET_WRAP_CLASS
export const STRIP_CHIP_NAME_CLASS = 'relative shrink-0 whitespace-pre'
/**
 * The line before the meter, drawn left of the name's first word, where the
 * column's line would be: its place and height are those of that line at every
 * text size (rem as the gaps and padding beside it, px as their 1 px borders).
 */
export const STRIP_CHIP_LINE_CLASS = 'absolute right-[calc(100%+1rem+1px)] top-[calc(0.25rem-1px)] h-[calc(0.5rem+2px)] w-px pointer-events-none'
export const STRIP_CHIP_FIGURE_CLASS = 'shrink-0'
export const STRIP_CHIP_BAR_WRAP_CLASS = 'grid grid-cols-[minmax(24px,40px)] min-w-[24px]'
export const STRIP_CHIP_BAR_CLASS = 'inline-block rounded-sm overflow-hidden'

/** The account pill's content, at the strip's left. */
export const STRIP_ACCOUNT_LABEL_CLASS = 'flex items-center gap-1.5'
export const STRIP_ACCOUNT_NAME_CLASS = 'truncate max-w-[16rem]'

/**
 * The controls at the strip's right end, and the notes of the Permissions and
 * Model pills. Each note sits after its pill in a column that may go to
 * nothing, so the controls' least width is their pills and buttons alone. They
 * shrink as the helper tab's note does (`shrink-[100000000]`), so the
 * telemetry has no share of their shortfall: a pill's note goes, cut to an
 * ellipsis and kept in the titles, before any reading does. With no note they
 * never shrink.
 */
export const STRIP_CONTROLS_CLASS = 'flex items-center gap-1 shrink-[100000000]'
/** A control's pill (Mode, Model, Compact, Restart). */
export const STRIP_CONTROL_PILL_CLASS = 'px-2 py-0.5 rounded-md text-xs transition-colors duration-150 focus-ring whitespace-nowrap'
export const STRIP_PILL_NOTE_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0'
export const STRIP_PILL_NOTE_CLASS = 'min-w-0 truncate text-[10px]'
