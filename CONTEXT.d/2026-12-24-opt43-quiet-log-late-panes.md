## 2026-12-24 -- A lighter start, a quieter log, and two folders that no longer grow (lane OPT43, PR 2)

Why: the window read one script of 9.8 MB before it drew, with the drawing
library and two panes in it whether or not they were opened; two log lines were
about half of all lines; the channel ledger's clean-up had no caller; the daily
copy of CONFIG took every .json.

What changed:

- A turn's "reads open again" line is written only when a decision waits for
  that session, in the same words. The repeated sign-in check's two lines are
  written for an account's first check of a run and when the answer changes.
- The Agent Canvas and the browser pane load when first opened
  (components/latePanes.tsx: a quiet frame, then the pane; a part that will not
  load says so in the pane and offers Retry once). The saved drawings are read
  at a canvas's first open. Nothing is written over them before that read, and a
  read that fails locks saves.
- The ledger's clean-up runs when the first line of a new day is written (no
  timer), never before the window has drawn. It deletes only files of the exact
  names the app writes, in its own folder, not links, older than 30 days, never
  today's.
- The daily copy takes the files in CONFIG_FILES (the secret ones with their
  mode), not every .json. The folder move still takes everything.
- tests/e2e/start-measure.spec.ts, in the snap e2e job, compares this build with
  the one it started from: the start file, the window's memory, the first draw
  and the first open of the canvas.

For review (ADR-009): one new IPC channel, config:load, which reads a config key
from the named set that is not read at start (today the drawings) and refuses
every other key; the daily copy takes fewer files, the secret ones as before;
the app now deletes old ledger and attachment files.

Left for later pieces: unused files, bridge calls and exports, with a guard;
hook events kept in memory; one publisher for Services and held output for
hidden tabs; status updates that redraw the whole sidebar; a roll-up of old
token rows. In the resources folder: account homes, canvases, Insights runs,
screenshots, files old versions left behind and one unused folder still grow or
stay.
