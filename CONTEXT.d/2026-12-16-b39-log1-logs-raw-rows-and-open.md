## 2026-12-16 -- LOG1: Logs stops storing records it does not read, and opens fast (beta.39)

Branch `fix/b39-logs-raw-rows-and-open`, base `ef74783ac`, one PR. Not started: LG1 (the
Logs page doing nothing while hidden) and PAGE39 PR 2 (a page keeps its view state);
their merge notes are at the end. The owner's screen on 2.1.3-beta.38 was a page full of
grey "unsupported entry" rows, and conversations that took many seconds to open or ended
in "couldn't load this transcript". ADR-057 has the decision; this is what changed.

### What changed

- No record the app does not read is stored. The seven internal names (api-request,
  api-request-blob, data-flow-records, file-history-delta, atis-latch, session-owner,
  bridge-session) join `SKIP_TYPES` (`transcript-normalizer.ts`). Any other type, and a
  user or assistant entry the normalizer cannot read, gives no row: `stats.unknown` counts
  it and `stats.unknownTypes` names it through `recordTypeName`. The worker logs
  `[normalize] skipped a record type it does not read: <name>` once per name per worker
  life (64 names at most). `yieldsRows` is false for them, so no divider is left. `raw` is
  no longer written (the column stays in the DDL, NULL from now); `'unknown'` leaves
  `MessageKind`; both parser versions are 2. The Codex normalizer does the same.
- A page holds no unknown row: the three page statements add `m.kind <> 'unknown'`, and the
  transcript draws nothing for one (no empty wrapper either).
- The one-time clean-up, in the log worker. The schema's first line is
  `PRAGMA auto_vacuum = INCREMENTAL`. A file with no `rail_buckets` table (every earlier
  file, and a new one) is marked `cleanup = pending` with the cursor `MAX(id) + 1`; the
  worker starts 10 s after ready, one transaction over 2048 ids a step, the next 10 ms
  later. A step deletes `kind = 'unknown'` rows with empty content and no tool fields,
  recounts the rail rows of the buckets its range holds (replace, never add) and saves the
  cursor. At the end `reclaimSpace` runs one VACUUM where the file is not yet INCREMENTAL,
  after a free-space check on the database's folder and the temp folder, and writes
  `done`. One log line when it ends (only when it removed rows or compacted the file; a new
  file says nothing) and one health beat. `checkpoint()` now runs `incremental_vacuum` first, so
  Delete slot and Clear all give their space back.
- The rail reads a small summary. `rail_buckets` (a bucket is 32 idx of a run) is kept by
  the `messages_rail` trigger; `turnSummary` reads it joined to `runs`, never `messages`;
  `rail-items.ts` groups buckets into at most 2000 items, never across runs, with the item
  shape it always had. `idxToBucket` places a hit or the viewport by containment. The rail
  takes `enabled` (the page passes `!loading || messages.length > 0`), so the page's read is
  posted first. No state or effect was added, so the page-effects ratchet is unchanged.
- The rail's cells share its height (no gap, `flex: 1 1 0`, `min-height: 0`, a divider
  grows 2). A pre-existing defect: a long slot's rail drew little or nothing.
- Surfaces: two lines under 2.1.3-beta.39 in `changelog.ts` and `CHANGELOG.md`, and one
  sentence in `app-knowledge.ts` on what the logs index keeps. No warning (see the defaults).

### The audit's numbers (sizes and times only)

On the installed index at 2.1.3-beta.38 (read-only; timings on a copy): 2.4 GB, 79% of it
rows the app never reads: 1,572,241 rows of kind `unknown` (60 to 65% of all rows), 1,594 MiB
of `raw`. The first page of a 553,746-row slot held 94 of them in 100. `turnSummary` of that
slot: 12.2 to 16.3 s cold, 0.79 to 0.90 s warm, 40.8 MB; the biggest slot (676,385 rows) 22.1 s
cold, always past the 15 s timeout. On the copy: deleting the unknown rows took 12.4 to 31 s,
and `auto_vacuum = INCREMENTAL` then VACUUM 6 to 10 s, taking 2,402 MiB to 513 MiB; a
pre-counted summary answered in 27 ms with 0.1 MB. These are the numbers the design was
measured against; no test asserts a time.

### Owner-question defaults taken (all can be answered later)

- One path for every scope, 32 idx a bucket (not one item a row for a small scope).
- The VACUUM asks for twice the kept size plus 64 MiB free on the database's drive and on
  the temp folder's drive; without it the file waits for the next start.
- `listSlots` still counts `messages` (not changed).
- No warning in What's New: the clean-up asks nothing and removes nothing the user can read.

### How it was proven

Red then green for each step (see the commits). The database and worker native tests
(`transcripts-db.native.test.ts`, `transcripts-cleanup.native.test.ts`,
`transcripts-worker.native.test.ts`) run under Electron-as-Node in CI only; on this PC they
were run through a stand-in for better-sqlite3 built on `node:sqlite`, so their first real
run is the CI native job. The CI run, its link and its job results are in the PR and the
lane's report.

### ADR-009 note (for the pre-stable round)

No ADR-009 path is touched: no IPC handler or channel, no preload, no ipc-channels file, no
Conductor MCP server, no PTY argument, no credential or keychain code, no updater path, no
file path crossing the resources folder, no webPreferences, no dependency bump. The
turn-summary channel keeps its shape (the schema, the handler, the preload type and the item
type are unchanged); the worker returns the same item shape, fewer items. Four points to
attack:

1. The clean-up deletes by a fixed predicate in code (kind unknown, empty content, no tool
   fields), never from any input, and a test proves every page and every search returns the
   same before and after.
2. A record type read from a local transcript reaches the log only through `recordTypeName`
   (1 to 64 of `[A-Za-z0-9_.-]`, else `(other)`; at most 64 names a worker life), so a crafted
   transcript can put no control character in the log and cannot flood it.
3. The one full VACUUM runs only after a free-space check on both drives it writes to, and a
   missing or failing `statfsSync` answers no, so it cannot fill the system drive.
4. Skipping unknown types means a future record type that carries conversation text is not
   indexed until a build reads it; its name is logged once, and the source file stays the
   truth while it exists.

### Known limit

An older build run after this one writes unknown rows again, and the clean-up, recorded done,
does not remove them. Pages and the rail still leave them out; only the space is not given
back. An older build opens a cleaned file as it is.

In the first minute after the first start the rail of an old conversation can be partial: its
summary is filled by the clean-up as it goes (newest ids first, starting 10 s after ready, about a
minute on the largest index measured) and by the trigger for new rows. A conversation opened in
that window can draw a rail that is empty or shows only its newest part, at the rail's full
height. The page is right (it never reads the summary). Choosing another conversation and back,
or leaving Logs and returning, fixes the rail (clicking the conversation that is already selected
does not). Reading from `messages` while the clean-up is pending would bring the slow read back,
and a refresh signal is another part to keep; neither was built.

### Merge notes

- LG1 (`feat/b39-logs-idle`) also edits `transcripts-worker.ts`: LG1 rewrites the timers in
  `open`, the health beat, `stop`, `stopTailsForRun` and drainTail's final drain, and adds a
  `follow` message. Keep both. LOG1's clean-up timer is its own variable, not the tail timer,
  and is not gated by follow: it is the one piece of work that runs while no Logs view is on
  screen, bounded and once. LG1's list of what still runs gains it. Keep "health posted once
  when the clean-up ends" beside LG1's health rules. In `GlobalLogsView.tsx` LOG1 changes only
  `SlotTranscriptPanel`'s `TimelineRail` props. LOG1 does not touch `useWindowedTurns.ts`,
  `LogsPane.tsx`, `log-supervisor.ts` or `logs2-handlers.ts`. Either order works.
- PAGE39 PR 2 owns "a page keeps its view state across hide and show" for every page, Logs
  included, and the listSlots read at a show. LOG1 owns the rail's fetch (`enabled`, deps
  `[scopeKey, enabled]`), `idxToBucket`, the rail's layout and `SlotTranscriptPanel`'s
  `enabled`. After LOG1 a rail read at a show costs one small indexed read; a rule that keeps
  the rail's items across a show builds on LOG1's effect, not the old one.
