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
  tested the earlier reading first, so an idle one was kept and no fresh read was taken), and keeps
  `logDriveReadFresh` with the reading: false when the worker's last read gave no answer and the
  older state was kept. The one gap left is a log write that starts after that read and is still in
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
  - The fixtures are CAPTURED, not written: tests/unit/fixtures/playwright-1.63-click-errors.ts
    holds eight errors as Playwright 1.63.0 threw them in a `playwright test` worker (FORCE_COLOR=1)
    against a scratch page in Electron 45.6.1: the input stall, a click behind an overlay, a hidden
    and a disabled element, a missing element, a click delivered and then waiting on a navigation,
    a strict-mode violation and an expect() count timeout. A test reads the installed
    @playwright/test and FAILS when its minor version differs from the capture, saying to capture
    again: Playwright's call-log wording is what clickOrRead matches, and a bump that changes it
    would otherwise show only as a stall nobody read. That test is one `it`: drop it if a minor bump
    should not block unrelated work.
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
  behaviour. This lane does not fix it and makes no product change; it only stops the specs from
  failing on it by chance and leaves readings when it happens.

### Proof

- tests/unit/e2e-snap-steady.test.ts: 64 cases after review round 2 (43 after round 1, 31 in the
  first build). Red before the code existed (17 of 17 on the clickOrRead cases), green after.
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
  The review round's own run is named in the pull request, as it is dispatched after this
  fragment is committed.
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
  Electron launch in the Snap job, the orchestrator's call).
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

- Round 2: one more file the brief did not list, tests/unit/fixtures/playwright-1.63-click-errors.ts
  (the captured errors; the repo's one other fixture is a .ts file beside it). The Playwright
  version test named above is a call of mine and the one thing to drop if it is unwanted.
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
- The paste e2e job (macOS and Linux) also runs crash-keepers.spec.ts. clickOrRead is written
  cross-platform and its fallback is covered by the unit suite, but this lane dispatched only
  snap_e2e, so it has not run there.
