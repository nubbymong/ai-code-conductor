# ADR-071: A terminal keeps 1,000 lines, and the earlier ones are drawn again from main's copy of what it was sent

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
2. **Main keeps the newest 8 MiB of the text each terminal was sent** (`src/main/session-copy.ts`), taken at the one
   door all output goes through, with the size the window's terminal had when it drew it. It is text of the user's: it
   lives in memory only, is bounded for one terminal (8 MiB of text), for all of them (64 MiB of memory really held)
   and in widths (8), is on the tab's record in the session directory, is released with the tab (it is kept when the
   program ends, at a Restart and at the sandbox setup's Stop, whose tab stays), and is never written to a file or a
   log. A block of it that is full or closed is packed with deflate off the main thread; the plain text stays until
   the packed form is there.
3. **The window asks for it by the tab's id** (`pty:earlier`) when the person takes a tab's view near its top: their
   wheel, Shift+Page Up, the scroll bar or a drag, heard in one place (`personScroll.ts`). Output that scrolls, a line
   trimmed and a size change move a view too and never ask; a tab shown again takes up a reading dropped while it was
   away. It is sent in parts on the same road as the output, so it ends exactly where the output that follows starts.
   The first question is answered with the newest 2 MiB; a question that passes `true` (and nothing else is read as it)
   with the whole copy.
4. **A second, read-only terminal draws it** (`terminalReader.ts`, up to 10,000 lines) and is laid over the live one at
   the same place, seen only once its view is where the live one's was. Reaching its top while the copy has more draws
   the whole copy in its place, the line being looked at where it was; a copy that by then holds less than the reader on
   view is let go of, and the reader stays. Where the newest part holds nothing older than the live terminal does (a
   working row drawn again and again fills it), the whole copy is read at once; where that holds nothing older either
   and has dropped text, the live terminal's top says so (the row to Transcripts, or the line about earlier output),
   until a new answer says otherwise. It takes no mouse mode, clipboard write or query from the text it draws, and sends
   nothing. One is on view in the window at most (a second exists while it is drawn to take its place), none for a tab
   that is not on screen. While a mouse button is held it goes on being drawn, unseen; it is given up only past about 16
   million characters waiting. The live terminal is never cleared or filled from the front.
5. **A replay after a gap is sent whole.** The window keeps what it keeps, and the copy holds what was sent. The row
   counting that cut it is gone.
6. **`pty:resize` carries one more value**, true for the shorter size of a repaint nudge, so the copy does not take a
   nudge for a size of the terminal.

It is one path for every tab: every assistant and a plain shell, on this computer and on another, with a session helper
or without one. Nothing in it asks which.

## How far it reaches

Measured with a real Claude Code 2.1.357 session on a stand-in model (245 by 73, the console the app ships):

- A turn that only shows its working row sends about 600 bytes a second, whatever the number of lines: 8 MiB are some
  hours of such work (2 MiB, about one).
- A reply streamed at 8 lines a second costs about 210 bytes a line: 8 MiB are about 40,000 lines.
- Deflate in blocks of 64 KiB makes it 13 to 21 times smaller, at about 1 ms a block; unpacking a full 8 MiB takes
  about 30 ms in main; 12 MiB of it are drawn in 3 to 6 s, no 64 KiB piece over 28 ms.

So a working session reaches back some hours, plain output 10,000 lines (the reader's), and the tab's Transcripts hold
the rest.

## Why not

- **Ask the session helper for its own copy each time.** It needs a new request and capability, a second way for older
  helpers and for terminals with no helper, and waits on a slow line.
- **Put the earlier lines in front of the live terminal.** xterm.js gives no public way; filling a new terminal in its
  place loses the program's modes and shows a flash.
- **A setting for the number of lines.** The default is what nearly everyone has.
- **One read of the whole copy every time.** The first scroll up would wait some seconds on a long session.

## Readings

From the `terminal_memory` job of this change's CI (run 51356234025; terminals of 140 columns; where the reader is
read, without the GPU):

| | Windows | macOS |
|---|---|---|
| Typed arrays of one full terminal of 1,000 lines | 1.9 MB | 1.9 MB |
| Of twelve | 22.3 MB | 22.5 MB |
| A reader of about 5,000 lines on view, and what is left once it is let go of | 7.4 MB, 0.0 MB | 7.4 MB, 0.0 MB |
| The whole of a full copy on view | 19.8 MB | 22.1 MB |
| The newest 2 MiB drawn, and the page's longest task | 0.8 s, 105 ms | 1.2 s, 79 ms |
| The whole copy drawn, and the page's longest task | 2.6 s, 149 ms | 5.4 s, 76 ms |

10,000 lines of the same width would be about 16.8 MB a terminal and 202 MB for twelve (12 bytes a cell). The job
fails over 200 ms. The long tasks move with the runner and with how many colours a screen has. Without the GPU, the
frame that lays the reader over the terminal costs about twice a normal paint of that screen: with a colour of its own
for every cell it was up to 285 ms on macOS, over the bound, while the terminal's own paints of it were 105 to 126 ms.
So the check prints a new colour every two cells.

## Consequences

- Main holds up to 8 MiB of text a terminal, most of it packed (a few hundred KiB of memory for a long session), and
  never more than 64 MiB for all of them; the window holds 1,000 lines a tab and one reader on view at most, two for
  the moment one takes the other's place.
- What is not the same as before:
  - The reach is in bytes of output as well as in lines: past 8 MiB of text, or past 10,000 lines, a line is not in the
    terminal. The row Earlier in this conversation opens the tab's Transcripts, where there are any.
  - A take-over after a gap draws all that was held. On the console built into Windows the first screen after the
    line about earlier output can have a row out of place, as nobody knows where that console's cursor was at that
    byte.
  - After attaching again to a session that fell behind, the line about earlier output can be written on a full-screen
    program's own screen; it is gone when the program leaves that screen. (The test 'attached again after falling
    behind' no longer asserts that the line is on the normal screen.)
- The tests that hold it: `tests/unit/main/session-copy.test.ts`, `tests/unit/main/pty-earlier.test.ts`,
  `tests/unit/renderer/terminal-reader.test.ts`, `tests/unit/renderer/terminalview-earlier-lines.test.tsx`,
  `tests/unit/renderer/terminalview-earlier-asks.test.tsx`, and in the built app `tests/e2e/terminal-memory.spec.ts` and case E21 of `tests/e2e/remote-app-machine.spec.ts`.
