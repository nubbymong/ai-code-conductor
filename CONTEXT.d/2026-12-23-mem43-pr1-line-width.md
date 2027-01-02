## 2026-12-23 -- A narrowed terminal holds its lines at the width it has (#848, first part)

- xterm.js 6.0.0 keeps a line's buffer after a narrowing and only looks at less
  of it (it copies down only past twice too big). A full terminal writes every
  later line into a recycled old line's buffer, so nothing freed the wide ones:
  a window widened once stayed that wide in memory until the tab closed. In the
  unit test (10,000 lines of scrollback and 30 rows at 120 columns) the lines
  take 14,443,200 bytes and held 22,146,240 after one round to 200 and back.
- `src/renderer/components/terminal/lineStorage.ts`, kept on every tab's
  terminal when it is made: 1 s after the columns last changed it takes the
  buffer's lines and copies each wider one down, once, in idle steps of at most
  250 lines or 4 ms. It holds the lines and not their places: in a full buffer
  every printed line moves the others one place, and a walk by place took a
  pass that met only read lines for the end, leaving thousands wide.
- It reads two private members of xterm (a line view's `_line` and that line's
  `_data`), in that file only. A line of another shape ends it for that terminal,
  said once in the log, and the terminal works as before. The unit test runs
  against the shipped `@xterm/xterm`: a renamed member or a new cell size turns
  it red, and so does its premise if xterm comes to free the buffers itself.
- New CI job `terminal-memory` (windows-2025 and macos-15), only on a dispatch
  with `terminal_memory`: the built app, three plain terminals filled past what
  they keep, ten rounds of wide and narrow. Judged: the window's typed-array
  bytes after forced collections, after round 1 and round 10, against 15 percent
  of what the wide lines would take.
- ADR-009 note: no preload, IPC handler, tool server, launch argument,
  credential or updater code. The memory mend is in the window alone: it replaces
  one field of an xterm line with a copy of the same numbers and sets one
  attribute on the terminal's element; it reads none of a line's text. To attack:
  program output that makes the walk miss lines or never end (output faster than
  the walk, the scrollback cleared in the middle, a storm of resizes). The job
  has read-only permissions, no secrets and actions pinned by commit. One change
  in the main process: the start's proof of the CONFIG folder's rights now hands
  back its promise, because its two tests raced it; what it does, and when, is
  unchanged.
- Left for the next parts of #848: the terminals' graphics, the window's return
  to its own screen, one width for every tab, and 1,000 lines kept in the window
  with the older ones read back.
