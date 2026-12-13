## 2026-12-12 -- beta.36 lane S252: the release points, process gone, session end, tab close (S2.5.2)

Plan S2 step S2.5.2, on lane base 2fe2c4b14 (S2.5.1 merged), branch
feat/b36-s2-5-2-release-points. A process's end, the session's end and the tab's close are rows
of the release table, walked by one function each. No behaviour change: every release is the
call it was, made at the moment it was made, in the same order, by session id or by the process
it waits on as before, with no dedupe and no keys. Stale, parked and session-end cases behave as
before in every exit order. No UI, no IPC channel, no preload, no argv change, no provider or
transport part, no adoption or migration surface. No changelog line.

### What changed, in commit order

1. `test(sessions)` 117efa6f6, on the base before any source line: the exit order pin
   (tests/unit/sessions/process-gone.test.ts `PIN`). What each exit makes happen, in order, for
   a terminal, a Claude Code tab and the second provider's tab: a natural exit, a close, a
   Restart in each exit order (before the next spawn, after the next run, while the next start
   waits and then cancelled), a quit, a close whose exit never comes (the grace), and a launch
   that failed after its process started. Green on the base; kept identical to the end.
2. `refactor(sessions)` c30b548ee: release-table.ts gains five blocks after the run's end:
   process gone before the session's end (earlyExit, runFolder, windowCloser), the session's
   end (13 rows), its tail (8 rows, the tab told last), process gone after it (lease,
   runEnded, quitWait) and the tab's close (closeRun, tabScope); windowCloser, lease and
   runEnded have a grace. Walkers `walkProcessGone`, `walkGrace`, `walkSessionEnd`,
   `walkTabClose` (release-table.ts:260-281); `walkRunEnd` walks its own four blocks only.
3. `refactor(sessions)` 3f6115950: session-directory.ts gains one end record per process
   (`ProcessEnd`, :90), made by the first thing that waits on it, before or without an
   adoption; a run carries it (`Run.end`), its logging run (`logSup`, :136, null until bound)
   and the end a carry waits for (`ended`, :140); a record carries the ending run (`ending`,
   :224, which keeps the record until it settles) and the session's and the tab's scopes
   (empty). Still names no provider; imports nothing at run time. (`ending` and `ended` were
   narrower than plan 2.1 here; the review round below gives them the plan's shape.)
4. `refactor(sessions)` f34fb0ed8: finishSession, a closure in the exit handler, becomes the
   module-level `finishSession(run, exitCode)` (pty-manager.ts:6925) walking
   `SESSION_END_ROWS` (:6890) with the cleanup rows at T3's place; the decision moves beside
   it as `runExited` (:6701), unchanged. The exit handler stays after `markPtySessionAlive`.
5. `refactor(sessions)` 22b2ebc6c: `PendingStart.abandonedTeardown` (a closure) becomes
   `parkedEnd { run, exitCode }` (session-directory.ts:169) at every site: deferSpawnUntil,
   beginSpawnPreparation, spawnPty, spawnPtyResolved's parameter, the exit's decision
   (pty-manager.ts:6716, the first kept) and killPty's cancel (:6989; its made-up
   `pty:exit -1` for a start with nothing parked is unchanged).
6. `refactor(sessions)` 0fe169c2a: src/main/sessions/process-gone.ts. One exit listener per
   process walks the process-gone rows around the session's end; one grace timer per ended run
   walks the graced rows once. The four functions that added the lease's, the window
   closer's, the folder's and the run-ended settle's listeners go from pty-manager.ts; the
   launch core and the launch bindings keep their port names and signatures. endAgentRunsInFolder (:939) reads the folders from
   the directory (still endRun with `folder`, still processGone at its bound); the carry's
   wait (pty-manager.ts:1090) reads the ending run's `ended` (the record's `awaitedEnd` since
   the review round). A process never adopted (a launch failing after its
   start) still gets its rows.
7. `refactor(sessions)` c01fd03e9, the reader, for sign-off: the three stores leave
   pty-manager.ts and its ledger port; launch-bindings.ts sessionStoresForTest answers them
   from the directory (:737-740), named `session-directory end.folder`, `end.closer` and
   `ending` (`awaitedEnd` since the review round, the same fact). The module-store ratchet falls from 32 to 29 (teardown-ledger.test.ts:1044).
8. `refactor(sessions)` 3780bd719: src/main/sessions/close-tab.ts `closeTab(id)`, today's
   killPty with close then the tab scope; the pty:kill handler calls it for a close
   (ipc/pty-handlers.ts:1989) and a Restart still calls killPty with restart. Nothing else
   calls it: no sweep, nor the failed-spawn kill in the pty:spawn handler.
9. 73dbb4336 and 694e8cc52: comment-only fixes (the ratchet's note had put the ledger test
   under the WP1 provider-word gate; the new headers name the plan step only).

`pty-manager.ts`: 7300 lines at 2fe2c4b14 (the brief counted 7298 on the S2.5.1 tip), 7180 now.

### Ledger and order file

No ledger expectation and no line of the order file changed (`CLOSE_ORDER`, `EXIT_ORDER`, the
three hard pairs). Ledger-file diffs, all in the reader commit or after it: `RATCHET` 32 to 29
and its note; one source read in teardown-ledger-part-2.test.ts finds the pty:kill handler's
kill by its close (`else closeTab(sessionId)`, with the Restart's killPty right before it)
instead of by its old killPty line, so T1 is still checked after the kill (the review round
moved it there from the handler's registration, which no longer proved the order).

### One behaviour note

A killed second-provider run whose exit comes after its grace used to call its window closer
a second time; the second call was a proven no-op (the closer finds nothing open). It now runs
once. Pinned by process-gone.test.ts ("the late exit runs none of them again"), red on the base.

### Bench (not committed; S2.5.1's method)

Real pty-manager, a stand-in Claude Code tab on mocked node-pty, closed through the pty:kill
handler then exited; 400 tabs a round, 7 rounds after a warm-up, heap read after a forced
collection; base and branch alternately, 3 pairs.

- Close: median 23.8 microseconds (branch) and 22.1 (base); spread 18.5 to 49.4. The session's
  end (the exit): 566.6 and 563.1. Within the noise.
- Heap per closed tab, over the 7 rounds: 149 to 154 bytes (branch), 134 to 157 (base): the
  same. Branch minus base after collection: a flat 0.59 to 0.65 MB at every round (the new
  modules' code), not growing.
- Exit listeners on one process (the second provider's quit with a forced kill): 6 to 1. The
  console host's own end (console-host-end.ts, Windows) keeps its listener: not one of the six.
- 6 s grace timers per kill (the second provider's): 2 to 1 (measured; a Claude Code kill had 1).
- Module-level stores in pty-manager.ts: 32 to 29.

### Tests and runs (local, through the host's safe runner)

- Typecheck (tsbuildinfo removed first): clean at every commit.
- Every test file importing a changed file (pty-manager, the directory, the release table,
  process-gone, close-tab, the launch bindings, the pty handlers), plus the WP1 gate and
  traceability: 207 files, all passed. 16 files with the host quarantine header were not run
  here (among them pty-spawn-waits-for-refresh, pr600-r3-fresh-wait and
  pty-stale-exit-notification); CI runs them.
- The WP1 legacy provider-word gate first (8 of 8) and last. No new file holds the word.
- New tests: session-end.test.ts (T5 order with the cleanup at T3's place, pty:exit last and
  once, stale, parked, landing, the first parked kept, the Restart mark), close-tab.test.ts,
  the structure part of process-gone.test.ts (one listener, one timer, graced rows once, a
  failed launch's rows, an old run's exit never touching the new run's closer or lease: four of
  its five tests red on the base, the fifth guards a mutant). Extended: release-table,
  end-run, session-directory.
- 18 mutants, each red then put back (the tree clean after each): the binder before the
  logging run's end; the launch files after the cleanup; the canvas link and the account watch
  stop dropped; the cleanup not walked at the end; a stale exit running the rows and sending
  pty:exit; a parked end run twice, dropped at a cancel, replaced by a second, run by a landing
  start; the lease before the session's end; two exit listeners; graced rows run again late; a
  process-gone row by session id; killAllPty walking the tab's close; closeTab not taking the
  Restart mark; the handler closing on a Restart.

### Review round 1 (an independent review: one MAJOR, one MINOR, three NITs)

1. MAJOR, spec (f9dc26456). `SessionRecord.ending` was one run, set only by a kill that held
   an account lease, and `Run.ended` was null on every other run. Now as plan 2.1 has them:
   `ending` (session-directory.ts:239) is the set of runs that are no longer the session's
   process and have not reported their exit; dropRun puts a killed or detached run there and
   adoptRun a replaced one (`leave`, :352); a run leaves at its process's walked exit
   (`runGone`, :515), not at its grace (a process still there is still ending: what its grace
   does is S2.6's H2); `settle` keeps the record while one is there (:275). `Run.ended`
   (:210) is made at the adoption for every run: true at its walked exit, false at its grace
   when one runs (`settleRunEnded`, :524). A run dropped after its exit was walked (no exit
   point armed, H3) is ended at once and never waits in `ending`. The Switch account's carry
   keeps its own wait, made at the kill, as `awaitedEnd` (:244, run and promise), which the
   run-ended check reads (pty-manager.ts:1090): its answer is the base's in every order, H3
   included.
   No release moved, no timer added. closeTab's rule ("the record goes once the session has
   ended and nothing of it is ending") now holds for every kind of run.
2. MINOR, a behaviour change from the base (764ef172f). A run adopted whose exit point was
   never armed (H3), then closed with a not-indexed window: its exit skipped the closer (as
   before) but also cleared the grace, so the window never closed; the base's own 6 s timer
   closed it. The exit now keeps the grace while a waiter with one is there
   (process-gone.ts:73-83).
3. NIT (764ef172f). The folder row returned early once a folder wait's bound had let go of
   the folder, so a second wait on the same process ran to its own bound; the base's exit
   always settled it. The row now always settles the folder wait (process-gone.ts:49).
4. NIT, ledger sign-off (f35d035c8): the anchor above.
5. NIT, CI: ci.yml runs the SSH multi-session smoke (`ssh-smoke`, plan risk 9) and the Linux
   and macOS unit test jobs only on a pull request or a push, never on a dispatch; this lane's
   dispatches ran the Windows unit tests, the helper and the remote helper legs only. Open
   point below.

New tests, each red under its mutant (journal kept outside the repository): process-gone.test.ts
"what waits on a run's end stays until its exit" (four: a closed and a Restarted run of each
kind in `ending` until its exit, the record going after it; `ended` false at the grace while
the run stays ending; the H3 closer at the grace; the second folder wait ended by the exit);
session-directory.test.ts (`ending` for a killed, a detached and a replaced run and never for
one that ended with its session; the record kept while one is ending; the H3 drop; `ended`
true at the exit, false at the grace, once; the carry's own wait). Mutants: a dropped run not
put in `ending`; `settle` ignoring `ending`; the walked exit not telling the directory; the
grace not settling `ended`; a run dropped after its walked exit put in `ending`; the exit
clearing the grace with a closer waiting; the folder row settling only a held folder; T1 moved
above the kill (red; green under the old anchor).

Bench again after the round (same method, 3 alternated pairs; the machine was busier, so the
times are higher on both sides): close median 44.8 microseconds (branch) and 41.7 (base); the
session's end 1063.8 and 1093.4; heap per closed tab 138 to 141 bytes and 135 to 138; branch
minus base a flat 0.50 MB, not growing (the kept records go with their runs' exits). Exit
listeners 6 to 1, grace timers per kill 2 to 1.

### Open points

- Holes H1 to H4, H7 and H9, the per-row try, keys and `Scope.take`: later steps (S2.6, S2.9).
- The bench's per-closed-tab growth (base and branch alike): for S2.6, as before.
- The SSH live matrix is retired by the owner and was not run; CI's remote-helper legs run on
  this lane's dispatch.
- Before merge: the SSH multi-session smoke and the Linux and macOS unit test jobs, which ci.yml
  runs only on a pull request or a push, must be green on the aggregate pull request that
  carries this lane (this file is in the SSH status line blast radius).
- A run whose exit is never walked stays in `ending`, and keeps its record, with or without a
  grace (a grace only settles its `ended` false). The one case left: a terminal or SSH run adopted
  and then dropped before its exit point was armed (H3), which has no exit listener. S2.6's H3 fix
  (arming before adoption) closes it. A session end that throws during the exit walk still takes
  the run out of `ending` (`runGone` in a `finally`). Cost: memory only; nothing in production
  reads `ending` or `Run.ended` apart from `settle`.

### ADR-009 note for the pre-stable round (each security-sensitive touch)

- PTY teardown (`pty-manager.ts`, in the SSH statusline blast radius, given to this lane by its
  scope): the gateway token and the three per-session files (each carries a token) go at the
  session's end in the same row order (launchFiles, before the cleanup); the account capture
  and watch, the profile backup (email-guarded) and the credential sync (freshest wins) are the
  same calls with their own tries, the watched profile still read before the watch stops.
- The second provider's account lease at process gone: released by that process's own record
  at its exit or its grace, never by session id (a new run's lease is never let go of by an
  old run's exit: pinned and mutated). A lease whose listener cannot be added is released at
  once, as before.
- IPC: the `pty:kill` handler's one line (ipc/pty-handlers.ts:1988-1989): a close calls
  closeTab, a Restart killPty with restart; the same two strings decide it. No channel, preload
  or `webPreferences` change; no argv change.
- Review round 1: the directory's run-ended record, and the grace kept for a killed run's window
  closer. Neither changes a credential release.
- No new attack surface found; recorded for the pre-stable round.
