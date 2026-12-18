# ADR-063: Logs: Keep for deletes index rows in steps, in the worker, and asks first

- Status: Accepted (2.1.3-beta.40, lane LOGS40 PR 4)
- Date: 2026-12-18
- Related: ADR-060 (a conversation is the unit; Delete takes a conversation's index rows and
  never the harness's own file), ADR-009 (the IPC channels, the fragment has the note), ADR-058
  (nothing waits for a drive on the main thread). Numbered 063 by the lane's brief: 060 is the
  newest on the base, 061 is held for another lane's second pull request, and 062 is not known to
  this branch; the number is the next free one at merge.

## Context

The conversation index only grows. Every conversation a person ever had stays in it, so the file
keeps growing, and the only ways to make it smaller were Clear index (everything) and Delete (one
conversation at a time). Someone who wants the last 30 days, or the last year, had no way to say so.

Three things make the obvious answer wrong:

- **The index may be the only copy.** A harness's own transcript file is what the index reads, but
  a person can delete those files, a harness can age them out, and a conversation on a machine that
  is gone has no file at all. Deleting an old conversation's index rows can be deleting it for good.
- **A delete is real work.** A conversation is rows, spans and a full-text entry. A year of them is
  tens of thousands of conversations; one transaction for all of it holds the worker for as long as
  the delete takes, and every Logs page read waits behind it.
- **The worker is the only owner of the file.** The main thread must not wait on the drive
  (ADR-058), and the renderer has no path.

## Decision

1. **Keep for is a setting that names an age.** `loggingKeepDays` is 365, 90 or 30; absent, null
   or any other value is Forever. Nothing is written for a person who never chose it (no default is
   saved), so a beta and a stable install read the same way. The three ages and how a saved value is
   read are one module (`src/shared/logs-retention.ts`), used by main, the worker and the Settings
   group.
2. **One rule says what "older" means, and the count, the export and the delete all use it.** A
   conversation is older than a cutoff when it was shown on the page (it has a reply and a time), its
   last time is before the cutoff, and it is NOT live (no open span on a run that is running). The
   rule is one SQL fragment in `transcripts-db.ts`, shared by `storage()` (the count the dialog
   names), `exportList(cutoff)` (Export first) and `pruneOlderThan(cutoff, max)` (the delete), so the
   dialog cannot name one set and delete another.
3. **The delete goes through the delete a person already presses.** `pruneOlderThan` deletes each
   conversation with `deleteConversation` (the same rows, the same refusal of a live one), oldest first,
   a few at a time. It never deletes a harness's file.
4. **The worker runs it in steps, never on a timer.** A `retention` message (sent at the worker's
   start and whenever the age CHANGES, kept by the supervisor and sent again at every ready; saving any other setting does not restart the chain) starts
   a chain: four conversations a step, `setImmediate` between steps so a query posted meanwhile is
   answered between two of them, the cutoff fixed when the chain starts, and the chain waits for the
   one-time conversation build. At its end, if anything went, one checkpoint, one log line, one health
   beat and the existing "built" notice, so an open list and the Settings group read again. Nothing
   re-arms it: no timer, no interval, no "at midnight".
5. **A shorter choice asks first and a longer one does not.** The dialog (ui/Dialog) names how many
   conversations, read at the moment of the choice, with Export first (the same Export all, narrowed to
   exactly those, Markdown), Delete (saves the setting) and Cancel (the select stays where it was).
   A longer choice or Forever saves at once. A shorter one ALWAYS asks, even when the count is 0. A count
   that is not known is never asked on and never saved on: the index says `ready: false` until the one-time
   conversation build is done (its zeros are no count), and a failed read has no count; Keep for is off in the
   group until it is known, because a count of 0 from a build that has not run would let a shorter age save
   with no dialog and the worker delete everything older the moment the build ended. Delete, Cancel and
   Escape are off while an export runs, so the files are written before their rows go; the dialog is modal
   (focus on Cancel, Tab inside, focus back).
6. **Reclaim space is the clean-up the app already has, asked for.** `reclaimSpace` runs in any state
   (the one-time clean-up's `idle` result is gone; only a call made while the clean-up is pending marks
   it done). It never runs when the drive has not the room (twice the kept data plus a margin, asked of
   `statfs` in the worker) and answers that, with the room it needs, instead. It answers the size before and
   after.
7. **Two settings ride beside it.** `loggingOffProviders` (provider ids, none by default) is read
   where `loggingEnabled` is: a run of a harness in the list is not registered, and `applyLoggingSwitches`
   stops a running one. `loggingSubagents` (on unless false) is carried in the run-start message and
   stored on the run (`runs.subagents`), so a worker restart keeps a run's choice; a run started with
   it off stores no subagent row, and one started before the change keeps what it began with.

## Alternatives considered

- **A timer** (prune daily): rejected. It would delete a person's history while the app was in use,
  with nobody having asked, on a schedule nobody sees. Choosing an age and starting the app are the two
  moments a person can have meant it.
- **One transaction in the main process, or a loop of delete calls from the renderer**: rejected.
  The first blocks the worker and the page for as long as it takes; the second makes the renderer a
  part of a delete it cannot finish if the page is closed.
- **Delete without the dialog, with an Undo**: rejected. There is no way to put back a conversation whose
  file the harness no longer has.
- **A separate "retention" table or a second index file**: rejected. The rule is a predicate over the
  tables that are there; adding state adds a second thing to keep in step.
- **VACUUM after every prune**: rejected. A VACUUM needs room twice the kept data and can take
  minutes; a checkpoint gives back what a prune freed in the log, and Reclaim space is there for the rest.

## Consequences

- A person who chooses 30 days and confirms may lose conversations that exist nowhere else. The
  dialog names the number and offers Export first; the app knowledge, the guide and the tip say so.
- The saved age is applied at every worker start with no further question: the question was asked at the
  choice. A conversation that crosses the line while the app is closed goes at the next start.
- A conversation open in a Logs tab that is hidden can be deleted under it; the page reads again on the
  "built" notice and moves on, as it does for Delete. (Left for the page's own pull request if it is
  wanted to say so.)
- One shared module and one predicate replace what would have been three copies of "older than"; the
  `idle` reclaim state is deleted, which removes a branch from the worker and from the page.
- New channels: `LOGS2_STORAGE` and `LOGS2_RECLAIM`, strict, no argument, no path from the renderer; and
  the Export request gains one optional field, `olderThanDays`, one of 365, 90, 30. They are the
  ADR-009 surface of this pull request (the fragment lists them).
- Review round (same pull request): Delete all is also in the Settings group's Size row (shared dialog, asks
  first), because Clear index left Security and the Logs page cannot be opened with Logging off; the group draws
  only Logging and Size then. The `LOGS2_STORAGE` answer gains one boolean, `ready` (no new channel or argument).
