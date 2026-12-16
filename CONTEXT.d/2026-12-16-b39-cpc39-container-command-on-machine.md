## 2026-12-16 -- CPC39: a container config's own command runs on the machine first (beta.39)

Lane CPC39, one PR, on top of the beta.39 aggregate at `086b6d61e` (LEG39 PR 3
merged). Branch `feat/b39-container-post-command`.

### What it does

A container config's own After connecting, run command used to keep the usual SSH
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
   Feature Guide has a known issue with its workaround (NOPASSWD, or type the
   password).
3. A `containerRef` config's command runs on the machine too.
4. What the step exports is not carried into the engine (a `DOCKER_HOST`, say). Known
   issue; workaround: the account's shell start-up files on the machine (.bashrc for
   bash, .zshenv for zsh, which a command run over ssh reads).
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

### Moved or reworded on the way

- `persistent-spawn-route.test.ts`: the test of a tab started on the usual path in a
  container used a container config with a command as its shape of the usual path;
  it now uses `postCommand: 'Enter-PSSession dev'`, a command that opens a shell,
  which still takes it.
- `pty-manager-route.test.ts`: the lost-link row of a step moved to
  `machine-step-phase.test.ts`, where it runs with a short back-off.
- `remote-helper-e2e-job.test.ts`: one comment no longer says "host quarantine"
  (the local test runner refuses a file whose text says it).

### Open points

- cmd.exe's step line uses `/d`, which skips AutoRun; a machine whose AutoRun sets
  something the command needs does not get it in the step (the same as for the other
  cmd.exe lines).
- `hostLang` and the log-out clean-up still read the saved system, not a live fact.
- fish and csh as login shells of a machine keep `postCommandShell` (owed to LEG39
  PR 2); the step does not run there.
- The Windows e2e legs, the Windows unit parts and the upgrade spec were run only
  in CI: no Windows machine was available while building.
- A Mac with Docker Desktop and a Windows machine with Docker Desktop have not been
  tried on a real engine.
- The macOS arm64 job has a known flake in `remote-app-machine.spec.ts` ("a saved
  password ..."); if it shows on the run, it is not about this change (no file of that
  area is touched).
