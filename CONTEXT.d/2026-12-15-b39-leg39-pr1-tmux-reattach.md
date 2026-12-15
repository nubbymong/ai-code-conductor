## 2026-12-15 -- LEG39 PR 1: a tab left under tmux is attached to by the session helper (beta.39)

Branch `chore/b39-legacy-tmux`, base `e1d6ef5e0`. The first of the lane that
retires the old SSH/tmux path: it lifts the three NOT-YET keys that still sent
a tab there, `sessionUnderTmux`, `restoredUnmarked` and `configUnderTmux`. The
other five PRs of the lane (below) are later runs.

### What a user sees

- A tab restored with no helper mark, a Re-attach from the resumable list, or
  a tab whose own session an older version left running under tmux goes
  through the session helper. Its holder runs a frozen copy of the old attach
  line (`TMUX_REATTACH_STEP`, `src/main/remote-helper/tmux-reattach.ts`),
  keyed by the session's safe id, as a fixed launch.
- If `tmux has-session` finds nothing (or the attach itself fails), the step
  falls through and the tab starts new through the helper, on its
  conversation, as any tab does.
- The tab reads Under tmux, with End. The CLI inside keeps running and has no
  status line (the old path's was its own).
- End ends the tmux session through the migration's ender
  (`src/main/upgrade/end-left-tmux.ts`, `endTmuxSession`); the next start is a
  new session of the helper's. A Restart of such a tab is End, then a new
  start through the helper that waits for the End and never attaches.

### Question 1: the default taken

The helper re-attaches the left-running tmux session; the tab reads Under tmux
with End and has no status line; End ends it and the next start is a new
helper session. The other reading is no re-attach at all: the tab shows Under
tmux with End and starts nothing until End is pressed. Taken because an
update that leaves the user's running work unreachable until they press a
button is the worse default, and the change to the other reading is one rule in
`routeOf` (drop `tmux` there) plus the three rows of the saved-shape map.

### How it is built

- Route: `Route` (helper variant) carries `tmux: { reason, why }` for a
  persistent, unmarked tab on a non-Windows machine with one of the three
  standings; every earlier rule still wins (`route.ts`, `routeOf`). The
  three keys are class `helper` in `REMOTE_ROUTE_REASONS` (NOT-YET 12 to 9),
  with the state `Under tmux` and the action `end` in `REMOTE_ROUTE_STATES`.
- Launch: `remoteLaunchSpec` takes the tmux name last and passes it as the
  launch's first argument after the shell's own, never inside the step's text;
  the name goes through the gate `^[A-Za-z0-9_-]{1,128}$` both in `tmuxSidOf`
  (a name the gate refuses attaches to nothing and the tab starts new) and in
  `remoteLaunchSpec` (it throws). The step asks each tmux location the ender
  tries (`TMUX_LOCATIONS`, now exported by the ender) for the exact session
  `=ccc-<name>`.
- Mark: the step prints an application-private OSC (`ESC ] 7770 ; aicc-tmux-attached BEL`)
  just before the attach; main reads it once across chunks, and only then sets
  the tab's End and tells the window (`ssh:sessionInfo` `{tmuxPersistent:true}`
  and the route note). A tab that started new through the helper says nothing
  of tmux.
- End: `endRemoteTmuxTab` (`index.ts`) is read at the top of the
  `ssh:endRemote` handler, before any await and before any config or
  credential read, since the renderer's kill follows at once. It runs through
  the machine's own saved sign-in (the lease), so a password machine needs no
  per-tab password flag. One End runs at a time (the dialog's, the toast's and
  a Restart's share it), one that failed is tried again, and one that
  completed ends the tab's tmux standing and tells the window.
- Restart: `forgetRemoteHelperTab(id, true)` calls `endUnderTmuxAtRestart`
  first, which ends the tmux session, tells the window the tab is no longer
  under tmux and makes the next start of the same helper session id wait for
  the End (`waitBeforeNextStart`, 10 s cap).
- `todayTabs` is gone: its one reader was `configUnderTmux`, which counted any
  tab of the config. Each tab's own session id decides whether it attaches
  now, so a new tab of the config is kept as any new tab. `lastPath`'s value
  domain carries the End target (an object read by `typeof`; every other
  reader uses `===` or `.has`), so no per-tab store is added: the session
  contract drops one (11 stores, `notHeld` 133 to 132) and two teardown
  ledgers drop the row.

### The NOT-YET list

- Before (12): container, windowsContainer, postCommandShell,
  windowsPostCommandShell, windowsGitBashCli, windowsCmdLine, windowsCmdPercent,
  postCommandOpens, password, sessionUnderTmux, restoredUnmarked,
  configUnderTmux.
- After (9): the first nine. The pin in `saved-shape-map.test.ts` went 12 to 9.

### Commits, red then green

1. `5441b10be` red: the route table (16 failed in `route-tmux.test.ts`, 44 in
   8 of 10 route-level files).
2. `8d2d9552f` red: the launch, the mark, End and Restart (32 failed in 5
   files; 18 in `tmux-reattach-tab.test.ts`).
3. `44f7c72f4` red: the note and the toast of a tab attached under tmux (2).
4. `55c589dd0` green: the route rules, the launch, the mark, End, Restart and
   the flips (`NOT_YET_BY_HAND`, the pin, the config-types rows) in one commit,
   so the suite is green at it. Two corrections to the red tab test rode with
   it (the kept holder's record shape and the clip stand-in wrapper in its
   fixtures; no assertion of behaviour changed). The End hook of
   `ssh:endRemote` has its own test (`end-remote-tmux-tab.test.ts`), written
   with the code; its mutant is below.
5. `c3880336f` the surfaces (this fragment, the known issue, the changelog,
   the guides, and `app-knowledge.test.ts` finding the beta.38 entry by its
   version in place of `changelog[0]`).
6. `108a1b14c` red, then the fix commit green: a separate review of 1 to 5
   found three behaviours to fix (4 tests red): a tab attached under tmux
   whose pty starts again with no Restart started a second session next to
   the tmux one; an End that failed dropped the session to end, so no retry
   and no second End could run; an End that completed before a Restart left
   the window believing the tab was under tmux. The fix keeps the End on the
   tab's object (memoised while in flight, reset on failure, the standing
   cleared on completion) and reads an attached tab's own entry as a session
   left under tmux.
7. The real-shell proof of the step, `tmux-reattach-sh.test.ts` (host
   quarantined: it runs sh, bash, dash and zsh where present against a
   stand-in tmux, so it runs in CI only; it is skipped on Windows). The same
   launch text was run by hand under bash with a stand-in tmux before the
   push: attached (mark, then attach, nothing else), no session (no mark, the
   CLI with its arguments whole) and a failed attach (the mark, then the CLI).

### Mutants (each turns a named test red)

- A tmux name used unchecked (the gate dropped in `tmuxSidOf` and in
  `remoteLaunchSpec`): 3 failed, `tmux-reattach.test.ts` ("an empty id, or one
  longer than the gate allows, has no name" and "a name outside the gate is
  refused before it reaches an argument") and `tmux-reattach-tab.test.ts`
  ("an id the name gate refuses ...").
- A lifted shape sent to the old path (the rule returns `today(reason)`):
  34 failed in `route-tmux.test.ts` (9), `saved-shape-map.test.ts` (9) and
  `tmux-reattach-tab.test.ts` (16).
- The End hook dropped from the `ssh:endRemote` handler: 2 failed in
  `end-remote-tmux-tab.test.ts`.

### ADR-009 note (betas run no adversarial pass)

Security-sensitive paths touched: the PTY / remote launch construction (a
fixed attach step and its name argument, `session.ts` `remoteLaunchSpec`,
`tmux-reattach.ts`), the End hook in the `ssh:endRemote` IPC handler
(`ipc/pty-handlers.ts`: the renderer names a session id, which is gated to the
ender's pattern before it reaches a command), and the `ssh:sessionInfo`
push (`{tmuxPersistent}`, main to renderer, no new channel). A pass is owed
before the stable release; the attack surface to hand it: the name gate, the
mark parsed from a remote's output (a remote program can print the OSC, which
can only make the window show End for a tab, and End then ends a tmux session
named by the tab's own id), and the End and Restart race.

### What PR 1 leaves for the later PRs

- The renderer's `tmuxConfigId` computation (`session-persistence.ts`) and the
  IPC field are still sent; main accepts and ignores the field now.
- The old path's standing (`lastPath === 'today'`, `restoredTabs` for the
  usual-path decision) and the dead `HELPER_ONLY_STEP` entries of the three
  keys stay as typed data until the old path goes.
- The ADR as-built lines, the usual-path note wording for the shapes that are
  still NOT-YET, and the old path's deletion (`pty-manager.ts`, `ssh-tmux*.ts`)
  are the next PRs; this one touches none of the SSH statusline blast radius.

### Alternatives dropped

- A `tmuxTabs` map: the session contract says "only goes down".
- An exec probe (`has-session`) in prepare: the step asks it anyway, and a
  probe would add a round trip for every restored tab.
- Config-wide registry detection (the old reading of `configUnderTmux`): wrong
  once each tab attaches by its own id.
- Reading the End target from the open pty: its kill wrapper clears the
  transport facts synchronously, before the forget door can read them.
- An unconditional `{tmuxPersistent:false}` push per start: only a tmux-route
  start and a Restart's `left()` send it.

### The surface sweep

- Done: the Feature Guide (the tmux sentence in the remote section, the known
  issue, with its workaround), the route points of How remote tabs work
  (`REMOTE_ROUTE_POINTS`), the user guide, the changelog and CHANGELOG.md.
- Needed nothing: the tips library, the tour and the Feature Guide cards (none
  names a lifted shape; the tip and card for the Machines page say the usual
  path in general for the shapes not lifted yet) and the README (its mention of
  the usual path is general and still true for the nine shapes left).

### Open points

- A tab that started new through the helper because no tmux session ran is not
  kept until its Restart (it was not asked to be kept at its start); its card
  reads Not kept (the window is told it is not under tmux), and it gets no
  note. Deciding that before the launch needs a probe, which was dropped.
- The mark is printed just before the attach: if `has-session` answers and the
  attach then fails at once, the step falls through to a new launch in the
  same pty while the tab already reads Under tmux (End then ends only the tmux
  session). A rare race; a second mark after the loop would clear it.
- The re-attach re-applies the old session options and wheel bindings, as the
  old attach line did.
- A Restart whose End fails (the machine did not answer) still starts the new
  session: the failure is logged and the tmux session stays on its machine with
  nothing in the app that lists it. Starting nothing would need the start to
  read the End's outcome before its route is chosen. The retry covers a
  second End or Restart; a machine that cannot be reached cannot start the new
  session either.
- `endTmuxSession` reports ended when the exec exits 0, and the migration's
  kill command ends in `true`, so a tmux in a place the five locations do not
  cover, or a session that is not there, reads as ended. That is the
  migration's ender as it was (frozen, with a parity test against the old
  shim); a sentinel in it is a change of the ender, for a PR of its own.
- The name gate allows 128 characters, the migration's own bound for a session
  id (`SESSION_ID_RE`); a longer id attaches to nothing and starts new.
- Files outside the brief's list, with the reason: `ipc/pty-handlers.ts` (the
  End hook), `upgrade/end-left-tmux.ts` (the ender's small refactor for End),
  `remote-helper/tmux-reattach.ts` (the frozen step), `renderer/lib/routeStateToast.ts`
  (the toast of a started tab), `tests/wp1/session-contract.json` and two
  teardown-ledger tests (the store that went), `tests/unit/upgrade/route-table.ts`
  (the shared table of rows).
