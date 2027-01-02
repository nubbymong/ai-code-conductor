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

The second fix round (16 Dec 2026, after the independent recheck and the escalated review of the
first fix round's tip `6e80a8ea5`) took one MAJOR and four lesser findings, and its run is recorded
in the PR (its head is the series' last commit):

- MAJOR, inherited variables corrupted. The step dumped every variable and the line set every one
  again, so a value the command never touched went through the console's code page: on cmd.exe's
  wide path (a command with a letter outside ASCII, code page 65001) every letter outside ASCII of
  USERPROFILE, APPDATA, TEMP, PATH arrived as other letters (an e with an acute accent became three box-drawing characters); on the pipe
  path a letter outside the machine's code page was lost; an ASCII command that itself ran
  `chcp 65001` garbled the pipe path too. These shapes ran right on the old path, and the owner's rule
  is that Windows profile folders with accents work for every launch. Fixed: the line sets again only
  what differs from a baseline written by the same `set` (below). Measured on this PC (code page 850),
  by the real cmd.exe and Git Bash, before and after: see Proof.
- Same class, found by searching for it (not named by either review): the folder a Terminal only tab's
  shell goes to after the step (`post-cd.txt`, read back by `cd /d`) went through the code page too. A
  tab starts in the machine's home; a home whose name holds a letter the page lacks (the account's own
  name) was read back as another folder, `cd /d` failed, and the tab printed "The system cannot find the
  path specified." at every start (reproduced at the tip on this PC, home named with an e with an acute accent
  and a Polish L-with-stroke). Fixed the same way: the folder the line is in (`pre-cd.txt`) is
  written by a child cmd.exe (`for /f` over `cd`; the line's own `cd >` writes in the code page the
  outer cmd.exe started with, which a `chcp 65001` before the step does not change, so the two files
  differed on the wide path: found by probe) and the folder is entered only when it differs.
- MINOR, a `%NAME%` in the session's folder was read twice (the pipe's left side runs in a child
  cmd.exe that reads its text again): `type "%AICC_STEP_FOLDER%\\post-connect.txt"` failed for a folder
  named `x%OS%y`. Fixed: the left side reads the folder as `!AICC_STEP_FOLDER!` (below).
- MINOR, the Known limits were not true (a value the command sets on the wide path always
  changes; `timeout` and `choice` were not named; what a Git Bash tab's assistant receives was
  stated the other way round). Rewritten from what was measured.
- MINOR, the ADR-009 note lacked the new baseline file. Added.
- MINOR, the Proof paragraph cited red logs of another PR. Rewritten (below).
- NIT, the changelog said Git Bash was new for every tab; it is new for Claude Code and Codex tabs only.
- Not changed, by the escalated ruling (the orchestrator's decision): the notice that says Updating
  helper while the ssh shell is read (it crosses the helper-update IPC notice and its pinned D57
  words), and a live mutation run (needs a commit of its own and a red-by-design dispatch).

The third fix round (16 Dec 2026, after the independent recheck and the escalated review of the second
round's tip `e3c119d9d`; where they differed the escalated ruling was followed) took two MAJOR findings and
the lesser ones; its run is recorded in the PR (its head is the series' last commit):

- MAJOR, a Git Bash tab lost what the account's start-up files export. The step ran `bash.exe -i FILE`, and
  an interactive bash reads `/etc/bash.bashrc` and `~/.bashrc` BEFORE the file's first line, which wrote the
  baseline; so every variable those files export (a proxy, a CA bundle, an API endpoint, a cloud profile)
  was in the baseline and the dump alike, and the take never handed it over. On the old path this shape
  (`windowsGitBashCli`) typed the CLI at the Git Bash prompt and inherited all of it, so this was a silent
  loss on upgrade, and the round's record had named only HOME, MSYSTEM and the PATH prefix. Fixed as the
  escalated ruling directs, in two lines of `session.ts`: the step runs `bash.exe FILE` (no `-i`), and the
  file's first line is `case $- in *i*) ;; *) <cmd.exe> //c set > pre-env.txt; exec "$BASH" -i "$0";; esac`:
  the first run is not interactive (no start-up file read), writes the baseline and starts bash again, as an
  interactive one, on the same file, which skips that line and runs the command once. The recheck's other
  option (the outer line writes the baseline) was NOT taken: Git's `bash.exe` prepends its own folders to
  PATH on every start, so PATH would always differ from such a baseline and go through the code page in
  every Git Bash tab (an entry with an L-with-stroke reached the CLI as a plain L).
- MAJOR, found by the escalated review while it measured that fix (the recheck had not named it): the take reads the dump line by line, and
  a value of more than one line (an exported function, a PEM or JSON value) prints on several lines. A
  continuation line is no `NAME=value`: `set "line"` printed into the tab (or, for a line that is a prefix of a
  name, printed that variable), left errorlevel 1, and the tail read it as the command having failed: no CLI,
  "The post-connect command failed". It existed at the tip for what the command exports, and would have
  spread to every `export -f` in an account's `.bashrc` once the first fix landed. Fixed: the dump is written
  by a subshell that leaves out every function and every variable whose value holds a line end
  (`session.ts` `postConnectFileOf`), so the tab starts all the same. Class search: the same fault needs a
  multi-line value in a dump; cmd.exe's `set` of a value that holds a line end cannot be made by a cmd.exe
  command at the prompt (the step has no delayed expansion on its side), so the cmd.exe dump has no such
  line; the Git Bash dump is the one instance.
- MINOR, the Terminal only tab's real-shell case was green before the fix: its home (`Zoë O'Brien 日本語`)
  reads back as `?` under code page 850 and cmd.exe's `cd` takes `?` as a wildcard that matches the real
  folder. Added a case with a home named `José Łukasz` (the L-with-stroke becomes a plain L, which names no
  folder); the old name stays as a second case. Shown red on the first fix round's `session.ts` by a probe with
  the committed inputs (Proof).
- MINOR, the wide-path folder limit was wrong: a Terminal only tab whose command holds a letter outside ASCII
  (the step writes the folder as UTF-8, the line reads it in the page) does not enter a folder whose name
  holds ANY letter outside ASCII (an e with an acute accent, which code page 850 has, included): "The system
  cannot find the path specified." and the shell stays where it started. The Feature Guide and the doc
  comment say so now.
- NIT, a stray bracket after the Terminal only tab's pre-folder group closed the step's `else (` block early
  (harmless as measured: cmd.exe bound the rest of the line to the else branch). Removed; a unit test counts
  brackets the way cmd.exe reads them over every cmd.exe launch line (red at the tip) so no line has one too many.
- NIT, cmd.exe's `for /f ... in ('set')` child (the baseline's) is started without `/d`, so the machine's
  AutoRun runs there as it did in the line's own cmd.exe, while the step's cmd.exe runs `/d`. An AutoRun
  that changes a variable every time it runs (a PATH it adds to) makes that one variable differ from the
  step's dump, so it is set again through the code page, as it was in the first round. Recorded as a limit
  (below), not changed: starting the child with `/d` needs the program's path inside `for /f`'s own quotes
  and would add a second quoting layer to a line this lane has already had three rounds on.

The independent recheck after the third round (no blocker, no major; one MINOR and two NITs) was folded
in at the merge into beta.39, each measured with the real Git for Windows bash, a temporary home folder
and the step's own lines, with the output captured and nothing printed:

- MINOR, the step's interactive bash wrote the whole step file to the account's `~/.bash_history` when it
  exited: the post-connect command (which may hold a secret) and the step's own lines, at every start of a
  Git Bash tab (it did so since the first round's `bash -i FILE`; no earlier review named it). Before the
  fix the history held the command and five step lines. The file's first line now unsets `HISTFILE` in the
  interactive branch (`case $- in *i*) unset HISTFILE;; *) ...`), after the start-up files have run;
  `HISTFILE` is normally not exported and the take never removes a variable, so the CLI's environment is
  unchanged; a `HISTFILE` a start-up file does export no longer reaches the CLI (harmless), and nothing else
  changes. After the fix no `~/.bash_history` is written. The unit test pins the first line and the real-shell round
  (run by CI: host-quarantined, never run on the author's PC) checks the home folder holds no
  `.bash_history`. The old path typed the command at the prompt, so the command landing in the history
  matched it; the step's own lines in it were new, and the secrecy the doc comment states was not true.
- NIT, the Feature Guide's known issue and the doc comment said Git Bash's own additions (HOME, MSYSTEM,
  its PATH prefix) are not handed over unless the command changes them. A start-up file that changes PATH
  hands them over too: `export PATH="$HOME/bin:$PATH"`, the commonest `.bashrc` line, sends the whole PATH
  through the code page (an inherited entry with a letter outside the page, `José Łukasz`, arrives as
  `José Lukasz`) with Git Bash's own prefix. Both now say so, and the sentence that read as
  self-contradictory (a start-up file's export arrives "like any variable the command did not set", yet
  "through the code page") says it comes back through the code page as a value the command sets does.
- NIT, a command that left allexport on (`set -a`) exported the dump loop's own variable, `aicc_n`, to the
  CLI (the third round's dump held it; the second round's tip, which had no loop, did not). The dump subshell now unsets it before
  cmd.exe's `set`. `aicc_s` does not leak: the outer line's `set "AICC_S="` clears it (Windows variable
  names ignore case).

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

- cmd.exe, ASCII command: `"cmd" /d /v:on /c type "!AICC_STEP_FOLDER!\post-connect.txt" | "cmd" /d /q /k "@echo off"`.
  A pipe, not `< FILE`: reading a file as input drops every line after a `chcp`, the command's own
  included; a pipe does not. The pipe's left side runs in a child cmd.exe that reads its text a second
  time, so the folder rides as `!NAME!` there (delayed expansion of the child, `/v:on`): a `%NAME%` in
  the folder's path is expanded once, by the line's own cmd.exe, nowhere twice. Class search for the same
  fault (every place a child cmd.exe is given text that holds the folder): the pipe's left side is the
  only one; the baseline's `for /f ... in ('set')` and the pipe's right side are given no folder, the
  wide path's `< FILE`, the `for /f` file names and `(break) >` are read by the line's own cmd.exe once,
  and Git Bash reads `"$AICC_STEP_FOLDER/..."` as its own variable.
- cmd.exe, a command with a letter outside ASCII: `chcp 65001>nul` on the OUTER line before the
  step, then `cmd /d /q /k "@echo off" < FILE`. A pipe would hand a multibyte letter to the
  command one byte at a time (replacement characters). Such a command that runs `chcp`
  itself ends the step early (a known limit below).
- The environment comes back by DIFFERENCE. A baseline of the environment as it stood without the
  command (`pre-env.txt`) is written by the same `set` that writes the step's dump (`post-env.txt`),
  and the line sets again only the lines of the dump that are not lines of the baseline
  (`for /f` over the dump, a nested `for /f` over the baseline, `if "%a"=="%b"`). A value the command
  never touched is therefore never read through the code page. cmd.exe: the line writes the baseline
  itself, AFTER the step (`(for /f ... in ('set') do @echo(%b) > pre-env.txt`), in the code page the
  step's own `set` wrote in, so a `chcp` of the command's own does not make the two differ (the
  escalated review: a baseline written inside the step, before the command, breaks again on a
  `chcp 65001`). Git Bash: the file's first line, written by the first run of bash (below), before bash has read a start-up file or run the command.
  Cost: the compare is quadratic; measured about 130 ms with this PC's own environment and 420 ms with 300 more variables.
  Hostile values were fuzzed (a lone `"`, `" & echo X & "`, `==`, `" == "`, `%PATH%`, `!x!`, `^`,
  `|`, `<>`, a 3000-letter value, `)(`): each inherited value arrives unchanged, each changed one
  arrives as set, and nothing is run (no `PWNED` line in any output).
- Git Bash: `bash.exe FILE` (the file is an argument; bash's standard input stays the tab's, so a
  `read` there takes its answer from the tab). The first run of bash is not interactive, so it has read no
  `/etc/bash.bashrc` and `~/.bashrc`: the file's first line writes the baseline then and starts bash again
  with `exec "$BASH" -i "$0"`, an interactive one on the same file (which skips the line, `case $-`), so the
  command runs once, in the shell the usual path types the line at, after the account's start-up files.
  What those files export is therefore not in the baseline and reaches the CLI. The dump is written in a
  subshell that unsets every function and every variable whose value holds a line end first.
- The outer line takes the changed lines of the environment back (above), empties the files with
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
`windowsPostCommandShell`. After (5 on the lane's base): `containerPostCommand`, `password`,
`postCommandOpens`, `postCommandShell`, `windowsContainer`. At the beta.39 aggregate (merged after
CON39 PR 4, which lifted `windowsContainer` and removed its words) the list is 4:
`containerPostCommand`, `password`, `postCommandOpens`, `postCommandShell`. The merge kept both removals
in `route.ts` (`ROUTE_WHY`, `HELPER_ONLY_STEP`), `update-handover.ts` and the tests that count the list.

### Known limits (in the Feature Guide's known issues)

Only a command that runs from a file (above) has them; every other cmd.exe command is as
before. All measured on Windows 11 (code page 850) with the real cmd.exe and Git Bash.

- A variable that was set when the session started and that the command does not change reaches the
  assistant byte for byte, whatever letters it holds (the fix of this round), on cmd.exe's pipe and
  wide paths and in Git Bash. One exception, Git Bash: a command that itself runs `chcp` (for
  example `cmd //c chcp 65001`) makes the baseline (written before the command) and the dump
  (written after it) differ in encoding, so an inherited value with a letter outside ASCII arrives
  changed. A cmd.exe command's `chcp` does not have this (the baseline is written after the step).
  The CLI in a Git Bash tab also gets `PS1` and `SHLVL=0`, which bash's start sets and exports (harmless).
- A value the command sets or changes, or that the account's start-up files set in Git Bash (they run after
  the baseline), comes back through the machine's code page: a letter outside
  it is lost or replaced (a Polish L-with-stroke becomes a plain L, a CJK letter becomes `?`); and on the
  wide path (the command holds a letter outside ASCII) EVERY letter outside ASCII in a value it sets
  changes (an e with a diaeresis becomes three box-drawing characters). The command's own text is read right. The tab keeps code page 65001 there.
- cmd.exe: a command that reads the keyboard (`pause`, `set /p`, `choice`) reads the next lines of
  the step's own input: `pause` takes a character of the next line, `set /p` can take the rest and
  end the tab at once with the assistant not started (a silent close), and `choice` took the next
  line as its answer. `timeout` fails ("Input redirection is not supported") and the assistant is not
  started (the failed-command line). A `chcp` in a command that holds a non-ASCII letter ends the step
  early too (an ASCII one is safe). Git Bash has none of this (its standard input stays the tab's).
- A variable the command clears is still set for the assistant (the dump lacks it, so the old
  value stays).
- Git Bash: the assistant receives what the account's start-up files and the command set or changed,
  not Git Bash's own additions (HOME, MSYSTEM, its PATH prefix, which bash's program adds on its own
  start, before any start-up file) unless one of them changes them. This matches a Git Bash tab with no
  command, whose assistant starts from cmd.exe's line (session.ts, the `windowsProgramStart` path). Before
  the second round the dump handed those additions over. A change of behaviour for the orchestrator to
  accept at the merge (the escalated review named it, now correctly scoped: the earlier statement
  left out the start-up files, which the third round brings back): a command's own `cd` and `export` are
  changes and still arrive. Measured at the recheck: a start-up file that changes PATH
  (`export PATH="$HOME/bin:$PATH"`) hands the whole PATH over, through the code page (an inherited entry
  with a letter outside the page changes), and Git Bash's own PATH prefix with it.
- Git Bash: an exported function and a value of more than one line do not reach the assistant (they are
  left out of the dump, and the tab starts all the same). Workaround: keep such a value in a file and give
  the assistant its path in a variable. A start-up file or a command that exports a function no longer ends
  the tab (it did at the second round's tip).
- The pipe's left side reads `!AICC_STEP_FOLDER!` with delayed expansion on in its own cmd.exe. A
  Terminal only tab's outer line does not turn delayed expansion off (the CLI tab's does,
  `/v:off`): on a machine whose registry turns delayed expansion on for every cmd.exe, a `!`
  in that tab's session folder name would be read by the outer line first. A folder under the
  account's profile with a `!` and that registry setting together; not seen, not built for.
- A Terminal only tab's shell goes to the folder the command moved to only when that folder's name
  holds nothing outside the machine's code page and, when the command itself holds a letter outside ASCII
  (the step writes the folder as UTF-8 and the line reads it in the page), nothing outside ASCII at all (a
  folder the command moves to with such a letter is not found: the `cd /d` prints "The system cannot find
  the path specified." and the shell stays where it was). The folder the tab started in is never read back.
- cmd.exe's AutoRun (a machine setting that runs a command at each cmd.exe start): the baseline's child
  cmd.exe runs it, the step's `/d` cmd.exe does not, so an AutoRun that changes a variable every time it
  runs (a PATH it adds to) makes that one variable differ from the step's and it is set again through the
  code page, as in the first round. An AutoRun that only prints adds harmless lines to the baseline.
- A Terminal only tab with such a cmd.exe command: Ctrl-C while the step runs leaves the
  tab's shell with `AICC_STEP_FOLDER` set and none of what the command set (the line that takes
  them is the one Ctrl-C aborts). Its start also needs the Windows `files` script and the
  record's `local` folder (`windowsStartGap`): a record with no `local` (no Check of this build)
  is refused with "press Check", where such a tab started before. A cmd.exe command with no `%`
  is not affected.
- A command that opens a shell is still PR 4's (`postCommandOpens`).
- Removed from the list this round: "a value that holds a double quote may reach the assistant
  changed". Fuzzed with values holding one or more `"`, with `&`, `==`, `^`, `%` and `!`, set by the
  command and inherited: each arrived exactly (cmd.exe and Git Bash).

### Proof

- Unit (green on the author's PC): exact line and file text of each shape and of the kept
  one-line forms (`windows-post-connect.test.ts`), the route rules, the forced shell read and
  the failed-read Retry (`helper-update.test.ts`). The cmd.exe leg of the live round and the
  CI-only real-shell test (`session-folder-real-shell.test.ts`: a `%` command with a `chcp` of
  its own, `exit 3`, a failing command, a wide command, each through the real cmd.exe) are
  proved on the fix round's run, not on this PC.
- The first fix round's tests are red by construction, not by a log of their own: the
  cited logs of that round (`fix1-red1`, `red-review`, `red-index`, `red-route`) are PR 1's tmux
  tests, and `red-run`/`mutant-*` are the build's. By inspection each new pin of that round fails on the
  pre-fix code (`cmdCommandNeedsFile` and `postConnectIsWide` did not exist; the step text and the file's
  first line differ; `shellRead` was added before the read). The failed run 49660967020 is the red of
  the real-shell cases and the PowerShell E5 miss.
- The second fix round, red first, with logs in the lane's scratch folder (`r2/`):
  - Unit pins: the updated `windows-post-connect.test.ts` run against the pre-fix `session.ts` (the
    tip's, put back from git for the run, then the fix restored): 6 failed, 39 passed (`red-unit-old2.log`);
    against the fix: 45 passed (`green-unit-new.log`).
  - The real shells: `session-folder-real-shell.test.ts` is host-quarantined and was NOT run here. Its
    new cases were reproduced by a scratch probe that builds the same launch line with the tip's and the
    fixed `session.ts` (esbuild bundles) and runs it on this PC's real cmd.exe and Git Bash with the same
    inputs and the same assertions (an inherited `AICC_E2E_HOME` with letters outside the code page, a
    folder named `x%AICC_E2E_NAME%y`, one named with `%PATH% a&b ^^ !c! (d)`). At the tip (`r2/old-probe.log`,
    `r2/old-named.log`): the inherited value arrived as box-drawing characters (wide path, and the pipe path after a
    `chcp 65001`) or with `L` and `??` (pipe path, Git Bash); both folder names started no CLI. With the fix
    (`r2/new-probe.log`, `r2/new-named.log`): every inherited value unchanged, on the pipe path, the pipe
    path after `chcp 437` and `chcp 65001`, the wide path, Git Bash, a Terminal only tab, and in both folder
    names; changed values arrived as set; `exit 3` ended with 3 and a failing command started no CLI and
    said so. Their red in CI is the next run's if the fix were absent; the proof that the new cases pass is
    this round's run.
  - The Terminal only tab's folder (the class search's find): scratch probes on this PC, a home named
    with letters outside code page 850, at the tip: "The system cannot find the path specified." printed
    in the tab on the pipe and the wide path; with the fix `r2/plaincwd.cjs` and `r2/plaincwd2.cjs`: no
    error, the shell ends in the home, in an ASCII folder the command moved to (also after a
    `chcp 65001`). The CI-only real-shell case for it is new in this round. (That case's home,
    `Zoë O'Brien 日本語`, did not fail on the code before the round: its letters read back as `?`, a wildcard
    to cmd.exe's `cd` that matches the real folder. The probe above used another name. The third round
    replaced it with a case that is red, below.)
  - The live E13 round (CI only): an inherited `AICC_E2E_HOME` with letters outside code page 437 is
    now checked on the pipe path after a `chcp 65001` of the command's own, on the wide path and on
    Git Bash. The batch-rules and drop-env mutants were re-pointed at the new line text (the drop-env
    regex was matched against the new line by a scratch script, `r2/mut.cjs`); they stay undispatched.
- The third round, red first, logs in the lane's scratch folder (`r3/`):
  - Unit pins: the updated `windows-post-connect.test.ts` (the run's text without `-i`, the file's exact first
    and dump lines, the bracket count over every cmd.exe line, the pre-folder group without its stray
    bracket) run against the tip's `session.ts` through runsafe: 5 failed, 42 passed (`r3/red-unit-tip.log`);
    against the fix: 47 passed (`r3/green-unit.log`).
  - The real shells: `session-folder-real-shell.test.ts` is host-quarantined and was NOT run. Its new
    Git Bash cases (a `.bashrc` that exports a value and one the shells act on, with a PATH entry holding a
    letter the code page turns into another; a command that exports a function; a `.bashrc` that exports a
    function and two values of two lines sorted first and last; three session folders named with what a
    shell acts on) were reproduced by a scratch probe with the committed inputs and assertions
    (`r3/probe-gb.cjs`) on this PC's real cmd.exe and Git Bash. At the tip (`r3/tip-gb.log`): the plain case
    passes; both `.bashrc` cases are red (what the file exports is undefined in the CLI); the command that
    exports a function starts no CLI and says "The post-connect command failed" (red). With the fix (`r3/new-gb.log`): every case passes, the `.bashrc` exports, the hostile one
    included, arrive exactly, PATH arrives byte for byte, no continuation line is printed, all three files end
    at 0 bytes. The first fix alone (the baseline moved, no dump guard; `r3/noguard-gb.log`) passes the
    `.bashrc` values and is red on both function cases (no CLI), the order the escalated review gave.
  - The Terminal only home `José Łukasz` (the probe `r3/probe-gb.cjs ... terminal`), with the committed
    inputs: on the first fix round's `session.ts` (`6e80a8ea5`, a bundle put back for the run) it is red
    ("The system cannot find the path specified.", the shell ends in the machine's folder); green on the
    second round's tip and on the fix; the old home `Zoë O'Brien 日本語` is green on all three, as the recheck
    measured.
  - Nothing else changed in what the cmd.exe and Git Bash shapes hand over: the second round's own probe
    (`r2/probe.cjs`, 32 cases: every inherited value on the pipe, wide and Terminal only paths, hostile folder
    names, 300 extra variables, changed values, `exit 3`, a failing command) gives the same output at the
    tip and with the fix, apart from timing; the Terminal only tab's cd probe (`r2/plaincwd2.cjs`) the same.
  - The live E13 round (CI only): the Git Bash round writes the throwaway account's `.bashrc` (a value, an
    exported function, a value of two lines), expects the value in the CLI and the two-line value unset, and
    that no `Environment variable ... not defined` line is printed; the file is deleted at the round's end.
    The round's first run (CI run 49700916563, tip `75bccd0f1`) was red on ONE assertion of the live round
    itself, on windows-x64 Git Bash only: the two-line value was set in the CLI where the round expected
    it unset, with the value from `.bashrc`, the other variables and the function case all passing. What
    the run shows: the CLI started, nothing was printed into the tab, and a variable the step leaves out
    was in the CLI, so it did not come by the step. The likeliest way, not shown: the helper is started
    through the machine's ssh shell (Git Bash), whose bash may read `~/.bashrc` when its standard input is the
    server's socket (the server's own way of starting a command), and the helper's environment is every
    tab's base; an unguarded file then exports into the CLI whatever the step does. A local test with a pipe
    for its standard input reads no file (so the real-shell probe cannot show it), and Node on Windows
    cannot pass a socket as a child's input to test the other. The fix to the round, not to the product: the
    live file is guarded for an interactive shell (`case $- in *i*)`, as an account's own file usually is), so
    only the step's interactive bash exports from it; a probe with that file, the committed shape, at the
    tip gives no `.bashrc` value in the CLI (red) and with the fix gives it, the two-line value unset
    (`r3/probe-gb3.cjs`).
- Live mutants (`tests/live/remote-windows-host.live.ts`, `batch-rules`, `drop-env`, `exit-4`)
  exist for E13 but were not dispatched on a Windows leg: a mutant needs a commit that sets
  `MUTANTS`, a run that goes red by design, and a revert commit, which this round's single final
  dispatch does not allow. Left to the orchestrator (the escalated review agreed).

### Commits

Written red-then-green locally; the fix rounds are series of new commits on the build's:
round 1: the step (no `chcp` in the file, the pipe form, the kept one-line form, emptied files), the
helper-update fix, the live and real-shell rounds, the surfaces, then this fragment; round 2: the
step takes the environment back by difference and reads the folder once, the tests that pin and run
it, the known issue and What's New wording, then this fragment; round 3: the Git Bash step's baseline
before the start-up files and the dump without functions and multi-line values, the unit and real-shell
pins, the live round's `.bashrc`, the known issue's wording, then this fragment.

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
  folder, and (this round) the line, or for Git Bash the file's first line, writes the environment
  as it stood without the command to `pre-env.txt` there. The outer line empties both files once
  the environment is taken (and before the step, so a stale one is never read), but they stay on
  disk if Ctrl-C or a kill lands between the write and the emptying, and until the folder goes.
  `pre-env.txt` exists for cmd.exe only after the step ran (the line writes it then); for Git Bash it
  is on disk from the command's start, so a Ctrl-C during the command leaves it (and the command
  file, as before) until the session's folder goes at the session's end. An alternative that holds the
  Git Bash baseline in a shell variable and writes only the changed lines was not built (untested).
  `post-cd.txt` holds only the folder the command ended in and `pre-cd.txt` (a Terminal only tab
  only) the folder the line is in; neither is emptied (no secret by itself; a folder name).
- The environment the step leaves is imported by the outer line, only the lines that differ from the
  baseline, each as `set "NAME=value"` with the value as a `for` variable, and compared with
  `if "%a"=="%b"`. The values come from the machine's own account, but the compare was fuzzed
  with hostile values (quotes, `&`, `==`, `" & echo X & "`, `^`, `%`, `!`): none was executed and
  none changed. The pipe's left side is a child cmd.exe with delayed expansion on, given the folder
  as `!AICC_STEP_FOLDER!`; the folder is the session's own (under the account's profile).
- The compare is quadratic in the number of variables (about 420 ms with 300 more than this PC's own).
- Round 3, Git Bash: the file is run by its own path twice (`exec "$BASH" -i "$0"`; the path is the
  session's folder, quoted, and measured with folder names that hold `%`, `&`, `^`, `!`, `$`, a backtick, an
  apostrophe and letters outside ASCII); the first run writes `pre-env.txt` before the account's start-up
  files have run, so the file is on disk from the command's start, as before; the dump runs in a subshell
  that unsets functions and multi-line variables (it changes nothing in the command's own shell, and the
  values it drops never reach a file). `$BASH` is bash's own path. No new file, no new variable.
- Recheck, Git Bash history: the step's interactive bash wrote every line of the step file, the command
  included, to the account's `~/.bash_history` at its exit (measured at the round 3 tip). The interactive
  pass now unsets `HISTFILE` before the command, so the command, which may hold a secret, and the step's own
  lines are kept in no history file; the old path typed the command at the prompt, which kept it in the
  history, so this path now keeps less than it did. The dump subshell unsets its loop variable before the
  dump, so a command that left allexport on hands the CLI no variable of the step's own.

### What this leaves for later PRs

- PR 2: `postCommandShell` (the usual-path rule for a login shell outside the sh family) stays
  with the shell lane, and `containerPostCommand` with CON39 (`windowsContainer` was lifted by CON39
  PR 4 before this lane merged).
- PR 4: `postCommandOpens` (a command that opens a shell of its own).
- PR 5: `password` (the sign-in the app cannot answer here; askpass).
- PR 6: deletion of the old path (`pty-manager` SSH branch, `ssh-tmux*`, the old wrappers).
- A wide-value round trip that keeps a non-ASCII letter in a cmd.exe value (a second file the
  outer line reads under `chcp 65001` on its own line); not built, a rare shape.
- Not run for this PR: `windows_installer`, `codex_rc_version` (no installer or Codex change),
  `helper` (no Rust change).
