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
   `migrateCanvasAlwaysOn` (`src/renderer/stores/settingsStore.ts:643`) joins the
   hydrate chain (`:769`): it deletes a saved `canvas`, whatever its value, once;
   an absent key is its own guard, so there is no new flag. Settings' Agent
   Canvas checkbox, onboarding's Agent Canvas card and the recap line are gone.
   The page's row says "Always on" (`agent-tool-canvas-state`, `AgentToolsPage.tsx:213`),
   or "Off" while the master is off. Nothing reads the saved key but the migration;
   `canvas-always-on.test.ts` guards that in the source.
2. **Vision governs the browser.** `visionBrowserWanted(state)`
   (`src/main/conductor-tools-switch.ts:84`) is pure: the master is on and Vision
   is not off, through the checked read (an unreadable settings file reads as
   off). `startVisionAtBoot` and `applyVisionSwitch` (`src/main/vision-switch.ts:43`,
   `:57`) start or stop the browser only on a change against the last value acted
   on, in a queue, with errors logged and not thrown. `index.ts` calls the first
   at boot (`:1542`) and the second from `onSettingsSaved` (`:966`), so an
   unrelated save does nothing. `vision:launch` is refused with "Vision is off"
   (`src/main/ipc/vision-handlers.ts:56`), and the Services Start browser entry is
   refused with the same words in Restart's `{id, label, why}` shape
   (`servicesMenus.ts:24`, read in `ConductorServicesPanel.tsx`). The
   `startBrowserAtBoot` comment now says the switch is decided by its caller.
3. **The in-use read has a row for each review tool.** `AGENT_TOOL_ROW_KEYS`
   (`src/shared/agent-tools.ts:17`) is `vision`, `canvas` and one key for each
   review tool; `AGENT_TOOL_ROWS` (`src/main/conductor-tools-groups.ts:39`) splits
   the review row in two, and `agentToolSessionsInUse`
   (`conductor-mcp-server.ts:293`) answers exactly four keys. No channel and no
   preload change. Until PR 2 draws a row for each, the page's one Code review row
   reads both.
4. **The off ring.** `ToggleSwitch`'s off track carries `switch-off-ring`
   (`styles.css:522`): `box-shadow: inset 0 0 0 1px var(--switch-off-ring)`, so
   the focus ring (an outline) is untouched and the 34 by 19 track does not
   move. One token, `#76818f` dark and `#566170` light (`styles.css:89`, `:273`):
   3.9:1 or more against `--surface-panel` and `--surface-raised` in both themes
   (3:1 is the floor, pinned in `token-contrast.test.ts` beside the focus ring;
   the message of `cde77a289` says 4.2, which is the panel's figure in dark and
   is wrong for the card).
   On and mixed draw no ring.

### A deviation, and why

The brief names the review keys by the two tools, the second provider's first.
The shared file and the page may not name the second provider (the legacy gate
in `tests/wp1/` matches any mention in a file with no ledger row), so the keys
are built from the provider list: `claudeReview` then the second provider's key,
in the list's order. The answer, the table and the saved switches use the same
names as before.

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
  recap says "of 3".
- `settings-footer-bars.test.tsx`, the statusline banner test for the second provider: the mocked
  settings drop `canvas`.
- the canvas launch wiring test, and the spawn-canvas test file under
  `tests/unit/providers`: a canvas off saved by an earlier build still offers the
  canvas tools; the launch and approval-preset cases moved into that existing file
  so the new files name no second provider.
- `app-knowledge.test.ts` (the pages body): the Agent Canvas has no switch.
- `toggle-switch.test.tsx`, `token-contrast.test.ts`: the ring.

The legacy gate was red at `5d6f1a927` to `80b7a1c17` (the new test files named
the second provider) and green from `11ddf1104` on.

### The surfaces this PR touched

A minimal truthfulness patch, because a user reading them would be told a switch
exists that does not: the Agent tools card and the pages body in
`src/shared/app-knowledge.ts`, the Vision tip in `src/renderer/tips-library.ts`,
and the two Agent tools captions in `src/renderer/training-steps.ts`. The
changelog has the three lines. The full surface sweep, the Feature Guide card, the
README and the tour are PR 2's. `CHANGELOG.md` was regenerated.

### ADR-009 note

A beta runs no adversarial pass; this is the record for the pre-stable round.
Security-sensitive paths touched, by name:

- The Conductor MCP server's tool registration: the nine canvas tools are now
  registered under the master alone (a saved canvas off no longer withholds them).
  By design: the canvas tools were on by default and are reachable only with the
  session's own credential, as before.
- A second provider's launch: its offered-tools list and its PTY argv approval
  entries now include the canvas tools for a launch whose saved canvas was off.
  The six tools that need approval stay approval-listed; the three pre-allowed
  ones stay pre-allowed.
- The Vision browser: `vision:launch` is refused while Vision is off, and the
  boot start and the settings-save hook read the switch through the checked read
  (an unreadable file reads as off, so a read failure never starts a browser).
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
The ring's before and after screenshot pairs for the other ToggleSwitch users
come with PR 2's e2e run: `AccountPanel.tsx`, `AppWideFeatures.tsx`,
`CodeReviewTools.tsx`, `ProvidersCard.tsx`, and two the brief did not name,
`AgentToolsPage.tsx` (redrawn in PR 2) and `MultiSpawnStartupPage.tsx`.

### Owner-question defaults taken

Host screenshots row is built as the mockup draws it (PR 2); Vision off stops the
browser at once; nothing in Settings, General after Built-in Tools goes (PR 2).
