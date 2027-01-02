## 2026-12-18 -- The Snap e2e lost the app at D7 run 1: the test's own process report corrupted main's heap, not the previous Snap (beta.40)

Branch fix/b40-snap-previous-crash, from the beta.40 integration branch at eb0ec42ce.

### What was lost

The Snap e2e job (tests/e2e/snap-windows.spec.ts, windows-2025) lost the app twice on 17 Dec 2026, in
runs 50179702830 and 50183557880. Both times it happened at D7 FORCED FAILURE run 1, the first press that
the previous Snap takes (the new engine's helper is missing). The app printed
"[snap] previous engine: loaded; it takes this press" and then ended by itself; the second run's log
prints its exit code, 3221226356 (0xC0000374, STATUS_HEAP_CORRUPTION), and the first run's prints none.
After that:

- D7's finally called app.evaluate, which failed and hid the first error;
- D7 runs 2 and 3, and D8 to D13, did not run;
- the vision browser held Playwright's pipe until the 30 s worker teardown.

The previous Snap is a user path: it is the fallback when the new engine's helper cannot start, and an
engine a user can choose. So it was the first suspect.

The app was lost the same way in four Snap jobs before this lane merged: three runs of the integration
branch (50179702830, 50198073622 and 50207990187) and one run of the SNAPEND40 lane branch (50183557880, on
fix/b40-app-end). These are this same cause: in each, the Snap spec's R1 (and D6) had already run Node's
report inside that app, and the app was found gone by itself at the next test or at D6. Three of the runs
threw "Target page, context or browser has been closed" in the test that was running; the fourth, D2 in
50198073622, failed on its overlay wait ("lost", main wrote no [snap] or [screenshot] line). In all four the
worker's teardown ran out at 30 s. The end reading of SNAPEND40 (helpers/app-end.ts) named the vision
browser as the holder of the app's output in the three runs that had one (50183557880, 50198073622 and
50207990187); 50179702830 came before that reading existed. The exit codes are as the logs print them:

- run 50179702830 (on eb0ec42ce): D7 FORCED FAILURE run 1. No exit code is logged: the end reading of
  SNAPEND40 (helpers/app-end.ts) did not exist yet.
- run 50183557880 (SNAPEND40 lane branch, on 83ca177a7): D7 run 1 again, exit code 3221226356 (0xC0000374).
- run 50198073622 (on c71a6bcab): D2 RECTANGLE run 1, with R1 already read in that app. Exit code
  3221226356 (0xC0000374).
- run 50207990187 (on 7efc0aa0c): D6 NOT LOADED BY THE NEW SNAP. Exit code 3221226356 (0xC0000374).

No dump was kept for any of the four (LocalDumps came with this lane). They are matched to the cause by
the pattern (the test after R1 or D6, the code where it was logged) and by what the probes found, not by a
dump of their own.

### The numbers

Each probe ran for an hour on four windows-2025 runners, with a WER LocalDumps dump of electron.exe and
cdb on Microsoft's and Electron's symbol servers. The probe branch was never merged and is deleted.

Probe 1 (run 50191932453). The body of commit 7f0ae735a, and the comments it first gave
helpers/loaded-dlls.ts and the spec, said "16 times in about 250 runs" on "four windows-2025 runners" and
gave 0xC0000374 for all 16. That is superseded by this section, which the check of the lane corrected from
the dumps:

- Two plain arms (a windows-2025 runner each) ran the Snap spec up to D8.1. Each run used a fresh app.
  Across 266 runs the app was lost 16 times: 12 at 0xC0000409 inside the report (fail-fast or a GS check
  in WrappedUnDecorateSymbolName, a CFG check in dbghelp, or an exception in dbghelp's undecorator), 2 at
  0xC0000374 inside the report (3504 and 6920: FreeIt and uv_os_environ), and 2 at 0xC0000374 at D7 run 1.
- In 14 of the 16, the crash came while the test was inside R1 or D6. The 14 dumps are in
  node::report::WriteNodeReport and dbghelp. That covers SymInitialize, UnDecorateSymbolName, SymCleanup
  and FreeIt, plus uv_os_environ in the report.
- In the other 2, it came at D7 run 1, the test right after D6, at 0xC0000374. Those 2 dumps are
  different: the heap is first touched after the report, while main loads node-screenshots (LdrLoadDll,
  then a TLS vector allocation) or frees in it.
- A third arm (the page-heap runner) used full page heap on node-screenshots' allocations. It lost the app
  in 35 of 118 runs, and every one of its 33 dumps was in the report's dbghelp calls. In 410 previous-Snap
  presses under page heap, the add-on did not trip once.
- The fourth arm had no report: it made previous-Snap presses from 552 fresh apps, each cancelled
  through the library's own message. That was 1,656 presses with no loss, and 552 of them were the
  first press in their app.

Probe 2 (run 50202214873) used the fix below, with two arms plain and two under page heap. Each run went
up to D9:

- 502 runs and 2,500 previous-Snap presses, with no loss and no dump. That includes 246 runs under page
  heap, against 35 losses in 118 such runs before the fix.
- D6, R2 and D9 passed in all 500 runs that got past the launch, so the outside list was read every time.
- The 2 runs that did not get past the launch stopped at "escape unanswered". That is a launch stall
  that comes before any Snap and is not this lane's.

### The cause

R1, D6 and R2 read "what main has loaded" with process.report.getReport(), run inside the app's main
process. On Windows, Node's report walks main's native stack with dbghelp, inside a process of many
threads, and that corrupted main's heap. Windows sees the corruption either at once (R1, D6) or at the
next large heap call. At D7 run 1 that call is the add-on's first load, and that is why the previous
Snap looked guilty. The app never calls process.report itself (no use in src/), so no user can reach
this crash. The first two losses (runs 50179702830 and 50183557880) have no dump: they are matched to this
cause by their pattern, D7 run 1 straight after D6 and, where the code is logged, 0xC0000374 after the
"loaded" line.

### What changed

- `test(e2e)`: tests/e2e/helpers/loaded-dlls.ts lists the process's loaded files from OUTSIDE it, with
  Get-Process. Main is asked only for its pid and its module cache. D6 now requires that list to be
  read, and D9 requires node-screenshots to appear in it, so D6's negative check is not empty. This was
  red first: three spec checks in tests/unit/e2e-loaded-dlls.test.ts failed before the change.
- Making the next crash speak, step 1 of the lane:
  - The Snap e2e job keeps a WER LocalDumps dump of electron.exe. This is set on the runner only,
    written to a folder outside the app's data dir, and uploaded only when the job fails.
  - D7's set-back and readSlowing's run only while the app runs, and say its exit code
    (helpers/app-exit.ts).
  - closeIsolatedApp ends the vision browser that a crashed app left behind. It names that browser by
    the pid it was started with, its CDP port and its chrome-debug-<port> profile, never by process name
    alone (helpers/vision-leftover.ts). As merged into beta.40 it does this from the one process list that
    the end reading of SNAPEND40 already makes (helpers/app-end.ts readAppEnd), and only when that
    reading found the app's output still held after the tree kill; the end has what that list left of
    its limit (END_LIST_LIMIT_MS), as one deadline for all its ends (two browsers of one start share it,
    each taskkill gets what is left of it, under 500 ms it is said as not ended), so the close keeps its
    30 s hook. Windows only: Linux and macOS end
    the vision browser before the group kill (VISRACE40, killProcessTree), and neither end acts on the
    other's system.
  - vision-manager logs the pid of a browser it spawns (the app's own start).
- `fix(e2e)`: loadedDlls reads once more after 250 ms when its first read fails or answers no list (a
  module list can fail for a moment while the target's loader list changes), and no more. A first read
  that its own 30 s timeout ended (the error's killed flag or signal is set: a PowerShell that hung) is
  not read again, so a hang blocks the worker 30 s, not 60 s. This was red first in
  tests/unit/e2e-loaded-dlls.test.ts.

No product behaviour changed. No changelog line was added, because a user would not notice this.

### Left

- The previous Snap itself showed no fault: 0 losses in 4,156 presses in runs with no report (1,656 from
  fresh apps, and 2,500 in probe 2, 1,225 of them under page heap on its add-on). The 2 losses in probe 1's
  1,657 report-run presses (D7 run 1) came right after the report, as set out above, and are not in the
  4,156.
- The launch stall "escape unanswered" came twice in 502 runs. It belongs to the launch code, not to Snap.
- Whether dbghelp's corruption is Node's or Electron's to fix upstream was not pursued, because the app
  does not use the report.
- Why it began when it did is not answered. The same report ran in R1 and D6 in all 81 Snap jobs from
  15 Dec to 17 Dec 23:30, and none lost the app at R1 or D6; only 2 failed at D7, both in the last hour of
  that range. At the probe's in-report rate (14 in 266, 5.3%) about 4 losses would be expected in 81
  jobs, and none has a probability of roughly 1.3%. After that range the integration branch lost D2
  (run 50198073622) and D6 (run 50207990187) as well. So the probe made the fault worse, or something on the
  runner fleet changed around 17 Dec 23:00; the cause of that gap is not known. Read D7, and R1 to D6, in
  the next few Snap jobs after the merge; the crash dumps now cover any repeat.

### ADR-009

This lane touches one path of the adversarial-review table (.claude/skills/adversarial-review/SKILL.md):
src/main/vision-manager.ts, which the table lists as src/main/vision*. The change is one info line, in
runStart, that names the pid of the browser the app spawned ("The app spawned the vision browser (pid N)").
It adds no input, no argument and no channel, and the app reads nothing back from the line. An earlier
version of this section said that none of the table's paths was touched; that was wrong about this file.

The pass for beta.40's listed paths runs on the integration branch before its pull request to beta, as for
the other beta.40 lanes; this line is in what it reads. Of the other paths, none was touched:

- no IPC or preload;
- no MCP server;
- no PTY argv;
- no credentials;
- no updater;
- no webPreferences;
- no runtime dependency.

The other changes are to tests, and to the CI job: a Windows Error Reporting setting on that runner only,
never in the app or its installer.
