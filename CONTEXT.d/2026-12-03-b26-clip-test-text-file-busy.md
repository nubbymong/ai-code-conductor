## 2026-12-03 -- beta.26 aggregate: the clip tests' "Text file busy", and the lock that ends it

CI's Helper (ubuntu-latest) job on the beta.26 aggregate (run 47048037360) went red in one
of the nine tests of `helper/tests/clip.rs`:
`with_no_real_tool_any_other_use_prints_nothing_and_starts_nothing_found_by_path` panicked
where `Device::exec` starts a program, with `Os { code: 26, kind: ExecutableFileBusy,
message: "Text file busy" }`. Neither `helper/tests/clip.rs` nor `helper/src/clip.rs`
changed in beta.26, and the same nine tests passed in the lane's three earlier Helper runs
on the same runner image (ubuntu-26.04).

- **The cause, from the code.** ETXTBSY from execve means the file being run is open for
  writing somewhere. The failing start runs the session's `bin/xclip` or `bin/wl-paste`
  script, which only that test writes (its device folder is named for it and removed
  first), through `script()`, whose `fs::write` closes the file before it returns, on the
  same thread, before the start. The one other way an open file outlives that close is a
  copy of the process's open files: a child started by `Command::spawn` (fork, or glibc's
  posix_spawn clone) gets one, and keeps it until its own exec closes it. The nine tests
  run on parallel threads of one process, and each writes scripts (`Device::new`,
  `Device::session`) and starts programs (`Device::exec`), so a start on one thread can
  land while another thread has a script open, and that thread's next start of the script
  meets the child's copy. This is the known fork/exec race of tests that write and then
  run their own programs.
- **Not shown.** The log cannot say which other test's start held the copy, and the race
  was not reproduced: there is no Rust toolchain here, and a run of the old code going
  green proves nothing either way. No other `Text file busy` was found: the Helper jobs of
  the last 40 failed CI runs have none (most of them stopped at an earlier test binary
  and never ran `clip`).
- **Other test binaries.** None is exposed: `clip.rs` is the only one of `helper/tests/`
  (and of the lib's own tests) that writes a file it then runs on Unix. The others start
  the built helper or the fake CLI, which cargo writes before any test runs; the `.cmd`
  files and the helper copy in `hold.rs` and `probe_transport.rs` are Windows-only, where
  Rust opens files so that no started child inherits them and there is no ETXTBSY.
- **The fix (test-only, no retry, no sleep).** A process-wide `RwLock` in `clip.rs`:
  `script()` holds its write half from the file's create to its mode, and `Device::exec`
  holds its read half only until `spawn` returns, never across the wait. No child is ever
  started while a script is open for writing, so none holds a copy. A poisoned lock is
  taken as it is. The scripts' text and every assertion are unchanged.
