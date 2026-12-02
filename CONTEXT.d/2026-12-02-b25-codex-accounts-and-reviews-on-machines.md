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
- **Open.** Codex's hooks trust may be kept per `CODEX_HOME`, so each account folder may
  ask for Trust all again on its first session there.
