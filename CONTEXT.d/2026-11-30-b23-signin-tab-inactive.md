## 2026-11-30 -- 2.1.3-beta.23: a sign-in tab on an inactive account is refused

Since #458 (beta.22) a sign-in tab on this computer starts Claude Code itself
under its account. pty-manager's account check asked `assertAccountActive`
only for a spawn that is not shell-only, and a sign-in tab is shell-only, so
an account set to Make inactive could open a sign-in tab and, after /login,
be used as a full Claude Code session (aicc_planning#463). The owner chose
REFUSE: inactive means the account is not used.

On `fix/b23-signin-tab-inactive`:

- **The rule is in `local-sign-in-tab.ts`.** `assertSignInTabAccountActive`
  throws `signInTabInactiveRefusal`'s sentence for a sign-in tab whose
  account is set up here and inactive: The Claude account "NAME" is inactive,
  so this sign-in tab did not start Claude Code. Make the account active
  first: use Make active on "NAME" in Settings, Accounts, then sign it in
  again. A sign-in tab cannot be told to choose another account, as a Claude
  tab is, since it was opened for this one account.
- **One rule finds and names the account.** `inactiveAccountName` in
  `account-profiles.ts` is now what both `inactiveAccountRefusal` (a Claude
  session) and the sign-in tab's sentence use: the primary account is always
  active, and an account not in the list is left to the missing-account
  refusal.
- **pty-manager asks it on the same line** as the Claude tab's check, before
  any hold, so nothing is looked up or started. A held sign-in tab is asked
  again when its wait ends, and the tab says why. The file stays at its cap
  (7479 lines). A plain terminal tab of an inactive account opens as before.
- **The renderer needed no change.** Every entry point already hides sign-in
  for an inactive account: the Account usage card is Parked (no Sign in
  again, no Sign in again now, and it says to reactivate in Settings,
  Accounts), and the Insights banner skips a parked account. A new account
  is always active.
- **No recovery is needed.** The bug left no bad state on disk: a sign-in
  done on an inactive account wrote that account's own credentials into its
  own folder. A sign-in tab restored on such an account is now refused.

The Feature Guide's accounts text quotes the new sentence. Tests:
`tests/unit/main/sign-in-tab-starts-claude.test.ts` (refused at once and
after a hold, an active account still starts, a plain terminal tab still
opens), each red under its mutant.
