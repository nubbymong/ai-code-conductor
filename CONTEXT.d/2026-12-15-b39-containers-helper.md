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

- `containerTargetOf` (`src/main/remote-helper/container-target.ts` :71): the
  container a saved shape names, read once: a `containerRef` is the machine's
  entry by name (not there: Not found; unreadable: containerUnread), a
  Runtime container is the machine's entry of that name else an entry made
  from the Runtime, and a docker or podman exec line is read only when the
  config has no Runtime and is the way in, not a command (never run).
- `routeSshTab` (`route.ts` :573): a container tab is `via helper`, kind away
  (SSH Persistent CLI tab: `noReattach`), after the machine's own checks
  (added, checked, helper, password), before the logind rules (the machine's
  login shell is not the tab's). A Windows machine's container stays on the
  NOT-YET list as `windowsContainer` (:632, `ROUTE_WHY` text, lift line
  `CON39: PR 4 ...`). The machine's own helper hash mismatch (`otherHelper`)
  does not hold a container tab: it uses a helper placed in the container.
- Four new reasons, each in `REMOTE_ROUTE_STATES` with existing actions only:
  containerStopped (Stopped, Retry), containerNotFound (Not found, Edit
  config), containerNotSupported (Not supported, none), containerNoEngine (No
  engine, Check). `container` the reason is gone; `containerUnread` stays.
- A partner terminal beside a container tab stays on the machine (its block
  names no container). A sign-in tab for a config that runs in a container
  signs in on the machine itself.

### The start

- `openContainer` (`container.ts` :274): one lock for each container, one
  machine-side read (the `container` script, `scripts.ts` :904), the engine's
  state (a container the entry only joins is not started; one it starts is),
  the container's own probe, the helper placed (install, hash against the
  manifest, commit, version, self-test; a hash mismatch discards it) or the
  one there used, a derived record for the tab (`containerDidOf` :81: the
  hash of the host's id and the name; the container's own system, home,
  shell, PATH, CLI paths; never saved), and a release the tab calls at its end.
- The exec seam: `containerExecCommand` (`host-scripts.ts` :54) wraps a fixed
  script as `[sudo ]<engine> exec -i <id> /bin/sh -c '<script>' aicc <values>`;
  the id is 64 hex the machine gave at that start, never a name or an image
  (`ssh-exec.ts` writes the password line first for the `stdin` policy).
- `session.ts` `ContainerStart` :1380 and `openContainerTab` :1736: the tab
  opens its container first, then runs from the container's own record; the
  launch is made again from it (`rebuild`). A refusal says its state on the tab
  and in a route note, and starts nothing (`NothingStartedError`).
  `index.ts` `containerStartOf` :1335; the Terminal-only path is in
  `plainTerminalPty` :1423. Container tabs skip the host's account choice,
  review-on-machine, journal carry and the sweep of earlier helpers.
- Removal: `tabEnded` (`container.ts` :353). When the last tab ends: `list`
  until none (1 s polls, 20 s at most), then `remove`. A container stopped or
  silent then is named as left (`leftoverContainers` :133, in memory), and
  `sweepContainers` :411 runs at a machine's Check and Remove
  (`remote-machines-handlers.ts` :117, :482, :612), the same `list` then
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
machine that reads that line itself, gives it to `sudo -S -v` (authentication
only, no engine), unsets it, and runs the engine under `sudo -n`, so a sudo that
asks nothing (a rule that needs no password, a valid ticket) cannot leave the
line in the stream for the container to read; the first pass assumed sudo
always read the first line (the review's finding, fixed). The `-v` and the
`-n` are direct children of the same shell, which is what the sudo ticket of a
process with no terminal is keyed on. A machine whose sudo keeps no ticket
(`timestamp_timeout=0`) refuses the second step and the tab says No engine.

The password is never copied onto a saved record, in a command line, a log, a
variable, or into the container; for the tab's life it is held in memory by one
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
  built** (the first pass said it was): the dialog answers an ssh prompt only,
  and a sudo prompt would need a channel and a screen of its own, which belong
  with the Add container page (PR 3). A container whose engine needs sudo, with
  no password saved for the config, says "No engine" and says that no sudo
  password is saved. For the owner: build the dialog step in PR 3, or accept
  that the password is saved in the config.
- Q3: nothing stays in a container between sessions. Placed at the first
  tab, removed with the last, placed again at the next start.
- Q4: the default reads "a container config's own post-connect command runs
  on the machine before the container step". **That is NOT built; the other
  reading the brief allowed is** (the first pass called it the default, which
  it is not): the command runs INSIDE the container's login shell through the
  existing wrapper, before the program, with no sudo answer. Reason: running
  it on the machine first would run config text on the machine outside the
  closed list of fixed scripts, a new shape of command construction, and the
  helper in the container has no machine to run it on. The consequence is
  said in What's New (a command that only works on the machine will not find
  what it needs in the container). For the owner: keep this reading, or have
  PR 3 build the machine-first one with its own review.

### Deviations and gaps (named, none hidden)

- The config's own post-connect command (beyond a pure docker line, which is
  the way in) runs in the container's login shell, not the machine's, with no
  sudo token (the saved password is never passed into the container). This is
  Q4's other reading (above), not the default.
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
- PR 4: a container on a Windows machine, Docker Desktop (the `windowsContainer`
  NOT-YET lift, the Windows script table's `container` entry), Mac and Windows
  legs in CI for it.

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
- Flips by hand: `config-types.test.ts` rows, `saved-shape-map.test.ts` (the
  NOT-YET pin lowers by one, `container` leaves `NOT_YET_BY_HAND` and
  `REMOTE_NOT_YET`), the upgrade spec's BOXED config starts through the helper in
  the leg's own container (linux-x64: `REMOTE_UPGRADE_CONTAINER`; the Mac entry
  says its engine is not there; the Windows entry stays on the usual path), and
  the live sudo check opens the container as a tab does.

### ADR-009 note

For the review round, what the code does (no pass was run, as for every beta):

- IPC and preload: no new channel and no new field in an existing one. The
  Check and Remove doors gain a sweep after their own work.
- Remote launch construction: a container tab's exec line is built from the
  entry's checked fields only: engine from a closed list, the container id
  (64 hex) the machine gave, and the fixed script; the name, image and config
  text never reach it. The machine-side script's words are checked against a
  closed list or a name pattern before ssh starts.
- Credential read-through: the saved sudo password is read from the config's
  store only for an entry that says sudo, and written as the first line of an
  exec's input; the machine's own shell reads it (`read`) and hands it to
  `sudo -S -v`, the exec then runs under `sudo -n`; not in a command line, a
  log line, a variable of the machine, a launch, or the container. The first
  pass said it was held "only in a closure of the exec call": it is held in a
  closure (`container.sudoLine`) on the tab's derived in-memory record for the
  tab's life, because every exec of the tab writes it again; that record is
  never saved, serialised or sent over IPC.
- The machine-side `container` script gains `sudo -S -v -p ""` (authentication
  only) beside `sudo -n` and `sudo -S -k`; the sudo sweep test's allow-list names
  each. No new IPC channel; the Check door no longer waits for its sweep and
  the Remove door waits for it at most 90 s (CONTAINER_SWEEP_WAIT_MS).
- The old End-remote exec (the config's runtime and saved sudo password, by
  container name, outside the helper) is not run for a tab the helper runs
  (`pty-handlers.ts`, gated by `isRemoteHelperTab`).
- A trust zone: the helper runs in a container as the container's user. It
  gets no sudo answer, no askpass, and no secret of the machine's; its folder
  is the container user's 0700 and is removed with the last tab.

### Scope as shown (the matrix, plainly)

- SHOWN by the app's own tests, in real containers: a Linux machine with
  Docker, x64 and arm64 (the remote helper e2e job's two Linux legs: a running
  and a stopped alpine container; placing, the exec both ways, the holder's
  survival, removal; the sudo path through a real sudo rule).
- NOT SHOWN: a Mac with Docker Desktop (the Mac leg has no container: it shows
  the refusal in its own words only), podman (rootless or rootful; the script
  and the route are written for it and unit-tested with stand-ins, never run
  against a real podman), and a Windows machine (not built: its container keeps
  the usual path, PR 4). What's New and the Feature Guide's known issues say so.
- The machine-side `container` script's own run on a real `sh` with stand-in
  engines is `tests/unit/remote-helper/container-script-sh.test.ts`, a
  host-quarantined file (real processes): it is CI-only and was not run on the
  PC that wrote it, and it is skipped on the Windows leg. The text pins in
  `container-exec.test.ts` run everywhere.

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
  keeps the usual path.

### The independent review's round (CON39 PR 2)

Findings fixed in new commits on top (red tests first, at `18cb12058`):

- Engine policy by the container being found, not `ps`; facts by id; podman
  with sudo never reads the user's store (container script, text pins, and the
  quarantined real-sh test).
- The saved sudo password cannot leak into the container's stdin when sudo asks
  nothing (`SUDO_STDIN_HEAD`).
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

### Open points

- Both reviews (spec compliance, code quality) are owed to separate reviewers,
  after this round.
- Q1 to Q4 are defaults taken, not answers, and two were not built as stated:
  Q2's sign-in dialog step, and Q4's machine-first post-connect command (the
  other reading was taken). Both are for the owner.
- The sudo ticket the auth-only step makes is assumed to be the one `sudo -n`
  of the same shell finds (a process with no terminal keys it on its parent);
  the Linux legs' real sudo rule is the proof for that sudo only. A sudo with
  no ticket (`timestamp_timeout=0`) says No engine.
- The quarantined real-sh test of the container script was not run on the PC
  that wrote it (CI only, and not on the Windows leg).
