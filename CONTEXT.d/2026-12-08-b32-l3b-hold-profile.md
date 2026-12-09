## 2026-12-08 -- beta.32 lane L3b: a restored tab waits for the profile's first reading; the installer probe's stand-in wait; the line cap

Planning #556, the follow-ups of lane L3's review and recheck (finding 1 and recheck NITs 1
and 2, review NIT 7, the integrator's cap item). Base 615248a8e (the beta.32 integration
branch with L3 and L11c merged). The owner's standing rule for bugs already there (fix them,
do not leave them as issues) covers the installer test.

### What changed

- `src/main/ipc/pty-handlers.ts`: the first start of a tab Resume restored, asked while the
  FIRST reading of the PowerShell profile runs (`login-env.ts` `profileReadPending`), is held
  as a prepared spawn until that reading ends (`awaitProfileRead`, bounded by
  `PROFILE_FIRST_READ_WAIT_MS`, 12 s), and then starts directly with it. Before, that start
  had no reading and kept PowerShell for the tab's whole life (review finding 1). It is
  L3's ready patch, narrowed before it went in:
  - Only a start that would go direct is held (`claudeStartWouldGoDirect`): the switch "Start
    in PowerShell" off and a native `claude.exe` by its full path, asked of the launch's own
    rule (`claudeStartWay`, with the reading taken as in hand). With the switch on, or an npm
    `claude.cmd`, a start goes through PowerShell whatever the reading says and waits for
    nothing (recheck NIT 2).
  - A start whose Claude Code is not known yet is held for the start's look for it (as
    before), and the rule is asked again once that look has answered: a `claude.cmd` it
    names, or the switch turned on meanwhile, waits for no reading.
  - Only the first start of a tab named by `pty:tabsRestored` is held
    (`restoredTabsNotStarted`: an id leaves at its first `pty:spawn` and at `pty:kill`; at
    most 1000 ids, the oldest dropped first). A new tab, a Restart, a terminal-only tab and a
    sign-in tab are never held for the reading.
  - Review round 2 (one MINOR, two NITs): a tab a session the update kept waits for
    (`keptForItsTab`, `kept-launches.ts`) is not held: its start takes that session over
    (`takeOverKeptLaunch`) and makes no PowerShell decision, so the reading is never used and
    the wait would have been for nothing, on the very start after an update that beta.32's
    automatic re-attach (L15) makes. It is asked at the decision and again once the look for
    Claude Code has answered. A take-over that does not happen (the kept session ended
    meanwhile) is the ordinary start, through PowerShell, as at the base. A Claude Code not
    known yet is held only while a look for it is pending (`holdForClaudeLookup`): with none
    under way there is nothing to wait for before the rule can be asked, and the start was a
    prepared spawn for nothing.
- `tests/unit/main/pty-spawn-waits-for-profile-read.test.ts` (new, beside
  `pty-spawn-waits-for-spawn-folders.test.ts`): the real `pty:spawn`, `pty:kill` and
  `pty:tabsRestored` handlers, the real reading (its world faked through its test seam, no
  PowerShell runs), the real kept answer about Claude Code and the real launch rule, asked at
  the spawn. Ten cases: held until the reading, then direct with it; a close while held
  starts nothing; a reading that never ends lets go at exactly the bound and the tab still
  starts (through PowerShell, the log line says "still pending"); not known yet, then
  `claude.cmd` (no wait) or `claude.exe` (waits); not held with the switch on, for
  `claude.cmd`, for a new tab, a Restart and a start after a close, for a terminal-only tab
  and a sign-in tab, and with no first reading under way. Round 2 adds four cases (fourteen
  in all): a tab a kept session waits for, at the decision; a kept session that comes while
  the look for Claude Code runs; a Claude Code not known with no look under way; and a
  second start of a restored tab with no close between (the mark goes at the first start).
- `tests/unit/main/installer-nsis-behaviour.test.ts` (review NIT 7, the flaky `:1649` and
  its knock-on at `:1774`, once in 5 runs on windows-11-arm, run 48069432680): the
  stand-in's child pid wait had `waitFor`'s 5 s. It now ends the moment the pid file holds a
  whole number, or the moment the stand-in has ended (its exit event), bounded at 30 s
  (`STAND_IN_CHILD_WAIT_MS`), and that case has 30 s more. With no pid, the child's stop
  file is made, so a child started late ends itself. The knock-on was the failed case's
  stand-in still running when the next case's uninstall looked for helpers: the describe now
  ends each case's processes once it is over (`afterEach`, `endOurs`, which leaves alone one
  ended already). What each case proves is unchanged. The file is host-quarantined; CI runs
  it.
- `scripts/ci/pr-numbers.mjs`: `PTY_MANAGER_LINE_CAP` 7475 -> 7464, the file's length at the
  base by the script's own `countLines` (L3's merge took it from 7474 to 7464).

### Decisions taken inside the lane

- "Restored at boot" is the renderer's own `pty:tabsRestored` list, not a guess from the
  spawn's options (a resume target or the resume list also come from a new tab of a config).
  The renderer sends it in the same turn its store takes the tabs, before any of their views
  is mounted and asks for its start. If it ever arrived late, the start is not held: the
  base's behaviour, never a wait for nothing.
- The rule is asked for Windows (`platform: 'win32'`): it is asked only while the first
  reading runs, which happens on Windows only, and the unit tests drive it on every CI system.
- The Claude Code it asks about is the answer the launch reads (`recentClaudeOnWindows`):
  nothing is walked. When that answer is the PowerShell profile's and no longer current, its
  question starts in the background, as the launch's own read starts it a moment later.
- Two places in the installer test are left as they were, on purpose. (a) The other pid-file
  wait (`:4251` at the base, the respawned copy's pid, also 5 s): it runs after the app check,
  which has already seen that copy running, and it has not failed. Named here in case it
  ever does. (b) The `pause(500)` after a stand-in that starts no child (about `:1710`): the
  stand-in's pid is known from `spawn`, and the `isAlive` assertion that follows checks a
  process the test itself started; it waits on no file, so a fixed time is not a guess about
  a loaded runner there.

### Tests

- New test 14/14 (ten at the first round, four more in round 2); with
  `pty-spawn-waits-for-spawn-folders.test.ts` and `login-env.test.ts` 52/52. Every other test
  file that imports `ipc/pty-handlers` (61 files, 1571 tests) green after round 2 as well. The
  `pr-numbers` tests and the cap check 113/113. Typecheck clean.
- Mutants, each run and each red, then restored byte for byte: the patch as it came
  (unnarrowed) 4 red (switch on, `claude.cmd`, new tab and Restart, not known then
  `claude.cmd`); no direct rule at the decision 3 red; no restored mark 1 red; no rule asked
  again after the look 1 red; deciding on `localClaudeLaunch` 1 red (the sign-in tab); no
  wait pushed 4 red; the hold decided false 4 red; a longer bound 1 red; the hold without a
  prepared spawn 2 red (the held case, and the close). The cap at 7463: the cap check red.
- Round 2 mutants, each red on exactly its case, then restored byte for byte: no
  `keptForItsTab` at the decision 1 red (the kept tab at the decision); none in the rule asked
  again after the look 1 red (the kept session that comes during the look); neither 2 red; an
  unknown answer always held (`!== false`) 1 red (no look under way); the restored mark taken
  by `.has` instead of `.delete` 1 red (the second start with no close between). The
  first-round mutants whose text still exists (no hold pushed 4 red, no prepared spawn 2 red, a
  longer bound 1 red) are red again.
- The installer test cannot run on this PC (host quarantine): parsed and type-checked here,
  run by CI (the lane's dispatches).

### For L10

The known issue "A Claude Code tab restored when the app starts can keep PowerShell until it
is restarted." is no longer needed: the hold is applied. "Missing something your PowerShell
profile sets up? Turn on Start in PowerShell." stays.

### ADR-009 note for #320 (the pre-stable adversarial round)

- The hold waits on the profile's first reading. A slow profile: each held start waits at
  most `PROFILE_FIRST_READ_WAIT_MS` (12 s) from its hold, then starts through PowerShell; the
  reading itself is stopped at 10 s with what the profile started. The held starts wait side
  by side on the one reading, not one after another, and a close or a newer start of a tab
  supersedes its held start, as for every prepared spawn. The provider switch is asked again
  after the wait.
- A hostile profile cannot lengthen the hold past its bound, cannot choose which starts are
  held, and changes nothing the hold reads: the switch is read from the settings file, the
  Claude Code from the kept answer, and the restored list from the renderer.
- The restored list comes from `pty:tabsRestored`: the app's own window only, at most 1000
  ids a message and 1000 kept. A renderer that names any id as restored can only make that
  id's first start wait for the first reading, once per app start, at most 12 s.
- Whether a session is kept for a tab (`keptForItsTab`) is main's own state, from the session
  helper's list of kept sessions, never from the renderer. It can only make a start NOT wait.
- What the reading then gives a direct start is A2, unchanged (L3's note).
