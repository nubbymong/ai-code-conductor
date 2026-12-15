## 2026-12-15 -- HDEF39 PR 3: a launch is a shared part and one harness part (beta.39)

`SpawnOptions` is split. A launch is now the 18 keys every harness shares
(`SpawnShared`) and one field, `harnessPart`, that the core never reads; the
session's own package checks it (`SessionProvider.spawnPart`). The window, the
saved data and every launch line are unchanged: this is the third of the lane's
ten PRs, with no screen change and no user-visible change. Branch
`feat/b39-harness-spawn-parts`, base `cbc2eb2b8`.

### What the split says

- Shared part, exactly these 18 keys (`SPAWN_SHARED_KEYS`,
  `src/main/providers/spawn-part.ts:32`): sessionId, provider, cwd, cols, rows,
  ssh, shellOnly, elevated, fullyQualifiedLookup, signIn, terminalSecret,
  commandSecrets, configLabel, useResumePicker, model, effortLevel,
  hostColorScheme, askPrompt. A compile-time check fails if `SpawnShared` gains
  a key the list lacks. Types: `SpawnShared` (`providers/types.ts:22`),
  `SpawnOptions` with the one extra field (`:77`), `SpawnPartContract` (`:101`).
- A harness part is one contract: its keys, the keys the window may send, the
  keys it cannot start without, and a `parse(raw, origin)` (origin required:
  `'main'` or `'window'`; anything but `'main'` gets the strict check) that
  refuses a field that is not its own, by name, and, for a part that is not the
  app's own, also a field the app builds itself ("is set by the app, never by the
  window"). A harness gives only its zod schema and its two key lists to
  `defineSpawnPart` (`providers/spawn-part.ts:66`); nothing in it names a harness.
- Claude Code's part, 6 fields (`claude/spawn.ts:24`, contract `:84`): the
  window sends legacyVersion, agentsConfig, disableAutoMemory; main builds
  classicTerminalCopyPaste, clickableQuestions, disableBackgroundTasks.
- Codex's part, 7 fields (`codex/spawn.ts:759`, contract `:835`): the window
  sends codexOptions (required for a Codex session); main builds realmLaunch,
  resume, codexHooks, codexOpenElsewhere, askProjectDocMaxBytes, codexSandbox.
  `codex/local-launch.ts:125` builds the part directly; no flat step exists on
  that path any more.
- The strip list is kept: `MAIN_INTERNAL_SPAWN_FIELDS` (refreshAwaited,
  projectGate, projectGateDirs, codexLaunch, `ipc/pty-handlers.ts:195`) still
  drops what main sets for itself from a window request. The part's parse
  refuses a main-only field by name for any caller that hands it one (tested),
  but the door never does: it picks only the keys the window may send
  (`windowPartOf`), so a request's app-only key is left out, never refused.
  What keeps the window from setting one is that main builds the part from its
  own values (Codex's local launch builds it field by field), not the parse. The
  one app-only key a request shares by name is `resume` (a restored tab's
  target): the shared schema holds it to a UUID and main works the part's own
  `resume` out again from it and from the kept conversation.
- The door's check of the request splits in two. The shared schema stays in
  `pty-handlers.ts`; the four harness-owned fields (legacyVersion, agentsConfig,
  disableAutoMemory, codexOptions) and the rule "codexOptions required when
  provider is codex" left it. `requestPartProblems`
  (`providers/core/spawn-part.ts:23`, called at `pty-handlers.ts:1239`) asks
  each registered harness to parse the fields it owns, and asks the session's own
  harness for the ones it cannot start without. Messages keep their old form
  (`<field>: <reason>`, `<field> required when provider is "<id>"`). The
  provider-name ratchet fell by one (the removed comparison): pty-handlers 7 to
  6, comparisons 248 to 247 (`tests/wp1/provider-name-ceilings.json`,
  `provider-name-ratchet.test.ts`); the other four counts are unchanged.
- The variables a terminal tab carries for a harness (Claude Code's four mouse,
  alternate-screen, mouse-click and background flags, stamped on a shell tab and
  a sign-in tab too) come from each registered package:
  `SessionProvider.terminalTabEnv` (`types.ts:1081`, optional, Claude Code's at
  `claude/index.ts:127`) and `terminalTabEnvOf` (`core/spawn-part.ts:41`) merge
  them in the registry's order. The shared part names none. The second harness
  offers none, because a tab of it carries none today. `buildSpawnCommand` takes
  them as its second argument so an elevated shell's kept variables still see
  them before the elevated branches run.
- One adapter folds today's flat fields: `foldFlatSpawn`
  (`providers/spawn-part.ts:103`), called at the one flat build site, the local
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
be set from the window (it cannot because main builds the part from its own
values, and the door leaves the request's copy out; the parse's refusal is a
second line for another caller, not the door's); that a field of the other
harness is refused and not ignored; that the values of the window's fields are checked by the same schemas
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

### Review round (a separate Opus review of the first tip)

Every finding was taken in new commits on top; one was wrong.

- MAJOR, the door's second half had no test through the handler. New
  `tests/unit/main/pty-spawn-part-door.test.ts` drives the real `pty:spawn`
  handler on a fake ipcMain with the real packages registered: a non-semver
  legacy pin, the agent-template bounds (201 entries, a 201-character name, a
  100,001-character prompt) and a wrong-typed field are refused with "Invalid
  parameters" naming the field, nothing starts, and the same fields at their
  bounds go ahead. Deleting the `requestPartProblems` throw turns 4 of its 8
  cases red. The Codex part's window check cannot be reached through the handler
  (the sanitizer defaults or drops what it would refuse first), so it is not
  used as the wiring test; its schema is held by `spawn-parts.test.ts`.
- MAJOR, the protective variables on a shell tab and a sign-in tab failed open.
  The builder now fails closed: a shell built with no tab variables handed (the
  argument left out) carries Claude Code's own defaults, as a session with no
  setting does; only an answer given, an empty one included (every setting opted
  out), is taken as it is. The cases in `spawn-parts.test.ts` that pinned the
  fail-open result were turned over (red before, green after). The call in
  `pty-manager.ts` is now pinned at the pty-manager level too:
  `sign-in-tab-starts-claude.test.ts` records what the builder is handed for a
  sign-in tab, a terminal tab, an elevated terminal tab and a session; dropping
  the second argument of the shell build turns 3 of those 4 cases red. Those
  cases read what the builder was handed, never this computer's environment.
- MINOR, "the part's parse refuses main-only fields from the window as a second
  line" was never true at the door. Corrected here, in the ADR-009 note, in the
  doc comments on the contract (`types.ts`, `spawn-part.ts`) and on the
  Codex part's `resume`, which says why it shares a name with a request field.
  No key was renamed.
- MINOR, `foldFlatSpawn` took `object` and cast. It now takes
  `SpawnShared & Readonly<Record<string, unknown>>`: the values of the shared
  keys are typed again at the one build site, and the harness's keys ride
  beside them untyped. A string for `cols` at that call fails the typecheck now
  (it passed before), and so does a missing `sessionId`. What the type does not
  give: because of the index signature, a misspelled optional key (a shared
  one such as `fullyQualifedLookup`, or a harness's) still compiles and the
  fold drops it without a word, where the excess-property check on the
  `SpawnOptions` literal caught both before this PR. No misspelling exists at
  `pty-manager.ts:5605` today. PR 4 closes this (see below).
- MINOR, `parse`'s origin defaulted to the permissive branch. It is required,
  and any word but `'main'` gets the strict check, so a caller that leaves it
  out or misspells it is never given the unchecked one (a new case, red before).
- MINOR, the elevated-shell case returned early on Windows and reported a pass.
  It now runs as a Linux host through a platform mock on every platform, and
  asserts the sudo arguments.
- NITs: the doc path of `SPAWN_SHARED_KEYS` is corrected; the barrel's comment no
  longer says it exports the adapter (it is imported from its own module, which
  reads no registry); `claudeTerminalTabEnv` passes the settings straight to
  `claudeProtectiveEnv`, so each default is written once in that file; the door
  helper (`tests/helpers/spawn-door.ts`) registers the real packages whenever
  the registry lacks them, with a case that is red against the old helper.
- Not changed, and why. The reviewer's NIT that the header of
  `spawn-parts.test.ts` repeats a line is mistaken: that sentence is once, on
  lines 3 to 6. The commit-message notes on `c5c92d1a9` and `942f4c83f` cannot
  be changed without amending; the merge message should say the profile-hold
  fake keeps the real package's part, and that `942f4c83f` has a footer-spacing
  warning, not an error.
- Recorded for later. The Codex package now imports four value lists from an
  app module (`sanitize-restored-spawn-options`: CODEX_MODEL_MAX,
  CODEX_MODEL_RE, CODEX_EFFORTS, CODEX_PRESETS), and both packages import zod;
  they join PR 10's list of the app modules a package imports, and PR 8 can move
  the value lists into the package. `requestPartProblems` walks the closed
  provider list, as the registry's own `providerMembers` and
  `listProviderPackages` do; PR 10 opens the id and changes all three together.

### What this PR leaves for the later PRs

- PR 6 sends the part from the descriptor's rows and opens the `harnessOptions`
  slot; until then the window request stays flat and the adapter is the only
  fold.
- PR 4 moves Claude Code's local launch into its package. It then removes the
  one place the app's settings are read in two forms: `pty-manager.ts` still
  reads classicTerminalCopyPaste, clickableQuestions and disableBackgroundTasks
  for a session, and `claudeTerminalTabEnv` reads the same three for a tab.
  Their defaults are written twice, until the launch moves and the part is
  built in the package. The same move closes the fold's type gap: the launch
  then builds the shared part as a typed `SpawnShared` literal and the Claude
  Code part as a typed `ClaudeSpawnPart` literal, with no fold at that site (or
  the fold takes two arguments, `shared: SpawnShared` and a part record), so a
  misspelled key fails the compile again. PR 4's fragment records that it did.
- The door still holds harness-named request rules that are not field checks:
  extraArgs (its two readings), permissionMode, enableCodexReview, and the
  providerAccountId rules. They are PR 5 and PR 6 work; the provider-name ratchet
  still counts them.
- The seam gap list does not change here (this PR claims no cell).

### Checks run, and what was not (the first tip; the review round's are below)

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

### Review round: the checks

- Red first, in `569dad6d8`: of the new and turned-over cases, two fail on the
  source as it stood (the part's origin taken as unchecked when left out, and a
  shell built with nothing handed carrying no protective variable); the other
  new cases pin what already held and were shown red under a mutant instead.
- Mutants, each applied by hand to the committed tree and reverted: the door's
  throw removed from `pty-handlers.ts` (4 of the 8 cases in
  `pty-spawn-part-door.test.ts` red); the second argument of the shell build
  dropped in `pty-manager.ts` (3 of the 4 tab-variable cases in
  `sign-in-tab-starts-claude.test.ts` red); the old door helper put back (its
  one case red); a string for `cols` at the fold site (a typecheck error,
  TS2322; the old `object` parameter took it).
- Green on this PC with this session's four terminal-tab variables removed from
  the environment: the touched and builder suites (33 files, 709 cases), the 279
  files that import the door or the registry (4 batches, 6,462 cases), 97
  provider, architecture and wp1 files (2,110 cases), and the CI guard set
  (427 files, 64 host-quarantined files left to CI). The touched suites also
  pass with the variables present. Typecheck clean. The legacy gate is green
  first and last. The one red guard on this PC is the same as before this round:
  `installer-branding-guard` (the pinned app-builder-lib is 26.18.0, the shared
  node_modules holds 26.15.3); this change touches nothing it reads.
- The run of `ci.yml` for this round, with the same inputs as the last green
  run, is named in the lane's return; its link is not written here, because a
  commit that records it would no longer be the tip it ran on.
