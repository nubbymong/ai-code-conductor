# ADR-054: A container is an entry under its machine; a config names "machine > container"

- Status: Accepted (2.1.3-beta.39, lane CON39, PR 1), amended in PR 2 and PR 4
  (the last two sections). The four questions the brief left open took its stated
  defaults (below); PR 2 built two of them differently from the default as
  stated, and says which.
- Date: 2026-12-15
- Related: ADR-053 is the last ADR on the beta.38 aggregate at this lane's
  base, so this is 054; another lane may take the number first, in which case
  this file is renumbered when that merge lands. The machine record
  (`src/main/remote-helper/machines.ts`); the update's move (the beta.38
  upgrade migration, `src/main/upgrade/`); ADR-009 (the lane's fragment has
  the note).

## Context

A container was a set of fields on each saved SSH config: the engine, its
name, the mode, sudo, the shell, a folder. Two configs that name one
container each held a copy, and the copies drifted. The machine, which the
session helper is installed on and which the Machines page lists, knew
nothing of the containers on it. The next steps (a container tab that goes
through the session helper, an Add container on the Machines page, Windows
with Docker Desktop) all need the machine to say which containers it has.

## Decision

1. **An entry on the machine's record.** `RemoteMachineRecord.containers`
   holds one entry per container the user runs sessions in:
   name (the key, the one name rule every container command is built from),
   engine (docker or podman), sudo (the engine needs it on this machine),
   mode (join: run in it while it runs; start: start it when stopped, then
   join), shell (bash or sh), image (shown only) and when it was added.
   Nothing else: no container id (ids change when a container is
   re-created; an id is read fresh at each start), no folder (a folder
   belongs to the config that starts there), no secret. The reader is
   strict (`src/shared/container-entries.ts`): an entry that does not read
   is dropped and logged by its position, never guessed, and a field an
   entry does not hold drops the whole entry. At most 100 entries a
   machine. A Check, which rebuilds the record from a probe, keeps them as
   it keeps the user's name for the machine.
2. **A config names "machine > container".** The new
   `sshConfig.containerRef` is the container's name under the machine the
   config's address names. The config holds no container fields of its own
   once it has one. The readers of a saved SSH block read the field (the
   type, the launch binding, the update handover, the route, the badge, the
   sign-in config pick, the partner's plain block, the renderer's
   carriers), but for the three the container tab takes (the detached
   destination identity, the End-remote exec target, the SSH flow overlay's
   persistence gate; named in the lane's running log). The route and the badge
   read it through one reader (the name as written, nothing trimmed, at most
   255 characters). A config that has it never runs on the machine itself by
   being read as a plain one: the usual SSH path starts nothing for it.
   This build writes no config with it; the container tab through the
   session helper (the helper runs inside the container and leaves no
   session file behind it) is the next step and writes it.
3. **The update writes the entries; it touches nothing.** The old-data
   reader's output goes through one field map (`containerMap`): the
   structured runtime, the 2.1.2 docker or podman exec post-command, and
   the config's engine, mode, sudo and shell, grouped by machine and
   container name. A machine added in the update's move gets its entries in
   the same step as its record, a machine added later from a config gets
   the entries of every saved config that reaches it, and a computer whose mark is beta.38's gets one silent
   pass for the machines already added (the mark gains a `containers`
   flag, written only once the entries are on the disk, so a failed write
   leaves the pass to run again). It writes records only: no ssh, no exec,
   nothing placed or started in a container, no entry written over one the
   machine has. Nothing is ever added from what an engine lists. Two configs
   that name one container with other settings give one entry the pass never
   writes over, so it is one both can run on: the engine is the first
   config's by id (two engines cannot be merged), and sudo, start and sh are
   kept where either config has them. The others read through it, one log
   line for each that differs.
4. **One save door.** `machines:remote:saveContainer`, from the app window
   only, takes exactly the machine's id, the container's name and its engine,
   mode, sudo and shell, and writes the machine's record. Any other field or
   a value outside its set is refused whole, before the machine list is
   asked, and again by the list.
5. **The picker's rows are one pure function** over the machines answer
   (`pickerRows`): each machine, then its containers under it as "machine >
   container", a running or stopped state only where the app already knows it
   from its last list or start, never polled.
6. **Today's editor keeps working.** Where the config's machine keeps the
   entry, the Runtime section shows the entry's four settings and a save
   writes what changed to the entry (through the door, before the config)
   and to the config's own runtime, which every tab still starts from until
   it runs through the helper; a setting the user did not touch stays as the
   config had it, and its saved sudo password is kept whatever the entry
   says. Where the machine is added and keeps no entry for the container
   named (a config made or renamed after the update), the save makes the
   entry through the same door. A change the door refuses holds the save (a
   change the entry did not take is not half saved); a make it refuses (a
   machine that keeps its 100 already) lets the config save as it always did,
   since the launch reads the config's own runtime.

## Defaults taken for the brief's four open questions

- Add container is built from the approved parts and a canvas mockup comes
  with its own PR (PR 3).
- The engine's sudo: no new stored secret. `sudo -n`, else the config's saved
  sudo password read through, else the sign-in dialog. (PR 2 built the first
  two steps; the sign-in dialog step is not built, see the amendment.)
- Nothing stays in a container between sessions.
- A container config's own post-connect command runs on the machine before
  the container step. (PR 2 did not build this reading; a config with such a
  command kept the usual path in PR 2, and runs on the machine first from lane CPC39: see the CPC39 amendment.)

## Designs dropped

- An entry per config (the copies that drifted), and an entry carrying a
  container id, a folder or a secret.
- Adding entries from what `docker ps` lists: nothing is added that the user
  did not name.
- Giving a machine only the entries of the config being added: every saved
  config that reaches the machine contributes, by one rule.
- Mirroring the entry's settings into every config's own runtime: a second
  home for the same field. Only the config being edited takes what its user
  changed, and only while its launch reads that runtime; the container tab
  through the helper (PR 2) reads the entry, and the mirror goes once no tab
  starts from the runtime (PR 4: a Windows machine's container still does).

## Consequences

- Until a container tab on every machine goes through the session helper, a
  container tab on a Windows machine still starts on the usual SSH path from
  the config's own runtime, so the editor writes a changed setting to both the
  entry and that runtime. PR 2 makes the launch read the entry on a Linux
  machine or a Mac; the second write goes in PR 4, with the Windows lift.
  A config that names the same container with settings other than the
  entry's shows the entry's in the editor and keeps its own until its user
  changes one.
- An entry the user changed is never written over by the update, and an
  older config is never rewritten: its fields stay readable.
- The mark's `containers` flag is the first change to the beta.38 mark's
  shape; a reader that does not know it ignores it.

## Amendment: the container tab through the session helper (PR 2)

A config that runs in a container (a `containerRef`, a Runtime, or a typed
docker or podman exec line) starts through the session helper on a Linux
machine or a Mac, in a Linux container. Decisions:

1. **One way in.** The helper is placed in the container for the tab and
   removed with its last tab (nothing of the app stays in a container
   between sessions). A tab's shell is the container's own login shell, and
   when it ends the tab ends; the entering step and the "back on the
   machine" line are gone. Every exec is a fixed script through the engine's
   own exec by the container's id, read fresh at each start by the machine's
   `container` script (the id is never saved).
2. **The engine's sudo (question 2).** Built: the user's own rights, then
   `sudo -n`, then the config's saved sudo password. Each way is chosen by
   the container being found under it (never by the engine answering: podman
   keeps one store for the user and another for root, so an entry that says
   sudo never reads the user's own). The password is read by the machine's
   shell from the exec's first input line (`IFS= read -r`), handed to an
   auth-only `sudo -S -v`, and the exec runs under `sudo -n` of the same
   shell (host-scripts.ts SUDO_STDIN_HEAD); the container reads only the
   stream after that line. The ticket a sudo with no terminal makes is keyed
   on the process that asked, so the head's script ends `; exit $?`: a last
   command is run in place of the shell by dash and by bash 5.1 and later,
   which would put the `sudo -n` under another parent. The head is run on
   each real shell by `container-exec-head-sh.test.ts` and on a real sudo by
   the live sudo row of the e2e job (the account kept from the engine, the
   engine run under the saved password). **Not built: the sign-in dialog
   step.** That dialog answers an ssh prompt only; a sudo prompt would need a
   channel and a screen of its own, which belong with the Add container page
   (PR 3). A container whose engine needs sudo, with no saved password or one
   the machine's sudo refuses, says "Needs sudo password" with Edit config
   (the config is what mends it), and a sudo that keeps no ticket between two
   commands says "No engine" in words that name it. Owner decision owed:
   build the dialog step in PR 3, or accept the saved password.
3. **The post-connect command (question 4).** Not built as the default
   states, and the config is held instead: a config that reads its container
   from its Runtime and has a command of its own keeps the usual path
   (`containerPostCommand`, a NOT-YET reason), where 2.1.2 ran the command on
   the machine and then the container step, so no saved config changes what it
   does. Running it on the machine first needs config text run on the machine outside the closed list of fixed scripts (a new shape of command construction, with its own review) and a tab with two phases, a short machine session and then the container's, because the helper in a container has no machine session of its own; both belong in a later PR (built in lane CPC39: see the CPC39 amendment). A
   config that names its container by `containerRef` (nothing writes one yet)
   runs its command in the container's login shell, before the program. A
   docker or podman exec line in the command is the way in and is not run.
   Owner decision owed: keep the hold, or have a later PR build the
   machine-first reading.
4. **The route reads the entry the update wrote.** `containerTargetOf` and the
   update's field map (`containerMap`) read a config through one rule
   (`containerOf`, `entryOf`), including a docker line beside a Runtime saved
   as host: it is an entry, and its line is consumed.
5. **Where the editor's mirror stays.** The Runtime section still writes the
   config's own runtime beside the entry, because a container tab on a
   Windows machine reads it; PR 4 removes the second write. (PR 4 did not:
   see the PR 4 amendment, point 4.)
6. **The old End.** A tab the session helper runs has no target for the old
   End-remote exec (the config's runtime and saved sudo password would run a
   second way into the container by name); closing the tab lets go of its
   container (`pty-handlers.ts`, gated by `isRemoteHelperTab`). A tab on the
   usual path keeps it.
7. **What a start may cost a Check and a Remove.** A Check answers first and
   sweeps a machine's containers after; a Remove waits for the sweep for at
   most 90 s. An unreadable `list` while the helper is there leaves the
   folder to the next sweep and removes nothing.
8. **What was not done, named.** The entry's shell (bash or sh) is honoured
   as sh or the container user's login shell only: a container's probe reads
   the login shell and nothing else, and a lookup of bash would change the
   shared probe script; saving the shell a start found on the entry is
   PR 3's detection. An entry is keyed by its name alone, so two configs
   naming one podman container, one in the user's store and one in root's,
   share one entry with sudo on. A program update is refused for a tab in a container (the
   program is the container's to install). Scope as shown: the app's own tests
   run a Linux machine with Docker (x64 and arm64); a Mac with Docker Desktop,
   podman, and a Windows machine are built the same way or not built, and are
   not shown.

## Amendment: a container on a Windows machine, and the Mac's engine lookup (PR 4)

A config that runs in a container on a Windows machine with Docker Desktop
(Linux containers) starts through the session helper, as on any machine.
Decisions:

1. **The route.** `windowsContainer` is off the NOT-YET list and out of the
   route's reasons, its states and the update's map; a Windows machine with a
   container takes the container route. The tmux route stays before it (a
   Windows machine has none to take). `containerPostCommand` still kept the usual path for a config with a command of its own (see the CPC39 amendment, which removes it).
2. **No sudo on Windows (question 2, on Windows).** The facts script takes the
   policy `plain` alone and the exec wrapper no password: a saved sudo password
   is not used, not sent and not logged for a Windows machine (it still arrives
   with the start's options; no command, input or log of this path holds it), and a config's
   `sudo` tick is not acted on there. A Windows container is refused as
   Not supported.
3. **One frame, not the script text in the command.** The sh scripts do not fit
   a Windows command (2900 characters), so the exec is a small fixed PowerShell
   wrapper (form 2, always) that starts `<engine>.exe exec -i <id> /bin/sh -c
   'IFS= read -r t; eval "$t"' aicc <values>`, and the app writes the sh
   script's text as the first line of the exec's input, in the place the sudo
   password's line takes on a POSIX machine. Designs dropped: the text embedded
   in PowerShell (it busts the budget), compressing it, a loader script left on
   the host, PowerShell pumping standard input, and a change to the Rust
   helper. The container side is PR 2's, unchanged.
4. **The editor's mirror stays (not built, named).** PR 4 does not remove the
   Runtime section's second write: a config with a command of its own beside a
   Runtime still starts on the usual path from its own runtime
   (`containerPostCommand`). It went with lane CPC39 (see the CPC39 amendment).
5. **The Mac's engine lookup.** A Mac's non-login `sh -c` PATH has neither
   `/usr/local/bin` nor `~/.docker/bin`, so the `container` script and the Mac's
   container exec put a fixed list of install folders (`ENGINE_FOLDERS`) after
   the machine's own PATH. No text of a config, an entry or the machine is in
   the line. The `container` script is one text for every POSIX machine, so
   the facts script adds the folders only where uname says Darwin (a test in
   the script), and the exec carries them on a Mac alone as a head,
   `/bin/sh -c 'PATH="$PATH:..."; export PATH; exec "$@"'`, one single-quoted
   word that the account's login shell passes through unchanged (ssh runs the
   line as `$SHELL -c <line>`; `env "PATH=$PATH:..."` was tried and is not used:
   csh and tcsh read `$PATH:/` as a variable with a modifier and stop, and
   PowerShell and nu read `$PATH` as their own). A Linux machine's facts and
   execs are both what they were, and they agree while the machine record's
   saved system is current: both say Mac only for Darwin, the facts from the live
   `uname -s` and the exec from the record's `os`. If that record is stale (the
   machine at the address is now a Mac and the record says another system) the
   facts find the engine in the Mac's folders and the exec carries none, and the old 127 shows up again: a known gap, closed by lane CPC39 (see the CPC39 amendment: the exec follows the live fact). The list also feeds sudo's own lookup
   of the engine on a machine whose sudo keeps the caller's PATH (named in the
   threat model, 3.4, for the pre-stable round).
6. **Scope as shown.** A Linux machine with Docker is run in CI on a real
   engine (x64 and arm64). A Mac with Docker Desktop and a Windows machine with
   Docker Desktop are NOT shown: no runner has an engine there. They are proven
   by unit tests of the command forms, by CI-only runs of the real Windows
   PowerShell and of a real `sh` against stand-in engines, and by the frame in a
   real container on the Linux leg. The Feature Guide keeps a known issue for
   them while they are not shown.

## Amendment: a container config's own command runs on the machine first (lane CPC39)

2.1.3-beta.39. A container config's own After connecting command, which 2.1.2 ran on the machine before the container
step, runs on the machine first again, as a one-shot step session of its own through the session helper, and the tab
enters the container only when the step ends with exit status 0. `containerPostCommand` is gone (the NOT-YET list holds
three reasons: `password`, `postCommandOpens`, `postCommandShell`); `containerCommandFailed` takes its place as the
refusal of a start whose step did not succeed (state Command failed, action Retry). Decisions:

1. **One step, two phases.** The container tab starts a nested one-shot session on the MACHINE (the machine's own record,
   kind `away`, the machine's own login shell, anchored only where logind ends a login's processes, no plan, no account,
   no sudo answer, no container), forwards its output to the tab, its typing, size and close to it, and reads its end:
   only exit status 0 lets the container's start go on. A status, Ctrl-C (130), an exit frame with no status
   (`NO_EXIT_CODE`, never read as 0) and a lost link all fail closed, with the words of how it ended in the log and on
   the tab, and nothing is started in the container. A step that never started ends the tab with the notice of its own
   start, with no refusal added.
2. **The failed command (owner question 1, default built).** The tab says Command failed, with Retry; the step's output
   stays above; there is no machine shell. A command that can fail for a harmless reason ends with `; true`.
3. **A sudo in the command (question 2, default built).** It asks in the terminal. The saved sudo password is the
   container engine's alone, read as the first line of the engine exec's input; the step has no token, no askpass and no
   sudo variable (a test reads the step's launch for them). No tab state is added; the Feature Guide keeps a known issue
   with its workaround.
4. **A `containerRef` config (question 3, default built).** Its command runs on the machine too, as any container
   config's does; a docker or podman exec line in it stays the way in and is not run.
5. **Exports of the step (question 4, default built).** What the command exports is not carried into the engine's
   execs: the engine is started by the app's own fixed wrapper, so exports of the step are not carried into the engine (a
   `DOCKER_HOST`, say). A known issue names the workaround: set it where a command the app runs over ssh reads it (`.zshenv`
   for zsh; for bash, `.bashrc` above the line that returns early when the shell is not interactive, which the Debian and
   Ubuntu default has; a login-only file is not read there). A machine whose login shell is sh, dash, ksh or mksh reads no
   start-up file for a command run over ssh: there use the machine's own environment (`/etc/environment` on a Linux machine,
   or `~/.ssh/environment` where sshd permits it). On a
   Windows machine no profile is read either (the engine's command is `powershell.exe -NoProfile ...`, in the environment the
   ssh sign-in gives it): set it as a user environment variable on that machine (setx, or System Properties). With Needs sudo
   on, sudo drops these variables unless the machine's sudoers keeps them. The engine alone can also be chosen by a Docker
   context made the default on that machine (`docker context create`, then `docker context use`; both with `sudo` where Needs
   sudo is on), in any login shell, while neither `DOCKER_HOST` nor `DOCKER_CONTEXT` is set; Docker Desktop can put its own
   context back when it starts, so there the variable is the place. Podman's own is `podman system connection default`; on a
   Linux machine it also needs `remote = true` under `[engine]` in `containers.conf`, as Podman otherwise runs on that machine.
6. **A command that opens a shell, or ends with `exit 0` (question 5, default built).** The step is the tab until it
   ends, and the container opens when it ends with 0. `postCommandOpens` does not apply to a container step (the usual
   path starts a CLI inside that shell; there is no CLI in the step).
7. **The Windows forms.** The step takes the post-connect command's own Windows forms and ends with the command's status:
   cmd.exe's one line, its file for a command that holds a percent sign (emptied once it ran), Windows PowerShell's and
   PowerShell 7's encoded script, Git Bash's wrapper. `/d` keeps cmd.exe's AutoRun out of the step. A machine tab's own plain and CLI
   lines (and 2.1.2's typed line) run without `/d`, so AutoRun ran there first: on a Windows machine whose AutoRun sets
   something the command needs (a PATH entry, `DOCKER_HOST`), a container config's step does not get it. The behaviour follows
   the plan's form; the known issue (A container config's command on the machine) names it, with its workaround.
8. **The Mac's engine folders follow the live fact.** The `container` script prints one more fixed fact, `mac` (from
   its own `uname -s` test, 1 only on Darwin; a Windows machine's table says 0), the reader takes it strictly, and a
   Mac's execs carry the engine's folders from it at a start and at a Check's sweep, never from the saved system. The known
   gap of PR 4 (a stale record that says another system) is closed.
9. **Scope as shown.** The step's fixed texts run on real shells in CI (sh, dash, bash, ksh and zsh on the Linux and Mac
   legs, which install zsh, fish and ksh; cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash on the Windows unit parts)
   and through the real helper on each Windows shell in the Windows legs' live file; the upgrade spec shows the order
   (command, then container) and a failing command on every leg. NOT shown: fish and csh as login shells of a machine
   (they kept `postCommandShell`, lifted since by LEG39 PR 2: the step runs in fish and the csh family by a wrapper each), and a real engine on a Mac or a Windows machine.
10. **What the step ends (review round 1).** When the step's shell exits, the holder ends what is left in the step's session
    (a hang-up, then a kill; on Windows the job object). A process the command left running in the background (a
    port-forward, a tunnel) does not live on into the container's phase, where 2.1.2's machine shell stayed around the
    container for the whole session. The known issue says so, with the workaround (start such a process as a service, or
    with the tool's own detach). The status of a step that ended with `-1` is either a lost link or a status the holder could
    not read (the holder reports `-1` for both), so the tab's words name both causes; both fail closed.
