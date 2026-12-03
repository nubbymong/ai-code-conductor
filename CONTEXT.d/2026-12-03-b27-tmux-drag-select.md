## 2026-12-03 -- beta.27: a drag-select past the edge of an SSH Persistent tab scrolls tmux and copies every line it covered (planning #512)

Owner's report on 2.1.3-beta.25: selecting more text than the terminal shows, the drag does not
scroll up or down in an SSH Persistent tab; it does in a local tab. Premise OPEN at bf11cf586:
CCC keeps `mouse off` on its own tmux session (#546), so xterm does the selecting, but a tmux
client draws in xterm's alternate screen, which holds one screen and no scrollback. xterm's drag
past an edge (SelectionService `_dragScroll`) scrolls its own viewport, which there has nothing
to scroll, and pins the selection to the first or last row; tmux's history is reachable only
through copy-mode, which nothing brought on screen. A copy held the visible rows only. Local, bare
SSH and helper tabs write into the normal buffer and were never affected.

What changed (renderer only; nothing in src/main, ssh-tmux.ts or tmux-wheel.ts):

- **The wheel controller** (tmuxWheelScroll.ts) gains `stepFromDrag`, `leaveFromDrag`, read-only
  `isEnabled` / `inCopyMode` / `linesUp` / `busy`, and one drag listener told when the copy-mode
  belief is dropped from outside (typing, a reset, a disarm). The drag goes through the wheel's
  own queue, pacer and belief, so the two never disagree about where tmux is. The first up-step
  sends the entry key alone.
- **The drag** (new terminal/tmuxDragSelect.ts, a state machine with no xterm imports, and its
  installer): armed only where the #85 wheel is and while the remote app does not track the
  mouse. At the first edge crossing it sends the entry key and checks that the rows from the
  anchor up held still; then it takes the drag over from xterm (`select` ends xterm's drag),
  steps one key-batch at a time at least 100 ms apart, each redraw checked against its record of
  the lines (a unique shift of 1..N lines, row 0 and its `[n/m]` marker never compared or copied,
  blank rows no evidence, 0 = the top or bottom reached). A line is copied only once seen the
  same in two looks; a failed check stops the drag and drops the lines whose only evidence was a
  look in place. A moved screen at the entry sends the leave key and leaves the drag to xterm.
- **TerminalView**: every copy (the copy chord, right-click copy, the menu's Copy) and every
  "is anything selected" reads one `selectionText()`; a wheel notch mid-drag is consumed; the drag
  goes with the terminal. A selection change CCC did not make (a click, typing, a resize) drops
  the stitched selection.

Not shown and not claimable until a live host shows it (the test VM was off; no ssh was run):
tmux's real copy-mode redraw shape, that the view holds still while claude writes, step pacing
at escape-time 500, and an end-to-end copy compared with `tmux capture-pane`. The unit suites
model the redraw the diagnosis expects; a redraw of any other shape stops the drag instead of
being copied. Known limit: the topmost history line, under the marker at the very top, is not
copied.
