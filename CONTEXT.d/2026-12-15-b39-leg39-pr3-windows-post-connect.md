## 2026-12-15 -- LEG39 PR 3: the four Windows post-connect shapes go through the session helper (beta.39)

Branch `chore/b39-legacy-windows-post-connect`, base `cb77a8c7b`. The third PR of
the lane that retires the old SSH path. It lifts the four NOT-YET keys that still
sent a Windows tab with a post-connect command to the usual path:
`windowsCmdLine`, `windowsCmdPercent`, `windowsGitBashCli` and
`windowsPostCommandShell`. The other PRs of the lane (below) are later runs.

### Status: the fix round after the first Windows run and the independent review

The build's first run (CI run 49644973592, tip `4a118de2d`, `windows_tests` and
`remote_helper_e2e`) was red on cmd.exe, green on Git Bash, PowerShell and PowerShell 7:

- cmd.exe E13 (a CLI tab, a six-line command with a lone `%`, `rem`, `if exist` and a
  letter outside ASCII): the CLI never started. Cause, found by the review and
  reproduced on Windows 11: the file's first line was `chcp 65001>nul` (written because
  the command holds a non-ASCII letter), and cmd.exe reading its input from a file
  (`cmd /d /q /k "@echo off" < file`) drops every line after a `chcp` (any `chcp`, even
  one that changes nothing). The step never wrote its environment, so the line took the
  environment dump as its answer and ended.
- cmd.exe E5 (a plain tab, Ctrl-C): `AICC_STEP_FOLDER` stayed set in the shell after
  Ctrl-C, where the old one-line form cleared its variable first.
- macos-arm64's saved-password e2e failed (`127.0.0.1 could not be reached`), a leg this
  change does not touch; read as a flake, to be seen again on the fix round's run.
- `session-folder-real-shell.test.ts` (host-quarantined, never run on the author's PC)
  was fixed in `e89bbe7f3` and has no CI result before the fix round's run.

The fix round (this commit series, on top of the build) took the review's findings in
one round. The run that proves it, with its head, its jobs and the macOS leg, is
recorded in the PR (its head is the series' last commit, so this fragment cannot hold it).

The fix round's first run (CI run 49660967020, tip 1e7e5ae48) was green on the lift itself: cmd.exe E5 and
E13 and Git Bash E13 passed on windows-x64 and windows-arm64, and the macOS saved-password e2e that failed
in the build's run passed (a flake, as read). It was red on two things the lift does not own, each fixed by
a test-only commit:

- `session-folder-real-shell.test.ts` (2 failures on both Windows unit legs): the cases that start no CLI
  (`exit 3`, a failing command) read the report the first case wrote, in the folder they share. The report
  is removed where each case writes its stand-in CLI.
- The live E5 round under Windows PowerShell on windows-arm64 (`no answer: a shell after Ctrl-C`): a Ctrl-C
  pressed just as a command's program starts can be missed (the Feature Guide's known issue for the helper's
  tabs: press Ctrl-C again). That shell's launch is not touched by this lift (its session.ts diff holds
  comments only), and the round passed in the build's first run on both legs and in this one on
  windows-x64. The round now presses Ctrl-C again every 10 s while no shell has answered, as a user does;
  the mutant that sends none still sends none. Not shown red locally (a live round, CI only): the failed
  run is its red.

### Deviation from the plan: the one-line cmd.exe form is kept where it ran before

The plan said one mechanism, the file step, "in place of" the one-line form
(`CMD_TAKE_COMMAND`). The review found, and the author reproduced locally, that the file
step for EVERY cmd.exe command made saved shapes that ran fine on the helper worse off:

- the step runs in a child cmd.exe, so a plain tab's variables and folder are lost when
  Ctrl-C lands during the step, and the shell keeps `AICC_STEP_FOLDER`;
- a command that reads the keyboard shares the step's input, so it eats lines of the
  step's trailer (`pause` takes a character, `set /p` takes a line, a `chcp` drops them
  all) and the tab closes silently or ends with a wrong status, where the one-line form
  ran such a command in the tab's own shell;
- a letter outside ASCII in a value the command sets does not survive the round trip
  through `for /f` (the outer line reads the dump in the machine's own code page, and a
  `chcp 65001` on the same line does not change that).

So the file step is used only for what the old one-line form could not run, which is
exactly what the four lifted keys refused: a cmd.exe command that holds `%` (any tab),
and in a CLI tab one that would take the CLI's start with it (`rem`, `if`, `for`, a label,
a line end, an open quote or bracket). Every other cmd.exe command keeps the one-line
form of beta.30 unchanged (`CMD_TAKE_COMMAND`, the command carried in
`AICC_POST_CONNECT`), so no saved shape runs worse than at the base (route D14).
Git Bash CLI tabs always use the file step (green on the first run). PowerShell keeps its
in-process wrappers: the plan said `-File` for it; dropped, the orchestrator accepts it at
merge (a second mechanism for a shell that already worked).

### What a user sees

- A post-connect command on a Windows machine whose ssh shell is Git Bash, or whose ssh
  shell is cmd.exe and the command holds `%` or (in a CLI tab) `rem`, `if`, `for`, a label
  or more than one line, runs through the session helper, where it kept the usual path.
  Any other cmd.exe command runs as it did.
- The command runs as typed at its ssh shell's prompt. In cmd.exe that is the prompt's
  rules, not a batch file's (a lone `%` stays, `%NAME%` expands, a `rem` line takes only its
  own line). In Git Bash it is Git Bash's own bash.
- The assistant then starts in the session's folder with the folder and the variables the
  command left. A command that fails starts no assistant and says so; `exit N` ends the tab
  with N.
- A machine whose record names no ssh shell this build runs a command in is read first
  (the app's own Check, the helper update's flow), then the tab starts again; one read that
  still names none says Shell not supported, with Check. The toast word during that read is
  the approved "Updating helper" (a new word is the owner's to give); the log line says it is
  a read.
- Nothing new on screen: the state words are the existing ones.

### The file step (cmd.exe command that needs it, Git Bash CLI tab)

The command is a file in the session's own folder (`post-connect.txt`, written by the `files`
exec that writes the provider's files, before the launch), run as a step of its own in the
ssh shell. The file ends with the step's own lines: the status, a marker, the environment it
leaves (`post-env.txt`; for Git Bash through `cmd //c set`) and, for cmd.exe, the folder it
leaves (`post-cd.txt`). No line the app writes runs `chcp` (the first-run defect).

- cmd.exe, ASCII command: `type FILE | cmd /d /q /k "@echo off"`. A pipe, not `< FILE`: reading
  a file as input drops every line after a `chcp`, the command's own included; a pipe does not.
- cmd.exe, a command with a letter outside ASCII: `chcp 65001>nul` on the OUTER line before the
  step, then `cmd /d /q /k "@echo off" < FILE`. A pipe would hand a multibyte letter to the
  command one byte at a time (replacement characters). Such a command that runs `chcp`
  itself ends the step early (a known limit below).
- Git Bash: `bash.exe -i FILE` (the file is an argument; bash's standard input stays the tab's,
  so a `read` there takes its answer from the tab).
- The outer line imports the environment (`for /f ... do set`), empties both files with
  `(break) >` (no bytes, the status kept; `echo.>` left a line of one space that the import
  read as `set " "`, which printed the whole environment into the tab), then, only if the step
  reached its end (`AICC_DONE`), clears its own variables and starts the tail. The step's
  folder travels in `AICC_STEP_FOLDER`; the command is on no command line.
- Where it lives (`src/main/remote-helper/session.ts`): `cmdCommandNeedsFile`,
  `fileStepShellOf`, `postConnectFileOf`, `postConnectFilesOf`, `postConnectIsWide`,
  `stepLine`, `windowsCmdPlainLine`, `windowsCmdCliLine`, `STEP_FOLDER_ENV`; the driver writes
  the files in `prepareHere` and counts them in `windowsStartGap`; `index.ts` adds `ownFiles`
  to the plan and to the plain tab's launch (`plainTerminalLaunchOf`).
- Route: `Route.readShell` and `RouteInput.shellRead` in `route.ts`; `index.ts` passes
  `shellRead` and starts the read through the helper-update wait; `shellReadThisRun` and the
  `readShell` flag are in `helper-update.ts`, and a read is recorded only once its Check
  completed (the review: a failed or unreachable read counted as read, and the Retry said
  Shell not supported); `machines.ts` skips its "nothing to do" short circuit for a read.

### Dropped, and why

- The four keys are removed outright (`REMOTE_ROUTE_REASONS`, `REMOTE_ROUTE_STATES`,
  `ROUTE_WHY`, `HELPER_ONLY_STEP`, the handover's `ROUTE_REASON_STATE`), not left as class
  `helper` keys: nothing can produce them.
- `cmdCommandTakesTheLine` (`src/shared/post-connect-shape.ts`) is back in use, by
  `cmdCommandNeedsFile` in `session.ts`, so it does not go with PR 6's deletion.

### The NOT-YET list

Before (9): `containerPostCommand`, `password`, `postCommandOpens`, `postCommandShell`,
`windowsCmdLine`, `windowsCmdPercent`, `windowsContainer`, `windowsGitBashCli`,
`windowsPostCommandShell`. After (5): `containerPostCommand`, `password`, `postCommandOpens`,
`postCommandShell`, `windowsContainer`.

### Known limits (in the Feature Guide's known issues)

Only a command that runs from a file (above) has them; every other cmd.exe command is as
before.

- cmd.exe: a command that reads the keyboard (`pause`, `set /p`) reads the next lines of the
  step's own input: `pause` takes a character of the next line, `set /p` can take the rest and
  end the tab at once with the assistant not started (a silent close, as if the command had run
  `exit`). A `chcp` in a command that holds a non-ASCII letter ends the step early too (an ASCII
  one is safe). Git Bash has none of this (its standard input stays the tab's).
- A variable the command clears is still set for the assistant (the dump lacks it, so the old
  value stays). A value that holds a double quote may reach the assistant changed.
- cmd.exe: a non-ASCII letter in a VALUE the command sets comes back through the machine's own
  code page (the outer `for /f` reads the dump in that page), so it may change, and the tab keeps
  code page 65001. The command's own text is read right.
- A Terminal only tab with such a cmd.exe command: Ctrl-C while the step runs leaves the
  tab's shell with `AICC_STEP_FOLDER` set and none of what the command set (the line that takes
  them is the one Ctrl-C aborts). Its start also needs the Windows `files` script and the
  record's `local` folder (`windowsStartGap`): a record with no `local` (no Check of this build)
  is refused with "press Check", where such a tab started before. A cmd.exe command with no `%`
  is not affected.
- A command that opens a shell is still PR 4's (`postCommandOpens`).

### Proof

- Unit (green on the author's PC): exact line and file text of each shape and of the kept
  one-line forms (`windows-post-connect.test.ts`), the route rules, the forced shell read and
  the failed-read Retry (`helper-update.test.ts`). The cmd.exe leg of the live round and the
  CI-only real-shell test (`session-folder-real-shell.test.ts`: a `%` command with a `chcp` of
  its own, `exit 3`, a failing command, a wide command, each through the real cmd.exe) are
  proved on the fix round's run, not on this PC. Each regression test added in the fix round was
  shown red against the code without its fix (logs in the lane's scratch folder).
- The pipe and `chcp` facts were measured on Windows 11 : `chcp` in a file on
  input drops the later lines; in a pipe it does not; `pause` takes one byte in both; `set /p`
  drains a pipe; a `chcp` on the same line does not change `for /f`'s decoding.
- Live mutants (`tests/live/remote-windows-host.live.ts`, `batch-rules`, `drop-env`, `exit-4`)
  exist for E13 but were not dispatched on a Windows leg: each needs its own commit that sets
  `MUTANTS` and a run that goes red by design (the project's mutation-run convention), which
  the single final dispatch of this round does not allow. Open point.

### Commits

Written red-then-green locally; the fix round is a series of new commits on the build's:
the step (no `chcp` in the file, the pipe form, the kept one-line form, emptied files), the
helper-update fix, the live and real-shell rounds, the surfaces, then this fragment.

### ADR-009 note

Security-sensitive paths touched (no adversarial pass run, per the beta rule):

- PTY / remote launch construction: the post-connect file step and the environment hand-over
  (`session.ts` launch builders; the launch's `line`).
- The command text is written to a file in the session's own folder and is on no process's
  command line; the folder travels in an environment variable, never in the text. The command
  may hold secrets (a password in an `export` or `set`); `post-connect.txt` is emptied once the
  step ran (it was left for the whole session in the first build). If the tab is killed before
  the line empties it, it stays until the session's folder goes at the session's end.
- The step dumps the WHOLE environment, which may hold secrets, to `post-env.txt` in that
  folder. The outer line empties it once taken (and before the step, so a stale one is never
  read), but it stays on disk if Ctrl-C or a kill lands between the dump and the emptying, and
  until the folder goes. `post-cd.txt` holds only the folder the command ended in and is never
  emptied (no secret by itself; a folder name).
- The environment the step leaves is imported by the outer line; a value that holds a double
  quote may be changed (a known limit, above), not executed.

### What this leaves for later PRs

- PR 2: `postCommandShell` (the usual-path rule for a login shell outside the sh family) and
  the Windows container shapes' own lift stay with CON39 (`windowsContainer`,
  `containerPostCommand`).
- PR 4: `postCommandOpens` (a command that opens a shell of its own).
- PR 5: `password` (the sign-in the app cannot answer here; askpass).
- PR 6: deletion of the old path (`pty-manager` SSH branch, `ssh-tmux*`, the old wrappers).
- A wide-value round trip that keeps a non-ASCII letter in a cmd.exe value (a second file the
  outer line reads under `chcp 65001` on its own line); not built, a rare shape.
- Not run for this PR: `windows_installer`, `codex_rc_version` (no installer or Codex change),
  `helper` (no Rust change).
