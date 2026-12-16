## 2026-12-15 -- CON39 PR 4: a container on a Windows machine, and the Mac's engine lookup (beta.39)

Lane CON39, PR 4 of 4, on top of the beta.39 aggregate at `843f6a9ee` (PR 2, the
container tab through the session helper, and the tmux-order fix). Branch
`feat/b39-containers-windows`. PR 3 (the Add container page and the lift of
`containerPostCommand`) is not started.

### What it does

A Windows machine with Docker Desktop (Linux containers) or podman now takes a
container tab through the session helper placed in the container, as a Linux
machine or a Mac does. The container side is PR 2's, unchanged. Host side, two
pieces: the facts script on the closed script list, and a fixed exec wrapper
around the closed list's scripts (a fixed spec of its own beside the list):

- The machine-side `container` script has a Windows row
  (`scripts-windows.ts` :1638 `container`, its body :950): operation, engine,
  policy and name, each checked as the sh table checks them, the policy `plain`
  alone. The engine is found by name (`docker.exe`, `podman.exe`) in the
  absolute drive folders of `Path` and in Docker Desktop's own folder, never
  the current folder (:929), and run with no shell (:936). It prints the same
  `id`, `state`, `platform`, `sudo plain` and `end ok` lines, or `no-engine`,
  `no-container`, `cannot-start`. Measured length 2379 characters (2626 with a
  255 character name), under the 2900 budget.
- The exec is one fixed PowerShell wrapper (:1668 `WINDOWS_CONTAINER_EXEC`,
  form 2 always, because form 1 does not escape a double quote under Windows
  PowerShell 5.1) that starts `<engine>.exe exec -i <id> /bin/sh -c
  'IFS= read -r t; eval "$t"' aicc <values>` (:1649 `WINDOWS_CONTAINER_FRAME`). The sh scripts do not fit
  a Windows command, so their text is the FIRST LINE of the exec's standard
  input (`stdinHead`, `host-scripts.ts` :116, in `hostScriptCommand` :100; written by `ssh-exec.ts` :830 and
  :1065), in the place the sudo password's line takes on a POSIX machine. The
  container's shell reads that one line byte by byte and runs it; the rest
  (the upload, the bridge frames) reaches the script untouched. Longest exec
  2243 characters.
- `container.ts`: `windowsHostOf` :448 and `containerWays` :458 pick the Windows
  ways (`via`) or the Mac's folders; `openContainer` :301 forces the policy
  `plain` on a Windows machine and makes no `sudoLine`; `provisionalRecord` :546
  strips the Windows machine's own fields from the record a tab launches from.
- `route.ts`: `windowsContainer` is gone from the NOT-YET list, `ROUTE_WHY`,
  `HELPER_ONLY_STEP`, the route's rule (was :677), `REMOTE_ROUTE_REASONS`,
  `REMOTE_ROUTE_STATES` (`remote-machines.ts`, were :133 and :248) and the
  update's map (`update-handover.ts`, was :59). A Windows machine with a
  container takes the container route; the tmux route stays before it.
  `containerPostCommand` still keeps the usual path for a config with a command
  of its own. Reasons kept as PR 2 made them.
- The Mac lookup: a Mac's non-login `sh -c` does not hold `/usr/local/bin` or
  `~/.docker/bin`, so the engine was read as No engine. `ENGINE_FOLDERS`
  (`scripts.ts` :101, five fixed folders) are appended after the machine's own
  `PATH` (:106 `ENGINE_PATH_WORDS`), as the first statement of the
  `container` script, behind a test that `uname -s` says Darwin
  (`ENGINE_FOLDERS_STEP` :126: the script is one text for every POSIX machine, and a
  Linux machine's execs carry no folders, so its facts must not find an engine
  its execs could not run), and before the engine in the container exec of a Mac
  only (`containerExecCommand`; `engineFolders`), as a head
  (`ENGINE_PATH_HEAD`, `scripts.ts` :118: `/bin/sh -c 'PATH="$PATH:..."; export PATH;
  exec "$@"' aicc ` before the sudo words and the engine). The account's login shell reads
  the exec line (ssh runs `$SHELL -c <line>`), and a single-quoted word is
  literal in sh, csh, tcsh and fish alike, so the line leaves the login shell
  only plain words (see "The recheck of this PR" for the two forms this
  replaced). A Linux machine's facts and execs are both what they were, and
  they agree while the record's saved `os` is current (see the stale-record gap
  under "What PR 4 leaves for later runs"). No text of a config, an entry or the
  machine is in either.

### Scope as shown (the matrix)

- Linux machine with Docker (x64 and arm64): SHOWN in CI, on the real engine
  (the e2e job's Linux legs, `tests/live/remote-container.live.ts`, which now
  also runs the frame in a real container, probe (g)).
- Mac with Docker Desktop: NOT SHOWN. No runner has an engine there. Proven by
  unit tests of the command forms, and by a CI-only run of the container script
  on a real `sh` against a stand-in engine in `$HOME/.docker/bin`
  (`container-script-sh.test.ts`; found there, not found in a folder off the
  list, the machine's own `PATH` first).
- A Mac whose account's login shell is csh or tcsh: NOT SHOWN on a Mac (no job
  runs `container-exec-head-sh.test.ts` there, and no csh or tcsh is on this
  PC). Proven by a text pin that the exec line leaves a login shell only plain
  words (any shell), and by the CI rows that run the line, whole, under each
  login shell whose row ran there: in run 49650004955 the rows that ran on the
  Linux legs were sh, dash, bash and the tcsh and csh login rows (37 tests each
  leg; the sshd step installs tcsh). ksh, zsh and fish get a row only where the
  runner has them, so fish rests on the text pin alone until the container
  post-command lane adds it. Not run by any job: the csh and tcsh of macOS
  itself.
- Windows machine with Docker Desktop (Linux containers): NOT SHOWN, for the
  same reason. Proven by unit tests of the command forms for each outer shell
  (cmd, Windows PowerShell, PowerShell 7, Git Bash), and by two CI-only runs:
  the real `powershell.exe` against a stand-in `docker.exe` compiled on the
  runner (`windows-container-real-ps.test.ts`), and the frame on a real `sh`
  (`windows-container-frame-sh.test.ts`). Local, ad hoc, before any commit: the
  facts script and the exec were run in Windows PowerShell 5.1 against a
  stand-in and printed the lines the tests pin (id, state, platform, `sudo
  plain`, `end ok`, exit 7 carried as `AICC-EXIT <nonce> 7`).
- A Windows container (Docker Desktop in Windows mode): refused, Not supported.
- The Feature Guide keeps a known issue for the two NOT SHOWN rows while they
  are not shown.

### Owner questions, the defaults taken

1. Add container built from approved parts only: PR 3, not this PR.
2. The engine's sudo: `sudo -n` first, then the saved sudo password read
   through, then the dialog. On a Windows machine there is no sudo at all: the
   policy is `plain`, and the saved password (which still arrives with the
   start's options) is used, sent and logged nowhere.
3. Nothing stays in a container between sessions: unchanged (PR 2's removal).
4. A container config's own command runs on the machine before the container
   step: PR 3 lifts `containerPostCommand`; until then a config with a command
   of its own keeps the usual SSH path, on every machine.

### Designs dropped

- The sh script text inside the PowerShell command (it busts the 2900
  characters), compressing it, a loader left on the host, PowerShell pumping
  standard input, and any change to the Rust helper (none: `helper/` is
  untouched, so the `helper` dispatch input is not needed).
- A second route reason for Windows: it is the container route.

### Red first

Every new test was seen red before the source line that turns it green.
Host side: red commit `532b30643` (50 to 55 tests across 13 files red), green
`eacc33bed`. User-facing surfaces: red `c69264d85` (20 tests across 4 files),
green in the commit after it. The CI-only tests cannot be run on the owner's
machine and are first run on the runners.

### What PR 4 leaves for later runs

- PR 3: the Add container page; `containerPostCommand` lifted (a container
  config's own command on the machine before the container step); the sudo
  dialog step; the editor's second write of the Runtime beside the entry
  (`mirrorRuntime`) goes with that lift, because a config with a command of its
  own still starts from its own runtime on the usual path. The list script of
  Add container is built in both tables, as the `container` script is: the sh
  table's and a Windows row in `scripts-windows.ts` (the engine found and run as
  the Windows `container` row does, no sudo on Windows, at most 500 rows); this
  PR adds none, because PR 3 runs after it.
- A real Docker Desktop on Windows and on a Mac: not shown by any job. A sudo
  that resets `PATH` may hide a Mac's engine from `sudo -n`: named, not shown.
- A stale record's Mac (known gap, owner: CON39 PR 3, the next run on this
  seam). The facts script decides Mac from the machine's live `uname -s`
  (`ENGINE_FOLDERS_STEP`); the exec decides from the record's saved `os`
  (`containerWays`, `host.os === 'Darwin'`). They agree while the saved `os` is
  current. If the machine at that address has become a Mac and the record still
  says another system, the facts find the engine in the Mac's folders and the
  exec, which carries none, fails with the old 127 and a generic start error.
  The saved `os` is what the machine's probe read when it was added; whether a
  Check reads it again was not established in this run, and an Add does. Not
  fixed here: the small fixes are not small. Putting the folders on every POSIX exec changes every Linux
  machine's exec (their pins, and the "a Linux machine's execs are what they
  were" property the first review asked for), and making the facts script print
  the live fact for the exec to read changes the fixed `container` text, its
  parser in two call sites, the Windows table's parity and a CI-only script
  test that cannot be run on the owner's machine. PR 3 reads the machine's
  system again for its list script and can carry the live fact then.
- macOS's own csh and tcsh: macOS ships tcsh as both /bin/tcsh and /bin/csh,
  and no job runs the login-shell rows on a Mac. The Linux tcsh and csh rows ran
  green in run 49650004955, so they show the head's text passes a tcsh (no longer
  a condition); the Mac's own tcsh is run by no row.

### ADR-009 note

Security-sensitive paths this PR touches, listed for the reviewer, each as what
the code does:

- PTY and remote launch construction: the Windows exec wrapper and the container
  exec's lines are built from closed lists only (the engine pair, a 64 hex id,
  fixed script names, values checked against their own patterns before ssh
  starts). The sh script's text is never in a command line: it is one of the
  fixed scripts, written as the first line of the exec's input, and what follows
  it is data. The image, the container's name and any config text are in no exec
  line.
- Credential code: a Windows machine has no sudo, so a saved sudo password is
  not used, not sent and not logged there (it still arrives with the start's
  options; the policy is `plain`, `sudoLine` is never made, and the exec guard
  throws on any other policy). Elsewhere nothing changed.
- New helper runs: the facts script and the exec wrapper run the engine through
  .NET's process start with no shell; the engine is found by name in absolute
  drive folders only.
- The Mac's folder list is appended after the machine's own `PATH` and holds no
  user text (the facts script adds it only where `uname -s` says Darwin; the
  exec carries it as a single-quoted `/bin/sh` head on a Mac alone). It also feeds sudo's own
  lookup of the engine, on a machine whose sudo keeps the caller's `PATH`
  (macOS's default sudoers sets no `secure_path`): where the machine's own
  `PATH` holds no engine, a program named like it in `/opt/homebrew/bin` (often
  owned by another admin account), `/opt/podman/bin` or `~/.docker/bin` would run
  as root under an entry that says sudo. Owed to the pre-stable round: resolve
  the engine to an absolute path before a sudo call and refuse one that root
  does not own (threat model 3.4).

Betas skip the adversarial pass (ADR-009): none was run.

### The independent review of this PR, and what was done

Ten points, all fixed in a round of new commits (tests red first, then the code):

- The `container` facts script found an engine in the Mac's folders on a Linux
  machine too, while a Linux machine's execs carry no folders (a start would
  fail with a 127 and a generic error, where the facts should have said No
  engine). The folders are now put on PATH only where `uname -s` says Darwin
  (`ENGINE_FOLDERS_STEP`); a machine with no uname on its PATH is not read as a
  Mac. Run on a real `sh` with a stand-in uname (CI-only case).
- NIT 10 moved the Mac's exec from a leading `PATH=... docker` (sh's own form)
  to `env "PATH=..."`. The recheck found that this is only partly fixed: see
  "The recheck of this PR" below.
- The sudo lookup of the engine through the same folder list is named in the
  ADR-009 note above and in threat model 3.4, for the pre-stable round.
- The budget and ASCII checks now cover every script a container tab runs
  (files, standin, wlsock, unsession, reads, field, tools, memory, cliread
  besides the twelve before), and a script added later must be named in the
  samples or in the machine's own list. All fit: files is the longest, about
  2.8 thousand of the 2900 characters.
- A state the engine cannot read is `no-container` on a Windows machine, as on
  the sh table (it read as Stopped before).
- No engine on a Windows machine no longer blames its sudo (the policy asked,
  not the entry's tick, picks the words); the Windows machine's table is read
  from the machine's one definition (`scriptHostOf`).
- The user-facing wording: the saved sudo password is "never used or sent" on a
  Windows machine (it still arrives with the start's options, so "never read"
  overstated it); the sudo tip no longer says the command runs in the
  container's shell (it keeps the usual SSH path for now, as the route says);
  Docker Desktop's folder is the machine's Program Files; the exec wrapper is a
  fixed wrapper around the closed list's scripts, not on the list; the error
  for a container asked of the Windows table says what is wrong.

### The recheck of this PR, and what was done

The Opus recheck found no BLOCKER and no MAJOR, and two points (1 MINOR, 1 NIT),
settled in the merge into the beta.39 aggregate:

- MINOR: NIT 10's fix (`env "PATH=$PATH:..."`) was only partly a fix, and the
  docs said it was a whole one ("any login shell takes it"). ssh runs the exec
  line as `$SHELL -c <line>`, so the account's own login shell expands the
  double-quoted `$PATH` before `env` runs. The sh family and fish 3.0 or later
  take it. csh and tcsh read `$PATH:` followed by `/` as a variable with a
  modifier and stop (Bad : modifier in $); PowerShell and nu read `$PATH` as
  their own variable. So a Mac whose account uses one of those still failed
  every container exec, as it did with the first `PATH=... docker` form. Not
  run here: no csh or tcsh is on this PC, so that failure rests on the shells'
  documented rule and on the line's text, not on a run. The fix does not depend
  on it: the PATH change moved into a single-quoted `/bin/sh` head
  (`ENGINE_PATH_HEAD`, placed before the sudo words and the engine, the shape
  of `SUDO_STDIN_HEAD`), so the login shell reads nothing but plain words,
  in the sh family, csh, tcsh and fish (protocol section 4). The other choice, refusing a csh or tcsh machine with a named
  state, needs the exec to know the login shell, a new reason and state and rows
  for them; the fix swaps one constant for another and adds no state, so it
  keeps fewer parts. Red first (`e309fc64f`, 6 tests red; the text pin names
  the `$` and the quote in the old line), green `4fc2ec3f2`. The pin is not a
  list of shells: for every engine and every way the engine is run, the line
  outside its single-quoted words holds none of the characters a login shell
  reads as syntax (a dollar sign, a double quote, a backtick, a backslash, and
  the marks ! * ? [ ] { } ( ) < > | & ; ~ # % ^ =). `container-exec-head-sh.test.ts` (CI only) also runs the line,
  whole, under each login shell the runner has, plain, under `sudo -n` and under
  the saved-password way. In run 49650004955 the rows that ran on the Linux legs
  were sh, dash, bash and the tcsh and csh login rows (37 tests each leg); ksh,
  zsh and fish get a row only where the runner has them, so fish rests on the
  text pin alone until the container post-command lane adds it. The sshd step of
  the Linux e2e legs installs tcsh for it (`40640db6c`). Run ad hoc
  here, once, outside the repo: the head under bash, dash and sh against a
  stand-in engine (the engine got the machine's PATH with the five folders
  after it, and the stream whole). The protocol, ADR-054 point 5, threat model
  3.4 and the comments in the code now say which shells the old form did and did
  not cover.
- NIT: ADR-054 point 5 said a Linux machine's facts and execs "cannot
  disagree". They can: the facts say Mac from the live `uname -s`, the exec from
  the record's saved `os`. The ADR now says they agree while the saved `os` is
  current, and the stale case is in "What PR 4 leaves for later runs" as a known
  gap with its owner. Not fixed in code, for the reasons given there.
