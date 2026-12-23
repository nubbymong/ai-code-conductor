## 2026-12-21 -- Every session back behind one cover (2.1.3-beta.42, #825, PR 7 of 8)

Every saved session now comes back by itself behind one Restoring cover: after Resume, after an update you chose Keep running for, and after a crash. The
front tab starts first and alone until it has its size, then the rest in tab order, three under way at a time (the front tab counted), 10 s a session, 30 s
for the cover; a session that is not back in time is KEPT with a word and left as it was (what the run started is never cancelled: it goes on and comes
back by itself, and its place among the three is given to the next). Resume is the only window PR 8 still has to redraw; the chip parts it will fold are exported from `KeepRunningDialog.tsx` (`ownColour`,
`readTheme`, `HarnessPill`, `TickMark`) and nothing else of that file moved. The cover's own chip, `RestoreChip` in `RestoringCover.tsx`, is a second chip beside that file's: PR 8 folds both into one shared chip with those parts.

**The run** (`src/renderer/lib/restore-run.ts`, a plain object with its clock, readings and starter given to it; `restore-run-app.ts` gives it the app's
stores). One run at a time: a run asked for while one is under way waits for it (neither refused nor run beside it), so two runs never count their three
each. Three is what a run has under way, not a ceiling on what is starting: a start past its 10 s goes on by itself and gives its place on, by design. It starts a tab only through `useStartNowStore.start([id])`, the old "Start the rest" mechanism, so a tab starts exactly as at a first click.
A machine is asked once: its first tab begins alone, its other tabs wait; a machine that does not answer (10 s, or "not reached") keeps that tab and every
other tab of it at once ("No answer"). A tab whose first click would ask the user something the app knows of before it starts it (an account to choose, a sign-in to
confirm) is kept and not begun; so is a tab not yet back on a machine whose password or key passphrase question the app is holding: that question is
not drawn under the cover and comes once it has gone. What the run cannot know it does not hold: a plain SSH tab whose own ssh asks for its password in
the terminal reads as back and the prompt waits in it, and a sudo password is asked only after the user's press on the connection overlay, which the run
never presses. A tab on screen that is not one of the run's own (the live tab, in the second run after a crash) gives the run its size at once. The cover is not
drawn for the first 300 ms, reads late after 5 s with nothing back, and holds 0.5 s whole or 2 s with one kept (at least 0.8 s under the splash). The limits
read the clock, so a time that passed asleep is given back once.

**The size.** The front tab's size (`noteShownSize` / `lastShownSize`, with `onShownSize(listener)` added to `coveredPane.ts`) is handed to each tab whose pane
has the same shape; a tab of another shape fits its own pane. A tab started behind gets no resize at its first click.

**The word shown.** `TerminalView` says `pty:tabShown` only for a tab on screen with nothing over it: not the cover, not a page that holds the launch
dialogs, and none due and not yet drawn. The tab in front says it once when none of these stands (`hooks/useTellFrontShown.ts`,
`stores/restoreCoverStore.ts`, one flag for the hook and the view). Main takes a kept session over without the word (pinned in the session-helper take-over test);
its five minutes still start from the word, so they start when somebody can see the tab.

**Boot gates** (`utils/bootGates.ts`). One new turn, `restoring`, and `resume` moves with it: after logsWipe, the first-run flow, Codex re-confirmation, the
Codex sign-in page and the indexing notice (they decide how a session starts), and BEFORE the release notes, the GitHub page, the tour and the rest.
A run that only brings the notes is also held until the start-up load of the saved sessions is over (`savedSessionsUnread`), so the notes are
not drawn and then taken away for the cover or the prompt: the load ends the hold, read or failed, and a 20 s timer set before the first await ends it for a
step that never answers. `launchDialogsSuppressed` is unchanged: a restoring turn suppresses launch dialogs like any gate but `resume`. `appReadyWord` says
what `restoring` says for that turn. The one exception stays as today: an upgrade with machines still to set up (`machinesPageDue`) keeps the notes' run ahead of Restoring, notes and
all. `harnessRun` splits the Codex page from the notes: it returns `{ due, kind: 'full' | 'handoff' | 'notes' | null, ahead, codexSetupOnly }` ('codex' is
renamed 'handoff' so App carries no new provider-name comparison), the page is a run of its own ahead of Restoring, and the end of that page no longer
clears the notes' arm. The inert app below (`appCovered`), no Escape, no button, a close under the cover keeps the saved file (`restoreUnsettledRef` is set
before the cover, pinned), a reload runs again (the startup load finds the sessions still kept), a second start only focuses the window (main, unchanged).

**Removed.** `RestoreAfterUpdate.tsx` and its Start the rest; `update-handover.ts` and `UpdateHandoverNotice.tsx` are cut down to what ended (stopped, stopped
after a crash, helper ended, resumes, go to, dismiss); the notice is told after the run, never before (the tabs have started by then).

**The words.** What's New (beta.42, feature), the tips (`tip.restore-notice` rewritten to say the cover, the kept ones, No answer and the order; no tip added, because the feature map's tips ceiling only goes down), the tour (two lines), the What's New
row, the Feature Guide (three exact replacements in `app-knowledge.ts`; "Keep running", not the retired "Save sessions"; the machines section's sentence on
the order is pinned in `app-knowledge.test.ts`). The Codex question sentence (Feature Guide, User Guide), the
update tip and the Machines tour step give the new order: the question before the sessions, the notes after them. README: nothing untrue, nothing to add. Known issues: none; no live workaround ships with this.

**CI.** `session-restore.spec.ts` ran in no job. The snap-e2e job now runs it, retries off and one worker, a retried or flaky test failing the job as its
neighbours do; its fourth test is the update's way (a set saved for an update by an older version reopens with nothing asked).
`first-launch-whats-new.spec.ts` ran in no job either and now runs after it on the same terms: it reads the resume prompt before the release notes. The job's
timeouts grow with the slots of the specs it runs (`tests/unit/scripts/snap-e2e-job.test.ts` reads the slots and holds the job's figures). `crash-keepers.spec.ts` reads the take-overs before any
tab is shown; `remote-app-machine.spec.ts` E4 reads the route behind the cover, and E4b (Linux entries, where the job gives the sshd's folder) resumes with
the machine silent: its sshd process is stopped with SIGSTOP, so the connection is taken and never answered. The app's own connect limit (8 s) ends the
try before the run's limit for a session (10 s); the cover keeps the tab with No answer and counts it, goes by itself, and after SIGCONT the tab attaches to
the same session. None of these was run on this PC; CI is their run.

**The load, TWENTY SESSIONS.** `scripts/perf` gains the restore reading (`--restore-at 20`, on the CI probes): N sessions saved and the app started again,
from the window's first show to the end of the restore, read from outside the app so 2.1.3-beta.41 gives the same figures. Targets: at most 3 CLI or ssh
starts in flight at any moment (main's `pty:spawn` handler wrapped from the inspector, each session's first output; the stand-in CLIs never take a
start's 10 s), the peak of the app's memory at most
10 % over the level a minute after (the sampler every 2 s), and no hold of main's thread over 250 ms that the build before does not have (a 20 ms timer's late
ticks). A build with no cover has its tabs opened a tab every 0.3 s, as a fast clicker opens them. `lib/restore.cjs` is pure and unit-tested; what could not
be read says not measured, never 0. The numbers are in the PR, from the CI run on this tip, beside the plan's estimate.

**ADR-009 note (no adversarial pass in this PR: the owner holds it for the RC round).** No new channel and no new argument. Since the third round below,
`src/main` changes in two files (`remote-helper/index.ts` says one more field, `running`, on a push that already exists; `remote-helper/session.ts` tells it
whether a start waited), a comment changes in `session-helper/manager.ts`, and `src/preload/index.ts` types the field. In `src/shared` the Feature Guide's
words only (`app-knowledge.ts`), no `webPreferences`, no runtime dependency. Boundaries touched, named so the pass can start from them: (1) the renderer's
calls of the existing `pty:tabShown` (two call sites, both held by one flag: the tab's own first look, and the front tab once nothing is over it; the flag
stays set for the cover, the splash, a page that holds the launch dialogs and a page that is due and not yet drawn), and main's new `running` on the flow
state; (2) the renderer paths that spawn a PTY (`useStartNowStore.start`, now also called by the run); (3) `TerminalView.tsx` (the guard on the word shown,
and the one predicate for the launch step); (4) the perf harness's inspector
probe, which wraps main's `pty:spawn` handler and `webContents.send` on a test machine only (the harness refuses any other); (5) the app's sign-in
question (`RemoteSignInDialog`): the same two channels and the same answer, its queue now in a store the run reads (the kind and the machine, no secret is in
it), and not drawn under the splash or while the sessions are being restored; main's own time limit for an answer is unchanged and longer than the cover's. What must stay true: the run
starts nothing a first click would not: the same call, the same options, a tab that would ask the user is not begun, and nothing it started is cancelled.

**What differs from the plan.** (1) Places were found by name (the plan is from beta.38 code). (2) PR 1's `closeDeclinedTabs` / `keepDeclinedRemotes` /
`keptOnMachine` are in the code, so the run reads them and adds none. (3) The 'codex' harness kind is 'handoff' (no new provider-name check; the ceiling in
`tests/wp1/provider-name-ceilings.json` is untouched). (4) The Resume prompt's `Resume` and the update's way share one entry (`resumeSaved`), so a crash's
kept sessions, an update's and the prompt's all come back through the same run. (5) Three rows on the WP1 remote-parity ledger (the three places the run
asks whether a tab is on a machine: `machineKeyOf`, `wouldAskTab`, `openSignInWord`) went in two commits of their own (ruling D).

**Tests.** Red first, then green: `restore-run.test.ts` (36), `tab-shown-word.test.tsx`, `terminalview-hidden-before-fit.test.tsx`, the boot-gate tests,
`restore-run-app.test.ts` (23), `restore-run-wiring.test.ts` (18, source pins), `restoring-cover.test.tsx` (15, with the motion pin), `notes-run-arm.test.tsx`
(3), `tests/unit/scripts/perf-restore.test.ts` (31), new cases in `RemoteSignInDialog.test.tsx` and `onboarding-provider-flow.test.tsx`, and the existing files
each moved (the waiting-part net counts 62 mounts in 38 files, the Restoring cover registered in `waiting-places.test.tsx`).
**Mutants** (the plan's eight, each red under its test, run one at a time over eleven of the lane's test files with `--fsModuleCache=false`): four at a time
(10 cases red); no limit a session (8); tabShown said from a hidden start (2); the size not handed on (1); the restoring turn let through by
`launchDialogsSuppressed` (1); two runs side by side (1); the second run refused (1); `app:ready` left true after the run (1, a source pin). Beyond the
plan's eight: a hook below App's early returns (1, a source pin).

**Mended after the review**, each red first: the set-up harness is a new one for each of its runs (the notes' run after the Codex page started at the
page it had left); the tab on screen with no record in the run no longer holds the others back; the app's sign-in question waits for the cover and keeps
its machine's tabs; a time slept is given back at whatever reading comes first, not only the timer's; the notes' run is ahead of the sessions or not from
the moment it is armed; the GitHub page waits for the sessions; and the small ones (a tab's first output is heard from before the restore lands and its
listener is dropped with the run, the cover holds the native panes only once drawn, a field with one value and stale comments are gone).

**A hook below App's early returns (found by CI, mended in its own commit).** The first build of this run put two hooks of App (the cover's hold, and the start of the restore that asks nothing) below App's early returns (the loading screen, the setup page). On the first render App returns early and counts fewer hooks than on the next, so React stopped the window ("Rendered more hooks than during the previous render") and every start of the built app stayed on its loading screen: all Snap and app-machine end-to-end specs timed out waiting for the sidebar. No unit test renders App, so the 52 and 257 files that passed read the pieces only. The two effects are now children of App (`RestoreCoverHold`, `RestoreStarter`, at the end of `App.tsx`), a source pin in `restore-run-wiring.test.ts` says no hook is called below App's first early return (a mutant that adds one is red), and a temporary mount of the real `App` in jsdom with the clean end-to-end seed's config went from the hook error to no hook error. A permanent mount test was not kept: App needs a deep stub of the other pages' APIs (machines, reach, accounts) and a half-stubbed one fails on those, not on the hooks.

**Second round, after the recheck** (each red first where code changed): the four sentences that still put the release notes before the sessions or before
the Codex question; E4b, whose readings passed before any cover was drawn, now makes the machine silent and reads the kept tab on the cover; the first
launch spec runs in the snap job; the sign-in question is not drawn under the splash either; the notes wait for the start-up load; the comments that gave
the old order or named Start the rest; and the run is told of a tab's first output when App was already listening for it, not at its next tick.

**Third round, after a second reader of the lane** (each red first where code changed).
- A restored set whose write never answered left the app inert with no cover and no limit. The run now begins when the tabs are in the store
  (`restoreForRun`); the saved file is still kept until the write step is over.
- A tab whose machine had answered but that had printed nothing in ten seconds read No answer and kept the machine's other tabs. Main now says a
  restored tab's first attach ran (`running` on the existing flow-state push, only for a start that did not wait), the run reads that as the machine's
  answer and starts its other tabs, and the silent tab says Not ready when its time runs out. No prompt-ready rule, and no rule by assistant.
- A tab on another machine was asked about an unconfirmed sign-in of this computer and kept for it. The view and the run now read one predicate
  (`launchStepRunsHere`).
- A session kept through an update started its five minutes while the release notes or the splash still stood over its tab.
- The upgrade spec of the question about Codex and the stamped-ahead notes spec still read the old order and ran in no job; both are rewritten for the
  new one and the snap-e2e job runs them (9 and 4.5 minutes; `snap-e2e-job.test.ts` holds the job's figures).
- Words: three is what a run has under way, not a ceiling; neither What's New nor the Feature Guide gives a time for a start.

**On the aggregate, after the merge** (each red first).
- At the cover's 30 s a tab never begun, on a machine that had answered another tab, read No answer, and so did one begun shortly before the end on such
  a machine, and one whose machine was never asked. At 30 s a tab now says No answer only when its machine was asked and has answered nothing, and Not
  ready otherwise. A session's own 10 s are judged as before.
- The front tab was told it was shown in the 120 ms between the release notes closing and the GitHub page opening over it. The flag now stays set while a
  page is due and not yet drawn (`pageDueNotDrawn` in `utils/bootGates.ts`).
