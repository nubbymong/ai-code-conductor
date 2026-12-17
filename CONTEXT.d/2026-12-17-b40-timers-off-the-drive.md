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
  (about 612 reads an hour on the drive that stalls).

### What this pull request does

1. **`readConfigChecked(key, { kept: true })`** (`src/main/config-manager.ts:382`, the option at `:402`,
   a good read kept at `:450`). For a key in KEPT_CONFIG_KEYS (`:264`, `settings` only) it answers from the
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
   at first use, unref'd, ended after 60 s with nothing to do (`:50`). A job is one synchronous call
   sequence on the thread (open, use, close): no handle is held between turns, so a Windows rename over
   the file is never lost to ours (the beta.39 review's finding). Jobs: `gain` (what a growing file
   gained, with the identity read from the OPENED file before any byte is read; 'same', 'grew', 'whole',
   'ends' with the tail's cut first line marked, 'changed' with no bytes, or an errno-named error) and
   `peek` (does the path exist, as lstat says). In order per drive; at most 64 waiting (`:52`), the 65th
   refused and asked again by its caller at its next tick; the main thread never waits and never reads
   the file itself instead. A thread that fails answers what waits as an error and is started again at
   most 3 times a minute, then said once in app.log. Paths come from the main process only; the worker
   refuses anything that is not an absolute path or a job it knows, and holds the numbers it is given to
   8 MiB.
3. **The tail** (`src/main/providers/~/telemetry.ts`; `~` is the second harness's name, as in the
   ratchet's keys). `claim()` (`:1039`) reports the claim at once and sends the first `gain` job last;
   the 500 ms timer (`:1083`) sends one job per watch and nothing while one is out (`requestRead` `:1269`);
   `onGain` (`:1309`) applies the answer: the identity is compared with the claimed one BEFORE any byte
   is used, another file gives 'changed' and the claim is let go at the next tick as before, a smaller
   file starts again from its head and tail, a cut last line waits, `countBetween` is unchanged,
   `offset` moves only when an answer is applied, and the allowance mark is asked once per answer that
   is read (`askAllowanceAfter` `:1282`) and no longer at every tick. A claim number rises at every
   claim, release and stop, and an answer with another number is dropped (the old `claimedPath` check
   would not catch the same rollout claimed again). `readNew` and `readSpan` are gone.
4. **The pick file's poll** (`pollPick` `:1489`): a `peek` job, one at a time, instead of an lstat at
   every tick of a picker launch (250 and 500 ms, no limit while the picker is open). Only when the peek
   says the file is there does `readPick` (`:1442`) run as today, with its folder checks and its no-follow
   open. The 30 s claim search after a launch stays as it was.
5. **The quit.** `shutdownFileThreads()` (index.ts, the teardown step beside `stopFreezeWatchdog()`) ends
   every thread without waiting for a job and drops what waits. A thread held in a file call on a drive
   that does not answer cannot be interrupted, and the process waits for its threads at its end: that is
   the case the freeze watchdog's quit guard (`quitGuard`, freeze-watchdog.ts) already ends the process
   for, so it is covered by the same guard and the threads are unref'd. A test holds a job that never
   answers and shows shutdown returns at once and terminates without awaiting.
6. **The ratchet** (`tests/unit/architecture/sync-fs-ratchet.json`): `src/main/providers/~/telemetry.ts`
   20 -> 16 (the open, fstat, read and close of `readNew`). No figure rose; no other file moved.
7. **A test default.** Unit tests run with fake timers and expect a read's result in the turn that asked
   for it, and the isolation guard refuses a worker thread made in a unit test. `tests/unit/setup.ts`
   sets `globalThis.__cccFileThreads` to an in-process reader (`tests/helpers/in-process-file-threads.ts`:
   the worker's own job function, called directly, with Node's own fs). `defaultFileThreads()` returns it
   when set; the app never sets it. So no existing telemetry test changed.

### Where it moved from the plan's lines

- config-manager.ts `readConfigChecked` :320 in the plan, :375 at the beta.39 lane tip, now :382.
- telemetry.ts: claim :~1040 (now :1039), release (now :1172), `readNew` :1258-1313 (replaced by
  `requestRead` :1269 and `onGain` :1309), `readPick` :~1410 (now :1442), the returned watch (now :1700 on).
- `sync-fs-ratchet.json` carries one figure for the tail's file, not the three the plan named.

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
- `tests/unit/main/file-thread.test.ts` (39 cases): red (module not found) before; green after.
- `tests/unit/providers/~/telemetry-tail-off-thread.test.ts` (15 cases): red 14 of 14 before the change,
  green after. The reader here is a stand-in the test holds: a job runs when the test says, so the file is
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

This pull request touches no path of the ADR-009 table by name. What the round should still see:

- The rollout's identity check (device and file id) moves to a worker thread (`file-thread-worker.cjs`
  `gain`), and the main thread compares the answer's identity with the claimed one again before it uses
  a byte. The thread opens with a plain read-only `open` as the main thread did; it follows a link at the
  path as before, and the identity check is what stops another file being read.
- A worker runs from its text (inlined at build time like config-read-worker.cjs and the freeze
  watchdog's workers; nothing is loaded from the app archive at run time), with an empty environment,
  started from the main process only. It takes a job only from the main process; no path comes from a
  window, and the numbers it is given are bounded.
- `account-web-sessions.json`, credential folders and the updater are not touched. The eight settings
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
- Not in this pull request, with their numbers: the claim search's own file calls after a launch (30 s,
  after Start), the accounts' own check (about 500 calls an hour, in 25 bursts, credential code with
  synchronous link checks on purpose), `readPick`'s and `pickFolderIntact`'s folder checks once the peek
  says the file is there.

### Checks outside the unit suite

- Typecheck (node, web, bridge) clean from a removed build cache; the CI-wide guards run over the touched
  tests and the tests that import the changed modules (142 files, 3,276 tests green locally; the
  host-quarantined files run in CI only).
- The WP1 legacy-harness gate sees ONE new matched path from this pull request: the telemetry tail test
  (`tests/unit/providers/~/telemetry-tail-off-thread.test.ts`, predicates P01, P07 and P13). Its manifest
  digest moves for that path only (the digest is over path and predicate ids, not line counts); the
  ledger row is the lane owner's to add. No other matched path was added, removed or given another
  predicate, and no new file names the harness except that test.
- The result of the dispatched CI run is on the pull request.
