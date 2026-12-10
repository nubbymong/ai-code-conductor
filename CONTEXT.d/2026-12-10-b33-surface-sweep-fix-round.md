## 2026-12-10 -- beta.33 lane SWP, the review fix round

The fix round of lane SWP (branch docs/b33-surface-sweep, base 41d4a6a50), after an
independent review of the sweep found 1 MAJOR, 4 MINOR and 2 NIT findings. Each is fixed in new
commits on top of the lane's. The lane's own fragment, 2026-12-10-b33-surface-sweep.md, is
corrected to match.

### By finding

- 1 (MAJOR), the beta.32 Accounts card in two surfaces: the Feature Guide's Accounts section
  said a card has a usage mark of two rails and a 7-day spark, and that the details show an
  8-day usage window. The Accounts page tip also named the usage mark. Lane V2 drew none of
  that (AccountCard.tsx and UsageCell.tsx: one pie of the week, no rail, no spark). Both now
  describe the card as built: its role, its sessions, one pie of the week with its share, a red
  5h mark only while the 5-hour window is the blocker, the hours to reset and the sign-in. The
  details show each limit as a pie with its share and its hours as one number, the 5-hour one
  only while it is the blocker. The next details sentence ("each with its dot ... in 2h 14m")
  also described beta.32 and is reworded; its pin in the knowledge test moves with it.
- 2 (MINOR), the test claimed more than it pinned: the beta.33 test now checks the Feature
  Guide and every tip for the usage mark, the rails, the 7-day spark and the 8-day window, and
  it pins the new card sentences.
- 3 (MINOR), the Ungrouped heading's Close: lane SB drew it plain
  (UngroupedSessionsHeader.tsx), so the one press that closed every ungrouped session in
  Running is gone. The beta.33 entry now has a warning that lists what is left: Close Session
  in a card's right-click menu, the tab's close button, or Ctrl+click several cards (Cmd+click
  on a Mac) and then Close All. The Feature Guide already said "Ungrouped has none".
- 4 (MINOR), the known issue's Check: a machine card shows Check only while it reads Needs
  Check (machines/Cards.tsx). The Check that is always there sits beside Last seen in the
  machine's bar (machines/Bars.tsx), so the workaround names that one first.
- 5 (MINOR), the user guide: the Services sentence ("the pill then turns amber ... point at it
  for which card") and the Accounts card ("its usage mark ... its figure") now describe the dot
  and the v2 card. The Switch Account passage in the same file still gave the old answers
  (Carry this conversation, Start a new conversation); it now gives Carry conversation and New
  conversation. The review offered this file to the lane, and the fix round took it because the
  brief says to fix every finding. The beta.32 pin on the old Services sentence moves.
- 6 (NIT), Services named two ways: the tip's short line, the How to open rows on two tour
  cards and four Feature Guide sentences said "Services pill". They now say "Services (first
  group)" or "Services in the title bar", or say that Services is a dot. The short line is
  "Services shows what runs in the background": the review's suggested wording is 62
  characters, and the earlier release-copy tests keep a short line under 60. Outside the older
  changelog entries, no surface says "Services pill" now, and the test pins that.
- 7 (NIT), Electron 45 before lane DB: the beta.33 test now reads package.json. Until DB merges,
  package.json pins 44 on a beta.32 version, and only that state passes. Once the cut bumps the
  version, or another major is pinned, the pin must match the major that the entry and the
  README name. Red with the version set to beta.33 and Electron left at 44 ("Expected 45,
  Received 44"); green with DB's 45.6.1.

### Tests

Run against the surfaces of the lane's first tip (ea4e121b7), the final tests fail 11 of 314
across the beta.33, beta.32 and knowledge tests, and each failure is a pin from this round. On
the fix round's tip all of them pass. The beta.33 test now has 23 cases.

### Open

- One commit subject from this round starts with a capital letter, which commitlint refuses.
  The commit was made before the check's answer was read. Nothing is rewritten (the lane never
  amends), and CI checks only the PR title.
- The Accounts section and one tip call the middle band yellow, while the changelog and the
  Switch account text call it amber. Both were left as lanes V2 and SB pinned them.

### ADR-009 note for #320

No IPC, preload, MCP server, PTY argv, credential, updater or webPreferences path was touched,
and no file in the SSH statusline blast radius. The round changed user-facing words and tests,
so there is nothing to add to the pre-stable security round.
