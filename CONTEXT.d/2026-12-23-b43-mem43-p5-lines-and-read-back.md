## 2026-12-23 -- A terminal keeps 1,000 lines, and the earlier ones are read back (#848)

Fifth part of the window's memory plan. The second part (graphics) is not in it.

- A terminal in the window keeps 1,000 lines. Main keeps the newest 8 MiB of the text each terminal was sent, in
  memory only, its full blocks packed; scrolling near the top draws the newest 2 MiB of it in a second, read-only
  terminal laid over the live one, and reaching the top of that draws the whole copy (ADR-071).
- Only the person asks for the earlier lines (their wheel, Shift+Page Up, the scroll bar or a drag), heard in one
  place; output, a trimmed line and a size never do.
- A replay after a gap is sent whole. The counting of its rows is deleted, in a commit of its own.
- Three behaviours are not the same: the reach is in bytes as well as lines (a working session some hours, plain
  output 10,000 lines; Transcripts holds the rest); on the console built into Windows the first screen after the line
  about earlier output can have a row out of place; after attaching again to a session that fell behind, that line can
  be written on a full-screen program's own screen and is gone when the program leaves it (the test 'attached again
  after falling behind' no longer asserts the normal screen). There is no search in the terminal, before or after.
- The memory readings come from the terminal_memory job.

ADR-009 note. Touches IPC and preload.
- `pty:earlier` (new): the window sends a terminal id, checked as the other terminal doors check it, and `true` when it
  asks for the whole copy (read as `=== true`); main answers only the app's own window, in parts on
  `pty:earlier:<id>` and then one end word. It is the text that window was sent.
- `pty:resize`: one more value, `true` for the shorter size of a repaint nudge only; read by the copy alone.
- `pty:kill`: one more reason, `'stop'` (the sandbox setup's Stop), read as exactly that; a close that keeps the copy.
- Main holds text of the user's: 8 MiB a terminal, 64 MiB of memory in all, released with the tab, never on disk or
  in a log.
- To try: an id the window has no tab for; output made to flood the copy or to pack badly; output that, drawn a second
  time, asks the terminal something or writes the clipboard; a link in an earlier line; a press over the earlier lines
  while a program uses the mouse.
