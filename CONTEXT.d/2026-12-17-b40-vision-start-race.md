## 2026-12-17 -- VISRACE40: a browser start that a quit, a Stop or a newer start overtakes no longer leaves Chrome running (beta.40)

Built on c052d6d50 (the beta.40 integration branch), branch fix/b40-vision-start-race. Issue #800.
It ships in 2.1.3-beta.40. Found by reading only, while another lane traced an end-to-end test's end;
never seen in a run, and unmeasured: a headless Chrome is about 9 processes and a few hundred MB, and
it ran until the next quit or start of the app ended it. The 2.1.3 goal is that no program the app
started is left running.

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
Stop makes), never any other, and writes no record; if that end cannot tell, it is tracked and recorded
as any started browser is (unless a newer start's browser is tracked), so the quit or the next start
ends it. `killSpawnedBrowser` is split so a Stop's own end of the app's child
(`endTrackedBrowserNow`) does not overtake a start that came after the Stop began. The callers:
`maybeAutoRelaunchBrowser` logs a cancelled relaunch as cancelled (not as a failure); `startBrowserAtBoot`
returns without starting the manager (one started now would relaunch the browser); `vision:launch`
answers with the reason and starts nothing. The relaunch limit and every time limit are unchanged.

### Tests

tests/unit/main/vision-start-race.test.ts (23 cases, no program is started): a quit, a hard exit, a
Stop and the Vision setting switched off, each landing before the helper is asked and, on Windows,
while the helper has started the browser and its answer is not read; a newer start overtaking an older
one at both points, and one that waits on the previous browser's end; the heartbeat relaunch overtaken
by a Stop; the plain spawn on linux and darwin; and controls where nothing lands. Each asserts nothing
runs but a bystander process (never ended), no record, no end by a pid alone. The test went in red
first (19 failing at 0e6c5e8ce). Three mutants, each turned a test red and was put back: the check
after the previous browser's end removed, the end of the overtaken helper-started browser removed,
the counter no longer moved by `stopGlobalVision`. Two cases in vision-follows-switch.test.ts pin the
callers (a cancelled boot start starts no manager; a cancelled Start browser answers and starts nothing).

### What is left

- A quit that ends the process while the helper's start is in flight: the app is gone before it reads
  the pid, so nothing here can end that browser; the next start's scan by profile (`freeDebugPort`)
  does, as before.
- A boot start whose timer fires after the quit began (the 8 s fallback) begins after the quit, so it
  is not overtaken in this sense; the process is already exiting. Not changed.
- `startGlobalVision`: a Stop that lands during `await manager.start` does not see the manager (it is
  assigned after), so a manager with its heartbeat timer, but no browser process, can outlive the
  Stop. A separate, smaller defect; not changed here.
- Never reproduced in a live run; the live smoke of a quit during a start belongs to the pre-stable
  round, not this change.

### Review gates

vision-manager.ts starts and ends a process, so ADR-009 applies in spirit: the adversarial pass is
deferred in betas and the pre-stable round covers it. No file of the SSH statusline blast radius is
touched, so the live SSH matrix does not apply.
