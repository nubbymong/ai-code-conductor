## 2026-12-18 -- The Snap e2e lost the app at D7 run 1: the test's own process report corrupted main's heap, not the previous Snap (beta.40)

Branch fix/b40-snap-previous-crash, from the beta.40 integration branch at eb0ec42ce.

### What was lost

The Snap e2e job (tests/e2e/snap-windows.spec.ts, windows-2025) lost the app twice on 17 Dec 2026, in
runs 50179702830 and 50183557880. Both times it happened at D7 FORCED FAILURE run 1, the first press that
the previous Snap takes (the new engine's helper is missing). The app printed
"[snap] previous engine: loaded; it takes this press" and then ended by itself with 3221226356
(0xC0000374, STATUS_HEAP_CORRUPTION). After that:

- D7's finally called app.evaluate, which failed and hid the first error;
- D7 runs 2 and 3, and D8 to D13, did not run;
- the vision browser held Playwright's pipe until the 30 s worker teardown.

The previous Snap is a user path: it is the fallback when the new engine's helper cannot start, and an
engine a user can choose. So it was the first suspect.

### The numbers

Each probe ran for an hour on four windows-2025 runners, with a WER LocalDumps dump of electron.exe and
cdb on Microsoft's and Electron's symbol servers. The probe branch was never merged and is deleted.

Probe 1 (run 50191932453):

- Two arms ran the Snap spec up to D8.1. Each run used a fresh app. Across 266 runs the app was lost
  16 times, to 0xC0000374.
- In 14 of the 16, the crash came while the test was inside R1 or D6.
- In the other 2, it came at D7 run 1, the test right after D6.
- All 16 dumps are in node::report::WriteNodeReport and dbghelp. That covers SymInitialize,
  UnDecorateSymbolName, SymCleanup and FreeIt, plus uv_os_environ in the report. The 2 at D7 are
  different: the heap is first touched after the report, while main loads node-screenshots (LdrLoadDll,
  then a TLS vector allocation) or frees in it.
- A third arm used full page heap on node-screenshots' allocations. It lost the app in 35 of 118 runs,
  and every one of its 33 dumps was in the report's dbghelp calls. In 410 previous-Snap presses under
  page heap, the add-on did not trip once.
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
this crash.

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
    its limit (END_LIST_LIMIT_MS), so the close keeps its 30 s hook. Windows only: Linux and macOS end
    the vision browser before the group kill (VISRACE40, killProcessTree), and neither end acts on the
    other's system.
  - vision-manager logs the pid of a browser it spawns (the app's own start).

No product behaviour changed. No changelog line was added, because a user would not notice this.

### Left

- The previous Snap itself showed no fault: 0 losses in 4,156 presses (1,656 from fresh apps, and 2,500
  in probe 2, 1,225 of them under page heap on its add-on).
- The launch stall "escape unanswered" came twice in 502 runs. It belongs to the launch code, not to Snap.
- Whether dbghelp's corruption is Node's or Electron's to fix upstream was not pursued, because the app
  does not use the report.

### ADR-009

None of the paths on its list was touched:

- no IPC or preload;
- no MCP server;
- no PTY argv;
- no credentials;
- no updater;
- no webPreferences;
- no runtime dependency.

The changes are to tests, the CI job's runner registry, and one log line in vision-manager.ts.
