## 2026-12-05 -- beta.30 lane L7 part 2c: the app's read of a saved password from the macOS Keychain, proved in CI

Plan 2.1.3-beta.30 (approved v1), step L7.9 (aicc_planning#491, #519). Tests and CI only: no
file under src/ changed. The job stays dispatch-only (input `remote_helper_e2e`), and every
sshd it reaches is on 127.0.0.1 on its own runner.

The gap (part 2a's own not-proved line): the macOS app machine check ran the real app under
Playwright, whose Electron loader appends --use-mock-keychain to every app it launches, and its
saved-password case ran on Linux only; the macOS password check (under Node) hands the askpass
broker its password itself. So credential-store.ts reading a saved password through Electron's
safeStorage and the Keychain was held by no check.

- tests/e2e/helpers/keep-store-choice.cjs, the second `-r` of every relaunch: on macOS it now
  also takes Playwright's --use-mock-keychain away (and drops it when appended later); on Linux
  it is unchanged (--password-store only). A case of
  tests/unit/scripts/remote-helper-e2e-job.test.ts runs the helper with process.platform set to
  linux and to darwin over a stand-in command line; it was red on the old helper (darwin kept
  the switch) and is green now.
- ci.yml, the macOS job's macos-arm64 entry. The password-only sshd (its throwaway account and
  0600 password file) is now provisioned before setup-python and the build, so the app check can
  sign in to it; the password check still runs after the build, as before. New step before the
  app check: a keychain of the run's, unlocked with a two-hour idle lock, made the account's
  default and the only keychain in its search list for the check (no search of the app's reaches
  the runner's login keychain, whose lock the run does not control). The account's own default
  and search list are kept first; a step after the check's verdict, which always runs, puts them
  back and deletes the keychain. The app check is given the password port, file and account and
  the keychain's path.
- tests/e2e/remote-app-machine.spec.ts: the saved-password case runs on Linux and macOS. Before
  the first start it gives the app's own home (a folder of the run's) the same default and
  search list: the macos-arm64 run (47568698036) showed that an isolated HOME starts with an empty
  keychain list (app-home-keychain.was = []) while the account's own list already held the run's
  keychain, so the app's home must be given it. The password is saved in the second start
  (keep-store-choice.cjs loaded), the app is quit with no tab open, and the third start adds,
  checks and opens the password-only machine with what it reads back, so the key comes from the
  Keychain in a new process with a new Electron user-data folder. On macOS the readings name the
  item of Electron's storage key found in the run's keychain after the save, its service and
  account only (`security find-generic-password` without -g or -w; `dump-keychain` without -d
  for the list a failure prints), whether the mock switch is gone, and, as a control, whether the
  first start (which keeps the mock switch) left an item there. The summary's storage line now
  appears on the Mac entry too.
- Statements corrected: the spec's header, the live file's header
  (tests/live/remote-password.live.ts), ci.yml's macOS comments and its summary line, and part
  2a's fragment (two places marked superseded) no longer say the Keychain read is not proved.
  The summary keeps one line for what is still not reached. The edit to part 2a's fragment is a
  deliberate exception to the README's rule of leaving another entry's fragment alone: the
  aggregate PR's not-proved list is drawn from these fragments, and an unmarked "not exercised
  by any CI check" line there would mislead it.

ADR-009 notes for #320 (plan section 9, item 5: saved passwords read on macOS):

- The run's keychain password is random (openssl, 24 bytes hex), masked before anything prints,
  given to `security` on standard input only (`security -i`), never on a command line, and unset
  after the unlock; nothing keeps it. A pin fails if `$kp` appears in any other line, or if
  create-keychain or unlock-keychain is run with -p on a command line.
- The account's keychain state changes for the app check only: the always-run step restores the
  default and search list and deletes the keychain and its folder (`rm -rf -- "${K:?}"`); the
  upload takes neither keychain folder.
- The spec reads Keychain items by attributes only; no reading, log line or summary holds a
  secret, and the password itself is still checked against every main-process line.
- keep-store-choice.cjs is test-only: it changes the command line of the app the spec relaunches,
  in Electron's main process only, and is never part of the app's build.
- What the pass should still read by hand: the packaged, signed app's own Keychain item in a
  user's login keychain (its access list names the signed app; the CI item is made and read by
  the npm Electron under Playwright). That stays with the pre-stable pass on a real Mac.
