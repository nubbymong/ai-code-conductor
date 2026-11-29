## 2026-11-29 -- A codex_review no longer pastes its findings a second time into the asking session

Plan 2.1.3-beta.22 (aicc_planning#453). Base: origin/beta at 34417bb1 (2.1.3-beta.21).

- **What users saw.** After every successful `codex_review`, local or on a remote machine, a
  block `Codex review found N issues on #undefined:` plus the findings was typed (not sent)
  into the prompt of the session that asked, next to the tool result that already held them.
  Found by the beta.21 smoke, row R2 (Rocky, through a helper tab).
- **Cause.** The built-in channel rule `codex-routing` (P2.2, enabled by default, target
  `pr-author`) is for a review of a pull request, sent to the session that wrote it. Since
  P6.4 (db146ab6) the review tool emits `codex-review:complete` after every review with
  `prNumber: undefined` and the asking session as `authorSessionId`; the rule had no pull
  request condition, so it fired into the asking session. beta.21's remote review reused the
  same emit, so remote tabs got it too.
- **Fix.** `src/main/channel-rules.ts`: the `codex-review:complete` handler fires the rules only
  for a review tied to a pull request (a whole number above zero). The Conductor MCP server
  and the bus are unchanged, and the review tools change only in one comment:
  `CODEX_SPEC.onReview` in `src/main/codex-review-mcp-tool.ts` now says the event is dropped,
  and that `authorSessionId` is the asking session, so a caller that adds a pull request
  number must also pass the author's session. A review of a pull request still reaches its
  author's session through the rule.
- **Held by tests.** `tests/unit/main/codex-review-mcp-tool.test.ts` (a review here sends
  nothing; a review of PR 42 still goes to the author's session; a missing or malformed
  number sends nothing) and `tests/unit/main/codex-review-remote.test.ts` (a review on the
  machine, through the running app's wiring, sends nothing). Both run the real rules engine
  and built-in rules with the bus stubbed; with the fix reverted three of them fail on the
  `#undefined` send.
- **No recovery needed.** The bug left only the rule's fire count and the channel ledger's
  record of each send on disk; both are accurate history and change no behaviour.
- **Open.** Nothing in the app emits a review with a pull request number today, so the rule
  is dormant; whether it should stay a default is the owner's call. The adversarial pass for
  this change is owed (betas defer it).
