## 2026-12-02 -- Codex accounts sign in on a machine; reviews run both ways there

aicc_planning#482, plan phase 4 of 2.1.3-beta.25. Codex accounts now sign in on a Linux
machine through the session helper, as Claude Code accounts have since beta.20, and a Codex
session there can ask for a Claude review that runs on the machine.

- **Accounts.** The Codex remote launch gives `accounts()`: a folder per account under
  `~/.aicc/accounts`, named by the account's registry id, used as `CODEX_HOME`. Sign in
  opens a helper tab running `codex login --device-auth` in that folder; nothing is copied
  between machines. Check reads the email, plan and expiry from the ID token's claims through
  the helper's field mode (`helper/src/claims.rs`), never a token. Sign out runs
  `codex logout` there and is not offered while a session runs on the account. Each
  provider's read takes only its own folders (Codex: opaque account ids; Claude Code: any
  other name). The Machines card, Account usage, the not-signed-in notice and Switch
  Account cover Codex; a config with no account uses the machine's own Codex sign-in.
- **Reviews.** A Codex session through the helper registers for a review on its machine
  (`reviewsOnMachine`). It is offered `claude_review` while the machine's last Check found
  Claude Code there; `src/main/claude-review-remote.ts` mirrors the Codex direction: the
  change is read there, Claude Code runs there through the run mode with the Claude
  package's review argv (`src/main/providers/claude/remote-review.ts`), on the machine's own
  Claude Code sign-in, behind the same `REMOTE_REVIEW_PROVEN` gate. `codex_review` from a
  Claude Code tab is unchanged: the machine's own Codex sign-in.
- **Not built.** The Reviewer pill and Switch Reviewer Account, and with them a reviewer
  account per session for either direction: both reviews use the machine's own sign-in.
  Lend for Codex waits for P14.
- **Tests.** Unit tests for the accounts (launch, host reads, renderer, Switch Account) and
  for the remote Claude review and its MCP offer, each run red under its mutant.
  `tests/live/remote-review.live.ts` gains step 7, a `claude_review` for a Codex session run
  on the machine (CI runs it with real Claude Code against the model stand-in).
- **Hooks trust.** Codex keeps its hooks trust per `CODEX_HOME` (its config.toml, which an
  account folder does not share), so each Codex account on a machine asks for Trust all on its
  first session there; the Feature Guide and the known issue say so.
- **Fix round 1.** Each surface where a Codex account signs in on a machine now says it in
  Codex's own words (its device sign-in and code, no Remote Control, ChatGPT's settings to
  end a sign-in): the notice, the Sign in hover text on the Machines card and the usage page,
  Remove's not-answering question (each provider's part in its own words) and the machine's
  own sign-out. The words come from each renderer descriptor (`remoteSignInWords`). An edit of
  a Codex config on a machine keeps the account it was saved on, as an edit of a local one
  does. A remote Codex session is offered `claude_review` only while Claude Code is on here.
  A Check reads the version of Claude Code there, and a Claude review there is refused while
  that version is unread or older than the app runs. Switch Account's Feature Guide text and
  tip cover Codex sessions, and the usage page counts Codex accounts to sign in on a machine.
- **Fix round 2.** A tab on another machine on a Codex account that starts no session on
  this computer now (made inactive or archived, or blocked until its sign-in here is
  confirmed) starts nothing there either, as a launch here and Switch Account already refuse
  one: the renderer refuses it before the spawn, in the words a launch here uses (once the
  accounts snapshot has arrived; not for a tab that may attach, see the follow-up round),
  and main refuses it too (the Codex package lists an inactive or blocked account `stopped`,
  and an archived one not at all, as before; the tab's note says why, with no notice, and an
  attach to a session kept for the tab still goes on).
  The session dialog judges a saved machine account only once the snapshot has arrived, and
  marks one it does not offer (Needs attention). The remote
  `claude_review` offer asks the silent form of the launch rule, so an offer logs no refusal.
- **Follow-up round.** The renderer's refusal above stopped a re-attach that main allows: an
  SSH Persistent tab (kept on its machine until it is ended) whose account was made inactive,
  archived or blocked after it started was refused by the renderer on a restart or a
  re-attach from the Machines page, so the session kept on the machine could not be seen.
  An attach starts no CLI and the kept session runs on its own sign-in there, so main keeps
  the beta.20 rule (a session kept for the tab is still attached, whatever its account's
  state). The renderer now leaves a tab that may attach to main (`machineTabMayAttach`:
  `detachable !== false`, as the helper route counts SSH Persistent): main attaches when a
  session is kept for it, and otherwise refuses a stopped account with the tab's note. Only
  a plain SSH tab, which cannot attach, is still refused in the renderer, in the same words
  as before. The Feature Guide says a kept session is still re-attached.
