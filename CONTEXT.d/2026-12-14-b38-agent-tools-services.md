## 2026-12-14 -- Agent tools PR 2: the Services events, and Start and Stop browser (beta.38)

The approved mockup "Agent tools" v3 (the owner's approval of 13 Dec), PR 2
of 2. Branch `feat/b38-agent-tools-services`, base `fb33943ca` (PR 1, the
page and its channel, is merged; see 2026-12-14-b38-agent-tools-page.md).

### What the MCP server row now has

- Its keeper (`services/mcp-relaunch.ts` createMcpKeeper) keeps a short log
  in the supervised rows' shape and cap (`SERVICE_LOG_CAP`, 200): a start
  that worked, with its port; a start that failed, with the row's reason (for
  example Port 19333 is in use); Relaunch asked; relaunched, with its port;
  stopped. It counts the relaunches that worked and keeps the time of the
  last start. A stop is seen at the next read of the row (`look`): a server
  that stops on its own after it listened says it once, and its Up goes. The
  panel draws a line as its code and then its message, so the lines read
  "started on port N", "relaunched on port N", "stopped on port N" (the port
  of the last start that worked), "relaunch asked" and "start-failed" with
  the row's reason: no word twice.
- The registry passes the log through (`service-registry.ts`, the mcp row
  read) instead of an empty one, and the row carries `startedAt` (while it
  listens) and `restartCount`.
- Advanced (and an opened row in Simple) shows Port, Up and Restarts, then
  the main loop's stalls every counted row shows (`servicesModel.ts`
  COUNTERS_KEPT, a `port` counter only this row keeps). Down, Port and Up
  read a dash, never a zero.
- Its menu (the one menu part, through `servicesMenus.ts` serviceRowMenu)
  adds Start browser and Stop browser (red: it ends something) after
  Restart. Each runs the store's own action (`conductorMcpStore.ts`
  launchBrowser, stopBrowser), the ones the page that is now Agent tools
  called, once a press; the panel then says Started or Not started, Stopped
  or Not stopped. launchBrowser now resolves whether the browser started.

### What the Session helper row now has

- The manager (`session-helper/manager.ts` sayRowState) logs each change of
  the row's state, once a change: starting, ready, failed or not installed
  (with the reason), off. The row's state is the one its read reports (off
  while switched off and holding nothing). It is said where a notice goes
  out (`changed`) and at the row's read, which sees a change no notice came
  with (the held count reaching 0 while switched off). Held sessions stay a
  figure on the card, never an event.
- The row is This computer's card, not a service row, so its lines show
  under that card (`logLines`, unchanged).

### Owner questions, defaults taken

- Q1: Start and Stop browser become items in the MCP server row's existing
  menu (the default). Q2 and Q3 as PR 1 took them.

### Where the brief or mockup is silent, and what was taken

- The helper row's Up: the card already shows Up from its holders' own
  reported start time, and only with a report. The manager has no one start
  time of its own (each holder is its own process), so no new figure: the
  card's Up stands, pinned in services-overlay.test.tsx.
- The quit stop is not logged: the window is gone by then, and the teardown
  calls the server's stop directly, outside the keeper.
- The MCP row keeps the main loop's stalls (Jank) after Port, Up and
  Restarts, as every row with counters does; it runs in the app's process.
  The review asked whether the brief's three should be exactly three: kept.
  Jank is the app's real measured count (service-registry.ts sets
  mainLoopStallsLastMin on every row of the snapshot; servicesModel.ts
  serviceFigures pushes it for every row that keeps counters), never a
  zero standing for a figure nobody counts, and the server runs in that
  process. Dropping it for this one row is a special case against the file's
  rule; if the owner wants exactly three, skip Jank for the MCP row there and
  update the two panel assertions that list it.

### Review round (one round, new commits on top)

- Known issue (app-knowledge.ts, "Vision works in one copy"): the workaround
  is again to quit the other copy and press Start browser, now "in the MCP
  server row's menu in Services". PR 1 had said "restart this one" because
  the control had no place; the two pins that forbade the words Start
  browser there now require this wording and forbid only the old page.
- Log lines: each word once (above). A stop seen at a read carries the
  read's time, not the time the server stopped: nothing tells the keeper
  when it stopped, and telling it needs an on-stop callback through the
  server's start in conductor-mcp-server.ts, which this lane may not edit
  beyond PR 1's lines. A limit, pinned in mcp-relaunch.test.ts (stopped at
  10 s, line at the read's 12 s); a follow-up for whoever next owns that
  file. The manager has the same read-time fallback for a change no notice
  came with.
- A Start browser or Stop browser that failed gives the whole reason as the
  note's hover title (the tab toast's rule): what main answered for a Start,
  else the store's own words ("Failed to launch browser"), else the
  rejection's; the error's words for a Stop. A note with a reason stays while
  it is pointed at and fades 2.2 s after the pointer leaves. A press that
  worked, and a refused Relaunch, have no title. Before this the reason sat
  in the store's error field, which nothing had read since PR 1.
  vision-handlers.ts still does not log a launch failure (PR 1's file, not
  edited).
- servicesMenus.ts changed, though the brief did not list it: it holds
  serviceRowMenu, the one pure builder of every row's menu (the panel calls
  it), so two items on one row's menu are added there; menu-pins.test.tsx's
  table of every row's menu changed with it.
- One log cap: `SERVICE_LOG_CAP` in shared/service-health.ts, taken by the
  hooks and logging supervisors, the registry's merged tail, the keeper and
  the manager (the keeper's MCP_LOG_CAP export is gone). service-supervisor.ts
  and log-supervisor.ts are outside the lane's file list; each change is the
  import and the one constant, so the five cannot drift. service-health.test.ts
  scans the five for it.
- Left, by name. vision-manager.ts line 750 still logs "Use Start in the
  Vision panel to retry" when the browser keeps dying: a panel that no longer
  exists; the file is closed to this lane, so whichever lane next touches it
  should say Start browser in the MCP server row's menu in Services. The
  routing pins (the MCP lines under their item, the helper's under This
  computer) pass without the change; and the new built-app step has not run
  in CI (the Snap e2e job is skipped by the dispatch the lane uses), so the
  aggregate's Snap e2e run must execute services-sentinel-v4.spec.ts before
  beta.38 is cut.

### What was dropped, for fewer parts

- A new registry source for each log: the logs ride the two state objects
  the registry already reads (`McpServerState.log`,
  `SessionHelperServiceState.log`), so `index.ts` is unchanged.
- A stop event pushed by the keeper: a push from the read would read the
  row again; the next read says it.
- A Start or Stop browser state word of their own: the panel's existing
  two-word note says what happened.

### Surfaces

- Feature Guide (Services card: the row's figures, the two items and what
  each does, the two rows' events); the known issue that said there was no
  Start or Stop button is gone.
- What's New: the beta.38 entry has the change; its warning that said the
  same is gone; CHANGELOG.md regenerated.
- Tips (Agent tools, Services), the walkthrough (Agent tools step's way
  there, Settings step's Services line), the user guide (Services) and the
  README (Agent tools, Services).
- Guided tour: needs nothing (no card names a menu item or a row's figures).
- Pictures: none shows the Services row's menu; nothing to recapture.

### Tests, red then green

- Main: `31ad55656` red (mcp-relaunch.test.ts, service-registry.test.ts,
  session-helper-manager.test.ts: 15 failed), `d8ba22436` green.
- Window: `b951d5d20` red (conductor-services-panel.test.tsx 6,
  menu-pins.test.tsx 1; two pins green at once: the MCP server's lines under
  its item, and the helper's under This computer's card with Up, Errors and
  Report, never Restarts), `3ebf5549e` green.
- Built app: `56b3c7aa8`, one step in services-sentinel-v4.spec.ts (Advanced:
  one log line under the MCP server row reads started on port N). It runs
  only in a dispatch of the Snap e2e job.
- Surfaces: `a770cfd51` red (app-knowledge.test.ts 2), `c3a36fdaa` green.
- Review round: known issue `66ef8b2f6` red (1), `0271a6fd9` green; log
  wording `a5e24ca35` red (4), `1610db561` green; the reason of a failed
  press `8e82f8a35` red (3), `acc19d85d` green; one cap `32ff57107` red
  (8), `2e5e88250` green; the guide's sentence about that reason `326abd88b`
  red (1), `111992dc1` green (the user guide says the same).

### At the beta.38 merge (merge 49686669f, no conflicts)

- The recheck's three NITs. A faded note gave its old reason when its blank
  spot was pointed at: its title and hover handlers are now set only while
  it shows (red `cb9ad86e7`, green `075bd17dd`). A failed Stop browser's
  reason began with Electron's "Error invoking remote method 'vision:stop':
  Error: ": the panel strips it with the regexes githubStore's refusalText
  uses (red `afa30b672`, green `4ec1a01ea`). The two supervisors edited
  outside the file list (the one cap): accepted with the stated reason, as
  the import and one constant with no change of behaviour, untouched on the
  aggregate since the base.
- Open point 2 closed. vision-manager.ts's breaker line says to use Start
  browser in the MCP server row's menu in Services, and vision:launch logs
  one plain line when a launch fails, "[vision] Start browser failed:" and
  the reason it answers to the window (red `b23df11e4`, the breaker test on
  win32 and linux and a new vision:launch case; green `6b6dcecd3`).
- Host screenshots, a privacy regression from PR 1, fixed here. PR 1 took
  the switch away, so fetch_host_screenshot followed the master alone and a
  saved hostTransfer false was not read: a user who had turned it off got
  it back at the update, with only a What's New warning. Owner rules: a
  hardening makes a feature safe and never removes it, and an upgrade keeps
  what betas and stable stored. Main reads the key again: the server
  registers the tool under hostTransfer and the master (toolOn), the list a
  launch is given offers it the same way (providers/codex/conductor-tools.ts),
  so a saved off refuses it on both routes, on this computer and on another
  machine, as before PR 1 (not registered; a call gets the server's own
  "Tool fetch_host_screenshot not found"), and a missing key keeps it on.
  hostTransfer is back in the settings type and defaults (on). The Agent
  tools page's Vision row has the switch, a camera mark then the switch,
  before Vision's own (a state, no sentence, as the review switches), writing
  hostTransfer through writeConductorToolSwitch and greyed with the master
  off. Settings and onboarding keep no row: the page is the one place. The
  beta.38 warning and the guide's "Host screenshots has no switch of its
  own" are gone; the Agent tools line and the tools card say the Vision row
  has it, and the 2.0.0 What's New line lists host screenshots again. Red
  `1265586cb` (7: page 3, defaults 1, server and list 2, guide 1), green
  `99d639baf`. Pictures of the Agent tools page (step-vision.jpg and the
  README shots) predate the switch: owed to the next shots run.

### Cited lines that moved

The brief's citations held: the known issue at app-knowledge.ts 501, the
warning at changelog.ts 54, the Services tip (then at tips-library.ts
1774; at the beta.38 release sweep its id is at 1790), the user guide's
Services section at 361, the PR 1 pin at app-knowledge.test.ts 4846.
The README's Services line is in the Agent tools and overlay paragraphs
(74 and on), not 79 (the Watchdog's). The walkthrough's Services line is
at training-steps.ts 861 (the Settings step); the Agent tools step is at
395.

At the beta.38 merge (the aggregate had added above them, and this lane
deleted the two PR 1 lines): the Services tip is at tips-library.ts 1790
and the user guide's Services section at 373; the known issue (cited 501)
and the warning (cited 54) are gone; the pin this lane rewrote (cited 4846)
is at app-knowledge.test.ts 4855. The README, training-steps.ts and
vision-manager.ts lines are where cited (750 now names Start browser in
Services).

ADR-009 note: betas skip the adversarial pass (owner rule); recorded for the
pre-stable round. The paths this touches: (4, from PR 1's list) Start and
Stop browser move to another surface, the MCP server row's menu in
Services, over the same two IPC calls as before (vision:launch,
vision:stop): nothing new can start or stop a browser. The keeper and the
manager only keep a log of what they already do; the registry passes it on
the existing serviceHealth channel. None of: a new IPC channel, PTY argv,
credential or keychain code, the updater, webPreferences, a dependency bump.

ADR-009 note (the beta.38 merge): Host screenshots' gate is main. The
Conductor MCP server registers fetch_host_screenshot for a connection only
while the master and the saved hostTransfer are on (conductor-mcp-server.ts
createServer, toolOn('hostTransfer')), read per connection from one checked
settings read, and a launch's list offers it under the same rule; the
Agent tools page only writes the key, and a renderer that never wrote it
leaves the tool on, as before PR 1. vision-handlers.ts (an IPC handler)
gains one log line on a failed launch, the reason it already returns to the
window; no new channel, argument or answer. vision-manager.ts gains log
words only, and conductor-tools.ts, which feeds the Codex Unrestricted
preset's approved tools (session-flags.ts codexPresetApprovedTools), now
leaves fetch_host_screenshot out when hostTransfer is false, exactly as
before PR 1: a narrowing, with no new value in the launch line.
