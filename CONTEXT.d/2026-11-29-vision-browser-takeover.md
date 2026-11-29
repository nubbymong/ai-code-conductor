## 2026-11-29 -- when the launched vision browser hands off and exits, the one in its place is tracked, so every quit ends it (2.1.3-beta.22)

aicc_planning#454, from the 2.1.3-beta.21 post-publish smoke (row R4).

- **The gap.** On Windows the session helper starts the vision browser and
  reports its pid and creation time. Two seconds later the app looks once
  whether that pid still runs (vision-manager.ts lookAtStartedBrowserSoon).
  On the smoke the launched Edge (pid 9228) had exited within 2 s, and the
  look then stopped tracking anything. But another Edge process with the
  app's debug port and profile (pid 8740) ran on in its place, and was the
  vision browser from then on (CDP connected 28 s later). Why the launched
  one exited is not known from the logs; the fix does not depend on it, since
  a hand-off to a new process or to one already running both leave a main
  browser process on that port and profile. The window-close quit
  then had nothing to end (killSpawnedBrowser returns at once with nothing
  tracked), so pid 8740 kept running with its debug port open until the next
  start's scan by profile ended it.
- **The fix.** When the look finds the launched pid gone, it runs the same
  scan by profile a launch runs (scanAppVisionBrowsers: a main browser
  process whose command line names this debug port and one of this port's
  profile folders, `chrome-debug-<port>` or `edge-debug-<port>` in TEMP).
  Exactly one found is tracked in its place, by the pid and creation time the
  scan read, as a browser the helper started is, and its record replaces the
  first one's. Every quit (window close, Close sessions, the update install
  and SIGTERM hard exit), a Stop and a relaunch then end it the way they end
  the one the helper started: only while that pid still has that creation
  time, at quit through the helper's end mode (which ends any pid it is given
  with its creation time, not only ones it started). None found, more than
  one, or a scan that did not answer leaves nothing tracked, as before, with
  one line in the log for the last two; the next launch's scan ends what
  runs.
- **The user's own browser.** It never names the app's profile folder in
  TEMP, so the scan never finds it, and nothing of it is tracked or ended.
- **Races.** The first browser stays tracked while the scan runs (from about
  1 s up to the scan's 20 s limit, starting 2 s after a start or at a Stop
  that comes before then, so in the first seconds after the app starts,
  since vision launches at every boot), and the scan's answer is used only
  while it still is, so it never replaces a newer browser's tracking. A
  Stop that comes while the scan runs waits for its answer
  (vision-manager.ts placeCheck, endSpawnedBrowserAtStop), then ends the
  browser tracked in its place; it waits only for the scan for the browser
  tracked when the Stop came, so a Stop after a relaunch ends the new
  browser at once. A Stop that comes before the 2 s look (the Stop button
  can be pressed then: the launch returns once the helper's start and the
  first CDP connect have answered, and a user who wants vision off stops it
  at each boot), once the launched pid has already exited, runs the look at
  once instead of at its timer (vision-manager.ts pendingLook), then waits
  for its scan the same way. A Stop of a launched browser that still runs
  ends it as before, and the look still comes at its time. A relaunch that
  comes while the scan runs does not wait: its own scan by profile before
  the start ends the one in its place.
- **Not covered.** A quit before the scan has answered (from the start on,
  including the first 2 s: the window-close quit, the update install, a
  SIGTERM exit): the quit's end is synchronous and cannot wait for the
  scan, so it finds the first browser gone and stops tracking it, and the
  browser in its place runs on, debug port open, until the next launch's
  scan by profile ends it. A launcher that hands off later than the 2 s look
  (the look sees it running and keeps tracking it), and the plain-spawn path
  (Windows without the helper, macOS, Linux). All three are still ended at
  the next start by the scan by profile.
- **Tests.** tests/unit/main/vision-manager-start-mode.test.ts, the "one look,
  2 s after a start" block: the hand-off, then each of the window-close quit,
  the hard exit and a Stop ends the one in its place (with the user's own
  Edge running and left alone); none in its place; more than one in its
  place; a scan that does not answer; a Stop during the scan; a Stop 1 s
  after the start, before the look, once the launched pid has exited; a Stop
  before the look whose end cannot tell, of a launched browser that still
  runs, followed by a hand-off; a relaunch during the scan; and a Stop after
  a relaunch during the scan. With the fix reverted to beta, all but the
  last fail (ten of eleven), each first on "no scan ran" (the two scans that
  track nothing, on their missing log line; the Stop before the look, on its
  missing "exited within 2 s" line). With those lines dropped as a probe,
  the quit cases (round 1) and the Stop before the look (against the round 2
  code) fail on "the browser that took its place still runs". Mutants
  caught: the after-scan identity check dropped, more than one match
  accepted, the Stop not waiting for the scan (or the scan not kept while it
  runs), the Stop waiting for any scan rather than the one for the browser
  it found tracked, the Stop not running a pending look at once (the round 2
  code), and the Stop running it for a launched browser that still runs
  (the look's timer then never comes).
