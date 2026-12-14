## 2026-12-13 -- beta.38 lane SD38: the Escape stall, read where the key stops, stress-tested 480 times: cause UNPROVEN

Lane SD38 (branch test/b38-escape-stall, base f0d1f3dc0). Test and CI evidence only: no file
under src/ changes, the app behaves the same, and there is no changelog line. It follows the
beta.37 record of the same stall (CONTEXT.d/2026-12-13-b37-start-stall-evidence.md).

### The sightings

Every one on a Windows runner, every one at launchIsolatedApp's first Escape press, with main
and the renderer both answering:

1. CI run 48985535213 (beta.37).
2. CI run 49049037190 (beta.37; the b37 record's sighting 1).
3. CI run 49146752215: tests/e2e/hang-record.spec.ts test 5 (artifact 16690606593); no session
   helper in that install.
4. CI run 49162577795: tests/e2e/crash-keepers.spec.ts test 1, Snap e2e (windows-2025)
   (artifact 16697396725).
5. CI run 49174318612, another beta.38 lane: tests/e2e/remote-app-machine.spec.ts:3220 test 22,
   Remote helper e2e (windows-x64), job 151272190360, at 23:05:30 Z:
   `launch step "escape unanswered" (Escape 1 of 3: no answer in 10000 ms): main answered in 14
   ms (1 window: visible, not focused); renderer answered in 12 ms (page visible); 8 processes:
   ...; app log 43 lines read`.
6. The stress run of this lane (below), 49181856253, job 151296399657 (windows-2025, quiet
   desktop), start 51 of 120, the as-is arm, with every reading of this lane.

The hypotheses this lane was given, none assumed: H1, Chromium's native window occlusion
(CalculateNativeWinOcclusion) marks the off-screen window occluded and its frames, and with
them the key's acknowledgement, stop; H2, a long task in the renderer; H3, something modal, or
a key handler, holds the key; H4, something else the readings show.

### The readings (tests/e2e/helpers/launch-stall.ts, launchIsolatedApp)

From load, launchIsolatedApp installs one diagnostics-only watch in the page, bounded and its
outcome dropped (a start that finishes is the same): a keydown and keyup listener on the window
in the capture phase and in the bubble phase (record only, never preventing; a named key by its
name, any printable key as `char`, its text never kept), a buffered long-task observer, and the
page's visibility changes. At a stall the readings, each raced against 5 s as before, now also
hold:

- main: each window's bounds and whether its page is loading or crashed, every web contents by
  its type, and the --disable-features switch as main's process holds it;
- the page: document.hasFocus(), how many dialog elements are open, and the watch's keys since
  the press, long tasks of the last 10 s and visibility changes since load;
- frames: requestAnimationFrame counted in the page for 1 s;
- the press: the same press raced on beside the readings (pressLate, up to the press limit plus
  the reading limit), and, after the close, how it finally settled (pressFinally), kept in the
  stall JSON by settleStall, bounded at 2 s for each of the wait and the keep.

The one line now reads, at the reproduced stall: `main answered in 12 ms (1 window: visible,
not focused, at -10000,-10000 1280x720); renderer answered in 13 ms (page visible, hasFocus
true); keys: page none; long tasks: none in the last 10000 ms; frames: 64 in 1000 ms; press:
still unanswered at 15020 ms; 22 processes: ...` (it said `keys: main none | page none` in the
run, see below).

A watch on main's side (Electron's before-input-event) was built too and is removed again: in
the 479 starts of the stress run that answered, it saw no key while the page saw all six key
events of every one. Playwright sends its keys through DevTools, past that event, so it could
only ever say `main none`.

### The stress experiment (ci.yml job escape-stall-stress, tests/e2e/escape-stall-stress.spec.ts)

Dispatch only (input escape_stall_stress, off by default). windows-2025 and windows-11-arm, each
on a quiet desktop and on a busy one (a PowerShell program that shows, hides and moves a window
and a tray icon every 50 ms: 8480 and 9280 ticks in the two busy runs). Each job starts the built app 120
times with launchIsolatedApp itself, its Escape presses made exactly as every spec's, in two
arms interleaved A B B A: as-is, and occlusion-off, the candidate fix for H1. That arm turns
CalculateNativeWinOcclusion off for that start only, through a module Electron loads with -r
after Playwright's loader. The module adds the feature to the --disable-features list the loader
set with app.commandLine.appendSwitch, which replaces a switch's value, so one on the command
line would be lost. Every start's main confirmed its arm: the feature off in 240 of 240
occlusion-off starts and in none of the as-is ones, and Playwright's own list (PaintHolding
among it) kept in all 480.

Run 49181856253 on fc865fdc3 (13 Dec 2026 23:57 Z to 14 Dec 00:17 Z):

| runner, desktop | as-is: starts, stalls | occlusion-off: starts, stalls | first press answered, max ms (as-is / off) |
| --- | --- | --- | --- |
| windows-2025, quiet | 60, 1 | 60, 0 | 323 / 544 |
| windows-2025, busy | 60, 0 | 60, 0 | 163 / 588 |
| windows-11-arm, quiet | 60, 0 | 60, 0 | 123 / 130 |
| windows-11-arm, busy | 60, 0 | 60, 0 | 143 / 224 |
| all | 240, 1 | 240, 0 | first press median 63 / 62 |

No start failed any other way. In every start that answered, the page was visible, hasFocus
read true (Playwright emulates focus), the window sat at -10000,-10000 not focused, and frames
ran at 64 or 65 a second; each had one or two long tasks of about 160 ms around load. A first
press answered within 0.6 s, or (once) not at all.

### The reproduced stall (sighting 6)

Start 51, windows-2025, quiet desktop, as-is, on 14 Dec 2026. The page's watch was installed at 00:02:25.250 Z
and Escape 1 was sent at 00:02:25.516 Z. At the reading, 10 s later:

- main and the renderer answered in 12 and 13 ms; the one window was visible, not minimized, not
  focused, at -10000,-10000, not loading, not crashed;
- the page was visible with hasFocus true and no dialog open;
- its window never saw the key in the capture phase;
- there was no long task in the last 10 s;
- its frames ran at 64 in 1 s;
- the press was still unanswered at 15 s, and threw only when the app was closed, at 45 s
  (`keyboard.press: Target page, context or browser has been closed`).

The app had started its vision browser (a headless Chrome on the CDP port 9322) at 00:02:26.675
Z, 1.16 s after the press, so the process list holds 22 processes; that came after the key was
already held. Its readings are launch-stall-ccc-e2e-qMOc72.json in the job's artifact
escape-stall-stress-windows-2025-quiet.

### The cause: UNPROVEN

H1 is not shown. The arms differ by one stall in 240 starts against none in 240, which no test
separates (Fisher's exact test, two-sided, p = 1), and the one stall ran its frames at 64 a
second: the compositor was not stopped. H2 is not shown: no long task. H3 is not shown: the key
never reached the window's capture-phase listener, the first a page handler could hold it at,
and no dialog was open. What the readings do show (H4, one sighting): the key was held between
Playwright's DevTools call (Input.dispatchKeyEvent) and the page, for good, while main, the
renderer and its frames all ran. Where in that path is not read.

### The fix: none

Nothing in the start path changes: no switch in src/main/index.ts, no retry, no longer limit, no
skip, no test weakened. The readings stay, and the stress job stays, dispatch only, for the next
question.

### How to read it

- `keys: page none` at a stall: the key never reached the page's window, in the capture phase.
  A capture-phase keydown with `(did not bubble)`: a handler stopped or held it; `(prevented)`:
  a handler prevented it. `no watch`: the page reloaded since load, or the install did not
  answer.
- `frames: 0 in 1000 ms`, with the page visible: the compositor stopped (what H1 predicts).
- pressFinally `threw` at the close: the press never answered; `answered` at N ms: it was late,
  not lost.
- The stress run's stress-results.json is scrubbed whole, and the scrub redacts some long
  feature names in the switch's text; the counts were taken before the scrub.

### Tests

- tests/unit/e2e-launch-stall.test.ts: the words, the readings' order, pressLate and
  settleStall (none can hang or throw), the page's watch and main's read against stand-in
  globals, and launchIsolatedApp's calls. Red before the helpers took the readings (28 of 48
  failing), green after; red again (6 of 48) before main's key watch was dropped, green after.
- tests/unit/scripts/escape-stall-stress-job.test.ts: the job's condition evaluated for every
  pull_request action, a push and dispatches with and without the input (it runs on a dispatch
  that names it, never otherwise); no required check, no Test job; read-only, no secret, pinned
  actions; the spec run alone with retries off and at least 40 starts an arm; the uploads by
  name; the occlusion-off module run against a stand-in command line (adds its feature once,
  keeps Playwright's list, takes only its own `-r <file>` out of argv); the arms' order.

### ADR-009

No src/ file changes, so no switch was added to src/main/index.ts: H1 was not proven, and
step 3's change under E2E_HEADLESS was not made. What this lane adds near the listed paths, for
the one pre-stable ADR-009 round:

- A Chromium feature switch (CalculateNativeWinOcclusion added to --disable-features) set from
  main's process by a module Electron loads with -r. It exists only as text in
  tests/e2e/escape-stall-stress.spec.ts, written to the test's output folder and passed only in
  that spec's occlusion-off arm; that spec is skipped unless ESCAPE_STALL_STRESS=1, which only
  the dispatch-only escape-stall-stress job sets. tests/unit/scripts/escape-stall-stress-job.test.ts
  keeps it off outside that job (the job never starts on a pull request or a push; no other job
  runs the spec; the spec's skip line).
- launchIsolatedApp's electronArgs: arguments for Electron before the app's path, empty by
  default; only the stress spec passes any.
- The page's key watch: listeners installed by the harness through page.evaluate, in e2e only,
  recording a named key's name and never a printable key's text, never preventing a key. Main
  keeps no listener.
- The uploads are public: every string of the stress results and the stall JSON goes through
  the Snap e2e's scrub (tests/e2e/helpers/launch-evidence.ts), and the job uploads three named
  file patterns, never Playwright's whole output folder.

### Open points

- Where the key is held is not read. Readings that would split H4 at the next stall: whether a
  key sent through main's webContents.sendInputEvent (the native input path, not DevTools)
  reaches the page's watch, and whether a DevTools mouse event or Input.insertText does. Each
  needs its own stress run to be seen at a stall at all.
- The stall is rare in this harness (1 in 480 starts). An A/B that could show a fix needs many
  more starts per arm, or a provocation that makes the stall common.
- Run 49181856253 is red on one job unrelated to the stall: Snap e2e (windows-2025),
  tests/e2e/hang-record.spec.ts:353, `and within 5 s`: a control quit with every drive answering
  took 6060 ms (the three were 6060, 2347 and 438). The same reading was 150 to 400 ms, and
  once 2084 ms, in six earlier runs. Not re-run; this lane's watches leave nothing running at a
  quit. Recorded for the hang-record owner.
- The Electron e2e start ran on windows-11-arm for the first time here (240 starts, no
  stall).
