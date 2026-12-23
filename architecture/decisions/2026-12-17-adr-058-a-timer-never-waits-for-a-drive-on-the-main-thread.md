# ADR-058: A timer never waits for a drive or a program on the main thread

- Status: Accepted (2.1.3-beta.40, lane FRZ40, pull request 1 of 4)
- Date: 2026-12-17
- Related: ADR-009 (the lane's fragment carries the note; the table paths this pull
  request touches are `src/main/ipc/upgrade-move-handlers.ts` and the two account
  readers `src/main/provider-accounts.ts` and `src/main/providers/compose.ts`, each
  a one-word change to a settings read; no updater file is edited). Numbered 058: ADR-057 is the last ADR at this
  lane's base. The number is the next free one at merge.

## Context

A synchronous file call or program start costs the main thread almost nothing on an
ordinary day: on beta.38, 5,437 timed calls an hour, 597 ms an hour in all. It costs
the whole length of the stall when the drive does not answer. A drive that does not
answer is not this app's doing; stopping with it is.

The app's own freeze records (freezes.jsonl, freeze-counts.jsonl, app.log) show it. Since
the drive probe exists (14 Dec 2026), of the times a drive stopped answering the main
thread was held in 10 of 10 on one drive and in 2 of 5 on the other. In the last four
days of those records, 27 main-thread freezes, 392 s in all, by cause: the settings
file read from the watchdog's timer 13 (178 s, longest 30.9 s), the same file with no
stack 2 (56 s), the rollout reader 4 (50 s, longest 24.3 s), a start of git 1 (37.3 s),
an access-list program 1 (22.9 s), the same file from the machines state call 1 (22.1 s),
nothing in flight 4 (19 s), and a start of the session helper program 1 (5.9 s).

Beta.39 answered one cause: `readConfig('settings')` comes from memory (config-kept.ts),
which removed about 1,330 of the 3,602 timed file calls an hour on the drive that
stalls. About 2,270 stay, so a ten second stall would still hold the window nearly
every time. A count a day that falls is not the target. The target is that nothing a
timer starts waits.

## Decision

1. **A timer never waits for a drive or a program on the main thread.** A callback
   of a `setInterval`, of a `setTimeout` that re-arms itself, or of a poll an event
   that repeats starts, does not call a synchronous file function or start a program
   and wait for it. The sync-call ratchet (tests/unit/architecture/sync-fs-ratchet.json)
   already holds the count per file at what it is and lets it only fall; this is the
   rule it is for.

2. **What a timer uses instead**, by what it needs:
   - **A value the app wrote itself, or read once** (settings, small stores): the text
     kept in memory after its last good read or write, a fresh parse each time, an
     outside change seen by an asynchronous stat (config-kept.ts, and its callers
     that need the outcome: `readConfigChecked(key, { kept: true })`).
   - **A file that grows or a path that appears** (a rollout tail, a picker's file):
     the **file thread** (src/main/file-thread.ts). One worker thread per drive,
     started at first use, unref'd, ended after 60 s with nothing to do. A job is
     one synchronous call sequence on that thread (open, use, close): no handle is
     held between turns, because on Windows a rename over a file with an open handle
     fails and the app's own saves are rename-over saves. Jobs run in order per
     drive, at most 64 wait, and a refused job is asked again by its caller at the
     next tick. **The main thread never reads the file itself instead**, and never
     waits for the thread.
   - Later pull requests of this lane add: saves off the thread (`save` job),
     a branch read from a repository's HEAD file instead of starting git, the
     credential folder's access list proved off the thread before a write, and a
     count kept in memory. Each is named in its own fragment.

3. **How to add one.** Write the job in file-thread-worker.cjs as one synchronous
   call sequence; add its shape to `FileJob` and `FileAnswer` in file-thread.ts; give
   the caller an answer handler that checks a number that rises at every claim,
   release and stop (an answer for a claim that is over is dropped), keeps one job
   in flight per caller, and moves its own state only when an answer is applied.
   What the caller used to read in the turn that asked is now unread until the answer
   comes, and anything that can end first (a stop, a claim moved away, a thread that
   refuses or fails) must treat it as not yet counted, not as zero: the tail's run keeps
   its windows as gaps for the next run to count, as an unfinished count does. A second
   tab that takes the running time over from a tab that left gaps does the same: its read
   state, built with no windows, is not counted, and it reads again from the start.
   Test the job with the real worker function on a temp folder
   (tests/unit/main/file-thread.test.ts), and the caller with a reader the test holds
   (the tail's test, tests/unit/providers/~/telemetry-tail-off-thread.test.ts): one that never
   answers, one that answers late.

4. **Order, claims and bounds** are part of the contract, not detail. Per drive the
   thread answers in the order asked. A thread that fails answers what waits as an
   error and is started again at most 3 times a minute, then said once in app.log;
   the line is said again only after a thread has answered a job (one that starts and
   dies every time is one line, not one a minute), and a thread that has answered a job
   is a working one: an idle end after a past failure is not counted as a restart.
   Paths come from the main process only: nothing a window sent reaches a job.

5. **The quit.** The file threads end at the app's quit without waiting for any job.
   A thread held in a file call on a drive that does not answer cannot be
   interrupted and the process waits for its threads at its end. The freeze
   watchdog's quit guard ends the process for that, but only for the drives the
   watchdog probes (the log folder, the resources folder, the home folder and the
   heartbeat's folder), and a rollout can be on another drive (the second harness's
   own home variable can name one). So the file threads count themselves:
   `heldAtQuit` is the number of threads that still had a job out for 250 ms or more
   (the watchdog's own reading of a drive that is slow to answer) when the teardown
   ran, and index.ts hands it to the same guard, as its `late` count, at the app's
   'quit' event, beside the watchdog's own hand-over. An ordinary quit has no job out
   and the guard ends nothing. The threads are unref'd, so a quiet one never holds the
   process. The 'quit' listener ends the threads itself, as its first step, before it
   reads that count: an update install and SIGTERM leave through `app.exit`, which skips
   the quit teardown, so on those exits nothing else has ended them and the count would be
   0 with a thread stuck. A second shutdown finds nothing waiting and keeps the larger
   figure, so a normal quit is unchanged.

## Consequences

- The rollout tail's open, fstat and close (about 4,370 an hour while a session is
  open) leave the main thread; the pick file's lstat at every tick of a picker launch
  becomes a peek on the thread. The sync-call ratchet falls for the tail's file from
  20 to 16.
- A figure that comes from a file now arrives one answer later than it did: the
  delay from an append to the figure is at most one tick more than before (the
  bench in the fragment).
- A drive that stalls holds its own thread and the jobs behind it, at most 64. The
  tail of a session on that drive stops showing new figures until the drive answers,
  and the rest of the app does not stop.

## What this does not cover, with its number

- The accounts' own check (realm folders, identity, `.credentials.json`,
  `.claude.json`, `profiles.json`), about 500 calls an hour in about 25 bursts: it is
  credential code whose link checks are synchronous on purpose, and 25 bursts an hour
  meet a ten second stall about 7 times in 100 (an estimate from the counts, not a
  measurement).
- The claim search of a launch that has not found its rollout yet (`tryClaim`, a poll
  every 250 ms: a read of the day folders of today and yesterday, and a look at each
  folder on the way). A launch with no picker gives it up at 30 s, and the user has just
  pressed Start. It has NO end in two cases: a picker launch (the picker waits for the
  user, so the 30 s deadline is never armed) once a new conversation is picked and
  until its rollout appears, and a claim let go from the tail timer (the rollout
  replaced by another file, or a new decision of the picker), which starts the search
  again without arming the deadline. Measured by the reviewer, in the second minute of a
  picker launch with a file thread that never answers and no rollout written: 240
  directory reads and 1,920 lstat calls on the main thread, about 36 calls a second, with
  no end. These calls were there before this change and it does not move them. They need
  a home in a later pull request of this lane (a `list` job on the file thread, or a
  back-off); how long a new conversation goes without a rollout in current versions of
  the harness was not established.
- The pick folder's hourly touch (`PICK_FOLDER_TOUCH_MS`: a look at the folder and a set
  of its time on the main thread, once an hour for as long as a picker launch runs).
- A program started by something the user pressed. The rule is for timers.

## Alternatives considered

- **`fs.promises` on the thread pool.** It opens, reads and closes in separate turns of
  the main thread's loop, so the main thread holds a handle between turns and a
  Windows rename over the file fails (the beta.39 review's finding). A thread that
  does the whole sequence in one call does not.
- **One shared worker for every drive.** A stalled drive would hold the jobs of the
  others. One thread per drive keeps a stall on its own drive.
- **Falling back to a main-thread read when the thread is refused.** That is the call
  this decision removes.

## Amendment, 2.1.3-beta.42 (lane GITS42, #826): a start nobody waits for holds the thread too, and a press counts as well as a timer

**What the first version left out.** Its rule forbids a timer to "start a program and wait for it", and its title says
"a drive or a program". It did not say that a start nobody waits for holds the thread too, and the last line of
"What this does not cover" excluded "a program started by something the user pressed. The rule is for timers." On
beta.41 one start of git.exe held the window 14.1 s and another 22.5 s, and the 37.3 s start of git in the freeze
records above is the same defect. A program's start is made on the thread that
asks for it, and the call returns when the system has made the process: when the drive that holds git.exe, or the
folder git runs in, does not answer, the thread waits with it. A press does not make that shorter. The window is as
held for a user who has just pressed a button as for a timer's tick, and the user cannot press anything else
while it is.

**The rule, as it now stands.** Neither a timer nor a press makes the main thread wait for a drive or for a start of
a program. Work the user is waiting for may take as long as it takes, but it takes it somewhere else and the window
goes on answering; what the user sees while it is out is a state of the work (nothing yet, the last answer kept), not
a window that does not move.

**What is done for git in this pull request.** git is started on the file thread (job `git`, a lane `git:<drive of
the working folder>` of its own, beside the lane `run:<drive>` of the access-list program and `whoami`, so one
held start does not hold the others). The three readers of the GitHub panel (the address, the Local Git state, the
branch) and the resume picker's list of worktrees go through it (`src/main/git-on-file-thread.ts`). Every platform
takes the same path. When the thread refuses (64 waiting, the quit, a thread that cannot start), fails or does not
answer, the caller is told "git said nothing" (`GitNotAnswered`, or no list for the picker) and git is NOT started
on the main thread instead: that is the call this decision removes, for a program as for a file. Each caller keeps
the answer it had for git saying nothing: no address, the branch it had, the Local Git section's last state, no
picker candidates. The same question asked while it is out joins it, and the Local Git section's look of five
runs is joined whole, one look per working folder (`github/session/local-git-look.ts`), so a look that is still out
at the next 15 s poll is not queued behind itself. `tests/unit/architecture/git-off-main-thread.test.ts` fails when a file
under `src/main` starts git.

**What it does not cover.** The one start of git left on the main thread is a review's diff (`review-diff.ts`): the
user cancels it, and a thread that is blocked in one synchronous start cannot be told to end it. It needs a start in
the worker that is not synchronous and a message that ends it; that is a later pull request. The other programs the
main thread still starts on a press or at the start are listed in the lane's fragment.
