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

Undone at the Agent tools PR 2 merge into beta.38, as a privacy regression:
main reads a saved hostTransfer false again, the switch is in the page's
Vision row, and the warning is gone (2026-12-14-b38-agent-tools-services.md,
"At the beta.38 merge"). The same undoes two more places below: the 2.0.0
What's New line (WhatsNewV2Step.tsx, "Built-in Tools, your call") names
host screenshots among the tools with a switch of their own again, and the
ADR-009 note's item (3) no longer holds: a saved hostTransfer false is read,
so nothing is offered again to a user who had switched it off.

### Pictures

`step-vision.jpg` and `step-vision-mac.jpg` show the old page. The Agent
tools, Agent Canvas and Canvas Explained steps now use the neutral shell
shot, as the Code review step does; the capture script now opens Agent
tools for `step-vision.jpg`. A recapture on Windows and macOS is owed.

### Cited lines that moved

App.tsx renders the page at 1108 (cited 1085). The tips sat at 411-415 and
707-709 (cited 394-398 and 690-692). The known issues the page name
reached were at 497 and 499 (cited 487). McpSessionRecord was where cited.

At the beta.38 merge (the aggregate had added the Selected configs tip and
dropped the held-tab paste known issue): App.tsx still renders the page at
1108; the tips are at 427-431 and 723-725 of tips-library.ts; the known
issues at 495 and 497 of app-knowledge.ts. At the named secrets merge
(its tip went in above them) the tips are at 443-447 and 739-741; the
known issues are where cited. At the Codex parity PR 2 merge (its known
issue went in above them) the known issues are at 497 and 499.

### Review round 1 (an independent review of the build), what changed

- The guide's rail pages list said "Conductor MCP shows the built-in tool
  server and its browser connection". It now names Agent tools and its
  rows, and a pin fails any section that uses Conductor MCP for anything but
  the server. The beta.38 known issue no longer names the old page.
- One writer for the four tool keys, `settingsStore.ts`
  writeConductorToolSwitch, merging over the store's settings as they are
  now: the page's switches, the review switches and the Settings checkboxes
  all use it (the Settings checkboxes and the page's Vision and Agent Canvas
  switches had merged over the settings they were drawn with).
- This computer's chip draws the mark the Machines page draws: the page
  reads this computer's system once each time it is shown (machines.status,
  an existing channel), and one rule, `shared/machine-kinds.ts`
  thisComputerKind, replaces the platform table that was in four places
  (MachineMark.tsx's new export, and private copies in MachinesPage.tsx,
  MemoryPage.tsx and servicesModel.ts; Memory keeps its platform-only read).
- A review switch that cannot be on carries its reason as its own title as
  well, so a screen reader hears it as the switch's description; no text is
  added to the page.
- `shared/agent-tools.ts` holds the row keys, the row type and the channel's
  answer type once; exports nobody imported went.
- `scripts/readme-shots` (the second capture pipeline for step-vision.jpg)
  waits for the Agent tools page's Vision row instead of the old page's
  Connected pill and Start browser; the capture script lost a stale comment.

Files outside the brief's list, each for a finding: `shared/machine-kinds.ts`,
`MachinesPage.tsx`, `MemoryPage.tsx`, `services/servicesModel.ts` (the one
rule above); `shared/agent-tools.ts` (the one type); `scripts/readme-shots/`
(the capture pipeline); `onboarding/WhatsNewV2Step.tsx`, from the build: its
2.0.0 "Built-in Tools, your call" line is shown as present state to a user
upgrading from 1.x, so it no longer lists host screenshots among the tools
with a switch of their own.

For the merge: the two record writers in `conductor-mcp-server.ts`
(issueMcpSessionToken, recordHeldToolSession) carry `...held` so a note
survives a re-issue in the same launch. S2.9's release-table register is
expected to touch the same lines: keep both sides, and keep the spread.

### WP1 legacy gate

Red by the deletions alone: STALE and EVIDENCE PATH MISSING rows for the old
page, its cards and their tests, MANIFEST DRIFT, and WP1.33 naming two
deleted baseline tests with no mapping (`conductor-mcp-canvas-card.test.tsx`,
`vision-sub-tool.test.ts`). No new predicate on any file. The ledger and the
manifest are the release owner's; neither was edited here. The review round
added no matched path and no predicate: the tree's manifest is the build's.

Settled at the beta.38 merge, in one chore(wp1) commit: the four replace
rows resolved (agent-tools-page.test.tsx, code-review-tools.test.tsx), the
two retain rows (both in the baseline) delete, the two added rows (made by
WP2, so not delete) replace and resolved, and claudeTestChanges mappings for
the two deleted baseline tests; the manifest rewritten (path digest
f4ce42f5) and the ledger re-skeletoned, nothing dropped. The merge also
reworded the thisComputerKind comment: Memory passes no system. The three
files outside the list (MachinesPage.tsx, MemoryPage.tsx, servicesModel.ts)
were untouched on the aggregate since the base, so only the lane's import,
table and call lines changed in them.

ADR-009 note: betas skip the adversarial pass (owner rule); recorded for the
pre-stable round. The paths this touches: (1) a new IPC invoke channel,
`agentTools:inUse`, app window only, no argument, row keys and session ids
out; (2) the Conductor MCP server's one record field and one wrapper line,
and the SSE route's launch (the page also reads the existing machines.status
channel once each time it is shown, for this computer's mark: no new
surface); (3) a saved hostTransfer false is no longer
read, so fetch_host_screenshot is offered again, under the master, to a
user who had switched it off (also in What's New); (4) Start and Stop
browser, PR 2. None of: PTY argv, credential or keychain code, the updater,
webPreferences, a dependency bump.
