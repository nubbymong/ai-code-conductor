## 2026-12-03 -- planning #487: the askpass broker's close() against a lease that is under way

The second independent recheck of the askpass broker's close() (2ccd1f81b) found two more races
between `close()` and a lease, both older than this branch, and the owner's rule is that a fault
found in review is fixed, not listed. This round fixes both, then walks every await in `lease()`,
`endpoint()`, `listen()` and `close()` again, and fixes the three others it could show. Each was
shown by a test that failed on the code before this round. All in
`src/main/remote-helper/askpass.ts`; none runs in the app today (it never calls `close()`).

- **F1: `close()` removed a newer lease's folder.** `close()` read the server at the top but the
  folder only after waiting for that server to close. A lease that started in between made its
  own folder and took the record, so `close()` removed the newer lease's live folder and never the
  old one (made Q00000 and Q00001, removed only Q00001, and the later lease was handed a socket in
  a removed folder). `close()` now reads the folder next to the server, before the wait.
- **F2: a lease was handed out after `close()`.** If `close()` ran after the listen resolved and
  before the lease resumed, `close()` closed the server, removed the folder, cleared the leases
  and blanked their passwords, and the lease then added itself after that, holding the saved
  password, with the endpoint of the closed server. A lease now remembers the close count it began
  under and, if a `close()` ran since, gets the same "closed while it started" note as a stale
  listen (key sign-in), and is never kept.
- **The same fault at the other two awaits of `lease()`.** A lease waiting for the askpass
  program's short name, or for the jump-host check, when `close()` ran carried on after it: it
  started a new server and a new folder that nothing closed or removed, and was handed out. It now
  stops at the same check before it starts a server.
- **A typed answer kept after `close()`.** The user's answer to a dialog that was open when
  `close()` ran, with Keep ticked, was stored for the run after `close()` had cleared what was
  kept (`held` held the machine's password afterwards). It is not stored now; the answer still
  goes to the ssh that asked, unless that lease ended.
- **Tests.** `askpass-socket-folder.test.ts`: 5 new tests, 6 runs (the F2 test on darwin
  and win32). The fake server has a hook called as a listen ends, to queue a `close()` ahead of the
  lease's own resuming. Each of 9 mutants is red (the folder read after the wait, the count taken
  after the wait, no check after the server, no check before it, the count taken after the
  short-name wait, after the jump check, both checks off, the answer kept, the note's text).
- **Security.** No password is logged, put in an argument or an environment variable; the
  folder's 0700 and the askpass's checks of it are untouched. Files touched for planning #320:
  `src/main/remote-helper/askpass.ts` and `tests/unit/remote-helper/askpass-socket-folder.test.ts`.
- **Not changed, and why.** Two `close()` calls at once: the second returns before the first's
  server has finished closing (probe: order c2 then c1; server closed once, folder removed twice
  by `rm -f`, no lease or answer left). No fault was shown from that, so it is left as it is.
- **Unproven here:** the races ran on a fake server and fake file system (the real server ends a
  listen on a later tick of its own), and no real macOS run was made. The dialog test uses a fake
  `ask`; the real dialog's timing was not run.
