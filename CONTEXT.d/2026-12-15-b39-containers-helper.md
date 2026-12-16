## 2026-12-15 -- CON39 PR 2: a container tab runs through the session helper (beta.39)

Lane CON39, PR 2 of 4, on top of PR 1 (the entry under its machine). A
config that runs in a container (a name saved under its machine, a Runtime,
or a typed docker or podman exec line) now starts through the session helper,
placed in the container for the tab and removed when the last tab in it ends.
Linux and Mac machines, Linux containers. Branch
`feat/b39-containers-helper`, base `e0bfbe344`. PR 3 (the Add container page)
and PR 4 (a Windows machine, Docker Desktop) are not started.

### Probes first (one commit, before any product code)

`tests/live/remote-container.live.ts`, run by the dispatch-only remote helper
e2e job on both Linux legs (new steps in `.github/workflows/ci.yml`: a running
alpine container and a stopped one made for it). Run 49504329451 at
`133302f2d`, both Linux legs green, 7 of 7:

- (f) machine-side facts by id (name to id, state, system, image arch), a
  running and a stopped container, and a name no engine knows has no id.
- (a) the fixed probe and install scripts run through `<engine> exec -i <id>`;
  the placed helper passes its self-test in the container's `~/.aicc` (0700).
- (b) 1 MB through exec both ways intact.
- (c) the holder outlives the exec that started it and an ssh drop; a new
  exec attaches again.
- (d) after the last session, `list` shows none and `remove` leaves no
  folder.
- (e) the seconds a start takes, with placing, as the job printed them:
  linux-x64 running 1.1, stopped-then-started 1.4 (helper 1733344 bytes);
  linux-arm64 running 1.5, stopped-then-started 1.7 (helper 1577176 bytes).

### The route

- `containerTargetOf` (`src/main/remote-helper/container-target.ts` :68): the
  container a saved shape names, read once: a `containerRef` is the machine's
  entry by name (not there: Not found; unreadable: containerUnread), a
  Runtime container is the machine's entry of that name else an entry made
  from the Runtime, and a docker or podman exec line is read only when the
  config has no Runtime and is the way in, not a command (never run).
- `routeSshTab` (`route.ts` :539; its rules are `routeOf` :555, the container's
  return :707): a container tab is `via helper`, kind away
  (SSH Persistent CLI tab: `noReattach`), after the machine's own checks
  (added, checked, helper, password) and after the tmux return (a container
  config under a tmux standing is attached to on its machine first: see "The
  merge into the beta.39 aggregate"), before the logind rules (the machine's
  login shell is not the tab's). A Windows machine's container stayed on the
  NOT-YET list as `windowsContainer` in PR 2 (PR 4 lifted it and took its rule,
  its `ROUTE_WHY` text and its lift line out: see its fragment). The machine's own helper hash mismatch (`otherHelper`)
  does not hold a container tab: it uses a helper placed in the container.
- Four new reasons, each in `REMOTE_ROUTE_STATES` with existing actions only:
  containerStopped (Stopped, Retry), containerNotFound (Not found, Edit
  config), containerNotSupported (Not supported, none), containerNoEngine (No
  engine, Check). `container` the reason is gone; `containerUnread` stays.
- A partner terminal beside a container tab stays on the machine (its block
  names no container). A sign-in tab for a config that runs in a container
  signs in on the machine itself.

### The start

- `openContainer` (`container.ts` :304): one lock for each container, one
  machine-side read (the `container` script, `scripts.ts` :957), the engine's
  state (a container the entry only joins is not started; one it starts is),
  the container's own probe, the helper placed (install, hash against the
  manifest, commit, version, self-test; a hash mismatch discards it) or the
  one there used, a derived record for the tab (`containerDidOf` :104: the
  hash of the host's id and the name; the container's own system, home,
  shell, PATH, CLI paths; never saved), and a release the tab calls at its end.
- The exec seam: `containerExecCommand` (`host-scripts.ts` :79) wraps a fixed
  script as `[sudo ]<engine> exec -i <id> /bin/sh -c '<script>' aicc <values>`;
  the id is 64 hex the machine gave at that start, never a name or an image
  (`ssh-exec.ts` writes the password line first for the `stdin` policy).
- `session.ts` `ContainerStart` :1807 and `openContainerTab` :2165: the tab
  opens its container first, then runs from the container's own record; the
  launch is made again from it (`rebuild`). A refusal says its state on the tab
  and in a route note, and starts nothing (`NothingStartedError`).
  `index.ts` `containerStartOf` :1519; the Terminal-only path is in
  `plainTerminalPty` :1618. Container tabs skip the host's account choice,
  review-on-machine, journal carry and the sweep of earlier helpers.
- Removal: `tabEnded` (`container.ts` :411). When the last tab ends: `list`
  until none (1 s polls, 20 s at most), then `remove`. A container stopped or
  silent then is named as left (`leftoverContainers` :160, in memory), and
  `sweepContainers` :492 runs at a machine's Check and Remove
  (`remote-machines-handlers.ts` :116, :491, :621), the same `list` then
  `remove`, never failing the action.

### sudo

The engine's sudo is the machine's. `sudoPolicyOf` (`container.ts`): plain
when the entry says no sudo; else the machine's script tries the user's own
rights, then `sudo -n`, then (saved password fits) the saved password, so an
entry that says sudo never refuses a config that ran without it. Each way is
chosen by the container being FOUND under it (`inspect`), never by the engine
answering `ps` (podman keeps one store for the user and another for root: its
`ps` answers for the user either way, so a root container was never found,
and with sudo on the entry the user's own store is not tried at all). The
reads after that are by the container's id, not its name (a container made
again under the name between two reads never gives facts of two), and a
`start` is by that id.

The password goes as the FIRST line of the exec's input. The exec is wrapped by
one fixed head (`SUDO_STDIN_HEAD`, `host-scripts.ts`): a `/bin/sh -c` on the
machine that reads that line itself (`IFS= read -r`: blanks at either end are
the password's), gives it to `sudo -S -v` (authentication only, no engine),
unsets it, and runs the engine under `sudo -n`; the container reads only the
stream after that line. The `-v` and the `-n` are children of the same shell,
which is what the sudo ticket of a process with no terminal is keyed on (ssh
runs `-T`: the ticket is keyed on the parent). The head's script therefore ends
`; exit $?`: dash and bash 5.1 and later run the last command of a `-c` string
in place of the shell, which would put the `sudo -n` under another parent, where
the ticket is not. The head is run on this system's real sh, dash and bash by
`container-exec-head-sh.test.ts` (a stand-in sudo whose ticket is keyed on its
parent), and on a real sudo by the live sudo row below. A machine whose sudo
keeps no ticket (`timestamp_timeout=0`) is told apart by the machine-side
script (`no-ticket`) and the tab says No engine, in words that name it.

The machine-side `container` script (`scripts.ts`) says why no way found the
container, in one word: `no-engine` (the engine, or sudo for an entry that says
sudo, is not installed; an entry that says no sudo and its user cannot run the
engine; the daemon is down), `no-container` (a way that works does not hold
it), `no-sudo` (the entry says sudo and the machine's sudo took no password:
none saved, or the saved one refused: the tab says Needs sudo password, with
Edit config), `no-ticket` (sudo took the saved password and the next `sudo -n`
of the same shell finds none). Sudo is given the saved password once, never
twice, and a saved password with blanks at either end reaches it whole.

The password is never copied onto a saved record, in a command line, a log or a
variable; for the tab's life it is held in memory by one
closure on the tab's derived record (`container.sudoLine`: never saved,
serialised or sent over IPC), because every exec of the tab writes it again. A
container tab has no sudo answer of its own (no token, no askpass), and a sudo
inside the container asks in the terminal. Check and Remove sweeps never use
the saved password.

### One way in

`helperPostConnect` now returns only the config's own command; `CONTAINER_LEFT`
and `composesEntry` are gone; `ROUTE_WHY.postCommandShell` no longer names a
container entry. The visible change: when a container's shell ends the tab
ends; no "Back on the machine" line, no machine shell after it (What's New
warning, `changelog.ts`). Tests moved or deleted with it: the container
Terminal-only cases of `pty-manager-route.test.ts`, `route-plain-terminal`,
`windows-post-connect`, `post-connect-shape` (the docker lines are now plain
commands) and `post-connect-sh` (the "Back on the machine" case, deleted; it
is host-quarantined, edited blind, CI only). The NOT-YET stand-in in the other
route tests is now a command that opens a shell (`su -`).

### Defaults taken for the open questions

- Q1 (Add container page): built from approved parts with a canvas mockup, in
  PR 3, not here.
- Q2 (engine sudo): no new stored secret. Try the user's rights, `sudo -n`,
  then the config's saved sudo password read through. **The last step of the
  default, "else the sign-in dialog asks, with Keep for this run", is NOT
  built**: the dialog answers an ssh prompt only, and a sudo prompt would need
  a channel and a screen of its own, which belong with the Add container page
  (PR 3). A container whose engine needs sudo, with no password saved for the
  config (or one the machine's sudo refuses), says "Needs sudo password", and
  its action is Edit config (the escalated review's ruling: the config is what
  mends it, not Check). For the owner, before stable: build the dialog step in
  PR 3, or accept that the password is saved in the config.
- Q3: nothing stays in a container between sessions. Placed at the first
  tab, removed with the last, placed again at the next start.
- Q4: the default reads "a container config's own post-connect command runs
  on the machine before the container step". **That is NOT built in this PR,
  and the config is HELD instead** (the escalated review's ruling): a config
  that reads its container from its Runtime and has a command of its own keeps
  the usual SSH path, where 2.1.2 ran the command on the machine and then the
  container step, so no saved config changes what it does. The new reason is
  `containerPostCommand` (a NOT-YET reason: its state is Usual SSH path, a
  second-assistant tab starts nothing and says the step that mends it). Why the
  machine-first default cannot be built here: (1) the command is the config's
  own text, and running it on the machine would put config text on the machine
  outside the closed list of fixed scripts, a new shape of command
  construction that needs its own adversarial review; (2) a container tab's
  helper runs in the container with no machine session of its own, so the
  tab has to be two-phase (a short machine session for the command, then the
  container's), which is a change to the tab's start and its end; both belong in
  a later PR with that review. The NOT-YET list keeps its length as a
  consequence (`container` left it and `containerPostCommand` entered it): 12
  on this lane's own tree, 9 on the beta.39 aggregate, where the tmux lane had
  taken it from 12 to 9, and the pin there says 9. The lift line names
  containers PR 3 (the Add container page lands the machine-first post-command
  step for a container config), so the old path's deletion, which waits for the
  list to be empty, has an owner for this key. A container named by `containerRef`
  (nothing writes one yet; PR 3 does) has no usual-path reading, so its command
  runs in the container's login shell, before the program, with no sudo answer:
  named here for the config editor's lane and for the owner. For the owner:
  keep the hold, or have a later PR build the machine-first one with its own
  review.

### Deviations and gaps (named, none hidden)

- A container config's own post-connect command (beyond a pure docker line,
  which is the way in) keeps the usual SSH path when the container is read
  from its Runtime (Q4, above); a pure docker line is the way in and is never
  run.
- `Start stopped` now means: start the container if it is stopped, then open
  a shell in it. It no longer attaches to the container's own main process
  (`<engine> start -ai`); What's New says so (a warning).
- The entry's shell `bash` is not honoured as bash: the tab lands in the
  container user's login shell when it is of the sh family, else `/bin/sh`
  (`container.ts`). The container's probe reads the login shell and nothing
  else, and a lookup of bash would change the probe script every machine
  runs. Saving the shell a start found on the entry is PR 3's detection.
- A host runtime (`type: host`) beside a docker or podman exec line is read as
  an entry, the way the update's field map reads it (the route and the map now
  share one rule, `containerOf` and `entryOf`); before, the route ran the line
  as post-connect text on the machine and the map wrote an entry for it.
- A container with no assistant program on the login shell's PATH starts
  nothing and says so with the program and the container named (Not supported); the first pass
  said "was not found on its machine at its last Check", whose action (Check)
  mended nothing.
- A program update is refused for a tab in a container ("In a container"): the
  program is the container's to install, and the update would have installed
  it on the machine.
- The editor's mirror (the config's own runtime written beside the entry) stays
  until PR 4: a container tab on a Windows machine still starts from it. The
  End-remote target for a tab the helper runs is fixed here (below), which PR 1
  handed to this lane.
- A container tab has no account of its own (it runs on the container's own
  sign-in), no review-on-machine, no journal carry; named in How remote tabs
  work and What's New.
- The in-memory leftover registry is not persisted and not shown on the
  machine row (PR 3 names it there); the next start or Check sweeps.
- A container with no `/bin/sh`, a Windows container, an unknown architecture:
  Not supported. A container on a Windows machine: NOT-YET (PR 4).
- Shared-mount inspection and the container's own consent (protocol 14) are
  NOT built: the pre-stable round.

### What PR 3 and PR 4 get

- PR 3: the Add container page (machine > container picker, the entries' own
  state, the leftover note on the machine row), the config editor's picker,
  and writing `containerRef` from a saved config.
- PR 3 also lifts `containerPostCommand`: the machine-first step that runs a
  container config's own post-connect command on the machine before the
  container step (the two-phase tab, with its own adversarial review). The old
  path's deletion (the last PR of the old session paths lane) waits for the
  NOT-YET list to be empty, so while this key stays on it that deletion waits
  too; containers PR 3 owns it.
- The config editor's lane (CFG39) and PR 3: a `containerRef` config runs its
  own post-connect command in the container's login shell today (nothing writes
  one yet). The editor must not save a config that has its own command as a
  `containerRef` before the machine-first step exists, or a `containerRef`
  config with a command must be held as `containerPostCommand` the same way;
  otherwise the command moves from the machine into the container with no
  word, the change the hold exists to prevent. Nothing enforces it until then.
- PR 4: a container on a Windows machine, Docker Desktop (the `windowsContainer`
  NOT-YET lift, the Windows script table's `container` entry), Mac and Windows
  legs in CI for it.
- PR 4's matrix also carries the engine's lookup. The machine's `container`
  script and every container exec (`containerExecCommand`) find docker or
  podman on the PATH of the ssh exec's non-login `/bin/sh -c`, where a machine
  Check reads the CLI's path through the login shell. On a Mac, sshd's command
  PATH is /usr/bin:/bin:/usr/sbin:/sbin and Docker Desktop's `docker` lives in
  /usr/local/bin or ~/.docker/bin, so a Mac machine will most likely say No
  engine. The What's New says "a Mac with a Linux container" and the Mac leg has
  no engine, so nothing shows it. The fix is to find the engine through the
  login shell at Check or at start and use its absolute path in the script
  values and the exec (or add the known folders on a Darwin machine), with a
  Mac row that puts a stand-in `docker` in /usr/local/bin. Until it is built,
  the Feature Guide's known issues should carry the cause.

### Proof

- Red then green: the tests went in first at `22cf1df4a` and failed against the
  tree without the code (module missing, keys missing, routes wrong: 1 to 24
  failures in each of container-exec, route-container-ref, route-plain-terminal,
  route-states, saved-shape-map, windows-post-connect, config-types,
  update-handover and the job test; container, container-target and
  pty-manager-route fail on import). The code is `a33c35a90`; the same files
  pass (13 files, 835 tests).
- Six wrong versions of the code, each turning a named test red, restored
  after: sudo password onto the record (container.test.ts); a typed docker line
  run as the post-connect command (container-target and route-container-ref);
  the image in the exec line (container.test.ts, container-exec); the folder
  left after the last tab (container.test.ts, 7 tests); the saved sudo password
  given to a container tab (pty-manager-route, CLI and Terminal-only);
  a Windows machine's container routed to the helper (route-container-ref,
  saved-shape-map).
- Flips by hand: `config-types.test.ts` rows, `saved-shape-map.test.ts`
  (`container` leaves `NOT_YET_BY_HAND` and `REMOTE_NOT_YET`; the second round
  adds `containerPostCommand`, so the pin stays where it was: 12 on this lane's
  own tree, 9 on the aggregate), the upgrade
  spec's BOXED config starts through the helper in
  the leg's own container (linux-x64: `REMOTE_UPGRADE_CONTAINER`; the Mac entry
  says its engine is not there; the Windows entry stays on the usual path), and
  the live sudo check opens the container as a tab does.

### ADR-009 note

What the code does, for the pre-stable round (no adversarial pass was run: betas
skip it, and it is carried onto the aggregate pull request's gate list, under
"Open points"):

- IPC and preload: no new channel and no new field in an existing one. The
  Check and Remove doors gain a sweep after their own work.
- Remote launch construction: a container tab's exec line is built from the
  entry's checked fields only: engine from a closed list, the container id
  (64 hex) the machine gave, and the fixed script; the name, image and config
  text never reach it. The machine-side script's words are checked against a
  closed list or a name pattern before ssh starts.
- Credential read-through: the saved sudo password is read from the config's
  store only for an entry that says sudo, and written as the first line of an
  exec's input; the machine's own shell reads it (`IFS= read -r`) and hands it
  to `sudo -S -v`, the exec then runs under `sudo -n`; not in a command line, a
  log line, a variable of the machine or a launch. It is held in a closure
  (`container.sudoLine`) on the tab's derived in-memory record for the tab's
  life, because every exec of the tab writes it again; that record is never
  saved, serialised or sent over IPC.
- The machine-side `container` script gains `sudo -S -v -p ""` (authentication
  only) beside `sudo -n` and `sudo -S -k`, a check that sudo is installed
  (`command -v sudo`) and the word `no-sudo`; the sudo sweep test's allow-list
  (`pi-host-notes.test.ts`) names each. No new IPC channel; the Check door no longer waits for its sweep and
  the Remove door waits for it at most 90 s (CONTAINER_SWEEP_WAIT_MS).
- The old End-remote exec (the config's runtime and saved sudo password, by
  container name, outside the helper) is not run for a tab the helper runs
  (`pty-handlers.ts`, gated by `isRemoteHelperTab`).
- A trust zone: the helper runs in a container as the container's user. It
  gets no sudo answer, no askpass, and no secret of the machine's; its folder
  is the container user's 0700 and is removed with the last tab.
- A container config whose session an earlier build left under tmux is
  attached to by a machine session (the aggregate's fix round, `index.ts`
  `startThroughHelper`): that session is given no sudo answer and carries no
  command of the config's, so the engine's saved password never reaches a
  machine session (`tmux-reattach-tab.test.ts` pins it, red under a mutant that
  gives the answer).

### Scope as shown (the matrix, plainly)

- SHOWN by the app's own tests, in real containers: a Linux machine with
  Docker, x64 and arm64 (the remote helper e2e job's two Linux legs: a running
  and a stopped alpine container; placing, the exec both ways, the holder's
  survival, removal; the engine run by the account itself, the runner being in
  the docker group; and, from the second round, the engine run under sudo with
  the saved sudo password read through, the account kept from the engine by
  taking its reach to the socket away for the one row: runs listed under the
  second round's proof below, on the runner's sudo, or sudo-rs, as each leg has
  it).
- NOT SHOWN: a Mac with Docker Desktop (the Mac leg has no container: it shows
  the refusal in its own words only), podman (rootless or rootful; the script
  and the route are written for it and unit-tested with stand-ins, never run
  against a real podman), and a Windows machine (not built: its container keeps
  the usual path, PR 4). What's New and the Feature Guide's known issues say so.
- The machine-side `container` script's own run on a real `sh` with stand-in
  engines is `tests/unit/remote-helper/container-script-sh.test.ts`, and the
  head's on each shell a system has is `container-exec-head-sh.test.ts`:
  host-quarantined files (real processes), not run on the PC that writes them.
  They run in CI on the Linux legs of the remote helper e2e job (a step of its
  own with a verdict and a summary row) and, being ordinary unit tests, in the
  pull request's ubuntu and macOS unit jobs; both are skipped on the Windows
  leg. The text pins in `container-exec.test.ts` run everywhere.
- Known limit, podman: a container's entry is keyed by its name alone, so two
  configs that name the same container, one in the user's podman store and one
  in root's (podman keeps one store for each), share one entry with sudo on
  and are run as root's. Which store a config means is not part of the entry
  (PR 3's picker can say).

### Files outside the lane's list, and why

- `src/main/remote-helper/host-scripts.ts`: the exec seam (`containerExecCommand`,
  `SUDO_STDIN_HEAD`) is where a container tab's exec line is built; the sudo form
  changed there.
- `src/main/remote-helper/scripts-windows.ts`: the Windows script table is
  exhaustive over the closed script list, so the new `container` script needed
  a row (it names PR 4 as the lift). `src/main/update-handover.ts`: its record
  is exhaustive over the route's reasons, so the new reason keys needed a row.
- `src/main/ipc/pty-handlers.ts`: the End-remote target for a tab the helper runs
  (PR 1's fragment handed "the End-remote exec target" to this lane).
- `src/shared/program-update.ts`: one new word ("In a container") for the
  program update refused there; `src/shared/upgrade/old-data.ts` and
  `container-map.ts`: two exports (`containerOf`, `entryOf`) so the route reads
  the entry the update wrote; the import guard's lists are unchanged.
- `tests/e2e/upgrade-migration.spec.ts`: its BOXED config became Terminal only
  in the first pass (a shape change that was not named). It stays so, and a
  Claude Code twin of it (the 2.1.2 shape) is seeded beside it (the page now
  counts 5 configs, not 4): in the leg's alpine container the helper is placed
  and the tab says its container has no Claude Code (Not supported); on a leg
  with no container it refuses in the engine's own words; a Windows machine's
  keeps the usual path. A third config, with a command of its own beside the
  container (the 2.1.2 shape of question 4), is seeded too (the page counts 6):
  it keeps the usual path on every entry, and its route line says why. The
  shared upgrade fixtures (`tests/fixtures/upgrade/shapes.ts` and both seed
  folders) gain the same shape (`runtimeCmd`) for the unit tables.

### The independent review's round (CON39 PR 2)

Findings fixed in new commits on top (red tests first, at `18cb12058`):

- Engine policy by the container being found, not `ps`; facts by id; podman
  with sudo never reads the user's store (container script, text pins, and the
  quarantined real-sh test).
- The saved sudo password's line is read by the machine's own shell before
  sudo runs (`SUDO_STDIN_HEAD`).
- No Engine's words name sudo and the missing saved password.
- Check no longer waits for its sweep; Remove waits at most 90 s; an unreadable
  `list` with the helper there removes nothing.
- A container without the program: Not supported with the container named, not
  "its machine's last Check".
- The old End does not run for a tab the helper runs. A program update is
  refused for a tab in a container.
- The route and the update read one entry (docker line beside host runtime).
- What's New: the Start stopped change and where the command runs; stale
  Feature Guide and tip text replaced; a known issue for what is not shown.
- ADR-054 amended; this fragment corrected (Q2, Q4, ADR-009, scope).
- Not changed, with the reason: the `bash` shell choice (deviation above).

### The second round (CON39 PR 2, the recheck and the escalated review)

Fixed in new commits on top, red tests first (`72778ff27`, a test-only commit
that the remote helper e2e job ran on the Linux legs before any fix: the head's
rows under bash failed with "a password is required" and the container script's
sudo rows failed on their words; both Linux legs red on those two files):

- The sudo head (`SUDO_STDIN_HEAD`) ends `; exit $?`, so its `sudo -n` is a
  child of the shell that made the ticket (see "sudo", above). Proof: the head
  on each real shell against a sudo stand-in that keys its ticket on the parent
  (`container-exec-head-sh.test.ts`, red on bash before the fix, in the Linux
  legs of the e2e job); a live row that takes the account's reach to the
  engine's socket away and runs the engine under sudo with the saved password
  (`remote-sudo.live.ts`, restored in a finally), which passed on the real sudo
  of both Linux legs with the old head too (its shell there did not take the
  ticket away from its sudo): that row shows the saved-password way works end
  to end on a real sudo and does not, alone, show the ticket matter; and a head
  row (also in `remote-sudo.live.ts`) that runs the head as sent under `/bin/sh`
  and under bash on the real sudo, asserted, and the same script with its
  `sudo -n` last under both, read into `sudo-readings.json` and not asserted.
- Q4 held: a config with its own command beside a Runtime container keeps the
  usual path (`containerPostCommand`); What's New's warning, the Runtime tip,
  the Feature Guide and the User Guide no longer say the command runs in the
  container.
- Q2: a sudo the config saves no password for, or whose saved password the
  machine's sudo refuses, is Needs sudo password with Edit config
  (`containerSudo`); the sign-in dialog step stays unbuilt (above).
- The container script: no ticket (`no-ticket`) and no sudo (`no-sudo`) are
  told apart from no container and no engine; the saved password is given to
  sudo once; blanks at either end are kept (`IFS= read -r`).
- The two real-shell files now run in CI (above). The missing-program sentence a
  container tab reads (`CLI_NOT_FOUND_RE`, exported from `index.ts`) has a
  tripwire that calls each provider's real launch and asserts the match.
- Text: this fragment, ADR-054's amendment, protocol section 14, the threat
  model's 3.4, code comments and test titles say only how the password is read
  through now.

### The merge into the beta.39 aggregate

- The order, as first merged and as fixed. The merge put the container's return
  before the tmux rules (`route.ts` `routeOf`) and gave a wrong reason: that an
  attach which finds no session would start the CLI on the machine, outside its
  container. It would not: the tmux lane's step comes first in the launch's
  `-c` text and ends the launch with status 0, after an attach and on the none
  mark (`tmux-reattach.ts` header; `session.ts` `remoteLaunchSpec`), so neither
  the post-connect wrapper nor the CLI ever runs on that start. On the none mark
  main starts the tab again with its path set to `clock` (`index.ts`, the marks'
  reader), so no standing reads it as under tmux, and that start takes the
  container route. The fix round after the merge puts the tmux return before
  the container return, for a container config too: it is attached to on the
  machine, first, under any of the three tmux standings.
- What the merged order cost, and why it was fixed and not recorded. A 2.1.2 or
  beta.38 SSH Persistent container tab whose CLI still ran under tmux is
  restored with `resumes` true (`index.ts` `restoredTabs`), so the new session
  in the container most likely resumed the same conversation (the saved id, or
  the newest in its folder) while the old CLI kept writing to it under tmux; the
  tab showed no Under tmux and no End for the old session. Stable upgraders and
  beta upgraders alike were hit.
- What the fix carries. `Route.tmux.containerConfig` marks the route (it has no
  `container` field: the step is the machine's own). The launch of a container
  config on that route carries the step alone: no command of the config's (a
  docker line is the way into the container, never run on the machine), no sudo
  answer (the saved sudo password is the engine's and never a machine session's),
  no account read on the machine, no review there and no carried journals
  (`index.ts` `startThroughHelper`, `apart`). The refusals that read the
  container first still come first (not read, not found, its own command kept on
  the usual path, a Windows machine). Pins: `route-tmux.test.ts` (each way a
  config names its container, each standing, the start with no standing, the
  anchored case, the tabs that have no tmux session) and
  `tmux-reattach-tab.test.ts` (the step alone, no sudo capability asked, the
  mark, End reaching the machine, and the start after the none mark reading its
  container, never attaching again); the launch pin is red under a mutant that
  gives the sudo answer and under one that keeps the config's command.
- Where the step's launch starts (the second integration check, MAJOR). The tmux
  route of a container config used to start the holder in the config's folder on
  the machine (`remoteCwd(ssh.remotePath)`), a folder that may exist only inside
  the container: the 2.1.2 path made it with a `cd` after the container hop, and
  the same `cd` on the host failed harmlessly. A holder asked to spawn into a
  missing `current_dir` fails before the step runs, so there was no attach, no
  none mark and no automatic start again, and the user's Restart then took the
  container route beside the old CLI still under tmux, the cost the order fix
  exists to remove. The step ends the launch before any wrapper's `cd`, so that
  launch needs no folder: `launchSsh` (`index.ts` `startThroughHelper`) drops
  `remotePath` for a container config on the tmux route and for nothing else, so
  the launch starts in the machine's home. It is narrower than dropping it from
  `sshHere`: `sameFolder` and `keepingConversation` still read the config's
  folder, as the container route after the none mark does, and a tab that is not
  a container config keeps its own folder as the launch's cwd. Pin:
  `tmux-reattach-tab.test.ts`, each way a config names its container (docker exec
  line, Runtime, containerRef) with a `remotePath` of `/workspace`, under each
  standing (restored with no mark, its own session in the left-running registry,
  a Re-attach): the launch's cwd is the machine's home and the folder is in no
  part of the launch; red before the fix (9 cases), and a plain tmux tab keeps
  its own folder.
- What a restore of a container tab costs. A container tab is never marked kept
  (`keptByHelper.ts` marks kept tabs only), so on a machine whose logind is not
  `on` the route reads every restored SSH Persistent container tab of a CLI with
  a usual path (not Codex) as `restoredUnmarked` (`route.ts`, `cleanUp !== 'on'`;
  the standing is computed only for an SSH Persistent tab, and a helper-only tab
  skips the tmux branch). Every such tab goes through the step and its none mark
  first at every app start, not only after the upgrade, and is then started again
  on its container route. That is one extra short launch on the machine per such
  restored tab; it is the price of attaching to a session an earlier build may
  have left, and there is no mark to tell the two apart.
- The user-facing surfaces need no container exception, except one word: What's New,
  the Feature Guide's Remote sessions paragraph and the User Guide say that a tab
  whose session an older version left under tmux is attached to, says Under tmux
  with End, and starts new where none runs. That is true of a container config in
  the fixed build, but "kept" is not: a container tab is never kept yet (the known
  issue "A container session is not kept yet"), so What's New and the User Guide
  say that a tab in a container is not kept yet.
- The NOT-YET list is 9 keys on the merged tree: the tmux lane's 9 with
  `container` out and `containerPostCommand` in; the pin in
  `saved-shape-map.test.ts` says 9.

### Open points

- Both reviews are done, by separate reviewers: the lane went through an Opus
  review, two rechecks and a Fable escalation (see the two rounds above), and the
  merge's route order was re-checked by an integration check and fixed
  (above). What is owed is the gate list of the aggregate pull request, below.
- Gates carried onto the aggregate pull request. (1) The ADR-009 adversarial pass
  for the saved sudo password's read-through (`container.sudoLine`, `ssh-exec`:
  the password as the first line of an exec's input, held in a closure for the
  tab's life, withheld from a machine session) and for the container exec
  construction (`host-scripts`, `scripts`: the engine, the id and the fixed
  script). Betas skip the pass, so it is for the pre-stable round. (2) The macOS
  and ubuntu unit jobs green with the two real-sh files in them (below).
- Q1 to Q4 are defaults taken, not answers, and two were not built as stated:
  Q2's sign-in dialog step (PR 3 builds the dialog, or the owner accepts the
  saved password), and Q4's machine-first post-connect command (held on the
  usual path instead, above). Both are for the owner; Q2's before stable.
- The sudo ticket the auth-only step makes is the one `sudo -n` of the same
  shell finds: shown on stand-ins keyed on the parent process under each real
  shell, and by the head row on the Linux legs' real sudo (sudo and sudo-rs,
  one each leg) under `/bin/sh` and bash. A Mac's sudo, and a sudo
  with another `timestamp_type`, are not shown. A sudo with no ticket
  (`timestamp_timeout=0`) says No engine, with its own words.
- The quarantined real-sh files (the container script's and the head's) were
  not run on the PC that wrote them: they run on the Linux legs of the e2e
  job (16 and 16 tests in the green run, red before the fix), and have never
  run on macOS, where /bin/sh is bash 3.2 and the head's file also registers
  zsh and ksh rows. A dispatch does not start the macOS unit job: the
  aggregate pull request to beta is gated on its ubuntu-latest and macOS unit
  jobs being green with both files in them, and a shell-specific fault found
  there is fixed in that pull request.
- Not built, by decision: the entry's shell `bash` honoured as bash (PR 3's
  detection); mirror removal waits for PR 4.
