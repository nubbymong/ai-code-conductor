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

The engine's sudo is the machine's. `sudoPolicyOf` (`container.ts` :86): plain
when the entry says no sudo; else the machine's script tries the user's own
rights, then `sudo -n`, then (saved password fits) `sudo -S -k` with the
password as the FIRST line of the exec's input, so an entry that says sudo
never refuses a config that ran without it. The password is never copied onto
a record, in a command line, a log, a variable, or into the container; a
container tab has no sudo answer of its own (no token, no askpass), and a
sudo inside the container asks in the terminal. Check and Remove sweeps never
use the saved password.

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
  then the config's saved sudo password read through, else the sign-in dialog.
- Q3: nothing stays in a container between sessions. Placed at the first
  tab, removed with the last, placed again at the next start.
- Q4: a config's own post-connect command runs before the container step.
  Where it differs: it now runs INSIDE the container's login shell through the
  existing wrapper, before the program, with no sudo answer (a deviation,
  below).

### Deviations and gaps (named, none hidden)

- The config's own post-connect command (beyond a pure docker line, which is
  the way in) runs in the container's login shell, not the machine's, with no
  sudo token (the saved password is never passed into the container).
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
  store only for an entry that says sudo, written as the first line of an
  exec's input to the machine's sudo, and held only in a closure of the exec
  call; not on a record, in a log line, a variable or a launch.
- A trust zone: the helper runs in a container as the container's user. It
  gets no sudo answer, no askpass, and no secret of the machine's; its folder
  is the container user's 0700 and is removed with the last tab.

### Open points

- Both reviews (spec compliance, code quality) are owed to separate reviewers.
- Q1 to Q4 are defaults taken, not answers.
