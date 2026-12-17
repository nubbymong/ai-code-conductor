# ADR-060: Logs: a conversation is the unit, kept as spans over runs

- Status: Accepted (2.1.3-beta.40, lane LOGS40 PR 1)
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
   the conversation shows: a run, a first and a last row index).
2. **A file joins the conversation it continues, or is its own.** A new file joins an
   existing conversation of the same harness and project folder when at least
   `JOIN_MIN_MATCHES` (3) of its first `JOIN_SCAN_ROWS` (50) rows are equal there (same
   role, time and words), at least one of them text (`decideJoin`,
   `src/main/logging/conversations.ts:120`). A row whose time is at or before the
   conversation's last time when the run begins to write it is a copy, and only the
   leading rows of a run's stretch can be copies (`leadingCopies`, `:45`): a replay on
   resume is the copy, the first row after it is new and every later one is shown. A
   continuation in the same session makes none, and the shown spans of a conversation
   never overlap in time. A copy is not in a span, so a conversation shows each row once
   and search places each hit once. A file with no project folder joins nothing.
3. **A title is chosen, never typed.** The name the user gave the session; else the
   harness's own title; else the first prompt that says something (at least
   `TITLE_MIN_WORDS` (6) words); else the last run's config label (`chooseTitle`, `:110`).
   A custom title is never replaced by an automatic one.
4. **A user row has a kind**: message, command, background, interrupt, compaction or
   context. A command, a background result, an interruption, a compaction and a context
   line are drawn as one quiet line; only a message counts as a prompt and gives the
   outline a tick. Parsers record the kind (`PARSER_VERSION` 3, so an older file is
   read again once).
5. **Built once, in the background, asking nothing.** The first start after the update
   builds the tables in steps (`buildStep`, `transcripts-db.ts:352`): 12 s after the
   worker starts, four runs a step, oldest first, 10 ms between steps, each step one
   transaction. The page shows grey bars and a `built` notice ends them. Afterwards the
   worker keeps them up as rows arrive and a run ends; nothing is rebuilt.
6. **The rail is gone.** `rail_buckets` and its trigger are dropped, and the full-text
   trigger is narrowed to `AFTER UPDATE OF content`, so a change to a column nothing
   searches no longer rewrites the index. A one-time LOG1 clean-up is keyed on
   `meta('cleanup')`, so an install that has not run it still does, and one that has
   does not run it again.
7. **Five channels in place of four.** `LOGS2_CONVERSATION_GROUPS`,
   `LOGS2_CONVERSATIONS` (keyset page of at most 200 rows, `before` a time and an id),
   `LOGS2_OUTLINE`, `LOGS2_CONVERSATION_FOR_SESSION` and `LOGS2_DELETE_CONVERSATION`.
   Reads take a scope of a session or a conversation, never both. The slot,
   turn-summary, delete-slot and session-config channels are removed.
8. **The page is the approved Logs page v2**: the list of groups on the left (Recent,
   Projects, Machines, Accounts, Dates), the open conversation on the right with the
   outline beside it, search matches in the list in place of the groups. It is made of
   existing parts: the page frame, the shared dialog and item menu, the harness mark
   and the accounts chip.

## Rejected

- **Keep slots and join them in the page.** Every read would join runs on every
  render, and the copies would still be in search. Rejected: the join is done once, where
  the rows are.
- **Store a conversation's rows in its own table.** Doubles the index, which ADR-057
  just halved. A span is three integers.
- **Delete the copies.** The index is the only copy of a conversation whose file is
  gone. A copy is hidden, never deleted; a delete of the conversation removes them with it.
- **Keep the rail as a second view.** Two ways to read a conversation and a table kept
  by a trigger on every insert, for a drawing the outline gives from the prompts alone.
- **A custom chip, harness mark and menu for the page.** The existing ones were used
  (`HarnessPill mark`, the accounts `Chip`, `ItemMenu`); a second copy of each is a part
  to maintain.

## Consequences

- A resumed conversation is one row, found once. A conversation is called by what
  it was about.
- The first start after the update spends a few seconds of background time for each
  few runs, and none on a later start. A long history takes longer; nothing is asked.
- A file whose first rows do not equal an older conversation's rows (for example, a
  resume that began from a summary) is a conversation of its own. That is the safe
  error: nothing is hidden that should be shown.
- The copy rule assumes time rises through a file; a file whose times go back is
  read as having copies only at its start.
- What this pull request leaves (the reading views, the actions on a conversation, the
  settings, and the remote machines' conversations) is named in the lane's fragment.
