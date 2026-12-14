## 2026-12-14 -- Agent tools PR 2: the Services events, and Start and Stop browser (beta.38)

The approved mockup "Agent tools" v3 (the owner's approval of 13 Dec), PR 2
of 2. Branch `feat/b38-agent-tools-services`, base `fb33943ca` (PR 1, the
page and its channel, is merged; see 2026-12-14-b38-agent-tools-page.md).

### What the MCP server row now has

- Its keeper (`services/mcp-relaunch.ts` createMcpKeeper) keeps a short log
  in the supervised rows' shape and cap (`MCP_LOG_CAP`, 200): a start that
  worked, with its port; a start that failed, with the row's reason (for
  example Port 19333 is in use); Relaunch asked; relaunched, with its port;
  stopped. It counts the relaunches that worked and keeps the time of the
  last start. A stop is seen at the next read of the row (`look`): a server
  that stops on its own after it listened says it once, and its Up goes.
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

### Cited lines that moved

The brief's citations held: the known issue at app-knowledge.ts 501, the
warning at changelog.ts 54, the Services tip at tips-library.ts 1774, the
user guide's Services section at 361, the PR 1 pin at app-knowledge.test.ts
4846. The README's Services line is in the Agent tools and overlay
paragraphs (74 and on), not 79 (the Watchdog's). The walkthrough's
Services line is at training-steps.ts 861 (the Settings step); the Agent
tools step is at 395.

ADR-009 note: betas skip the adversarial pass (owner rule); recorded for the
pre-stable round. The paths this touches: (4, from PR 1's list) Start and
Stop browser move to another surface, the MCP server row's menu in
Services, over the same two IPC calls as before (vision:launch,
vision:stop): nothing new can start or stop a browser. The keeper and the
manager only keep a log of what they already do; the registry passes it on
the existing serviceHealth channel. None of: a new IPC channel, PTY argv,
credential or keychain code, the updater, webPreferences, a dependency bump.
