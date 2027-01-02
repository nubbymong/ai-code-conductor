## 2026-12-24 -- A lighter start, a quieter log, and two folders that no longer grow (lane OPT43, PR 2)

Why: the window read one script of 9.8 MB before it drew, with the drawing
library and two panes in it whether or not they were opened; two log lines were
written over and over for nothing new; the channel ledger's clean-up had no
caller; the daily copy of CONFIG took every .json.

What changed:

- A turn's "reads open again" line is written only when a decision waits for
  that session, in the same words. The repeated sign-in check's two lines are
  written for an account's first check of a run and when the answer changes.
  The check's launch id is one exported name (AUTH_STATUS_LAUNCH_ID).
- The Agent Canvas and the browser pane load when first opened
  (components/latePanes.tsx). The pane asks for its own file and draws a quiet
  box until it has it: not React.lazy with Suspense, because React holds a
  fallback for 300 ms before showing what replaces it, so every first open was
  an empty box that long (337 ms from the press to the first frame on the
  runner, against 48 ms before). Nothing is loaded ahead of the press: that
  would bring the memory back. A part that will not load says to restart the
  app, with no Retry: the Chromium of this Electron keeps a failed import of
  the file for the window's life, so a retry could load nothing. Newer
  Chromium releases fetch such a file again; the built-app test
  (tests/e2e/start-measure.spec.ts) turns red at that Electron upgrade, and a
  Retry can come back then.
- The saved drawings are read at a canvas's first open. Nothing is written over
  them before that read, and a read that fails locks saves.
- The ledger's clean-up runs when the first line of a new day is written (no
  timer), never before the window has drawn. It deletes only files of the exact
  names the app writes, in its own folder, not links, older than 30 days, never
  today's. What's new says so.
- The daily copy takes the files the app knows by name, not every .json:
  CONFIG_FILES, and what a person chose or what decides which account a session
  runs on or is counted under (the GitHub accounts and settings, the account
  marks, and the session, config and tab account records; config-dir-files.ts).
  Left out is only what is fetched or read again, the side copies the app sets
  aside, and files no code writes any more. The GitHub file is hardened like
  the other secret files, in the folder move too. The test names every file the
  app writes in CONFIG. A new one turns it red when its module asks for the
  folder, when it comes from one of the two places handed the folder (the
  GitHub stores, the model registry), or when it is the name a provider package
  saves its price list as. The folder move still takes everything.
- tests/e2e/start-measure.spec.ts, in the snap e2e job, holds the built app:
  the start scripts hold none of the three late parts and stay under 8,000 KB,
  the stylesheets under 450 KB, and the first open of the canvas under 200 ms.
  It builds no earlier commit: a fixed commit built against the dependencies of
  whatever is under test would break on the next dependency change, and a size
  compared with it wears away as the app grows.

Before and after, as measured on 4bebcadcd by CI run 51546366843 (median of 5
starts, least to most). The panes then still waited the 300 ms above:

| | before | after |
|---|---|---|
| start scripts, KB | 9,583 | 7,513 |
| start stylesheets, KB | 553 | 411 |
| window memory 10 s after first draw, private MB | 81 (80 to 84) | 73 (71 to 76) |
| window memory 10 s after first draw, working set MB | 144 (144 to 148) | 137 (136 to 139) |
| first draw, ms from the page's start | 1,140 (1,056 to 1,192) | 1,028 (904 to 1,036) |
| first draw, ms from the launch call | 1,964 (1,911 to 2,015) | 1,834 (1,789 to 1,864) |
| first open of the canvas, press to first frame, ms | 48 (46 to 49) | 337 (336 to 338) |

With the pane loading itself, the first open is 168 ms (167 to 175), CI run
51556373611 on 6e91cbf1f.

The working day, one run each: beta.41 against the candidate at 4bebcadcd (CI
run 51546366843, both day legs green, 10 tabs working for two hours, GitHub's
Windows runner without a graphics card). That candidate holds all of beta.42
and beta.43 so far, not this piece alone.

| one run each | beta.41 | candidate 4bebcadcd |
|---|---|---|
| log lines an hour | 469 | 138 |
| private memory after start, MB | 1,074 | 690 |
| private memory after the day, MB | 1,164 | 712 |
| private memory after 10 minutes at rest, MB | 1,026 | 568 |
| window's heap after the day, MB | 41 | 23 |
| main process's heap, MB | 26 | 26 |
| processes started an hour | 79,478 | 77,080 |
| file calls an hour | 243,589 | 243,525 |

The line about a turn that reads open again went from 452 an hour to none. What
is left is mostly the minute line and the helper's health line, 60 an hour each.

For review (ADR-009): one new IPC channel, config:load, which reads a config key
from the named set that is not read at start (today the drawings) and refuses
every other key; the daily copy takes fewer files; the app now deletes old
ledger and attachment files.

Left for later pieces: unused files, bridge calls and exports, with a guard;
hook events kept in memory; one publisher for Services and held output for
hidden tabs; status updates that redraw the whole sidebar; a roll-up of old
token rows. In the resources folder: account homes, canvases, Insights runs,
screenshots, files old versions left behind and one unused folder still grow or
stay.
