## 2026-12-18 -- LOGSDEL40: Size and Delete all when the app was started with Logging off (beta.40, #804)

Branch fix/b40-logs-delete-off, made from 4ae84dce5 (the tip of feat/b40-logs-settings, LOGS40 pull request 4).
A small lane on top of that pull request; it ships in 2.1.3-beta.40. The Settings Logs group is new in beta.40, so the lane's changelog
line is folded into that group's own line (one statement, not a feature and its fix). The aggregate merged feat/b40-logs-settings and its
merge fixes first, then this branch (see "At the merge").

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
  `~/.claude` (compared in lower case, by the real paths, with a `\\?\` spelling read as the path it names), and any path that is not absolute or is not named `transcripts.db`. Only symlinks and junctions are
  refused as links (on Windows lstat says a junction is a symlink; the real-junction test ran on windows-2025 in CI). Other reparse points
  (a volume mount point, a cloud-file placeholder) make libuv's readlink fail, and lstat then reads them as a plain folder: they are not
  refused, and they give no more reach, because the log worker opens the same path. Every check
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
- Surfaces: the Ask Conductor knowledge (`app-knowledge.ts`), the guide (`USER_GUIDE.md`), the beta.40 Logs group line of the changelog
  (and `CHANGELOG.md`) and the Logs tip (`tips-library.ts`) say Size and Delete all work with Logging on, turned off in the run, or off since
  the app started. The Feature Guide card (`training-steps.ts`, the Logs card) says "with Logging off, the group keeps Size and Delete all":
  true after this lane, so unchanged. The known-issues entry that gave the restart workaround is gone, and one short entry names the one
  case that stays refused (a data folder that is itself a link, see Limits).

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
Merge round: `closed-index.test.ts` gained two injected-lstat tests (EPERM on the folder, EACCES on the -wal: both refused, no unlink, Size
rejects; each red against its mutant, a folder error read as empty and a name error skipped), `logs2-ipc-handlers.test.ts` one (a refused Size is
written to app.log with its reason and code, no path), `settings-logs.test.tsx` one (Logging turned on in a run that started dark: Size and
Delete all still work, no red tone) and `global-logs-view.test.tsx` four (the Logs page's Delete all dialog says All conversations while the
list could not be read, while the build has given no count, and after a read that a later read lost; a real 0 still says 0 conversations).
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

Named attack points for the beta.40 adversarial pass (the check of this lane listed them as residuals, none is a defect of the lane; no repro
here, the pass decides what to try):
- (a) the renderer can choose the folder of the NEXT start: `setup:setDataDir` takes a path from the renderer, so the path `initLogging`
  keeps at the following start is renderer-influenced. The reach stays four fixed names, no links, nothing under `~/.claude`, and the worker
  would open that same path.
- (b) on macOS and Linux an unlink of a file another process holds succeeds. Production holds the single-instance lock, so only a dev run that
  shares a data folder with another can meet it. On Windows a held file fails with a busy code and is reported as in use.
- (c) a same-user process that swaps the folder for a junction between the lstat and the unlink.
- (d) the closed route removes the whole file, so it also removes `session_conversation` (the tab-resume records) and `meta`, more than the
  service's clear-all removes; the dialog title still fits (Delete all conversations).
- (e) `loggingKeepDays` is a settings key the renderer can write, and it makes main delete rows at every start and at every worker ready, with
  no dialog in main.
- (f) `LOGS2_CLEAR_ALL` takes no arguments, and its only confirmation is the dialog in the renderer: main does not ask.
- (g) the closed route is a third such path (with the retention at start and the service's clear-all): a deletion in main that the renderer
  can reach without main confirming it.

### At the merge (LOGS40 pull request 4 and its merge fixes met this branch)

The aggregate had described the gap this lane closes (Size read Off, Delete all was off, a known-issues entry said to turn Logging on, restart
and then delete). In the merge, this lane's behaviour won in every conflict: the Off word, `sizeOff` and the aggregate's test of it are removed
(a failed read with Logging off is a real failure again, red Unavailable); the known-issues restart workaround is removed; the knowledge, the
guide, the changelog line and the tip say Size and Delete all work after a start with Logging off. The lane's own changelog fix line is folded
into the beta.40 Logs group line. Reclaim space stays in the group with Logging turned off in the same run (the service still runs then) and is
not drawn after a start with Logging off.

Found by the check of this lane, taken after the merge: the Logs page's Delete all dialog (GlobalLogsView) said 0 conversations while the list
could not be read (Logging turned on in a run that started dark brings the page back with no service) and then deleted everything; it now says All
conversations while the count is not known, the rule the group's dialog uses. A refused Size is written to app.log with its reason and code.
ADR-063 carries an addendum for the new path (this lane's ADR-009 surface).

### Limits

A data folder that is itself a junction or a symlink stays refused while no service runs (Size says Unavailable and Delete all is off;
turn Logging on and restart to delete). The known issues carry that as one short entry, as AGENTS.md asks for a shipped limit with a live
workaround. A database the worker cannot open (corrupt) can now be deleted by turning Logging off and restarting.
The SSH statusline blast radius is not touched; no e2e spec changed.
