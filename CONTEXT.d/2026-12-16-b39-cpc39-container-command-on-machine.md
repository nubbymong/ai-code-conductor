## 2026-12-16 -- CPC39: a container config's own command runs on the machine first (beta.39)

Lane CPC39, one PR, on top of the beta.39 aggregate at `086b6d61e` (LEG39 PR 3
merged). Branch `feat/b39-container-post-command`.

### What it does

A container config's own After connecting command used to keep the usual SSH
path (the NOT-YET reason `containerPostCommand`), because a session helper placed
in a container has no machine session to run it in. It now runs on the MACHINE
first, as a one-shot step session of its own through the session helper, and the
tab enters the container only when the step ends with exit status 0.

- **The step** (`src/main/remote-helper/session.ts`): `machineStepLaunchSpec`
  builds the launch of a step on the machine's own login shell (`MACHINE_STEP_WRAPPER`
  for the sh family, `GIT_BASH_STEP_WRAPPER`, cmd.exe's one line `CMD_STEP_COMMAND`
  or its file with a status-only ending, `POWERSHELL_STEP_SCRIPT` for Windows
  PowerShell and PowerShell 7): the command's text in the launch environment
  (never an argument), `(call )` first on cmd.exe so a command that sets no status
  ends 0, the machine's home folder, no variable that reaches the command except
  the terminal's own, and no sudo name of any kind. `RemoteHelperPty` runs it
  as a nested session (`startStep`, `afterStep`): its appPtyId is `stepPtyId(id)`,
  its holder the away kind (anchored only where the clean-up setting is on, as any
  tab's), its output is the tab's, and its typing, size and close are the step's
  until it ends.
- **The gate.** Only exit status 0 lets the container's start go on. A status, 130
  (Ctrl-C), an exit frame with no status (`NO_EXIT_CODE` = -2, from the new
  `exitWithoutCode` option of `HelperPty`, never read as 0), a lost link (-1) and a
  step that was closed all start nothing in the container. The tab says Command
  failed (Retry), the log line says how it ended, and the step's output stays
  above. A step that never started ends the tab with the notice of its own start.
- **The route** (`src/main/remote-helper/route.ts`): `containerPostCommand` is
  gone; a container route carries `step: { shell, anchored? }` when the config has
  a command, and `routeSshTab` skips the handover of a container route only when
  it has no step. The NOT-YET list is three (`password`, `postCommandOpens`,
  `postCommandShell`), not four. `containerCommandFailed` is a new route reason,
  state Command failed, action Retry (machine class). The old-path deletion is no
  longer held by the containers side.
- **The Mac fact.** The `container` script prints one more fixed fact, `mac`, from
  its own `uname -s` test (`scripts.ts`; the Windows table prints `mac 0`), the
  reader takes it strictly (`readContainerFacts`, `ContainerFacts.mac`), and
  `containerWays(host, mac)` gives a Mac's execs the engine's folders from it, never
  from the saved system. This closes the PR 4 known gap (a stale record that said
  another system). A fact that is not 0 or 1 is an unread fact: the machine "did
  not answer about its container".
- **CI.** The Linux legs install zsh, fish and ksh and run
  `machine-step-real-shell.test.ts` (sh, dash, bash, ksh and zsh rows) with a no-skip
  gate, on both the Linux and the macOS job. The Windows unit parts run the same
  file's Windows rows (cmd.exe one line, file and code page 65001, Windows PowerShell,
  PowerShell 7, Git Bash). The remote-helper e2e Windows leg runs the new E14 round of
  `tests/live/remote-windows-host.live.ts` through the real helper on each
  Windows shell (ok to 0, fail to 3, a waiting marker on no process's command line,
  the cmd.exe file form emptied). The upgrade spec's BOXED_CMD now expects the helper
  route, the step line and the exit status before the container; BOXED_FAIL (a
  config with `exit 3`) expects the step's status line, the refusal, the Command failed
  state, and no container tab.

### The five owner questions, and the default built for each

1. A failed command says Command failed, with Retry; its output stays above; no
   machine shell.
2. A sudo in the step asks in the terminal; there is no tab state for it. The
   Feature Guide has a known issue of its own with its workaround (turn on Needs sudo in
   Runs on where the command only needs sudo to reach the engine; otherwise NOPASSWD for that command, or type the password).
3. A `containerRef` config's command runs on the machine too.
4. What the step exports is not carried into the engine (a `DOCKER_HOST`, say). Known
   issue of its own; workaround: where a command the app runs over ssh reads it
   (.zshenv for zsh; for bash, .bashrc above the line that returns early when the shell
   is not interactive, which the Debian and Ubuntu default has; .profile is not read
   there). Recheck note, folded in: a machine whose login shell is sh, dash, ksh or mksh
   reads no start-up file for a command run over ssh, so there the machine's own
   environment (/etc/environment, or ~/.ssh/environment where sshd permits it) is the
   place (not the After connecting command, whose exports stop at the step); on a Windows
   machine the engine's command is a PowerShell started with `-NoProfile` in the
   environment the ssh sign-in gives it (`WINDOWS_COMMAND_PREFIX`, scripts-windows.ts),
   so a user environment variable (setx, or System Properties) is the place. With Needs
   sudo on, sudo drops these variables unless sudoers keeps them. The engine alone can
   also be chosen by a Docker context made the default on the machine (with sudo where
   Needs sudo is on), while neither `DOCKER_HOST` nor `DOCKER_CONTEXT` is set; Docker
   Desktop can put its own context back when it starts, so there the variable is the
   place. Podman's own is `podman system connection default`, and on a Linux machine it
   also needs `remote = true` under `[engine]` in `containers.conf`.
5. A command that opens a shell, or ends with `exit 0`: the step is the tab until
   it ends, and the container opens on 0. `postCommandOpens` does not apply to a
   container step.

### ADR-009 note (beta: the adversarial pass is skipped)

Betas skip the pass. The surfaces a reviewer should know: config text reaches the
machine only through `AICC_POST_CONNECT` (or the session's own file for a cmd.exe
command that holds a percent sign, emptied once it ran) and a fixed wrapper evaluates
it, as the usual post-connect command always was; the saved sudo password goes only to
the engine as the first line of the `container` exec's input, and the step has no
token, no askpass and no sudo variable (a test reads the launch for every sudo
name); the step is a new per-tab holder of the away kind, anchored only where
logind ends a login's processes, and only on a machine whose helper file is this
build's; the exit status gates the container, and a missing status, a lost link and
Ctrl-C fail closed; the `container` script prints one more fixed fact chosen from two
fixed words. No file of the SSH blast radius is touched.

### Found by the first CI runs (fixed in this PR, each with its red test)

- The cmd.exe step's file form (a command with a percent sign or a letter outside
  ASCII) lost the step's status: its line ended with a lone `(break) >` on the
  command file, which leaves cmd.exe's exit code at 0 (measured on Windows 11, then
  on the Windows unit parts), so a failed command would have let the tab into its
  container. The line now reads the status first (`call set`, the caret form of
  errorlevel read on its second pass), empties the file, and ends with a child
  cmd.exe that exits with it (session.ts `windowsCmdStepLine`).
- A container tab is made from the provisional record of its machine (the Windows
  fields gone), and the nested step took that record too, so on a Windows machine
  the step's launch was refused as not named by an absolute path. The step option now
  carries the machine's own record (`RemoteSessionOptions.step.machine`). Only the
  Windows leg of the upgrade spec could show it.
- The live round asked for the cmd.exe command file to be empty while the step still
  ran (it holds the command until the step ends; its folder goes with the holder).
- The container script's Mac fact row looked for the fact where the script refuses
  (no engine on a kernel that is not Darwin), and the step's real-shell rows sent a
  signal by a bare pid, which the repo's isolation guard refuses.

### Moved or reworded on the way

- `persistent-spawn-route.test.ts`: the test of a tab started on the usual path in a
  container used a container config with a command as its shape of the usual path;
  it now uses `postCommand: 'Enter-PSSession dev'`, a command that opens a shell,
  which still takes it.
- `pty-manager-route.test.ts`: the lost-link row of a step moved to
  `machine-step-phase.test.ts`, where it runs with a short back-off.
- `remote-helper-e2e-job.test.ts`: one comment no longer says "host quarantine"
  (the local test runner refuses a file whose text says it).
- `beta30-release-copy.test.ts`: follows the Windows known issue's new opening.

### Open points

- cmd.exe's step line uses `/d`, which skips AutoRun; a machine whose AutoRun sets
  something the command needs does not get it in the step. This differs from a machine
  tab's own plain and CLI cmd.exe lines (no `/d`: AutoRun runs first, as for `ssh host`)
  and from 2.1.2's typed line; the plan's form was kept and the known issue names the
  difference with its workaround (review round 1, finding 3).
- `hostLang` and the log-out clean-up still read the saved system, not a live fact.
- fish and csh as login shells of a machine keep `postCommandShell` (owed to LEG39
  PR 2); the step does not run there.
- The first two CI runs of this lane failed on the defects above, one defect per
  cause; the third (workflow_dispatch, windows_tests and remote_helper_e2e on) was green
  on every job: the Windows unit part 2 runs the real-shell file (6 tests on
  windows-2025, 5 on windows-11-arm, where Git Bash is not present), the Linux and
  macOS legs run 26 rows each (sh, dash, bash, ksh and zsh), and the upgrade spec shows
  the route, the step's status and the refusal on the linux-x64, macos-arm64 and
  windows-x64 entries.
- On macOS the sh and bash rows of the Ctrl-C test take the full 30 seconds of their
  `sleep` before they report 130 (the signal is sent to the group by bash's kill,
  with no terminal): the row passes; a real terminal sends Ctrl-C through its own
  line discipline, which no row here exercises on macOS.
- A Mac with Docker Desktop and a Windows machine with Docker Desktop have not been
  tried on a real engine.
- The macOS arm64 job has a known flake in `remote-app-machine.spec.ts` ("a saved
  password ..."); it did not show in the green run, and no file of that area is touched.

### Review round 1 (an independent review of this lane; each change has a red test first)

- The CLI start's route log said "its post-connect command first, on the machine, as a
  step of its own" for any container tab whose `ssh.postCommand` was set, which a 2.1.2
  docker exec line (the way in, consumed, never run) also leaves there. It now follows
  `route.step` and the command the step carries, as the Terminal only start did. A
  `pty-manager-route` row starts a docker-line config and reads the log.
- A step's attach that finds the program already over, with no code in the reply, now
  ends with the no-status exit (`noCodeExit`, as the exit frame does) and not 0. The
  current helper always sends a code with `running:false`, so this fails closed by the
  tab's own rule and not by how the helper answers. A `machine-step-phase` row drops the
  link, leaves the program over with no status, and reads that the container is never
  opened.
- The `container` script's `mac` fact is set inside the folders step's own Darwin branch
  (`mac=0` before it), so the fact and the folders come from one `uname -s` test. Pinned:
  one `uname` and one `mac=1` in the script's text. The real-shell rows (CI only) are
  unchanged in meaning.
- A step that ends with `-1` is either a lost link or a status the holder could not read
  (the holder reports `-1` for both): the tab's words and the log line name both causes.
- A `RemoteHelperPty` made with a step and no container throws: the gate cannot be
  skipped by an option set alone.
- The Claude Code start gets its own sudo-boundary row (the step has no password, token
  or `AICC_SUDO_` name; the engine's exec reads the password first), beside the Terminal
  only one.
- What's New: the Start stopped warning no longer promises "where it attaches as before"
  (an attach in the command is a step that holds the tab until the container's main
  process ends; a Ctrl-C there reads as Command failed); the After connecting warning
  says a `containerRef` config's command runs on the machine too; the feature line (which
  repeated the warning and carried test claims) and the Mac fix line (a path of this
  beta fixed before it ships) are gone, `npm run changelog` run.
- The Feature Guide's one known issue is three, each with its workaround: the order and
  failure (with what the step ends that 2.1.2's machine shell kept, a process left in
  the background, and cmd.exe's AutoRun), a sudo in the command (the Needs sudo switch in Runs on, or
  NOPASSWD, or type it), and what the command exports (`.zshenv`, or `.bashrc` above its
  early return for a shell that is not interactive).
- The ADR-054 amendment and this fragment no longer say `/d` matches the other cmd.exe
  lines: a machine tab's plain and CLI lines run without it, so AutoRun runs there; the
  step's does not (kept as the plan has it, and named in the known issue).
- The end-tab test's title names a shape that still takes the usual path (a fish
  machine).
- Not changed: the c2433eaed header (124 characters, over commitlint's 120) cannot be
  amended; the squash title of the pull request is the one that must pass commitlint.
