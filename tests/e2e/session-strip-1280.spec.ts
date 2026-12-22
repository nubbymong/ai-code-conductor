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
 * PR 763 fix round 11 (the recheck of fix rounds 9 and 10): fix round 10 left
 * the review count and the Copilot meter as shrink-0 items of the telemetry,
 * after the meters, so the text row gave way before either lost a pixel;
 * before fix round 10 they were the row's last items and were cut first. The
 * fourth case, a local tab (no note) with readings and the Copilot meter, at
 * the same 1024 px and controls: with fix round 10's classes (4798802) the
 * row has lost more than the chip's whole width while the chip is whole,
 * which is asserted first; now the chip's tail gives way first, the row keeps
 * the space the chip held, and the Weekly "%" ends within the telemetry. (A
 * headless Chromium probe of this markup with the app's own Tailwind CSS and
 * Inter, not the app: the controls 212.9 px, the old row 164.5 px with the
 * 153.3 px chip whole, the row now 330.8 px with the chip hidden.)
 *
 * PR 763 fix round 12: the tail has no clip of its own. With room, the
 * chip's root ends the tail, so a clip there cut the button's 2 px focus
 * ring (`.focus-ring:focus-visible`); the fourth case's roomy reading now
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
 */
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import {
  STRIP_CLASS,
  STRIP_TELEMETRY_CLASS,
  STRIP_MIDDLE_ROW_CLASS,
  REMOTE_USAGE_NOTE_CLASS,
  STRIP_CONTEXT_CLASS,
  STRIP_CONTEXT_GIVE_CLASS,
  STRIP_CONTEXT_WINDOW_CLASS,
  STRIP_CONTEXT_TRACK_CLASS,
  STRIP_CONTEXT_PCT_CLASS,
  STRIP_FIGURES_GIVE_CLASS,
  STRIP_FIGURES_HOLD_CLASS,
  STRIP_FIGURE_CLASS,
  STRIP_LINES_CLASS,
  STRIP_METERS_CLASS,
  STRIP_TAIL_CLASS,
  RATE_LIMIT_RESET_WRAP_CLASS,
  RATE_LIMIT_RESET_CLASS,
  STRIP_CONTROLS_CLASS,
  STRIP_CONTROL_PILL_CLASS,
  STRIP_PILL_NOTE_WRAP_CLASS,
  STRIP_PILL_NOTE_CLASS,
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
  /** The tail around the Copilot meter, after the meters (fix round 11); null where the meter was an item of the telemetry, or of the row before fix round 10. */
  tail: string | null
  /** A meter with a reading as RateLimitBar draws it: 'old' before fix round 10, 'now' with its parts kept whole and its reset in a grid. */
  bar: 'old' | 'now'
}

/** The classes the strip drew with on 38e0edcb, before fix round 9. */
const BEFORE: Classes = {
  telemetry: null,
  row: 'flex items-center gap-3 flex-auto min-w-0 overflow-hidden',
  note: 'min-w-0 truncate shrink-[1000]',
  ctx: 'flex items-center gap-1.5 shrink-0',
  track: 'w-16 h-1.5 rounded-full overflow-hidden',
  pct: 'tabular-nums',
  meters: 'flex items-center gap-3 shrink-0',
  give: null, win: null,
  figs: null, hold: null, fig: null, lines: null,
  tail: null,
  bar: 'old',
}
/** The classes the strip drew with on 9c11d407, fix round 9. */
const ROUND_9: Classes = {
  telemetry: null,
  row: 'flex items-center gap-2 flex-auto min-w-0 overflow-hidden',
  note: 'min-w-[3ch] truncate shrink-[1000]',
  ctx: 'contents',
  track: 'w-16 min-w-6 h-1.5 rounded-full overflow-hidden',
  pct: 'tabular-nums shrink-0',
  meters: 'flex items-center gap-3 shrink-0',
  give: null, win: null,
  figs: null, hold: null, fig: null, lines: null,
  tail: null,
  bar: 'old',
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
  give: STRIP_CONTEXT_GIVE_CLASS, win: STRIP_CONTEXT_WINDOW_CLASS,
  figs: STRIP_FIGURES_GIVE_CLASS, hold: STRIP_FIGURES_HOLD_CLASS, fig: STRIP_FIGURE_CLASS, lines: STRIP_LINES_CLASS,
  tail: STRIP_TAIL_CLASS,
  bar: 'now',
}
/** No give box for the row's last figures: the cost, the lines and the duration items of the row, each shrink-0, as before the figures give box. */
const NO_FIGURES_BOX = { figs: null, hold: null, fig: null, lines: null }
/**
 * The classes the strip drew with on 5dc34ccfe, before the figures give box:
 * today's, with the context meter's give box shrinking from its content down
 * to its floor, and the row's last figures shrink-0 items of the row.
 */
const BEFORE_526: Classes = { ...NOW, give: 'flex flex-row-reverse flex-wrap justify-end content-start items-center h-4 overflow-y-clip -ml-2 min-w-8', ...NO_FIGURES_BOX }
/** The classes the strip drew with on 619eb1dbd, before the context give box: today's, with the context track an item of the row, from 64 px down to 24 px (`min-w-6`). */
const BEFORE_525: Classes = { ...NOW, track: 'w-16 min-w-6 h-1.5 rounded-full overflow-hidden', give: null, win: null, ...NO_FIGURES_BOX }
/** The classes the strip drew with on 4798802, fix round 10: those of 619eb1dbd, with the Copilot meter a shrink-0 item of the telemetry, after the meters, and the telemetry's clip `overflow-hidden` (fix round 12 made it `overflow-x-clip`). */
const ROUND_10: Classes = { ...BEFORE_525, telemetry: 'flex items-center gap-2 flex-auto min-w-0 overflow-hidden', tail: null }
/** The classes of the round 1 (0f655c4f2): the track's floor at 48 px (`min-w-12`), and the figure drawn whole, its window in its own text. */
const ROUND_1_525: Classes = { ...BEFORE_525, track: 'w-16 min-w-12 h-1.5 rounded-full overflow-hidden' }
/** The context track's floor, in px: `min-w-6` in STRIP_CONTEXT_TRACK_CLASS. */
const TRACK_FLOOR = 24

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
  /** The right edge of the context meter's percentage, the last part of the context reading (its figure, bar and percentage). */
  ctxPctRight: number
  /** The track's right edge, and the right edge of the box the row gives it: the give box, else the track itself. */
  trackRight: number; trackBoxRight: number
  /** The token figure: its right edge, and its title (null where it has none). */
  figureRight: number; figureTitle: string | null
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
  /** Each age beside a figure ("3h old", PARI42 PR 2): its drawn and whole widths and its right edge (none for a figure read lately). */
  ages: Array<{ client: number; scroll: number; right: number }>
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

async function measure(c: Classes, shape: Shape, stripWidth: number, controls: number | Controls, parts: Parts = HELPER_TAB): Promise<Reading> {
  return page.evaluate(({ c, shape, strip, stripWidth, account, controls, resetWrap, reset, parts }) => {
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
    // An age beside the figure (WindowMeter, PARI42 PR 2) is its own item that keeps its width.
    const live = (label: string, pct: string, at: string, age?: string) =>
      c.bar === 'old'
        ? `<span class="flex items-center gap-1.5"${weekly(label)}><span class="text-subtext0">${label}:</span>` +
          `<span class="inline-block bg-surface1 rounded-sm overflow-hidden" style="width:64px;height:6px"></span>` +
          `<span class="text-subtext0 tabular-nums"${weeklyPct(label)}>${pct}</span>` +
          `<span class="tabular-nums" data-probe-reset>resets ${at}</span></span>`
        : `<span class="flex items-center gap-1.5"${weekly(label)}><span class="text-subtext0 shrink-0">${label}:</span>` +
          `<span class="inline-block bg-surface1 rounded-sm overflow-hidden shrink-0" style="width:64px;height:6px"></span>` +
          `<span class="text-subtext0 tabular-nums shrink-0"${weeklyPct(label)}>${pct}</span>` +
          (age ? `<span class="tabular-nums shrink-0" style="color:var(--text-muted)" data-probe-age>${age}</span>` : '') +
          `<span class="${resetWrap}"><span class="${reset}" data-probe-reset>resets ${at}</span></span></span>`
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
      return `<div class="${c.figs}" data-probe-figs><span class="${c.hold}"></span>` +
        `<span class="${c.fig}" data-probe-cost>${cost}</span><span class="${c.lines}">${plus}${minus}</span>` +
        `<span class="${c.fig}" data-probe-duration>${duration}</span></div>`
    }
    // The token figure and the context meter as SessionStatusStrip draws
    // them: with a give box, the window in brackets is its own element
    // there, before the track, and the figure's title is the whole figure;
    // without one (before the round 2), the figure is whole and
    // the track is an item of the row.
    const figureAndContext = (tokens: string, windowText: string | null, pct: string) => {
      const track = `<span class="${c.track}" data-probe-track style="background:var(--surface-sunken)"></span>`
      const whole = windowText === null ? tokens : `${tokens}${windowText}`
      const ownWindow = c.give !== null && windowText !== null
      const figure = ownWindow
        ? `<span class="tabular-nums shrink-0" data-probe-figure title="${whole}">${tokens}</span>`
        : `<span class="tabular-nums shrink-0" data-probe-figure>${whole}</span>`
      const meter = c.give === null
        ? track
        : `<span class="${c.give}" data-probe-give>${ownWindow ? `<span class="${c.win}" data-probe-window>${windowText}</span>` : ''}${track}</span>`
      return `${figure}<span class="${c.ctx}">${meter}<span class="${c.pct}" data-probe-ctx-pct>${pct}</span></span>`
    }
    const rowItems = shape === 'smoke'
      ? figureAndContext('500 / 1.0m', null, '0%') + figures('API eq $0.5159', '+0', null, '1m 17s')
      : shape === 'level'
        ? figureAndContext('258k / 400k', ' (1.0m)', '64%') + figures('API eq $0.5159', '+0', null, '1m 17s')
        : shape === 'working-level'
          ? figureAndContext('258k / 400k', ' (1.0m)', '64%') + figures('API eq $12.5159', '+152', '-38', '2h 14m')
          : figureAndContext('250.3k / 1.0m', null, '25%') + figures('API eq $12.5159', '+152', '-38', '2h 14m')
    const meters = `<span class="${c.meters}">${shape === 'working-aged'
      ? live('5h', '12%', '3:00 pm', '3h old') + live('Weekly', '34%', 'Nov 30 10:00 am', '3h old')
      : shape === 'working' || shape === 'working-level'
        ? live('5h', '12%', '3:00 pm') + live('Weekly', '34%', 'Nov 30 10:00 am')
        : waiting('5h') + waiting('Weekly')}</span>`
    // The Copilot meter's separator and AiUsageChip's markup with a reading and a cap set
    // (CXF38, 2.1.3-beta.38: the chip reads GitHub Copilot, as AiUsageChip now draws it).
    const copilot = parts.copilot
      ? `<span class="w-px self-stretch my-1.5 mx-0.5 shrink-0" style="background:var(--border-subtle)"></span>` +
        `<span class="relative flex items-center shrink-0" data-probe-chip><button type="button" class="flex items-center gap-1 rounded px-1.5 py-0.5 tabular-nums" style="border:1px solid var(--border-subtle)">` +
        `<span>GitHub Copilot 8.1k/20k</span><span class="inline-block rounded-sm overflow-hidden shrink-0" style="width:40px;height:6px"></span></button></span>`
      : ''
    const tail = c.tail === null ? copilot : `<span class="${c.tail}">${copilot}</span>`
    const telemetry = c.telemetry === null
      ? `<div class="${c.row}" data-probe-row data-probe-zone>${rowItems}${meters}${tail}</div>`
      : `<div class="${c.telemetry}" data-probe-zone><div class="${c.row}" data-probe-row>${rowItems}</div>${meters}${tail}</div>`
    host.innerHTML = `
      <div class="${strip}" style="width:${stripWidth}px;box-sizing:border-box">
        <span class="flex items-center gap-1 shrink-0" style="width:${account}px"></span>
        ${telemetry}
        ${parts.note ? `<span class="${c.note}" data-probe-note title="Not available">Model limits: not available</span>` : ''}
        ${typeof controls === 'number' ? `<div class="flex items-center gap-1 shrink-0" style="width:${controls}px"></div>` : controls.html}
      </div>`
    document.body.appendChild(host)
    const row = host.querySelector('[data-probe-row]') as HTMLElement
    const zone = host.querySelector('[data-probe-zone]') as HTMLElement
    const kids = row.children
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
    const seen = (sel: string): 'shown' | 'dropped' | 'cut' | null => {
      const el = host.querySelector(sel) as HTMLElement | null
      if (!el) return null
      const b = el.getBoundingClientRect()
      if (figs && figsEl && b.top >= figs.bottom - 0.5 && getComputedStyle(figsEl).overflowY === 'clip') return 'dropped'
      const inBox = !figs || (b.top >= figs.top - 0.5 && b.bottom <= figs.bottom + 0.5 && b.right <= figs.right + 0.5)
      return inBox && b.left >= r.left - 0.5 && b.right <= r.right + 0.5 ? 'shown' : 'cut'
    }
    const edges: Record<string, [number, number, number]> = {}
    for (const [name, sel] of [['figure', '[data-probe-figure]'], ['window', '[data-probe-window]'], ['track', '[data-probe-track]'], ['pct', '[data-probe-ctx-pct]'], ['cost', '[data-probe-cost]'], ['added', '[data-probe-added]'], ['removed', '[data-probe-removed]'], ['duration', '[data-probe-duration]']]) {
      const el = host.querySelector(sel)
      if (el) { const b = el.getBoundingClientRect(); edges[name] = [b.left, b.right, b.top] }
    }
    const reading = {
      content: kids[kids.length - 1].getBoundingClientRect().right - kids[0].getBoundingClientRect().left,
      rowRight: r.right,
      rowClient: row.clientWidth,
      rowScroll: row.scrollWidth,
      rowWidth: r.width,
      zoneRight: zone.getBoundingClientRect().right,
      zoneClient: zone.clientWidth,
      zoneScroll: zone.scrollWidth,
      weeklyRight: (host.querySelector('[data-probe-weekly]') as HTMLElement).getBoundingClientRect().right,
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
      trackWidth: track.width,
      trackRight: track.right,
      trackBoxRight: give ? give.right : track.right,
      figureRight: figureEl.getBoundingClientRect().right,
      figureTitle: figureEl.getAttribute('title'),
      // Drawn whole inside the give box (shown), or wholly past its bottom,
      // which clips (hidden: the window moved to the box's second line).
      window: win && give
        ? { shown: win.top >= give.top - 0.5 && win.bottom <= give.bottom + 0.5 && win.right <= give.right + 0.5, hidden: win.top >= give.bottom - 0.5 && getComputedStyle(giveEl as HTMLElement).overflowY === 'clip', left: win.left }
        : null,
      resets: [...host.querySelectorAll('[data-probe-reset]')].map((el) => ({ client: (el as HTMLElement).clientWidth, scroll: (el as HTMLElement).scrollWidth })),
      ages: [...host.querySelectorAll('[data-probe-age]')].map((el) => ({ client: (el as HTMLElement).clientWidth, scroll: (el as HTMLElement).scrollWidth, right: (el as HTMLElement).getBoundingClientRect().right })),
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
  }, { c, shape, strip: STRIP_CLASS, stripWidth, account: ACCOUNT_WIDTH, controls, resetWrap: RATE_LIMIT_RESET_WRAP_CLASS, reset: RATE_LIMIT_RESET_CLASS, parts })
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
 * the measure.
 */
function expectNothingCut(r: Reading, what: string): void {
  if (r.figures.cost !== 'dropped') expect(r.rowScroll, `${what}: nothing in the row is cut`).toBeLessThanOrEqual(r.rowClient + 1)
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
 * shown; then the cost. Nothing in the row is cut at any of those widths.
 * Returns the three widths, for the run's annotations.
 */
async function expectGiveWayOrder(shape: Shape, controls: number): Promise<{ duration: number; lines: number; cost: number }> {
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

  expect(duration, 'the duration drops on a wider strip than the lines changed').toBeGreaterThan(lines)
  expect(lines, 'the lines changed drop on a wider strip than the cost').toBeGreaterThan(cost)
  return { duration, lines, cost }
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

    // The same row with an age beside each figure ("3h old", PARI42 PR 2). It
    // is its own item that keeps its width, so what gives way is the reset
    // texts, and the Weekly "%" still ends before the note. (Inside this test,
    // not one of its own: the Snap job's time is the sum of the specs' slots,
    // snap-e2e-job.test.ts.)
    const aged = await measure(NOW, 'working-aged', STRIP_WIDTH, controls)
    expect(aged.ages, 'one age beside each figure').toHaveLength(2)
    for (const a of aged.ages) {
      expect(a.client, 'an age has a width').toBeGreaterThan(0)
      expect(a.scroll, 'an age is drawn whole').toBeLessThanOrEqual(a.client + 1)
      expect(a.right, 'an age ends inside the telemetry').toBeLessThanOrEqual(aged.zoneRight + 0.5)
    }
    expect(aged.weeklyPctRight, 'with ages, the Weekly "%" ends before the note').toBeLessThanOrEqual(aged.noteLeft + 0.5)
    expect(aged.weeklyPctRight, 'with ages, the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(aged.zoneRight + 0.5)
    expect(aged.noteWidth, 'with ages, the note keeps a width to see and hover').toBeGreaterThan(0)
    for (const r of aged.resets) expect(r.scroll, 'with ages, a reset text gave way').toBeGreaterThan(r.client + 1)
    const agedRoomy = await measure(NOW, 'working-aged', 1600, 200)
    for (const a of agedRoomy.ages) expect(a.scroll).toBeLessThanOrEqual(a.client + 1)
    for (const r of agedRoomy.resets) expect(r.scroll).toBeLessThanOrEqual(r.client + 1)
    expect(agedRoomy.weeklyRight).toBeLessThanOrEqual(agedRoomy.noteLeft + 0.5)
  })

  test('a local tab with the Copilot meter: the meter gives way first, before the reset texts and the text row', async () => {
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

    // Now, at the same width: the chip's tail gave way first, down to
    // nothing, so the chip starts at or past the telemetry's right edge, and
    // the text row keeps the space the chip held.
    const now = await measure(NOW, 'working', STRIP_WIDTH, controls, LOCAL_TAB_WITH_COPILOT)
    expect(now.chipLeft, 'the chip gave way first').toBeGreaterThanOrEqual(now.zoneRight - 0.5)
    expect(now.rowWidth, 'the text row keeps its first items').toBeGreaterThan(100)
    expect(now.rowWidth, 'the text row keeps the space the chip held').toBeGreaterThan(round10.rowWidth + round10.chipWidth - 1)
    expect(now.weeklyPctRight, 'the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)
    // Keyboard focus on the hidden chip does not scroll the row out of view.
    expect(now.zoneScrollOnFocus, 'the telemetry did not scroll to the focused chip').toBe(0)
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
    expect(base.window?.hidden).toBe(true)
    expect(baseCut, 'the base row was cut').toBeGreaterThan(1)
    expect(base.figures.duration, 'the base row\'s duration was cut').toBe('cut')
    const round1 = await measure(ROUND_1_525, 'working-level', STRIP_WIDTH, controls)
    const round1Cut = round1.rowScroll - round1.rowClient

    // Now, at the same width: the window dropped, the track at its floor,
    // then the duration and the lines changed dropped, whole; the cost and the
    // context reading shown, and nothing in the row cut.
    const now = await measure(NOW, 'working-level', STRIP_WIDTH, controls)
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
    test.info().annotations.push({ type: 'give way: row cut', description: `working row with a level: ${now.rowScroll - now.rowClient} px, the cost shown, the lines changed and the duration dropped, the track ${now.trackWidth.toFixed(1)} px (5dc34ccfe's classes: ${baseCut} px; round 1's: ${round1Cut} px). The last strip widths with the duration, the lines changed and the cost: ${order.duration.toFixed(2)}, ${order.lines.toFixed(2)} and ${order.cost.toFixed(2)} px` })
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
    expect(baseCut, 'the base row was cut').toBeGreaterThan(1)
    expect(base.figures.duration, 'the base row\'s duration was cut').toBe('cut')
    const beta28 = await measure(BEFORE_525, 'working', STRIP_WIDTH, controls)
    const beta28Cut = beta28.rowScroll - beta28.rowClient
    expect(beta28Cut, 'the beta.28 row was cut').toBeGreaterThan(1)
    expect(beta28.figures.duration, 'the beta.28 row\'s duration was cut').toBe('cut')

    // Now, at the same width: the track at its floor, then the duration and
    // the lines changed dropped, whole; the cost shown, and nothing cut.
    const now = await measure(NOW, 'working', STRIP_WIDTH, controls)
    expect(now.trackWidth, 'the track is at its floor').toBeCloseTo(TRACK_FLOOR, 0)
    expect(now.figures).toEqual({ cost: 'shown', added: 'dropped', removed: 'dropped', duration: 'dropped' })
    expectNothingCut(now, 'the working row')
    expect(now.weeklyPctRight, 'the Weekly "%" ends before the note').toBeLessThanOrEqual(now.noteLeft + 0.5)
    expect(now.weeklyPctRight, 'the Weekly "%" is not clipped by the telemetry').toBeLessThanOrEqual(now.zoneRight + 0.5)

    const order = await expectGiveWayOrder('working', controls)
    test.info().annotations.push({ type: 'give way: row cut', description: `working row, no level: ${now.rowScroll - now.rowClient} px, the cost shown, the lines changed and the duration dropped, the track ${now.trackWidth.toFixed(1)} px (5dc34ccfe's classes: ${baseCut} px; beta.28's: ${beta28Cut} px). The last strip widths with the duration, the lines changed and the cost: ${order.duration.toFixed(2)}, ${order.lines.toFixed(2)} and ${order.cost.toFixed(2)} px` })
  })
})

test.describe("a session's mode pill and its Model and Effort controls in the strip's controls (change 8; 2.1.3-beta.38)", () => {
  test("a pill's note gives way first: while it keeps a width the telemetry gives nothing, and the pills and buttons stay whole", async () => {
    test.setTimeout(120_000)
    // A width sweep, a working session's row: wherever the note keeps 1 px or
    // more, the context track is at its full 64 px (within the 1 px the
    // telemetry's own weight of the shrink takes) and every last figure is
    // shown; at every width every pill and button is whole.
    let noteWent = Number.NaN
    for (let w = 1600; w >= 900; w -= 10) {
      const r = await measure(NOW, 'working', w, pillControls(true), LOCAL_TAB)
      expect(r.pillsWhole, `${w} px: every pill and button is whole`).toBe(true)
      expect(r.pillNote, `${w} px: the note is drawn`).not.toBeNull()
      if (r.pillNote!.client >= 1) {
        expect(r.trackWidth, `${w} px: the track is whole while the note keeps ${r.pillNote!.client} px`).toBeGreaterThanOrEqual(63)
        expect(r.figures, `${w} px: every last figure is shown while the note keeps a width`).toEqual(ALL_SHOWN)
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
