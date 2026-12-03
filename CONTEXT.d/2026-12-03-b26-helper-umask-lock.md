## 2026-12-03 -- beta.26 aggregate: one lock on the helper's umask, and every lib test folder made level by level

CI's Helper (ubuntu-latest) job in the remote-helper dispatch of the beta.26 aggregate (run
47048078849, at c428cc29) failed one of the 269 lib tests:
`claims::tests::the_field_mode_reads_the_claims_of_a_codex_sign_in_file_and_no_token`
panicked at `claims.rs:227`, writing `auth.json` into the folder it had just made, with
`Os { code: 13, kind: PermissionDenied }`. `claims.rs` did not change in beta.26.

- **The cause, from the code.** The lib tests run on threads of one process, which has
  one umask. `bind_private` (`transport/unix.rs`) set it to 0177 around each socket bind,
  and it is the only code in the library that changes it. The claims test made its folder
  with `create_dir_all` and never set its mode, and a folder made inside a bind's window
  is 0777 & ~0177 = 0600: no search bit, so the write inside it fails with EACCES. The
  crate had met this before (`clip.rs` on the macOS runner, `capture.rs` on the Linux
  runner) and fixed those sites one at a time; this one was never moved. Also from the
  code: `umask()` sets the mask and gives back the old one in one call, but the put-back
  is a second call, so two binds that overlapped could each find the other's 0177 and
  leave the process at 0177 for the rest of the run.
- **Not shown.** The log cannot say which test's bind was in its window (the lib tests
  that bind include `client.rs`'s, which sorts a few names after the claims test), nor
  whether it was one bind's window or a 0177 left behind by two overlapping binds. Nothing
  here was run on this PC: it has no Rust toolchain, so CI's Helper job is the first
  compile and the first run.
- **Tests: one folder helper.** `helper/src/test_folder.rs` (tests only): `made` makes
  each missing level with `create_dir` and sets it 0700 before the next; `fresh` removes
  what an earlier run left, then makes it. The claims test uses it. The sweep of every
  lib test that makes a folder found two more sites open to the same failure, both in
  `codex_status.rs`: `file_in` made `sessions/2026/12/02`, and the account test
  `.aicc/accounts/acct-...`, each with `create_dir_all` over several levels and no mode
  set. The rest (`capture.rs`, `clip.rs`, `codex_status.rs`'s `folder`, `field.rs`,
  `paste.rs`, the transport test) already set their modes and now share the helper.
- **Production: `helper/src/umask.rs`.** One process-wide lock, taken as it is when a
  panic poisoned it. `with` holds it from the change to the put-back (a drop guard, so a
  panic puts the umask back too); `steady` holds it with no change. `bind_private` binds
  under `with(0o177, ...)`: overlapping binds wait for each other, and each puts back
  the process's own umask. Only the change, its one call and the put-back run under it,
  so it waits on no other lock.
- **Where the shipped helper could meet a bind's window.** A holder binds once on its
  main thread before it starts any other thread; after that only its clock thread binds,
  again, when a cleaner of /tmp took the socket. Beside that rebind: (1) a launch or a
  restart on a connection's thread starts the child, which keeps the umask it starts
  with for its whole life, so a child started inside the window would make every folder
  0600. Real, though narrow: the child's start (`Pty::spawn_with`) now holds `steady`.
  (2) The store folder (`store::prepare`) is made on the holder's main thread before its
  first bind, and `hold --detach`'s starter binds nothing: no overlap in the helper. It
  holds `steady` around `create_dir_all` all the same, for any caller beside a bind (the
  lib tests). (3) The picture folders (`paste.rs`), the data-control socket's folders and
  link (`wayland.rs`) and the run folder (`prepare_run_dir`) set each level's mode as they
  make it: no umask can change them. Records, the store's lock file and pictures are
  opened 0600, which 0177 leaves as it is. No socket's or file's final mode changed.
- **Tests red without the change (by reading the code; not run here).** `umask.rs`: two
  changes at once leave the umask found (red if `with` takes no lock), and a panic puts
  it back (red if the put-back is not a drop guard). `transport/unix.rs`: a bind waits
  while the lock is held (red if `bind_private` changes the umask itself). `store.rs`: a
  two-level store is made only after the lock is let go (red without `steady` in
  `prepare`). `pty/unix.rs`: a child's start waits while the umask is changed, and the
  child says the process's own umask (red without `steady` around the spawn). Each holds
  the lock for 300 ms (500 ms for the start) on every run, never longer; no other test
  bounds a bind or a start that tightly.
- **What CI's Helper job must show.** Build and test green on ubuntu-latest,
  macos-latest and windows-2025, and in the arm64 Linux job, with no retry: on Linux the
  lib reports 274 tests (the 269 of run 47048078849 and the five above, which are macOS
  and Linux only), the claims test among them passing; Windows runs none of the five.
- The ETXTBSY round's comment in `helper/tests/clip.rs` now says only what its log
  showed: the start was of one of a session's `bin/` scripts, not which one.
