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
  prints a none mark and ends the launch (`exit 0`): the CLI never starts
  beside a session it could not attach to. Main reads the mark and tells the
  window to start the tab again by its own Restart (the helper-update
  channel's new state `again`), which is the start of any new tab: through
  the helper, on its conversation, with no step, and kept (an until-ended
  holder) like any new tab. In beta.38 such a tab stayed kept; a first draft of
  this PR started it not kept in the same holder, which the review caught
  (finding 1).
- The tab reads Under tmux, with End. The CLI inside was started by the old
  path: it keeps running with no status line, no hook events (attention, and
  the Watchdog's StopFailure trigger; its screen detectors still read the tab),
  no Conductor tools (canvas, vision, review) and no image paste, since all
  four rode the old session's reverse tunnel, which no longer exists
  (finding 2: the known issue and the changelog warning name all of them).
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
- Marks: the step prints two application-private OSCs
  (`ESC ] 7770 ; <mark> BEL`). `aicc-tmux-attached` just before each attach
  (once for each tmux location that has the session, so main takes the first);
  `aicc-tmux-none` after the loop, which is the step's last word before it ends
  the launch. Main reads both across chunks with one scanner
  (`tmuxMarkScanner`, which never reads a mark twice). The attached mark sets
  the tab's End and tells the window (`ssh:sessionInfo` `{tmuxPersistent:true}`
  and the route note). The none mark takes the standing back where the attached
  mark came first (the attach that failed after it: finding 3; the window is
  told the tab is not under tmux, `lastPath` is `clock`), then sends the
  window `REMOTE_HELPER_UPDATE` `{sessionId, state:'again'}`. The renderer
  answers it as the tab's own Restart (`restartSessionNow`, with no toast and no
  host-accounts read). That second start has `lastPath === 'clock'`, so it has
  no tmux standing and no step, so it cannot ask again. The none mark is
  ignored once End or a Restart asked for the end of the attach (End kills the
  session, so the attach returns nonzero and the loop reaches none: the tab's
  own end is the answer then).
- Name gate: a tab whose id the gate refuses (`tmuxSidOf` null) gets no tmux
  standing at all (`startThroughHelper` and `restoredTabStanding`), so it
  routes as any new tab and is kept. Before this round its route said tmux but
  no name came, so it started not kept with no step, forever.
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
   push; after the fix round below: attached (mark, then attach, nothing
   else), no session (the none mark alone, no CLI) and a failed attach (the
   attached mark, then the none mark, no CLI). The file now also runs in CI
   (the two e2e legs, see the fix round).

### Fix round 1 (an independent review of 1 to 7)

An Opus review found one MAJOR, four MINOR and five NIT findings; all are
fixed in new commits on top (a red commit with 17 failing tests, then the
fix, then the CI and surfaces commits):

1. MAJOR, a tab with no tmux session fell into a new CLI in an `away`
   holder that is not kept, and never got a mark saved, so it repeated every
   run until Restart (beta.38 kept it): the none mark, the main read, and the
   renderer's Restart (above).
2. MINOR, the known issue and the beta.39 warning named the status line
   only: they now say no status line, no needs-you signal, none of the app's
   tools (canvas, browser, review) and no image paste.
3. MINOR, the attached mark came before the attach: the none mark after the
   loop takes the standing back.
4. MINOR, `tmux-reattach-sh.test.ts` never ran in CI: it runs on the Linux
   and macOS e2e legs (their own step, report and verdict; the real-tmux rows
   run against the tmux the leg installs). The upgrade-migration spec's POSIX
   entries were not extended: a Playwright spec cannot be run or proven from
   this PC, and the file's own rows are runnable by the leg's step.
5. MINOR, `tests/unit/upgrade/route-table.ts` modelled `configUnderTmux`
   config-wide: it takes the tab (`new`, `restored`, `reattach`) now, as
   `index.ts` reads the tab's own id.
6. NIT, `endTmuxSession` passed a stub nonce: `execEnd` takes
   `Pick<EndDeps,'runner'|'timeoutMs'>`.
7. NIT, the three ROUTE_WHY words and the dead `HELPER_ONLY_STEP` entries
   (above).
8. NIT, the `session-persistence.ts` comment named the config-level reading.
9. NIT, `sessionLeftUnderTmux` asked logind before the attached-tab check: an
   attached tab on a machine that cleans up on logout, restarted with no End,
   would have started a second session beside its tmux one.
10. NIT, this fragment: the PR map and the two PR 6 dependencies, above.

Mutants of the fix round, each run against its red tests (run before the
commit, restored after): the step ends no launch at none (2 red); main never
sends `again` (4); the none mark after End or Restart still restarts (2);
the none mark leaves the tab's standing (1); the name gate off the standing
(1); `cleansUp` before the attached check (1); the scanner reads a mark twice
(1); the renderer reads `again` as an update (1); the CI pins: the macOS leg
never runs the file (1) and a verdict that reads another report (3).

CI runs of this round (the lane branch, the remote helper e2e legs included):

- `bd6b0bed2` (the build tip), run 49483976357: green.
- `6d4c483f9`, run 49495998943: red. The first run of the real-tmux rows
  showed `show-options` refusing the step's bare exact target on tmux 3.6.
- `101adafcd`, run 49499998774: red. Nothing read set on the session after
  the step, on tmux 3.6 and 3.8.
- `7450ebae7` (the fix tip), run 49503520157: green at attempt 1, with the
  session options logged and not asserted (see Open points).

### Recheck of the fix round (an independent Opus recheck of `7450ebae7`)

No BLOCKER or MAJOR open. One MINOR and three NIT, all taken up when this lane
was merged into the beta.39 aggregate:

1. MINOR, this fragment: the PR map gave `postCommandShell` to CON39 PR 2 and
   its heading named CON39 for all nine keys; the three CI dispatches of the
   fix round and the tmux readings were missing. Fixed here.
2. NIT, the known issue said no needs-you signal "(attention and the
   Watchdog)": the holder's first attach arms the Watchdog, whatever runs
   inside it, and its screen detectors read the tab, so only what the hook
   events feed (attention, and the Watchdog's StopFailure trigger) is missing.
   Fixed in the Feature Guide's known issue (a red test first, then the words:
   the Watchdog sees only the screen).
3. NIT, the step's session-level `set-option` calls: recorded, not changed
   (see Open points).
4. NIT, no test attaches successfully to a real tmux: optional, recorded (see
   Open points).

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
push (`{tmuxPersistent}`, main to renderer, no new channel), and (this fix
round) `ipc.REMOTE_HELPER_UPDATE`'s new state `again` (main to renderer, an
existing channel, a closed word: the renderer restarts the tab it names, the
path a manual Restart takes, and reads nothing else from the message). End also
runs through the runner's saved sign-in for the machine (the sign-in lease):
the lease is the migration's own, taken for the one exec of the ender and
released after it, and an item for the pass. A pass is owed before the stable
release; the attack surface to hand it: the name gate, the marks parsed from a
remote's output (a remote program can print either OSC: the attached one can
only make the window show End for a tab, and End then ends a tmux session named
by the tab's own id; the none one can only make the window Restart that tab,
once, since the restart carries no standing and asks nothing again), the sign-in
lease End uses, and the End and Restart race.

### The nine NOT-YET keys left, and the PR that lifts each (this lane or CON39)

- CON39 lifts two: `container` -> CON39 PR 2; `windowsContainer` -> CON39 PR 4.
- This lane (LEG39) lifts the other seven: `postCommandShell` -> PR 2 (this
  lane); `windowsPostCommandShell`, `windowsGitBashCli`, `windowsCmdLine` and
  `windowsCmdPercent` -> PR 3 (this lane); `postCommandOpens` -> PR 4 (this
  lane); `password` -> PR 5 (this lane).

### What PR 6 (the old path's deletion) must replace first

Two things still run through `pty-manager.ts` and are not on the helper:

- The resumable list's End of a left tmux entry with no open tab (the registry's
  entry, no tab): it falls past the new `ssh:endRemote` hook to
  `endSshRemoteDetailed`. PR 6 must give it the ender
  (`endTmuxSession`) before that function goes.
- The restore liveness probe (`SSH_CHECK_DETACHED_LIVE` ->
  `probeTmuxLive`), which asks whether a restored tab's tmux session still
  runs, so the renderer's Remote session ended toast
  (`probeGoneSessions`) can show. The step's none mark answers the same
  question at attach time, but the probe's window is before a tab starts.

### What PR 1 leaves for the later PRs

- The renderer's `tmuxConfigId` computation (`session-persistence.ts`) and the
  IPC field are still sent; main accepts and ignores the field now.
- The old path's standing (`lastPath === 'today'`, `restoredTabs` for the
  usual-path decision) stays until the old path goes. (`HELPER_ONLY_STEP` no
  longer lists the three keys: its type is now `Record<UsualPathReason,
  string>`, and the three `ROUTE_WHY` words say what the tab is.)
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
- Files outside the brief's list, with the reason (fix round 1:
  `shared/helper-update.ts` and `renderer/utils/helperUpdate.ts` for the `again`
  state, and `.github/workflows/ci.yml` with its pin test for the sh file's CI
  run): `ipc/pty-handlers.ts` (the End hook), `upgrade/end-left-tmux.ts` (the ender's small refactor for End),
  `remote-helper/tmux-reattach.ts` (the frozen step), `renderer/lib/routeStateToast.ts`
  (the toast of a started tab), `tests/wp1/session-contract.json` and two
  teardown-ledger tests (the store that went), `tests/unit/upgrade/route-table.ts`
  (the shared table of rows).
- The step's four session-level `set-option -t "=ccc-$n"` calls (mouse, status,
  status-interval, key-table) send the bare exact target: a faithful copy of
  the old attach line in `ssh-tmux.ts`, which sends the same. The readings of
  CI run 49503520157, the same on every remote helper e2e leg and under each
  shell: tmux 3.4 (linux-arm64), 3.6 (linux-x64), 3.8 (macos-arm64) and 3.8a
  (macos-x64). After the step the session's status reads unset. By hand, the
  bare exact target is refused ("no such session: =ccc-<name>") and the colon
  form `=ccc-<name>:` is accepted and sets it. No regression from this PR: the
  old fresh branch set these options with no target inside `new-session`, so
  sessions the old path made already have them. Once PR 6 deletes
  `ssh-tmux.ts` the frozen step is the only copy. PR 2 decides, before PR 6:
  move the four calls to the colon form and restore the assertion in the
  real-tmux row, or file a premise-reviewed public issue (a bug, not a
  vulnerability). Do not change the frozen line without checking an older tmux
  (2.x to 3.3, and 3.5: no leg ran 3.5 or 3.5a, so it is neither observed nor
  in the older range).
- No test attaches successfully to a real tmux. The real-tmux rows have no
  terminal, so they exercise the attached-then-none path, and the e2e spec does
  not Re-attach through the helper. A failed attach is safe (the none mark,
  then a new start that is kept), but a re-attach that never worked in the
  field would go unnoticed and leave the old CLI running under tmux beside a
  new helper session on the same conversation. The holder sets
  TERM=xterm-256color, which makes this unlikely. Optional, not done: run one
  real-tmux row under `script` so tmux gets a terminal, then detach it with
  `tmux detach-client -s =ccc-<name>`, to prove the attached mark, the attach
  and exit 0 with no none mark; or have the orchestrator's device check include
  one Re-attach.
