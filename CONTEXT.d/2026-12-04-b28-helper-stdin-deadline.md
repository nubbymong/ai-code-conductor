## 2026-12-04 -- beta.28: the helper's hook and status modes stop waiting for standard input at their deadline

Premise: the macOS Helper job of the beta.28 aggregate (PR #772) failed
helper/tests/status.rs a_status_run_whose_standard_input_never_ends_ends_within_2_s: the run exited
0 after 3.006 s, against a 2.5 s bound and a 2 s deadline. Nothing under helper/ changed in beta.28.

Diagnosis, from the job logs (measurements, not a settled cause):

- In both modes the work read standard input with a plain blocking read: the one wait in the work
  that the deadline did not bound (connecting to the holder, its hello and its reply all wait at most
  the time left). A run whose input never ends was therefore ended only by the main thread's single
  2 s wait, with the work still asleep in the read.
- On macOS that shape measured 2.1 to 2.4 s in the status mode in six earlier passing jobs, 3.0 s in
  the failing one, and 2.12 to 2.23 s in the hook mode's identical test. Runs whose work stops waiting
  at the deadline by itself (a holder that never answers, no hello) measured 2.01 to 2.04 s each on
  macOS. Linux and Windows measured at most 2.05 s for both shapes.
- Not start-up: two whole helper runs took 20 ms together on the same runner.
- Open: the late runs are timed by the tests' polling of the process (try_wait every 20 ms), the
  on-time ones by a blocking wait for it, so the logs alone do not tell lateness in the helper from
  lateness in that polling on macOS. If the next macOS Helper job still shows the never-ends tests at
  2.1 s or more, the tests' polling is the next suspect. The bound is not widened.

Fix (helper/src/hook.rs, status.rs, transport/):

- `hook::read_stdin_by(deadline)`, used by both modes: on macOS and Linux each read of standard input
  first waits in poll, at most 100 ms at a time, and gives up once the deadline has passed, so the
  work stops at the deadline by itself. A descriptor poll cannot watch (POLLNVAL; the poll(2) manual
  of macOS says so of devices, a terminal among them) is read as before. EAGAIN after a positive poll
  goes back to the poll. Windows reads as before.
- The main thread of both modes waits for the work in waits of at most 100 ms until the deadline:
  the main thread's wait is no longer one long timer, so the run ends by the deadline whatever the
  work is blocked in.
- The poll loop is shared with the macOS socket read (`transport::poll_readable`); that read keeps
  its 1 s slices and its timeout error.
- Tests: unit tests over a pipe (input that ends in time, input still open at the deadline, input
  over the 4 MiB cap), one for the main thread's wait, and both never-ends tests now also assert the
  run did not end before its deadline. The code was not compiled where it was written; the Helper
  jobs in CI are its first build and run.

Open, not fixed: nothing tests that the macOS and Linux `read_stdin_by` reads descriptor 0 through
the deadline-bound reader. The unit tests call `read_fd_by` on a pipe of their own, and in the
never-ends tests the main thread ends the run at the deadline whatever the work is blocked in. So
changing only that `read_stdin_by` back to a blocking read of standard input keeps every test green
on Linux; on macOS only the timing of the never-ends tests could show it. Closing it takes a child
test: an `#[ignore]`d test that calls `read_stdin_by` with a deadline 300 ms ahead and returns,
started by a parent test through the test binary with `--exact --ignored` and a standard input pipe
the parent holds open, the parent asserting the child exits within about 1.5 s. It is not added here
because the crate has no such pattern to copy: it has no `#[ignore]`d test, and the two files that
start the test binary again (store.rs, pids.rs) give it a filter that matches no test, so the child
exits at once. A child test would be new, uncompiled machinery, and a child filter that matched
nothing would exit 0 at once and pass without running the check. Add it where it can be built and
shown to fail against a blocking read.

No user-facing change: hook events and status updates whose input has not ended by the 2 s deadline
were lost before and are lost now; only when the helper stops waiting changes. No changelog line.
