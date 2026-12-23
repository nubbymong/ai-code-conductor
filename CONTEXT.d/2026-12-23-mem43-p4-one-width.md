## 2026-12-23 -- One rule gives every tab its width (MEM43, pull request 4, #848)

- `src/renderer/components/terminal/terminalSize.ts` is the only place of the
  window that tells main a size (`send`) and, beside `SetupDialog`, the only one
  that calls the FitAddon. A tab's columns come from the row that holds the
  column of tabs and the right panel (`App.tsx`), less the panel that tab has
  (`lib/githubPanelWidth.ts`, which `GitHubPanel` draws by), less what one
  terminal on screen measured: rim, `.xterm` padding, scroll bar and cell. The
  cell is measured again only when the font, the scale or the renderer changes.
- The tab on screen fits 80 ms after the last change, or, when the window's own
  size changes, once `window:settled` answers. A tab shown keeps its columns and
  takes its own rows. Every other started tab takes the rule's columns 1 s after
  the width has held, one in each idle step, and only with a measure of its own
  font and scale.
- Order, one for a tab on screen, a hidden one and a replay at a holder's size:
  queued output written, xterm says it has parsed all it was given (also what was
  written while that was waited for), then the size, then main, then what was
  held back. No word within 500 ms: the size is taken all the same, one console
  line per terminal.
- Gone: the view's own ResizeObserver, its last sent size, the replay's own fit,
  `coveredPane`'s shown sizes and the sizes the restore run handed to a start.
  The restore run now only waits until the rule has its first measure. What the
  earlier work of this beta did is kept: a restart of a hidden tab starts at
  once, and a kept card shows its last status.
- `pty-integrity-monitor` judges a width desync only on the renderer's report:
  a size just applied is always newer than the last report.
- For the update work that follows: `terminalSize.followNow()` gives every tab
  off screen the rule's columns now, one in each idle step, and `columnsFor(id)`
  says what they will be. Both need the first measure (`measured`/`onMeasured`).
- CI: `terminal-memory` no longer visits the tabs off screen, and has a second
  check of the sizes given at a restart, at a page zoom of 1.25 and at a tab
  shown; `window-screen` records and bounds the widths a change of screen gives.
- Left for pull request 5: the reader of earlier lines, 1,000 lines kept by a
  terminal, main's copy of a session's output.

ADR-009 note. Touches the renderer's terminal sizing and output queue and one
line of a main-process counter; no IPC, preload, argv or credential path
changes. What an attacker should try: output that keeps a size from ever being
given (the wait has a 500 ms cap); a session told a width no pane has (two tabs
shown in quick turns, a hidden tab with a panel open, a restart under a pane in
front, a font change, a replay, a closed view in the middle of a nudge); a
redraw of many sessions at once read as activity or as a question.
