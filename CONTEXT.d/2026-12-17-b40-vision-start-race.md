## 2026-12-17 -- VISRACE40: a browser start that a quit, a Stop or a newer start overtakes no longer leaves Chrome running (beta.40)

Built on c052d6d50 (the beta.40 integration branch), branch fix/b40-vision-start-race. Issue #800.
It ships in 2.1.3-beta.40. Found by reading only, while another lane traced an end-to-end test's end;
never seen in a run, and unmeasured: a headless Chrome is about 9 processes and a few hundred MB, and
it ran until the next quit or start of the app ended it. The 2.1.3 goal is that no program the app
started is left running.

Two parts: the lane's own tip (e73f28c25, Sonnet fix with a red test, Opus check) and what the check
found (4 MINOR, 3 NIT, 2 INFO), fixed when the lane was merged into the beta.40 integration branch,
each code change as a red commit then a green one.

### The finding

`launchBrowser` (src/main/vision-manager.ts) awaits `killSpawnedBrowserForRelaunch`, `freeDebugPort`
and, on Windows, `startThroughHelper`, and only then records its browser (`spawnedBrowser`, the record
file). A stop that lands during those awaits finds nothing tracked, ends nothing, and the start then
goes on and starts a browser nobody is waiting for. `maybeAutoRelaunchBrowser` reads `globalConfig`
once, at its entry, and starts `launchBrowser` without awaiting it.

### The cases (read at c052d6d50)

Ways a start begins: the heartbeat relaunch (`maybeAutoRelaunchBrowser`, not on the Vision switch's
chain); the boot and the Vision switch turned on (`startVisionAtBoot`, `applyVisionSwitch`, through
`startBrowserAtBoot` in conductor-mcp-server.ts, on the chain); Start browser in Services
(`vision:launch`, vision-handlers.ts, not on the chain, refused only at its entry); `vision:start`
(`startGlobalVision`, which starts the manager whose first failed heartbeat is the first of these).
The vision tools never start a browser: they say it is down.

Ways it stops being wanted: the quit (`quitTeardown` in index.ts: `stopGlobalVision()` not awaited,
then `killSpawnedBrowser()`); the exits that cannot wait (hard-exit.ts: `killSpawnedBrowser()` alone);
Stop (`vision:stop`, `stopGlobalVision`); the Vision setting switched off (`applyVisionSwitch`, then
`stopGlobalVision`); a newer start.

Where one overtakes the other:

1. Between the first await and the spawn: all of the above, for a start that is not on the Vision
   switch's chain (the relaunch, Start browser, any start the quit or a Stop reaches). The chain in
   vision-switch.ts already orders a switch-off after a start ON the chain, so that one case was
   guarded; the others were not.
2. Between the spawn and the record, Windows helper path only: the helper has started the browser,
   its answer has not been read, so nothing tracks it yet. The plain spawn (macOS, Linux, a Windows
   with no helper) has no await between the spawn and the record, so no gap.
3. A newer start overlapping an older one: the later spawn replaced `spawnedBrowser` and the record,
   so the older browser ran untracked; and an older start waiting on the previous browser's end could
   go on to free the port, where its end of the recorded browser ended the newer start's browser.

Already guarded, and left as it is: the look and the check for a browser in its place after a start
(`lookAtStartedBrowser`, `trackBrowserInItsPlace`) compare `spawnedBrowser` with their own browser
after each await; the relaunch cooldown and its limit of four; `refusedWhileOff` at the entry of both
IPC doors.

### The fix

One counter, `startGeneration`. `launchBrowser` takes the next number when it begins; every stop
(`stopGlobalVision`, first line, before its first await) and the quit's own end (`killSpawnedBrowser`)
moves it on. `launchBrowser` checks it after each await (the end of the previous browser, the freeing
of the port, the helper's answer). An overtaken start throws `VisionStartCancelledError`
(vision-browser-owner.ts) and starts nothing. If the helper had already started the browser, the start
ends THAT browser, by the pid and creation time the helper reported (`endStartedBrowser`, the end a
Stop makes), never any other. The callers: `maybeAutoRelaunchBrowser` logs a cancelled relaunch as
cancelled (not as a failure); `startBrowserAtBoot` returns without starting the manager (one started
now would relaunch the browser); `vision:launch` answers with the reason and starts nothing. The
relaunch limit and every time limit are unchanged.

### What the check found, and what each fix does

All nine are taken. Each code change went in red first (the commit before it names the failing cases).

- **MINOR 1, the heartbeat overtook the user's own start.** Start browser clears the relaunch cooldown
  (`resetVisionRelaunchBreaker`), and the heartbeat ticks every 30 s, so a tick during that start began
  a relaunch at once, took a newer number, and cancelled the user's start with a false failure.
  `launchBrowser` now counts the starts running (`startsRunning`, cleared in a finally, however a
  start ends) and `maybeAutoRelaunchBrowser` returns false while one runs, before it takes an attempt.
  The circuit breaker case in vision-browser-teardown.test.ts drove four attempts with no relaunch
  ended in between; each now ends first, as the 30 s ticks and the 15 s cooldown make them.
- **MINOR 2, a Stop ended the browser of a Start that came after it.** Every tracked browser now
  carries the number of the start that made it (`start`; the browser found in its place keeps the
  number of the one it replaced). `stopGlobalVision` keeps the number its own increment gave and
  `endSpawnedBrowserAtStop` leaves a browser whose number is above it. The `endTrackedBrowserNow`
  split is gone: a start nulls a tracked child as it begins, so no case could reach it, and the Stop
  ends an older child by `endOwnChildSync` with no move of the counter.
- **MINOR 3, the end that cannot tell had no test.** Three cases pin it (the browser is tracked,
  recorded and ended at the quit by its pid and creation time; a newer start's tracked browser is never
  replaced; an older browser kept after its own end could not tell does not keep the overtaken one
  from being tracked). The guard is now "no browser of a newer start is tracked", which is what the
  comment said; with these, removing the track-and-record step turns two of them red.
- **MINOR 4, the changelog line overstated the quit.** It is rewritten to what the code does (below).
- **NIT a, three ways left.** (a) The overtaken browser is recorded BEFORE its awaited end and
  forgotten on a definite answer, so an exit in the middle of the end leaves the record that
  `endRecordedVisionBrowser` reads at every start-up. After the merge check, a definite answer then also writes
  again the record of a started browser that is still tracked (an older one, whose own end could not tell, that
  this browser's record had replaced), so that browser is not left tracked with no record. (b) The quit calls `refuseVisionStartsAtQuit`
  first, and `launchBrowser` refuses from then on, so the boot's 1.5 s and 8 s timers cannot start a
  browser after the quit's end (a test cuts `quitTeardown` out of index.ts and runs it against fakes).
  (c) `startGlobalVision` compares a second counter (`stopGeneration`, moved by stops and by no start)
  once `manager.start` returns, and stops a manager that a stop overtook while it started, which had
  taken the place of none with its heartbeat timer and CDP socket and `isGlobalVisionRunning()` true.
- **NIT b, polling for a held port.** `freeDebugPort` takes a `stillWanted` check and throws the cancel
  at the top of each look, instead of polling on for up to 5 s and then saying the port is held (which
  `startBrowserAtBoot` logged as "Vision was not started at boot" when Vision does start).
- **NIT c, the fragment.** The rejection path of `startThroughHelper` and the next launch (not the next
  start) are below.
- **INFO 1, CI.** The lane's tip ran green on a dispatch, on the Windows legs only. The Linux and macOS
  unit legs are skipped on a dispatch, so the Linux and darwin cases here have run only with
  `process.platform` faked on Windows: the PR's ci-run label must run those legs green before merge.
- **INFO 2, the mutants.** Nothing to do; M4 (the track-and-record step removed) and the guard are now
  held by the cases of MINOR 3.

### Every way a start begins, every way it stops being wanted

From the code as merged. Starts: S1 the boot's timers (`startVisionAtBoot`, on the Vision switch's
chain); S2 the Vision switch turned on (`applyVisionSwitch`, on the chain); S3 Start browser
(`vision:launch`, not on the chain, refused while Vision is off); S4 the heartbeat's relaunch (not on
the chain; it does not begin while a start runs, in its cooldown or once its limit is reached).
`vision:start` starts a manager and no browser. Stops: X1 the quit (`refuseVisionStartsAtQuit`,
`stopGlobalVision`, `killSpawnedBrowser`); X2 an exit that cannot wait (hard-exit.ts,
`refuseVisionStartsAtQuit`, `killSpawnedBrowser`, then the process ends); X3 Stop (`vision:stop`); X4 the Vision switch turned off; X5 a newer start;
X6 `vision:start` with a manager running (`startGlobalVision` stops it first: as X3).

Any stop that moves the counter (X1 to X4, X6) or a newer start (X5), landing in a start that is
running, is checked after each of the start's awaits (the previous browser's end, each look at the
debug port, the helper's answer):

| the start is at | what lands | result |
| --- | --- | --- |
| the previous browser's end, or the debug port | X1 to X6 | the start throws the cancel and starts nothing; no browser is left |
| the helper has started the browser, the answer is not read (Windows) | X1 to X6 | the browser is recorded, ended by its pid and creation time, and forgotten on a definite answer, after which the record of an older browser still tracked is written again; one that cannot tell is tracked and recorded (the quit or the next start ends it), unless a newer start's browser is tracked |
| the plain spawn (Linux, macOS, no helper) | any | no await between the check, the spawn and the tracking: nothing is left, and nothing is cancelled after the spawn |
| begun after the quit began | S1 to S4 | refused at its entry: no browser |

Whether a wanted start is cancelled or ended: a start that began before a Stop, the switch turned off or
the quit is cancelled (those are newer than it, and are what the user asked last). A start that began after
the Stop did keeps its browser (the Stop ends only a browser whose start number is below its own). S4 never
overtakes S1 to S3 (it does not begin while one runs). S3 pressed while S1 or S2 is still running is the
newer one: S1 or S2 throws the cancel (the boot returns without a manager, and S3 starts it) and the
browser S3 starts runs; if S3 is the older one, Services shows Start failed with "the browser start was
cancelled by a stop, a quit or a newer start" while the newer start's browser runs. S1 and S2 are on the
switch's chain, so a switch-off waits for them and then stops the browser: ended, as the switch says.

Pairs that can still leave a browser, or a wanted start ended:

- X1 or X2 on Windows while the helper's start is in flight: the app is gone before the helper's answer
  is read, no record yet exists, so nothing here can end that browser; the next launch's scan by profile
  (`freeDebugPort`, needs a start with Vision on) does. An exit in the middle of the overtaken browser's
  awaited end leaves its record, which every start-up ends it by (Windows).
- The rejection path of `startThroughHelper` (the helper times out, crashes, or says something that
  cannot be read) while a start is overtaken: the browser may run, `launchBrowser` throws a generic error
  and not the cancel, and nothing tracks it. It predates this lane. The next launch's scan by profile ends
  it, which may be far off after a Stop.
- Two browsers that both ended with "cannot tell": one browser is tracked at a time, the newer one; the
  other is left for the next launch's scan by profile.
- X2 did not call `refuseVisionStartsAtQuit` at first; since the fixes before the release it does, as the
  quit (`hard-exit.test.ts`, `vision-start-race.test.ts`).
- A manager, not a browser: a Start browser pressed while a Stop's manager is still stopping keeps its
  browser, but its nudge reaches the manager being stopped, so Vision reads off while the browser runs, until
  Start browser is pressed again or the app quits. Two `startGlobalVision` calls that overlap (the boot's tail
  and Start browser within the boot's first seconds) leave the first manager's heartbeat timer and CDP socket
  running behind the second. Neither is a browser left running; neither is changed here.

### Tests

tests/unit/main/vision-start-race.test.ts (50 cases, no program is started): a quit, a hard exit, a
Stop and the Vision setting switched off, each landing before the helper is asked and, on Windows,
while the helper has started the browser and its answer is not read; a newer start overtaking an older
one at both points, and one that waits on the previous browser's end; the heartbeat relaunch overtaken
by a Stop, and one that lands during the user's own start (it does not begin); a Stop whose manager stop
is slow with a start after it (Windows and Linux); the end that cannot tell, three ways; the record while
an overtaken browser's end runs; the record of an older tracked browser that stays when the overtaken start's own end answers; a start after the quit; a manager a stop overtook while it started; a
start that waits for a held port; the plain spawn on linux and darwin; and controls where nothing lands.
Each asserts nothing runs but a bystander process (never ended), no record, no end by a pid alone.
The lane's tip went in red first (19 failing at 0e6c5e8ce). Two cases in
vision-follows-switch.test.ts pin the callers (a cancelled boot start starts no manager; a cancelled Start
browser answers and starts nothing); tests/unit/main/vision-quit-start.test.ts pins the quit's order.

### What is left

- The cases of "Pairs that can still leave a browser" above.
- Never reproduced in a live run; the live smoke of a quit during a start belongs to the pre-stable
  round, not this change.
- Not run on the macOS and Linux legs of CI: the cases for the plain spawn have run with
  `process.platform` faked, on Windows.

### CI on the merged tip (run 50207990187 on 7efc0aa0c, windows_tests and snap_e2e)

Every job that ran was green except Snap e2e (windows-2025): Test part 1 to 4 on windows-2025 and on
windows-11-arm, Build and native tests on both, Codex CLI minimum and pinned on ubuntu, macOS and
Windows, and Changelog in sync. 28 jobs were skipped by the workflow's own conditions, among them the
matrix jobs of the other systems (Test, Paste e2e, Escape stall stress, Helper); nothing in this run ran
the POSIX close with real processes.

Snap e2e lost D6 NOT LOADED BY THE NEW SNAP (tests/e2e/snap-windows.spec.ts:1637 at the merged beta.40 tree, 1620 when the run ran) and nothing else in
the Snap spec (19 passed, 27 skipped and 11 did not run behind the failed one; the Accounts, window
motion, tab toast, sidebar, Services shots, Sentinel and later checks all passed). The loss is the known
baseline of CONTEXT.d/2026-12-17-b40-app-end.md ("CI on the lane's tip, and one test it loses",
SNAPD740), in a different test: the app exited by itself with code 3221226356 (0xC0000374), the test then
threw "electronApplication.evaluate: Target page, context or browser has been closed" (the spec's
loadedModules, line 561 when the run ran and 570 at the merged tree, called at 1638), the worker's teardown ran out at 30 s, and the end reading named
the vision browser the app had started directly ("The session helper is not in this install"): a
chrome.exe with 12 processes of its own whose parent, pid 9176, no longer ran. The app's log ends at the
last Snap press and prints no quit line, so the quit path this lane changed (quitTeardown, the start
counter) did not run; the app was gone before. The same exit code was lost in D7 in run 50183557880,
before this lane, and in run 50198073622 on c71a6bcab, which does not contain this lane. This is the
baseline, not a new item; it was recorded and the run went on, and it was not re-run.

What it shows for this lane: a browser the app started directly is left behind when the app dies by
itself, and nothing ends it afterwards (the app's record is written only for a browser the session
helper started). That is a crash of the app, not a start overtaken by a quit, a Stop or a newer start,
so it is outside this change.

### Review gates

No adversarial pass is run in a beta; this is the note, and the pass is due in the pre-stable round (ADR-009).
The paths of the adversarial-review table that this lane touches, and how:

- **`src/main/vision-manager.ts` (`src/main/vision*`).** It starts and ends a browser process. A start now
  takes a number and is overtaken by a stop, a quit or a newer start at each of its awaits; it then starts
  nothing, or ends the one browser it had started. A browser the session helper started is ended by the pid
  and the creation time the helper reported (the helper's end mode, `endStartedBrowser`), never by its pid
  alone, so a pid that another program has since taken ends nothing. The record of that browser
  (`vision-started.json`) is written atomically and owner-only (`atomicWriteFileSync`, mode 0o600), holds a
  pid and a creation time and nothing else, and is read back only when it is exactly that; one that does not
  read is removed and ends nothing. No program, argument, port, URL or listener of a started browser changes.
- **`src/main/vision-browser-owner.ts` (`src/main/vision*`).** One new error class,
  `VisionStartCancelledError`; nothing else in the file.
- **`src/main/conductor-mcp-server.ts`.** The boot start's catch only: a cancelled start is logged and Vision
  is not started. No route, listener, token or argument changes.
- **Not on the table:** `src/main/index.ts` is touched in `quitTeardown` (it calls `refuseVisionStartsAtQuit`
  before `stopGlobalVision`), which is not a path of the table. No IPC channel, preload file, PTY argv,
  credential or keychain code, updater, or `webPreferences` is touched.

No file of the SSH statusline blast radius is touched, so the live SSH matrix does not apply.
