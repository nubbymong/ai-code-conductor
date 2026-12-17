## 2026-12-17 -- FRZ40 pull request 1: the rollout tail, the pick file's poll and the eight settings readers leave the main thread (beta.40)

Built on 4ecf8bf62 (the beta.39 integration branch), branch fix/b40-timers-off-the-drive. This is the
first of four pull requests of lane FRZ40 ("the window never waits for a drive or a program that a
timer asked for"). It ships in 2.1.3-beta.40. The rule it builds to is ADR-058: nothing a TIMER
starts waits for a drive or a program on the main thread. A drive that does not answer is not this
app's doing; stopping with it is.

### Why (the app's own records, 17 Dec 2026)

- Beta.39 answers settings.json from memory. About 2,270 of the 3,602 timed file calls an hour on the
  drive that stalls remain, so a ten second stall would still hold the window nearly every time.
- The rollout tail is the worst of what remains: the 500 ms timer opened, fstatted and closed the
  rollout at every poll, changed or not, about 4,370 opens an hour while a session is open. Four freezes
  of 24.3, 14.9, 6.7 and 4.2 s on 14 Dec 2026 (50 s) and one stall of 2.0 s were in those calls. Its own
  comment said a quiet rollout costs one stat; it cost an open, an fstat and a close.
- Eight readers of settings.json (`readConfigChecked`) were left on a direct read by beta.39
  (about 612 reads an hour in beta.38).

### What this pull request does

1. **`readConfigChecked(key, { kept: true })`** (`src/main/config-manager.ts:423`, the option at `:448`,
   a good read kept at `:496`). For a key in KEPT_CONFIG_KEYS (`:300`, `settings` and, since the small-stores pull request, `configs`) it answers from the
   text kept after the last good read or write, with no file call, outcome 'ok', a fresh parse each
   time (config-kept.ts rule f). With nothing kept it reads the file as today and keeps a good read.
   A key that is not kept ignores the option. Used by the eight readers: conductor-tools-switch.ts
   (`readConductorToolSettings`), index.ts (the user-skills `settings` closure), provider-accounts.ts
   (`readSettings` and `providerOnNow`), providers/compose.ts, session-helper/app-wiring.ts,
   tokenomics/tokenomics-service.ts, ipc/upgrade-move-handlers.ts. NOT given to persist-latch.ts
   (`loadConfigLatched` and the recovery read) nor to `readConfigDetailed` (the renderer's bulk load): they
   must see the file. Two existing tests that spell the call's arguments changed by that one word
   (`conductor-tools-switch.test.ts` and the user-skills wiring test); their meaning is the same.
2. **The file thread** (`src/main/file-thread.ts`, `src/main/file-thread-worker.cjs`, run from its text
   as config-read-worker.cjs is). One worker thread per drive (`driveOf` of main-thread-ops.ts), started
   at first use, unref'd, ended after 60 s with nothing to do (`:61`). A job is one synchronous call
   sequence on the thread (open, use, close): no handle is held between turns, so a Windows rename over
   the file is never lost to ours (the beta.39 review's finding). Jobs: `gain` (what a growing file
   gained, with the identity read from the OPENED file before any byte is read; 'same', 'grew', 'whole',
   'ends' with the tail's cut first line marked, 'changed' with no bytes, or an errno-named error) and
   `peek` (does the path exist, as lstat says). In order per drive; at most 64 waiting (`:63`), the 65th
   refused and asked again by its caller at its next tick; the main thread never waits and never reads
   the file itself instead. A thread that fails answers what waits as an error and is started again at
   most 3 times a minute, then said once in app.log (said again only after a thread has answered a job; a
   thread that has answered one is a working one, so a later idle end is not a restart). Paths come from
   the main process only; the worker
   refuses anything that is not an absolute path or a job it knows, and holds the numbers it is given to
   8 MiB.
3. **The tail** (`src/main/providers/~/telemetry.ts`; `~` is the second harness's name, as in the
   ratchet's keys). `claim()` (`:1051`) reports the claim at once and sends the first `gain` job last;
   the 500 ms timer (`:1096`) sends one job per watch and nothing while one is out (`requestRead` `:1293`);
   `onGain` (`:1333`) applies the answer: the identity is compared with the claimed one BEFORE any byte
   is used, another file gives 'changed' and the claim is let go at the next tick as before, a smaller
   file starts again from its head and tail, a cut last line waits, `countBetween` is unchanged,
   `offset` moves only when an answer is applied, and the allowance mark is asked once per answer that
   is read (`askAllowanceAfter` `:1306`) and no longer at every tick. A claim number rises at every
   claim, release and stop, and an answer with another number is dropped (the old `claimedPath` check
   would not catch the same rollout claimed again). `readNew` and `readSpan` are gone. Until the first
   answer the claim's read state is the run's own, marked as not counted (review round 1): a claim that
   ends first settles the run with its windows kept as gaps, as an unfinished count does. A second tab
   on the same conversation takes the keeping over (`emit`) with a read state built beside the first,
   with no windows; when the tab that kept it left gaps, that state is marked as not counted too and its
   offset goes back to 0, so the next tick reads again from the start with the run's windows (recheck).
4. **The pick file's poll** (`pollPick` `:1527`): a `peek` job, one at a time, instead of an lstat at
   every tick of a picker launch (250 and 500 ms, no limit while the picker is open). Only when the peek
   says the file is there does `readPick` (`:1480`) run as today, with its folder checks and its no-follow
   open. The claim search of a launch that has not found its rollout (a 250 ms poll of the day folders)
   stays as it was; see "Not in this pull request" for what it still costs (it is NOT a 30 s search for a
   picker launch).
5. **The quit.** `shutdownFileThreads()` (index.ts, the teardown step beside `stopFreezeWatchdog()`) ends
   every thread without waiting for a job and drops what waits. A thread held in a file call on a drive
   that does not answer cannot be interrupted, and the process waits for its threads at its end. The
   freeze watchdog's quit guard (`quitGuard`, freeze-watchdog.ts) ends the process for that, but it knows
   only the drives it probes (the log folder, the resources folder, the home folder, the heartbeat's
   folder), and a rollout can be on another. So (review round 1) the threads count themselves:
   `heldAtQuit` (file-thread.ts) is how many still had a job out for 250 ms or more at the teardown, and
   index.ts hands `fileThreadsHeldAtQuit()` to `quitGuard` as its `late` count at the app's 'quit' event
   (`app.once('quit', ...)`, beside the watchdog's own hand-over, whether or not the watchdog runs). An
   ordinary quit has no job out, and the guard ends nothing. The writer of its one line (`quitLog`,
   index.ts) became one constant used by both; the call site count of the ratchet is unchanged. A test
   holds a job that never answers and shows shutdown returns at once and terminates without awaiting.
   (Recheck) That 'quit' listener ends the threads itself, as its first step, before the guard reads the
   count. An update install (ipc/update-handlers.ts) and SIGTERM leave through `app.exit`, which skips the
   quit teardown (hard-exit.ts), so on those two exits nothing else had ended the threads: the count was
   0 with a thread stuck, and the guard that is written to hold "whatever the watchdog does" ended
   nothing. A second shutdown finds nothing waiting and keeps the larger figure, so a normal quit, which
   runs the teardown first, is unchanged.
6. **The ratchet** (`tests/unit/architecture/sync-fs-ratchet.json`): `src/main/providers/~/telemetry.ts`
   20 -> 16 (the open, fstat, read and close of `readNew`). No figure rose; no other file moved.
7. **A test default.** Unit tests run with fake timers and expect a read's result in the turn that asked
   for it, and the isolation guard refuses a worker thread made in a unit test. `tests/unit/setup.ts`
   sets `globalThis.__cccFileThreads` to an in-process reader (`tests/helpers/in-process-file-threads.ts`:
   the worker's own job function, called directly, with Node's own fs). `defaultFileThreads()` returns it
   when set; the app never sets it. So no existing telemetry test changed.

### Where the lines moved (base 4ecf8bf62 to this branch)

- config-manager.ts `readConfigChecked`: 375 to 382.
- telemetry.ts: `claim` 1035 to 1039, `release` 1164 to 1184, `readNew` (1258) replaced by `requestRead`
  (1280) and `onGain` (1320), `readPick` 1409 to 1465, `stop` 1722 to 1802, `readSpan` (813) removed.
- `sync-fs-ratchet.json` carries one figure per file: the tail's file falls from 20 to 16.

### Where I chose differently from the plan, and why

- The brief said the tests would use "the real worker from its text". The test isolation guard refuses a
  `Worker` made in a unit test (only a toolchain script in node_modules starts), so the worker's job
  function is required as a module (`file-thread-worker.cjs` exports `runJob(job, fs, path)`, as
  hang-io-worker.cjs does) and run on the real file system in a temp folder, and the thread management
  (one per drive, order, the 64, a thread that dies, the idle end, the quit) is tested with stand-in
  workers (as freeze-drive-probe.test.ts does). The real thread was run in the bench below, outside vitest.
- "Give the watch an in-process reader through its options": the option exists (`fileThreads`), and the
  default for all existing tests is set once in tests/unit/setup.ts instead of in 11 test files, so
  none of their meaning could change.
- The first answer of a claim, 'changed': it is not acted on inside the claim (it would nest a claim in
  a claim); it sets the same flag the tick has always read, so the claim is let go at the next tick, as
  before.
- `claim()` now sets the tail timer before it sends the first job (the first read used to be first), so
  an answer that arrives in the same turn finds the claim fully set up.

### Tests, red first

- `tests/unit/config-checked-kept.test.ts` (16 cases): red 7 failed of 16 before the change (100 reads
  made 100 file reads, an own write was read back from the file, ...), green after. Controls: without the
  option the file is read every time, and a source check that every `readConfigChecked('settings', ...)`
  call of the eight readers carries `kept: true` and persist-latch does not.
- `tests/unit/main/file-thread.test.ts` (50 cases): red (module not found) before; green after. Review round 1 added 9 (below), the recheck 2.
- `tests/unit/providers/~/telemetry-tail-off-thread.test.ts` (22 cases): red 14 of 14 before the change,
  green after (review round 1 added 5, the recheck 2). The reader here is a stand-in the test holds: a job runs when the test says, so the file is
  read as it is THEN, and is answered when the test says, or never.
- The existing telemetry tests (12 files not marked host-quarantine) and the files that import the
  changed modules are green unchanged; the four host-quarantine telemetry files run in CI only.
- Mutants, each red on the green baseline, each restored: the identity check after the bytes are used
  (1 red); the claim number not checked (1); two jobs in flight (5); the main thread reading the file
  when the thread refuses (1); `{ kept: true }` answering for a key that is not kept (1); the option given
  to persist-latch (1).

### Measured (a test bench, not the installed app)

Ten minutes each, real clock, real threads, plain node (not vitest, not the app): fake rollouts of about
120 KB in a temp folder, the watch from the lane base (before) and from this branch (after), 1 and 4
watches, quiet (no append) and growing (one token line per rollout every 5 s). The eight runs of a round
shared the machine, so the CPU rows carry that noise; the call counts do not. Script and bundles are
scratch files, not committed.

| watches | file | main thread: rollout open/fstat/close calls | main thread: time inside the 500 ms timers | the file thread's own CPU (its start included) | append to figure, p50 / p95 / max |
|---|---|---|---|---|---|
| 1 | quiet, before | 1,174 / 1,173 / 1,174 | 361 ms | none | none |
| 1 | quiet, after | 1 / 0 / 1 (the claim's own first read) | 111 ms | 468 ms | none |
| 1 | growing, before | 1,175 / 1,174 / 1,175 | 347 ms | none | 250 / 494 / 515 ms |
| 1 | growing, after | 1 / 0 / 1 | 92 ms | 405 ms | 267 / 469 / 515 ms |
| 4 | quiet, before | 4,708 / 4,704 / 4,708 | 756 ms | none | none |
| 4 | quiet, after | 4 / 0 / 4 | 102 ms | 562 ms | none |
| 4 | growing, before | 4,708 / 4,704 / 4,708 | 713 ms | none | 236 / 467 / 516 ms (476 appends) |
| 4 | growing, after | 4 / 0 / 4 | 91 ms | 624 ms | 249 / 470 / 514 ms (476 appends) |

- The tail's file calls on the main thread fall from one open, one fstat and one close per watch per
  tick (4,708 in 10 minutes for 4 watches, about 28,000 an hour) to the claim's own once-per-claim
  first-line read and lstat. Every one of the 119 and 476 appended figures arrived.
- The 91 to 111 ms left inside the timers is the cost of posting one job (about 0.02 ms a tick). On a
  healthy drive the main thread's time in these timers fell by 3.3 to 7.8 times (4 watches, quiet: 756 to 102 ms in
  10 minutes). The gain is small on a healthy drive and it is the stall that matters: on a drive that
  does not answer, the 4,700 calls above each wait for it on the main thread before, and none does after.
- Delay from append to figure: the same to within a tick (the max is 515 and 514 ms against 515 and 516;
  the rollout is polled every 500 ms and the answer takes one round trip to the thread, a millisecond or
  two). Nothing is more than one tick (500 ms) later than before.
- The thread's CPU is its whole run, including starting the thread and loading its text (not separated
  here). Idle after the last watch stops: the thread ends after 60 s.
- The main thread's total CPU over the run (172 to 422 ms after, 484 to 953 ms before) is too noisy to
  quote as a gain with eight runs sharing the machine; the call counts and the timers' time are the
  measure.

### ADR-009 note (for the pre-stable round)

This pull request touches three paths the ADR-009 table matches, and the round should read them as
paths, not only as the notes below:

- `src/main/ipc/upgrade-move-handlers.ts` (the table's `src/main/ipc/**`): the settings read behind the
  handler answers from the kept text. No channel, schema or payload changed.
- `src/main/provider-accounts.ts` (:42 and :84) and `src/main/providers/compose.ts` (:49), which are
  account code by concern: the same one-word change, the settings read answers from the kept text. No
  account, credential or identity rule changed.

What else the round should see:

- The rollout's identity check (device and file id) moves to a worker thread (`file-thread-worker.cjs`
  `gain`), and the main thread compares the answer's identity with the claimed one again before it uses
  a byte. The thread opens with a plain read-only `open` as the main thread did; it follows a link at the
  path as before, and the identity check is what stops another file being read.
- A worker runs from its text (inlined at build time like config-read-worker.cjs and the freeze
  watchdog's workers; nothing is loaded from the app archive at run time), with an empty environment,
  started from the main process only. It takes a job only from the main process; no path comes from a
  window, and the numbers it is given are bounded.
- The quit guard (freeze-watchdog.ts `quitGuard`, which ends the process at 'quit') now also takes a count
  from the file threads (index.ts: `late: () => fileThreadsHeldAtQuit()`). The count is a number made in
  the main process from jobs the main process sent; no channel, no preload change, nothing from a window
  reaches it. It ends the process only when a thread still had a job out for 250 ms at the teardown. Since
  the recheck the 'quit' listener ends the threads itself, as its first step, before the guard reads the
  count, so the guard can also end the process on the update-install exit and on SIGTERM (both leave
  through `app.exit` and skip the quit teardown). No updater file is edited: the install path in
  `ipc/update-handlers.ts` is untouched and only reaches the same listener.
- `account-web-sessions.json` and credential folders are not touched, and no updater file is edited. The eight settings
  readers now answer from the text kept by beta.39's rules; a hand edit of settings.json while the app
  runs is seen after an asynchronous check, as for `readConfig` (config-kept.ts rule d), where it was seen
  at once before for these eight.
- No file of the SSH status line's blast radius was edited (pty-manager.ts, providers/claude/ssh-shim.ts,
  ui-detection.ts, the ssh-tmux files, ansi-strip.ts, statusline-watcher.ts), so the live SSH matrix does
  not apply.

### Surfaces (point S)

- `src/renderer/changelog.ts` with `CHANGELOG.md`: one line, in a new 2.1.3-beta.40 entry above beta.39.
- `src/shared/app-knowledge.ts`, `src/renderer/tips-library.ts`, `docs/USER_GUIDE.md`, `README.md`, the
  guided tour and the Feature Guide cards: nothing changes for this pull request. Nothing is on screen
  that this one changes (the freeze lines of app-knowledge, tips and the guide are pull request 4's;
  the update check's paragraph is pull request 3's).

### Left for the other pull requests of FRZ40

- Pull request 2: the small stores (account-web-sessions, remote-machines, configs, the review counts)
  from memory, the two usage files saved from the file thread (a `save` job), git found once and a branch
  read from HEAD, and the lowering of the ratchet there. It needs this file thread and pull request 3's
  folder proof.
- Pull request 3: the credential folder's access list proved off the thread, and the update check asking
  one address (the gh legs removed; defaults: removed, one second try after 3 s).
- Pull request 4: Tokenomics counting once, the `cpu` field of a freeze, the hourly program starts and
  process rows, This week in Services and its raise (default: Slow, on betas, once per cause until
  Services is opened), the account view's ERR_ABORTED line.
- Not in this pull request, with their numbers: the claim search's own file calls (a 250 ms poll of the
  day folders; 30 s after Start for a launch with no picker, but WITHOUT an end for a picker launch once
  a new conversation is picked and until its rollout appears, and after a claim is let go from the tail
  timer: measured at 240 directory reads and 1,920 lstat calls a minute, about 36 calls a second; it needs
  a home in a later pull request of this lane, a `list` job on the file thread or a back-off), the pick
  folder's hourly touch (a look at the folder and a set of its time, once an hour), the accounts' own
  check (about 500 calls an hour, in 25 bursts, credential code with synchronous link checks on
  purpose), `readPick`'s and `pickFolderIntact`'s folder checks once the peek says the file is there.

### Review round 1 (an independent review of 96a211ef5; every finding fixed in the commits after it)

- MAJOR, a claim that ends before its first answer lost the conversation's earlier running time: at the
  base the claim read the rollout in the turn that made it, so the turns it proves were in the read
  state before anything could settle the run; now the state is empty until the answer, and a stop, a
  claim moved to another rollout, a first answer that is an error, or a thread that refuses every job
  settled the run as "all counted" and moved `until` to now. Reproduced as reported (two completed
  30-minute turns the app never kept; resume by id, stop before the answer: 0.02 minute kept, and the next
  resume then showed 0.02 minute instead of 60). Fixed in `claim()`: the read state is the run's own
  (`newRolloutReadState(run.windows)`) and marked as not counted until the first whole or head-and-tail
  answer replaces it. Five tests with a reader the test holds, each red before the fix (the kept entry
  carried no gaps): stop, a claim moved away, an error first answer (and a good second one that clears the
  mark), a thread that refuses every job, and a conversation that already had gaps and a counted part of
  them (both kept).
- MINOR, the record named the claim search wrongly: corrected in ADR-058 and above (a picker launch never
  arms the 30 s deadline; a claim let go from the tail timer starts the search again without it; the pick
  folder's hourly touch is listed). The unbounded walk is NOT changed here: it needs a home in a later
  pull request of this lane (a `list` job, or a back-off); the orchestrator is told.
- MINOR, file-thread.ts `said` and `failed`: both are now cleared when a thread answers a job (not when it is
  created), so a thread that starts and dies every time is one line (a simulation of 10 minutes with a job
  every half second: 31 starts and 1 line, was 10 lines), and an idle end after a past failure is not
  counted as a restart. Three tests, two of them red before.
- MINOR, the worker's message loop (the part the app runs and no test ran): the worker text is run in the
  test from `FILE_THREAD_WORKER_SOURCE` with a stand-in for `node:worker_threads`; a job message is answered
  `{ id, answer }`, a malformed one EINVAL, and the envelope is read by the main side's own code. Three
  tests; red with the envelope's field renamed.
- MINOR, the quit guard knew only the drives the watchdog probes: see item 5 (`heldAtQuit`, handed to
  `quitGuard`'s `late` at 'quit'). Four tests (the count, the drive counted once, the guard ending the
  process for a held thread and not for an ordinary quit, and the hand-over in index.ts); red before.
  One existing source test (freeze-hang-record.test.ts, "index.ts hands it to app.once('quit')") changed
  by the text of the extracted `quitLog` constant; its meaning is the same.
- NIT, the changelog line said any session's transcript; it names the second harness's session transcript once found
  (the claim search still reads the first line from a timer). CHANGELOG.md regenerated.

### Recheck of the review (two MINOR findings, fixed where the lane was merged into the beta.40 integration branch)

- MINOR, two tabs on one conversation (`emit`, the take-over; `keepRun`; a shared claim's read state is
  built with no windows): the tab that keeps the time closes before its first answer, and the fix of round
  1 keeps the earlier time as a gap. The second tab's answer then takes the keeping over with a read state
  that is not marked as not counted, so `keepRun` stored the time without the gap and the history was lost
  for good. Fixed at the take-over: when the kept entry has gaps, the second tab's read state is added to
  the not-counted set and its offset is 0, so the next tick reads again from the start with the run's
  windows. A keeper that left no gaps changes nothing (a control test: its take-over asks no read from the
  start), so an ordinary shared claim shows what it showed. The flaw itself predates this lane (the recheck
  measured the same loss at the base, for a rollout larger than head plus tail, once the second tab's own
  count ended; that case is not measured again here, and the re-read is meant to repair it too). Tests with a reader the test holds: two watches on one rollout, the first
  stopped before its answer, the second answered; red before (the kept gaps came out as none), green after
  (the gap stays, the next tick asks from offset 0, the time shows 2 x 30 minutes plus the run, and the next
  run shows the same).
- MINOR, the quit hand-over worked for a normal quit only (see item 5): the 'quit' listener now ends the
  threads first. A source test pins the order in the one listener (red before: the listener held only the
  guard); two module tests show a held job with no teardown before 'quit' counts 0 and counts 1 once the
  listener ends the threads, and that a normal quit, which ends them twice, keeps its count.

### Checks outside the unit suite

- Typecheck (node, web, bridge) clean from a removed build cache; the CI-wide guards run over the touched
  tests and the tests that import the changed modules (142 files, 3,276 tests green locally; the
  host-quarantined files run in CI only).
- The WP1 legacy-harness gate sees ONE new matched path from this pull request: the telemetry tail test
  (`tests/unit/providers/~/telemetry-tail-off-thread.test.ts`, predicates P01, P07 and P13). Its manifest
  digest moves for that path only (the digest is over path and predicate ids, not line counts); the
  ledger row was added in 4fbf40bf8. No other matched path was added, removed or given another
  predicate, and no new file names the harness except that test.
- The result of the dispatched CI run is on the pull request.
