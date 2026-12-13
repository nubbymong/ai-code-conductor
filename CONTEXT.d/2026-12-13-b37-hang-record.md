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
  wired, the same check asserts that the quit ends within 10 s and that app.log holds the
  guard's one line; its run on this lane's final head is linked from the pull request.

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
   `quit` while a drive does not answer, after one line appended to app.log.

### User-facing surfaces

The freeze paragraph in `src/shared/app-knowledge.ts` (no em dash), the freeze tip in
`src/renderer/tips-library.ts`, `docs/USER_GUIDE.md` and the 2.1.3-beta.37 changelog entry
(CHANGELOG.md regenerated) say what a hang now leaves behind; the pinned sentences in
`beta34-release-copy.test.ts` change with the copy. The README needs nothing (it does not
describe freezes), and neither does the What's New card (the changelog entry is its text).
