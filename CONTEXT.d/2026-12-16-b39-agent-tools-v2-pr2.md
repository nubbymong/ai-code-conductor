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
  not even the label. Column `max-w-[680px] mx-auto`, padding 20px inline, tray 640 px.
- A review that cannot run: the switch is disabled and reads off; the state word is
  one of `REVIEW_REASONS` (Checking, Codex off, Claude off, Not set up, No account,
  Unavailable), from a new `reason` field on `ReviewToolView`
  (`settings/CodeReviewTools.tsx`), set where the rule decides and never parsed from
  the message. The whole message stays as the switch's hover title, and is the row
  end's title too.
- The master off moves nothing, a blocked review included: the page asks the review
  rule with no master in it (the dimming and `inert` are the page's), so a review
  that cannot run keeps its off position, its reason word and its title. The first
  version asked with the master off, which made a blocked review read On the moment
  the master went off; the e2e run on the first dispatch caught it (red `757952069`, then
  green). The review round then took the master out of the rule altogether
  (`ReviewToolContext` has no `masterOn`): the only caller passed `true`, which left the
  rule's first branch unreachable and a trap for the next caller.
- The reason is the title of the row's end (the word and the switch, one hover), so
  pointing at the word says it as pointing at the switch does. The switch's accessible
  description stays the whole reason (its `title`): a `describedBy` to the word would
  replace it with the one or two words that summarise it.
- Sizes are px, not rem, in the head row, the column and the state word (the rows
  already were), so the master switch stays in the rows' column at any Font & Size
  scale (a global scale of 1.3 moved it by up to 3.6 px).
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
  Agent tools, and the off note points at the Agent tools page. Its recap row names
  the tools that are on and counts none ("On: Vision, Codex review, Claude review,
  Agent Canvas"): the page lists five rows and setup chooses four of them (Host
  screenshots has no card, and beta.38 pinned the recap to leave it out), so an "N of
  M" could not match the page of the same name.

### Owner-question defaults taken (named so they can be reversed)

- Host screenshots row built as drawn (LEG39 PR 6 may delete it later).
- Vision off stops the browser at once (PR 1's behaviour, shown by the row).
- Nothing replaces Built-in Tools in Settings, General.

### ADR-009 note

No adversarial-review pass was run: this is renderer UI, copy and tests, and the beta
defers the pass to one pre-stable round. It touches no IPC channel, preload, PTY argv,
credential code, updater path or `webPreferences`. For that round, every `src/main` edit
of the PR, none of it logic:
- string-only edits on the Conductor MCP server's path: the refusal `codex_review` gives
  (`src/main/codex-review-mcp-tool.ts`) and the two remote review refusals
  (`src/main/claude-review-remote.ts`, `src/main/codex-review-remote.ts`) now say "the
  Agent tools page" for the place that was Settings, General, Built-in Tools;
- the staged vision skill's text (`src/main/canvas/canvas-plugin.ts`), which tells a
  session what to say to the user when Vision is off: the Agent tools page, not Settings;
- comment-only edits: `src/main/conductor-mcp-server.ts` (two comments, the gate's note and
  the Host screenshots note), `conductor-tools-groups.ts`, `conductor-tools-switch.ts`,
  `providers/codex/conductor-tools.ts`, `providers/claude/lifecycle.ts`.

### Left for later runs

One follow-up is owed, a third PR of this lane before beta.39 is cut (it needs one
mockup, and no canvas round for a follow-up to an approved design): **the page's states**.
It settles these together, because each is "what a row says when its switch is not the
whole story":
- A Vision turned on when its browser cannot start (no Chrome or Edge, the port held)
  reads On, with the reason only in the log. PR 1's fragment named a word for it (Not
  started, the reason as the hover title, a route to Start browser); the v2 design draws
  no such state. Drawn with the page's own blocked-row pattern, built as a read of the
  browser's state from main (an ADR-009 note when it lands).
- A review that cannot run is a dead end: the reason is the hover and the word only,
  and Tab skips the disabled switch, so a keyboard user never gets it; the Accounts
  link the removed Settings group gave inside the reason has no replacement. The design
  decides whether the reason word is the row's one action (opening Settings, Accounts)
  and so reachable by keyboard.
- Claude review reads On with a live switch while nothing can ask for it (Codex off or
  not set up, the common Claude-only user); the removed Settings group said so in a note.
  The design decides between a quiet word for "on, nothing asks" and no word at all.
- `reviewToolView`'s `reviewer`, `notice`, `note`, `messageLink` and `warn` outputs
  are read by no screen now (the page draws no reviewer line, note or Accounts link; the
  Accounts page holds Make reviewer and the reviewer line). They are kept, not deleted,
  because two of them are the follow-up's inputs (`note` for "on, nothing asks",
  `messageLink` for the reason's route to Accounts) and the rule's cases, cited by the
  WP1 ledger by file and one by title (P3.4, row 14, "with the mirror note"), pin them.
  The follow-up removes what its design leaves undrawn, with their cases, before stable.
- The screenshots a user reads show the beta.38 page: `src/renderer/assets/training/step-vision.jpg`
  (the training step; the capture runs are `scripts/capture-training-screenshots.ts` and
  `scripts/readme-shots/stage/guide-images.json`, which now wait for `tool-vision`) and the
  README's. They need a recapture with the app, which a lane agent may not launch. Until
  then, the stand-in is the Snap e2e's own picture of the built page,
  `agent-tools-dark.png` (and `agent-tools-in-use.png`, the page with a chip on it), in the
  CI artifact `snap-e2e-windows-2025` (the pointer is off the rail, so no tooltip is in
  them). Before beta.39 is cut. (Release sweep, 2026-12-17: `step-vision.jpg` is now a crop
  of `agent-tools-in-use.png`, run 49972828823, to its first three rows, so that it shows
  neither a version nor an assistant's logo; the README shows no picture of this page.)
- `tests/unit/renderer/page-hidden-idle.test.tsx` (PAGE39's) still answers
  `agentTools.inUse` with the old row key `review` (:230-231) where the channel now
  answers `codexReview` and `claudeReview`. It does no harm (the page reads a key it
  does not find as nobody using the tool); PAGE39's owner can update it.
- `docs/USER_GUIDE.md` ("turn Codex or the built-in tools off") and the generic
  "built-in tools" mentions in the Feature Guide named the master loosely and were left
  as they were. The release sweep of 2026-12-17 says Agent tools in the user guide
  (:1258, :1263) and in the Feature Guide (:232, :433); the one mention left there (:439) is
  of the app's own tools, not of the switch.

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

WP1 settlement (the ledger and the manifest are untouched, as the brief says; the
`legacy-codex-gate` and `traceability` runs check that a cited path exists, not that a
quoted title does, so a green gate does not settle this). The ledger cites two test
titles that this PR deleted, in nine rows (line numbers in
`tests/wp1/legacy-codex-ledger.json` at the merge into the aggregate), each by the `path` of the file
it was moved out of:
- "one group, Bundled 3, and three rows in order: Vision, Agent Canvas, Code review"
  (`tests/unit/renderer/agent-tools-page.test.tsx`): quoted in the rows for
  `conductor-mcp-canvas-card.test.tsx` (lines 248 and 12626), `vision-sub-tool.test.ts`
  (288) and `conductor-mcp-page.test.ts` (12639: "one group, Bundled 3, and three rows in
  order"). It is now "five rows in order: Vision, Agent Canvas, the two review tools,
  Host screenshots; each name is visible text" (describe `tools-list`), with "has no
  Bundled label and no count" (describe `tools-head`).
- "the Agent tools page's review switches" (`tests/unit/renderer/code-review-tools.test.tsx`,
  a describe): quoted in the rows for `ConductorMcpPage.tsx` (4498),
  `ClaudeReviewSubTool.tsx` (4944), `CodexReviewSubTool.tsx` (4957),
  `ReviewSubToolCard.tsx` (4970) and `codex-review-sub-tool.test.ts` (12468). Rows 4944 and
  4957 also name `ReviewSwitches` in `CodeReviewTools.tsx`, which is deleted (the row's switch is
  now built in `AgentToolsPage.tsx` from `REVIEW_TOOL_ROWS` and `reviewToolView`). The evidence
  they point at now: the page's describe "a review that cannot run" in
  `agent-tools-page.test.tsx` (the switch disabled and reading off, its state word, its title
  and description, the second provider's own row, the master off moving nothing) and, for the
  rule, "every state a switch can be blocked in has a reason from the list, and a live one has
  none" in `code-review-tools.test.tsx`.
Also changed, cited by file only: `code-review-tools.test.tsx` (its Settings-component
cases are gone; the rule's cases stay, among them "P3.4 (row 14): keeps Codex review usable
while Claude Code is off, with the mirror note"; the review round replaced "reviewToolView:
the master" with "the tools master is not the rule's concern", neither cited) and
`settings-codex-tab-retired.test.tsx` (the source pin on the refusal string now reads "the
Agent tools page"; its call of the rule no longer passes a master).

### The review round (findings, and what each became)

Every finding of the two reviews and the UX review was dealt with, in commits on top of
the PR (red tests first, `a8fdd8264`):
- the settlement list above, and the ADR-009 note's list (was incomplete);
- the changelog lines are the brief's own words, and say where the account reviews use is;
  the claim that Setup's step "is now called Agent tools" went (its heading is a question);
- the push-to-browser tip no longer sends anyone to Settings, General, and the remote
  status tip says "the Agent tools page"; the tour's Settings card says "Most of what you
  just set up", because the tools chosen in setup now live on the Agent tools page;
- the rule has no master (above); the unread outputs are a named follow-up (above);
- stale comments that put Host screenshots in the Vision row or the toggles in Settings
  (`conductor-mcp-server.ts`, `providers/codex/conductor-tools.ts`, `settingsStore.ts`,
  `imageTransfer.ts`), pinned by a test so they do not come back;
- a test of the page inside the page host: hidden, a window focus reads nothing and the
  listener is let go; shown, one read and a listener (and the same with the page handed
  `active` the whole time, so the host alone is what stops it);
- the state word carries the reason too; px sizes; the setup recap names the tools and
  counts none;
- the e2e: the page's pictures take the pointer off the rail first (the rail's tooltip was
  in them), and the D13 check that drives a real tab takes one picture of the page with its
  `This computer` chip (`agent-tools-in-use.png`).
Not changed, with the reason: the switch's accessible description is still the whole
reason, not a `describedBy` to the state word (above); the page-hidden-idle test is
PAGE39's file.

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
- `src/renderer/utils/imageTransfer.ts` (a comment: Host screenshots is a row of its own,
  not in the Vision row) and `tests/e2e/snap-windows.spec.ts` (D13 takes a picture of the
  page with its chip).

### Screenshot-pair list (the Snap e2e job uploads them)

The page: `agent-tools-dark.png`, `agent-tools-light.png`,
`agent-tools-master-off-dark.png`, `agent-tools-master-off-light.png` (1280 by 800).
The shared off switch's ring, as built and with the ring taken off in the page (the
look before), each in dark and light, for its other users: `github-account-ring-*`
and `github-account-no-ring-*` (an account's feature row), `github-appwide-ring-*`
and `github-appwide-no-ring-*` (the app-wide features), `providers-ring-*` and
`providers-no-ring-*` (the Providers card). The page's own switches are the first
four. The read of the ring (drawn, then gone) is in `agent-tools-readings.json`. The page
with a chip on it, from the check that drives a real tab (D13 in `snap-windows.spec.ts`):
`agent-tools-in-use.png`. In every picture of the page the pointer is off the rail.
