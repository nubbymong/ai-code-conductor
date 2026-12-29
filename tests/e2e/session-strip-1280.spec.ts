/**
 * The status strip of a tab through the session helper at the default
 * 1280x768 window (PR 763 fix round 9; the 2.1.3-beta.19 release smoke
 * re-read, its item 8, j01-strip-zoom.png). On an SSH Persistent tab on Rocky
 * Linux 10.2 (x86-64) the strip was 1024 px wide (the window less the 256 px
 * sidebar), the account chip 123 px, and the note "Model limits: not
 * available" shrank to 0 px while the middle row was still 15 px short (628 px
 * for 643): the weekly meter showed "Weekly: [bar] --", its "%" cut off.
 *
 * jsdom lays nothing out (session-status-strip-remote-usage.test.tsx pins the
 * classes), so this measures them here, in the real app with its real
 * stylesheet, by mounting a strip-shaped probe built from the same class
 * constants the strip draws with (session-strip-layout.ts), with the
 * release smoke's own row: "500 / 1.0m", the context meter at 0%, "API eq
 * $0.5159", "+0", "1m 17s", and the 5h and Weekly meters waiting.
 *
 * The page's font is not the VM's, so the probe is first set to the release
 * smoke's shortfall: with the classes the strip had on 38e0edcb, the controls'
 * width is chosen so the row is exactly 15 px short with the note at 0 px,
 * and that fault is asserted (without it, a pass could come from a strip that
 * was never tight). Then, at that same width, with fix round 9's classes
 * (the context track's 24 px floor) nothing in the row was cut (the Weekly
 * meter's right edge was within the row's), and the note kept a width above
 * 0 px that can be hovered. The first case asserts that for today's classes
 * too (round 1's 48 px floor cut 4 px; below).
 *
 * PR 763 fix round 10 (the second pass on fix round 9): fix round 9 was sized
 * to that fresh tab's waiting meters. A working session with readings adds
 * each meter's reset time and a longer row, and the row's cut, at its right
 * end where the meters were, took the Weekly meter again. The third case, at
 * the same 1024 px and controls, uses such a row and readings: with fix round
 * 9's classes (9c11d407) the Weekly "%" is cut, which is asserted first; now
 * the meters follow the text row, the reset texts give way, and the Weekly
 * "%" ends before the note, which keeps a width.
 *
 * PR 763 fix round 11 (the recheck of fix rounds 9 and 10): the fourth case,
 * a local tab (no note) with readings and the Copilot meter, at the same
 * 1024 px and controls, reads fix round 10's fault first (4798802): the meter
 * kept its whole width while the text row lost more than that width. What
 * gives way now is in the #922 paragraph below.
 *
 * PR 763 fix round 12: with room, no clip may cut the button's 2 px focus
 * ring (`.focus-ring:focus-visible`), so the fourth case's roomy reading
 * asserts the nearest clip past the chip, across and up and down, leaves
 * those 2 px. And the telemetry's clip is `overflow-x-clip`, no scroll
 * container: with `overflow-hidden`, focus on the hidden chip at 1024 px
 * scrolled the telemetry 166 px (the probe), so the fourth case focuses the
 * chip and asserts the telemetry did not scroll.
 *
 * A session with an auto-compact level shows its figure as
 * "258k / 400k (1.0m)" with the share of that level (the owner's approved
 * design). Its first build (round 1, 0f655c4f2) also kept the context track
 * at 48 px or more, and drew the figure as one item; the headless probe (as
 * above) at the same 1024 px and controls cut the row's right end by 4 px on
 * the release smoke's fresh tab, 61 px on a Fable 5.2 tab with a level, and
 * 128 px on a working session with a level. Round 2, the lead's call under
 * the owner's rule (decide by what the user sees; open to the owner's
 * override): the track's floor is 24 px again, and as the strip tightens the
 * track gives way first, down to that floor; only then does the window in
 * brackets, " (1.0m)", drop, whole, so the strip reads "258k / 400k" (the
 * figure's title keeps the whole figure). The probe now: the fresh tab and
 * the Fable 5.2 tab cut nothing (the track 44.3 px and 29.3 px, the window
 * dropped on the second); the working session with a level is still cut by
 * 62 px, the residue no give-way item asked for here can take. That row was
 * cut before the context give box too: 73 px with the classes of 619eb1dbd and its
 * "250.3k / 1.0m". So the first and fifth cases assert nothing in the row is
 * cut; the sixth asserted the window dropped and the track is at its floor,
 * and that the row was cut no more than it was before the context give box (the
 * figures give box, below, replaced that ratchet).
 *
 * That residue was the row's last figures, all shrink-0. On
 * the working session the duration was gone and the lines removed part cut:
 * 62 px short with a level, 73 px with none, the same 73 px as with the
 * classes of released 2.1.3-beta.28 (those of 619eb1dbd here). The lead's call
 * (under the owner's rule; open to the owner's override): once the track is
 * at its floor and the window has dropped, the duration drops, whole, then
 * the lines changed, + and - together, then the cost, from a give box of
 * their own whose title names all three. The sixth case now asserts nothing
 * in the row is cut, the seventh the same with no level, and both sweep the
 * width for that order. With room the row is drawn as with the classes of
 * 5dc34ccfe, each item where it was, which the second, fifth, sixth and
 * seventh cases compare; the first compares the fresh tab at the release
 * smoke's width too.
 *
 * 2.1.3-beta.31: a session's Permissions and
 * Model pills moved to the strip's controls, each with its note ("Restart
 * session to apply"). The last two cases draw those controls from the same
 * class constants: in a width sweep with a working session's row, a pill's
 * note gives way first (while it keeps a width the context track is whole
 * and every last figure shown), the pills and buttons always whole, and it
 * goes to nothing within the sweep; with room the note is whole.
 *
 * 2.1.3-beta.38 (lane PICKM38; ADR-053): the controls every harness has now,
 * Model and Effort (strip/ModelEffortControls.tsx, the same pill class), in
 * place of the one Model pill: the probe's controls gain the Effort pill and
 * the note follows it, and the last two cases hold the same rules with it.
 * Run by CI's snap-e2e job (its strip layout step), which no job ran before.
 *
 * #922: in a 1280 px window (a 1024 px strip) with three limit meters and the
 * Copilot meter, the strip gives way in this order: the words "Copilot" and
 * "GitHub" (the meter keeps its number, bar and mark), then the limits' reset
 * times, then the limits' bars (64 px down to 24 px), then the ages of old
 * readings, then the text row, the token figure last; where even that is not
 * enough the Copilot meter is left out whole, before the context percentage
 * loses anything. The fourth case holds the frames of it (A, B, C, D, E and
 * G), the order and the keyboard; the fifth, the order with the context meter
 * off, the narrowest strip with the meter, and that no word of a reset time or
 * of the name is cut at the strips of 1920, 1680 and 1536 px windows (the two
 * are one subject in two slots, each about half of its time); the second, frame F
 * (with room, nothing changes but the bars beside the meter). The second and
 * the fourth read the fault with the classes of e340fc479 first.
 *
 * The limits' parts share one line (a meter draws no box of its own), so the
 * bars are of one length with only one reading old too, its age gives only once
 * they are at their floor, and no point of a meter is without its hover. The
 * fourth case holds that with the model's reading old, the fifth with the
 * 5-hour one.
 *
 * Beside the Copilot meter the limits' bars are at most 40 px, the length of
 * its own bar, and 64 without it, all of one length: so at a 1920 px window a
 * reset on another day shows its day with the meter on, for the accounts and
 * figures measured here (longer figures or a longer address can still leave it
 * no room). The fifth case holds that at the strips of 1920 and 1680 px
 * windows, and that nothing else moves at 1536 px and below, nor anywhere
 * without the meter.
 */
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import {
  STRIP_CLASS,
  STRIP_TELEMETRY_CLASS,
  STRIP_MIDDLE_ROW_CLASS,
  REMOTE_USAGE_NOTE_CLASS,
  STRIP_CONTEXT_CLASS,
  STRIP_TOKEN_WRAP_CLASS,
  STRIP_TOKEN_GIVE_CLASS,
  STRIP_TOKEN_CLASS,
  STRIP_CONTEXT_GIVE_CLASS,
  STRIP_CONTEXT_WINDOW_CLASS,
  STRIP_CONTEXT_TRACK_CLASS,
  STRIP_CONTEXT_PCT_CLASS,
  STRIP_FIGURES_GIVE_CLASS,
  STRIP_FIGURES_HOLD_CLASS,
  STRIP_FIGURE_CLASS,
  STRIP_LINES_CLASS,
  STRIP_METERS_CLASS,
  STRIP_CONTROLS_CLASS,
  STRIP_CONTROL_PILL_CLASS,
  STRIP_PILL_NOTE_WRAP_CLASS,
  STRIP_PILL_NOTE_CLASS,
  STRIP_READINGS_CLASS,
  STRIP_CONTEXT_GIVE_WRAP_CLASS,
  STRIP_FIGURES_WRAP_CLASS,
  STRIP_METER_CLASS,
  STRIP_METER_LABEL_CLASS,
  STRIP_METER_BAR_WRAP_CLASS,
  STRIP_METER_BAR_CLASS,
  STRIP_METER_PCT_CLASS,
  STRIP_METER_AGE_WRAP_CLASS,
  STRIP_METER_AGE_CLASS,
  STRIP_METER_RESET_WRAP_CLASS,
  STRIP_METER_RESET_CLASS,
  STRIP_METER_RESET_TIME_CLASS,
  STRIP_PIECES_CLASS,
  STRIP_REVIEW_CLASS,
  STRIP_REVIEW_GIVE_CLASS,
  STRIP_REVIEW_HOST_CLASS,
  STRIP_COPILOT_CLASS,
  STRIP_COPILOT_SEPARATOR_WRAP_CLASS,
  STRIP_COPILOT_SEPARATOR_PAD_CLASS,
  STRIP_COPILOT_SEPARATOR_CLASS,
  STRIP_CHIP_CLASS,
  STRIP_CHIP_BUTTON_CLASS,
  STRIP_CHIP_LABEL_CLASS,
  STRIP_CHIP_NAME_WRAP_CLASS,
  STRIP_CHIP_NAME_CLASS,
  STRIP_CHIP_LINE_CLASS,
  STRIP_CHIP_FIGURE_CLASS,
  STRIP_CHIP_BAR_WRAP_CLASS,
  STRIP_CHIP_BAR_CLASS,
  STRIP_ACCOUNT_LABEL_CLASS,
  STRIP_ACCOUNT_NAME_CLASS,
} from '../../src/renderer/components/session-strip-layout'

let ctx: IsolatedApp
let page: IsolatedApp['page']

test.beforeAll(async () => {
  ctx = await launchIsolatedApp()
  page = ctx.page
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

interface Classes {
  /** The telemetry around the text row and the meters; null where the meters were the row's last item. */
  telemetry: string | null
  row: string; note: string; ctx: string; track: string; pct: string; meters: string
  /** The review count's own classes; and, where it shares an item of the telemetry with the readings, that item's and its box's (absent before #922). */
  review: string
  reviewHost?: string
  reviewGive?: string
  /**
   * The meters' flex-shrink as an inline style, for an old strip whose class for
   * it (`shrink-[10]`) nothing in the app names any more, so the page's
   * stylesheet has no rule for it.
   */
  metersShrink?: number
  /** Likewise an old note's and an old tail's (`shrink-[1000]`). */
  noteShrink?: number
  tailShrink?: number
  /** Likewise the track's floor in round 1 (`min-w-12`, 48 px), as an inline style. */
  trackStyle?: string
  /**
   * The context meter's give box around its track, with the window in
   * brackets before the track where a session has an auto-compact level,
   * and the window's own classes; null where the
   * track was an item of the row and the figure drew its window in its own
   * text.
   */
  give: string | null; win: string | null
  /**
   * The give box of the row's last figures, its empty first
   * item, each figure's classes and the lines changed's (+ and - in one
   * item); all null where the cost, the lines and the duration were items of
   * the row.
   */
  figs: string | null; hold: string | null; fig: string | null; lines: string | null
  /** The tail around the Copilot meter, after the meters (fix round 11); null where the meter is an item of the telemetry (fix round 10, and now), or was one of the row before that. */
  tail: string | null
  /** A meter with a reading as RateLimitBar draws it: 'old' before fix round 10, 'pre' as on e340fc479 (parts kept whole, reset in a grid), 'now' as the strip draws it. */
  bar: 'old' | 'pre' | 'now'
  /** The part that holds the text row and the meters; null where they were the telemetry's own items. */
  readings: string | null
  /** The wraps around the context give box and around the row's last figures (#922); null where there was none. */
  giveWrap: string | null; figsWrap: string | null
  /** The token figure's wrap and give box, null where the figure was a plain item of the row; and the figure's own classes. */
  tokenWrap: string | null; tokenGive: string | null; token: string
  /** An inline style on the telemetry, for a strip that differs from today's by a value its classes read. */
  zoneStyle?: string
}
/** The token figure as the strip drew it until it gave way: a plain item of the row. */
const PLAIN_TOKEN = { tokenWrap: null, tokenGive: null, token: 'tabular-nums shrink-0' }

/** The classes the strip drew with on 38e0edcb, before fix round 9. */
const BEFORE: Classes = {
  telemetry: null,
  row: 'flex items-center gap-3 flex-auto min-w-0 overflow-hidden',
  note: 'min-w-0 truncate shrink-[1000]',
  noteShrink: 1000,
  ctx: 'flex items-center gap-1.5 shrink-0',
  track: 'w-16 h-1.5 rounded-full overflow-hidden',
  pct: 'tabular-nums',
  meters: 'flex items-center gap-3 shrink-0',
  review: 'tabular-nums shrink-0',
  give: null, win: null,
  figs: null, hold: null, fig: null, lines: null,
  tail: null,
  bar: 'old',
  readings: null, giveWrap: null, figsWrap: null,
  ...PLAIN_TOKEN,
}
/** The classes the strip drew with on 9c11d407, fix round 9. */
const ROUND_9: Classes = {
  telemetry: null,
  row: 'flex items-center gap-2 flex-auto min-w-0 overflow-hidden',
  note: 'min-w-[3ch] truncate shrink-[1000]',
  noteShrink: 1000,
  ctx: 'contents',
  track: 'w-16 min-w-6 h-1.5 rounded-full overflow-hidden',
  pct: 'tabular-nums shrink-0',
  meters: 'flex items-center gap-3 shrink-0',
  review: 'tabular-nums shrink-0',
  give: null, win: null,
  figs: null, hold: null, fig: null, lines: null,
  tail: null,
  bar: 'old',
  readings: null, giveWrap: null, figsWrap: null,
  ...PLAIN_TOKEN,
}
/** The classes the strip drew with on e340fc479, before #922, as written there. */
const PRE_922: Classes = {
  telemetry: 'flex items-center gap-2 flex-auto min-w-0 overflow-x-clip',
  row: 'flex items-center gap-2 flex-initial min-w-0 overflow-hidden empty:hidden',
  note: 'min-w-[3ch] truncate shrink-[1000]',
  noteShrink: 1000,
  ctx: 'contents',
  track: 'order-first w-16 basis-6 grow max-w-16 min-w-6 ml-2 my-1.25 h-1.5 rounded-full overflow-hidden',
  pct: 'tabular-nums shrink-0',
  meters: 'flex items-center gap-3 shrink-[10] whitespace-nowrap',
  metersShrink: 10,
  review: 'tabular-nums shrink-0',
  give: 'flex flex-row-reverse flex-wrap justify-end content-start items-center h-4 overflow-y-clip -ml-2 min-w-8 basis-8 grow max-w-max',
  win: 'tabular-nums whitespace-pre shrink-0',
  figs: 'flex flex-wrap content-start items-center gap-x-2 h-4 overflow-y-clip -ml-2 min-w-0',
  hold: 'w-0 h-4 shrink-0',
  fig: 'tabular-nums shrink-0',
  lines: 'flex items-center gap-2 shrink-0',
  tail: 'flex items-center gap-2 min-w-0 shrink-[1000] empty:hidden',
  tailShrink: 1000,
  bar: 'pre',
  readings: null, giveWrap: null, figsWrap: null,
  ...PLAIN_TOKEN,
}
/** The classes the strip draws with now. */
const NOW: Classes = {
  telemetry: STRIP_TELEMETRY_CLASS,
  row: STRIP_MIDDLE_ROW_CLASS,
  note: REMOTE_USAGE_NOTE_CLASS,
  ctx: STRIP_CONTEXT_CLASS,
  track: STRIP_CONTEXT_TRACK_CLASS,
  pct: STRIP_CONTEXT_PCT_CLASS,
  meters: STRIP_METERS_CLASS,
  review: STRIP_REVIEW_CLASS, reviewHost: STRIP_REVIEW_HOST_CLASS, reviewGive: STRIP_REVIEW_GIVE_CLASS,
  give: STRIP_CONTEXT_GIVE_CLASS, win: STRIP_CONTEXT_WINDOW_CLASS,
  figs: STRIP_FIGURES_GIVE_CLASS, hold: STRIP_FIGURES_HOLD_CLASS, fig: STRIP_FIGURE_CLASS, lines: STRIP_LINES_CLASS,
  tail: null,
  bar: 'now',
  readings: STRIP_READINGS_CLASS, giveWrap: STRIP_CONTEXT_GIVE_WRAP_CLASS, figsWrap: STRIP_FIGURES_WRAP_CLASS,
  tokenWrap: STRIP_TOKEN_WRAP_CLASS, tokenGive: STRIP_TOKEN_GIVE_CLASS, token: STRIP_TOKEN_CLASS,
}
/** Today's strip with the limits' bars at 64 px beside the Copilot meter too: the one value their columns read, set on the telemetry. */
const BARS_64: Classes = { ...NOW, zoneStyle: '--strip-limit-bar:64px' }
/** No give box for the row's last figures: the cost, the lines and the duration items of the row, each shrink-0, as before the figures give box. */
const NO_FIGURES_BOX = { figs: null, hold: null, fig: null, lines: null }
/**
 * The classes the strip drew with on 5dc34ccfe, before the figures give box:
 * today's, with the context meter's give box shrinking from its content down
 * to its floor, and the row's last figures shrink-0 items of the row.
 */
const BEFORE_526: Classes = { ...PRE_922, give: 'flex flex-row-reverse flex-wrap justify-end content-start items-center h-4 overflow-y-clip -ml-2 min-w-8', ...NO_FIGURES_BOX }
/** The classes the strip drew with on 619eb1dbd, before the context give box: today's, with the context track an item of the row, from 64 px down to 24 px (`min-w-6`). */
const BEFORE_525: Classes = { ...PRE_922, track: 'w-16 min-w-6 h-1.5 rounded-full overflow-hidden', give: null, win: null, ...NO_FIGURES_BOX }
/** The classes the strip drew with on 4798802, fix round 10: those of 619eb1dbd, with the Copilot meter a shrink-0 item of the telemetry, after the meters, and the telemetry's clip `overflow-hidden` (fix round 12 made it `overflow-x-clip`). */
const ROUND_10: Classes = { ...BEFORE_525, telemetry: 'flex items-center gap-2 flex-auto min-w-0 overflow-hidden', tail: null }
/** The classes of the round 1 (0f655c4f2): the track's floor at 48 px (`min-w-12`), and the figure drawn whole, its window in its own text. */
const ROUND_1_525: Classes = { ...BEFORE_525, track: 'w-16 min-w-12 h-1.5 rounded-full overflow-hidden', trackStyle: 'min-width:48px' }
/** The context track's floor, in px: `min-w-6` in STRIP_CONTEXT_TRACK_CLASS. */
const TRACK_FLOOR = 24
/**
 * #922: before the text row gives, two limits' meters with readings now give
 * their bars (64 px down to 24) and the 6 px gap a reset text that is gone left
 * behind, so the working rows below reach the state they had on the 1024 px
 * strip on one that much narrower.
 */
const BARS_GIVE = 2 * (64 - 24 + 6)

/** What the strip shows beside the shape's row and meters: a helper tab's note, the Copilot meter. */
interface Parts { note: boolean; copilot: boolean }
const HELPER_TAB: Parts = { note: true, copilot: false }
const LOCAL_TAB: Parts = { note: false, copilot: false }

/** The strip's controls as drawn markup (change 8), in place of a box of a given width. */
interface Controls { html: string }
/** A session's controls with its mode pill and its Model and Effort
 *  controls (2.1.3-beta.38), and their note when `note`. */
const pillControls = (note: boolean): Controls => ({
  html: `<div class="${STRIP_CONTROLS_CLASS}">` +
    `<button type="button" class="${STRIP_CONTROL_PILL_CLASS} shrink-0" data-probe-pill aria-haspopup="menu">Standard</button>` +
    `<button type="button" class="${STRIP_CONTROL_PILL_CLASS} shrink-0" data-probe-pill aria-haspopup="menu">GPT-6-Astra</button>` +
    `<button type="button" class="${STRIP_CONTROL_PILL_CLASS} shrink-0" data-probe-pill aria-haspopup="menu">Extra high</button>` +
    (note ? `<span class="${STRIP_PILL_NOTE_WRAP_CLASS}"><span class="${STRIP_PILL_NOTE_CLASS}" data-probe-pill-note>Restart session to apply</span></span>` : '') +
    `<button type="button" class="${STRIP_CONTROL_PILL_CLASS}" data-probe-pill>Compact</button>` +
    `<div class="w-px h-4 mx-0.5 shrink-0"></div>` +
    `<button type="button" class="${STRIP_CONTROL_PILL_CLASS}" data-probe-pill>Restart</button></div>`,
})
const LOCAL_TAB_WITH_COPILOT: Parts = { note: false, copilot: true }

/**
 * The release smoke's fresh tab (meters waiting); a working session with
 * readings and reset times; the release smoke's row with a Fable 5.2
 * session's auto-compact level in it, "258k / 400k (1.0m)" and "64%",
 * its meters waiting as the smoke's were; or the working
 * session's row and readings with that level in it.
 */
type Shape = 'smoke' | 'working' | 'level' | 'working-level' | 'working-aged'

/** The strip at 1280x768 in the release smoke: 1280 less the 256 px sidebar. */
const STRIP_WIDTH = 1024
const ACCOUNT_WIDTH = 123
/** How short the middle row was there, in px. */
const SHORTFALL = 15

interface Reading {
  content: number; rowRight: number; rowClient: number; rowScroll: number; rowWidth: number
  zoneRight: number; zoneClient: number; zoneScroll: number
  weeklyRight: number; weeklyPctRight: number; trackWidth: number
  /** How much the meters may shrink beside the row, as the page computes it. */
  metersShrink: string
  /** The right edge of the context meter's percentage, the last part of the context reading (its figure, bar and percentage). */
  ctxPctRight: number
  /** The track's right edge, and the right edge of the box the row gives it: the give box, else the track itself. */
  trackRight: number; trackBoxRight: number
  /** The token figure: its right edge, its title (null where it has none), and whether it is drawn whole. */
  figureRight: number; figureTitle: string | null; tokenFigure: Seen
  /** The window in brackets, where it is its own element: whether it is drawn whole inside the give box, and its left edge; null where there is none. */
  window: { shown: boolean; hidden: boolean; left: number } | null
  /** The note's left edge and width; NaN where the strip has no note. */
  noteLeft: number; noteWidth: number
  /** The Copilot chip's edges and width; NaN where the strip has no chip. */
  chipLeft: number; chipRight: number; chipWidth: number
  chipTop: number; chipBottom: number
  /** The right edge of the chip's nearest ancestor that clips (its overflow-x not visible); NaN where the strip has no chip. */
  clipRight: number
  /** The top and bottom of the chip's nearest ancestor that clips up and down (its overflow-y not visible); minus and plus Infinity where none does, NaN where the strip has no chip. */
  clipTop: number; clipBottom: number
  /** Each reset text's drawn and whole widths (none for waiting meters). */
  resets: Array<{ client: number; scroll: number }>
  /** Each age beside a figure ("3h old", PARI42 PR 2): its drawn and whole widths (none for a figure read lately). */
  ages: Array<{ client: number; scroll: number }>
  /** How far the telemetry scrolled once the chip's button took the focus (0 where it has no chip, and where it cannot scroll). */
  zoneScrollOnFocus: number
  /**
   * The row's last figures: each drawn whole in the row
   * ('shown'), wholly on its give box's clipped second line ('dropped'), or
   * neither ('cut': part drawn, or past the row's end); the lines removed is
   * null where the row has none.
   */
  figures: { cost: Seen; added: Seen; removed: Seen | null; duration: Seen }
  /** Where each item of the row is drawn, its left, right and top, by name, to compare one row with another. */
  edges: Record<string, [number, number, number]>
  /** A pill's note in the controls: its drawn and whole widths; null where there is none. */
  pillNote: { client: number; scroll: number } | null
  /** Every pill and button in the controls drawn whole (none cut). */
  pillsWhole: boolean
}
/** How one of the row's last figures is drawn (Reading.figures). */
type Seen = 'shown' | 'dropped' | 'cut'

// The warning sign AiUsageChip draws (U+26A0), and the three readings its chip can hold here: the credits with no
// cap, past a cap (its bar and the mark), a cap not reached (its bar), and the sign-in that needs redoing.
const WARN = String.fromCharCode(0x26a0)
type ChipForm = 'credits' | 'capped' | 'over' | 'auth' | 'loading'
const CHIP_FIGURE: Record<ChipForm, string> = { credits: '711 credits', capped: '8.1k/20k', over: '21k/20k', auth: `${WARN} Fix auth`, loading: 'GitHub Copilot' }

/** The Copilot meter (its separator and chip) as the strip draws it now ('now'), or as on e340fc479 ('pre'). */
function chipHtml(form: ChipForm, as: 'pre' | 'now'): string {
  const figure = CHIP_FIGURE[form]
  const mark = form === 'over' ? `<span data-f="warn">${WARN}</span>` : ''
  const hasBar = form === 'over' || form === 'capped'
  if (as === 'pre') {
    const bar = hasBar ? '<span class="inline-block rounded-sm overflow-hidden shrink-0" data-f="chipbar" style="width:40px;height:6px"></span>' : ''
    return '<span class="w-px self-stretch my-1.5 mx-0.5 shrink-0" data-f="sep" style="background:var(--border-subtle)"></span>' +
      '<span class="relative flex items-center shrink-0" data-probe-chip><button type="button" data-ai-usage-chip data-f="button" class="flex items-center gap-1 rounded px-1.5 py-0.5 tabular-nums transition-colors duration-150 focus-ring" style="border:1px solid var(--border-subtle)">' +
      `<span data-f="figure">GitHub Copilot ${figure}</span>${bar}${mark}</button></span>`
  }
  // The name in its two words, the line before the meter drawn with the first.
  const line = `<span class="${STRIP_CHIP_LINE_CLASS}" data-f="sep" style="background:var(--border-subtle)"></span>`
  const word = (text: string, first: boolean) => `<span class="${STRIP_CHIP_NAME_CLASS}" data-f="word">${first ? line : ''}${text} </span>`
  const words = `<span class="${STRIP_CHIP_NAME_WRAP_CLASS}" data-f="words"><span class="${STRIP_PIECES_CLASS}" data-chip-name><span class="${STRIP_FIGURES_HOLD_CLASS}"></span>${word('GitHub', true)}${word('Copilot', false)}</span></span>`
  const bar = hasBar ? `<span class="${STRIP_CHIP_BAR_WRAP_CLASS}"><span class="${STRIP_CHIP_BAR_CLASS}" data-f="chipbar" style="height:6px"></span></span>` : ''
  // While the meter loads, or once its read has failed, it draws its name as one text and no name in pieces.
  const content = form === 'loading' ? figure : `<span class="${STRIP_CHIP_LABEL_CLASS}">${words}<span class="${STRIP_CHIP_FIGURE_CLASS}" data-f="figure">${figure}</span></span>${bar}${mark}`
  return `<span class="${STRIP_COPILOT_CLASS}"><span class="${STRIP_COPILOT_SEPARATOR_WRAP_CLASS}"><span class="${STRIP_COPILOT_SEPARATOR_PAD_CLASS}"><span class="${STRIP_COPILOT_SEPARATOR_CLASS}" data-f="colsep" style="background:var(--border-subtle)"></span></span></span>` +
    `<span class="${STRIP_CHIP_CLASS}" data-probe-chip><button type="button" data-ai-usage-chip data-f="button" class="${STRIP_CHIP_BUTTON_CLASS}" style="border:1px solid var(--border-subtle)">` +
    `${content}</button></span></span>`
}

/** A live meter's classes as the strip draws it now ('now') or as on e340fc479 ('pre'). */
interface MeterClasses {
  root: string; label: string; barWrap: string | null; bar: string; barStyle: string; pct: string; ageWrap: string | null; age: string; resetWrap: string; reset: string
  /** The box of pieces an age and a reset time are drawn in, its empty first item and the time after the day; null where each was one text. */
  pieces: { box: string; hold: string; time: string } | null
}
const METER: Record<'pre' | 'now', MeterClasses> = {
  pre: {
    root: 'flex items-center gap-1.5', label: 'text-subtext0 shrink-0', barWrap: null,
    // Released drew each limit's bar 64 px wide by an inline style, which no text size changes.
    bar: 'inline-block bg-surface1 rounded-sm overflow-hidden shrink-0', barStyle: 'width:64px;height:6px', pct: 'text-subtext0 tabular-nums shrink-0',
    ageWrap: null, age: 'tabular-nums shrink-0',
    resetWrap: 'grid grid-cols-[minmax(0,max-content)] min-w-0', reset: 'min-w-0 truncate tabular-nums',
    pieces: null,
  },
  now: {
    root: STRIP_METER_CLASS, label: STRIP_METER_LABEL_CLASS, barWrap: STRIP_METER_BAR_WRAP_CLASS,
    bar: STRIP_METER_BAR_CLASS, barStyle: 'height:6px', pct: STRIP_METER_PCT_CLASS,
    ageWrap: STRIP_METER_AGE_WRAP_CLASS, age: STRIP_METER_AGE_CLASS,
    resetWrap: STRIP_METER_RESET_WRAP_CLASS, reset: STRIP_METER_RESET_CLASS,
    pieces: { box: STRIP_PIECES_CLASS, hold: STRIP_FIGURES_HOLD_CLASS, time: STRIP_METER_RESET_TIME_CLASS },
  },
}

async function measure(c: Classes, shape: Shape, stripWidth: number, controls: number | Controls, parts: Parts = HELPER_TAB): Promise<Reading> {
  const copilotHtml = parts.copilot ? chipHtml('capped', c.bar === 'now' ? 'now' : 'pre') : ''
  const meter = c.bar === 'old' ? null : METER[c.bar]
  return page.evaluate(({ c, shape, strip, stripWidth, account, controls, parts, copilotHtml, meter }) => {
    document.querySelectorAll('[data-probe="strip-1280"]').forEach((n) => n.remove())
    const host = document.createElement('div')
    host.setAttribute('data-probe', 'strip-1280')
    host.style.cssText = `position:fixed;left:0;bottom:0;width:${stripWidth}px;z-index:99999;`
    const weekly = (label: string) => (label === 'Weekly' ? ' data-probe-weekly' : '')
    const weeklyPct = (label: string) => (label === 'Weekly' ? ' data-probe-weekly-pct' : '')
    // The waiting meters of the release smoke's row, with the "--%" the app drew
    // then. This is the spec's CALIBRATION, kept as the smoke measured it: the
    // controls' width (smokeControls) is chosen from this row, and the working
    // rows' exact placements below (which figures drop at 1024 px) are pinned to
    // that width. RateLimitBarPending no longer draws the "--%" (PARI42 PR 2); a
    // narrower waiting meter only gives the row more room than this one, so
    // this row is the stricter one, and taking the text out here moved the
    // controls' width by two meters' worth and dropped the cost of both
    // working rows (the Snap job's run on the first tip of this change).
    const waiting = (label: string) =>
      `<span class="flex items-center gap-1.5"${weekly(label)}><span class="text-subtext0 opacity-60">${label}:</span>` +
      `<span class="inline-block bg-surface1 rounded-sm" style="width:64px;height:6px"></span>` +
      `<span class="text-subtext0 tabular-nums opacity-60"${weeklyPct(label)}>--%</span></span>`
    // RateLimitBar's markup with a reading and its reset time, before fix round 10 and now.
    // An age beside the figure (WindowMeter, PARI42 PR 2) is its own item: since #922 the strip's gives way too.
    const ageHtml = (m: NonNullable<typeof meter>, age: string) => {
      const span = `<span class="${m.age}" style="color:var(--text-muted)">${age}</span>`
      const drawn = m.pieces === null
        ? span.replace('<span ', '<span data-probe-age ')
        : `<span class="${m.pieces.box}" data-probe-age data-pieces><span class="${m.pieces.hold}"></span>${span}</span>`
      return m.ageWrap === null ? drawn : `<span class="${m.ageWrap}">${drawn}</span>`
    }
    // A limit that resets today (`day` null) or on another day.
    const resetHtml = (m: NonNullable<typeof meter>, day: string | null, time: string) =>
      m.pieces === null
        ? `<span class="${m.reset}" data-probe-reset>resets ${day ? `${day} ` : ''}${time}</span>`
        : `<span class="${m.pieces.box}" data-probe-reset data-pieces><span class="${m.pieces.hold}"></span><span class="${m.reset}">resets ${day ?? time}</span>` +
          (day ? `<span class="${m.pieces.time}"> ${time}</span>` : '') + '</span>'
    const live = (label: string, pct: string, day: string | null, time: string, age?: string) =>
      meter === null
        ? `<span class="flex items-center gap-1.5"${weekly(label)}><span class="text-subtext0">${label}:</span>` +
          `<span class="inline-block bg-surface1 rounded-sm overflow-hidden" style="width:64px;height:6px"></span>` +
          `<span class="text-subtext0 tabular-nums"${weeklyPct(label)}>${pct}</span>` +
          `<span class="tabular-nums" data-probe-reset>resets ${day ? `${day} ` : ''}${time}</span></span>`
        : `<span class="${meter.root}"${weekly(label)}><span class="${meter.label}">${label}:</span>` +
          (meter.barWrap === null
            ? `<span class="${meter.bar}" style="${meter.barStyle}"></span>`
            : `<span class="${meter.barWrap}"><span class="${meter.bar}" style="${meter.barStyle}"></span></span>`) +
          `<span class="${meter.pct}"${weeklyPct(label)}>${pct}</span>` +
          (age ? ageHtml(meter, age) : '') +
          `<span class="${meter.resetWrap}">${resetHtml(meter, day, time)}</span></span>`
    // The cost, the lines changed and the duration as SessionStatusStrip
    // draws them: in their give box, after its empty first
    // item, + and - in one item; without one (before the figures give box), items
    // of the row.
    const figures = (cost: string, added: string, removed: string | null, duration: string) => {
      const plus = `<span class="tabular-nums shrink-0" data-probe-added>${added}</span>`
      const minus = removed === null ? '' : `<span class="tabular-nums shrink-0" data-probe-removed>${removed}</span>`
      if (c.figs === null) {
        return `<span class="tabular-nums shrink-0" data-probe-cost>${cost}</span>${plus}${minus}<span class="tabular-nums shrink-0" data-probe-duration>${duration}</span>`
      }
      const box = `<div class="${c.figs}" data-probe-figs><span class="${c.hold}"></span>` +
        `<span class="${c.fig}" data-probe-cost>${cost}</span><span class="${c.lines}">${plus}${minus}</span>` +
        `<span class="${c.fig}" data-probe-duration>${duration}</span></div>`
      return c.figsWrap === null ? box : `<div class="${c.figsWrap}">${box}</div>`
    }
    // The token figure and the context meter as SessionStatusStrip draws
    // them: with a give box, the window in brackets is its own element
    // there, before the track, and the figure's title is the whole figure;
    // without one (before the round 2), the figure is whole and
    // the track is an item of the row.
    const figureAndContext = (tokens: string, windowText: string | null, pct: string) => {
      const track = `<span class="${c.track}" data-probe-track style="background:var(--surface-sunken)${c.trackStyle ? `;${c.trackStyle}` : ''}"></span>`
      const whole = windowText === null ? tokens : `${tokens}${windowText}`
      const ownWindow = c.give !== null && windowText !== null
      const own = ownWindow
        ? `<span class="${c.token}" data-probe-figure title="${whole}">${tokens}</span>`
        : `<span class="${c.token}" data-probe-figure>${whole}</span>`
      const figure = c.tokenWrap === null
        ? own
        : `<span class="${c.tokenWrap}"><span class="${c.tokenGive}" data-probe-figurebox><span class="${c.hold}"></span>${own}</span></span>`
      const box = c.give === null
        ? track
        : `<span class="${c.give}" data-probe-give>${ownWindow ? `<span class="${c.win}" data-probe-window>${windowText}</span>` : ''}${track}</span>`
      const wrapped = c.giveWrap === null ? box : `<span class="${c.giveWrap}">${box}</span>`
      return `${figure}<span class="${c.ctx}">${wrapped}<span class="${c.pct}" data-probe-ctx-pct>${pct}</span></span>`
    }
    const rowItems = shape === 'smoke'
      ? figureAndContext('500 / 1.0m', null, '0%') + figures('API eq $0.5159', '+0', null, '1m 17s')
      : shape === 'level'
        ? figureAndContext('258k / 400k', ' (1.0m)', '64%') + figures('API eq $0.5159', '+0', null, '1m 17s')
        : shape === 'working-level'
          ? figureAndContext('258k / 400k', ' (1.0m)', '64%') + figures('API eq $12.5159', '+152', '-38', '2h 14m')
          : figureAndContext('250.3k / 1.0m', null, '25%') + figures('API eq $12.5159', '+152', '-38', '2h 14m')
    const meters = `<span class="${c.meters}"${c.metersShrink ? ` style="flex-shrink:${c.metersShrink}"` : ''} data-probe-meters>${shape === 'working-aged'
      ? live('5h', '12%', null, '3:00 pm', '3h old') + live('Weekly', '34%', 'Nov 30', '10:00 am', '3h old')
      : shape === 'working' || shape === 'working-level'
        ? live('5h', '12%', null, '3:00 pm') + live('Weekly', '34%', 'Nov 30', '10:00 am')
        : waiting('5h') + waiting('Weekly')}</span>`
    // The Copilot meter's separator and AiUsageChip's markup with a reading and a cap set (chipHtml).
    const tail = c.tail === null ? copilotHtml : `<span class="${c.tail}"${c.tailShrink ? ` style="flex-shrink:${c.tailShrink}"` : ''}>${copilotHtml}</span>`
    const readings = `<div class="${c.row}" data-probe-row>${rowItems}</div>${meters}`
    const telemetry = c.telemetry === null
      ? `<div class="${c.row}" data-probe-row data-probe-zone>${rowItems}${meters}${tail}</div>`
      : `<div class="${c.telemetry}" data-probe-zone>${c.readings === null ? readings : `<div class="${c.readings}">${readings}</div>`}${tail}</div>`
    host.innerHTML = `
      <div class="${strip}" style="width:${stripWidth}px;box-sizing:border-box">
        <span class="flex items-center gap-1 shrink-0" style="width:${account}px"></span>
        ${telemetry}
        ${parts.note ? `<span class="${c.note}"${c.noteShrink ? ` style="flex-shrink:${c.noteShrink}"` : ''} data-probe-note title="Not available">Model limits: not available</span>` : ''}
        ${typeof controls === 'number' ? `<div class="flex items-center gap-1 shrink-0" style="width:${controls}px"></div>` : controls.html}
      </div>`
    document.body.appendChild(host)
    // A meter in the strip draws no box (`contents`): where it stands is where its parts do.
    const rectOf = (el: Element): { left: number; right: number; top: number; bottom: number; width: number } => {
      if (getComputedStyle(el).display !== 'contents') return el.getBoundingClientRect()
      const kids = [...el.children].map(rectOf)
      const left = Math.min(...kids.map((k) => k.left))
      const right = Math.max(...kids.map((k) => k.right))
      return { left, right, width: right - left, top: Math.min(...kids.map((k) => k.top)), bottom: Math.max(...kids.map((k) => k.bottom)) }
    }
    const row = host.querySelector('[data-probe-row]') as HTMLElement
    const zone = host.querySelector('[data-probe-zone]') as HTMLElement
    // The row's items as drawn: a wrapper that draws no box stands for its own.
    const drawn = (el: Element): Element[] => (getComputedStyle(el).display === 'contents' ? [...el.children].flatMap(drawn) : [el])
    const kids = [...row.children].flatMap(drawn)
    const r = row.getBoundingClientRect()
    const noteEl = host.querySelector('[data-probe-note]') as HTMLElement | null
    const note = noteEl ? noteEl.getBoundingClientRect() : null
    const chipEl = host.querySelector('[data-probe-chip]') as HTMLElement | null
    const chip = chipEl ? chipEl.getBoundingClientRect() : null
    let clipEl: HTMLElement | null = chipEl ? chipEl.parentElement : null
    while (clipEl && getComputedStyle(clipEl).overflowX === 'visible') clipEl = clipEl.parentElement
    let clipYEl: HTMLElement | null = chipEl ? chipEl.parentElement : null
    while (clipYEl && getComputedStyle(clipYEl).overflowY === 'visible') clipYEl = clipYEl.parentElement
    const clipY = clipYEl ? clipYEl.getBoundingClientRect() : null
    const track = (host.querySelector('[data-probe-track]') as HTMLElement).getBoundingClientRect()
    const giveEl = host.querySelector('[data-probe-give]') as HTMLElement | null
    const give = giveEl ? giveEl.getBoundingClientRect() : null
    const figureEl = host.querySelector('[data-probe-figure]') as HTMLElement
    const windowEl = host.querySelector('[data-probe-window]') as HTMLElement | null
    const win = windowEl && give ? windowEl.getBoundingClientRect() : null
    // The row's last figures: drawn whole in the row (and in
    // their give box, where there is one), or wholly past the bottom of that
    // box, which clips (dropped: moved to its second line).
    const figsEl = host.querySelector('[data-probe-figs]') as HTMLElement | null
    const figs = figsEl ? figsEl.getBoundingClientRect() : null
    const seen = (sel: string, boxEl: HTMLElement | null = figsEl): 'shown' | 'dropped' | 'cut' | null => {
      const el = host.querySelector(sel) as HTMLElement | null
      if (!el) return null
      const b = el.getBoundingClientRect()
      const box = boxEl ? boxEl.getBoundingClientRect() : null
      if (box && boxEl && b.top >= box.bottom - 0.5 && getComputedStyle(boxEl).overflowY === 'clip') return 'dropped'
      const inBox = !box || (b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5 && b.right <= box.right + 0.5)
      return inBox && b.left >= r.left - 0.5 && b.right <= r.right + 0.5 ? 'shown' : 'cut'
    }
    const edges: Record<string, [number, number, number]> = {}
    for (const [name, sel] of [['figure', '[data-probe-figure]'], ['window', '[data-probe-window]'], ['track', '[data-probe-track]'], ['pct', '[data-probe-ctx-pct]'], ['cost', '[data-probe-cost]'], ['added', '[data-probe-added]'], ['removed', '[data-probe-removed]'], ['duration', '[data-probe-duration]']]) {
      const el = host.querySelector(sel)
      if (el) { const b = el.getBoundingClientRect(); edges[name] = [b.left, b.right, b.top] }
    }
    // The drawn and whole widths of a reset time or an age: of its one text, or
    // of its pieces, where a piece that does not fit is on the box's clipped
    // second line.
    const widths = (el: Element) => {
      if (!el.hasAttribute('data-pieces')) return { client: (el as HTMLElement).clientWidth, scroll: (el as HTMLElement).scrollWidth }
      const box = el.getBoundingClientRect()
      return [...el.children].slice(1).reduce((sum, piece) => {
        const b = piece.getBoundingClientRect()
        const drawn = b.top < box.bottom - 0.5 && b.right <= box.right + 0.5
        return { client: sum.client + (drawn ? b.width : 0), scroll: sum.scroll + b.width }
      }, { client: 0, scroll: 0 })
    }
    const reading = {
      content: kids[kids.length - 1].getBoundingClientRect().right - kids[0].getBoundingClientRect().left,
      rowRight: r.right,
      rowClient: row.clientWidth,
      rowScroll: row.scrollWidth,
      rowWidth: r.width,
      zoneRight: zone.getBoundingClientRect().right - parseFloat(getComputedStyle(zone).paddingRight),
      zoneClient: zone.clientWidth,
      zoneScroll: zone.scrollWidth,
      weeklyRight: rectOf(host.querySelector('[data-probe-weekly]')!).right,
      weeklyPctRight: (host.querySelector('[data-probe-weekly-pct]') as HTMLElement).getBoundingClientRect().right,
      ctxPctRight: (host.querySelector('[data-probe-ctx-pct]') as HTMLElement).getBoundingClientRect().right,
      noteLeft: note ? note.left : Number.NaN,
      noteWidth: note ? note.width : Number.NaN,
      chipLeft: chip ? chip.left : Number.NaN,
      chipRight: chip ? chip.right : Number.NaN,
      chipWidth: chip ? chip.width : Number.NaN,
      chipTop: chip ? chip.top : Number.NaN,
      chipBottom: chip ? chip.bottom : Number.NaN,
      clipRight: clipEl ? clipEl.getBoundingClientRect().right : Number.NaN,
      clipTop: !chip ? Number.NaN : clipY ? clipY.top : Number.NEGATIVE_INFINITY,
      clipBottom: !chip ? Number.NaN : clipY ? clipY.bottom : Number.POSITIVE_INFINITY,
      metersShrink: getComputedStyle(host.querySelector('[data-probe-meters]') as HTMLElement).flexShrink,
      trackWidth: track.width,
      trackRight: track.right,
      trackBoxRight: give ? give.right : track.right,
      figureRight: figureEl.getBoundingClientRect().right,
      figureTitle: figureEl.getAttribute('title'),
      tokenFigure: seen('[data-probe-figure]', host.querySelector('[data-probe-figurebox]') as HTMLElement | null)!,
      // Drawn whole inside the give box (shown), or wholly past its bottom,
      // which clips (hidden: the window moved to the box's second line).
      window: win && give
        ? { shown: win.top >= give.top - 0.5 && win.bottom <= give.bottom + 0.5 && win.right <= give.right + 0.5, hidden: win.top >= give.bottom - 0.5 && getComputedStyle(giveEl as HTMLElement).overflowY === 'clip', left: win.left }
        : null,
      resets: [...host.querySelectorAll('[data-probe-reset]')].map(widths),
      ages: [...host.querySelectorAll('[data-probe-age]')].map(widths),
      figures: { cost: seen('[data-probe-cost]')!, added: seen('[data-probe-added]')!, removed: seen('[data-probe-removed]'), duration: seen('[data-probe-duration]')! },
      edges,
      pillNote: (() => { const el = host.querySelector('[data-probe-pill-note]') as HTMLElement | null; return el ? { client: el.clientWidth, scroll: el.scrollWidth } : null })(),
      pillsWhole: [...host.querySelectorAll('[data-probe-pill]')].every((el) => (el as HTMLElement).clientWidth > 0 && (el as HTMLElement).scrollWidth <= (el as HTMLElement).clientWidth + 1),
    }
    // Last, as it may scroll: keyboard focus on the chip's button, as a Tab would give it.
    const button = chipEl ? chipEl.querySelector('button') : null
    if (button) button.focus()
    const zoneScrollOnFocus = zone.scrollLeft
    host.remove()
    return { ...reading, zoneScrollOnFocus }
  }, { c, shape, strip: STRIP_CLASS, stripWidth, account: ACCOUNT_WIDTH, controls, parts, copilotHtml, meter })
}

/**
 * The controls' width that leaves the old row exactly SHORTFALL px short in
 * this page's font: the strip less its 12 px padding each side, the account,
 * the three 12 px gaps (account, row, note, controls), the note at 0 px and
 * the row's own width with the old classes and room to spare.
 */
async function smokeControls(): Promise<number> {
  const roomy = await measure(BEFORE, 'smoke', 4000, 0)
  return STRIP_WIDTH - 24 - ACCOUNT_WIDTH - 3 * 12 - (roomy.content - SHORTFALL)
}

/**
 * Nothing in the text row is cut: the row draws all it holds
 * (its scroll width within 1 px of its client width), the track is drawn
 * whole in the box the row gives it (a floor the box cannot hold would push
 * it out there, over the percentage, not past the row's end), and the
 * context reading ends inside the row.
 *
 * The row's scroll width measures the cut only while the cost is not dropped.
 * Once it has, the cost sits on its give box's clipped second
 * line with its overflow-x still visible, so where the box is narrower than the
 * cost (a strip of about 964 px and less with no level, 954 px with one) its
 * width counts toward the scroll width though nothing drawn is cut: the
 * context reading is whole and blank room follows it (the probe, no level: 3 px
 * of "cut" at 963 px and 93 px at 873 px). There the last item drawn is the
 * context reading, and its right edge against the row's (the last check) is
 * the measure. The token figure, once dropped, sits on its own box's second
 * line the same way.
 */
function expectNothingCut(r: Reading, what: string): void {
  if (r.figures.cost !== 'dropped' && r.tokenFigure !== 'dropped') expect(r.rowScroll, `${what}: nothing in the row is cut`).toBeLessThanOrEqual(r.rowClient + 1)
  expect(r.trackRight, `${what}: the track is drawn whole in its box`).toBeLessThanOrEqual(r.trackBoxRight + 0.5)
  expect(r.ctxPctRight, `${what}: the context reading is whole`).toBeLessThanOrEqual(r.rowRight + 0.5)
}

/**
 * The row drawn as another (with room, and wherever the
 * figures' give box keeps its whole width, the row is drawn as with the
 * classes of 5dc34ccfe): the same items, each at the same left, right and
 * top, to 0.05 px.
 */
function expectSameRow(r: Reading, was: Reading, what: string): void {
  expect(Object.keys(r.edges).sort(), `${what}: the same items`).toEqual(Object.keys(was.edges).sort())
  for (const [name, edge] of Object.entries(was.edges)) {
    edge.forEach((v, i) => expect(r.edges[name][i], `${what}: ${name}'s ${['left', 'right', 'top'][i]}`).toBeCloseTo(v, 1))
  }
}

/** Every one of the row's last figures drawn whole (a row with + and -). */
const ALL_SHOWN = { cost: 'shown', added: 'shown', removed: 'shown', duration: 'shown' }

/**
 * The order the row's last figures give way in, by a width
 * sweep, for a working session (its row has + and -), at the release smoke's
 * controls. For each figure the narrowest strip that still shows it is found
 * to a quarter pixel (it shows on a 4000 px strip and not on a 600 px one).
 * At the last width with the duration the context track is at its floor and
 * the window in brackets, where the row has one, has dropped; a quarter pixel
 * narrower the duration has dropped, whole, and the lines changed and the
 * cost are shown. Then the lines changed drop, + and - together, the cost
 * shown; then the cost; then, last, the token figure. Nothing in the row is cut
 * at any of those widths. Returns the four widths, for the run's annotations.
 */
async function expectGiveWayOrder(shape: Shape, controls: number): Promise<{ duration: number; lines: number; cost: number; figure: number }> {
  const lastShowing = async (shows: (r: Reading) => boolean, what: string): Promise<[Reading, Reading, number]> => {
    let shown = 4000
    let gone = 600
    expect(shows(await measure(NOW, shape, shown, controls)), `${what}: shown on a ${shown} px strip`).toBe(true)
    expect(shows(await measure(NOW, shape, gone, controls)), `${what}: not shown on a ${gone} px strip`).toBe(false)
    while (shown - gone > 0.25) {
      const mid = (shown + gone) / 2
      if (shows(await measure(NOW, shape, mid, controls))) shown = mid
      else gone = mid
    }
    return [await measure(NOW, shape, shown, controls), await measure(NOW, shape, gone, controls), shown]
  }

  const [withDuration, withoutDuration, duration] = await lastShowing((r) => r.figures.duration === 'shown', 'the duration')
  expect(withDuration.trackWidth, 'the track was at its floor before the duration dropped').toBeLessThanOrEqual(TRACK_FLOOR + 0.5)
  if (withDuration.window) expect(withDuration.window.hidden, 'the window in brackets dropped before the duration').toBe(true)
  expect(withDuration.figures, 'the last width with the duration').toEqual(ALL_SHOWN)
  expectNothingCut(withDuration, 'the last width with the duration')
  expect(withoutDuration.figures, 'the duration dropped first, whole').toEqual({ ...ALL_SHOWN, duration: 'dropped' })
  expectNothingCut(withoutDuration, 'the first width without the duration')

  const [withLines, withoutLines, lines] = await lastShowing((r) => r.figures.added === 'shown', 'the lines changed')
  expect(withLines.figures, 'the last width with the lines changed: + and - both shown').toEqual({ ...ALL_SHOWN, duration: 'dropped' })
  expectNothingCut(withLines, 'the last width with the lines changed')
  expect(withoutLines.figures, 'then the lines changed dropped, + and - together, whole').toEqual({ cost: 'shown', added: 'dropped', removed: 'dropped', duration: 'dropped' })
  expectNothingCut(withoutLines, 'the first width without the lines changed')

  const [withCost, withoutCost, cost] = await lastShowing((r) => r.figures.cost === 'shown', 'the cost')
  expect(withCost.figures, 'the last width with the cost').toEqual({ cost: 'shown', added: 'dropped', removed: 'dropped', duration: 'dropped' })
  expectNothingCut(withCost, 'the last width with the cost')
  expect(withoutCost.figures, 'the cost dropped last, whole').toEqual({ cost: 'dropped', added: 'dropped', removed: 'dropped', duration: 'dropped' })
  expectNothingCut(withoutCost, 'the first width without the cost')

  // Well under the cost's last width: nothing further gives way, nothing drawn
  // is cut (the context reading is whole), and the room the figures held is
  // still blank at the row's end, a box their title can be hovered on.
  const beyond = await measure(NOW, shape, cost - 40, controls)
  expect(beyond.figures, 'forty px under the last width with the cost: all dropped').toEqual({ cost: 'dropped', added: 'dropped', removed: 'dropped', duration: 'dropped' })
  expectNothingCut(beyond, 'forty px under the last width with the cost')
  expect(beyond.rowRight - beyond.ctxPctRight, 'blank room remains after the context reading').toBeGreaterThan(0.5)

  const [withFigure, withoutFigure, figure] = await lastShowing((r) => r.tokenFigure === 'shown', 'the token figure')
  expect(withFigure.figures, 'the last width with the token figure: every last figure gone').toEqual({ cost: 'dropped', added: 'dropped', removed: 'dropped', duration: 'dropped' })
  expect(withFigure.trackWidth, 'and the track at its floor').toBeLessThanOrEqual(TRACK_FLOOR + 0.5)
  expectNothingCut(withFigure, 'the last width with the token figure')
  expect(withoutFigure.tokenFigure, 'then the token figure dropped, whole').toBe('dropped')
  expectNothingCut(withoutFigure, 'the first width without the token figure')

  expect(duration, 'the duration drops on a wider strip than the lines changed').toBeGreaterThan(lines)
  expect(lines, 'the lines changed drop on a wider strip than the cost').toBeGreaterThan(cost)
  expect(cost, 'the cost drops on a wider strip than the token figure').toBeGreaterThan(figure)
  return { duration, lines, cost, figure }
}

/**
 * #922: a frame of the 1280 px window. The strip is 1024 px (1280 less the 256 px sidebar) and holds the account pill,
 * a local session's controls (Model, Effort, Compact, Reconnect, Restart), the default status line (the token figure,
 * the context meter and the row's last figures), three limits (5h, Weekly and one model's, each with a reading and its
 * reset time) and the Copilot meter. A frame may turn parts off, give the session an auto-compact level (`token:
 * 'level'`), add a review count or the extra usage and credits, draw the meters waiting, aged or not at all, or add a
 * remote tab's note.
 */
interface Frame {
  width?: number
  account: string
  chip: ChipForm | 'off'
  meters?: 'live' | 'aged' | 'waiting' | 'none'
  /** Only this reading is old ("3h old" beside it); the others are read lately. */
  oneOld?: '5h' | 'Fable'
  extra?: boolean
  review?: number
  /** False: no context reading (with `meters: 'none'` and `figures: false`, the row is empty). */
  context?: boolean
  /** False: the context meter is turned off (a setting on the Status Line tab), so the row has no bar and no percentage. */
  bar?: boolean
  note?: boolean
  figures?: boolean
  /** The token figure: "250.3k / 1.0m" (default), "258k / 400k (1.0m)" at an auto-compact level, or turned off. */
  token?: 'plain' | 'level' | 'none'
  /** The figures of the strip as the app's own pictures of it at 1920 px show it, each a little shorter than the others' here: "339k / 1.0m", "API eq $8.1100", "+188 -41", "1h 22m", and the effort "High". */
  pictured?: boolean
  /** Settings' text sizes: the Status bars size, which is the strip's zoom, and the app's Size, which is the root font size in px (1 and 16 where not set). `width` stays what is seen. */
  zoom?: number
  root?: number
}
const WINDOW_1280 = 1024
const ACCOUNTS = { short: 'alex@example.dev', long: 'sam.rivera@example.com', longest: 'jordan.lindqvist@example.com' }
const CHIPS: ChipForm[] = ['credits', 'over', 'auth']
/** A limit's bar at its floor and at its full width, in px (STRIP_METER_BAR_WRAP_CLASS). */
const BAR_FLOOR = 24
const BAR_FULL = 64
/** A limit's bar at its longest beside the Copilot meter, in px: the length of that meter's own bar (STRIP_CHIP_BAR_WRAP_CLASS). */
const BAR_BESIDE_METER = 40

function frameHtml(c: Classes, o: Frame): string {
  const form = c.bar === 'now' ? 'now' : 'pre'
  const m = METER[form]
  const wrap = (cls: string | null, html: string) => (cls === null ? html : `<span class="${cls}">${html}</span>`)
  const bar = `<span class="${m.bar}" data-f="bar" style="${m.barStyle}"></span>`
  const pieces = (html: string) => (m.pieces === null ? html : `<span class="${m.pieces.box}" data-pieces><span class="${m.pieces.hold}"></span>${html}</span>`)
  // A limit that resets today (`day` null) or on another day.
  const reset = (day: string | null, time: string) => {
    const dayMark = day ? ` data-day="resets ${day}"` : ''
    return m.pieces === null
      ? `<span class="${m.reset}" data-f="reset"${dayMark}>resets ${day ? `${day} ` : ''}${time}</span>`
      : pieces(`<span class="${m.reset}" data-f="reset"${dayMark}>resets ${day ?? time}</span>` + (day ? `<span class="${m.pieces.time}" data-f="resettime"> ${time}</span>` : ''))
  }
  const meter = (label: string, pct: string, day: string | null, time: string) =>
    `<span class="${m.root}" data-f="meter"><span class="${m.label}">${label}:</span>${wrap(m.barWrap, bar)}<span class="${m.pct}" data-f="pct">${pct}</span>` +
    (o.meters === 'aged' || o.oneOld === label ? wrap(m.ageWrap, pieces(`<span class="${m.age}" style="color:var(--text-muted)" data-f="age">3h old</span>`)) : '') +
    `<span class="${m.resetWrap}">${reset(day, time)}</span></span>`
  // RateLimitBarPending's markup: it does not give way.
  const pending = (label: string) =>
    `<span class="flex items-center gap-1.5" data-f="meter"><span class="text-subtext0 opacity-60">${label}:</span><span class="statusline-pending-track inline-block bg-surface1 rounded-sm" style="width:64px;height:6px"></span></span>`
  const usage = o.extra
    ? '<span class="tabular-nums" style="color:var(--text-muted)" data-f="extra">extra: <span>$12.34</span>/$50</span><span class="tabular-nums" style="color:var(--text-muted)" data-f="credits">credits: 1,250</span>'
    : ''
  const meters = o.meters === 'none' ? '' : `<span class="${c.meters}"${c.metersShrink ? ` style="flex-shrink:${c.metersShrink}"` : ''}>${o.meters === 'waiting'
    ? pending('5h') + pending('Weekly')
    : meter('5h', '41%', null, '12:09 am') + meter('Weekly', '63%', 'Jan 2', '12:10 pm') + meter('Fable', '22%', 'Jan 2', '12:10 pm')}${usage}</span>`
  const track = `<span class="${c.track}" data-f="track" style="background:var(--surface-sunken)"></span>`
  const level = o.token === 'level'
  const [tokens, cost, added, removed, duration, effort] = o.pictured
    ? ['339k / 1.0m', 'API eq $8.1100', '+188', '-41', '1h 22m', 'High']
    : ['250.3k / 1.0m', 'API eq $12.5159', '+152', '-38', '2h 14m', 'Max']
  const figure = `<span class="${c.token}" data-f="token">${level ? '258k / 400k' : tokens}</span>`
  const token = o.token === 'none' ? '' : c.tokenWrap === null ? figure : `<span class="${c.tokenWrap}"><span class="${c.tokenGive}"><span class="${c.hold}"></span>${figure}</span></span>`
  const win = level ? `<span class="${c.win}" data-f="window"> (1.0m)</span>` : ''
  const context = token + (o.bar === false ? '' : `<span class="${c.ctx}">${wrap(c.giveWrap, `<span class="${c.give}">${win}${track}</span>`)}<span class="${c.pct}" data-f="ctx">61%</span></span>`)
  const figsBox = `<div class="${c.figs}"><span class="${c.hold}"></span><span class="${c.fig}" data-f="cost">${cost}</span><span class="${c.lines}" data-f="lines"><span class="tabular-nums shrink-0">${added}</span><span class="tabular-nums shrink-0">${removed}</span></span><span class="${c.fig}" data-f="duration">${duration}</span></div>`
  const figs = o.figures === false ? '' : c.figsWrap === null ? figsBox : `<div class="${c.figsWrap}">${figsBox}</div>`
  const readings = `<div class="${c.row}" data-f="row">${o.context === false ? '' : context + figs}</div>${meters}`
  const reviewText = o.review ? `<span class="${c.review}" style="color:var(--text-muted)" data-f="review">review ${o.review}</span>` : ''
  // The count in its own box, beside the readings in one item of the telemetry.
  const inHost = reviewText !== '' && c.reviewHost !== undefined
  const review = inHost ? `<span class="${c.reviewGive}"><span class="${c.hold}"></span>${reviewText}</span>` : reviewText
  const chip = o.chip === 'off' ? '' : chipHtml(o.chip, form)
  const readingsBox = c.readings === null ? readings : `<div class="${c.readings}">${readings}</div>`
  const tail = c.tail === null ? review + chip : `<span class="${c.tail}"${c.tailShrink ? ` style="flex-shrink:${c.tailShrink}"` : ''}>${review + chip}</span>`
  const inZone = inHost ? `<div class="${c.reviewHost}">${readingsBox}${review}</div>${chip}` : readingsBox + tail
  const pill = (word: string, extra = '') => `<button type="button" class="${STRIP_CONTROL_PILL_CLASS}${extra}" style="border:1px solid var(--border-subtle)">${word}</button>`
  const zoom = o.zoom ?? 1
  return `<div class="${STRIP_CLASS}" style="width:${(o.width ?? WINDOW_1280) / zoom}px;box-sizing:border-box;zoom:${zoom}">` +
    `<div class="shrink-0"><button type="button" class="${STRIP_CONTROL_PILL_CLASS}" style="border:1px solid var(--border-subtle)"><span class="${STRIP_ACCOUNT_LABEL_CLASS}"><span class="w-1.5 h-1.5 rounded-full shrink-0"></span><span class="${STRIP_ACCOUNT_NAME_CLASS}">${o.account}</span></span></button></div>` +
    `<div class="${c.telemetry}" data-f="zone"${c.zoneStyle ? ` style="${c.zoneStyle}"` : ''}>${inZone}</div>` +
    (o.note ? `<span class="${c.note}"${c.noteShrink ? ` style="flex-shrink:${c.noteShrink}"` : ''} data-f="note">Model limits: not available</span>` : '') +
    `<div class="${STRIP_CONTROLS_CLASS}" data-f="controls">${pill('Fable 5.2', ' shrink-0')}${pill(effort, ' shrink-0')}${pill('Compact')}<span class="w-px self-stretch my-1.5 mx-0.5"></span><span class="flex items-center gap-1 shrink-0">${pill('Reconnect')}${pill('Restart')}</span></div></div>`
}

/** How a part of a frame is drawn: all of it, none of it, or a piece of it. */
interface Part { width: number; shows: 'whole' | 'absent' | 'part' }
interface FrameReading {
  /** The context percentage (where the context meter is on), then the limits' percentages. */
  pcts: Part[]
  button: Part | null; figure: Part | null; chipbar: Part | null; mark: Part | null; sep: Part | null; review: Part | null
  /** The line in the meter's own column and its computed visibility (null with no meter), and whether the meter draws its name in pieces. */
  colSep: Part | null; colLine: string | null; namePieces: boolean
  /** The token figure and the row's last figures. */
  token: Part | null; cost: Part | null; lines: Part | null; duration: Part | null
  /** The width of the words of "GitHub Copilot" that are drawn (0 where the chip has none). */
  words: number
  /** The limits' bars, and the context bar (null where the strip draws none). */
  bars: number[]; track: number | null
  resets: Array<{ client: number; scroll: number }>
  /** Each age beside a figure, its drawn and whole widths (none for readings read lately). */
  ages: Array<{ client: number; scroll: number }>
  /** Each element of text in a reset time's place and in the meter's name's: not drawn, whole, or cut. */
  wordPieces: Array<{ text: string; state: 'whole' | 'absent' | 'cut' }>
  /** For each limit that resets on another day, whether its day can be read ("resets Jan 2"). */
  days: boolean[]
  /** The names of the parts drawn past the controls' left edge. */
  past: string[]
  /** Where asked (frame's `hover`): points across a meter, at its top, middle and bottom, that are none of its parts (its hover has no title there), and how many were tried. */
  holes: string[]
  probed: number
  /** Where each part is drawn (left, right, top), by name and place, to compare one strip with another; the review count by its text. */
  edges: Record<string, [number, number, number]>
  /** Whether a press at the chip's middle reaches the chip, before and after it takes the keyboard's focus. */
  reached: boolean
  focused: Part | null; focusReached: boolean
  /** How far the telemetry is scrolled, across and down, once the button has the focus. */
  scrolled: [number, number]
  /** The review count, and the background of the Copilot meter with its line, once the button has the focus. */
  focusedReview: Part | null; unitBackground: string
  /** The frame's Status bars size (its zoom), by which a length in px on the strip is seen. */
  zoom: number
  /** Both text sizes together, by which a length in rem on the strip is seen. */
  size: number
  /** For each age drawn whole, how far after its meter's percentage it starts, in px as seen. */
  ageGaps: number[]
}

/** `hover`: also try the points of each meter (it takes a while, so only where a case asks). */
async function frame(c: Classes, o: Frame, focus = false, hover = false): Promise<FrameReading> {
  const reading = await page.evaluate(({ html, width, focus, hover, root }) => {
    document.querySelectorAll('[data-probe="strip-1280"]').forEach((n) => n.remove())
    const host = document.createElement('div')
    host.setAttribute('data-probe', 'strip-1280')
    host.style.cssText = `position:fixed;left:0;bottom:0;width:${width}px;z-index:99999;`
    host.innerHTML = html
    // The app's Size is the root font size; it is put back once the frame is read.
    const wasRoot = document.documentElement.style.fontSize
    if (root !== null) document.documentElement.style.fontSize = `${root}px`
    document.body.appendChild(host)
    const zone = host.querySelector('[data-f="zone"]') as HTMLElement
    const controls = host.querySelector('[data-f="controls"]')!.getBoundingClientRect().left
    const row = host.querySelector('[data-f="row"]')!
    // The box a part can be seen in: the clip edges of every box around it, up
    // to the strip (an axis that does not clip has none; a box that draws none
    // clips nothing).
    const clip = (el: Element) => {
      const box = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity }
      for (let p = el.parentElement; p && p !== host; p = p.parentElement) {
        const st = getComputedStyle(p)
        if (st.display === 'contents') continue
        const r = p.getBoundingClientRect()
        if (st.overflowX !== 'visible') { box.left = Math.max(box.left, r.left); box.right = Math.min(box.right, r.right) }
        if (st.overflowY !== 'visible') { box.top = Math.max(box.top, r.top); box.bottom = Math.min(box.bottom, r.bottom) }
      }
      return box
    }
    // A meter in the strip draws no box (`contents`): where it stands is where its parts do.
    const rectOf = (el: Element): { left: number; right: number; top: number; bottom: number; width: number } => {
      if (getComputedStyle(el).display !== 'contents') return el.getBoundingClientRect()
      const kids = [...el.children].map(rectOf)
      const left = Math.min(...kids.map((k) => k.left))
      const right = Math.max(...kids.map((k) => k.right))
      return { left, right, width: right - left, top: Math.min(...kids.map((k) => k.top)), bottom: Math.max(...kids.map((k) => k.bottom)) }
    }
    const part = (el: Element | null) => {
      if (!el) return null
      const b = rectOf(el)
      const box = clip(el)
      const inside = b.left >= box.left - 0.5 && b.right <= box.right + 0.5 && b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5
      const outside = b.right <= box.left + 0.5 || b.left >= box.right - 0.5 || b.bottom <= box.top + 0.5 || b.top >= box.bottom - 0.5
      const shows: 'whole' | 'absent' | 'part' = b.width === 0 || box.right - box.left < 0.5 || outside ? 'absent' : inside ? 'whole' : 'part'
      return { width: b.width, shows }
    }
    const one = (name: string) => part(host.querySelector(`[data-f="${name}"]`))
    const all = (name: string) => [...host.querySelectorAll(`[data-f="${name}"]`)]
    // A word is cut where part of its box is clipped away, or its text is wider
    // than its box (an ellipsis).
    const state = (el: Element): 'whole' | 'absent' | 'cut' => {
      const h = el as HTMLElement
      if (part(el)!.shows === 'absent' || h.clientWidth === 0) return 'absent'
      return part(el)!.shows === 'whole' && h.scrollWidth <= h.clientWidth + 0.5 ? 'whole' : 'cut'
    }
    const textIn = (root: Element) => [root, ...root.querySelectorAll('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== ''))
    const wordPieces = [...all('reset'), ...all('resettime'), ...all('words')].flatMap(textIn).map((e) => ({ text: e.textContent!, state: state(e) }))
    const days = all('reset').filter((e) => e.hasAttribute('data-day')).map((e) => {
      const h = e as HTMLElement
      if (state(e) !== 'cut') return state(e) === 'whole'
      // Cut with an ellipsis: the day is read where it ends before the ellipsis.
      const dots = document.createElement('span')
      dots.textContent = String.fromCharCode(0x2026)
      dots.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'
      e.appendChild(dots)
      const ellipsis = dots.getBoundingClientRect().width
      dots.remove()
      const range = document.createRange()
      range.setStart(e.firstChild!, 0)
      range.setEnd(e.firstChild!, e.getAttribute('data-day')!.length)
      return range.getBoundingClientRect().right <= Math.min(h.getBoundingClientRect().right, clip(e).right) - ellipsis + 0.5
    })
    const reaches = () => {
      const button = host.querySelector('[data-f="button"]')
      if (!button) return false
      const b = button.getBoundingClientRect()
      return button.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
    }
    const edges: Record<string, [number, number, number]> = {}
    const past: string[] = []
    const seen: Record<string, number> = {}
    for (const el of host.querySelectorAll('[data-f]')) {
      const name = el.getAttribute('data-f')!
      // A reset time's second piece is placed with its first.
      if (name === 'zone' || name === 'row' || name === 'controls' || name === 'note' || name === 'resettime') continue
      const i = (seen[name] = (seen[name] ?? 0) + 1)
      // The review count is as high as the line it is on: its text is what the eye places.
      const text = document.createRange()
      text.selectNodeContents(el)
      const b = name === 'review' ? text.getBoundingClientRect() : rectOf(el)
      const rest = name === 'reset' && el.nextElementSibling?.getAttribute('data-f') === 'resettime' ? el.nextElementSibling.getBoundingClientRect() : null
      edges[`${name} ${i}`] = [b.left, rest ? rest.right : b.right, b.top]
      if (part(el)!.shows !== 'absent' && Math.min(b.right, clip(el).right) > controls + 0.5) past.push(`${name} ${i}`)
    }
    // The drawn and whole widths of a reset time or an age: of its one text, or
    // of its pieces.
    const widths = (el: Element) => {
      if (!el.parentElement!.hasAttribute('data-pieces')) return { client: (el as HTMLElement).clientWidth, scroll: (el as HTMLElement).scrollWidth }
      const second = el.nextElementSibling?.getAttribute('data-f') === 'resettime' ? [el.nextElementSibling] : []
      return [el, ...second].reduce((sum, piece) => {
        const width = piece.getBoundingClientRect().width
        return { client: sum.client + (state(piece) === 'whole' ? width : 0), scroll: sum.scroll + width }
      }, { client: 0, scroll: 0 })
    }
    let probed = 0
    const holes: string[] = []
    if (hover) all('meter').forEach((m, i) => {
      const b = rectOf(m)
      for (const y of [b.top + 0.5, (b.top + b.bottom) / 2, b.bottom - 0.5]) {
        // The window's width bounds what a pointer can reach: its last whole pixel.
        for (let x = b.left + 0.5; x < Math.min(b.right, window.innerWidth - 0.5); x += 2) {
          probed++
          if (!m.contains(document.elementFromPoint(x, y))) holes.push(`meter ${i + 1} at ${Math.round(x - b.left)},${Math.round(y - b.top)}`)
        }
      }
    })
    const reading = {
      probed,
      holes: holes.slice(0, 4),
      pcts: [...all('ctx'), ...all('pct')].map((el) => part(el)!),
      button: one('button'), figure: one('figure'), chipbar: one('chipbar'), mark: one('warn'), sep: one('sep'), review: one('review'),
      colSep: one('colsep'), namePieces: host.querySelector('[data-chip-name]') !== null,
      colLine: host.querySelector('[data-f="colsep"]') ? getComputedStyle(host.querySelector('[data-f="colsep"]')!).visibility : null,
      token: one('token'), cost: one('cost'), lines: one('lines'), duration: one('duration'),
      words: all('word').reduce((sum, el) => sum + (state(el) === 'whole' ? el.getBoundingClientRect().width : 0), 0),
      bars: all('bar').map((el) => el.getBoundingClientRect().width),
      track: host.querySelector('[data-f="track"]')?.getBoundingClientRect().width ?? null,
      resets: all('reset').map(widths),
      ages: all('age').map(widths),
      ageGaps: all('age').filter((e) => state(e) === 'whole').map((e) => e.getBoundingClientRect().left - e.closest('[data-f="meter"]')!.querySelector('[data-f="pct"]')!.getBoundingClientRect().right),
      wordPieces,
      days,
      past,
      edges,
      reached: reaches(),
    }
    let focused: ReturnType<typeof part> = null
    let focusReached = false
    let scrolled: [number, number] = [0, 0]
    let focusedReview: ReturnType<typeof part> = null
    let unitBackground = ''
    const button = host.querySelector('[data-f="button"]') as HTMLElement | null
    if (focus && button) {
      button.focus()
      focused = part(button)
      focusReached = reaches()
      scrolled = [Math.abs(zone.scrollLeft), Math.abs(zone.scrollTop)]
      focusedReview = one('review')
      unitBackground = getComputedStyle(button.parentElement!.parentElement!).backgroundColor
    }
    host.remove()
    document.documentElement.style.fontSize = wasRoot
    return { ...reading, focused, focusReached, scrolled, focusedReview, unitBackground }
  }, { html: frameHtml(c, o), width: o.width ?? WINDOW_1280, focus, hover, root: o.root ?? null })
  return { ...reading, zoom: o.zoom ?? 1, size: ((o.zoom ?? 1) * (o.root ?? 16)) / 16 }
}

const shows = (p: Part | null): string => (p ? p.shows : 'none')
const pctsWhole = (r: FrameReading): boolean => r.pcts.every((p) => p.shows === 'whole')

/** The limits' bars are of one length, to half a pixel: 64 px at the most, and 40 where the strip holds the Copilot meter. */
function expectBars(r: FrameReading, what: string): void {
  if (r.bars.length === 0) return
  expect(Math.max(...r.bars) - Math.min(...r.bars), `${what}: the limits' bars are of one length`).toBeLessThanOrEqual(0.5)
  expect(Math.max(...r.bars), `${what}: the longest of the limits' bars`).toBeLessThanOrEqual((r.button ? BAR_BESIDE_METER : BAR_FULL) * r.zoom + 0.5)
}

/** What is not alike on two strips: a part gone, new or more than half a pixel elsewhere, or a word drawn on one and not on the other. */
function differences(is: FrameReading, was: FrameReading): string[] {
  const out = [...new Set([...Object.keys(is.edges), ...Object.keys(was.edges)])].flatMap((name) => {
    const a = is.edges[name]
    const b = was.edges[name]
    if (!a || !b) return [`${name} ${a ? 'new' : 'gone'}`]
    return a.every((v, i) => Math.abs(v - b[i]) <= 0.5) ? [] : [`${name} moved`]
  })
  if (JSON.stringify(is.wordPieces) !== JSON.stringify(was.wordPieces)) out.push('other words are drawn')
  return out
}

/** Settings' text sizes: each of the two settings a step to each side of 100 percent, and one of each. */
const TEXT_SIZES = [
  { name: 'status bars 90%', zoom: 0.9, root: 16 },
  { name: 'status bars 110%', zoom: 1.1, root: 16 },
  { name: 'app size 90%', zoom: 1, root: 14.4 },
  { name: 'app size 110%', zoom: 1, root: 17.6 },
  { name: 'status bars 90%, app size 110%', zoom: 0.9, root: 17.6 },
]

/**
 * With room: every part stands where the released classes draw it, to half a
 * pixel, but that beside the Copilot meter each limit's bar is 40 px and no
 * longer 64, and what stands right of a bar is that much further left for each
 * such bar before it. The review count's own text and the meter's figure are
 * placed by what is around them.
 */
function expectAsReleased(is: FrameReading, was: FrameReading, what: string): void {
  const names = Object.keys(was.edges).filter((n) => !n.startsWith('figure '))
  expect(names.length).toBeGreaterThan(14)
  const barEnds = names.filter((n) => n.startsWith('bar ')).map((n) => was.edges[n][1])
  expect(barEnds).toHaveLength(3)
  const shorter = is.button ? (BAR_FULL - BAR_BESIDE_METER) * is.zoom : 0
  const moved = (x: number) => shorter * barEnds.filter((end) => end <= x + 0.5).length
  for (const name of names) {
    const [left, right, top] = was.edges[name]
    const due = [left - moved(left), right - moved(right), top]
    due.forEach((v, i) => expect(Math.abs(is.edges[name][i] - v), `${what}: ${name}'s ${['left', 'right', 'top'][i]}`).toBeLessThanOrEqual(0.5))
  }
}

/** An age starts 6 px after its meter's percentage, at the normal text size. */
function expectAgeGaps(r: FrameReading, what: string): void {
  r.ageGaps.forEach((gap) => expect(Math.abs(gap - 6 * r.size), `${what}: an age stands 6 px after the percentage`).toBeLessThanOrEqual(0.5))
}

/**
 * Every percentage whole, the meter drawn whole or not at all, nothing under the
 * controls. The line before the meter is drawn whole while a word of the name is
 * drawn, goes with them, and is absent when the meter is left out; the line in
 * the meter's own column is never seen beside a name in pieces. No word of a
 * reset time or of the name is cut.
 */
function expectFrame(r: FrameReading, what: string): void {
  expectBars(r, what)
  expectAgeGaps(r, what)
  expect(r.pcts.map((p) => p.shows), `${what}: the context and limit percentages whole`).toEqual(r.pcts.map(() => 'whole'))
  expect(r.past, `${what}: nothing under the controls`).toEqual([])
  expect(r.wordPieces.filter((w) => w.state === 'cut'), `${what}: no cut word`).toEqual([])
  if (!r.button) return
  if (r.namePieces) expect(r.colLine, `${what}: the column's line is hidden beside a name in pieces`).toBe('hidden')
  expect(['whole', 'absent'], `${what}: the meter whole or left out`).toContain(r.button.shows)
  if (r.button.shows === 'absent') expect(shows(r.sep), `${what}: no line without the meter`).toBe('absent')
  else expect(shows(r.sep), `${what}: the line beside the words, and only there`).toBe(r.words > 0.5 ? 'whole' : 'absent')
  if (r.button.shows === 'whole') {
    for (const [name, p] of [['figure', r.figure], ['bar', r.chipbar], ['mark', r.mark]] as const) {
      if (p) expect(p.shows, `${what}: the meter's ${name}`).toBe('whole')
    }
  }
}

/**
 * The meter costs no reading: it is drawn whole beside whole percentages, or it
 * is left out and every other part is where it is with the meter off (no gap
 * left behind). Where readings that cannot give (their ages, the extra usage and
 * credits figures) do not fit, they are cut as they are with the meter off.
 */
async function expectAsWithoutTheMeter(o: Frame, what: string): Promise<void> {
  const on = await frame(NOW, o)
  if (on.button!.shows !== 'absent') return expectFrame(on, what)
  const off = await frame(NOW, { ...o, chip: 'off' })
  expect(on.past, `${what}: nothing under the controls`).toEqual(off.past)
  expect(on.pcts.map((p) => p.shows), `${what}: the percentages as with the meter off`).toEqual(off.pcts.map((p) => p.shows))
  for (const name of Object.keys(off.edges)) {
    off.edges[name].forEach((v, i) => expect(Math.abs(on.edges[name][i] - v), `${what}: ${name} as with the meter off`).toBeLessThanOrEqual(0.5))
  }
}

/** The order things give way in, at one width: the words first, then the reset texts, then the bars, then the row. */
function expectOrder(r: FrameReading, what: string): void {
  if (r.bars.some((w) => w < (r.button ? BAR_BESIDE_METER : BAR_FULL) - 0.5)) {
    expect(Math.max(0, ...r.resets.map((t) => t.client)), `${what}: no bar gives while a reset text holds a width`).toBeLessThanOrEqual(0.5)
  }
  if (r.button?.shows === 'whole' && r.resets.some((t) => t.client < t.scroll - 1)) {
    expect(r.words, `${what}: no reset text gives while the words hold a width`).toBeLessThanOrEqual(0.5)
  }
  if (r.ages.some((t) => t.client < t.scroll - 1)) {
    expect(Math.max(0, ...r.bars), `${what}: no age gives until the bars are at their floor`).toBeLessThanOrEqual(BAR_FLOOR + 0.5)
    expect(Math.max(0, ...r.resets.map((t) => t.client)), `${what}: no age gives while a reset text holds a width`).toBeLessThanOrEqual(0.5)
  }
  // The text row gives: its context bar under its full width, or one of its figures not drawn whole.
  const rowGives = (r.track !== null && r.track < BAR_FULL - 0.5) || [r.token, r.cost, r.lines, r.duration].some((p) => p !== null && p.shows !== 'whole')
  if (rowGives && r.ages.length > 0) {
    expect(Math.max(...r.ages.map((t) => t.client)), `${what}: the text row gives only once the ages are gone`).toBeLessThanOrEqual(0.5)
  }
  if (rowGives) {
    expect(Math.max(0, ...r.bars), `${what}: the text row gives only once the bars are at their floor`).toBeLessThanOrEqual(BAR_FLOOR + 0.5)
  }
  if (r.token && r.token.shows !== 'whole') {
    expect([r.cost, r.lines, r.duration].map(shows), `${what}: the token figure gives only after the row's last figures`).not.toContain('whole')
    if (r.track !== null) expect(r.track, `${what}: the token figure gives only once the context bar is at its floor`).toBeLessThanOrEqual(TRACK_FLOOR + 0.5)
  }
}

/**
 * Only one reading old ("3h old" beside it), with the meter and without: the
 * limits' bars are of one length at every width, the age gives only once they
 * are at their floor, and no point of a meter is without its hover.
 */
async function expectOneOld(oneOld: '5h' | 'Fable'): Promise<void> {
  for (const chip of ['credits', 'off'] as const) {
    let gave = 0
    let probed = 0
    for (let width = 1664; width >= 700; width -= 8) {
      const r = await frame(NOW, { width, account: ACCOUNTS.short, chip, oneOld }, false, width % 128 === 0)
      const what = `only the ${oneOld} reading old, ${chip}, at ${width} px`
      expect(r.ages, `${what}: one age`).toHaveLength(1)
      expect(r.past, `${what}: nothing under the controls`).toEqual([])
      expectBars(r, what)
      expectOrder(r, what)
      if (r.button === null ? width >= WINDOW_1280 : r.button.shows === 'whole') {
        expectFrame(r, what)
        expect(r.holes, `${what}: no hole in a meter's hover`).toEqual([])
        probed += r.probed
      }
      if (r.ages[0].client < r.ages[0].scroll - 1) gave++
    }
    expect(gave, `only the ${oneOld} reading old, ${chip}: the age gave within the sweep`).toBeGreaterThan(0)
    expect(probed, `only the ${oneOld} reading old, ${chip}: points were tried`).toBeGreaterThan(500)
  }
}

test.describe('the status strip of a helper tab at 1280x768', () => {
  test('the Weekly meter is not cut and the note keeps a width, where the strip had the row 15 px short', async () => {
    test.setTimeout(60_000)
    const controls = await smokeControls()
    expect(controls, 'the controls must have a width for the case to be the release smoke\'s').toBeGreaterThan(0)

    // The fault, reproduced with the classes of 38e0edcb.
    const before = await measure(BEFORE, 'smoke', STRIP_WIDTH, controls)
    expect(before.noteWidth, 'the old note shrank to nothing').toBeLessThan(1)
    expect(before.rowScroll - before.rowClient, 'the old row was cut').toBeGreaterThanOrEqual(SHORTFALL - 1)
    expect(before.weeklyRight, 'the old Weekly meter passed the row\'s right edge').toBeGreaterThan(before.rowRight + 1)

    // The strip now, at the same width.
    const now = await measure(NOW, 'smoke', STRIP_WIDTH, controls)
    expect(now.weeklyRight, 'the Weekly meter ends within the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)
    expect(now.weeklyRight, 'the Weekly meter ends before the note').toBeLessThanOrEqual(now.noteLeft + 0.5)
    expect(now.zoneScroll, 'nothing in the telemetry is cut').toBeLessThanOrEqual(now.zoneClient + 1)
    expect(now.noteWidth, 'the note keeps a width to see and hover').toBeGreaterThan(0)
    // It is the context track that gave way, and only down to its 24 px floor.
    expect(now.trackWidth).toBeLessThan(64)
    expect(now.trackWidth).toBeGreaterThanOrEqual(TRACK_FLOOR - 0.5)
    // Nothing in the row is cut. Round 1's 48 px floor held
    // back what the track gave below 48 px, and the row's right end was cut
    // by that much (the probe: 4 px, the end of "1m 17s"); noted, not
    // asserted, as it is that small.
    expectNothingCut(now, 'the release smoke row')
    // The fresh tab's last figures are all shown, and its row
    // is drawn as with the classes of 5dc34ccfe: the context track gave way
    // as before, and the figures' give box kept its whole width.
    expect(now.figures).toEqual({ ...ALL_SHOWN, removed: null })
    expectSameRow(now, await measure(BEFORE_526, 'smoke', STRIP_WIDTH, controls), 'the release smoke row')
    const round1 = await measure(ROUND_1_525, 'smoke', STRIP_WIDTH, controls)
    test.info().annotations.push({ type: 'level: row cut', description: `release smoke row: ${now.rowScroll - now.rowClient} px, the track ${now.trackWidth.toFixed(1)} px (round 1's classes: ${round1.rowScroll - round1.rowClient} px)` })
  })

  test('with room to spare nothing gives way: the context track at 64 px, the note whole', async () => {
    const now = await measure(NOW, 'smoke', 1600, 200)
    expect(now.trackWidth).toBe(64)
    expect(now.rowScroll).toBeLessThanOrEqual(now.rowClient + 1)
    expect(now.weeklyRight).toBeLessThanOrEqual(now.zoneRight + 0.5)
    const whole = await measure(NOW, 'smoke', 4000, 0)
    expect(now.noteWidth).toBeGreaterThan(100)
    expect(now.noteWidth).toBeCloseTo(whole.noteWidth, 0)
    // With room the row is drawn as with the classes of 5dc34ccfe.
    expect(now.figures).toEqual({ ...ALL_SHOWN, removed: null })
    expectSameRow(now, await measure(BEFORE_526, 'smoke', 1600, 200), 'with room')

    // Frame F (#922): with room, every part is where it was on e340fc479, to
    // half a pixel, with the meter in each of its readings, the review count,
    // the row's last figures and every limit's reset time whole, but for one
    // thing: beside the Copilot meter each limit's bar is 40 px and no longer
    // 64, and what stands right of a bar is that much further left for each
    // such bar before it.
    for (const chip of CHIPS) {
      const o: Frame = { width: 2400, account: ACCOUNTS.short, chip, review: 3, figures: true }
      const was = await frame(PRE_922, o)
      const is = await frame(NOW, o, true)
      expectFrame(is, `frame F, ${chip}`)
      expect(is.words, `frame F, ${chip}: the words are shown`).toBeGreaterThan(80)
      for (const t of is.resets) expect(t.client, `frame F, ${chip}: a reset time whole`).toBeGreaterThanOrEqual(t.scroll - 1)
      expect(is.wordPieces.map((w) => w.state), `frame F, ${chip}: every piece drawn`).toEqual(is.wordPieces.map(() => 'whole'))
      expect(is.bars).toEqual([BAR_BESIDE_METER, BAR_BESIDE_METER, BAR_BESIDE_METER])
      expectAsReleased(is, was, `frame F, ${chip}`)
      // And the keyboard's focus on the meter moves nothing there.
      expect(is.focused?.shows).toBe('whole')
    }
    // Frame F, with the review count alone in the telemetry (no context, no
    // limits, the meter off): it keeps its place.
    const alone: Frame = { width: 2400, account: ACCOUNTS.short, chip: 'off', meters: 'none', figures: false, context: false, review: 3 }
    const wasAlone = await frame(PRE_922, alone)
    const isAlone = await frame(NOW, alone)
    expect(isAlone.review?.shows).toBe('whole')
    wasAlone.edges['review 1'].forEach((v, i) => expect(Math.abs(isAlone.edges['review 1'][i] - v), `the review count alone: its ${['left', 'right', 'top'][i]}`).toBeLessThanOrEqual(0.5))

    // The same at the text sizes a person can set: the Status bars size (the
    // strip's zoom), the app's Size (the root font size) and one of each, with
    // the Copilot figure and without, with no reading old and with one old.
    for (const size of TEXT_SIZES) {
      for (const chip of ['credits', 'off'] as const) {
        for (const oneOld of [undefined, 'Fable'] as const) {
          const o: Frame = { width: 2400, account: ACCOUNTS.short, chip, oneOld, figures: true, ...size }
          const what = `${size.name}, ${chip}, ${oneOld ? 'one reading old' : 'no reading old'}`
          const was = await frame(PRE_922, o)
          const is = await frame(NOW, o)
          expectFrame(is, what)
          expect(is.ageGaps.length, `${what}: the old reading's age is drawn`).toBe(oneOld ? 1 : 0)
          for (const t of [...is.resets, ...is.ages]) expect(t.client, `${what}: every reset time and age whole`).toBeGreaterThanOrEqual(t.scroll - 1)
          expect(is.wordPieces.map((w) => w.state), `${what}: every piece drawn`).toEqual(is.wordPieces.map(() => 'whole'))
          const bar = (chip === 'off' ? BAR_FULL : BAR_BESIDE_METER) * size.zoom
          is.bars.forEach((w) => expect(Math.abs(w - bar), `${what}: each bar ${bar} px`).toBeLessThanOrEqual(0.5))
          expectAsReleased(is, was, what)
          // And on the strip of a 1280 px window: bars of one length, no word cut.
          const narrow = await frame(NOW, { ...o, width: WINDOW_1280 })
          expectBars(narrow, `${what}, 1280 px`)
          expect(narrow.wordPieces.filter((w) => w.state === 'cut'), `${what}, 1280 px: no cut word`).toEqual([])
        }
      }
    }
  })

  test('a working session whose meters have readings: the Weekly "%" ends before the note, the reset texts give way first', async () => {
    test.setTimeout(60_000)
    const controls = await smokeControls()
    expect(controls).toBeGreaterThan(0)

    // The fault, with the classes of 9c11d407: the row's cut takes the Weekly "%".
    const round9 = await measure(ROUND_9, 'working', STRIP_WIDTH, controls)
    expect(round9.weeklyPctRight, 'fix round 9\'s row cut the Weekly "%"').toBeGreaterThan(round9.rowRight + 1)

    // Now, at the same width.
    const now = await measure(NOW, 'working', STRIP_WIDTH, controls)
    expect(now.weeklyPctRight, 'the Weekly "%" ends before the note').toBeLessThanOrEqual(now.noteLeft + 0.5)
    expect(now.weeklyPctRight, 'the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)
    expect(now.noteWidth, 'the note keeps a width to see and hover').toBeGreaterThan(0)
    // The reset texts gave way (each is drawn narrower than its text), and
    // the text row still holds something: its cut came after them.
    expect(now.resets).toHaveLength(2)
    for (const r of now.resets) expect(r.scroll, 'a reset text gave way').toBeGreaterThan(r.client + 1)
    expect(now.rowWidth, 'the text row still holds its first items').toBeGreaterThan(0)

    // With room, the reset texts are whole and nothing gives way.
    const roomy = await measure(NOW, 'working', 1600, 200)
    for (const r of roomy.resets) expect(r.scroll).toBeLessThanOrEqual(r.client + 1)
    expect(roomy.trackWidth).toBe(64)
    expect(roomy.rowScroll).toBeLessThanOrEqual(roomy.rowClient + 1)
    expect(roomy.weeklyRight).toBeLessThanOrEqual(roomy.noteLeft + 0.5)

    // The same row with an age beside each figure ("3h old", PARI42 PR 2).
    // Renewed for #922: an age kept its width; now it gives way too, after the
    // reset times and the bars, so on this strip it has given like them, and
    // the Weekly "%" still ends before the note. (Inside this test, not one of
    // its own: the Snap job's time is the sum of the specs' slots,
    // snap-e2e-job.test.ts.)
    const aged = await measure(NOW, 'working-aged', STRIP_WIDTH, controls)
    expect(aged.ages, 'one age beside each figure').toHaveLength(2)
    for (const a of aged.ages) expect(a.client, 'an age gave way').toBeLessThan(a.scroll - 1)
    expect(aged.weeklyPctRight, 'with ages, the Weekly "%" ends before the note').toBeLessThanOrEqual(aged.noteLeft + 0.5)
    expect(aged.weeklyPctRight, 'with ages, the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(aged.zoneRight + 0.5)
    expect(aged.noteWidth, 'with ages, the note keeps a width to see and hover').toBeGreaterThan(0)
    for (const r of aged.resets) expect(r.scroll, 'with ages, a reset text gave way').toBeGreaterThan(r.client + 1)
    const agedRoomy = await measure(NOW, 'working-aged', 1600, 200)
    for (const a of agedRoomy.ages) expect(a.scroll).toBeLessThanOrEqual(a.client + 1)
    for (const r of agedRoomy.resets) expect(r.scroll).toBeLessThanOrEqual(r.client + 1)
    expect(agedRoomy.weeklyRight).toBeLessThanOrEqual(agedRoomy.noteLeft + 0.5)

    // While the helper tab's note has width left to give, no reading gives: at
    // every px of the strips on which the note is cut, down to 40 px of it,
    // each reset time and age is whole, with a pill's note in the controls or
    // without. (A share of a fraction of a px is enough to leave a reset time
    // out, whole.)
    for (const [shape, ctl] of [['working-aged', 200], ['working', pillControls(true)]] as const) {
      const full = (await measure(NOW, shape, 2400, ctl)).noteWidth
      let cut = 700
      let whole = 2400
      while (whole - cut > 1) {
        const mid = Math.round((cut + whole) / 2)
        if ((await measure(NOW, shape, mid, ctl)).noteWidth < full - 0.5) cut = mid
        else whole = mid
      }
      const gave: number[] = []
      let tried = 0
      for (let width = cut; ; width--) {
        const r = await measure(NOW, shape, width, ctl)
        if (r.noteWidth <= 40) break
        tried++
        if ([...r.resets, ...r.ages].some((t) => t.client < t.scroll - 0.5)) gave.push(width)
      }
      expect(tried, `${shape}: strips on which the note is cut`).toBeGreaterThan(20)
      expect(gave.slice(0, 5), `${shape}: no reading gives while the note has width to give`).toEqual([])
    }
  })

  // Renewed for #922: this case held "the meter gives way first, to nothing";
  // now the meter keeps its number, and is left out only where nothing else
  // can give.
  test('a local tab with the Copilot meter at 1280: the meter keeps its number, the words, the reset texts and the bars give way before the text row, and where that is not enough the meter is left out whole (#922)', async () => {
    test.setTimeout(60_000)
    const controls = await smokeControls()
    expect(controls).toBeGreaterThan(0)
    // With room: the row and the chip whole, the chip within the telemetry.
    const roomy = await measure(NOW, 'working', 4000, 0, LOCAL_TAB_WITH_COPILOT)
    expect(roomy.chipWidth).toBeGreaterThan(100)
    expect(roomy.chipRight).toBeLessThanOrEqual(roomy.zoneRight + 0.5)
    // The nearest clip past the chip leaves room for its button's 2 px focus
    // ring, across and up and down.
    expect(roomy.clipRight, 'the chip\'s focus ring is not cut when there is room').toBeGreaterThanOrEqual(roomy.chipRight + 2)
    expect(roomy.clipTop, 'the ring\'s top is not cut').toBeLessThanOrEqual(roomy.chipTop - 2)
    expect(roomy.clipBottom, 'the ring\'s bottom is not cut').toBeGreaterThanOrEqual(roomy.chipBottom + 2)

    // The fault, with the classes of 4798802: the chip keeps its whole width
    // while the text row has lost more than the chip's width.
    const round10 = await measure(ROUND_10, 'working', STRIP_WIDTH, controls, LOCAL_TAB_WITH_COPILOT)
    expect(round10.chipWidth, 'fix round 10\'s chip keeps its whole width').toBeCloseTo(roomy.chipWidth, 0)
    expect(round10.chipRight, 'fix round 10\'s chip is not cut by the telemetry').toBeLessThanOrEqual(round10.zoneRight + 0.5)
    expect(round10.rowWidth, 'fix round 10\'s text row gave way first, by more than the chip\'s width').toBeLessThan(roomy.rowWidth - roomy.chipWidth)

    // Now, at the same width: the words and the reset texts gave way, the chip
    // is drawn whole within the telemetry, and no percentage is cut.
    const now = await measure(NOW, 'working', STRIP_WIDTH, controls, LOCAL_TAB_WITH_COPILOT)
    expect(now.chipRight, 'the chip is drawn within the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)
    expect(now.chipWidth, 'the chip gave way by its words').toBeLessThan(roomy.chipWidth - 60)
    expect(now.weeklyPctRight, 'the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(now.chipLeft + 0.5)
    expect(now.ctxPctRight, 'the context reading is whole').toBeLessThanOrEqual(now.rowRight + 0.5)
    // Keyboard focus on the chip does not scroll the row out of view.
    expect(now.zoneScrollOnFocus, 'the telemetry did not scroll to the focused chip').toBe(0)

    // Frames A to G, each with the default status line: the token figure (and
    // at an auto-compact level), the context meter and the row's last figures.
    const was = await frame(PRE_922, { account: ACCOUNTS.short, chip: 'credits' })
    expect(was.button?.shows, 'e340fc479: the meter was not drawn whole').not.toBe('whole')
    expect(pctsWhole(was), 'e340fc479: a percentage was cut').toBe(false)
    for (const token of ['plain', 'level'] as const) {
      // Frame A: a short account. The percentages and the meter, in each of its
      // readings, whole.
      for (const chip of CHIPS) {
        const a = await frame(NOW, { account: ACCOUNTS.short, chip, token })
        expectFrame(a, `frame A, ${token}, ${chip}`)
        expect(a.button?.shows, `frame A, ${token}, ${chip}: the meter is drawn`).toBe('whole')
        // The strip is tight here: the words are gone and the line with them.
        expect(a.words, `frame A, ${token}, ${chip}: no words`).toBeLessThanOrEqual(0.5)
        expect(shows(a.sep), `frame A, ${token}, ${chip}: no line without the words`).toBe('absent')
      }
      const over = await frame(NOW, { account: ACCOUNTS.short, chip: 'over', token })
      expect(over.chipbar!.width, 'frame D: the meter\'s bar keeps a width').toBeGreaterThanOrEqual(BAR_FLOOR - 0.5)
      expect(over.mark!.width, 'frame D: the warning mark').toBeGreaterThan(0)

      // Frames B and C: longer accounts. Where there is no room the meter is
      // left out whole, and no percentage is cut.
      for (const account of [ACCOUNTS.long, ACCOUNTS.longest]) {
        for (const chip of CHIPS) {
          expectFrame(await frame(NOW, { account, chip, token }), `frame B and C, ${token}, ${account}, ${chip}`)
          await expectAsWithoutTheMeter({ account, chip, token }, `frame B and C, ${token}, ${account}, ${chip}`)
        }
        expect(pctsWhole(await frame(PRE_922, { account, chip: 'credits', token })), `e340fc479, ${account}: a percentage was cut`).toBe(false)
      }
      // Frame E: the same accounts with the meter off.
      for (const account of Object.values(ACCOUNTS)) expectFrame(await frame(NOW, { account, chip: 'off', token }), `frame E, ${token}, ${account}`)

      // Frame G: the review count beside the meter. Both whole where there is
      // room; where there is none the meter goes first.
      const g = await frame(NOW, { account: ACCOUNTS.short, chip: 'credits', review: 3, token })
      expectFrame(g, `frame G, ${token}`)
      expect(g.review?.shows, `frame G, ${token}: the review count`).toBe('whole')
      const wider = await frame(NOW, { width: 1200, account: ACCOUNTS.short, chip: 'credits', review: 3, token })
      expectFrame(wider, `frame G, ${token}, wider`)
      expect([wider.review?.shows, wider.button?.shows], `frame G, ${token}, wider: both drawn`).toEqual(['whole', 'whole'])
    }
    // The meter's focus draws the meter and the line before it on their own
    // background, and a review count that was left out stays left out. As the
    // strip tightens, the count is whole or left out, after the meter and only
    // once the limits have given their reset times and their bars.
    const narrow = await frame(NOW, { width: 700, account: ACCOUNTS.long, chip: 'credits', review: 3 }, true)
    expect([narrow.review?.shows, narrow.button?.shows], 'narrow: the count and the meter are left out').toEqual(['absent', 'absent'])
    expect(narrow.focused?.shows, 'narrow, focused: the meter is drawn').toBe('whole')
    expect(narrow.focusedReview?.shows, 'narrow, focused: the review count stays left out').toBe('absent')
    expect(narrow.unitBackground, 'narrow, focused: the line has the background too').not.toBe('rgba(0, 0, 0, 0)')
    for (let width = 1600; width >= 700; width -= 8) {
      const r = await frame(NOW, { width, account: ACCOUNTS.short, chip: 'over', review: 3 })
      const what = `with a review count at ${width} px`
      // The count costs no percentage: each is whole wherever it is whole without it.
      const uncounted = await frame(NOW, { width, account: ACCOUNTS.short, chip: 'over' })
      expectBars(r, what)
      expectBars(uncounted, `${what}, without the count`)
      uncounted.pcts.forEach((p, i) => { if (p.shows === 'whole') expect(r.pcts[i].shows, `${what}: percentage ${i + 1} as without the count`).toBe('whole') })
      expect(['whole', 'absent'], `${what}: the count whole or left out`).toContain(r.review!.shows)
      expect(r.past, `${what}: nothing under the controls`).toEqual([])
      if (r.button!.shows === 'whole') expect(r.review!.shows, `${what}: the meter goes first`).toBe('whole')
      if (r.review!.shows === 'absent') {
        expect(Math.max(...r.bars), `${what}: the bars are at their floor`).toBeLessThanOrEqual(BAR_FLOOR + 0.5)
        expect(Math.max(...r.resets.map((t) => t.client)), `${what}: no reset text holds a width`).toBeLessThanOrEqual(0.5)
      }
    }

    // All three readings aged ("3h old" beside each): no percentage is cut, and
    // a short account keeps the meter.
    for (const chip of CHIPS) {
      const a = await frame(NOW, { account: ACCOUNTS.short, chip, meters: 'aged' })
      expectFrame(a, `aged, ${chip}`)
      expect(a.button?.shows, `aged, ${chip}: the meter is drawn`).toBe('whole')
    }
    for (const account of Object.values(ACCOUNTS)) {
      expectFrame(await frame(NOW, { account, chip: 'off', meters: 'aged' }), `aged, meter off, ${account}`)
      await expectAsWithoutTheMeter({ account, chip: 'credits', meters: 'aged' }, `aged, ${account}`)
    }

    // One frame with the token figure turned off.
    const bare = await frame(NOW, { account: ACCOUNTS.short, chip: 'over', token: 'none' })
    expectFrame(bare, 'no token figure')
    expect(bare.button?.shows, 'no token figure: the meter is drawn').toBe('whole')

    // Readings that are not three fresh limits, the row's last figures off,
    // and a remote tab's note.
    const others: Array<Partial<Frame>> = [{ meters: 'waiting' }, { meters: 'aged' }, { meters: 'none' }, { extra: true }, { note: true }, { figures: false }]
    for (const other of others) {
      for (const width of [WINDOW_1280, 1600]) {
        await expectAsWithoutTheMeter({ width, account: ACCOUNTS.short, chip: 'over', ...other }, `${JSON.stringify(other)} at ${width}`)
      }
    }

    // As the strip tightens: nothing is ever half drawn or under the controls,
    // the meter is never drawn beside a cut percentage, and the order holds.
    for (const [chip, meters] of [...CHIPS.map((c) => [c, 'live'] as const), ['over', 'aged'] as const]) {
      for (let width = 1600; width >= 700; width -= 8) {
        const r = await frame(NOW, { width, account: ACCOUNTS.short, chip, meters, figures: true })
        const what = `${chip}, ${meters} at ${width} px`
        expect(r.past, `${what}: nothing under the controls`).toEqual([])
        expect(['whole', 'absent'], `${what}: the meter whole or left out`).toContain(r.button!.shows)
        if (r.button!.shows === 'whole') expectFrame(r, what)
        expectBars(r, what)
        expectOrder(r, what)
      }
    }
    // Only the model's reading old (the 5-hour one's is in the fifth case).
    await expectOneOld('Fable')

    // The keyboard: a meter left out is drawn while it has the focus.
    const left = await frame(NOW, { account: ACCOUNTS.long, chip: 'credits' }, true)
    expect([left.button!.shows, left.reached], 'left out: not drawn, not pressable').toEqual(['absent', false])
    expect([left.focused!.shows, left.focusReached], 'focused: drawn whole and pressable').toEqual(['whole', true])
    expect(left.scrolled, 'the telemetry did not scroll to the meter it had left out').toEqual([0, 0])
  })

  // The fourth case's second half, on its own so each has its own slot: the
  // 5-hour reading old, the order with the context meter turned off, the
  // narrowest strip with the meter, no cut word on the wider strips, and what
  // the shorter bars beside the meter leave where it was.
  test('the Copilot meter from 700 to 2400 px: the order holds with the context meter off, no word is cut, and beside the meter only the bars are shorter (#922)', async () => {
    test.setTimeout(60_000)
    // Only the 5-hour reading old.
    await expectOneOld('5h')

    // The context meter turned off: the token figure and the last figures are
    // the row, and the order is the same, with the meter and without.
    for (const chip of ['over', 'off'] as const) {
      for (let width = 1600; width >= 700; width -= 8) {
        const r = await frame(NOW, { width, account: ACCOUNTS.short, chip, bar: false })
        const what = `${chip}, no context bar, at ${width} px`
        expect(r.track, `${what}: no context bar`).toBeNull()
        expectBars(r, what)
        // Percentages: wherever the meter is drawn, and without it down to the 1280 px window's strip.
        if (r.button === null ? width >= WINDOW_1280 : r.button.shows === 'whole') expectFrame(r, what)
        expectOrder(r, what)
      }
    }
    // The narrowest strip that still draws the meter, to a quarter pixel: by
    // then everything else has given. A quarter pixel narrower it is gone and
    // the percentages are still whole.
    let shown = 1600
    let gone = 700
    const at = (width: number): Frame => ({ width, account: ACCOUNTS.short, chip: 'over', figures: true })
    while (shown - gone > 0.25) {
      const mid = (shown + gone) / 2
      if ((await frame(NOW, at(mid))).button!.shows === 'whole') shown = mid
      else gone = mid
    }
    const last = await frame(NOW, at(shown))
    expect(last.words, 'the last width with the meter: no words').toBeLessThanOrEqual(0.5)
    expect(shows(last.sep), 'no line before the meter').toBe('absent')
    expect(Math.max(...last.resets.map((t) => t.client)), 'no reset text').toBeLessThanOrEqual(0.5)
    expect(Math.max(...last.bars), 'the bars at their floor').toBeLessThanOrEqual(BAR_FLOOR + 0.5)
    expect(last.track, 'the context bar at its floor').toBeLessThanOrEqual(TRACK_FLOOR + 0.5)
    expect(shows(last.token), 'the token figure has given').toBe('absent')
    expect([last.cost, last.lines, last.duration].map(shows), 'and the cost, the lines changed and the duration').toEqual(['absent', 'absent', 'absent'])
    const first = await frame(NOW, at(gone))
    expectFrame(first, 'the first width without the meter')
    expect(first.button!.shows).toBe('absent')

    // The strips of 1920, 1680 and 1536 px windows with the default figures, a
    // limit that resets today and two on another day: no word of a reset time
    // or of the meter's name is cut.
    const cutWords = (r: FrameReading) => r.wordPieces.filter((w) => w.state === 'cut')
    for (const width of [1664, 1424, 1280]) {
      for (const account of Object.values(ACCOUNTS)) {
        for (const chip of ['credits', 'off'] as const) {
          const r = await frame(NOW, { width, account, chip })
          const what = `window ${width + 256} px, ${account}, ${chip}`
          expect(cutWords(r), `${what}: no cut word`).toEqual([])
          expectFrame(r, what)
        }
      }
    }
    // Nor at any width where the words have room to be drawn at all, and there
    // one line stands before the meter, never two.
    for (let width = 2400; width >= 1600; width -= 8) {
      expectFrame(await frame(NOW, { width, account: ACCOUNTS.short, chip: 'credits' }), `${width} px`)
    }
    // The meter while it loads, or once its read has failed, has no name in
    // pieces: the line before it is the column's, drawn where there is room.
    const loading = await frame(NOW, { width: 2400, account: ACCOUNTS.short, chip: 'loading' })
    expect([loading.button?.shows, loading.namePieces], 'loading: the meter, its name as one text').toEqual(['whole', false])
    expect([loading.colLine, shows(loading.colSep)], 'loading: the line before it').toEqual(['visible', 'whole'])
    // At 1920 px with the meter off, a limit's day is drawn wherever it could
    // be read with the classes of e340fc479.
    for (const account of Object.values(ACCOUNTS)) {
      const was = await frame(PRE_922, { width: 1664, account, chip: 'off' })
      const is = await frame(NOW, { width: 1664, account, chip: 'off' })
      expect(was.days.length, 'two limits reset on another day').toBe(2)
      was.days.forEach((read, i) => { if (read) expect(is.days[i], `window 1920 px, ${account}: the day of limit ${i + 2} is drawn`).toBe(true) })
    }

    // A 1920 px window (a 1664 px strip) with the default status line and the
    // Copilot figure, the figures as the app's pictures of that strip show
    // them: each limit that resets on another day shows its day, for accounts
    // of 16 and 22 characters. (With longer figures or a longer address the
    // day can still miss its room.)
    for (const account of [ACCOUNTS.short, ACCOUNTS.long]) {
      const r = await frame(NOW, { width: 1664, account, chip: 'credits', pictured: true })
      const what = `window 1920 px, ${account}, the Copilot figure on`
      expectFrame(r, what)
      expect(r.days, `${what}: the day of both other-day limits`).toEqual([true, true])
    }
    // A 1680 px window (a 1424 px strip): beside the meter nothing drawn with
    // 64 px bars is lost, and no bar is over 40 px.
    for (const account of Object.values(ACCOUNTS)) {
      const o: Frame = { width: 1424, account, chip: 'credits' }
      const was = await frame(BARS_64, o)
      const is = await frame(NOW, o)
      const what = `window 1680 px, ${account}`
      expect(was.wordPieces.filter((w, i) => w.state === 'whole' && is.wordPieces[i].state !== 'whole').map((w) => w.text), `${what}: no word is lost`).toEqual([])
      for (const name of ['button', 'figure', 'token', 'cost', 'lines', 'duration'] as const) {
        if (was[name]?.shows === 'whole') expect(shows(is[name]), `${what}: ${name} stays`).toBe('whole')
      }
      expect(is.bars.length).toBe(3)
      is.bars.forEach((w, i) => expect(Math.abs(w - Math.min(was.bars[i], BAR_BESIDE_METER)), `${what}: bar ${i + 1}, 40 px where it had more`).toBeLessThanOrEqual(0.5))
      if (account === ACCOUNTS.short) expect(Math.min(...was.bars), `${what}: the bars had more`).toBeGreaterThan(BAR_BESIDE_METER + 1)
    }
    // What the shorter bars do not change: with the default figures, a 1536 px
    // window and below (strips of 1280 px and less), where the bars are under
    // 40 px; and without the Copilot figure, any width.
    for (const chip of ['credits', 'over', 'off'] as const) {
      for (const account of [ACCOUNTS.short, ACCOUNTS.long]) {
        const changed: string[] = []
        // Without the meter the sweep starts at 2400 px and takes every second width.
        for (let width = chip === 'off' ? 2400 : 1280; width >= 700; width -= chip === 'off' ? 16 : 8) {
          const o: Frame = { width, account, chip }
          const is = await frame(NOW, o)
          expectBars(is, `${chip}, ${account} at ${width} px`)
          changed.push(...differences(is, await frame(BARS_64, o)).map((d) => `${width} px: ${d}`))
        }
        expect(changed.slice(0, 8), `${chip}, ${account}: every part where it was`).toEqual([])
      }
    }

    test.info().annotations.push({ type: '#922: strip', description: `frame A: the context bar ${(await frame(NOW, { account: ACCOUNTS.short, chip: 'over' })).track.toFixed(1)} px with the capped meter. The narrowest strip with the meter (over its cap, every figure on): ${shown.toFixed(2)} px` })
  })

  test('a Fable 5.2 tab with an auto-compact level, "258k / 400k (1.0m)": the track gives way first, to its floor, then the window in brackets drops, and nothing in the row is cut', async () => {
    test.setTimeout(60_000)
    const controls = await smokeControls()
    expect(controls).toBeGreaterThan(0)

    // With room the strip reads the whole figure as the approved design draws
    // it: the window starts where the figure ends, the track is 64 px, and
    // the row is as wide as with the figure drawn as one item (round 1).
    const roomy = await measure(NOW, 'level', 4000, 0)
    expect(roomy.window?.shown, 'with room the window in brackets is shown').toBe(true)
    expect(Math.abs(roomy.window!.left - roomy.figureRight), 'the window starts where the figure ends').toBeLessThanOrEqual(0.5)
    expect(roomy.trackWidth).toBe(64)
    expectNothingCut(roomy, 'with room')
    const roomyWhole = await measure(ROUND_1_525, 'level', 4000, 0)
    expect(roomy.content, 'the row reads as with the figure drawn whole').toBeCloseTo(roomyWhole.content, 0)
    // And as with the classes of 5dc34ccfe.
    expectSameRow(roomy, await measure(BEFORE_526, 'level', 4000, 0), 'with room')

    // The fault, with round 1's classes (the figure whole, the 48 px floor):
    // the row's right end cut (the probe: 61 px, "1m 17s" gone, "+0" cut).
    const round1 = await measure(ROUND_1_525, 'level', STRIP_WIDTH, controls)
    const round1Cut = round1.rowScroll - round1.rowClient
    expect(round1.trackWidth, 'round 1\'s track kept its 48 px floor').toBeCloseTo(48, 0)
    expect(round1Cut, 'round 1 cut the level row').toBeGreaterThan(1)

    // Now, at the same width: the window gave way, the figure's title keeps
    // it, the track is at or above its floor, and nothing in the row is cut.
    const now = await measure(NOW, 'level', STRIP_WIDTH, controls)
    expect(now.window?.hidden, 'the window in brackets gave way').toBe(true)
    expect(now.figureTitle, 'the figure\'s title keeps the window').toBe('258k / 400k (1.0m)')
    expect(now.trackWidth).toBeGreaterThanOrEqual(TRACK_FLOOR - 0.5)
    expectNothingCut(now, 'the level row')
    // The row's last figures all shown, the row as with the
    // classes of 5dc34ccfe: the window was all it needed to give.
    expect(now.figures).toEqual({ ...ALL_SHOWN, removed: null })
    expectSameRow(now, await measure(BEFORE_526, 'level', STRIP_WIDTH, controls), 'the level row')
    expect(now.weeklyRight, 'the Weekly meter ends within the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)
    expect(now.weeklyRight, 'the Weekly meter ends before the note').toBeLessThanOrEqual(now.noteLeft + 0.5)
    expect(now.zoneScroll, 'nothing in the telemetry is cut').toBeLessThanOrEqual(now.zoneClient + 1)
    expect(now.noteWidth, 'the note keeps a width to see and hover').toBeGreaterThan(0)
    test.info().annotations.push({ type: 'level: row cut', description: `level row: ${now.rowScroll - now.rowClient} px, the window dropped, the track ${now.trackWidth.toFixed(1)} px (round 1's classes: ${round1Cut} px)` })

    // The order: the window drops only once the track is at its floor. The
    // narrowest strip that still shows it (found to a quarter pixel) has the
    // track at its floor; a quarter pixel narrower, the window is gone and
    // still nothing in the row is cut.
    let shown = 4000
    let gone = STRIP_WIDTH
    while (shown - gone > 0.25) {
      const mid = (shown + gone) / 2
      if ((await measure(NOW, 'level', mid, controls)).window?.shown) shown = mid
      else gone = mid
    }
    const last = await measure(NOW, 'level', shown, controls)
    expect(last.window?.shown).toBe(true)
    expect(last.trackWidth, 'the track was at its floor before the window dropped').toBeLessThanOrEqual(TRACK_FLOOR + 0.5)
    expectNothingCut(last, 'the last width with the window')
    const first = await measure(NOW, 'level', gone, controls)
    expect(first.window?.hidden, 'the window dropped whole').toBe(true)
    expectNothingCut(first, 'the first width without the window')
  })

  test('a working session with an auto-compact level: the window drops, then the duration, the lines changed and the cost give way, each whole, and nothing in the row is cut', async () => {
    test.setTimeout(60_000)
    const controls = await smokeControls()
    expect(controls).toBeGreaterThan(0)

    // With room: the window and every figure shown, nothing cut, and the row
    // drawn as with the classes of 5dc34ccfe.
    const roomy = await measure(NOW, 'working-level', 4000, 0)
    expect(roomy.window?.shown, 'with room the window in brackets is shown').toBe(true)
    expect(roomy.trackWidth).toBe(64)
    expect(roomy.figures).toEqual(ALL_SHOWN)
    expectNothingCut(roomy, 'with room')
    expectSameRow(roomy, await measure(BEFORE_526, 'working-level', 4000, 0), 'with room')

    // The fault, with the classes of 5dc34ccfe: the window dropped and the
    // track at its floor, and still the row's right end cut (the probe:
    // 62 px, "2h 14m" past the row's end, "-38" part cut). Round 1's classes
    // cut it further (the probe: 128 px).
    const base = await measure(BEFORE_526, 'working-level', STRIP_WIDTH, controls)
    const baseCut = base.rowScroll - base.rowClient
    expect(base.metersShrink, 'the old meters shrink ten times as much as the row').toBe('10')
    expect(base.window?.hidden).toBe(true)
    expect(baseCut, 'the base row was cut').toBeGreaterThan(1)
    expect(base.figures.duration, 'the base row\'s duration was cut').toBe('cut')
    const round1 = await measure(ROUND_1_525, 'working-level', STRIP_WIDTH, controls)
    const round1Cut = round1.rowScroll - round1.rowClient

    // Now, on a strip BARS_GIVE narrower (#922): the window dropped, the track at
    // its floor, then the duration and the lines changed dropped, whole; the
    // cost and the context reading shown, and nothing in the row cut.
    const now = await measure(NOW, 'working-level', STRIP_WIDTH - BARS_GIVE, controls)
    expect(now.window?.hidden, 'the window in brackets gave way').toBe(true)
    expect(now.figureTitle, 'the figure\'s title keeps the window').toBe('258k / 400k (1.0m)')
    expect(now.trackWidth, 'the track is at its floor').toBeCloseTo(TRACK_FLOOR, 0)
    expect(now.figures).toEqual({ cost: 'shown', added: 'dropped', removed: 'dropped', duration: 'dropped' })
    expectNothingCut(now, 'the working row with a level')
    expect(now.weeklyPctRight, 'the Weekly "%" ends before the note').toBeLessThanOrEqual(now.noteLeft + 0.5)
    expect(now.weeklyPctRight, 'the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)
    expect(now.resets).toHaveLength(2)
    for (const r of now.resets) expect(r.scroll, 'a reset text gave way').toBeGreaterThan(r.client + 1)

    // The order, by a width sweep: the window, then the duration, the lines
    // changed and the cost.
    const order = await expectGiveWayOrder('working-level', controls)
    test.info().annotations.push({ type: 'give way: row cut', description: `working row with a level: ${now.rowScroll - now.rowClient} px, the cost shown, the lines changed and the duration dropped, the track ${now.trackWidth.toFixed(1)} px (5dc34ccfe's classes: ${baseCut} px; round 1's: ${round1Cut} px). The last strip widths with the duration, the lines changed, the cost and the token figure: ${order.duration.toFixed(2)}, ${order.lines.toFixed(2)}, ${order.cost.toFixed(2)} and ${order.figure.toFixed(2)} px` })
  })

  test('a working session with no level: the duration, the lines changed and the cost give way, each whole, and nothing in the row is cut', async () => {
    test.setTimeout(60_000)
    const controls = await smokeControls()
    expect(controls).toBeGreaterThan(0)

    // With room: every figure shown, nothing cut, the row as with the classes
    // of 5dc34ccfe.
    const roomy = await measure(NOW, 'working', 4000, 0)
    expect(roomy.window, 'no level, no window in brackets').toBeNull()
    expect(roomy.trackWidth).toBe(64)
    expect(roomy.figures).toEqual(ALL_SHOWN)
    expectNothingCut(roomy, 'with room')
    expectSameRow(roomy, await measure(BEFORE_526, 'working', 4000, 0), 'with room')

    // The fault, with the classes of 5dc34ccfe and with those of released
    // 2.1.3-beta.28 (619eb1dbd's): the track at its floor, and the row's
    // right end cut (the probe: 73 px on both, "2h 14m" past the row's end,
    // "-38" part cut).
    const base = await measure(BEFORE_526, 'working', STRIP_WIDTH, controls)
    const baseCut = base.rowScroll - base.rowClient
    expect(base.metersShrink, 'the old meters shrink ten times as much as the row').toBe('10')
    expect(baseCut, 'the base row was cut').toBeGreaterThan(1)
    expect(base.figures.duration, 'the base row\'s duration was cut').toBe('cut')
    const beta28 = await measure(BEFORE_525, 'working', STRIP_WIDTH, controls)
    const beta28Cut = beta28.rowScroll - beta28.rowClient
    expect(beta28Cut, 'the beta.28 row was cut').toBeGreaterThan(1)
    expect(beta28.figures.duration, 'the beta.28 row\'s duration was cut').toBe('cut')

    // Now, on a strip BARS_GIVE narrower (#922): the track at its floor, then the
    // duration and the lines changed dropped, whole; the cost shown, and
    // nothing cut.
    const now = await measure(NOW, 'working', STRIP_WIDTH - BARS_GIVE, controls)
    expect(now.trackWidth, 'the track is at its floor').toBeCloseTo(TRACK_FLOOR, 0)
    expect(now.figures).toEqual({ cost: 'shown', added: 'dropped', removed: 'dropped', duration: 'dropped' })
    expectNothingCut(now, 'the working row')
    expect(now.weeklyPctRight, 'the Weekly "%" ends before the note').toBeLessThanOrEqual(now.noteLeft + 0.5)
    expect(now.weeklyPctRight, 'the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)

    const order = await expectGiveWayOrder('working', controls)
    test.info().annotations.push({ type: 'give way: row cut', description: `working row, no level: ${now.rowScroll - now.rowClient} px, the cost shown, the lines changed and the duration dropped, the track ${now.trackWidth.toFixed(1)} px (5dc34ccfe's classes: ${baseCut} px; beta.28's: ${beta28Cut} px). The last strip widths with the duration, the lines changed, the cost and the token figure: ${order.duration.toFixed(2)}, ${order.lines.toFixed(2)}, ${order.cost.toFixed(2)} and ${order.figure.toFixed(2)} px` })
  })
})

test.describe("a session's mode pill and its Model and Effort controls in the strip's controls (change 8; 2.1.3-beta.38)", () => {
  test("a pill's note gives way first: while it keeps a width the telemetry gives nothing, and the pills and buttons stay whole", async () => {
    test.setTimeout(120_000)
    // A width sweep, a working session's row: wherever the note keeps 1 px or
    // more, the context track is at its full 64 px (within 1 px), every last
    // figure is shown and every reset time is whole; at every width every pill
    // and button is whole.
    let noteWent = Number.NaN
    for (let w = 1600; w >= 900; w -= 10) {
      const r = await measure(NOW, 'working', w, pillControls(true), LOCAL_TAB)
      expect(r.pillsWhole, `${w} px: every pill and button is whole`).toBe(true)
      expect(r.pillNote, `${w} px: the note is drawn`).not.toBeNull()
      if (r.pillNote!.client >= 1) {
        expect(r.trackWidth, `${w} px: the track is whole while the note keeps ${r.pillNote!.client} px`).toBeGreaterThanOrEqual(63)
        expect(r.figures, `${w} px: every last figure is shown while the note keeps a width`).toEqual(ALL_SHOWN)
        expect(r.resets, `${w} px: the reset times are drawn`).not.toHaveLength(0)
        for (const t of r.resets) expect(t.client, `${w} px: every reset time is whole while the note keeps ${r.pillNote!.client} px`).toBeGreaterThanOrEqual(t.scroll - 0.5)
      } else if (Number.isNaN(noteWent)) {
        noteWent = w
      }
    }
    expect(noteWent, 'the note gave way to nothing within the sweep').not.toBeNaN()
    const at = await measure(NOW, 'working', STRIP_WIDTH, pillControls(true), LOCAL_TAB)
    test.info().annotations.push({ type: 'change 8: pill note', description: `the note gone from ${noteWent} px down; at ${STRIP_WIDTH} px it keeps ${at.pillNote!.client} of ${at.pillNote!.scroll} px, the track ${at.trackWidth.toFixed(1)} px` })
  })

  test('with room the note is whole, the pills too', async () => {
    const roomy = await measure(NOW, 'working', 2400, pillControls(true), LOCAL_TAB)
    expect(roomy.pillsWhole).toBe(true)
    expect(roomy.pillNote!.client).toBeGreaterThan(0)
    expect(roomy.pillNote!.client).toBeGreaterThanOrEqual(roomy.pillNote!.scroll - 1)
  })
})
