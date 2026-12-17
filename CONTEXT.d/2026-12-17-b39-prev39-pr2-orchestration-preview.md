## 2026-12-17 -- b39 PREV39 PR 2: the Orchestration preview takes the Cloud Agents page

What it is. The page under the view id cloud-agents (CloudAgentsPage.tsx, still the
sole default export of its file, so no saved page tab moves) is now the owner's
clickable preview of an orchestrated project: eight chapters, Plan to Status, of mock
data. It draws with WebGL (three 0.187.0, one canvas) and with SVG paths where a
computer gives no WebGL2 or loses its context. It starts nothing, sends nothing and
asks the network for nothing; the only thing it reads is the saved agents' list, for
Earlier agents (PR 1), which now sits in the pane's header beside Close. The rail
button and the tab read Orchestration preview; the view id, data-tour anchor, file and
e2e spec name keep the old words.

Owner questions, taken at their defaults. Q1 the sample project is named `Sample
project` (one line of data, pinned by guards.test.ts). Q2 the rail and the tab read
Orchestration preview, the pane's own header keeps Advanced Orchestration Preview, and
one flow glyph, defined once in page-tab-meta.tsx (FLOW_PATH, FlowIcon), is used by
the rail, the tab, the pane's header, the board's emblem and the Coordinator's mark;
the cloud glyph is gone from the rail and the tab. Q3 src/main/cloud-agent-manager.ts
is kept as it is. Q4 the Reviewer's label is Review, a middle dot, other harness: one label in
the data. Refinements taken: F2, F4, F5, F6, F7, P1, P2, P3, P4. Left to the preview's own
agent: F1, F3, F8.

Vendored source: the round 5 preview build of 14 Dec 2026 (rounds 6 and 7 are not
vendored; this run was told round 5). Digests at the copy (sha256, first 12 hex):
CloudPreview.tsx 390d40d944d6 (now OrchestrationPreview.tsx), Board.tsx 8223b104f52b,
Inspector.tsx 0703a7ac8b4d, Icons.tsx f30df09640a2, Paths.tsx 05eb999a443e, scene.ts
51a1e9dfd7c5, layout.ts c4b48fb15d83, scenario.ts 472de125b4e7, usePreviewState.ts
f47731aff9a8, styles.css d1f7c3f2518e (now orchestration-preview.css); tests
preview.test.tsx f93329f6a1c3, Paths.test.tsx 9d6001e7ae26 (now paths.test.tsx),
layout.test.ts 1e091bd26774, scenario.test.ts 41c1e075b4d4. The copy commit changed two
things in the files and nothing else: the exported component's name and the
stylesheet's import. Everything below is a change made after it, each with its own
red test.

Every change to the vendored files, against those digests:
- scenario.ts: project.name is Sample project; hosts carry a `kind` (windows, linux,
  macos, linux); accounts carry `harness` (claude or codex) and no `band`; models are
  keyed by harness; the Reviewer's label; roles are state lines (two halves joined by a
  middle dot, such as Builds a change and own branch; no trailing punctuation);
  no task `purpose`; owner duties carry no scope line except Jess's; no `holderInfo` and
  no `ui.pinnedBy`; chapter 8 reads Status; Verification's wires are request-checks and
  evidence-approval only, and `detours` names the chapters that draw the review loop
  inactive; `rulePin` is built from the rule's person and time.
- layout.ts: INACTIVE_WIRE ('text-muted') is the one token for an inactive wire; the
  review loop is drawn inactive; the evidence wire follows the chapter's list.
- scene.ts, Paths.tsx: an inactive wire and its end dots use that token in WebGL and in
  SVG; Surface sets `data-drawn-theme` on its canvas after every draw (the one hook
  the tests and the page check read). An unused `mix` is gone.
- Icons.tsx, Board.tsx, Inspector.tsx: the harness is the app's HarnessPill, the usage
  is the app's UsagePie (band from ragFor: amber from 50, red from 90) with the hours
  from the app's ResetHours, the machine mark is the app's MachineGlyph (the drawn OS
  paths are gone); the key glyph is KeyMark; the model line is data-started; the
  decision view is headed Approval rule with one Pinned line and no note; the
  Inspector's account pair reads the pie; the flow glyph is FlowIcon (Icons' own flow
  path is gone).
- OrchestrationPreview.tsx: an optional `actions` slot at the end of the header, and
  the header glyph is FlowIcon.
- orchestration-preview.css: usage band colours come from the app's tokens; .nc-mark,
  .nc-pinline, .nc-bar-end and the data-started rules are new; .nc-reset, .nc-sr-only
  and .nc-usage i were dead and are gone.
- Inspector.tsx and usePreviewState.ts: two effects (the inspector's scroll and focus
  reset, the focus restore after a detail closes) run on useOnChangeLayout, because a
  page kept under the page host runs every effect again at each show.
Ported tests: the four source tests, with their imports adjusted, a dom.ts helper, and
'Mission control' read as 'Status' where it was asserted.

Why it is shaped this way.
- The pane is a lazy chunk. CloudAgentsPage loads it with React.lazy from its named
  export and shows an empty box in the stage colour while it loads (no text, no
  spinner), so three, the pane and its stylesheet are fetched when the page is first
  shown and the entry script holds none of them. A test reads that no file outside the
  folder imports the pane, three or the stylesheet statically.
- Earlier agents' dialog is drawn through PagePortal. The pane's box is a size
  container with overflow hidden, so a fixed dialog inside it would be placed and
  clipped by it, and the pane's unlayered button rules would restyle its buttons.
- page-effects-run-once: four observer and measure effects of the pane stay as they
  are, each with its reason in the ratchet's list (MAX_ALLOWED 51 to 55).
- motion-census: the one Web Animations use, the handoff packet's single run (none
  under reduced motion), is listed by file and count in ANIMATE_USES, with a case
  that shows a second use and a use elsewhere red.
- The sample's text is the owner-reviewed preview text; nothing was added to it, and
  the data's only changes are those listed above.

Build. package.json build.files names `!node_modules/three` (electron-builder adds the
folder's contents to a pattern with no dot and no wildcard), because main and preload
keep their dependencies external and nothing there imports three;
tests/unit/scripts/three-packaging.test.ts holds that (five forms of import, the
pattern, and NOTICE naming three.js 0.187.0 beside the splash's r160). dependency-floors
holds three at 0.187.0, top-level copy. three and @types/three are exact versions; the
lock was regenerated with --package-lock-only.

Measured on a local build of the build's tip, before the review fixes (electron-vite build): the entry script
index-Y317sLVR.js (8,397,274 B raw, 1,981,901 B gzip -9) holds no isWebGLRenderer, and
exactly one chunk does, OrchestrationPreview-CTmXFqf5.js (1,167,507 B raw, 214,361 B
gzip -9), with its stylesheet OrchestrationPreview-qbTth_EK.css (30,972 B raw, 6,714 B
gzip -9). index.html names neither. The CI build, which installs the lock's versions,
makes slightly different files, and its numbers are the ones to quote (below).

CI readings. The build's run: one dispatch of ci.yml on 6d84e4f81, the build's tip and
before the review fixes (the fix round's commits that change source follow it), with
windows_tests, snap_e2e and windows_installer (run 49953767545). The first four bullets
below are that run's; the last is the run on the real tip.
- Snap e2e, the page check, retries off: 3 of 3 passed (2.2 s, 1.6 s, 10.5 s). The
  runner gave WebGL2, so the WebGL path ran (the spec logged it); the window was
  1280 by 720. Over the whole spec 69 WebGL contexts were made, 45 of them the
  pane's, never more than one pane context live at once and none live after the
  tab was left, and no terminal canvas on the page lost its context in twenty
  visits (the 45 is what the page host's double build showed: a return made two, see Review
  round 1). The built entry script index-CSnnyyIi.js (9,109,174 B) holds no
  isWebGLRenderer; the one chunk that does is OrchestrationPreview-CZzRDfBM.js
  (1,275,467 B raw; gzip was not read from the CI build).
- Windows installer job: the test installer AI-Code-Conductor-2.1.3-beta.38.exe is
  416,995,537 B; the published beta.38 installer is 416,528,960 B, so +466,577 B
  (+0.11 percent), counting the lazy chunk and anything else the branch has taken
  since beta.38. Each app's resources/app.asar is 267,633,387 B (x64 and arm64);
  win-unpacked is 692,079,053 B and win-arm64-unpacked 690,599,389 B. No earlier
  run kept an app file list, so there is no beta.38 app.asar to set beside it. That
  the installer grew by half a megabyte, where three's build folder alone is 6.9
  MB before compression, is consistent with node_modules/three being left out; it
  is not a listing of the asar.
- Unit matrix on the Windows parts: parts 1 to 3 green on both runners, part 4 red
  on both for the WP1 gate's two cases only (11,662 tests passed in it).
- Not run, and not needed: remote_helper_e2e (no remote path), helper (no helper
  source), codex_rc_version (no Codex launch line), snap_e2e_paste (no paste code).
- The run on the real tip, 49963503832 at 8e33eb3e6 (the same three inputs, after the review
  fixes): the page check 3 of 3 passed; the pane's WebGL contexts made rose from 3 to 23 over
  the twenty visits (one per return); the test installer is 416,980,139 B; red for the WP1
  gate (Test part 4 of 4 on both runners, settled by the two ledger rows of 44e5d9330, below)
  and for the fifth case of the hang record spec (the known launch stall, not this lane's).

The page check (tests/e2e/cloud-agents.spec.ts, same file, same CI step) is three
tests: (1) the tab opens on the preview, ArrowRight and Home walk the eight chapters,
no http or https request is made, and the built entry script holds no isWebGLRenderer
while one other chunk does; (2) after a WebGL probe, at most one live pane context,
a theme flip repaints the same canvas, a forced loss shows the SVG paths and a restore
the canvas, leaving the tab leaves no live pane context and coming back makes EXACTLY one
(paneMade rises by one; the first build only asserted the live count, which is why a
second, thrown-away context per return went unseen); (3) four shell tabs, twenty visits to
the tab and back, no terminal canvas on the page holds a lost context and the visits make
exactly twenty pane contexts, the header keeps Close as its rightmost control on its row
(and the chapter strip inside its width where the pane is 1024 px or wider, always at 1366
by 768), then Earlier agents lists both saved agents at 1280 by 720 with 400 lines of
output and the saved file is byte for byte as it was. The spec names which
path ran (WebGL or SVG) in its log and its annotations. The shell tabs are made through
the config editor (createLocalTerminalConfig), not seeded in session-state.json: a seed
comes back behind the Resume previous sessions prompt (session-restore.spec.ts). The old third case (a start or retry refused with
the retirement words) is not in the spec any more: cloud-agent-dispatch-ipc.test.ts
holds both refusals on the handlers, and the bridge methods it called go in PR 3. The
job's minutes are 150, 183 and 197 (the page check is 6 minutes, from 2.5).

WP1 legacy Codex gate. Red by this PR's own move, as in beta.37 and beta.38: MANIFEST DRIFT,
and two UNMATCHED paths, src/renderer/components/orchestration-preview/scenario.ts [P11]
(seven lines with the word, the accounts' and models' harness ids as data, and one line of
sample text) and tests/unit/renderer/orchestration-preview/scenario.test.ts [P13] (three
lines). Settled on the lane by commit 44e5d9330, after the review fixes: the two ledger rows
(both 'added', each naming its tests) and the rewritten manifest, read on that tree with
scripts/wp1/legacy-codex-manifest.mjs --write to a scratch file outside the repo: 1277 paths
matched of 4560 scanned (5588 tracked), and
  pathDigest      063f2eb43c8f39254995a86bfd11158e23bf988062c07832d446cede22d0574d
  predicateDigest 100a1233edebdc39a5f9004d3fba980a89ebb15b25872e52076386bc84b03153
The ledger was bound to manifestPathDigest 815f6fe32bef62ee13944d3c3f5814550a3c8f5ca176574322a7d83df8334f67
and is now bound to the pathDigest above. The gate and the traceability test, 46 of 46, are
green on the lane's branch and on the merged tree of the merge into beta.39. The review fixes
added no matched path (none of the new files holds the word) and removed none.

Review round 1 (an independent review of 9d43f9807; each finding fixed as a red test, then
its fix, in new commits on top).
- Escape in the Earlier agents dialog (major): the dialog is drawn on the body, but React
  bubbles its keys up the React tree to the pane's root handler, which closed the detail behind
  it and kept the key from the focus trap. The root handler now ignores a key whose target is
  not inside the pane. A case selects a card, opens the dialog, sends Escape from the focused
  control in it, and expects the dialog gone, the detail kept and focus back on the entry.
- A return made two WebGL contexts (major): the page host hides a page with React Activity, which
  runs every effect again at a show. The surface built a stage, then the visibility effect began
  with 'not in view', dropped it, and the observer's first report built a second (1, 3, 5
  stages over the shows; the first dispatch's 45 pane contexts for the spec's visits). Whether the
  board was in view is now kept in a ref that outlives a hide. The lifecycle tests now run the pane
  under the real PageHost (four shows: one stage each, none live while hidden, never two live), and
  the page check asserts paneMade rises by exactly one per return and twenty over twenty visits.
  The earlier sentence in this fragment, that coming back makes one, is true now and was not before.
- The board's scroll went back to the top at each show: that effect is now useOnChangeLayout on the
  chapter; the chapter strip is still centred again at each show (a hidden strip loses its scroll).
- page-hidden-idle drew only the Suspense fallback for this page and passed on 'more than 50
  characters'. The case now waits for the lazy import and asserts the pane's .nc box at the show
  and at the return; with the pane drawn the hidden page still sets no timer, interval or frame,
  observes with no ResizeObserver, makes no WebGL context and commits nothing (60 of 60).
- The short pane's header (major, found twice): under 710 px of height the title bar and the
  chapter strip share one row and the page's actions sat inside the title bar. Measured in headless
  Chromium with the real stylesheet and tokens and the app's Inter (a scratch harness outside the
  repo), with two saved agents: at a 1024 by 600 pane Close was at x 361 to 387 (247 to 273 with none
  saved), the title wrapped to three lines (120 by 45 px) and the strip had 625 px for the 691 it
  needs, so chapter 8 was off screen with its scrollbar hidden. Now the title bar's own box is
  taken away in that layout (display contents), so the title, the Guide chip, the strip, then
  Earlier agents and Close share the row in that order: Close ends at 1012 of 1024, the title is two
  lines (134 by 30), the strip has 660 px for 647 (13 spare), and the header is 43 px. The Guide
  chip is its icon with an aria-label in that layout, the strip and the entry are tightened, and a
  hairline sets the actions apart (here, and from the 'Guided walkthrough' label in the tall
  layout). Also measured: 1110 by 668 and 1280 by 640 fit with room; at 900 and 790 px wide with
  agents the strip still scrolls (the active chapter is centred, as the round 5 build did) and has
  no cue for the chapters off screen: a limit, not fixed here. jsdom lays nothing out, so the unit
  file header-layout.test.ts pins the stylesheet's rules for that layout and the page check measures
  it in the app (Close is the rightmost control on its row and within 24 px of the pane's edge at
  1280 by 720 and 1366 by 768; the strip does not scroll where the pane is 1024 px or wider, and
  always at 1366 by 768; the numbers are logged).
- A failing pane reached the app's error screen, which replaces the whole window: the page now holds
  it in a boundary of its own and draws the shipped PageFrame with the page's title, Earlier agents,
  Close and 'Preview unavailable' (a throw while drawing, and a chunk that will not load: both
  cases). The lazy import's rejection is kept by React.lazy, so there is no retry; Close is the
  action.
- Smaller ones: chapter 6's lead reads 'Codex hands off to Claude.' (it said Claude Code, which no
  pill shows; the word stays in scenario.ts, already a matched file); the project button is named
  Project, a dot, Sample project; the pane's content box is a div (one main landmark); a weekly
  reading is role img with one spoken name (harness, Weekly usage, share, Resets in N h) and the
  session inspector heads its pill with the board's overline; an open row of Earlier agents whose place
  is gone from a shorter list (the folder changed between shows) is closed, not read; the What's New
  line drops the sentence about WebGL and loading; the Font and Size hint for Panels (SettingsPage.tsx)
  and two PageFrame comments no longer name Cloud Agents or Vision (now Agent tools); the retired words'
  comment and Earlier agents' comment no longer say they are on the Cloud Agents page.
Reasons for files outside the brief's list: SettingsPage.tsx and PageFrame.tsx (the hint and two comments
that named the page, from the review), tests/unit/renderer/page-hidden-idle.test.tsx (the case that
proved a box and not the pane), PageHost is read and not edited.
Not changed, with reason: nothing of the review was dismissed.

User-facing surfaces, each done or recorded as needing nothing: changelog.ts (two
lines in the beta.39 entry, and Earlier agents' line now says it is in the preview's
header) and CHANGELOG.md; app-knowledge.ts (the pages and Machines sections; no
known-issues entry, because where a computer gives no WebGL the pane falls back by
itself and there is no workaround to offer); tips-library.ts (one tip, no button, since
a button would target the retired view id); the tour's rail card; README.md and
docs/USER_GUIDE.md; the feature request form's area. No Feature Guide card and no
README screenshot this beta: the app was not launched to take one, and a shot of the
old retired line would be worse than none. The Font and Size hint for Panels in Settings
(SettingsPage.tsx) no longer names Cloud Agents or Vision (the preview sets its own sizes), and the
What's New line for the page carries no word of how it is drawn or when its code loads. PRIVACY.md needs nothing: the preview makes
no request and reads only the saved list, and its cloud agents sentence stays true.

Remote. Earlier agents and the preview have no remote side: the saved list is
CONFIG/cloud-agents.json on this computer, and nothing in the preview reaches a machine.

ADR-009 note. A beta defers the adversarial pass; none was run. Security-sensitive paths
this PR touches: a new runtime dependency, three 0.187.0, renderer only (imported by
scene.ts alone, bundled into a lazy chunk, left out of the installer's node_modules, and
guarded against any import from src/main, src/preload or src/shared). It touches no IPC,
preload, MCP, PTY argv, credential, updater or webPreferences code: PR 1's two read
channels (cloudAgent:list, cloudAgent:getOutput, each answering the app's own window
only) are unchanged here.

Left for PR 3 (dead code, a later run): NewAgentDialog.tsx; agent-hub/ (both files,
AgentHubOnboarding.tsx still holds the cloud glyph path); cloudAgentStore.ts; the
seven bridge methods; the five write handlers; seven channel constants;
cloud-agents-retired.ts; fifteen stale store mocks; the provider-name ceilings.

Review. Round 1 (Opus review and Fable UX review: 4 MAJOR, MINORs, NITs), a Sonnet fix round, then
an Opus recheck: PASS, with three NITs, folded at the merge into beta.39.
- The CI readings above said run 49953767545 was on the tip and that this note was the only commit
  after it. That was false: the fix round's commits that change source follow it. The run was the
  build's, before the review fixes, and the run on the real tip is the last reading. 'A local build
  of this tip' now says the build's tip.
- The lifecycle case 'makes none at a show when the pane is not in view then, and one when it comes
  into view' hid and showed the pane while it was in view, and only then reported it out of view.
  A mutant that set the remembered in-view flag (Paths.tsx) to true at every hide left the preview's
  unit tests green. The case now reports the box out of view first, hides the page, shows it with the box still
  out of view and expects no new stage, then reports it in view and expects one; on that mutant it
  fails (a stage made at a show for a pane out of view: 2 where 1) and the file's other 20 cases pass.
  Its fake observer's first report is now what the box is then, as the browser's is.
- Known limit, not fixed: in the one-row header (a pane under 710 px of height and 790 px or more
  wide) the Tab order does not follow the picture. Measured at 1024 by 614, focus goes Guide, Earlier
  agents, Close, then back to 1 Plan and along the chapters, because the actions are before the
  chapter strip in the DOM and the stylesheet's order only moves them after it. The two-row header is
  right. The fix the review named (the actions slot after the chapter nav in the DOM, placed at the top
  right of the title bar in the two-row layout) is not a small move: it needs the actions positioned
  over the title bar at each of its heights (43, 38, 35 and, in a short split pane, 26 px: orchestration-preview.css :369-370) and cannot be measured here, with no
  browser, so it is left for the preview's next round.

Line citations at the merge into beta.39, read both ways at the merged tree. This lane's own: the PR 1
fragment's cites into shared/types.ts (:692), main/index.ts (:1050), preload (:998) and README.md (:72)
read true; its electron.d.ts cite was a slip before the merge (:933 where the Earlier agents block starts
at :937) and now reads :937. The other beta.39 fragments' cites into files this lane changed: the Agent
tools page 1 fragment's boot start in main/index.ts moved :1545 to :1546 (this lane added one line, a
comment, above it at 1049), and the preload bridge cites moved by the two lines this lane added at 998:
containers-under-machines :1781 to :1783, tokenomics-asleep :1809 to :1811, logs-idle :1436 to :1438; and
the Agent tools page 2 fragment's page-hidden-idle.test.tsx cite (the old row key `review` of
`agentTools.inUse`), which moved :225-226 to :230-231 with this lane's edit to that file (read again at the tip).
Did not move: logs-idle's electron.d.ts:556 (above the lane's lines at 937); the spawn-parts fragment's
types.ts:1146 (src/main/providers/types.ts, not a file of this lane); the container fragments' index.ts
:1177 and :1531 (src/main/remote-helper/index.ts); the Agent tools page 2 fragment's USER_GUIDE.md :1256
(above the lane's hunk at 1369), and the app-knowledge.ts cites of the opens-a-shell fragment (the lane
edits two lines of it in place). No ADR from 054 on cites a line.
