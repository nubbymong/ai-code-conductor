## 2026-12-23 -- A terminal keeps 1,000 lines, and the earlier ones are read back (#848)

Fifth part of the window's memory plan. The second part (graphics) is not in it.

- A terminal in the window keeps 1,000 lines. Main keeps the newest 2 MiB of the text each terminal was sent, in
  memory only, and scrolling near the top draws it again in a second, read-only terminal laid over the live one
  (ADR-070).
- A replay after a gap is sent whole. The counting of its rows is deleted, in a commit of its own.
- One behaviour is not the same: on the console built into Windows the first screen after the line about earlier
  output can have a row out of place. There is no search in the terminal, before or after.
- The memory readings come from the terminal_memory job.

ADR-009 note. Touches IPC and preload.
- `pty:earlier` (new): the window sends a terminal id, checked as the other terminal doors check it; main answers only
  the app's own window, in parts on `pty:earlier:<id>` and then one end word. It is the text that window was sent.
- `pty:resize`: one more value, `true` for the shorter size of a repaint nudge only; read by the copy alone.
- Main holds text of the user's: 2 MiB a terminal, 64 MiB in all, released with the tab, never on disk or in a log.
- To try: an id the window has no tab for; output made to flood the copy; output that, drawn a second time, asks the
  terminal something or writes the clipboard; a link in an earlier line; a press over the earlier lines while a
  program uses the mouse.
