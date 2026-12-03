## 2026-12-03 -- beta.27 S1 lane 1.1: the Accounts page replaces the Account usage page (planning #499)

Premise open at bf11cf586 (2.1.3-beta.26): the rail's person button opened the Account usage page
(AccountUsagePanel.tsx), a grid of usage cards shown only with two or more accounts, while adding,
signing in and managing an account lived in Settings, Accounts. Planning #499 (owner): Accounts and
Machines are separate pages, any machine can use any account, no projects on the page. The design
was approved at review R1 on 3 Dec ("Approved but i expect the final one to look neater"); this
lane builds it from the design branch (29a9a08b7) with the plan's neatness pass.

What changed:

- **The page.** `src/renderer/components/accounts/`: a ledger, one line per account (Account,
  Usage, Sign-in, Web session, the menu), grouped In use, Not in use and Not usable now (#510),
  one line open at a time (Escape closes it; a single account is open by itself). The open line is
  one form on a 96 px label track: name and colour, status, running tabs, credits, readings, the
  sign-in layers (the CLI's sign-in flow with Change and Sign in again; claude.ai or chatgpt.com
  with Sign in, Open my artifacts and Sign out) and a line on other machines. No Setup token column
  and no Lend switch yet: the line keeps optional slots for them (LedgerRowSlots).
- **Data and actions.** `useAccountsPageData` is the Account usage page's loading half, lifted
  with its behaviour (main's held figures only, #509; the quiet re-read every HELD_REREAD_MS while
  on screen; the Codex stream stopped on close; the focus reload; the settle cap; the memory kept
  while the app runs). The model's members are `data.profiles` (Claude Code's account profiles)
  and `data.registry` (the provider registry, Codex's), so the page names no provider in a
  comparison. `useAccountsPageActions` binds each line action to the bridge or store the Account
  usage page and the Settings rows called before, with the same words on a refusal.
  `AccountsRoute` draws the registry's Add account and Sign in again dialogs.
- **Main.** `accountWeb:webStatus` also answers the account's saved CLI sign-in flow and SSO
  browser (local JSON reads; no CLI run), so a line names them without `claude auth status`.
- **Wiring.** View `accounts` replaces `account-usage`; the rail entry Accounts (always shown)
  sits after Machines; `app:openAccounts` opens it (Machines' Manage, Insights' sign-in again for
  a Codex account). The Sentinel's signed-out remedy and the session menu's chatgpt.com hint name
  the Accounts page. AccountUsagePanel.tsx and account-usage-layout.ts are gone; the layout
  constants live in `accounts/layout.ts`, which the new e2e spec imports.
- **Deliberate differences.** A line with a last known reading shows it, with its age, while the
  fresh read runs (the old card animated over it). Per-machine sign-in and Adopt live on the
  Machines page only (the old card's "On machines" block is not on the line).
- **Settings rows stay** in this lane: archived accounts, unfinished setups, This is still my
  account, Confirm each launch and the provider switches are still managed there, and the page's
  foot links to Settings, Accounts for them.

Tests: accounts-ledger, accounts-usage-cell, accounts-page, accounts-page-data (ported from
account-usage-panel-streaming), accounts-row-actions, the webStatus fields in
account-web-status-split; tests/e2e/accounts-page.spec.ts replaces account-usage-grid.spec.ts
(written, run by CI's Snap e2e dispatch, not on this PC). account-usage-panel*.test.tsx and
account-usage-machines.test.tsx are retired, mapped in the WP1 ledger.

Owed: the ADR-009 adversarial pass (webStatus answers two more fields); the surface sweep (Feature
Guide, tips, tour, README text and screenshot, USER_GUIDE, PRIVACY) in lane 1.2, together with the
release-copy pin; moving the Settings rows onto the line (lane 1.2).
