## 2026-12-21 -- Who is signed in there (2.1.3-beta.42, #829, PARI42 PR 5)

A session on another machine now says who is signed in where it runs, follows a sign-in typed inside it, keeps its account's
reading fresh for the second assistant, and is counted in the bottom bar as the first assistant's is. The parity list
(`tests/wp1/remote-parity.json`) closes D7, D16, D36, D37 and D38, and leaves D8 `different` with what is left of it named (below). The name `A:claude:accountEmail` of scan A moves from D8 to
D67 (a natural entry: the field comes from main's stamp of the account read on the machine, never from the status the machine sends).

**One rule for who is signed in (D7, D16, D38).** `cliSignInOf` (`src/renderer/utils/accountChip.ts`) says whether the CLI is signed in
where the session runs: this computer's own state for a session here; for a session on a machine, that machine's last read of its
accounts (`hostAccountsIn`, the store the Machines and Accounts pages draw), whatever this computer's state is. A machine not read, not
known, or with no read of that assistant's accounts says Not read. The header's Claude Code part, its Codex part and the session menu's
Sign in to Claude Code all read it (`SessionHeader.tsx`, `cliSignIn.ts`); the `remote` prop of the Claude group is gone. claude.ai stays
this computer's web session and says so. A Codex session on the machine's own sign-in shows its state and the email its start read
(`machineOwnAccountName`, shared with the strip). A provider this computer holds no account of is read neither at start-up nor after a Check (`readRemoteAccounts`), so a tab of it on the machine's own sign-in would say Not read for ever, and so would one of a user who adds their first account while the app runs: its start reads the machine ONCE this run (`readOwnSignInOnce`, `remote-helper/index.ts`: the existing `accounts` script, one exec, no timer, only when the machine was never read for that provider this run, whatever this computer holds; a start-up read still in flight is not seen, which costs one more exec; a read that fails is a read, and Check is the way). No door re-reads a machine's accounts from the renderer, so a tab on a machine has no
refresh on the Claude Code part, so the claude.ai part of a machine tab is read again when the tab comes to the front (the 30 s window of the auto refresh) and by its Sign in, and has no hand re-check; this is said in the changelog and on the list (D7). A tab on an account that runs on the machine's own sign-in (its account reads machine-own there) is judged by that sign-in once a /login in its session made it another address (`machineKind`): signed in, or Other account, never signed out while its CLI works; a registry provider's account (`signsInByRegistry`: its accounts never take the machine's own sign-in) keeps its folder's state. The menu's Claude Code state is derived by the header's own `claudeCliHere`. The provider-name ceilings only go down (Sidebar 2/2 to 1/1; totals 214 and 78). `perToken` in the strip keeps `sessionProviderAccount`: it asks whether THIS computer's record of an account bills per token, and a session on a machine is billed where it runs, by a sign-in this computer has no record of, so only the footer's counting (D37) changed.

**The account a tab runs on after a sign-in inside it (D8).** `ProviderRemoteLaunch.signInDone` is the package's word for which hook
event ends a sign-in (Claude Code: a Notification of kind `auth_success`; Codex names none). `src/main/remote-helper/sign-in-notice.ts`
`watchingSignIn` wraps the tab's signals: on the tab's own notice it holds the tab to filing on agreement (`setFilesOnAgreement`),
reads the machine's accounts once through `readMachineAccounts` (the existing `accounts` script: no new script, no new helper
capability), takes the account of the tab's own folder when that holds a sign-in, else the machine's own sign-in (where a tab with no account, and a tab whose account reads machine-own there, runs: `accountOf`; never for a provider whose accounts never take it), and hands the tab the account that read found, through
`RemoteSignalDeps.moved`, which `moveHelperAccount` (`session-signals/helper-status.ts`) takes as a launch does: label, figures'
account and the kept launch record (the profile this computer holds for it, or none). So an attach after the app starts again is on the
new account and files nothing under the earlier one; the earlier account's last windows are neither drawn nor filed under the new one.
A read that fails or names nobody changes neither the tab nor its record and leaves it on agreement; a read that finds the same account
puts the filing back as it was. At most one read of a machine a minute (`SIGN_IN_READ_EVERY_MS`), whichever tab the notice is of. The watch is of one run of its tab: once its signals hear `ended` or `letGo`, a notice or a read that answers after it moves nothing (the same tab id starts again with its own watch and account). The move takes the usage source the start resolved from the same launch options (`signInTabOf`, the one place the start decides whether a tab is watched: a container tab is not).
Tests: `tests/unit/remote-helper/sign-in-notice.test.ts`, `sign-in-notice-start.test.ts` (through the helper's door, against a fake
host and holder), `tests/unit/main/statusline-helper-signed-in.test.ts` (the one that matters: launched on A, signed in as B, the app
starts again, the tab attaches: its label is B and nothing is filed under A; also a B this computer does not hold, a failed read, and the same for an account tab that runs on the machine's own sign-in).

**The second assistant keeps its account's reading fresh (D36).** The checks of a helper tab's frame became one function handed the
held reading (`usage/helper-frame-check.ts`; `recordHelperTabUsage` and its tests are unchanged). Codex's usage source now has
`tabSession` and `tabReading`: the tab's session is opened on its account through `AccountsService.openTabUsage`, which holds NO lease
(nothing here runs in the account's folder, so a sign-out or an archive here is not stopped by a tab on a machine) but makes the
account in use for its views, and each frame's two windows go into the package's own live figure of that account
(`ProviderUsageOperations.tabSession`, merged into what is held so a local session's limit by model stays). The held reading's windows
are mapped from Codex's keys onto the two the check compares (`codexCheckedWindows`). A tab on the machine's own sign-in has no source
and files nothing; Claude Code's maps and saved file are not reached. The test file is `codex-remote-usage-store.test.ts` (the plan named
`host-accounts-codex.test.ts`, whose harness is the sign-in flow; this one needs the real accounts service and live store).

**Why `usage/helper-frame-check.ts` and not `reset-agreement.ts`.** `reset-agreement.ts` is pure (windows against a held reading, no per-tab state); the one function of D36 also reads and clears the tab's filing switch (`remote-helper/tab-launch-account.ts`), so it sits beside it in a file of its own and `reset-agreement.ts` stays pure.

**One counting rule in the bottom bar (D37).** `sessionCountedAccount` (`accountChip.ts`): a session on a machine is counted under the
account its record names, none on the machine's own sign-in, as a Claude Code one with no email.

**ADR-009 note (the adversarial pass is held for the release-candidate round).** What this touches: (1) the read of a machine's
accounts after a sign-in notice, which is the existing `accounts` script run over the existing connection, bounded to one read a minute
for a machine and one in flight, and kept out of the tab's own events path (it never blocks them); (2) the hook event that carries the
notice: it is untrusted input from the machine and can only ask for that one bounded read (a tab on a hostile machine can make the app
read that machine, once a minute, and nothing else), and the value that comes back passes the same gates every account label does
(`identityOf`, then `sanitiseRemoteAccountEmail`); (3) the filing-on-agreement switch, which fails closed: from the notice until the
read says, the tab files only a frame that agrees with its account's held reading, and a read that fails leaves it there; (4) the
launch record: a notice can move a tab only to an account the machine's own folder for that tab names (or, for a tab that runs on the
machine's own sign-in, that sign-in), and the record names only a profile this computer holds (else none, and nothing is filed). No helper capability is asked, and none added. What an attacker should try: a notice
sent in a loop or from a tab on another machine (the bound is per machine; check it holds across two tabs); a notice whose read names
another account's folder; an event of the same name in a kind that is not Notification, or `notification_type` as an array (the
package refuses both); a machine that answers the read with an account this computer holds under another profile (the record is
rewritten to that profile, so figures are filed under that account only while its reset times agree); a Codex tab, whose package names
no notice, being moved at all; a machine removed while its read is out (the plan's own item: the tab and its record should be as they were); an account
archived here between the notice and the read (the record should say none, and nothing be filed); a Codex account with the same email
in another workspace (the code's answer: a registry account never takes the machine's own sign-in, `folderMatch` 'folder', in the
read, in `accountOf` and in the header). Name too (5) `AccountsService.openTabUsage`, the in-use counter of D36: it holds no
lease and runs nothing in the account's folder, but it makes the account in use for the accounts service's views while a tab on a
machine of it is open (`close`, once, lets it go): try to leave it counted after the tab ended; and (6) `readOwnSignInOnce`: one
read of a machine at a tab's start, meant to be bounded to once per machine and provider for a run and in flight once.
Left for later: PR 8 (the container tab's half of D8, through `limits.read`, and D15's sign-in field), the ADR-009 pass at the
release-candidate round. A second /login within a minute in the same machine is not picked up until the tab restarts (conservative, the
tab stays on agreement meanwhile, and its kept launch still names the earlier account until then): this, the notice not yet seen
from a real /login, the container tab's half and the header's inference of the binding (below) are why D8 stays `different` on the list with these reasons. The notice a typed /login ends with is the CLI's own (Claude Code documents `auth_success` for
"authentication completes"); CI has no sign-in, so a real /login emitting it is unproven here and needs a desktop check
(`runtime-validated`). The app-knowledge known issue says so and keeps the Restart workaround.

The fourth reason of D8: the header infers the binding, and does not know it (`machineKind` in `accountChip.ts`: a tab whose account's own folder
holds no sign-in is taken to run on the machine's own sign-in unless its provider signs in by registry, `takesOwn = !signsInByRegistry`). So after a /login as another account an own-bound tab
says signed in, as a local tab does, while a tab on its account's own folder says Other account; and a tab on its own folder whose folder
lost its sign-in outside the app (a /logout typed in the session, then any read) says Other account, or signed in when the machine's own
sign-in is that address, where it said signed out. The rule is derived from the descriptor's `remoteAccounts === 'registry'` in the renderer and
from `folderMatch` in main (`accountOf`): two descriptor fields for one rule, in agreement for Codex only by declaration. PR 8 carries the start's binding
(`boundTo`) or the provider's match rule to the renderer with the read, so that main and the header use one fact; red first there: a tab on its
own folder after a /login as another account says what a local tab says.
