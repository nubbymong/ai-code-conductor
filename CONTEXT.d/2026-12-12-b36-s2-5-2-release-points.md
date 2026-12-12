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
   (empty). Still names no provider; imports nothing at run time.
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
   wait (pty-manager.ts:1090) reads the ending run's `ended`. A process never adopted (a launch failing after its
   start) still gets its rows.
7. `refactor(sessions)` c01fd03e9, the reader, for sign-off: the three stores leave
   pty-manager.ts and its ledger port; launch-bindings.ts sessionStoresForTest answers them
   from the directory (:737-740), named `session-directory end.folder`, `end.closer` and
   `ending`. The module-store ratchet falls from 32 to 29 (teardown-ledger.test.ts:1044).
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
and its note; one source read in teardown-ledger-part-2.test.ts finds the pty:kill handler by
its registration instead of by its killPty line, so T1 is still checked after the kill once a
close goes through closeTab.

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

### Open points

- Holes H1 to H4, H7 and H9, the per-row try, keys and `Scope.take`: later steps (S2.6, S2.9).
- The bench's per-closed-tab growth (base and branch alike): for S2.6, as before.
- The SSH live matrix is retired by the owner and was not run; CI's remote-helper legs run on
  this lane's dispatch.

### ADR-009 note for #320 (each security-sensitive touch)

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
- No new attack surface found; recorded for the pre-stable round (#320).
