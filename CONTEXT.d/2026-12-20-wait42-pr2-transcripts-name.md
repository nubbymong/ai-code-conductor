## 2026-12-20 -- The page called Logs is called Transcripts (2.1.3-beta.42, #824, PR 2 of 4)

The owner asked for the Logs page to carry the name of what it holds: conversations, not the app's own log. This PR
changes the words only. The waiting part, the animation and the state are PR 3 and PR 4 of the same lane and are not here.

**What reads Transcripts now.** The page, its tab, its row in the left rail, its button in a session's command bar
and the pane it opens, its group in Settings, its row in Services, its card in the Feature Guide, the tool bar's
menu entry, and every tip, tour line and guide paragraph that named it. The Settings switch reads **Indexing**, a
config's switch **Index transcripts**, the summaries **transcripts indexed** and **transcripts off**, and an off page
says **Indexing is off** with **Turn on**. The hover path reads General, Transcripts, Indexing. The delete dialog is
**Delete old transcripts**, the export folder **Transcripts and the day**, and the hook's line says "full detail in
Transcripts". The consent prompt pointed at "Settings, Security", where the switch has not been since beta.40; it now
points at General, Transcripts.

**What keeps the word log, on purpose.** The app's own log (Open logs, Show log, Event log, Debug Logging, Verbose
Logging, app.log), GitHub workflow logs, an assistant's own log files, a user's own log file in a shell, and the folder
names in the user guide. Past changelog entries and the dated What's New lines are history and are not touched.

**What stays as it is, so nothing stored, sent or read by name changes (no update step).** View id `logs`, the page
order, tool id `logs` in the core tool list, the pane kind `logs`, the settings keys `loggingEnabled`,
`loggingOffProviders`, `loggingSubagents`, `loggingKeepDays` and a config's `loggingEnabled`, the channels `logs2:*`,
the preload object `logsdb`, the service id `logging`, the settings section `logs`, the places row `session-logs`,
test ids and data-ux-id values, file and component names, and the card and step id `logs`. A file saved by 2.1.2 or
by 2.1.3-beta.41 reads the same: `tests/unit/renderer/transcripts-compat.test.ts` reads both through the code that
decides it. A button bar with the Transcripts button hidden everywhere or in one session comes back the same.

**Old name, once.** The reference section `pages` and the Transcripts card start "Transcripts (called Logs before
2.1.3)", and say once that the switch was Logging, so the Feature Guide's filter finds the page for logs, logging and
transcripts. The app has no Settings search; the hover path and the Feature Guide are where the old word is found.

**The guard.** `tests/unit/architecture/transcripts-word.test.ts` reads every string a person sees in
`src/renderer` and `src/shared` (JSX text, and strings and templates that are sentences), the hook's line, the export
folder, and README.md, PRIVACY.md and docs/USER_GUIDE.md line by line, and fails on Logs, Log or Logging of
conversations. The app's own log is told apart by a fixed list of its phrases; everything else is an ALLOWED entry with
its reason. Entries: 43, and 43 at most, so a new one is a visible change. An entry that matches nothing any more fails,
so the list only shrinks. The first red run, before any text moved, found 175 places that were not the app's own log. The
test also pins every id above that must not change.

**README pictures that still show the old word.** The README shows one picture, `docs/screenshots/shot-command-dialog.png`,
and it carries no old word. Two pictures that do show it are in the repo and are not linked from the README, the user
guide or the Feature Guide: `docs/screenshots/shot-logs.png` (the Logs tab and header) and `docs/screenshots/logs.jpg`.
`shot-logs` is one of the stages of `scripts/readme-shots/stage/shots.json`. None is edited here: a shot is taken from
the running app by the owner's own run, never drawn or touched up.

**Facts that differ from the plan.** (1) Pages and their pins are not saved across a restart since beta.40, so there
is no saved pinned page to read back; the compat test covers the saved tool bar. (2) The tool bar saves which tools are
hidden (everywhere or per session) and no order, so "moved" has nothing to test. (3) App knowledge has no section of its
own for the page: its text is in `pages`, and the card is the training step `logs`. (4) `logsdb` is the preload bridge
object, not a channel name.

**A longer name has a width.** A pinned Transcripts tab is 126px where Logs was 89px. The page tabs take half the strip
at most and the pinned ones give way first, down to their icon: that is the design and it is not changed. It means that
with two pinned pages and the page tab open at the narrowest window with the sidebar widest, a pinned Transcripts tab
shows its icon only a little sooner than Logs did. The snap e2e that reads the strip with room
(`tests/e2e/sidebar-refresh.spec.ts`) held its column at 760px, which left 1.5px too little for the names with the new
word; it is 797px now, the room for the session tabs it had.

**Found by the CI run, not by the local one.** The first local sweep missed `tests/unit/main/logs2-actions.test.ts`
(the export folder's name) and `tests/unit/renderer/logs/log-empty-state.test.tsx` ("logging is off"); the rename's
tests are now found by what imports a changed file or names the old words, not by the plan's list.

**ADR-009.** Touches none of the ADR-009 paths (no IPC channel, preload, MCP server, PTY argument, credential code,
updater, `webPreferences` or runtime dependency). Display strings and tests only; the one main-process change is the
text of the hook feed's line and the export folder's name. No adversarial pass is owed. The live SSH matrix is not owed.

**Still to come in this lane.** PR 3 (the waiting part) and PR 4 (the animation and state) are not started here.
