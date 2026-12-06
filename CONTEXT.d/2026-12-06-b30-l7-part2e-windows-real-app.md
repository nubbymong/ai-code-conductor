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
  (written for cmd.exe and for a PowerShell, but only the cmd.exe words have run: see the scope
  below; a post-connect command in cmd.exe is `set "NAME=value"`); processes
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

### Scope of the Windows app check (what 8/8 on windows-x64 covers)

The check is E1, E2, E6, E3, E5, E4, E7 and the saved password: 8 tests.

- Leg: windows-x64 only (linux-x64 and macos-arm64 run the same spec; windows-arm64 runs the
  module checks only).
- ssh shell: cmd.exe ONLY. The runner's OpenSSH DefaultShell is unset, and the check's own reading
  `ssh-shell` says `none (cmd.exe)` in every run (47651022575, 47653352179, 47655196861,
  47657288154). The PowerShell and pwsh words of the spec (the post-connect command, the partner
  and password lines) and its results for a PowerShell DefaultShell have NEVER run, green or red.
  The module checks (the live file) do run every outer shell; the app check does not.
- Account: the standard account ONLY (by its key, and on the password-only port by its password).
  The administrator, space-name, non-ASCII-name and non-ASCII-profile accounts are covered by the
  live and restart rows, not by the app.
- Machine: the runner itself on 127.0.0.1. App: the npm Electron, unpackaged, in folders of the
  run's; not the packaged, signed app.
- Electron's storage: DPAPI, key in the session data folder's Local State.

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
- 47657288154 (8a9f679f3, the first delivery's last commit, this fragment's first version):
  every leg passed, with the counts of 47651022575 on every leg (app check 8/8 on linux-x64
  0.4 min, macos-arm64 1.4 min and windows-x64 1.2 min). Job time: 17 min 23 s on windows-x64.
- The fix round after the independent review (below): 47661871406 (1b78d8281, its mutation
  commit): the expected reds and no other. On linux-x64, macos-arm64 and windows-x64 the app
  check ran 5 passed (E1, E2, E6, E3, E5), 1 failed (E4, by the new control: both of E7's
  none-left reads named blind, the holder's command line in the message) and 2 did not run (E7,
  the saved password), and the check's verdict step failed; linux-arm64, macos-x64 and
  windows-arm64 (no app check) passed; no other step failed. The tip's own run, with the code of
  6e839c66a (the mutation undone), is named in the lane's return: the fragment cannot name the run
  of the commit it is in.

### Fix round after the independent review (one round, new commits on top)

Seven findings, each answered; none was wrong.

- MINOR 1 (E7's none-left reads had no positive control): fixed. `heldOf(did)` is the one read of
  a machine's holders; E4 now asserts that it and `helperProcessesOf` each find the kept session's
  holder while it runs, on every leg that runs the app check. The readings of 47657288154 show the
  holder's line holding both patterns on all three legs (`.aicc/<device>/store` on POSIX, the
  folder in backslashes on Windows). Red: on CI in 47661871406 (above), on all three legs; locally
  each job-test pin was red under its mutant (five of them).
- MINOR 2 (the PowerShell branches never ran, and the fragment did not say the app check ran under
  cmd.exe with the standard account only): fixed in words. The scope section above, the spec's
  header and SAY's comment say it; the branches are kept (the live file's rounds run every shell;
  a PowerShell DefaultShell would be their first proof), not removed. Pinned, red under mutants.
- MINOR 3 (finding 2 conflicts with the plan): fixed. Finding 2 now cites plan section 9 item 15
  against section 12's hold rule and goes to the orchestrator as a plan conflict. The optional unit
  row is a tripwire row in the job test: it shows from the sources that the door refuses 'aicc sp'
  while the session helper's rule takes it. Red under three mutants (the door taking a space, the
  door taking a drive path, the helper's rule no longer taking a space).
- NIT 4 (two comments said the key is in a user-data folder): fixed. Both comments say the session
  data folder; `WIN_RELAUNCH_USER_DATA` is kept and described as harmless, not load-bearing, since a
  user's starts share one user-data folder; its pin stays and its comment is true.
- NIT 5 (a pin asserted a known defect with no word on why): fixed. The acceptance half stays in
  the Windows spec row; the refusals are in their own row named TRIPWIRE, whose messages start WHEN
  RED and say what to do.
- NIT 6 (run times understated): fixed. ci.yml's timeout comment names the longest of the runs up
  to 47657288154 (17 min 27 s, run 47655196861; 17 min 23 s in 47657288154), checked against CI's
  job start and end times; part 2b's fragment says its 8 to 16 minutes held when it was written. The
  60-minute timeout stands. (The timeout comment is true for the runs up to 47657288154; later
  runs' times are in this fragment's list, not in the comment.)
- NIT 7 (a plan-scope item in the runner's list): fixed. It has its own short list.
- A staging slip, owned: the first commit of the round put two hunks at the wrong lines (its tree
  did not work); the next commit is the whole repair and nothing else. The branch's tip is the
  checked one.

### What the runner cannot run

- The second CLI's hooks running live on a Windows host: the runner has no account for it, so no
  session starts and no hook fires. DECIDED: it stays a reading; its start, first screen and the
  hook value it reads are proved.
- The packaged, signed app's own DPAPI key in a user's profile: the check runs the app as
  Electron runs it from npm, in folders of the run's (stays with the pre-stable pass, #320).

### Not run here (the runner could)

Moved out of the list above by lane L7 part 2f (item E, the review's NIT on this fragment): the
runner can do both, this part did not.

- An app run with a PowerShell as the ssh shell: the live file already switches the runner's
  OpenSSH DefaultShell for its rounds (setDefaultShell in tests/live/remote-windows-host.live.ts),
  and the app check could do the same; it does not, so its PowerShell and pwsh words stay unrun
  (see the scope above).
- An app run as an account other than the standard one: run since lane L7 part 2f, as the
  space-name account in a drive-path folder with a space
  (CONTEXT.d/2026-12-06-b30-l7-part2f-windows-names-and-paths.md).

### Outside plan scope (not a runner limit)

- An app machine on Windows on Arm: the app check is the windows-x64 entry's only (the arm64
  entry's summary says so).

### Product findings (item E)

1. The spawn's IPC door (src/main/ipc/pty-handlers.ts, the ssh config's remote path pattern)
   takes only `~`, letters, digits and `_ . / -`, so a config naming a Windows folder by its drive
   path is refused before the route is asked: lane L6's drive-path forms in `remoteCwd` (step
   L6.1) cannot be reached from the app; a `~/` form works. Lane L6's; not fixed here: an IPC
   door is an ADR-009 path, not a small and safe change.
2. The same door's user name pattern (`sshFieldRe`, which takes no whitespace anywhere) refuses a
   space inside a name, so a machine whose account name holds one (a valid Windows name) passes
   Add and Check, which use the session helper's own rule (ssh-exec.ts, `userNameFits`: a space
   inside the name is taken, the L6.3 live rows Added 'aicc sp' through it), and then every tab on
   it is refused at the door ("username has invalid characters"). Proved from the sources by a
   tripwire row in remote-helper-e2e-job.test.ts (it refuses 'aicc sp' while `userNameFits` takes
   it), no longer only a code reading. This is a PLAN CONFLICT, for the orchestrator, not only
   lane L6's work: plan section 9 item 15 says the old path's gates (pty-handlers.ts:98-102) are
   NOT changed, while section 12's hold rule says a kind of user name the app cannot serve yet is
   kept out by the rule, with a sentence that says so. As built, nothing keeps it out with a
   sentence: the machine is added, checked, listed, and each tab fails with a raw schema message.
   It bears on #492's space-name floor (section 12: L5 and L6 green for E1 to E9, E11 and E12; a
   space-name account is one of the kinds). Either the door is widened (an IPC change: ADR-009,
   against item 15) or the hold rule is applied (Add and Check refuse that kind with the
   sentence). Not fixed here: the first is an IPC door, and neither choice is mine.
3. Readings, not bugs: on Windows, Electron keeps Local State (its storage key, protected by
   DPAPI) in the session data folder, which the app sets under its dev or E2E root, not in the
   user-data folder (a packaged build keeps Electron's default, the two the same). The bridge's
   ssh runs two steps under the process Playwright starts, an electron.exe between them.

### Open points

- Finding 1 for lane L6, with an adversarial pass, as an IPC change. Finding 2 for the
  orchestrator first, as a plan conflict (section 9 item 15 against section 12's hold rule); a
  tripwire row goes red the day the door takes either form.
- The app check has not run under a PowerShell ssh shell, nor as another account; the runner's
  set-up would have to set DefaultShell for the app run to give those words their first proof.
- One user-data folder for every relaunch on Windows is not what keeps the key (every start
  shares the session data folder); kept, as a user's starts share theirs, and harmless; the spec's
  comments say so.

### ADR-009 notes for #320 (plan section 9)

- hooks.ts changes an input of a launch's argv (the hook value on the cmd.exe line of a Windows
  host). Under the owner's rule betas skip the pass; the pre-stable round should attack the three
  TOML forms and the fall-back to a basic string, with the cmd.exe line check as the gate.
- No IPC, preload or credential code changed; findings 1 and 2 are left for lane L6 under
  ADR-009.
- The saved password's read on Windows is proved for the npm Electron with DPAPI in the run's
  folders; the packaged app's own key in a user's profile is not reached here.
- Test-only changes on the runner: its ssh config written for the run and put back after it.
