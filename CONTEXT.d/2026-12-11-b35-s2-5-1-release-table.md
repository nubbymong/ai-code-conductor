## 2026-12-11 -- beta.35 lane S251: the release table, ending a run (S2.5.1, planning #307 phase 3)

Plan S2 step S2.5.1, on lane base c2aef4ea5 (the beta.34 integration tip), branch
feat/b35-s2-5-1-release-table. The kill's teardown (T2, the kill, T3, T4) is one ordered table
of named rows, walked by one function. No behaviour change: every row is the call it was, in the
order it was made, by session id, with no dedupe and no keys. No UI, no provider part, no
transport part, no adoption or migration surface (#520). No changelog line.

### What changed, in commit order

1. `refactor(sessions)` ef06dd426: src/main/sessions/release-table.ts. `RELEASE_ROWS`, 24 named
   rows in four blocks (kill head 3, kill 1, cleanup 16, kill tail 4) in the base's order, each
   row's why written beside it; `walkRunEnd` (every row once, in order) and `walkCleanup` (the
   cleanup block alone, once, in order); `Scope` (`add`, `held`, `release`: let go once, in the
   table's order; a late `add` is let go of at once and answers false). The call records are
   typed by the table, so a row with no release, or a release with no row, does not compile.
   Names no provider. Imported nothing at run time; the review fix below adds the main log.
2. `refactor(sessions)` 05661cab2: cleanupSessionResources's 16 calls become `CLEANUP_ROWS` in
   pty-manager.ts, one row per call, in the same order, each body as before; the function is a
   thin caller of `walkCleanup` for one commit.
3. `refactor(sessions)` d5bf23738: endLiveRun's head (T2), its kill and its tail (T4) become
   `RUN_END_ROWS` (windDown, gatewayToken, hostFiles, kill, integrityEnd, sshTargets, tmuxFlag,
   endMark). `endRun(sessionId, why)` reads the run and the tmux flag once, as the head did,
   writes the kill line and walks the table. killPty calls it with its reason (`replaced` when
   it has none); endAgentRunsInFolder calls it with `folder`. endLiveRun goes.
4. `refactor(sessions)` 7db53aa79: killAllPty, a quit's forced kill (gracefulExitPty's timeout)
   and the graceful quit's cancel of pending starts call killPty with the reason `quit`, which
   reaches endRun as its why. A quit marks and takes no Restart and hands the resume note no
   reason, exactly as the kill with no reason it replaces; the sweeps then remove the three
   per-session files as before.
5. `refactor(sessions)` 160c5457a: cleanupSessionResources goes. Its two callers walk the
   cleanup rows: the session's end (finishSession, at T3's old place, between the review
   unregister and the account clear) and a local spawn that fails after its process started.
6. `test(sessions)` 1243cb92a: tests/unit/sessions/end-run.test.ts (below).
7. `test(sessions)` 8f33d2ee8: two teardown tests name the cleanup rows in their comments and
   titles; no assertion changed.
8. `docs(context)`: this fragment.

### Plan bullets, as built

- Add `Scope` and `RELEASE_ROWS`: done (commit 1; release-table.ts). Tests:
  tests/unit/sessions/release-table.test.ts (the base's order row by row; each block once, in
  the order kill head, kill, cleanup, kill tail; the three hard pairs; each walk runs each row
  once, in order; Scope's order, once-only and late-add rules).
- T2, the kill, T3 and T4 become the kill-head, kill, cleanup and kill-tail rows, in today's
  order, walked by endRun: done (commits 2, 3; pty-manager.ts `CLEANUP_ROWS`, `RUN_END_ROWS`,
  `endRun`).
- cleanupSessionResources becomes a thin caller, then goes: done (commit 2, then commit 5).
- Rows are calls by session id, as today; no dedupe, no keys: done. The session's end walks the
  cleanup rows a second time, as it called cleanupSessionResources a second time.
- killAllPty and the forced quit call `endRun(run, 'quit')`; endAgentRunsInFolder calls
  `endRun(run, 'folder')`; both do what a kill with no reason does; the sweeps then remove the
  three files: done (commits 3, 4). The sweeps reach endRun through killPty, which cancels a
  pending start first, as the kill with no reason did.
- Tests the plan names: the order file and the three ledger files unchanged (no diff against
  the base) and green; pty-manager-watchdog-teardown, pty-close-remote-cleanup,
  pty-quit-removes-session-files, ask-help-folder-runs, canvas-marker-session-teardown green;
  row tests for RELEASE_ROWS and for endRun('quit') and endRun('folder') (end-run.test.ts: every
  why walks every row once, in order; a close then its exit walks the cleanup rows again at the
  session's end; a natural exit walks only them; `folder` and `quit` leave a tab exactly as a
  kill with no reason does, the sweeps then with no files, the folder's ending with the files
  left for the session's end; pty-manager.ts names neither old function and makes each cleanup
  and kill-tail release once, in its row). On the base pty-manager.ts its three behaviour pins
  pass and its nine structure tests fail; on the branch all twelve pass.

### Two choices, for the reviewer

- A throw in a row of a WALK reaches the caller and stops the rows after it, as the inline
  teardown did. Plan 2.3 says each row in its own try, logged by name; that changes what a throw
  does, so it is not done in a step whose rule is no behaviour change (a Scope is: see the review
  round below). S2.6 can make the walks' tries a named change. The rows that had their own try keep it (the windDown window, the gateway call, the
  host files dispatch, the kill, the SSH flow's destroy, the Watchdog).
- The kill line ("Killing PTY for session ...") is written at the start of endRun, before the
  first two rows rather than after them. Neither row writes a log line, so the log reads the same.
- `Scope` has no `take` yet: keys are S2.6's (plan 2.3). Nothing in the app holds a Scope yet;
  S2.5.2 gives the session and the tab one each.

### Review round 1 (Opus review of b96e4df97: PASS with findings)

Three commits on top; the app's behaviour is unchanged (no caller holds a Scope yet; the rest is
tests and comments). The order file and the ledger tests have no diff against b96e4df97.

- MINOR 2, `refactor(sessions)`: each Scope release is its own try, logged by row name, and the
  walk goes on; `release()` no longer throws and `held()` ends empty after a throw. A late add
  runs its release in the same try. The test checks `held()`, every other release made once and
  the log line; red with the try removed. release-table.ts now imports `logError`.
- NIT 1, `test(sessions)`: the two source-text pins check each call inside its own row's text,
  not anywhere in the record; red with two cleanup bodies swapped and with the End mark's body
  moved into the tmux flag's row.
- NIT 2, 3, 4, `docs(sessions)`: comments only in pty-manager.ts. `replaced` covers every kill
  with no reason (the failed-launch kill in ipc/pty-handlers.ts too) until S2.6 adds `failed`;
  endRun's doc says windDown and kill do nothing without a run; the Watchdog note says it stops
  at every kill's walk, so a respawn's own kill tears it down though the stale exit skips the
  session's end.
- MINOR 1 (the per-row try for the RELEASE_ROWS walks) is lane S26's, not done here.
- Checked on the final tip: typecheck clean; the 256 test files that import a changed file, with
  the two WP1 gates: 5539 passed, 20 skipped, none failed (one more test than round 0: the late
  add that throws); the WP1 legacy gate 8 of 8 first and last; CI's repo-wide guards GUARDS GREEN.

### Numbers

- src/main/pty-manager.ts: 7399 lines at the lane base, 7298 at the tip (101 fewer).
- Module-level maps and sets in pty-manager.ts (the teardown-ledger ratchet): 32 at the base,
  32 at the tip. This step moves no store; the two row records are plain objects.
- Order file (teardown-ledger.test.ts CLOSE_ORDER, EXIT_ORDER) and the three ledger files: no
  diff against c2aef4ea5.

### CPU and memory (owner 2026-12-10: a measured before and after for every S2 step)

A bench test (not committed) drove the real pty-manager with a stand-in tab on mocked node-pty
and no disk writes: launch, close (timed), exit (timed), 400 tabs a round, 7 rounds after a
warm-up, heap read after a forced collection. Base and branch were run alternately, the base
by putting c2aef4ea5's pty-manager.ts in place for its run.

- The walk itself, in one process against the same 24 calls made inline: 0.21 microseconds per
  run end (0.14 for the cleanup walk alone), 7 runs of a million each. That is the added cost
  of one close: about 0.15 percent of the 130 to 140 microseconds a close takes in the bench.
- The whole close, 7 pairs: medians 141.6 microseconds (branch) and 129.0 (base), each side
  spread over 114 to 180 from run to run; the session's end 98.5 and 93.2. Within the noise;
  the walk's own figure above is the bound.
- Memory: heap after collection at each of 21 rounds, branch minus base, is a constant offset
  of 0.09 to 0.11 MB (the new module and its compiled code in the test runner; it steps up
  twice as code is optimised, then stays flat). Over the last 7 rounds both grow 105 bytes per
  closed tab (105.5 branch, 105.3 base): the same, so this step retains nothing per close.
  That growth is the base's, under the bench's mocks, and its source was not traced here; S2.6
  (the holes) can take it.

### Tests and runs (local, through the host's safe runner)

- The typecheck (tsbuildinfo removed first): clean.
- Every test file that imports a changed file (git grep over tests for pty-manager and the
  release table), plus the WP1 legacy provider-word gate and tests/wp1/traceability.test.ts:
  256 files, 5538 passed, 20 skipped, none failed. 24 files with the host quarantine header
  were not run here; CI runs them.
- CI's repo-wide guards with the touched test files: GUARDS GREEN.
- The WP1 legacy provider-word gate first (8 of 8) and last. No new file holds the provider word.
- Mutants on a green baseline, each red and then put back (the tree clean after each): a row
  moved, the Watchdog before the registrations (5 failed) and the kill after the provider
  unbind (5); a row dropped, the Watchdog's (7) and the registrations' (13); a row run twice,
  in the table (4) and by endRun walking the cleanup again (3); endRun('quit') skipping the
  kill (4); endRun('folder') skipping its rows after the kill (2) and endAgentRunsInFolder
  ending no run (5); cleanupSessionResources back doing its own work beside the walk (2) and
  back as a thin caller only (1).

### Open points

- The plan's per-row try for the walks (above): lane S26's (review MINOR 1); done for Scope here.
- The bench's 105 bytes per closed tab on the base (above): for S2.6.
- The SSH live matrix is retired by the owner and was not run; CI's remote-helper legs run on
  this lane's dispatch.

### ADR-009 note for #320 (each security-sensitive touch)

- PTY teardown (`pty-manager.ts`, in the SSH statusline blast radius, given to this lane by its
  scope): the kill, the cleanup and the SSH kill tail are the same calls in the same order,
  pinned by the order file, its three hard pairs (the gateway token before the kill, the kill
  before the cleanup, the registrations before the Watchdog) and the table's own test. No argv
  change; nothing is written to a process.
- Credentials: the second provider's gateway token is unregistered at the kill head as before,
  not one served while its tab was not shown (keepServedToken, unchanged). The SSH end and
  setup targets, which hold a saved password, keep today's keep rule (dropped by a close, under
  tmux or after an End; kept by any other kill); a sweep (`quit`) keeps them exactly as the
  kill with no reason did. The host files removal at a close is the same dispatch.
- The Watchdog stops at every walk, after the registrations (adversarial FINDING 1), as before.
- IPC: `KillPtyOptions` gains `quit`, used inside the main process only; the `pty:kill` handler
  still passes only `restart` or `close` (ipc/pty-handlers.ts). No channel added or removed; no
  preload or `webPreferences` change.
- No new attack surface found; recorded for the pre-stable round (#320).
