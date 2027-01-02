## 2026-12-13 -- beta.38 lane SD38: the Escape stall, read where the key stops and probed at the next one, stress-tested over 480 starts: cause UNPROVEN

Lane SD38 (branch test/b38-escape-stall, base f0d1f3dc0). Test and CI evidence only: no file
under src/ changes, the app behaves the same, and there is no changelog line. It follows the
beta.37 record of the same stall (CONTEXT.d/2026-12-13-b37-start-stall-evidence.md).

### The sightings

Named by CI run id only: the beta.37 record (CONTEXT.d/2026-12-13-b37-start-stall-evidence.md)
numbers its own sightings, and on the beta.38 aggregate its sightings 4 and 5 are other runs, so
a number here would clash with it. Every one on a Windows runner, every one at
launchIsolatedApp's first Escape press, with main and the renderer both answering:

- CI run 48985535213 (beta.37).
- CI run 49049037190 (beta.37; the b37 record's sighting 1).
- CI run 49146752215: tests/e2e/hang-record.spec.ts test 5 (artifact 16690606593); no session
  helper in that install.
- CI run 49162577795: tests/e2e/crash-keepers.spec.ts test 1, Snap e2e (windows-2025)
  (artifact 16697396725).
- CI run 49174318612, another beta.38 lane: tests/e2e/remote-app-machine.spec.ts:3220 test 22,
  Remote helper e2e (windows-x64), job 151272190360, at 23:05:30 Z:
  `launch step "escape unanswered" (Escape 1 of 3: no answer in 10000 ms): main answered in 14
  ms (1 window: visible, not focused); renderer answered in 12 ms (page visible); 8 processes:
  ...; app log 43 lines read`.
- The stress run of this lane (below), 49181856253, job 151296399657 (windows-2025, quiet
  desktop), start 51 of 120, the as-is arm, with every reading of this lane: the reproduced
  stall.

The same input class, a mouse click this time, is on the beta.38 aggregate's b37 record as its
sightings 4 and 5: CI runs 49179581682 (job 151289010911) and 49182963557 (job 151299973261),
Remote helper e2e (windows-x64), tests/e2e/remote-app-machine.spec.ts:1890 (E4), the Resume click
at :1924 cut off at Playwright's "performing click action" after the 30 s action limit, in a
freshly relaunched app whose dialog had drawn. Both are DevTools input (Input.dispatchMouseEvent)
never acknowledged, through the spec's own relaunch, which has no launch-stall guard, so neither
has readings.

The hypotheses this lane was given, none assumed: H1, Chromium's native window occlusion
(CalculateNativeWinOcclusion) marks the off-screen window occluded and its frames, and with
them the key's acknowledgement, stop; H2, a long task in the renderer; H3, something modal, or
a key handler, holds the key; H4, something else the readings show. H1 was weak before any
test: Playwright's Electron loader already passes --disable-backgrounding-occluded-windows
(chromiumSwitches.ts:71 in Playwright 1.66), which keeps an occluded window's page from being
treated as hidden, so occlusion may not show in the page's visibility, nor stop its frames, even
when it happens.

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
  stall JSON by settleStall, bounded at 2 s for each of the wait and the keep;
- two key probes (added in the review round, see below): after the readings and one at a time,
  a no-op key (F24) through main's webContents.sendInputEvent, then through a fresh DevTools
  session of the page; for each, whether its send answered, the page's keys since the send and
  the held press's state then.

The one line now reads, at the reproduced stall: `main answered in 12 ms (1 window: visible,
not focused, at -10000,-10000 1280x720); renderer answered in 13 ms (page visible, hasFocus
true); keys: page none; long tasks: none in the last 10000 ms; frames: 64 in 1000 ms; press:
still unanswered at 15020 ms; 22 processes: ...` (it said `keys: main none | page none` in the
run, see below).

A watch on main's side (Electron's before-input-event) was built too and is removed again: in
the 479 starts of the stress run that answered, it saw no key while the page saw all six key
events of every one. Playwright sends its keys through DevTools, past that event, so it could
only ever say `main none`. Main's reading takes no press time since, and no comment calls main a
key witness.

### The stress experiment (ci.yml job escape-stall-stress, tests/e2e/escape-stall-stress.spec.ts)

Dispatch only (input escape_stall_stress, off by default). windows-2025 and windows-11-arm, each
on a quiet desktop and on a busy one (a PowerShell program that shows, hides and moves a window
and a tray icon every 50 ms: 8480 and 9280 ticks in the two busy runs). Each job starts the built app 120
times with launchIsolatedApp itself, its Escape presses made exactly as every spec's, in two
arms interleaved A B B A: as-is, and occlusion-off, the candidate fix for H1. That arm turns
CalculateNativeWinOcclusion off for that start only, through a module Electron loads with -r
after Playwright's loader. The module adds the feature to the --disable-features list the loader
set with app.commandLine.appendSwitch, which replaces a switch's value, so one on the command
line would be lost. Every start's main confirmed its arm: the switch reached main's command
line (app.commandLine.getSwitchValue, not Chromium's feature state, which was not read) in 240
of 240 occlusion-off starts and in none of the as-is ones, and Playwright's own list
(PaintHolding among it) was kept in all 480.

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

### The reproduced stall (run 49181856253)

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
renderer and its frames all ran. Where in that path was not read then; the key probes below
read it at the next stall.

### The fix: none

Nothing in the start path changes: no switch in src/main/index.ts, no retry, no longer limit, no
skip, no test weakened. The readings stay, and the stress job stays, dispatch only, for the next
question.

### Review round: the key probes, so the next stall decides more

An independent review found that the readings, as built, would print the same line at the next
natural sighting and decide nothing new: they say the key was held between Playwright's DevTools
call and the page, and not where. So the stall branch now probes that path, record only, and
every natural sighting carries the probes (no stress run is needed for them to be taken):

- After the readings (which still see the stall untouched), pressOrRead sends F24 down and up
  through main's webContents.sendInputEvent on the page's own window (app.browserWindow, then
  sendNativeKey in main): Electron's native input path, which no DevTools session carries.
- Then F24 down and up through a fresh DevTools session of the page
  (page.context().newCDPSession, then Input.dispatchKeyEvent, the up once the down is
  acknowledged): not Playwright's own session, whose press is the one held.
- For each: the send's outcome (DevTools answers once the page has acknowledged both events;
  main once it has queued them), the page's state 1 s later with its watch's keys since the send
  (by name, so a held Escape that a probe freed shows too), and the held press's state right
  then. Every send and page read is raced against 2 s and what it throws is scrubbed. Each probe
  lets go of the handle or session it opened without waiting on it. pressLate and pressFinally
  stay, so the record also says whether a probe freed the held press.
- The summary line adds, after the press, for example `native key: sent in 2 ms, page F24
  keydown +4 ms, F24 keyup +5 ms, press still unanswered at 16000 ms; devtools key: send no
  answer in 2000 ms, page none, press still unanswered at 19000 ms`.
- A start that finishes sends neither probe; a stall takes at most about 10 s longer to throw.
  Its readings are kept as soon as they are taken, before either probe is sent, and kept again
  with both probes in the same file (the recheck's fix, at the beta.38 merge): a start in a hook
  under Playwright's 30 s default that runs out during the probes still leaves its readings.
- The stress spec runs the same two probes on every start that answered, after its baseline
  readings, and counts per arm the starts whose page saw the native key, and whose DevTools key
  was acknowledged and seen: the baseline a stall's probes are read against. It is measured the
  next time the job is dispatched; this round's CI run did not dispatch it.
- The page's key words now pair a capture-phase key with a bubble-phase one of the same name,
  so a probe's F24 cannot mark a held Escape as bubbled.

### How to read it

- `keys: page none` at a stall: the key never reached the page's window, in the capture phase.
  A capture-phase keydown with `(did not bubble)`: a handler stopped or held it; `(prevented)`:
  a handler prevented it. `no watch`: the page reloaded since load, or the install did not
  answer.
- `frames: 0 in 1000 ms`, with the page visible: the compositor stopped (what H1 predicts).
- pressFinally `threw` at the close: the press never answered; `answered` at N ms: it was late,
  not lost.
- `native key: ... page F24 keydown` with `keys: page none`: the renderer's input path works,
  and the hold is on the DevTools side. Then `devtools key: sent ..., page F24 keydown`: a fresh
  DevTools session's key goes through, so the hold is in Playwright's own session or its one
  pending event; `devtools key: send no answer`: the browser's DevTools input path holds every
  session's keys.
- `native key: ... page none`: decides nothing yet. Electron's documentation says
  sendInputEvent needs its window focused, every e2e window is shown inactive, and Playwright
  emulates focus only in the page; the stress job's healthy baseline says whether the native key
  reaches a healthy page at all.
- `press answered at N ms` in a probe, with pressLate still unanswered. After the native probe:
  that probe released the held key (its key is not marked as sent by DevTools). After the
  DevTools probe: the same only when the page's keys since that probe name an Escape keydown.
  Without one, only the press's acknowledgement completed, possibly matched to the probe's own
  key: as recalled of Chromium and not verified here, DevTools' input handler completes its
  pending key callbacks in order for any acknowledged key it sent, so the fresh session's F24
  could complete Playwright's pending Escape though the Escape never reached the page.
- The stress run's stress-results.json is scrubbed whole, and the scrub redacts some long
  feature names in the switch's text; the counts were taken before the scrub.

### Tests

- tests/unit/e2e-launch-stall.test.ts: the words, the readings' order, pressLate and
  settleStall (none can hang or throw), the page's watch and main's read against stand-in
  globals, and launchIsolatedApp's calls. Red before the helpers took the readings (28 of 48
  failing), green after; red again (6 of 48) before main's key watch was dropped, green after.
  Review round: main called with no argument and no comment naming a main key reading (2 of 49
  red, then 49 green); the two key probes, their order after the readings, the press's state
  after each, their limits, words and scrub, sendNativeKey, sendDevtoolsKey and their wiring in
  electron-app.ts (15 of 58 red, then 58 green). Recheck's fix, at the beta.38 merge: the
  readings kept before the probes and again with them, and a failed last keep still naming the
  first keep's file (5 of 60 red, then 60 green).
- tests/unit/scripts/escape-stall-stress-job.test.ts: the job's condition evaluated for every
  pull_request action, a push and dispatches with and without the input (it runs on a dispatch
  that names it, never otherwise); no required check, no Test job; read-only, no secret, pinned
  actions; the spec run alone with retries off and at least 40 starts an arm; the uploads by
  name; the occlusion-off module run against a stand-in command line (adds its feature once,
  keeps Playwright's list, takes only its own `-r <file>` out of argv); the arms' order. Review
  round: the healthy baseline runs both key probes after its readings and the summary counts
  them, and the switch column is named for main's command line (2 of 15 red, then 15 green).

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
- The key probes (keyProbeCalls in tests/e2e/helpers/electron-app.ts): at a stall only, a start
  that has already failed, and in the dispatch-only stress spec's healthy baseline, the harness
  sends F24 into the app's own page through main (Playwright's evaluate on the page's
  BrowserWindow, webContents.sendInputEvent) and opens one extra DevTools session to that page
  (newCDPSession, Input.dispatchKeyEvent), detached after. Harness code under tests/ only; no
  product code, IPC, preload or webPreferences change.
- The page's key watch: listeners installed by the harness through page.evaluate, in e2e only,
  recording a named key's name and never a printable key's text, never preventing a key. Main
  keeps no listener.
- The uploads are public: every string of the stress results and the stall JSON goes through
  the Snap e2e's scrub (tests/e2e/helpers/launch-evidence.ts), and the job uploads three named
  file patterns, never Playwright's whole output folder.

### Open points

- Where the key is held was not read at the reproduced stall. The key probes (review round)
  read it at the next one, natural or in the stress job: they ride every stall, so no extra
  stress run is needed to take them. Two things still need the stress job dispatched once: the
  probes' healthy baseline (above), and a first look at the probes against a real app, as no
  run since they were added has stalled.
- The beta.38 aggregate's two E4 Resume clicks (runs 49179581682 and 49182963557, above) are
  DevTools input never acknowledged too, but go through the spec's own relaunch with no stall
  guard, so they get no readings and no probes. Whether they are the same stall is not known.
- The stall is rare in this harness: 1 in 240 as-is starts (0 in 240 with occlusion off). An
  A/B that could show a fix needs many more starts per arm, or a provocation that makes the
  stall common.
- The quit-all-answering budget miss, its own item: not a start stall, cause unknown, not
  re-run. Run 49181856253 (the stress run) is red on one job, Snap e2e (windows-2025), job
  151296399513: tests/e2e/hang-record.spec.ts:353, `and within 5 s`, a control quit with every
  drive answering took 6060 ms (quitMs 6060, 2347 and 438). The same reading was 2084 ms once,
  in run 49175469847 (under the bound, so that run passed), and about 200 ms otherwise: 150 to
  400 ms in the other earlier runs, and 165, 186 and 186 ms in this lane's final run before the
  review (49185336364, job 151307569108), on the tip without main's key watch. The measured run
  (fc865fdc3) still installed main's before-input-event watch in every start, since removed: a
  listener with no timer, but one sample cannot exclude it. The 5 s bound read 2084 ms before
  this lane, so it looks like a flake that predates it, in a file outside this lane; the owner's
  rule is that it gets fixed, so it is handed to the orchestrator to route to an owning lane or
  issue. This lane does not touch hang-record.spec.ts.
- The Electron e2e start ran on windows-11-arm for the first time here (240 starts, no
  stall).

### A later sighting: the window took none of four clicks in a row (CI run 51489055860)

24 Dec 2026, job 159120051564 (Snap e2e, windows-2025), the setup of
tests/e2e/session-restore.spec.ts. The Saved tab, New and New Config went through clickOrRead:
each ran out its 10 s at `performing click action`, was read (the renderer answered in 4 to
5 ms, 65 frames a second, no dialog open) and was made through the DOM with its effect
asserted. The fourth press, the Terminal harness tab, was a plain click and ran out 30 s, so
the job went red. New to this record: the stall held for the window, not for one press. Every
press of tests/e2e/helpers/config-editor.ts now goes through clickOrRead with its effect
asserted; no product change, no longer limit and no retry.
