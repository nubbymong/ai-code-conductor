# ADR-060: Logs: a conversation is the unit, kept as spans over runs

- Status: Accepted (2.1.3-beta.40, lane LOGS40 PR 1; corrected in the review round)
- Date: 2026-12-17
- Related: ADR-057 (what the index keeps; the rail it replaces), ADR-009 (the lane's
  fragment has the note). Numbered 060 by the lane's brief; the number is the next free
  one at merge.

## Context

The Logs page listed slots: one row for each run of a session config, grouped by config.
That is how the index is written, not how a person remembers their work.

- A conversation that Claude Code or Codex resumes continues in a new file. The index
  holds it as two runs, so the list shows two slots, and the newer file repeats the
  older one's last rows (its copies). Search finds a sentence twice, once in each.
- The row said the config's label. What a person remembers is what they asked for.
- The page offered five ways to read a slot and none to say which conversation it was:
  no title, no project, no count of prompts, no mark for one that is live.
- The timeline rail drew every row of a slot from a summary the worker kept in
  `rail_buckets`, kept by a trigger on every insert. A slot has hundreds of thousands of
  rows; the rail, and the grey rows around it, told the reader little a list of their own
  prompts does not.

## Decision

1. **A conversation is the unit.** Three tables, built from `runs` and `messages`
   and never the other way round, so dropping them loses nothing:
   `conversations` (id, title, whether the title is custom, project, machine, account,
   provider, first and last time, live, counts), `conversation_files` (a run's file and
   the conversation it belongs to) and `conversation_spans` (the rows of a run that
   belong to the conversation: a run, a first and a last row index, and whether the
   span is shown or a copy).
2. **A file joins the conversation it continues, or is its own.** A new file joins an
   existing conversation of the same harness and project folder when at least
   `JOIN_MIN_MATCHES` (3) of its first `JOIN_SCAN_ROWS` (50) rows are equal there (same
   role, time and words), at least one of them text (`decideJoin`,
   `src/main/logging/conversations.ts`). A file with no project folder joins nothing.
3. **Copies are found row by row, by who wrote the last shown row.** Every row of a
   joined run is in exactly one span, and a span is shown (`shown` 1) or a copy
   (`shown` 0). A copy is a span too: it is hidden, not left out of the table, so the
   run's rows are all accounted for and Delete takes them with the conversation. The rule
   (`placeRows`, `transcripts-db.ts`): a row is read STRICTLY when it is in a span that is
   already a copy, or when the run that wrote the conversation's last shown row is a
   different run (and the conversation already has a time). A strict row at or before the
   conversation's last time is a copy; the first strict row after it is new, and every row
   after that is shown. A row of the same run as the last shown row is shown, because time
   is assumed to rise through a file. This covers three cases the first rule (only the
   leading rows of a stretch can be copies) got wrong: two live runs writing one file at
   once, where each takes turns being the one that wrote last; a resume whose replay is
   longer than the first rows read; and a replay that follows a divider. A divider (role
   system, kind clear) takes no time of its own: it is neither counted in the
   conversation's first or last time nor able to make the row after it a copy.
   The shown rows of different runs therefore rise in time; the shown spans of ONE
   conversation can still be several and are not each a block in index order.
4. **A title is chosen, never typed.** The name the user gave the session; else the
   harness's own title; else the first prompt that says something (at least
   `TITLE_MIN_WORDS` (6) words); else the first prompt of any length; else the last run's
   config label; else the project's folder; else "Conversation" (`chooseTitle`). A custom title is never replaced by
   an automatic one, and a title is never empty. A tab renamed before its first row has
   been stored keeps its name: the worker holds it and gives it to the conversation when
   the first row is placed.
5. **A user row has a kind**: message, command, background, interrupt, compaction or
   context. A command, a background result, an interruption, a compaction and a context
   line are drawn as one quiet line (which opens to its text on a press, and when it is
   the match the reader picked); only a message counts as a prompt and gives the outline
   a tick. A message another agent, another session or a teammate sent to the session
   (`agent-message`, `cross-session-message`, `teammate-message`) is `background` (it can
   wait in the queue as a prompt does; a label of its own is the other reading). A prompt typed
   while a reply runs is the reader's and is counted once, from the queue's own records
   (`processQueueRecord`, `transcript-normalizer.ts`): an `enqueue` record is the
   prompt's row (when the prompt is absorbed into the running reply it is the only place
   its words are written); a `dequeue` owes one user entry with queued words, and only
   such an entry is taken for the repeat; a `remove` takes out that prompt (the oldest
   when it has no words); a `popAll` empties the queue; a reply of the assistant ends
   what is owed. A user entry with the same words that no dequeue announced is a prompt of
   its own, so a short prompt typed again later ('yes', 'continue') keeps its row.
   Both harnesses' parsers record the kind from now on (parser version 3 in each).
   Nothing compares a stored file's parser version with the current one, so an older
   file is NOT read again: its rows were stored with kind `message`, and the one-time
   build files each of them once from its text (`classify` in `buildStep`), without
   opening the file. The version is a label on the file for a later change to read.
6. **Built once, in the background, asking nothing.** The worker starts the build as soon
   as it is ready (`BUILD_START_MS` 0), and arms the LOG1 clean-up 10 s after the build
   has ended (`CLEANUP_START_MS`), so the build is never waiting behind a VACUUM and the
   clean-up never runs under the build. The build goes in steps (`buildStep`): each
   step takes runs, oldest first, until its 40 ms (`BUILD_STEP_MS`) are used (at least
   one, at most 64), each step one transaction, and the next step is armed at once with
   `setImmediate`, not a timer: on Windows a timer of 0 or 10 ms is 15.6 ms (200
   chained `setTimeout(0)` took 3 s), so the first draft's four runs and 10 ms spent most
   of a long history's wait on timers. A query posted meanwhile is answered in the loop's
   next poll, between two steps; the longest it can wait is one step, which a single long
   run sets (a run is never split). A run
   whose step throws is stepped past, so one bad run cannot hold back the others; a
   build that stops on an error says so (`failed`), the page shows "Could not load" with
   Retry, and Retry (the `retry` flag of the groups channel) arms it again. The page
   shows grey bars until a `built` notice ends them, and a search typed meanwhile waits
   for it rather than answering "No matches" from an empty table. Afterwards the worker
   keeps the tables up as rows arrive and a run ends; nothing is rebuilt. Cost, measured on
   made-up data shaped like a long history (1,357 runs, 1,027,816 rows, 907 files, the
   user rows mixed as a long real history mixes them: mostly background results, about a
   third typed words, a few commands; no real record was read), in one process on a development PC
   (Windows 11, 24 logical cores, Electron's Node 24, the database a file in the OS temp
   folder with a warm cache; a cold disk and a slower machine will take longer):
   four runs a step and a 10 ms timer, the first draft, 341 steps, 4.1 s of work and
   10.1 s from first step to last; 40 ms a step and `setImmediate`, 38 steps, 3.1 s of
   work and 3.1 s from first to last (2.4 s in a second run, 2.25 s on a lighter mix of
   957,092 rows). The wait is now the work, and it stays above two seconds on this shape;
   the page shows grey bars until it ends. A query posted meanwhile waited a median of 43
   ms and 208 ms at the 95th percentile (the first draft: 6 ms and 104 ms), and 334 ms at
   the worst, which is the longest single run; the first draft's worst was 479 ms.
7. **The rail is gone.** `rail_buckets` and its trigger are dropped, and the full-text
   trigger is narrowed to `AFTER UPDATE OF content`, so a change to a column nothing
   searches no longer rewrites the index (the build reclassifies a row's `kind` and does
   not re-enter it in the search index). The old clean-up's step that recounted the rail
   is dropped with it. The one-time LOG1 clean-up is keyed on `meta('cleanup')`, so an
   install that has not run it still does, and one that has does not run it again.
8. **Five channels in place of four.** `LOGS2_CONVERSATION_GROUPS` (answers
   `{ building, failed?, groups }`), `LOGS2_CONVERSATIONS` (keyset page of at most 200
   rows, `before` a time and an id), `LOGS2_OUTLINE` (answers `{ prompts, resumes }`),
   `LOGS2_CONVERSATION_FOR_SESSION` (answers the conversation id with its title and
   whether it is live) and `LOGS2_DELETE_CONVERSATION` (answers `{ deleted }`, or
   `{ deleted: false, live: true }` when the conversation went live). A search hit
   carries its conversation's title and whether it is live, so a conversation opened
   from a match or from Memory is headed with its own name. Reads take a scope of a
   session or a conversation, never both. The slot, turn-summary, delete-slot and
   session-config channels are removed. A page of a conversation is read span by span,
   in the span's own index order, never by sorting the whole run.
9. **The page is the approved Logs page v2**: the list of groups on the left (Recent,
   Projects, Machines, Accounts, Dates), the open conversation on the right with the
   outline beside it, search matches in the list in place of the groups. Recent is
   Live, the days of the last 7, and one Earlier fold that opens Dates; Dates is days
   (the last 7 and the rest of this month), then one fold for each month; Machines puts
   this computer first. A row says the time of day where its group is one day (Recent's
   days, a day of Dates) and its day and month everywhere else, a month included, whose
   rows span many days. It is made of existing parts: the page frame, the shared dialog
   and item menu, the harness mark and the accounts chip. The page's own CSS names its own
   classes and does not reset every button of the page: it is unlayered, so a rule over
   every button beat the utilities of the chip and the transcript's own buttons.

## Rejected

- **Keep slots and join them in the page.** Every read would join runs on every
  render, and the copies would still be in search. Rejected: the join is done once, where
  the rows are.
- **Store a conversation's rows in its own table.** Doubles the index, which ADR-057
  just halved. A span is three integers and a flag.
- **Delete the copies.** The index is the only copy of a conversation whose file is
  gone. A copy is hidden, never deleted; a delete of the conversation removes them with it.
- **Keep the rail as a second view.** Two ways to read a conversation and a table kept
  by a trigger on every insert, for a drawing the outline gives from the prompts alone.
- **A custom chip, harness mark and menu for the page.** The existing ones were used
  (`HarnessPill mark`, the accounts `Chip`, `ItemMenu`); a second copy of each is a part
  to maintain.
- **An id on every message** (a stable key for each row, so a copy could be matched by
  id). A row's identity is its run and index; an id on every message is a column and an
  index on the largest table for a question the time and the writer answer.
- **Asking each helper at search time.** A search would wait on every machine's helper
  and answer differently as one was offline; the index on this computer is read, and
  other machines' conversations are the remote lane's (LOGSR40).

## Defaults taken

- A run that goes back to an earlier file (A, B, A) holds that file only once, so its
  third part is paired with the first file by default (`pairParts`, which reports the
  pairing as `defaulted`; the build counts them). The rows are still placed by the copy
  rule, so a wrong default costs a wrong file key, not a lost or doubled row.
- A first prompt that says nothing (fewer than six words) names a conversation only when
  no other prompt does.

## Consequences

- A resumed conversation is one row, found once. A conversation is called by what
  it was about.
- The first start after the update spends background time on the build, and none on a
  later start. A long history takes longer (about 3 s of work for a million rows on a
  fast PC, see decision 6); nothing is asked.
- A file whose first rows do not equal an older conversation's rows (for example, a
  resume that began from a summary) is a conversation of its own. That is the safe
  error: nothing is hidden that should be shown.
- The copy rule assumes time rises through a file; a file whose times go back shows
  those rows, because they are of the run that wrote the last shown row.
- What this pull request leaves (the reading views, the actions on a conversation, the
  settings, the session pane's own empty state, and the remote machines' conversations)
  is named in the lane's fragment.
