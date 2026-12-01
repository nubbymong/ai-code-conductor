## 2026-11-30 -- aicc_planning#466: after a hard stop, a restored tab resumes its newest conversation

**Problem.** After an OS crash, a power loss or a killed main process, a restored
Claude Code tab resumed the conversation it was on at the last save of the tab
list. A `/clear` or `/resume` since then rebinds the tab in main and writes the
`session_conversation` row, but saves nothing, and restore read only
`session-state.json`. The spawn's resume bind then wrote the old conversation
over the newer row. The ticket's cause was confirmed on `origin/beta` 82c146fd
before any change.

**Fix (ticket fix direction items 1 to 4; item 5, telling the user after an
unclean stop, is out of scope).**

1. Save on every move. The binder's `onExactBind` (fired only for a committed
   bind that changed, never for a repeat of the same path) now also calls
   `onConversationMoved`, which index.ts passes to `initLogging`. It reaches
   `sessionDurability.persistOnMove`. That re-stamps the cached state from the
   binder, as the exit flush does, and writes it only when a tab's
   conversation in it changed. It writes nothing before the first save of the
   run, after a clear, or for a move of a tab the cached state does not hold
   (its own save holds it; such a move is no reason to rewrite the others).
2. Prefer the newer record at the start. `session:load` now runs
   `loadNewest`: `load()`, then `session-restore-newest.ts`. A Claude Code tab
   takes its own row (keyed by the tab's id, never the newest file in a folder)
   when the row is newer than the file's last write (`resumeTargetsAt`,
   below) or names the conversation the file saved the tab as bound to
   (below), names a different
   conversation, and its transcript is there with a readable head. This runs
   before any restored tab spawns, so the first spawn resumes the newer
   conversation and its resume bind keeps the row on it. If a row would put a
   tab on the conversation another tab is restored on, that tab keeps its saved
   target. This is checked again until no two tabs share one (a clash only
   comes from a lost row; the database keeps one row per conversation). The
   logging worker may still be opening its database: a refused read is asked
   again for up to 5 s, then every unread tab keeps its saved target. The start
   log names, per tab, the conversation it resumes and which record gave it.
3. Crash-safe writes. `atomicWriteFileSync` takes `fsync: true`: open the
   staging file (`wx`), write, fsync, close, then rename. Only session-state
   asks for it. The row's upsert is committed with `synchronous=FULL` (set
   before the transaction, put back to NORMAL after it).
4. Comments corrected: transcripts-db.ts (the table and both methods),
   resume-handlers.ts (live bind first, row second, its only caller is Save and
   close), log-supervisor.ts, log-worker-transport.ts, transcript-binder.ts
   and logging-service.ts.

**Decision: a tab bound to a transcript not written yet is saved with that
conversation's id.** Claude Code writes a new transcript at its first message
(after a `/clear`, and in a new tab), so the bind right after it usually names
a file that is not there yet. The tab is then saved with no resume target (the
aicc_planning#104 rule) and, new, `pendingResumeUuid`: the conversation its
bind names (session-resume-enrich.ts). Only main sets it. The renderer never
sets or reads it, but while the resume prompt is unanswered every save of the
tab list hands back, untouched, the saved set the prompt offers, mark included,
so `session:save` must keep it. At the next start a tab saved with no target
takes its own row for that same conversation whatever the file's times say,
once the transcript is there. So a save of the tab list between the `/clear`
and the first message (a tab opened or closed, an account pin), later than
the row, no longer hides it, and a new tab whose first bind lands before its
first save is covered the same way. A bind that decides the target any other
way removes the mark, and a change of the mark alone (a second `/clear` before
the first message) is written. Chosen over a save when the transcript first
becomes readable: that needs a callback on every repeat bind (every hook and
status line tick), a set of owed tabs and a rate limit, and still loses the
tab if the app stops before the next tick.

**Decision: a row is compared with the file's last write, not the tab list's
save time.** `savedAt` moves only at a save of the tab list, while the save on
a move and the exit flush also write every tab's target. Compared with
`savedAt`, the row of a tab's earlier move still counted as newer when the
row of its later move was lost (the logging worker not listening at the bind,
a quit while it was busy, a stop before it committed), and the start brought
back the conversation the tab had left, after a clean quit too. So main now
stamps `resumeTargetsAt` (src/shared/types.ts) at every write it makes: its
own clock, taken just before it reads the binder, the clock the row's
`updatedAt` comes from. The file's targets reflect every row up to that time,
and the start counts a row as newer only when it is later than it (the later
of it and `savedAt`). A refused or failed write leaves the time on disk as it
was, so a row newer than it still wins. A file an older version wrote has no
`resumeTargetsAt` and is compared with its `savedAt`, as before. `savedAt`
itself is still the tab list's own save time. A row the file has seen never
replaces the file's target; a tab can still come back on an older
conversation only when both its row and the file's write of its later move
were lost, or once on a file an older version wrote (see Existing users).

**Log lines.** A save that returns false is logged as "not written (the
read-failure latch REFUSED it, or the write failed)": saveSessionState
answers false for both. The same fix went into the exit flush's and the
running times' lines, which named only the latch.

**Existing users.** A file saved by an older version, with no newer row, or
with rows older than its `savedAt`, restores exactly as before. A user whose
crash left the newer row in place (no start since) is recovered once by item 2
at the first start of this version. A start since the crash already wrote the
old conversation over the row, and nothing is left to recover. The first
start on a file an older version wrote still compares rows with its `savedAt`:
if that version quit cleanly and the row of a tab's last move was lost, the
row of the move before it is newer than `savedAt` and brings that
conversation back, once.

**Limits.** The folder holding session-state.json is not fsynced after the
rename. The synced upsert is pinned by a unit test with a stand-in database;
the native database tests were not run on this PC.

**Tests.** New: tests/unit/main/session-crash-resume-newest.test.ts,
tests/unit/logging/logging-service-conversation-move.test.ts,
tests/unit/main/session-state-crash-safe-write.test.ts,
tests/unit/logging/transcripts-db-synced-conversation-record.test.ts.
Changed: tests/unit/main/app-session-durability.test.ts (session:load through
loadNewest, the binder wiring, the record reader), and
tests/unit/main/session-clear-owed-restart.test.ts (its held-file fault now
also fails the staging file's open, where a fsynced write meets a held file).
Each new test was seen red with its part of the fix undone.
