## 2026-12-23 -- A failed terminal start says why; no spelling dictionary download; no serif font (#870, #872, #887)

**Failed start (#870).** node-pty 1.2.0-beta.19 connects a Windows terminal
after `spawn()` has returned. A start that does not connect ends with exit -1
(or the system's error number), and the library tells the error only to an
event that its own WindowsTerminal drops. `src/main/pty-start-failure.ts`
wraps the function that event is told with, on that one terminal (no patch of
the library), and the app now says how long the start took and the library's
words in the tab before its exit, writes kinds and numbers in the app log, and
puts both at the head of a conformance failure's message. Only a connection
that failed tells that event, so a program that ran and ended is never called a
failed start. A test reads the installed library, so a version that moves the
reason is noticed.

Not changed, on purpose: the library's 5 second wait for its output worker (it
cannot be set without patching the library, and no sighting has named the
reason yet), and no automatic second try (it would hide the fault). Decide both
from the reason the next sighting prints.

Not covered: a terminal the session helper starts has its own start and reason
path; the app's watch is on node-pty starts only.

**Spelling check (#872).** Every session's dictionary address is one no server
can have, and on Linux the check is off; macOS and Windows use the system's
checker. `tests/e2e/spell-dictionary.spec.ts` runs in the Test job (Linux) and
the Build and native tests job (Windows) and prints what a plain Electron
window fetches beside what the built app fetches. If the printed line shows
that Windows does not use the system's checker, PRIVACY.md's sentence on
Windows is to be read again.

**Font (#887).** The setup and tour headings take Inter at weight 700. The
Serif choice under Settings, Font is gone; a saved one reads as Inter. The
terminal's list of fixed-width fonts is unchanged.
