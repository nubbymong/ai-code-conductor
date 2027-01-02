# ADR-057: The logs index keeps only what a transcript shows, and the timeline rail reads a summary

- Status: Accepted (2.1.3-beta.39, lane LOG1)
- Date: 2026-12-16
- Related: ADR-009 (the lane's fragment has the note; no path in its table is
  touched). Numbered 057: ADR-055 is the last ADR at this lane's base, and 056 is taken
  by another lane's ADR that has not merged yet. The number is the next free one at merge.

## Context

On 2.1.3-beta.38 the owner's Logs page showed a full screen of grey "unsupported
entry" rows, and opening a conversation took many seconds or ended in "couldn't
load this transcript". A read-only audit of the installed index, and timings taken
on a copy of it, found three causes.

- 79% of a 2.4 GB `transcripts.db` was rows the app never reads: 1,572,241 rows of
  kind `unknown` (60 to 65% of all rows), each with empty content and the whole
  JSONL line in `messages.raw` (1,594 MiB). They are Claude Code's internal record
  types, written since about October (copies of its API requests, a data-flow
  record, a file-history delta and a few more), which the normalizer did not know,
  so each became an `unknown` row. No statement selects `raw`; the INSERT is its
  only use. The page drew each row as the words "unsupported entry": 94 of the
  first 100 rows of a 553,746-row slot.
- Opening a slot was slow because of the rail, not the page. The windowing hook
  runs in the page's parent, so React ran the child rail's effect first, and
  `turnSummary` (every row of the slot, no LIMIT: 12 to 16 s cold, 22 s for the
  biggest slot, 40 MB through three processes) was posted to the worker before the
  first page. The worker handles one message at a time, so the page's 1 ms read
  waited behind it, and past the supervisor's 15 s timeout it read "couldn't load".
- `auto_vacuum` was NONE on every file made so far, so no delete gave space back:
  Delete slot and Clear all included.

80% of the indexed source files no longer exist on disk: for those conversations
the index is the only copy, so nothing a page, the rail or search can show may be
deleted.

## Decision

1. **A record the app does not read is skipped and counted, never stored.** The
   seven internal names join `SKIP_TYPES`. Any other type, and a user or assistant
   entry the normalizer cannot read, gives no row: `stats.unknown` counts it and
   `stats.unknownTypes` names it, through `recordTypeName` (1 to 64 characters of
   `[A-Za-z0-9_.-]` as given, anything else `(other)`; at most 32 names a
   normalizer). The worker logs each name once per worker life (at most 64 names).
   `yieldsRows` is false for these records, so a not-indexed stretch made only of
   them leaves no divider. `raw` is no longer written (the column stays, NULL, so
   old and new files share one schema and an older build still opens the file);
   `'unknown'` leaves `MessageKind`. Both parser versions go to 2. The Codex
   normalizer does the same.
2. **No unknown row on a page.** The three page statements add
   `AND m.kind <> 'unknown'`, so a page holds real rows even where the clean-up has
   not reached. The transcript draws no row for one.
3. **A one-time clean-up, in the log worker, resumable.** The schema's first line
   is `PRAGMA auto_vacuum = INCREMENTAL` (it takes effect on a new file; on an
   existing one it names the mode the next VACUUM applies). Opening a file with no
   `rail_buckets` table (every file an earlier build made, and a new one) writes
   `meta cleanup = pending` and the cursor `MAX(id) + 1`; nothing else runs at
   open. The worker starts 10 s after ready; each step is one transaction over 2048
   ids, newest first: delete the rows of kind `unknown` with empty content and no
   tool fields (a fixed predicate; a row that carries anything is kept), recount
   the rail rows of every bucket the range holds (a replace, never an addition, so
   a row a new insert placed below the cursor is counted once and a step repeated
   after a crash changes nothing), save the cursor. The next step is armed 10 ms
   later, so queries and tail ticks run between steps. At the end, one VACUUM
   (where the file is not yet INCREMENTAL) when both the database's folder and the
   temp folder have twice the kept data plus 64 MiB free; with no room it says so
   once, changes nothing and tries at the next start. A file this build made needs
   only `incremental_vacuum`. `checkpoint()` runs `incremental_vacuum` before the
   WAL checkpoint, so Delete slot and Clear all give their space back from then on.
4. **The rail reads a per-bucket summary, after the page.** `rail_buckets`
   (`runId`, `bucket = idx >> 5`, first idx and time, a count for each kind) is kept
   by one AFTER INSERT trigger on `messages` (kind other than unknown), and
   `turnSummary` reads it joined to `runs`, never `messages`; `rail-items.ts` groups
   the buckets into at most 2000 items, never across runs, the same item shape as
   before. `idxToBucket` places a hit or the viewport by containment. The rail takes
   `enabled`, which the page derives from the hook's state
   (`!loading || messages.length > 0`), so the page's read is posted first and the
   rail's only after it lands or fails. The rail's cells share its height (no gap,
   each `flex: 1 1 0`, `min-height: 0`), as the viewport band already assumed.

## Rejected

- **Store the unknown rows hidden.** A hidden row still writes 60% of the rows and
  inflates every count, scan and WAL write with no reader; without its line it
  holds nothing to map later, and with its line it is today's bug. No re-ingest
  exists to replay a stored line under a later parser.
- **A per-type count table.** A part to keep that no screen reads; the once-a-name
  log line and `stats.unknownTypes` carry the same.
- **`VACUUM INTO` and a file swap.** More parts and a second copy on disk; one
  in-place VACUUM does it.
- **A per-day summary table.** Cheap to read but it cannot place a search hit or the
  viewport; a per-bucket table is exact for every scope and is kept by one trigger.
- **A second connection or a worker thread for the rail.** better-sqlite3 is
  synchronous; once no query is long, a priority queue buys nothing.
- **A folded line ("N internal records").** A state with no action, against the
  rule of no explanatory text on screen.
- **`auto_vacuum = FULL`.** FTS5 frees and takes pages at every merge; FULL would
  move pages and truncate at those commits. INCREMENTAL lets them be reused and
  gives space back only where the app asks.

## Consequences

- A conversation opens at once, and what the page can show is unchanged: nothing
  readable is deleted. A copy of an installed index went from 2,402 MiB to about
  515 MiB, and the first page of a slot no longer waits on a query.
- **Known limit.** An older build run after this one writes unknown rows again, and
  the clean-up, recorded done, does not remove them. Pages and the rail still leave
  them out, so nothing shows; only the space is not given back. An older build opens
  the cleaned file as it is (`raw` is still a column; it keeps the new table and
  trigger, and the trigger ignores its unknown rows).
- **Known limit, once, in the first minute.** On a file an earlier build made, the rail's
  summary is filled by the clean-up as it goes (newest ids first) and by the trigger for
  rows stored after the update. The clean-up starts 10 s after ready and takes about a minute
  on the largest index measured. An old conversation opened in that window can draw a rail
  that is empty or shows only its newest part, at the rail's full height as if it were the
  whole conversation. The page is right (it never reads the summary). The rail reads again
  only when the conversation changes or the page is shown again, so choosing another
  conversation and back, or leaving Logs and returning, fixes it (clicking the conversation
  that is already selected does not). Reading from `messages` while the clean-up is pending
  would bring the slow read back, and a refresh signal is another part to keep; neither was
  built.
- **Risk.** A future record type that carries conversation text is skipped quietly
  until someone reads the log: the once-a-name line names it, and the source file
  stays the truth while it exists.
- The VACUUM holds the file for several seconds, once, at the first start after the
  update; a query posted meanwhile waits inside the 15 s timeout. A kill during it
  rolls back and leaves the state at `vacuum`.
- `listSlots` still counts `messages`; it was not changed.
