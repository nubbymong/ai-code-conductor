# ADR-043: A sign-in link opens in a private window, and a sign-in on this computer is checked against its account

- Status: Accepted (owner decisions, 12 Dec 2026). Built ahead for
  2.1.3-beta.37.
- Date: 2026-12-12
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-042 (an account's reading is filed only where it fits)

## Context

A sign-in that runs in the user's own browser takes whatever session that
browser already holds. A Claude account's own in-app window keeps each
account apart, but every other sign-in link the app opened went to the
system browser: the link of an SSO account or of one this computer does not
hold, a link clicked in a sign-in tab here or on another machine, and the
address a Codex sign-in shows. A sign-in there could complete as the
browser's account, and on this computer the identity refresh then relabelled
the account with whatever its home said, so the mix-up was erased rather than
shown.

## Decision

1. **One opener for every sign-in link the app opens** (main,
   `account-web/private-window.ts`). It opens a private window of the default
   browser where the browser is known: Chrome, Chromium and Brave with
   `--incognito`, Edge with `--inprivate`, Firefox with `-private-window`.
   The default browser comes from Electron (`getApplicationInfoForProtocol`
   on Windows and macOS, `getApplicationNameForProtocol` and
   `browser-paths.ts` on Linux). The program starts with no shell, the link
   as one whole last argument, detached, nothing piped; https only. Anything
   else falls back to the normal browser with one short reason, which the
   tab or dialog shows as Normal window with the reason on hover. The link
   is never logged. A Claude account's own window keeps first place for its
   own sign-in address from a sign-in tab on another machine
   (`account-web/sign-in-link.ts`), as before. A sign-in tab on this
   computer never takes that window: every link it shows goes to a private
   window (its CLI may return the sign-in to this computer over http, which
   that window refuses, and the window would sign in the account's claude.ai
   web session as a side effect).
2. **Every sign-in link the app opens goes through it**: the fall-back of
   the Claude sign-in link door, a link clicked in a sign-in tab here or on
   another machine (`utils/hostSignIn.ts`, through the one IPC door, which
   now also takes a registry account id, and a profile id marked `local` for
   a sign-in tab here), and the address a running Codex sign-in shows in
   Accounts.
3. **Where the CLI opens the browser itself**, the app gives it its own
   BROWSER (the default browser's program and its switch) only where CI's
   conformance case proves the CLI runs BROWSER in that form. The case runs
   in the `claude-conformance` and `codex-conformance` jobs on every system
   and asserts a table: `CODEX_LOGIN_BROWSER_PROVEN` (Linux) in
   `providers/codex/cli-env.ts`, and `CLAUDE_SIGN_IN_BROWSER_PROVEN` (no
   system) in `claude-conformance-lib.mjs`. For Codex the inherited BROWSER
   is still dropped; the app's fixed value is added for the browser sign-in
   alone (`codexLoginBrowserEnv`, used by `auth-operations.ts`). A Claude
   sign-in tab gets no BROWSER of its own. Elsewhere the identity check is
   the guard: Decision 4 for a Claude sign-in, and the amendment below
   (Decisions 5 to 7) for a Codex sign-in.
4. **A Claude sign-in on this computer is checked against its account
   when it ends.** If the account already has a label and its home now says another
   account, the identity refresh keeps the label and backs nothing up over
   the account's own copy, and answers `otherAccount`. The card reads Other
   account with Sign in at once (`signInProblemOf`, wrong-account), with no
   reading; the sign-in tab says Other account and stays open, so a sign-in
   as the right account completes it as usual. The Codex half is the
   amendment below (Decisions 5 to 7).

## Consequences

- A private window is the answer to "which account", not a browser profile
  per account; a browser outside the table opens a normal window and says
  why. A private window is not always a fresh session: all private windows
  of one browser share one while any of them is open, and a policy can turn
  private windows off, in which case the browser opens a normal window
  without telling the app. Both are Feature Guide known issues (close the
  other private windows first); the identity check is the guard behind
  them: Decision 4 for a Claude sign-in, and the amendment below for a
  Codex sign-in, except the sign-ins the amendment names as not checked
  (its first consequence and Decision 7).
- On macOS the private window is built from the table and has not been tried
  on a Mac; the Feature Guide lists it as a known issue with its workaround.
- A private window carries no work sign-on of the computer, so an SSO
  sign-in that needs it can be refused there; Copy link address and the
  normal browser remain (a Feature Guide known issue).
- For a Claude sign-in, a labelled account cannot be relabelled by signing
  it in as another address; Remove and add again does that.
- The re-auth poll judges a new credential stamp once it has held for a
  whole poll, and while the identity file is still older than the
  credentials it waits up to three more polls for it, because Claude Code
  writes the credentials and the identity as two writes. Nothing is backed
  up from the identity refresh in that gap. Completion takes a poll or a few
  longer. A tab closed inside that gap gets one last look: when the
  credentials moved, read as signed in and the identity is not behind them,
  the identity refresh runs and the card is read again.
- A new sign-in is told by the time it lapses (by the file's stamp where the
  file gives none), and one whose time has passed is never finished. A
  sign-in tab on this computer closes once its account is signed in and the
  identity is not older than the credentials, or two minutes after a sign-in
  whose identity stays older, which is how a token renewal reads.
- For a Claude sign-in (Decision 4), nothing signs anyone out, ends a
  session or refuses a launch: an account signed in as another stays usable
  for whatever it is signed in as, and its card says so. A running non-shell
  Claude session on such a home still reports through its status line;
  refusing that launch was left out. A Codex account the amendment holds
  launches nothing until Still my account records the new sign-in and its
  label; the amendment's consequences name the hold it cannot clear.
- The opener, the IPC door, the BROWSER allow-list boundary, and the
  identity check are security-sensitive (ADR-009) and are listed for the
  round before stable.

## Amendment (12 Dec 2026, 2.1.3-beta.37): a Codex sign-in is checked by the ChatGPT account it names

Decision 4 covered a Claude sign-in only. A Codex account carried no
identity, so a sign-in as another ChatGPT account was taken as the account.
This amendment records how the Codex half works, and the one design rule it
changes.

### Decision

5. **One bounded read of a managed Codex realm's sign-in file, for identity
   only.** Design 9.2 said the app never opens a realm's auth.json. That
   still holds for everything except this read
   (`realm-folders.ts readCodexSignInFile` and `readCodexSignInIdentity`,
   parsed by `cli-contract.ts parseCodexSignInIdentity`). The limits:
   - The file is checked with lstat first: it must be a plain file, not a
     link, of 64 KiB or less. It is then opened without following a link
     and read whole only if it is the same device and file id the check
     saw. The ID token is read only up to 16 KiB, and its middle part must
     be strict base64url, decoded as fatal UTF-8 JSON.
   - Three claims are taken. The person is the OpenAI user id in the
     `https://api.openai.com/auth` claim: `chatgpt_user_id`, else
     `user_id`. This is exactly what the CLI itself reads
     (codex-rs login, token_data.rs `parse_chatgpt_jwt_claims`). The CLI
     never reads `sub`, which names the login method (google-oauth2|...,
     auth0|...), so `sub` is never compared. The ChatGPT account is
     `chatgpt_account_id` in the same claim. The email is used only as the
     account's label and for the machines' compare.
   - Both ids are taken, or neither. Each must be 1 to 256 characters (the
     registry's own bound, `REGISTRY_SUBJECT_MAX`), with no control, format
     or spoofing character and no space at either end. If a person claim
     does not read cleanly, the whole sign-in is refused; the next claim is
     never tried instead. An email that is not one clean address refuses the
     whole sign-in too.
   - The read happens only after `codex login status` says a
     conductor-managed realm is signed in with ChatGPT, and the result
     waits for it for 3 s at most. It never happens for an API key sign-in
     or for this computer's own Codex home. It never throws, keeps nothing,
     and logs nothing it read.
   - The real read is wired only for the real file system
     (`index.ts realAuthDeps`, pinned by a wiring test).
6. **The registry decides, with no new decision code.** The subject pair is
   carried on status and on every sign-in result that leaves the realm
   signed in. `decideReauth` and `recordAuthCheck` compare it exactly as for
   any provider: Sign in again as another ChatGPT account is separate, one
   another live account holds is a conflict, and an in-place sign-in as
   another account is held. An account with no subject on record (any
   account an earlier build set up) adopts its first reliable reading and
   is not held for it, unless another live account holds that reading.
   Sign in again on such an account, while it is
   still signed in, first runs a status check in its own realm and records
   that reading (one another live account holds records nothing, and the
   new sign-in decides), so the decision compares against who the account
   is.
7. **On another machine, by email only.** A sign-in tab there that ends as
   another email than the one recorded for the account reads Other
   account. No email recorded means the folder decides, as before. A Codex
   account never takes the machine's own sign-in (`folderMatch` 'folder'),
   because the same person's other ChatGPT workspace shares the email and
   spends a different pool.

### Consequences

- Some sign-ins are still not checked. This covers an API key account, a
  ChatGPT sign-in that Codex keeps where this read cannot reach it (a
  keyring store), and a read that takes longer than 3 s. It also covers an
  account set up before this version that is signed out when it is signed
  in again, and one still signed in whose own sign-in is already another
  account here (decision 6). In all of these, the sign-in is taken as the
  account and its reading is recorded from then on, except, in the last
  two cases, one that names a ChatGPT account already here: held in the
  signed-out case, refused in the signed-in one. The Feature Guide says so.
- Two accounts that an earlier build set up on one ChatGPT sign-in cannot
  both stay live (WP1.45). The first one checked keeps the sign-in, and the
  other is held, as is an account signed in again in its own folder as
  another of your accounts. Still my account cannot clear that hold. The
  way out is Sign out of Codex, then Still my account, then Sign in again
  as the right ChatGPT account, or archiving the duplicate. This is a
  Feature Guide known issue, pinned by a test.
- The WP1.57 guard (`tests/wp1/legacy-codex-retired.test.ts`) still flags
  every use of `CODEX_AUTH_FILE` except two: the absence probe's path, and
  the first argument of an awaited `readSignInFile(...)` call that is itself
  an argument of `parseCodexSignInIdentity(...)` (directly, or through a
  path join). The allowance is tied to the NAME of the read's parameter in
  `realm-folders.ts`. The meaning behind the name is that the file's text
  goes straight to the pure parser and nowhere else. Renaming the parameter
  or the parser means changing the guard in the same commit. The WP1.57
  ledger rows name both uses.
- The identity read, the remote email compare, and the pre-read on Sign in
  again are security-sensitive (ADR-009). They are listed for the round
  before stable.
