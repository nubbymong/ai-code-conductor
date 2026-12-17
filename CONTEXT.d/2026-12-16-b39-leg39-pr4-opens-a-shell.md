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
   joined with bare spaces; read from the upstream source, 16 Dec 2026; round 3 found a third join, below), and runs the text through a
   shell (`system()`), so a quote, a dollar sign or a backtick in an argument was changed or split,
   and on the 1.x join the `cd` ran bare and the CLI started in the home folder. Done: the start is
   ONE word in the shell's place (a lone word is run as written; no `--` is added where the user wrote
   none, since scl then takes the last word as the command). Proved by hand on this PC with the
   stand-ins' own joins (scratch output, not committed): the old form started the
   CLI in the wrong folder on the bare join and died with a shell syntax error on the quoted join; the
   new form gave the right folder and every argument whole on both. The CI stand-in `scl` now joins as
   scl's source does (round 3: THREE joins, not the two said here), each with rows, and the old form is red there by design (not run here).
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

Before: 3 (`postCommandShell`, `postCommandOpens`, `password`). After this PR alone: 2 (`postCommandShell`,
`password`). After PR 2 and this PR together (round 3, the merge): 1 (`password`). The upgrade table and the
route map pin the count (`saved-shape-map.test.ts` 3 to 1, `config-types.test.ts`). The one left is PR 5's.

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
- The command text BEFORE the rewrite stays in `AICC_POST_CONNECT` (unset before it runs), never an argument and
  never a log line; the wrapper text is fixed. Nothing about the sudo answer (`SUDO_STEP`) or the stop guard
  changes. **Corrected in round 3:** this note said the rewritten text stays in that variable too, "no new
  place, still never argv", and that is wrong for the start text. The REWRITTEN command is what the wrapper
  `eval`s, and it carries the start (the session's folder, the launch's own variables, the CLI's program and
  arguments, each in single quotes) as an ARGUMENT of the process the command opens: `bash -lc '<start>'`,
  `nix develop -c sh -c '<start>'`, `nix-shell --run '<start>'`, `poetry run sh -c '<start>'`,
  `scl enable <collections> '<start>'`. That process's argument list is in the machine's process list, which
  its other users can read for as long as the process lives (with scl 1.x, the whole session, since scl keeps
  the `sh -c` that runs the text). What the text holds today is paths, switches and ids (the account's folder,
  the terminal's colours, the locale, the CLI's own flags), never a credential: the account's login, a sudo
  answer and the command's variable are not in it, and the pin in `post-connect-opens.test.ts` lists the names
  the Claude Code launch sets today and reads them for a secret's name. The rule going forward: no secret is
  added to the launch's variables without moving it out of the start text first. `opensCliStart` says the same
  in its comment and `helper-protocol.md` in its own paragraph. The variable names are gated by
  `^[A-Za-z_][A-Za-z0-9_]*$` and a failing name throws; the account's `LANG`, `TERM` and `COLORTERM` are set
  only where the shell has none (round 3), the provider's and the terminal's outright. The tmux order change
  makes the launch read no command at all under a tmux name.
- The refusal is fail-closed: anything the reader does not read as the closed table's shape starts
  nothing.

### What this leaves for later PRs

- PR 5: `password`. PR 6: the deletion of the usual SSH path once the NOT-YET list is empty. (PR 2, the login
  shells outside the sh family, is merged into this branch: round 3.)
- Open: whether a Windows shell or one of the refused same-user shells above joins the table; whether fish and
  the csh family get a wrapper that hands the CLI to the shell the command opens (round 3 refuses a shell of the
  table there).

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

## Round 3: the merge with PR 2, and the recheck's five findings (17 Dec 2026)

The branch merged `origin/loop/beta/beta39-aggregate` (tip `2e0498548`: LEG39 PR 2, the login shells outside the sh
family) first, by merge and not rebase, then the fixes went on top as new commits. The merge touched 14 files; both
meanings are kept at each. The independent escalated review returned PASS with no findings; the Opus recheck stood alone.

### Which side won at each conflict

- `session.ts`: both. Imports are the union. `remoteLaunchSpec` reads the shell kind PR 2 made (`postConnectShell`), then
  `postCommandOpensOn` decides what the opens rule does there (below); the argv chain is: the opens wrapper for a table shell
  first, then PR 2's fish and csh wrappers, then PR 2's wrapper for any other, then PR 1's CLI wrapper; the environment takes
  PR 2's tail variables and PR 4's rewritten command.
- `route.ts`: both. The refusal reads the kind of login shell through the one decision `postCommandOpensOn`. `HELPER_ONLY_STEP`
  keeps PR 4's `postCommandOpens` step and loses `postCommandShell` (PR 2 lifted it).
- `remote-machines.ts`: REASONS and STATES take both (no `postCommandShell`; `postCommandOpens` is `refused`, Opens a shell,
  Edit config). The Remote sessions points: PR 4's first point with PR 2's csh sentence and a new one for fish, csh and tcsh;
  PR 2's second point replaces the old "keeps the usual path when that shell is not of the sh family" sentence.
- `app-knowledge.ts` (3 conflicts), `USER_GUIDE.md` (2), `helper-protocol.md`: the union of both texts; every
  "usual SSH path" sentence that named a shape now lifted is gone, the shapes left on it read as one (`password`).
- `changelog.ts` and `CHANGELOG.md`: both entries kept (PR 2's entry loses its last sentence, "A command that opens a shell
  of its own still takes the usual SSH path", which PR 4 supersedes; PR 4's gains the fish, csh and tcsh sentence);
  `CHANGELOG.md` regenerated with `npm run changelog`.
- Tests: `route-plain-terminal`, `route-states`, `route-tmux`, `saved-shape-map`, `container-surfaces`, `config-types` and
  `usual-path-note` take PR 4's reading with PR 2's rows (the one left on the list is `password`; PR 2's `su -` "today" row
  of `route-tmux` is dropped, PR 4's following test covers it); `beta30-release-copy` pins the route's new source line.

### The pair: a login shell outside the sh family AND a command that opens a shell

The rewrite is sh text, so it is carried only where an sh runs the command. One decision, `postCommandOpensOn(command,
login)` in `post-connect-shape.ts`, read by the route and by the launch so they cannot disagree:

| Login shell | A shell of the table (nix develop, bash, ...) | Any other shell it opens | No shell opened |
|---|---|---|---|
| sh family (sh, bash, zsh, dash, ksh...) | opens wrapper, run by the login shell | refused | PR 1's CLI wrapper |
| fish | refused: Opens a shell | refused | `FISH_POST_CONNECT` (PR 2) |
| csh, tcsh (Debian's csh too) | refused: Opens a shell | refused | `CSH_POST_CONNECT` (PR 2) |
| any other (nu, xonsh, pwsh, rc) | the same opens wrapper, run by the machine's own `/bin/sh` (`['/bin/sh','-il','-c', wrapper, <shell>]`; the login shell itself is never started) | refused | PR 2's wrapper for any other |

Why fish and csh refuse: they read the command as their own text (fish reads a backslash inside single quotes, csh a `!` and
a newline), PR 2's wrappers hand the CLI to a shell the command did NOT open, and PR 4 adds no fish or csh wrapper (the
brief and "Designs dropped" above). The refusal says Opens a shell, with Edit config, in the route and again at the launch,
so a start is never made wrongly; the tab's reason now says "or one of those few on a machine whose login shell is fish, csh
or tcsh". A Terminal only tab and a session left under tmux never read the command, on every kind. Rows: a row per shell kind
in the launch table (`post-connect-opens.test.ts`: fish, tcsh, csh, Debian's csh refuse every table command and keep PR 2's
wrapper for a step; nu carries the seven table commands through `/bin/sh` with the same start), in the route table
(`route-login-shells.test.ts`), the saved-shape map, and in the real-shell rows (CI: nu on the real `/bin/sh` for every tool of
the table, and the four refusals on every system).

### What was done per finding

1. **scl `--` (MINOR).** The user's `--` is dropped, so `scl enable <cols> -- bash` and `scl enable <cols> bash` both become
   `scl enable <cols> '<start>'`: a lone last word is the command in every version read, while after a `--` scl joins by THREE
   rules (1.x: bare spaces; 20130529 to 20140815, RHEL 7's package: every word in double quotes, the first too, so the whole
   start became one command name and nothing ran; 2.0.x: first bare, later words in double quotes). The wording "two joins"
   is corrected where it stood: the code comment, the real-shell file header and stand-in comment, `helper-protocol.md`, and
   round 2 item 1 above. The CI stand-in `scl` has the third join (`all-quoted`) and a row for it; the old form is red there on
   it (not run here). **A defect found in the stand-in itself:** its 2.0.x join wrote `"$a"` for `\"$a\"` (the backslashes were
   lost in the JS string), so it joined as the bare one did; now escaped. Both proved by hand on this PC with the stand-in
   text read from the test file: the old form is a shell syntax error on the all-quoted join, the new form runs on all three.
2. **`mayBeSkipped` (MINOR).** Rewritten to fail closed (`post-connect-shape.ts`): `&>` and `&>>` are a redirection and `|&` a
   pipe, not the end of a list; the brackets of a substitution, a `( )` and a `{ }` group are counted right to left, so a `;`
   or a newline inside one does not end the list; every piece back along the list is looked at for a test program once a `&&`
   lies between it and the shell; `((` (not `$((`) is an arithmetic test. The recheck's forms are rows, with more beside them;
   the class sweep (below) found two further fail-open shapes, fixed: a newline right after `&&` or `||`, or after a
   backslash, and the quiet test programs `grep`, `egrep`, `fgrep`, `pgrep`, `pidof`, `getent`, `cmp` (a `&&` after a program
   that says why it failed, `cd`, `source`, `git`, `make`, is still kept).
3. **ADR-009 note (MINOR).** Corrected above (the ADR-009 note): the start text is an argument of the opened shell's process,
   visible in the process list, for the whole session with scl 1.x; today's values are paths, switches and ids. The same is said
   at `opensCliStart` and in `helper-protocol.md`. A pin in `post-connect-opens.test.ts` lists the names the Claude Code
   launch sets today and reads them for a secret's name; the other provider's names are its own launch tests' to keep (the
   word is not added to a file the WP1 gate does not match). Two comments that said "never an argument" of the rewritten
   command (`POST_CONNECT_OPENS_WRAPPER`, the test header) now say of what.
4. **LANG, TERM, COLORTERM (NIT).** The start sets each only where the shell has none (`[ -n "${LANG-}" ] || LANG=...`, then
   `export LANG TERM COLORTERM`); the provider's and the terminal's are exported outright. A user's `export LANG=de_DE.UTF-8
   && nix develop` now reaches the CLI as it does on the step path; a shell that clears its environment (`nix-shell --pure`,
   `nix develop -i`) still gives the CLI the account's locale; `nix-shell --pure` keeps the TERM it passes on, and `nix develop -i`
   drops TERM, so the account's is set (round 4: `dumb` reads as none for TERM).
5. **Surface pins (NIT).** `tests/unit/shared/post-connect-opens-surfaces.test.ts`: the Remote sessions points, the known issue,
   the user guide and the Feature Guide each say that a failed or stopped command ends the tab with its status and what it
   printed, and each says the fish, csh and tcsh refusal (the known issue did not; it does now, with its way through).

### Class sweeps (how searched, each instance)

- Finding 1, the scl wording and form: `git grep -i "two lines|two joins|both joins|its own two"` over `src`, `tests`, `docs`
  and `CONTEXT.d`, then every `scl` statement in the surfaces: post-connect-shape.ts (comment), the real-shell file (header,
  stand-in comment, the quoted join's escape), `helper-protocol.md` (the opens paragraph), this fragment (round 2 item 1); the
  user texts say no more than "scl enable".
- Finding 2, forms the skip check misreads: a probe that calls `postCommandOpensRewrite` directly (Node, on the TypeScript file)
  over about 60 forms around a test: `&>`, `&>>`, `>/dev/null 2>&1`, `|&`, `|`, `$( )` with and without a `;`, backquotes, `(( ))`,
  `$(( ))`, `[[ ( ) ]]`, `{ }` and `( )` groups, `!`, no blanks round `&&`, tabs, CRLF, comments, `;` and a lone `&` at the
  list's level, a newline and a backslash after `&&` and `||`. Two further shapes failed open (above) and are rows.
- Finding 3, the "never argv" claim: `git grep` for "never an argument|never argv|not an argument" over the lane's files:
  the fragment (corrected), `session.ts` (`POST_CONNECT_OPENS_WRAPPER`'s comment, corrected), the test header (corrected);
  `helper-protocol.md` states the container step's command, which is not rewritten, and the other wrappers' comments are
  about the command, not a rewrite.
- Finding 4, the outright export of the account's variables: every `COLORTERM` in `src/main/remote-helper`, `session-helper`
  and `src/shared`: one start text (`opensCliStart`, fixed); the other places set them in the launch's own environment (the
  holder's), which the command's exports already override.
- Finding 5, a sentence on every surface: the three named plus the Feature Guide are pinned; the change entry and the tips
  library say it in their own words (the entry in `changelog.ts`, the tip at `tips-library.ts` "ends the tab with its status instead").

### Round 3 proof

Red then green, each in its own commits: `f35ee929d` red (31 rows: 15 launch, 16 reader), `a10ef35f2` and `d8a585210` green;
`97a3b2ac8` red (10 reader rows), `9ac45b45e` green; the surface pin (1 red: the known issue's fish sentence), the reason
pins (2 red) then their texts. The real-shell rows are CI-only and not run here.

Mutants applied by hand to the committed source and restored byte for byte (`git diff` empty after each):

| Mutant | Red |
|---|---|
| scl keeps the user's `--` | 5 rows (3 reader, 2 launch) |
| `&>` read as the end of a list | 6 reader rows |
| a continued newline ends the list | 5 reader rows |
| the brackets not counted | the `[[ $(a; b) = x ]]` row |
| `((` not read as a test | 2 reader rows |
| `grep`, `pgrep`, `getent`, `cmp` not read | 5 reader rows |
| a `{ }` group not counted | the brace-group row |
| the account's variables exported outright | 15 launch rows |
| a shell of the table carried on fish and csh | 17 rows (pair, route, saved-shape map) |
| the other login shell runs the opens wrapper itself | 7 pair rows |
| the launch does not refuse | 6 rows |
| a surface without "ends the tab with its status and what it printed" (each of 4) | its pin |
| the known issue without the fish, csh, tcsh sentence | its pin |

### Round 4: the recheck of round 3, folded in at the integration merge

Three findings, each fixed red first. The merge into the beta.39 aggregate was a plain merge (the lane already carried the aggregate at its
tip); the fixes are commits of the integration branch.

1. **TERM=dumb under `nix develop -i` (MINOR, a regression of round 3's finding 4).** bash gives itself `TERM=dumb` where its environment
   has none; `nix develop -i` drops TERM and the `sh` of a nix shell is bash, so the start's `[ -n "${TERM-}" ] || TERM=...` saw a value and
   handed `dumb` to the CLI (current Codex warns and asks to continue on it; a CLI loses its colours). TERM is now set with
   `case ${TERM-} in ''|dumb) TERM='xterm-256color' ;; esac` (`opensCliStart`); LANG and COLORTERM, which bash does not touch, keep the
   empty test. A `dumb` the user's own command exported is read as none too. Proof here, on bash 5.2 with a cleared environment: the old
   form gave `TERM=dumb`, the new `xterm-256color`; dash gave `xterm-256color` with both; a `TERM=screen` the command exported is kept.
   The launch rows went red first (`d7fe3bb5e`, 15 rows) and green (`1c8e3c0e7`). The stand-in `nix` of the real-shell file (CI only,
   host-quarantined, not run here) now drops TERM under `-i` and runs its command's `sh` as bash where the runner has bash, so its
   "clears its environment" row is red on the old form on a runner with bash; `nix-shell --pure` keeps TERM, as the real one does. The
   stand-in's old comment and the file header said both keep TERM; the header and the protocol document are corrected.
2. **The skip check, three forms still open (MINOR; open before round 3 too).** (a) A group whose closing brace carries a redirection:
   the brace was counted only as the sole word of its piece, so the `;` inside `{ command -v nix; } >/dev/null 2>&1 && nix develop` was
   read as the end of the list; it is counted whenever the piece starts with it. (b) A test behind `time`, `env`, `builtin` or `sudo`
   (`time [ -f x ] && bash`): the program a piece runs is read past those, and past `nohup`, `nice`, `ssh-agent` and `doas`, with the
   options `opensShell` reads (`programRun`). (c) `(( (x) > 1 ))`: `((` followed by more opening brackets is an arithmetic test.
   All three fail closed. Seventeen reader rows red first (`a7ed707d3`), green (`6b5d6e924`); the rows that must still be rewritten
   (a group with a redirection then a `;`, `time`, `env` or `sudo` before `make`, `builtin cd`, an arithmetic expansion with brackets)
   stay green. Class sweep: a probe over about 25 forms around the three (Node, on the TypeScript file) before and after.
3. **The pin file's header (NIT).** It said the tips library has no entry on a failed command ending the tab; `tip.terminal-only-ssh`
   carries the sentence ("ends the tab with its status instead"). The header is corrected and the first describe asserts the tip
   (`d4807b65d`).

Also folded in, comments and headers only (`ced1d1c19`): the comment on `plainTerminalLaunchOf` names `sudoAnswerFor` and the one case that
still throws (a Windows machine whose ssh shell the record does not read), and the test headers and notes that still said a login shell
outside the sh family keeps the usual path (route-plain-terminal, route-post-connect-cli, saved-shape-map, the NOT-YET list in the header
of the pty-manager route tests) say what it does now. Not changed: the comment before the folder-gate describe in pty-manager-route.test.ts
that calls a container "on the NOT-YET list" (a container lane's wording, not this lane's).

### Citations at the integration merge

This fragment cites no line. The line citations of other beta.39 fragments into files this PR changed (the cited lines of
`route.ts` moved +16 to +24, those of `session.ts` +106, the one of `index.ts` after the comment on `plainTerminalLaunchOf` +5, those of
`docs/USER_GUIDE.md` +15) were moved at the merged tree: the
two container fragments (`routeSshTab` :573, `routeOf` :589, the container's return :748, the route's `containerTargetOf` read :642,
`CONTAINER_REF_WHY` :782, `ContainerStart` :2059, `openContainerTab` :2417, `plainTerminalPty` :1635) and the Agent tools page 2 fragment
(`USER_GUIDE.md` :1256). `index.ts` :1177 and :1531 of the container fragments and `app-knowledge.ts` :232, :447 and :453 of the Agent tools
page 2 fragment did not move. The "were" lines of the Windows container fragment name earlier numbers on purpose, and no ADR from 054 on
cites a line. One citation that was already stale before this PR is left: `docs/remote/helper-protocol.md` section 15 cites
`session.ts:139`, now an import line, for the host account's variables of a helper tab's launch (a document, not a fragment).

### Known limits added

- The skip check's list of test programs is closed: `[`, `[[`, `test`, `command`, `type`, `which`, `hash`, `false`, `grep` and
  its kin, `pgrep`, `pidof`, `getent`, `cmp`, and `((` (read past `time`, `env`, `builtin`, `sudo` and the like). A program that fails
  with no word and is not on it still reads as a step.
- Fish, csh and tcsh refuse a shell of the table (no wrapper hands the CLI to the shell they open); it is the way through
  that the known issue gives (a login shell of the sh family for that user).
- The start text is in the process list (above); no secret may be added to it.
