## 2026-12-10 -- beta.33 lane SWP: the user-facing surface sweep before the cut

The AGENTS.md "User-facing surface sweep" for 2.1.3-beta.33, on branch docs/b33-surface-sweep,
base 41d4a6a50 (loop/beta/beta33-aggregate: beta.32 plus the merged b33 lanes L8, P0, V1, V2,
S1, PS, V3, S2.1.1, V4, SB and V5). Lane DB (Electron 45.6.1, Chromium 156, Node 24, and the
dependency floors) and lane CIX (CI only) merge after it and are included. Sources: each lane's
CONTEXT.d fragment and its "surface lines", git log origin/beta..41d4a6a50, and the review of
the released beta.32 against the approved mockups (Accounts and Machines v3, canvas
0ea53e5e02a94fb13646076c, R3, note a3; Sidebar and title bar v8; Switch Account v3; Accounts
page v2; Notices and dialogs v1).

The track this lane was told to use did not exist when the lane started; it was made from the
same clone the other b33 tracks are worktrees of, on the named branch and base, with its
node_modules a junction to the shared folder, as the sibling tracks have it.

### Surfaces, one by one

- What's New and CHANGELOG.md (`src/renderer/changelog.ts`): the 2.1.3-beta.33 entry, dated
  2026-12-10. Highlights; four new warnings (Ctrl+1 to 9 and Ctrl+Tab follow the sidebar's
  order; the GitHub button over the terminal is gone; a Mac you added takes no picture yet,
  with the path workaround; the canvas cannot open a remote file by its path, with the inline
  workaround); the beta.32 warnings that still apply, restated (CONTRIBUTING.md asks for it),
  with the carry question's new answers, Needs Check said for any update from a helper of an
  earlier version, and the way back to beta.32; 17 changes, each lane as a user sees it, and
  "Built on Electron 45 (Chromium 156, Node 24)". `npm run changelog` refreshed CHANGELOG.md
  and `npm run changelog:check` says it is in sync.
- Feature Guide and Ask Conductor (`src/shared/app-knowledge.ts`): Multiple Claude accounts
  (Switch account v3: the two groups, least used of the week first, the pill and the hours to
  reset, Other accounts and Sign in, the rows with nothing to press; the carry question's three
  answers; the carried workflow journals, #570; the header's claude.ai and Claude Code parts);
  the status line (its account opens Switch account; the usage strip is one row with +N);
  sessions (the tab order, the header's groups, the re-attach lamps and Restarting, the strip
  dimmed while linked); the Machines section (Other accounts with Sign in on the machine, not
  a notice); GitHub (the header's group, Configure, Ctrl+/); the Services overlay (the title
  bar's joined groups, no outage tint); Sentinel (its dot beside Services, a ring while off).
  Known issues, each with its workaround: image paste into a tab on a Mac you added (copy the
  picture there and type its path; the helper-tab paste entry now points to it); the canvas
  and a file path on another machine (send the page inline as canvas_render's html); Switch
  account on a machine whose sign-ins are not read yet (Check, then open it again); and the
  journals added to the entry about a conversation resumed on another account. No em dash.
- Tips (`src/renderer/tips-library.ts`): new tip.switch-account-list (the status line's
  account, least used first, Other accounts with Sign in). The Memory tip's "Full-text search
  spans the whole store" was untrue (MemorySearchResults.tsx matches a memory's name,
  description, project and file name only) and now says that. The carry tip says Carry
  conversation and New conversation; the helper-tab Switch Account tip says Sign in in the list,
  not a notice; the Services tip says the dot, beside Sentinel, and that the overlay (not the
  pointer, which names no machine since lane V3) shows which; the GitHub enable tip says the
  tab header's GitHub group and Configure. The v8 sidebar's two tips (search on overflow,
  compact view from the right-click menu) came with lane SB and are pinned here. Corrected
  by the fix round: one tip (tip.accounts-page-line) and the Feature Guide's Accounts section
  still described the removed beta.32 card (its usage mark); see
  2026-12-10-b33-surface-sweep-fix-round.md.
- The guided tour and the Feature Guide cards (`src/renderer/training-steps.ts`): Accounts
  (one pie of the week, the red 5h mark), Multiple Accounts (a Switch account line and its
  how-to), Machines (the dialog with Sign in; the carry answers), Settings (the Services dot),
  GitHub Sidebar (the header's group, not the button). No new page or panel came in beta.33:
  the Switch account dialog is the session menu's list as a dialog and is on the Multiple
  Accounts card. GuidedTour.tsx: nothing needed (its steps name nothing beta.33 changed).
- README: Electron 45; Switch account from a list or the status line; the account in the tab
  header; the Memory search; the GitHub panel from the header; the Services part and its dot;
  the strip on one row; Ctrl+1 to 9 in the sidebar's order. The sidebar screenshot still shows
  beta.32: an HTML comment above it marks it as owed, the snap job's sidebar-saved.png being
  the candidate. No picture was made.
- Strays: showcase-pages.ts calls Ask Conductor a card; BottomBar.tsx's comment no longer says
  "docked pill".

Nothing needed, with the reason: S1 (one output pipeline), S2.1.1 (the teardown ledger) and
P0 (the probes) change nothing a user sees, as their fragments say, so the guide claims
nothing for them; PS and CIX are tests and CI only; V4 (Copy on claude.ai) adds no control, so
only the changelog says it, and no known issue said Copy failed there; DB changes nothing a
user sees beyond the changelog line and the README's stack line.

### Tests

New: tests/unit/renderer/beta33-release-copy.test.ts (17 cases). Against the lane base's
surfaces it fails 14 of 17; on this branch all pass. Older pins moved with the words: the
beta.32 test pins its entry's order, not the top place, and the Services dot; the beta.31 test
the carry answers; app-knowledge.test.ts and the beta.29 test the Mac pointer. The fix round
brings it to 23 cases.

### Open

- docs/USER_GUIDE.md said the Services pill turns amber and to point at it for which card
  (:295), and gave the beta.32 Accounts card's usage mark (:456). Both were fixed in the fix
  round, which also fixed the carry answers there, and the beta.32 pin moved with them.
- The README's sidebar screenshot, owed to the owner (marked in place).
- The Mac paste entry promises no version; it says "not available yet".

### ADR-009 note for #320

No IPC, preload, MCP server, PTY argv, credential, updater or webPreferences path was touched,
and no file in the SSH statusline blast radius: the lane changed user-facing words, one code
comment and tests. Nothing to add to the pre-stable security round.
