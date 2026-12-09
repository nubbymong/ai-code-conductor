## 2026-12-09 -- beta.33 lane V1: re-attach lamps and notices, from the VM review

From the Fable review of the released beta.32 (findings 2, 12, 13 and 22) and L8's open point 2.
The approved mockups it follows: "Notices and dialogs" v1 (owner, "Approved v1 - canvas
08b4724ed85379c60447085e"; its Re-attach, Restart and Close the app states; shown and not
objected to: re-attaching has no pulse, a kept tab is a light and a link mark, Close all sits
apart on the left) and "Accounts and Machines" v3 (canvas 0ea53e5e02a94fb13646076c, R3, note
a3). Where the code and the mockup differed, the mockup won. The owner's rules held throughout:
no explanatory sentence in a surface (planning #565), a reason only as a hover; gentle
transitions, nothing jumps, reduced motion respected; nothing moves the status line.

What changed (base fb8685b05):

- Finding 2 (MAJOR), the re-attach lamps. lane L15 left them to the surfaces that draw them
  (stores/tabLinkStore.ts: a tab's link is re-attaching, restarting or off until its session's
  first output). Now:
  - the tab (TabBar.tsx, styles.css .tab[data-link]): its lamp is a ring in its own colour, by
    one registered number (--ring) eased with the tab's light, so the fill and the ring
    cross-fade with no pulse; the open tab's light is low while linked. Reduced motion: at once
    (--m-light is 0ms there).
  - the header (SessionHeader.tsx, headerLampStyle and headerLineStyle): the lamp a ring at
    64%, the accent line at .26, both back on attach; said to a reader and on hover only
    (LINK_WORDS: re-attaching, restarting, disconnected).
  - the card (sidebar/Badges.tsx CardStatePill, sidebar/SessionRow.tsx): the pill's state is the
    grey dots (the idle grey, a new dots glyph) while re-attaching or restarting, and its own
    state fades back in (st-v-in) after; a link that is off is the disconnected mark and the
    card's alert. The card asks nothing (no needs-you amber) until its session is there.
  - the status line's Restart (components/RestartWord.tsx; SessionStatusStrip.tsx, its plain and
    terminal-only Restart; RemoteRestartControl.tsx, its trigger and its Restart item): one
    button that reads Restarting while the tab restarts and Restart again on the new start's
    first output; the word fades in and its box eases to the new width (no jump), at once with
    reduced motion. A press sets the link only when the restart went (markRestarting); a
    refused one changes nothing, and the press is never disabled. The program-only restart of
    a remote tab does not set it.
  - TerminalView.tsx settleOwnStart: a start that started nothing (a launch declined, refused
    before spawn) clears the tab's link, so a tab is never left Restarting with its screen held
    back at .1. One line, a judgement call: without it the Restart press above could strand a
    tab.
- L8 open point 2: the status line's account pill opens the one Switch Account dialog for its
  tab (switch-account/SwitchAccountDialog.tsx, useSwitchDialogStore), as the session menu's
  "Other accounts..." does. The strip's own account list (its rows, its pick handler, the
  ToolbarPopup it drew) is gone; ToolbarPopup stays for the Model and effort picker.
- Finding 12 (MINOR): the resume card's line under its title is gone from the card; the same
  words are the Don't open button's hover (ResumeSessionsPrompt.tsx resumeKeepsNote, kept so
  the provider-name ratchet's counts for the file stay as they are).
- Finding 13 (MINOR): Announce's hint is two key caps (Enter with Send, or Type under Type it
  only; Shift+Enter with New line), the sentence their hover; the cap's note is its state (Cut
  to 8,000 characters, 8,000 characters max), its reason the hover. The broadcast chooser drops
  its paragraph (the title and All (N) and Choose sessions state the choice; what All reaches is
  All's hover); with no session left it says No open agent session (the tab toast's words).
  command-bar/menus.tsx ConfirmCard draws no body when given none; an action may carry a hover.
- Finding 22 (NIT): the Close the app footer (KeepRunningDialog.tsx, styles.css .kr-btn): Close
  all and Cancel are bordered buttons, Keep running an outlined one (brand text, brand border at
  46%, brand fill at 16%), still focused first; Close all takes the danger tint under the
  pointer or the keyboard.
- tests/e2e/sidebar-refresh.spec.ts (the dispatched Snap e2e job): in the tab headers' test,
  two quiet tabs are told their helper is updating as main tells them, then attached by their
  stand-in's first output; three shots (sidebar-reattaching.png, tab-headers-reattaching.png,
  header-reattaching.png) and the readings of each ring. Kept inside an existing test so the
  job's time budget (snap-e2e-job.test.ts counts the spec's tests) is unchanged.

Runs (local, on this tip's code): typecheck exit 0. Every touched test and every test that
imports or reads a changed file (109 files, 2471 tests) green, with the provider-name ratchet,
the Snap job's budget test, and the WP1 legacy gate and traceability first and last. Each new
rule red under its mutant (a scripted run, one mutant at a time, the file restored after each):
29 mutants, all red: the tab's ring rule and its data-link, the header's ring, line and reduced
motion, the card's dots, its fade back and its reduced motion, the card asking while linked,
off as an alert, Restart never Restarting, its fade on the first draw and under reduced motion,
a refused Restart marked, Restart never marked (strip and remote menu), a start that started
nothing left Restarting, the account pill opening nothing, the resume note drawn again and its
hover gone, the Announce hint and cap as sentences, the chooser's paragraph, its All hover and
its empty-state sentence, an empty ConfirmCard body, and the Close footer's three buttons. CI:
the first dispatch (windows_tests) went red in Test part 4 of 4 on both Windows legs, one test:
reattach-lamps.test.tsx sliced styles.css on '.tab {\n', and a Windows runner checks the file
out with CRLF, so it read an empty rule. The test now reads the file with LF line endings and
asserts the anchor before slicing (green on LF and on a CRLF copy, red under the two .tab
mutants); a test that slices a source file on a newline has to do the same. A second dispatch
ran on the fixed tip, reported with the lane; no job was re-run.

Open points:

- The mockup also holds the status strip's telemetry, account and controls at .4 while a tab is
  linked. Not built: finding 2 does not list it, and it changes the strip at 1280. One line for
  the next pass if the owner wants it.
- The re-attaching shots in the Snap e2e spec are not run by this lane's CI (windows_tests
  only); their first run is the next snap_e2e dispatch.
- utils/switchAccountItems.ts switchItemHint has no caller in the app now (its tests still read
  it); left for the lane that owns that file.
- Finding 12 asked to remove the note; it is the button's hover instead (the rule allows a
  reason on hover, and the file's ratchet counts stay put).
- One commit's subject failed commitlint's subject-case rule; it was reverted at once and the
  same change committed again with a subject that passes (no amend, no history rewrite).
- No IPC, preload, main or other ADR-009 path is touched: no ADR-009 note for #320.

beta.33 surface lines (for the release sweep, not added here):

- Changelog: "A tab whose session is re-attaching or restarting shows its lamp as a ring on its
  tab and in its header, and grey dots on its sidebar card, each filling in when the session is
  back; the status line's Restart reads Restarting meanwhile. The account name on the status
  line opens the Switch Account dialog. The resume prompt, Announce and its chooser say less,
  and the Close the app buttons match the rest of the app's dialogs."
- Feature Guide: "While a tab's session re-attaches (after an app update, or while its session
  helper updates) or restarts, its tab and header show its colour as a ring and its card shows
  grey dots, with nothing to press; each fills in when the session is back. Restart on the
  status line reads Restarting until then."
- Tip: "Click the account name at the left of a session's status line to switch that session
  to another account."
