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
- **The invariant, in every phase.** A copy never takes a line whose row on the screen, read at
  the moment of the copy, shows other text than was checked. It holds whatever the phase (nothing
  pressed, pressed, entering, owned while stepping, held on the live screen, let go before the
  selection settled, settled, frozen by a failed check) and whether or not the write that changed
  the row has been looked at yet: a copy reads the screen itself and cuts at the first checked
  line, from the anchor outward, whose row on screen no longer shows its checked text. It can only
  be shorter than what was checked, or empty. Where CCC holds no selection (nothing pressed,
  pressed, entering) a copy is xterm's own, read from its buffer. Compared exactly: each checked
  line that is on the screen against its row at the record's view (a line scrolled off cannot be
  read again and stays as checked); row 0 while tmux is in copy-mode only left of its `[n/m]`
  marker, and a row 0 with no marker to be found is not taken; a screen of another size, or a copy
  none of whose lines is on the screen, is empty. While a step is out (tmux still drawing its
  redraw), the screen has moved past the record, and a copy is empty or short until the step is
  accepted (at most 1.5 s at the top or bottom of the history).
- **The highlight is the copy, once the look has run.** When the drag ends (the button let go with
  every line checked, or a check failed) the screen is read again: a row that no longer shows its
  recorded text leaves the copy, and the highlight is drawn again over exactly what a copy takes.
  When none of that can be shown, the selection goes: nothing highlighted, nothing copied. Typing,
  a reset, a disarm, a wheel notch that scrolls tmux, and a terminal resize also let the stitched
  selection go, because tmux's view moves under it. Not claimed: that the highlight is always the
  copy. Until the drag has ended it follows the pointer over lines not yet checked, and between a
  write and the look xterm keeps it on the same cells, so for up to 60 ms of quiet (240 ms under
  steady output) it can cover a row that now shows other text; a copy in that time is cut by the
  screen and never takes the row.
- **After the drag the screen is still looked at.** A selection that ends on the live screen (a
  drag down past the bottom, where tmux leaves copy-mode) sits under rows the remote app redraws
  in place (a spinner, a timer, a reply drawn again), and xterm keeps its highlight on the same
  cells without a selection change. Each write wakes one look, after SETTLE_MS of quiet (at
  the latest MAX_WAIT_MS after the first unread write); a copy of an ended selection runs that
  look first when a write has landed since, so the highlight and the copy lose the row together,
  and a copy before the drag has ended only reads (record and highlight are the look's to
  change). The look is the one that ended the drag: it reads, sends no key and runs on no
  repeating timer. A row that no longer shows its recorded text leaves both the highlight and the
  copy for good (it stays out if the text returns); a line feed that scrolls the screen moves
  every row under the record, so the selection goes. In copy-mode the view holds still and the
  look changes nothing. Shown with the suites' tmux models (a unit model and real xterm in
  jsdom), not on a host.
- **A left press the drag does not take** (alt for a column select, shift to extend, a fourth
  click) lets CCC's held selection go at once. xterm announces no selection
  change before the button is up, so a look that ran meanwhile would have drawn CCC's selection
  over the user's own drag and cut it off. Shown on xterm in jsdom (a write and the quiet after such a
  press change no selection); a right press leaves the selection alone, so right-click still copies it.
- **TerminalView**: every copy route reads one `selectionText()` while CCC holds a stitched
  selection, and so does every "is anything selected"; a wheel notch mid-drag is consumed; the
  drag goes with the terminal. A selection change CCC did not make (a click, typing) drops the
  stitched selection. A right-click on the input area when a copy's read let a held selection go
  opens the menu instead of pasting the clipboard blind into claude's input.
- **Every route a copy can leave the terminal by** (Windows, macOS, Linux), each with a test:
  the copy chord (Ctrl+Shift+C; `isCopyChord`), right-click copy, the right-click menu's Copy and
  its "has a selection" read all go through `selectionText()`. The native `copy` event does not
  come from those: macOS Cmd+C is not the copy chord (`isCopyChord` rejects the meta key, and
  xterm's Keyboard.ts passes it on, handling only Cmd+A), so it reaches the Edit menu's
  `{ role: 'copy' }` (`src/main/app-menu.ts`), which fires a DOM `copy` event; Edit > Copy does the
  same on every platform; Ctrl+Insert (Windows, Linux) and Ctrl+C where CCC does not claim it (a
  modal is open) are Chromium's own copy. xterm answers that event from ITS selection
  (CoreBrowserTerminal's `copy` listener on `term.element`, then `copyHandler`), and while CCC
  holds a stitched selection that is only the highlighted rows on screen, plus any row redrawn
  since the last look: the pre-#512 copy, on a route the invariant above did not cover. Shown on
  real xterm in jsdom (the suite's control asserts xterm alone answers with the visible rows,
  and with a row redrawn before the look, with the new text). Now a capture-phase `copy` listener
  on the terminal's container (`answerHeldCopy`, `utils/terminalInput.ts`) claims the event
  before xterm's listener while the drag-select holds a selection, and writes `selectionText()`
  (empty when its read lets the selection go: a short copy, never an unchecked one). With nothing
  held the event is xterm's, as before. Not a route, shown by test: xterm's own right-click
  handler (it puts its selection in the helper textarea and selects it, ready for a native Copy
  or Cut) never runs, because CCC's `contextmenu` handler claims the event first, so Cut has
  nothing of the terminal's to take. Searched in `src` and absent: copy on select, OSC 52
  clipboard writes (no handler, no ClipboardAddon), and any IPC, preload or Conductor tool that
  reads the terminal's selection (only TerminalView, the copy keybinding and the drag-select
  read it). Not run on a Mac: the chain from Cmd+C through the Edit menu to the `copy` event is
  read from Electron's menu role, xterm's Keyboard.ts and CoreBrowserTerminal.ts, and the
  `copy` event itself is shown only as a dispatched event in jsdom.

Review rounds (same day): a failed check had left a highlight wider than the copy, a multi-key
step took its first key's shift as the whole step, the anchor did not follow output, row 0 was
kept from one look, and five guards had no test that failed without them. All fixed as above;
every new guard has a test that goes red under its mutant. The first recheck found a selection
that ended on the live screen read once, on release, and never again; the second found the same
fault class in the phases before the end (the button still held on the live screen, a release
before the last lines had their second look). The last round stopped fixing it window by window:
a copy reads the screen in every phase, and one table test runs every phase against every kind of
redraw (a row redrawn in place, a line feed, a full repaint, a redraw in pieces). The recheck after
it found a copy route of a different kind that never called `selectionText()`: the native `copy`
event (macOS Cmd+C, Edit > Copy), which xterm answered from its own selection. Every route is now
listed above, each with a test.

Not shown and not claimable until a live host shows it (the test VM was off; no ssh was run):
tmux's real copy-mode redraw shape; how far apart the redraws of the 2 or 3 keys of one step
land; that output scrolls the pane in a way an xterm marker follows (line feeds or inserted and
deleted lines, not a full repaint); the `[n/m]` marker format and that it reaches the very last
cell of row 0; the 60 ms quiet and 1.5 s step waits against real latency; that the view holds
still while claude writes; step pacing at escape-time 500; claude redrawing the live screen
after a down-drag has settled (the highlight and the copy lose the redrawn rows together, and a
scroll lets the selection go); and an end-to-end copy compared with `tmux capture-pane`. The unit
suites model the redraw the diagnosis expects; a redraw of any other shape stops the drag instead
of being copied. Known limits: the topmost history line, under the marker at the very top, is
not copied; a copy taken while a step is out (up to 1.5 s after the last step at the top or
bottom of the history) is empty or short; a copy can be shorter than the highlight, never
different from the screen; a wheel notch after a drag lets the stitched selection go rather than
following it; a row redrawn under an ended selection stays out of it for good, even if its text
returns.
