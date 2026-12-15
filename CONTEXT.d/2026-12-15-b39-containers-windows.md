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
  (`scripts-windows.ts` :1635 `container`, its body :950): operation, engine,
  policy and name, each checked as the sh table checks them, the policy `plain`
  alone. The engine is found by name (`docker.exe`, `podman.exe`) in the
  absolute drive folders of `Path` and in Docker Desktop's own folder, never
  the current folder (:929), and run with no shell (:936). It prints the same
  `id`, `state`, `platform`, `sudo plain` and `end ok` lines, or `no-engine`,
  `no-container`, `cannot-start`. Measured length 2379 characters (2626 with a
  255 character name), under the 2900 budget.
- The exec is one fixed PowerShell wrapper (:1665 `WINDOWS_CONTAINER_EXEC`,
  form 2 always, because form 1 does not escape a double quote under Windows
  PowerShell 5.1) that starts `<engine>.exe exec -i <id> /bin/sh -c
  'IFS= read -r t; eval "$t"' aicc <values>` (:1646). The sh scripts do not fit
  a Windows command, so their text is the FIRST LINE of the exec's standard
  input (`stdinHead`, `host-scripts.ts` :99; written by `ssh-exec.ts` :830 and
  :1065), in the place the sudo password's line takes on a POSIX machine. The
  container's shell reads that one line byte by byte and runs it; the rest
  (the upload, the bridge frames) reaches the script untouched. Longest exec
  2243 characters.
- `container.ts`: `windowsHostOf` :445 and `containerWays` :454 pick the Windows
  ways (`via`) or the Mac's folders; `openContainer` :301 forces the policy
  `plain` on a Windows machine and makes no `sudoLine`; `provisionalRecord` :542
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
  (`ENGINE_FOLDERS_STEP`: the script is one text for every POSIX machine, and a
  Linux machine's execs carry no folders, so its facts must not find an engine
  its execs could not run), and before the engine in the container exec of a Mac
  only (`containerExecCommand`; `engineFolders`), as `env "PATH=..."`
  (`ENGINE_ENV_WORDS`: a program, so any login shell takes it, where a leading
  `PATH=... docker` is sh's own form). A Linux machine's facts and execs are
  both what they were. No text of a config, an entry or the machine is in
  either.

### Scope as shown (the matrix)

- Linux machine with Docker (x64 and arm64): SHOWN in CI, on the real engine
  (the e2e job's Linux legs, `tests/live/remote-container.live.ts`, which now
  also runs the frame in a real container, probe (g)).
- Mac with Docker Desktop: NOT SHOWN. No runner has an engine there. Proven by
  unit tests of the command forms, and by a CI-only run of the container script
  on a real `sh` against a stand-in engine in `$HOME/.docker/bin`
  (`container-script-sh.test.ts`; found there, not found in a folder off the
  list, the machine's own `PATH` first).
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
  exec carries it as `env "PATH=..."` on a Mac alone). It also feeds sudo's own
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
- The Mac's exec starts with `env "PATH=..."` (a program), not a `PATH=...`
  prefix that csh, tcsh and an older fish do not take.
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
