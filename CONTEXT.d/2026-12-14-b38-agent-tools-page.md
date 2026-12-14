## 2026-12-14 -- The Conductor MCP page becomes Agent tools (beta.38, PR 1)

The approved mockup "Agent tools" v3 (the owner's approval of 13 Dec), PR 1
of 2: the page and its one channel. Branch `feat/b38-agent-tools`, base
`d2e3f0e89`. PR 2 (Start and Stop browser in the Services tool-server row
menu, and the Services events) is a later branch.

### What the page is

- Header: the spanner, the title Agent tools, one master switch
  (`conductorToolsEnabled`), Close. No context text, no port line.
- One group, Bundled 3, and one tray (`machines/parts.tsx` Tray and TrayRow)
  of three rows: Vision, Agent Canvas, Code review. A row is the tool's icon,
  its name, the machines using it now as chips, then its switch(es). Code
  review ends in Codex review then Claude review, each led by its harness
  mark (`settings/CodeReviewTools.tsx` ReviewSwitches, beside the Settings
  switches it shares its rule and its write with).
- A chip stands on the Stamps plate (`parts.tsx` PLATE_STYLE, now shared):
  the machine's mark flat in one colour (`MachineMark.tsx` MachineGlyph), its
  name (This computer for a local tab), its sessions there; hover "<name>, N
  sessions". No chips for a tool nobody uses.
- The spanner is one drawing (`page-tab-meta.tsx` SpannerIcon) in the tab,
  the rail button and the header; the rail and the tab say Agent tools.

### Where the data comes from

- One field on the tool server's per-launch record, `toolRows`
  (`conductor-mcp-server.ts` McpSessionRecord), written at the wrapper every
  tool call passes (`noteAgentToolCall`, one line) and gone with the record.
  A call admitted under another launch than the record's notes nothing: the
  SSE route now hands its connection the launch it was admitted under, as
  the other routes did. The record's two writers carry the field through a
  later credential issue in the same launch.
- One table, `conductor-tools-groups.ts` AGENT_TOOL_ROWS (vision, canvas,
  review) and TOOLS_IN_NO_ROW (app_state, fetch_host_screenshot,
  open_in_app_browser), closed by test against what the server registers.
  The vision and canvas lists a launch on another machine reads are now that
  table's.
- One invoke channel, `agentTools:inUse` (`ipc/agent-tools-handlers.ts`): no
  argument, the app's window only, row keys and session ids only. The page
  reads it on open and every 10 s while it is the page shown, groups the ids
  by `sessionMachine`, and leaves out an id the session store does not hold.
  No push.

### Owner questions, defaults taken

- Q1: Start and Stop browser go to the Services tool-server row menu: PR 2.
  Until it lands, a known issue says what the app does on its own and that a
  restart is the workaround.
- Q2: "using it now" runs from a launch's first call of the row's tools
  until the launch ends (the record's release).
- Q3: the rail's server dot goes; the Services pill and row say the
  server's state.

### Where the mockup is silent (the shipped part copied)

- Master off: the rows are inert and dimmed as Settings, Built-in Tools does
  (`inert` and `opacity-40`).
- A review switch that cannot be on: disabled per `reviewToolView`, its
  reason the hover title only.
- Every switch writes the key Settings writes, through the settings store.
- A tab on a machine that is not among the added machines is named by its
  SSH target, kind unknown.

### What the page dropped

Calls, errors, recent calls, state words, tool lists, descriptions, the
intro paragraph, the five cards and their pills and tones, the "not
running" state, the port line, and Start and Stop browser.

### Host screenshots

No row on the page, and its switch leaves Settings and onboarding. A saved
`hostTransfer: false` is no longer read: the server registers
fetch_host_screenshot under the master alone, and the list a launch on
another machine is given offers it the same way. Each place keeps the name
hostTransfer in a comment for the tool's deletion with the old SSH path in
2.1.3-beta.39. What's New says it as a warning.

### Pictures

`step-vision.jpg` and `step-vision-mac.jpg` show the old page. The Agent
tools, Agent Canvas and Canvas Explained steps now use the neutral shell
shot, as the Code review step does; the capture script now opens Agent
tools for `step-vision.jpg`. A recapture on Windows and macOS is owed.

### Cited lines that moved

App.tsx renders the page at 1108 (cited 1085). The tips sat at 411-415 and
707-709 (cited 394-398 and 690-692). The known issues the page name
reached were at 497 and 499 (cited 487). McpSessionRecord was where cited.

### WP1 legacy gate

Red by the deletions alone: STALE and EVIDENCE PATH MISSING rows for the old
page, its cards and their tests, MANIFEST DRIFT, and WP1.33 naming two
deleted baseline tests with no mapping (`conductor-mcp-canvas-card.test.tsx`,
`vision-sub-tool.test.ts`). No new predicate on any file. The ledger and the
manifest are the release owner's; neither was edited here.

ADR-009 note: betas skip the adversarial pass (owner rule); recorded for the
pre-stable round. The paths this touches: (1) a new IPC invoke channel,
`agentTools:inUse`, app window only, no argument, row keys and session ids
out; (2) the Conductor MCP server's one record field and one wrapper line,
and the SSE route's launch; (3) a saved hostTransfer false is no longer
read, so fetch_host_screenshot is offered again, under the master, to a
user who had switched it off (also in What's New); (4) Start and Stop
browser, PR 2. None of: PTY argv, credential or keychain code, the updater,
webPreferences, a dependency bump.
