## 2026-12-18 -- LOGS40 pull request 4: the Logs group in Settings, and Keep for (beta.40)

Branch feat/b40-logs-settings, on top of the third pull request's tip (f9e492740, feat/b40-logs-actions).
The fourth of four pull requests of lane LOGS40 (1 the list, 2 reading, 3 actions, 4 settings); the
remote-machine lane LOGSR40 is separate. It ships in 2.1.3-beta.40 and adds three lines to that entry of
the changelog. The decision is ADR-063 (Keep for deletes index rows in steps, in the worker, and asks first).

### What changed

- **One group, Logs, in Settings, General, after Sentinel** (`components/settings/LogsSettings.tsx`, testId
  `settings-logs`), from the Settings parts (Section, Field, Toggle, a select, ui/Dialog): Logging (no sentence),
  an Index row for each assistant in use (PROVIDER_IDS filtered by the Sentinel rows' rule, PROVIDER_NAMES,
  ProviderMark; saved as `loggingOffProviders`, an off one that is not shown stays off), Index subagents
  (`loggingSubagents`), Keep for (`loggingKeepDays`), Size with Reclaim space and Delete all. Security keeps
  its other setting and loses the Logging switch and Clear index (and the confirm and alert that went with it);
  Delete all is on the Logs page and, after the review round below, in the group too. Nothing else on Settings moved. `Section` takes a `ref`, `Field` takes a
  `testId` and is exported.
- **The group's reads.** Size and the counts are read when the group appears (a Settings page that is shown with
  General open: a hidden page's effects are let go and set up again at the show) and again on the worker's
  `built` notice (a build or a Keep for ended). Never at start, never on a timer. The count the dialog names is
  read again at the moment of the choice.
- **Keep for** (a shorter choice): dialog with the count, Export first, Delete, Cancel; a longer choice or Forever
  saves at once; after an export that left some out the dialog says how many were not exported and Delete reads
  Delete anyway; a shorter one ALWAYS asks (the count can read "0 conversations"), and Keep for is off until the
  counts are known (see the review round). Export first is the
  existing Export all with `olderThanDays` (the same rule as the count and the delete: shown on the page, last
  time before the cutoff, not live). The delete is `pruneOlderThan` in the worker: four conversations a step,
  `setImmediate` between steps, cutoff fixed at the start of the chain, waits for the conversation build, one
  checkpoint, one log line, one health beat and the `built` notice at the end; started by the `retention`
  message at the worker's start and at each change (`applyLogRetention`, called from `onSettingsSaved`). No timer.
- **Keep for and the clock.** The index keeps the last time it was open (its `meta` row `clock`, `TranscriptsDb.indexClock`;
  the rule is `nextIndexClock` and `keepMayDelete` in `shared/logs-retention.ts`). A start whose clock is more than 10
  minutes before that time, or more than 7 days after it, deletes nothing, says one log line and begins a wait. A start at
  least a day after the wait began, at most 60 days after the last start and not more than 10 minutes before it, deletes as
  usual and ends it; any other gap begins the wait again. Only a start ends a wait, however long the app stays open after
  the jump; a choice made in Settings at least a day after it deletes all the same. So a month away costs one start, an app opened every 8 to 60 days
  deletes at every second start, one opened less often than that never does, and a clock that was wrong for a while costs no
  conversation, with one exception: a clock up to 60 days fast at the very start that ends a wait is believed, and that start
  deletes conversations that many days too young. The first start with no time kept waits the same way. A choice just made (`retention` with `chosen`) deletes at once, also on
  that first day, but not while it waits for a jump. The worker counts the time it ran itself (`performance.now`) as open
  and keeps the time at its start, at its stop, at each delete and at most once an hour while it is at work, with no timer of
  its own. Nothing is said on screen.
- **Reclaim space**: `reclaimSpace(hasRoom)` runs in any state (the `idle` result is gone); never when the drive
  has not the room (statfs in the worker) and says so with the room it needs; answers the size before and after.
  The reclaim query has its own 10 minute bound in the supervisor (the usual query bound is 15 seconds).
- **Index <assistant>**: `shouldRegisterRun` refuses a harness in the list (`providerIndexingOff`);
  `applyLoggingSwitches` (pty-manager.ts) stops a running run whose harness was turned off, beside the
  Logging switch and the config's own, without touching the ask-prompt keep rule.
- **Index subagents**: the run-start message carries `subagents: false` only when the setting is false; the
  run stores it (`runs.subagents`, NULL = on, added by ALTER), the worker reads it again at a worker-only
  restart, and the Claude normalizer stores no row for a subagent entry (counted as metadata, so row indexes stay
  in a row; the not-indexed divider agrees). A run started before the change keeps what it began with.
- **Deep link**: `app:openSettings` takes `section: 'logs'` (it implies General); the ask carries it
  (`SettingsTabRequest.section`, `askSettingsTab(tab, section?)`, PageHost) and the group is scrolled into view
  once for each ask, whether Settings was on another tab or hidden (`useOnChangeLayout`, taken back by
  `onRevealed`). The Logs page's More has Logging settings between Export all and the rule.
- **Words that pointed at the old switch** now say General, Logs, Logging: the Logs row of Custom Commands and the
  sidebar's disabled Logs tooltip.

### ADR-009 note (security-sensitive paths touched; the adversarial pass is the orchestrator's, not run here)

- New IPC: `LOGS2_STORAGE` and `LOGS2_RECLAIM` (`src/shared/ipc-channels.ts`, handlers in `main/ipc/logs2-handlers.ts`
  through `handleFromApp`, strict zod, no argument, the 10 minute bound only on reclaim), the preload bridge
  (`src/preload/index.ts`) and `electron.d.ts`. The Export request's all-variant gains `olderThanDays`, one of
  365, 90, 30, strict (anything else is refused before main reads the list). No path, folder or command comes
  from the renderer for any of them.
- Settings read by main: `loggingOffProviders`, `loggingSubagents`, `loggingKeepDays`, from the saved settings,
  where `loggingEnabled` is read (`should-register-run.ts`, `applyLoggingSwitches`, `launch-bindings.ts`,
  `logging-service.ts`). An unknown or malformed value means the default (every assistant, subagents on, Forever);
  `savedKeepDays` accepts only 365, 90 and 30.
- VACUUM and the incremental vacuum run on the app's own `transcripts.db` only (the path the worker opened).
- Files touched beyond the brief's list: `launch-bindings.ts` (run-start carries `subagents`, and the shared rule is
  called with the settings), `pty-manager.ts` (the one `applyLoggingSwitches` condition), `index.ts` and
  `logging-service.ts` (the saved age reaches the worker), `transcripts-db.ts`/`transcripts-worker.ts`/
  `log-supervisor.ts`/`log-worker-transport.ts` (the worker side).

### Red and green, per test

- A harness turned off is left out and its running session stops: red d6b5728f5, green 2fd1d18b7.
  (The pty logs test has two CI-only cases for it; that file is quarantined on this PC and was not run.)
- Subagents off stores no subagent row, and the run keeps the choice: red 6816af3cf, green 6c5cd19a3.
- The worker prunes in steps, never on a timer; storage counts; Reclaim space with no room: red 3b87a958b,
  green ff8fc7f59. The saved age reaches the worker: red fc3c4c2c3, green ff8fc7f59.
- The Logs group, its dialog, Size, Reclaim, the link and the More item: red a90db2c72, green 9bb0d8c62.
- The Logs row of Custom Commands and the sidebar tooltip name Logging: red 678684215, green 925c6f00e.
- The Snap e2e job counts a fourth Logs test and two shots: red cf2f26bed, green 48311b36f.
- Named mutants, each turned a named test red and was put back: a harness off still registered (should-register-run),
  a running run not stopped (the wiring pin), a subagent row stored (normalizer), a live conversation pruned
  (transcripts-db native), a prune armed by a timer (worker-cleanup), Keep for saved without the dialog and the
  old switch back in Security (settings-logs), Reclaim running with no room (transcripts-cleanup native).

### Review round (one independent review of the pull request; every finding handled in new commits)

Red first, then green, in the order the commits are: d681fca6b/dc879cd7c (supervisor), 7c34dea29/b9a53a9a7
(counts known), 8e6d9d76e/ae71cd5fc (the group, the pane, the dialogs), then the e2e (1f7f539d8) and the
surfaces (ebe165537).

- **Not built is not zero (the blocker).** `LogsStorage` gains `ready` (`src/shared/logs-retention.ts`): false until
  the one-time conversation build is done, and `storage()` says it; its 0 counts are no count. The group reads
  `known = read ready`: Keep for is off until then, a change that arrives all the same is dropped, a shorter choice
  re-reads the counts and asks only when they are ready, and a failed read gives Size "Unavailable" in the danger
  colour with Keep for, Reclaim space and Delete all off. A shorter choice ALWAYS opens the dialog, "0 conversations
  older" included. Without this a pending or failed build read 0, the choice saved with no dialog, and the worker
  deleted everything older when the build ended.
- **Prune no longer re-runs at every settings save.** `LogSupervisor.setRetention` returns when the value is the one
  it already holds (the worker's chain restarted at every `onSettingsSaved`). The re-send at each worker ready is
  kept (a restarted worker has none). One supervisor test per direction.
- **The harness switch reaches the session pane.** `LogsPane` takes `providerIndexingOff` (moved to
  `shared/logs-retention.ts`, re-exported by `should-register-run.ts` so main and its tests are unchanged) into its
  logging-off state, so a pane of an assistant whose Index row is off says it is off (and Turn on turns that row
  on) instead of saying it is watching. Turn on leaves the off state at once but indexing resumes only for sessions
  started after, as with the global switch's Turn on; the gap is recorded beside that one in the Logs reading fragment,
  for a later lane.
- **Dialogs are modal.** The Keep for dialog and the Logs page's Delete dialog (now one `logs/DeleteDialog.tsx`,
  shared with the group's Delete all) use `useFocusTrap` (Tab stays in, focus returns to the control that opened
  it) and start on Cancel, never on the red Delete; Escape, Cancel and the close glyph are off while an export or a
  delete runs. An arrow key on the closed Keep for select opens its list (`showPicker`) instead of committing a
  choice on each press.
- **Delete all in the group, and Logging off.** Clear index left Security and the Logs page cannot be opened with
  Logging off, so the index could not be deleted. Delete all is now in the Size row of the group (the shared
  dialog; it asks first). With Logging off the group draws Logging and Size only (Reclaim space, Delete all): the
  rows that read as still working are not drawn. This is a deviation from the plan's line "Delete all lives on the
  Logs page only", taken because the same plan moves Clear index out of Security. A limit: with no running log
  service (Logging off since the start of the app) the storage read fails and Reclaim space and Delete all are off; no
  new main-side delete path was built for it in this pull request (the same as the old Clear index). Superseded in the
  aggregate by LOGSDEL40 (`2026-12-18-b40-logs-delete-off.md`, ADR-063's addendum): main now measures and deletes the index
  files itself when no service runs, so Size and Delete all work after a start with Logging off. The interim wording
  (Size says Off in the plain colour, a known-issues entry that gave a restart workaround) and its test are gone; a failed
  read is a red Unavailable with Logging off too.
- **Words.** One status place (`role="status"`) always on the page says Reclaiming, then Freed X (the size before
  and after is not said twice) or Not enough room, needs X / Failed in the danger colour; the dialog says the age
  once (its title) and the count once ("412 conversations older"); what Export first left out ("3 saved, 2 not exported") is in the danger colour
  (`isBadWord`, exported from `useConversationActions`); buttons do not wrap their words; the link to the group
  puts focus on the Logging switch. "Index subagents off applies to conversations started after" is now "sessions
  started after" (a run keeps what it began with, even when a new tab resumes its conversation), on every surface.
- **Index rows** list the assistants in use (the Sentinel rows' rule, `inUse` from `SettingsPage`), not the whole
  registry; the byte format has a neutral name (`formatLogBytes`).
- **Snap e2e.** The storage fixture is `ready: true`; a fifth shot, `settings-logs-noroom.png` (Reclaim space with
  a made-up no-room answer, its word checked to stay inside the group); the job's shot-list pin names it. The job's
  test count stays four. In the lane its bounds were 159, 191 and 206 minutes; merged with the aggregate's other specs the
  checks are 162 minutes and the bounds 207, 240 and 254 (recomputed from the merged sum by the job test's own rule).
- **Not changed, with reasons.** (1) The five group switches stay the page's own `Toggle`
  (`SettingsPage.tsx:1671`), as every Settings switch, Sentinel's directly above, uses it: the review asked for
  `ToggleSwitch`; restyling a Settings control is the Settings step that comes last, and the off-state contrast is
  a page-wide light-mode question for that step. (2) `pty-manager.ts` keeps the import merge at its line cap
  (2519); the merge into the beta.40 aggregate had no conflict there and the file is still at 2519.
- **ADR-009 note, added by the round.** The `LOGS2_STORAGE` answer gains one boolean (`ready`); the handler's fallback
  answer is `ready: false`; no new channel, argument or path. The shared Delete dialog is renderer-only.

### Test edits that are not new tests (disclosed)

- `transcripts-worker-cleanup.test.ts` and `transcripts-db.native.test.ts`: two of my own RED cases were
  corrected in the green commit (the fake clock moves `Date.now()` and re-arms a chain one millisecond later;
  a conversation's id was read after the delete took its spans).
- `settings-builtin-tools-gone`, `settings-sentinel-accounts` and the second Sentinel settings test: their `electronAPI`
  mock gains `logs2.storage` and `onNewMessages`, because General now reads the index's size when it is shown.
- `logging-switch-wiring.test.ts`: the Settings source no longer has to carry the sentence about the switch
  (the group says it in no sentence); a new line says it holds none of it. The config editor's hint, the consent
  text, the index texts, the knowledge and the tips keep the check.
- `global-logs-view.test.tsx`: the page's More order gains Logging settings.

### Left for later, and defaults taken (change them in review if wrong)

- Left: nothing says so to a hidden Logs tab when Keep for deletes the conversation it has open (it reads again on
  the `built` notice and moves on, as it does for Delete); LOGSR40 (conversations on other machines) is not touched.
- The setup card is still titled Index conversation logs: it is a choice made once at first run and Settings does
  not move it.
- No default is written for the three new keys; absent means the defaults.
- (Both defaults taken in the first round were changed by the review: a shorter Keep for always asks, and the Index
  rows are those of the assistants in use.)
- The Snap e2e job's bound was 159, 191 and 206 minutes in the lane (a fourth Logs test: half a minute more); in the
  aggregate it is 207, 240 and 254 (see above).
- Guards and ledgers: no change to the legacy-harness manifest or ledger, the provider-name ceilings, or the
  page-effects list (the group's one effect reads and sets what it read).
