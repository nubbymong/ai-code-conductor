# ADR-044: A hang writes its own record

- Status: Accepted (the owner approved the Crash recovery plan on the Agent
  Canvas, "Approved v1 · canvas dc3c9452aad50911771eefce", 2026-12-12, after
  answering each of its questions). Built by lane RECP1 of 2.1.3-beta.37
  (crash recovery, phase 1: a hang leaves its own record).
- Date: 2026-12-13
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-043 (the last ADR before this one)

## Context

Since 2.1.3-beta.34 the app records a freeze as one line in `freezes.jsonl`:
the jank detector sees the main thread's loop come back late, and the record
is collected and written after the stall. A hang the app never comes back
from (the user ends it after nine minutes, or Windows does) leaves nothing:
the detector runs on the thread that is held, and the line is written only
when that thread runs again. The watchdog worker that captured the main
thread's stack ran on betas only, and only captured a stack.

The reports that matter most are exactly those hangs, and most of them were a
sync file call on a drive that had stopped answering (a network share, a
drive waking up, a Dev Drive under load). What was missing: which call, which
file, which drive; whether the drive itself had stopped; and, the next time
the app starts, a word to the user that it happened.

## Decision

1. **A label in shared memory, written before the call.** Main writes, under
   a sequence lock, into a SharedArrayBuffer the worker reads: the sync file
   call in flight (its name, the file's base name, its drive), up to four
   operations around it (each with its drive), and flags (quitting, waiting
   on the user). Before each timed sync fs call and program run, cleared
   after. A call on a descriptor is named from its openSync. Base names and
   drives only: never a folder, an argument or content.
2. **The worker writes the record while main is held.** On every build (a
   unit test never runs it; an e2e run only with `CCC_E2E_WATCHDOG=1`). A
   'hang' line (v 2) 2 s into a stall, then every 30 s while it lasts, from
   the label. No line for a sleep of the PC (the worker's own clock jumped),
   a wait on an error box (the user-wait flag, set by a wrap of
   `dialog.showErrorBox`), or a quit under 30 s. The stack capture stays on
   betas only.
3. **One io worker per drive.** Each drive the app keeps its files on (the
   log folder, the resources folder, the home, the heartbeat's folder) has an
   io worker of its own, one job in flight. A probe every 5 s (a stat of a
   name that is not there); a job not answered in 1 s marks the drive as not
   answering, a 'drive' line says so, and another says when it answers again.
   The second starts when the io worker's thread is up (its 'online' event),
   not when the job is posted to it, and a look of the worker thread that
   came a second late counts only one look's time toward it (the starved
   part is taken off, so starving again and again delays the mark and
   cannot stop it): a thread still starting or starved of the processor
   says nothing of the drive, and a false "F: did not answer" is the
   misreading this record exists to prevent. A thread not up
   in 10 s is thrown away and its job sent to a new one, with no word of the
   drive. A worker stuck in a call is thrown away after its late answer. While the
   log folder's drive does not answer, lines wait in memory (64 at most; of
   one stall, its first and its newest).
4. **One writer per file.** While the worker runs it is the only writer of
   `freezes.jsonl` and `freeze-counts.jsonl`: main hands it its lines
   (`appendLine`); with no worker, the freeze record writes as before.
5. **A heartbeat, and the next start's notice only on evidence.**
   `hang-heartbeat.json` beside `app-run.json`, every 5 s and on any change:
   the time, the stall (if any) with its label, the window's span (if the
   window is not answering), the drives and those that failed. The next start
   takes the last one: a stall or a window span of 5 s or more (30 s when the
   app was quitting) becomes a notice ("Not responding 9 min from 01:54. F:
   did not answer.") in the diagnostics snapshot, a 'gap' line, and one toast
   in the tab on show, with Copy report. A heartbeat with no stall says
   nothing, however old (a sleep, a power cut, a plain crash, a normal quit).
   On stable builds too.
6. **Hourly counts, on betas.** Each sync call's (call, file, drive): count,
   total and longest time, to `freeze-counts.jsonl`, to set the order in
   which phase 4 moves calls off the main thread.
7. **The quit, and its guard.** `stopFreezeWatchdog` no longer ends the
   worker: it marks the quit in shared memory and tells the worker, which
   writes its heartbeat. Measured first in the built app on the Windows
   runner (tests/e2e/hang-record.spec.ts, CI run 49056518390): a quit with
   every drive answering ended the process in 0.2 s (0.25 s with no
   watchdog), and a quit with one io worker held in a read had not ended it
   60 s on. So the quit guard is wired: at the app's `quit` event, while a
   drive does not answer, or has held a job a quarter second or more (the
   worker keeps that count in shared memory too, so a drive that is only now
   stopping is seen), the app appends one line to app.log (unless the log
   folder's own drive is one of them) and ends its own process. With every
   drive answering it does nothing. A job in flight under about half a
   second (LATE_MS plus one look), or on an io worker still starting, is the
   one window left. CONTEXT.d/2026-12-13-b37-hang-record.md has the
   readings.

## Consequences

- A hang the app never comes back from has its call, file, drive and length
  on disk, written while it lasted, and the user is told at the next start.
- Every build runs one worker thread, and one more per drive watched
  (typically one or two). Measured on a desktop PC in plain Node: about
  0.05 CPU s a minute in all, and about 10 MB of memory per thread; in the
  built app on the Windows runner the worker used 0 to 0.09 CPU s a minute,
  and the main process's memory read 186 MB with one drive against 181 MB
  with no watchdog. The
  wrapper around each sync file call costs about 115 ns more than before
  (the label; 60 ns before, 177 ns now), about 175 ns more on a beta (the
  counts; 234 ns): well under 1% of a real call. It makes no object, closure
  or key string per call: the names are two locals, a drive letter is a
  table read, the counts are nested maps.
- The label and the counts hold file base names and drive names. A base
  name can be telling (a project file's name); it stays on this computer, in
  the logs folder, and leaves only when the user copies a report.
- The heartbeat is a file the next start reads: every field is checked and
  bounded before it reaches a line or the screen.

## Alternatives not taken

- Writing from main when the stall ends (as before): a hang that never ends
  writes nothing.
- One io worker for all drives: one stuck drive would stop the probes of
  every other drive and the writes of the record.
- A notice from the heartbeat's age alone: a sleep, a power cut or a normal
  crash would read as a hang.
- Ending the worker at stop: its last heartbeat could not say the quit.
