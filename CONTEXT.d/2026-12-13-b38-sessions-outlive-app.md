## 2026-12-13 -- Sessions outlive the app (beta.38, crash recovery phase 3)

Crash recovery phase 3, in three PRs. PR 1 (merged) is the app keeping and
taking back. PR 2 (merged; the helper says so: the tray, its notice and the
keeper's version resource) is the section below it. PR 3 (the local helper
becomes the default, the tray's first notice and freeze detection) is the
last section. ADR-048 records the decision (046 and 047 are taken on the
other beta.38 branches).

### PR 1: the app keeps and takes back

What a user sees: on Windows, after a crash, or after the app is ended in Task
Manager, each assistant tab the session helper holds on this computer comes
back running at the next start, on its own account, with nothing asked. It is
the same CLI with the same conversation, not a resumed one. The Resume prompt
lists only the tabs whose session ended. Don't open ends no live session.

- **The record.** Each held agent session the app can take back has one file,
  `<helper root>/kept/<session>.json`, mode 0o600. It is the record format
  beta.37's update already wrote and read, plus `tab`: the tab entry exactly
  as the session save handed it over (noteSavedTabs). It is written once the
  launch succeeds (the driver's `launched`), then only when a fact changes:
  the conversation (first known, or new after /clear: the hook event that
  follows is the look), the account (a Switch account is a new launch), or
  the tab entry (a config change reaches it at the next session save). The
  write is async and atomic (atomic-write.ts atomicWriteFileDurable: a temp
  file, then a rename). The latest facts win, and two changes in one tick make
  one write. Nothing is written on the output path. It is removed on a close,
  on the session's end, on a quit, and when agents are switched off (it comes
  back when they are switched on again). A quit waits for a write in flight,
  so none is left half done once it settles. Only a session the app can take back
  has one: Windows, agents through the helper, a provider with a take-over,
  its tools served, not a run. The record stays after a take-over, so a second
  crash keeps the session again. A record of beta.37's shape (no `tab`) still
  reads.
- **The clock.** A tab's agent hold on Windows passes `--away 1800`
  (`AGENT_AWAY_SECS`, one named constant). Plain terminals, a run's hold, the
  helper's own default (120 s) elsewhere, and remote holders keep their
  clocks.
- **The crash start.** With the running mark present (the last run did not
  quit), every record whose holder still runs is kept for its tab and taken
  over as after an update: the same holder, no launch, the account checked.
  After a crash no 5-minute limit is armed (the limit stays for an update's
  start). Two starts in a row keep the sessions both times. The ones still
  ended, each with its reason logged and its tab offered resumed:
  - its holder is gone (the store has no record of it, or it cannot be
    reached: the restore notice reads it as stopped);
  - its provider has no take-over;
  - agent sessions do not go through the helper now (the route is off: the
    restore notice reads it as stopped, with the reason "Not kept");
  - it is not on Windows;
  - its tab is not among the saved tabs. This is judged only when the saved
    file reads. When the file is missing or does not read, the records decide,
    and session:load answers their tab entries (each read with
    migrateConfigToProviderShape, the conversation as its resume target);
  - the session load answered tabs without it (tabsLoaded), since a crash keep
    has no limit;
  - a normal quit came before (no running mark): a record left behind is
    ended;
  - it has no record (not keepable when it ran, or its record was not
    written): the sweep after the keeping logs one line for each such
    session, naming it, not only a count, and the restore notice reads it
    as stopped, with the reason "Not kept".
- **The window.** At the startup load, the renderer asks main which saved
  local agent tabs are kept (update:restoreOutcomes, an existing channel),
  an Ask Conductor tab too (its session is held and kept as any agent
  session's), each named `atStart`. Main answers `atStart` only after a run
  that did not quit, never right after an update, so a set an update saved
  with the Resume prompt unanswered (no Save sessions mark) is offered by the
  prompt with its 5-minute limit, as in beta.37. The kept tabs are named to
  main at once (tabsComingBack) and restored at the resume prompt's turn with
  nothing asked, each on its own account (the update's Save sessions path:
  afterUpdate). The Resume prompt lists only the rest; once it restores them,
  the tabs keep the saved order (restoreSessions' `order`). Don't open closes
  each declined local tab in main (pty:kill, as a closed tab), so a session
  main kept for a tab the prompt offered anyway (its answer at the load did
  not come) ends rather than waiting with no limit. The restore notice says
  how each tab came back in its existing states (kept, stopped): after the
  live restore, and after Resume when the load found a session ended before
  this start (stopped), so that session is said on screen once its tab is
  back. Its title after a crash drops "in update" ("1 session stopped").
- **Changelog line for the cut** (no entry on this branch: the aggregate
  already has the beta.38 entry; fold this into its changes): "On Windows,
  after a crash, or when the app is ended in Task Manager, each assistant tab
  the session helper holds on this computer comes back running at the next
  start, on its own account, with nothing asked: the same session, not a
  resumed one. A held session now waits 30 minutes for the app, not 2. A tab
  whose session ended in the meantime is offered in Resume, and the restore
  notice says it stopped once it is back."
- **The guard.** After kill -9 on macOS and Linux, with agent sessions
  through the helper off and on, each saved tab is offered in Resume and
  comes back on its own account (Paste e2e, `Run the crash resume check`;
  two tests, so the job's timeout rises by 4 minutes to 68 and 58).

A pre-existing fix in its own commit: **Don't open saved nothing of the tabs
open now.** It cleared the saved file whenever no detached remote was left,
even with tabs open (one launched while the prompt was up, or, from this PR, a
live tab restored before it). A crash from there brought nothing back.
`persistAfterDontOpen` (session-persistence.ts) saves the tabs open now, and
clears as before only when none is open. Red test:
session-persistence-crash-restore.test.ts, "Don't open saves the tabs open
now".

**Cost.** Measured in session-helper-launch-record.test.ts ("the cost of a
10-tab start"): a 10-tab start writes 10 records at the launches, 10 more when
the first session save hands the tab entries over, and 10 more when each
conversation is first known: 30 writes of about 0.5 to 2 KB each, then none.
A start whose save lands before the launches, or whose conversations are known
at the launch (a resume), writes fewer (down to 10 or 20). 1000 output chunks,
100 status lines and 100 hook events that change no fact write nothing. A
crash take-over rewrites a record only if a fact changed.

**Simpler design, and what was dropped.**
- The records are the kept-store files beta.37 already reads (keptRecordOf,
  readKeptStore). Dropped: a second record schema and folder.
- No new IPC channel: session:load and update:restoreOutcomes carry the
  answers. Dropped: a crash-outcomes channel.
- The renderer keeps the prompt's offer as the whole saved set and holds only
  the live ids. Dropped: a separate live-offer state, which would have
  touched the close, the update mark and the gate conditions.
- One notice title for a crash, cut from the update's ("1 session stopped",
  no "in update"). Dropped: a crash notice of its own.

**Remote and other systems.** Remote holders' argv, clock and kept list are
unchanged. On macOS and Linux no take-over is built, so the 30-minute clock is
not applied there and a crash offers each tab resumed, as before. This is the
named gap for "remote has the same abilities as local": the crash take-over
is Windows-local only in this PR.

**Tests.** New: session-helper-launch-record (19), session-helper-crash-keep
(19), session-persistence-crash-restore (15), the e2e crash-keepers.spec.ts
(3 Windows tests and 2 macOS and Linux tests). Changed:
session-helper-manager (6 new cases: `--away 1800` before `--detach`, none for
a plain terminal or a run, none on macOS or on Linux, and the guard that no
remote module reaches the local agent clock or records), session-helper-take-over, session-helper-update-keep,
session-helper-app-wiring (3 new cases for the load from records), the
other provider's hook hand-over test, update-handover-helper, app-lifecycle-wiring,
config-accounts-doors, beta35-release-copy, snap-e2e-job, paste-e2e-job,
the shared and main update-handover tests (`atStart`), update-handover-notice
(its pin of the restore's return).
Mutants, each red on a named test: the record written on every chunk (the
output case); the write after /clear dropped (the /clear case); 120 s kept
(the away case); sessions ended on a crash mark (every crash-keep case);
the 5-minute limit armed after a crash (the limit case); the records over a
saved file that reads (the app-wiring load case, and the crash-keep
saved-file case); a live tab restored through the prompt (the crash-restore
plan cases, and the app-lifecycle gate case).

**Fix round 1** (the independent review's findings, all fixed): an Ask
Conductor tab asked at the load; Don't open closing the declined tabs in
main; `atStart`, so only a crash start restores at once; the stopped state
said on screen after Resume; the sweep's line for each record-less session;
the ADR renumbered and the changelog entry moved here; the remote and
off-Windows guards; the e2e on both route states with each tab's account;
the saved order kept; a write an update overtook asked again; the take-over's
log line by its mark. Its first two CI runs failed on Linux after both crash
resume tests passed: Playwright's worker teardown ran past 30 s. The next
start now lives through its Resume long enough to start the vision browser
the app starts at boot, detached on this run's port, which keeps the app's
output open past the app (paste-unix.spec.ts met the same). Off Windows the
cleanup now closes the next start as closeIsolatedApp closes one, then sweeps
the run's leftovers as paste-unix.spec.ts does, and records them. The
10-tab cost case now waits for its ten writes rather than a flat 30 ms (one
was still in flight under a loaded local run).

**Fix round 2** (the recheck's findings). A held session that a start after
a crash ends by its own rule is now said on screen, not only in the log: the
route switched off since the crash, the record-less sweep, or any other
reason keptAtStart logs but the holder's end. Main answers its tab
`notKept` (session-helper/manager.ts), which goes over
update:restoreOutcomes as `stopped` with `reason: 'notKept'`; the load
counts it stopped, and once Resume brings its tab back the restore notice
lists it with the reason "Not kept" (the existing SSH reason word). A stop
whose holder ended keeps "Helper ended while app closed"; with both, the
reason line says each once ("Not kept · Helper ended while app closed").
Red first: 5 cases across session-helper-crash-keep (the route-off and the
record-less cases), the main and shared update-handover tests, and
update-handover-notice. This holds for a start after a crash only: right
after an update's mark the update notice keeps its beta.34 meaning and says
nothing of such a session (a holder that ended still reads stopped); fix
round 3 gates it (afterUpdateMark), with 3 update-path cases in
session-helper-crash-keep; a start after a kept mark counts as a crash start
(afterUpdateMark is set only by an update's mark).

**Open points.**
- Default taken, for the owner to confirm: after a crash the restore notice's
  title for a stopped session is "1 session stopped" (the update's title with
  "in update" cut); its reason line ("Helper ended while app closed") and
  rows are the update's, and a session the start ended by its own rule
  reads "Not kept" (fix round 2). Mockup of the notice:
  `.ccc-canvas/b38-crash-restore-notice.html`.
- A stopped session whose tab is declined with Don't open is not said on
  screen: the user chose not to reopen it, and the notice reads open tabs.
- For PR 3: off Windows the crash resume check's "route on" case runs with
  no helper binary (Paste e2e has no helper build step), so it tests the
  direct-launch fallback, not a held session; a held session after kill -9
  there is covered by unit tests only. When Paste e2e gains its helper build
  step (`cargo build --locked --release --bin aicc-helper`), the route-on
  case asserts that the session was held before the kill (a helper store
  record exists), then that the tab is offered and comes back on its own
  account.
- Done at the merge into the aggregate, in its own commit:
  `src/main/sessions/launch-bindings.ts` (takeOverKeptLaunch, line 519 at the
  merge; line 466 at PR 2's merge) worded the take-over's log line "took over the session the last
  update kept running" for every take-over, so a crash take-over said it
  too. It was left alone on this branch (another beta.38 lane edits that
  file). The line is now worded by the kept entry's `afterCrash` flag, which
  the session helper's take-over answer carries (kept-launches.ts
  KeptTakeOver), as the manager's own take-over line is
  (session-helper/manager.ts, "the last run held when it did not quit"); a
  unit case pins each wording (launch-bindings-take-over).
- **A Snap e2e start whose first Escape press is not answered: cause
  UNPROVEN.** Recorded so a repeat is read against it; no test was changed
  for it (no retry, no longer limit, no skip). CI run 49162577795 on
  940d3fe93, Snap e2e (windows-2025), artifact 16697396725
  (launch-stall-ccc-e2e-E0uovz.json): crash keepers test 1
  (crash-keepers.spec.ts:355, firstRun at :326, lines at 940d3fe93; in the
  beta.38 aggregate the test, now "nothing saved: ...", is at :514 and
  firstRun's launchIsolatedApp at :482, lines at 4c0cfd998; :560 and :528
  after the aggregate's crash resume fix below) stopped in launchIsolatedApp
  at step `escape unanswered`, "Escape 1 of 3: no answer in 10000 ms". Main
  answered in 13 ms (1 window: visible, not minimized, not focused), the
  renderer in 12 ms (page visible); 8 processes (the launcher, Electron's
  main and its children), electron.exe responding; main's log went on past the press (the press
  began about 21:03:07.66, the log's last line is at 21:03:12.782). Tests 2
  and 3 passed in the same run. The same step with the same readings was
  seen once before on this branch, with no session helper in the install:
  run 49146752215 on ebc3d7242, Snap e2e (windows-2025), artifact
  16690606593, hang-record.spec.ts:332 test 5 ("Escape 1 of 3"; main 13 ms,
  1 window visible, not focused; renderer 12 ms, page visible; the app's log
  says the session helper is not in this install). Before this lane: runs
  49049037190 and 48985535213 (Remote helper e2e, windows-x64;
  CONTEXT.d/2026-12-13-b37-start-stall-evidence.md), without these readings.
  What is known. The press is Playwright's keyboard.press, sent over the
  DevTools protocol to the page, not through Windows' input queue, and
  answered once the page acknowledges the key. "Not focused" names no
  candidate: every e2e start's window is shown inactive and off every
  display (E2E_HEADLESS=1 in isolated-env.ts; src/main/index.ts moves it to
  -10000,-10000, then showInactive), so no start's window is focused, and
  every other start's presses answer in that state. The helper's tray
  started 59 ms before the press (tray: started 7336 at 21:03:07.600), and
  crash keepers is the only Snap e2e spec with the helper beside the app;
  but the hang-record sighting had no helper and no tray, and tests 2 and 3
  each started a fresh tray and their presses answered, so the tray is not
  needed for the stall and is not shown to add to it. A press that answers
  records no time, so no baseline says how close a healthy start's tray
  came to its press.
- **Linux: a resume list that outlives a killed app** (not this lane's code,
  and no product change here: the fix is not one small change, and its
  mechanism is inferred, not measured). Paste e2e (ubuntu), run 49162577795,
  artifact paste-e2e-ubuntu-latest (16695504636), crash-keepers-readings.json:
  in both route states one `node <data>/resources/scripts/resume-picker.js
  --settings <data>/home/.claude/settings-crash-keepers-a.json --mcp-config
  ...` outlived the app (teardown-linux-route-off pid 6400,
  teardown-linux-route-on pid 7154), and the sweep took it. Tab A's alone,
  though the first run starts both tabs' resume lists (a restored local tab
  with no exact conversation opens one); none on macOS (the same run's
  paste-e2e-macos-latest). Its pid is below the vision browser's in both
  (6400 < 6409, 7154 < 7164): it started before the browser the first run
  starts at boot, which the next start reuses.
  The cause as far as proven. The picker waits in spawnSync on the CLI
  (scripts/resume-picker.js launchClaude), so it lives as long as the CLI,
  and both end when their terminal hangs up, which happens when the last
  copy of its PTY master closes. On Linux, node-pty 1.2.0-beta.15 (forkpty)
  marks descriptors close-on-exec only in its own child; the master in main
  gets O_NONBLOCK alone (pty.cc pty_nonblock), and libuv's Linux spawn
  closes no inherited descriptor. So the vision browser (vision-manager.ts:
  spawn, detached, stdio ignore) inherits the master of each PTY open when
  it starts, and keeps it open after the app is killed. Tab A, on screen,
  starts at Resume, before the browser; tab B when it is clicked, after
  (inferred from the pid order and which list is left; the browser's open
  descriptors were not read). On macOS libuv spawns with
  POSIX_SPAWN_CLOEXEC_DEFAULT, so nothing is inherited. The same holds for a
  real CLI: after a crash on Linux, a session started before the vision
  browser runs on, unseen, until that browser ends. Not fixed here: a beta.38
  lane fixes it (#791), after this lane merges. Fix directions: start the
  vision browser through a launcher that closes descriptors above 2, or set
  FD_CLOEXEC on node-pty's master in the parent (a dependency patch). The
  e2e sweep still takes the picker, by its data-folder command line, and
  the vision browser by its port; the CLI stand-in under it (`sleep 3600`)
  names no data folder and is not in the sweep's list.

### PR 2: the helper says so

Line numbers in this section, and in the PR 2 review fix round below, are
lines at 7bc3049e7 (the aggregate before PR 3). PR 3 moved helper/src/tray.rs,
helper/src/notice.rs and src/main/session-helper/manager.ts, so in the merged
tree those numbers no longer point at what they name (RED_WITHIN, for one, is
tray.rs :181 at 4c0cfd998, and tray.rs :227 is PR 3's FIRST_TITLE there);
read them at 7bc3049e7. build.rs, version_info.rs, Cargo.toml, .gitignore and
training-steps.ts did not move.

Branch `feat/b38-sessions-outlive-tray`, on the aggregate after PR 1. What a
user sees, on Windows, with either session helper setting on:

- **The tray icon runs on the keepers' own clock.** A tab's held agent
  session waits 30 minutes for the app (PR 1), and the icon now says so:
  grey before its first reading; green while the app runs and answers;
  amber while sessions are held and the app is closed, crashed, ended in
  Task Manager or not answering; red once the first held session ends within
  5 minutes. The tip reads "AI Code Conductor closed. 5 sessions held, 27
  minutes left." and the menu's header "5 sessions held · 27 min left".
  Nothing says that opening the app ends them any more ("or when it opens",
  "until it opens" and "opening ends them" are gone): its next start takes
  them back. helper/src/tray.rs: RED_WITHIN :154, the light :440, the tip
  :452, minutes_text :405. The mark beside the store now says how the app
  went (`Went` :227, `went` :255: no mark is a quit, "update" an update,
  anything else, a mark that does not read included, a crash), for the
  notice. A look that comes `SLEPT` (60 s, :157) or more after it was due
  came after a sleep (`slept` :415): a silence under way counts again from
  then (`Silence::restart` :550, the loop :1687), and a look held up by the
  menu or its dialog is not taken for one (:1738).
- **The notice.** One window of the tray process's own (helper/src/notice.rs),
  as the approved design (helper tray v1) shows it: Windows' own title bar
  with the product's name and the tray's icon, the amber tile, "AI Code
  Conductor closed", "5 sessions are still running. They wait 27 minutes
  for the app, then end.", Open app (#0B5CBF, white) and Close, each 122 by
  34; a 446 by 186 client area with 16 and 12 px padding, every length
  scaled for the display (`layout` :127, `scaled` :103), at the lower right
  of the primary display's work area (`place` :147). It never takes the
  keyboard (WS_EX_NOACTIVATE and topmost :337, MA_NOACTIVATE :859 and :948,
  SW_SHOWNOACTIVATE :1103; its buttons are drawn in a class of their own,
  :946, because a standard button sets its own focus when pressed), follows
  high contrast (:415) and the display's scale (WM_DPICHANGED :898), and
  changes its words in place. When it comes up (`Rules` :229): one notice a
  closure and one a stall; none after a clean quit; none during an update's
  own restart unless the app is still gone 2 minutes later (UPDATE_QUIET
  :78, :262); none for a stall first seen at a look after a sleep; none with
  nothing held. It goes by itself when the app is back or nothing is held;
  Close hides it until the next closure or stall (`close` :271); Open app
  starts the app as the menu's Open does (tray.rs :1658). The tray reads it
  at the looks it already makes (:1700) and drops it before the icons it
  shows (:1774).
- **The version resource.** aicc-helper.exe now names itself in Task Manager
  and a file's Properties: FileDescription "AI Code Conductor session
  keeper", ProductName the product's, FileVersion and ProductVersion the
  helper's (0.4.0; the fix round below took the app's version out); no
  company or copyright line. helper/build.rs,
  std only, reads ../package.json (at most 1 MiB, :33) for
  `build.productName`, hands the name to the crate (:46;
  tray.rs PRODUCT :142 and OPEN_ITEM :144 are the build's now) and, for a
  Windows MSVC target, writes the .res file (an empty entry, then
  RT_VERSION) and links it into the aicc-helper program alone (:56).
  helper/src/version_info.rs makes the bytes (`version_info` :113,
  `res_file` :155) and falls back to the name today (:22). Cargo.toml :33.
  No crate, no resource compiler.
- **Services.** The approved v4 panel already lists this computer's keepers
  on the helper's row (ConductorServicesPanel.tsx usageNames, from
  `status.sessions`), one row a held session with no tab included; PR 2
  adds a guard test (services-usage.test.tsx, "this computer's keepers")
  and changes nothing on screen. The test is green at the base too: an
  honest guard, not a red-first fix.
- **What it says elsewhere.** app-knowledge: Reopening after a crash says a
  held tab comes back on its running session; the Machines section says such
  a session outlives a crash on Windows, gives the tray's states on the
  30-minute clock and a paragraph for the notice (end the app alone in Task
  Manager, not its session keepers); Known issues has one entry for what
  still ends a held session (30 minutes closed, End all sessions, a normal
  quit or closing its tab, ending its keeper, a restart or sign-out) and
  what to do (open the app within the 30 minutes: Open app, the menu or the
  Start menu). Two tips (the tray tip rewritten, the sessions tip's crash
  sentence), the user guide's tray section with the notice, and the header
  of scripts/export-tray-icons.mjs. One out-of-list edit the change needs:
  tests/unit/renderer/beta37-release-copy.test.ts pinned the tray's
  `OPEN_ITEM` literal; it now pins the build's name.

Changelog line for the cut (not in changelog.ts on this branch): "On
Windows, with the session helper on, the tray icon now counts down the 30
minutes a held session waits for the app after a crash and turns red in the
last 5; a small notice says once when the app closes or stops answering,
with Open app, and Task Manager names each keeper AI Code Conductor session
keeper." (Name both agent kinds in the real line.)

Defaults taken while the owner is away:
- The stall form is the same window: "AI Code Conductor is not responding",
  "5 sessions are still running. End only AI Code Conductor.", Close only.
- The notice stays silent through an update's own restart for 2 minutes.
- The title bar's icon was the tray's current one (the key with its
  state's mark); the fix round below made it the bare key, as the approved
  page shows it.
- Open app hides the notice, as Close does; with no program named by the
  app, Open app is greyed, as the menu's Open is.
- Red starts at 300 s left; the text rounds down, so "5 min left" reads
  amber from 360 s down to just over 300 s.
- A look 60 s or more late is a sleep; the notice sits on the primary
  display.

Follow-up mockups (no canvas review: they follow an approved design), in the
lane worktree, ignored by git (.gitignore:90), made from the approved helper
tray v1 page with the real strings and the real amber icon:
`.ccc-canvas/b38-notice-stall.html` (written before the window) and
`.ccc-canvas/b38-notice-closed.html`. The Windows Helper job writes PNGs of
the real window, when its desktop lets the screen be read, into the
helper-windows artifact (notice-closed.png, notice-stall.png).

Cost: while the app is closed the tray wakes about 13 times a minute, before
and after (a look every CLOSED_LOOK, 5 s, and one at each minute's edge;
next_look did not change); the notice reads at those looks and adds no
timer. A closure now lasts up to 30 minutes, not the keepers' old two, so
one closure costs up to about 390 wakes where it cost about 26; the tray
ends with the last held session, as before. While the app runs and
answers there is no timed wake, before and after; a stall adds the one wake
at SETTLE it had. The window costs nothing until the first notice; then one
hidden window, two static controls, two buttons, four fonts and a brush.

Owner steps to see it (a Windows PC, the agent sessions setting on):
1. Open two agent tabs, then end AI Code Conductor in Task Manager (the app
   alone, not its session keeper entries).
2. The icon turns amber; its tip says 2 sessions held, 29 minutes left; the
   notice comes up at the lower right without taking the keyboard from the
   window you type in.
3. Close hides it, and it stays hidden for that closure.
4. Open app on it (or the menu's Open) starts the app; the tabs come back on
   the same sessions and the notice goes.
5. Task Manager, Details, Description: "AI Code Conductor session keeper";
   the file's Properties, Details: the product name and both versions.
6. High contrast on: the notice takes the theme's colours.
7. Optional: leave the app closed until 5 minutes are left: the icon turns
   red.

### ADR-009 note (PR 2)

Betas skip the adversarial pass (owner rule); one round is due before stable.
- A new top-level Win32 window in the tray process. It reads nothing from
  another process. Like every window it takes a posted WM_COMMAND from any
  program on the same desktop: a posted Open starts only the program the
  app named with `--open` at the tray's start (the existing open_app: the
  user's own environment, nothing inherited), and a posted Close only hides
  it. The tray's hidden window already takes posts the same way.
- helper/build.rs is the crate's first build script: build-time code, std
  only, no dependency, no network, no program run. It reads ../package.json
  bounded to 1 MiB, checks the name (one plain line, 64 characters at most,
  no control character) before it reaches rustc-env, writes one .res file
  into OUT_DIR, and adds one link argument for the aicc-helper program. The
  threat model's 3.10 lists build scripts for dependencies; the pre-stable
  round should add the crate's own.
- No new IPC channel, no preload change, no new dependency (Cargo.lock
  unchanged), no new DLL import (user32 and gdi32 stay delay-loaded; nothing
  of shcore), no PTY argv change, nothing in the SSH blast radius.

Open points (PR 2):
- Done in PR 3. src/renderer/components/SettingsPage.tsx:622 (PR 3's file)
  still said such a session does not survive a crash yet, and gave an agent
  session the two-minute update window. (training-steps.ts:715, the tour's
  pro tip, is fixed in the fix round below.) PR 3 replaced the row's line:
  "On by default. On Windows: kept 30 minutes after a crash or an update.
  Quitting ends them."
- Done in PR 3. README.md (the Machines and session helper paragraph) said
  Claude Code and Codex sessions through the helper "do not survive a crash
  yet", which PR 1 and PR 2 contradict on Windows. PR 3 rewrote it: on by
  default from 2.1.3-beta.38, kept 30 minutes after a crash on Windows and
  taken back by the next start, and on macOS and Linux each tab resumes its
  conversation. Its tray states were made true to PR 2 at the merge into
  the aggregate.
- scripts/ci/helper-scope.mjs: a change to package.json alone (a rename)
  does not run the Helper job; a release build still embeds the right name.
- The buttons are drawn here, so a screen reader reads them by name, not as
  buttons; the window takes no focus, so the keyboard reaches Open through
  the tray's menu. (A known issue since the fix round.)
- helper/src/relay.rs UPDATING still names the product as a literal.

### PR 2 review fix round

An independent review of PR 2 returned ten findings; each is fixed here,
new commits on top, none amended. Rust has no toolchain on this PC, so the
Windows Helper job is the helper's only compile and test. Lines at
7bc3049e7, as in PR 2 above.

1. (MAJOR) An update's window for an agent session. app-knowledge said two
   minutes; since PR 1 a tab's agent hold on Windows gets --away 1800
   (manager.ts AGENT_AWAY_SECS :744, :1833). K1, the known-issues update
   entry and the update tip now say 30 minutes, and two minutes only for a
   session a version before 2.1.3-beta.38 started; beta28-release-copy.test.ts
   pinned the retired sentence and now pins the new one (out of the list
   for that reason). SettingsPage.tsx:622 said the same and was PR 3's
   file (done in PR 3).
2. A sleep while the app answered. No look is due then, so no look came
   late and the stall after the wake gave a notice. The tray's hidden
   window notes Windows' resume broadcast (tray.rs WM_POWERBROADCAST
   :1221), and a stall that begins within WOKE_QUIET (:163, 80 s: the
   holders' 60 s idle time, SETTLE and one closed look) of it is the
   sleep's (`woke` :422, the loop :1691).
3. Runs in the reading. The tray counts only the agent holds the app comes
   back for (`counted` :298): a clock over RED_WITHIN, or none. Insights'
   report holds on the helper's two-minute default, and the next start
   ends it; counted, it turned the light red at once. The reading, End all
   (:1717) and the --end answer use it. A session that a version before
   2.1.3-beta.38 started (two minutes) is not counted either.
4. The keeper's version. ProductVersion was the app's package.json version,
   so aicc-helper.exe's bytes changed at every app bump though the helper
   did not, and the app keys its copy by version and hash (install.ts
   versionFolderName). Both versions are the helper's own (build.rs :45).
5. The notice set its words at every look (it compared `Says`, whose time
   left differs each look). It compares what it shows (notice.rs `Words`
   :199, the window :1083).
6. The title bar's icon. It is the bare key (`KEY_ICON` :81,
   helper/assets/tray/key.ico, drawn by scripts/export-tray-icons.mjs
   --only key from the approved notice's own key, shift-key-small.svg, at
   all seven sizes; the four light ICOs are unchanged; tray.rs :1603).
7. The tour's pro tip and its two Machines lines said a session does not
   survive a crash on any system; they now say what PR 2 does (Windows
   waits 30 minutes, macOS and Linux end it). training-steps.ts is out of
   the list for that reason.
8. The known issue of what ends a held session adds the session helper
   setting switched off before the app went.
9. A dragged notice snapped back at a scale or setting change. The notice
   does not move: its title bar answers WM_NCHITTEST as a border (:885) and
   the system menu's Move is refused (:894).
10. Screen readers read the drawn buttons as named items, not buttons.
    Recorded in Known issues with the way round (the tray menu from the
    keyboard: Windows key+B); a real button role (WM_GETOBJECT) is left for
    the pre-stable round.

Defaults taken while the owner is away (fix round): the tray counts only a
hold whose clock is over 5 minutes; the notice's title bar shows the bare
key; the notice stays where it was put; the reader limit is a known issue;
a real hang that begins within 80 s of a wake gives no notice at all (the
icon still turns amber); at a normal quit with only an Insights run held,
the tray ends.

Changelog line for the cut, added to PR 2's: on Windows, with the session
helper on, an agent session now waits 30 minutes through an app update,
not two (name both agent kinds in the real line).

### ADR-009 note (PR 2 fix round)

- The tray's hidden window takes one more message, WM_POWERBROADCAST: it
  notes the time of a resume and hands the message on. Any program on the
  desktop can send it; the most it does is that a stall that begins within
  80 s of it gives no notice for as long as it lasts (notice.rs
  `Rules::look`); the icon still turns amber.
- The notice answers WM_NCHITTEST and WM_SYSCOMMAND (SC_MOVE) itself:
  Windows' own answer, with a caption read as a border, and a refused move.
- One new embedded asset, key.ico (seven PNG frames), made by the export
  script with Playwright's headless Chromium from the approved mockup's
  embedded key (its copy of shift-key-small.svg, saved as a scratch kit),
  not from the brand kit itself; it is to be re-exported from the brand kit
  with --only key if the owner wants that.
- helper/build.rs reads no version from package.json any more: one input
  fewer.
- No new IPC channel, no preload change, no new dependency (Cargo.lock
  unchanged), no new DLL import, no PTY argv change, nothing in the SSH
  blast radius.

### PR 3: the local helper becomes the default

Branch feat/b38-local-helper-default, on 7bc3049e7 (PR 1 and PR 2 merged).

**The local default.** Claude Code and Codex sessions on this computer start
through the session helper by default, for new installs and upgraders.
- settingsStore.ts:573 `agentSessionsThroughHelper: true` in the defaults.
  migrateAgentHelperDefaultOn (:628) is modelled on migrateGpuDefaultOn: a
  saved value with no guard `agentHelperDefaultOnMigrated` (:393) becomes on
  once, and the guard is saved in the same write (chained in hydrate at
  :751). An off chosen after that stays off.
- Main reads the same thing (app-wiring.ts:53 agentSessionsThroughHelperIn).
  Absent reads on, and so does a file with no such key or a saved false
  with no guard. Only a false with the guard reads off (guard name at :36).
  An unreadable settings file reads agents on (:67). Plain terminals keep
  their own default (off). Sessions already running keep their route.
- The Settings row (SettingsPage.tsx:616, :622): the box reads absent as on,
  and its line is "On by default. On Windows: kept 30 minutes after a crash
  or an update. Quitting ends them." It replaces the preview paragraph, which
  still gave two minutes and "does not survive a crash yet". README:83 says
  the same.
- e2e: every seed that relied on off by default sets it off by name
  (seedCleanConfig and the four from-scratch seeds). crash-keepers.spec.ts
  runs with nothing saved: on Windows the first test (Snap e2e) now seeds
  nothing and checks each session is in a keeper; on macOS and Linux the
  Paste e2e loop runs off, on and nothing saved, and with nothing saved it
  checks each tab's session that starts is in a holder of the helper's
  store. Kept records are Windows-only (manager.ts recordable). On a Mac
  only the primary account starts a Claude session (account-profiles.ts
  MAC_NON_PRIMARY_REFUSAL), so there tab A is held and tab B is refused by
  that rule, as in every route. The Paste e2e job builds
  the helper (three steps after the paste runs, limited to its two runners;
  timeouts 80 and 70).

**The tray's first notice** (helper/src/tray.rs). A tray started with
`--agents` (manager.ts:1530, while agent sessions go through the helper)
shows one notification from its icon once Windows has added it: at the
first add, or a later one after Explorer starts (:1893, and the loop's
re-add):
"Sessions are kept here" (:227), "If {PRODUCT} crashes or updates, your
sessions keep running for 30 minutes. Quitting ends them." (:386). It is
NIF_INFO with NIIF_USER (the key, small, no large icon), NIIF_NOSOUND and
NIIF_RESPECT_QUIET_TIME (:1010, tell_first :1425). Once Windows takes it,
the tray leaves the mark `.told` in the store (:225, :396), so it shows once
per Windows user and store. Nothing is written in the resources folder. The
lifecycle the notice promises is tested app-side
(session-helper-tray.test.ts): a normal quit ends the held session and then
asks the tray to end; an update keeps the session and asks nothing, with the
mark saying "update"; a crash leaves the mark and the session, and the
session's hold carries `--away 1800`. The tray's own side (it stays while a
counted session is held, ends when none is) was proved in PR 2.

**Freeze detection.**
- The tray (helper/src/tray.rs). Every WINDOW_LOOK (5 s, :217), only while
  the app process runs (probe_at, :1904), it asks the app's top-level window
  with SendMessageTimeoutW, WM_NULL and SMTO_ABORTIFHUNG, waiting at most
  ANSWER_WAIT (1 s, :222; window_answers :1501). The window it asks is the
  first visible one with no owner (app_window :1473), then the same window
  for as long as it is the app's (window_of :1484): Windows hides a hung
  window behind its ghost. It is hung (Hang :340) once an unbroken run of
  misses spans HUNG_AFTER (5 s, :220): a miss is one ask not answered within
  ANSWER_WAIT, so the first miss and the next one 5 s on, with no ask
  answered between them, make it hung. The tray sees only its own asks, so
  two stalls that each outlast one ask's wait, 5 s apart, count; the doc
  said "unanswered for HUNG_AFTER" and now says what this does (review fix
  round: kept as built, doc made exact, no behaviour change; the other fix
  offered, counting a second miss only when the call returns at once under
  SMTO_ABORTIFHUNG, would add a Windows call and move the notice's timing,
  which cannot be tried on this PC).
- The renderer. Main tells the tray through the running mark
  (`"window":"unresponsive"`, manager.ts:3729, noteWindowStall :3746). It is
  fed by the beta.34 watch's one span listener (index.ts:1404,
  app-wiring.ts:267). Why the mark and not the helper connection: the tray
  already reads it, it needs no IPC and no process, and it works with no
  session held, when the app has no connection to the helper. Only that
  app pid's mark counts (page_stalled_of :324). Main writes it only on a
  mark this run wrote (markOwn :1077), never during a quit, and only on
  Windows.
- Either signal turns on the stall form (with_stall :378, used at :1987);
  both clearing ends it. Neither counts while the mark says "update"
  (app_stalled :333). The WOKE_QUIET rule stands, and a sleep restarts a
  miss under way.

**Stall words** (helper/src/notice.rs). Under "{PRODUCT} is not
responding": "Your {N} sessions are safe. Give it a minute before ending
it." (STALL_ASK :157), or with none held "Give it a minute before ending
it." (:185). Close only. The stall form now shows with none held (:276),
since the app's own stall needs no session. Updated to match:
app-knowledge.ts (the agent default; the TRAY and NOTICE paragraphs),
tips-library.ts (the Machines tip and the tray tip), USER_GUIDE.md's tray
section and README's tray sentence. The guided tour does not quote the old
words, so it is unchanged.

**The told mark's clean-up.** A store holding only `.told` and the lock is
bare (manager.ts:4294) and goes at a start with both settings off (:4333).
The uninstaller deletes it by name (installer.nsh:3009).

**Defaults taken** (owner away):
- The stall form is the same window, title "{PRODUCT} is not responding",
  Close only.
- An update's restart stays silent unless the app is still gone 2 minutes
  later (notice.rs UPDATE_QUIET, unchanged).
- The first notice waits for a tray start with `--agents`. A tray handed a
  later app (same store, HAND) carries no flag, so a user who turns the
  route on mid-run is told at the next tray start.
- An unreadable settings file (it is there and does not parse, or the read
  fails, or the wiring's read throws) reads the agent route on for that
  start (app-wiring.ts:53 and the catch in routing(), :67), as the window,
  which hydrates the defaults, reads it. Before this lane that read off. It
  lasts one start: the next readable file decides, and a user's off (saved
  with its guard) comes back. Pinned by two cases in
  agent-helper-default-main.test.ts.
- The Settings row's "kept 30 minutes after a crash or an update" and the
  first notice's "If ... crashes or updates, your sessions keep running for
  30 minutes" are true for Save sessions on the update dialog, and for an
  update that shows no dialog. "Close sessions" on that dialog ends them
  (app-wiring.ts:304, releaseForUpdate(null)), as does a quit, which both
  sentences already say ("Quitting ends them."). The words are defaults for
  the owner to read in the beta; they were not lengthened to carry the
  Close sessions case.

**Cost.** Wake-ups of the tray per minute:
- While the app runs and answers: before, 0 timed wakes (event-driven);
  after, 12 (one per WINDOW_LOOK). Each one is an EnumWindows only until the
  window is found, then an IsWindow, one SendMessageTimeoutW (WM_NULL;
  under a millisecond when answered) and one read of the mark (4 KiB at
  most). No store read unless the stall state changes.
- While the app is closed: 12 per minute (CLOSED_LOOK), unchanged.
- While the app hangs: the same 12; each ask waits at most 1 s, and none
  once Windows counts the window as hung.

**Mockup** (not tracked: `.ccc-canvas/` is gitignored):
`.ccc-canvas/stall-notice/index.html` in the worktree. It is the approved
helper tray v1 notice with the real strings: "AI Code Conductor is not
responding", "Your 5 sessions are safe. Give it a minute before ending it.",
Close only.

**Out of this lane:** the request relayed during this lane, that model and
effort selection and harness configs get one consistent look (Codex asks
its reasoning level as a second question after the model, and the effort
does not show on its tab), is not in this PR. It is open for the owner.

**Open points (PR 3).**
1. The image paste known issue now reaches everyone with the default on: an
   owner step below, decided at the cut.
2. Hang's false positive, a beta.38 follow-up. The tray calls the app's
   window hung once an unbroken run of misses spans HUNG_AFTER (5 s), and a
   miss is one ask not answered within ANSWER_WAIT (1 s), so two window
   stalls of about 1 s each, 5 s apart, read as hung (Freeze detection,
   above). The follow-up: the tray calls a window hung only when Windows
   itself does (SendMessageTimeoutW under SMTO_ABORTIFHUNG returning at
   once, not after its wait), or after misses spanning at least 10 s. It is
   Rust in helper/src/tray.rs, so it is built and tested in CI's Helper
   jobs; it was not changed at the merge into the aggregate (no Rust
   toolchain on the merging PC).
   DONE in beta.38 (SMF38, 2026-12-14-b38-paste-held-and-hang.md): the rule
   is the pure `hang_verdict` (HUNG_AFTER 10 s; Windows' own word through
   `ask_of`), red first in CI's Helper jobs, then green.

**Changelog lines for the cut** (folded into the aggregate's 2.1.3-beta.38
entry at the merge, one line each, naming Claude Code and Codex; the text
there is the shipped one, these were the lane's drafts):
- PR 1: "On Windows, after a crash, or when the app is ended in Task
  Manager, each assistant tab the session helper holds on this computer
  comes back running at the next start, on its own account, with nothing
  asked: the same session, not a resumed one. A held session now waits 30
  minutes for the app, not 2. A tab whose session ended in the meantime is
  offered in Resume, and the restore notice says it stopped once it is
  back."
- PR 2: "On Windows, with the session helper on, the tray icon now counts
  down the 30 minutes a held session waits for the app after a crash and
  turns red in the last 5; a small notice says once when the app closes or
  stops answering, with Open app, and Task Manager names each keeper AI
  Code Conductor session keeper. An agent session now waits 30 minutes
  through an app update, not two."
- PR 3: "Assistant sessions on this computer now start through the session
  helper by default, for new installs and on update (Settings, General
  turns it off, and an off stays off). The first time, one quiet Windows
  notification from the tray says your sessions are kept there. The tray
  turns amber when the app's window or page stops answering, and the
  notice says your sessions are safe. A pasted picture can still fail to show
  as [Image #1] in a Claude Code tab the session helper holds; Known issues
  has the workaround, and it now applies to everyone, not only those who
  opted in."

**Owner steps:**
- [ ] Read the stall mockup (`.ccc-canvas/stall-notice/index.html`): the
  approved notice with the new words, Close only.
- [x] Merge PR 3 into the beta.38 aggregate once its latest dispatched CI run
  is green (Helper, Snap e2e, Paste e2e readings, Windows tests, installer):
  merged on the review fix round's tip, 3a037afb1, whose run 49244159714
  was green (40 jobs).
- [ ] On the released beta: update from beta.37 with the agent route off
  (the old default) and see it on after the update; turn it off and see it
  stay off after the next update.
- [ ] On the released beta: see the first notice once (Windows 11, focus
  assist off), and not again at the next start.
- [x] Fold the three changelog lines above into the beta.38 entry (done at
  the merge into the aggregate).
- [ ] At the cut, run the user-facing surface sweep.
- [ ] Read the image paste known issue (app-knowledge.ts, "Image paste: in a
  Claude Code tab the session helper holds ... on by default"): with the
  default on, a pasted picture that fails to show as [Image #1] in a held
  Claude Code tab now reaches every user on Windows, macOS and Linux, not
  only those who opted in. Decide at the cut whether that issue should hold
  the default (this lane did not change it; the entry already says "on by
  default").
- [ ] The pre-stable adversarial round covers the paths below.

### PR 3 CI round 1

Run 49228354000. Rust compiled on every runner. Four jobs were red:
- Paste e2e (macOS, Ubuntu): the nothing-saved test waited for kept
  records, which are Windows-only. It now waits for each tab's holder in
  the store. On macOS tab B's session reached no holder in 60 s, and no
  helper line named it. The failure dump now carries every app log line
  naming either tab, so a repeat says which way B started.
- Helper (windows-11-arm): the told-mark process test asked for the mark
  whenever a taskbar is there. Windows did not take the notice there (quiet
  time holds it back in a fresh user session's first hour). The test now
  asks for no mark without a taskbar, an empty plain file when there is
  one, and none without `--agents`. The tray also tries the notice again
  when its icon is added later (Explorer starting), not only at its first
  show.
- Snap e2e: window-motion.spec.ts failed at launch ("escape unanswered":
  keys did not reach the page). Not this lane: that app runs with the
  helper off (seedCleanConfig names it off), no tray was up, and the same
  step passed on three other branches' runs today. The crash keepers step,
  with the nothing-saved Windows test, passed.

### PR 3 CI round 2

Run 49231427467: 39 jobs green, one red. Snap e2e passed, window motion
included, which supports the round 1 reading of that stall as unrelated.
All six Helper jobs passed, the told-mark process test and the notice
retry included. Paste e2e on Ubuntu passed with both tabs held.

Paste e2e on macOS was red, and the round 1 dump now named the cause. Tab
B's start was refused by the Mac's own rule: "On a Mac, only your normal
Claude sign-in can be used, so this account cannot start it". Tab B runs
on the second account, so it starts no session on a Mac in any route, and
no route can hold it. On a Mac the check now asks for tab A's holder,
checks tab B has none, and checks the refusal by that rule.

### PR 3 CI round 3

Run 49234060875: the same 39 jobs green, Paste e2e on macOS red. Its check
for tab B's refusal ran as soon as tab A was held, and tab B starts a
moment later, so the line was not in the log yet. The check now waits up
to 30 s for that refusal, then checks tab B has no holder.

### PR 3 CI round 4

Run 49236809127 (head 147add39d, attempt 1): 39 jobs green, one red. Snap
e2e (windows-2025), step "Run the hang record check", test "a quit with a
drive that does not answer" (hang-record.spec.ts:332): the quit ended by
itself in 164 ms (its reading: quit-one-stuck, endedByItself true) but
`[freeze] a drive does not answer at the quit` was not in app.log
(quit-guard-line []), so `expect(said).toHaveLength(1)` failed at :378. Not
this lane: that app runs with the helper off (seedCleanConfig names it off),
with no tray and no session; it never touches the window-span listener this
lane moved; the same step passed in rounds 1, 2 and 3 on this branch (read
from the runs' step results), and the crash keepers step and every other
Snap e2e step passed in the same job. The reading is that a 164 ms quit left the
guard's line unwritten (the quit ended before app.log took it); it is the
freeze-tracking lane's test to harden, not fixed here. It was not re-run.

### PR 3 review fix round

An independent review of the build found no BLOCKER or MAJOR. Each finding,
and what this round did:
- The last run was not green and the fragment did not say so: this section
  and round 4 above. A new dispatch on this round's tip stands in for the
  red run (named in the return).
- The default's known issue reaches everyone: an owner step, and the PR 3
  changelog line says so. No code change.
- Three stale tray.rs line references in this fragment: fixed (:1893, :1904,
  :1987). Every comment edit this round keeps each file's line count, so no
  other reference moved.
- Four stale comments: the tray usage line in helper/src/main.rs (now has
  [--agents]); amber's meaning in scripts/export-tray-icons.mjs and in the
  tray.rs module doc (it also means the app's window or page does not
  answer); the first-notice paragraph in tray.rs that ran into the sleep
  paragraph; manager.ts's header (the agent route is on since beta.38, and a
  crash keeps a Windows session).
- Two tests proved less than their names: the app-side crash case now says
  what it reads (the run's own mark, and a hold with `--away 1800`; it goes
  red under AGENT_AWAY_SECS = 120) and no longer asserts "not ended" and "no
  --end", which could not go red because a crash runs nothing in the test's
  process (the keep itself is session-helper-crash-keep.test.ts's and
  helper/tests/tray.rs's). The tray process test is renamed to what it
  checks (an empty told mark only where Windows took the notice, none
  without --agents), and a second process test checks that a store with the
  mark already there keeps it byte for byte and untouched through a start
  with --agents (no truncation, no re-creation). That a told store is not
  told again is first_notice_due's rule (tests/tray.rs), since a
  notification cannot be read back in a process test. The Rust ones run in
  CI only (no Rust toolchain on this PC).
- The two sentences about "kept 30 minutes after a crash or an update" and
  the unreadable settings file: Defaults taken above, the second pinned by
  two new main cases (red when an unreadable or throwing read reads off).
- Hang's wording: made exact (above), no behaviour change.
- ADR-048 records only PR 1: an "Amendment: PR 3" section now holds the
  three decisions (the default and its one guard, the mark's window field as
  the renderer-to-tray signal, the .told mark).

### PR 3 merge: the aggregate's crash resume check

CI run 49250343793 on the aggregate after the PR 3 merge (4c0cfd998) was
red on Paste e2e, ubuntu-latest and macos-latest, at one soft check of the
crash resume check: "every resume list, and the CLI under it, ended within
10 s of the kill" (crash-keepers.spec.ts:686 at 4c0cfd998). The route off
passed; the route on and nothing saved each failed it alone (Linux: both
pickers and both `sleep 3600` stand-ins still ran; macOS: tab A's). The two
sides of the merge disagreed: #791's 10 s check was measured when the job
built no helper, so the route on fell back to a direct launch; the job now
builds the helper, and off Windows a holder keeps its session for
store::DEFAULT_AWAY_SECS (120 s) by design (manager.ts gives AGENT_AWAY_SECS
on Windows alone). The fix, in the test: the 10 s check holds for the route
off alone; with the route on or nothing saved, each list still running 10 s
after the kill must run under a holder of this run's store (its parent
chain, from the same process look, reaches `aicc-helper hold --store
<data>/helper/store`), so a list the app itself leaks still fails, and each
one's holder is recorded (`holderOfEachLeft` in `resume-lists-<tag>`). The
teardown's sweep check stays in all three routes. paste-e2e-job.test.ts pins
it, red first against 4c0cfd998.

### ADR-009 note (PR 3)

Betas skip the adversarial pass (owner rule); one round is due before
stable. Security-sensitive paths PR 3 touches:
- Default-on keepers: agent sessions on this computer now start inside a
  detached holder by default, so after a crash they keep running for 30
  minutes (PR 1's AGENT_AWAY_SECS) on Windows for every user, not only those
  who opted in. Off Windows the holder keeps the session, a resume list
  included, for 120 s (store::DEFAULT_AWAY_SECS) after a crash or kill, for
  every user now that the default is on; #791's close-with-the-app holds
  only for sessions the app itself runs (the aggregate's CI run
  49250343793 shows it: on Linux and macOS each resume list of the route on
  and of nothing saved still ran 10 s after the kill).
  The guard and the main read are in settingsStore.ts and app-wiring.ts.
  An unreadable settings file reads the route on for that start, a default
  the window shares (see Defaults taken); the next readable file decides.
- Tray command line: one more flag, `--agents`, a constant the app adds when
  the route is on. No value is taken from input. parse refuses it twice and
  with `--end`.
- New Win32 calls in the tray: EnumWindows (with a callback, its lparam a
  stack struct that outlives the call), GetWindow(GW_OWNER),
  IsWindowVisible, IsWindow, GetWindowThreadProcessId, SendMessageTimeoutW
  (WM_NULL, SMTO_ABORTIFHUNG, 1 s) to a window of the app's own pid, and
  Shell_NotifyIconW NIM_MODIFY with NIF_INFO. Each unsafe block has its own
  SAFETY note (tests/unsafe_notes.rs). No new DLL import, no new dependency.
- A new file the tray writes: `.told`, empty, in the store (the user's own
  helper folder), created without truncation. Its presence is all that is
  read. Main's leftovers clean-up and the uninstaller delete it by name.
- The running mark gains one field, `window`, read by the tray only as the
  string "unresponsive" and only with that app's pid. A forged mark can at
  most show the stall notice or turn the icon amber.
- index.ts: the window-span listener is now set whether or not the watchdog
  started. It calls the helper's noteWindowStall beside the watchdog. No
  new IPC channel, no preload change.
- ci.yml: three steps in the dispatched Paste e2e job (install the pinned
  Rust toolchain, `cargo build --locked --release --bin aicc-helper`, copy
  it beside out/main), limited to its macOS and Linux runners, and its
  timeout raised to 80 and 70. Read-only, no secret, no new action.
- Nothing in the SSH blast radius. No PTY argv change in PR 3.

### ADR-009 note (PR 1)

Betas skip the adversarial pass (owner rule); one round is due before stable.
Security-sensitive paths this PR touches:
- PTY argv: `--away 1800` is added to the helper's `hold` argv for a tab's
  agent session on Windows. It is a constant (AGENT_AWAY_SECS), never taken
  from input.
- Records trusted at start when the saved file is missing or does not read:
  shape-checked (keptRecordOf: the session id, the tab id, the provider, the
  conversation and the account each checked), size-capped (256 KiB a record
  file, checked before the read; 64 KiB of JSON a tab entry, and the entry's
  id must be its record's tab). A record that does not read is removed with a
  log line. Each tab entry is then read by migrateConfigToProviderShape, as a
  saved file's are. A record holds an opaque account id, never an e-mail or a
  token; no credential file is read or written.
- No new IPC channel. Two existing channels answer more, and one request
  carries one more field:
  - `session:load` can now answer from the helper folder's records, when the
    saved tabs file is missing or does not read after a run that did not quit
    (app-wiring.ts loadOrHelperRecords). A saved file that reads always wins.
  - `update:restoreOutcomes` is now also asked at every start by the
    renderer's startup load (restorePlanAtStart), before any page, for the
    local tabs alone (no machine reached), and main answers it after a crash
    start, not only after an update. Its request gains one optional field,
    `atStart`, read only as `true` (shared/update-handover.ts
    handoverTabsFrom); main answers such a tab only after a crash. The
    answer gains one optional field (fix round 2): a stopped tab's
    `reason`, read only as `notKept` (handoverOutcomesFrom); any other
    value is dropped and the tab reads stopped.
  - Don't open sends `pty:kill` (the renderer's own close of a tab, an
    existing channel) for each declined local tab not open now.
- Launch-shaping fields taken from a record: when the saved file is missing
  or does not read, each record's `tab` entry becomes a restored tab, and its
  fields shape that tab's launch exactly as a saved file's entry does: the
  working directory, `claudeOptions.extraArgs` and `permissionMode`, the
  model, the account (`profileId`, `providerAccountId`), the other provider's options, and
  the resume target (the record's conversation and folder). Before
  migrateConfigToProviderShape the entry is checked only for its id (it must
  be its record's tab) and its size (64 KiB). The record sits in the same
  user's data folder as the saved file (mode 0o600), so it carries the saved
  file's trust, not more; the pre-stable round should judge whether the
  launch fields need the saved file's own checks repeated here.
- ci.yml: three steps in the dispatched Snap e2e job (the built session
  helper copied beside out/main, where the unpackaged app reads it; the
  crash keepers check; its no-retry check), two in the dispatched Paste e2e job (the crash
  resume check and its no-retry check), the fake CLI built with the helper
  there, and the two jobs' timeouts (Paste e2e's raised by 4 minutes in fix
  round 1 for the second crash resume test). Read-only, no secret, no new
  action.
