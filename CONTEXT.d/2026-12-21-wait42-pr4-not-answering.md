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

**Who shows it.** The Logs page's list, a session's pane and the Size line in Settings read the Services row's state from the
title bar's store (`src/renderer/lib/logging-service.ts`); nothing new is asked of main. Silent: the part's column, whole and
amber, `Transcripts not answering`, with `Restart` (the Services row's own). After the press: `Restarting transcripts`, the
light travelling, the clock started again from the press. They read again by themselves when it listens. The list while it
builds: `Building list`, `339 of 1,380 sessions`, the groups the answer holds beneath it; a failed build keeps Retry. The Size
line says `Not answering` with Restart, and `Restarting`, where it said Unavailable for this and for a read that failed (that
still says Unavailable). The Services row says `not answering` and `No answer since HH:MM`, the title bar says `Not answering`
in amber at once (it ranks after Down and before Degraded), and the state log writes its one line at each change.
The design's mockup says "Logging" and "Restart logging"; the app says Transcripts since #824, so the words are
`Transcripts not answering`, `Restart` and `Restarting transcripts`.

**Counts.** Mounts of the part 58 to 60 in 36 to 37 files (the Services row's restarting edge, and the Size line's
Restarting edge); registry places 58 to 60, drawn at once 29 to 31 (20 press, 6 to 8 status, 3 step). New tests: 125
(supervisor 53, worker 30, job helper 4, native build count 4, readers 14, page 9, pane 4, Settings 4, the whole case 3).
Mutants, each alone and each red: the second miss dropped; the late-timer rule dropped; pong only at the build's end; busy
with no limit; busy ended by the first word; a question with the default limit that holds nothing; a question behind the
ping that holds; follow not posted again after a silence; `rejectAllPending` left out; progress sent with no view on screen.
The WP1 manifest's path digest is unchanged (1282 paths), so nothing was rebound.

**What differs from the plan.** (1) The plan's "about 20 lines" of the page's own reading of a 15 s run-out: the page had no
code of its own for it (it read a failed read as Could not load, which stays for every other failure and is no longer drawn
beside a silent or restarting service); the 15 s limit stays as each question's own bound, and a hung process is now named
when it runs out. Nothing of the sort was deleted. (2) `ConductorServicesPanel.tsx` is under `components/`, not
`components/services/`. (3) The "busy leaves the process before a synchronous block ends" test cannot run in a unit test (the
isolation guard refuses a worker thread); the helper's order is pinned as a pure unit test, and the native build-count test is
in CI only. (4) A restart from a healthy row reads `restarting`, not `starting`; two existing tests followed. (5) The check
of `Still loading` for a build that moves rests on the part's own rule (a number shown is not late), not a new test.

**Not run on a development machine.** The three native worker tests (`transcripts-build-progress.native.test.ts` and the
existing native files, which the new `building` event and `progress` field touch), and Electron's utilityProcess pipe: that
a `pong` posted from the worker thread leaves it between two steps of a build is proved with a MessageChannel in a unit test,
not through utilityProcess. If a system shows the pong held until a synchronous block ends, the job starts one loop turn later.

**User-facing surfaces.** Changelog and `CHANGELOG.md`: one line under 2.1.3-beta.42. App knowledge: the Services pill's news
and ranking (Not answering), the Building list sentence (the count), and the troubleshooting line for Transcripts not
answering; the folded-bar tip and `docs/USER_GUIDE.md` say the same where they listed the news; the feature map maps the
Size line's Restart. Tour, Feature Guide cards, README: nothing to change (no page or control is new).

**ADR-009.** The process's own message types only (`ping`, `pong`, `busy`, `done`); no new channel to the window (the
existing `new-messages` event gains an optional `building` of two numbers); no preload, MCP, PTY, credential, updater or
`webPreferences` change; no new dependency. No adversarial pass is run for this beta; the live SSH matrix is not owed.

**Left for PR 5 to PR 8, and what PR 5 can read.** PR 5 (closing and updating steps) reads the supervisor's state
(`getDiagnosticsSnapshot().services`, `not-answering`, `silentSince`) and the `query(kind, args, timeoutMs)` limit that
already exists: its save step's 2 s limit and "ask nothing while not-answering" are its own and are not here, so until PR 5
lands a save that needs a conversation from a silent process still waits up to 15 s (the question now fails at once when the
state is already known). PR 6 (splash), PR 7 (restoring) and PR 8 (the resume window) do not touch this.
