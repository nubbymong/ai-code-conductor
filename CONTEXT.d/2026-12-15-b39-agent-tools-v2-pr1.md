## 2026-12-15 -- AGT39 PR 1: the Agent tools switches mean what they say (beta.39, three behaviour changes and a ring)

Branch `feat/b39-agent-tools-v2`, base `843f6a9ee`. PR 1 of two. It changes what
three things do and how an off switch looks; the page itself is not redrawn
(PR 2).

### What it does

1. **The Agent Canvas is always on.** `toolOn` in `src/main/conductor-mcp-server.ts`
   no longer has a `canvas` key: the nine canvas tools are registered whenever
   the master (`conductorToolsEnabled`) is on, and the second provider's launch is
   offered them under the master alone (its offered-tools list, in `src/main/providers`).
   `canvas` leaves `ConductorToolsSettings` and `DEFAULT_CONDUCTOR_TOOLS`.
   `migrateCanvasAlwaysOn` (`src/renderer/stores/settingsStore.ts:641`) joins the
   hydrate chain (`:769`): it deletes a saved `canvas`, whatever its value, once;
   an absent key is its own guard, so there is no new flag. Settings' Agent
   Canvas checkbox, onboarding's Agent Canvas card and the recap line are gone.
   The page's row says "Always on" (`tool-canvas-state`, `AgentToolsPage.tsx:264`),
   or "Off" while the master is off. Nothing reads the saved key but the migration;
   `canvas-always-on.test.ts` guards that in the source.
2. **Vision governs the browser.** `visionBrowserWanted(state)`
   (`src/main/conductor-tools-switch.ts:84`) is pure: the master is on and Vision
   is not off, through the checked read (an unreadable settings file reads as
   off). `startVisionAtBoot` and `applyVisionSwitch` (`src/main/vision-switch.ts:43`,
   `:57`) start or stop the browser only on a change against the last value acted
   on, in a queue, with errors logged and not thrown. `index.ts` calls the first
   at boot (`:1546`) and the second from `onSettingsSaved` (`:966`), so an
   unrelated save does nothing. `vision:launch` is refused with "Vision is off"
   (`src/main/ipc/vision-handlers.ts:66`, through `refusedWhileOff` at `:30`), and the Services Start browser entry is
   refused with the same words in Restart's `{id, label, why}` shape
   (`servicesMenus.ts:24`, read in `ConductorServicesPanel.tsx`). The
   `startBrowserAtBoot` comment now says the switch is decided by its caller.
   Review round 1 added: `vision:start` (the other door: it starts the manager
   whose first failed heartbeat relaunches the browser) is held by the same
   rule; the reason names the switch that is off (`visionBrowserOffReason` in
   `src/shared/agent-tools.ts`: Agent tools are off when the master is, else
   Vision is off), in main's two refusals and on the Services menu; and a vision
   tool called after its switch went off (a session started while Vision was on
   keeps its tools) says which switch is off and where to turn it on, or names
   Start browser in the MCP server row's menu only when that is not refused
   (`visionUnavailable`, which reads the saved switches on that failure path
   alone).
3. **The in-use read has a row for each review tool.** `AGENT_TOOL_ROW_KEYS`
   (`src/shared/agent-tools.ts:21`) is `vision`, `canvas` and one key for each
   review tool; `AGENT_TOOL_ROWS` (`src/main/conductor-tools-groups.ts:39`) splits
   the review row in two, and `agentToolSessionsInUse`
   (`conductor-mcp-server.ts:294`) answers exactly four keys. No channel and no
   preload change. Until PR 2 draws a row for each, the page's one Code review row
   reads both.
4. **The off ring.** `ToggleSwitch`'s off track carries `switch-off-ring`
   (`styles.css:523`): `box-shadow: inset 0 0 0 1px var(--switch-off-ring)`, so
   the focus ring (an outline) is untouched and the 34 by 19 track does not
   move. One token, `#808b99` dark and `#566170` light (`styles.css:90`, `:274`),
   3:1 being the floor, pinned in `token-contrast.test.ts` beside the focus ring.
   Measured, dark: tray (`--surface-panel`) 5.20, card (`--surface-raised`) 4.52,
   menu (`--surface-overlay`) 4.08, a tray row hovered or holding focus 3.24, the
   off track itself 4.15; light: 4.38, 5.60, 5.91, 5.03. Review round 1 lightened
   the dark token from `#76818f`, which read 2.83 on a hovered or focused tray
   row (the moment a user is about to press an off switch); the message of
   `cde77a289` (4.2) is the first token's figure on the tray only, and its figure
   on the card was 3.95. On and mixed draw no ring.

### A deviation, and why

The brief names the review keys by the two tools, the second provider's first.
The shared file and the page may not name the second provider (the legacy gate
in `tests/wp1/` matches any mention in a file with no ledger row), so the keys
are built from the provider list: `claudeReview` then the second provider's key,
in the list's order. The answer, the table and the saved switches use the same
names as before. The coupling is written down where the keys are built
(`src/shared/agent-tools.ts`): a provider added to the list adds a review row
key, and the compiler then finds each place that must answer for it
(`AGENT_TOOL_ROWS`, the page's rows). `AGENT_TOOL_ROW_KEYS` now builds the
empty in-use answer, so it is read.

### Which tests changed behaviour

New: `canvas-always-on.test.ts`, `settings-canvas-always-on.test.ts`,
`vision-follows-switch.test.ts`. Red then green, one pair each: canvas
(`5d6f1a927`, `59fbd72c0`), vision (`949095f00`, `80b7a1c17`), in-use rows
(`4af0b845f`, `77b20eff2`), ring (`35254c4e4`, `cde77a289`). Existing tests whose
behaviour changed:

- `agent-tools-in-use.test.ts`: the answer has four keys; each review tool has its
  own row; the canvas has no switch. Its ledger-cited title "a row's tools are
  the ones its switch registers" is kept, with a changed body. No ledger-cited
  title changed in this PR.
- `agent-tools-page.test.tsx`: the canvas row says Always on or Off and has no
  switch; the one Code review row draws both review rows' sessions once.
- `conductor-mcp-server-boot.test.ts`: three case titles now say "given it is
  wanted" (the boot start is the switch's to decide).
- `conductor-services-panel.test.tsx`: Start browser is refused with its reason
  while Vision is off.
- `code-review-tools.test.tsx`, `onboarding-review-tools.test.tsx`,
  `claude-off-onboarding.test.tsx`: no Agent Canvas checkbox or card, and the
  recap names the Agent Canvas, always on, in its count (round 1: "of 4").
- `settings-footer-bars.test.tsx`, the statusline banner test for the second provider: the mocked
  settings drop `canvas`.
- the canvas launch wiring test, and the spawn-canvas test file under
  `tests/unit/providers`: a canvas off saved by an earlier build still offers the
  canvas tools; the launch and approval-preset cases moved into that existing file
  so the new files name no second provider.
- `app-knowledge.test.ts` (the pages body): the Agent Canvas has no switch; the
  services and tools cards say the browser follows Vision.
- `toggle-switch.test.tsx`, `token-contrast.test.ts`: the ring (round 1: also a
  menu and a hovered or focused tray row).
- Round 1, new: `vision-switch-wiring.test.ts`, `agent-tools-switches-surfaces.test.ts`;
  changed: `vision-follows-switch.test.ts` (the reason by cause, `vision:start`,
  the unavailable answer), `conductor-services-panel.test.tsx` (the reason with the
  master off), `settings-canvas-always-on.test.ts` (a stable-shaped file),
  `agent-tools-page.test.tsx` (the state word's style), `code-review-tools.test.tsx`
  (the master's note). No WP1-ledger-cited title changed.

The legacy gate was red at `5d6f1a927` to `80b7a1c17` (the new test files named
the second provider) and green from `11ddf1104` on.

### The surfaces this PR touched

A truthfulness sweep for what PR 1 changes, so PR 1 stands alone if PR 2 rolls
later: the Agent Canvas has no switch (always on while Agent tools are on), and
Vision on runs its browser and off stops it (Agent tools off stops it too), with
Start browser saying which switch is off. Touched: the tools, services and pages
cards in `src/shared/app-knowledge.ts` (what Ask Conductor answers from), the
Vision tip, the training step's two summaries, the README's Agent tools row, the
user guide's MCP server row, Settings' master note (`Applies to new sessions;
turning it off also stops Vision's browser`), and the two What's New lines that
named a canvas switch (the 2.0.0 Built-in Tools line and the beta.38 Agent tools
line: the brief listed them as history, but someone upgrading reads them today).
No known issue is added: nothing ships with a workaround. The changelog has the
three lines (the Vision one says Vision or Agent tools; the ring one names only
where the shared switch is drawn: the Agent tools page, the Providers card in
Settings, Accounts, and the GitHub panel; most of Settings' switches are
SettingsPage's own Toggle, which draws no ring, and four other switch parts are
not changed). `CHANGELOG.md` was
regenerated. The page's own redraw, the Feature Guide cards for it, the tour and
the screenshots are PR 2's. Pinned in `agent-tools-switches-surfaces.test.ts`
and `app-knowledge.test.ts`.

### ADR-009 note

A beta runs no adversarial pass; this is the record for the pre-stable round.
Security-sensitive paths touched, by name:

- The Conductor MCP server's tool registration: the nine canvas tools are now
  registered under the master alone (a saved canvas off no longer withholds them).
  By design: the canvas serves only the session's project folder and its worktree,
  to the app's own pane, charges no account and starts no process, so its switch
  guarded nothing private; a session with it off was told to use tools it did not
  have.
- A second provider's launch: its offered-tools list and its PTY argv approval
  entries now include the canvas tools for a launch whose saved canvas was off.
  The six tools that need approval stay approval-listed; the three pre-allowed
  ones stay pre-allowed.
- The Vision browser: `vision:launch` and `vision:start` are both refused while
  the browser is not wanted (the master off, Vision off, or settings that cannot
  be read), and the boot start and the settings-save hook read the switch through
  the checked read (an unreadable file reads as off, so a read failure never
  starts a browser). The refusal's answer is a fixed reason, never settings text.
  A vision tool called while the browser is not there reads the saved switches
  (the checked read) to choose its error words; it returns nothing of them.
- A settings migration that deletes a saved key.
- `agentTools:inUse` answers four keys instead of three: session ids only, no new
  channel, and no preload change.

Not touched: credentials or the keychain, the updater, `webPreferences`, a runtime
dependency, `ipc-channels.ts`, `preload/index.ts`, and none of the SSH
statusline blast radius (so no live SSH matrix).

### What PR 1 leaves for PR 2

The page as the mockup draws it (the head row, one row for each review tool, state
words, "In use on" chips without a count, no 10 s poll), the review row's reason
field, Settings' Built-in Tools section removal, the onboarding wording, the e2e
(D13 and the page spec), the full surface sweep, and the Fable UX review.
Two things the review of PR 1 moved here, on purpose:

- The ring's before and after screenshot pairs for the other users of the shared
  switch (`AccountPanel.tsx` and `AppWideFeatures.tsx` in the GitHub panel,
  `CodeReviewTools.tsx` in Settings, General, `ProvidersCard.tsx` in Settings,
  Accounts, and `AgentToolsPage.tsx`) come with PR 2's e2e run. The orchestrator
  decided this at the merge into the beta.39 aggregate (15 Dec 2026): the pairs
  for `AccountPanel`, `AppWideFeatures`, `CodeReviewTools` and `ProvidersCard`
  belong to Agent tools PR 2, not to PR 1, and PR 1 is not held for them (what a
  pair of `CodeReviewTools` shows, once PR 2 removes its switches, is PR 2's call).
  PR 1 cannot make
  them: they need a new built-app spec and a step in the CI workflow, neither in
  this lane's files, and PR 2 owns the e2e (D13 and the page spec) and removes
  `CodeReviewTools`' Settings switches, so a pair of them would show a surface
  that goes. PR 1 carries the measured evidence instead: the ring against the tray,
  the card, the menu and a hovered or focused tray row, in both themes, pinned in
  `token-contrast.test.ts`.
- A Vision turned on when the browser cannot start (no Chrome or Edge, the debug
  port held) logs the failure and shows nothing, and no screen has the browser's
  state. PR 2's Vision row has the word for it: its state reads Not started (the
  words Services already uses) with the reason as its hover title.

Decided, not changed: Stop browser stays live while Vision is off. It is the one
manual way to end a browser the switch's own stop failed to end (that step logs
and does not throw), so refusing it while Vision is off could leave a browser
nobody can stop.

### Owner-question defaults taken

Host screenshots row is built as the mockup draws it (PR 2); Vision off stops the
browser at once; nothing in Settings, General after Built-in Tools goes (PR 2).

### Review round 1 (an independent review of the first cut, `c04c52a68`)

One round, new commits on top, a red commit before each green one. What it
changed:

- The surfaces the Vision change made false (the tip, the Feature Guide's
  services and tools cards, the README, the user guide, the training summaries,
  Settings' master note) and two What's New lines that named a canvas switch.
- The reason Start browser gives names the switch that is off (Agent tools, when
  the master is), in main and on the Services menu; `vision:start` is held by
  the rule too; a vision tool called after its switch went off says which and
  where to turn it on.
- Main start-up's two call sites (the boot start, the settings-saved hook) are
  pinned by their text in `vision-switch-wiring.test.ts`.
- The dark ring is lighter (`#808b99`) so it clears 3:1 on a hovered or focused
  tray row; the pin reads that row's recipe out of `TrayRow` and also covers the
  menu surface.
- The onboarding recap names the Agent Canvas among the tools that reach a
  session (always on), so it never reads "0 of 3" while the canvas tools are
  there; the Agent Canvas state word is the app's (12 px, regular, secondary).
- A stable-shaped file (no guard flags) is hydrated in the migration test.
- `AGENT_TOOL_ROW_KEYS` is read (it builds the empty in-use answer).

Not done in this PR, and why: the approved page itself (the head row, a row for
each tool with its On or Off word, In use on, the Settings section's removal) is
PR 2, as the brief says; the ring's screenshot pairs and a state for a Vision that
cannot start are PR 2's (above); Stop browser stays live (above).


### At the merge into the beta.39 aggregate

The recheck of the last fix round passed, with these left to the merge, all settled:

- The ring's screenshot pairs are PR 2's (decided above).
- The What's New ring line no longer says "in Settings": it names the Agent tools
  page, the Providers card in Settings, Accounts, and the GitHub panel, and
  `agent-tools-switches-surfaces.test.ts` pins that, and that each named surface
  draws the shared switch.
- `vision-switch-wiring.test.ts` reads the `onSettingsSaved` hook only up to
  `onConfigsSaved`, so the call moved into the next hook goes red (shown with that
  change made: the old slice passed, the new one failed).
- The two What's New lines in `WhatsNewV2Step.tsx` that named a canvas switch stay
  reworded: the review found the old wording false for someone upgrading, and both
  lines are pinned in `agent-tools-switches-surfaces.test.ts`.
- The citations above were checked against the merged tree: the boot start moved
  from `index.ts:1542` to `:1549` (the aggregate added lines above it; it reads `:1545` since the harness
  built-in lane took four lines out above it; `:1546` at the merge of the Orchestration preview lane, whose
  one added line, the comment before `registerCloudAgentHandlers`, is above it), and six
  more (`vision-handlers.ts`, `agent-tools.ts`, `conductor-mcp-server.ts`,
  `styles.css`) were already a line or more off at the lane's tip and now read as
  they stand. No other beta.39 fragment and no ADR from 054 on cites a line of a
  file this PR changed.
- The Vision launch refusal and the `vision:start` gate are IPC paths: they are
  recorded in the ADR-009 note above for the pre-stable round.
