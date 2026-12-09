## 2026-12-09 -- beta.33 lane L8: the Switch Account menu and dialog (planning #550)

Built from the owner-approved mockup "Switch Account menu and dialog" v3 (2026-12-09, "Approved
v3 - canvas 3cf08e6dd503d4b516a60166", no notes; v1 and v2 were rejected). The owner's
direction it implements (review R2, note a2): a clear split between the accounts in use and not
in use, whatever machine; Not in use at the top; each group by least usage first, from the same
source as the Accounts page; a RAG pill with the weekly percentage and the hours to reset. And
the owner's rule of 2026-12-09: adoption and migration happen once, in the first install or
update flow, never offered later, so this list has no Adopt row and no migration words.

What changed (base 0ef8e3dde):

- accounts/useAccountsPageData.ts, accounts/useAccountSessions.ts: exports only, no change to
  the page. accountTabs is the hook's former useMemo body (the page's tab rule);
  accountsPageShown is what the page last showed; readRecord and readHeld are the page's reads
  of the app's session record and the sessions held on This computer.
- accounts/words.ts: the list's words (Switch account, Not in use, In use, Other accounts...,
  Sign in, Close, the pill's text and hover, Switch to, Carry conversation, New conversation,
  Cancel).
- switch-account/model.ts (new, pure): each row from its Accounts page line: cardUsage's share
  of the judged window (#564: the week; the 5h window only while it is at 100 and the week is
  not) and the hours to that window's reset (cardReset, one number rounded up); the band by
  ragFor (the page's dot rule: green below 70, amber 70 to 89, red from 90; no share, none);
  two groups, Not in use then In use (the ledger's entry.inUse), each least used first, no
  share after every share, ties by the sooner reset then the page's order; the role beside the
  name (cardRole: Primary, or a provider's Default); and the action on the tab's machine.
- switch-account/useSwitchList.ts (new): one tab's list, read the way the page reads: the page's
  lines over the stores, what the page last showed, main's last known figures (lastKnown, no
  network), the quiet sign-in re-read, the session record and held sessions, merged by
  sessionsOnAccounts; another machine's sign-ins from its last read (hostAccountsStore). Reads
  run once per opening and are kept while the app runs.
- switch-account/SwitchRows.tsx, SwitchAccountDialog.tsx (new): the shared row parts and the
  dialog. HostSignInNotice.tsx: its NoticeDialog (and hostNoticeText, its text) is replaced by
  the dialog; the host, its listeners and runners, the Adopt question and its message are as
  they were. The dialog the session menu asks for steps aside while the Adopt question or a
  message shows, and comes back after.
- sidebar/SessionContextMenu.tsx: the Switch account item's list opens with the menu (D47).
- SwitchAccountChoice.tsx: the carry question cut to its title and three actions (D48).

What each row does, on the tab's machine (local and remote tabs alike):

- signed in there: a press switches the tab through the switch's own path (useSwitchAccount),
  which asks the carry question first on a conversation; the dialog goes once the tab is on
  that account, and stays as it was on Cancel;
- not signed in there, or signed in there as another account: Sign in, through the path the
  Accounts page uses (another machine: openHostSignInTab, as the Accounts bar's Sign in on;
  This computer: the sign-in tab of useReauthAccount); then Signing in while that tab runs;
- not known there (no read yet, a read that failed, an account the read does not list): a
  press goes the switch's own route, "Not read" as the hover;
- the switch refuses it (inactive, needs attention), or its folder there is the app's on
  another computer or carries an earlier install's mark: drawn, nothing to press, one reason
  line as the hover (D54's "Used by the app on another computer" for a folder known to be the
  app's on another computer; "Used by another install" for one that carries an earlier install's
  mark, which the review round changed from the first build's single line: no Adopt either way).

From the not-signed-in notice the dialog keeps the notice's answers: the notice's own account
keeps Sign in (the tab then waits for that sign-in tab and starts or switches as before, and
the dialog stays for the tab with the row's Signing in); a press on an account signed in there
is the notice's "Use this account"; Close is its Cancel.

Upgraders (the owner's rule of 2026-12-08: what beta.31 and beta.32 stored, and a stable 2.1.x
user arriving from the legacy connectivity). Nothing crashes, no account is hidden, no figure is
made up; each case draws as the Accounts page does:

| Case | What the list draws |
| --- | --- |
| No weekly reading yet (no last known figure, the page not opened) | The row, by name, with a dash pill (no band; the page's word for it as the hover) and a dash for the hours; the menu still lists it when it is signed in there |
| Account known only from the legacy record (no registry mirror, or no registry snapshot yet) | The row by the profile's own name, with the page's figure and hours |
| An account the page has no line for yet | The row by the switch list's name for it, no figure, "Not read" |
| Sign-ins here not read yet | Rows a press switches as before ("Not read"); no Sign in until the read answers |
| Machine not read (no read, or one that failed) | Every account drawn, "Not read" as the hover, no Sign in; the menu has only "Other accounts..." |

Rounds: one build round, then one review fix round (CONTEXT.d/2026-12-09-b33-l8-switch-account-fix-round.md,
which changes the In use, Sign in, reason line and carry question's dot points below).

Runs (local, on this tip's code): typecheck exit 0. Every touched test and every test that
imports a changed file (21 files, 652 tests) green, with the provider-name ratchet; the WP1
legacy gate and traceability green first and last. Each new rule red under its mutant (a
scripted mutation run, one mutant at a time, the file restored after each): band edges, hours
rounded up, least used first, Not in use on top, the menu's signed-in-only list, the tick,
Other accounts, Signing in, the switch closing the dialog, the press asking the carry question,
the three actions, Carry focused, no made-up figure, a machine not read, the role, the machine's
name, no Adopt, the notice's Sign in wait, the notice's own row signing in again, the first
focus, In use from the page's merge, signed in there, and the dialog stepping aside: every one
went red. One survivor, not a new rule: Close on a notice dropping the tab's waits (the notice's
Cancel did the same) is already done by the store when a later notice for the tab arrives, so
removing it changes nothing a test can see. CI: one dispatch on the lane's final tip, reported
with the lane.

Open points:

- The pill's bands are the app's one rule (ragFor: amber from 70). The mockup drew amber from
  50; the pill and the page's dot would disagree there, so the app's rule stands unless the
  owner says otherwise.
- In use is the page's merge. A tab on another machine counts for its account once the app's
  session record names it (as on the page); the sessions kept on each machine count from what
  the page last read of them (the fix round), so only once the page has been shown this run.
- The dialog stays over the sign-in tab it opened, as the mockup draws it (the row reads Signing
  in); Close reaches that tab. A click on the backdrop does not close it (the app's dialogs
  never close on a click).
- The carry question's dot is looked up by the account's id (the fix round); only the default
  account, which has no profile, is named without a dot.
- No IPC, preload or main file is touched: no ADR-009 note.

beta.33 surface lines (for the release sweep, not added here):

- Changelog: "Switch Account: the session menu lists the accounts signed in on the tab's
  machine, least used first, with each one's weekly share and hours to reset; Other accounts...
  opens every account, with Sign in where one is not signed in there."
- Feature Guide: "Right-click a session and choose Switch account to move it to another
  account: the accounts not in use come first, the least used at the top, each with its weekly
  share and the hours until it resets."
- Tip: "Other accounts... in a session's Switch account menu shows every account, and signs one
  in on that session's machine."
- Known issue: "A machine not read yet shows every account as Not read in Switch Account:
  press Check on the machine's card on the Machines page, then open it again."
