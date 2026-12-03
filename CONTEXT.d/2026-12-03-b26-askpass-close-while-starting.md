## 2026-12-03 -- planning #487: the askpass broker's close() while its server is still starting

The independent recheck of the askpass socket path fix (98f590b41) passed it with one NIT
(F1), and the owner's rule is that a fault found in review is fixed, not listed. This
round fixes F1 and the older race under it.

- **The race (shown by the new tests, not seen in the app).** `AskpassBroker.close()` finds no
  server to close while a listen is still starting, forgets the folder on record, and returns.
  The listen that was under way then ends on its own, after it. Three things went wrong from
  there, all in `src/main/remote-helper/askpass.ts`:
  - A listen that **succeeded** after `close()` set `this.server` anyway. A later lease started
    a second listen that overwrote it, and the first server was never closed. It also resolved
    its lease with the endpoint of a server and a folder `close()` had removed.
  - A listen that **failed** after `close()` ran `removeDir`, which cleared the record of the
    folder even when a later lease had already made its own. That folder was then never removed
    at close. (The `if (this.dir === dir)` that guards this was added in the socket path fix and
    had no test: the mutant that always cleared the record passed all six tests.)
  - The same failure also cleared `this.listening`, the record of the newer lease's listen, so
    a third lease started a third listen and overwrote the second's server and folder.
- **Fix.** `close()` counts itself (`generation`). A listen remembers the count it started under;
  if it completes after a `close()`, it closes its own server, removes its own folder (off
  Windows) and rejects, so its lease gets key sign-in with the note "the app could not open its
  password sign-in for ssh (the askpass server was closed while it started)" and no endpoint to a
  server that is gone. `endpoint()` clears `this.listening` only when it still holds that
  listen's own promise. The Windows pipe branch is the same apart from that guard.
- **Production.** The app never calls `close()` on the broker (`remote-machines-handlers.ts`
  makes it on Windows and keeps it for the run), so none of this runs in the app today; it is
  the tests', and any later caller's. No user-facing line changes, so no changelog line.
- **Tests.** `askpass-socket-folder.test.ts` gains two tests (three runs, the second on darwin
  and win32) with a fake server that now records whether it listens and whether it was closed.
  Each of 9 mutants is red under them, the always-clear one included; the pre-fix source fails
  all three runs.
- **Security.** No password is logged, put in an argument or an environment variable; the
  folder's 0700 and the askpass's checks of it are untouched. Files touched for planning #320:
  `src/main/remote-helper/askpass.ts` and `tests/unit/remote-helper/askpass-socket-folder.test.ts`.
- **Unproven here:** a real socket was not used for the race (the fake server decides when a
  listen ends, as the real one does on its own later tick), and no real macOS run was made.
