## 2026-12-13 -- beta.37 lane HELPERPROBE: the 10 s probe test and the holder that wrote no record

Lane HELPERPROBE (branch fix/b37-helper-probe-holder-wait, base e9de5c9b6). The question:
why probe_transport's a_frame_sent_a_byte_at_a_time_must_still_come_whole_in_time takes
about 10 s when green while the other tests in the file take 0.01 to 1.12 s each in the
three runs read below (one, the away-clock test, 7.38 to 7.42 s, by its own design: a 4 s sleep and away clocks of 1 s and 2 s,
:556 to :572), and why on run 49079356442 its holder wrote no record within the helper's
own 15 s DETACH_WAIT. The occurrence itself is recorded in
2026-12-13-b37-hang-record.md. Outcome: the 10 s is the test's design, proven; the red's
cause is NOT proven (and the log cannot say whether the holder or the process waiting for
it was held). Round 1 changed nothing. Round 2 changed how a failed start is reported
(see "Round 2" below): the app gives the helper's real reason, and `hold --detach` names
the state it found, how long its wait lasted and the longest gap between two checks.
Round 3 names the last gap in the helper's line too, and stops giving the job note as the
reason; it is also the first round that changes what the app DOES: when the app's own
20 s wait ends `hold --detach`, the app now also ends the holder that start left (the
local start only). Round 4 narrows that end to a holder the timed-out start could have
started (never the next start's after a Restart, nor the one the clean-up before it
found), and takes the app's own wait from Node's mark of its timeout, so a helper that
could not be run is no longer reported as that wait and ends nothing. Still no wait is
longer.

### The green 10 s: by design, not a slow holder start

- The test (helper/tests/probe_transport.rs:1583) starts its holder with the same `hold`
  every other test uses (:1586, :113, :118), connects without acking the hello (:1587), and
  only then starts its clock (:1588) and feeds a whole ack one byte at a time, waiting up to
  2 s for an answer after each byte (:1597). It is waiting for the holder's whole-frame
  limit: ACK_TIMEOUT, 10 s (helper/src/serve.rs:360), given to the first frame's read
  (serve.rs:2470, `next_frame` and `read_next` at :2349 and :2364, where a limit that passes
  inside a frame closes the connection). The test asserts the timeout came and in under 16 s
  (:1607, :1608).
- The record wait does not overlap the byte feed: `hold` returns once the record is read,
  before the first byte is sent. The start is not slow: in the green runs everything this
  test does besides waiting out the 10 s limit (store folder, holder start, connect, end)
  fits in the 0.10 s left over. Start times were not measured one by one: the bound is each
  whole test's time, and every other test of the file ran 0.01 to 1.12 s in all in the
  three runs (0.01 to 1.11 s on windows-2025; not every one of them starts a holder; the
  away-clock test, 7.38 to 7.42 s, aside). The tests in this file take one lock
  (`one_at_a_time`, :39), so the time between two result lines is one test's own time.
- Measured, Test step, previous test's line to this test's line: run 49075192862 Helper
  (windows-2025) job 150957486340, 06:13:50.4654 to 06:14:00.5652 = 10.10 s; run
  49083880944 Helper (windows-2025) job 150984771421, 07:54:54.7527 to 07:55:04.8530 = 10.10
  s; run 49079356442 Helper (windows-11-arm) job 150970614754, 07:03:09.2774 to 07:03:19.3872
  = 10.11 s. That is 10 s of the holder's limit and at most ~0.1 s for store folder,
  holder start, connect and end together (a bound, not a per-step measure; the log has no
  per-step times).

### The red: a holder that wrote no record in 15 s, cause unproven

- Run 49079356442 (head 410bc5813), Helper (windows-2025), job 150970615261, Test step:
  - `07:02:57.1657400Z test a_held_program_gets_the_ctrl_c_its_terminal_sends ... ok`
  - `07:03:14.4509934Z test a_frame_sent_a_byte_at_a_time_must_still_come_whole_in_time ... FAILED`
  - `07:03:28.3650181Z ... panicked at tests\probe_transport.rs:122:5:`
  - `hold --detach failed:  / aicc-helper: note: this process's job does not let a process
    leave it, so the holder runs inside the job and ends when the job does`
  - `aicc-helper: the holder (process 1528) did not write its record in 15 seconds`
  - `test result: FAILED. 20 passed; 1 failed; ... finished in 31.55s`
- It failed inside `hold` (backtrace: hold_from :122, hold :114, the test :1586), before a
  single byte was sent: the byte-at-a-time design plays no part in it. Nothing the test does
  before that call differs from the other tests' holder starts but the folder and session
  names (temp_dir "store-slow", session probe-0009, away 60), which share nothing with any
  other test.
- What the 15 s message covers (helper/src/main.rs at base e9de5c9b6, :477 to :502, before
  round 2 replaced that loop; every main.rs line number in this list is a base line): the
  loop prints it when
  the deadline passed (`while Instant::now() < deadline`, :478) and its last pass had read
  no record with the holder's process id and seen no exit. That folds four states:
  1. no record file yet;
  2. a record file that did not read (`store::read` gave `Some(Err)`, store.rs:316);
  3. a wait that failed (`try_wait` gave `Err`, skipped by the `if let Ok(Some(..))` at
     main.rs:491 at base; round 2 records it, and the line then says `a check of the
     holder's process failed`); this needs a bad process handle, which the code does not
     make (detach.rs:345 to :347, held until the end);
  4. the process running `hold --detach` was not running for the last of the 15 s: the
     loop (read, `try_wait`, sleep 25 ms) makes NO read after the deadline, so a poller
     held for 15 s or more (or a runner paused as a whole) wakes past the deadline, kills
     the holder (:501) and prints the same line, even when the holder wrote a good record
     in the meantime (at base; since round 2 one more read follows the loop and each state
     prints its own line, see "How to read the new failure line").
  States 1, 2 and 4 cannot be told apart from the log.
- The holder's path to its record (serve.rs:3280 to :3321) has one wait in it, the store's
  lock (store.rs:265, LOCK_WAIT 10 s, store.rs:45). A lock that timed out ends the holder
  with an error, which `hold --detach` reports as "exited before it was ready"
  (main.rs:491 to :498 at base, :511 to :518 at the tip, each arm to its closing brace), not as this message; the store folder was new and only this holder
  used it. The rest (store prepare, record read, the pipe's bind with its user-only
  descriptor, 16 random bytes, the record's write with sync_all and rename) has no wait
  that could reach 15 s by itself.
- The note says the holder was started by the second CreateProcessW (detach.rs:342),
  inside the test process's job, because the first, with CREATE_BREAKAWAY_FROM_JOB
  (detach.rs:336), was refused. Passing holds print nothing, so the log gives no reading of
  the path the green holders took to compare it with.
- The runner was not slow around it. Test binaries before probe_transport took the same
  time as in the two green Windows runs (red / green / green): app_process 43.12 / 43.30 /
  43.12 s, bridge 45.25 / 48.19 / 45.66 s, console_hosts 27.13 / 27.00 / 27.08 s, hooks
  53.45 / 53.61 / 53.64 s, paste 7.81 / 8.43 / 7.89 s. The test after the red one,
  a_detached_holder_keeps_none_of_its_starters_handles, took 0.617 s (07:03:14.451 to
  07:03:15.068), and the next, a_second_holder_for_a_live_session_is_refused, 0.136 s. The
  binary's 31.55 s is the green 24.31 / 24.44 s plus the red test's 17.29 s less its usual
  10.1 s. One isolated stall of about 15 s or more. Normal speed before and after does
  NOT rule out a single pause of the whole runner (the VM) in between: such a pause
  holds every process alike and leaves no line in this log.
- Of the 17.29 s, 15 s is the wait. The other 2.29 s (store folder, the start of
  `hold --detach` and its CreateProcessW, the kill, the file reads, and the panic with its
  backtrace, RUST_BACKTRACE being on) cannot be divided from the log: resolving a debug
  test binary's backtrace on Windows can take that long by itself, so it does not show
  whether the stall began before the holder was created.
- How often: the 150 most recent failed ci.yml runs (created 2026-12-06T06:49Z to
  2026-12-13T06:58Z) hold 23 failed Helper jobs in 6 runs, 11 of them on Windows. Only job
  150970615261 carries "did not write its record"; the others failed on fake_cli_claude,
  fixtures and hooks tests or a compile error. The green denominator was not counted.
- No leftover holder: the job's orphan clean-up ended only `vctip` in the red and both green
  jobs.

### Verdict and what changed

- Not the test's byte-at-a-time sending: it starts after the record was read.
- Not a slow holder start specific to this test: the call is the one the other holder
  tests make; every other test in the run took 0.01 to 1.12 s in all, whatever start it
  includes (start times were not measured one by one; the away-clock test, 7.38 to
  7.42 s, waits by design), and this test's own start fits in the 0.10 s it has left
  beyond the 10 s limit in the green runs.
- A real holder defect a user could hit: not shown. One `hold --detach` in one run, on a
  runner at normal speed before and after, ended with no record seen for 15 s, and the
  evidence that would say why (whether a record file existed, what it held, what the
  holder was doing, how long the waiting process ran between its passes) was not taken.
  That is consistent with an outside stall of the holder (for example the system holding
  its start or its file write), with a stall of the waiting `hold --detach` process or of
  the whole runner (state 4 above), and equally with a rare holder hang; none is proven.
- What a user sees if it happens (the manager.ts line numbers here and in Round 2 are at
  the tip of round 4; helper-pty.ts and the remote scripts are untouched by this lane):
  the same `hold --detach` is how the app starts every
  session's holder, under the same 15 s DETACH_WAIT of the helper itself: the local start
  (src/main/session-helper/manager.ts:2321, with its own 20 s HOLD_TIMEOUT_MS at :670),
  the remote Unix start (src/main/remote-helper/scripts.ts:939, :940, :961) and the remote
  Windows start (src/main/remote-helper/scripts-windows.ts:1091, and :1130 for the
  anchor). For the LOCAL start a failed `hold --detach` does not fail the start: its throw
  (manager.ts:2343) is caught in HelperPty.runLaunch (helper-pty.ts:822-825), and fallBack
  (helper-pty.ts:1815) starts the terminal the usual way, without a holder, through
  driver.direct() (:1835). A tab (notHeldNote, set at manager.ts:1523 and :1633) waits the
  15 s, then runs and shows one not-held line before its program's output
  (helper-pty.ts:1845); an app's own run (ctx.run, no notHeldNote) starts the same way and
  shows no line. Only a kept-session take-over (manager.ts:1703, startsNothing) starts
  nothing. Either way the session has no holder, so a later crash recovery has nothing to
  reattach to; that is why the open evidence below matters for the owner's "it should be
  able to recover". The reason goes to the log line fallBack writes; the tab's line stays
  bare for it, because a reason that begins "aicc-helper:" is not plain words
  (notHeldLine). A remote start whose `hold --detach` fails fails as a whole (an exit code:
  src/main/remote-helper/session.ts:2277; the app's own exec limit: :2252), and its tab
  shows a notice and runs no program (`direct()`, session.ts:2559 to :2580); Round 4,
  item 6, traces what a holder it started does then. The green
  10 s touches no start a user sees: it is the test's own wait for the holder's frame
  limit.
- Round 1 changed nothing. A longer DETACH_WAIT would only hide the red, so no wait was
  changed in round 2 either; what changed is the report (next section).

### Round 2: a failed start says why

Two changes, both to what a failed `hold --detach` REPORTS, none to what it does:

- Its real reason reaches the app's log. `hold --detach` prints its job note (main.rs:463
  to :465 at the tip, the eprintln at :464) BEFORE it waits, so inside a job that forbids leaving it every failed start began
  with the note, and the app, which kept only the first line of standard error, gave the
  note as the reason of "did not write its record in 15 seconds" and of "exited before it
  was ready (...)" alike. `holdFailureReason` (src/main/session-helper/manager.ts, after
  `firstLine`) now takes the first line that is not the note, matched by the note's fixed
  words and never by position, and falls back to the first line when the note is all there
  is (round 3 replaced that fallback, see below). It replaces `firstLine` at the throw of
  the local hold (manager.ts:2343). The two
  `list` throws (:2594, :3680) are not hit by the note (only `hold --detach` prints it)
  and keep `firstLine`; so does the success path's log of the note (:2347). Test first,
  red: a failed start in a job gave the note in the log line (5 red, 158 green in
  session-helper-manager.test.ts); a mutant that reads the first line again, and one that
  skips the first line by position, go red; the tab's not-held line reads the same bare
  line for the new reason (a reason that begins "aicc-helper:" is not plain words).
- `hold --detach` (helper/src/main.rs, `detached`) keeps what the red lacked: the longest
  gap between the starts of two checks of its loop (the last one counted to the end of the
  wait), the last error of a check of the holder's process, and, after the deadline and
  before the holder is ended, one more read of the record. `holder_wait_failure` turns
  those into the failure line (pure, unit-tested in main.rs). Nothing waits longer, the
  holder is still ended and the start still fails whatever the last read found: a record
  that reads back only then is NAMED, not accepted. Accepting it would be a behaviour
  change (a start that succeeds after its wait), which needs the owner's word. The tests
  were written first against a stand-in that gave the old single sentence; cargo was not
  run on this PC (no toolchain here), so their red and green are CI's to show.

### Round 3: what the recheck of round 2 left

One bullet per item, each with what changed.

- The failure line names the LAST gap (item 1). Round 2's line gave only the longest gap,
  and that number cannot decide whose failure a record seen only by the final read was.
  Such a record was written after the last check began and before the final read, inside
  the LAST gap. Example: the waiting process is held from 2 s to 12 s, then checks every
  25 ms, and the holder writes in the final 25 ms: N about 15025, G = 10000. A hold across
  the end of the wait with an on-time holder gives the same N and G. The line now ends its
  first part with `the last check began L ms before the wait ended` (`no check ran` in its
  place when the wait ended before its first check). `WaitFacts` has `last_check_ms`;
  `detached` takes it from the same instant it already used for the longest gap. Tests
  (main.rs): the same N and G read differently with L = 25 and L = 10000; the no-check case.
  Cargo was not run on this PC, so their red and green are CI's to show; a stand-in port of
  the builder and the two new tests (not cargo) went red against the round 2 builder and
  against three mutants (prints the longest gap as the last check; no-check case silent;
  no-check case read as a check at 0), and green against the new one.

- The job note is never the reason (item 2). Round 2's `holdFailureReason` gave the note as
  the reason when it was the only line of standard error. That is exactly what the app's
  own wait leaves: `HOLD_TIMEOUT_MS` is 20 s (manager.ts:670 at the tip of round 4, now exported for the test),
  the helper's own wait is 15 s plus the start, and when a start runs past the app's 20 s,
  execFile kills `hold --detach` with no exit code and standard error holding the note
  alone (the note is printed before the wait, the helper's failure line only at its end).
  The log then gave the note again, the defect item 1 of round 2 was about. Now
  `holdFailureReason(stderr, code)` gives the first line that is not the note; else, with
  no exit code, `the helper did not answer within the app's wait of 20 seconds` (the
  number is HOLD_TIMEOUT_MS / 1000); else `the helper exited with N`. The throw's own
  `|| the helper exited with` moved inside. A caveat: no exit code is also what a helper
  that could not be started at all leaves (a spawn error), and it reads the same, since
  the exec result carries no flag for a timeout (round 4 separates them: item 3 below). Tests (red first against round 2's
  fallback: 3 red of 165; green with the not-held-line file: 174 of 174): the function's
  three outcomes, and a start through the fake helper whose `hold` ends with no exit code
  and the note alone (the log line names the wait, not the note). Five mutants, each red
  (2 or 3 tests): the round 2 fallback; the code ignored (always the wait; always exited
  with); the note skipped by position; the wait without its length. A mutant that writes
  the 20 in place of HOLD_TIMEOUT_MS / 1000 is equivalent while the value is 20_000.

- No orphan holder after the app's own wait (item 5; pre-existing, fixed here, not
  ticketed). When `HOLD_TIMEOUT_MS` ends `hold --detach`, execFile kills that one process
  and the holder it had already started runs on: the helper ends its holder itself only on
  its own deadline path (`child.kill` at the end of `detached`), which a killed
  `hold --detach` never reaches. The start then fell back to the usual way with a holder of
  that session still running, until its away clock (120 s, store.rs:36) or the next start's
  "left" clean-up. Now `hold()` (manager.ts), when `hold --detach` ended with no exit code,
  ends the holder whose record appeared for the session (round 4: only after the app's own
  wait, and only a holder that start could have started: items 1 and 3 below), the way the "left" clean-up does
  (`endStoredHolder`, now shared by both; the old path logs the same words). What a user
  sees: nothing new. The tab starts the usual way after the same wait, with its not-held
  line as before, and no holder of that session stays behind, so a later crash recovery or
  restart finds no half-started holder for that tab. A holder that does not answer its end
  is named in the log (`the holder the timed-out start left running did not answer its end
  (<why>); its away clock ends it`) and the start goes on. Limit, said plainly: a holder
  whose record is not written yet when the store is read is not seen, so a holder slower
  than the app's 20 s ends by its away clock or at the next start's clean-up, as before.
  Tests (red first: 2 red of 167; green with the not-held-line file: 176 of 176), through
  the fake helper (`holdTimesOut`: its `hold` starts the holder, which writes its record,
  then ends with no exit code and the note alone): the holder that appeared is asked to end
  once, is ended and its record gone before the usual start begins, and another session's
  holder is left alone; a holder that does not answer is named and the usual start still
  begins. Mutants, each red: no sweep; the sweep after the throw; a sweep that reads the
  record and ends nothing; a sweep of the first record of the store whatever its session
  (25 red, it also breaks the "left" path); a failed end not named. A sweep on every failed
  exit code instead of no exit code stays green, and is equivalent here: a helper that exited
  with a code ended its own holder and left no record.

- Line numbers (item 4). The note's `eprintln` is at main.rs:464 at the tip (the module
  doc comment gained lines; it stood at :459 at base). The round 1 references to
  main.rs in "What the 15 s message covers" are base lines of a loop that round 2
  replaced, and are labelled so there: `try_wait` errors are now recorded (state 3 names its
  error), one more read follows the loop, and each of the four states prints its own
  line, where at base they all printed one. The manager.ts numbers in the verdict section
  and in Round 2 are moved to the tip.
- The made-up times (item 3). The comment on the test facts in main.rs said they were the
  wait of run 49079356442. Only the holder's process id (1528) came from that run; the old
  binary recorded no gaps, so the 15003 ms and the 27 ms (now 25 ms for the last check) are
  made up, and the comment now says so.

### Round 4: what the recheck of round 3 left

One bullet per item, each with what changed. The manager.ts line numbers in this section
are at the tip of round 4.

- Only a holder this start could have started (item 1, MAJOR; a regression of round 3
  item 5). The sweep reads the store by session id, because a killed `hold --detach`
  printed no record, so by itself it could not tell its own holder from another start's.
  A plain or partner terminal's Restart while that exec is still out starts the same id
  again: the next start waits at most ENDING_WAIT_MS (5 s, manager.ts:675; the wait at
  :2294) for the first to end, then runs its clean-up and its own hold. When the first
  exec then timed out at 20 s, the round 3 sweep ended the next start's holder, or the
  late holder its hold found running (exit 3) and it connected to: the restarted tab lost
  its session (it fell back unheld, or was ended), and with it its crash recovery. It
  also tried again a left holder the clean-up before the start could not end, and logged
  that as "the holder the timed-out start left running", which was untrue. Now each start
  sets a mark for its id just before its exec (`holdStarts`), and a later start of the
  id replaces it; `endTimedOutHolder` (manager.ts:2566, called at :2336) sweeps only
  while the start still holds its mark, and never the holder the clean-up before the
  start found (`endStoredHolder`, :2538, now answers that record; compared by process,
  endpoint and nonce). Each skip is logged in its own words: `the holder the store has
  for it after the timed-out start is not ended: a later start of this terminal began
  meanwhile, and it is that start's`, or `...: it is the one the clean-up before that
  start found, not one that start started`. A later start still before its own exec (in
  its 5 s wait, or in its clean-up) has started no holder yet, so the sweep may still end
  what the store has then: this start's own, or a left one. Agent sessions were not
  exposed (clearAgent waits for an earlier end with no cap); the mark changes nothing for
  them. Tests through the fake helper, red first (3 red of 179 before the fix; green with
  the not-held-line file: 189 of 189): the next start's own holder, up while the first
  exec was out, is not asked to end, its record stays and its tab stays held; the late
  holder the next start connected to is not asked to end; the left holder the clean-up
  could not reach is tried once, not twice, and not called the timed-out start's. Two
  more guard the guards (green before the fix, by design): a start of another session
  during the exec does not stop the sweep of the start's own holder; a left holder the
  clean-up ended does not spare the start's own. Mutants, each red: no same-id guard (2);
  the mark under one key for every id, the guard on the wrong id (1); no left guard (1);
  the left guard by session alone (1); round 3's sweep (3). The two round 3 sweep tests
  stay green.
- The app's own wait, from Node's mark (item 3). No exit code was read as the app's wait
  whatever the cause, and the sweep ran on it; a spawn error (ENOENT, EACCES) and a stop
  for printing past maxBuffer leave no exit code too, after no wait. `execResultOf`
  (manager.ts:871) now reads execHelper's end: Node's execFile marks its own timeout with
  `killed` and the kill signal (execHelper now names that signal, SIGTERM, its default),
  and only that sets `timedOut`; otherwise `failure` carries the error's code, or the
  signal another program sent. `holdFailureReason` (:920) gives the wait only when
  `timedOut` is set; else the exit code; else `the helper could not be run (ENOENT)`,
  `the app stopped the helper: it printed more than the app reads
  (ERR_CHILD_PROCESS_STDIO_MAXBUFFER)`, `the helper was ended by SIGKILL`, or `the
  helper ended with no exit code`. The sweep runs only when `timedOut` is set. Tests, red
  first (8 red of 175; green with the not-held-line file: 184 of 184): `execResultOf` on
  errors shaped as Node gives them (timeout, spawn error, maxBuffer, signal, exit code);
  the words per case; a start through the fake helper that gives ENOENT, and one that
  gives ERR_CHILD_PROCESS_STDIO_MAXBUFFER, each after its holder came up (the fake's
  `holdStopped`, a stand-in: such starts leave no holder in fact): logged in its own
  words, and that holder is not asked to end. Mutants, each red: the sweep on no exit
  code (2); no timeout mark (1); the wait for every missing code (3); maxBuffer worded as
  not run (2). The marks on each system are checked by a new CI-only test
  (tests/unit/main/session-helper-exec-marks.test.ts, host quarantined because it starts
  real node processes; execHelper is exported for it): a real timeout gives `timedOut`,
  a file that is not there ENOENT, 5 MiB of output ERR_CHILD_PROCESS_STDIO_MAXBUFFER, and
  an exit code itself. Its result is CI's to show (not run on this PC).
- Line numbers (item 4): main.rs:459 at base for the note, and :511 to :518 at the tip
  (:491 to :498 at base) for the "exited before it was ready" arm.
- The outcome paragraph (item 2) now says what rounds 3 and 4 change in what the app does.
- The fake's type (item 5): `holdFails` takes `code: number | null` (and `timedOut`,
  `failure`), as its no-exit-code test uses it.
- The remote starts (item 6; pre-existing; traced, nothing changed). Both remote starts
  run `hold --detach` through ssh under the app's own exec limit, EXEC_TIMEOUT_MS 60 s
  (src/main/remote-helper/ssh-exec.ts:462, its timer at :764; `holdExec` gives no other,
  session.ts:1646 to :1651): four times the helper's own 15 s wait, whose deadline path
  ends its own holder. So that limit ends a remote `hold --detach` only when the link or
  the machine stalls for a minute; sshFailure then gives `the machine did not answer in
  time` (ssh-exec.ts:530) and the start fails (session.ts:2252; failWith at :1631 also
  lets go of an anchored exec). A holder that start left can run on, but never beside a
  program: a remote tab's way after a failed helper start is a notice (`direct()`,
  session.ts:2559 to :2580, a NoticePty), where the local start falls back to a real
  terminal. That holder was never launched (the app never read its record, so no
  term.launch went to it) and never attached, and the helper ends such a holder by
  itself 120 s after its start: a clock holder by its away clock (`--away
  ${REMOTE_AWAY_SECS}`, REMOTE_AWAY_SECS 120 at scripts.ts:99; the Unix hold at :940
  and anchor at :961; the Windows hold at scripts-windows.ts:1091 and anchor at :1130;
  the clock runs from the holder's start, helper/src/serve.rs:3341, and no app process
  is counted for it without an attach, serve.rs:428 to :433), an until-ended one
  (scripts.ts:939) because it was never launched (`due_to_end`, serve.rs:475;
  store::DEFAULT_AWAY_SECS 120, helper/src/store.rs:36). A Restart within those 120 s
  meets it in its own hold, which answers 3: the start lists it and ends it before it
  holds again (session.ts:2255 to :2272; an until-ended one with nothing launched,
  `child` 'waiting', is ended, never attached). That is item 1's rule for the local
  sweep too: once a later start of the id has begun, that start deals with what an
  earlier start of it left.
  A sweep from the timed-out remote start itself would take two more execs (list, then
  end) over the link that had just not answered for 60 s. So no remote file changed,
  and remote_helper_e2e was not dispatched.

### How to read the new failure line

`aicc-helper: <what>; the wait lasted N ms, the longest gap between two checks was G ms,
the last check began L ms before the wait ended` (`, no check ran` in place of the last
part when the wait ended before its first check), with `; a check of the holder's process
failed: <why>` added when one did. Checks start about 25 ms apart (the loop sleeps 25 ms),
so G in the tens of ms means the waiting process ran throughout, and G in seconds means a
check was held that long: the waiting process, or the whole runner, or the check itself
blocked (the record read, or the check of the holder's process, say behind a filter
driver). The line does not tell those apart. N far above 15000 says the same, but only up to
about 20000 ms on the app's own path: the app's wait (HOLD_TIMEOUT_MS, 20 s) cuts
`hold --detach` off before it writes the line, and a wait that runs longer leaves the app's
log with `the helper did not answer within the app's wait of 20 seconds` and nothing of the
helper's line. L is the LAST gap, and it is what decides the read-back case below. `<what>`:

- `the holder (process P) did not write its record in 15 seconds: no record file was there
  when the wait ended` (state 1): nothing of the holder's was in the store at the end.
- `... a record file was there when the wait ended but did not read (<why>)` (state 2).
- `... the record there when the wait ended was another process's (process Q), not its
  own`: an earlier holder's record the new holder never replaced; it did not get to its
  write.
- `the holder (process P) wrote its record, but the checks of the 15 second wait did not
  see it: it read back only when read once more after the wait ended`: the record was
  good at the end. It was written after the last check began and before the final read,
  inside the last gap, so read it on L, never on G (G cannot decide it: the same N and G
  come from a hold in the middle with a late holder and from a hold at the end with an
  on-time one):
  - L near 25 ms: the waiting process ran to the end, so the holder itself was about 15 s
    late (its record came in the last check's interval).
  - L large (seconds): the waiting process was held at the end of its wait (or its last
    check blocked), and whether the holder was late too cannot be told: a runner paused as
    a whole, with both late, reads the same.
- `a check of the holder's process failed: <why>` (state 3): a bad process handle.

No record (or an unreadable one) with a small G points at the holder itself: a stall of it
alone or a hang, not told apart by this line. No record with a large G says the waiting
process was held (or one of its checks blocked) and the holder had still written nothing
when it woke, so the holder was held too (a runner paused as a whole) or was hung. The holder's creation time and CPU time
stay untaken (Open).

### ADR-009 note (for the pre-stable round)

No row of the ADR-009 path table matches a file of this lane by path (IPC and preload, the
Conductor MCP server, `src/main/pty*` and argv construction, credential code, the updater,
signing, `webPreferences`, a runtime dependency's major version). Four files sit beside the
holder start path, and are listed so the pre-stable round can look at them (unsure: fail
closed):

- helper/src/main.rs, `hold --detach` (the process that starts and ends the holder): after
  the wait, one more read of the session's record through the same `store::read`, and a
  failure line built from facts the loop already held (the holder's process id, times, a
  record's process id or its read error, a check's error). No new input, no change to the
  holder's argv, no new path read, no new wait; the holder is ended as before. The line
  prints a read error (the store's own fixed words, or an operating-system error text) and
  another process's id; both are readable to the same user in the same store folder.
- src/main/session-helper/manager.ts: which line of a failed `hold --detach`'s standard
  error is the reason (the note is never it, even when it is all there is: with no exit
  code the reason is the app's own wait when Node marked its timeout, else its cause).
  The `hold` argv is untouched. The reason
  reaches the log, and the tab's not-held line only if it is plain words (notHeldLine), as
  before. And, new in round 3 and narrowed in round 4, when the app's own wait ended
  `hold --detach` (Node's mark of its timeout, `execResultOf`), the record the store has
  under the session id just started is ended through `endRecord`, only while no later
  start of that id began its own `hold --detach` and never the record the clean-up before
  the start found (`endTimedOutHolder`: the same call and the same connection checks the
  "left" holder's end in `endStoredHolder` uses). No new input and no new kind of call; what it adds is
  one more time that call is made, on a record in the user-only store folder that
  `readStoreRecords` reads strictly. A record another process of the same user wrote
  there would be ended as the "left" path would end it. Round 4 also names execFile's
  killSignal (SIGTERM, the default it already used) and reads the marks of its error;
  execHelper is exported for a test. No new input, and no command or argv changed.
- src/main/session-helper/protocol.ts (h1, 6e789d837: the merge check's fix on the beta.37
  aggregate after this lane merged): the job note
  matcher moved here from manager.ts, and `holdReasonLine` is new and exported. It is a
  pure string function: the first trimmed, non-empty line of a failed `hold --detach`'s
  standard error that is not the job note, the note matched by its fixed words, never by
  where it stands; undefined when there is no other line. manager.ts `holdFailureReason`
  and the remote start below both use it. No new input: it reads only the standard error
  each caller already held.
- src/main/remote-helper/session.ts `startHolder` (h1, 6e789d837; about lines 2287 to
  2294 at the merge): only the wording of a failed remote hold changes. The tab's note
  now shows the first line of the remote host's standard error that is not the job note,
  cut at 200 characters; with none, the exit alone (before: the first 200 characters of
  the whole standard error, the note included). No argv, exec, wait or limit changed.
  Text the remote host supplies reaches the tab's note the same way it did before,
  through `failWith`; the change picks which line of it is shown, not how.

The test files carry no security surface (the new CI-only test starts node itself, with
nothing of the app's).

### Open

- The evidence round 1 asked for is now taken by the failure line (round 2, "How to read
  the new failure line" above), so a next occurrence becomes a cause. Round 1's list, as
  it stands:
  1. one more read of the record AFTER the deadline, before the kill. A record that reads
     back then was written by the end of the wait (N ms, which can be past 15 s when the
     last gap crosses the deadline); the line says so in the words "wrote its record, but
     the checks of the 15 second wait did not see it". Item 2 then says whose failure it
     was, on the LAST gap ("the last check began L ms before the wait ended"): near 25 ms,
     the holder itself was about 15 s late; large, the waiting process was held at the end
     and whether the holder was late too cannot be told (the whole runner may have
     paused);
  2. the longest gap between two checks ("the longest gap between two checks was G ms")
     and the last ("the last check began L ms before the wait ended"): a large gap means
     the waiting process, or the machine, was held, or a check itself blocked (a record
     read, a check of the process; the line does not tell those apart); no gap and no
     record points at the holder itself;
  3. which of the other states it was in: "no record file was there", "a record file was
     there ... but did not read (why)", "another process's", or "a check of the holder's
     process failed: why";
  4. NOT taken: the holder's creation time and CPU time (GetProcessTimes). On its own this
     cannot tell a holder held alone from a runner paused as a whole (no CPU in both),
     which is why item 2 stands beside it: with no gap in item 2, no CPU in 15 s means the
     holder was held outside its own code, much CPU means it was busy in it. It needs its
     own scope and the owner's word.
- Accepting a record that reads back only after the wait (a start that then succeeds) is
  not done: it is a behaviour change, and the owner's word is needed. If the line shows
  that case with a large gap, it is the case for asking.
- The remote starts after a failed `hold --detach`: traced in round 4 (item 6); a holder
  the app's own exec limit left there runs no program, is never beside one, and ends by
  itself within 120 s or at the tab's next start, so the end of a timed-out start's
  holder stays the local start's only (manager.ts `hold`). Found while tracing: a remote
  start that failed with an exit code named `r.stderr.trim().slice(0, 200)` (then
  session.ts:2277), so on a Windows machine whose holders stay in the ssh logon's job the
  job note (about 130 characters) came first and left about 70 for the helper's reason,
  the remote side of round 2's item. Done in h1 (6e789d837): the reason is now
  `holdReasonLine` (protocol.ts), the first line that is not the job note, cut at 200
  characters, with the exit alone when there is none (session.ts about 2291 to 2294 at
  the merge). Two remote session unit tests pin it (the job note then a reason over 200
  characters; the job note alone). The ADR-009 note above lists both files.
- The end of that holder (round 3, item 5) sees only a record already written: a holder
  slower than the app's 20 s writes its record after the store was read and is not ended
  by it; it ends by its away clock (120 s) or at the next start's "left" clean-up, as before
  this round. Nothing waits longer to catch it.
- No exit code for another reason than the app's own wait is now worded by its cause and
  sweeps nothing (round 4, item 3). That includes a `hold --detach` another program
  ended with a signal after its holder came up: that holder ends by its away clock or at
  the next start's clean-up, as before round 3. Only the app's own wait is swept.
- The sweep and a later start's clean-up can meet on one holder: when a later start of
  the id is in its clean-up at the moment the first exec times out, both end the same
  holder (a holder answers every connection that asked for its end: serve.rs `enders`,
  :2000 and :2060). If the later start's end comes first, the
  sweep's end can fail and its log says that holder did not answer, though it was ended.
  It needs the first start's holder to have written its record and that start's exec to
  return within the few milliseconds of the other's end; log words only, nothing more.
- The ticket this lane routed in round 1 (the app keeping only the first line of standard
  error) is done in round 2 and needs no follow-up for `hold --detach`; the `list` and
  selftest reads of `firstLine` were not hit by it.
