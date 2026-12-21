## 2026-12-21 -- Closing and updating say their steps (2.1.3-beta.42, #823, PR 5 of 8)

The cover of a close and of an update now names the step it is on, with the numbers it has, and each step is said BEFORE its
work starts. The start of the installer no longer holds the main process, and the app never exits without Setup having
started. On Windows an update the app starts opens Setup on Installing. PR 4 (the logging process that does not answer) is not
in this branch and is not touched here; PR 6 to PR 8 are not started.

**The channel.** One new one-way channel `app:step` (main to the app's own window, `src/main/app-steps.ts`): a closed union of
seven steps (saving, sessions, checking-release, downloading, checking-download, keeping, opening-setup) with whole bounded
numbers, parsed by `appStepFrom` on both sides. The preload listens from its start, keeps the last step (so a step said before the
cover was drawn is not lost) and forgets it when the cover goes. `ClosingCover.tsx` draws one `WaitCover` per step (its own
clock; a later step does not fade in again, the part's new `settled` prop), in the part's words: Saving sessions, Sessions with
`closed of total` and `N kept`, Checking release, Downloading with `MB of MB`, Checking download, Opening Setup, and Still ... after
5 s on the steps that have no count of their own. The two fixed sub-lines PR 3 left on the cover are gone.

**Closing.** `gracefulExitAllPty(timeoutMs, progress?)` tells the whole count once, then each session as its own promise ends; a
session kept through the quit (an SSH Persistent one) counts as kept. The 11 s of a close, GIVE_BACK_MS and SESSION_CAP_MS are
pinned as they are (`close-limits.test.ts`). The save step waits 2 s at most, for all tabs together, for the conversations a
logging process may not answer (`SAVE_RESUME_LIMIT_MS`); a conversation missed there is back after the next load.

**Updating.** Steps in order, each before its work: checking-release, downloading (a real total only when the server sent a
length; at most 4 a second, never after the end), checking-download (said by the download's hook and again, deduped, before the
stand-in re-check), keeping (the number this update keeps, read before the hardening), opening-setup. The digest check stays first of
everything that ends anything: a check that fails ends nothing. One log line, `[update] step times (started|failed)`, gives
the check, download, digest, hand-over and start times, so the next real update gives the numbers.

**The start.** `detached-start.ts` runs `detached-start-worker.cjs` on a one-shot worker thread: it starts the program detached, no
shell, nothing attached, with the app's own environment (the other workers run with none; Setup without its temp folder would not
start), and says `taken` right before the call, then `started` or the error. `result` fails at 2 minutes with no answer; at 30 s the
app still waits (the cover reads Still opening Setup) and never exits; at 2 minutes the handler does what a failed launch does (the
held sessions are taken back, the error box names the installer's path, the app stays). The latch against a second update is held
until the start is over, so nothing is started twice, and a started that arrives after the box is one log line and frees the latch. A
worker that fails before `taken` falls back to today's start made on the main thread; one that dies after it never does. All three
launches (Windows installer, macOS open, Linux AppImage) go through it. `update-handlers.ts` no longer imports `child_process`.

**The installer (Windows only).** The updater passes two fixed words (`installer-arguments.ts`): `--updated`, and `/allusers` or
`/currentuser` read from where the running program sits (under Program Files, or under the user's own programs folder; anywhere else
the kind is left out and Setup decides it from its own records, as before). `build/installer.nsh`: the Welcome page and, when its folder
is already recorded under any brand key, the data and the resources folder page are skipped by `$cccIsUpdated` and nothing else
(the guard pins it, and that a first install, a Setup run by hand and an empty folder key show every page); the finish page of
an update starts the app with electron-builder's own `StartApp` and ends with no press (default of question 1); a person who ran Setup
gets the stock finish page with its Run checkbox. macOS and Linux start as they did. It works from the update AFTER beta.42, because
the version being replaced is the one that starts Setup.

**What differs from the plan.** (1) PR 3 left two fixed sub-lines on the cover (the ones its fragment says this PR takes out); they are gone and a step word
sits there. (2) Passing `--updated` is what makes Setup open on Installing, and electron-builder's own code reads it for one more
thing: with it Setup keeps the desktop and Start menu shortcuts it finds instead of making them again (`setIsTryToKeepShortcuts`, pinned
in the guard with a note). This file makes, renames and names no shortcut and the guard holds that; the effect is electron-updater's
own way of updating, and is named in the changelog and app knowledge. Dropping `--updated` from `installer-arguments.ts` removes it, and
with it the skipping. (3) The plan's "a spawn that blocks 2 s shows main's timers running" is a fake-clock case here: a real thread
cannot be made in a unit test (the home guard refuses an eval worker), so the proof is that main's file calls no start of its own (read
from source) and that `startDetached` leaves main's timers alone while it waits. (4) The test that the page skips and the finish page starts the app
is static (the guard) plus CI's compile of both passes with `-WX` and its silent installs; no automated run draws the wizard.

**Counts.** Mounts of the part: 58 in 36 files, as before (the cover's one mount moved from `App.tsx` to `ClosingCover.tsx`). Spawn
sites: the three in `update-handlers.ts` replaced by one in the worker and one in `detached-start.ts` (the fallback), both listed with
their reasons. Seven mutants, each red: a step sent after its work, the 2 s limit off, the digest check after the kill, an exit at 30 s
without started, a second start after a worker that died, a page skipped without `$cccIsUpdated`, progress unthrottled.

**ADR-009.** Touches the updater (the start of the verified installer moves to a worker thread; two constant arguments on Windows),
one new one-way channel with its preload surface, and the installer script. An attacker should try: a path or an argument that does not
come from main (the worker has no message listener and reads only its worker data; a test reads its source for both); a step message used to
show a false word (a closed union, parsed on both sides, only main sends, only the app's own window gets it); an installer swapped between
its digest check and its start (the order is unchanged: the check is still first, and nothing ends before it); a second Setup started
by a second press or by a fallback after a dead worker (the latch and the taken rule); the arguments built from anything but the three fixed
lists (a test feeds hostile paths and variables). No adversarial pass is run for this beta.

**For PR 4.** Its silent state is what the save step should read: a question to a logging process that is already not answering fails
at once, so `buildSessionStateWithResumeTargets` would skip the 2 s wait for it (and the Saving sessions step would not be late),
and the Sessions step could name a logging process that did not answer in the close.

**Still to come in this lane.** PR 6 adds one step to this union and reads `app:step`; PR 7 and PR 8 are not started here. The first
real update to open on Installing is the one after this release; nothing runs it before.
