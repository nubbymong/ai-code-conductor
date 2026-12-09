## 2026-12-09 -- beta.33 lane L8, review fix round: the Switch Account menu and dialog (planning #550)

One independent review of the lane's first build found 6 MINOR and 9 NIT items and no blocker.
Every one was fixed or answered in this round (base of the round: 72ec5f860). Each new case in
the tests is red under its own mutant (a scripted mutation run, one mutant at a time, the file
restored after each).

What changed, by finding:

1. The status strip's account popup was a second Switch Account list that still drew the
   helper-tab marks ("signed in on <machine>", "not signed in on <machine>", and the
   earlier-install mark). The marks are gone from the strip's popup: its hint is the address and
   the state only. switchMachineMark and its type had no other reader and were removed with
   their cases (utils/hostAccounts.ts, utils/switchAccountItems.ts). The strip's pill itself
   still opens its own popup (SessionStatusStrip.tsx is not a lane file); making it open the
   same list or the dialog is a follow-up for the orchestrator, not done here.
2. Sign in on This computer is the Accounts page card's path: the line's reason (a duplicate or
   wrong-account profile) travels with the sign-in tab (SwitchRow.signInProblem), and when the
   sign-in lands the list reads the account's sign-in (quiet) and its figure (the same one-profile
   read the page's own sign-in again makes) again, so the row leaves "Signing in" for what it
   now is. A newer reading from main beats an older one the page last showed (mergeUsage), so a
   stale "needs sign-in" line in the page's memory cannot hold the row back.
3. In use counts the sessions kept on each machine as the page does. The page keeps its last
   read of them in memory (useAccountSessions accountsKeptSessions); the list merges it. No
   read of its own on a right-click. Before the page has been shown in a run the kept sessions
   are not counted: the same as the first build, then; after, as the page.
4. The carry question carries the target account's id (SwitchChoiceRequest.toId) and finds its
   dot by it: two accounts that share a name (the mockup's Primary and Default) both get their
   dot. Only the default account, which has no profile, is named without one.
5. The no-sentence helper runs over the menu's list (this computer and another machine), the
   dialog (both), the carry question and the notice-driven dialog. Each is red when a sentence
   is drawn in a span.
6. The approved v3's two details: group headers in the text colour (the mockup's .sw-gh), and
   "Signing in" as plain muted text with no border and no fill at full strength (the mockup's
   .swd-end .lb:disabled).
7. Band edges (the pill amber from 70, the mockup 50): kept; answered in the open points.
8. A folder that carries an earlier install's mark no longer says "Used by the app on another
   computer", which may be untrue: its line is "Used by another install", true either way and
   with no earlier-install word. A folder known to be the app's on another computer keeps D54's
   line. No Adopt either way.
9. signInHintText (its only reader was the notice dialog this lane replaced) is removed with its
   cases. The notice's other fields (identity, state, machine name, elsewhere, adoptable, signed
   in there) are still built by hostAccountsStore and helperSwitch and are read by nothing in the
   renderer now; they touch the Adopt path, which waits for planning #520, so they stay. The
   remote-control field of the provider sign-in words is data nothing reads now, in a shared
   file outside the lane, and stays.
10. An account the page has no line for is drawn with a neutral dot (the muted text colour), not
    a made-up identity colour (SwitchRow.colourKey is null for it).
11. A machine gone from the Machines list between the dialog's draw and a press says "Not on the
    list" (D57's code line), not a missing SSH config.
12. The menu is role=menu with every item a menu item; it takes the keyboard as it opens and
    gives the focus back as it closes unless something else (Rename's field) took it. Up and
    Down step through the items showing (Down first goes to the first account it can switch to),
    Home and End go to the ends, Right on Switch account opens the list and goes to its first
    account, Left folds it and goes back to the item, Tab closes the menu (Escape already did).
13. Tests the plan listed that were missing: a menu on another machine with exactly one account
    signed in there, no machine name or sign-in word on any menu row, and the machine's own
    sign-in as a switch row in the model test.
14. Sign in and Not read (and the bar's inactive "Not read") now read D54's one table
    (shared/account-state-words.ts), no second copy; a test fails if a literal comes back.
15. The dialog's `now` (the tab's account id) is `onAccount`.

What each upgrader case draws is as in the first fragment, with these changes: an account the
page has no line for has a neutral dot; a folder with an earlier install's mark has "Used by
another install" as its hover; a profile's Sign in that lands refreshes its row.

Runs (local, on this round's code): typecheck exit 0; every touched test and every test that
imports a changed file green; the WP1 gate green first and last; the repo's CI guards green.
CI: one dispatch on the round's final tip, reported with the lane.

Open points:

- Band thresholds (the one question that needs the owner): the pill is amber from 70 and red
  from 90 (the app's one rule, as the Accounts page's dot); the approved mockup drew amber from
  50. Only the 50 to 69 band differs.
- The strip's account pill still opens its own popup, not the menu's list or the dialog.
- The kept sessions count only once the page has been shown in a run (above); they can be as
  old as the page's last read.
- The notice's unread fields and the remote-control words data (finding 9) wait for planning
  #520.
- No IPC, preload or main file is touched, and nothing in the SSH statusline blast radius: no
  ADR-009 note is needed.
