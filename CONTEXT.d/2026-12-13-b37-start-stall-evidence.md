## 2026-12-13 -- beta.37 lane STALLDIAG: an e2e app start that stalls now names its step and keeps what it saw

Lane STALLDIAG (branch test/b37-start-stall-evidence, base 5fa4d0f86). Test and CI evidence
only: no file under src/ changes, the app behaves the same, and there is no changelog line.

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

- launchIsolatedApp (tests/e2e/helpers/electron-app.ts:293) sends each of its three Escape
  presses through pressOrRead (tests/e2e/helpers/launch-stall.ts:159), raced against 10 s. A
  press that answers, or fails, is as before, so every spec that launches the app runs as
  today. One that does not answer:
  - records the probe step `escape unanswered` (then the helper's own `escape unanswered threw`);
  - takes four readings side by side, each raced against 5 s: does main answer (an evaluate in
    the main process), does the renderer answer (an evaluate in the page), the app's processes
    (main and every process under it: its kind by Electron's --type, its id and parent's, and
    its state: on Windows its threads by state, `suspended` when every thread is, and
    `responding` or `not responding` for one with a window; ps's STAT on Linux and macOS), and
    the last 200 lines (32 KB at most) of the app's own log, <data dir>/debug/app.log;
  - writes them to launch-stall-<data dir name>.json in the test's own output folder
    (test-results/<test>/), bounded too;
  - throws LaunchStallError, whose one line reads, for example: `launch step "escape unanswered" (Escape 2 of
    3: no answer in 10000 ms): main answered in 4 ms; renderer no answer in 5000 ms; 6
    processes: main responding, renderer, gpu-process, utility network.mojom.NetworkService,
    ...; app log 200 lines read; readings in <file>`.
  The test then fails about 15 to 20 s after the press, with that line, in place of running out
  its whole limit.
- The direct rows carry the RC1 row's start probe, one function now (launchWatch in the spec):
  each step's time, what main printed on stdout and stderr after electron.launch returned, and
  the start's processes and app log at 45 s and 80 s while it is not ready, when it fails, and
  in the afterAll when it never returned. Each phase's record is
  `readings["not held"].start` and `readings["held"].start` in app-machine-direct-readings.json,
  as the RC1 row's is `readings.start` in app-machine-rc1-readings.json. Both rows' afterAll now
  also ends the processes of the data dir an unfinished start had made.
- The three Remote helper e2e jobs (Linux, macOS, Windows) upload test-results in their
  remote-helper-e2e-<leg> artifact, without its error-context.md files (below).

### How to read it

- The failing test's error line names the step. `main answered` with `renderer no answer`: the
  page's process does not answer (its state is in the process list, and the log's last lines say
  what main did last). `main no answer` too: the main process does not answer either. Both
  answered: the press was lost between Playwright and the page, not in the app.
- The file: test-results/<test folder>/launch-stall-ccc-e2e-<id>.json in the leg's artifact.
  Each reading has its outcome (`answered`, `threw` with its message, `no answer`) and its time.
  A `no answer` is itself a reading: its 5 s ran out (the Windows process list takes about 2 s
  on an idle PC; on a starved runner it can take longer).
- The steps: in the row's readings file, `start.steps`; the last one before `<step> threw` is
  where the start stopped. A stall before the shell drew is not raced by this guard (each of
  those steps has its own limit); there the 45 s and 80 s reads say what its processes and its
  log were doing.

### Tests

- tests/unit/e2e-launch-stall.test.ts (17 cases, stand-in calls and vitest's clock, no file
  written, no process started): red first at its own commit, 14 of 17 against a stub that kept
  today's behaviour (the never-answering press recorded no step and hung; the three cases of a
  press that answers passed); green, 17 of 17, with the helper.
- tests/unit/scripts/remote-helper-e2e-job.test.ts: the three upload paths, one Playwright run
  per job into the default folder before the upload, and where the readings are written. A
  mutant without the Windows exclusion fails 2 cases.
- Every file under tests/e2e (48 with the two unit files) typechecks with a strict config: clean
  at the base and after each step (CI does not typecheck tests).

### ADR-009

None of the listed paths is touched: no IPC or preload, no Conductor MCP server, no PTY argv, no
credential code, no updater, no webPreferences, no dependency; no SSH statusline file. The change
is test code and one CI upload. The upload is public: the readings' command lines and log lines
go through the Snap e2e's scrub (tests/e2e/helpers/launch-evidence.ts), the error line holds no
log text, and error-context.md stays out because Playwright's page snapshot keeps each input's
value, a password field's too, and the saved password case types the run's throwaway password
into the Add panel.

### Open points

- The cause stays unproven until a sighting with these readings.
- A stall before the shell drew is not raced here; its steps and snapshots say where it was.
- The error context is left out of the upload, not redacted. Redacting the run's throwaway
  password from it (one file per job; on Windows from the host set-up's account list) would let
  it go up too.
- On Windows the `responding` reading asks the window (up to 5 s for one not yet marked hung);
  the 5 s bound holds, but then the whole process list reads as no answer.
