## 2026-12-13 -- beta.37 lane HELPERPROBE: the 10 s probe test and the holder that wrote no record

Lane HELPERPROBE (branch fix/b37-helper-probe-holder-wait, base e9de5c9b6). The question:
why probe_transport's a_frame_sent_a_byte_at_a_time_must_still_come_whole_in_time takes
about 10 s when green while the other holder tests take 0.14 to 0.62 s, and why on run
49079356442 its holder wrote no record within the helper's own 15 s DETACH_WAIT. The
occurrence itself is recorded in 2026-12-13-b37-hang-record.md. Outcome: the 10 s is the
test's design, proven; the red's cause is NOT proven, and nothing was changed.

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
  before the first byte is sent. The holder start is the same ~0.1 s as in the other tests.
- Measured, Test step, previous test's line to this test's line: run 49075192862 Helper
  (windows-2025) job 150957486340, 06:13:50.4654 to 06:14:00.5652 = 10.10 s; run
  49083880944 Helper (windows-2025) job 150984771421, 07:54:54.7527 to 07:55:04.8530 = 10.10
  s; run 49079356442 Helper (windows-11-arm) job 150970614754, 07:03:09.2774 to 07:03:19.3872
  = 10.11 s. That is 10 s of the holder's limit and ~0.1 s of store folder, holder start,
  connect and end.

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
- What the 15 s message covers (helper/src/main.rs:477 to :502): the loop prints it when,
  for 15 s after the holder was created, no record with the holder's process id read back
  and no exit was seen. That folds three states: no record file yet; a record file that
  did not read (`store::read` gave `Some(Err)`, store.rs:316); a wait that failed
  (`try_wait` gave `Err`, skipped by the `if let Ok(Some(..))` at main.rs:491). The third
  needs a bad process handle, which the code does not make (detach.rs:345 to :347, held
  until the end). The first two cannot be told apart from the log.
- The holder's path to its record (serve.rs:3280 to :3321) has one wait in it, the store's
  lock (store.rs:265, LOCK_WAIT 10 s, store.rs:45). A lock that timed out ends the holder
  with an error, which `hold --detach` reports as "exited before it was ready"
  (main.rs:491 to :497), not as this message; the store folder was new and only this holder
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
  10.1 s. One isolated stall of about 15 s or more.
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
- Not a slow holder start specific to this test: the call is the one every test makes, and
  every other start in the run took ~0.1 s.
- A real holder defect a user could hit: not shown. One holder in one run, on a runner at
  normal speed before and after, stayed without a readable record for 15 s, and the
  evidence that would say why (whether a record file existed, what it held, what the
  holder was doing) was not taken. That is consistent with an outside stall of that one
  process (for example the system holding its start or its file write) and equally with a
  rare holder hang; neither is proven.
- Nothing changed: no code, no test, no wait. A longer DETACH_WAIT would only hide it.

### ADR-009 note (for the pre-stable round)

No file on the ADR-009 path table was touched by this lane: no PTY argv, no credential
custody, no IPC or preload. This fragment is the lane's only change.

### Open

- If it comes back, the evidence to take at the deadline, in `hold --detach`
  (helper/src/main.rs:477 to :502, not a file of this lane): which of the three states it
  was in (no file, a file that did not read and why, a failed wait), and the holder's
  creation time and CPU time (GetProcessTimes): a holder that used no CPU in 15 s was held
  outside its own code, one that used much was busy in it. That turns a next occurrence
  into a cause; it needs its own scope.
