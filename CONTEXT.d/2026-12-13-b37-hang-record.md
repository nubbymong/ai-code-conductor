## 2026-12-13 -- beta.37 lane RECP1: a hang leaves its own record

Lane RECP1 (branch fix/b37-hang-record, base 5fa4d0f86), crash recovery phase 1, part 1.1:
"a hang leaves its own record". The owner approved the Crash recovery plan on 12 Dec 2026
("Approved v1 · canvas dc3c9452aad50911771eefce"), after answering each of its questions:
the hang record and the drive probes on stable builds too, the stack capture beta only
(question 1). Nothing of questions 2, 3, 5 or 6 is built here. ADR-044 has the why and the
decision; this is the running log of what was built.

### What was built

- The hang label (`src/main/main-thread-ops.ts`): a SharedArrayBuffer (32 Int32 slots, then
  664 UTF-16 units) main writes under a sequence lock before each timed sync fs call and
  program run, and clears after: the call, the file's base name, its drive, up to four
  operations around it with their drives, and two flags (quitting, waiting on the user). The
  drive rule `driveOf` is string work only (a letter, a UNC share, the `\\?\` forms, a POSIX
  mount point, else `/`). `main-thread-timing.ts` sets it in `runTimedFs` (the outer call
  only), names a descriptor call from its openSync, wraps `dialog.showErrorBox` for the
  user-wait flag (`installUserWaitFlag`), and has `holdMainThreadForTest` for the e2e gate.
- The worker (`src/main/freeze-watchdog-worker.cjs`, `createCoordinator`): a 'hang' v 2 line
  2 s into a stall and every 30 s while it lasts, said while main is held; nothing for a
  sleep, a wait on an error box or a quit under 30 s. One io worker per drive
  (`src/main/hang-io-worker.cjs`, new): a probe each 5 s, a 1 s deadline, 'drive' lines when
  one stops and when it answers; lines wait in memory (64 at most) while the log folder's
  drive does not answer. The single writer of `freezes.jsonl` and `freeze-counts.jsonl`
  while it runs. `hang-heartbeat.json` beside `app-run.json`, every 5 s and on any change.
- Main (`src/main/freeze-watchdog.ts`): the worker on every build, never in a unit test,
  in an e2e run only with `CCC_E2E_WATCHDOG=1`; the stack capture on betas only. Stop marks
  the quit and tells the worker; it does not end it. The last run's heartbeat becomes
  `noticeOf` (`src/main/hang-notice.ts`, new): a notice only for a stall or a window span of
  5 s or more (30 s when quitting), in `DiagnosticsSnapshot.hang`, and a 'gap' line.
- The renderer (`src/renderer/lib/hang-notice.ts`, new; `ConductorHealthPill.tsx`): the
  notice once in the tab on show, with Copy report; it waits for a tab.
- Hourly counts on betas (`src/main/sync-call-counts.ts`, new): per (call, file, drive),
  count, total and longest; 4000 keys at most, runs of six or more hex digits folded, the
  top 200 a line, to `freeze-counts.jsonl`.
- `freeze-record.ts`: its lines go through the worker; a stall that spanned an error box is
  not recorded. `window-watch.ts` tells the worker a window span (question 7). The header of
  `freeze-record.ts` is reworded (every build records; betas list and toast).
- The e2e gate and hooks: `tests/e2e/hang-record.spec.ts`; ci.yml's Snap e2e job runs it
  last (`Run the hang record check`, `Fail a hang record run Playwright retried or reported
  flaky`); the job timeout gains its 17 min (105, 138 and 137).

### Tests

- R1 to R5 and the guards G1 to G9 are unit tests: freeze-hang-label (layout, drive rule,
  label before and after a call, G1 nothing but a base name and a drive leaves main, G2 the
  error box flag), freeze-hang-record (R1, R2, the hang step's timing, the clock jump, G2, G3,
  the start and stop, G8 the quit guard), freeze-drive-probe (R3, R4, the io worker's jobs),
  freeze-hang-notice (R5 with the plan's words, no notice without evidence, G3, G9),
  freeze-counts (G6), renderer/hang-notice (G7), freeze-record (G4 one writer, G2, G5),
  perf-freezes (G5), freeze-watchdog (the gate rewritten). R6 is the e2e spec.
- Red against the lane base (its source files put back, the lane's tests run): 10 of 11
  files red, 14 tests failed plus 6 files that do not load; perf-freezes stays green there
  (G5 pins what the base already did) and is held by mutant M30.
- 34 named mutants, each killed (one failed test or more): M1 label-not-set, M2
  label-not-cleared, M3 fd-name-lost, M4 full-path-in-label, M5 first-line-late, M6
  no-reline, M7 user-wait-ignored, M8 quit-flag-ignored, M9 no-deadline, M10
  held-lines-dropped, M11 heartbeat-without-stall, M12 any-file-from-main, M13
  window-span-ignored, M14 notice-without-stall, M15 quit-notice-at-5s, M16 two-writers, M17
  user-wait-recorded, M18 v2-read-as-record, M19 counts-on-stable, M20 counts-no-fold, M21
  said-twice, M22 lost-without-tab, M23 stable-off, M24 e2e-gate-ignored, M25
  quit-guard-noop, M26 span-not-told, M27 take-any-size, M28 error-box-unflagged, M29
  stop-terminates, M30 perf-counts-v2, M31 test-drive-in-failed, M32 stick-without-hooks,
  M33 guard-not-handed, M34 guard-not-wired.

### Measured

- The wrapper, per call (a stand-in readFileSync that does nothing, Node 24, a desktop
  PC): the lane base's wrapper 65 ns; now 155 ns with the label off, 196 ns with the label
  (every build), 443 ns with the label and the counts (a beta); a descriptor call 120 to
  140 ns. A real small-file readFileSync on Windows takes tens of microseconds.
- Idle, in plain Node with main's 250 ms beat, 60 s after a 10 s settle: off 0.063 CPU s a
  minute and 51.5 MB; one drive 2 threads, 0.11 CPU s a minute (the worker 0.046), 72.8 MB;
  two drives 3 threads, 0.078 CPU s a minute (the worker 0.031), 83.2 MB. About 10 MB per
  thread; the processor time is in the noise.
- In the built app on the Windows runner (the Snap e2e job, tests/e2e/hang-record.spec.ts),
  CI run 49056518390 (head 30bebfc8e), before the quit guard was wired:
  - main held 10 s: the hang line was read 2.06 s into the hold, main still held, with
    readFileSync of settings.json on C: and the op "test hold";
  - idle 30 s, one drive (C:): 2 threads, the worker 0 CPU s a minute (busy 52 ms a minute),
    its io worker busy 44 ms a minute, main 186 MB; two drives (C: and D:): 3 threads, the
    worker 0.032 CPU s a minute, main 217 MB (another instance, just started); no watchdog:
    main 181 MB;
  - main held, then the app killed at 32 s: the next start wrote the gap line (31 668 ms)
    and said "Not responding 32 s from 02:36." in the shown tab, with Copy report;
  - THE QUIT PROOF: a quit with every drive answering ended the process in 193 ms (no
    watchdog: 244 ms); a quit with one io worker held reading a named pipe nobody writes to
    (the watchdog's count 1) had not ended the process 60 s on (it was killed then).
  So the quit guard is wired (index.ts: `onQuit` hands `quitGuard` to `app.once('quit')`,
  its line appended to app.log at once). Run 49055375545 (head 009d940c9) before it: the same
  readings for the first four checks; its two red checks were the spec's own (the stack
  reason an app from out/main gives, and a wait on the wrong list), fixed in 992505b01 and
  30bebfc8e. With the guard
  wired, the same check asserts that the quit ends within 5 s and that app.log holds the
  guard's one line. Its run on the build's head (57c4fb88a), CI run 49058193830, read, with
  the guard wired: the stuck quit ended the process in 308 ms, app.log holding the guard's
  one line; the control quit (every drive answering) 1596 ms; the hang line 1.89 s into a
  10 s hold with main still held; the heartbeat after the hold with no stall; the gap line
  (31 448 ms) and the notice "Not responding 31 s from 02:55." with Copy report; idle with
  one drive 2 threads, the worker 0.03 CPU s a minute, main 189 MB, with two drives 3
  threads and main 216 MB, no watchdog 182 MB. The control's 1596 ms (against 193 ms in the
  run before and 246 ms with no watchdog) is not explained: the session helper's 1.5 s hold
  at will-quit (session-helper/app-wiring.ts, QUIT_WAIT_MS) was looked at first, and it
  needs a setting turned on, which this app does not have. So the spec now takes that
  control three times and asserts each under the plan's 5 s (a reading above it fails the
  check, and the three readings are in the run's readings file); the review round's run
  is linked from the pull request.

### Review round (one pass, new commits on the build)

An independent review of the build found eleven points, none a blocker; each is fixed or
answered here.

1. A counts line past 16,384 characters was cut to broken JSON by the worker (200 rows of
   80-character names run to about 25 KB). Now the line is made whole: the lightest rows
   are summed into the 'other' row until it fits (`takeSyncCountsLine`, `MAX_LINE_CHARS`),
   and the worker writes a line from main whole or not at all (a line over
   `MAX_APPEND_CHARS` is not written and app.log says so). `boundLine`'s 2,048 cap now has
   tests (shrunk, untouched when small, the short last form).
2. `dialog.showErrorBox` could be a getter or frozen on a real Electron export and the wrap
   would be silent. `reportUserWaitFlag` (called once from the start block, when the log
   is ready) puts one line in app.log when the wrap did not take; the e2e check asserts the
   wrap marker on Electron's own `dialog` and that app.log holds no such line.
3. Two gates were pinned only by comment: the worker never requires node:inspector on a
   stable build (a test runs `run()` and reads what it asks Module._load for), and the e2e
   hooks' three conditions (`e2eHooksOn`, a truth table; index.ts is pinned to ask only it
   and to set the three globals only inside `if (e2eHooks)`).
4. A drive's one-second deadline now starts when its io worker's thread is up (the
   'online' event), not when the job is posted; a look of the worker thread that comes a
   second or more late counts only one look's time toward every deadline (it cannot judge
   a drive by its own late clock; the starved part is taken off, so starving again and
   again delays the mark and cannot stop it); a thread not up in 10 s is thrown away and
   its job sent to a new one. A
   false "F: did not answer" in the notice was the misreading to prevent.
5. The wrapper's hot path no longer makes an object, a closure or a key string per call
   (two locals, a table of drive letters, the counts as nested maps). Re-measured with the
   same bundle and harness (Node 24, a stand-in readFileSync, median of five runs of two
   million): the lane base's wrapper 60 ns; label off 103 ns (was 155); the label, every
   build, 177 ns (was 196); the label and the counts, a beta, 234 ns (was 443); a call on a
   descriptor 105 to 109 ns (was 120 to 140).
6. The quit guard also counts a drive that answers but has held a job a quarter second or
   more (the worker keeps `late` in shared memory beside `stuck`; the log drive being late
   suppresses the guard's app.log line as being stuck does). Only a job in flight under
   about half a second (LATE_MS plus one look), or on an io worker still starting, is left
   out.
7. `hangWatchState` and the worker's 'ready' message were used by a test alone: removed
   (the test reads the first heartbeat instead).
8. The e2e spec: the quit bound is the plan's 5 s (was 10 s); the control quit is taken
   three times; `HANG_RESULTS` is the variable's name in ci.yml as in the plan. The spec
   still carries its own copies of `relaunchAt` and `hardKill`: importing them from the
   Codex helper file would put the word codex into a new test file, and the WP1 gate's
   test predicate (P13) matches any such file, which the lane may not add. The two extra
   test globals sit under the same gate (listed above). PART 1's commit has no tests of its
   own; they arrive with the commit that runs the worker.
9. The control quit's 1596 ms: see Measured.
10. A descriptor closed by an async fs.close and reused by an async fs.open keeps the old
    names until its next openSync or closeSync: a label only, never an answer (a comment
    says so at the map).
11. A UNC drive reaches the lines, the notice and the Copy report as '\\server\share', as the
    plan's drive rule says (the drive letter or the share). For the pre-stable round: whether
    the report a user sends should name only the server. Nothing was changed.

The first CI run of this round (49063138614, head fef0976ab) passed every job but the hang
record check, whose stuck-drive test read the worker's drives at one moment and main's
stuck count a moment later: it saw the count at 1 with the drive still listed as answering
(the drive went down between the two reads). The worker now answers a state read with the
stuck count it read in the same turn as its drives (`stuck`; main's own later read is
`stuckInMain`), and the check waits for the drive's own state as well. The same run read
the control quit three times at 203, 174 and 265 ms, so the 1596 ms before was an outlier;
the hold, the idle cost (one drive 2 threads, the worker 0 CPU s a minute and busy 46 ms a
minute; two drives 3 threads, 0.062 CPU s a minute) and the gap and notice readings were as
before.

New mutants, each applied alone and killed (at least one test fails): N1 counts-line-unbounded,
N2 long-line-written, N2b long-line-cut, N3 boundline-unbounded, N4 wrap-not-reported, N5
index-no-report, N6 inspector-always, N7 hooks-ignore-packaged, N7b hooks-need-no-dir, N8a
index-gate-true, N8b index-globals-ungated, N9 boot-counted, N10 boot-no-restart, N11
late-look-old-bound, N12a late-not-stored, N12b guard-ignores-late, N12c late-not-read, N12d
logstuck-ignores-late, N13 boot-clock-from-post, N14 drive-letter-off, N15 cap-lost-on-files,
N16 keys-not-counted, N17 keys-not-reset, N18 report-reset-lost, N19 state-without-stuck, N20
main-overrides-stuck, N21 state-without-hooks. N15 and N18 survived first
(a guard the next line made redundant, which also kept an empty map per name past the cap; a
reset nothing read): the guard was merged into one and a test now reads the reset. The first
round's M1 to M4, M9, M19, M20, M25 and M28 were run again after the hot-path rewrite, all
killed.

### ADR-009 surfaces (for the pre-stable adversarial round; betas skip the pass)

1. New worker threads in main: eval workers from bundled text (`?raw` imports), with an
   empty environment; no code read from disk at run time.
2. The test hooks: three globals in main (`__cccHoldMainForTest`, `__cccHangStateForTest`,
   `__cccStickDriveForTest`) and `CCC_E2E_WATCH_ALSO`, only with `CCC_E2E_WATCHDOG=1`, an
   e2e data folder and an app that is not packaged; no IPC channel, nothing the preload or a
   page can reach. The worker's state read and its stuck-drive job are refused without them.
3. File writes off main: the io worker writes only the two files of the log folder by name
   (a whitelist) and the heartbeat at the path main gave it; rotation as app.log; the
   heartbeat written beside and renamed over.
4. An untrusted file read back: the last run's heartbeat (64 KB at most) is parsed in the
   io worker and every field is checked and bounded by `noticeOf` before a line or the
   screen sees it.
5. Data to the renderer: the notice's text and report ride the existing diagnostics
   snapshot channel (no new IPC channel); Copy report puts the report on the clipboard.
6. What leaves main: base names and drive names only (G1 and the e2e check pin no folder);
   the counts hold base names with hex runs folded, on betas, in the logs folder.
7. Electron's `dialog.showErrorBox` is wrapped (same arguments, same answer; a flag around
   it), and the quit guard ends the app's own process (`process.kill` of its own pid) at
   `quit` while a drive does not answer or has held a job a quarter second, after one line
   appended to app.log.
8. A UNC share's server and share names are the drive in a line, the notice and the Copy
   report (see the review round, point 11).

### User-facing surfaces

The freeze paragraph in `src/shared/app-knowledge.ts` (no em dash), the freeze tip in
`src/renderer/tips-library.ts`, `docs/USER_GUIDE.md` and the 2.1.3-beta.37 changelog entry
(CHANGELOG.md regenerated) say what a hang now leaves behind; the pinned sentences in
`beta34-release-copy.test.ts` change with the copy. The README needs nothing (it does not
describe freezes), and neither does the What's New card (the changelog entry is its text).

### A red after the merge: run 49079356442 (aggregate 410bc5813)

- Snap e2e (windows-2025), "Run the hang record check", test 1 ("main held 10 s: the hang
  line is written while main is still held, with the label set before the call") was red at
  hang-record.spec.ts:233: the hang line's ops were `['start of powershell.exe', 'test hold']`
  where the spec asked for `['test hold']`. Tests 2 to 5 passed, and test 1 had passed at
  f4508f7bd in run 49075192862.
- Root cause: the recorder was right. The hold was sent just after the start hook, 1.8 s
  after the watchdog started (worker 07:05:17.081, hang from 07:05:18.857), while the app's
  start-up was still starting Windows PowerShell of its own: in every launch on Windows the
  scripts folders' owner-only rule (index.ts secureScriptFolders, then owner-only-folders.ts
  runWindowsPowerShell), and where Claude Code is not on PATH also startClaudeAtBoot's PATH
  read from the registry (windows-registry-path.ts readRegistryPaths). Each is an execFile the
  child_process wrap times as "start of powershell.exe" (main-thread-timing.ts, timedStart).
  Playwright's app.evaluate reaches main through the Node inspector, which can run it as a V8
  interrupt inside JavaScript main is already running, so the hold ran nested in that start:
  its op at depth 0, the hold at depth 1. Nothing else can leave an op under the hold, as
  every timedStart op ends in a finally of the same synchronous call. The line named both,
  outermost first, and blamed the hold's readFileSync of settings.json, as it should.
- Fix, the test and not the recorder: tests/e2e/helpers/hang-ops.ts (holdOpsProblem) asks
  that the hold be the innermost op and named once; call, file and drive stay exact. The
  spec uses it at the hang line (:233) and the gap line (:282). Red first: the unit check
  tests/unit/e2e-hang-ops.test.ts refused the list this run wrote under the old exact rule
  (4 of 5 red) and passes under the new one. What the hang record promises the user, the
  file the app was reading or writing and its drive, is still pinned exactly.
- A dispatch green at attempt 1 is still needed before beta.37 is cut (no re-run).
- The same run's other red, recorded here as the merge check asked; its cause is NOT
  proven. Helper (windows-2025), job 150970615261, Test step: probe_transport's
  a_frame_sent_a_byte_at_a_time_must_still_come_whole_in_time panicked at
  helper/tests/probe_transport.rs:122 (hold_from, called from :1586), `hold --detach` failed:
  "the holder (process 1528) did not write its record in 15 seconds" (20 passed, 1 failed).
  Times: the test reported before it ended at 07:02:57.166 (the suite runs these tests one
  at a time), and this one was reported failed at 07:03:14.451, 17.3 s later. The 15 s is the
  helper's own wait for a holder's record (helper/src/main.rs DETACH_WAIT), not a test bound.
  In the same binary run every other test that starts a holder took 0.14 to 0.62 s in all,
  holder start included, and in the green run 49075192862 this same test took its by-design
  10.1 s. The holder neither exited nor wrote its record; it was killed at the deadline, so its
  own words (read only when it exits before it is ready) were not captured, and the job log
  holds nothing more. A 15 s wait missed by a holder that normally starts in well under a
  second is not a slow runner's margin, and no holder defect is shown either, so nothing was
  changed. If it comes back, the evidence to take is the holder's stderr and the store folder
  at the deadline.
