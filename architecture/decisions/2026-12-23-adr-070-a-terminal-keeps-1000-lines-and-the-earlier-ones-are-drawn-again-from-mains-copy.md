# ADR-070: A terminal keeps 1,000 lines, and the earlier ones are drawn again from main's copy of what it was sent

- Status: Accepted (2.1.3-beta.43, issue #848)
- Date: 2026-12-23
- Related: ADR-009 (adversarial review), ADR-045 (the harness contract), ADR-050 (one session contract), ADR-067 (the
  list of differences between a session on another machine and a local one), `docs/remote/helper-protocol.md` section 11

## Context

A terminal's lines cost about 12 bytes a cell in the app's window. With 10,000 lines a terminal, one full terminal is
tens of megabytes, and every open tab holds its own. Few of those lines are ever read again, but a user who scrolls up
for one must find it.

## Decision

1. **The window's terminal keeps 1,000 lines** (`TERMINAL_SCROLLBACK_LINES`).
2. **Main keeps the newest 2 MiB of the text each terminal was sent** (`src/main/session-copy.ts`), taken at the one
   door all output goes through, with the size the window's terminal had when it drew it. It is text of the user's: it
   lives in memory only, is bounded for one terminal (2 MiB), for all of them (64 MiB) and in widths (8), is on the
   tab's record in the session directory, is released with the tab, and is never written to a file or a log.
3. **The window asks for it by the tab's id** (`pty:earlier`) when a tab is scrolled near its top. It is sent in parts
   on the same road as the output, so it ends exactly where the output that follows starts.
4. **A second, read-only terminal draws it** (`terminalReader.ts`, up to 10,000 lines) and is laid over the live one at
   the same place. It takes no mouse mode, clipboard write or query from the text it draws, and sends nothing. There
   is one at most in the window. The live terminal is never cleared or filled from the front.
5. **A replay after a gap is sent whole.** The window keeps what it keeps, and the copy holds what was sent. The row
   counting that cut it is gone.
6. **`pty:resize` carries one more value**, true for the shorter size of a repaint nudge, so the copy does not take a
   nudge for a size of the terminal.

It is one path for every tab: every assistant and a plain shell, on this computer and on another, with a session helper
or without one. Nothing in it asks which.

## Why not

- **Ask the session helper for its own copy each time.** It needs a new request and capability, a second way for older
  helpers and for terminals with no helper, and waits on a slow line.
- **Put the earlier lines in front of the live terminal.** xterm.js gives no public way; filling a new terminal in its
  place loses the program's modes and shows a flash.
- **A setting for the number of lines.** The default is what nearly everyone has.

## Consequences

- Main holds up to 2 MiB a terminal; the window holds far less for each.
- Lines older than 2 MiB of output, or past 10,000 lines, are not in the terminal. The row Earlier in this conversation
  opens the tab's Transcripts, where there are any.
- A take-over after a gap draws up to 2 MiB. On the console built into Windows the first screen after the line about
  earlier output can have a row out of place, as nobody knows where that console's cursor was at that byte.
- The tests that hold it: `tests/unit/main/session-copy.test.ts`, `tests/unit/main/pty-earlier.test.ts`,
  `tests/unit/renderer/terminal-reader.test.ts`, `tests/unit/renderer/terminalview-earlier-lines.test.tsx`, and in the
  built app `tests/e2e/terminal-memory.spec.ts` and case E21 of `tests/e2e/remote-app-machine.spec.ts`.
