## 2026-12-15 -- beta.39 lane SNAP39 PR 1: the Snap e2e keeps its readings and judges each bound where the app promises it

Lane SNAP39 (branch test/b39-snap-e2e-steady, base 55aa2c82c, the beta.39 aggregate). Tests and
e2e helpers only: no file under src/ changes, the app behaves the same, and there is no changelog
line. No ADR-009 path (tests and e2e helpers only): nothing here touches IPC, preload, the
Conductor MCP server, PTY argv, credentials, the updater, webPreferences or a runtime dependency.
The SSH statusline blast radius is untouched. Owner questions: none, the defaults below are built.

### What failed by chance, and what each change now keeps or judges

- The quit bound of tests/e2e/hang-record.spec.ts test 5 ("a quit with a drive that does not
  answer"). A hundred ci.yml runs had 180 control quits across 60 Snap runs: median 205 ms, 11
  above 1 s, 3 above 5 s (run 49590286151: 471, 6617 and 6081 ms; beta.38 run 49364161138: 5691,
  2881 and 1243 ms), the values continuous. In 49590286151 the whole test ran 30.8 s against 13.6
  to 13.9 s and each launch and close cycle 5.9 s against 3.4 s: the runner was slow. The quit with
  a stuck drive never took above 640 ms in 58 runs, in jobs with slow controls too. So the slow
  tail is the exit after the app's 'quit' event, not the teardown, and each control's app.log went
  with its data folder before anyone read it.
  - Kept: every quit is read (tests/e2e/helpers/quit-reading.ts): request to the 'quit' event,
    event to the end of the process, os.cpus() busy share over the quit and over the whole launch,
    quit and close, and the app.log from "App quitting..." with its timestamps (scrubbed, read
    before the folder is deleted). One line a quit and one for its log (quit-control-N and
    quit-one-stuck), in hang-record-readings.json and attached to the test report;
    idle-no-watchdog gets the same four numbers on one line in the readings file, with no log tail
    and no attachment.
  - Judged where the app promises it: the request to the 'quit' event under 5000 ms for every
    control and the stuck case; the controls' whole quit under 15000 ms, a runner-slowness ceiling,
    printed with its reading. The stuck case's whole quit stays under 5000 ms, as it was before this
    lane: the quit guard ends that process itself at the 'quit' event, so no Electron shutdown is
    left to be slow (never above 640 ms in 58 runs), and this keeps the app's promise checked from
    the request to the end of the process. A quit whose event time was not read FAILS: it is never
    passed unjudged. No bound is loosened without its reading kept and printed: the 5000 ms bound
    on the controls' whole quit became 5000 ms on the event plus the 15000 ms ceiling, as the lane
    brief asks; the stuck case keeps both 5000 ms bounds.
  - The 'quit' time is stamped by a listener added ahead of every other 'quit' listener
    (prependOnceListener), so the quit guard, which ends the process at that event, cannot kill the
    process before the stamp is written. It is written to a file and to the output, and the spec
    reads the file first.
- Race one, the first hang line (run 49585253244): it blamed realpathSync of devtools.js on D:
  and not readFileSync of settings.json on C:. Cause, read from the line's fields and the code that
  writes them, NOT reproduced: Playwright's app.evaluate reaches main through the Node inspector,
  which can run it as an interrupt inside JavaScript main is already running, there the app's own
  start-up inside a timed realpathSync; the hold's file call nested in it, and a nested timed call
  keeps the outer one's label (src/main/main-thread-timing.ts runTimedFs, fsDepth), with the hold
  still the only op. Fix in the spec: the hold starts from a timer turn of main (holdMain), where no
  file call is on the stack. The cause is in the spec, so no stop for app code.
- Race two, the quit guard's line (run 49544405308: quitMs 443, no line): the guard writes its
  line only when the log folder's drive answers at once (src/main/freeze-watchdog.ts quitGuard,
  hangLogDriveStuck: the drive not ok, or a job in flight for 250 ms), and that run's state read had
  C: busy just before the quit. Whether the drive was late, or the guard did not run at all, is not
  separable from that run; the new readings (the log drive's state read before the quit, the app.log
  from the quit) will decide it next time. Fix in the spec: the stuck case waits at most 5 s for the
  log drive to be idle, reads it, requires the guard's line when it was idle, and when it was not
  still judges the quit and records the missing line with that reading. Weaker than before in one
  case only, on purpose: a quit that ran while the log drive was busy no longer fails on the line.
  The wait is readQuit's `ready` step, taken after the quit hook is armed and just before the
  request is sent. It ALWAYS takes one fresh read of the worker, ahead of the idle test (round 1
  tested the earlier reading first, so an idle one was kept and no fresh read was taken). Only a
  read that answered AND listed the log drive counts as fresh (round 3: round 2 kept the older
  reading, and set `logDriveReadFresh` true, when the worker did not answer or did not list the
  drive): the drive state is replaced only by such a read, the wait stops on it alone, and the drive
  is called idle only on it. When the last read was not one, the older reading stays for the message
  and in the kept reading with `logDriveReadFresh` false, the guard's line is allowed and not
  required, and the quit is judged as before. One state ask can itself take 5 s (hangStateForTest
  answers null after 5 s), so this wait is about 10 s at the most, not 5 s. The one gap left is a
  log write that starts after that read and is still in
  flight 250 ms later at the 'quit' event (the event came 25 to 173 ms after the request in the
  runs read). The guard words its line by how many
  drives it counts ("a drive does not answer", "2 drives do not answer", "a drive is slow to
  answer": freeze-watchdog.ts quitGuard), so the stuck case finds it by its ending with the same
  quitGuardLines the controls use, not by the one-drive wording (a second drive that answers late
  at the quit would have made the old filter find 0 lines and the test red by chance).
- Clicks in a relaunched app: clickOrRead(locator, label, effect) in
  tests/e2e/helpers/launch-stall.ts. locator.click with a 10 s limit. A click that answers is as
  before. A click that runs out its limit is read once (the renderer's round trip in ms,
  document.hasFocus, the visible dialog text, the frames in 1000 ms), logged as ONE `[click-stall]`
  line naming the escape-stall sightings (run 49615652130: the Don't open click after the relaunch,
  element visible, enabled and stable, then 30 s of nothing), and then made through the DOM after
  the checks Playwright's click makes (visible, enabled, the element at its own centre), so it
  cannot hide an overlay bug. The caller's effect is asserted after either path, so a click that did
  nothing still fails. Every click of crash-keepers.spec.ts and of the relaunched app in
  hang-record.spec.ts goes through it (resume-sessions-dont-open first), by clickKept, the one
  helper both specs share for the scrub, the readings key and the report attachment. A stall leaves
  a click-stall-* reading in the readings file and the report.
  - The call log is read with its COLOUR CODES TAKEN OUT (stripColour in launch-stall.ts). Round 1
    matched the line `performing click action` as plain text, and in a test worker it never is:
    the runner starts every worker with FORCE_COLOR=1 (over the job's own environment), and
    Playwright's `colors.dim(log.join('\n'))` wraps EACH call-log line in its own pair, so the
    line reads ESC[2m, four spaces, a dash, the text, ESC[22m. The real stall (the shape of run
    49615652130) was therefore taken for a click still waiting, retried six times until
    CLICK_ACTIONABLE_MS, and thrown with no reading and no DOM click: the chance red this lane
    exists to remove would have come back, a minute later. Found by the second review (a Fable
    run in a scratch worker); no unit test or CI run could show it, because the unit tests threw
    hand-written plain errors and the three CI runs had no stall.
  - The fix is ONE strip for every error text of the helper: oneLine (every reading's `error`,
    and the effect's error in the thrown message), isClickTimeout and callLogOf all go through
    stripColour, and so do the two readings of the specs that keep Playwright error text
    (hang-record.spec.ts "not armed", crash-keepers.spec.ts screenOf). The strip is cut before
    the text is cut, so no half of a code is kept. Class search: git grep for `.message` and
    `String(e)` over tests/e2e (the first 60 hits read). Outside this lane's files, and left as
    they are because the lane may not edit them, among them: escape-stall-stress.spec.ts:181, snap-windows.spec.ts (lines 648, 701,
    731, 1147, 1413, 1458, 1462, 1520, 2075, 2186, 2660) and remote-app-machine.spec.ts (lines 682,
    1076, 1118, 2325, 2346, 2357) keep a Playwright error text in a reading, so the same codes can
    reach their kept JSON. As far as read they are cosmetic there (nothing matches that text) and are
    named for a later pass.
  - The fixtures are CAPTURED, not written: tests/unit/fixtures/playwright-click-errors.ts
    holds eight errors as Playwright 1.66.0 threw them in a `playwright test` worker (FORCE_COLOR=1)
    against a scratch page in Electron 45.6.1: the input stall, a click behind an overlay, a hidden
    and a disabled element, a missing element, a click delivered and then waiting on a navigation,
    a strict-mode violation and an expect() count timeout. 1.66.0 is the Playwright package-lock.json
    pins and CI installs with `npm ci` (round 3, below, says what round 2 got wrong about that).
  - Round 3, the Playwright version. Round 2 captured the errors from 1.63.0, which is what a
    shared node_modules that is older than the lock holds on the PC the lane was built on, and
    described them as "the Playwright this repo has". The lock has 1.66.0 (since 13 Dec, before the lane
    base): CI's three reports for run 49656890492 all carry config.version 1.66.0. Round 2's unit test
    compared the installed Playwright's minor version with the capture's, so it passed on that PC and was
    RED in every CI unit job, which would have turned the beta.39 aggregate red at attempt 1. No CI run had
    run that file: all four dispatches of the branch were snap_e2e only, with no unit job. It would also
    have gone red on every Dependabot minor bump of Playwright, wording changed or not. It is deleted.
    What replaced it: PLAYWRIGHT_WORDING in tests/e2e/helpers/launch-stall.ts lists three lines of
    Playwright's own source clickOrRead depends on, and checks those three only (the log `performing
    <action> action`; the line `waiting for scheduled navigations to finish` right after `<action>
    action done`; an error's message, `Call log:` and the dimmed, newline-joined call log), and the unit
    suite looks each up in the installed playwright-core (lib/*.js, no version number compared). A bump
    that rewords one fails there, naming the line, and the errors are captured again. Each line is found
    in 1.63.0 and in 1.66.0. NOT checked, a gap the recheck named: the `- ` bullet Playwright puts in
    front of every call-log line (compressCallLog), which callLogOf strips before it compares a line with
    `performing click action`. If a release changed it, every input stall would end at a line that is not
    that one, clickOrRead would take it for a click still waiting and throw the timeout with no reading
    and no DOM click (what happened before this lane), and this check and the cases built on the captured
    errors would stay green. It is caught only when the errors are captured again from the new version.
    The errors were captured again from 1.66.0: the three tarballs (@playwright/test, playwright,
    playwright-core) from npm into a scratch folder, each one's sha512 checked against the lock's
    `integrity`, extracted under a scratch node_modules, a scratch spec outside the repo run with that
    cli.js against a bare Electron (this repo's app was not started; nothing was installed in the repo or on
    the PC). The eight messages and call logs of the kept run are byte for byte the ones 1.63.0 gave. The
    number of polls in the expect() shape varies between runs (15 in the kept run and in 1.63.0, 7 in the
    first run of 1.66.0), so no test depends on it. That first run of 1.66.0 also gave "Target page,
    context or browser has been closed" for the navigation click (the scratch window was gone before the
    click, the cause not found): not the shape wanted, so the capture was run again and the second run kept.
  - Only a click whose call log stops at "performing click action" (the input sent and never
    acknowledged), or that does not even answer Playwright's own timeout, is the stall. A click that
    timed out BEFORE the input was sent (still waiting for the element to be visible, enabled and
    stable, or for an overlay to go) is not: it is tried again, each try re-checking the element,
    until 60 s have passed since the first try (CLICK_ACTIONABLE_MS, more than the longest wait a
    spec gives an element to show), then the last try's own timeout error is thrown as it came. So
    the 10 s limit never turns a slow start of the relaunched app into a DOM click that skips the
    wait, which Playwright's click had with no limit before. A click that was delivered and then
    waited on a navigation is thrown at once, never clicked a second time.
- The DevTools input stall itself (Input.dispatchMouseEvent and key presses never acknowledged in a
  freshly relaunched app, see CONTEXT.d/2026-12-13-b38-escape-stall.md) STAYS an open upstream
  behaviour. This lane does not fix it and makes no product change. It only stops a stalled CLICK
  after the specs' own relaunch (launchAt, and hang-record's relaunch) from deciding a test, and
  leaves readings when it happens. The launch-time Escape press of launchIsolatedApp
  (tests/e2e/helpers/electron-app.ts, outside this lane's files) is unchanged, and the specs that
  start through it still fail by chance on it: see "What PR 1 leaves for later PRs".

### Proof

- tests/unit/e2e-snap-steady.test.ts: 71 cases after review round 3 (64 after round 2, 43 after
  round 1, 31 in the first build). Round 3: the new wording cases and the changed log-drive pin were
  written first and failed (8 failed | 63 passed (71): the seven wording cases, whose function did not
  exist, and the pin against the old spec); the old version test, run against the lock's 1.66.0
  package.json, failed (1 failed | 63 passed (64): "@playwright/test is 1.66.0, the fixture was
  captured from 1.63.0"); after the code, 71 of 71, and 169 of 169 with the three other e2e unit
  files (e2e-launch-stall, e2e-launch-evidence, e2e-hang-ops). Red before the code existed (17 of 17 on the clickOrRead cases), green after.
  Round 1's cases were red on the first build (12 of them) and green after; two that already held
  (an effect that times out is never read as a click stall, and the stamp line is one text in both
  directions) were shown red by mutating the helper, then restored. Round 2: the click cases now
  throw the CAPTURED coloured errors (the hand-written ones are gone), and every fake click moves
  the fake clock by its limit, as a real timeout does (on a clock that stands still, the retry
  loop of an unfixed helper never reaches its 60 s and spins). Against the round-1 helper and
  specs, 25 of the 64 fail (39 pass, among them the overlay cases, which held by accident: an
  overlay's last line is not the stall's, coloured or not); against the fix, 64 pass. The red ones
  include the coloured input stall (a DOM click expected, a thrown timeout got), the delivered-
  then-navigation case (one click expected, six made), and the stall after some waiting. It pins clickOrRead's fallback (a fake locator whose click times
  out and whose evaluate succeeds, the effect asserted, a failing DOM click and a failing effect
  named apart), the readings line's exact text, the quit judgments, the stamp parse and the
  app.log tail, and reads both specs as text (they run only in the dispatched Snap e2e job): no
  bare .click( left, readQuit and quitProblems in place, no direct hold hook call in a test, the
  evidence numbers in the spec comment.
- First build, two green runs of ci.yml with snap_e2e=true: 49632336375 (head 24a0f8d23, before the
  comment-only commit and this fragment) and 49636555043 (head 3eb7e2bcc, the first build's final
  head), both success at attempt 1, hang-record 5 passed, crash-keepers 3 passed and 3 skipped.
  A review round's own run is not named in this fragment: it is dispatched on the head that holds
  the fragment, so the fragment cannot name it, and there is no pull request. The run of each final
  head is named in the lane report to the orchestrator.
- Round 2's run, 49656890492 (ci.yml, snap_e2e=true only, head 14c3a264f, attempt 1, never re-run):
  FAILURE, in a step this lane does not own. Snap e2e (windows-2025) job 152944633094, step "Run the
  Accounts page layout check" (tests/e2e/accounts-page.spec.ts:224, its launch at :96 through
  launchIsolatedApp, electron-app.ts:357, into pressOrRead, launch-stall.ts:489): LaunchStallError
  "escape unanswered (Escape 1 of 3: no answer in 10000 ms)". The readings: main answered in 19 ms,
  the renderer in 17 ms (page visible, hasFocus true), 65 frames in 1001 ms, the native key was sent
  in 4 ms and the page saw none of it, a fresh DevTools session's key got no answer in 2004 ms, the
  press was still unanswered at 19 s; the window visible, not focused, at -10000,-10000. That step ran
  BEFORE the hang record and crash keepers steps, and the failing path is unchanged by this lane (a
  press that gets no answer never reaches oneLine's strip). This lane's own steps passed in that run:
  hang record 5 passed (2.7 m), crash keepers 3 passed and 3 skipped (8.3 m), and no `[click-stall]`
  line (every relaunch click answered). The stall's cause is unproven and stays the open upstream
  behaviour above. The same failure with the same readings is in three runs of other heads, in three
  other steps: 49266003946 (crash keepers), 49286116892 (Services) and 49468174757 (hang record).
- The readings round 2's run kept for this lane: quit-control-1 to 3 quitMs 229, 184 and 175,
  msToQuitEvent 28, 27 and 26, cpuBusyPct 70, 78 and 59.6; quit-one-stuck quitMs 197, msToQuitEvent
  147, msQuitToExit 50, cpuBusyPct 100 (the log drive busy at the first read, idle after the fresh
  one; the guard's line written once); idle-no-watchdog quitMs 250.
- Round 2 ran the helper once against a REAL stalled click in a real worker, outside CI, in a
  scratch `playwright test` spec (bare Electron 45.6.1, a one-button page whose first mousedown
  holds the renderer for 9 s; click limit 1500 ms, 4000 ms to be clickable). Round 1's helper: the
  click threw Playwright's TimeoutError at 4540 ms, no `[click-stall]` line, no DOM click. The fix:
  one `[click-stall]` line stopped at "performing click action", the DOM click ran, the call
  returned at 9093 ms (the readings waited out their 5 s limits: this scratch page holds the whole
  renderer, where CI's sightings answered evaluate in about 15 ms). A click behind an overlay was
  retried to its 4000 ms and thrown as Playwright threw it, no line. A click delivered into a
  navigation to a server answering 12 s late was thrown at once at 3025 ms, tried once. The
  recipe is in the fixture file's header; it is NOT checked in as an e2e self-test (one more
  Electron launch in the Snap job, the orchestrator's call). That run used 1.63.0, the copy on the PC;
  the helper's matching of the 1.66.0 errors is shown by the unit suite on the 1.66.0 capture, which
  is identical to the 1.63.0 one.
- CI run 49632336375 (ci.yml, snap_e2e=true, head 24a0f8d23), Snap e2e (windows-2025) job
  152856556217: success. hang-record 5 passed (2.8 m), crash-keepers 3 passed and 3 skipped
  (8.3 m), every test once. The new readings, first time on a real app: quit-control-1 to 3
  quitMs 167, 164 and 167, msToQuitEvent 25, 25 and 27, msQuitToExit 142, 139 and 140, cpuBusyPct
  76.7, 85 and 77.4, stampFrom "file"; quit-one-stuck quitMs 233, msToQuitEvent 173, msQuitToExit
  60, cpuBusyPct 100, log drive idle before the quit after 65 ms, guard line written;
  idle-no-watchdog quitMs 212. No `[click-stall]` line: the relaunch clicks all answered, so the
  fallback itself has run only in the unit test.
- One green run does not prove the specs are steady: the failures were 3 in 180 quits, so a single
  run cannot show it. What it shows is that the readings reach the log and the bounds hold at their
  normal values.

### Defaults taken

- The 15000 ms ceiling and the 5000 ms event bound are the lane brief's.
- clickOrRead is also used in hang-record.spec.ts's relaunch clicks, as the lane headline says
  "every click in a relaunched app", though the brief's list named crash-keepers.spec.ts first.
- Two files the brief did not list: tests/e2e/helpers/quit-reading.ts (pure, no Playwright import,
  so the unit suite imports it) and tests/unit/e2e-snap-steady.test.ts. The escape-stall fragment
  (CONTEXT.d/2026-12-13-b38-escape-stall.md) is left as it is: CONTEXT.d/README.md says never to
  edit another entry's fragment, and its open point on the quit-all-answering budget miss is
  answered here.

- Round 2: one more file the brief did not list, tests/unit/fixtures/playwright-click-errors.ts
  (the captured errors; the repo's one other fixture is a .ts file beside it; named for 1.63 until
  round 3, which renamed it as it no longer holds any one version's name). The version test round 2
  added as a call of mine is gone: round 3 replaced it with the wording check, as the escalated
  review ruled.
- Review round 1, two calls made deliberately: the stuck case's whole quit is held to 5000 ms (the
  reviewer's option; the quit guard ends that process itself, it was never above 640 ms in 58 runs,
  and it was a 5 s check before this lane), and the budget a click may wait to be allowed to click
  is 60 s (CLICK_ACTIONABLE_MS), a number chosen as more than the longest wait the specs give an
  element to show, not one measured.

### What PR 1 leaves for later PRs

- tests/e2e/remote-app-machine.spec.ts (E4's relaunch Resume clicks, runs 49179581682 and
  49182963557) is not a file of this lane and still has no click guard and no readings.
- idle-no-watchdog's quit is printed, not judged.
- The race-two cause (drive late versus guard not run) is open until a run reads a quit with the
  log drive busy; the one gap left in the wait (a log write starting after the read) is named above.
- The fallback has run in CI never: no click stalled in any run of rounds 1 or 2. It has run once
  against a real stalled click in a scratch worker (above), and in the unit suite on captured
  errors.
- The launch-time Escape stall is NOT this lane's and is NOT fixed by it: Escape 1 of 3, the first
  input sent to a freshly launched app, in launchIsolatedApp (tests/e2e/helpers/electron-app.ts).
  Both specs of this lane start their apps through it (hang-record.spec.ts five times,
  crash-keepers.spec.ts twice), so Snap e2e still fails by chance on it: four sightings, in four
  different steps, by the review's count about 1 Snap run in 16: 49266003946 (crash keepers),
  49286116892 (Services), 49468174757 (hang record) and 49656890492 (Accounts page layout, above).
  The readings are the same each time. A press fallback that keeps the SAME app has nothing to
  support it: a fresh DevTools session's key is unanswered too, and the page sees no key by either
  path. What is left is a root cause through the escape stall stress job (ci.yml, escape_stall_stress),
  or discarding the stalled app and starting again with its readings kept; the second is a retry and
  needs the orchestrator's explicit decision against the owner's rule. The escape-stall fragment
  (CONTEXT.d/2026-12-13-b38-escape-stall.md) is another entry's and stays as it is; this lane's
  headline, Snap e2e that stops failing by chance, is therefore not met by this PR alone.
- A stalled native click that is delivered late (after the 10 s limit, before the DOM click) is not
  cancelled by Playwright: it can land at coordinates where the dialog no longer is. The effect check
  covers the first click that completes; a late red from that would at least leave the readings.
  No run has shown it.
- The paste e2e job (macOS and Linux) also runs crash-keepers.spec.ts. clickOrRead is written
  cross-platform and its fallback is covered by the unit suite, but this lane dispatched only
  snap_e2e, so it has not run there.
