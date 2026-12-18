## 2026-12-18 -- LOGS40 pull request 4: the Logs group in Settings, and Keep for (beta.40)

Branch feat/b40-logs-settings, on top of the third pull request's tip (f9e492740, feat/b40-logs-actions).
The fourth of four pull requests of lane LOGS40 (1 the list, 2 reading, 3 actions, 4 settings); the
remote-machine lane LOGSR40 is separate. It ships in 2.1.3-beta.40 and adds three lines to that entry of
the changelog. The decision is ADR-063 (Keep for deletes index rows in steps, in the worker, and asks first).

### What changed

- **One group, Logs, in Settings, General, after Sentinel** (`components/settings/LogsSettings.tsx`, testId
  `settings-logs`), from the Settings parts (Section, Field, Toggle, a select, ui/Dialog): Logging (no sentence),
  an Index row for each assistant (PROVIDER_IDS, PROVIDER_NAMES, ProviderMark; saved as `loggingOffProviders`),
  Index subagents (`loggingSubagents`), Keep for (`loggingKeepDays`), Size and Reclaim space. Security keeps
  its other setting and loses the Logging switch and Clear index (and the confirm and alert that went with it);
  Delete all is on the Logs page only. Nothing else on Settings moved. `Section` takes a `ref`, `Field` takes a
  `testId` and is exported.
- **The group's reads.** Size and the counts are read when the group appears (a Settings page that is shown with
  General open: a hidden page's effects are let go and set up again at the show) and again on the worker's
  `built` notice (a build or a Keep for ended). Never at start, never on a timer. The count the dialog names is
  read again at the moment of the choice.
- **Keep for** (a shorter choice): dialog with the count, Export first, Delete, Cancel; a longer choice, Forever, or a
  shorter one with nothing older saves at once; a count that cannot be read still asks. Export first is the
  existing Export all with `olderThanDays` (the same rule as the count and the delete: shown on the page, last
  time before the cutoff, not live). The delete is `pruneOlderThan` in the worker: four conversations a step,
  `setImmediate` between steps, cutoff fixed at the start of the chain, waits for the conversation build, one
  checkpoint, one log line, one health beat and the `built` notice at the end; started by the `retention`
  message at the worker's start and at each save (`applyLogRetention`, called from `onSettingsSaved`). No timer.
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
- A shorter Keep for with nothing older saves at once, with no dialog (nothing to lose); a count that cannot be
  read still asks.
- The Index rows list every assistant in the registry, not only those in use.
- The Snap e2e job's bound is 159, 191 and 206 minutes (a fourth Logs test: half a minute more); another lane's
  change to those figures will meet this one at the merge.
- Guards and ledgers: no change to the legacy-harness manifest or ledger, the provider-name ceilings, or the
  page-effects list (the group's one effect reads and sets what it read).
