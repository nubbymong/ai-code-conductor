## 2026-12-23 -- A failed terminal start says why; no spelling dictionary download; no serif font (#870, #872, #887)

**Failed start (#870).** node-pty 1.2.0-beta.19 connects a Windows terminal
after `spawn()` has returned. A start that does not connect ends with exit -1
(or the system's error number), and the library tells the error only to an
event that its own WindowsTerminal drops. `src/main/pty-start-failure.ts`
wraps the function that event is told with, on that one terminal (no patch of
the library), and the app now says how long the start took and the library's
words in the tab before its exit, writes kinds and numbers in the app log, and
puts both at the head of the message when a Codex conformance suite's session
does not start (the Windows sandbox starts too). Only a connection
that failed tells that event, so a program that ran and ended is never called a
failed start. A test reads the installed library, so a version that moves the
reason is noticed. The first-run setup's terminal now says "setup complete" only
when it ends with code 0; any other end says which code it ended with.

Not changed, on purpose: the library's 5 second wait for its output worker (it
cannot be set without patching the library, and no sighting has named the
reason yet), and no automatic second try (it would hide the fault). Decide both
from the reason the next sighting prints.

Not covered: a terminal the session helper starts has its own start and reason
path; the app's watch is on node-pty starts only.

**Spelling check (#872).** On Windows and Linux every session's dictionary
address is set to one no server can have; macOS is left as it is. On Linux the
check is also off. Measured in CI with a US English locale
(`tests/e2e/spell-dictionary.spec.ts`, run in the Test job on Linux and the
Build and native tests job on Windows):

- Linux, a plain Electron window: `en-us-10-1.bdic` fetched from
  `redirector.gvt1.com`, begun 33 ms after ready.
- Linux, the built app with the check off and only the address changed: no file
  kept, but that address was still asked for, because Chromium begins a
  session's dictionary load as the session is made. The app now also empties
  the session's language list, which drops the load; the spec holds that no
  address is asked for and no file kept.
- Windows (windows-2025 and windows-11-arm): no download by either the plain
  window or the built app; the system's checker does the checking.

**Font (#887).** The setup and tour headings take Inter at weight 700. The
Serif choice under Settings, Font is gone; a saved one reads as Inter. The
terminal's list of fixed-width fonts is unchanged.
