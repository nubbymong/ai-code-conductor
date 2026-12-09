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

Review fix round (an independent review of the lane found one MINOR pair and four NITs; MINOR
2 and the four NITs fixed, MINOR 1 fixed in part: see its entry and open point (a); new commits
on top):

- MINOR 1, Restarting could end before the new CLI was back, in part. A Restart is pressed over a
  running PTY, and pty:data carries no spawn token, so a byte of the ended run that was already on
  its way read as the new start's first output and ended Restarting at once, the word jumping
  back. TerminalView now counts output for a Restarting tab only after the tab's start came back
  as started; only output that arrives BEFORE the start lands is set aside (first written as a
  per-view flag, startLanded; kept by tab since the recheck round, see
  2026-12-09-b33-v1-recheck-fixes.md). If nothing else follows it, the link is given back
  EARLY_OUTPUT_GRACE_MS (1500 ms, stores/tabLinkStore.ts) after the start landed, so a screen is
  never held back for good. NOT handled: a new PTY's first frame that arrives after the start
  landed still ends Restarting before the CLI has drawn (open points a and b below). Only
  Restarting is gated: a kept session's replay may be the first output of an attach, so
  attaching still ends on its first output as before.
- MINOR 2, the Restart button did not look or behave as the approved Restart state. While the
  tab restarts it is raised (primary text, a subtle border, a 7% fill: RESTART_RAISED_STYLE,
  RestartWord.tsx; ui/RowMenu.tsx `held` for the remote trigger), takes no danger tint under the
  pointer, and a press does nothing (aria-disabled, no restart() call: the strip's two buttons,
  the remote trigger and its Restart item; the one-click program offer was left drawn and inert,
  and is not drawn while the tab restarts since the recheck round). Only for Restarting:
  the mockup's .4 dimming of every control while linked is not built (open point 1), so a
  re-attaching or off tab keeps a plain Restart, which is the user's way out of a link that does
  not come back. Because an inert Restart must never be the only thing left, a Restarting tab
  whose process ended before it said anything is given back at that exit (TerminalView's exit
  handler; an exit before this view's own start came back is still the replaced run's and is
  dropped, as before).
- NIT, the card's fade back from the dots was sticky: once a card re-attached, every later still
  mark (working back to idle) faded in. Now only the first still mark after a link does
  (sidebar/Badges.tsx CardStatePill).
- NIT, the Close the app footer's three buttons took a DialogButton variant and had its inline
  colours nulled out. They are plain buttons with the .kr-btn class and no inline style
  (KeepRunningDialog.tsx KeepRunningButton).
- NIT, the strip's account popup's leftovers: switchItemHint (utils/switchAccountItems.ts) had
  no caller left, so it is gone with its assertions (the tests read item.detail and item.state
  directly), and the pill's wrapper is no longer `relative` (it anchored the popup; it keeps
  shrink-0).
- NIT, the Announce cap's hover is a keyed word (ANNOUNCE_WORDS.capHover), said once.
- NIT, the re-attaching shots had never run. This round could not change that (CI is dispatched
  with the same inputs as the last green run: windows_tests only), so their selectors and steps
  were read against the code instead: the tab shell's data-link and data-tab-key (TabBar.tsx),
  the card's data-session-id and data-link (SessionRow.tsx), card-link-dots and the pill's
  data-state (Badges.tsx), the header lamp's testid, data-link and aria-label (SessionHeader.tsx
  and LINK_WORDS), the remote:helperUpdate notice (utils/helperUpdate.ts) and the stand-in's
  write path. The first run of the shots is still the next snap_e2e dispatch.
- A test in remote-restart-control.test.tsx now resets the link store before each test: its
  earlier Restart press leaves the tab's link restarting (nothing there draws the terminal that
  ends it), which the inert offer rightly refused to act on.

Runs of the review round (local): typecheck exit 0 (tsbuildinfo deleted first); the repo guards
and every test that imports or reads a changed file, with the lane's touched tests (505 files
run, 65 host-quarantined files left to CI), all green; 24 new mutants each red (the end-signal
gate, its grace, its landing and its exit rule; the raised look, the press guard, the hover,
aria-disabled and the held trigger; the sticky fade; the footer's inline style; the pill's
wrapper; the cap's hover); the WP1 legacy gate green first and last. CI: one dispatch on
the final tip with the same input as the last green run (windows_tests only), reported with the
lane; no job re-run.

Open points:

- (a) A first frame after the start landed still ends Restarting. On local Windows the new
  PTY's first frame (ConPTY's) usually arrives just after the start's answer, so the word goes
  back to Restart before the CLI has drawn anything. The end signal (which output means the CLI
  is back) is lane L15's decision to make; this lane only keeps the ended run's bytes from
  counting.
- (b) EARLY_OUTPUT_GRACE_MS = 1500 is a judgement value: long enough for a start's own first
  frame to follow output that came early, short enough that a screen is never held back for
  good. It has no measurement behind it.
- The mockup also holds the status strip's telemetry, account and controls at .4 while a tab is
  linked. Not built: finding 2 does not list it, and it changes the strip at 1280. One line for
  the next pass if the owner wants it. (With it, the mockup's inert Restart would apply to a
  re-attaching tab as well.)
- The re-attaching shots in the Snap e2e spec are not run by this lane's CI (windows_tests
  only); their first run is the next snap_e2e dispatch.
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
