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
   run, after a clear, or for a tab the cached state does not hold.
2. Prefer the newer record at the start. `session:load` now runs
   `loadNewest`: `load()`, then `session-restore-newest.ts`. A Claude Code tab
   takes its own row (keyed by the tab's id, never the newest file in a folder)
   when the row is newer than the file's `savedAt`, names a different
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
   close), log-supervisor.ts, transcript-binder.ts and logging-service.ts.

**Decision: a save on a move keeps the file's `savedAt`.** Claude Code writes a
new transcript at its first message, so the bind right after a `/clear`
usually names a file that is not there yet. The move is then saved with no
conversation for the tab (the aicc_planning#104 rule). Its row, newer than the
unchanged `savedAt`, is what the next start restores it on once the transcript
exists. Moving `savedAt` forward would hide that row.

**Existing users.** A file saved by an older version, with no newer row, or
with rows older than its `savedAt`, restores exactly as before. A user whose
crash left the newer row in place (no start since) is recovered once by item 2
at the first start of this version. A start since the crash already wrote the
old conversation over the row, and nothing is left to recover.

**Limits.** A save of the tab list between a `/clear` and the first message
in the new conversation, then a hard stop, restores that tab with no
conversation (the resume picker), not the new one: its row is older than that
save. The folder holding session-state.json is not fsynced after the rename.
The synced upsert is pinned by a unit test with a stand-in database; the
native database tests were not run on this PC.

**Tests.** New: tests/unit/main/session-crash-resume-newest.test.ts,
tests/unit/logging/logging-service-conversation-move.test.ts,
tests/unit/main/session-state-crash-safe-write.test.ts,
tests/unit/logging/transcripts-db-synced-conversation-record.test.ts.
Changed: tests/unit/main/app-session-durability.test.ts (session:load through
loadNewest, the binder wiring, the record reader), and
tests/unit/main/session-clear-owed-restart.test.ts (its held-file fault now
also fails the staging file's open, where a fsynced write meets a held file).
Each new test was seen red with its part of the fix undone.
