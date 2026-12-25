# Service overhead harness (Windows test VM, and a GitHub-hosted Windows runner)

What each part of the app costs, idle and busy, with 1, 10 and 25 sessions: per process CPU, memory,
handles and I/O, the main process broken down by service, and the renderer's own figures. It measures
the **installed** app on the test VM, on a README staging root, never on anyone's own machine and
never on the VM user's own app data. Nothing here ships: `package.json` `build.files` names the few
scripts the app needs, and this folder is not one of them.

It runs only on the test VM or on a GitHub-hosted Windows runner ("The proof in CI" below):
`run-matrix.cjs` refuses unless the machine is a Hyper-V guest (Win32_ComputerSystem model "Virtual
Machine") or a GitHub-hosted runner (`GITHUB_ACTIONS=true` and `RUNNER_ENVIRONMENT=github-hosted`), and
`CCC_PERF_TEST_VM=1` is set, so a desktop that sets the variable by mistake is still refused. After each start it checks that both debug ports are held
by the app `launch.js` started (pid, executable and start time from its record), and the standalone
`cdp-sample.cjs` and `main-inspector.cjs` commands make the same check before they attach. A cold
start is the one exception: it polls main's inspector from launch and makes the check once the
window shows ("What the probes do not tell" below).

The numbers are relative, not absolute. The VM runs the app in session 0 (started from SSH), which
forces DOM terminals (`--dom-terminals`) and software GL, so renderer and GPU figures do not match a
desktop with WebGL terminals. The fake Claude CLI is not Claude Code: it writes its status file every
2 s while busy (twice a second under the probes' default `--load`, "The fake CLI's load knobs" below)
and sends no hook events unless `--load hooks=2` asks. Defender is on, but the VM does not reproduce a desktop's file churn;
I/O operations per second is the proxy (read and write operations, pipes and sockets included).

CPU comes from each process's cycle count. Windows charges a process's user and kernel time by
sampling at the clock tick (15.6 ms), so a process that runs in short bursts woken by timers can read
low or high: on the VM at N=25 busy the console hosts read 0.03 % of a core from those times against
3.44 % from their cycles, and the GPU process 6.14 % against 3.66 %. The sampler also reads every
process's cycle count (QueryProcessCycleTime, through PowerShell's Add-Type: nothing is installed),
and the counter's rate, measured on a spinning thread when the sampler starts (every window has its
own sampler, so its own header). The counter has one fixed rate on a machine, but a busy machine takes
the core from the spinning thread and the reading comes out low, which makes every percentage of that
window come out high: on a 2,445 MHz runner the counter read 2,436 million cycles a second at rest
and 2,055 and 1,980 in the two windows with 25 working tabs, and one two-hour window of another build
read 740 where the same machine's window at rest read 2,290 (run 50041312030). So the report uses ONE
rate for a whole results folder (one machine): the highest any of its windows read. When even that is
more than 2 % under the processor's own MHz (no window was read at rest) it uses the MHz as cycles a
second, and the report says so. The rate is never carried from one folder to another. report.json
keeps each window's own reading (`windows[].cyclesPerSec`) and the folder's rate with where it came
from (`cycleRate`). Every mean and p95 comes from the cycles. The report marks a cell that does not: `a` for the app's own figure
(`app.getAppMetrics()` between the window's two snapshots), `w` for Windows' tick-sampled time,
which is neither a lower nor an upper bound. Both are also shown beside the cycle figure in each
window's own table.

## The parts

| File | Does |
| --- | --- |
| `run-matrix.cjs` | Runs the grid on the VM and leaves every reading in one folder. |
| `gen-sessions.cjs` | Writes N Claude sessions into the staging session state, the fake CLIs' `mode` (idle, busy or fill) and load knobs (`--load`), and one service off for an ablation. On its first run it keeps the seeded transcripts and databases, and it puts them back before every run, so no run starts from files an earlier run grew. |
| `load-sidecar.cjs` | While busy, appends one transcript line per session every 5 s, so Tokenomics and session logging have work. It ends with the runner. |
| `sample-processes.ps1` | Every 5 s: CPU cycles, CPU time, private bytes, working set, handles, threads and I/O counts per process (Win32_Process and QueryProcessCycleTime). Read-only. |
| `cdp-sample.cjs` | The app window over CDP (raw WebSocket, no Playwright): Performance metrics over one held session, a renderer CPU profile, the `prefers-reduced-motion` A/B/A, the Services rows, a page opening (`page`), and the Resume press at start-up. |
| `main-inspector.cjs` | The main process over its Node inspector: `app.getAppMetrics()` (it names each service worker by the serviceName it was forked with; their command lines are identical), which process draws which window, a main CPU profile, and the bundle's files for naming its frames. Electron runs Node's loop inside its own, so `performance.eventLoopUtilization()` reads zero in main; the profile's busy share is the main JS thread figure. |
| `service-map.json` | Which main-process code is which service, by function name or the top-level function or class it sits in (main is bundled into `out/main/index.js` and chunks, but not minified). One row per Services registry row that runs in main, plus the other main-process work by name. |
| `report.cjs` | Turns one or more results folders into `report.md` and `report.json`. With `--before` and `--after`, two builds side by side (`compare.md`). Runs anywhere. |
| `lib/page-probes.cjs`, `lib/probes.cjs`, `watch-starts.ps1` | The beta.33 probes: the counters installed in the page and in main, their arithmetic, and the process-start watcher for cold starts (below). |
| `lib/aggregate.cjs`, `lib/classify-process.cjs`, `lib/guard.cjs` | The arithmetic, the process roles, and where the harness may run. Unit-tested on any machine (`tests/unit/scripts/perf-*.test.ts`). |

It reuses the README staging (`scripts/readme-shots/stage`): `seed.js` makes the throwaway root,
`launch.js` starts the installed app on it with `--remote-debugging-port` and `--inspect` in an
isolated environment, and `fake-claude.js` draws the sessions. `fake-claude.js` reads the `mode`
`gen-sessions.cjs` writes (through `fake-mode.js`); with no mode in its `fake-stage.json`, as in the
README pipeline, it runs exactly as it did before the harness.

## The grid

For each N in 1, 10 and 25: write the sessions, start the app, press Resume and open each session once
(a resumed tab starts its terminal only when it is first opened), wait until N session CLIs run,
settle 5 min, measure an idle window of 3 min; switch the fake CLIs to busy and start the transcript
writer, settle 5 min, measure a busy window of 3 min; stop the app. At N=25 each window is followed
by a 60 s renderer and main CPU profile, then (after a 15 s gap) a reduced-motion A/B/A of 3 x 60 s:
as is, with `prefers-reduced-motion: reduce`, and as is again, so drift shows as a difference between
the two as-is parts. Then five ablation runs at N=25 busy: all services on, Tokenomics, session
logging and the hooks gateway each switched off, and all on again. The two all-on windows bracket
the others; they are too few for a noise figure on their own (two can agree by chance), so read the
savings from two runs of the grid together (below). About 115 minutes. `--dry-run` prints the plan and its length;
every number is an option (see the top of `run-matrix.cjs`).

Each window settles 5 minutes, as the plan sets: the busy window follows the idle one on the same
app start, but the transcript writer and the busier CLIs start only then, and the Tokenomics worker
walks every transcript once every 5 minutes. The report estimates for each window whether one of
those walks falls inside it (from the app's start and the walk's fixed period: the app does not
report when a walk ran).

Every number is relative to the run's own windows. To read a difference between two cells, run the
grid twice and give `report.cjs` both folders: the first folder's report then has each cell's mean and
spread across the two runs, and the ablations read once against all four all-on windows together.

Between runs the app's process tree is recorded, the app is stopped with `launch.js stop`, and
whatever of the tree outlives the stop is ended by pid and start time (console hosts and shells
included). `taskkill /T` exits non-zero when a member of the tree has already ended by the time it is
reached, which most stops on the VM hit; `launch.js stop` treats that as success once the app itself
has ended. The vision browser is a child of the app's main process, so the tree takes it with the
rest; a process of the run that has left the tree by then (an earlier run had to end a vision browser
process that way) is ended by the runner when its command line names the staging root. Each run's
report lists what it had to end.
The next run waits until no app process is left and ports 9333 and 9229 are free; if they do not free
up, or cannot be checked, it stops the whole grid rather than measure on top of a leftover. It refuses
to start while any app instance (installed or a development Electron) runs.

## Running it

On the VM, in a checkout with `node_modules` (`npm ci`) at the commit to run, with the build to
measure installed. Start it through WMI from SSH, so it and the app it starts run in session 0,
outside the SSH session's job (an SSH session's processes end with it). Put the run in a `.ps1` on
the VM (placeholders in angle brackets):

```powershell
# <run folder>\perf-run.ps1
$env:PATH = 'C:\Program Files\nodejs;' + $env:PATH
$env:CCC_STAGE_ROOT = '<a new, empty folder>'
$env:CCC_PERF_TEST_VM = '1'
Set-Location '<checkout>'
node scripts\perf\run-matrix.cjs --prepare --app-version <installed version> *> '<run folder>\perf-run.log'
```

and start it from the SSH session:

```powershell
Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File <run folder>\perf-run.ps1'; CurrentDirectory = '<run folder>' }
```

It returns at once with the new process's id. Follow the run from SSH with
`Get-Content '<run folder>\perf-run.log' -Tail 20`; the results folder's `run.log` has the same lines.
`--prepare` seeds the root as the README pipeline does (seed, first start and stop, re-seed, all with
`--dom-terminals`). Results land in `<root>\perf-out\<time>` (or `--out`, which must be inside the
root). Then, anywhere:

```
node scripts\perf\report.cjs <results folder> [<second results folder>] [--functions RateLimitBar,handleSelectionChanged]
```

Copy the results folder out of the root before removing it, then undo the staging as the README
pipeline does: `seed.js --restore` (it removes the marked `C:\dev` project folders), then delete the
root.

## What the report holds

- The runs that failed (with their errors) and the planned runs that never started.
- CPU per process for every window (mean, % of one core), with app and terminal totals, the sessions
  running at once, the main JS thread's busy share (CPU profile, where one was taken), the renderer
  main thread's busy share (CDP task time) and whether a Tokenomics walk was expected in the window.
- Each window in detail: CPU mean and p95, the app's own figure and Windows' figure beside them,
  private MB, I/O ops/s, handles and threads per process; the renderer's layouts and style
  recalculations per second, heap and DOM size; the Services rows (state, events per second, the
  Tokenomics row's own CPU figure, files in its last walk at both ends of the window).
- The main process by service from its CPU profile: the whole main process's CPU in the window before
  the profile next to its JS thread's busy share in the profile (and the whole process's CPU while it
  was profiled, which includes the profiler's own sampling), the split of the thread's busy time
  (services, garbage collection, native, not attributed), and the frames it could not attribute. The
  profile covers the JS thread only: the rest of main's CPU (Chromium's browser-process threads for
  I/O, IPC and the thread pool, and any Node worker threads) is not attributed. The renderer
  profile's top functions.
- With `--functions a,b`: each named function's self and inclusive time in every profile. B2 and B3
  judge `RateLimitBar` self time and `handleSelectionChanged` inclusive time in a 90 s renderer
  profile: run the grid with `--profile 90` for those.
- The reduced-motion A/B/A: renderer, GPU and main CPU and the renderer's own figures, each part cut at
  its switches (a part whose page did not take the emulation is marked not valid).
- The ablations: app CPU with each service off against the mean of the all-on windows, and whether
  each saving is larger than the spread between those windows. That verdict needs at least three
  all-on windows; one folder has two, so it reads "too few all-on windows for a noise figure". With
  several folders it is given once, in the first folder's report, against every folder's all-on
  windows together, and each folder's own table leaves it out.
- The clean-up between runs: what `launch.js stop` said, what the runner had to end afterwards, and
  the freezes the app recorded during the run (2.1.3-beta.34 on: the lines of its `freezes.jsonl`,
  beside `app.log` in the staging root's data folder, that began in the run; how many, how many of
  5 s or more, the longest).
- With two or more folders: each cell's mean and spread across them.

## The beta.33 probes

The measured read for beta.33's core performance work: the counters below, on the installed build
before a change and on a candidate after it, under the same fake CLI load, set side by side. Run with
`--probes`; every B1 option still works and overrides its default.

### The fake CLI's load knobs

`fake-claude.js` takes them from `load` in its `fake-stage.json` (`gen-sessions.cjs --load <spec>`,
read once when each CLI starts; `--load off` removes them). Every knob is off unless `load` names it,
and off when its value is out of range (never clamped); with no `load`, a CLI runs exactly as before.

| `--load` key | Knob | Does (while busy) |
| --- | --- | --- |
| `status=2` | `statusPerSec` (0.1 to 20) | Writes the status file this many times a second, its duration and output tokens moving on every write. |
| `chunks=30` | `chunksPerSec` (1 to 240) | This many output chunks a second, one write each: an in-place spinner update (about 120 B), a reply line above the bottom block (about 1 KB), or a tool call with 12 result lines (about 2.3 KB), 20, 9 and 1 in every 30; about 14 KB a second at 30. |
| `profile-mb=2.5,profile-every=10` | `profileJsonBytes`, `profileJsonEverySec` | Rewrites the profile home's `.claude.json` (USERPROFILE) at that size once every that many seconds, keeping its keys and adding synthetic history, through a temporary file and a rename. Every session on a profile shares that profile's file: the first of their CLIs to reach each period of the clock writes it and the rest leave it, so each profile's file changes once a period whatever N is (and as many files change as there are profiles in use). Only inside the staging root and only over a JSON object; the two go together. |
| `hooks=2` | `hooksPerSec` (0.1 to 20) | Sends this many hook events a second (`PreToolUse`, then `PostToolUse` of the same tool call, 6 KB each, and one event in forty a small `UserPromptSubmit`, `Stop`, `SubagentStart` or `SubagentStop` in turn), each to the entry of its own kind in the settings file the app passed (`--settings`): a POST to its http hook, with that hook's headers (loopback addresses only), or, for a session the session helper holds, one start of the helper's hook command (shell form through the shell, program form directly) with the event on its stdin. Nothing when the file names neither. Hooks off/on pairs use 0.54 and the day 2. |
| `fill=10000` | `fillLines` | In `fill` mode (`--mode fill`): prints that many numbered, coloured lines once each time the mode begins, 500 to a write, then the prompt at rest. 10,000 without the key. |

### The counters

| Figure | Where it comes from |
| --- | --- |
| Services pushes per minute, KB per push and per minute | One more `serviceHealth.onUpdate` listener in the page; each push is turned into JSON once to be measured. |
| Status-line updates per second, in all and per session | One more `statusline.onUpdate` listener. |
| Terminal data calls and KB per session per second (renderer), against PTY chunks per session per second (main) | One more `pty.onData` listener per running session; main's own counts from the Services snapshot's PTY block. Calls per chunk is 1 when every chunk main read reached the page as one call. |
| React commits, fibers rendered per second and per commit | A stand-in for the React DevTools hook, put in before React starts (`Page.addScriptToEvaluateOnNewDocument`, then one reload of the page before Resume). Per commit it walks only what the commit re-rendered, as React DevTools does: a new fiber, or one whose component ran (React's PerformedWork flag); a subtree that bailed out is not walked. A walk that throws still counts its commit but none of its fibers, so the walks that threw are a row of their own, and while any did the fiber figures are no figure rather than a low one. |
| Renderer script and task ms per second, style recalculations and layouts per second | `Performance.getMetrics` deltas (ScriptDuration, TaskDuration, RecalcStyleCount, LayoutCount) over the window. |
| Main: account identity, the poll alone, `readEmailFromFile`, the Services publish (`pushDiagnostics`), the output path and the status line, ms per second | The main CPU profile at each N. Account identity is the `identity` row of `service-map.json`: the 5 s poll's recheck, and every read and parse of a `.claude.json`, the poll's and any other caller's (the Accounts page, usage, start-up). The poll alone is `recheckSessionIdentityAsync`'s inclusive time (its stat, then the parse when the file moved: both run in that frame as each await resolves; the read itself is off the thread since 2.1.3-beta.43). `readEmailFromFile` and `pushDiagnostics` are their inclusive time, from any caller. |
| Main: `.claude.json` reads per minute, KB and ms per read | Wrappers round main's `fs.readFileSync` and `fs.promises.readFile` that count reads of any `.claude.json` (the read alone; the parse is in the profile). The ms are of the synchronous reads only: the account identity poll's read is off the thread since 2.1.3-beta.43. |
| Renderer and GPU process CPU, focused and unfocused, and frames in 5 s | At N=8 busy: one window with the page focused, one unfocused, and after each 5 s of the browser's frame tracing (the window-motion e2e's categories), counting DrawFrame for the app window's renderer. A session-0 window never has the input focus, so the focused window emulates it (`Emulation.setFocusEmulationEnabled`), on a CDP session of its own held from before main focuses the window, through the settle and the measured window, to the end of the frame trace (the emulation lasts only while the session that set it is open, and no other session the harness opens touches it). The unfocused window: main blurs the window, and opens a small second window to take the focus when the page still says it has it. The report shows the page's own focus and motion mark for every window, at its start and end and as each frame trace starts and ends, and whether the hold held: yes only when the page still read focused as the hold was let go, else no and why (failed: it did not start; lost: the page read unfocused then; not read). A before and after whose focus differs are flagged, and so is a window whose hold did not hold in either build. |
| reg.exe and other processes the app starts in its first 20 s, and process start to window shown | `--starts` cold starts (no session resumed): `watch-starts.ps1` listens before the launch (Win32_ProcessStartTrace, exact, an administrator's; else `__InstanceCreationEvent WITHIN 0.1`, which polls ten times a second and can miss a process shorter than that); main is polled every 50 ms from launch until a window shows, attached to as soon as its inspector answers; the app is checked on both ports straight after (the one attach checked after it is made, not before: the limits below). The start is the trace's own record of main's start (else main's uptime); the poll's resolution is reported, and a start whose first poll already found the window shown is a bound, not a time (the limits below). |

CPU and memory per process, the main profile by service and everything else B1 reports are in the
same folders.

### Running a before and after

Install the before build (the released one) and have the candidate's unpacked or installed exe on the
VM. With the same `perf-run.ps1` as above, run once per build, each on its own new staging root:

```
node scripts\perf\run-matrix.cjs --prepare --app-version <installed version> --probes --label before
node scripts\perf\run-matrix.cjs --prepare --app-version <candidate version> --probes --label after --app-exe '<candidate folder>\AI Code Conductor.exe'
```

Each run is about 41 minutes (`--dry-run --probes` prints the plan). Then, anywhere:

```
node scripts\perf\report.cjs <before folder>
node scripts\perf\report.cjs <after folder>
node scripts\perf\report.cjs --before <before folder> --after <after folder>
```

The first two give each folder its report with "The beta.33 probes"; the third writes `compare.md`
and `compare.json` into the after folder: each figure of each window both builds measured, before,
after and the change, and the cold starts. A change is read against the noise: run each build twice
and give `report.cjs` both folders of a build for their spread.

### What the probes do not tell

- The VM's renderer and GPU figures do not transfer to a desktop: session 0 forces DOM terminals and
  software GL, so WebGL terminal and compositor costs are not measured. Read them as relative between
  the two builds on the VM.
- On the VM the ordinary windows (idle, busy, fill and the unfocused one) are measured with the page
  unfocused: session 0 has no input focus, and since beta.32 an unfocused page pauses its always-on
  motion. Their renderer and GPU figures are an unfocused window's, not the focused cost the beta.32
  motion work was about; only the focused window, which holds focus emulation, shows the focused
  state. The report's focus table says what each window had.
- The fake CLI is a stand-in for Claude Code: its chunk shapes, status writes and profile rewrites
  follow the read's figures, but not Claude Code's own timing, hook events or real transcripts.
- The probes cost something: each counted push, update and data chunk crosses the preload bridge once
  more, each Services push is turned into JSON once more, main's `fs.readFileSync` has a wrapper, and
  the reload before Resume is one more page load. The same probes run on both builds.
- The cold starts follow one another on a warm machine (files cached): not the day's first start.
- A cold start attaches to main's inspector as soon as it answers and checks the app only after
  its window shows, the one attach the harness checks after it is made rather than before. The
  check asks Windows twice (the recorded process, then the inspector port's owner): 4 to 5 s
  measured on a desktop, longer than a warm start takes to show its window, with two PowerShell
  processes and a WMI query on the VM's CPUs inside the start being timed. Checked first, nearly
  every start would be a bound and no time. The cost: until the check, each 50 ms poll reads main's
  uptime and whether a window is visible from whatever holds port 9229. Both ports were seen free
  before the start (at the run's start, then after every stop), launch.js has just started the app,
  the polls only read, and a start whose check fails is recorded as failed.
- A window that shows before main's inspector answers has no poll that found it hidden, so when it
  showed is not known, only that it had by the first poll: the report gives that start no time,
  shows the bound in a column of its own, counts it, and leaves it out of the median (and the before
  and after compare the count too).
- The focus hold relies on Chromium keeping focus emulation on while the session that set it stays
  open, whatever other sessions come and go; this has not been watched on the VM yet. The focus
  table says yes only when the page still read focused as the hold was let go.
- The page reload before Resume has not been watched on the VM yet; if the Resume sessions window does
  not come back, the run records it and stops that N.

## The restore reading (2.1.3-beta.42, WAIT42 PR 7)

What a restart costs when many sessions come back: N sessions saved and the app started again, read from outside the app so a build that
keeps no counters of its own (2.1.3-beta.41) gives the same figures as the candidate. `--restore-at 20` adds one run of its own after the
others (`restore-n20`; off unless asked for; the CI probes ask for 20, so each build's probes run has one, twice on one runner). Written
into its own folder as `restore-restore-n20.json` and printed by `report.cjs` as "The restore reading", build against build.

The run: write N idle sessions, start the app, put main's restore probe in at once (`lib/page-probes.cjs` `installRestoreProbe`: the
`pty:spawn` handler wrapped in ipcMain's table, a message on `pty:data:<id>` noted in `webContents.send`, and a 20 ms timer in main), take the
window's first show, press Resume. The restore is given 8 s to begin more than the tab in front by itself (a build with the Restoring cover does;
the tab in front always starts, so one start seen is not it); a build that does not has each tab opened by the harness, one every 0.3 s, as a fast clicker opens them. The end is every session's first output (or
its start answered) and, where a cover was seen, the cover gone (`data-testid="restoring-overlay"`). The level is read 50 to 70 s after the end.

| Figure | How | Target |
| --- | --- | --- |
| CLI or ssh starts in flight | Each `pty:spawn` call, from the call to the session's first output (else to the call's answer); the most at once, and the seconds more than three were under way. | At most 3 at any moment |
| The app's memory, peak beside the level | The sampler every 2 s: private bytes of the app's own processes, the session helper and what it holds, and the terminals' shells, console hosts and CLIs, started since the app. Peak from Resume to 5 s after the end, level the mean of the ticks 50 to 70 s after the end. | The peak at most 10 % over the level |
| Holds of main's thread | The late ticks of the 20 ms timer in main (100 ms or more, the timer's period taken off), from Resume to the end. | No hold over 250 ms that the build before does not have |

Not measured is never 0: a probe that could not wrap `pty:spawn` (Electron's table of handlers moved) gives no starts figure, a timer that never
ran gives no holds, a sampler with no tick a minute after gives no level. The harness's own console hosts (a few MB) are in the memory sum.
The run stops the app and waits for a clean machine as every other run does; a run that fails is recorded and costs the others nothing.
The CI runs it on the probes leg only (`perf_parts` probes); it adds about 7 minutes to each of a leg's runs, inside the 40 it is given.

## Plain terminals (MEAS44: `run-matrix.cjs --terminals`, `perf_parts` `terminals`)

What plain local terminals cost in memory, held by the session helper or run by the app itself: for whoever releases a build. For each build, 12 and
then 25 saved PowerShell terminals are brought back and opened as the grid opens its tabs, and the app types into each a command that prints
`CCCPERF-43`; a run goes on only when every terminal's screen shows it. Then two minutes at rest and three of samples (`perf_quick`: 20 and 30 s). The
table has, for each number of terminals, the whole and by themselves the app's own processes, the session helper with its holders, the shells and the
console hosts (private MB, processes, processor % of a core), each build's two readings and their middle. A reading in which a terminal did not show
its output, a shell was missing from any sample, or a helper process could not be told from another gives no figure, and the table says why. Compare
the builds of one leg only: one runner, turn by turn, the round twice. Before the first turn, one pass opens 12 terminals on the first build and closes
them, in no table: the first run on a new runner opens cold shells that keep more memory.

```
gh workflow run ci.yml --ref <branch> -f windows_installer=true -f perf_measure=true -f perf_parts=terminals -f perf_builds=2.1.3-beta.43,candidate
```

## The proof in CI (2.1.3-beta.40, OPT40 PR 1)

The same harness on a GitHub-hosted Windows runner, side by side for the published 2.1.2, the
published 2.1.3-beta.39 and a candidate, counting the same things from outside the app, so a build
that keeps no counters of its own (2.1.2) gives figures that compare with one that does. Dispatch
`ci.yml` with `perf_measure` (nothing else starts it; it is not a required check and publishes
nothing):

```
gh workflow run ci.yml --ref <branch> -f perf_measure=true                       # 2.1.2 and 2.1.3-beta.39
gh workflow run ci.yml --ref <branch> -f perf_measure=true -f windows_installer=true -f perf_builds=2.1.2,2.1.3-beta.39,candidate
gh workflow run ci.yml --ref <branch> -f perf_measure=true -f perf_quick=true    # see that it runs: about 20 minutes a day leg, about 70 for the probes leg of three builds
```

| Input | Does |
| --- | --- |
| `perf_measure` | Starts `perf-plan`, `perf-measure` and `perf-report`. |
| `perf_builds` | The builds, in the order of the table: any build `builds.json` pins (`2.1.2`, `2.1.3-beta.39`, `2.1.3-beta.41`, the build the restore reading is judged against, `2.1.3-beta.42` and `2.1.3-beta.43`) and `candidate` (this run's own installer: `windows_installer` in the same dispatch, or it refuses). Default `2.1.2,2.1.3-beta.39`. |
| `perf_parts` | `probes` (1, 10 and 25 tabs, every build twice on one runner, about 29 minutes a run, so about 3 hours for three builds), `day` (once for each build, about 2 h 15 on the runner), `drawing` and `terminals` (above). Default probes and day. |
| `perf_quick` | Each part shortened to see the harness run. The table says it is not to be quoted. |

`perf-measure` runs **one probes leg for every build** and one day leg for each build, each leg on its own
`windows-2025` runner (`scripts/perf/ci-measure.cjs`). The probes leg installs, measures and uninstalls each
build in turn on the SAME runner, in the order given, and then does the whole round a second time
(A B C A B C, not A A B B C C): the same build has read up to 30 % apart between dispatches, even at the
same clock (below), so a processor figure compares only with the other builds of the same probes leg, and the
spread beside a cell is the two rounds on the one runner. Each run gets the
installer, a clean profile of its own (a staging root taken away once its readings are kept) and a clean
uninstall (the processes under the install folder ended, the folder's own uninstaller run silently and
waiting, the folder taken away and the app checked gone). A turn that fails is recorded and the others
go on; an uninstall that fails stops the leg, since the next install would find two builds. Its time
limit is its runs at 40 minutes each (a run took 28 min 41 s and 28 min 37 s on the runner) and 15
minutes of set-up: 255 minutes for three builds. The plan refuses a leg of more than 300, so a fourth
build needs its own dispatch. The day stays one leg a build, limited to 210 minutes (it took about 2 h 13).
A published build's installer is downloaded from this repository's
own releases and **refused, and deleted, unless its SHA-256 is the one in `builds.json`**; the sum is
checked again as the last thing before the installer runs, silently, for the runner's user. Nothing is
run from a file whose sum is not the pinned one. The harness opens its own
debug ports on the runner (9333 and 9229, loopback) for the app it started. `ci-measure.cjs install`,
`measure` and `probes`, the steps that change a machine (an installer run silently, for the user; a build's
folder taken away), ask the guard first and refuse any machine but a GitHub-hosted Windows runner before
anything is hashed, run, restored or removed; the uninstall acts only on a folder directly in the user's
`Programs` that holds the app; and `lib/guard.cjs` lets the harness itself
run only where `GITHUB_ACTIONS=true` and `RUNNER_ENVIRONMENT=github-hosted` and `CCC_PERF_TEST_VM=1` are
all set (a desktop that sets `GITHUB_ACTIONS` alone, or the opt-in alone, is still refused; a
self-hosted runner is refused). Each run's report says which kind of machine it was.

### What it counts, the same way for every build

Counted from outside, by wrapping main's own functions over its inspector (`lib/page-probes.cjs`),
never by anything the build keeps itself:

| Figure | How |
| --- | --- |
| Main's file calls an hour, by file name, and how many held its thread | The 31 synchronous `fs` functions the app times itself (`FS_SYNC` in `main-thread-timing.ts`; a test holds the two lists together) and their callback and promise forms (a call inside another counts once). The synchronous ones hold main's thread: their count and their time are kept, the calls on an open file (read, write, flush, close) included. Those calls are counted in a row of their own, one file call staying one per open, and named by the file their open gave the descriptor to. A file's name, not its path. At most 3000 names. A call from a worker thread, through a function taken from `fs` before the probe was put in, a `FileHandle`'s own method, or `fs.watch`, is not seen. |
| Messages to the window a second, by kind, and the hook events among them | `webContents.send`, by channel, session ids folded into `<id>`; `hooks:event` is the hook gateway's. |
| Lines added to `app.log` an hour, and the five commonest shapes | The new bytes of `<data>/debug/app.log`, read every minute in the day (`lib/applog.cjs`): the time, paths, ids and numbers taken out of each line. A log that rotated (10 MB) between two reads, or a build with no `app.log`, is **not measured**, never 0. |
| Processes started an hour under the app, by name | `watch-starts.ps1` for the whole day (a tick every 10 s says it is still listening). The trace is walked from its beginning, seeded with the app's processes the samples knew (holders, the helper, the terminals), so what a long-lived child starts counts, the helper process each hook event starts included; a start ends its pid's old process, so a reused pid does not carry a stranger in. Given only when the watcher armed by minute 30 and was heard to the end of the stretch: else **not measured**, with the reason under the table. |
| The window's and main's heap after a forced collection | `HeapProfiler.collectGarbage` then `Runtime.getHeapUsage`, at each of the day's readings. |

The fake CLI also sends hook events when `--load hooks=2` asks (`fake-claude.js`, `fake-mode.js`):
twice a second while busy, a 6 KB `PreToolUse` / `PostToolUse` body each, as the settings file the app
passed (`--settings`) says. A session the app holds through its http gateway has an http hook: one POST
each, to the address and with the headers of that hook, loopback addresses only. A session the session
helper holds has the helper's hook command in its place (`switchHooksToHelper`), in one of two forms, and
the stand-in starts each as Claude Code does: the shell form (`<helper> hook --store <store> --session <id>`
in one string, written for a Claude Code that is unknown or older than `HOOK_ARGS_MIN_CLAUDE`, 2.1.278) through the shell, Git
for Windows' `bash -c` on Windows (four processes an event: launcher, bash, helper, console host) and
`/bin/sh -c` elsewhere, with the event as JSON on its stdin; and the program form (a `command` and its
`args`, written for `HOOK_ARGS_MIN_CLAUDE` (2.1.278) and later) directly, with no shell (two processes an event). Only the app's own
helper is started, whichever the form: the program called `aicc-helper` inside the staging root, in `hook`
mode, with a store inside the root and a session id of the helper's pattern, the program form's
arguments exactly `hook --store <store> --session <id>` (a path with a space, an apostrophe, `$` or `%` is
taken as it is), the shell form read the way a shell reads it, and anything a shell would act on is
refused. With no Git bash to start the shell form through, the event is dropped, not started some other way.
Each event goes to the entry its own kind has in the file (a kind with no entry sends nothing), and one
event in forty is a rare kind (`UserPromptSubmit`, `Stop`, `SubagentStart`, `SubagentStop` in turn),
as a working session sends them. At most eight of its processes run at once, an event that finds eight is
dropped, and a start that fails is dropped. The mode `busy-nohooks` (`gen-sessions.cjs --mode busy-nohooks`)
is busy with the hook events held, and is the hooks off of the hooks pairs below. Each CLI writes a
record of its own every 5 s once something changed (`<staging root>/hook-record/<pid>.json`): the events
sent and the wait of each in whole milliseconds, by route (shell, program, http), the events dropped
and the kinds. Off by default; off when the file names neither.

### The day (`run-matrix.cjs --day`)

One run: ten tabs working for two hours, each at 30 pieces of output, 2 status updates and 2 hook
events a second (`status=2,chunks=30,hooks=2`), the probes' counters on. It reads at 5 minutes, at 30
minutes, at the end of two hours (each a one-minute window on the day's clock, so a reading that runs
long does not move the next) and after 10 minutes at rest: the app's private memory by process, the
heaps after a forced collection, and the counters above. The figure it exists for is the **MB an
hour from minute 30 to the end**. `--day-minutes`, `--day-read-at` and `--day-rest` shorten it for a
check; a day that stopped before its last working reading has no end figure.

### The table (`report.cjs --builds <a> <b> [<c>]`)

One table, `stable-notes.md`, one column per build in the order given: the app's processor at rest
(10 tabs open) and with 10 and with 25 working tabs; its memory after the start and after the day; the
MB an hour from minute 30 to the end; the log lines an hour; the file calls an hour. Each build folder
holds its results folders (`probes-1`, `probes-2`, `day`). A processor cell is the mean of the build's two
probes runs with the spread between them, both on the one runner the probes leg ran on; a day cell is one run
and says so. The table names the processor of each build's probes and of each build's day ("Processors of the
probes", "Processors of the days"), and when the probes did not all run on one named processor it stars the
processor cells (!) and says they do not compare. Only a name tells two processors apart: a clock does not (an
EPYC 9V74 and an EPYC 9V45 both report 2,596 MHz), so a folder that holds only the clock is printed with "name
not recorded" beside it, and two folders with the same clock and no name are starred too, with the line that says
the builds cannot be shown to have shared a processor. Under the plan above the probes run on one runner, so a
named table shows no star; the star shows for a table made from folders measured otherwise (the two dispatches
before it, one runner a build, are the case it was written for) or from folders that hold no name. A processor
figure compares only with the other builds of the same probes leg (one runner, one dispatch): never with a table
from another dispatch. A line under the table lists the commonest processes started; a build whose process-start
watcher was heard to the end of the day and saw none reads "none" there (its row says 0.0 an hour), and a build
whose watcher was not heard reads "not measured". The processor cells carry no hook events (the probes' load is status updates and output
only) and no cost of the short helper processes (they are counted, under "Processes started an hour", and not
costed): the sampler counts a process only when two of its readings 5 s apart hold it. A cell a build cannot give
reads **not measured**, never 0; a spread of a quarter of the mean or more is starred as not a figure to
quote. The runner draws terminals without a graphics card, so the window's figures compare builds and
are not those of a desktop; Windows only.

### The hooks off/on pairs (2.1.3-beta.40, OPT40 PR 8)

The processor cells hold no hook event (the probes' load sends none) and the sampler never holds the short
processes an event starts, so what the events cost was in no cell. The probes plan now includes one run for
it (`--hooks-at`, default `10` with `--probes`, `none` otherwise, so the B1 grid and the day are unchanged and the CI probes
leg carries it with no change to its arguments): `hooks-n10`, ten working tabs at 0.54 hook events a second
each (`--hooks-rate`, the rate of a busy tab the day's readings showed), four windows each `--hooks-window`
long (the probes' own window unless given, so that the run fits the 40 minutes a probes run has in the CI leg: about 9
minutes, a switch of mode settling for 20 s), the order **off, on, on, off** (modes `busy-nohooks`, `busy`, `busy`,
`busy-nohooks`): two pairs, the second with the order turned round, so a drift in the machine's own load
reads as the spread between them and not as a cost. The load of that run is the probes' load plus
`hooks=0.54`; every other run keeps the load it had, so the processor cells compare with older builds.

Each window is read for the whole machine's busy time by `machine-cpu.ps1` (the system's kernel, user and idle
times at its two ends, busy = kernel + user - idle, every process in it, the short ones the events start too;
read-only, about 8 s inside the window) and for the events the stand-ins sent, between two readings of their
records one lag (6 s) after each end of the window. A pair is the busy cores with hooks on less hooks off: times
3600 it is the **processor seconds an hour** the events cost the machine, and over the events a second the
stand-ins sent in the on window it is the **milliseconds of processor an event**. Two rows of the stable table
carry them, as the mean of the pairs with the spread between them; "Processes started an hour under the app"
says the rate it was read at (the day's 2 hook events a second a tab). A window that gave no reading, or a
hooks off window that was not off (more than 0.05 events a second came to it), leaves its pair out; with no
pair left the cell reads **not measured**, never 0. A line per build says whether Windows Defender's live check
was on (it makes a short process dearer, and the figure is read with that stated; read from Defender's own live
state, `RealTimeProtectionEnabled`, and from the setting only where that cannot be read), the machine's logical
CPUs, and the **wait of an event at the CLI**: the time from the start of the stand-in's hook process to its end,
on its own clock, the middle and the 95th percentile of the events sent in the two hooks on windows, by route
(`shell`, `program`, `http`). The rows' label names the working tabs of the hooks run (`--hooks-at`), and the
notes name its rate (`--hooks-rate`) as the run record holds it, or say it was not read. A single folder's
`report.md` has the pairs and the waits in a section of its own.

What it does not tell: the machine's times are the system's own accounting (charged by the kernel, not the cycle
counter the per-process sampler uses), so a single process too short to be charged is counted statistically
over many events, not one by one; the figures are read from a runner that varies from one dispatch to the next
(below), so a pair compares only with the other builds' pairs of the same dispatch, and the spread between its
two pairs is the reading's own error. The stand-in starts the helper as Claude Code does (the shell form through
Git's bash, the program form directly), but it is not Claude Code: what a real Claude Code does around the
start (its own bookkeeping) is in no figure, and the real-CLI check of the program form is
`tests/integration/claude-cli-conformance.test.ts` (CI, `claude_rc_version`).

### What the CI measure does not tell

- It is a GitHub-hosted runner: a shared VM that varies from one dispatch to the next, and from one runner to
  another within one. The same build under the same load has read up to 30 % apart between dispatches, even at the
  same clock: with 10 working tabs, both at 2,596 MHz, beta.39 read 132.0 in run 50060708450 and 171.1 in run
  50091864029, and 2.1.2 read 79.0 and 97.6 (both quick runs). Earlier, with each build's probes on a runner of its
  own, 2.1.2 read 99 and 79 % of a core with 10 working tabs on a 2,445 and a 2,596 MHz processor, 178 and 147 at 25
  tabs (runs 50041312030, full, and 50060708450, quick, windows of 20 s against 60 s). A processor figure therefore
  compares only with the other builds of the SAME probes leg (one runner, one dispatch): the later optimisations
  (PR 4, 5 and 6) are judged against the beta.39 column of their own dispatch, never against an earlier table. A clock
  does not name a processor: in run 50091864029 an EPYC 9V74 and an EPYC 9V45 both report 2,596 MHz, so where only
  the clock is known (the folders of run 50060708450 are such a case) the table prints "name not recorded" beside it,
  and equal clocks are not taken as one processor. The evidence is three dispatches, not a measured law.
  Two runs of one build on one runner give the spread a cell is read against; a difference inside it is no
  difference. A table from `perf_quick` is a check that the harness runs, not a figure.
- The day of run 50041312030 is not to be quoted: that run's own day report gives 2.1.3-beta.39 0.0 hook events a
  second against 20.0 for 2.1.2, so the two days did not carry the same load (run 50060708450 gives 19.6 and 20.0).
  A report made from that run's readings today reads its hook and message cells as not measured.
- File calls are main's thread only: a call made in a worker thread or a utility process is not in the
  count (the sampler's per-process I/O operations cover the whole process). A function taken from
  `fs` before the probe was put in (a destructured import at start-up) is not seen.
- The day is one run: its figures have no spread. The probes' processor cells have two.
- Hook events are sent as the build's own settings file says: 2.1.2 gets them as http POSTs, and a build
  that holds a session through the session helper as one start of the helper's hook command each, except that
  from 2.1.3-beta.43 a Claude Code session's two tool events are POSTed to its holder on 127.0.0.1. The same
  20 events a second at 10 tabs should reach both, but the command route costs a process start for each, and no probes or day processor cell holds that cost (above): the probes send no hook events, and the day
  reads the app's processor only through the sampler's 5 s readings. The hooks off/on pairs (above) are the reading
  that does hold it, for the whole machine. What is counted is the number of
  processes started and the commonest names ("Processes started an hour under the app", and the commonest
  list under the table). The table says how many events reached the window (the "Hook events that reached
  the window a second" row) and, when a build got under half of what the busiest did, that its day's log,
  file and memory figures are not like for like.
- A window with fewer CLIs running than tabs, or with no CLI row to count, gives no processor cell; a day in
  which any reading lost a tab gives no day figure; the table names which. A holder is started detached,
  so what it runs is found by its own tree, under the staging root's holders only.
- The candidate (this run's own installer, `windows_installer` and `perf_builds` with `candidate` in one
  dispatch) is measured in the same legs as the other builds: it is the third build of the probes leg and has a day
  leg of its own. Its first dispatch is the one this PR is judged by; what that run showed is in the PR, not here.
  The first FULL dispatch with all three builds is run 50107641451 (head 4b9acf86e); its figures are in this PR's
  CONTEXT.d fragment, the BEFORE table of the work after it.
- The measure installs the build for the runner's user and starts it on a staging root; it does not
  measure a first start after an install, an update, or the app on a real account's data.

## What draws the window (2.1.3-beta.40, DRAW40)

`run-matrix.cjs --drawing` (or `perf_parts: drawing` in a CI dispatch: one leg for every build in turn on one
runner, once) says why the window draws while tabs work. The drawing part runs only on a GitHub-hosted Windows runner
(it changes the running window and takes minutes of a runner: the Hyper-V test VM that runs the rest of the harness is
refused). It runs the probes' load at 1 and at 10 busy tabs and reads:

- the window as it is, with a trace of it: `cdp-sample.cjs traceWindow` records Chromium's own trace over the debug
  port for 10 seconds, and `lib/drawing.cjs` turns it into counts and milliseconds a second by kind (frames, style,
  layout, paint, raster, commits), by thread, by the script that forced a layout, and by the transition or animation
  that ran. A second trace of 3 seconds names what asked for each layout; that one costs time of its own, so no time is
  read from it. The trace itself is never written: only the summary is kept, and a node is named by its tag, its
  classes and its `data-ux-id` or `data-testid`, never by its text, its id or its title;
- then one suspect taken away at a time in the running app, each for one window between two readings of the window as it
  is: the cards' context meters held still, the meters kept to a whole percent, no transitions and animations, reduced
  motion, no shadows, filters, blends and masks, and the terminal, the sidebar, the title bar, the tab row, or the command bar
  and status strip hidden (the part keeps its size, so the terminal keeps its grid). The page is put back as it was after
  each. A build without the part is said to have none, and that switch is not read; a switch that could not be put on is an
  error of its run, and the run goes on with the next.

Each window also gives what reached it: the terminal output messages a second a tab and, of those, how many came within
1, 4 and 17 ms of the one before (the parts of one piece of output come close together), and the console hosts of the
tabs (`conhost.exe` or `OpenConsole.exe`): their private memory a tab and their processor.

A switch counts only when it moves the window's and the GPU process's processor together by more than the two readings
on either side of it differ, and by more than a point. The table at the top of the output puts the builds side by side
at each count of tabs. Its processor figures compare only within one leg, like the probes'; its counts, the frames and
layouts a second, follow the load and the display's refresh rate rather than the processor, so they are the ones a later
build is held to. A frame made is one the window's main thread styled, laid out, painted and committed; a frame drawn is
one whose picture differed. A change too small to move a pixel makes frames and draws none, so both are in the table (and
both are columns of the switch table: taking the card effects away halved the frames drawn and left the frames made).

The probes count the same things in their busy windows (a 20 second trace after each; the drawing part's own readings are
4 seconds, set against the readings either side), so every table for stable whose builds ran the probes has a section
"How often the window draws": the frames made, the frames drawn and the layouts a second at 1 and 10 working tabs, with a
guard under it. The guard holds each build to 2.1.2 when it is in the table (else to the first build) and names a count
that is over it by more than a tenth, by more than two a second and by more than the spread of either build's runs. A
pair with no reading on either side is not judged, and the line says so ("Not read, so not judged"). When nothing is named
the line gives the whole rule it applied: "No build draws more than 2.1.2 by more than a tenth, two a second and the spread
of either build's runs", with ", in the figures that were read" added when a pair was not judged. A table that read no
count says the guard could not run. The result is also
in stable-notes.json (`table.drawGuard`: against, more, unread, judged). Counts follow the load and the display's refresh
rate rather than the processor, so they compare across the builds of one table; where the builds' probes ran on different
processors the guard says it is a pointer, not a verdict. That line is the sign to run this part.

It is run from a dispatch, never by hand on a desktop:

    gh workflow run ci.yml --ref <branch> -f perf_measure=true -f perf_parts=drawing -f perf_builds=2.1.2,candidate -f windows_installer=true
    (add -f perf_quick=true to see that it runs: about 35 minutes for one build, and not to be quoted)

## The parts of a piece (2.1.3-beta.43, DRAW43)

`output-parts.cjs` answers one question: a program writes one piece of output in one write; in how many
parts does a reader of its terminal get it, and how far apart? It runs the program (itself, `--write`: 30 pieces a second in
the shapes of the stand-in CLI's busy chunks, each write's time kept) on a terminal held the two ways a tab's
is, `node-pty` in the reading process (2.1.2's way) and the session helper (2.1.3's; its parts are the raw
frames it sends on the terminal channel, one for each read it makes of its console), each on Windows' own
console engine and on the bundled one. The app hands the frames that one read of the holder's link brought
on as one output, so the table also counts outputs: the frames of one read as one. It holds, for each: parts
a piece, the pieces that came in more than one part, parts a second, the time between the parts of a piece,
the same four for outputs, the time from a write to its first part, and the time from a key to its echo while output flows and when it is quiet. It starts neither the app nor Electron, writes only
inside `--work`, and prints no byte of the terminal as it came.

```
node scripts/perf/output-parts.cjs --work <new folder> --helper <aicc-helper.exe> [--seconds 20]
```

It is run by hand (it needs the built helper, and `--node-pty` to name a node-pty that has the bundled engine
when the checkout's own has not). It compares ways of reading a terminal, not builds of the app: how many
frames one read brings depends on how busy the reader is.

## Reading a closed page (2.1.3-beta.39, TK1)

Tokenomics does no work while its page is closed: no worker, no folder watch, no timer. Four
readings show it, on the VM, with the installed app on the staging root and a few sessions that
have transcripts. Each is one command or two, and none starts a session or changes a setting.

```
node cdp-sample.cjs page <view> <selector> <out.json>
```

clicks the rail's button for a page once (`<view>` is its name, as in `data-tour="nav-<view>"`),
waits until `<selector>` is drawn, and writes the renderer's metrics and the Services rows before
and after, with `ms` from the click to the part drawn and `found` (false when it never came up).
For Tokenomics, `<view>` is `tokenomics` and a part that is drawn once the figures are in is
`[data-testid="tk-rescan"]`. It never presses anything else, and leaves the page open.

```
node cdp-sample.cjs page <view> <selector> <out.json> --press <selector>
```

presses that element once instead of the rail's button (2.1.3-beta.39, LG1), so a part inside a page
can be timed from its own button: a session's Logs pane, from the Logs button, is
`page sessions "[data-testid='chat-transcript']" out.json --press "[data-testid='logs-toggle']"`
(the session must be the one on screen, with its Logs pane closed: the button toggles it), and the Logs page to its first row, from its rail button,
is `page logs "[data-testid='log-slot']" out.json`. The result names what was pressed (`press`).

| Reading | Run | What it shows |
| --- | --- | --- |
| R1 closed | `node cdp-sample.cjs state`, then `window 60 r1.json` | The Tokenomics row stopped and `onDemand` (it reads Asleep in Services) with no pid, and the window's renderer and process figures with the page never opened. |
| R2 opening | `page tokenomics '[data-testid="tk-rescan"]' r2.json` | What the open costs: the time to the part, and the Tokenomics row with a pid and running. |
| R3 open | `window 60 r3.json` with the page still open | The worker watching: the steady cost of an open page. |
| R4 closed again | open another page with `page <other view> <selector> r4a.json`, wait 70 s, `state`, then `window 60 r4.json` | The row stopped again with no pid (the worker lets go 60 s after the page does), and R1's figures back. |

Compare R4 with R1 and R3 with R2: a closed page that still costs is a worker, a watcher or a
timer left behind. The sampler of processes (`sample-processes.ps1`) over the same minutes shows
the Tokenomics worker's own process appear at R2 and go at R4, which the Services row alone does
not prove.
