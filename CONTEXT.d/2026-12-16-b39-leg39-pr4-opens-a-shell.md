## 2026-12-16 -- LEG39 PR 4: a post-connect command that opens a shell of its own (beta.39)

Branch `chore/b39-legacy-opens`, base `1919cc0f0` (the beta.39 aggregate tip). The fourth PR of the
lane that retires the old SSH path. It lifts the NOT-YET key `postCommandOpens`: a CLI tab whose
post-connect command opens a shell of its own. The usual SSH path typed the CLI into that shell; the
session helper starts the CLI after the command ends, so the shell would have held it back. Now the
helper makes the CLI that shell's own command, for a closed table of shells that run as the same
user on the same machine, and refuses every other. The other PRs of the lane are later runs.

### The default taken for Question 3

Question 3 (what to do with a shell the table does not know) is built with its default: **the
closed table is rewritten, every other shell is refused** (no best-effort rewrite, no usual-path
fallback). The tab of a refused command says **Opens a shell**, with **Edit config**; the known
issue in `src/shared/app-knowledge.ts` names the way through: add that machine, or that user on it,
as a machine of its own, point the config at it and drop the command. If the owner answers
Question 3 otherwise, the change is the table in `postCommandOpensRewrite` (one row per shell) and
the route's refusal; nothing else moves.

### What a user sees

- A command that ends in one of `nix develop` (with `-c`), `nix-shell` (`--run`), `poetry shell`
  (`poetry run`), `pipenv shell` (`pipenv run`), `scl enable <collections> bash` (the start in the
  shell's place, as scl's one command word) or a plain `bash`, `zsh` or `sh`, alone or with `-l` or
  `--login` (`-lc`), as the last thing it does, goes
  through the helper, for either assistant. The CLI runs INSIDE the shell the command
  opened, in the session's folder, with its program and arguments whole, as the usual path typed it in.
- Any other command that opens a shell (`su`, `sudo -i` or `-u`, `ssh`, a tmux or screen attach,
  `exec zsh`, a docker line the container reader does not read, `dash`, `fish`, `$SHELL`, `bash -i`,
  `nix shell`, one reached through `env`, `exec`, `sudo`, `command`, `time`, `nohup` or a path, one
  with a redirection or a pipe on it or a `&`, one that is not the last thing the command does, one
  the command can skip: after `||`, or after a test with `&&`) starts
  nothing, and the tab says Opens a shell, with Edit config. Before this PR Claude Code started on
  the usual path inside that shell and the other assistant started nothing.
- On a Windows machine every command that opens a shell is refused the same way (the table is the
  POSIX shells'; Git Bash's own `bash` included). A Terminal only tab and the partner terminal read
  no command (a shell comes after it either way), and a container config's own command is a machine
  step (CPC39), so none of the three is read by this rule.
- A command that fails ends the tab with its status and what it printed (no plain shell after it):
  the CLI is inside the command, so there is nothing left to run. Ctrl-C ends the tab with 130.
- The CLI keeps its own settings in a shell that clears its environment (`nix-shell --pure`,
  `nix develop -i`): the start sets the account's folder, the terminal's colours, `LANG`, `TERM` and
  `COLORTERM` first (round 2, below).
- A session an earlier build left under tmux is attached to whatever the command is: the route
  does not read the command for it, and the launch reads none (round 2, below).

### How it works

- `src/shared/post-connect-shape.ts` `postCommandOpensRewrite(command)` returns `step` (no simple
  command opens a shell: what runs before the CLI), `table` (with `rewrite(start)`) or `refused`.
  It reads the LAST simple command: it must be the only one that opens a shell, nothing may follow
  it but blanks, `;` and a comment, no redirection and no pipe into it, and the program is called by
  its own name. The user's other words and quotes stay as typed. `scanCommands` is the scanner
  `simpleCommands` already was, now keeping each word's place.
- The start is `cd -- <folder> || exit 1; export <the launch's variables>; [PATH=<stand-in
  folder>"${PATH:+:$PATH}"; export PATH;] exec <program> <args>`, each word and value in single
  quotes (`session.ts` `opensCliStart`), and is put in single quotes again inside the command, or
  as scl's one word.
- `session.ts` `POST_CONNECT_OPENS_WRAPPER` is the login shell's `-c` text: the rewritten command
  from `AICC_POST_CONNECT` (unset first), `SUDO_STEP`, the stop guard (Ctrl-C ends the tab with 130)
  with an rc file's `set -a` off while its functions are made, `eval` of the command with no
  positional parameters, then `exit` with its status. `remoteLaunchSpec` builds it for a table
  command and throws for a refused one. `index.ts` is unchanged: the launch reads the same
  `preLaunch` and recomputes from the text.
- `route.ts`: the rule keeps its place, and gives `postCommandOpens` for `refused` on a POSIX
  machine and for every shell opened on a Windows machine. `remote-machines.ts`: the key is class
  `refused`, state **Opens a shell**, action **Edit config**.

### Round 2: the independent review's findings (16 Dec 2026), one commit pair

Red `327c95f8e`, green `bb9d43f4d`, surfaces after. Each finding, what was done:

1. **MAJOR scl.** The rewrite was `scl enable <cols> -- sh -c <start>`, several words after the `--`.
   scl joins several words by rules that quote nothing (scl-utils `args.c` `extract_command`: the
   first word bare, each later one wrapped in double quotes with nothing escaped; the 1.x line
   joined with bare spaces; read from the upstream source, 16 Dec 2026), and runs the text through a
   shell (`system()`), so a quote, a dollar sign or a backtick in an argument was changed or split,
   and on the 1.x join the `cd` ran bare and the CLI started in the home folder. Done: the start is
   ONE word in the shell's place (a lone word is run as written; no `--` is added where the user wrote
   none, since scl then takes the last word as the command). Proved by hand on this PC with the
   stand-ins' own joins (scratch output, not committed): the old form started the
   CLI in the wrong folder on the bare join and died with a shell syntax error on the quoted join; the
   new form gave the right folder and every argument whole on both. The CI stand-in `scl` now joins as
   the two lines do, both joins have rows, and the old form is red there by design (not run here).
2. **MAJOR variables.** The CLI's variables travelled only in the login shell's environment, so a
   shell that clears it handed the CLI none: a tab set to an account started on the machine's own
   sign-in, and the provider's hook store and the terminal's switches were gone. Done: the start
   `export`s the account's `LANG`, `TERM`, `COLORTERM`, the provider's `env` and the terminal's, in
   that order, each value in single quotes, before the CLI; a name a shell cannot set throws at the
   launch (none is dropped). Not carried, by design: `HOME`, `USER`, `LOGNAME`, `SHELL` and `PATH` (the
   shell's own; the machine's `PATH` would replace nix's), the command's variable and the sudo
   answer's (the wrapper takes them off). **Limit, named:** the holder's own `WAYLAND_DISPLAY` and
   `DBUS_SESSION_BUS_ADDRESS` (the socket a picture paste in the second assistant reads from) are set by
   the helper on the login shell's process and the app cannot name their values, so a `--pure` or `-i`
   shell drops them; the known issue and the user guide say so and name the way (leave them off).
   Proved by hand on this PC: `nix-shell --pure` stand-in, the folder variable `unset` before and
   kept now. CI: a `--pure` and `-i` row on every login shell (not run here).
3. **MINOR `||` and tests.** `true || bash`, `source .venv/bin/activate || bash` and
   `[ -f flake.nix ] && nix develop` could end the tab with a status and nothing on screen. Done: a
   table shell after `||`, or after `[`, `[[`, `test`, `command`, `type`, `which`, `hash` or `false`
   with `&&`, anywhere back along its list, is refused, with its sentence in the tab's reason, the
   known issue and the guide. A step that says why it failed (`cd`, `source`) before a `&&` is
   kept; a list ended by `;` or a newline is not looked back past. The review's alternative (print a
   line when the command ends before the CLI started) was not taken: the CLI is `exec`ed, so the
   wrapper cannot tell from the inside whether it ran.
4. **MINOR backtracking.** `NOTHING_AFTER` (`(?:[\s;]|#[^\n]*)*`) split a run of `#` in 2^n ways when
   something else followed: 28 marks took 3.3 s on this PC in the red run, each one more doubled it.
   Done: one loop (`nothingAfter`). The row asserts 28 marks, two ways, take under 200 ms.
5. **MINOR tmux.** A tab whose session an earlier build left under tmux, with a refused same-user
   command, was refused before the tmux rule: no attach, no End. Done: `route.ts` skips the refusal
   while `tmux` is set, and `remoteLaunchSpec` reads no command when it has a tmux name (the attach
   step never runs the command, so it falls to the CLI wrapper after the step as in PR 1). After End,
   or on the none mark, the next start is a new session's and is refused as before. The old row that
   pinned the other order is rewritten in `route-tmux.test.ts`.
6. **MINOR user texts.** The Remote sessions points, the Feature Guide texts, the known issue, the
   tips entry, the user guide and the change entry now say that in these shells a failed or stopped
   command ends the tab with its status and what it printed, with no shell to fall back to (Restart
   tries again); and name the skipped-shell rule, `-l` and `--login`, and the `--pure` limit.
7. **MINOR `-l` and `--login`.** `bash -l`, `bash --login`, `zsh -l`, `sh -l` alone are the
   rewrite's own `-lc` and are taken; `bash -il`, `-l -x`, `--norc`, `-i` and the rest stay refused
   (`bash -l setup.sh` runs a script and is a step).
8. **NIT header.** The `post-connect-shape.ts` header said such a tab keeps the usual path; reworded.

The review's other remark stands and is recorded under Known limits: the table's commands are proved
in CI with stand-ins, not the real tools.

### Designs dropped, and why

- Shell-function interception (define `nix`, `bash`, ... as functions that start the CLI): not
  portable (a hyphenated name such as `nix-shell` is not a function name in dash or in bash's POSIX
  mode), and a subshell or a pipe loses the "started" flag. The text rewrite has no state.
- A usual-path fallback for the shells the table lacks (as Claude Code had before): it is the path
  this lane retires.
- A fish or csh wrapper: not added (the brief: those lanes are PR 2's).

### The NOT-YET list

Before: 3 (`postCommandShell`, `postCommandOpens`, `password`). After: 2 (`postCommandShell`,
`password`). The upgrade table and the route map pin the count (`saved-shape-map.test.ts` 3 to 2,
`config-types.test.ts`). The two left are PR 2's and PR 5's.

### Proof

Commits, in order (red then green for each test):

- `4f5dd8113` red, `post-connect-opens-reader.test.ts`: 76 rows failed (`postCommandOpensRewrite is
  not a function`). `61e48d5ab` green: the reader and the three shape test files, 239 tests.
- `deffe46aa` red, `post-connect-opens.test.ts`: 41 of 44 rows failed (the export, the rule, the
  class and the state did not exist). `c61d25cea` green: 44 of 44, with the flipped tests: every
  test that used the shell-opening command as the NOT-YET example moved to a saved password, and
  `nixDevelop` is a new saved shape with rows in the route map and the upgrade table.
- `90f6908a0` `post-connect-opens-real-shell.test.ts` and its CI registration (Linux and macOS
  jobs, after the machine step's rows, its own report, verdict and summary row). Host-quarantined,
  never run on the author's PC; its red is not local. Its quoting was proved by hand once with
  plain `sh` and stand-in scripts (the five awkward arguments, a quote, a dollar sign, a newline
  and an empty argument arrived whole, status 3 passed through).
- `28a6c1efc` the surfaces and the pins that quoted the old words.

Mutants (each applied by hand to the source, the named tests run, the file restored byte for byte;
each turns the test named red):

| Mutant | Red test |
|---|---|
| a `su` line read into the table | reader `su: su - app`; `post-connect-opens` route row `su - app` |
| the last position not checked (the command after the shell) | reader `a shell in an if`, `a shell in a loop` |
| no check of what follows the shell | reader `a backgrounded shell: nix develop &` |
| a pipe into the shell not looked at | reader `fed by a pipe: echo x \| bash` |
| a redirection not looked at | reader `an output redirection`, `an error redirection` |
| the program reached by `env`, `exec`, `command`, `time`, `nohup` | 9 reader rows (`env nix develop`, `exec zsh`, `time bash`, ...) |
| the CLI's start not quoted | 11 launch rows (`the command ends with the CLI's start, quoted`) |
| a table shell launched through the CLI wrapper | 11 launch rows |
| the `set +a` guard dropped | `the wrapper: its text is fixed` (behaviour: CI real-shell `FUNCS=0` row) |
| the status not kept (`exit 0`) | `the wrapper: its text is fixed`, `it starts no shell and no CLI after the command` (CI: the status rows) |
| the stop guard dropped | `the wrapper: its text is fixed` (CI: the 130 row) |
| the refusal rule deleted from the route | 15 rows (`su - app: ...`, `sudo -i`, `ssh inner`, ...) |
| a Windows machine's shell not refused | the Windows route rows, `windows-post-connect` rows |
| the key back on the NOT-YET list | 22 rows (route, state, upgrade table) |

The three wrapper mutants are caught locally by the pinned text and in behaviour only by the CI
real-shell rows (host-quarantined, so not run here).

Checks run through the guarded runner: every test file that imports a changed module, the surface
pins, the WP1 gate and its traceability test, typecheck. The CI
run is recorded in the PR.

### Known limits

- A shell the table does not know is refused even when the same user runs it on the same machine
  (`nix shell`, `hatch shell`, `toolbox enter`, `distrobox enter`, `fish`, `dash`, `$SHELL`): each
  is one row of `postCommandOpensRewrite` to add once its command line is measured on a real
  machine.
- `scl enable` takes its collections as plain words; `scl enable a -x bash` is refused (`-x`/`--exec`
  makes scl split the command by word rules, which the start is not written for).
- The table's commands (`nix develop -c`, `nix-shell --run`, `poetry run`, `pipenv run`, `scl enable`) are
  proved by stand-ins that do what the tools' documented command forms do; no run of the real tools
  is made in CI. The command forms and scl's joins were read from their documentation and source.
- A shell that clears its environment drops the holder's display variables (round 2, item 2).
- A Windows machine has no shell of the table: a Git Bash tab whose command is `bash` is refused.

### ADR-009 note

Security-sensitive paths touched (no adversarial pass run, per the beta rule):

- PTY / remote launch construction: `session.ts` `remoteLaunchSpec`, `POST_CONNECT_OPENS_WRAPPER`,
  `opensCliStart`, and the rewrite table in `post-connect-shape.ts`.
- The user's saved command text is rewritten into another command text. The rewrite adds only text
  built from the CLI's own program and arguments and the session's folder, each in single quotes
  with a quote written `'\''`, never from the command; the user's words are kept as typed and are
  the user's own (as before, the command is the user's own saved text and runs as the user, in a
  shell the user chose). A command the reader cannot place is refused, not guessed.
- The command text stays in `AICC_POST_CONNECT` (unset before it runs), never an argument and
  never a log line; the wrapper text is fixed. Nothing about the sudo answer (`SUDO_STEP`) or the stop
  guard changes. Round 2: the start text now also carries the launch's own variables (the account's
  folder, the terminal's switches), single-quoted, inside that same variable: no new place, still
  never argv; their names are gated by `^[A-Za-z_][A-Za-z0-9_]*$` and a failing name throws; the
  sudo answer's variables and the command's variable are never in the start text. The tmux order
  change makes the launch read no command at all under a tmux name.
- The refusal is fail-closed: anything the reader does not read as the closed table's shape starts
  nothing.

### What this leaves for later PRs

- PR 2: `postCommandShell` (a login shell outside the sh family). PR 5: `password`. PR 6: the
  deletion of the usual SSH path once the NOT-YET list is empty.
- Open: whether a Windows shell or one of the refused same-user shells above joins the table.

### Round 2 proof

Mutants applied to the final source by hand (scratch outputs, not committed), each file restored
byte for byte, the reader, launch and tmux route tests run:

| Mutant | Red |
|---|---|
| scl given several words again | 4 rows (reader scl rows, launch scl row) |
| the start without its variables | 13 launch rows |
| the route refuses before the tmux rule | the tmux route row |
| the launch reads the command under a tmux name | the tmux launch row |
| the skip check always false | 7 reader rows |
| `||` not looked at | `a || b && bash` |
| the test programs not looked at | 6 reader rows |
| the backtracking pattern back | the timing row (3 s) |
| `-l` and `--login` refused again | 6 reader rows |
| a bad variable name not refused | the name row |
