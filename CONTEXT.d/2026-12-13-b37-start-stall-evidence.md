## 2026-12-13 -- beta.37 lane STALLDIAG: an e2e app start that stalls now names its step and keeps what it saw

Lane STALLDIAG (branch test/b37-start-stall-evidence, base 5fa4d0f86). Test and CI evidence
only: no file under src/ changes, the app behaves the same, and there is no changelog line.

Followed by beta.38 lane SD38 (CONTEXT.d/2026-12-13-b38-escape-stall.md): more readings, a 480-start stress run, one stall reproduced; cause still UNPROVEN.

### The two sightings

1. CI run 49049037190 (13 Dec), job Remote helper e2e (windows-x64),
   tests/e2e/remote-app-machine.spec.ts:3152, the direct start row held by the session helper:
   "Test timeout of 480000ms exceeded" after 8.0 min. The row's readings
   (app-machine-direct-readings.json) have no "held" key and no main lines, and the fake CLI's
   record has no start after the test began: the held phase's launchIsolatedApp never returned.
   By elimination it stopped at tests/e2e/helpers/electron-app.ts:251 at the base,
   `page.keyboard.press('Escape')`, which Playwright 1.66 sends with no time limit, after the
   shell (`[data-tour="new-config"]`) had drawn: every step before it has a limit of its own
   (electron.launch 3 min, firstWindow and domcontentloaded 30 s each, the shell's selector
   20 s), and none of them threw. About 7.5 minutes with no answer, then the test's 480 s limit.
2. CI run 48985535213 (12 Dec), job 150668018745 (Remote helper e2e, windows-x64): the RC1 row's
   beforeAll ran out at 120 s inside launchIsolatedApp, before any tab. No step was recorded;
   the probe that records one came after it (CONTEXT.d/2026-12-12-b36-start-reg-timeout.md).

Both apps were seeded with agentSessionsThroughHelper: true (the RC1 row's seed, and the direct
rows' held phase). Two events are too few to call the stall one of held starts only.

### The cause: UNPROVEN

Not known. In sighting 1 a key press to a page that had drawn got no answer for 7.5 minutes. That
fits a renderer whose main thread did not answer, a main process that did not pass the input on,
or Playwright's own connection to the page, and nothing kept tells them apart. Sighting 2 has no
step at all, so it is not shown to be the same stall. This lane changes no product file and
fixes nothing: it makes the next sighting say which it is.

### What the next sighting records

- launchIsolatedApp (tests/e2e/helpers/electron-app.ts:298) sends each of its three Escape
  presses through pressOrRead (tests/e2e/helpers/launch-stall.ts:202), raced against 10 s. A
  press that answers, or fails, is as before, so every spec that launches the app runs as
  today. One that does not answer:
  - records the probe step `escape unanswered` (then the helper's own `escape unanswered threw`);
  - takes four readings side by side, each raced against 5 s: does main answer, and what state
    are its windows in (an evaluate in the main process: each window's visible, minimized and
    focused), does the renderer answer, and whether the page is visible (an evaluate in the page:
    document.visibilityState; its focus is not read, see How to read it), the app's processes
    (main and every process under it: its kind by Electron's --type, its id and parent's, and
    its state: on Windows its threads by state, `suspended` when every thread is, and
    `responding` or `not responding` for one with a window; ps's STAT on Linux and macOS), and
    the last 200 lines (32 KB at most) of the app's own log, <data dir>/debug/app.log;
  - writes them to launch-stall-<data dir name>.json in the test's own output folder
    (test-results/<test>/), with fs.promises, bounded too;
  - throws LaunchStallError, whose one line reads, for example: `launch step "escape
    unanswered" (Escape 2 of 3: no answer in 10000 ms): main answered in 4 ms (1 window:
    visible, not focused); renderer answered in 3 ms (page visible); 6 processes: main
    responding, renderer, gpu-process, utility network.mojom.NetworkService, ...; app log 200
    lines read; readings in <file>`.
  The error is built within about 20 s of the press (10 s for the press, up to 5 s for the
  readings, up to 5 s to keep them). The test then fails once the start has been read and closed:
  in the direct and RC1 rows their probe first reads the start's processes and log (up to 40 s),
  then the close runs (app.close raced against 5 s; on Windows taskkill up to 10 s; then the
  folder's removal, which Node 24's rmSync retries up to 10 times with a wait that grows on
  each try: up to 33 s of waiting on Windows and 30 s on Linux and macOS, not counting the
  tries themselves; CI's legs ran Node v24.22.3 on Linux x64 and v24.23.0 on the others), so
  by the limits in the code it ends within about 110 s of the press on Windows and about 95 s
  on Linux and macOS (about 20 s for the error, up to 40 s for the probe, up to about 48 s or
  35 s for the close; not measured on a real stall), elsewhere sooner; in place of running out
  its whole limit (8 minutes for a direct row).
  Everything thrown by a reading, or by the keep, goes through the same scrub as the log lines
  before it is cut and kept (it can carry a path or a command line).
- The direct rows carry the RC1 row's start probe, one function now (launchWatch in the spec):
  each step's time, what main printed on stdout and stderr after electron.launch returned, and
  the start's processes and app log at 45 s and 80 s while it is not ready, when it fails, and
  in the afterAll when it never returned. Each phase's record is
  `readings["not held"].start` and `readings["held"].start` in app-machine-direct-readings.json,
  as the RC1 row's is `readings.start` in app-machine-rc1-readings.json. Both rows' afterAll now
  also ends the processes of the data dir an unfinished start had made. That record goes into
  the public artifact, so every string in it is scrubbed when the file is written (a toJSON on
  the record that calls scrubValue in tests/e2e/helpers/launch-evidence.ts, with a scrub made as
  soon as the start's first step names its data dir: a failed start's dir is removed before the
  afterAll). A scrub that throws writes `{ "scrubFailed": true }` in its place, never raw text.
- The three Remote helper e2e jobs (Linux, macOS, Windows) upload the launch-stall-*.json files
  of test-results, by name and nothing else of that folder, in their remote-helper-e2e-<leg>
  artifact (below). On a run where no start stalls there are none, and the upload is silent about
  it (its if-no-files-found: warn fires only when no path at all matches, and the programs' files
  do): the artifact simply holds no launch-stall file.

### How to read it

- The failing test's error line names the step. `main answered` with `renderer no answer`: the
  page's process does not answer (its state is in the process list, and the log's last lines say
  what main did last). `main no answer` too: the main process does not answer either. Both
  answered: an input-acknowledgement stall. The key event was not acknowledged, and these
  readings do not say where in the input path it stopped: Playwright's connection, the browser
  process's input routing, the window's state, or a page whose input is held while evaluate
  still runs. Main's answer comes through its Node inspector, which can answer while main's own
  JavaScript is busy, so `main answered` does not show its message loop is free. What the two
  states add: a window `hidden` or `minimized`, or a page whose visibility is not `visible`
  (hidden, or occluded), is a candidate for where the event was held; `1 window: visible` (focused
  or not) with `page visible` rules that one out and leaves the rest open. A window `not focused`
  is no candidate on its own: on a runner it may be the state of every healthy start, and no
  healthy start's baseline is recorded to compare it with. The page's focus is
  not read at all: Playwright turns on focus emulation for every page it drives
  (Emulation.setFocusEmulationEnabled, in its core bundle, unless the browser was opened with
  noDefaults, which its Electron launch does not), so document.hasFocus() reads true whatever
  the window's focus is and would carry no information. They are readings, not a cause.
- The file, as it sits in the leg's artifact:
  <repo>/<repo>/test-results/<test folder>/launch-stall-ccc-e2e-<id>.json (the upload's root is
  the folder above the workspace, the least common ancestor of its paths: `D:\a` on Windows,
  `/home/runner/work` on Linux, `/Users/runner/work` on macOS, as each leg's upload log says).
  Each reading has its outcome (`answered`, `threw` with its message, `no answer`) and its time.
  A `no answer` is itself a reading: its 5 s ran out (the Windows process list takes about 2 s
  on an idle PC; on a starved runner it can take longer).
- The steps: in the row's readings file, `start.steps`; the last one before `<step> threw` is
  where the start stopped. A stall before the shell drew is not raced by this guard (each of
  those steps has its own limit); there the 45 s and 80 s reads say what its processes and its
  log were doing.

### Tests

- tests/unit/e2e-launch-stall.test.ts (28 cases, stand-in calls and vitest's clock, no file
  written, no process started): red first at its own commit, 14 of 17 against a stub that kept
  today's behaviour (the never-answering press recorded no step and hung; the three cases of a
  press that answers passed); green, 17 of 17, with the helper. After an independent review, 10
  more cases, red first again (19 red across three files before any change): the window and
  page words, the scrub on thrown readings (a mutant that cuts before it scrubs fails exactly
  its case), the keep with no synchronous call, and the spec's launchWatch writing through
  scrubValue. tests/unit/e2e-launch-evidence.test.ts (33) gains the scrubText and scrubValue
  cases. A later recheck added one more: a scrub that itself throws leaves `[scrub failed]` and
  none of the path (a mutant that keeps the cut message in that branch fails exactly it).
- tests/unit/scripts/remote-helper-e2e-job.test.ts: the three upload paths, each job's whole
  list (no test-results line but the launch-stall files, no exclusion; the macOS job's list was
  held only by its equality with the Linux job's, and is now pinned itself), one Playwright run
  per job into the default folder before the upload, and where the readings are written.
- Every file under tests/e2e (48 with the two unit files) typechecks with a strict config: clean
  at the base and after each step (CI does not typecheck tests).

### ADR-009

None of the listed paths is touched: no IPC or preload, no Conductor MCP server, no PTY argv, no
credential code, no updater, no webPreferences, no dependency; no SSH statusline file. The change
is test code and one CI upload. The upload is public: the readings' command lines, log lines and
thrown messages, and the direct rows' start records, go through the Snap e2e's scrub
(tests/e2e/helpers/launch-evidence.ts), the error line holds no log text, and only the
launch-stall-*.json files of test-results are uploaded. Not the rest of the folder:
Playwright's page snapshot (error-context.md) keeps each input's value, a password field's too,
and the saved password case types the run's throwaway password into the Add panel; a trace or a
screenshot, if the config ever turned one on, would hold the same. An upload that names the
files it wants is safe whatever Playwright writes; one that leaves a file out is safe only until
the next setting nobody thought of.

### Sighting 3 (13 Dec 2026, read at the beta.37 merge of the remote Terminal only folder lane)

CI run 49088052016 (13 Dec), job 150998024609, Remote helper e2e (windows-x64), at d2da4cc1e,
that lane's tip. Its base f4508f7bd predates this lane's merge (c906694db), so the run has no
launch-stall guard, no launch-stall file and no start record. Test 19,
tests/e2e/remote-app-machine.spec.ts:2083 (the saved password test), failed in openPage (:772,
called at :2155): `locator.click: Timeout 30000ms exceeded` on `aside [data-tour="nav-insights"]`.
Its call log reached "element is visible, enabled and stable", "done scrolling" and "performing
click action", and nothing after it.

- Timings: test 18 ended at 08:56:50.87Z and test 19's failure line came at 08:57:25.09Z, 34.2 s
  later, 30 s of it the click. In the 4 s or so before the click: the password was saved, the app
  quit with no tab open (exit 0), relaunch('3') returned with its shell drawn
  (`[data-tour="new-config"]`), the spec slept 2 s, a renderer query found no Resume previous
  sessions dialog, and a main-process evaluate read the storage (encryption available, round trip
  true). So the page and main both answered in the seconds before the click. Nothing was read
  during it.
- That start was the spec's own relaunch (:724), not launchIsolatedApp: it presses no Escape. At
  the merged tip it still has no stall guard and no start record (launchWatch), so a stall on this
  path would again leave no launch-stall readings.
- The app was seeded with remoteSessionsThroughHelper, not agentSessionsThroughHelper, and had no
  machine and no tab at that start: the earlier tests' machines were removed. The lane's changed
  code (a plain terminal's launch folder, a shell-only tab's folder line) runs only when a tab
  opens, so it did not run before the click.
- Tests 20 to 22 (the RC1 row and the two direct start rows, each a fresh start) passed after it
  in the same job. The same test passed at 86988cd21 (run 49083088145). The run was not re-run,
  and it does not count as green.

Verdict: not proven. It fits the class above: an input action into a freshly started app whose
page had drawn and answered, never acknowledged. Here it was a mouse click, cut off at
Playwright's 30 s action limit; in sighting 1 it was an Escape press with no limit. Not known:
whether main or the renderer answered during the 30 s, the window's visibility and focus, the
app's process states and log, whether it would have answered later, and so whether this is the
same stall as sighting 1. If it is, the stall is not one of held starts only: this seed leaves
agentSessionsThroughHelper off.

### Sighting 4 (13 Dec 2026, read at the beta.38 aggregate's check of the sessions-outlive-the-app lane)

CI run 49179581682 (13 Dec, workflow_dispatch, attempt 1), job 151289010911, Remote helper e2e
(windows-x64), at 9d4898e5c, the beta.38 aggregate's tip. Test 13,
tests/e2e/remote-app-machine.spec.ts:1890 (E4: kept through a quit), failed at :1924, the Resume
click in the "Resume previous sessions" dialog after `relaunch('2')`: `TimeoutError:
locator.click: Timeout 30000ms exceeded`. The dialog had drawn: the test's own
`toBeVisible` (30 s) on the dialog passed at :1923. The call log shows the button resolved, "element
is not stable" twice, then "element is visible, enabled and stable", "done scrolling" and
"performing click action", and nothing after it. The leg then ended with 1 failed, 1 skipped,
6 did not run and 19 passed; the no-retry step failed on the same test.

- It matches sighting 3 closely: the same job, the same spec's own relaunch (relaunch('2') here,
  relaunch('3') there), a mouse click into a freshly relaunched app whose page had drawn, cut off
  at "performing click action". It is the same input-not-acknowledged class as sighting 1's
  Escape press ("escape unanswered"), with the click bounded by Playwright's 30 s action limit.
- No readings: the spec's relaunch (:724) has no launch-stall guard and no start record, so
  nothing was taken of main, the renderer, the processes or the log for it.
- The previous aggregate run (49166237932, at f0d1f3dc0) was green on this leg. The run was not
  re-run, and it does not count as green: the next aggregate CI run decides the leg.
- The merged lane's renderer path is inert for this tab. E4's tab is an SSH tab
  (sessionType 'ssh', :634), so session-persistence.ts liveTabsAtStart drops it, finds no tab to
  ask main about and returns at once with none kept and none stopped. The resume then runs the
  saved-session restore with no order, which is unchanged when none is given. So the lane's
  renderer path asked main nothing and changed nothing for this tab before the click. The lane's
  main-side start code (loadOrHelperRecords on the saved-session load, and the session helper's
  start) still ran at this relaunch and is not examined here.

Verdict: not proven. It fits the class above. Not known: whether main or the renderer answered
during the 30 s, the window's state, the app's processes and log, whether the click would have
been acknowledged later, and so whether this is the same stall as sightings 1 and 3. A separate
lane (test/b38-escape-stall) owns the stall harness; this entry changes neither it nor the spec.
The sightings with readings that the open points below name are not numbered here.

Sighting 5 (14 Dec 2026, read at the beta.38 merge of the S2.9 lane): CI run 49182963557, job 151299973261, Remote helper e2e (windows-x64), at db98eb38a, that lane's tip, a branch without the sessions outlive the app code: the same E4 failure (:1890, the Resume click at :1924 cut off at "performing click action"; 1 failed, 1 skipped, 6 did not run, 19 passed), no readings, not re-run, cause unproven.

Sighting 6 (14 Dec 2026, read at the beta.38 merge of the Codex -c lane): CI run 49174318612, job 151272190360, Remote helper e2e (windows-x64), at 4cbf4cb5d, that lane's fix tip: remote-app-machine.spec.ts:3220 test 22 (a local Claude Code tab, held by the session helper), LaunchStallError "escape unanswered" (Escape 1 of 3, no answer in 10000 ms) at the app's own launch before any session; main answered in 14 ms (1 window, visible, not focused), the renderer in 12 ms (page visible), 8 processes with electron.exe responding, 43 app log lines read; readings file named in the log, the job's artifact 16702765263; 1 failed, 21 passed; a test that runs none of that lane's Codex launch code; not re-run; a sighting of the start-stall class, cause unproven.

Sighting 7 (beta.40): CI run 50013258350, job Remote helper e2e (windows-x64), row E4 (kept through a quit): the Resume click hung 30 s, cut off at "performing click action", no readings. It is recorded as finding 8 of CONTEXT.d/2026-12-17-b40-delete-old-ssh.md and passed on one more dispatch of the same workflow (run 50026224287). A sighting of the class, cause unproven.

Sighting 8 (19 Dec 2026, read at the OPT40P4 merge into the beta.40 aggregate): CI run 50456979017 (workflow_dispatch, attempt 1), job 155687717275, Remote helper e2e (windows-x64), at d73088f1b, the aggregate's tip after that merge. Test row E4 (remote-app-machine.spec.ts:1891, the Resume click at :1925): `TimeoutError: locator.click: Timeout 30000ms exceeded`, "element is not stable" twice, then "element is visible, enabled and stable", "done scrolling", "performing click action", and nothing after it; 1 failed, 1 skipped, 6 did not run, 19 passed. The quit exited 0, the holder survived it, the "Resume previous sessions" dialog drew (the test's own expect on it passed), and main logged `[remote-helper] start-up: 1 session(s)` after the relaunch. No launch-stall readings and no error context were uploaded, because this spec's relaunch has no stall guard (the Snap specs' `clickOrRead` is the guard that gives readings). Not re-run. A sighting of the class, cause unproven.

The aggregate's earlier run 50453070729 (at 876aa4fac) did not run this job: every Remote helper e2e job was skipped in it, so it is not a green run of E4 and cannot be cited as one. The aggregate last passed this job on windows-x64 at e7e795d48 (run 50244408754, 18 Dec). The quit lanes merged after it, so the aggregate has had no green E4 on windows-x64 since them; the next run of this job on the aggregate decides it.

That run is 50464959131 (19 Dec 2026, attempt 1, at 2f6f95328), job 155712805959: E4 (remote-app-machine.spec.ts:1891) passed on windows-x64, and the job was green. It decides nothing after all, against the sentence above: the row lost at d73088f1b and passed at the next tip, and one pass does not tell a fault that comes and goes from one that is gone. The cause stays unproven.

### Open points

- The cause stays unproven until a sighting with these readings.
- No reading has yet been taken from a real stalled start on any leg: the unit tests drive
  stand-in calls and start no process, and no CI run since the lane (49080215478,
  49087006556) has stalled. So the process list (PowerShell on Windows, ps elsewhere), the main
  and page reads and the keep's write are unproven end to end until the first sighting.
- A stall before the shell drew is not raced here; its steps and snapshots say where it was.
- Only the stall readings are uploaded from test-results: the error context and anything else
  Playwright writes there stay out, not redacted. Uploading more would need the run's
  throwaway password redacted first (one file per job; on Windows from the host set-up's
  account list) and a look at what else the config writes.
- A green run has no launch-stall file, so it does not show that one uploads; the path is the
  same folder, relative to the same workspace, as the programs that do upload.
- On Windows the `responding` reading asks the window (up to 5 s for one not yet marked hung);
  the 5 s bound holds, but then the whole process list reads as no answer.
- Two more sightings with these readings (an Escape press unanswered; main and the renderer
  answered) are recorded in CONTEXT.d/2026-12-13-b38-sessions-outlive-app.md: run 49162577795
  (artifact 16697396725, crash keepers test 1) and run 49146752215 (artifact 16690606593,
  hang-record test 5). The cause is still unproven.
