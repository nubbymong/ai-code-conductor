## 2026-12-02 -- A right-click pastes only on the input line

aicc_planning#497, for 2.1.3-beta.25. Owner report: with Classic terminal copy/paste on (the
default), a right-click anywhere in a terminal with nothing selected pasted the clipboard into
the prompt, the top right corner of the pane included. Owner direction: right-click paste
works as is, only the area that counts is wrong.

- **Cause confirmed** on the beta.25 aggregate base: the `contextmenu` listener sits on the
  whole xterm host div (padding included) in the capture phase, and
  `resolveContextMenuIntent` (`src/renderer/utils/terminalInput.ts`) read only the
  selection, classic mode and mouse tracking. Where the click landed was never an input,
  and `term.paste` lands at the cursor whatever row was clicked.
- **Fix.** The paste itself is unchanged (same clipboard read, sanitiser, `term.paste`, the
  multi-line and post-await mouse-tracking menu fallbacks, the link menu, selection copies).
  Only where a blind paste is allowed changes. `contextMenuClickRow` maps the click to a
  buffer row the way xterm maps a mouse event (the `.xterm-screen` box, one row per
  `height / rows` pixels, plus `viewportY`); a click outside the screen (the padding, the
  scrollbar strip) or on xterm's scrollbar has no row. `isClickOnInputArea` (pure: click
  row, cursor row, row reader) says whether that row is the input area: the cursor's row,
  plus, when both a border row above and one below lie within 12 rows of the cursor, every
  row from the one to the other inclusive. A border row is a trimmed run of box-drawing
  horizontals (light, heavy, dashed, double) with an optional corner at either end. A border
  on one side only is not a box, so a plain shell's input area is its cursor's row.
  `resolveContextMenuIntent` now takes the click row and turns a paste off the input area
  into the menu; no buffer to read is the menu too. Rows past either end of the buffer are
  never read (xterm's `getLine` on its ring can return a stale row there).
- **Claude Code's cursor.** The model assumes the terminal's cursor sits on the prompt row,
  between the two rules. The recorded Claude Code 2.1.328 screen in
  `tests/unit/renderer/console-repaint-cc-streams.ts` (g-ccmain-grow, baseY 4, cursor
  [2, 6]) has it there. A Codex composer drawn without box borders gets its cursor's row
  only; its other draft rows open the menu.
- **Text.** The Settings help line for Classic terminal copy/paste and a new paragraph in
  the Feature Guide's Useful shortcuts section say a right-click on the input line pastes and
  anywhere else opens the menu. No tip mentioned right-click paste.
- **Tests.** `tests/unit/renderer/terminal-input.test.ts` (border rows, the input area for a
  Claude Code screen, a full box, a plain shell, a one-sided border, the 12-row bound, the
  click-to-row mapping and its outside cases, the scrollbar, the resolver's buffer wiring),
  `tests/unit/renderer/terminalview-right-click-area.test.tsx` (the real TerminalView: the
  prompt row and a box border paste; the top right, the footer and the host padding open the
  menu and paste nothing), `tests/unit/shared/app-knowledge.test.ts` (both texts). Each was
  run red with its source change put back: 21 mutants of `terminalInput.ts`, the whole
  change reverted and the cursor row passed instead of the clicked row in TerminalView, and
  the old Feature Guide and Settings text.
