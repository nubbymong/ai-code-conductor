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
   a tick. A prompt typed while a reply runs is the reader's and is counted once.
   Parsers record the kind from now on (`PARSER_VERSION` and `CODEX_PARSER_VERSION` 3).
   Nothing compares a stored file's parser version with the current one, so an older
   file is NOT read again: its rows were stored with kind `message`, and the one-time
   build files each of them once from its text (`classify` in `buildStep`), without
   opening the file. The version is a label on the file for a later change to read.
6. **Built once, in the background, asking nothing.** The worker starts the build as soon
   as it is ready (`BUILD_START_MS` 0), and arms the LOG1 clean-up 10 s after the build
   has ended (`CLEANUP_START_MS`), so the build is never waiting behind a VACUUM and the
   clean-up never runs under the build. The build goes in steps (`buildStep`): four
   runs a step, oldest first, 10 ms between steps, each step one transaction. A run
   whose step throws is stepped past, so one bad run cannot hold back the others; a
   build that stops on an error says so (`failed`), the page shows "Could not load" with
   Retry, and Retry (the `retry` flag of the groups channel) arms it again. The page
   shows grey bars until a `built` notice ends them, and a search typed meanwhile waits
   for it rather than answering "No matches" from an empty table. Afterwards the worker
   keeps the tables up as rows arrive and a run ends; nothing is rebuilt. Cost: about
   0.5 s of worker time for 2,501 made-up runs on a development PC in the review round; a
   real history has longer runs and was not read, so it is not a measure of one.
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
   this computer first. It is made of existing parts: the page frame, the shared dialog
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
  later start. A long history takes longer; nothing is asked.
- A file whose first rows do not equal an older conversation's rows (for example, a
  resume that began from a summary) is a conversation of its own. That is the safe
  error: nothing is hidden that should be shown.
- The copy rule assumes time rises through a file; a file whose times go back shows
  those rows, because they are of the run that wrote the last shown row.
- What this pull request leaves (the reading views, the actions on a conversation, the
  settings, the session pane's own empty state, and the remote machines' conversations)
  is named in the lane's fragment.
