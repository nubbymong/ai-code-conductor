## 2026-12-16 -- AGT39 PR 2: the Agent tools page as the approved v2 draws it, one home per switch (beta.39)

The page is rebuilt as one tray, and every switch has one home: Settings, General
no longer has a Built-in Tools section. PR 1 (the switches mean what they say) and
the page host (PAGE39 PR 1) were already on the lane base (799fc8435); this is only
PR 2. Design: the approved "Agent tools" v2 (canvas 33df554d, 15 Dec 2026).

### What it does

- `AgentToolsPage.tsx`: a section named by its h2 (`at-master-name`), a head row
  (`tools-head`: the name, `tools-master-state` On or Off, `tools-master-switch`
  labelled by the name) and a list (`tools-list`, inert and `opacity-40` with the
  master off) of five rows, in order: Vision, Agent Canvas (no switch; Always on, or
  Off with the master off), the two review tools, Host screenshots (its own row, a
  camera mark). Each row: icon, visible name (`at-n-<row>`), an "In use on" group
  (an aria-hidden label, then one chip per machine: the machine's mark and name, no
  number; its title is "<name>, N session(s)"), a state word, and a switch labelled
  by the name. A row nobody used, and Host screenshots, show nothing in that group,
  not even the label. Column `max-w-[680px] mx-auto p-5`, tray 640 px.
- A review that cannot run: the switch is disabled and reads off; the state word is
  one of `REVIEW_REASONS` (Checking, Codex off, Claude off, Not set up, No account,
  Unavailable), from a new `reason` field on `ReviewToolView`
  (`settings/CodeReviewTools.tsx`), set where the rule decides and never parsed from
  the message. The whole message stays as the switch's hover title.
- The master off moves nothing, a blocked review included: the page asks the review
  rule as if the master were on (the dimming and `inert` are the page's), so a review
  that cannot run keeps its off position, its reason word and its title. The first
  version asked with the master off, which made a blocked review read On the moment
  the master went off; the e2e run on the first dispatch caught it (red `757952069`, then
  green).
- Reads: the in-use channel once when the page is shown (`active`) and once per
  window focus while it is shown; no interval, `AGENT_TOOLS_READ_MS` is gone;
  `machines.status` once per show, as before. While hidden: no read, no listener.
- `AgentToolsPage.tsx` names no provider. The review rows' ids, words and marks come
  from `REVIEW_TOOL_ROWS` in `CodeReviewTools.tsx`; the page builds ids by kebab-casing
  the saved key.
- One home: `BuiltinToolsSection` and its mount, the `CodeReviewTools` component and
  `ReviewSwitches` are removed. `reviewToolView` and its rows data stay (the page and
  the unit tests use them). `ToggleSwitch` takes an optional `labelledBy` (and
  `testId`), so a switch is named by the visible name beside it.
- Onboarding keeps its Built-in Tools step and master On or Off; its words say
  Agent tools, and the off note points at the Agent tools page.

### Owner-question defaults taken (named so they can be reversed)

- Host screenshots row built as drawn (LEG39 PR 6 may delete it later).
- Vision off stops the browser at once (PR 1's behaviour, shown by the row).
- Nothing replaces Built-in Tools in Settings, General.

### ADR-009 note

No adversarial-review pass was run: this is renderer UI, copy and tests. It touches no
IPC channel, preload, MCP server code, PTY argv, credential code, updater path or
`webPreferences`. The only `src/main` edits are three session-facing refusal strings
and four comments that said "Settings, General, Built-in Tools" (now "the Agent tools
page"); no logic changed. The beta defers the adversarial pass to one pre-stable round.

### Left for later runs

- A Vision turned on when its browser cannot start shows nothing on the row. PR 1's
  fragment named a word for it (Not started, reason as the hover title); the v2 design
  draws no such state, so it needs a mockup before it is built.
- `reviewToolView`'s `reviewer`, `notice`, `note`, `messageLink` and `warn` outputs
  are read by no screen now (the page draws no reviewer line, note or Accounts link;
  the Accounts page holds Make reviewer). They are kept because the rule's cases are
  the tests' subject; remove them with their cases when a design confirms they stay
  gone.
- Screenshots of the page in docs and README (the guide-images and training capture
  runs) must be retaken with the app; the capture scripts now wait for `tool-vision`.
- `docs/USER_GUIDE.md` :1234 ("turn Codex or the built-in tools off") and the
  generic "built-in tools" mentions in the Feature Guide (:232, :443, :449) name the
  master loosely and send nobody to Settings; left as they are.

### Tests

Red then green: `86cefe375` (red) and `b3e8a4491` (green): `agent-tools-page.test.tsx`
(rewritten to the v2 ids), `code-review-tools.test.tsx` (the rule alone, plus the
reason field and its closed list), `settings-builtin-tools-gone.test.tsx` (new: no
section, no writer outside the page, onboarding and the settings store), and
`toggle-switch.test.tsx` (labelledBy). Updated, naming each: `beta27-release-copy`
(the two source pins on the removed section), `settings-codex-tab-retired` (the
refusal string), `onboarding-transparency-recap`, `claude-off-onboarding`,
`onboarding-review-tools` (the recap label), `guided-tour-provider-copy`,
`app-knowledge` (its pins on the tools card, the pages list and the Codex review sentences).

WP1-ledger-cited tests that changed: `tests/unit/renderer/code-review-tools.test.tsx`
(the ledger cites it by file for the review switches, the Claude Code off message and
the P3.4 row 14 note; its Settings-component cases are gone, and the rule's cases,
among them "P3.4 (row 14): keeps Codex review usable while Claude Code is off, with the
mirror note", stay); `tests/unit/renderer/settings-codex-tab-retired.test.tsx` (the
source pin on the refusal string now reads "the Agent tools page"). The ledger and the
manifest are untouched; `legacy-codex-gate` and `traceability` pass.

### Files edited beyond the brief's list, and why

- `src/main/codex-review-mcp-tool.ts`, `src/main/claude-review-remote.ts`,
  `src/main/codex-review-remote.ts`: the refusals a session reads named "Settings,
  General, Built-in Tools"; that place is gone.
- `src/main/conductor-tools-groups.ts`, `src/main/conductor-tools-switch.ts`,
  `src/main/providers/codex/conductor-tools.ts`, `src/main/providers/claude/lifecycle.ts`:
  comments that named the removed section.
- `src/main/canvas/canvas-plugin.ts`: the staged vision skill told a session to send
  the user to Settings, General, Built-in Tools.
- `src/renderer/components/GuidedTour.tsx` and `guided-tour-provider-copy.test.tsx`:
  the Settings card listed "the built-in tools".
- `src/renderer/onboarding/showcase-pages.ts`, `hello-codex.ts` (in the brief), the
  tips (`tip.review-switches` now opens the page), the Feature Guide cards and
  `docs/USER_GUIDE.md`: the same sentence.
- `scripts/capture-training-screenshots.ts`, `scripts/readme-shots/stage/guide-images.json`:
  they wait for the page's first row by its old test id.
- `.github/workflows/ci.yml`: a step runs the new spec in the Snap e2e job, beside
  the other shot steps.
- `tests/e2e/codex-settings-section.spec.ts`: a comment said General also showed an
  Accounts button.

### Screenshot-pair list (the Snap e2e job uploads them)

The page: `agent-tools-dark.png`, `agent-tools-light.png`,
`agent-tools-master-off-dark.png`, `agent-tools-master-off-light.png` (1280 by 800).
The shared off switch's ring, as built and with the ring taken off in the page (the
look before), each in dark and light, for its other users: `github-account-ring-*`
and `github-account-no-ring-*` (an account's feature row), `github-appwide-ring-*`
and `github-appwide-no-ring-*` (the app-wide features), `providers-ring-*` and
`providers-no-ring-*` (the Providers card). The page's own switches are the first
four. The read of the ring (drawn, then gone) is in `agent-tools-readings.json`.
