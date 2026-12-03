## 2026-12-03 -- beta.27: a drag-select past the edge of an SSH Persistent tab scrolls the session's history, and a copy takes the lines it scrolled over (planning #512)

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
  belief is dropped from outside (typing, a reset, a disarm) and when a wheel notch sends tmux a
  scroll. The drag goes through the wheel's own queue, pacer and belief, so the two never
  disagree about where tmux is. The first up-step sends the entry key alone.
- **The drag** (new terminal/tmuxDragSelect.ts, a state machine with no xterm imports, and its
  installer): armed only where the #85 wheel is, while the remote app does not track the mouse,
  and while xterm shows its alternate screen (in the normal buffer xterm's own drag-scroll
  works). At the first edge crossing it waits for a quiet screen (nothing written for 60 ms),
  follows the pressed line through any output that scrolled it since the press (an xterm
  marker; a pressed line gone from the screen leaves the drag to xterm), sends the entry key and
  checks that the rows from the anchor up held still. Row 0 from before the entry is kept only
  when the part tmux's `[n/m]` marker leaves uncovered still shows it. Then it takes the drag
  over from xterm (`select` ends xterm's drag) and steps one key-batch at a time at least 100 ms
  apart. A step of N lines is accepted at once only when exactly N fits, and nothing else does;
  a shorter unique shift is accepted only once the 1.5 s step wait runs out (the top or bottom of
  the history); a redraw that two distances fit, or none, stops the drag. Blank rows are no
  evidence. A line is copied only once seen the same in two looks, and a copy runs from the
  anchor outward to the first line that was not.
- **The highlight is the copy.** When the drag ends (the button let go with every line checked,
  or a check failed) the screen is read again: a row that no longer shows its recorded text
  leaves the copy, and the highlight is drawn again over exactly what a copy takes. When none of
  that can be shown, the selection goes: nothing highlighted, nothing copied. Typing, a reset, a
  disarm, a wheel notch that scrolls tmux, and a terminal resize also let the stitched selection
  go, because tmux's view moves under it.
- **After the drag the screen is still looked at.** A selection that ends on the live screen (a
  drag down past the bottom, where tmux leaves copy-mode) sits under rows the remote app redraws
  in place (a spinner, a timer, a reply drawn again), and xterm keeps its highlight on the same
  cells without a selection change. Each write now wakes one look, after SETTLE_MS of quiet (at
  the latest MAX_WAIT_MS after the first unread write); a copy reads the screen first when a
  write has landed since. The look is the one that ended the drag: it reads, sends no key and
  runs on no repeating timer. A row that no longer shows its recorded text leaves both the
  highlight and the copy for good (it stays out if the text returns); a line feed that scrolls
  the screen moves every row under the record, so the selection goes. This covers the ended
  states a drag has: let go with every line checked, and a failed check. In copy-mode the view
  holds still and the look changes nothing. Shown with the suites' tmux models (a unit model and
  real xterm in jsdom), not on a host.
- **TerminalView**: every copy (the copy chord, right-click copy, the menu's Copy) and every
  "is anything selected" reads one `selectionText()`; a wheel notch mid-drag is consumed; the drag
  goes with the terminal. A selection change CCC did not make (a click, typing) drops the
  stitched selection.

Review round (same day): a failed check had left a highlight wider than the copy, a multi-key
step took its first key's shift as the whole step, the anchor did not follow output, row 0 was
kept from one look, and five guards had no test that failed without them. All fixed as above;
every new guard has a test that goes red under its mutant. The recheck found one more: a
selection that ended on the live screen was read once, on release, and never again, so a row
claude redrew in place afterwards stayed in the copy while the highlight showed the new text.
The same held for a drag ended by a failed check on the live screen. Fixed by the look above.

Not shown and not claimable until a live host shows it (the test VM was off; no ssh was run):
tmux's real copy-mode redraw shape; how far apart the redraws of the 2 or 3 keys of one step
land; that output scrolls the pane in a way an xterm marker follows (line feeds or inserted and
deleted lines, not a full repaint); the `[n/m]` marker format; the 60 ms quiet and 1.5 s step
waits against real latency; that the view holds still while claude writes; step pacing at
escape-time 500; claude redrawing the live screen after a down-drag has settled (the highlight
and the copy lose the redrawn rows together, and a scroll lets the selection go); and an
end-to-end copy compared with `tmux capture-pane`. The unit suites model
the redraw the diagnosis expects; a redraw of any other shape stops the drag instead of being
copied. Known limits: the topmost history line, under the marker at the very top, is not copied;
a copy taken while the button is still held, or before the last lines have their second look,
may be shorter than the highlight (never different text; once the drag has ended a copy reads
the screen first); a wheel notch after a drag lets the stitched selection go rather than
following it; a row redrawn under an ended selection stays out of it for good, even if its text
returns.
