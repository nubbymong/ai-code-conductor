## 2026-12-03 -- beta.27 S1: the Accounts page's review findings fixed (planning #499)

Premise: the review of lanes 1.1 and 1.2 (head 17bf8dbc3) found 31 faults, MINORs and NITs
included, against the approved drawing and the owner's rule that nothing a user could do or see
before is silently lost. Every one is fixed on top of that head; none is deferred.

What changed:

- **Seen before, kept.** The claude.ai row says who it is signed in as and since when ("Was signed
  in as" once the session has expired); an Organisation row names the account's organisation
  (main reads `oauthAccount.organizationName`, a trimmed string of at most 120 characters, and the
  row is hidden when the name is an email). An account that chose the in-app pane before the
  choice was one for every account says so on its line. The foot keeps the note Settings' Claude
  card had, now said to be about Claude Code accounts (the email is the account; the name is only
  a label), because the page also lists Codex accounts, whose history is not shared.
- **Behaviour.** One claude.ai sign-in at a time: another line's Sign in waits, with its reason,
  and a finished sign-in clears only its own tracking. Check sign-in's answer goes once the
  account's record moves on from it (a block, a lifecycle change, another sign-in state), and
  stays when the record catches up to it. Make default is offered only for an active account that
  is not blocked. The actions no longer rebuild on every render. A profile whose mirrored account
  has no identity keeps its own name editor.
- **Layout.** The email has line 2 to itself and the roles a line of their own, with the
  provider's mark in the gutter, so name, email and roles share the 34 px edge; the folded
  cell's labels sit on a 44 px track; How readings work opens downward when there is no room
  above; the summary's dot, the groups' rules, the hover box, the Add account label and the
  pending meters line up with the rest.
- **Words.** The Feature Guide gains an Accounts card (shown with Codex alone too); the training
  steps, app-knowledge, README and docs/USER_GUIDE.md send each account's question to the
  Accounts page, and "Settings, Accounts" stays only for what is still there. The pane is
  "In-app browser pane" everywhere.
- **Tests.** Each new assertion was red under its mutant (51 mutants, every file restored
  byte-identical). The e2e layout spec measures the email and roles lines too, from 860 px.

Owed before merge: the branch's ADR-009 adversarial pass (it now also covers the organisation
field main reads), the double review, and the CI Playwright run of tests/e2e/accounts-page.spec.ts.

Second review (head 19a44297d): the foot note's scope, the last card and row sentences (app-knowledge,
the usage tip, docs/USER_GUIDE.md, README) and four tests that were missing (How readings work's
Escape through the page's own guard, the quiet Sign in again waiting for another sign-in, Other
machines keeping "sign-in" whole, and a Codex line never handed the profile rename). 25 mutants, all
red, every file restored byte-identical. Four older pins that held the old wording moved with the
words.

Third review (head 9dee5273d): the sentences that still put a Codex line's actions in its menu (a
Codex line's menu holds Make default, Make reviewer, Sign out of Codex and, once the account is
inactive, Archive; Sign in again, Check sign-in and Make active or inactive are on the open line),
the Add account button's name, the three Codex tips whose button opened Settings instead of the
Accounts page, and one sweep of every surface the branch touches. The sweep also found the remote
sessions note in Settings still sending the reader to an account's card on the retired Account usage
page (a machine's sign-in is on the Machines page), the usage-limit hint naming that page's view,
and the Hello Codex drawing's old button label. Two tests the page had left red, which the earlier
rounds' affected-test sets never ran, are fixed: settings-footer-bars (the Settings Add account
button is gone; the refusal sentence is now held by the page's own test) and training-steps (the
Accounts card is the 26th and a 2.1.3 card). Mutants: 27, all red, every file restored
byte-identical. The beta.26 changelog entry, PRIVACY.md and the Account usage training label stay
as they are until the beta.27 cut.
