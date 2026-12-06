## 2026-12-06 -- beta.30 lane L7 part 2e: the real app as the app machine on the windows-x64 leg (L7.6), and lane L6's step L6.3 carried here

Plan 2.1.3-beta.30 (approved v1), step L7.6 (#519), with lane L6's step L6.3 carried here. One
product file changed (the second CLI's hook arguments, hooks.ts in its provider folder); the rest
is tests and CI. The job stays dispatch-only (input `remote_helper_e2e`), and every sshd it
reaches is the runner's own, on its localhost.

### What was built

- L6.3, the product fix (red first, then the fix). On a Windows host whose profile folder holds a
  space or a letter outside ASCII, the helper's path is written with single-quoted runs, and the
  hook value was a TOML basic string: its double quotes made the npm shim's cmd.exe line refused
  (`WINDOWS_LINE_VALUE_REFUSED`), so the second CLI did not start there. `tomlString` now writes a
  literal string when the command holds no single quote, a multi-line literal when it holds one
  but no three in a row and none at its ends, and a basic string only otherwise (that last form
  is still refused on the cmd.exe line, as are quote marks and brackets). Unit rows: the space,
  the letters outside ASCII and both, through the shim's line and through an .exe; the
  basic-string controls; and a TOML 1.0 reader (Python's tomllib) reading every form back to the
  exact command. Red before the fix: 4 failed. No real-PowerShell row: PowerShell reads the
  command line, not the TOML, which the CLI reads; so no `windows_tests` dispatch.
- L6.3 live, on windows-x64 (tests/live/remote-restart.live.ts): for the space-name and the
  non-ascii-profile accounts, each its own machine Added and Removed, the real second CLI started
  through its npm shim with the hook value a TOML multi-line literal on cmd.exe's line: its first
  screen drawn, still running. The value's form is checked after the CLI has read it, so a value
  it cannot read shows as its own refusal. Its MUTANTS set is empty except in a mutation commit.
- The two NITs: the F11 refusal pin anchored to the launch's own catch
  (remote-helper-e2e-job.test.ts), and the second CLI's Windows paste launch test given the
  machine's own drive paths, its program named by its literal path.
- tests/e2e/remote-app-machine.spec.ts runs on a Windows app machine: the configs name the system
  (`remoteOs: 'windows'`) and the tabs' folder under the home (`~/aicc-app-e2e-<run>`, the form
  the spawn's door takes; see finding 1); the standard account's key named in the runner's ssh
  config, which is put back after the run; the typed lines in the account's ssh shell's words
  (cmd.exe, or a PowerShell; a post-connect command in cmd.exe as `set "NAME=value"`); processes
  read through WMI; the bridge's ssh found by what its C1 script names (its mode and session),
  under the app's main process; the saved password on the password-only port, with every start
  after the first on one Electron user-data folder.
- ci.yml, the Windows job's windows-x64 entry, after fact F10's run: the app's build (the helper,
  its console host files and the manifest put where the built app reads them), the app machine
  check under Playwright (retries off, one worker), and its verdict step; the leg's summary gives
  the check's count and minutes and the storage line. The 60-minute timeout stands, its comment
  giving the real times (below).
- tests/unit/scripts/remote-helper-e2e-job.test.ts pins each new step and spec branch. Every pin
  was red under its own mutant (33 local mutants: the job's steps, the spec's Windows branches,
  the restart rows and the job test's own checks), each file restored after.

### Runs (ci.yml, `remote_helper_e2e=true`, attempt 1 each, never re-run)

- 47647028527 (ecdb184a3): linux-x64, linux-arm64, macos-x64, macos-arm64 and windows-arm64
  passed; windows-x64 failed in the app check only: E1 passed, E2 failed (its tab never started:
  finding 1), 6 did not run.
- 47649197879 (b13e074e9): the same five passed; windows-x64: E1 passed, E2's tab ran and
  answered in full, and the search for its bridge's ssh found none as a child of the app's main
  process; 6 did not run.
- 47651022575 (d4a8281e0): every leg passed. Per leg: linux-x64 app check 8/8 (0.5 min), live
  32/32, password 9/9, restart 5/5, paste 6/6, review 7/7, sudo 8/8, logind 8/8, no-CLI 4/4;
  linux-arm64 the same without the app check; macos-arm64 app check 8/8 (1.5 min), live 32/32,
  keychain 7/7, password 9/9, restart 5/5, folder 5/5; macos-x64 live 32/32, folder 5/5;
  windows-x64 app check 8/8 (1.1 min), host 43/43, password 11/11, restart 8/8, restart with Git
  for Windows hidden 3/3; windows-arm64 host 21/21, x64 Node 6/6, restart 6/6. Job times: 16 min
  19 s on windows-x64 (the build 30 s, the app check 69 s), 15 min 49 s on windows-arm64.
- 47653352179 (393c2680c, the mutation commit, item C): every expected red and no other. The
  five other legs passed with the counts above. windows-x64: restart 6/8 and app check 7/8, each
  verdict step red, host 43/43, password 11/11, restart with Git hidden 3/3.
  `hook-basic-string@space-name`: the launch refused by the product's own cmd.exe line check
  before anything started. `toml-unreadable@non-ascii-profile`: launched, and the real CLI
  exited 1 (invalid type: string, expected a sequence, in `hooks`: a value it cannot read as TOML
  is taken as a string), so the row proves the CLI reads the value it is given. The app saving a
  wrong password on Windows: the password-only machine's Add said it did not take the saved
  password of its config.
- 47655196861 (a94bf88d9, the undo; the same tree as 0ec93b016): every leg passed, with the
  counts of 47651022575 on every leg (app check 8/8 on linux-x64, macos-arm64 and windows-x64;
  restart 8/8 on windows-x64, both L6.3 rows green, MUTANTS empty). The Local State reading: the
  key in the session data folder's, protected by DPAPI. Job times: 17 min 27 s on windows-x64
  (the build 32 s, the app check 71 s), 12 min 38 s on windows-arm64.
- The fragment's own commit adds this file only; its run is named in the lane's return.

### What the runner cannot run (apart from plan scope)

- The second CLI's hooks running live on a Windows host: the runner has no account for it, so no
  session starts and no hook fires. DECIDED: it stays a reading; its start, first screen and the
  hook value it reads are proved.
- The packaged, signed app's own DPAPI key in a user's profile: the check runs the app as
  Electron runs it from npm, in folders of the run's (stays with the pre-stable pass, #320).
- An app machine on Windows on Arm: the app check is the windows-x64 entry's only (plan scope,
  not a runner limit; the arm64 entry's summary says so).

### Product findings (item E)

1. The spawn's IPC door (src/main/ipc/pty-handlers.ts, the ssh config's remote path pattern)
   takes only `~`, letters, digits and `_ . / -`, so a config naming a Windows folder by its drive
   path is refused before the route is asked: lane L6's drive-path forms in `remoteCwd` (step
   L6.1) cannot be reached from the app; a `~/` form works. Lane L6's; not fixed here: an IPC
   door is an ADR-009 path, not a small and safe change.
2. The same door's user name pattern takes no space, so an account whose name holds one (a valid
   Windows name) cannot be used from the app. A code reading; lane L6's; not fixed, as 1.
3. Readings, not bugs: on Windows, Electron keeps Local State (its storage key, protected by
   DPAPI) in the session data folder, which the app sets under its dev or E2E root, not in the
   user-data folder (a packaged build keeps Electron's default, the two the same). The bridge's
   ssh runs two steps under the process Playwright starts, an electron.exe between them.

### Open points

- Findings 1 and 2 for lane L6, with an adversarial pass, as an IPC change.
- One user-data folder for every relaunch on Windows is no longer what keeps the key (every start
  shares the session data folder); kept, as a user's starts do, and harmless.

### ADR-009 notes for #320 (plan section 9)

- hooks.ts changes an input of a launch's argv (the hook value on the cmd.exe line of a Windows
  host). Under the owner's rule betas skip the pass; the pre-stable round should attack the three
  TOML forms and the fall-back to a basic string, with the cmd.exe line check as the gate.
- No IPC, preload or credential code changed; findings 1 and 2 are left for lane L6 under
  ADR-009.
- The saved password's read on Windows is proved for the npm Electron with DPAPI in the run's
  folders; the packaged app's own key in a user's profile is not reached here.
- Test-only changes on the runner: its ssh config written for the run and put back after it.
