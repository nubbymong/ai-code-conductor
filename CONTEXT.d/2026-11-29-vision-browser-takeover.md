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
- **Races.** The first browser stays tracked while the scan runs. A stop, a
  relaunch or a quit that comes first handles it as before, and the scan's
  answer then changes nothing (it never replaces a newer browser's tracking).
- **Not covered.** A launcher that hands off later than the 2 s look (the
  look sees it running and keeps tracking it), and the plain-spawn path
  (Windows without the helper, macOS, Linux). Both are still ended at the
  next start by the scan by profile.
- **Tests.** tests/unit/main/vision-manager-start-mode.test.ts, the "one look,
  2 s after a start" block: the hand-off, then each of the window-close quit,
  the hard exit and a Stop ends the one in its place (with the user's own
  Edge running and left alone); none in its place; two in its place, or a
  scan that does not answer; and a relaunch during the scan. With the fix
  reverted, all six
  fail; the three quit cases fail on "the browser that took its place still
  runs". Mutants caught: the after-scan identity check dropped, and more than
  one match accepted.
