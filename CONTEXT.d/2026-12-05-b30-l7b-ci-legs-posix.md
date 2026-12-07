## 2026-12-05 -- beta.30 lane L7 part 2a: no row without a leg, the real app on Linux and a Mac, saved passwords

Plan 2.1.3-beta.30 (approved v1), steps L7.7, L7.6 and L7.9 (aicc_planning#491, #519). Tests
and CI only: no file under src/ changed. Every job here stays dispatch-only (input
`remote_helper_e2e`), and every sshd it reaches is on 127.0.0.1 on its own runner.

- L7.7, the pinning test (tests/unit/scripts/remote-helper-e2e-job.test.ts). Both Windows
  entries were pinned already (L7.2). New: every row of the helper table
  (src/main/remote-helper/manifest.ts, HOST_HELPER_ROWS) is the row of exactly one entry of the
  three Remote helper e2e jobs, in its own system's job, and no entry names a row the table
  does not have. Red, naming the row, when an entry is taken out, a job is gone, the table
  gains a row, or an entry names a stray row.
- L7.6, the real app (tests/e2e/remote-app-machine.spec.ts). The built app under Playwright's
  Electron is the app machine; the runner is its own other machine over the job's key sshd.
  E1 Add (the Add list, the question, Install) and Check on the Machines page; E2 a Claude Code
  tab through the session helper, kept until it is ended, the fake CLI answering in the
  config's folder with the rc file's variable; E6 its partner terminal through the helper in
  the same folder; E3 the tab's bridge ssh ended on this computer and a new one taking its
  place; E5 a tab whose config has a post-connect command (run first, its export seen, the
  command never in the remote module's lines); E4 the app quit with Save sessions, the
  holder still running, Resume after a relaunch at the same data folder re-attaching to the
  same helper session with its output replayed; E7 every tab closed (the kept one ended from
  its close dialog), no holder left, Remove, the device folder gone and no helper process of
  it. It runs on the Linux job's linux-x64 entry (xvfb) and the macOS job's macos-arm64 entry,
  after every module check, each with a Playwright verdict (scripts/ci/playwright-no-retry.mjs)
  and a summary row. The job builds the app as the Paste e2e job does and puts the entry's
  helper, the manifest and the app's own helper beside out/main, where an unpackaged app
  reads them (app.getAppPath() is out/main). Linux puts logind back first: the logind check
  leaves KillUserProcesses=yes, under which a Check reads that the machine ends a login's
  processes, so an SSH Persistent tab would be held, not kept. The spec is skipped only with
  no REMOTE_HELPER_HOSTS; in the job it fails, never skips. The windows-x64 run of it waits
  for lane L6.
- L7.9, saved passwords. Linux (fact F21's recipe): the run step starts a D-Bus session and an
  unlocked GNOME keyring, the spec saves a password through the app's own credentials door,
  records the storage back end Electron chose (app-storage-backend.txt and the summary), and
  adds, checks and opens the password-only sshd on 2223 in a Terminal only tab, every ssh
  signed in by the app's askpass. macOS: the macos-arm64 entry runs
  tests/live/remote-password.live.ts as the Linux job does, the direct proof of the askpass
  of step L4.1, on a password-only sshd of its own (UsePAM yes), last in the job. It signs in
  a throwaway account the step makes with dscl (REMOTE_PASSWORD_USER): the runner's own
  account holds a secure token, so the first dispatch's dscl could not set its password
  without the old one (eDSAuthFailed). The check reads that account's device folder as that
  account (sudo -n -H -u), there before Remove and gone after. Its login PATH gets the fake
  CLI as claude, as the runner account's does, so its Check finds one. On Linux the keyring
  and its D-Bus session run with a runtime folder of the run's (XDG_RUNTIME_DIR, 0700): the
  logind check ends the account's last session and logind takes /run/user/<uid> with it, and
  the second dispatch's keyring, with no control socket there, left Electron on basic_text.
  The third dispatch, the keyring up, still read basic_text: Playwright's Electron loader
  (playwright-core lib/server/electron/loader.js) appends Chromium's automation switches to
  every app it launches, among them --password-store=basic (and --use-mock-keychain), so no
  app under Playwright uses a secret service as it stands. The relaunched app, where the
  password case runs, now names tests/e2e/helpers/keep-store-choice.cjs as a second -r after
  the loader's own (Electron's default app requires each in order, before the app's main
  script), which takes that one switch away again, so its storage is chosen as a user's
  start chooses it. A NODE_OPTIONS --require cannot carry it: Playwright deletes
  NODE_OPTIONS from the environment it launches Electron with (fourth dispatch, where the
  app still held password-store=basic and a bare Electron in the same session read
  gnome_libsecret). Its readings also hold the switch as the app sees it, Chromium's own
  storage lines and, as the control, what a bare Electron (F21's probe) reads there. The
  fifth dispatch, the switch gone, read gnome_libsecret (Chromium: Selected backend for
  OSCrypt: GNOME_LIBSECRET) and found the case's config id refused by the credentials door,
  which takes only the app's own id shape (src/main/credential-key.ts: letters and digits);
  the case's config now has such an id, and the pinning test checks it against that rule.
  The sixth dispatch saved it, and found the Add list still calling the password unreadable:
  the Machines page, in front since E7, reads its list when it comes to the front, so the
  list predated the save. The case now leaves the page after the save, Add waits for the
  page's new read before calling a config refused, and the readings say whether Electron's
  storage reads back what it wrote.
- The first dispatch also found the Allow Multi Spawn page (a boot gate shown once to a start
  with saved configs) covering the app, so E1's click never landed; the spec now marks it as
  offered in its seed, and closes the app as every isolated app is closed.

ADR-009 notes for #320 (plan section 9, item 5, credentials). No attack pass at beta time; for
the pre-stable round:

- The test side's own handling of passwords: each is random per run, masked with ::add-mask::
  on the line after it is made, given to chpasswd (Linux) or to dscl (macOS, for the run's
  throwaway account) on standard input only, kept in a 0600 file whose path, never the value,
  a check is given. On a Mac, if dscl
  does not take it, passwd is answered by expect, which reads the file itself; the step signs
  in once with an askpass that reads the file before the check runs. The pinning test fails
  when a password variable is a word of any other command.
- The spec reads the password from its file, hands it to the app only through the renderer's
  credentials door, and writes no reading when the password is found in a main-process line
  or a reading (the run then fails).
- Test-only: keep-store-choice.cjs changes Electron's command line of the app the spec
  relaunches on Linux, dropping only Playwright's --password-store; it does nothing outside
  Electron's main process and is never part of the app's build.
- What the pass should look at in the app: the askpass on macOS (helper/src/askpass.rs and
  src/main/remote-helper/askpass.ts, as used by the macOS check), and saved passwords read on
  Linux through Electron's storage with a secret service (credential-store.ts). Plan section 9
  item 5 also names saved passwords read on macOS: that read (credential-store.ts through
  Electron's safeStorage and the Keychain) is NOT exercised by any CI check, so the pass has
  nothing to lean on there and must read it by hand (see the next section). SUPERSEDED by lane
  L7 part 2c (CONTEXT.d/2026-12-05-b30-l7c-mac-keychain-proof.md): the macOS app machine check
  now saves the password, and the app's next start reads it back, through a keychain of the
  run's; only the packaged, signed app's own Keychain item stays for the pass on a real Mac.

Not proved in CI by this lane, for the aggregate PR's not-proved list (plan section 5):

- The app's read of a saved password from the macOS Keychain. The macOS job's password check
  proves the askpass on a Mac, but it gives the askpass broker the password itself
  (tests/live/remote-password.live.ts, the `password:` callback of its AskpassBroker, an
  in-memory stand-in for the store); the real app under Playwright runs there with
  --use-mock-keychain (playwright-core lib/server/electron/loader.js), and the spec's saved
  password case runs on Linux only. It stays with the pre-stable pass on a real Mac. The spec's
  header, the live file's header, ci.yml's macOS comment and the macOS entry's summary all say
  so. SUPERSEDED by lane L7 part 2c (CONTEXT.d/2026-12-05-b30-l7c-mac-keychain-proof.md): the
  read is now proved on the macos-arm64 entry, and those four places say so; what stays for the
  pre-stable pass is the packaged, signed app's own Keychain item in a user's login keychain.

Fix round of the independent review of this lane (one MINOR, four NITs, all fixed):

- The Keychain statement above (the MINOR): the spec's header had listed the macOS saved
  password as held by the macOS password check, which it is not.
- ci.yml step names with a plain ` #NNN` were cut by YAML's comment rule (the Actions UI showed
  "Run the password sign-in check on the machine (planning"). All nine such names, on the Linux
  and macOS jobs, are now quoted, and a pin fails when any plain name of ci.yml holds ` #`.
- The macOS password check runs after the build step rebuilt node-pty and better-sqlite3 for
  Electron's ABI. The pin test now walks the live file's value imports (relative ones followed,
  type-only ones erased) and fails when it reaches either; ci.yml says so above the step.
- A test title that still named a removed assertion, and the host-quarantine allowlist's reason
  for the pin test (it now names its require-cache stand-in and its pure import), are refreshed.

NIT round after the recheck of that fix round (one NIT, fixed; test-only):

- The Keychain case's negative check on the spec's header could not fail on the claim it keeps
  out: the old header wrapped that claim across a comment line ("a saved password on a macOS app"
  then "machine (the macOS job's password check"), and the check matched the raw lines. The case
  now matches the header with its wrapped lines joined. Proved red on a header that carries the
  wrapped claim and on the header at 244822b0b, and green on the old check (it passed on both).
- The one other negative check of that block that a wrap could defeat, the check that no plain
  step name is cut by a YAML comment, looked at the key's line only; a name that wraps onto a
  second line, with the cut there, passed. It now reads the lines a name continues on. Proved the
  same way, with a control case for it. The block's import walk already reads wrapped imports.

Second NIT round after the recheck of that round (two NITs, test-only): the name-cut check no longer models how YAML folds a plain name over lines, which a wrap kept getting past (a wrap on the space before a " #", a name whose whole value sits under an empty key). A plain step or job name must now hold its whole value on its own key line, with no " #", and js-yaml must read it as written; the author is told to quote the name or keep it on one line. Proved red on each wrap shape and on each rule dropped alone, green on quoted, block-scalar and one-line names and on ci.yml.

Third NIT round after the recheck of that round (one NIT, test-only): the name-cut check now also flags the next non-blank line under a plain name when it is a "#" line at or left of the key's column and either the "#" is followed directly by a non-space character (a wrapped "#487)") or the name opens more brackets than it closes (a wrapped "(planning" whose rest is "# 487)"). YAML ignores the indentation of a comment, so such a wrap left js-yaml reading the name cut, and none of the earlier rules saw it. A "# " comment line under a balanced plain name is indistinguishable from an annotation in YAML and is accepted by design (ci.yml has one, under the installer step's name). No other rule was added. Proved red on a copy of ci.yml whose Linux password-check name is wrapped that way, red on each half of the rule dropped alone and on the rule dropped whole, red on a rule that flags every such comment (the annotation fixtures and ci.yml fail), and green on ci.yml. No security-sensitive path is touched (test-only), so no ADR-009 pass applies to this round.
