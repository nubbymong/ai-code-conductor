## 2026-12-17 -- FRZ40 pull request 4: the records raise themselves (beta.40)

Built on the beta.40 integration branch with pull request 1 merged, branch
feat/b40-records-raise-themselves. This is the fourth of four pull requests of lane FRZ40 and ships
in 2.1.3-beta.40. The records already held every freeze; nothing said which cause kept coming back,
whose a freeze was (the app's or the PC's), or that a background process had been busy for a day.
This pull request makes the records say it, in the app, without a person reading the files.

### What it does

1. **The usage index counts its events once.** `eventCount()` (`src/main/tokenomics/tk-db.ts`) answers
   a kept number: counted by one statement at the first ask, then moved by committed inserts. A
   rolled-back write and a duplicate row do not move it; a temporary delete trigger forgets it, so any
   delete (including the ones a later pull request adds) makes the next ask count again. The worker's
   pass with nothing new no longer runs the COUNT.
2. **A freeze record carries `cpu { mainMs, lateMs, pcPct }`** on a main-thread freeze (version stays
   1; a line without it still reads). `mainMs` is the main thread's own CPU time inside the stall
   (`process.threadCpuUsage()` read at each look of the jank detector); `lateMs` is the watchdog
   thread's worst late look inside it and `pcPct` the PC's load over it, both from the watchdog's
   worker (`{kind:'load'}` message, answered within 1 s or left out). The worker reads the processors'
   times every second, at every look while the beat stands still (a stall may be on), and once more
   when asked; `pcPct` is the average of the reads over the span, each weighted by the part of it inside
   the span (a first version read once per 5 s tick and took the highest tick that touched the span: it
   had no figure for about half the phases of a 2 s stall, and it could read a quiet stall as busy,
   or a busy one as quiet). With nothing in flight the short
   form now reads **App** (the main thread used 60 % or more of the stall), **PC busy** (the PC was 90 %
   busy, or the watchdog thread was late by a second or half the stall) or **Not tracked**.
3. **The hour's line (`freeze-counts.jsonl`, betas)** gains `starts` (program starts the main thread
   timed: count, total, longest, at most 40 rows), `procs` (each of the app's processes by kind; a
   utility process by its own name, else its service name when that is not the default or an interface
   name like node.mojom.NodeService that every Node worker shares, else the name its Services row gives
   its pid, so the Tokenomics, transcripts and hooks workers are three rows: CPU seconds in the hour and
   working set; at most 24 rows) and `window` (minutes hidden, unfocused, in front). Read once an hour, never at a stall or the
   quit. A line stays within its bound: the file-call rows shrink first, then starts and processes, never
   the window's three figures.
4. **`src/main/freeze-week.ts`** groups seven days of `freezes.jsonl` (and the hourly lines) by cause:
   `causeOf` and `weekOf`. A cause is the file or program the freeze waited on (an IPC call's own
   label gives way to the file or program under it) and the outermost frame in the app's code that
   names a caller, with what only wraps a call skipped (the timing chunk, `timedHandler`, anonymous
   functions, getters, a timer's `run`) and the bundler's one or two digit number dropped (`run2` is
   `run`), so one cause is one row across builds. A file is named only when it is one of the app's
   fixed file names (or a fixed prefix and a mark); any other reads as a file of its kind ("a json
   file"), and a program is named only when the app starts it ("a program" otherwise, also for a start or a
   run of one whose name holds a space or another unusual character, such as `Google Chrome`, or has an
   extension that is not a kind of file, such as `tool.py`: never "a file"): a name can hold
   an account's address or a project. Run on the installed app's own `freezes.jsonl`, the settings.json
   read from the watchdog's timer is one row (26 freezes, 299.6 s over two builds), and the machines call
   reads "existsSync of settings.json from savedSettings". Read once at the start: each file and
   rotation by a tail of at most 4 MB through the async file API (asynchronous), a line parsed only
   when its own time is in the two weeks; the split and the parse are on the main thread, one file to a
   turn (the review measured 15.7 ms at most for a full 4 MB tail). The week says it was read whole
   (`weekRead` on the snapshot) once both files were read: a file that is not there (ENOENT) counts as read,
   and one that cannot be opened (held by another program, no right to it) does not, so the saved list of
   causes already shown is kept and Slow does not come back for them. The snapshot (`DiagnosticsSnapshot`,
   `src/shared/service-health.ts`) gains `week` (at most 8 rows) and `raise`. A freeze recorded later,
   and each hour's processes, join as they come. A stable build reads nothing and sends nothing.
5. **Services, Advanced** has **This week** under Freezes today: Cause, Times, Length, a New mark and one
   Copy (rows only). The Services part of the title bar says **Slow** in amber for a raised cause it has
   not shown, a press opens Advanced at This week, once per cause until Services is opened. Never a toast.
   The causes seen are kept in the settings (`servicesWeekSeen`, through the same `updateSettings` the
   view switch uses), so a restart does not say them again; a cause that leaves the raise (once the week
   is read whole) is dropped from the list, so a return is said again. A helper that waits for the user
   keeps its dot over Slow, a worse state of its own (Degraded, Down) decides first, and a press asks for
   This week only when the part says Slow.
6. **`account-pane.ts` `loadQuietly`** no longer logs ERR_ABORTED (-3) as an error. The load, and the
   recall of a signed-in view off its service, still run; every other code is logged as before.

### Security review note (ADR-009)

No channel and no preload change: the new fields (`week`, `raise`, `weekRead`) ride the existing
diagnostics push and its GET, which already carried the snapshot. The renderer writes one new settings key
(`servicesWeekSeen`, a list of at most 32 cause labels of at most 100 characters each, read back through
`seenOf`) through the existing `updateSettings` save; it holds labels main already sent, never a path,
an account or a session. No handler is added or edited (`ipc/*` untouched). `account-pane.ts` is one
log line only: what the pane may load, where it may go and what it records are unchanged. The new main
code reads two local files that the app wrote itself, read-only, bounded, and sends labels that name only
the app's own fixed files and programs, with ids masked (never a folder, an account, a machine, a person's
file or a session; a file or program that is not on the fixed lists reads as its kind). None of the files in the
blast radius of the live SSH matrix is touched. One path matches the table by concern: src/main/account-web/account-pane.ts (the account view's sandbox and navigation rules live there); only what loadQuietly logs changed.

### Defaults taken for the open questions

- The raise is on the Services part of the title bar, on betas only; a stable build shows nothing unless
  Freezes today is on there.
- A freeze cause is raised at 3 times or 60 s in 7 days; a background process at over 5 % of a core for 6
  hours in a row (5 hours does not raise). A window freeze, a PC busy freeze and the window's, the GPU's
  and the main process's CPU never raise. Not tracked counts as a cause. New only when the week before
  held at least one freeze and none of this cause.
- The renderer and the GPU process are not changed. They are measured by the hour (the `procs` rows)
  instead, so the next beta says what they cost before anyone changes them.
- "Once per cause until Services is opened" is kept in the settings (`servicesWeekSeen`), through the
  `updateSettings` the Services view switch already uses: no new channel. (A first version kept it in
  component state, "to need no channel"; the week is read at every start, so every restart said Slow
  again for causes already opened, which the existing save path made unnecessary.) The scope's third
  mutant for the freeze-week test ("raise not cleared when seen") therefore sits in the renderer's raise
  test, where the clearing is.

### Left for later runs

- Pull requests 2 and 3 of this lane.
- The status bar lane: if its first pull request has not landed, today's Services part carries the
  amber Slow; when it lands, the same `raise` feeds its state.
- The index lane inherits the kept count: its deletes must reach `tk_events` through SQL so the trigger
  forgets the count; a delete that bypasses SQL would not.
- The five-minute run of the whole worker with the page open and nothing new, on a seeded index of a
  million rows, before and after, is a CI runner job and has not been run (see the table). It is owed by
  name to the orchestrator; the figure below is of the statement the worker stopped running, run in plain
  Node at the observed cadence.
- Dark and light shots of This week and of the Slow part in the Services e2e spec: not made. The spec has
  no stand-in `week` and `raise`, and the shots come from the Snap e2e run, which a dispatch with only the
  Windows tests does not include; added here unseen they would be a spec nobody had run. Owed to the
  next run of this lane or the status bar lane. Looked at without a picture: the Times column was 30 px
  for a 9 px uppercase header of five letters, and is now 38 px; a long cause is cut at its end by an
  ellipsis (the whole text is in its hover and in Copy).

### Measurements

| What | Before | After |
|---|---|---|
| COUNT of a 1M-row events table, plain Node, on disk (the cost of one pass with nothing new) | 30.5 ms median (38.3 ms first of 25) | 0 statements; the kept number reads in 1.9 ns |
| Worker, 100 passes with nothing new (native test) | the COUNT ran 102 times | ran once |
| `process.threadCpuUsage()` per call, plain Node 24.18.0 (not Electron) | not read | 0.302 microseconds (Windows thread times have about 15.6 ms granularity, fine for stalls of a second or more) |
| A freeze record's new field | none | one small object, only on a main-thread freeze |
| The same statement, a five-minute idle loop at the observed cadence (one pass every 2.5 s), a seeded 1M-row index of the real shape, plain Node on disk | 119 passes, 119 COUNT statements, 3.50 s CPU in 302 s = 1.16 % of a core (about 5 % at the real index's 4.5 million rows) | 120 passes, 0 statements, 0.00 s CPU in 301 s = 0.00 % |
| The watchdog worker's read of the PC's load (`os.cpus()`, 24 logical processors, plain Node) | one read per 5 s (about 0.007 % of a core) | 358 microseconds per read, one a second on a quiet day = about 0.036 % of a core; four a second only while the main thread's beat stands still |
| Week read at start | none | at most 4 files of the freezes and 4 of the hourly lines, each a tail of at most 4 MB through fs/promises; parse only of lines inside 14 days |

The micro measure is of the statement the worker stopped running, not of the worker: the runner measure
of the whole worker is open.

### Ratchet and ledger

- Sync-fs ratchet: figures unchanged. No file's count moved in either direction and the test passes
  against its committed baseline; this pull request adds no synchronous file or process call (the week
  reads through fs/promises).
- Files this pull request touches that the legacy gate's ledger already matches (no new path, no new
  match): `docs/USER_GUIDE.md`, `src/main/account-web/account-pane.ts`, `src/main/index.ts`,
  `src/main/tokenomics/tk-db.ts`, `src/renderer/tips-library.ts`, `src/shared/app-knowledge.ts`,
  `tests/unit/account-web-pane-view.test.ts`, the other pane's test (one example code changed, as
  ERR_ABORTED is no longer logged), `tests/unit/native/tokenomics-reindex-307.native.test.ts`,
  `tests/unit/native/tokenomics-worker-ingest.native.test.ts`, `tests/unit/services/service-registry.test.ts`.
  The new test for the kept count lives in its own file and names nothing the gate matches; the two cases
  that must name the other harness live in the files above.

### User-facing surfaces (the sweep)

Updated: `src/renderer/changelog.ts` and `CHANGELOG.md` (five lines in the beta.40 entry),
`src/shared/app-knowledge.ts` (Services and Troubleshooting: Freezes today, This week, the files' new
fields), `src/renderer/tips-library.ts` (the freeze tip, id kept), `docs/USER_GUIDE.md` (the Services
overlay and the freeze entry). No change needed: `README.md` (it names none of this), the guided tour and
the Feature Guide cards (there is no new page or panel to point at: This week is a section of a view the
Services cards already open), `training-steps.ts`. No known-issues entry: nothing here ships with a live
workaround. A new test pins the wording (`tests/unit/renderer/freeze-week-copy.test.ts`).
