/**
 * Snap on Windows, end to end on the GitHub runner's own desktop (plan
 * 2.1.3-beta.16, section A1). Run ONLY by the snap-e2e job
 * in ci.yml (a dispatch), with `--retries=0 --workers=1`: never on the test
 * machine, never on a developer's PC (it presses Snap on the real screen).
 * Without SNAP_E2E_HELPER every test here is skipped, so a full Playwright run
 * leaves Snap unpressed; in the job a run that skipped everything fails its
 * next step.
 *
 * One app (launchIsolatedApp: every per-user folder in its own temp folder),
 * one Claude Code tab on a stand-in `claude` (the Snap button shows on agent
 * tabs only, session-capabilities.ts canSendImageToAgent; the runner has no
 * Claude Code) that keeps what it is typed in typed.txt, the built helper given
 * through the test-only helper path (CCC_E2E_SNAP_HELPER, from
 * SNAP_E2E_HELPER), and the new Snap chosen (magic-buttons.json,
 * snapEngineWindows: 'new').
 *
 * DECISION LINES, fixed before the run (A1 with the overlay, section A2,
 * merged). "The display" is the one holding the app's window; the rectangle is
 * drawn over the app's window there, so its picture is the app, never a black
 * wallpaper.
 *   D1 START: the app starts and one Claude Code tab shows the Snap button;
 *      the tab runs the stand-in on a terminal (its start recorded with a
 *      terminal for input, its ready line on screen).
 *   D2 RECTANGLE, 3 runs: Snap, Rectangle opens one overlay page per Electron
 *      display, each with its picture; a 200 by 120 DIP drag shows its size in
 *      the display's pixels, and Enter gives one new JPEG of that size (200 and
 *      120 times the display's scale), not all black; since 2.1.3-beta.21
 *      (ADR-032) the picture goes onto the clipboard at that size and the
 *      CLI's own paste key (ESC v) reaches the tab as one write, then the
 *      sentence and Enter, and no path is typed (the run ends once that Enter
 *      is typed); one line names a rectangle of that size, the
 *      helper's time
 *      (within the 2 s bound) and one entry per display at its physical size
 *      and scale; no overlay page is left, the button is usable again, and no
 *      press folder is left. Run 1 keeps a picture of the overlay mid-drag
 *      (overlay-mid-drag.png, the runner's desktop only).
 *   D3 WHOLE SCREEN, 3 runs: Whole screen gives one new JPEG of the display at
 *      its physical size (the longer side capped at 1920), not all black; the
 *      picture onto the clipboard and the CLI's own paste key into the tab,
 *      then the sentence and Enter, no path typed (the run ends once that
 *      Enter is typed); one line names the whole screen.
 *   D4 ESCAPE, 3 runs: Escape gives no file and types nothing; one line says
 *      cancelled; no overlay page is left and the button is usable again.
 *   D5 DEFAULT (S8 step 3): with no choice saved (magic-buttons.json without
 *      snapEngineWindows), Snap, Rectangle opens the new Snap's overlay;
 *      Escape; one line says cancelled.
 *   D6 NOT LOADED BY THE NEW SNAP: neither main at start (R1) nor main after
 *      D2 to D5's presses holds a file of the previous Snap's package
 *      (electron-screenshots) or its native add-on (node-screenshots).
 *   D7 FORCED FAILURE, 3 runs: the test-only helper path names a helper that
 *      is not there: the line says the helper could not start (ENOENT), the
 *      previous Snap opens and is cancelled.
 *   D8 PREVIOUS CHOSEN: no new-engine line; one line says the previous engine
 *      loaded and takes the press; the previous Snap opens and is cancelled.
 *   D8.1 PREVIOUS SNAP OK AND SAVE (Electron 45, lane DB): the previous Snap's
 *      page hands main the picture's bytes, unchanged, when its OK and its Save
 *      are pressed. Electron 45 runs a sandboxed preload without Buffer, which
 *      the package's preload calls on both; main gives that one preload world
 *      its Buffer.from (previous-snap-buffer.ts). The page's own window.screenshots
 *      is called with four bytes, the library's and the app's listeners are set
 *      aside for the one message, and main must receive those four bytes on
 *      SCREENSHOTS:ok and again on SCREENSHOTS:save; the press is then
 *      cancelled as D8's is.
 *   D9 LOADED BY ITS FIRST PRESS: after D7 and D8, main holds the package's
 *      files and its native add-on (R2).
 *   D10 HELPER DIRECT: the built helper's capture, run once from the test, has
 *      each picture's size equal its header and the line, each matched to one
 *      of Electron's displays by physical bounds and scale.
 *   D11 SCALED PICTURE (added at the beta.16 aggregate): in this Electron a
 *      picture made at a scale of 1.5 (createFromBitmap with a scaleFactor, as
 *      windows-engine.ts makes one on a display at 150%) is not empty, toJPEG
 *      gives nothing for it, and toPNG at that scale gives a PNG of the
 *      picture's own size: the two calls of the overlay's fallback (overlay.ts
 *      pictureDataUrl), read in real Electron. No display above 100% is read:
 *      the runner has none, and Chromium's --force-device-scale-factor cannot
 *      stand in for one (run 45304028588: under it Electron listed the 1024 by
 *      768 display as 455 by 341 DIP and 683 by 512 physical, the helper read
 *      1024 by 768, the engine refused the mismatch and the previous Snap took
 *      the press).
 *   D12 MENU OUT OF THE PICTURE (plan 2.1.3-beta.17 C3):
 *      the Snap menu is never in a press's picture. Before each press the
 *      menu's box is read on the app's page, with two pictures of that box
 *      from the page itself (webContents.capturePage): the menu open, and the
 *      menu closed again. The press's picture of the box (Rectangle drawn over
 *      the box, or Whole screen cut at the box) is read pixel by pixel on the
 *      pixels where those two differ (at least MENU_PIXEL_GAP apart): the menu
 *      is seen when most of them are nearer the open one; the box shows the
 *      app when its nearer page picture is closer than half the gap between
 *      the two (each box must). The app's window is kept on top for D12's
 *      presses, as it is when its user clicks its menu. First a control, a
 *      test-only copy of the menu left on screen until the overlay is up (a
 *      menu that has not closed when the picture is taken), the page not
 *      slowed: the menu is seen in all 6 pictures (Rectangle and Whole
 *      screen, 3 runs each), so the check can fail. Then the page's CPU slowed
 *      by CDP (Emulation.setCPUThrottlingRate) about 4 and about 20 times,
 *      from just before the Rectangle click until the overlay is up: 3 runs
 *      each of Rectangle and Whole screen at each, and the menu is seen in none
 *      of the 12. The slowing is read, not assumed: the rate asked of CDP is not
 *      the slowing the page takes (run 48932433404: 9.1x when asked for 20, 89
 *      ms at rate 1 and 810 ms at 20). Each slowed part reads a fixed loop's
 *      time on the page (the median of 3, after one warm-up) at rate 1, then at
 *      a rate that starts at the target and is raised (times 1.5, up to 3
 *      times the target) until the page runs at least 0.8 of the target
 *      slower; the presses of that part run at the rate that got there, and
 *      every rate tried and factor read is in the D12 log line
 *      (helpers/cpu-slowing.ts). A part that 3 times its target cannot bring to
 *      0.8 of it fails the run, naming the part, the rates tried and the
 *      factors read. A rate that reached the target by more than 2 times it is
 *      stepped back once (divided by 1.5, and only where no rate was read from
 *      there up to it), and the lower rate is kept only if it still reaches 0.8
 *      of the target.
 *      The waits a slowed page must meet scale with the slowing that part
 *      reached: pressNew's two overlay waits (for the overlay's pages, and for
 *      each page's picture), the only fixed waits D12 runs while the page is
 *      slowed (from just before the Rectangle click to overlayUp; the rest of
 *      a press runs at rate 1), are OVERLAY_MS times the part's factor over 10,
 *      never under OVERLAY_MS and at most 6 times it. Run 48962568028
 *      (windows-2025, 08bc61b3e): the page read 4.46 and 27.02 times, the four
 *      presses before the fifth at the 20 showed their overlay in 0.69 to
 *      1.15 s, and the fifth got no overlay page within the fixed 10 s. The
 *      control and a part slowed 10 times or less keep OVERLAY_MS; no other
 *      wait is changed, and the presses still run at the rate the search
 *      reached. The D12 log line carries each part's rate, factor and wait.
 *      That wait is a bound, not the cause: in that run main's own 'overlay
 *      pages ready' took 107 to 145 ms at the 20 (the control's 100 to 124),
 *      and the test's overlay time at the 20 was about 2 times the control's
 *      (0.28 to 0.49 s), not 27 times, so the fixed 10 s left about 9 times
 *      the slowest press. So a red overlay wait, any press's, says what main
 *      did with the press (overlayWaitFailed): it looks on up to 5 s more for the
 *      overlay (less when the test has less left: redWaitLookOnMs keeps 7 s for
 *      the three reads of 2 s and a margin, none of the look when less is left),
 *      reads main's [snap] and [screenshot] lines since the press,
 *      the windows Playwright knows, every page main holds and the app page's
 *      Snap menu and button, records them under the press's label
 *      (readings.menuOverlayWaitFailure for D12, also in the D12 log line)
 *      and fails with fallback (main gave the press to the previous Snap,
 *      whose window is not an overlay page: no longer wait helps), late (the
 *      overlay was up in the look), unseen (main says its pages were ready,
 *      the test did not see them), other, or lost (no line from main at all).
 *      The two page pictures follow helpers/menu-reference.ts, after run
 *      49382108133 (windows-2025, d8695663c): x20-whole-1's two did not
 *      differ while its Snap picture showed the bar (each came from the frame
 *      before its change), and control-whole-2's open one caught Rectangle's
 *      hover fade far enough in that the control's copy read seen false. The
 *      open one is taken with the pointer moved off the menu and the menu's
 *      transitions ended, so no hover sits in it; each waits 2 animation
 *      frames scaled by the part's slowing as the overlay's waits are
 *      (referenceFrames); the open one is taken again until two in a row
 *      agree and the closed one again until it differs from the open one, at
 *      most 5 times each. A box whose open pictures never agree, or whose
 *      closed picture never differs, fails as that, ahead of the box reads,
 *      never as the menu in a Snap; each box's tries are in the D12 log line.
 *      Every box's two pictures differ on at least
 *      MENU_MIN_PIXELS pixels, or the box was not read. One test, so a red
 *      press still leaves every reading; it runs last, so a red one skips
 *      nothing.
 *      Before the fix (run 45349991502 on 60e1b1ae, one 1024x768 display at
 *      100%): the slowing read 4.4x and 25x; the control (then a copy left
 *      300 ms after the click) seen 6 of 6; the menu in 0 of 6 pictures at 4x
 *      and in 6 of 6 at 20x (3 Rectangle, 3 Whole screen), as the press asked
 *      for the capture in the same task that closed the menu. The fix
 *      (ScreenshotButton.tsx afterTwoFrames) asks only after the page has
 *      drawn the close.
 *   D13 AGENT TOOLS IN USE (2.1.3-beta.38, the Agent tools page): the
 *      stand-in tab's own credential (the tool server's URL and token in the
 *      file its --mcp-config names) calls one canvas tool, canvas_inbox; the
 *      Agent tools page then shows the Agent Canvas row with one chip, This
 *      computer (its title says 1 session; 2.1.3-beta.39 page v2 draws no
 *      number), and no chip on the Vision and the two review rows. Run last
 *      in this part, so no press before it shares the page.
 * READINGS (recorded): R1, what main has loaded once the app has started and
 *   its tab runs (before any press): the native add-ons (.node files, from
 *   main's module cache and from the list of files main's process has loaded,
 *   read from outside it since 2.1.3-beta.40: Node's report, run in main,
 *   corrupted main's heap, helpers/loaded-dlls.ts) and the files of the
 *   previous Snap's package; R2, the same after the previous Snap's presses
 *   (D7, D8). Before the cutover, with the package imported at main's start
 *   (run 45271463233 on 3e690893): R1 held 36 files of the package and one
 *   native add-on (node-pty's conpty.node); R2 held the same 36 and a second
 *   add-on, node-screenshots, which the package loads at its first capture.
 *   The basic-user capture is the job's step before this one
 *   (scripts/ci/snap-basic-user.mjs).
 *
 * TIMEOUTS, set once from the readings and never raised to answer a red run
 * (rule 27). Skeleton (run 45260050397, one 1024x768 display at 100%): launch
 * 2600 ms, tab 822 ms, the previous Snap's window 783 ms after the press,
 * cancelled in 157 ms, helper 58 ms; A1.1's head (run 45264100584): press to
 * the previous Snap's window 761 to 1050 ms, the helper in the app 66 to
 * 432 ms. Each bound is about ten times its reading. Run 45271463233: the
 * overlay on screen 218 to 378 ms after the press, Enter to the file 32 to
 * 71 ms, the file to its path typed 13 to 63 ms (OVERLAY_MS bounds each), and
 * the stand-in started on the tab's terminal 11.2 s after the tab's Snap
 * button showed, within TAB_MS: under three times that reading, not ten, and
 * not raised. That time was Windows PowerShell's cold start, reaching the tab
 * by two routes (diagnosis runs 46026344825, 46028075097 and 46040073797:
 * main's log, and times written by each Windows PowerShell itself with no
 * command). The first time Windows PowerShell 5.1 runs a cmdlet named bare,
 * it looks through every module on its module path for it, and with no
 * module analysis cache yet, as on the runner, that look took 21.6 to 27.4 s
 * in 46040073797 (the start's calls took 8.4 s on a faster runner,
 * 46026344825). The start's owner-only calls named New-Object bare, and the
 * tab's launch line named Set-Location bare. Route one, the app's: the tab,
 * started on no account, was held for the start's profile steps, which waited
 * for the owner-only check of the home kept ready for the next new account.
 * Route two, the tab's own: its Windows PowerShell began the launch line
 * about 1.1 s after it was written, and the line's Set-Location then waited
 * for that PowerShell's own look (each Windows PowerShell looks on its own:
 * one started 2 s after another ended 2.3 to 2.6 s after it). In
 * 46028075097 and 46040073797 the start's calls ran to their 30 s limit and
 * were asked again, and the stand-in never started within TAB_MS (as in run
 * 46023467484). Since then the ready home is checked after the steps when
 * they make no account (account-profiles.ts startOwnerOnlyCredentialFolders),
 * and the launch line and the owner-only script name each cmdlet with its
 * module (terminal-launch-line.ts PS_SET_LOCATION, owner-only-folders.ts),
 * which makes no look: in 46040073797 the tab's folder change took 36 to
 * 43 ms, the start's calls 2.6 s inside Windows PowerShell (3.3 s as main
 * saw them), and the stand-in started 1.7 to 3.0 s after the Snap button
 * showed, where the bare names left it unstarted after 30 s. Each app here
 * runs with a fresh, empty module analysis cache (PSModuleAnalysisCachePath,
 * coldPowerShellEnv), so every run reads that cold start, whatever an earlier
 * app on the runner left in the runner's own cache. Not raised, and not
 * answered by the fix: the first app of a job is slower than the apps after
 * it. It meets its own cold-disk start and, in most jobs, a burst of
 * disk reads by a runner process outside the app as well (provjobd.exe,
 * about one CPU and 3,000 to 13,000 read operations a second for 8 to 9 s,
 * from 2 to 6 s after the first app's launch, C: 0 to 12% idle). Under the
 * diagnosis's harder condition (thousands of generated modules as well), in
 * 46049854244 the first app's owner-only calls sat at 3 to 9% CPU for about
 * 11 s after their first cmdlet and took 13.6 s as main saw them, past the
 * 5 s the tab waits for the scripts folders, so the tab took the direct
 * claude.cmd line; its PowerShell began that line 7.4 s after it was
 * written, its folder change took 4.4 s, and the stand-in started 17.6 s
 * after the Snap button showed. Run 46046004682 (no times) did the same up
 * to the line, then showed nothing after it within TAB_MS. Without the
 * generated modules, in 46059519266, the first app's owner-only JSON step
 * took 0.6 to 0.8 s before provjobd's burst began, and its folder change
 * 2.1 s as the burst began, against 20 to 60 ms and 36 to 50 ms in the seven
 * apps after it, which all passed D1 in 2.3 to 2.9 s, with or without
 * 24,000 files written just before them. A forced disk burst and a forced
 * cache purge were separated in one job in 46092372556 (diagnosis, 16 apps,
 * alternating): a forced burst (one process at about one CPU, several
 * thousand I/O operations a second for 9 s from 2 s after the launch, mostly
 * writes, where provjobd's are reads) left D1 as it was on a warm file cache
 * (the stand-in 2.0 to 2.6 s after the Snap button, against 1.9 to 2.3 s
 * with no load), and so did the burst with two busy processes (1.7 to
 * 3.4 s); the standby file cache purged before the launch made it 2.9 to
 * 3.2 s. Both together gave the first app's outcome (the direct line, the
 * stand-in 8.2 to 8.7 s after the Snap button showed, against the first
 * app's 8.4 s), though not its timeline: the owner-only calls took 12.1 to
 * 12.4 s, about 11 s of it before Windows PowerShell ran their first line,
 * where the first app spent 4 to 5 s before it and 3.2 to 3.7 s to its first
 * cmdlet. In 46094389002 provjobd ran no burst, and the first app was as
 * slow (8.0 s), C: 0 to 4% idle through its own start; a cold cache, the
 * burst and two busy processes together gave 7.9 to 8.2 s in 3 apps. A
 * fourth, whose burst ended before its app had launched, reads as a cold
 * cache, two busy processes and a system svchost load, and took 6.4 s. The
 * slowest D1 read with the fix in and no generated modules is a first app
 * with no diag lines, the merge candidate 46094264723: the stand-in about
 * 11.8 s after the Snap button, 18 s inside TAB_MS.
 * With X1.2 in (the beta.16 aggregate, run 45304028588 on 5a2f0f41), a
 * picture's sentence follows its paste by 1.5 s and its Enter by 2.2 s, and a
 * picture pressed meanwhile waited behind the one before it: 82 to 1818 ms
 * from the file to its path. Each picture test now ends at its own Enter,
 * within OVERLAY_MS: about four and a half times that 2.2 s, not ten, and not
 * raised.
 * D1's FIRST POWERSHELL (2.1.3-beta.36, lane SNAPD1). D1 failed in 3 of 27
 * runs on image windows-2025-vs2026 20261207.335.1 (48847597876, 48849160117,
 * 48943198704): D1's 30 s wait ended before the stand-in started, the tab's
 * PowerShell showing its banner only (two runs) or its prompt at 29.2 s (one),
 * spawn to prompt 24.2 s or more where the 24 passes took a median of 1.1 s.
 * In all 3 the app's own read of the user's PowerShell profile (login-env.ts,
 * bound 10 s) ran out its bound; in none of 10 sampled passes. D1 is the
 * job's first app, and nothing before the spec runs Windows PowerShell 5.1,
 * so the app's own PowerShells (the scripts folders' check, the profile read
 * and the tab's shell) were the first on a fresh VM, started together, on the
 * empty module analysis cache coldPowerShellEnv gives them (the runner image
 * warms that cache for its own account only). The launch is late, not lost:
 * the app types the line once, 300 ms after the spawn, and PowerShell runs it
 * when its prompt arrives (the unit test pty-powershell-late-prompt.test.ts
 * pins one write, no retry, no kill). So the first beforeAll of part one runs
 * Windows PowerShell 5.1 twice before the app starts, in the runner's own
 * environment (no coldPowerShellEnv): `exit 0` with no profile, then
 * `exit 0` with the profile loaded. Each run's time, exit status and signal,
 * and the error code of a run that timed out (ETIMEDOUT) or could not be
 * started (ENOENT, say), are kept in readings.psWarmMs and said in the log, so
 * a warm-up that failed is not read as a slow or a fast one. The app still
 * starts on its empty module analysis cache, so the bare-cmdlet guard above
 * is still tested; what the warm-up takes out is the first PowerShell of a
 * fresh VM, which a user's computer has long passed. No timeout is raised:
 * LAUNCH_MS and TAB_MS are as they were, and the warm-up has a bound of its
 * own (two runs, each at powershell()'s bound), in its own hook. Since lane
 * SNAPD1 the app also skips the profile read at start where no start would
 * use it, as for the npm claude.cmd stand-in here (profile-read-at-start.ts):
 * D1's first app starts the scripts folders' check and the tab's shell only,
 * not the profile read, and its '[login-env]' evidence line is expected to
 * read "the PowerShell profile is not read at start", not a timeout. The
 * launch evidence keeps the profile read's '[login-env]' lines
 * (helpers/launch-evidence.ts), so a red D1 shows what that read did.
 * The readings go to the log and to $SNAP_E2E_OUT/readings.json. Whatever D1
 * answers, part one also keeps main's lines about the first tab's start:
 * $SNAP_E2E_OUT/part1-main-lines.json, its console lines
 * at the test's Date.now() (the clock of readings.submitAt, readings.snapButtonAt
 * and the stand-in's `at`), and part1-app.log, the app's log at main's own
 * times; the launch path's lines only, scrubbed (helpers/launch-evidence.ts).
 * A hold under a second that answered writes no line, so these give the way
 * to the spawn (the renderer's request, then the holds) and the tab's own
 * PowerShell, and name a hold when it took a second or more or ended still
 * pending (the header of that file). readings.promptSeenAt is when D1 first
 * saw that PowerShell's prompt. The stand-in's records are in readings.json
 * twice: readings.launches (D1, once the Snap button shows) and
 * readings.launchesAtClose (afterAll, whatever D1 did).
 *
 * PART TWO, A CODEX TAB WHILE CODEX SHOWS ITS WARNING COUNT (plan
 * 2.1.3-beta.18, section 7.5). An app of its own, in a
 * serial group of its own, so a red test in part one skips nothing here.
 * Codex 0.157.1, the version the test machine's readings used (probe P19,
 * beta.17 C9), from npm (the job's install, SNAP_E2E_CODEX), first on the
 * app's PATH; one managed Codex account, signed in with a made-up key; its
 * config points Codex at probe P11's model stand-in on a loopback port (the
 * stand-in names every picture a request carries by its SHA-256) and names
 * one tool server that cannot start (probe P19's warning launch), so Codex
 * shows its warning count on the hint row. Everything else Codex might reach
 * goes to a dead proxy.
 *   C1 START: the app finds that Codex (found, 0.157.1); a Codex tab opens on
 *      the account, its first screens answered by the 9.2 rules
 *      (helpers/codex-first-screens.ts); within CODEX_START_MS the tab shows
 *      Codex's composer, its footer and, under it, "1 warning" after the
 *      warning sign, on two reads 300 ms apart; the Snap button shows.
 *   C2 RECTANGLE, 3 runs, and C3 WHOLE SCREEN, 3 runs, each pressed while
 *      Codex is at rest with "1 warning" (two reads 300 ms apart): one new
 *      JPEG at D2's or D3's size, not all black; one new-engine line; since
 *      2.1.3-beta.21 (ADR-032) one line from main saying Codex's clipboard
 *      paste pasted and sent it, and none of its path rule; the picture the
 *      app left on the clipboard at that size, its decoded pixels none of an
 *      earlier press's (kept beside the JPEG as <name>.clipboard.png);
 *      exactly one new request from Codex to the stand-in (the turn), whose
 *      pictures are every picture pressed so far, in order, each once by its
 *      decoded pixels (helper/probes/png-rgba.cjs: Codex re-encodes what it
 *      reads from the clipboard), the newest this press's (Codex sends the
 *      whole conversation with each turn); then
 *      Codex at rest with its count again, and still that one request. Each
 *      run's picture is made to differ from the one before it (PICTURE_STEP:
 *      C2's drag starts 16 DIP further right a run, C3 moves the app's window
 *      16 DIP right a run and back after), so a turn that sent an earlier
 *      press's picture again fails. Without it, run 45582381926 on d886147e
 *      pictured the same screen twice: C2 run 3's picture was C2 run 2's, and
 *      C3 run 2's was C3 run 1's, byte for byte (Codex numbers each message's
 *      image [Image #1], so its screen after each turn is the same).
 * The reading before C2 and C3 were added (rule 34; run 45578961836, Codex
 * 0.157.1, one 1024x768 display at 100%): the tab opened, Codex asked only
 * its hooks review (the project's trust is seeded, and no sandbox menu
 * showed), and its hint row read "1 warning . f2 to view"; the stand-in saw
 * no request before a turn.
 * CODEX_START_MS and CODEX_TURN_MS were set before any reading on the runner
 * (P19's own bound for Codex's ready composer is 60 s, the real-launch
 * spec's 150 s; C6's image rule waits up to 5 s for a ready composer and
 * Codex's placeholder showed within 314 ms), and are not raised. Read since
 * (run 45581252484 on de5d6c9c, all 7 green): Codex at rest with its count
 * 5.4 s after the tab was asked for (5.8 s in run 45580311269), Enter to the
 * file 32 to 94 ms, the file to Codex's turn at the stand-in 1.1 to 1.2 s,
 * the turn to Codex at rest again 0.3 s; the app launches Codex with
 * `-m gpt-6-astra`, and each press made one request, with no tools. The
 * part's readings go to $SNAP_E2E_OUT/codex-readings.json.
 * THE FIRST TURN (2.1.3-beta.34). Run 48623025819 (75b8be2ee, which over the
 * green run 48615447841 changed only sidebar and session-input tests, the
 * changelog and a fragment) went red at C2 run 1, the conversation's first
 * turn: no request reached the stand-in in CODEX_TURN_MS. The app did its
 * part on time: Enter to the file 90 ms, then main's lines "pasted and sent"
 * and "Snap: sent". Codex took the press: at the failure its screen showed
 * the prompt ("[Image #1]" and the sentence) as a row of its history, its
 * composer empty, no status row, its count still 1. Codex 0.157.1's TUI
 * draws a prompt in its history only after any preparation of its pictures
 * and once its session is set up (a prompt held for either waits in its
 * pending preview), right before it asks its app server to start the turn,
 * which "can wait on remote work" (codex-rs/tui/src/chatwidget/
 * input_submission.rs at rust-v0.157.1); a turn runs once Codex shows "esc
 * to interrupt". What that start waited on is not known. Ruled out: the app
 * (above); the app's hooks, which Codex runs with async = true and does not
 * wait for (src/main/providers/codex/hooks.ts); a tool server of the app's
 * that failed to start, which would have made the count 2. That runner was
 * slow: the part's launch 7458 ms and Codex's start (C1) 19941 ms, where 15
 * green runs of 2026-12-09 and 10 read 2100 to 4303 ms and 5043 to 6617 ms,
 * and main logged a 513 ms file write and a 1203 ms stall of its loop at
 * Codex's launch. In those 15 runs a first turn is no slower than a later
 * one: the file to the turn read 1031 to 1278 ms for the 15 first turns and
 * 1032 to 1277 ms for the 75 later ones. So the wait in expectCodexTurn is a
 * bound on that one failure, not a finding that first turns are slow: a
 * conversation's first turn (no turn at the stand-in yet: C2 run 1, the
 * gate's press 1, or whichever press runs first) must show its turn running
 * within CODEX_START_MS and then reach the stand-in within CODEX_TURN_MS of
 * that; every later turn keeps CODEX_TURN_MS, not raised, though whether a
 * later turn can stall the same way is not known (that run skipped its later
 * presses). A miss names the stage it failed at, and Codex's own logs are
 * copied beside the readings: codex-logs-at-failure-<n>/ at a failure, and
 * codex-logs-<group>/ once a group, to compare with. 0.157.1 writes them to
 * its log database (logs_2.sqlite and its -wal; no codex-tui.log, and its
 * log/ folder holds only the sign-in log): its TUI's and its app server's
 * lines down to TRACE, each timed, which in run 48649295652 placed each
 * turn's clipboard read, the TUI's request to start the turn, the
 * submission, turn/started and the model request (the first turn's request
 * to turn/started 101 ms, the second's 9 ms). Readings
 * codexWaitToRunningMs and codexWaitToTurnMs are timed from when the test
 * begins to wait for the turn, once main has logged the paste sent.
 */
import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFile, spawn, spawnSync, type SpawnSyncReturns } from 'child_process'
import fs from 'fs'
import { createRequire } from 'module'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import { appExit, appExitWithin, EXIT_SEEN_MS, exitWords, setBackWhileRunning, withAppExit } from './helpers/app-exit'
import { loadedDlls } from './helpers/loaded-dlls'
import { seedCodexAccount, realmDirOf, createCodexConfig, openSession, activeSessionId, terminalRows, answerFirstScreen, ptyWrite } from './helpers/codex-mode'
import { nextFirstScreen, FOOTER, type FirstScreenAnswer } from './helpers/codex-first-screens'
import { pathWithoutCodex } from './helpers/fake-codex'
import { isolatedHomeDir } from './helpers/isolated-env'
import { createLocalClaudeConfig, editorOf, editorSave, fillEditorFolder, fillEditorName, openNewConfigEditor, pickEditorHarness } from './helpers/config-editor'
import { launchPathAppLog, launchPathMainLines, localEvidenceScrub, scrubEvidence, showsPowerShellPrompt, type EvidenceScrub } from './helpers/launch-evidence'
import { claudePromptBox, claudeScreenAtRest } from './helpers/claude-ready'
import { RED_WAIT_READ_MS, medianMs, nextSlowing, overlayWaitLine, overlayWaitOutcome, redWaitLookOnMs, scaledWaitMs, slowingFactor, unreachedLine, type SlowingReading, type SlowingTry } from './helpers/cpu-slowing'
import { REFERENCE_FRAMES, REFERENCE_TRIES, pictureUntil, referenceFrames } from './helpers/menu-reference'
import { withoutFields } from './helpers/log-line'

/** A Claude Code the app supports (CLAUDE_MIN_MANAGED_CLI_VERSION, as
 *  onboarding-provider-select.spec.ts's stand-in answers). */
const CLAUDE_MIN_MANAGED_CLI_VERSION = '2.1.278'
const OUT = process.env.SNAP_E2E_OUT ?? path.resolve(__dirname, '../../test-results/snap-e2e')
const HELPER = process.env.SNAP_E2E_HELPER ?? ''
const CLI_NAMES = ['claude', 'claude.exe', 'claude.cmd', 'claude.bat', 'claude.ps1']
const LABEL = 'Snap E2E'
const RUNS = 3
/** The drag, in DIP (plan A1: a 200 by 120 DIP drag). */
const DRAG = { width: 200, height: 120 }
/** Today's cap on a Snap picture's longer side (screenshot-capture.ts SCREENSHOT_MAX_DIM). */
const MAX_DIM = 1920

// Bounds (see TIMEOUTS above).
const LAUNCH_MS = 30_000
const TAB_MS = 30_000
const OVERLAY_MS = 10_000
const CANCEL_MS = 5_000
const PRESS_TEST_MS = 30_000
/** The engine's own bound on the helper (helper-capture.ts HELPER_CAPTURE_BOUND_MS). */
const HELPER_BOUND_MS = 2_000
/** One run of powershell() below at the most, and the warm-up's two runs of it (the hook bounds itself at twice this, and a little over). */
const POWERSHELL_RUN_BOUND_MS = 60_000

const readings: Record<string, unknown> = {
  pressMs: [] as number[], helperMs: [] as number[], overlayMs: [] as number[], overlayReadyMs: [] as number[],
  enterToFileMs: [] as number[], fileToTypedMs: [] as number[],
}
const push = (key: string, v: number) => { ((readings[key] ??= []) as number[]).push(v) }
/** A reading's name under a prefix (D12's: menuOverlayMs), or the name itself. */
const named = (prefix: string | undefined, key: string) => prefix ? `${prefix}${key[0].toUpperCase()}${key.slice(1)}` : key
let ctx: IsolatedApp | undefined
/** Every line main writes to its console (logInfo writes there too). */
const mainLines: string[] = []

/** A stand-in `claude`: every start is recorded in launches.jsonl beside it
 *  (its arguments, whether its input and output are a terminal, its pid);
 *  `--version` answers the app's floor; on a terminal it says it is ready,
 *  keeps what it is typed in typed.txt beside itself, until its input ends;
 *  any other call ends at once. Since 2.1.3-beta.21 (ADR-032, plan phase 2)
 *  it draws a prompt shaped as Claude Code's (two rules of U+2500 around the
 *  pointer row, a footer two columns in: what src/shared/claude-screen.ts
 *  reads), with what it is typed on the pointer row, and Claude Code's own
 *  paste key (ESC v, or Ctrl+V) adds an "[Image #N]" placeholder there as
 *  Claude Code's does; Enter clears the row. So main's placeholder read sees
 *  the key arrive, then types the sentence and Enter. It reads no clipboard:
 *  a real Claude Code reading the picture is C4's (part three). */
function installStandInClaude(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in-claude.js'), [
    "const fs = require('fs'), path = require('path')",
    "const record = (o) => fs.appendFileSync(path.join(__dirname, 'launches.jsonl'), JSON.stringify(o) + String.fromCharCode(10))",
    'record({ argv: process.argv.slice(2), stdinTty: !!process.stdin.isTTY, stdoutTty: !!process.stdout.isTTY, pid: process.pid, at: Date.now() })',
    `if (process.argv[2] === '--version') { process.stdout.write('${CLAUDE_MIN_MANAGED_CLI_VERSION} (Claude Code)' + String.fromCharCode(10)); process.exit(0) }`,
    'if (!process.stdin.isTTY) process.exit(0)',
    "const typed = path.join(__dirname, 'typed.txt')",
    "try { process.stdin.setRawMode(true) } catch (e) { record({ rawMode: String(e && e.message) }) }",
    "const C = String.fromCharCode, NL = C(13, 10), RULE = C(0x2500).repeat(40), ESC = C(27)",
    "let prompt = '', images = 0, esc = false",
    "const draw = () => process.stdout.write(ESC + '[2J' + ESC + '[H' + 'stand-in Claude Code ready' + NL + NL + RULE + NL + C(0x276f) + ' ' + prompt + NL + RULE + NL + '  ? for shortcuts' + NL)",
    "const image = () => { images++; prompt += '[Image #' + images + '] ' }",
    "draw()",
    "process.stdin.on('data', (d) => { fs.appendFileSync(typed, d); for (const ch of d.toString('latin1')) { if (esc) { esc = false; if (ch === 'v') image(); else if (ch >= ' ') prompt += ch; continue } if (ch === ESC) { esc = true; continue } if (ch === C(22)) { image(); continue } if (ch === C(13)) { prompt = ''; images = 0; continue } if (ch >= ' ') prompt += ch } draw() })",
    "process.stdin.on('end', () => { record({ end: process.pid, at: Date.now() }); process.exit(0) })",
    '',
  ].join('\n'))
  fs.writeFileSync(path.join(dir, 'claude.cmd'), ['@ECHO off', `"${process.execPath}" "%~dp0stand-in-claude.js" %*`, ''].join('\r\n'))
  return dir
}
const standInDir = (dataDir: string) => path.join(dataDir, 'stand-in-claude')
/** A fresh, empty module analysis cache for one app and every Windows
 *  PowerShell it starts (Windows PowerShell 5.1 reads and writes the file
 *  PSModuleAnalysisCachePath names): each app meets Windows PowerShell's cold
 *  start, as on a new user profile, whatever an earlier app on the runner
 *  left in the runner's own cache (see TIMEOUTS above). */
function coldPowerShellEnv(dataDir: string): Record<string, string> {
  const dir = path.join(dataDir, 'ps-module-analysis-cache')
  fs.mkdirSync(dir, { recursive: true })
  return { PSModuleAnalysisCachePath: path.join(dir, 'ModuleAnalysisCache') }
}
const typedText = (): string => {
  try { return fs.readFileSync(path.join(standInDir(ctx!.dataDir), 'typed.txt'), 'utf8') } catch { return '' }
}
const launches = (): Array<Record<string, unknown>> => {
  try {
    return fs.readFileSync(path.join(standInDir(ctx!.dataDir), 'launches.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
  } catch { return [] }
}

/** Terminals drawn by xterm's DOM renderer (GPU rendering off, the same two
 *  settings the other e2e helpers seed for a readable terminal), so the tab's
 *  text can be read; gpuDefaultOnMigrated keeps the saved false
 *  (settingsStore.ts). */
function seedDomTerminal(dataDir: string): void {
  const file = path.join(dataDir, 'resources', 'CONFIG', 'settings.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...settings, terminal: { ...(settings.terminal ?? {}), gpuRendering: false }, gpuDefaultOnMigrated: true }, null, 2))
}
/** What the terminal on screen shows (the DOM renderer's rows). */
const terminalText = (page: Page): Promise<string> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-terminal-active] .xterm-rows > div'))
    .map((row) => (row.textContent ?? '').replace(new RegExp(String.fromCharCode(0xa0), 'g'), ' ').trimEnd()).join('\n'))

/** PATH without any folder holding a Claude, the given folder first. */
function pathWith(first: string): string {
  const rest = (process.env.PATH ?? '').split(path.delimiter).filter((d) => d && !CLI_NAMES.some((n) => {
    try { return fs.existsSync(path.join(d, n)) } catch { return false }
  }))
  return [first, ...rest].join(path.delimiter)
}

function runHelper(args: string[]): Promise<{ code: number; stdout: string; stderr: string; ms: number }> {
  const started = performance.now()
  return new Promise((resolve) => {
    execFile(HELPER, args, { windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      const code = err ? Number((err as { code?: unknown }).code ?? 1) : 0
      resolve({ code, stdout: String(stdout), stderr: String(stderr), ms: Math.round(performance.now() - started) })
    })
  })
}

const magicButtons = (dataDir: string) => path.join(dataDir, 'resources', 'CONFIG', 'magic-buttons.json')
const chooseSnap = (dataDir: string, engine: 'new' | 'previous') =>
  fs.writeFileSync(magicButtons(dataDir), JSON.stringify({ snapEngineWindows: engine }, null, 2))

/** The screenshots folder (getResourcesDirectory()/screenshots) and its JPEGs. */
const shotsDir = () => path.join(ctx!.dataDir, 'resources', 'screenshots')
const jpegs = (): string[] => {
  try { return fs.readdirSync(shotsDir()).filter((f) => f.toLowerCase().endsWith('.jpg')).sort() } catch { return [] }
}

type Disp = { id: number; bounds: { x: number; y: number; width: number; height: number }; scaleFactor: number; physical: { x: number; y: number; width: number; height: number } }
/** Electron's displays, with their physical bounds. */
const electronDisplays = (app: ElectronApplication): Promise<Disp[]> => app.evaluate(({ screen }) => screen.getAllDisplays().map((d) => ({
  id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor, physical: screen.dipToScreenRect(null, d.bounds),
})))

/** What main has loaded (R1, R2, D6, D9): the .node files in its module
 *  cache, the files the process has loaded (every DLL, however it was loaded),
 *  and the previous Snap's package files in its module cache. Main is asked only
 *  for its pid and its cache; its DLLs are listed from OUTSIDE it
 *  (helpers/loaded-dlls.ts): Node's own report, run in main, corrupted main's
 *  heap on Windows (inside the report in R1 and D6, 0xC0000409 or 0xC0000374,
 *  and 0xC0000374 at D7 run 1, the test right after it; the numbers are in
 *  CONTEXT.d/2026-12-18-b40-snap-previous-crash.md). A source not read reads
 *  as not read. */
const loadedModules = async (app: ElectronApplication) => {
  const inMain = await app.evaluate(() => {
    const cache = (process as unknown as { mainModule?: { constructor?: { _cache?: Record<string, unknown> } } }).mainModule?.constructor?._cache
    const keys = cache ? Object.keys(cache) : null
    const pkg = /[\\/]node_modules[\\/]electron-screenshots[\\/]/i
    return {
      pid: process.pid,
      cacheRead: keys !== null,
      nativeInCache: keys ? keys.filter((k) => k.toLowerCase().endsWith('.node')) : [],
      packageFilesInCache: keys ? keys.filter((k) => pkg.test(k)) : [],
    }
  })
  const dlls = loadedDlls(inMain.pid)
  return {
    cacheRead: inMain.cacheRead,
    nativeInCache: inMain.nativeInCache,
    packageFilesInCache: inMain.packageFilesInCache,
    dllsRead: dlls !== null,
    nativeInDlls: dlls ? dlls.filter((f) => f.toLowerCase().endsWith('.node')) : [],
  }
}

/** A saved JPEG as main reads it: its size, and how many pixels are not near black. */
const jpegInfo = (app: ElectronApplication, file: string) => app.evaluate(({ nativeImage }, f) => {
  const img = nativeImage.createFromPath(f)
  const { width, height } = img.getSize()
  const bmp = img.toBitmap()
  let lit = 0
  for (let i = 0; i + 3 < bmp.length; i += 4) if (Math.max(bmp[i], bmp[i + 1], bmp[i + 2]) >= 16) lit++
  return { width, height, empty: img.isEmpty(), lit, pixels: Math.floor(bmp.length / 4) }
}, file)

/** Where we are in each source of main's lines: its console, and its log file
 *  (<data dir>/debug/app.log, debug-logger.ts), in case the console does not
 *  reach the test. */
type Mark = { console: number; fileLines: number }
const appLogLines = (): string[] => {
  try { return fs.readFileSync(path.join(ctx!.dataDir, 'debug', 'app.log'), 'utf8').split(/\r?\n/).map(withoutFields) } catch { return [] }
}
const mark = (): Mark => ({ console: mainLines.length, fileLines: appLogLines().length })

/** Part one's console lines, each at the time the test saw it (Date.now():
 *  the clock of readings.submitAt, readings.snapButtonAt and the stand-in's
 *  `at`). */
const part1Main: Array<{ at: number; text: string }> = []

/** main's lines about the first tab's start, kept
 *  whatever D1 answers. Written in part one's afterAll, before
 *  closeIsolatedApp deletes the data dir and debug/app.log with it: a red D1
 *  restarts the worker, so nothing after part one could write them. The
 *  launch path's lines only (launch-evidence.ts LAUNCH_PATH_PREFIXES),
 *  scrubbed of folders, the account name and anything token-shaped, as the
 *  artifact is public. part1-main-lines.json: main's console lines from the
 *  window's start on, each at the test's time. part1-app.log: the app's log
 *  (the file appLogLines reads) from main's own start, each at main's time.
 *  What they can tell: each hold on the way to the spawn writes a '[spawn]
 *  Session <id>: held ...' line when it took a second or more, or ended with
 *  what it waited for still pending (pty-handlers.ts heldFor), and none
 *  otherwise; hardenSpawnFoldersAhead's own '[spawn] ...' and the start
 *  lookup's '[start] ...' are written only when they ran out their bound or
 *  failed. So they give the way to the spawn (readings.submitAt to '[pty]
 *  Spawning PTY for session': the renderer's request, then main's work before
 *  the spawn and the holds) and the tab's own PowerShell ('[pty-manager]
 *  Launching Claude via shell', the launch line typed 300 ms after it, to
 *  readings.promptSeenAt, then to launches[].at).
 *  The end anchor, 'the tab's own PowerShell', is read two ways. D1's
 *  readings.launches is set only once the Snap button has shown, and D1's
 *  budget can run out before that. So afterAll also sets
 *  readings.launchesAtClose (the stand-in's records as the app closes) and
 *  readings.terminalAtClose (the tab's text then): the anchor that survives
 *  every way D1 can end, a stand-in that starts after D1 stopped polling
 *  included.
 *  Never throws: a file not written is said in the job's log; when the scrub
 *  itself cannot be made nothing is written (never a line unscrubbed), and
 *  that is said too; the caller closes the app all the same (the hook's
 *  finally). */
function writePart1LaunchEvidence(): void {
  let scrub: EvidenceScrub
  try {
    scrub = localEvidenceScrub(ctx?.dataDir, path.resolve(__dirname, '../..'))
  } catch {
    // Nothing of the error: its message may name a folder.
    console.warn('[snap-e2e] part-one launch evidence not written: the scrub could not be made')
    return
  }
  const write = (name: string, body: () => string): void => {
    try {
      fs.writeFileSync(path.join(OUT, name), body())
    } catch (err) {
      console.warn(`[snap-e2e] ${name} not written: ${scrubEvidence(err instanceof Error ? err.message : String(err), scrub)}`)
    }
  }
  write('part1-main-lines.json', () => JSON.stringify({
    clock: 'Date.now() on the runner: the clock of readings.submitAt, readings.snapButtonAt, and the at of readings.launches and readings.launchesAtClose',
    lines: launchPathMainLines(part1Main, scrub),
  }, null, 2))
  write('part1-app.log', () => {
    if (!ctx) return 'no app: part one launched none\n'
    const lines = launchPathAppLog(appLogLines().join('\n'), scrub)
    return lines.length > 0 ? `${lines.join('\n')}\n` : 'no launch-path line in the app log\n'
  })
}

/** Main's lines that start with `prefix` since `from`: from its console when it
 *  has any, else from the log file (the file's lines carry a time and a level first). */
function linesSince(from: Mark, prefix: string): string[] {
  const fromConsole = mainLines.slice(from.console).filter((l) => l.startsWith(prefix))
  if (fromConsole.length > 0) return fromConsole
  return appLogLines().slice(Math.max(0, from.fileLines - 1)).map((l) => l.slice(Math.max(0, l.indexOf(prefix)))).filter((l) => l.startsWith(prefix))
}
const snapLines = (from: Mark) => linesSince(from, '[snap] new engine:')

/** A line's display list ("display 1 1024x768 at 100% (primary), ...") is one
 *  entry per Electron display, each at that display's physical size and scale. */
async function expectDisplayList(list: string): Promise<void> {
  const logged = list.split(', ').map((s) => /^display (\d+) (\d+)x(\d+) at (\d+)%( \(primary\))?$/.exec(s))
  expect(logged.every(Boolean), list).toBe(true)
  const displays = await electronDisplays(ctx!.app)
  readings.electronDisplays = displays
  expect(logged.length).toBe(displays.length)
  const want = displays.map((d) => `${d.physical.width}x${d.physical.height}@${Math.round(d.scaleFactor * 100)}`).sort()
  expect(logged.map((l) => `${l![2]}x${l![3]}@${l![4]}`).sort()).toEqual(want)
}

/** The overlay's pages now open (src/renderer/snap-overlay.html). */
const overlayPages = (app: ElectronApplication): Page[] => app.windows().filter((p) => {
  try { return !p.isClosed() && p.url().endsWith('/snap-overlay.html') } catch { return false }
})

const snapButton = () => ctx!.page.locator('[data-testid="snap-button"]').first()

/** When the running test began (its beforeEach hook runs first in its time),
 *  for the time it has left: redWaitLookOnMs (lane SNAPD12C). */
let testStartMs = Date.now()
test.beforeEach(() => { testStartMs = Date.now() })

/** What `read` answers within `ms`, or what stopped it ('unread: ...'): a red
 *  wait's evidence must not hang on a page, or a main, that does not answer. */
async function within<T>(read: Promise<T>, ms: number): Promise<T | string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      read.catch((e: unknown) => `unread: ${e instanceof Error ? e.message : String(e)}`),
      new Promise<string>((resolve) => { timer = setTimeout(() => resolve(`unread: no answer in ${ms} ms`), ms) }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** One overlay page per display, each with its picture: what pressNew's two waits wait for. */
async function overlayIsUp(app: ElectronApplication, displays: number): Promise<boolean> {
  const pages = overlayPages(app)
  if (pages.length !== displays) return false
  for (const p of pages) if ((await p.locator('body.pictured').count()) === 0) return false
  return true
}

/** A red overlay wait in pressNew (lane SNAPD12B, review round: run
 *  48962568028's red said only "Expected 1, Received 0"). Looks on for the
 *  overlay (up to RED_WAIT_LOOK_ON_MS more, cut to the time the test has left,
 *  redWaitLookOnMs: lane SNAPD12C), then reads main's '[snap]' and
 *  '[screenshot]' lines since the press, the windows Playwright knows (a
 *  previous Snap's window would show there), every page main holds (a
 *  BrowserView's too), and the app page's Snap menu and button; records them
 *  in the readings under the press's label (readings.<prefix>OverlayWaitFailure)
 *  and answers the error to throw: overlayWaitLine (fallback, late, unseen,
 *  other or lost), the record, then the wait's own error. The look and each
 *  read have their own bound (the three reads RED_WAIT_READ_MS each, which
 *  redWaitLookOnMs keeps time for); a look that fails still answers the wait's
 *  own error. */
async function overlayWaitFailed(err: unknown, a: { label: string; prefix?: string; stage: 'pages' | 'pictures'; waitMs: number; started: number; from: Mark; displays: number }): Promise<Error> {
  const own = err instanceof Error ? err.message : String(err)
  try {
    const { app, page } = ctx!
    const ended = performance.now()
    const waitedMs = Math.round(ended - a.started)
    // What the test has left decides the look: a red in the pictures stage of a 30 s press test has used 20 s, and the
    // look, the read of a check still running and the two reads below would pass the test's own timeout (SNAPD12C).
    const lookOnMs = redWaitLookOnMs(test.info().timeout, Date.now() - testStartMs)
    let seenAfterMs: number | null = null
    while (performance.now() - ended < lookOnMs) {
      if ((await within(overlayIsUp(app, a.displays), RED_WAIT_READ_MS)) === true) {
        seenAfterMs = Math.round(performance.now() - ended)
        break
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    const lines = [...linesSince(a.from, '[snap]'), ...linesSince(a.from, '[screenshot]')]
    const windows = app.windows().map((p) => {
      try { return { url: p.url().slice(-200), closed: p.isClosed() } } catch { return { url: 'unread', closed: true } }
    })
    const inMain = await within(app.evaluate(({ webContents, BrowserWindow }) => webContents.getAllWebContents().map((c) => {
      const w = BrowserWindow.fromWebContents(c)
      return { id: c.id, type: c.getType(), url: c.getURL().slice(-200), visible: w && !w.isDestroyed() ? w.isVisible() : null }
    })), RED_WAIT_READ_MS)
    const onPage = await within(page.evaluate(() => ({
      menuOpen: Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Rectangle'),
      snapButtonDisabled: (document.querySelector('[data-testid="snap-button"]') as HTMLButtonElement | null)?.disabled ?? null,
      visibility: document.visibilityState,
      focused: document.hasFocus(),
    })), RED_WAIT_READ_MS)
    const record = {
      stage: a.stage, waitMs: a.waitMs, waitedMs, lookOnMs, seenAfterMs, outcome: overlayWaitOutcome(lines, seenAfterMs),
      lines, windows, inMain, onPage,
    }
    ;((readings[named(a.prefix, 'overlayWaitFailure')] ??= {}) as Record<string, unknown>)[a.label] = record
    return new Error(`${overlayWaitLine({ label: a.label, stage: a.stage, waitMs: a.waitMs, waitedMs, lookOnMs, seenAfterMs, lines })}\n${JSON.stringify(record)}\n\n${own}`)
  } catch (look) {
    return new Error(`${a.label}: the overlay wait ran out, and what main did could not be read (${look instanceof Error ? look.message : String(look)})\n\n${own}`)
  }
}

/** Press Snap, Rectangle with the new Snap: wait for one overlay page per
 *  display, each with its picture; answer which page is the display holding
 *  the app's window, and where the drag starts there (over the app's window,
 *  below the overlay's bar). D12 passes `menuOpen` (run with the menu open,
 *  just before the Rectangle click), `overlayUp` (run once every overlay page
 *  has its picture), `prefix` (its readings' names), `waitMs` (its two
 *  overlay waits while the page is slowed; OVERLAY_MS when it passes none)
 *  and `label` (the press's name). A red overlay wait fails with what main
 *  did with the press (overlayWaitFailed), its bound unchanged. */
async function pressNew(opts: { menuOpen?: () => Promise<void>; overlayUp?: () => Promise<void>; prefix?: string; waitMs?: number; label?: string } = {}): Promise<{ overlay: Page; display: Disp; start: { x: number; y: number }; from: Mark }> {
  const { app, page } = ctx!
  const waitMs = opts.waitMs ?? OVERLAY_MS
  const label = opts.label ?? named(opts.prefix, 'press')
  const displays = await electronDisplays(app)
  await expect(snapButton()).toBeEnabled({ timeout: CANCEL_MS })
  const from = mark()
  typedAtPress = typedText().length
  await snapButton().click()
  if (opts.menuOpen) await opts.menuOpen()
  const started = performance.now()
  await page.getByRole('menuitem', { name: 'Rectangle' }).click()
  let stage: 'pages' | 'pictures' = 'pages'
  let pages: Page[] = []
  try {
    await expect.poll(() => overlayPages(app).length, { timeout: waitMs, intervals: [50] }).toBe(displays.length)
    stage = 'pictures'
    pages = overlayPages(app)
    for (const p of pages) await expect(p.locator('body.pictured')).toBeAttached({ timeout: waitMs })
  } catch (err) {
    throw await overlayWaitFailed(err, { label, prefix: opts.prefix, stage, waitMs, started, from, displays: displays.length })
  }
  if (opts.overlayUp) await opts.overlayUp()
  push(named(opts.prefix, 'overlayMs'), Math.round(performance.now() - started))
  const ready = linesSince(from, '[snap] overlay pages ready').map((l) => /in (\d+) ms/.exec(l)?.[1]).filter(Boolean)
  if (ready.length) push(named(opts.prefix, 'overlayReadyMs'), Number(ready[0]))

  const main = await (await app.browserWindow(page)).evaluate((w) => w.getBounds())
  const centre = { x: main.x + main.width / 2, y: main.y + main.height / 2 }
  const display = displays.find((d) => centre.x >= d.bounds.x && centre.x < d.bounds.x + d.bounds.width && centre.y >= d.bounds.y && centre.y < d.bounds.y + d.bounds.height) ?? displays[0]
  let overlay: Page | undefined
  for (const p of pages) {
    const b = await (await app.browserWindow(p)).evaluate((w) => w.getBounds())
    if (b.x === display.bounds.x && b.y === display.bounds.y && b.width === display.bounds.width && b.height === display.bounds.height) overlay = p
  }
  expect(overlay, `an overlay page at the bounds of display ${display.id}`).toBeDefined()
  // The app's window on that display, in the display's own DIP.
  const left = Math.max(main.x, display.bounds.x) - display.bounds.x
  const top = Math.max(main.y, display.bounds.y) - display.bounds.y
  const right = Math.min(main.x + main.width, display.bounds.x + display.bounds.width) - display.bounds.x
  const bottom = Math.min(main.y + main.height, display.bounds.y + display.bounds.height) - display.bounds.y
  // Below the bar (16 DIP from the top, about 40 tall) and inside the app's window.
  const start = { x: left + 40, y: Math.max(top + 40, 100) }
  expect(start.x + DRAG.width <= right && start.y + DRAG.height <= bottom, `the drag fits the app's window on the display: ${JSON.stringify({ left, top, right, bottom })}`).toBe(true)
  return { overlay: overlay!, display, start, from }
}

/** An action that answers the overlay. Main closes every overlay page at the
 *  answer, so the action's own end (a key's release, a click's last step) can
 *  find its page gone: an error counts only if the page is still open after. */
async function answer(overlay: Page, action: () => Promise<unknown>): Promise<void> {
  try {
    await action()
  } catch (err) {
    const until = Date.now() + CANCEL_MS
    while (!overlay.isClosed() && Date.now() < until) await new Promise((r) => setTimeout(r, 50))
    if (!overlay.isClosed()) throw err
  }
}

/** After an answer: no overlay page left, the button usable again. */
async function expectOverlayGone(): Promise<void> {
  await expect.poll(() => overlayPages(ctx!.app).length, { timeout: CANCEL_MS, intervals: [50] }).toBe(0)
  await expect(snapButton()).toBeEnabled({ timeout: CANCEL_MS })
}

/** What the tab was typed before the last press (pressNew), for that
 *  press's own keys (ADR-032). */
let typedAtPress = 0
/** Claude Code's paste key on Windows, as the app types it (ADR-032). */
const ESC_V = '\u001bv'

/** The one JPEG a press saved, checked at its size and not all black; since
 *  2.1.3-beta.21 (ADR-032, plan phase 2, 2.1.5) the picture on the clipboard
 *  at that size, and no path typed into the tab: the CLI's own paste key
 *  (ESC v) as one write, then, once the stand-in shows its placeholder, the
 *  sentence and Enter. Answers its name. D12 passes `lit: false` (a box of
 *  the dark menu or of the terminal behind it can be mostly near black) and
 *  `prefix` (its readings' names). */
async function expectSaved(before: string[], answeredAt: number, width: number, height: number, opts: { lit?: boolean; prefix?: string } = {}): Promise<string> {
  await expect.poll(() => jpegs().filter((f) => !before.includes(f)).length, { timeout: OVERLAY_MS, intervals: [50] }).toBe(1)
  push(named(opts.prefix, 'enterToFileMs'), Math.round(performance.now() - answeredAt))
  const savedAt = performance.now()
  const name = jpegs().find((f) => !before.includes(f))!
  const file = path.join(shotsDir(), name)
  const info = await jpegInfo(ctx!.app, file)
  expect(info.empty, name).toBe(false)
  expect({ width: info.width, height: info.height }, name).toEqual({ width, height })
  if (opts.lit !== false) expect(info.lit, `${name}: pixels not near black, of ${info.pixels}`).toBeGreaterThan(info.pixels / 100)
  const sincePress = (): string => typedText().slice(typedAtPress)
  try {
    await expect.poll(sincePress, { timeout: OVERLAY_MS, intervals: [50] }).toContain(ESC_V)
  } catch (err) {
    // What the tab showed and what the stand-in recorded, for the cause.
    readings.atTypedFailure = { terminal: await terminalText(ctx!.page).catch(() => 'unread'), launches: launches(), typed: typedText() }
    throw err
  }
  push(named(opts.prefix, 'fileToTypedMs'), Math.round(performance.now() - savedAt))
  // Since 2.1.3-beta.21 (ADR-032) main types the key in one write, reads the
  // stand-in's placeholder, then types a space and the sentence, then Enter
  // as its own write (session-input pasteFromClipboard). The press is done
  // when that Enter has reached the tab, so the next test reads a tab at rest
  // (D4's "types nothing") and the next picture does not wait behind this
  // one. An event wait inside the unchanged OVERLAY_MS.
  try {
    await expect.poll(() => {
      const t = sincePress()
      const at = t.indexOf(ESC_V)
      return at >= 0 && t.indexOf('\r', at) > at
    }, { timeout: OVERLAY_MS, intervals: [50] }).toBe(true)
  } catch (err) {
    readings.atEnterFailure = { terminal: await terminalText(ctx!.page).catch(() => 'unread'), typed: typedText() }
    throw err
  }
  // No path, and no file name, typed: the key is the only way the picture went in.
  const typed = sincePress()
  expect(typed, 'no path typed into the tab').not.toContain(name)
  expect(typed, 'no path typed into the tab').not.toMatch(/[\\/]screenshots[\\/]/)
  expect(typed.split(ESC_V).length - 1, 'the key, once, as one write').toBe(1)
  // The picture is on this computer's clipboard afterwards (plan Q1), at its size.
  const png = await clipboardPng(ctx!.app)
  expect(png, 'a picture on the clipboard').not.toBeNull()
  expect(pngSize(png!), 'the clipboard picture is the press\'s').toEqual({ width, height })
  return name
}

/** The PNG of the picture on this computer's clipboard (main's Electron 44
 *  clipboard.read, image/png), or null. */
async function clipboardPng(app: ElectronApplication): Promise<Buffer | null> {
  const b64 = await app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read()
    const item = items.find((it) => Array.isArray(it.types) && it.types.includes('image/png'))
    if (!item) return null
    const blob = await item.getType('image/png') as Blob
    return Buffer.from(await blob.arrayBuffer()).toString('base64')
  })
  return typeof b64 === 'string' ? Buffer.from(b64, 'base64') : null
}
/** A PNG's size, from its header. */
const pngSize = (png: Buffer): { width: number; height: number } => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

/** Press Snap, Rectangle; wait for the previous Snap's window; run `whileOpen`
 *  (D8.1) if given; cancel it with the library's own Cancel message; wait
 *  until the button is usable again. The press is cancelled even when
 *  `whileOpen` fails, so the next test starts from a quiet app, and its failure
 *  is thrown after that. */
async function pressAndCancelPrevious(whileOpen?: () => Promise<void>): Promise<number> {
  const { app, page } = ctx!
  const before = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).map((w) => w.id))
  const overlayShown = () => app.evaluate(({ BrowserWindow }, shown) =>
    BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && !shown.includes(w.id)), before)
  await expect(snapButton()).toBeEnabled({ timeout: CANCEL_MS })
  await snapButton().click()
  const started = performance.now()
  await page.getByRole('menuitem', { name: 'Rectangle' }).click()
  await expect.poll(overlayShown, { timeout: OVERLAY_MS, intervals: [50] }).toBe(true)
  const ms = Math.round(performance.now() - started)
  const failed = whileOpen ? await whileOpen().then(() => null, (err: unknown) => ({ err })) : null
  // An app that ended under `whileOpen` has nothing to cancel: its error, with
  // the exit code, is the report, not the cancel's (app-exit.ts).
  const ended = failed ? await appExitWithin(app.process(), EXIT_SEEN_MS) : null
  if (failed && ended) throw withAppExit(failed.err, ended)
  // The message the library's own Cancel button sends (electron-screenshots
  // preload: ipcRenderer.send('SCREENSHOTS:cancel')).
  await app.evaluate(({ ipcMain }) => { ipcMain.emit('SCREENSHOTS:cancel') })
  await expect.poll(overlayShown, { timeout: CANCEL_MS, intervals: [50] }).toBe(false)
  await expect(snapButton()).toBeEnabled({ timeout: CANCEL_MS })
  if (failed) throw failed.err
  return ms
}

/** D8.1: press OK or Save in the previous Snap's own page and read what main
 *  receives. The page (the package's, a sandboxed BrowserView) is found by its
 *  address; its `window.screenshots.ok` / `.save` is the package preload's,
 *  which sends `Buffer.from(arrayBuffer)` (electron-screenshots 0.6.2,
 *  lib/preload.js), called from the page's own world as its React code calls it.
 *  The listeners on the channel (the library's, which would also write the
 *  clipboard or open a Save dialog, and the app's) are set aside for this one
 *  message and put back after it; one listener of the test's own keeps the
 *  bytes. A preload that throws (no Buffer) rejects the page's call, which
 *  fails the test with that said. Returns the bytes main received, or null. */
async function previousSnapHandsMain(app: ElectronApplication, method: 'ok' | 'save', bytes: number[]): Promise<number[] | null> {
  return app.evaluate(async ({ ipcMain, webContents }, arg) => {
    const channel = arg.method === 'ok' ? 'SCREENSHOTS:ok' : 'SCREENSHOTS:save'
    const page = webContents.getAllWebContents().find((w) => !w.isDestroyed() && /react-screenshots[\\/]dist[\\/]electron\.html/.test(w.getURL()))
    if (!page) throw new Error("the previous Snap's page is not among main's web contents")
    const kept = ipcMain.listeners(channel)
    ipcMain.removeAllListeners(channel)
    const seen: { bytes: number[] | null } = { bytes: null }
    ipcMain.once(channel, (_event, received) => { seen.bytes = Array.from(received as Uint8Array) })
    try {
      try {
        await page.executeJavaScript(`window.screenshots.${arg.method}(new Uint8Array(${JSON.stringify(arg.bytes)}).buffer, {})`)
      } catch (err) {
        // Electron words every throw in the page the same ("Script failed to
        // execute"); the one this test is for is the preload having no Buffer.
        throw new Error(`the page's window.screenshots.${arg.method} threw (a preload with no Buffer?): ${err instanceof Error ? err.message : String(err)}`)
      }
      for (let waited = 0; seen.bytes === null && waited < 3000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50))
      return seen.bytes
    } finally {
      ipcMain.removeAllListeners(channel)
      for (const listener of kept) ipcMain.on(channel, listener as Parameters<typeof ipcMain.on>[1])
    }
  }, { method, bytes })
}

const noPressFolder = () => expect(fs.existsSync(path.join(ctx!.dataDir, 'electron-userdata', 'snap-capture'))).toBe(false)

/** A rectangle's picture size: the engine's crop (bmp.ts pixelRectFor), each
 *  edge rounded at the display's scale. */
const rectangleSize = (at: { x: number; y: number }, size: { width: number; height: number }, scale: number) => ({
  width: Math.round((at.x + size.width) * scale) - Math.round(at.x * scale),
  height: Math.round((at.y + size.height) * scale) - Math.round(at.y * scale),
})

/** The whole screen's picture size: today's cap (screenshot-capture.ts
 *  constrainToMaxDim), the longer side to 1920, the other kept in proportion. */
function wholeScreenSize(display: Disp): { width: number; height: number } {
  const { width: pw, height: ph } = display.physical
  if (Math.max(pw, ph) <= MAX_DIM) return { width: pw, height: ph }
  return pw >= ph ? { width: MAX_DIM, height: Math.round(ph * MAX_DIM / pw) } : { width: Math.round(pw * MAX_DIM / ph), height: MAX_DIM }
}

// D12: the Snap menu is never in a press's picture.

/** A pixel tells D12's two page pictures of the menu's box (open, closed)
 *  apart when its colours differ by at least this much, summed over red, green
 *  and blue: 16 a channel on average, well above a JPEG's noise on flat
 *  colour. */
const MENU_PIXEL_GAP = 48
/** A box whose two page pictures differ on fewer pixels than this is not read. */
const MENU_MIN_PIXELS = 50
/** D12's three parts: the control (the page not slowed, the copy of the
 *  menu), then the page's CPU slowed about 4 and about 20 times (plan C3). A
 *  part's `rate` is its target slowing; the CDP rate its presses use is
 *  searched for (readSlowing). */
const MENU_PARTS = [{ rate: 1, copy: true }, { rate: 4, copy: false }, { rate: 20, copy: false }] as const

type Box = { x: number; y: number; width: number; height: number }
type MenuAnswer = 'rectangle' | 'whole'
/** One D12 press as read. `app`: the box shows the app, its nearer page
 *  picture closer than half the mean gap between the two (run 45348436201's
 *  boxes showed a console window instead: nearer mean 42 to 44 a channel,
 *  gap 18 to 23). `seen`: the menu is in the picture. `frames`: the
 *  animation frames each page picture waited (referenceFrames); `openTries`:
 *  the open pictures taken, `settled` whether two in a row agreed; `tries`:
 *  the closed pictures taken, `repainted` whether one differed from the open
 *  one (menu-reference.ts: at most REFERENCE_TRIES each). */
type MenuRead = { label: string; rate: number; copy: boolean; answer: MenuAnswer; box: Box; frames: number; openTries: number; settled: boolean; tries: number; repainted: boolean; differing: number; nearerOpen: number; meanToOpen: number; meanToClosed: number; meanGap: number; app: boolean; seen: boolean }

/** The Snap menu's box on the screen and in the page, in DIP, its edges
 *  rounded outwards to whole DIP. The menu is the parent of its Rectangle
 *  item (ScreenshotButton.tsx), never the control's copy of it. */
async function menuBox(): Promise<{ screen: Box; inPage: Box }> {
  const r = await ctx!.page.evaluate(() => {
    const menu = Array.from(document.querySelectorAll('button'))
      .find((b) => (b.textContent ?? '').trim() === 'Rectangle' && !b.closest('[data-snap-menu-copy]'))?.parentElement
    if (!menu) return null
    const b = menu.getBoundingClientRect()
    return { x: b.left, y: b.top, width: b.width, height: b.height }
  })
  expect(r, 'the Snap menu is open').not.toBeNull()
  const { content, zoom } = await (await ctx!.app.browserWindow(ctx!.page)).evaluate((w) => ({ content: w.getContentBounds(), zoom: w.webContents.getZoomFactor() }))
  const x0 = Math.floor(content.x + r!.x * zoom)
  const y0 = Math.floor(content.y + r!.y * zoom)
  const x1 = Math.ceil(content.x + (r!.x + r!.width) * zoom)
  const y1 = Math.ceil(content.y + (r!.y + r!.height) * zoom)
  const screen = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  return { screen, inPage: { x: x0 - content.x, y: y0 - content.y, width: screen.width, height: screen.height } }
}

/** The page's own picture of a box (DIP in the page), as a PNG in base64. */
const pagePicture = async (box: Box): Promise<string> =>
  (await ctx!.app.browserWindow(ctx!.page)).evaluate(async (w, b) => (await w.webContents.capturePage(b)).toPNG().toString('base64'), box)

/** `count` animation frames on the page (at least one): what it changed
 *  before them is drawn. */
const animationFrames = (count: number) => ctx!.page.evaluate((n) => new Promise<void>((r) => {
  let left = Math.max(1, n)
  const step = () => { left -= 1; if (left <= 0) r(); else requestAnimationFrame(step) }
  requestAnimationFrame(step)
}), count)

/** How many pixels of two page pictures of one box (PNG, base64) differ by
 *  MENU_PIXEL_GAP or more, summed over red, green and blue: read as
 *  readMenuBox reads a box, the second brought to the first's size. */
const picturesDiffering = (a: string, b: string) => ctx!.app.evaluate(({ nativeImage }, x) => {
  const first = nativeImage.createFromBuffer(Buffer.from(x.a, 'base64'))
  const size = first.getSize()
  const other = nativeImage.createFromBuffer(Buffer.from(x.b, 'base64'))
  const s = other.getSize()
  const p = first.toBitmap()
  const q = (s.width === size.width && s.height === size.height ? other : other.resize({ width: size.width, height: size.height, quality: 'best' })).toBitmap()
  const n = Math.min(p.length, q.length)
  let differing = 0
  for (let i = 0; i + 3 < n; i += 4) {
    if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) >= x.gap) differing++
  }
  return differing
}, { a, b, gap: MENU_PIXEL_GAP })

/** The pointer off the Snap menu, to a point of the page 200 DIP above it
 *  (the terminal's empty rows), and the menu's own transitions ended or
 *  given up after 1 s (its items' hover fades over 220 ms, styles.css
 *  .svc-mi), so a page picture of it holds no hover (run 49382108133:
 *  control-whole-2's open picture caught the fade further in than the
 *  other boxes, and the control's copy, never hovered, read seen false).
 *  The menu stays open: it closes on a press, not on the pointer. */
async function pointerOffMenu(): Promise<void> {
  const page = ctx!.page
  const at = await page.evaluate(() => {
    const menu = Array.from(document.querySelectorAll('button'))
      .find((b) => (b.textContent ?? '').trim() === 'Rectangle' && !b.closest('[data-snap-menu-copy]'))?.parentElement
    if (!menu) return null
    const b = menu.getBoundingClientRect()
    return { x: Math.round(b.left + b.width / 2), y: Math.max(8, Math.round(b.top - 200)) }
  })
  expect(at, 'the Snap menu is open').not.toBeNull()
  await page.mouse.move(at!.x, at!.y)
  // Two frames first, so a transition the move (or the menu's focus) starts is running; then until none runs.
  await page.evaluate(async (boundMs) => {
    const until = performance.now() + boundMs
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    await frame()
    await frame()
    for (;;) {
      const menu = Array.from(document.querySelectorAll('button'))
        .find((b) => (b.textContent ?? '').trim() === 'Rectangle' && !b.closest('[data-snap-menu-copy]'))?.parentElement
      const running = menu ? menu.getAnimations({ subtree: true }) : []
      const left = until - performance.now()
      if (running.length === 0 || left <= 0) return
      await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => undefined))), new Promise<void>((r) => setTimeout(r, left))])
    }
  }, 1000)
  await expect(page.getByRole('menuitem', { name: 'Rectangle' }), 'the menu stays open with the pointer off it').toHaveCount(1, { timeout: CANCEL_MS })
}

/** The control: a copy of the open menu laid over it, left on screen until
 *  dropMenuCopy takes it away once the overlay is up, so it is there when the
 *  picture is taken; not on a clock, as the helper's time varies (37 to 432 ms
 *  in six runs' readings). Test only: hidden from the page's roles, never
 *  clicked. */
const keepMenuCopy = () => ctx!.page.evaluate(() => {
  const menu = Array.from(document.querySelectorAll('button'))
    .find((b) => (b.textContent ?? '').trim() === 'Rectangle' && !b.closest('[data-snap-menu-copy]'))?.parentElement
  if (!menu) throw new Error('no Snap menu to copy')
  const b = menu.getBoundingClientRect()
  const copy = menu.cloneNode(true) as HTMLElement
  copy.setAttribute('aria-hidden', 'true')
  copy.setAttribute('inert', '')
  copy.setAttribute('data-snap-menu-copy', '')
  Object.assign(copy.style, { position: 'fixed', left: `${b.left}px`, top: `${b.top}px`, bottom: 'auto', width: `${b.width}px`, height: `${b.height}px`, margin: '0', zIndex: '2147483647', pointerEvents: 'none' })
  document.body.appendChild(copy)
})

/** Takes the control's copy of the menu away. */
const dropMenuCopy = () => ctx!.page.evaluate(() => {
  for (const el of Array.from(document.querySelectorAll('[data-snap-menu-copy]'))) el.remove()
})

/** Sets the app page's CPU slowing (CDP Emulation.setCPUThrottlingRate; 1 is
 *  none), through Playwright's CDP session, or main's own debugger when that
 *  session cannot open; answers which. */
async function pageCpuRate(): Promise<{ via: string; set: (rate: number) => Promise<void> }> {
  try {
    const cdp = await ctx!.page.context().newCDPSession(ctx!.page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    return { via: 'playwright cdp', set: async (rate) => { await cdp.send('Emulation.setCPUThrottlingRate', { rate }) } }
  } catch (err) {
    readings.menuCdpError = err instanceof Error ? err.message : String(err)
  }
  const win = await ctx!.app.browserWindow(ctx!.page)
  await win.evaluate((w) => { if (!w.webContents.debugger.isAttached()) w.webContents.debugger.attach('1.3') })
  return { via: 'electron debugger', set: async (rate) => { await win.evaluate((w, r) => w.webContents.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate: r }), rate) } }
}

/** A fixed loop's time on the app's page, in ms: read at rate 1 and at a
 *  rate, it shows the slowing took. */
const pageLoopMs = () => ctx!.page.evaluate(() => {
  const started = performance.now()
  let x = 0
  for (let i = 0; i < 20_000_000; i++) x = (x + i) % 1_000_003
  return { ms: performance.now() - started, x }
}).then((r) => r.ms)

/** How many times the loop is read for one figure (its median is taken). */
const SLOWING_READS = 3

/** The middle of SLOWING_READS readings of the loop, in ms. */
async function pageLoopMedianMs(): Promise<number> {
  const ms: number[] = []
  for (let i = 0; i < SLOWING_READS; i++) ms.push(await pageLoopMs())
  return medianMs(ms)
}

/** One D12 part's slowing, read: the loop at rate 1 (after a warm-up), then at
 *  the target and, while the page runs under 0.8 of the target slower, at
 *  higher rates up to 3 times the target; a rate that reached it by more than
 *  2 times it is stepped back once (nextSlowing). The page is back at rate 1
 *  after each reading. The part's rate, factor and loop time are the
 *  search's (the step back when it held), and its `waitMs` is `baseWaitMs`
 *  scaled by that factor (scaledWaitMs). */
async function readSlowing(target: number, set: (rate: number) => Promise<void>, baseWaitMs: number): Promise<SlowingReading> {
  await pageLoopMs()
  const atOneMs = await pageLoopMedianMs()
  const tried: SlowingTry[] = []
  const atRate = new Map<number, number>()
  let step = nextSlowing(target, tried)
  while (step.kind === 'try') {
    await set(step.rate)
    // Back at rate 1 only while the app's process runs (app-exit.ts).
    const ms = await setBackWhileRunning(ctx!.app.process(), () => pageLoopMedianMs(), () => set(1))
    atRate.set(step.rate, ms)
    tried.push({ rate: step.rate, factor: slowingFactor(atOneMs, ms) })
    step = nextSlowing(target, tried)
  }
  const last = tried[tried.length - 1]
  const kept = step.kind === 'reached' ? step : last
  const hundredths = (n: number) => Math.round(n * 100) / 100
  const factor = hundredths(kept.factor)
  return {
    target, rate: kept.rate, atOneMs: Math.round(atOneMs), atRateMs: Math.round(atRate.get(kept.rate) ?? atOneMs), factor,
    reached: step.kind === 'reached', tried: tried.map((t) => ({ rate: t.rate, factor: hundredths(t.factor) })),
    waitMs: scaledWaitMs(baseWaitMs, factor),
  }
}

/** A saved picture's box (all of it, or `crop` in its pixels) read against the
 *  page's two pictures of it, each brought to the box's size: on the pixels
 *  where those two differ by MENU_PIXEL_GAP or more, how many are nearer the
 *  open one; the mean difference, a channel, to each and between the two; and
 *  the box as a PNG. */
const readMenuBox = (file: string, crop: Box | null, open: string, closed: string) => ctx!.app.evaluate(({ nativeImage }, a) => {
  const pic = a.crop ? nativeImage.createFromPath(a.file).crop(a.crop) : nativeImage.createFromPath(a.file)
  const { width, height } = pic.getSize()
  const sized = (b64: string) => {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'))
    const s = img.getSize()
    return s.width === width && s.height === height ? img : img.resize({ width, height, quality: 'best' })
  }
  const p = pic.toBitmap()
  const o = sized(a.open).toBitmap()
  const c = sized(a.closed).toBitmap()
  const n = Math.min(p.length, o.length, c.length)
  let differing = 0
  let nearerOpen = 0
  let toOpen = 0
  let toClosed = 0
  let gaps = 0
  for (let i = 0; i + 3 < n; i += 4) {
    let dOpen = 0
    let dClosed = 0
    let gap = 0
    for (let k = 0; k < 3; k++) {
      dOpen += Math.abs(p[i + k] - o[i + k])
      dClosed += Math.abs(p[i + k] - c[i + k])
      gap += Math.abs(o[i + k] - c[i + k])
    }
    toOpen += dOpen
    toClosed += dClosed
    gaps += gap
    if (gap >= a.gap) {
      differing++
      if (dOpen < dClosed) nearerOpen++
    }
  }
  const pixels = Math.max(1, Math.floor(n / 4))
  return {
    width, height, differing, nearerOpen, meanToOpen: toOpen / pixels / 3, meanToClosed: toClosed / pixels / 3,
    meanGap: gaps / pixels / 3, png: pic.toPNG().toString('base64'),
  }
}, { file, crop, open, closed, gap: MENU_PIXEL_GAP })

/** One D12 press: the menu's box and the page's two pictures of it (open,
 *  with the pointer off the menu and no hover in it; then closed again: see
 *  helpers/menu-reference.ts), the press (the page slowed to `rate` from just
 *  before the Rectangle click until the overlay is up; with `copy`, the
 *  control's copy of the menu), the answer (Rectangle drawn over the box, or
 *  Whole screen), and the saved picture's box read. Its three pictures go to
 *  $SNAP_E2E_OUT/menu. `waitMs` is the press's two overlay waits while the
 *  page is slowed (its part's scaled wait; OVERLAY_MS for the control); a red
 *  one is recorded under `label` in readings.menuOverlayWaitFailure.
 *  `frames` is what each page picture waits (its part's referenceFrames;
 *  REFERENCE_FRAMES for the control). The open picture is taken again until
 *  two in a row agree, the closed one again until it differs from the open
 *  one, each at most REFERENCE_TRIES times, and the tries are in the read. */
async function pressReadingMenu(label: string, answerWith: MenuAnswer, rate: number, copy: boolean, cpu: (rate: number) => Promise<void>, waitMs: number, frames: number): Promise<MenuRead> {
  const page = ctx!.page
  const rectangleItem = () => page.getByRole('menuitem', { name: 'Rectangle' })
  const before = jpegs()
  await expect(snapButton()).toBeEnabled({ timeout: CANCEL_MS })
  await snapButton().click()
  const menu = await menuBox()
  // No hover in the open picture: its fade is caught at a different point each time (run 49382108133, control-whole-2).
  await pointerOffMenu()
  // A picture can come from the frame before the change it is taken for (run 49382108133, x20-whole-1): two in a row agree.
  const openTake = await pictureUntil(
    () => pagePicture(menu.inPage),
    async (picture, previous) => previous !== undefined && (await picturesDiffering(picture, previous)) < MENU_MIN_PIXELS,
    () => animationFrames(frames),
  )
  const open = openTake.picture
  // A press on the Snap button closes its menu (the one menu part takes a press outside it).
  await snapButton().click()
  await expect(rectangleItem()).toHaveCount(0, { timeout: CANCEL_MS })
  // Only a picture drawn after the close: taken again until it differs from the open one.
  const closedTake = await pictureUntil(
    () => pagePicture(menu.inPage),
    async (picture) => (await picturesDiffering(open, picture)) >= MENU_MIN_PIXELS,
    () => animationFrames(frames),
  )
  const closed = closedTake.picture
  let pressed: Awaited<ReturnType<typeof pressNew>> | undefined
  try {
    pressed = await pressNew({
      prefix: 'menu',
      waitMs,
      label,
      menuOpen: async () => {
        expect((await menuBox()).screen, 'the menu opens where it was read').toEqual(menu.screen)
        await rectangleItem().hover()
        if (copy) await keepMenuCopy()
        await cpu(rate)
      },
      overlayUp: async () => {
        await cpu(1)
        if (copy) await dropMenuCopy()
      },
    })
  } finally {
    await cpu(1)
    if (copy) await dropMenuCopy().catch(() => undefined)
  }
  const { overlay, display, from } = pressed!
  const s = display.scaleFactor
  const box = { x: menu.screen.x - display.bounds.x, y: menu.screen.y - display.bounds.y, width: menu.screen.width, height: menu.screen.height }
  // Below the overlay's bar (16 DIP from the top, about 40 tall).
  expect(box.y, 'the menu is below the overlay\'s bar').toBeGreaterThanOrEqual(60)
  let width: number
  let height: number
  let answeredAt: number
  if (answerWith === 'rectangle') {
    ({ width, height } = rectangleSize(box, box, s))
    await overlay.mouse.move(box.x, box.y)
    await overlay.mouse.down()
    await overlay.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
    await overlay.mouse.move(box.x + box.width, box.y + box.height, { steps: 4 })
    await overlay.mouse.up()
    answeredAt = performance.now()
    await answer(overlay, () => overlay.keyboard.press('Enter'))
  } else {
    ({ width, height } = wholeScreenSize(display))
    answeredAt = performance.now()
    await answer(overlay, () => overlay.getByRole('button', { name: 'Whole screen' }).click())
  }
  await expectOverlayGone()
  const name = await expectSaved(before, answeredAt, width, height, { lit: false, prefix: 'menu' })
  await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
  expect(snapLines(from)[0], 'the new Snap took the press').toMatch(answerWith === 'rectangle'
    ? /^\[snap\] new engine: a rectangle of display \d+, /
    : /^\[snap\] new engine: the whole screen of display \d+, /)
  // The whole screen's picture is cut at the box (its pixels, at the cap's size).
  const k = width / display.physical.width
  const crop = answerWith === 'whole'
    ? { x: Math.round(box.x * s * k), y: Math.round(box.y * s * k), width: Math.round(box.width * s * k), height: Math.round(box.height * s * k) }
    : null
  const r = await readMenuBox(path.join(shotsDir(), name), crop, open, closed)
  const dir = path.join(OUT, 'menu')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${label}-picture.png`), Buffer.from(r.png, 'base64'))
  fs.writeFileSync(path.join(dir, `${label}-open.png`), Buffer.from(open, 'base64'))
  fs.writeFileSync(path.join(dir, `${label}-closed.png`), Buffer.from(closed, 'base64'))
  const tenth = (v: number) => Math.round(v * 10) / 10
  return {
    label, rate, copy, answer: answerWith, box: menu.screen, frames,
    openTries: openTake.tries, settled: openTake.met, tries: closedTake.tries, repainted: closedTake.met,
    differing: r.differing, nearerOpen: r.nearerOpen,
    meanToOpen: tenth(r.meanToOpen), meanToClosed: tenth(r.meanToClosed), meanGap: tenth(r.meanGap),
    app: Math.min(r.meanToOpen, r.meanToClosed) * 2 <= r.meanGap,
    seen: r.differing >= MENU_MIN_PIXELS && r.nearerOpen * 2 > r.differing,
  }
}

/** E2E_HEADLESS shows the app's window at -10000,-10000, off every display
 *  (src/main/index.ts, ready-to-show). Snap pictures the screen, so the
 *  window goes where a user has it: on the primary display, within its work
 *  area. (Run 45269811648 read the window's right and bottom edges at -8720
 *  and -9280: -10000 plus 1280 by 720.) Answers the window's bounds. C3
 *  passes `right`: the window's left edge that many DIP further right, its
 *  size unchanged. (The window is at least 1280 by 720 DIP, src/main/index.ts
 *  minWidth and minHeight, so on the runner's 1024 by 768 display it already
 *  runs past the display's right edge: run 45582381926 read 0,0 1280x720.) */
async function placeAppWindow(right = 0): Promise<unknown> {
  const area = await ctx!.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const placed = { x: area.x + right, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) }
  await (await ctx!.app.browserWindow(ctx!.page)).evaluate((w, b) => w.setBounds(b), placed)
  return (await ctx!.app.browserWindow(ctx!.page)).evaluate((w) => w.getBounds())
}

test.describe('Snap on Windows', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'Snap on Windows: the runner is Windows')
  test.skip(!HELPER, 'the snap-e2e job only (ci.yml): it needs SNAP_E2E_HELPER, the helper that job built')

  // D1's first PowerShell (see the header): Windows PowerShell 5.1, run twice in
  // the runner's own environment before the app starts, so the app's own
  // PowerShells are not the first to run on a fresh VM. Its own hook, with a
  // bound of its own: the start hook below keeps LAUNCH_MS + 10 s. It records
  // each run's time with how it ended (exit status and signal, and the error
  // code of a run that timed out or could not be started: spawnSync throws for
  // neither), says a timeout or a failure to start as such, and never fails
  // the group.
  test.beforeAll(() => {
    test.setTimeout(2 * POWERSHELL_RUN_BOUND_MS + 10_000)
    fs.mkdirSync(OUT, { recursive: true })
    type WarmRun = { ms: number; status: number | null; signal: string | null; error?: string; out?: string }
    const run = (profile: boolean): WarmRun => {
      const t0 = performance.now()
      const r = powershellRun('exit 0', { profile, runnerEnv: true })
      const ms = Math.round(performance.now() - t0)
      const error = r.error ? ((r.error as NodeJS.ErrnoException).code ?? r.error.message) : undefined
      const out = powershellOutput(r).slice(0, 200)
      return { ms, status: r.status, signal: r.signal, ...(error ? { error } : {}), ...(out ? { out } : {}) }
    }
    const said = (w: WarmRun, what: string): string => {
      if (w.error === 'ETIMEDOUT') return `${what}: TIMED OUT at its ${POWERSHELL_RUN_BOUND_MS / 1000} s bound (${w.ms} ms, signal ${w.signal ?? 'none'})`
      if (w.error) return `${what}: COULD NOT BE RUN (${w.error}) after ${w.ms} ms`
      return `${what}: ${w.ms} ms, ${w.status === null ? `ended by signal ${w.signal ?? 'none'}` : `exit ${w.status}`}${w.status === 0 ? '' : ' (NOT a clean exit)'}${w.out ? `, output ${JSON.stringify(w.out)}` : ''}`
    }
    try {
      const noProfile = run(false)
      const withProfile = run(true)
      readings.psWarmMs = { noProfile, withProfile }
      console.log(`[snap-e2e] Windows PowerShell 5.1 warm-up in the runner's own environment: ${said(noProfile, 'no profile')}; ${said(withProfile, 'with the profile')}`)
    } catch (e) {
      readings.psWarmMs = { error: e instanceof Error ? e.message : String(e) }
      console.log(`[snap-e2e] Windows PowerShell 5.1 warm-up failed: ${(readings.psWarmMs as { error: string }).error}`)
    }
  })

  test.beforeAll(async () => {
    test.setTimeout(LAUNCH_MS + 10_000)
    fs.mkdirSync(OUT, { recursive: true })
    expect(HELPER, 'SNAP_E2E_HELPER names the built helper').not.toBe('')
    expect(fs.existsSync(HELPER), `no helper at ${HELPER}`).toBe(true)
    const started = performance.now()
    ctx = await launchIsolatedApp({
      seedExtra: (dataDir) => { chooseSnap(dataDir, 'new'); seedDomTerminal(dataDir) },
      env: (dataDir) => ({
        PATH: pathWith(installStandInClaude(standInDir(dataDir))),
        CCC_E2E_SNAP_HELPER: HELPER,
        // 2.1.3-beta.32: a Snap writes no file; this CI test switch has it also write the one these checks read.
        CCC_E2E_SNAP_FILE: '1',
        ...coldPowerShellEnv(dataDir),
      }),
    })
    readings.launchMs = Math.round(performance.now() - started)
    ctx.app.on('console', (m) => {
      const text = withoutFields(m.text())
      mainLines.push(text)
      part1Main.push({ at: Date.now(), text })
    })
    readings.appWindow = await placeAppWindow()
  })

  test.afterAll(async () => {
    test.setTimeout(120_000)
    try {
      // The end anchor of the launch evidence that survives every way D1 can
      // end: the stand-in's records and the tab's text as
      // they are when the app closes. D1's own readings.launches is set only
      // once the Snap button has shown, and D1's budget (TAB_MS + 10 s) can run
      // out before that, or the stand-in can start after D1 stopped polling;
      // closeIsolatedApp deletes launches.jsonl, so this is the last read.
      // The tab's text is bounded: a page that does not answer must not stop
      // the app from being closed below.
      if (ctx) {
        readings.launchesAtClose = launches()
        // An app whose own process has ended has no page to read: its exit is
        // the reading, with no wait (app-exit.ts).
        const ended = appExit(ctx.app.process())
        if (ended) readings.terminalAtClose = `unread: the app's own process had exited (${exitWords(ended)})`
        else try {
          readings.terminalAtClose = await Promise.race([
            terminalText(ctx.page).catch((e: Error) => `unread: ${e.message}`),
            new Promise<string>((resolve) => setTimeout(() => resolve('unread: the page did not answer in 5 s'), 5_000)),
          ])
        } catch (e) {
          readings.terminalAtClose = `unread: ${e instanceof Error ? e.message : String(e)}`
        }
      }
      fs.mkdirSync(OUT, { recursive: true })
      fs.writeFileSync(path.join(OUT, 'readings.json'), JSON.stringify(readings, null, 2))
      console.log(`[snap-e2e] readings ${JSON.stringify(readings)}`)
      writePart1LaunchEvidence()
    } finally {
      // Whatever the writes above did (a full disk, say), the tab's shell and
      // the data dir are not left behind.
      await closeIsolatedApp(ctx)
      // Part two shares `ctx`: never leave it naming this closed app, whose
      // process id Windows may have given to another program by then.
      ctx = undefined
    }
  })

  test('D1 START: one Claude Code tab opens and shows the Snap button', async () => {
    test.setTimeout(TAB_MS + 10_000)
    const page = ctx!.page
    const started = performance.now()
    await openNewConfigEditor(page, TAB_MS)
    await pickEditorHarness(page, 'claude')
    await fillEditorFolder(page, ctx!.dataDir)
    await fillEditorName(page, LABEL)
    await editorSave(page).click()
    // On the clock of the stand-in's `at` and part1-main-lines.json:
    // where the tab's start begins, whether or not the Snap button ever shows.
    readings.submitAt = Date.now()
    await expect(editorOf(page)).toHaveCount(0, { timeout: TAB_MS })
    await expect(snapButton()).toBeVisible({ timeout: TAB_MS })
    readings.tabMs = Math.round(performance.now() - started)
    readings.snapButtonAt = Date.now()
    // When the tab's own Windows PowerShell
    // first showed its prompt (readings.promptSeenAt, on the clock of
    // submitAt), so a slow or red D1 splits into main's part (to the spawn),
    // the shell's start (to its prompt) and the stand-in's (to its `at`).
    // Read in the poll for the stand-in's start: the first read that shows
    // the prompt, so up to one interval and one read late. Absent when no read
    // showed it: the prompt never came within D1's budget, or the stand-in
    // had cleared the screen before a read. Only the time is kept, never the
    // text; a read that fails is let go (the poll waits for the stand-in).
    const notePrompt = async (): Promise<void> => {
      if (readings.promptSeenAt !== undefined) return
      try {
        if (showsPowerShellPrompt(await terminalText(page))) readings.promptSeenAt = Date.now()
      } catch { /* the poll's own question is the stand-in's start */ }
    }
    // The tab runs the stand-in on a terminal: a Snap's path is typed into it.
    try {
      await expect.poll(async () => { await notePrompt(); return launches().some((l) => l.stdinTty === true) }, { timeout: TAB_MS, intervals: [100] }).toBe(true)
      await expect.poll(() => terminalText(page), { timeout: TAB_MS, intervals: [100] }).toContain('stand-in Claude Code ready')
    } finally {
      readings.launches = launches()
      readings.terminalAtStart = await terminalText(page).catch((e: Error) => `unread: ${e.message}`)
    }
  })

  test('R1 ADD-ONS AT START: what main has loaded before any press of the previous Snap', async () => {
    readings.loadedAtStart = await loadedModules(ctx!.app)
    console.log(`[snap-e2e] R1 loaded at start ${JSON.stringify(readings.loadedAtStart)}`)
  })

  for (let run = 1; run <= RUNS; run++) {
    test(`D2 RECTANGLE run ${run}: a 200 by 120 DIP drag and Enter give one JPEG of that size times the scale, typed into the tab`, async () => {
      test.setTimeout(PRESS_TEST_MS)
      const before = jpegs()
      const typedBefore = typedText().length
      const { overlay, display, start, from } = await pressNew()
      const s = display.scaleFactor
      const { width, height } = rectangleSize(start, DRAG, s)
      await overlay.mouse.move(start.x, start.y)
      await overlay.mouse.down()
      await overlay.mouse.move(start.x + DRAG.width / 2, start.y + DRAG.height / 2, { steps: 4 })
      await overlay.mouse.move(start.x + DRAG.width, start.y + DRAG.height, { steps: 4 })
      if (run === 1) await overlay.screenshot({ path: path.join(OUT, 'overlay-mid-drag.png') })
      await overlay.mouse.up()
      await expect(overlay.locator('#size')).toHaveText(`${Math.round(DRAG.width * s)} ${String.fromCharCode(0xd7)} ${Math.round(DRAG.height * s)}`)
      const answeredAt = performance.now()
      await answer(overlay, () => overlay.keyboard.press('Enter'))
      await expectOverlayGone()
      await expectSaved(before, answeredAt, width, height)
      expect(typedText().length).toBeGreaterThan(typedBefore)
      await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
      const line = snapLines(from)[0]
      const m = /^\[snap\] new engine: a rectangle of display (\d+), (\d+)x(\d+); the helper took (\d+) ms; (.+)$/.exec(line)
      expect(m, line).not.toBeNull()
      expect(`${m![2]}x${m![3]}`).toBe(`${width}x${height}`)
      push('helperMs', Number(m![4]))
      expect(Number(m![4])).toBeLessThanOrEqual(HELPER_BOUND_MS)
      await expectDisplayList(m![5])
      noPressFolder()
    })
  }

  for (let run = 1; run <= RUNS; run++) {
    test(`D3 WHOLE SCREEN run ${run}: one JPEG of the display at its size, capped at 1920, typed into the tab`, async () => {
      test.setTimeout(PRESS_TEST_MS)
      const before = jpegs()
      const { overlay, display, from } = await pressNew()
      const { width: pw, height: ph } = display.physical
      const capped = wholeScreenSize(display)
      const answeredAt = performance.now()
      await answer(overlay, () => overlay.getByRole('button', { name: 'Whole screen' }).click())
      await expectOverlayGone()
      await expectSaved(before, answeredAt, capped.width, capped.height)
      await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
      const line = snapLines(from)[0]
      const m = /^\[snap\] new engine: the whole screen of display (\d+), (\d+)x(\d+); the helper took (\d+) ms; (.+)$/.exec(line)
      expect(m, line).not.toBeNull()
      expect(`${m![2]}x${m![3]}`).toBe(`${pw}x${ph}`)
      push('helperMs', Number(m![4]))
      expect(Number(m![4])).toBeLessThanOrEqual(HELPER_BOUND_MS)
      await expectDisplayList(m![5])
      noPressFolder()
    })
  }

  for (let run = 1; run <= RUNS; run++) {
    test(`D4 ESCAPE run ${run}: no file, nothing typed, one line saying cancelled`, async () => {
      test.setTimeout(PRESS_TEST_MS)
      const before = jpegs()
      const typedBefore = typedText()
      const { overlay, from } = await pressNew()
      await answer(overlay, () => overlay.keyboard.press('Escape'))
      await expectOverlayGone()
      await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
      const line = snapLines(from)[0]
      const m = /^\[snap\] new engine: cancelled; the helper took (\d+) ms; (.+)$/.exec(line)
      expect(m, line).not.toBeNull()
      push('helperMs', Number(m![1]))
      await expectDisplayList(m![2])
      // The line comes after the answer: a picture would have been saved before it.
      expect(jpegs()).toEqual(before)
      expect(typedText()).toBe(typedBefore)
      noPressFolder()
    })
  }

  test('D5 DEFAULT: with no choice saved, a press uses the new Snap', async () => {
    test.setTimeout(PRESS_TEST_MS)
    const { dataDir } = ctx!
    fs.writeFileSync(magicButtons(dataDir), JSON.stringify({}, null, 2))
    try {
      const before = jpegs()
      const { overlay, from } = await pressNew()
      await answer(overlay, () => overlay.keyboard.press('Escape'))
      await expectOverlayGone()
      await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
      expect(snapLines(from)[0]).toMatch(/^\[snap\] new engine: cancelled; the helper took \d+ ms; /)
      expect(jpegs()).toEqual(before)
    } finally {
      chooseSnap(dataDir, 'new')
    }
  })

  test('D6 NOT LOADED BY THE NEW SNAP: no file of the previous Snap\'s package, and not its add-on, at start or after the new Snap\'s presses', async () => {
    const now = await loadedModules(ctx!.app)
    readings.loadedAfterNew = now
    const atStart = readings.loadedAtStart as Awaited<ReturnType<typeof loadedModules>>
    for (const [when, r] of [['at start (R1)', atStart], ['after D2 to D5', now]] as const) {
      expect(r.cacheRead, `${when}: main's module cache read`).toBe(true)
      expect(r.packageFilesInCache, `${when}: files of electron-screenshots`).toEqual([])
      expect(r.nativeInCache.filter((f) => /node-screenshots/i.test(f)), `${when}: node-screenshots in the cache`).toEqual([])
      expect(r.dllsRead, `${when}: the files main's process has loaded, read from outside it`).toBe(true)
      expect(r.nativeInDlls.filter((f) => /node-screenshots/i.test(f)), `${when}: node-screenshots loaded by main's process`).toEqual([])
    }
  })

  for (let run = 1; run <= RUNS; run++) {
    test(`D7 FORCED FAILURE run ${run}: a helper that is not there, and the previous Snap takes the press`, async () => {
      test.setTimeout(PRESS_TEST_MS)
      const { app, dataDir } = ctx!
      const missing = path.join(dataDir, 'no-helper', 'aicc-helper.exe')
      await app.evaluate((_e, p) => { process.env.CCC_E2E_SNAP_HELPER = p }, missing)
      // The helper path is set back only while the app's process runs: an app
      // that ended under the press (twice, 0xC0000374, 2.1.3-beta.40) is
      // reported by the press's own error with its exit code (app-exit.ts).
      await setBackWhileRunning(app.process(), async () => {
        const from = mark()
        push('pressMs', await pressAndCancelPrevious())
        await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
        expect(snapLines(from)[0]).toMatch(/^\[snap\] new engine: the helper could not start \(ENOENT\); the helper took \d+ ms; the previous Snap takes this press$/)
      }, () => app.evaluate((_e, p) => { process.env.CCC_E2E_SNAP_HELPER = p }, HELPER))
    })
  }

  test('D8 PREVIOUS CHOSEN: no new-engine line, one line says the previous engine takes the press, and the previous Snap opens', async () => {
    test.setTimeout(PRESS_TEST_MS)
    const { dataDir } = ctx!
    chooseSnap(dataDir, 'previous')
    try {
      const from = mark()
      push('pressMs', await pressAndCancelPrevious())
      expect(snapLines(from)).toEqual([])
      expect(linesSince(from, '[snap] previous engine:')).toEqual(['[snap] previous engine: loaded; it takes this press'])
    } finally {
      chooseSnap(dataDir, 'new')
    }
  })

  test('D8.1 PREVIOUS SNAP OK AND SAVE: its sandboxed page hands main the picture\'s bytes (Electron 45 gives a preload no Buffer)', async () => {
    test.setTimeout(PRESS_TEST_MS)
    const { app, dataDir } = ctx!
    chooseSnap(dataDir, 'previous')
    try {
      // 250 is above 127: a byte that a text round trip would change.
      const bytes = [1, 2, 3, 250]
      await pressAndCancelPrevious(async () => {
        for (const method of ['ok', 'save'] as const) {
          expect(await previousSnapHandsMain(app, method, bytes), `${method}: the bytes main received from the previous Snap's page`).toEqual(bytes)
        }
      })
    } finally {
      chooseSnap(dataDir, 'new')
    }
  })

  test('R2 ADD-ONS AFTER THE PREVIOUS SNAP: what main has loaded once the previous Snap has run', async () => {
    readings.loadedAfterPrevious = await loadedModules(ctx!.app)
    console.log(`[snap-e2e] R2 loaded after the previous Snap ${JSON.stringify(readings.loadedAfterPrevious)}`)
  })

  test('D9 LOADED BY ITS FIRST PRESS: after the previous Snap\'s presses, main holds the package and its add-on', async () => {
    const r = readings.loadedAfterPrevious as Awaited<ReturnType<typeof loadedModules>>
    expect(r.cacheRead, 'main\'s module cache read').toBe(true)
    expect(r.packageFilesInCache.length, 'files of electron-screenshots').toBeGreaterThan(0)
    expect(r.nativeInCache.filter((f) => /node-screenshots/i.test(f)).length, 'node-screenshots in the cache').toBe(1)
    expect(r.dllsRead, 'the files main\'s process has loaded, read from outside it').toBe(true)
    expect(r.nativeInDlls.filter((f) => /node-screenshots/i.test(f)).length, 'node-screenshots loaded by main\'s process').toBe(1)
  })

  test('D10 HELPER DIRECT: each picture at its physical size, matched to one of Electron\'s displays by bounds and scale', async () => {
    test.setTimeout(PRESS_TEST_MS)
    const folder = fs.mkdtempSync(path.join(OUT, 'capture-'))
    try {
      const run = await runHelper(['capture', '--out', folder])
      readings.directHelperMs = run.ms
      expect(run.code, `capture exited ${run.code}: ${run.stderr}`).toBe(0)
      const line = JSON.parse(run.stdout.trim()) as { displays: Array<{ file: string; left: number; top: number; width: number; height: number; scale: number; primary: boolean }> }
      readings.helperDisplays = line.displays
      const displays = await electronDisplays(ctx!.app)
      expect(line.displays.length).toBe(displays.length)
      for (const d of line.displays) {
        const buf = fs.readFileSync(path.join(folder, d.file))
        expect(buf.length, d.file).toBe(54 + d.width * d.height * 4)
        expect(buf.readInt32LE(18), `${d.file} width`).toBe(d.width)
        expect(buf.readInt32LE(22), `${d.file} height (positive: rows from the bottom)`).toBe(d.height)
        expect(buf.readUInt16LE(28), `${d.file} bits`).toBe(32)
        const match = displays.filter((e) => e.physical.x === d.left && e.physical.y === d.top && e.physical.width === d.width && e.physical.height === d.height)
        expect(match.length, `${d.file} at ${d.left},${d.top} ${d.width}x${d.height} matches one display: ${JSON.stringify(displays)}`).toBe(1)
        expect(Math.round(match[0].scaleFactor * 100), `${d.file} scale`).toBe(d.scale)
      }
    } finally {
      fs.rmSync(folder, { recursive: true, force: true })
    }
  })

  test('D11 SCALED PICTURE: in this Electron a picture made at 1.5 has no JPEG form, and its PNG at that scale is the whole picture', async () => {
    const r = await ctx!.app.evaluate(({ nativeImage }) => {
      const width = 6
      const height = 4
      const img = nativeImage.createFromBitmap(Buffer.alloc(width * height * 4, 255), { width, height, scaleFactor: 1.5 })
      const png = img.toPNG({ scaleFactor: 1.5 })
      return { empty: img.isEmpty(), jpegBytes: img.toJPEG(92).length, pngBytes: png.length, pngSize: nativeImage.createFromBuffer(png).getSize() }
    })
    readings.scaledPicture = r
    expect(r.empty).toBe(false)
    expect(r.jpegBytes, 'toJPEG gives nothing for a picture with no 1x form').toBe(0)
    expect(r.pngBytes).toBeGreaterThan(0)
    expect(r.pngSize).toEqual({ width: 6, height: 4 })
  })

  test('D12 MENU OUT OF THE PICTURE: the control\'s menu is seen in every picture, and with the page slowed 4 and 20 times the menu is in none', async () => {
    test.setTimeout(MENU_PARTS.length * RUNS * 2 * PRESS_TEST_MS + 60_000)
    // The app's window over every other, as it is when its user clicks its
    // menu. In run 45348436201 it was on top at D2 (overlay-mid-drag.png) but
    // a console window lay over the menu's box by D12 (every box showed that
    // window's log lines). The overlay still goes over it (overlay.ts:
    // 'screen-saver', moveTop).
    const win = await ctx!.app.browserWindow(ctx!.page)
    await win.evaluate((w) => { w.setAlwaysOnTop(true); w.moveTop() })
    const cpu = await pageCpuRate()
    const reads: MenuRead[] = []
    const slowing: SlowingReading[] = []
    try {
      for (const { rate: target, copy } of MENU_PARTS) {
        let rate: number = target
        let waitMs = OVERLAY_MS
        let frames = REFERENCE_FRAMES
        if (target !== 1) {
          const slowed = await readSlowing(target, cpu.set, OVERLAY_MS)
          slowing.push(slowed)
          rate = slowed.rate
          waitMs = slowed.waitMs
          frames = referenceFrames(slowed.factor)
        }
        for (let run = 1; run <= RUNS; run++) {
          for (const answerWith of ['rectangle', 'whole'] as const) {
            reads.push(await pressReadingMenu(`${copy ? 'control' : `x${target}`}-${answerWith}-${run}`, answerWith, rate, copy, cpu.set, waitMs, frames))
          }
        }
      }
    } finally {
      await cpu.set(1).catch(() => undefined)
      await win.evaluate((w) => w.setAlwaysOnTop(false)).catch(() => undefined)
      readings.menuCpuVia = cpu.via
      readings.menuSlowing = slowing
      readings.menuReads = reads
      console.log(`[snap-e2e] D12 ${JSON.stringify({ via: cpu.via, slowing, reads, overlayWaitFailure: readings.menuOverlayWaitFailure })}`)
    }
    expect(slowing.filter((s) => !s.reached).map(unreachedLine), 'the page slowed to at least 0.8 of each target, within 3 times the target').toEqual([])
    // A page picture that never settled or never repainted says so, ahead of the box reads it would spoil.
    expect(reads.filter((r) => !r.settled).map((r) => r.label), `every box's open page picture settled: two in a row agree within ${REFERENCE_TRIES} tries`).toEqual([])
    expect(reads.filter((r) => !r.repainted).map((r) => r.label), `every box's closed page picture repainted: it differs from the open one within ${REFERENCE_TRIES} tries (a page picture that never repainted, not the menu in a Snap)`).toEqual([])
    expect(reads.filter((r) => r.differing < MENU_MIN_PIXELS).map((r) => r.label), 'every box read: its two page pictures differ').toEqual([])
    expect(reads.filter((r) => !r.app).map((r) => r.label), 'every box shows the app, not another window').toEqual([])
    expect(reads.filter((r) => r.copy && !r.seen).map((r) => r.label), 'the control: the copy of the menu is seen').toEqual([])
    expect(reads.filter((r) => !r.copy && r.seen).map((r) => r.label), 'the menu is in no picture of the slowed page').toEqual([])
  })

  test('D13 AGENT TOOLS IN USE: the tab calls one canvas tool with its own credential, and the Agent tools page shows This computer on Agent Canvas alone', async () => {
    test.setTimeout(TAB_MS + 30_000)
    const page = ctx!.page
    // The stand-in's start on a terminal, and the file its --mcp-config names.
    const start = [...launches()].reverse().find((l) => l.stdinTty === true && Array.isArray(l.argv))
    const argv = (start?.argv ?? []) as string[]
    const at = argv.indexOf('--mcp-config')
    expect(at, `the tab's start names an --mcp-config: ${JSON.stringify(argv.filter((a) => !/token=/i.test(a)))}`).toBeGreaterThanOrEqual(0)
    const config = JSON.parse(fs.readFileSync(argv[at + 1], 'utf8')) as { mcpServers?: { conductor?: { type?: string; url?: string } } }
    const url = config.mcpServers?.conductor?.url
    expect(typeof url === 'string' && /\/sse\?cccSessionId=[^&]+&token=/.test(url), 'the conductor entry is the tool server\'s SSE URL with the tab\'s credential').toBe(true)
    const tabId = decodeURIComponent(new URL(url as string).searchParams.get('cccSessionId') ?? '')
    // The MCP SDK's own client, loaded here so its load can fail this test alone.
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js')
    const client = new Client({ name: 'snap-e2e-agent-tools', version: '0.0.0' })
    let called = false
    try {
      // The server listens on 127.0.0.1 alone (startMcpServer); the file names localhost.
      const target = new URL(url as string)
      if (target.hostname === 'localhost') target.hostname = '127.0.0.1'
      await client.connect(new SSEClientTransport(target))
      await client.callTool({ name: 'canvas_inbox', arguments: {} })
      called = true
    } finally {
      await client.close().catch(() => undefined)
      readings.agentTools = { tabIdLength: tabId.length, called }
    }
    // The page, opened from the rail: it reads the sessions using each tool when it opens.
    await page.locator('aside [data-tour="nav-vision"]').click()
    await expect(page.locator('[data-testid="page-tab"][data-page="vision"][aria-current="page"]')).toBeVisible({ timeout: TAB_MS })
    // Page v2 (2.1.3-beta.39): a chip is the machine's mark and its name, no
    // number; the count is in its title. A row nobody used shows none.
    const chips = (row: string) => page.locator(`[data-testid="tool-${row}-in-use"] [data-testid^="tool-${row}-machine-"]`)
    await expect(chips('canvas')).toHaveCount(1, { timeout: 15_000 })
    await expect(chips('canvas').first()).toHaveText('This computer')
    await expect(chips('canvas').first()).toHaveAttribute('title', 'This computer, 1 session')
    await expect(chips('vision')).toHaveCount(0)
    await expect(chips('codex-review')).toHaveCount(0)
    await expect(chips('claude-review')).toHaveCount(0)
    // A picture of the built page with a chip on it (the other pictures of the
    // page are of a fresh app, with nothing in use), the pointer off the rail so
    // its tooltip is not in it.
    const trayBox = await page.locator('[data-testid="mcp-tools"]').boundingBox()
    if (trayBox) {
      const innerHeight = await page.evaluate(() => window.innerHeight)
      await page.mouse.move(trayBox.x + trayBox.width / 2, Math.min(trayBox.y + trayBox.height + 60, innerHeight - 40))
      await page.waitForTimeout(250)
    }
    fs.mkdirSync(OUT, { recursive: true })
    await page.screenshot({ path: path.join(OUT, 'agent-tools-in-use.png') })
    readings.agentToolsChips = {
      canvas: await chips('canvas').allTextContents(),
      vision: await chips('vision').count(),
      codexReview: await chips('codex-review').count(),
      claudeReview: await chips('claude-review').count(),
    }
  })
})

// PART TWO (see the header): Snap into a Codex tab while Codex shows its
// warning count.

/** The Codex the job installed (its npm prefix), or '' off the job. */
const CODEX_PREFIX = process.env.SNAP_E2E_CODEX ? path.resolve(process.env.SNAP_E2E_CODEX) : ''
/** The Codex the test machine's readings used (P19; beta.17 C9). */
const CODEX_VERSION = '0.157.1'
const CODEX_LABEL = 'Snap Codex E2E'
const CODEX_FAKE_KEY = 'sk-e2e-fake-key-not-real'
/** Everything but loopback goes nowhere (as codex-real-launch.spec.ts). */
const DEAD_PROXY = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }
/** See the header. */
const CODEX_START_MS = 120_000
const CODEX_TURN_MS = 20_000
/** How far each C2 and C3 run moves its picture (DIP): C2's drag starts this
 *  much further right a run, C3 moves the app's window this much further
 *  right a run. Without it two presses could picture the same screen: in run
 *  45582381926 C2 run 3's picture was C2 run 2's byte for byte, and C3 run
 *  2's was C3 run 1's (Codex numbers each message's image [Image #1], so its
 *  screen after each turn is the same). */
const PICTURE_STEP = 16
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** One request probe P11's stand-in saw (its onEvent; a body is never kept),
 *  each picture it carried named by its SHA-256. */
type StandInEvent = {
  ev: string; t: number; id: number; path?: string; kind?: string; tools?: number; stream?: boolean; model?: string | null
  images?: Array<{ way?: string; sha256?: string; rgbaSha256?: string; rgbSha256?: string; pixelsUnread?: string; kind?: string; bytes?: number; width?: number | null; height?: number | null }>
}
/** A PNG named by its decoded pixels (helper/probes/png-rgba.cjs), as the
 *  model stand-in names one: ADR-032's proof compares pixels, exactly. */
const { pngPixelHashes } = createRequire(__filename)('../../helper/probes/png-rgba.cjs') as { pngPixelHashes: (b: Buffer) => { rgbaSha256?: string; rgbSha256?: string; unread?: string } }
type StandIn = { listen: () => Promise<number>; close: () => Promise<void> }
const { createModelStandIn } = createRequire(__filename)('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: StandInEvent) => void }) => StandIn }
const standInEvents: StandInEvent[] = []
let codexSid = ''
/** The Codex tab's account folder, its Codex home (realmDirOf), set at each
 *  launch: where Codex keeps its own logs (saveCodexLogs). */
let codexRealm = ''
let codexLogSaves = 0

/** The npm shim the job's install made. */
const codexShim = () => path.join(CODEX_PREFIX, 'codex.cmd')

/** The account folder's config: the model stand-in on loopback with no
 *  retries, the project trusted, and P19's tool server that cannot start.
 *  No model: the app names the one its config chose (`-m`). */
function codexConfigToml(port: number, projectDir: string): string {
  return [
    '# snap-e2e (plan 2.1.3-beta.18, 7.5): TEST HARNESS ONLY, a throwaway Codex home. The model is the loopback stand-in; no network.',
    'model_provider = "snape2e"',
    '',
    '[model_providers.snape2e]',
    'name = "snap-e2e model stand-in (loopback test harness)"',
    `base_url = "http://127.0.0.1:${port}/v1"`,
    'wire_api = "responses"',
    'request_max_retries = 0',
    'stream_max_retries = 0',
    '',
    `[projects.'${projectDir}']`,
    'trust_level = "trusted"',
    '',
    // P19's warning launch (p19-scenarios.json): a tool server whose program is not there.
    '[mcp_servers.snape2eprobe]',
    `command = '${path.join(projectDir, 'snap-e2e-no-such-program')}'`,
    '',
  ].join('\n')
}

/** The job's Codex run once outside the app on the account's folder (the
 *  made-up key's sign-in, its check), as codex-real-launch.spec.ts runs it: no
 *  Codex or OpenAI variable of the runner's, the spec's home, the dead proxy,
 *  and through cmd.exe, since the shim is a .cmd. */
function runCodexCli(dataDir: string, realm: string, args: string[], input?: string) {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || /^(OPENAI_|CODEX_)/i.test(k)) continue
    env[k] = v
  }
  const home = isolatedHomeDir(dataDir)
  fs.mkdirSync(home, { recursive: true })
  Object.assign(env, { USERPROFILE: home, HOME: home, CODEX_HOME: realm, ...DEAD_PROXY })
  const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
  return spawnSync(shell, ['/d', '/s', '/c', `""${codexShim()}" ${args.join(' ')}"`], { env, input, encoding: 'utf8', timeout: 60_000, windowsHide: true, windowsVerbatimArguments: true })
}

/** The Codex tab's screen as one text, each row's end trimmed. */
const codexScreen = async (): Promise<string> => (await terminalRows(ctx!.page)).map((r) => r.replace(/\s+$/, '')).join('\n')
/** Codex's composer and its footer on the screen's last rows that are not
 *  blank: the footer by its shape (the 9.2 rules' FOOTER: the app launches
 *  Codex with its config's model, `-m gpt-6-astra` in run 45578961836, so the
 *  footer does not carry the account config's model), the composer row (the
 *  prompt sign) right above it; and Codex's warning count under the footer
 *  (P19's recorded hint row: the warning sign, "1 warning . f2 to view"), or
 *  null. */
function codexRest(screen: string): { atRest: boolean; count: number | null } {
  const shown = screen.split('\n').filter((l) => l.trim() !== '')
  let footer = -1
  for (let i = shown.length - 1; i >= 0 && footer < 0; i--) if (FOOTER.test(shown[i])) footer = i
  if (footer < 1) return { atRest: false, count: null }
  const m = /\u26a0 (\d+) warnings?\b/.exec(shown.slice(footer + 1).join('\n'))
  return { atRest: /^ ?\u203a(?: |$)/.test(shown[footer - 1]), count: m ? Number(m[1]) : null }
}
const warningCount = (screen: string): number | null => codexRest(screen).count
const atRestWithCount = (screen: string) => { const r = codexRest(screen); return r.atRest && r.count !== null }

/** Every request Codex has sent its model (the stand-in's Responses route).
 *  Each is counted, whatever it carries: in run 45580311269 the one request a
 *  press made was the turn ("[Image #1]", the sentence, and the stand-in's
 *  "ok" on Codex's screen), and it carried no tools, so P19's note that a
 *  turn carries Codex's tools and a second request after it does not, made
 *  on P19's own launch, does not describe the app's. */
const codexTurns = () => standInEvents.filter((e) => e.ev === 'request' && e.path === '/v1/responses' && e.kind !== 'not-found')
/** The pictures pressed into the Codex tab so far, in order: since
 *  2.1.3-beta.21 (ADR-032) each by the hash of the decoded pixels of the PNG
 *  the app left on the clipboard (Codex re-encodes what it reads there). */
const codexSent: string[] = []
/** How a turn names a picture: its decoded pixels' hash when it is a PNG
 *  (the clipboard route), else its SHA-256 (until 2.1.3-beta.22 the path
 *  route's JPEG). */
const turnPicture = (i: NonNullable<StandInEvent['images']>[number]): string => i.rgbaSha256 ?? i.sha256 ?? `${i.way ?? 'unknown'} (not inline)`

/** Before a press into the Codex tab: Codex at rest, its warning count 1, on
 *  two reads 300 ms apart (a press made while the count shows). */
async function expectCodexAtRestWithCount(): Promise<void> {
  const read = async () => { const s = await codexScreen(); return atRestWithCount(s) && warningCount(s) === 1 }
  const twice = async () => { if (!(await read())) return false; await sleep(300); return read() }
  await expect.poll(twice, { timeout: CODEX_TURN_MS, intervals: [250] }).toBe(true)
}

/** Codex's own sign that a turn runs: "esc to interrupt" on its status row
 *  (src/shared/codex-screen.ts BUSY_RE, read from the real TUIs). */
const CODEX_TURN_RUNNING_RE = /esc to interrupt/i

/** The press's turn at the stand-in, waited for once main has logged the
 *  paste sent (see the header, THE FIRST TURN). A later turn reaches the
 *  stand-in within CODEX_TURN_MS of the wait's start, as always. The
 *  conversation's first turn, the one with no turn at the stand-in before it
 *  (turnsBefore 0), must show its turn running within CODEX_START_MS of the
 *  wait's start, and once it does, reach the stand-in within CODEX_TURN_MS of
 *  that: a bound on the one failure seen, run 48623025819's. Readings:
 *  codexWaitToRunningMs when the running row was seen first, then
 *  codexWaitToTurnMs. */
async function expectCodexTurn(turnsBefore: number): Promise<void> {
  const firstTurn = turnsBefore === 0
  const waitFrom = performance.now()
  let runningAt: number | null = null
  for (;;) {
    if (codexTurns().length > turnsBefore) break
    const now = performance.now()
    if (runningAt === null && CODEX_TURN_RUNNING_RE.test(await codexScreen().catch(() => ''))) {
      runningAt = now
      push('codexWaitToRunningMs', Math.round(now - waitFrom))
    }
    const deadline = !firstTurn ? waitFrom + CODEX_TURN_MS : runningAt === null ? waitFrom + CODEX_START_MS : runningAt + CODEX_TURN_MS
    if (now >= deadline) break
    await sleep(100)
  }
  const waited = Math.round(performance.now() - waitFrom)
  const running = runningAt === null ? 'Codex never showed a turn running' : `Codex showed the turn running ${Math.round(runningAt - waitFrom)} ms into the wait`
  expect(codexTurns().length, `no turn at the stand-in ${waited} ms after the test began to wait for it, once main had logged the paste sent (${firstTurn ? 'the conversation\'s first turn' : 'a later turn'}); ${running}`).toBeGreaterThan(turnsBefore)
  push('codexWaitToTurnMs', waited)
}

/** A Codex press's test bound: PRESS_TEST_MS and twice CODEX_TURN_MS, and,
 *  for the conversation's first turn (no turn at the stand-in yet), the
 *  CODEX_START_MS and CODEX_TURN_MS that expectCodexTurn may wait for it. */
const codexPressTestMs = (): number => PRESS_TEST_MS + 2 * CODEX_TURN_MS + (codexTurns().length === 0 ? CODEX_START_MS + CODEX_TURN_MS : 0)

/** Codex's own logs, copied beside the readings into `codex-logs-<tag>/`,
 *  each file up to 64 MB: its log database (logs_<n>.sqlite, with its -wal
 *  and -shm), where 0.157.1 writes its TUI's and its app server's lines down
 *  to TRACE, each timed; and every file of its home's log/ folder (in run
 *  48649295652 only codex-login.log: 0.157.1 writes no codex-tui.log by
 *  default). What Codex did between taking a prompt and starting its turn is
 *  in these only. Never throws: what it could not copy is in its answer. */
function saveCodexLogs(tag: string): { dir: string; files: Array<{ name: string; bytes: number }>; errors: string[] } {
  const dir = path.join(OUT, `codex-logs-${tag}`)
  const files: Array<{ name: string; bytes: number }> = []
  const errors: string[] = []
  if (!codexRealm) return { dir: path.relative(OUT, dir), files, errors: ['no Codex home recorded'] }
  const copy = (from: string, name: string) => {
    try {
      const st = fs.statSync(from)
      if (!st.isFile()) return
      if (st.size > 64 * 1024 * 1024) { errors.push(`${name}: ${st.size} bytes, not copied`); return }
      fs.mkdirSync(dir, { recursive: true })
      fs.copyFileSync(from, path.join(dir, name))
      files.push({ name, bytes: st.size })
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`)
    }
  }
  const list = (d: string): string[] => { try { return fs.readdirSync(d) } catch (e) { errors.push(`${d}: ${(e as Error).message}`); return [] } }
  for (const name of list(path.join(codexRealm, 'log'))) copy(path.join(codexRealm, 'log', name), `log-${name}`)
  for (const name of list(codexRealm).filter((n) => /^logs_\d+\.sqlite(?:-wal|-shm)?$/.test(n))) copy(path.join(codexRealm, name), name)
  return { dir: path.relative(OUT, dir), files, errors }
}

/** After a press into the Codex tab: the one JPEG it saved (its size, not all
 *  black); one new-engine line; main's one line saying Codex's clipboard
 *  paste pasted and sent it (since 2.1.3-beta.21, ADR-032: the picture on the
 *  clipboard, Codex's own paste key, no path); the picture the app left on
 *  the clipboard at that size, its decoded pixels none of an earlier
 *  press's; and exactly one new turn at the stand-in, whose pictures are
 *  every picture pressed so far, in order, each once, the newest that
 *  picture by its decoded pixels (Codex sends the whole conversation each
 *  turn). Then Codex back at rest with its count, and still that one turn. */
async function expectSentToCodex(before: string[], turnsBefore: number, answeredAt: number, width: number, height: number, from: Mark, linePattern: RegExp): Promise<void> {
  await expect.poll(() => jpegs().filter((f) => !before.includes(f)).length, { timeout: OVERLAY_MS, intervals: [50] }).toBe(1)
  push('codexEnterToFileMs', Math.round(performance.now() - answeredAt))
  const savedAt = performance.now()
  const name = jpegs().find((f) => !before.includes(f))!
  const file = path.join(shotsDir(), name)
  const info = await jpegInfo(ctx!.app, file)
  expect(info.empty, name).toBe(false)
  expect({ width: info.width, height: info.height }, name).toEqual({ width, height })
  expect(info.lit, `${name}: pixels not near black, of ${info.pixels}`).toBeGreaterThan(info.pixels / 100)
  await expect.poll(() => snapLines(from).length, { timeout: CANCEL_MS }).toBe(1)
  expect(snapLines(from)[0]).toMatch(linePattern)
  try {
    await expect.poll(() => linesSince(from, '[codex-paste]').length, { timeout: CODEX_TURN_MS, intervals: [100] }).toBe(1)
    expect(linesSince(from, '[codex-paste]')[0]).toMatch(new RegExp(`^\\[codex-paste\\] ${codexSid}: the clipboard's image pasted and sent; `))
    expect(linesSince(from, '[codex-image]'), 'no path pasted').toEqual([])
    // The picture the app left on the clipboard (plan Q1), kept beside the
    // JPEG as the reference: the pixels Codex was given.
    const png = await clipboardPng(ctx!.app)
    expect(png, 'a picture on the clipboard').not.toBeNull()
    expect(pngSize(png!), 'the clipboard picture is the press\'s').toEqual({ width, height })
    fs.writeFileSync(path.join(OUT, `${name}.clipboard.png`), png!)
    const ref = pngPixelHashes(png!)
    expect(ref.unread, 'the clipboard picture decodes').toBeUndefined()
    // Each press's picture is made to differ from every earlier one (C2's
    // drag and C3's window move 16 DIP a run), so a turn that sent an earlier
    // press's picture again cannot pass as this one's.
    expect(codexSent, 'this press\'s picture differs from every earlier press\'s').not.toContain(ref.rgbaSha256)
    codexSent.push(ref.rgbaSha256!)
    await expectCodexTurn(turnsBefore)
    push('codexFileToTurnMs', Math.round(performance.now() - savedAt))
    const turn = codexTurns()[turnsBefore]
    expect((turn.images ?? []).map(turnPicture), 'the turn\'s pictures: every picture pressed so far, in order, each once, by its pixels').toEqual(codexSent)
    const turnAt = performance.now()
    await expectCodexAtRestWithCount()
    push('codexTurnToRestMs', Math.round(performance.now() - turnAt))
    expect(codexTurns().length, 'one turn for the press').toBe(turnsBefore + 1)
  } catch (err) {
    readings.codexAtFailure = {
      screen: (await codexScreen().catch((e: Error) => `unread: ${e.message}`)).split('\n').filter((l) => l.trim()),
      lines: mainLines.slice(from.console).filter((l) => /codex|snap/i.test(l)).slice(-40),
      sent: codexSent,
      // Codex's own logs at the failure (THE FIRST TURN in the header).
      logs: saveCodexLogs(`at-failure-${++codexLogSaves}`),
    }
    throw err
  }
}

test.describe('Snap into a Codex tab on Windows while Codex shows its warning count', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'Snap on Windows: the runner is Windows')
  test.skip(!HELPER, 'the snap-e2e job only (ci.yml): it needs SNAP_E2E_HELPER and SNAP_E2E_CODEX, the helper that job built and the Codex it installed')

  let standIn: StandIn | undefined
  let projectDir = ''

  test.beforeAll(async () => {
    // Part one's app is closed: if this hook fails before its own launch, the
    // afterAll below closes nothing rather than a stale process id.
    ctx = undefined
    test.setTimeout(LAUNCH_MS + 130_000)
    fs.mkdirSync(OUT, { recursive: true })
    // In the job this part runs or fails: it is never skipped there.
    expect(CODEX_PREFIX, 'SNAP_E2E_CODEX names the Codex the job installed').not.toBe('')
    expect(fs.existsSync(codexShim()), `no Codex at ${codexShim()}`).toBe(true)
    standIn = createModelStandIn({ onEvent: (e) => { standInEvents.push(e) } })
    const port = await standIn.listen()
    const started = performance.now()
    ctx = await launchIsolatedApp({
      seedExtra: (dataDir) => {
        chooseSnap(dataDir, 'new')
        seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
        projectDir = path.join(dataDir, 'codex-project')
        fs.mkdirSync(projectDir, { recursive: true })
        const realm = realmDirOf(dataDir)
        codexRealm = realm
        fs.writeFileSync(path.join(realm, 'config.toml'), codexConfigToml(port, projectDir))
        const login = runCodexCli(dataDir, realm, ['login', '--with-api-key'], `${CODEX_FAKE_KEY}\n`)
        if (login.status !== 0) throw new Error(`the made-up key's sign-in failed (exit ${login.status}): ${login.stderr}`)
        const status = runCodexCli(dataDir, realm, ['login', 'status'])
        if (!/Logged in using an API key/.test(`${status.stdout}${status.stderr}`)) throw new Error(`the account folder is not signed in with the made-up key: ${status.stdout}${status.stderr}`)
      },
      env: (dataDir) => ({
        PATH: [CODEX_PREFIX, ...pathWithoutCodex(process.env.PATH ?? '')].join(path.delimiter),
        // "Sign-in already on this computer": an empty folder of the spec's.
        CODEX_HOME: (() => { const d = path.join(dataDir, 'codex-home'); fs.mkdirSync(d, { recursive: true }); return d })(),
        CCC_E2E_SNAP_HELPER: HELPER,
        // 2.1.3-beta.32: a Snap writes no file; this CI test switch has it also write the one these checks read.
        CCC_E2E_SNAP_FILE: '1',
        ...DEAD_PROXY,
        ...coldPowerShellEnv(dataDir),
      }),
    })
    readings.codexLaunchMs = Math.round(performance.now() - started)
    ctx.app.on('console', (m) => { mainLines.push(withoutFields(m.text())) })
    readings.codexAppWindow = await placeAppWindow()
  })

  test.afterAll(async () => {
    test.setTimeout(120_000)
    readings.codexRequests = standInEvents.filter((e) => e.ev === 'request').map(({ id, t, path: p, kind, tools, stream, model, images }) => ({ id, t, path: p, kind, tools, stream, model, images }))
    // Codex's own logs of the whole part, to compare a failure's with.
    readings.codexLogs = saveCodexLogs('part-two')
    const out = Object.fromEntries(Object.entries(readings).filter(([k]) => k.startsWith('codex')))
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'codex-readings.json'), JSON.stringify(out, null, 2))
    console.log(`[snap-e2e] codex readings ${JSON.stringify(out)}`)
    await closeIsolatedApp(ctx)
    ctx = undefined
    await standIn?.close()
  })

  test('C1 START: a Codex 0.157.1 tab on the stand-in, with a tool server that cannot start, shows Codex\'s warning count and the Snap button', async () => {
    test.setTimeout(CODEX_START_MS + 60_000)
    const page = ctx!.page
    const discovered = await page.evaluate(async () => {
      const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
      return api.providerAccounts.discover('codex')
    }) as { ok: boolean; installation?: Record<string, unknown> }
    readings.codexDiscovery = discovered.installation
      ? { state: discovered.installation.discoveryState, version: discovered.installation.version, compatibility: discovered.installation.compatibility }
      : discovered
    expect(discovered.installation, JSON.stringify(discovered)).toMatchObject({ discoveryState: 'found', version: CODEX_VERSION })
    const started = performance.now()
    await createCodexConfig(page, { label: CODEX_LABEL, dir: projectDir })
    await openSession(page, CODEX_LABEL)
    codexSid = await activeSessionId(page)
    await expect(snapButton()).toBeVisible({ timeout: TAB_MS })
    // Codex's first screens, each answered once by the 9.2 rules, then its
    // composer, footer and warning count on two reads 300 ms apart.
    const answered: FirstScreenAnswer[] = []
    let shown = false
    try {
      const deadline = Date.now() + CODEX_START_MS
      while (Date.now() < deadline) {
        const next = nextFirstScreen(await terminalRows(page), answered)
        if (next.act === 'answer') {
          answered.push({ kind: next.kind, screen: await answerFirstScreen(page, codexSid, next.kind) })
          continue
        }
        if (atRestWithCount(await codexScreen())) {
          await sleep(300)
          if (atRestWithCount(await codexScreen())) { shown = true; break }
        }
        await sleep(250)
      }
    } finally {
      readings.codexStartMs = Math.round(performance.now() - started)
      readings.codexFirstScreens = answered.map((a) => a.kind)
      readings.codexScreenAtStart = (await codexScreen().catch((e: Error) => `unread: ${e.message}`)).split('\n').filter((l) => l.trim())
      readings.codexMainLines = mainLines.filter((l) => /codex/i.test(l)).slice(-60)
    }
    const screen = await codexScreen()
    expect(shown, `no composer, footer and warning count within ${CODEX_START_MS} ms; the screen:\n${screen}`).toBe(true)
    expect(warningCount(screen), `the warning count is the one tool server's; the screen:\n${screen}`).toBe(1)
  })

  for (let run = 1; run <= RUNS; run++) {
    test(`C2 RECTANGLE run ${run}: a 200 by 120 DIP drag and Enter while Codex shows its warning count go to Codex as one turn carrying the picture`, async () => {
      test.setTimeout(codexPressTestMs())
      await expectCodexAtRestWithCount()
      const before = jpegs()
      const turnsBefore = codexTurns().length
      const { overlay, display, start, from } = await pressNew({ prefix: 'codex' })
      // A picture of its own each run (PICTURE_STEP). pressNew's fit check
      // leaves the room: the drag, at most 32 DIP further right, ends at
      // 272 DIP of the window's 1024 DIP on the runner's display.
      const at = { x: start.x + (run - 1) * PICTURE_STEP, y: start.y }
      push('codexDragX', at.x)
      const { width, height } = rectangleSize(at, DRAG, display.scaleFactor)
      await overlay.mouse.move(at.x, at.y)
      await overlay.mouse.down()
      await overlay.mouse.move(at.x + DRAG.width / 2, at.y + DRAG.height / 2, { steps: 4 })
      await overlay.mouse.move(at.x + DRAG.width, at.y + DRAG.height, { steps: 4 })
      await overlay.mouse.up()
      const answeredAt = performance.now()
      await answer(overlay, () => overlay.keyboard.press('Enter'))
      await expectOverlayGone()
      await expectSentToCodex(before, turnsBefore, answeredAt, width, height, from, /^\[snap\] new engine: a rectangle of display \d+, /)
    })
  }

  for (let run = 1; run <= RUNS; run++) {
    test(`C3 WHOLE SCREEN run ${run}: the whole screen while Codex shows its warning count goes to Codex as one turn carrying the picture`, async () => {
      test.setTimeout(codexPressTestMs())
      // A picture of its own each run (PICTURE_STEP): the app's window moved
      // right, then Codex read at rest with its count, so the press is still
      // made while the count shows; the window goes back once the turn is read.
      const moved = await placeAppWindow((run - 1) * PICTURE_STEP)
      readings.codexWholeScreenWindow = [...((readings.codexWholeScreenWindow as unknown[] | undefined) ?? []), moved]
      await expectCodexAtRestWithCount()
      const before = jpegs()
      const turnsBefore = codexTurns().length
      const { overlay, display, from } = await pressNew({ prefix: 'codex' })
      const { width, height } = wholeScreenSize(display)
      const answeredAt = performance.now()
      await answer(overlay, () => overlay.getByRole('button', { name: 'Whole screen' }).click())
      await expectOverlayGone()
      await expectSentToCodex(before, turnsBefore, answeredAt, width, height, from, /^\[snap\] new engine: the whole screen of display \d+, /)
      await placeAppWindow()
    })
  }
})

// ===== PART THREE (plan 2.1.3-beta.21 phase 2, 2.1.7, 2.2 and 2.3; ADR-032) =====
// The clipboard route's probes and its load proof, each run only when the
// dispatch names it (the snap_e2e_paste input, SNAP_E2E_PASTE): `probe` runs
// PW2 and PW1; `gate` runs C2 on the clipboard route, and C4, under the load
// grader (until 2.1.3-beta.22 also C2 on the path route behind the test
// switch, its control, which went with the route: ADR-032).
// Real Claude Code 2.1.332 (SNAP_E2E_CLAUDE,
// installed by the job from its platform package with scripts off) and Codex
// 0.157.1 (SNAP_E2E_CODEX) run against probe P11's model stand-in, which
// names each PNG a turn carries by its decoded pixels (png-rgba.cjs).
//
// DECISION LINES, fixed before measuring.
//   PW2: one Electron 44 clipboard.write() with one item holding image/png
//     (the app's writer, src/main/paste/clipboard-writer.ts), then a Win32
//     format list of the clipboard (EnumClipboardFormats) and WinForms
//     Clipboard.GetImage() (Claude Code's read). Recorded: whether CF_DIB and
//     the registered PNG format are there together, and what GetImage reads.
//     Both CLIs reading the result is PW1's.
//   PW1: in a Codex 0.157.1 tab and a Claude Code 2.1.332 tab (the bundled
//     ConPTY), at 0, 1, 2 and 3 busy processes: a picture written by
//     Electron, then ESC v and then Ctrl+V into the CLI (pty:write, as xterm
//     would type them); the time from the key to a new "[Image #N]" on the
//     tab's screen (bound 15 s), then a sentence and Enter, and whether the
//     turn carries the same picture by its decoded pixels. THE WAITS: the
//     clipboard paste's placeholder wait (session-input
//     CLIPBOARD_PLACEHOLDER_WAIT_MS) is set to PW1's worst time to the
//     placeholder at 3 busy processes, over both CLIs, for the key the app
//     sends on Windows (ESC v), times 2 (THE FACTOR), at most 10 s, fixed in
//     code before the gate is dispatched. A CLI that shows no placeholder for
//     ESC v at 3 busy processes is diagnosed and the owner told; the path
//     does not come back.
//     READ, both runs that measured Claude Code. Run 46128029706 (the app on
//     a fresh, empty PowerShell module analysis cache, beta.20's D1
//     condition): Claude Code 2.1.332, for ESC v, showed no placeholder
//     within the 15 s bound at 0, 1, 2 and 3 busy processes (4 of 4); the
//     one placeholder seen, 13.7 s into the grade 1 Ctrl+V row, is most
//     likely that grade's ESC v read ending late (Claude Code ignores Ctrl+V
//     on Windows, run 46128921672); Codex 0.157.1 31 to 120 ms. Run
//     46128921672 (a warm PowerShell cache): Claude Code 926, 914, 1030 and
//     1250 ms after ESC v at 0 to 3 busy processes, no placeholder for Ctrl+V
//     on Windows; Codex 31 to 76 ms after either key; every turn carried the
//     picture by its decoded pixels. PW2 (the same runs and runs 46126339163,
//     46127035163): one write left PNG, CF_DIBV5, CF_BITMAP and CF_DIB, and
//     GetImage read it. The gate ran with a wait of 2 x 1250 ms = 2.5 s, from
//     the warm run alone. Review round 1 (R1-1) applied the rule to every PW1
//     reading: the cold run's worst case is over 15 s, twice that is over the
//     cap, so the wait is the cap, 10 s. The gate's clipboard-route presses
//     stand at 10 s: the poll stops at the placeholder, and every one of them
//     showed it within 2.5 s.
//   GATE (one job, the Windows runner, --retries=0): the load grader at 0,
//     1, 2 and 3 busy processes (node, normal priority), each early and late
//     (GRADES), each count running BUSY_SETTLE_MS before its press (gate run
//     46129823039 started them at the press, and every path-route press
//     there pasted and sent, the paste meeting 61 to 75% total CPU). Until
//     2.1.3-beta.22 the gate also ran C2 on the path route behind the test
//     switch, in its own app and serial group, as its control: each press a
//     reading, then one assertion that at 3 busy processes at least one press
//     reached Codex as text (run 46199316931 read it so). It went with the
//     route. C2 on
//     the clipboard route (its own app and group): every press asserted, as
//     part two's C2 is. C4, Claude Code Snap on the clipboard route (its own
//     app and group): every press asserted, its turn carrying the picture by
//     its decoded pixels. A red on the clipboard route, or in C4, is
//     diagnosed, never retried. C2's bounds are beta.20's (PRESS_TEST_MS,
//     CODEX_TURN_MS); C4's are PRESS_TEST_MS plus 2 times CLAUDE_TURN_MS,
//     never raised. The CPU is read through every group (typeperf, once a
//     second) for the diagnosis.
//   CLAUDE CODE'S OWN READ, ON A WARM POWERSHELL CACHE: Claude Code reads the
//     clipboard by Windows PowerShell 5.1 (WinForms Clipboard.GetImage). In
//     probe run 46128029706, with the app on a fresh, empty module analysis
//     cache (coldPowerShellEnv, beta.20's D1 condition for the first app), it
//     took the key ("Pasting..." in its footer), and for ESC v its read
//     showed no placeholder within the 15 s bound at 0, 1, 2 and 3 busy
//     processes (4 of 4); the one placeholder seen, 13.7 s into the grade 1
//     Ctrl+V row, is most likely that grade's ESC v read ending late (Claude
//     Code ignores Ctrl+V on Windows, run 46128921672). A cold cmdlet lookup
//     took 21.6 to 27.4 s on this runner
//     (46040073797). A user's computer keeps that cache, so Claude Code's PW1
//     and C4 run on the runner's own cache, warmed first by the same command
//     (warmClaudeClipboardRead); the Codex groups keep beta.20's cold cache
//     (Codex reads the clipboard without PowerShell). This condition was
//     added after run 46128029706 measured, and it sets no wait: the app's
//     wait follows every PW1 reading, the cold run's included (R1-1 above).

const PASTE = process.env.SNAP_E2E_PASTE ?? ''
/** The folder holding the job's Claude Code 2.1.332 (claude.exe), or ''. */
const CLAUDE_DIR = process.env.SNAP_E2E_CLAUDE ? path.resolve(process.env.SNAP_E2E_CLAUDE) : ''
const CLAUDE_VERSION_UNDER_TEST = '2.1.332'
/** Fixed before PW1 runs (plan 2.3). */
const CLAUDE_TURN_MS = 20_000
/** PW1's bound on one key's placeholder (a measurement, not a wait the app keeps). */
const PW1_PLACEHOLDER_BOUND_MS = 15_000
/** The load grader, each count early and late. */
const GRADES = [0, 1, 2, 3, 3, 2, 1, 0] as const
/** How long each count of busy processes runs before its press, so the press
 *  meets a steady load, not the processes' start. Gate run 46129823039
 *  started them at the press: the paste met 61 to 75% total CPU at 3 busy
 *  processes (94% only after it), where run 46084512071's path-route
 *  failures met 86 to 94%. The same for every group, the clipboard route's
 *  and Claude Code's included. */
const BUSY_SETTLE_MS = 5_000
const PASTE_OUT = path.join(OUT, 'paste')
const CLAUDE_FAKE_KEY = 'sk-ant-e2e-fake-key-not-real-0000000000'
const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const CTRL_V_KEY = '\u0016'
const IMAGE_RE = /\[Image #\d{1,3}\]/g

/** A minimal environment for a process this part starts (never the runner's whole one). */
const minimalEnv = (extra: Record<string, string> = {}): Record<string, string> => ({
  SystemRoot: SYSTEM_ROOT, windir: SYSTEM_ROOT, PATH: path.join(SYSTEM_ROOT, 'System32'), ...extra,
})

/** `count` busy processes (node, normal priority), until stopped. */
function busy(count: number): () => number {
  const kids = Array.from({ length: count }, () => spawn(process.execPath, ['-e', 'for(;;){}'], { windowsHide: true, stdio: 'ignore', env: minimalEnv() }))
  return () => { let k = 0; for (const c of kids) { try { if (c.kill()) k++ } catch { /* gone */ } } return k }
}

/** The CPU read once a second into a CSV until stopped (typeperf). */
function cpuSampler(name: string): () => void {
  fs.mkdirSync(PASTE_OUT, { recursive: true })
  const child = spawn(path.join(SYSTEM_ROOT, 'System32', 'typeperf.exe'), ['\\Processor(_Total)\\% Processor Time', '\\System\\Processor Queue Length', '-si', '1', '-f', 'CSV', '-o', path.join(PASTE_OUT, `${name}-cpu.csv`), '-y'], { windowsHide: true, stdio: 'ignore', env: minimalEnv() })
  return () => { try { child.kill() } catch { /* gone */ } }
}

/** Run a PowerShell script (Windows PowerShell 5.1, -Sta) with a minimal
 *  environment; answers spawnSync's outcome whole: a run that timed out
 *  (error ETIMEDOUT) or could not be started (ENOENT, say) does not throw, so
 *  a caller that must tell those from a slow or a fast run reads its status,
 *  signal and error here (the warm-up before the app starts). `profile`: with
 *  the profile files, as the app's own Windows PowerShells run (no
 *  -NoProfile). `runnerEnv`: in the runner's own environment, whole
 *  (process.env itself, not a spread of it: e2e-isolated-env.test.ts bans the
 *  spread, for Electron launches), rather than the minimal one: the warm-up,
 *  which sets no PSModuleAnalysisCachePath. */
function powershellRun(script: string, opts: { profile?: boolean; runnerEnv?: boolean } = {}): SpawnSyncReturns<string> {
  const temp = path.join(PASTE_OUT, 'ps-temp')
  fs.mkdirSync(temp, { recursive: true })
  return spawnSync(path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [...(opts.profile ? [] : ['-NoProfile']), '-NonInteractive', '-Sta', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    encoding: 'utf8', timeout: POWERSHELL_RUN_BOUND_MS, windowsHide: true,
    env: opts.runnerEnv ? process.env : minimalEnv({ TEMP: temp, TMP: temp, PSModulePath: path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') }),
  })
}

/** What a run of powershellRun printed: its output, then its errors. */
function powershellOutput(r: SpawnSyncReturns<string>): string {
  return `${r.stdout ?? ''}${r.stderr ? ` [stderr] ${r.stderr}` : ''}`.trim()
}

/** Run a PowerShell script as powershellRun does; answers its output. */
function powershell(script: string, opts: { profile?: boolean; runnerEnv?: boolean } = {}): string {
  return powershellOutput(powershellRun(script, opts))
}

/** PW2's Win32 reading of the clipboard: its formats, and what GetImage reads. */
function win32ClipboardReading(): { formats: string; getImage: string } {
  const formats = powershell([
    'Add-Type -TypeDefinition @"',
    'using System; using System.Runtime.InteropServices; using System.Text;',
    'public static class Clip {',
    '  [DllImport("user32.dll")] public static extern bool OpenClipboard(IntPtr h);',
    '  [DllImport("user32.dll")] public static extern bool CloseClipboard();',
    '  [DllImport("user32.dll")] public static extern uint EnumClipboardFormats(uint f);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClipboardFormatName(uint f, StringBuilder s, int n);',
    '}',
    '"@',
    '$out = @()',
    'if ([Clip]::OpenClipboard([IntPtr]::Zero)) { try { $f = 0; while (($f = [Clip]::EnumClipboardFormats($f)) -ne 0) { $sb = New-Object System.Text.StringBuilder 256; $n = [Clip]::GetClipboardFormatName($f, $sb, 256); $out += ("{0}={1}" -f $f, $(if ($n -gt 0) { $sb.ToString() } else { "" })) } } finally { [void][Clip]::CloseClipboard() } } else { $out += "not opened" }',
    '$out -join ","',
  ].join('\n'))
  const getImage = powershell('Add-Type -AssemblyName System.Windows.Forms; $i = [System.Windows.Forms.Clipboard]::GetImage(); if ($i) { "{0}x{1} {2}" -f $i.Width, $i.Height, $i.PixelFormat } else { "none" }')
  return { formats, getImage }
}

/** Write a picture onto the clipboard in main as the app's writer does (one
 *  clipboard.write of one image/png item): a 320 by 200 pattern of its own
 *  for `seed`, opaque. Answers the PNG read back (the reference). */
async function writePicture(app: ElectronApplication, seed: number): Promise<Buffer> {
  await app.evaluate(async ({ clipboard, nativeImage, ClipboardItem }, k) => {
    const width = 320
    const height = 200
    const bgra = Buffer.alloc(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      bgra[i] = (x * 3 + k * 41) & 0xff; bgra[i + 1] = (y * 5 + k * 17) & 0xff; bgra[i + 2] = ((x ^ y) + k * 29) & 0xff; bgra[i + 3] = 255
    }
    const png = nativeImage.createFromBitmap(bgra, { width, height }).toPNG()
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
  }, seed)
  const back = await clipboardPng(app)
  if (!back) throw new Error('no picture on the clipboard after the write')
  return back
}

/** How many "[Image #N]" the tab on screen shows. */
const placeholdersOnScreen = async (): Promise<number> => ((await terminalRows(ctx!.page)).join('\n').match(IMAGE_RE) ?? []).length

/** Every request the stand-in saw since `from` that carries `rgba` (a
 *  picture by its decoded pixels). */
const requestsWith = (from: number, api: '/v1/responses' | '/v1/messages', rgba: string) => standInEvents.slice(from).filter((e) => e.ev === 'request' && e.path === api && (e.images ?? []).some((i) => i.rgbaSha256 === rgba))

/** Claude Code's config folder for the app's tab: onboarding done, the
 *  made-up key approved, the project trusted (as probe P11 seeds it). */
function seedClaudeConfig(dir: string, projectDir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  const proj = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  // Every spelling of the folder: the temp folder can be named by its short
  // name (RUNNER~1) here and by its long one in Claude Code (probe run
  // 46127035163), each with either separator.
  const spellings = new Set<string>([projectDir])
  try { spellings.add(fs.realpathSync.native(projectDir)) } catch { /* the name given */ }
  try { spellings.add(fs.realpathSync(projectDir)) } catch { /* the name given */ }
  const projects: Record<string, typeof proj> = {}
  for (const p of spellings) { projects[p] = proj; projects[p.replace(/\\/g, '/')] = proj }
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: CLAUDE_VERSION_UNDER_TEST, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [CLAUDE_FAKE_KEY.slice(-20)], rejected: [] },
    projects,
  }, null, 2))
}

/** Launch an app with a Codex tab on the job's Codex 0.157.1, as part two's.
 *  (Its test switch for the path route went with the route in
 *  2.1.3-beta.22.) */
async function launchCodexPasteApp(name: string): Promise<{ port: number; standIn: StandIn; projectDir: string }> {
  ctx = undefined
  codexSent.length = 0
  standInEvents.length = 0
  mainLines.length = 0
  codexRealm = ''
  expect(CODEX_PREFIX, 'SNAP_E2E_CODEX names the Codex the job installed').not.toBe('')
  const standIn = createModelStandIn({ onEvent: (e) => { standInEvents.push(e) } })
  const port = await standIn.listen()
  let projectDir = ''
  ctx = await launchIsolatedApp({
    seedExtra: (dataDir) => {
      chooseSnap(dataDir, 'new')
      seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
      projectDir = path.join(dataDir, 'codex-project')
      fs.mkdirSync(projectDir, { recursive: true })
      const realm = realmDirOf(dataDir)
      codexRealm = realm
      fs.writeFileSync(path.join(realm, 'config.toml'), codexConfigToml(port, projectDir))
      const login = runCodexCli(dataDir, realm, ['login', '--with-api-key'], `${CODEX_FAKE_KEY}\n`)
      if (login.status !== 0) throw new Error(`the made-up key's sign-in failed (exit ${login.status}): ${login.stderr}`)
    },
    env: (dataDir) => ({
      PATH: [CODEX_PREFIX, ...pathWithoutCodex(process.env.PATH ?? '')].join(path.delimiter),
      CODEX_HOME: (() => { const d = path.join(dataDir, 'codex-home'); fs.mkdirSync(d, { recursive: true }); return d })(),
      CCC_E2E_SNAP_HELPER: HELPER,
      // 2.1.3-beta.32: a Snap writes no file; this CI test switch has it also write the one these checks read.
      CCC_E2E_SNAP_FILE: '1',
      ...DEAD_PROXY,
      ...coldPowerShellEnv(dataDir),
    }),
  })
  ctx.app.on('console', (m) => { mainLines.push(withoutFields(m.text())) })
  await placeAppWindow()
  readings[`paste_${name}_launched`] = true
  return { port, standIn, projectDir }
}

/** Open the Codex tab and wait for Codex at rest with its warning count (part two's C1). */
async function openCodexPasteTab(projectDir: string, label: string): Promise<void> {
  const page = ctx!.page
  await createCodexConfig(page, { label, dir: projectDir })
  await openSession(page, label)
  codexSid = await activeSessionId(page)
  await expect(snapButton()).toBeVisible({ timeout: TAB_MS })
  const answered: FirstScreenAnswer[] = []
  const deadline = Date.now() + CODEX_START_MS
  while (Date.now() < deadline) {
    const next = nextFirstScreen(await terminalRows(page), answered)
    if (next.act === 'answer') { answered.push({ kind: next.kind, screen: await answerFirstScreen(page, codexSid, next.kind) }); continue }
    if (atRestWithCount(await codexScreen())) { await sleep(300); if (atRestWithCount(await codexScreen())) return }
    await sleep(250)
  }
  throw new Error(`no Codex composer with its count within ${CODEX_START_MS} ms:\n${await codexScreen()}`)
}

/** Claude Code's clipboard read, run once outside the app on the runner's
 *  own module analysis cache (the default one, under the runner's
 *  LOCALAPPDATA, which the app's Claude Code reads too), so the cache is
 *  warm as on a user's computer. Answers the time it took and its output. */
function warmClaudeClipboardRead(): { ms: number; out: string } {
  const temp = path.join(PASTE_OUT, 'ps-warm-temp')
  fs.mkdirSync(temp, { recursive: true })
  const t0 = Date.now()
  const r = spawnSync(path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Sta', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; $i = [System.Windows.Forms.Clipboard]::GetImage(); if ($i) { "image" } else { "none" }'], {
    encoding: 'utf8', timeout: 180_000, windowsHide: true,
    env: minimalEnv({ TEMP: temp, TMP: temp, ...(process.env.LOCALAPPDATA ? { LOCALAPPDATA: process.env.LOCALAPPDATA } : {}), ...(process.env.USERPROFILE ? { USERPROFILE: process.env.USERPROFILE } : {}), ...(process.env.PSModulePath ? { PSModulePath: process.env.PSModulePath } : {}) }),
  })
  return { ms: Date.now() - t0, out: `${r.stdout ?? ''}`.trim().slice(0, 200) }
}

/** GATE C4 held: agent sessions through the session helper on, past its
 *  one-time move, over the settings the shared seed saved with the route off
 *  (helpers/electron-app.ts seedCleanConfig; crash-keepers.spec.ts seeds its
 *  route on the same way). */
function seedHeld(dataDir: string): void {
  const file = path.join(dataDir, 'resources', 'CONFIG', 'settings.json')
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(file, JSON.stringify({ ...saved, agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true }, null, 2))
}

/** Launch an app whose Claude Code is the job's 2.1.332, pointed at the
 *  stand-in; `held`: with agent sessions through the session helper on. */
async function launchClaudePasteApp(name: string, held = false): Promise<{ standIn: StandIn; projectDir: string }> {
  ctx = undefined
  standInEvents.length = 0
  mainLines.length = 0
  expect(CLAUDE_DIR, 'SNAP_E2E_CLAUDE names the Claude Code the job installed').not.toBe('')
  expect(fs.existsSync(path.join(CLAUDE_DIR, 'claude.exe')), `no claude.exe in ${CLAUDE_DIR}`).toBe(true)
  // Twice: the first run writes the cache, the second reads it (both timed).
  readings[`paste_${name}_warmup`] = [warmClaudeClipboardRead(), warmClaudeClipboardRead()]
  const standIn = createModelStandIn({ onEvent: (e) => { standInEvents.push(e) } })
  const port = await standIn.listen()
  let projectDir = ''
  ctx = await launchIsolatedApp({
    seedExtra: (dataDir) => {
      chooseSnap(dataDir, 'new')
      seedDomTerminal(dataDir)
      projectDir = path.join(dataDir, 'claude-project')
      fs.mkdirSync(projectDir, { recursive: true })
      seedClaudeConfig(path.join(dataDir, 'claude-config'), projectDir)
      if (held) seedHeld(dataDir)
    },
    env: (dataDir) => ({
      PATH: pathWith(CLAUDE_DIR),
      CLAUDE_CONFIG_DIR: path.join(dataDir, 'claude-config'),
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
      ANTHROPIC_API_KEY: CLAUDE_FAKE_KEY,
      DISABLE_AUTOUPDATER: '1',
      DISABLE_TELEMETRY: '1',
      DISABLE_ERROR_REPORTING: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      CCC_E2E_SNAP_HELPER: HELPER,
      // 2.1.3-beta.32: a Snap writes no file; this CI test switch has it also write the one these checks read.
      CCC_E2E_SNAP_FILE: '1',
      ...DEAD_PROXY,
      // No coldPowerShellEnv: the runner's own, warmed cache (see the header).
    }),
  })
  ctx.app.on('console', (m) => { mainLines.push(withoutFields(m.text())) })
  if (held) {
    // The unpackaged app reads its session helper beside out/main (app.getAppPath(); install.ts bundledHelperPath).
    const appPath = await ctx.app.evaluate(({ app }) => app.getAppPath())
    expect(fs.existsSync(path.join(appPath, 'helper', 'target', 'release', 'aicc-helper.exe')), `SETUP, not the app: no session helper where the app reads it (${appPath})`).toBe(true)
  }
  await placeAppWindow()
  readings[`paste_${name}_launched`] = true
  return { standIn, projectDir }
}

// Claude Code's prompt box and its at-rest reading: tests/e2e/helpers/claude-ready.ts, shared with the paste spec. The top
// border is read by the product's own rule, so the session's name drawn in it (since 2.1.3-beta.34, lane NS) does not hide the box.
/** Claude Code's first screens and what answers each (as probe P11 answers them). */
const CLAUDE_FIRST_SCREENS: Array<{ re: RegExp; keys: string[] }> = [
  // 2.1.332's folder trust (probe run 46127035163): "No, exit" first and
  // highlighted, "Yes, I trust this folder" under it.
  { re: /No, exit[\s\S]*Yes, I trust this folder/, keys: ['\u001b[B', '\r'] },
  { re: /text style|Dark mode/i, keys: ['\r'] },
  { re: /use this API key/i, keys: ['\u001b[A', '\r'] },
  { re: /trust (the files in )?this folder/i, keys: ['\r'] },
  { re: /Press Enter to continue/i, keys: ['\r'] },
  // A picker not recorded yet: its own default, as Enter takes it.
  { re: /Enter to (?:confirm|select|continue)/i, keys: ['\r'] },
]
let claudeSid = ''
/** Claude Code at its prompt, at rest (no turn running), on two reads. */
async function claudeAtRest(): Promise<boolean> {
  const read = async () => claudeScreenAtRest(await terminalText(ctx!.page))
  if (!(await read())) return false
  await sleep(300)
  return read()
}

/** Open a Claude Code tab (as D1 does) and wait for its prompt, answering its first screens. */
async function openClaudePasteTab(projectDir: string, label: string): Promise<void> {
  const page = ctx!.page
  await createLocalClaudeConfig(page, projectDir, label, TAB_MS)
  await expect(snapButton()).toBeVisible({ timeout: TAB_MS })
  claudeSid = await activeSessionId(page)
  const answered: string[] = []
  const shots: Array<{ atMs: number; screen: string[] }> = []
  const started = Date.now()
  let nextShot = 0
  const deadline = Date.now() + CODEX_START_MS
  let atRest = false
  try {
    while (Date.now() < deadline) {
      const text = await terminalText(page)
      if (Date.now() >= nextShot) { shots.push({ atMs: Date.now() - started, screen: text.split('\n').filter((l) => l.trim()).slice(-30) }); nextShot = Date.now() + 5_000 }
      const first = CLAUDE_FIRST_SCREENS.find((s) => s.re.test(text) && answered.filter((a) => a === s.re.source).length < 3)
      if (first && !claudePromptBox(text)) {
        answered.push(first.re.source)
        for (const k of first.keys) { await ptyWrite(page, claudeSid, k); await sleep(300) }
        await sleep(700)
        continue
      }
      if (await claudeAtRest()) { atRest = true; return }
      await sleep(250)
    }
    throw new Error(`no Claude Code prompt within ${CODEX_START_MS} ms; the screen:\n${(await terminalText(page).catch(() => 'unread')).split('\n').filter((l) => l.trim()).slice(-25).join('\n')}`)
  } finally {
    const start = {
      atRest,
      startMs: Date.now() - started,
      answered,
      shots,
      screenAtEnd: (await terminalText(page).catch((e: Error) => `unread: ${e.message}`)).split('\n').filter((l) => l.trim()),
      requests: standInEvents.filter((e) => e.ev === 'request').map(({ t, path: p, kind, model, tools, stream }) => ({ t, path: p, kind, model, tools, stream })),
      mainLines: mainLines.filter((l) => /claude|paste|launch|pty|spawn|refus/i.test(l)).slice(-80),
    }
    readings.claudeStart = start
    savePaste(`${label.replace(/\s+/g, '-').toLowerCase()}-start`, start)
  }
}

/** One PW1 press: a picture written, the key typed, the time to a new
 *  placeholder; then the sentence and Enter, and whether the turn carried
 *  the picture by its pixels. */
async function pw1Press(cli: 'codex' | 'claude', key: string, seed: number, grade: number): Promise<Record<string, unknown>> {
  const sid = cli === 'codex' ? codexSid : claudeSid
  const api = cli === 'codex' ? '/v1/responses' : '/v1/messages'
  const r: Record<string, unknown> = { cli, key: key === ESC_V ? 'ESC v' : 'Ctrl+V', grade }
  const ref = pngPixelHashes(await writePicture(ctx!.app, seed))
  r.refUnread = ref.unread ?? null
  const before = await placeholdersOnScreen()
  const requestsBefore = standInEvents.length
  const stop = busy(grade)
  if (grade > 0) await sleep(BUSY_SETTLE_MS)
  const t0 = performance.now()
  try {
    await ptyWrite(ctx!.page, sid, key)
    let shownMs: number | null = null
    while (performance.now() - t0 < PW1_PLACEHOLDER_BOUND_MS) {
      if ((await placeholdersOnScreen()) > before) { shownMs = Math.round(performance.now() - t0); break }
      await sleep(25)
    }
    r.placeholderMs = shownMs
    if (shownMs === null) {
      r.screen = (await terminalRows(ctx!.page)).filter((l) => l.trim()).slice(-12)
      return r
    }
    await ptyWrite(ctx!.page, sid, ` p11 probe pw-${cli}-${seed}`)
    await sleep(500)
    await ptyWrite(ctx!.page, sid, '\r')
    const turnT0 = performance.now()
    while (performance.now() - turnT0 < (cli === 'codex' ? CODEX_TURN_MS : CLAUDE_TURN_MS)) {
      if (ref.rgbaSha256 && requestsWith(requestsBefore, api, ref.rgbaSha256).length > 0) break
      await sleep(100)
    }
    const carried = ref.rgbaSha256 ? requestsWith(requestsBefore, api, ref.rgbaSha256).length > 0 : false
    r.turnCarriedPicture = carried
    r.turnMs = Math.round(performance.now() - turnT0)
    const sent = standInEvents.slice(requestsBefore).filter((e) => e.ev === 'request' && e.path === api).map((e) => (e.images ?? []).slice(-1).map((i) => ({ kind: i.kind, width: i.width, height: i.height, rgb: i.rgbSha256 === ref.rgbSha256, unread: i.pixelsUnread })))
    r.turnImages = sent
    const restT0 = performance.now()
    while (performance.now() - restT0 < 20_000) {
      if (cli === 'codex' ? atRestWithCount(await codexScreen()) : await claudeAtRest()) break
      await sleep(250)
    }
    return r
  } finally {
    r.busyKilled = stop()
  }
}

function savePaste(name: string, value: unknown): void {
  fs.mkdirSync(PASTE_OUT, { recursive: true })
  fs.writeFileSync(path.join(PASTE_OUT, `${name}.json`), JSON.stringify(value, null, 2))
  console.log(`[snap-e2e] paste ${name} ${JSON.stringify(value)}`)
}

const pasteSkips = (want: 'probe' | 'gate') => {
  test.skip(process.platform !== 'win32', 'Snap on Windows: the runner is Windows')
  test.skip(!HELPER || PASTE !== want, `the snap-e2e job with snap_e2e_paste=${want} only (ci.yml)`)
}

test.describe('PW2: one Electron clipboard write of image/png, read back as Win32 formats', () => {
  test.describe.configure({ mode: 'serial' })
  pasteSkips('probe')
  let stopCpu: () => void = () => {}
  test.beforeAll(async () => {
    test.setTimeout(LAUNCH_MS + 30_000)
    stopCpu = cpuSampler('pw2')
    await launchCodexPasteApp('pw2')
  })
  test.afterAll(async () => { stopCpu(); await closeIsolatedApp(ctx); ctx = undefined })

  test('PW2: the formats one write leaves, and what GetImage reads', async () => {
    test.setTimeout(120_000)
    const png = await writePicture(ctx!.app, 7)
    const reading = { pngBytes: png.length, size: pngSize(png), ...win32ClipboardReading() }
    const names = reading.formats.split(',')
    const out = { ...reading, cfDib: names.some((f) => f.startsWith('8=')), cfDibV5: names.some((f) => f.startsWith('17=')), registeredPng: names.some((f) => /=PNG$/.test(f)) }
    savePaste('pw2', out)
    readings.pw2 = out
  })
})

for (const cli of ['codex', 'claude'] as const) {
  test.describe(`PW1 ${cli}: the time from the paste key to the placeholder, at 0 to 3 busy processes`, () => {
    test.describe.configure({ mode: 'serial' })
    pasteSkips('probe')
    const rows: Array<Record<string, unknown>> = []
    let standIn: StandIn | undefined
    let stopCpu: () => void = () => {}
    test.beforeAll(async () => {
      test.setTimeout(LAUNCH_MS + CODEX_START_MS + 60_000)
      stopCpu = cpuSampler(`pw1-${cli}`)
      if (cli === 'codex') {
        const a = await launchCodexPasteApp('pw1-codex')
        standIn = a.standIn
        await openCodexPasteTab(a.projectDir, 'PW1 Codex')
      } else {
        const a = await launchClaudePasteApp('pw1-claude')
        standIn = a.standIn
        await openClaudePasteTab(a.projectDir, 'PW1 Claude')
      }
    })
    test.afterAll(async () => {
      test.setTimeout(120_000)
      stopCpu()
      savePaste(`pw1-${cli}`, { rows, warmup: readings[`paste_pw1-${cli}_warmup`] ?? null, mainLines: mainLines.filter((l) => /paste|codex|claude/i.test(l)).slice(-80) })
      await closeIsolatedApp(ctx)
      ctx = undefined
      await standIn?.close()
    })

    test(`PW1 ${cli}: ESC v and Ctrl+V at each grade`, async () => {
      test.setTimeout(4 * 2 * (PW1_PLACEHOLDER_BOUND_MS + CLAUDE_TURN_MS + 25_000) + 60_000)
      let seed = cli === 'codex' ? 10 : 50
      for (const grade of [0, 1, 2, 3]) {
        for (const key of [ESC_V, CTRL_V_KEY]) {
          rows.push(await pw1Press(cli, key, ++seed, grade))
        }
      }
    })
  })
}

/** One press of the load grader: Snap, Rectangle, at `grade` busy processes,
 *  the drag moved a step a run so each press's picture is its own. */
async function gradedRectangle(i: number, grade: number, body: (p: { before: string[]; turnsBefore: number; answeredAt: number; width: number; height: number; from: Mark }) => Promise<void>): Promise<void> {
  const stop = busy(grade)
  try {
    if (grade > 0) await sleep(BUSY_SETTLE_MS)
    const before = jpegs()
    const turnsBefore = codexTurns().length
    const { overlay, display, start, from } = await pressNew({ prefix: 'paste' })
    const at = { x: start.x + (i % 4) * PICTURE_STEP, y: start.y + Math.floor(i / 4) * PICTURE_STEP }
    const { width, height } = rectangleSize(at, DRAG, display.scaleFactor)
    await overlay.mouse.move(at.x, at.y)
    await overlay.mouse.down()
    await overlay.mouse.move(at.x + DRAG.width / 2, at.y + DRAG.height / 2, { steps: 4 })
    await overlay.mouse.move(at.x + DRAG.width, at.y + DRAG.height, { steps: 4 })
    await overlay.mouse.up()
    const answeredAt = performance.now()
    await answer(overlay, () => overlay.keyboard.press('Enter'))
    await expectOverlayGone()
    await body({ before, turnsBefore, answeredAt, width, height, from })
  } finally {
    stop()
  }
}

test.describe('GATE C2 on the clipboard route: every press at every grade reaches Codex as its picture', () => {
  test.describe.configure({ mode: 'serial' })
  pasteSkips('gate')
  let standIn: StandIn | undefined
  let stopCpu: () => void = () => {}
  test.beforeAll(async () => {
    test.setTimeout(LAUNCH_MS + CODEX_START_MS + 60_000)
    stopCpu = cpuSampler('gate-c2-clipboard')
    const a = await launchCodexPasteApp('gate-c2-clipboard')
    standIn = a.standIn
    await openCodexPasteTab(a.projectDir, 'Gate C2 clipboard')
  })
  test.afterAll(async () => {
    test.setTimeout(120_000)
    stopCpu()
    // Codex's own logs of the group, to compare a failure's with.
    readings.codexLogs = saveCodexLogs('gate-c2-clipboard')
    savePaste('gate-c2-clipboard', { readings: Object.fromEntries(Object.entries(readings).filter(([k]) => k.startsWith('codex'))), requests: standInEvents.filter((e) => e.ev === 'request').map(({ t, path: p, kind, images }) => ({ t, path: p, kind, images })) })
    await closeIsolatedApp(ctx)
    ctx = undefined
    await standIn?.close()
  })

  GRADES.forEach((grade, i) => {
    test(`C2 clipboard route, press ${i + 1}, ${grade} busy: one turn carrying the picture by its pixels`, async () => {
      // Press 1 is the conversation's first turn (THE FIRST TURN in the header).
      test.setTimeout(codexPressTestMs())
      await expectCodexAtRestWithCount()
      await gradedRectangle(i, grade, async ({ before, turnsBefore, answeredAt, width, height, from }) => {
        await expectSentToCodex(before, turnsBefore, answeredAt, width, height, from, /^\[snap\] new engine: a rectangle of display \d+, /)
      })
    })
  })
})

/** Where the unpackaged app reads its session helper (install.ts
 *  bundledHelperPath: app.getAppPath() is out/main, as the job's crash keepers
 *  step puts it there). */
const APP_HELPER = path.resolve(__dirname, '../../out/main/helper/target/release/aicc-helper.exe')

/** GATE C4 held: the helper the job built (SNAP_E2E_HELPER) put where the
 *  unpackaged app reads it, when none is there yet. True when this put it. */
function putHelper(): boolean {
  if (fs.existsSync(APP_HELPER)) return false
  fs.mkdirSync(path.dirname(APP_HELPER), { recursive: true })
  fs.copyFileSync(HELPER, APP_HELPER)
  return true
}

/** The records of this run's helper store (`<data>/helper/store`), each as read. */
function storeRecords(dataDir: string): Array<Record<string, unknown>> {
  const store = path.join(dataDir, 'helper', 'store')
  let names: string[] = []
  try { names = fs.readdirSync(store).filter((n) => n.endsWith('.json')) } catch { return [] }
  const out: Array<Record<string, unknown>> = []
  for (const n of names) { try { out.push(JSON.parse(fs.readFileSync(path.join(store, n), 'utf8')) as Record<string, unknown>) } catch { /* being written */ } }
  return out
}

/** GATE C4 held: a holder's record as read (helper/src/store.rs Record). */
type Holder = { session: string; holderPid: number; attached: boolean; child: string }

/** GATE C4 held: the holder of tab `sid`'s session in this run's helper
 *  store (a holder's record, labelled with its tab's id, as manager.ts starts
 *  `hold --label <the tab's id>`; crash-keepers.spec.ts holdersOf), waited
 *  for up to `ms` until its record says the app is attached to it and its
 *  program runs (`attached` true and `child` "running": serve.rs
 *  update_record and mark_running). A record alone is no held tab: when the
 *  holder refuses the launch, the tab starts the usual way (helper-pty.ts),
 *  and that holder keeps its record, its child "waiting", for up to 120 s.
 *  The last record seen for the tab, or null when none came. */
async function holderOf(dataDir: string, sid: string, ms: number): Promise<Holder | null> {
  const end = Date.now() + ms
  let seen: Holder | null = null
  for (;;) {
    const r = storeRecords(dataDir).find((r) => r.label === sid && typeof r.pid === 'number' && typeof r.session === 'string')
    if (r) seen = { session: String(r.session), holderPid: Number(r.pid), attached: r.attached === true, child: String(r.child) }
    if (seen?.attached && seen.child === 'running') return seen
    if (Date.now() > end) return seen
    await sleep(250)
  }
}

/** Whether process `pid` runs. */
const pidRuns = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }

/** Every holder of this run's store ended with its tree (taskkill /T /F: its
 *  Claude Code and console too), as crash-keepers.spec.ts ends them: a held
 *  session waits 30 minutes for the app on Windows. Answers each pid, whether
 *  it ran, taskkill's exit status and its own words (its status alone does
 *  not say which process of the tree it could not end). */
function endHolders(dataDir: string): Array<{ pid: number; ran: boolean; status: number | null; said: string[] }> {
  return storeRecords(dataDir).map((r) => Number(r.pid)).filter((pid) => pid > 0).map((pid) => {
    const ran = pidRuns(pid)
    const r = spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 30_000, env: minimalEnv(), encoding: 'utf8' })
    return { pid, ran, status: r.status, said: `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 8) }
  })
}

/** GATE C4 held: what the closed app's run left running from its data folder,
 *  ended with its tree (taskkill /T /F). The session helper's tray and its
 *  server run from the copy of the helper in the data folder and outlive an
 *  app that is ended rather than quit, as they outlive a crash, so they can
 *  hold the folder, and the tray, seeing its app gone, may show its notice (run
 *  49286116892: this group's data folder could not be removed, EPERM, and the
 *  Services shots' start after it got no key). Matched by the data folder's
 *  own name, unique to this run, in a process's program path or command
 *  line. Answers each one and taskkill's exit status. */
function endLeftovers(dataDir: string): Array<{ pid: number; name: string; status: number | null }> {
  const folder = path.basename(dataDir).replace(/'/g, "''")
  const listed = powershell(`[Console]::OutputEncoding = [Text.Encoding]::UTF8; @(Get-CimInstance -ClassName Win32_Process | Where-Object { ("$($_.ExecutablePath) $($_.CommandLine)") -like '*${folder}*' } | ForEach-Object { "$($_.ProcessId)\`t$($_.Name)" }) -join "\`n"`)
  return listed.split('\n').map((l) => /^(\d+)\t(.*)$/.exec(l.trim())).filter((m): m is RegExpExecArray => !!m && Number(m[1]) !== process.pid)
    .map((m) => ({ pid: Number(m[1]), name: m[2], status: spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', m[1], '/T', '/F'], { windowsHide: true, timeout: 30_000, env: minimalEnv() }).status }))
}

// GATE C4 runs twice (2.1.3-beta.38, SMF38, part A): in a direct tab, as
// before, then with Claude Code's tab in a holder of the session helper
// (agent sessions through it on, past its one-time move), each its own app
// and group with the same presses, every one asserted. The held group
// checks the tab is in a holder of this run's store before its presses, the
// app attached to it, its Claude Code running there and the holder running.
// The unpackaged app reads its helper beside out/main, which this job fills only
// before the crash keepers check, so the held group puts the build it is
// handed (SNAP_E2E_HELPER) there itself and, once its holders are ended,
// its app closed and what that app left running from its data folder ended
// (endLeftovers), takes away only what it put: every check after it meets
// the job as before. What the close did is saved as gate-c4-held-closed.
for (const held of [false, true] as const) {
  test.describe(`GATE C4${held ? ' held' : ''}: Claude Code Snap on the clipboard route${held ? ' into a tab the session helper holds' : ''}, every press at every grade`, () => {
    test.describe.configure({ mode: 'serial' })
    pasteSkips('gate')
    const name = held ? 'gate-c4-held' : 'gate-c4'
    let standIn: StandIn | undefined
    let stopCpu: () => void = () => {}
    let placed = false
    const rows: Array<Record<string, unknown>> = []
    test.beforeAll(async () => {
      test.setTimeout(LAUNCH_MS + CODEX_START_MS + 60_000)
      stopCpu = cpuSampler(name)
      placed = held && putHelper()
      const a = await launchClaudePasteApp(name, held)
      standIn = a.standIn
      await openClaudePasteTab(a.projectDir, held ? 'Gate C4 held Claude' : 'Gate C4 Claude')
      if (held) {
        // Before any press: the tab's session is in a holder of this run's
        // store, the app attached to it, its Claude Code running there, and
        // the holder itself running.
        const holder = await holderOf(ctx!.dataDir, claudeSid, 30_000)
        const found = { tab: claudeSid, holder, running: holder ? pidRuns(holder.holderPid) : false, placed, records: storeRecords(ctx!.dataDir).map((r) => ({ label: r.label, pid: r.pid, attached: r.attached, child: r.child })) }
        readings[`paste_${name}_holder`] = found
        savePaste(`${name}-holder`, found)
        expect(holder, `the Claude Code tab ${claudeSid} is in a holder of this run's store (<data>/helper/store)`).not.toBeNull()
        expect({ attached: holder!.attached, child: holder!.child }, `the app is attached to holder ${holder!.holderPid} and its Claude Code runs there`).toEqual({ attached: true, child: 'running' })
        expect(pidRuns(holder!.holderPid), `its holder ${holder!.holderPid} runs`).toBe(true)
      }
    })
    test.afterAll(async () => {
      test.setTimeout(120_000)
      stopCpu()
      savePaste(name, { rows, warmup: readings[`paste_${name}_warmup`] ?? null, mainLines: mainLines.filter((l) => /paste|claude/i.test(l)).slice(-80) })
      const dataDir = ctx?.dataDir
      const closed: Record<string, unknown> = {}
      if (held && dataDir) closed.holdersEnded = endHolders(dataDir)
      await closeIsolatedApp(ctx)
      ctx = undefined
      await standIn?.close()
      if (held && dataDir) {
        closed.leftoversEnded = endLeftovers(dataDir)
        try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); closed.dataDirRemoved = true } catch (e) { closed.dataDirRemoved = `not removed: ${(e as Error).message}` }
      }
      if (placed) {
        try { fs.rmSync(APP_HELPER, { force: true }); closed.unplaced = true } catch (e) { closed.unplaced = `not removed: ${(e as Error).message}` }
      }
      if (held) savePaste(`${name}-closed`, closed)
    })

    const sent: string[] = []
    GRADES.forEach((grade, i) => {
      test(`C4 press ${i + 1}, ${grade} busy: the picture on the clipboard, Claude Code's key, and a turn carrying the picture by its pixels`, async () => {
        test.setTimeout(PRESS_TEST_MS + 2 * CLAUDE_TURN_MS)
        const r: Record<string, unknown> = { press: i + 1, grade }
        rows.push(r)
        await expect.poll(claudeAtRest, { timeout: CLAUDE_TURN_MS, intervals: [250] }).toBe(true)
        const requestsBefore = standInEvents.length
        await gradedRectangle(i, grade, async ({ before, answeredAt, width, height, from }) => {
          await expect.poll(() => jpegs().filter((f) => !before.includes(f)).length, { timeout: OVERLAY_MS, intervals: [50] }).toBe(1)
          r.enterToFileMs = Math.round(performance.now() - answeredAt)
          await expect.poll(() => linesSince(from, `[paste] ${claudeSid}: Snap:`).length, { timeout: PRESS_TEST_MS, intervals: [100] }).toBe(1)
          r.pasteLine = linesSince(from, `[paste] ${claudeSid}: Snap:`)[0]
          expect(r.pasteLine).toBe(`[paste] ${claudeSid}: Snap: sent`)
          const png = await clipboardPng(ctx!.app)
          expect(png, 'a picture on the clipboard').not.toBeNull()
          expect(pngSize(png!)).toEqual({ width, height })
          const ref = pngPixelHashes(png!)
          expect(ref.unread, 'the clipboard picture decodes').toBeUndefined()
          expect(sent, 'this press\'s picture differs from every earlier press\'s').not.toContain(ref.rgbaSha256)
          sent.push(ref.rgbaSha256!)
          const turnT0 = performance.now()
          try {
            await expect.poll(() => requestsWith(requestsBefore, '/v1/messages', ref.rgbaSha256!).length, { timeout: CLAUDE_TURN_MS, intervals: [100] }).toBeGreaterThan(0)
          } finally {
            r.fileToTurnMs = Math.round(performance.now() - turnT0)
            r.turnImages = standInEvents.slice(requestsBefore).filter((e) => e.ev === 'request' && e.path === '/v1/messages').map((e) => (e.images ?? []).slice(-1).map((im) => ({ kind: im.kind, width: im.width, height: im.height, rgbaEqual: im.rgbaSha256 === ref.rgbaSha256, rgbEqual: im.rgbSha256 === ref.rgbSha256, unread: im.pixelsUnread })))
          }
        })
      })
    })
  })
}
