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
- **One rule finds and names the account.** `inactiveAccountWords` in
  `account-profiles.ts` is now what both `inactiveAccountRefusal` (a Claude
  session) and the sign-in tab's sentence use: the primary account is always
  active, and an account not in the list is left to the missing-account
  refusal. It calls the account what its row in Settings, Accounts is
  titled: its name, else its email, in quotes. A new account has no name
  until one is set, so the email is the usual case. With neither (not signed
  in yet) the sentence opens "This Claude account is inactive" and says
  "Make active on this account". Both sentences used to read "The Claude
  account this account is inactive" for any account with no name. The
  sentences for a named account are unchanged, word for word.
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
  own folder. A Restart of a sign-in tab that is still waiting for its
  account to sign in is refused: the Restart ends the Claude Code it was
  running, and nothing new starts. After an app restart a sign-in tab comes
  back as a plain terminal tab of its account (`needsLogin` is not saved),
  and a plain terminal tab is left unchanged, as the ticket says.
- **Not closed: Make inactive while a sign-in tab is open.** The check runs
  when a sign-in tab starts or restarts, not after. Open Sign in again on an
  active account, then use Make inactive on it: Make inactive is accepted,
  because the set-active handler (`ipc/account-profiles-handlers.ts`) refuses
  only for `sessionsOnProfile`, and a sign-in tab is never in that list (it
  holds its account only as a consumer, and only an interactive Claude
  session is captured). Claude Code keeps running in that tab on the account
  now inactive. A Claude tab in the same place blocks Make inactive and is
  named with Go to. This predates the fix (beta.22) and is outside the
  ticket's scope; it needs the owner's word on the behaviour (refuse Make
  inactive while a sign-in tab is open on the account, or leave it) and a
  follow-up ticket in aicc_planning.

The Feature Guide's accounts text quotes the new sentence. Tests:
`tests/unit/main/sign-in-tab-starts-claude.test.ts` (refused at once and
after a hold, an active account still starts, a plain terminal tab still
opens, an account with no name is called by its email or reads as "This
Claude account") and `tests/unit/account-launch-refusals.test.ts` (the
Claude tab's sentence for an account with no name), each red under its
mutant.
