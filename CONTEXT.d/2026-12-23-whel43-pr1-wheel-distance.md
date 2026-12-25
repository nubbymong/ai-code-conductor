## 2026-12-23 -- The wheel moves a Codex session as far as a Claude Code one (#874, lane WHEL43 PR 1)

Why: from 0.157.1 Codex draws its own fullscreen conversation and tracks the
mouse. xterm.js sends one report for a wheel event, whatever its size. Codex
0.157.1 to 0.161.0 move three rows for a report, about a notch of the
terminal's own history. From 0.162.0 Codex moves one row for a report (times
`tui.mouse_scroll_speed`, new there), so a notch moved one row where the
terminal's own history moves about three.

What changed:

- A renderer package may state `wheelScroll`: the rows its screen moves for one
  report, and from which version that holds. Codex: one row, from 0.162.0.
  Claude Code states none.
- While the program tracks the mouse, the terminal sends as many reports as its
  own scroll of the same event would move rows (50 px a notch over the cell
  height), in two writes: xterm's own report, then the rest (more for a fast
  flick, each of whole reports and no longer than main sends unchunked)
  (`components/terminal/wheelReports.ts`). A part of a row is kept for the next
  event and dropped when the wheel turns; one event sends at most a screenful.
- Shift, Ctrl and Alt with the wheel, a plain terminal, the partner terminal,
  a Codex before 0.162.0 and every program in another tab are unchanged. The
  rule is per tab: a program that Codex itself opens in its tab and that tracks
  the mouse, such as an editor, is given the same reports as Codex.
- The version is the one the app has for the session: read at the launch here,
  and on another machine the one that machine's last Check read; a kept session
  keeps what its tab had. Where there is none, Codex is taken to move one row,
  so such a tab running 0.157.1 to 0.161.0 goes about three times as far as
  before. Codex's own `tui.mouse_scroll_speed` still multiplies; the app
  neither reads nor writes it.
- ADR-045: how a terminal feels is part of what a harness answers for, held by
  `tests/unit/architecture/terminal-feel.test.ts`.

Known cost: the app cannot tell which part of Codex's screen is under the
pointer. Codex's other scrolling areas move their own amount for a report (read
at rust-v0.179.0: the composer when its text is taller than its box, its
warnings view and a side panel move three rows, a side list one entry), and
they are now given as many reports as the conversation, so a notch there goes
about three times as far as before. There is no small way to tell them apart,
and the conversation is what #874 is about.

Not read: how far Claude Code's own fullscreen (classic copy and paste off)
moves for one report. Its documentation gives no number (the speed follows its
own setting, how fast the wheel turns and the terminal it takes this to be),
so its package states none.

Left for PR 2 (#875): every terminal setting says which assistants it reaches,
and the wording of the copy and paste setting.
