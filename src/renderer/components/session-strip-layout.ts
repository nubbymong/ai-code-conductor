// The status strip's layout classes (SessionStatusStrip.tsx), on their own so
// the 1280x768 layout check (tests/e2e/session-strip-1280.spec.ts) builds its
// probe from the very classes the strip draws with, without loading the
// component and its stores. jsdom lays nothing out, so that check, in the real
// app with the real stylesheet, is the one that measures them.

/** The strip itself: the account, the telemetry, a helper tab's note and
 *  the controls, side by side. */
export const STRIP_CLASS = 'min-h-7 shrink-0 flex items-center gap-3 px-3 text-xs border-t border-b'

/**
 * The strip's telemetry and the helper tab's note beside it (2.1.3-beta.19
 * release smoke: at 1280x768 the note kept its whole width and the row, cut
 * where the note began, showed the weekly meter as a lone "W"). In a flex
 * row, a `flex-1` item's basis is 0, so it only ever gets what the others
 * leave, and a note that does not shrink leaves it short. The telemetry's
 * basis is its content (`flex-auto`), so when the strip is too narrow the
 * space comes off the items by how much each may shrink: the note may shrink
 * a thousand times as much, with an ellipsis (`truncate`) and its reason
 * still in its title. So the note gives way first, and stops at three
 * characters (`min-w-[3ch]`, PR 763 fix round 9: an ellipsis and its title to
 * hover).
 *
 * PR 763 fix round 10: the meters are no longer the end of the row that is
 * cut. Fix round 9 sized the row to a fresh tab's waiting meters; once they
 * have readings, each adds its reset time ("resets Nov 30 10:00 am", on by
 * default), and the cut, at the row's right end, took the Weekly meter again.
 * The telemetry is now the text row (STRIP_MIDDLE_ROW_CLASS), then the meters
 * (STRIP_METERS_CLASS), then the review count and the Copilot meter where a
 * tab has them, in that order as before, in a tail of their own
 * (STRIP_TAIL_CLASS, PR 763 fix round 11). Inside it that tail gives way
 * first, down to nothing. The meters shrink ten times as much as
 * the row but only down to their labels, bars and percentages: their reset
 * texts give way (RATE_LIMIT_RESET_WRAP_CLASS). Then the row gives way, its
 * context track first, then the window in brackets after an auto-compact
 * level (planning #525, STRIP_CONTEXT_GIVE_CLASS), then, each whole, the
 * duration, the lines changed and the cost (planning #526,
 * STRIP_FIGURES_GIVE_CLASS), and only then its text, cut at its right end.
 * Only once the
 * row is at nothing does the telemetry's own clip reach the meters, at its
 * right end: without it, a strip too narrow for the account, the meters, the
 * note and the controls (the sidebar at its widest, or an account with
 * per-model bars) would push the controls out of the window.
 *
 * PR 763 fix round 12: that clip is `overflow-x-clip`, not `overflow-hidden`.
 * The tail has no clip of its own now, so its hidden content reaches the
 * telemetry; `overflow-hidden` made the telemetry a scroll container, and
 * keyboard focus on a hidden Copilot chip scrolled it 166 px (a headless
 * probe of the 1280 px e2e spec's frame at a 1024 px strip), out of view of
 * the row's first figures, and it stayed so after the focus left. A clip is
 * no scroll container, so focus cannot scroll it; and it cuts nothing above
 * or below, so the chip's focus ring is whole when there is room.
 */
export const STRIP_TELEMETRY_CLASS = 'flex items-center gap-2 flex-auto min-w-0 overflow-x-clip'
export const REMOTE_USAGE_NOTE_CLASS = 'min-w-[3ch] truncate shrink-[1000]'

/**
 * The text row at the start of the telemetry: the model (where the strip
 * shows it), the tokens, the context meter, the cost, the lines and the duration, 8 px apart
 * (`gap-2`, PR 763 fix round 9, was 12). Its basis is its content and it
 * does not grow (`flex-initial`), so the meters follow its last item; it may
 * shrink to nothing and is cut at its right end, once its two give boxes
 * (STRIP_CONTEXT_GIVE_CLASS, STRIP_FIGURES_GIVE_CLASS) have given all they
 * can. With every item turned off it draws nothing (`empty:hidden`), so no
 * gap is left before the meters.
 */
export const STRIP_MIDDLE_ROW_CLASS = 'flex items-center gap-2 flex-initial min-w-0 overflow-hidden empty:hidden'

/**
 * The context meter in the text row (PR 763 fix round 9): its wrapper draws
 * no box of its own (`contents`), so its give box (STRIP_CONTEXT_GIVE_CLASS)
 * and its percentage are items of the row. The give box holds the track and
 * is the first item there to give way; the percentage beside it, and the
 * figure before it, keep their width.
 *
 * planning #525: where a session has an auto-compact level, the figure before
 * the meter reads "258k / 400k" and the window in brackets, " (1.0m)", is the
 * give box's other item (STRIP_CONTEXT_WINDOW_CLASS), drawn where the figure
 * ends, so the two read "258k / 400k (1.0m)". As the strip tightens, the
 * track gives way first, from 64 px down to its 24 px floor; only then does
 * the window drop, whole, and the strip reads "258k / 400k" (the figure's
 * title keeps "258k / 400k (1.0m)"); only past that is the row cut. With no
 * level the box holds the track alone, which gives way from 64 px to 24 px
 * as before.
 *
 * How: the box is a wrapping flex row, reversed (`flex-row-reverse
 * flex-wrap`), with the track first in its order (`order-first`). A flex line
 * takes its items in that order, so the track always has the first line, and
 * the window, the last item, is the one that moves to a second line once the
 * two no longer fit. The box is one line high (`h-4`, its lines from the top:
 * `content-start`) and clips up and down (`overflow-y-clip`, no scroll
 * container), so a second line is never drawn. On its line the track counts
 * as its 24 px floor (`basis-6`, held by `min-w-6`) and grows to 64 px with
 * the room left (`grow max-w-16`): the window stays while the track at its
 * floor fits beside it, and once it leaves, the room it held goes back to
 * the track. Reversed, the line ends at the box's left (`justify-end`), so
 * the window starts where the figure ends: the box's margin takes back the
 * row's 8 px gap there (`-ml-2`) and the track's (`ml-2`) puts it before the
 * track. In the row's own width the track counts 64 px (`w-16`), and the box
 * never goes below the floor and that margin (`min-w-8`, 32 px). The track's
 * margins (`my-1.25`) centre it on the 16 px line, with or without the window.
 *
 * planning #526: in the row, the box counts as that floor (`basis-8`) and
 * grows with the room the row has left, up to its whole content
 * (`grow max-w-max`), rather than shrinking from its content. So while the
 * row has room past every item at its basis, the box alone takes the
 * difference, and the figures' give box (STRIP_FIGURES_GIVE_CLASS) keeps its
 * whole width; only once this box is at its floor does the row's shortfall
 * fall on the figures. With room the box grows to its whole content, so the
 * row is drawn as before.
 */
export const STRIP_CONTEXT_CLASS = 'contents'
export const STRIP_CONTEXT_GIVE_CLASS = 'flex flex-row-reverse flex-wrap justify-end content-start items-center h-4 overflow-y-clip -ml-2 min-w-8 basis-8 grow max-w-max'
export const STRIP_CONTEXT_WINDOW_CLASS = 'tabular-nums whitespace-pre shrink-0'
export const STRIP_CONTEXT_TRACK_CLASS = 'order-first w-16 basis-6 grow max-w-16 min-w-6 ml-2 my-1.25 h-1.5 rounded-full overflow-hidden'
export const STRIP_CONTEXT_PCT_CLASS = 'tabular-nums shrink-0'

/**
 * The row's last figures, in their own give box (planning #526): the
 * API-equivalent cost, the lines changed (+ and - as one item,
 * STRIP_LINES_CLASS) and the session's duration. At 1280x768 on a helper tab
 * a working session's row was cut at its right end, the duration gone and
 * the lines removed part cut (73 px short in the 1280 px e2e spec's frame,
 * on released 2.1.3-beta.28 as on the integration branch). Now, once the
 * context meter's give box is at its floor (STRIP_CONTEXT_GIVE_CLASS), the
 * duration drops, whole, then the lines changed, both together, then the
 * cost; only past that is the row cut. With room the box draws them as
 * before, 8 px apart, each in its own colour and with its own title, and the
 * box's own title names all three, so a figure that dropped is one hover
 * away.
 *
 * How: the box is a wrapping flex row, in the strip's order (`flex-wrap`).
 * A flex line takes its items in that order, so the last that still fit stay
 * on the first line and the rest move to the next. The box is one line high
 * (`h-4`, its lines from the top: `content-start`) and clips up and down
 * (`overflow-y-clip`, no scroll container), so only the first line is drawn
 * and an item either has its whole width there or is not drawn. A line
 * always takes its first item, fit or not, so the first item is an empty one
 * (STRIP_FIGURES_HOLD_CLASS, no width, the line's 16 px height) and the cost
 * is the second: it, too, drops whole. The items are 8 px apart
 * (`gap-x-2`), and the box's margin takes back the row's gap before it
 * (`-ml-2`), so the cost starts 8 px after the percentage, as before. In the
 * row its basis is its whole content, and it may shrink to nothing
 * (`min-w-0`): as the context box counts only its floor, the row's shortfall
 * comes off this box once there is one.
 */
export const STRIP_FIGURES_GIVE_CLASS = 'flex flex-wrap content-start items-center gap-x-2 h-4 overflow-y-clip -ml-2 min-w-0'
export const STRIP_FIGURES_HOLD_CLASS = 'w-0 h-4 shrink-0'
export const STRIP_FIGURE_CLASS = 'tabular-nums shrink-0'
export const STRIP_LINES_CLASS = 'flex items-center gap-2 shrink-0'

/**
 * The rate-limit meters, after the text row (PR 763 fix round 10). They
 * shrink ten times as much as the row (`shrink-[10]`), but with no `min-w-0`
 * and no clip of their own a flex item never goes below its content's
 * minimum, which is each meter's label, bar and percentage: the reset texts
 * are the only part with a minimum of nothing. No text in them wraps
 * (`whitespace-nowrap`): a label, "not reported" or the extra usage would
 * otherwise break onto a second line once the meters shrink.
 */
export const STRIP_METERS_CLASS = 'flex items-center gap-3 shrink-[10] whitespace-nowrap'

/**
 * The telemetry's tail (PR 763 fix round 11): the review count and the
 * Copilot meter, after the meters. Before fix round 10 they were the text
 * row's last items, so the row's cut took them first; fix round 10 moved
 * them out of the row, and as shrink-0 items of the telemetry the whole text
 * row then gave way before either lost a pixel (in the 1280 px e2e spec's
 * frame, a 1024 px strip with the release smoke's controls, a local tab with
 * readings and the Copilot meter kept 164.5 px of its 416.6 px row, the
 * 153.3 px chip whole). In this tail they give way first inside the
 * telemetry again: it may shrink a thousand times as much as the row
 * (`shrink-[1000]`), to nothing (`min-w-0`), its content cut by the
 * telemetry's own clip, which a shrunk tail always ends at (no clip of its
 * own, so the chip's focus ring is not cut when there is room), before the
 * meters' reset texts and the text row. With neither shown it draws nothing
 * (`empty:hidden`), so no gap is left after the meters.
 */
export const STRIP_TAIL_CLASS = 'flex items-center gap-2 min-w-0 shrink-[1000] empty:hidden'

/**
 * A meter's reset text (RateLimitBar, PR 763 fix round 10), the one part of
 * a meter that gives way, with an ellipsis; the reset time stays in the
 * bar's title. `min-w-0` on a flex item lets it shrink, but its parent's
 * minimum still counts its whole text, so the meters could never have let it
 * go. In a one-column grid whose column is `minmax(0, max-content)`, the
 * column is the text's width when there is room and nothing at the grid's
 * own minimum, so the text adds nothing to the meters' minimum.
 */
export const RATE_LIMIT_RESET_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0'
export const RATE_LIMIT_RESET_CLASS = 'min-w-0 truncate tabular-nums'

/**
 * 2.1.3-beta.31 (aicc_planning#538 change 8): the controls at the strip's
 * right end, and the notes of the Permissions and Model pills, which moved
 * here from the command row. Each such note sits after its pill, in a wrap
 * whose one column is `minmax(0, max-content)` (as a meter's reset text,
 * above), so the controls' minimum is their pills and buttons alone. The
 * controls may shrink a thousand times as much as the telemetry
 * (`shrink-[1000]`, as the helper tab's note may): as the strip tightens, a
 * pill's note gives way first, cut to an ellipsis, its words kept in its own
 * title and in its pill's; only then does the telemetry. With no such note
 * the controls' minimum is their whole width, so they never shrink.
 */
export const STRIP_CONTROLS_CLASS = 'flex items-center gap-1 shrink-[1000]'
/** A control's pill (Mode, Model, Compact, Restart; UAT R2 Task 4). */
export const STRIP_CONTROL_PILL_CLASS = 'px-2 py-0.5 rounded-md text-xs transition-colors duration-150 focus-ring whitespace-nowrap'
export const STRIP_PILL_NOTE_WRAP_CLASS = 'grid grid-cols-[minmax(0,max-content)] min-w-0'
export const STRIP_PILL_NOTE_CLASS = 'min-w-0 truncate text-[10px]'
