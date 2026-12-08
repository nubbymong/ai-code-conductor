## 2026-12-08 -- beta.32 lane L17 step L17.1: the holder reports its own health (planning #552)

Plan v3.3, lane L17 (placed in beta.32 on 2026-12-08 after the owner approved the Services
mockup v3, review R3). Base 2561867f4 (the beta.32 integration branch with L0, L1, L2 and
L4). Step L17.1 is the helper's side only; L17.2 (the app asks each machine's holders and
rebuilds the Services overlay) comes after it. No Rust toolchain on the build PC: compiled
and tested by the Helper jobs, dispatched once on the lane branch.

### What changed

- `helper/src/health.rs` (new): the capability `health`, the request `health.read`
  `{t, id}` and its answer `health.report`, one message of fixed fields in a fixed order:
  `version`, `up` (whole seconds, monotonic), `started` (the record's ms since 1970),
  `held` (0 or 1), `cpu` (hundredths of a percent of one core over the last sample window,
  at most 1,000,000), `mem` (resident bytes), `errors` (the `error` messages sent since the
  last report) and `history` `{cpu, mem}` (the last 30 one-minute samples, oldest first).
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
  and bound, the ring keeping the last 30, a failed reading as a gap, the error count per
  report, the pinned bytes, the largest report); the capability in `serve.rs`;
  `helper/tests/health.rs` live on each Helper runner (asks twice, checks every bound and
  that the uptime and the history grow, one refusal counted once, the ack rules), which
  prints one report per runner to the job log; `helper/tests/unsafe_notes.rs` now also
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
  code, whether or not the write went through; each report starts it again from 0.
- No start reason: a holder is not told why the app started it.
- The test build samples every second (`SAMPLE_EVERY_TEST`), as `TOUCH_EVERY` does, so the
  live test sees samples come; the shipped build every minute.
- Windows memory by `K32GetProcessMemoryInfo` (kernel32), so the program imports no
  other DLL for it.

### For #320's pre-stable round (no adversarial pass in this beta)

- A new request on the holder's endpoint, read-only, allowed only after an ack that names
  `health`. Whoever can open the endpoint (the endpoint's own checks and the hello's nonce
  are unchanged) can read the holder's figures: version, uptime, start time, CPU and memory
  history, error count. No name, path or text from the machine is in it.
- Cost per read: one `getrusage` or `GetProcessTimes` and one memory read (on Linux a
  `/proc/self/status` read bounded to 64 KiB). Reads are not rate-limited beyond the frame
  reader and the 16-connection cap, as `ping` is not.
- Any connection that acks `health` resets the error count by reading it, so a second
  reader can hide errors from the app's view.
- Unsafe code: six sites in `health.rs` (two on macOS and Linux for `getrusage`, two more on
  macOS for `proc_pidinfo`, two on Windows), each with its own SAFETY note, held by
  `helper/tests/unsafe_notes.rs`.
- A new `windows-sys` feature, `Win32_System_ProcessStatus`; no new crate.
