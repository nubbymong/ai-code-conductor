## 2026-12-03 -- beta.27 S1 lane 1.2: Settings, Accounts shrinks to providers and defaults (planning #499)

Premise open after lane 1.1 (41254c817): the Accounts page existed, but Settings, Accounts still
held every account row (AccountsPanel.tsx, settings/AccountRow.tsx, settings/AccountWebSession.tsx,
the All / Active / Inactive filter in accountsFilterStore.ts), so an account was managed in two
places. Planning #499 (owner): one Accounts page. The rule for this lane: every ability of a
Settings row gets a home on the line, each with a test, before the row goes; nothing a user could
do before is silently lost.

What changed:

- **Every row ability on the line.** Edit beside the name opens the identity editor (name, colour,
  linked accounts); the legacy editor still opens while the account list is not available. The
  Claude Code sign-in row holds the flow picker with the SSO browser picker (detected only when the
  picker opens) and This is still my account once a provider blocks a sign-in; the claude.ai and
  chatgpt.com rows hold Sign in, Cancel, Open my artifacts and Sign out (the per-account pre-#439
  pane choice is still honoured; webStatus now also returns webSignInMode). The primary profile
  says "Primary account, always active." with no Make inactive or Remove; an unnamed profile shows
  its email once. Refusals name the tabs with Go to; "and N more" for unnamed ones.
- **Moved with their words.** ExternalAckDialog (sign out of, or archive, a provider's own sign-in
  on this computer) and ConflictBanner (Keep this app's / Use Claude Code's, now at the top of the
  page). The dialogs close only the one that asked, so Sign in again's hand-over to Add account
  keeps Add account open.
- **Settings, Accounts keeps** a line that opens the Accounts page, the Providers card, the
  registry callout, Code reviews (only for providers that are on), archived accounts with Restore,
  unfinished setups, and where claude.ai sign-in and artifacts open (the global choice).
- **Callers.** app:openAccounts opens the page from launch notices about an account (no account,
  none left) and LaunchAckConfirm; provider notices (not set up, not checked, CLI missing) still
  open Settings, Accounts. Machines' Manage, the guided tour and main's strings say "the Accounts
  page".
- **Surfaces.** app-knowledge (no em dash, no "Codex tab"), tips (a new tip.accounts-page-line;
  the identity editor tip now opens the page), training steps, the guided tour, README and
  docs/USER_GUIDE.md point to the page. The beta.26 release-copy pins are kept: the training
  trigger 'Click the person icon on the left rail' and PRIVACY's "Account usage page is open".
- **Ratchet.** ManagedAccountsSection has no provider-name comparison left: its ceiling entry goes
  and the total drops from 265 to 263.

Retired tests and where each check went:

- accounts-panel.test.tsx: isolation, primary, unnamed, setup incomplete, setActive refusal and the
  legacy editor -> accounts-line-parity.test.tsx; Add, Remove, delete, refusals and throws ->
  accounts-row-actions.test.tsx and the page header; rows -> the page's groups; self-heal ->
  accounts-page-data.test.tsx (refreshIdentity).
- account-web-sign-in-mode.test.tsx: the global picker and artifacts -> accounts-surface.test.tsx
  ("where claude.ai sign-in and the artifacts open"); the legacy pane and its routing ->
  accounts-row-actions.test.tsx; the browser gate -> accounts-line-parity.test.tsx (SSO).
- codex-web-account-row.test.tsx -> the chatgpt.com describes in accounts-line-parity.test.tsx,
  accounts-row-actions.test.tsx and the new codex-web-store.test.ts.
- accounts-panel-claude-card.test.tsx -> settings-accounts-reviewer-off.test.tsx (renamed); its add
  button and notes -> the page header, empty state, profiles-off line and macOS note.
- account-row-layout.test.tsx -> accounts-ui-row-button.test.tsx (RowButton only; the row grid
  went with the rows, the page's layout is measured by tests/e2e/accounts-page.spec.ts).
- accounts-steady-order-filter.test.tsx -> accounts-added-order.test.ts (the selectors; the filter
  became the groups).
- claude-off-probe-surfaces.test.tsx's panel case -> the page's profiles-off tests and
  account-web-status-split.test.ts.
- New: open-accounts-routing.test.ts (which notice opens which place), accounts-dialogs.test.tsx.

Not verified on the desktop by an agent. The Playwright specs were not run here (CI runs them).
The ADR-009 adversarial pass for the webStatus reply and the preload types, and the owner's
double review, are still owed.
