## 2026-12-21 -- A Transcripts process that does not answer is named, with Restart, and the build says how far it is (2.1.3-beta.42, #823, PR 4 of 8)

Beta.41's case: the Transcripts process was up, took every message and answered none; the list sat on Loading and nothing
said why. After this PR the supervisor asks it, names it, and the list, a session's pane, Settings and Services say so from
the one state, with one action. The part (PR 3) is the look; the closing and updating steps, the splash, the restore and
the resume window are PR 5 to PR 8 and are not here.

**The ask** (`src/main/logging/log-supervisor.ts`). One timer. A ping goes when nothing has been heard from the process that
runs now for 10 s while a Transcripts view is on screen (follow) and for 30 s otherwise; any word of the process counts as
life. No word in 5 s is one miss and a second ping goes at once; a second miss names it `not-answering`: 40 s after its last
word at the slow pace, 20 s with a view open. Not a silence: a job that said `busy` (until its own `done` or its own limit,
clamped to 1 ms to 10 min, whatever words come between); a question of our own that was posted before the ping and is held to
its own limit, also one whose asker gave up (the default 15 s ones too); a timer that fired more than 2 s late (main was
held, the PC slept: the ask starts again from now). A limit that passes with no word names it at once. The opening has an
implicit busy of 2 min, ended by `ready`. No ping before `ready`.
While silent: a question fails at once ("transcripts worker is not answering"), what the app would store waits in the existing
8 MB buffer (overflow keeps the state and counts its drops), nothing is written to the silent one but the ping (every period).
The first word of the process that runs now brings the row back to what it was; if that was `listening`, the buffer is posted
once and in order, then follow (if it differs from what the process has), then Keep for (if it differs, as the user's choice).
`ServiceHealth` gains the state `not-answering` and the optional `silentSince` (the time of the last word; dropped, not set to
null, when it is over); the row keeps its process id.

**Restart** is the existing `manualRestart`. It stops the ask, rejects the questions that waited on the old process (they
used to wait their own 15 s more), reads `restarting` from the press to `ready` (it read `starting`, and `restartCount` is 0
for a press), and the old process's late words and late exit change nothing. No automatic restart: a state and one action.

**The worker** answers `ping` with `pong` before it has opened anything (`transcripts-worker.ts`), and says `busy {job,
limitMs}` before and `done {job}` after each long call through one helper (`worker-job.ts`): open (2 min), the clean-up's
compaction, Reclaim space, the checkpoint that ends Keep for, delete one, delete all, the prompt index that ends the build,
and the final read of a long transcript at a run's end and at an unbind; every other job has 10 min. A test lists the index's
methods and fails on a new long one with no job. The build counts its runs once (meta key `conversationsOf`) and says
`building {done,total}` on the existing `new-messages` event, at most 4 a second and never while no view follows; the
list's first answer carries `done` and `total` too, so the first paint has its number.

**The list while it builds** (`transcripts-db.ts`, the approved design's Logs building row: `Earlier 215` appears as soon
as the list has read it, its count rises, and it opens as it does today). While `meta('conversations')` is not `done`, the
index answers the groups, a group's rows and a conversation's head from what the build has made so far: a group holds the
conversations of the runs taken in up to the last step, with its count now, and that count may still rise at the next
step (a later run joins one of its conversations or adds one). The build goes oldest first, so the older groups fill
first and the newest come last. Each step is one transaction in the worker's one thread, so a read sees whole runs. What
the delete by age counts (Size, Keep for) stays unknown until the build is done, and Delete all names no count meanwhile.
The page reads the list again at most every `LIST_REFRESH_MS` (2 s) on a building push; the read runs in the worker,
between two build steps, never on main.

**A delete while the list builds sticks, and takes no more than a delete after the build would.** Since a group opens while
the build runs, its conversation can be deleted before the build has taken in every run that belongs to it, and the delete
used to take only what was built: a later run on the same file found its mapping gone and came back as a conversation of its
own, and a file that carries it on (a replay of its rows) stood alone with everything that was deleted. While
`meta('conversations')` is not `done`, a delete now also keeps what the build needs to take the rest: the conversation's
files (`build_deleted_files`) and one fingerprint a shown row (role and time, the hash of the text, prompt or reply:
`build_deleted_rows`, read in pages of 2,000), each with a **mark**: the highest `messages.id` there is once the delete's own
rows are gone, read in the same transaction. The rows go at once, as ever, and the confirmation and its words are as they
were. The build then takes of a kept file, and of a file that carries the conversation on, only the rows whose id is at or
below the mark (the run too when no row is left), and tests each new file's first rows against the kept rows with the join
rule's own test (`decideJoin`; a row counts only if its id is at or below the mark of the row it equals). Rows stored after
the delete stay and are built as a conversation of their own, as work done after a delete made once the build is done is.
A taken carrier's file and rows are kept in turn (a copy of a copy), and so are the rows taken from a later run on a kept
file, so a fork that replays several runs of a deleted conversation is found however the runs were split.
*Why an id and not a time.* A remote machine writes the transcript's timestamps with its own clock, which can be ahead of or
behind this PC's, so a row stamped before the delete can arrive after it. A message id is the place a row took in the order
this PC stored the rows: no clock enters, and the transcript's own times are never read. A row of a file with no mark (the
record an earlier build of this work made, found on open and given the largest number as its mark) is taken whole: the delete
wins. *An id handed out again.* `messages.id` has no AUTOINCREMENT, so SQLite gives a new row the id above the highest left,
which can be one that deleted rows held. The mark is read after the delete's own rows are gone, and every kept mark (both
tables) is lowered to the highest id left after each later delete of rows made while the build keeps records: the build's own
take of a later run on a deleted file (no second action is needed, a run stored last and taken is enough), a second delete,
Delete all, and the one-time clean-up. A row stored after a delete is then always above the mark, and a row that existed at
the delete and is still there is always at or below it, so work written after a delete stays however the ids come round. A
record with no mark (the largest number) is not lowered. A session that is running when the build reaches it is never taken,
the rows it had at the delete included; one that was running at the delete and ended before the build reached it has its
rows from before the delete taken and its rows after kept. A new file is tested against the kept rows only after a delete
has left some (one `SELECT 1 ... LIMIT 1`), so a build with no delete reads nothing of it. Both tables are emptied when the
build is done, so a delete after it keeps nothing. The build's cursor is read from the run as listed, since the run it has
just taken may be gone. Not hidden: Delete stays on every open conversation that is not live.

**Who shows it.** The Logs page's list, a session's pane and the Size line in Settings read the Services row's state from the
title bar's store (`src/renderer/lib/logging-service.ts`); nothing new is asked of main. Silent: the part's column, whole and
amber, `Transcripts not answering`, with `Restart` (the Services row's own). After the press: `Restarting transcripts`, the
light travelling, the clock started again from the press. They read again by themselves when it listens. The list while it
builds: `Building list`, `339 of 1,380 sessions`, the groups read so far beneath it, each count rising; a failed build keeps Retry. The Size
line says `Not answering` with Restart, and `Restarting`, where it said Unavailable for this and for a read that failed (that
still says Unavailable). The Services row says `not answering` and `No answer since HH:MM`, the title bar says `Not answering`
in amber at once (it ranks after Down and before Degraded), and the state log writes its one line at each change.
The design's mockup says "Logging" and "Restart logging"; the app says Transcripts since #824, so the words are
`Transcripts not answering`, `Restart` and `Restarting transcripts`.

**Every Services row that restarts moves** (a deliberate visible change beyond Transcripts, kept on the owner's widening of
#823: anything working at this layer shows that something is happening). The waiting part's line runs alone on the lower
edge of any row in `restarting`: the hooks gateway and Tokenomics after their process ended, Transcripts after an end or a
press of Restart, and the MCP server while its Relaunch starts it again. The row's own pill is the word, `restarting`, the
same for each (its process is being started again; the MCP server's press says `Relaunching` as the button's own word).
A test lists the four producers of the state in main and fails when another file starts to say it. A `starting` row
still has no line. Both readers of `ServiceState` (the pill, the title bar) now name every state and end in a never
check, so typecheck finds a reader a new state would miss.

**Counts.** Mounts of the part 58 to 60 in 36 to 37 files (the Services row's restarting edge, and the Size line's
Restarting edge); registry places 58 to 60, drawn at once 29 to 31 (20 press, 6 to 8 status, 3 step). New tests: 125
(supervisor 53, worker 30, job helper 4, native build count 4, readers 14, page 9, pane 4, Settings 4, the whole case 3);
the review's round adds 16, so 141 (supervisor 57, worker 34, native build count 6, readers 17, page 10, the transport's
gate 1, the e2e busy check 1; the whole case reads Settings' Size line in an existing test); the second round adds 4 (native
build count 10: a delete while the build runs, 4), so 145; the third round adds 10 (native build count 20: a delete while the
build runs, 14: the three cases of a run that ends or starts around the delete, the carrier still written at the delete, a
replay that arrives after the delete, the ids the deleted rows held, the record with no mark, the second run's fingerprints,
and two reads of the record), so 155. The round's mutants, each alone and each red: take every row; a carrier's match that
ignores the row's id; the mark read before the delete's rows are gone; no fingerprints from a run taken from a kept file; no
guard on the read of the record; the open's migration of a record with no mark left out. The fold after it adds 7 (native
build count 27: a delete while the build runs, 21: an id handed out again in six shapes, which are the build's own take of the
run stored last with a new run after it and with a restored session that was idle at the delete, a second delete of the
highest rows read through a file and through a replay that must not be a carrier, Delete all, and the clean-up; and the
record with no mark staying taken whole), so 162. Its mutants, each alone and each red: no lowering of marks at all; none
after the build's own take; none after a delete; none after Delete all; none after the clean-up; the fingerprints not
lowered; the files not lowered; a record with no mark lowered too. The worker's cap test and the page's two refresh tests are
rewritten, not added: the cap test sends ten minutes to the worker and reads its own clamp, and the two refresh tests run on a
fake clock (about 2.4 s of real waiting each before).
Mutants, each alone and each red: the second miss dropped; the late-timer rule dropped; pong only at the build's end; busy
with no limit; busy ended by the first word; a question with the default limit that holds nothing; a question behind the
ping that holds; follow not posted again after a silence; `rejectAllPending` left out; progress sent with no view on screen.
The WP1 manifest's path digest is unchanged (1282 paths), so nothing was rebound.

**What differs from the plan.** (1) The plan's "about 20 lines" of the page's own reading of a 15 s run-out: the page had no
code of its own for it (it read a failed read as Could not load, which stays for every other failure and is no longer drawn
beside a silent or restarting service); the 15 s limit stays as each question's own bound, and a hung process is now named
when it runs out. Nothing of the sort was deleted. (2) `ConductorServicesPanel.tsx` is under `components/`, not
`components/services/`. (3) The "busy leaves the process before a synchronous block ends" proof is an Electron-run
check, not a native unit test (the isolation guard refuses a worker thread, and the question is Electron's utility process
pipe): the Logs spec's last test, below. The helper's order is pinned by a unit test too. The pipe proof runs on Windows only (the Snap e2e job has one runner,
windows-2025, and no input of the workflow runs the spec on macOS or Linux; no CI plumbing was added), and the unit proof
covers the order on every system. (4) A restart from a healthy row reads `restarting`, not `starting`; two existing tests followed. (5) The check
of `Still loading` for a build that moves rests on the part's own rule (a number shown is not late), not a new test. (6) The
plan's "lists what is there as each group becomes whole (the groups the answer already holds)" rested on a premise that was
stale at the base: the index answered no group until the build was done, so the list under Building list was empty in the
app and drawn only in a page test's mock. The index now answers them while it builds (the rule above), and the page test
answers in that shape.

**What was run, and where.** The Electron-run busy check was not run on a development machine: it runs on CI only (the Snap
e2e job, Windows). The native tests (`transcripts-build-progress.native.test.ts`, with the list while it builds and the
delete while it builds, and the existing native files, which the new `building` event, `progress` field and the kept
deletes touch) were run on a development machine under plain Node with the repository's own native config
(`vitest.native.config.ts`, where better-sqlite3 loads on that PC, Electron's Node and the PC's being one ABI): after the
fold that followed the third round, 8 files, 291 tests; CI runs them under Electron as ever.

**The busy check** (`tests/e2e/logs-page.spec.ts`, its last test, run by the dispatched Snap e2e job). An app of its own
under the e2e gate (`CCC_E2E_WATCHDOG=1`, the e2e data folder, not packaged). Through the global `index.ts` sets only then
(`__cccTranscriptsHoldForTest`), the Transcripts process holds itself for 50 s in one synchronous call behind its job helper,
started on its next turn as a timer's job is, so no question of main's holds the count. Main stamps when `busy` and `done`
arrived, the process when its call began and ended (`Date.now()` on one machine). Judged: busy at least 1 s before the
call ended, done after it, and in a hold longer than the ask's slowest naming (40 s) no ping and no silence, the row
listening after. Windows only (see (3)): the pipe proof is made on the Windows runner of the Snap e2e job; macOS and Linux
rest on the same Electron pipe and the unit proof. If it ever shows busy arriving late, the fallback is the plan's: the timer-driven jobs post busy and
start on the next `setImmediate`. The process takes the hold only when its own environment carries the same gate
(`holdForTestAllowed`), and answers anyone else as for an unknown kind.

**User-facing surfaces.** Changelog and `CHANGELOG.md`: one line under 2.1.3-beta.42. App knowledge: the Services pill's news
and ranking (Not answering), the Building list sentence (the count), and the troubleshooting line for Transcripts not
answering; the folded-bar tip and `docs/USER_GUIDE.md` say the same where they listed the news; the feature map maps the
Size line's Restart. Tour, Feature Guide cards, README: nothing to change (no page or control is new).

**ADR-009.** The process's own message types only (`ping`, `pong`, `busy`, `done`); no new channel to the window (the
existing `new-messages` event gains an optional `building` of two numbers; the e2e check's `hold-for-test` query is asked
by main only under its e2e gate, never in a packaged app, and taken by the process only under the same gate of its own
environment: try it in a packaged app with those two variables set, and from anything but main); no preload, MCP, PTY, credential, updater or
`webPreferences` change; no new dependency. No adversarial pass is run for this beta; the live SSH matrix is not owed.

**Left for PR 5 to PR 8, and what PR 5 can read.** PR 5 (closing and updating steps) reads the supervisor's state
(`getDiagnosticsSnapshot().services`, `not-answering`, `silentSince`) and the `query(kind, args, timeoutMs)` limit that
already exists: its save step's 2 s limit and "ask nothing while not-answering" are its own and are not here, so until PR 5
lands a save that needs a conversation from a silent process still waits up to 15 s (the question now fails at once when the
state is already known). PR 6 (splash), PR 7 (restoring) and PR 8 (the resume window) do not touch this.
