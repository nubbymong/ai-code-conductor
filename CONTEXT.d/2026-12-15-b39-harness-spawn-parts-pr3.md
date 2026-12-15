## 2026-12-15 -- HDEF39 PR 3: a launch is a shared part and one harness part (beta.39)

`SpawnOptions` is split. A launch is now the 18 keys every harness shares
(`SpawnShared`) and one field, `harnessPart`, that the core never reads; the
session's own package checks it (`SessionProvider.spawnPart`). The window, the
saved data and every launch line are unchanged: this is the third of the lane's
ten PRs, with no screen change and no user-visible change. Branch
`feat/b39-harness-spawn-parts`, base `cbc2eb2b8`.

### What the split says

- Shared part, exactly these 18 keys (`SPAWN_SHARED_KEYS`,
  `src/main/providers/spawn-part.ts:26`): sessionId, provider, cwd, cols, rows,
  ssh, shellOnly, elevated, fullyQualifiedLookup, signIn, terminalSecret,
  commandSecrets, configLabel, useResumePicker, model, effortLevel,
  hostColorScheme, askPrompt. A compile-time check fails if `SpawnShared` gains
  a key the list lacks. Types: `SpawnShared` (`providers/types.ts:22`),
  `SpawnOptions` with the one extra field (`:77`), `SpawnPartContract` (`:97`).
- A harness part is one contract: its keys, the keys the window may send, the
  keys it cannot start without, and a `parse(raw, 'main' | 'window')` that
  refuses a field that is not its own, by name, and from the window also a field
  the app builds itself ("is set by the app, never by the window"). A harness
  gives only its zod schema and its two key lists to `defineSpawnPart`
  (`providers/spawn-part.ts:57`); nothing in it names a harness.
- Claude Code's part, 6 fields (`claude/spawn.ts:24`, contract `:84`): the
  window sends legacyVersion, agentsConfig, disableAutoMemory; main builds
  classicTerminalCopyPaste, clickableQuestions, disableBackgroundTasks.
- Codex's part, 7 fields (`codex/spawn.ts:759`, contract `:832`): the window
  sends codexOptions (required for a Codex session); main builds realmLaunch,
  resume, codexHooks, codexOpenElsewhere, askProjectDocMaxBytes, codexSandbox.
  `codex/local-launch.ts:125` builds the part directly; no flat step exists on
  that path any more.
- The strip list is kept: `MAIN_INTERNAL_SPAWN_FIELDS` (refreshAwaited,
  projectGate, projectGateDirs, codexLaunch, `ipc/pty-handlers.ts:195`) still
  drops what main sets for itself from a window request, and the part's parse
  refuses main-only fields from the window as a second line.
- The door's check of the request splits in two. The shared schema stays in
  `pty-handlers.ts`; the four harness-owned fields (legacyVersion, agentsConfig,
  disableAutoMemory, codexOptions) and the rule "codexOptions required when
  provider is codex" left it. `requestPartProblems`
  (`providers/core/spawn-part.ts:21`, called at `pty-handlers.ts:1239`) asks
  each registered harness to parse the fields it owns, and asks the session's own
  harness for the ones it cannot start without. Messages keep their old form
  (`<field>: <reason>`, `<field> required when provider is "<id>"`). The
  provider-name ratchet fell by one (the removed comparison): pty-handlers 7 to
  6, comparisons 248 to 247 (`tests/wp1/provider-name-ceilings.json`,
  `provider-name-ratchet.test.ts`); the other four counts are unchanged.
- The variables a terminal tab carries for a harness (Claude Code's four mouse,
  alternate-screen, mouse-click and background flags, stamped on a shell tab and
  a sign-in tab too) come from each registered package:
  `SessionProvider.terminalTabEnv` (`types.ts:1077`, optional, Claude Code's at
  `claude/index.ts:127`) and `terminalTabEnvOf` (`core/spawn-part.ts:39`) merge
  them in the registry's order. The shared part names none. The second harness
  offers none, because a tab of it carries none today. `buildSpawnCommand` takes
  them as its second argument so an elevated shell's kept variables still see
  them before the elevated branches run.
- One adapter folds today's flat fields: `foldFlatSpawn`
  (`providers/spawn-part.ts:91`), called at the one flat build site, the local
  Claude Code launch in `pty-manager.ts:5605`. SSH and the remote helper keep
  their own flat options and are untouched.

### Two designs, one taken

- The door: the shared schema keeps its export and shape (14 test files parse
  through it), and the harness fields moved out into the packages' parse. The
  dropped design was a second door function that replaced the schema; it would
  have broken every caller of `spawnOptionsSchema` for no gain.
- The tab variables: an optional member of the session contract. The dropped
  design was a core list of flags per provider id, which would have named the
  harnesses in the core (the thing this PR removes from the shared part).
- `spawnPart` is a getter on each provider class, not an instance field, so a
  stand-in made with `Object.create(ClaudeProvider.prototype)` has it. No other
  member is read at launch only, so none else changed.

### Equality of the launch lines (scope matrix)

Both records are held; neither file's committed content changed.

- Codex's local-launch record: `tests/fixtures/local-launch-characterisation.json`,
  43 cases, byte-for-byte the same file (its sha256 is now pinned in
  `tests/unit/main/spawn-parts.test.ts`). Its stand-in builder records the flat
  view of the folded launch (`standInBuilder`), so each case records the same
  fields it recorded before. `tests/wp1/codex-characterization.test.ts` (baseline
  pinned, 8 cases) now builds through the same fold and every assertion is
  unchanged. Both run green on this PC.
- Claude Code: no fixture-backed record exists at this base. What pins its launch
  lines is the unit suite (classic-mouse, clickable-questions, session launch
  environment, elevated kept variables, login-shell path and agents cases, all
  run green here; 7 of those files were converted to the fold with no
  assertion changed) and `tests/wp1/claude-characterization.test.ts`, which is
  host-quarantined and runs in CI only (it was not run here; its fake provider
  was given the real package's part, a one-line change). A fixture-backed Claude
  record is PR 4's first step.
- The mutant "change one byte of a Claude launch line" (a letter of the session
  id variable) turns 14 cases red across `claude-launch-login-path` and
  `session-launch-env`.

### Red and green

The first test commit is red on purpose: `spawn-parts.test.ts` (27 cases) fails
to load against the base (the modules do not exist). The second test commit
moves the builder and door tests onto the helpers (`tests/helpers/flat-launch.ts`,
`spawn-door.ts`, the registry-mock helper's stand-in handling) and lowers the
ratchet, and is red too (8 spot-checked files fail against the base). The
source commit turns both green. Mutants (by hand, reverted): a part field of the
other harness let through Claude Code's parse (5 cases red); `realmLaunch`
sendable from the window (3 cases red, after one named case was added for it);
one byte of the session id variable (14 cases red).

### ADR-009 note (no adversarial pass in a beta)

The spawn request's check in `pty-handlers.ts` is an IPC path, and a harness's
part and its parse are PTY argv construction. Both are touched, so the change is
security-sensitive by path; betas skip the pass, and this note stands in for it.
What it says to attack in the release candidate: that no field the app builds
for itself (realmLaunch above all, the proven program and its environment) can
be set from the window; that a field of the other harness is refused and not
ignored; that the values of the window's fields are checked by the same schemas
as before (moved verbatim, not loosened); that the codexOptions-required rule
still refuses a Codex start with none. No IPC channel was added, renamed or
removed, and the preload is untouched.

### The owner questions: the defaults taken

None of the three was answered when this PR was built. CFG39 builds as planned
(PR 6 moves each harness's rows into its own window descriptor, so nothing here
touches the config editor); the harness id opens in PR 10; a budget kind of usage
is data only. This PR does not depend on any of them.

### Surfaces

None. No changelog entry (no user-visible change), no app-knowledge, tips, tour
or README change, and no new IPC channel. `pty-manager.ts` is 9 lines shorter
(6954 to 6945) and its cap in `scripts/ci/pr-numbers.mjs` is lowered with it.

### What this PR leaves for the later PRs

- PR 6 sends the part from the descriptor's rows and opens the `harnessOptions`
  slot; until then the window request stays flat and the adapter is the only
  fold.
- PR 4 moves Claude Code's local launch into its package. It then removes the
  one place the app's settings are read in two forms: `pty-manager.ts` still
  reads classicTerminalCopyPaste, clickableQuestions and disableBackgroundTasks
  for a session, and `claudeTerminalTabEnv` reads the same three for a tab.
  Their defaults are written twice, until the launch moves and the part is
  built in the package.
- The door still holds harness-named request rules that are not field checks:
  extraArgs (its two readings), permissionMode, enableCodexReview, and the
  providerAccountId rules. They are PR 5 and PR 6 work; the provider-name ratchet
  still counts them.
- The seam gap list does not change here (this PR claims no cell).

### Checks run, and what was not

Typecheck clean. Green on this PC: the builder suites (31 files), the 279 files
that import the spawn door or the registry, the provider, architecture and wp1
files, and the CI guard set (447 files) with the touched tests, the whole lot
again with this session's own four terminal-tab variables removed from the
environment (see below). The legacy gate is green. One guard test fails on this
PC and not for this change: `installer-branding-guard` pins app-builder-lib
26.18.0 and the shared node_modules here holds 26.15.3.

CI (`ci.yml`, windows_tests, snap_e2e, remote_helper_e2e on): the first run, on
the fragment commit, found three things, all fixed in new commits.

- The login shell fallback test expects an elevated terminal tab to carry the
  mouse and background variables. This session's own environment sets the same
  four variables, so the test read them from the process and passed here. A tab
  gets them from the caller now. The test builds through the fold, and every
  affected suite was run again with those four removed (so the local result no
  longer depends on the shell the tests are started from).
- The host-quarantined characterisation suite holds provider core to imports of
  core, shared code and Node built-ins. `core/spawn-part.ts` imported the neutral
  part module for `windowPartOf`; the function now lives in core.
- The shell-only profile hold test's fake takes the real package's part from the
  layered helper already; the empty one added in the first pass threw ("only a
  getter") and was removed.

The second run, on `8e0439a3c`, is green: 24 jobs success, 22 skipped (the
legs these inputs do not turn on: helper, windows_installer, paste_e2e and the
rest), Test parts 1 to 4 on windows-2025 and windows-11-arm, Snap e2e and Remote
helper e2e on all six legs. The first run's Snap e2e also failed once, in
`hang-record.spec.ts` ("a quit with a drive that does not answer"), a freeze
timing case this PR does not touch; it passed on the second run.

Host-quarantined files edited here and never run on this PC:
`claude-characterization` (its fake gets the real package's part) and
`spawn-resume` (builds through the fold). CI ran both. Not needed for this PR: the SSH matrix
(no SSH file changed), and the helper, installer and paste end-to-end jobs.
