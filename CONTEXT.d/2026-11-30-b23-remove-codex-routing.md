## 2026-11-30 -- The built-in Codex Routing channel rule is removed

Plan 2.1.3-beta.23 (aicc_planning#460). Base: origin/beta at 82c146fd (2.1.3-beta.22).

- **Why.** The built-in rule `codex-routing` (enabled by default, target `pr-author`) sent a
  Codex review of a pull request to the session that wrote it. Nothing in the app makes a
  review of a pull request: the review tools emitted `codex-review:complete` after every
  review with no pull request number, and since #453 the rules engine dropped every such
  event. The rule could never fire. The owner chose removal over switching it off
  (29 Nov, at the beta.22 cut).
- **Removed.** The rule from `BUILTIN_RULES` (`src/main/channel-rules-store.ts`); the
  engine's `codex-review:complete` subscription and its pull request number check
  (`src/main/channel-rules.ts`); the event type (`src/main/internal-events.ts`) and its
  emitter (`src/main/channel-emitters.ts`), which had no other listener or caller; the emit
  in the Codex review spec and the `onReview` hook that carried it, from the review tool
  (`src/main/codex-review-mcp-tool.ts`) and the review on a machine
  (`src/main/codex-review-remote.ts`). The tool results are unchanged: they were already
  the review's only delivery. The `pr-author` target stays, as a generic target.
- **Existing users.** A user who had the rule kept a saved copy of it in
  `conductor-channels/rules.json` under `overrides["codex-routing"]`. The merge only reads
  overrides of current built-ins, so the copy was never used. `loadRules` now drops it from
  the file, once: only a copy the app wrote itself (switched on, no cooldown, plus the
  engine's fire count and last-fired time). A copy switched off, given a cooldown or holding
  anything else was changed by someone and is left as it is, unused. User rules (`rules`)
  are never read by the cleanup; a save of a built-in's id only ever went to `overrides`.
  A file of another schema version, or one that cannot be read, is never written.
- **Not on screen.** No screen lists the channel rules (the renderer never calls the rule
  list), so app-knowledge, tips and the Feature Guide had nothing to change. The changelog
  line is written at the cut.
- **Held by tests.** `tests/unit/channel-rules-store.test.ts` (five built-ins; no built-in
  listens for a Codex review; the app's copy is dropped once and nothing else changes, also
  when it does not say whether it is on, and the app's copy of a built-in still shipped
  (Attention Pulse, same shape) keeps its fire count; a changed copy, a saved value that is
  not a copy at all (null, a list, a string, a number, true), a user rule with the same id,
  name and event, another schema version and no file are left alone, and loading never fails
  on them) and `tests/unit/internal-emit-sites.test.ts` (no emitter names both Codex and a
  review; an emitter added later for something else, a canvas or Claude review among them,
  does not turn it red). With the source change reverted 7 cases fail; mutants of the
  cleanup (drop every copy, drop the app's copy of every built-in and not only the retired
  one, drop a user rule with the id, write on every load, treat a copy without `enabled` as
  changed, drop any one arm of the not-a-copy guard) each fail the case that guards against
  them.
- **WP1 ledger.** `src/main/channel-emitters.ts` no longer names Codex, so its retain row is
  dropped (`--skeleton --allow-drop`); the manifest is re-written and the candidate check
  passes. Two retained test rows record their change.
- **Open.** The adversarial pass for this change is owed (betas defer it): it touches the
  review tools of the Conductor MCP server, only by deleting a best-effort callback.
