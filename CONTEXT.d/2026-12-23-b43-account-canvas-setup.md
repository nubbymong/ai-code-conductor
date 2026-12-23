## 2026-12-23 -- FLT43: a blank account view, a lost canvas decision, a second setup terminal

The first pull request of the small faults lane. Four mends, each red first.

- Account view stayed blank until Reload (#817). Before its first page is
  committed a view's address is empty, which read as off its service, so each
  cookie that came with the page loaded the start page again. No recall now
  while the view has no committed page; a first page off the service is still
  sent back when it commits.
- A canvas decision sent to a Codex session that ended while it waited at
  Codex's prompt was never said to be unsent. The end of the session cleared
  the record the late answer looked for. The late answer now tells the canvas
  itself: not delivered, or failed, is shown once, as the session gone;
  delivered shows nothing. The tab's waiting word was already taken away (#880).
- The setup screen left and opened again left the first Claude Code terminal
  running, and on macOS and Linux the typed word claude could land in the wrong
  one. A start now ends the terminal it replaces, and only the current one is
  typed into and heard.
- The first-start check (ADR-025): its limit now goes round the read of the
  program's file as well, so a drive that does not answer no longer holds a
  caller past it (the caller goes on without the check, with no word on screen);
  its program is given an empty PATH when the caller has none, instead of the
  app's own; a path with a second colon is refused.

The other small items of the setup check's ticket, each answered: the slow
start limit was already mended (2.1.3-beta.34); every program start is timed
since 2.1.3-beta.34, and boot, the setup terminal and the Insights terminal now
have a test each; the worker's closed input, its wait after a kill and its set
of running checks now have tests; the program a caller names, and the file it
links to, must both be an .exe (already pinned); control characters in a
program's name are dropped from the log (already).

Measured, on a Windows computer with a plain Node start: a program given an
empty environment still gets PATH, and ten other system variables, from the
parent; given an empty PATH it gets it empty.

Not checked: nothing was run in the app. The account view and the two terminals
are proved with stand-ins, and the macOS and Linux typed line with the platform
set in the test; no real Codex session was ended under a waiting note.

ADR-009 note, for the one pass over the release candidate: the account view's
recall rule is narrowed for a view with no page only, and the navigation rules
are unchanged; at most one setup terminal runs, and the window still names no
program, argument or folder; the check's program gets no PATH the caller did not
give; no new program start or channel; the one timer more is the existing limit,
now also round the read of the file.

Left: a note that waits for the session's next turn end when the session ends is
still kept in the record only, with Send again, as before. A note whose write was
on its way is shown after the ones that were still queued, not before them. The
rest of the lane's faults are its later pull requests; the last of them writes
the lines below into the app.

Surface lines:

- Known issues: none goes, none comes.
- Tips: none.
- Changelog, 2.1.3-beta.43:
  - "An account's page no longer stays blank until you press Reload."
  - "A canvas decision sent to a Codex session that ends before taking it is now
    shown on the canvas as not sent."
  - "Opening the Claude Code setup screen again no longer leaves a second setup
    terminal running."
