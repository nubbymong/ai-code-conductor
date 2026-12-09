## 2026-12-08 -- beta.32 lane L17 step L17.1: the holder reports its own health (planning #552)

Plan v3.3, lane L17 (placed in beta.32 on 2026-12-08 after the owner approved the Services
mockup v3, review R3). Base 2561867f4 (the beta.32 integration branch with L0, L1, L2 and
L4). Step L17.1 is the helper's side only; L17.2 (the app asks each machine's holders and
rebuilds the Services overlay) comes after it. No Rust toolchain on the build PC: compiled
and tested by the Helper jobs, dispatched once on the lane branch.

### What changed

- `helper/src/health.rs` (new): the capability `health`, the request `health.read`
  `{t, id}` and its answer `health.report`, one message of fixed fields in a fixed order:
  `version`, `up` (whole seconds from `started` to the holder's wall clock now), `started`
  (the record's ms since 1970), `held` (0 or 1), `cpu` (hundredths of a percent of one core
  over the last sample window, at most 1,000,000), `mem` (resident bytes), `errors` (the
  `error` messages sent since the holder started) and `history` `{cpu, mem}` (the last 30
  one-minute samples, oldest first).
  Every number is at most 2^53 - 1; the largest report is 1,019 bytes, the bound 4096.
  Measured without starting a program: `getrusage` (macOS, Linux), `/proc/self/status`
  `VmRSS` (Linux), `proc_pidinfo` task information (macOS), `GetProcessTimes` and
  `K32GetProcessMemoryInfo` (Windows).
- `helper/src/serve.rs`: `health` offered last in `HOLDER_CAPS` on every system; the read
  handled in `converse` beside the inbox frames, only on a connection that acked `health`
  (with or without `local`); the meter in `Serve`, sampled by the clock thread; every
  `Conn::send_error` counts one error. `lib.rs`: the module.
- `helper/Cargo.toml` 0.3.0 and `Cargo.lock`'s own entry; the `windows-sys` feature
  `Win32_System_ProcessStatus` (no new package: features add none to the lock).
- Tests: the recorded cases in `health.rs` (a `/proc/self/status`, the share's rounding
  and bound, the ring keeping the last 30, a failed reading as a gap, the error count that
  a read does not change, the uptime across a sleep and a clock set back, the pinned
  bytes, the largest report); the capability in `serve.rs`;
  `helper/tests/health.rs` live on each Helper runner (asks twice, checks every bound and
  that the uptime and the history grow, one refusal counted once and still there on the
  next read and for a second reader, the ack rules), which prints one report per runner to
  the job log; `helper/tests/unsafe_notes.rs` now also
  holds every unsafe site of `health.rs` to its own SAFETY note; `fixtures.rs` and
  `hooks.rs` follow `health` being last. `src/shared/helper-status.ts` (new, shapes and
  bounds only) and `tests/unit/scripts/helper-status-line.test.ts` (new) hold the field
  names, the bounds, the pinned line and the protocol's words equal to the Rust side.
- `docs/remote/helper-protocol.md` section 15: the hello's caps, the read's row and "The
  holder's report".

### Decisions taken inside the lane

- Named `health`, not `status`: `status` is already the status line's capability and
  message (`status`, `status.set`, the status mode). The TS names keep "helper status".
- One holder is one process holding one session, so a report is that holder's own: its
  CPU and memory (not its program's), and `held` 0 or 1. The app adds a machine's holders
  up (L17.2).
- `cpu` is the newest sample's (a whole minute); before the first sample, the share since
  the holder started. A figure the system did not give is `null`, never a zero; a failed
  sample is a gap, and the next window runs from the last CPU time read.
- `errors` counts every `error` message the holder sent, on any connection, whatever its
  code, whether or not the write went through, since the holder started. A read never
  changes it (the review round: a count that each read took was not read-only, split the
  errors between two readers, and was lost with a reply that did not arrive). L17.2 shows
  the change from the last report it read of the same holder (its record's session and
  `started`); a count lower than that one is another holder.
- `up` is the wall clock's whole seconds from `started` (0 if the clock was set back before
  it), not the monotonic clock's: that clock stops while a macOS or Linux machine sleeps,
  so the overlay's "Up 1d 15h" would fall short on a laptop. The CPU windows stay on the
  monotonic clock, as the process's CPU time does not run in sleep either. `up` is shown,
  never decided by; the holder's own clocks for decisions stay monotonic.
- The protocol freezes `health.read` and `health.report` with the capability: a new field,
  such as a start reason from lane L15, needs a new capability, not an optional field.
- No start reason: a holder is not told why the app started it.
- The test build samples every second (`SAMPLE_EVERY_TEST`), as `TOUCH_EVERY` does, so the
  live test sees samples come; the shipped build every minute.
- Windows memory by `K32GetProcessMemoryInfo` (kernel32), so the program imports no
  other DLL for it.

### For #320's pre-stable round (no adversarial pass in this beta)

- A17 (L17) The holder's report (`health.read`, helper 0.3.0): a read-only request on the holder's endpoint, allowed only after an ack that names `health`, so a connection that did not ack it gets `unknown-type` and a close, as an older holder gives; whoever can open the endpoint (its own checks and the hello's nonce are unchanged) can read the figures (version, uptime, start time, CPU and memory history, error count; no name, path or text from the machine); a read changes nothing, the error count included, so one reader cannot hide errors from another; no rate limit beyond the frame reader and the 16-connection cap, as `ping` has none, at the cost of one `getrusage` or `GetProcessTimes` and one memory read (on Linux a `/proc/self/status` read bounded to 64 KiB); six unsafe sites in `health.rs` (two on macOS and Linux for `getrusage`, two more on macOS for `proc_pidinfo`, two on Windows), each with its own SAFETY note, held by `helper/tests/unsafe_notes.rs`; a new `windows-sys` feature, `Win32_System_ProcessStatus`, and no new crate.

### The review round (one pass, every finding fixed)

- `errors` no longer resets on a read: a count since the holder started, read with `load`.
  The doc row, the contract's comment, the unit test and the live asserts say so; the live
  test also reads from a second connection.
- `up` from the wall clock (above); a unit test holds a sleep of an hour, a day and a half
  and a clock set back.
- The protocol's freeze sentence for `health`, and `inbox` is "last until `health`" where
  it said "last".
- The live test asks again, within `WAIT`, until the history has two samples and more than
  the first report's, instead of a fixed sleep (the macOS runners had exactly two).
- The security note above is one numbered line, A17 (L17), the next free number after plan
  section 7's A16, as #320's pre-stable round takes its list.
