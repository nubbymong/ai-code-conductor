## 2026-12-16 -- LEG39 PR 2: a post-connect command on a login shell outside the sh family goes through the session helper (beta.39)

Branch `chore/b39-legacy-shell`, base `139fc7291` (the beta.39 aggregate tip). The second PR of
the lane that retires the old SSH path. It lifts the NOT-YET key `postCommandShell`: a post-connect
command ("After connecting, run") on a machine whose login shell is not bash, zsh, sh, dash, ksh,
mksh, ash or yash. The other PRs of the lane are later runs (below).

### Premise

- **Problem and evidence.** Until now such a tab took the usual SSH path (route reason
  `postCommandShell`, `route.ts` `postConnectShell` returned nothing for a login shell with
  `shellIsSh` false). A fish, csh, tcsh or nu user with a post-connect command got "Usual SSH path"
  on the tab, and a Claude Code config on such a machine kept the old typing path the lane exists to
  delete. The usual path is removed in PR 6, so the shape needs a way through the helper first.
- **Still open.** The NOT-YET list at the base held three keys: `postCommandShell`,
  `postCommandOpens`, `password`. The rest of the lane's lifts (tmux re-attach, four Windows shapes,
  containers, container commands) are merged at this base.
- **Why now.** PR 6 deletes the old path; each key left on the list is a saved shape that would have
  nowhere to go.

### What it does

The kind of the login shell is read from its own file name (`loginShellKind`, `route.ts`):
`fish`, `csh` and `tcsh` (csh), and anything else (nu, xonsh, a PowerShell on Linux, rc) is `other`.
`postConnectShell` answers `sh | fish | csh | other` for a POSIX machine, so every POSIX machine has a
way to run a command and `postCommandShell` is gone from `REMOTE_ROUTE_REASONS`, `REMOTE_ROUTE_STATES`,
`ROUTE_WHY`, `HELPER_ONLY_STEP` and the update handover. A command that opens a shell of its own is
still `postCommandOpens`, for every kind.

Launch forms (`session.ts`, all in `docs/remote/helper-protocol.md` section 15, each fixed text as a
fenced block that a test reads back):

- **fish**: `[shell, -il, -c, FISH_POST_CONNECT]`. **csh and tcsh**: `[shell, -ic, CSH_POST_CONNECT]`
  (`-l` is valid in the csh family only alone). The login shell runs ONLY the command, in its own
  syntax (`eval "set -e AICC_POST_CONNECT; $AICC_POST_CONNECT"`, `unsetenv` for csh), then
  `exec /bin/sh -c "$AICC_POST_CONNECT_TAIL" sh $status`: the machine's sh gets the command's
  status and everything the command exported, and starts the CLI (`LOGIN_CLI_TAIL`) or the login
  shell again (`LOGIN_PLAIN_TAIL`).
- The tail text and the hand-over (the login shell, the session's folder, the stand-in's folder, the
  CLI's name, its program and arguments, each single-quoted by `shWords`) travel in the launch
  environment (`AICC_POST_CONNECT_TAIL`, `AICC_POST_CONNECT_HAND`), so no fish or csh quoting is ever
  in play, and the wrapper text is the same for every command.
- **other**: `['/bin/sh', '-il', '-c', OTHER_POST_CONNECT_WRAPPER | OTHER_POST_CONNECT_CLI_WRAPPER,
  shell, ...]`: the sh family's wrappers with the one change that the login shell is started again by
  `-l` (the flag a plain tab starts it with). The command is read as sh text; the saved sudo password
  is answered as for the sh family.
- **container step** (a container config's own command, first on the machine): FISH_STEP, CSH_STEP
  (the command in that shell, ending with its status), or `MACHINE_STEP_WRAPPER` through `/bin/sh` for
  any other.
- `POST_CONNECT_CLI_WRAPPER` is now built from the same pieces as the tail (`CLI_PLAIN_FUNCTION`,
  `CLI_AFTER_COMMAND`); its text is byte-identical (the existing pin passes unchanged).
- A tab under tmux runs none of it (the re-attach step is the launch, as for PR 1).

### Owner question 2, the default taken

"A login shell that is not of the sh family: a wrapper per shell, or the machine's sh?" The default
built: **fish and the csh family get wrappers of their own; any other login shell runs the command
through the machine's `/bin/sh`.** A user of nu, xonsh and the like has a command written for sh in
nearly every case (a `cd`, an `export`, an `eval "$(...)"`), and a wrapper per exotic shell would be
a part to maintain for each.

### The design with fewer parts, and the one dropped

Taken: the login shell runs only the command, then hands over to the machine's sh by an `exec` whose
tail lives in the environment. That reuses the tested sh tail (the status case, the folder, the
stand-in on PATH, the arguments given back) instead of writing it again per shell.

Dropped: running the whole wrapper in fish and csh (the status case, the folder, the quoted CLI
arguments, the plain-shell fallback), with the CLI's arguments quoted into fish or csh text. That is
three more texts in three more quoting rules, and csh has no functions. Also dropped: reading the
command's environment back from an `env` dump, as the Windows shells do, which a POSIX `exec` does
not need.

### What is proven where

| Where | What |
| --- | --- |
| Unit (any PC) | the route table for each kind of tab on each kind of shell; every launch form's argv, env and folder; each fixed text pinned; the document carries each text; `shWords` for awkward words; both mutants below |
| CI Linux legs (fish, tcsh, csh from the apt line already in `ci.yml`; `/bin/sh`) | `post-connect-login-shells-real.test.ts` in the machine step's step and report (second file of the same vitest line) |
| CI macOS legs | the same file with the Mac's `/bin/csh` and `/bin/tcsh` (fish is not installed there; its rows are not registered, so none is skipped) |
| Not shown | fish, csh or tcsh on the Windows legs (no such login shell is added there); nu or xonsh as a real login shell (a stub script stands in); Ctrl-C inside the command as a user feels it in a real terminal (the rows signal the process group; a terminal's own job control is not shown); tcsh and csh reading a multi-line command in `eval`, which the CI rows are the proof of |

The rows are real processes started as the holder starts a launch, in a temporary home with empty
start-up files; the file's header is `HOST QUARANTINE`, so it never runs on the author's PC.

### Known gaps, named (and in the Feature Guide)

- Ctrl-C while the command runs (measured on the runners' real shells, `post-connect-login-shells-real.test.ts`): fish ends
  its whole `-c` text, so the launch ends with status 130 and the tab ends, with no line and no shell (Restart starts it again);
  csh and tcsh end the command only, so the tail runs, the tab says "The post-connect command failed (exit status 1)" (not
  "was stopped") and leaves the user at the login shell. Both are in the known issue.
- A sudo in the command on fish, csh or tcsh asks for its password in the terminal; the saved sudo
  password is not answered there (SUDO_STEP is sh text and the command does not run in sh). The
  app still makes the token for that start; the launch carries none of it, so nothing is used.
- While the command runs, its children see the two tail variables (fixed app text, and the CLI's own
  program and arguments). No secret is in them; the command's own text is erased by the same `eval`
  that runs it.
- csh's `.login` file is not read (the launch is `-ic`), as for a command run over ssh.

### Mutants, and which test each turned red

| Mutant | Red |
| --- | --- |
| a fish, csh or other login shell with a command sent to the old path (`today('postCommandOpens')` in the route) | `route-login-shells.test.ts`, `route-post-connect-cli.test.ts`, `saved-shape-map.test.ts` (rows for tcsh and nu on the container step); 54 tests across the three files |
| the environment the command leaves dropped (`exec env -i /bin/sh ...` in `FISH_POST_CONNECT`) | `post-connect-login-shells.test.ts` "fish and csh take the command from its variable ... hand its status to the machine's sh" and the document row; in CI the real rows' exported variable would go too |

The other mutants of the lane's list belong to other PRs (tmux name, cmd.exe batch rules, su lines,
askpass checksum).

### Surfaces

Changelog (the 2.1.3-beta.39 entry) and `CHANGELOG.md`; the Feature Guide: the known issue "Remote
sessions on the usual SSH path ... not of the sh family" is removed and one for the sudo gap is added,
and the Machines, Terminal only and remote-session paragraphs follow; `REMOTE_ROUTE_POINTS`; the user
guide; ADR-046 (as-built paragraph) and ADR-054 (scope note); `docs/remote/helper-protocol.md`
section 15. README and the tips library say nothing about the kind of the login shell, so they need
none.

### The NOT-YET list

Before (3): `password`, `postCommandOpens`, `postCommandShell`. After (2): `password`,
`postCommandOpens`.

### Left for the later PRs of the lane

- PR 4: `postCommandOpens` (a command that opens a shell of its own).
- PR 5: `password` (a password sign-in where the app's askpass cannot run).
- PR 6: the deletion of the old path.

### ADR-009 note

Security-sensitive paths touched (no adversarial pass run, per the beta rule; for the pre-stable round):

- PTY argv construction for a remote launch (`session.ts` `remoteLaunchSpec`, `remotePlainLaunchSpec`,
  `machineStepLaunchSpec`): three new argv shapes (fish, csh, other) and two new environment
  variables. The command text is in `AICC_POST_CONNECT` only, never in argv; the tail and hand-over
  are fixed text and the CLI's own words, single-quoted by `shWords` and read back by an sh `eval` of
  those words only. The words are the CLI program, its arguments, a folder and a shell path from the
  machine record; a `'` inside any is written `'\''`.
- The launch's `taken` set now also refuses a provider environment that names either new variable.
- Credential handling: the saved sudo password is answered through the existing sudo token only for
  the sh family and the `other` kind; for fish and csh it is not placed in any launch.
- The route (`route.ts`): the usual-path reason `postCommandShell` is removed, so one more class of
  saved shape goes through the helper instead of the usual path.
