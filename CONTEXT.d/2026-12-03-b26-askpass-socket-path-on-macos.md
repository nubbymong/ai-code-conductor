## 2026-12-03 -- planning #487: the askpass server's socket fits its path limit whatever the temporary folder is

The beta.26 aggregate's macOS unit run (Test (macos-latest) at c428cc29a) failed 68 of 33230
tests. One is the probe P2 short-name test, at the same line and with the same assertion as on
Linux (`expected +0 to be 1`, :228), fixed in the round before this one. The other 67, in
`askpass-user.test.ts` (31), `askpass.test.ts` (20), `ssh-exec-password.test.ts` (10) and
`machines.test.ts` (6), all failed for want of a lease.

- **Cause (shown).** Off Windows the askpass server (`src/main/remote-helper/askpass.ts`,
  `AskpassBroker.listen`) put its socket at `<os.tmpdir()>/aicc-askpass-XXXXXX/askpass.sock`.
  On macOS CI the temporary folder is a long `/var/folders/...` one with the test run's own
  folder in it, which gave the socket a 108-byte path. A socket's path and its NUL must fit
  `sun_path` (104 bytes on macOS), so the server never listened (`listen EINVAL`, printed in the
  log for 19 of the 67), and every lease answered key sign-in only. The other 48 are what the
  same caught failure gives where no saved password is kept (a null lease) or what a test does
  next with no lease; they are not each traced line by line. Modelled on Windows: with the old
  code put back, the new test file below (whose fake server refuses a path past macOS's limit)
  fails with the same `no lease ... listen EINVAL` words. A real macOS run was not made here.
- **A second limit.** The askpass itself takes only an endpoint shorter than 100 bytes
  (`helper/src/askpass.rs`, `valid_endpoint`). A path of 100 to 107 bytes listens on Linux, and
  the askpass then refuses it and answers nothing.
- **Production.** The app makes the broker on Windows only (`remote-machines-handlers.ts`), where
  it uses a named pipe; the socket branch runs in the unit tests on Linux and macOS and in the
  Linux live check (`tests/live/remote-password.live.ts`). Fixed anyway, for those and any
  later caller.
- **Fix.** The folder is made in the temporary folder when the socket's path there is at most
  99 bytes of UTF-8 and a full path, else in `/tmp` (37 bytes). Still mkdtemp, still set to 0700,
  the askpass's own folder and peer checks unchanged, still removed at close. A folder whose
  server did not listen, or whose mode could not be set, is now removed at once (before, a failed
  listen left its folder behind and the next lease made another). The branch builds POSIX paths
  (`path.posix`), so a test can run it on any host. The Windows pipe branch is unchanged.
- **Tests.** `askpass-socket-folder.test.ts` tells the broker it runs on macOS and fakes the
  file system and the server (refusing a path past macOS's limit), so it runs the same on every
  host. It covers a long temporary folder, the 99/100-byte edge, a path short in characters but
  long in bytes, one that is not a full path, the failed-listen and failed-chmod cleanup, the
  Windows pipe unchanged, and the 99 tied to the helper's own `< 100`. Each of 12 mutants is
  red on Windows. `askpass.test.ts` adds a real check off Windows: a really too-long temporary
  folder, a socket in `/tmp` that the askpass reaches, the folder 0700 and removed at close.
- **Unproven here:** that real check is skipped on Windows and was not run in this round; the
  next Linux and macOS CI runs are its proof, and the proof that the 67 pass on macOS.
