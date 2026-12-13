# ADR-043: A sign-in link opens in a private window, and a Claude sign-in on this computer is checked against its account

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
   sign-in tab gets no BROWSER of its own. Elsewhere, for a Claude sign-in,
   the identity check is the guard; a Codex sign-in has none (Decision 4).
4. **A Claude sign-in on this computer is checked against its account
   when it ends.** If the account already has a label and its home now says another
   account, the identity refresh keeps the label and backs nothing up over
   the account's own copy, and answers `otherAccount`. The card reads Other
   account with Sign in at once (`signInProblemOf`, wrong-account), with no
   reading; the sign-in tab says Other account and stays open, so a sign-in
   as the right account completes it as usual. A Codex sign-in is not
   checked: the Codex adapter reports no subject, and the account's record
   holds no email of its Codex sign-in to compare (the chatgpt.com view's
   email belongs to that view and is never compared), so a Codex sign-in
   that ends as another account
   is taken as the account and keeps its name, here and on another machine.
   The Feature Guide lists it as a known issue; a Codex identity check is
   open work.

## Consequences

- A private window is the answer to "which account", not a browser profile
  per account; a browser outside the table opens a normal window and says
  why. A private window is not always a fresh session: all private windows
  of one browser share one while any of them is open, and a policy can turn
  private windows off, in which case the browser opens a normal window
  without telling the app. Both are Feature Guide known issues (close the
  other private windows first); for a Claude sign-in the identity check is
  the guard behind them, and a Codex sign-in has none (Decision 4).
- On macOS the private window is built from the table and has not been tried
  on a Mac; the Feature Guide lists it as a known issue with its workaround.
- A private window carries no work sign-on of the computer, so an SSO
  sign-in that needs it can be refused there; Copy link address and the
  normal browser remain (a Feature Guide known issue).
- A labelled account cannot be relabelled by signing it in as another
  address; Remove and add again does that.
- The re-auth poll judges a new credential stamp once it has held for a
  whole poll, and while the identity file is still older than the
  credentials it waits up to three more polls for it, because Claude Code
  writes the credentials and the identity as two writes. Nothing is backed
  up from the identity refresh in that gap. Completion takes a poll or a few
  longer. A tab closed inside that gap gets one last look: when the
  credentials moved, read as signed in and the identity is not behind them,
  the identity refresh runs and the card is read again.
- Nothing signs anyone out, ends a session or refuses a launch: an account
  signed in as another stays usable for whatever it is signed in as, and its
  card says so. A running non-shell Claude session on such a home still
  reports through its status line; refusing that launch was left out.
- The opener, the IPC door, the BROWSER allow-list boundary, and the
  identity check are security-sensitive (ADR-009) and are listed for the
  round before stable.
