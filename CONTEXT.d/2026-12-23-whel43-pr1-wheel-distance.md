## 2026-12-23 -- The wheel moves a Codex session as far as a Claude Code one (#874, lane WHEL43 PR 1)

Why: from 0.157.1 Codex draws its own fullscreen conversation and tracks the
mouse. xterm.js sends one report for a wheel event, whatever its size, and
Codex moves one row for each, so a notch moved one row where the terminal's own
history moves about three.

What changed:

- A renderer package may state `wheelScroll`: the rows its screen moves for one
  report, and from which version it draws that screen. Codex: one row, from
  0.157.1. Claude Code states none.
- While the program tracks the mouse, the terminal sends as many reports as its
  own scroll of the same event would move rows (50 px a notch over the cell
  height), in two writes: xterm's own report, then the rest (more for a fast
  flick, each of whole reports and no longer than main sends unchunked)
  (`components/terminal/wheelReports.ts`). A part of a row is kept for the next
  event and dropped when the wheel turns; one event sends at most a screenful.
- Shift, Ctrl and Alt with the wheel, a plain terminal, the partner terminal,
  an older Codex and every other program that tracks the mouse are unchanged.
  A session whose version the app has not read (another machine, or a tab kept
  over an update) is taken to draw its screen. Codex's own
  `tui.mouse_scroll_speed` still multiplies; the app neither reads nor writes it.
- ADR-045: how a terminal feels is part of what a harness answers for, held by
  `tests/unit/architecture/terminal-feel.test.ts`.

Open: the app cannot tell which part of Codex's screen is under the pointer.
Codex's other scrolling panes move their own amount for a report (read at
rust-v0.179.0: the composer when its text is taller than its box, its warnings
view and a side panel move three rows, a side list one entry), and they are
now given as many reports as the conversation, so a notch there goes about
three times as far as before.

Not read: how far Claude Code's own fullscreen (classic copy and paste off)
moves for one report. Its documentation gives no number (the speed follows its
own setting, how fast the wheel turns and the terminal it takes this to be),
so its package states none.

Left for PR 2 (#875): every terminal setting says which assistants it reaches,
and the wording of the copy and paste setting.
