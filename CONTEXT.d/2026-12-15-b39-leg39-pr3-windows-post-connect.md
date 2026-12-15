## 2026-12-15 -- LEG39 PR 3: the four Windows post-connect shapes go through the session helper (beta.39)

Branch `chore/b39-legacy-windows-post-connect`, base `cb77a8c7b`. The third PR of
the lane that retires the old SSH path. It lifts the four NOT-YET keys that still
sent a Windows tab with a post-connect command to the usual path:
`windowsCmdLine`, `windowsCmdPercent`, `windowsGitBashCli` and
`windowsPostCommandShell`. The other PRs of the lane (below) are later runs.

### Status: STOPPED, the cmd.exe approach is red on the Windows leg

CI run 49644973592 (tip `4a118de2d`, `windows_tests` and `remote_helper_e2e`) on both Windows
legs, windows-x64 and windows-arm64:

- Git Bash: green. Its E13 round (a post-connect command through Git Bash's bash, the
  environment handed to the CLI through the cmd.exe outer line, `argv`, a failing
  command, `exit 3`) and its E5 round passed. PowerShell and PowerShell 7: unchanged, green.
- cmd.exe, E5 (a plain tab, Ctrl-C): the command ran, a variable it set reached the shell
  (`from-command`), and the shell's own variables were cleared; then Ctrl-C left the tab at
  its prompt, alive, but with `AICC_STEP_FOLDER` still set (the line that clears it is on
  the line Ctrl-C aborts). The round expected it clear. The old one-line form cleared its
  variable first, so it had no such leftover.
- cmd.exe, E13 (a CLI tab with a six-line command that holds a lone `%`, `%%`, `rem`,
  `if exist`, and a letter outside ASCII): the tab printed an environment dump and nothing
  else, no banner, and the CLI never started. The dump holds none of the command's
  variables and none of the step's own (`AICC_S`, `AICC_DONE`), so something ran a bare
  `set` before the command's lines took effect. The one-line command of E5 (`set` plus
  `echo`) went through the same mechanism and was handed over correctly, so the mechanism
  holds for a simple command and breaks on something in this one. Not found: the file's text
  was not recorded by the round. The suspects are the first line (`chcp 65001>nul`, written
  because the command holds a non-ASCII letter), the `%COMPUTERNAME:~0,0%` substring and
  the `if exist ... else` line.
- This run also showed one defect of mine, fixed in the next commit: the real-shell test
  `session-folder-real-shell.test.ts` (never run on the author's PC) calls
  `remoteLaunchSpec` for cmd.exe with a command and no session folder, which the launch
  now refuses; the test names a folder and writes the file now. Not re-run on CI.
- macos-arm64's saved-password e2e failed (`127.0.0.1 could not be reached`), a leg that
  this change does not touch.

Per the brief, a red cmd.exe leg stops the PR: nothing past this commit was dispatched.

### What a user sees

- A post-connect command on a Windows machine, in a Claude Code or Codex tab or in
  a Terminal only tab, runs through the session helper in every shape the old rules
  refused: a cmd.exe command that holds `%`, `rem`, `if`, `for`, a label or more
  than one line, and any command on a machine whose ssh shell is Git Bash.
- The command runs exactly as typed at its ssh shell's prompt. In cmd.exe that is
  the prompt's rules, not a batch file's (a lone `%` stays, `%NAME%` expands, a
  `rem` line takes only its own line). In Git Bash it is Git Bash's own bash.
  PowerShell and PowerShell 7 are unchanged: they keep their own wrappers.
- The assistant then starts in the session's folder with the folder and the
  variables the command left. A command that fails starts no assistant and says
  so, as before; `exit N` ends the tab with N.
- A machine whose record names no ssh shell this build runs a command in (a
  record that predates `outerShellPath`, say) is read first: the tab waits while
  the app's own Check reads the ssh shell (the helper update's flow), then
  starts again. If the record still names none after that read, the tab says
  Shell not supported, with Check (`windowsShell`, which already existed).
- Nothing new on screen: the state words are the existing ones, no new sentence.

### Question 1: the default taken

None new. The plan's defaults stand: the lane refuses other-user shells; the
four shapes are lifted, not kept as refusals.

### The one mechanism

For all four, the command is a file in the session's own folder on the machine
(`post-connect.txt`, written by the same `files` exec that writes the provider's
files, before the launch), run as a step of its own in the machine's ssh shell.
The step writes the environment it leaves to a second file (`post-env.txt`, and
the folder it leaves to `post-cd.txt` for cmd.exe). The assistant then starts
through the existing wrapper with that environment, in place of the old
one-line form that carried the command in the process environment
(`CMD_TAKE_COMMAND`).

- cmd.exe runs the file by reading it on its standard input (`cmd /d /q /k
  "@echo off" < file`): prompt rules, one line at a time. The file ends with the
  step's own trailer (the status, the environment dump, the folder, `exit`).
- Git Bash runs the file with its own bash (`bash.exe -i file`), the trailer
  dumps the environment through `cmd.exe //c set`, and the outer line is still
  cmd.exe's (a Git Bash CLI tab uses the same outer line with a Git Bash step).
  A Git Bash plain tab keeps `GIT_BASH_PLAIN_WRAPPER`.
- The outer line imports the environment (`for /f ... do set`), then, only if the
  step reached its end (`AICC_DONE`), empties the environment file, clears its own
  variables (`AICC_STEP_FOLDER`, `AICC_DONE`, `AICC_S`) and starts the tail. The
  step's folder travels in `AICC_STEP_FOLDER`, not in the command's text; the
  command is on no command line.
- Where it lives: `postConnectFileOf`, `postConnectFilesOf`, `windowsCmdPlainLine`,
  `windowsCmdCliLine`, `STEP_FOLDER_ENV` and the file names in
  `src/main/remote-helper/session.ts` (`:987-1140`); the driver writes the files
  in `prepareHere` (`:1957`) and counts them in `windowsStartGap` (`:360`); the
  launch takes the step's folder in `remoteLaunchSpec` (`:454`) and
  `remotePlainLaunchSpec` (`:1311`). `index.ts` adds `ownFiles` to the plan and
  to the plain tab's launch (`plainTerminalLaunchOf`).
- Route: `Route.readShell` (`route.ts:244`) and `RouteInput.shellRead`
  (`route.ts:328`); the rule is at `route.ts:666-672`. `index.ts:1156` passes
  `shellRead`, `index.ts:1173-1180` starts the read through the helper-update
  wait. `shellReadThisRun` and the `readShell` flag are in `helper-update.ts`
  (`:81-107`, `:235`); `machines.ts:2057-2069` skips its "nothing to do" short
  circuit for a read so the Check re-probes the ssh shell.

### Dropped, and why

- The four keys are removed outright (`REMOTE_ROUTE_REASONS`,
  `REMOTE_ROUTE_STATES`, `ROUTE_WHY`, `HELPER_ONLY_STEP`, and the handover's
  `ROUTE_REASON_STATE`), not left in as class `helper` keys the way the tmux keys
  were: nothing can produce them, so a key with a state and no producer is a part
  to maintain for nothing.
- PowerShell keeps its in-process wrapper (`powershellCliScript`,
  `POWERSHELL_PLAIN_SCRIPT`), not `-File` with a post-connect file: a second
  mechanism for a shell that already worked is more parts, not fewer.
- `cmdCommandTakesTheLine` (`src/shared/post-connect-shape.ts`) is now unused by
  routing. It stays, with its tests, for PR 6 to delete with the rest of the old
  path's helpers (the file is outside this lane's list).

### The NOT-YET list

Before (9): `containerPostCommand`, `password`, `postCommandOpens`,
`postCommandShell`, `windowsCmdLine`, `windowsCmdPercent`, `windowsContainer`,
`windowsGitBashCli`, `windowsPostCommandShell`.
After (5): `containerPostCommand`, `password`, `postCommandOpens`,
`postCommandShell`, `windowsContainer`.

### Known limits (in the Feature Guide's known issues)

- A command that waits for the keyboard (`pause`, `set /p`, `read`) takes its
  answer from the next lines of its file, not from the tab.
- A variable the command clears is still set for the assistant (the step dumps
  what is set, and a cleared variable is absent from the dump, so the old value
  stays). A variable whose value holds a double quote may reach the assistant
  changed: the `for /f` import does not quote-protect a value.
- A command that opens a shell is still PR 4's (`postCommandOpens`).

### Proof

- Unit (green on the author's PC; the cmd.exe leg's result above is the open part): exact line and file text for each shape (`windows-post-connect.test.ts`),
  the route rules (`windows-post-connect.test.ts`, `saved-shape-map.test.ts`,
  `config-types.test.ts`, `route-states.test.ts`), the forced shell read
  (`helper-update.test.ts`). Each new test run against the old sources fails: 46
  failures across five files (log `red-run.log` in the lane's scratch folder).
- Mutants, each turns a named test red: (1) a lifted shape sent back to the old
  path: 6 failures in `windows-post-connect`, `config-types` and
  `saved-shape-map`; (2) the environment the step leaves not taken back: the two
  exact-line tests and the Git Bash CLI line test; (3) the step run with batch
  rules (`call file` in place of the standard-input form, which loses a lone `%`):
  the cmd.exe exact-line tests.
- Live (CI only, never run on the author's PC): `tests/live/remote-windows-host.live.ts`
  E13, under cmd.exe and Git Bash, written to prove on the real Windows leg (Git Bash
  green, cmd.exe red: see Status above): the prompt rules
  (lone `%`, `%NAME%`, `rem`, `if`, a letter outside ASCII), the environment
  handed over, the step's variables gone, the command on no command line, the
  environment file emptied, a failing command, `exit 3`; plus the two mutants
  `batch-rules` and `drop-env` there. The plain tab's own rounds (E5) now go
  through the app's own composition (`plainTerminalLaunchOf`), so they run the
  file mechanism too.

### Commits

Written red-then-green locally (the new tests failed against the old sources
before the rules went in); committed as one code commit with its tests, then the
surfaces, then this fragment, so the suite is green at each.

### ADR-009 note

Security-sensitive paths touched (no adversarial pass run, per the beta rule):

- PTY / remote launch construction: the post-connect file step and the
  environment hand-over (`session.ts` launch builders; the launch's `line`).
- The command text is written to a file in the session's own folder (mode of that
  folder as before) and is on no process's command line; the folder travels in an
  environment variable, never in the text.
- The environment the step leaves is imported by the outer line; a value that
  holds a double quote may be changed (a known limit, above), not executed.

### What this leaves for later PRs

- PR 2: `postCommandShell` (the usual-path rule for a login shell outside the sh
  family) and the Windows container shapes' own lift stay with CON39
  (`windowsContainer`, `containerPostCommand`).
- PR 4: `postCommandOpens` (a command that opens a shell of its own).
- PR 5: `password` (the sign-in the app cannot answer here; askpass).
- PR 6: deletion of the old path (`pty-manager` SSH branch, `ssh-tmux*`, the old
  wrappers, `cmdCommandTakesTheLine`).
- Not run for this PR: `windows_installer`, `codex_rc_version` (no installer or
  Codex change), `helper` (no Rust change).
