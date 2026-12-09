## 2026-12-09 -- beta.33 lane P0, the performance probes for the measured read (scripts/perf only)

Lane P0 of beta.33, on branch perf/b33-p0-probes, on top of 0ef8e3dde (2.1.3-beta.32). The owner,
2026-12-08: "OK then 33 we start focussing on the core performance enhancements". The planning read
named what to measure before any fix; this lane builds those measures into the existing B1 harness
(`scripts/perf`, README.md there) and changes no product code: nothing under `src/`, no boot marks,
no fix. The harness still runs only on the Windows test VM (Hyper-V guest and CCC_PERF_TEST_VM=1).
Nothing was run against the app here: the matrix runs on the VM, after this lands.

### What changed

- The fake Claude CLI the harness starts (`scripts/readme-shots/stage/fake-claude.js`, with
  `fake-mode.js`) takes load knobs from `load` in `fake-stage.json`, all off unless named: status
  file writes a second with duration and tokens moving on every write; output chunks a second in
  three shapes (spinner update, reply line, tool call with 12 result lines; about 14 KB a second
  at 30); a synthetic 2-3 MB rewrite of the profile home's `.claude.json` every N seconds (inside
  the staging root only, over a JSON object only, through a temporary file); and a `fill` mode
  that prints 10,000 lines once. `gen-sessions.cjs --load <spec>|off` and `--mode fill`.
- The counters (`lib/page-probes.cjs`, installed in the page and in main; `lib/probes.cjs`, the
  arithmetic): Services pushes a minute and KB a push, status-line updates a second, terminal data
  calls and KB per session a second against main's PTY chunks, React commits and fibers a second
  (a stand-in for the React DevTools hook, put in with one page reload before Resume),
  Performance.getMetrics deltas, main's `.claude.json` reads, account identity, the identity poll
  alone and the Services publish in the main CPU profile (a new `identity` row in
  `service-map.json`), renderer and
  GPU CPU focused and unfocused with frames in 5 s (contentTracing), and cold starts: process start
  to window shown and the processes (reg.exe) the app starts in its first 20 s
  (`watch-starts.ps1`).
- `run-matrix.cjs --probes`: N 1, 8 and 25, idle and busy one-minute windows, a profile at every N,
  the focus windows at N=8, a fill window at N=25, five cold starts; `--app-exe` picks the build
  (its product version is recorded), `--label` names it. The B1 grid is unchanged.
- `report.cjs`: "The beta.33 probes" per folder, and `--before <dir> --after <dir>` writes
  `compare.md` and `compare.json` (each figure of each window both builds measured, and the cold
  starts).

### Decisions

- The knobs went into `fake-claude.js`, the CLI the harness actually launches (claude.cmd in the
  staging NPM_BIN), not into the helper's Rust test CLI, which the harness never starts.
- The B1 report's "Accounts" row loses the identity recheck to the new `identity` row.
- `functionTimes` counts a name the bundle renamed with a `$N` suffix as the name.

### Review round (one independent review, every finding fixed)

- The focused window's frames were traced with the page unfocused, and its settle ran unfocused:
  the focus emulation lived in the window's own CDP session and ended with it. Now
  `cdp-sample.cjs holdFocus` keeps a session of its own with the emulation on, and
  `run-matrix.cjs runPhase` holds it from before the focus change through the settle, the window
  and the frame trace. The window's own session never touches the emulation (it is the page's: a
  session that switched it off would end the hold). The page's focus and motion mark are recorded
  as each frame trace starts and ends, and the hold's outcome goes in the window record.
- Every CLI on a profile rewrote that profile's `.claude.json` on its own timer, so the file
  changed once a period per session. Now the first CLI in each period of the clock writes it and
  the rest leave it (the file's modification time is set to the write's start, so one CLI with a
  late timer and a slow write still lands in the next period).
- The report shows the page's focus and motion mark for every window, not only the focus windows
  (on the VM the ordinary windows run with the page unfocused), and a before and after whose page
  focus differed are flagged.
- The `identity-poll` row is renamed `identity`: it holds every `.claude.json` read and parse from
  any caller, plus the poll's recheck. The poll alone is `recheckSessionIdentityAsync`'s inclusive
  time, a figure of its own.
- A React fiber walk that threw voids that window's fiber figures, and the count is shown.
- A start whose first poll already finds the window shown has no time, only a bound
  (`shownByMs`), is counted (`shownUnmeasured`) and is left out of the median, so a late first
  poll never reads as a slow start.

### Recheck round (one independent recheck, both findings fixed)

- The review round had moved a cold start's app check before its first attach to main's
  inspector. That check is two PowerShell queries (the recorded process, then the port's owner),
  timed at 4.2 s per start on a desktop, longer than a warm start takes to show its window, so
  nearly every start would have been a bound with no time, and the rest would have been timed with
  two PowerShell processes and a WMI query on the VM's CPUs. Now `run-matrix.cjs coldStart`
  attaches as soon as the inspector answers and checks the app on both ports straight after the
  window shows (`checkStagedApp`, as before the review round); `checkStartingApp` is gone. This is
  the one attach checked after it is made, an exception the README states with its cost: both
  ports were seen free before the start, launch.js has just started the app, and each poll only
  reads main's clock, uptime and whether a window is visible (a test pins that expression).
- "Focus emulation held" meant only that the hold started without an error. It is now yes only
  when the page still read focused as the hold was let go, else no (failed), no (lost) or no (not
  read); `compare.md` also flags a window whose hold did not hold in either build, which a
  before and after that lost it the same way would otherwise hide.

### Open points

- The page reload before Resume (for the React hook) is not yet watched on the VM; a run records
  when the Resume prompt does not come back.
- The focus hold rests on Chromium keeping the emulation while the session that set it is open,
  and on other sessions that never set it leaving it alone. This is not yet watched on the VM; the
  per-window focus table shows whether it held.
- How often main's inspector answers only after the window shows is not known until the VM runs;
  the cold-starts table counts those starts.
- Not built: a first-of-the-day cold start, a start under `--inspect-brk`, and the close-20-tabs
  step.
- The probes cost something (one more listener per counted stream, a JSON copy of each Services
  push, a wrapper round main's readFileSync); both builds carry the same cost.
- The VM's renderer and GPU figures do not transfer to a desktop with WebGL terminals, and the fake
  CLI is a stand-in for Claude Code.

### Security (ADR-009)

No security-sensitive path is touched: no IPC handler, preload, Electron webPreferences, PTY argv,
credential or updater code, and no runtime dependency. The harness's own reach is unchanged (the
installed app on the test VM, on a staging root). The new main-side probe wraps fs.readFileSync
inside that test app for one run and only counts; the profile rewrite refuses any path outside the
staging root. The cold start's polls of main's inspector now run before the app check, not after
it: read-only, on the test VM, with both ports seen free first and the check straight after. No
ADR-009 path is touched, so nothing is added to the aicc_planning #320 list.
