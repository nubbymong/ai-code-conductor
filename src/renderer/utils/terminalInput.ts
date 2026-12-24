import { TOP_BORDER_ROW_RE } from '../../shared/claude-screen'
import { isContextMenuGesture, type PointerGestureLike } from '../lib/pointer'
import { compareVersions, finalRelease } from '../../shared/version-order'
import { readProgramCopy } from '../../shared/program-clipboard'
import { markTextPaste } from './logMarks'
import type { ProviderRightPress, ProviderScreenRow } from '../providers/core'

// Detects xterm onData payloads that are terminal CONTROL REPORTS only (focus
// in/out, cursor-position report, mouse report) -- NOT genuine user input.
// Fixes #406: the attention-ack must not reset when the user merely focuses or
// blurs a session (xterm emits focus reports through onData), only when they
// actually type. If anything other than control reports remains, it's input.
const CONTROL_REPORT = /\x1b\[(?:I|O|\d*(?:;\d*)*R|M[\s\S]{0,3}|<\d+;\d+;\d+[Mm])/g

export function isControlReportOnly(data: string): boolean {
  if (!data) return true
  const stripped = data.replace(CONTROL_REPORT, '')
  return stripped.length === 0
}

/** The key held while dragging that selects over a program that tracks the
 *  mouse: Option on a Mac (TerminalView sets macOptionClickForcesSelection),
 *  Shift elsewhere. */
export function selectKey(platform: string | undefined): 'Shift' | 'Option' {
  return platform === 'darwin' ? 'Option' : 'Shift'
}

// Decides what a right-click contextmenu event should do in a terminal.
//
// The old two-way version of this ('copy' | 'paste') was built on a premise
// that is FALSE: "when there is no selection, a copy already happened on
// mouse-up (a program's copy-on-select)". Nothing told the app that a program
// had copied: xterm took no write to the clipboard then, and a program that
// copies with the system's own clipboard calls is not seen at all (the app
// takes a program's OSC 52 write since ADR-069; one of those calls it still
// does not see). Worse,
// while a program has MOUSE TRACKING on (a full-screen CLI, vim, htop), xterm
// disables its selection service entirely, so hasSelection is always false and
// "no selection ⇒ paste" fired on every right-click — feeding the clipboard
// straight into the PTY, where a newline at a shell prompt EXECUTES it.
//
// Some programs DO act on the right press themselves (2.1.3-beta.42, #854):
// they keep their own selection, copy it on a right press and, on some
// systems, paste the clipboard when nothing is selected. Each assistant's
// package declares what its own press does (ProviderRightPress), programPress
// below turns that into what happens here, and the rule must then not do a
// second thing on the same click.
//
// The rules, in order:
//   - Shift held (menuKey: Shift+right-click, and on macOS Shift+Ctrl+click)
//     → MENU, whatever else holds. A selection is kept, not copied, so the
//     menu's Copy, Copy one line and Copy as shown all act on it (plan
//     2.1.3-beta.32). Before, a selection always copied here
//     and the menu only ever opened with nothing selected, so none of its copy
//     items could be used. With nothing selected it is the menu too: Shift
//     never blind-pastes.
//   - a visible selection is an unambiguous copy request → COPY. (While mouse
//     tracking is on, a selection can only exist via Shift+drag — xterm's
//     deliberate override — so it is still unambiguous.)
//   - no selection + mouse tracking on → MENU. Never blind-paste at a TUI:
//     the user cannot see what a paste would do, and the click was probably an
//     attempted copy that xterm's disabled selection turned into "no selection".
//     Two cases differ, and only while the program tracks the mouse:
//       the program copies AND pastes (press 'copies-and-pastes') and drew
//         nothing selected at the press → LEAVE: its own press is all that
//         happens. It pastes on its prompt; while it shows a list, a popup or an
//         approval, or with its own paste setting off, it may do nothing (the
//         app cannot tell). Shift (above) still opens the menu.
//       it only copies (press 'copies'), or it does both and drew something
//         selected (it may copy it, or ignore a press outside its pane) →
//         MENU-UNLESS-COPIED: the menu is still the way to paste, but not on a
//         press that copied (watchProgramCopy), so with something drawn
//         selected no press ends with nobody doing anything.
//   - no selection + no tracking + classicMode → PASTE, the PuTTY behaviour the
//     setting promises (classicTerminalCopyPaste, default on). Only on the
//     input area, though: resolveContextMenuIntent turns a PASTE whose click
//     landed anywhere else into MENU (isClickOnInputArea).
//   - no selection + no tracking + non-classic → MENU. The old "always paste"
//     rested entirely on the false copy-on-select premise; an explicit menu
//     pastes one click later and can never execute something unasked.
//
// 'menu' = show the terminal context menu with explicit Copy / Paste items.
export function decideContextMenuAction(opts: {
  hasSelection: boolean
  classicMode: boolean
  mouseTracking: boolean
  /** Shift held on the gesture: the menu, a selection kept for it. */
  menuKey?: boolean
  /** What the program in the terminal does on this press itself (programPress). */
  press?: ProgramPress
  /** Did the screen draw anything selected (reverse video) when the button went
   *  down? */
  highlighted?: boolean
}): ContextMenuAction {
  if (opts.menuKey) return 'menu'
  if (opts.hasSelection) return 'copy'
  if (opts.mouseTracking) {
    if (opts.press === 'copies-and-pastes' && !opts.highlighted) return 'leave'
    return opts.press && opts.press !== 'nothing' ? 'menu-unless-copied' : 'menu'
  }
  return opts.classicMode ? 'paste' : 'menu'
}

/** What a right-click does: copy the app's selection, paste, open the menu,
 *  open it only if the program did not copy on the press, or nothing (the
 *  program's own press is the whole of it). */
export type ContextMenuAction = 'copy' | 'paste' | 'menu' | 'menu-unless-copied' | 'leave'

/** What the program in a terminal does itself with this right press. */
export type ProgramPress = 'nothing' | 'copies' | 'copies-and-pastes'

/** What the assistant's own right press does HERE, from what its package
 *  declares (none for a plain shell, or an assistant that declares nothing).
 *  On another machine its version there is not read and it pastes nothing of
 *  this computer's clipboard, so it is only watched for a copy. So is one on
 *  this computer whose version the app has not read (a tab a start brought
 *  back): it may well copy. A version before it copies changes nothing. */
export function programPress(
  declared: ProviderRightPress | undefined,
  at: { version?: string; platform?: string; anotherMachine: boolean; modified?: boolean },
): ProgramPress {
  if (!declared) return 'nothing'
  if (at.anotherMachine) return 'copies'
  const version = at.version
  if (!version || !finalRelease(version)) return 'copies'
  if (compareVersions(version, declared.copiesFrom) < 0) return 'nothing'
  const pastes = declared.pastes
  return pastes && !at.modified && compareVersions(version, pastes.from) >= 0 && pastes.platforms.includes(at.platform ?? '')
    ? 'copies-and-pastes'
    : 'copies'
}

/** Is this right press one the app takes for itself (Shift, or a selection of
 *  its own) from a program that would act on it too? It is then kept from
 *  xterm, so one click does one thing. A plain press is never taken. */
export function pressIsTheApps(
  e: { button: number; shiftKey: boolean },
  term: { getSelection: () => string; modes?: { mouseTrackingMode?: string } },
  press: ProgramPress,
): boolean {
  return e.button === 2 && press !== 'nothing' && isMouseTracking(term) && (e.shiftKey || !!term.getSelection())
}

/** Is this press one the program in the terminal is given? Given as xterm
 *  decides it: the program uses the mouse now, the button is one it reports,
 *  and the select key is not held. The app keeps a right press back only with
 *  Shift held (its menu) or on a selection of its own (its copy), and a Mac's
 *  Ctrl+click on a selection: a plain right press is given, also where it opens
 *  the app's menu. Only a press given, and its release, can be followed by the
 *  program's copy (ADR-069). */
export function pressGoesToProgram(
  e: PointerGestureLike & { button: number; shiftKey: boolean; altKey: boolean },
  term: { getSelection: () => string; modes?: { mouseTrackingMode?: string } },
  platform?: string,
): boolean {
  if (e.button > 2 || !isMouseTracking(term)) return false
  if (selectKey(platform) === 'Option' ? e.altKey : e.shiftKey) return false
  if (e.button === 2 && (e.shiftKey || !!term.getSelection())) return false
  return !mouseDownKeepsSelection(e, term, platform)
}

/** An OSC 52 that writes a clipboard, not one that asks for it, by the one
 *  rule's reading (readProgramCopy), whether or not the app takes it. Nothing is
 *  kept or logged. */
export function isClipboardWrite(data: string): boolean {
  return readProgramCopy(data).kind !== 'none'
}

/** One row of the live screen as the copy signs read it: the screen reader's
 *  row, its text and what is drawn in reverse video. */
export type DrawnRow = Pick<ProviderScreenRow, 'text' | 'inverse'>

/** What the screen showed at a press, and what it shows now. */
export interface PressScreen {
  /** Clipboard writes (OSC 52) counted so far. */
  readonly writes: number
  readonly rows: readonly DrawnRow[]
}

/** Is anything drawn in reverse video: how a program that keeps its own
 *  selection shows it. */
export function hasHighlight(rows: readonly DrawnRow[]): boolean {
  return rows.some((r) => !!r.inverse?.trim())
}

/** Was a highlight taken off a row whose text is unchanged? A copy a program
 *  confirms drops its selection; a row that changed (output scrolled) says
 *  nothing either way. */
export function highlightRemoved(before: readonly DrawnRow[], now: readonly DrawnRow[]): boolean {
  return before.some((row, i) => {
    const was = row.inverse
    const after = now[i]
    if (!was || !after || after.text !== row.text) return false
    const is = after.inverse ?? ''
    for (let x = 0; x < was.length; x++) {
      if (was[x] !== ' ' && (is[x] ?? ' ') === ' ') return true
    }
    return false
  })
}

/** Either sign of a copy since the press: the program wrote a clipboard (a
 *  machine over SSH, or a system with no clipboard of its own), or it dropped
 *  its highlight (a copy it confirmed on its own system). */
export function pressCopied(atPress: PressScreen, now: PressScreen): boolean {
  return now.writes > atPress.writes || highlightRemoved(atPress.rows, now.rows)
}

/** How long the menu waits for a sign of a copy, by the clock. */
export const PROGRAM_COPY_WAIT_MS = { here: 400, anotherMachine: 1000 } as const
const PROGRAM_COPY_POLL_MS = 25

/** True once the press shows a sign of a copy, false when the wait runs out.
 *  With nothing drawn selected at the press the program has nothing to copy,
 *  so it answers at once. The wait only bounds how long a sign is waited for:
 *  without one the menu opens. It is measured by the clock, not by counting
 *  polls, so a busy computer's late timers do not stretch it. */
export async function watchProgramCopy(atPress: PressScreen, read: () => PressScreen, waitMs: number): Promise<boolean> {
  if (pressCopied(atPress, read())) return true
  if (!hasHighlight(atPress.rows)) return false
  const end = performance.now() + waitMs
  while (performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, PROGRAM_COPY_POLL_MS))
    if (pressCopied(atPress, read())) return true
  }
  return false
}

// Strip the control characters that let pasted clipboard text ESCAPE the paste
// and run as typed input. This is the primary defence and must wrap EVERY paste
// into a terminal (blind right-click, the context menu, and the Ctrl+V
// keybinding all read through here).
//
// Two vectors, both closed by removing C0 controls:
//   - Bracketed-paste breakout. term.paste() wraps the text in
//     \x1b[200~ ... \x1b[201~ but does NOT strip an embedded end marker, so a
//     clipboard containing a literal \x1b[201~ terminates the wrap early and the
//     bytes after it run as commands — a right-click RCE from a crafted "copy
//     this command" affordance, even at a bracketed-paste prompt. Removing ESC
//     removes the sentinel.
//   - readline accept-line bindings. \x0f (Ctrl-O, operate-and-get-next) and
//     other C0 controls submit the current line with no newline in sight, so a
//     newline check alone (blindPasteNeedsMenu) cannot see them.
//
// We keep \t and the newline pair \r/\n: newlines must survive so bracketed
// inputs keep multi-line pastes and blindPasteNeedsMenu can still gate them, and
// tab survives for indented pastes. This mirrors how hardened terminals (iTerm2,
// Windows Terminal) sanitise paste input. DEL (\x7f) is stripped too.
export function sanitizeClipboardForPaste(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
}

// The SINGLE paste sink for a terminal. A capture-phase 'paste' listener on the
// terminal container funnels every native paste route here — the Edit menu's
// {role:'paste'} -> webContents.paste(), and Ctrl+V past a modal (where the
// keybinding bails before preventDefault) — so xterm's own listener, which reads
// the RAW clipboard and pastes it unstripped, never runs. Without this the
// sanitiser was not actually a chokepoint and the bracketed-paste \x1b[201~
// breakout stayed open on those routes.
//
// Extracted (not inlined in TerminalView) so the WIRING is unit-testable: a
// dropped preventDefault/stopPropagation (xterm would then also paste the raw
// text) or a dropped sanitise dies in a test, not in production — the #145 lesson
// this whole file is built around. Returns the text it pasted, for assertions.
export function sanitizePasteIntoTerminal(
  e: { preventDefault: () => void; stopPropagation: () => void; clipboardData?: { getData: (type: string) => string } | null },
  term: { paste: (text: string) => void },
): string {
  // Claim the event before anything else can act on it: preventDefault stops the
  // browser's own insertion, stopPropagation stops xterm's descendant listener
  // from reading the raw clipboard and pasting a second, unsanitised copy.
  e.preventDefault()
  e.stopPropagation()
  const clean = sanitizeClipboardForPaste(e.clipboardData?.getData('text/plain') ?? '')
  if (clean) term.paste(clean)
  markTextPaste(clean)
  return clean
}

// Should a BLIND paste (classic right-click with nothing selected — the only
// paste the user did not explicitly pick from a menu) be routed through the
// context menu for confirmation instead?
//
// The hazard: term.paste() normalises \n to \r, so clipboard text containing any
// newline submits line-by-line at a raw shell prompt — one right-click executes
// the clipboard. When the foreground program has turned bracketed paste on (CC's
// input, modern shells' line editors), the paste arrives wrapped in
// \x1b[200~ ... \x1b[201~ and newlines are literal, so multi-line pastes there
// are routine — no confirmation. (The crafted-escape breakout that would defeat
// that wrap is handled separately and unconditionally by
// sanitizeClipboardForPaste, so `text` here is already free of ESC/C0.)
//
// Residual, accepted: xterm never auto-resets DEC mode 2004, so if a TUI enables
// bracketed paste and dies without emitting \x1b[?2004l, bracketedPasteActive can
// read stale-true at a genuinely non-bracketed prompt and an ordinary multi-line
// paste would submit line-by-line. Post-sanitise it can only be benign clipboard
// text (no injected commands), and the far commoner path — Ctrl+V — never gated
// on this at all; tightening it further would gate the most common paste in the
// app (a multi-line prompt into Claude Code's input).
export function blindPasteNeedsMenu(text: string, bracketedPasteActive: boolean): boolean {
  if (bracketedPasteActive) return false
  return /[\r\n]/.test(text)
}

// The live mouse-tracking read, as ONE tested expression. Both
// resolveContextMenuIntent AND TerminalView's post-await re-sample call it, so a
// one-character flip of the compare (!== 'none' -> === 'none') dies in a unit
// test on either path instead of silently resurrecting the blind-paste-at-a-TUI
// defect from an inlined duplicate — the #145 lesson the extraction exists to
// honour. It was defeated once already: the re-sample was re-implemented inline.
export function isMouseTracking(term: { modes?: { mouseTrackingMode?: string } }): boolean {
  return (term.modes?.mouseTrackingMode ?? 'none') !== 'none'
}

// WHERE a blind right-click paste may land.
//
// A blind paste goes to the program at its cursor, whatever row was clicked.
// Before #497 the click's position was not an input to the decision at all, so a
// stray right-click on output far above the prompt, on the pane's padding or in
// its top-right corner put the clipboard into the prompt. The paste itself is
// unchanged; only the area where it is allowed shrinks to the INPUT AREA, and a
// right-click anywhere else opens the terminal menu, where Paste is one
// deliberate click away.
//
// The input area is the cursor's row and, when the program draws a box around
// its input, every row of that box: from the nearest border row above the cursor
// to the nearest one below, inclusive, the whole row width. Claude Code draws a
// rule above and below its prompt and keeps the terminal's cursor on the prompt
// row (a recorded screen: tests/unit/renderer/console-repaint-cc-streams.ts); a
// bordered input draws a full box. Both borders must lie within
// INPUT_AREA_SCAN_ROWS of the cursor. A border on one side only (a rule a command
// printed above a shell prompt) is not a box, so a plain shell's input area is
// its cursor's row alone.
//
// 2.1.3-beta.31 lane L16g: started with --agent,
// Claude Code 2.1.332 draws the agent's name at the right end of the box's TOP
// border. The border above the cursor is therefore also read by the screen
// reading's own top-border rule (isInputTopBorderRow); the border below it is
// read as before, so a name there is no border. Until then, on such a tab only
// the cursor's row was the input, or, with a rule in an answer within reach
// above, the input area reached up over the answer.

/** How far from the cursor, each way, a border of the input box is looked for. */
export const INPUT_AREA_SCAN_ROWS = 12

// Box-drawing horizontals (light, heavy, dashed, double) and the corners that
// may close a border row at either end (square, heavy, double, rounded).
const BOX_HORIZONTAL = '\u2500\u2501\u2504\u2505\u2508\u2509\u254c\u254d\u2550'
const BOX_CORNER = '\u250c\u2510\u2514\u2518\u250f\u2513\u2517\u251b\u2554\u2557\u255a\u255d\u256d\u256e\u256f\u2570'
const INPUT_BORDER_ROW = new RegExp(`^[${BOX_CORNER}]?[${BOX_HORIZONTAL}]+[${BOX_CORNER}]?$`)

/** A border row of a box drawn around an input: its text, trimmed, is a run of
 *  box-drawing horizontals, with an optional corner at either end. */
export function isInputBorderRow(text: string | undefined): boolean {
  return text !== undefined && INPUT_BORDER_ROW.test(text.trim())
}

/** The TOP border of the box: a border row, or Claude Code's prompt box top
 *  border that names the session's agent, by the screen reading's own rule
 *  (src/shared/claude-screen.ts TOP_BORDER_ROW_RE), read on the row as the
 *  buffer gives it. Only the top border may carry the name. */
function isInputTopBorderRow(text: string | undefined): boolean {
  return isInputBorderRow(text) || (text !== undefined && TOP_BORDER_ROW_RE.test(text))
}

/** A buffer row's text, or undefined past either end of the buffer. */
export type BufferRowReader = (row: number) => string | undefined

/** Is a right-click on `clickRow` (a buffer row; null for a click outside the
 *  terminal's screen) on the input area of a terminal whose cursor is on
 *  `cursorRow`? Pure: the rows are read through `readRow`. */
export function isClickOnInputArea(clickRow: number | null, cursorRow: number, readRow: BufferRowReader): boolean {
  if (clickRow === null) return false
  if (clickRow === cursorRow) return true
  const nearestBorder = (step: -1 | 1): number | null => {
    const isBorder = step === -1 ? isInputTopBorderRow : isInputBorderRow
    for (let i = 1; i <= INPUT_AREA_SCAN_ROWS; i++) {
      const row = cursorRow + step * i
      const text = readRow(row)
      if (text === undefined) return null
      if (isBorder(text)) return row
    }
    return null
  }
  const top = nearestBorder(-1)
  if (top === null) return false
  const bottom = nearestBorder(1)
  if (bottom === null) return false
  return clickRow >= top && clickRow <= bottom
}

/** The buffer row a click lands on, mapped the way xterm maps a mouse event
 *  (browser/input/Mouse.ts): against the `.xterm-screen` element's box, one row
 *  per `height / rows` pixels (xterm sizes that element to rows x the cell
 *  height), plus the row the view starts on. Null when the click is outside the
 *  screen: the host div's padding, the scrollbar strip beside the screen. */
export function clickBufferRow(
  click: { clientX: number; clientY: number },
  screen: { left: number; top: number; width: number; height: number } | null | undefined,
  rows: number,
  viewportY: number,
): number | null {
  if (!screen || !(rows > 0) || !(screen.width > 0) || !(screen.height > 0)) return null
  const x = click.clientX - screen.left
  const y = click.clientY - screen.top
  if (x < 0 || y < 0 || x >= screen.width || y >= screen.height) return null
  return viewportY + Math.min(rows - 1, Math.floor(y / (screen.height / rows)))
}

// xterm 6's scrollbar (its vendored VS Code scrollable element). It sits beside
// the screen once the terminal is fitted, but a click on it is never on the
// input even where it overlaps the screen's box.
const XTERM_SCROLLBAR = '.xterm-scrollable-element > .scrollbar'

/** The buffer row a right-click landed on, read from the terminal's DOM for
 *  resolveContextMenuIntent; null for a click outside the screen or on the
 *  scrollbar. */
export function contextMenuClickRow(
  e: { clientX: number; clientY: number; target?: unknown },
  term: {
    element?: { querySelector: (selector: string) => { getBoundingClientRect: () => { left: number; top: number; width: number; height: number } } | null } | null
    rows: number
    buffer: { active: { viewportY: number } }
  },
): number | null {
  const target = e.target as { closest?: (selector: string) => unknown } | null | undefined
  if (typeof target?.closest === 'function' && target.closest(XTERM_SCROLLBAR)) return null
  const screen = term.element?.querySelector('.xterm-screen')
  return clickBufferRow(e, screen ? screen.getBoundingClientRect() : null, term.rows, term.buffer.active.viewportY)
}

// Resolve what a right-click should do from the terminal's LIVE modes, and, for
// a blind paste, from where the click landed. Extracted from TerminalView so the
// glue (reading term.modes and the active buffer and mapping them into
// decideContextMenuAction's inputs) is unit-testable and mutation-catchable. The
// #145 post-mortem is explicit that predicate tests cannot see wiring bugs; a
// one-character flip of the mouseTracking compare silently resurrects the
// blind-paste-at-a-TUI defect, so the compare lives here, behind a test.
//
// `clickRow` is contextMenuClickRow's answer: the buffer row clicked, or null
// for a click outside the screen. A PASTE whose click is not on the input area
// becomes MENU; COPY (a selection) and MENU are unchanged.
// No buffer to read means no input area: MENU (fails closed). `menuKey` is the
// event's shiftKey (decideContextMenuAction's first rule), `press` what the
// program does on this press itself (programPress), `highlighted` whether it
// drew something selected when the button went down (hasHighlight).
export function resolveContextMenuIntent(
  term: {
    getSelection: () => string
    modes?: { mouseTrackingMode?: string; bracketedPasteMode?: boolean }
    buffer?: {
      active: {
        baseY: number
        cursorY: number
        length: number
        getLine: (row: number) => { translateToString: (trimRight?: boolean) => string } | undefined
      }
    }
  },
  classicMode: boolean,
  clickRow: number | null,
  menuKey = false,
  press: ProgramPress = 'nothing',
  highlighted = false,
): { action: ContextMenuAction; mouseTracking: boolean; bracketedPaste: boolean } {
  const mouseTracking = isMouseTracking(term)
  const hasSelection = !!term.getSelection()
  let action = decideContextMenuAction({ hasSelection, classicMode, mouseTracking, menuKey, press, highlighted })
  if (action === 'paste') {
    const buf = term.buffer?.active
    // Bounded here: xterm's getLine on its ring can hand back a stale row for
    // an index past either end of the buffer.
    const readRow: BufferRowReader = (row) =>
      buf && row >= 0 && row < buf.length ? buf.getLine(row)?.translateToString(true) : undefined
    if (!buf || !isClickOnInputArea(clickRow, buf.baseY + buf.cursorY, readRow)) action = 'menu'
  }
  return {
    action,
    mouseTracking,
    bracketedPaste: !!term.modes?.bracketedPasteMode,
  }
}

// Should this mousedown be kept from xterm, so the selection survives for the
// contextmenu after it? Only for macOS's Ctrl+click (lib/pointer.ts), and only
// with a selection. Its mousedown is the LEFT button's, and xterm 6.0's
// selection acts on a left mousedown (SelectionService.handleMouseDown): a
// plain one starts a new selection, dropping the old, and a Shift one moves
// its end to the click. So a Ctrl+click never copied a selection, and a
// Shift+Ctrl+click could not keep one for the menu. xterm already leaves a
// selection alone on the right button's mousedown; TerminalView does the same
// for this gesture, in the capture phase, before xterm sees it. The gesture is
// checked before the selection is read.
export function mouseDownKeepsSelection(
  e: PointerGestureLike,
  term: { getSelection: () => string },
  platform?: string,
): boolean {
  return e.button === 0 && isContextMenuGesture(e, platform) && !!term.getSelection()
}

// Is this keystroke a terminal paste request? Ctrl+V (Win/Linux), Cmd+V (macOS),
// and Shift+Insert (the other long-standing terminal convention).
//
// Ctrl+Shift+V is deliberately included: some terminals use it as "paste as plain
// text", and users coming from them press it out of habit.
export function isPasteChord(e: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}): boolean {
  if (e.altKey) return false // Alt+V is CCC's image paste — never text.
  const key = e.key.toLowerCase()
  if (key === 'v' && (e.ctrlKey || e.metaKey)) return true
  if (e.key === 'Insert' && e.shiftKey && !e.ctrlKey && !e.metaKey) return true
  return false
}

// Is this keystroke a terminal COPY request? Ctrl+Shift+C — the conventional
// terminal copy chord, kept distinct from Ctrl+C so it cannot swallow SIGINT.
//
// Matched case-insensitively: with shift held Chromium reports 'C', but with caps
// lock also on it reports 'c'. The old inline check compared `e.key === 'C'`
// exactly, so copy silently stopped working under caps lock.
export function isCopyChord(e: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}): boolean {
  if (e.altKey || e.metaKey) return false
  return e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c'
}

// Should THIS TerminalView handle a paste chord itself, rather than leaving it to
// Chromium's native paste?
//
// Why CCC has to own the keybinding at all (#145): the native path pastes into the
// focused *editable element* — xterm's hidden helper textarea — so it silently does
// nothing whenever that textarea has lost DOM focus. An external tool that takes
// focus and synthesizes Ctrl+V (dictation, snippet expanders) hits that every time.
// Right-click paste always worked precisely because it reads the clipboard directly
// and never consults focus, so this makes Ctrl+V take the same route.
//
// The guards, in order, and why each one matters:
//   - `isActive`: EVERY session's TerminalView stays mounted (App.tsx renders them
//     with display:none), and the listener is on `document`. Without this, one
//     Ctrl+V pastes into every open session at once.
//   - `hasModalOpen`: a dialog is up; pasting into the terminal behind it is wrong.
//     Mirrors the existing focus-restore guard.
//   - `targetIsOrdinaryEditable`: focus is in a real input (CommandBar, settings,
//     rename) — leave Chromium's native paste alone so those keep working. xterm's
//     OWN textarea must not count as ordinary, or we'd never handle the common case.
export function shouldHandleTerminalPaste(opts: {
  isActive: boolean
  hasModalOpen: boolean
  targetIsOrdinaryEditable: boolean
}): boolean {
  if (!opts.isActive) return false
  if (opts.hasModalOpen) return false
  if (opts.targetIsOrdinaryEditable) return false
  return true
}

// Classifies the current focus target for shouldHandleTerminalPaste. An element is
// an "ordinary editable" if it accepts typed text AND is not the xterm helper
// textarea (xterm marks its own with class `xterm-helper-textarea`).
export function isOrdinaryEditable(el: {
  tagName?: string
  isContentEditable?: boolean
  classList?: { contains: (c: string) => boolean }
} | null): boolean {
  if (!el) return false
  if (el.classList?.contains('xterm-helper-textarea')) return false
  const tag = (el.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  return !!el.isContentEditable
}
