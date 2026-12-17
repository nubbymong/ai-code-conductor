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
| CI Linux legs (fish, tcsh and Debian's csh from the apt line in `ci.yml`; `/bin/sh`; python3) | `post-connect-login-shells-real.test.ts` in the machine step's step and report (second file of the same vitest line); the rows for csh's kind run twice over: tcsh, and the Berkeley csh (`/bin/bsd-csh`, reached by a symlink named csh) |
| CI macOS legs | the same file with the Mac's `/bin/csh` and `/bin/tcsh` (fish and the Berkeley csh are not there; their rows are not registered, so none is skipped) |
| Ctrl-C | on a pseudo-terminal (`pty-driver.ts`, python3's `pty`): the launch runs on one as a tab does, which a process-group signal over pipes does not show |
| Not shown | fish, csh or tcsh on the Windows legs (no such login shell is added there); nu or xonsh as a real login shell (a stub script stands in); fish, tcsh or csh through the whole helper over ssh (the rows start each launch as the holder does); tcsh and csh reading a multi-line command in `eval`, which the CI rows are the proof of |

The rows are real processes started as the holder starts a launch, in a temporary home with empty
start-up files; the file's header is `HOST QUARANTINE`, so it never runs on the author's PC.

### Known gaps, named (and in the Feature Guide)

- Ctrl-C while the command runs (measured at a pseudo-terminal on the runners, run 49935139599): fish would end its whole `-c`
  text with status 130, the tab ending with no line and no shell, so its text begins with a function on the signal that hands the
  tail status 130 (the tab says the command was stopped and leaves the user at the login shell, as on the sh family); csh and tcsh
  end the command only, so the tail runs and the tab says "The post-connect command failed (exit status 1)" (not "was stopped") and
  leaves the user at the login shell. Both are in the known issue.
- Debian's own csh package (the Berkeley csh, `/bin/bsd-csh`, not tcsh): it ends the whole `-c` text on a Ctrl-C and on any builtin of
  the shell that fails in the command (a `cd` to a missing folder, an undefined variable), so the launch ends
  with the shell's own message and status 1 and nothing after it (no line, no login shell). No change to the text carries a command past
  that (csh has no try and no exit hook), so it is a known issue with a way through (the command as a call to `sh`, or tcsh or fish as
  the login shell), and the rows assert it as measured. On a runner with tcsh and the csh package both installed `/bin/csh` is the
  Berkeley csh.
- A sudo in the command on fish, csh or tcsh asks for its password in the terminal; the saved sudo
  password is not answered there (SUDO_STEP is sh text and the command does not run in sh). Since the review round no token is made and
  no secret is kept for that start (`sudoAnswerFor`); the Windows shells, which answer none either, take the same condition.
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

### Review round 1

An independent review of the build found nothing blocking and eight things to fix. Each, and what was done:

| Finding | What was done | Red without it |
| --- | --- | --- |
| csh was tcsh run twice, and no Berkeley csh was ever run; no row ended a command with a failing builtin | the Linux legs install Debian's `csh` too; a symlink named csh reaches `/bin/bsd-csh`; the `csh` rows are registered only where csh is a file of its own; a row on every shell ends the command with a failing builtin (and csh an undefined variable). Measured: the Berkeley csh ends the whole text on a failing builtin and on a Ctrl-C, so those rows assert that, and the known issue, the guide, the route points, the protocol document, the changelog and the ADR say it | the rows are CI-only: red on run 49935139599 (the first run to carry them, with the rows still asserting the tail's answer), green at the tip |
| two texts promised a shell after Ctrl-C, and fish ended the tab (measured only by signalling a process group) | a pty driver (`pty-driver.ts`) runs the launch on a pseudo-terminal; fish's text begins with `function aicc_stop --on-signal INT; exec ... sh 130; end` (a handler on `fish_exit` did not run: measured, run 49935139599); csh and tcsh answer with the failed line, as measured | `post-connect-login-shells.test.ts` "fish and csh take the command ..." (the pinned text) and the document row, red before the text changed; the pty row in CI |
| machineStepLaunchSpec's comment lost a sentence | restored | none (comment) |
| the pushed tip had no green run | the last run of the round, at the final tip, is named in the PR | n/a |
| CLI_PLAIN_FUNCTION and CLI_AFTER_COMMAND sat between POST_CONNECT_CLI_WRAPPER's comment and its export | moved above the comment | none (comment) |
| two statements in the protocol document were wrong | the known issues name sudo, Ctrl-C and Debian's csh, the tail's two variables are recorded in the document only; a Terminal only tab's launch is in the session's folder (the FISH_POST_CONNECT comment too) | document row |
| the tmux row said no command was carried, but it was | under tmux a login shell outside the sh family is given no command (the step ends the launch; the sh family's wrapper keeps its own); the row asserts both | `post-connect-login-shells.test.ts` "a session under tmux" |
| a fish, csh or tcsh tab made a sudo token and kept the secret for nothing | `sudoAnswerFor`: the answer is made only where the post-connect command runs in sh text; both callers use it | `remote-sudo.test.ts` "sudoAnswerFor" rows (3 failed against the old source) |

### Recheck round (folded in the merge into the aggregate)

The recheck of the fix round found one MINOR and three NIT. Each, and what was done:

| Finding | What was done | Red without it |
| --- | --- | --- |
| MINOR: the text said a command that is not found ends the tab on Debian's csh; no row measured it, and the reviewer's reading of that csh's source says the opposite (the child alone exits, the shell goes on with status 1, as it does for `false`) | the words are out of the known issue, the protocol document and this fragment (ADR-046, the user guide and the changelog never said them); no row was added: a missing command takes the 'failed' path on that csh by that reading, not the 'ends' path the rows' table gives its shell, so it is not a one-line case and stays unmeasured | none (text) |
| NIT: no row asserted the status of a failing builtin on Debian's csh, and the container step was never run with one | the 'ends' branch asserts the launch's status 1 and the container-step row runs `cd /aicc-no-such-folder` on every shell of the loop, asserting 1; the CI run of the merge measures both (another status is a finding to report, not an assertion to bend) | CI only (a host quarantine file) |
| NIT: two sets of comments said otherwise than the runs showed | `ci.yml` and the test header say that with both packages installed `/bin/csh` is the Berkeley csh (a Linux leg has a tcsh and a `bsd-csh` row and none named csh; only a Mac has a csh row); the pty driver, the test header and this fragment say only that the rows run on a pseudo-terminal as a tab does | none (comments) |
| NIT: the Claude Code and Codex call site of `sudoAnswerFor` had no test of its own | `pty-manager-route.test.ts`: a fish machine, a saved sudo password and a command: the launch is fish's, carries no `AICC_SUDO_` variable, and the connection does not ack `sudo` | red with that call site put back to `sudoAnswerOf` ("expected [ 'core', 'local', 'hooks', ... ] to not include 'sudo'"); green as it stands |

The citations checked at the merged tree: this fragment cites no line. The line citations of other beta.39 fragments into files this PR
changed (`route.ts` +17 to +18, `session.ts` +146, `index.ts` +12, `update-handover.ts` -1, `docs/USER_GUIDE.md`
+11) were moved in the merge: the two container fragments (`routeSshTab`, `routeOf`, the container's return, `CONTAINER_REF_WHY`,
`ContainerStart`, `openContainerTab`, `containerStartOf`, `plainTerminalPty`, the guard in `index.ts`, the handover's `containerRef`) and
the Agent tools page 2 fragment (`USER_GUIDE.md`). The `index.ts:1542` of the Agent tools page 1 fragment is the app's main `index.ts`,
not the helper's, and the "were" lines of the Windows container fragment name earlier numbers on purpose. No ADR from 054 on cites a line.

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
  the sh family and the `other` kind; for fish and csh it is not placed in any launch, and (review round 1) no token is made and no
  secret is kept for that start (`sudoAnswerFor`; the Windows shells take the same condition).
- Fish's stop guard (`FISH_POST_CONNECT`): a function on the INT signal that `exec`s the machine's sh with the same fixed tail text
  and status 130; it holds nothing of the command and adds no new variable. A test-only pty driver (`pty-driver.ts`, python3) is CI-only.
- The route (`route.ts`): the usual-path reason `postCommandShell` is removed, so one more class of
  saved shape goes through the helper instead of the usual path.
