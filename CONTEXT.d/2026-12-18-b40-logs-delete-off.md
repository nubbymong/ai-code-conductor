## 2026-12-18 -- LOGSDEL40: Size and Delete all when the app was started with Logging off (beta.40, #804)

Branch fix/b40-logs-delete-off, made from 4ae84dce5 (the tip of feat/b40-logs-settings, LOGS40 pull request 4).
A small lane on top of that pull request; it ships in 2.1.3-beta.40 and adds one line to that entry of the changelog.
The aggregate merges feat/b40-logs-settings and its merge fixes first, then this branch (see "At the merge").

### The gap

When the app STARTS with Logging off, no log service runs: `initLogging` takes its Logging-off return before the
supervisor is built, so there is no worker and the database library is never loaded. The handlers' `q()` then
throws, `LOGS2_STORAGE` rejects, Size reads a red "Unavailable", and Reclaim space and Delete all are off. A person who
turned Logging off for privacy could not empty what was already stored without turning Logging on and restarting,
which re-opens the index (and resumes indexing) just to delete it. The old Clear index had the same gap. Found by the
LOGS40 pull request 4 recheck. (The group's Delete all worked only when Logging was turned off DURING the run, because
the supervisor then keeps running until quit.)

### The decision: main deletes the files itself (no SQLite, no new process)

With no service, main measures and deletes the index files with plain file calls, from the one path it owns.
Rejected: forking the log worker for one call (its open resumes tails, which is indexing, arms the conversation build and
runs migrations; it needs a new worker mode, loads the native library while Logging is off, and erases less on a file made
before auto-vacuum, because clear-all deletes rows and the file stays). Rejected: "mark for delete at the next start"
(it does not empty the index now and adds a persisted marker that must run before `initLogging`).
Deleting the whole file is a stronger erase than the worker's clear-all.

### What changed

- `src/main/logging/closed-index.ts` (new; node:fs/promises, node:os and node:path only, never the database module or
  Electron): `closedIndexBytes(dbPath)` and `deleteClosedIndex(dbPath)` over four fixed names, `transcripts.db`, then
  `-wal`, `-shm`, `-journal`. Injectable `lstat`, `unlink` and `homedir`, as logs-wipe.ts is. It refuses (a
  `ClosedIndexError` with reason `refused`, and nothing deleted): a data folder that is a link or not a folder, a link
  (symlink or junction), a hard link (`nlink` above 1) or a directory at any of the four names, anything at or under
  `~/.claude` (compared in lower case), and any path that is not absolute or is not named `transcripts.db`. Every check
  runs for every name before the first delete. Sizes come from lstat only. A missing folder or name is 0 B; an unlink
  that finds the file gone counts as removed. A file that cannot be removed (on Windows SQLite opens without delete
  sharing, so a file a process holds fails its unlink) stops the delete there with reason `in-use`, the system's code,
  and the NAMES removed and left. No error carries a path or the system's message.
- `logging-service.ts`: `_closedIndex` is set only on the Logging-off return, from the `dbPath` main gave
  `initLogging` (index.ts), and `closedLogIndex()` says it. It is never set when a service was built or a start threw
  after forking (a worker may then hold the file), and it is cleared at quit. `initLogging` does nothing once the run is
  dark: Logging turned on later, or a second call, builds nothing until the app restarts, so nothing can start reading
  the files while they are deleted.
- `logs2-handlers.ts`: `CLEAR_ALL` gains the strict no-argument check (it ignored extra arguments before). With
  `closedLogIndex()` set, `CLEAR_ALL` runs `deleteClosedIndex` and answers `{deletedRuns:0,deletedMessages:0}` (both
  callers drop it), and `STORAGE` answers `{bytes, conversations:0, ready:false, closed:true, older:{...0}}`. A failure
  is logged (names and code only) and rejects with a generic message. With a service running both routes are exactly
  what they were. `RECLAIM` is unchanged (it rejects: nothing is open to compact).
- `LogsStorage` (shared) gains `closed?: true`. `LogsSettings`: Reclaim space is not drawn while closed; the dialog says
  "All conversations" (no count is known, as while the build is not done); and a Delete all that fails reads Size again,
  so after Cancel Size shows what a file in use left (a second Delete all finishes it).
- Surfaces: the Ask Conductor knowledge (`app-knowledge.ts`) and the guide (`USER_GUIDE.md`) say it works also after
  a start with Logging off; one line in the beta.40 changelog entry (and `CHANGELOG.md`). The tips and the training step
  say nothing that is wrong, so they are unchanged.

### Tests (red first: commit ef6ad2af9 fails, the fix goes green)

New `closed-index.test.ts` (real temp folders, injected lstat for the folder-link, symlink and hard-link cases; every
refusal, the delete order, the neighbours that must stay: `logging-gaps.json`, settings, a `.bak`, an `exports/` folder;
a database in use; a `-wal` in use after the database; a second Delete all finishing it; no path in an error), `closed-index-links.test.ts` (a REAL junction; it plants a
link, so it carries the host quarantine header and runs in CI only),
`logging-service-closed-index.test.ts` (the latch), additions to `logs2-ipc-handlers.test.ts` (routing, the strict
arguments, no path in the answer, no file call at registration, the sender gate) and `settings-logs.test.tsx` (closed
state, Reclaim not drawn, the failed delete re-read, a failed read with Logging off is still a red Unavailable). One
native test in `transcripts-db.native.test.ts` pins the bundled SQLite rule the delete order relies on (a `-wal` beside a
removed database is dropped, never read back); it is a characterisation and passes before the fix, and it runs in CI
(`npm run test:unit:native`), not on the author's machine.
Mutants, each turned red by a named test and put back: folder link check dropped; wal-first order; the latch dropped (route
by "no service" only); the dark early return dropped; `CLEAR_ALL` without the no-argument check; the closed handler taking
the path from the renderer; unlink errors swallowed; a symlink, a hard link, a directory at a name not refused; `~/.claude`
not refused; the file-name check dropped; the error rethrown with its path; Reclaim drawn while closed; the closed Size
route removed.

### ADR-009 (security-sensitive)

A new deletion path in main, reachable from the renderer through two IPC channels (`LOGS2_CLEAR_ALL`, `LOGS2_STORAGE`). The
adversarial pass is carried by the beta.40 aggregate before its pull request to beta. To attack: (1) provenance: any renderer
argument to either channel, and the path only from `initLogging`'s own `dbPath`; (2) the sender gate (`handleFromApp`);
(3) links: a folder junction or symlink, a link or hard link or directory at each name, a swap between lstat and unlink
(residual: a same-user process; the names are fixed, so it gains nothing it could not do itself); (4) scope: exactly four
names, never recursive, never `logging-gaps.json`, settings, exports, harness transcripts, or `~/.claude`; (5) a live
holder: a service present, a start that threw after the fork, a second `initLogging`, Logging switched on during the
delete, a double click, a second app instance (production holds the single-instance lock; two dev runs sharing one
dev data folder on macOS or Linux are not protected, a dev-only residual); (6) partial failure: lock each name in turn and
check what is left and that the next start brings nothing back; (7) disclosure: no path in an error or an answer;
(8) cost: no file call before the group is on screen (the calls are inside the two handlers); (9) the service route is
unchanged when a service exists.

### At the merge (LOGS40 pull request 4 fixes meet this branch)

This base does not have the merge fixes. After they are in: replace the wording "after a start with Logging off, turn
Logging on, restart the app, then Delete all" on every surface with "Delete all works with Logging off" (the knowledge, the
guide, the changelog line, the tips); remove the known-issues entry in `app-knowledge.ts` that gives that workaround; remove
the "Off" word shown in place of a red "Unavailable" while Logging is off (a failed read is a real failure again) and flip its
test in `settings-logs.test.tsx`.

### Limits

A data folder that is itself a junction stays refused while no service runs (Size says Unavailable; turn Logging on and
restart to delete). A database the worker cannot open (corrupt) can now be deleted by turning Logging off and restarting.
The SSH statusline blast radius is not touched; no e2e spec changed.
