## 2026-12-17 -- The CI Self-Heal rule is removed (beta.39)

The built-in channel rule CI Self-Heal put a note in a session's prompt when a GitHub workflow run
failed. It was on for everyone, and no screen listed it or switched it off. It is removed the way
Codex Routing was in an earlier beta. The GitHub panel still shows a failed run; handing one to a
session becomes something the user presses when that panel is rebuilt.

- `src/main/channel-rules-store.ts`: the rule is out of BUILTIN_RULES. RETIRED_BUILTINS replaces the
  list of ids and holds the cooldown each rule shipped with, because this one had one (60 s) and the
  app's own saved copy of it carries it. An untouched copy is dropped from the rules file once; a
  copy someone changed stays in the file, unused; a rule the user made is never looked at.
- The event only that rule listened for is gone with it: its type (`internal-events.ts`), its emitter
  (`channel-emitters.ts`), its subscription (`channel-rules.ts`) and the place that raised it, with
  the per-session note of the last result (`github/session/sync-orchestrator.ts`, and its line in
  `tests/wp1/session-contract.json`).

Tests: channel-rules-store.test.ts, red first (the built-in list, the copy dropped with the cooldown
it shipped with, a changed copy kept); internal-emit-sites.test.ts (no emitter for a failed run).

Surfaces: changelog. The user guide, the Feature Guide, the tips and the tour never named the rule.

ADR-009: no IPC channel, argv, credential or webPreferences change; the rules engine has one rule
fewer. It goes through the pre-stable adversarial round with the rest of the line.
