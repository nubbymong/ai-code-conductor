## 2026-12-11 -- beta.34: test runs wrote the Ask Conductor mod to a drive root

A `C:\res\ask-mod` and an `F:\res\ask-mod` turned up on a development PC. Since lane AC, a
local Claude Code Ask launch in `pty-handlers.ts` (`askModAhead` at :1774, `askModForLaunch`
at :1821) reaches the real `ask-conductor/ask-mod.ts`, which reads the Claude Code version and,
for a version that takes the mod, writes and hardens `<resources>/ask-mod`. Spawn tests that
mock the resources folder as a bare drive path (`'/res'`, `'C:/res'`) therefore wrote there.

What changed (commit ca7fc364f, then 161881bc3, 6ae3d0acc and 98614ea28 after independent
reviews; the last recheck passed):

- Every pty-handlers test with a local Claude Code Ask launch answers `askModAhead` and
  `askModForLaunch` at once: `ask-conductor-handoff-ipc` (`'C:/res'`, the likeliest source of
  `C:\res`), `pty-spawn-provider-off`, `pty-spawn-one-at-a-time`,
  `pty-spawn-waits-for-claude-start-lookup`, `pty-spawn-waits-for-spawn-folders` and
  `pty-spawn-claude-start-lookup-bound`. Eight more spawn tests carry the same mock defensively
  (they make no such launch today); two of those use a temp folder, not a bare path.
- The vitest teardown (`tests/global-setup.ts`) also removes a drive-root `res\ask-mod`, under
  three guards: its `.claude-plugin/plugin.json` names the mod (`ask-conductor`); it was not
  there when the run began (`askModsAtStart`, read in setup before any worker starts; left out,
  nothing is removed); `res` goes only when that leaves it empty. A real install whose resources
  folder is `<drive>\res` keeps its mod, unless its first Ask launch ever happens during a test
  run (the app rebuilds the mod at its next launch). The real run sweeps `mockRoots()` (the cwd
  drive, the temp drive and `C:`), which the default export hands to `setupRun`; a test pins both.
- Proof: the six files above ran with the res sweep switched off, 150/150, and no `C:\res` or
  `F:\res` appeared. `run-tag-teardown.test.ts` covers the sweep and its guards, including the
  real setup-to-teardown hand-off; mutants that drop either guard, that pass nothing from the
  teardown, or that record nothing in setup each go red. The leak itself was not reproduced, so as
  not to leave a folder on `C:`; the review traced it in the code.

Not covered: other tests that mock the resources folder as a bare path and reach some other real
writer. A spot check of ten found none; it was not a full audit.
