## 2026-12-21 -- Closing and updating say their steps (2.1.3-beta.42, #823, PR 5 of 8)

The cover of a close and of an update now names the step it is on, with the numbers it has, and each step is said BEFORE its
work starts. The start of the installer no longer holds the main process, and the app never exits without Setup having
started. On Windows an update the app starts opens Setup with no Welcome page, on the install-location page (one press of Next), then
Installing, and the app starts by itself. PR 4 (the logging process that does not answer) is in this
branch through a merge of the aggregate (conflicts only in the two changelog files, both entries kept); PR 6 to PR 8 are not started.

**The channel.** One new one-way channel `app:step` (main to the app's own window, `src/main/app-steps.ts`): a closed union of
seven steps (saving, sessions, checking-release, downloading, checking-download, keeping, opening-setup) with whole bounded
numbers, parsed by `appStepFrom` on both sides. The preload listens from its start, keeps the last step (so a step said before the
cover was drawn is not lost) and forgets it when the cover goes. `ClosingCover.tsx` draws one `WaitCover` per step (its own
clock; a later step does not fade in again, the part's new `settled` prop), in the part's words: Saving sessions, Sessions with
`closed of total` and `N kept`, Checking release, Downloading with `MB of MB`, Checking download, Opening Setup, and Still ... after
5 s on the steps that have no count of their own. The two fixed sub-lines PR 3 left on the cover are gone.

**Closing.** `gracefulExitAllPty(timeoutMs, progress?)` tells the whole count once, then each session as its own promise ends; a
session kept through the quit (an SSH Persistent one) counts as kept. The counting lives in `src/main/sessions/quit-count.ts` (moved out of the
remote helper's folder: it is read by the close and the update, not by the helper, and it counts by the same rule the update dialog uses), with `keptRemoteSessions()` for the update. The 11 s of a close, GIVE_BACK_MS and SESSION_CAP_MS are
pinned as they are (`close-limits.test.ts`). The save step waits 2 s at most, for all tabs together, for the conversations a
logging process may not answer (`SAVE_RESUME_LIMIT_MS`); a conversation missed there is back after the next load.

**Updating.** Steps in order, each before its work: checking-release, downloading (a real total only when the server sent a
length; at most 4 a second, never after the end), checking-download (said by the download's hook and again, deduped, before the
re-check), keeping (the number this update keeps, read before the hardening: the local sessions it lets go of when it releases them, plus
the sessions their machine keeps, as the Close dialog counts them), opening-setup. The digest check stays first of
everything that ends anything: a check that fails ends nothing. One log line, `[update] step times (started|failed)`, gives
the check, download, digest, hand-over and start times, so the next real update gives the numbers; it is written once for every end of an update
(started, or failed at any step), by the handler's own finally.

**The start.** `detached-start.ts` runs `detached-start-worker.cjs` on a one-shot worker thread: it starts the program detached, no
shell, nothing attached, with the app's own environment (the other workers run with none; Setup without its temp folder would not
start), and says `taken` right before the call, then `started` or the error. `result` fails at 2 minutes with no answer; at 30 s the
app still waits (the cover reads Still opening Setup) and never exits; at 2 minutes the handler does what a failed launch does (the
held sessions are taken back, the error box names the installer's path, the app stays). The latch against a second update is held
until the start is over, so nothing is started twice, and a started that arrives after the box is one log line and frees the latch. A
worker that fails before `taken` falls back to today's start made on the main thread; one that dies after it never does; one that ends with no
word after the 2 minutes has failed nothing more, and ends the run so the latch is let go (it was held for ever before). All three
launches (Windows installer, macOS open, Linux AppImage) go through it. `update-handlers.ts` no longer imports `child_process`.

**The installer (Windows only).** The updater passes ONE fixed word of the app's own, `--ccc-update` (`installer-arguments.ts`): not
electron-builder's `--updated`, and no `/allusers` or `/currentuser` (the kind is no longer guessed from where the program sits).
`build/installer.nsh` reads the flag with `StdUtils.TestParameter` in `.onInit`/`preInit` into `$cccIsUpdated`, and: the Welcome page and,
when its folder is already recorded under any brand key, the data and the resources folder page are skipped by `$cccIsUpdated` and nothing
else; the finish page of an update starts the app with electron-builder's own `StartApp` and ends with no press; a person who ran Setup gets
the stock finish page with its Run checkbox. The kind of install is taken INSIDE Setup, in electron-builder's own `customInstallMode` hook,
from Setup's own install records: when exactly one kind is recorded, Setup forces that one (so the install-MODE question, who the install
is for, is not asked; the install-location page is still shown, see below); with both recorded or none it asks as before. Nothing in the app reads the registry for this and no process is made.
macOS and Linux start as they did. It works from the update AFTER beta.42, because the version being replaced is the one that starts Setup;
a beta.41 or older app starts Setup with no flag, as today.

**What differs from the plan.** (1) PR 3 left two fixed sub-lines on the cover (the ones its fragment says this PR takes out); they are gone and a step word
sits there. (2) The plan said to pass `--updated` so Setup would open on Installing. That word is also read by electron-builder's own code to keep the
shortcuts Setup finds instead of making them again (`setIsTryToKeepShortcuts`), and the shortcut fault (the taskbar pin) is decided with the
rename in beta.46: nothing in this PR may change shortcut creation, deletion or names. So the app passes its own word and the template's
install-location page, whose skip is the stock `--updated`, still shows on an update (one press of Next, the folder already filled in). OPEN
DECISION FOR THE OWNER: passing `--updated` as well would skip that page and keep shortcuts as they are; that is a shortcut-behaviour
change, to be taken with the beta.46 rename. Shortcuts are made again by every update, as they always were.
(3) The plan's "a spawn that blocks 2 s shows main's timers running" is a fake-clock case here: a real thread
cannot be made in a unit test (the home guard refuses an eval worker), so the proof is that main's file calls no start of its own (read
from source) and that `startDetached` leaves main's timers alone while it waits. (4) The test that the page skips and the finish page starts the app
is static (the guard) plus CI's compile of both passes with `-WX`, its silent installs, and four new update legs (below); no automated run
draws the wizard. THE OWNER'S DESKTOP CHECK: on the first update after beta.42, Setup opens with no Welcome page and shows the install-location page
once (one press of Next); it asks no question about who the install is for when one kind is recorded, and no data or resources folder
when those are recorded; then it shows Installing, and the app starts by itself at the end.

**CI legs.** `windows-install-check update --updater` starts the new Setup silently with exactly the app's arguments (`/S` and
`--ccc-update`) over an older install made per user or for all users: before the app starts it checks the install landed in the same folder,
left one uninstall record, left the recorded data and resources folder values (planted by the job) alone, and left the shortcuts that were
there. Four legs were added to the update matrix (beta.29 x64 to x64 per user and all users, beta.29 x64 to arm64 per user, arm64 to arm64
all users); the matrix is now 10 update jobs, six of them as before. A silent Setup draws no wizard, so the leg's log says so.

**Counts.** Mounts of the part: 61 in 37 files, as `waiting-part.test.ts` pins them at this tip (PR 4's mounts came in with the merge); this lane
changes none (the cover's one mount moved from `App.tsx` to `ClosingCover.tsx`). Spawn
sites: the three in `update-handlers.ts` replaced by one in the worker and one in `detached-start.ts` (the fallback), both listed with
their reasons (the worker's names the one start by name, macOS `open`). The real-process cases of the worker body are in
`detached-start-real.test.ts` (host quarantine header); `detached-start.test.ts` starts no program. Seven mutants, each red: a step sent after its work, the 2 s limit off, the digest check after the kill, an exit at 30 s
without started, a second start after a worker that died, a page skipped without `$cccIsUpdated`, progress unthrottled.

**ADR-009.** Touches the updater (the start of the verified installer moves to a worker thread; one constant argument on Windows), one new
one-way channel with its preload surface, and the installer script. This is the ADR-009 note: the adversarial pass is held to the
release-candidate round before stable (the owner's ruling for 2.1.3), not a before-merge gate for this beta, so this PR carries no verdict
of it. When it runs, it is run by the session that orchestrates, never by the builder or the fixer of this PR. An attacker should
try: a path or an argument that does not come from main (the worker has no message listener and reads only its worker data; a test reads
its source for both); a step message used to show a false word (a closed union, parsed on both sides, only main sends, only the app's own
window gets it); an installer swapped between its digest check and its start (the order is unchanged: the check is still first, and nothing
ends before it); a second Setup started by a second press, or by a fallback after a dead worker (the latch and the taken rule); a hostile
`--ccc-update`-like word reaching Setup from anywhere but the one constant list (the installer-arguments test feeds nothing: there is nothing
to feed).

**PR 4.** The logging process that does not answer is in this branch. A question to it while it is silent is refused before anything is posted
(`LogSupervisor.query`), so the save step's durable lookup fails at once and `getResumeTarget` answers null at once (a case in
`resume-ipc-handlers.test.ts`); the 2 s limit of `SAVE_RESUME_LIMIT_MS` stays as the bound for a process that is slow rather than silent.

**Still to come in this lane.** PR 6 adds one step to this union and reads `app:step`; PR 7 and PR 8 are not started here. The first
real update to run this way (no Welcome page, the install-location page once, then Installing, the app started by itself) is the one after
this release; nothing runs it before.
