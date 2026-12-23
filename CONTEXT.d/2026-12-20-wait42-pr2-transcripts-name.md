## 2026-12-20 -- The page called Logs is called Transcripts (2.1.3-beta.42, #824, PR 2 of 8)

The owner asked for the Logs page to carry the name of what it holds: conversations, not the app's own log. This PR
changes the words only. The waiting part with its animation is PR 3, and the logging process that can say it does not
answer, with its Restart and the list's build count, is PR 4, of the same lane of eight; neither is here.

**What reads Transcripts now.** The page, its tab, its row in the left rail, its button in a session's command bar
and the pane it opens, its group in Settings, its row in Services, its card in the Feature Guide, the tool bar's
menu entry, and every tip, tour line and guide paragraph that named it. The Settings switch reads **Indexing**, a
config's switch **Index transcripts**, the summaries **transcripts indexed** and **transcripts off**, and an off page
says **Indexing is off** with **Turn on**. The line drawn in an open conversation where a stretch was not indexed reads
**Not indexed while Indexing was off** for every row stored from now on; a row stored before keeps its old words, which
nothing compares (the page draws a row's own text). The hover path reads General, Transcripts, Indexing. The delete dialog is
**Delete old transcripts**, the export folder **Transcripts and the day**, and the hook's line says "full detail in
Transcripts". The consent prompt pointed at "Settings, Security", where the switch has not been since beta.40; it now
points at General, Transcripts.

The Services overlay draws the transcripts service's event log as written, so its lines read "transcripts worker forked,
ready, exited, stable", "indexing degraded (runs will not be recorded)", and its query errors "transcripts worker not
available" and "transcripts query timed out"; the class, the service id and the line codes keep their names. PR 4 of this
lane edits `log-supervisor.ts` next and meets these lines. The training screenshot tool clicks the page by its new name
(`scripts/capture-training-screenshots.ts`, with a test that reads it against the rail), and keeps the shot's file name
`step-logs.jpg`.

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
transcripts. The app has no Settings search, so that part of the issue is met by two things: the Settings group's heading
says **Logs before 2.1.3** on hover (the Section part takes one optional hover, drawn as nothing, and only this group
gives it; it is one element of the feature map, in a new Settings layer that holds only it), and the Feature Guide finds the page by either word. The hover path of the switch (General, Transcripts,
Indexing) holds no old word.

**The guard.** `tests/unit/architecture/transcripts-word.test.ts` reads the JSX text and the strings and templates that
are sentences (a space in them, or a capital letter first) in `src/renderer` and `src/shared`, and, of `src/main`, five files only (the hook's line, the export
folder's name, the not-indexed divider, the transcripts service's event log lines and query errors, which the Services overlay draws as written, and the handlers' error when there is no service at all), and README.md, PRIVACY.md and
docs/USER_GUIDE.md line by line, and fails on Logs, Log or Logging of conversations. What it does not read: a single
lower-case word in a string (an id), a class, a selector, a console line, a line that starts with its own [tag], and any
other text the main process writes for a screen. The app's own log is told apart by a fixed list of its phrases;
everything else is an ALLOWED entry with its reason, and an entry excuses only the word it covers, not one near it.
Open logs and Show log are entries of the files that own them (the menu words and the three guides that describe those
menus), not a pattern for every file. Entries: 52, and 52 at most, so a new one is a visible change. An entry that
matches nothing any more fails, so the list only shrinks. The first red run, before any text moved, found 174 places
that were not the app's own log. The same test pins the view, tool, pane, service, section and places ids, the settings keys, the channels and the
preload object that must not change; the card id is pinned in `transcripts-compat.test.ts`, and test ids, data-ux-id
values and file and component names are pinned by no test.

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
(`tests/e2e/sidebar-refresh.spec.ts`) held its column at 760px, where the three tabs and their gaps take 374px against
half the strip, 373.5px, so 0.5px too little for the names with the new word; it is 797px now, the room for the session
tabs it had.

**Found by the CI run, not by the local one.** The first local sweep missed `tests/unit/main/logs2-actions.test.ts`
(the export folder's name) and `tests/unit/renderer/logs/log-empty-state.test.tsx` ("logging is off"); the rename's
tests are now found by what imports a changed file or names the old words, not by the plan's list.

**ADR-009.** Touches none of the ADR-009 concerns (no IPC channel, preload, MCP server, PTY argument, credential code,
updater, `webPreferences` or runtime dependency). Display strings and tests only. The main-process changes are text and nothing
else: the hook feed's line, the export folder's name, the not-indexed divider's words for rows stored from now on
(`src/main/logging/transcripts-worker.ts`), and the transcripts service's event log lines and query errors
(`src/main/logging/log-supervisor.ts`), and the text of the two errors the handlers throw when there is no transcripts service
(`src/main/ipc/logs2-handlers.ts`: "transcripts service not running"). That last file is under `src/main/ipc`, which the
adversarial review's path table lists; the edit is the text of two thrown errors, with no channel, schema, validation or
handler logic touched, as with the export folder's name in `logs2-actions.ts`, so no pass is run for this beta and the
file is named here for the pre-stable one. The live SSH matrix is not owed.

**Still to come in this lane.** PR 3 (the waiting part, its animation and its places) and PR 4 (the process that does not
answer, its Restart and the list's build count) are not started here, nor are PR 5 to PR 8.
