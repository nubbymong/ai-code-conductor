## 2026-12-15 -- 2.1.3-beta.39 harness definition, PR 4 part one: Claude Code's local start into its package (the built-in list stays at 10; one seam gap closes)

Branch `feat/b39-harness-builtin-part-2`, on the aggregate tip `007b19383`.

### What this part delivers, and what it does not (scope matrix)

The brief for PR 4 was the whole list, 10 to 0, and the `builtIn` cell kind's
deletion. THIS IS PART ONE OF IT. It delivers the record, the move of Claude
Code's interactive start into its package, and the agent tools row at the local
place. It leaves ALL TEN built-in rows and TWO of the three seam gaps, and the
kind stays in the definition, the judge and the table. Nothing here claims the
list is closed or smaller; a part two is owed before the beta.39 cut (the jobs
are under "What part two takes").

PR 4 is therefore part one, and part two is a separate lane. The built-in list
is 10 at this tip (`BUILT_IN_CEILING` 10): the eight rows part two takes besides
the tab rows (launchLine, status x3, events x2, accountIsolation x2) and the two
tab rows (local, helperHere) that stay until the prologue moves.

An earlier tip of this branch took the two tab rows out of the list (10 to 8).
The review found that the manager still holds code only Claude Code uses (the
`claude-shell` row of the launch style table, the check that the id is the
Claude Code one, the fallback lookup, the prologue below, the typed-line timer),
so a tab cell that names package members reported less app code than does the
item. The two tab rows are back, naming `spawnPty` as at the base; they come out
when the prologue moves.

| Item at a place | At the base | Now |
|---|---|---|
| tab, local | built-in `src/main/pty-manager.ts` `spawnPty` | built-in, unchanged (the start inside it is the package's) |
| tab, helperHere | built-in `spawnPty` | built-in, unchanged |
| agentTools, local | seam gap `doneInAppCode` | members `session.localLaunch.start`, `session.buildSpawnCommand` (its tool config is written by its own start) |
| agentTools, helperHere | seam gap | seam gap (the relay a held tab gets is the app's: `session-helper/app-wiring.ts` `useRelayConfig`; the package has no `heldToolLaunch`) |
| launchLine | built-in `src/main/spawn-claude-command.ts` `buildClaudeLaunchCommand` | built-in, unchanged (see "The rename") |
| status local, helperHere, helperThere | built-in `src/main/attention-source.ts` `attentionForEvent` | built-in, unchanged |
| events local, helperHere | built-in `src/main/hooks/session-hooks-writer.ts` `injectHooks` | built-in, unchanged |
| accountIsolation local, helperHere | built-in `src/main/account-profiles.ts` `withProfileHome` | built-in, unchanged |

Totals, base and now, and where each is held:

| Number | Base | Now | Held by |
|---|---|---|---|
| built-in rows (BUILT_IN_CEILING) | 10 | 10 | tests/wp1/provider-conformance.test.ts |
| seam gaps (SEAM_GAP_CEILING) | 4 | 3 | the same file |
| known gaps | 11 | 11 | the same file |
| provider-name ratchet: comparisons | 245 (main 67, renderer 168, shared 10) | 244 (main 66) | tests/wp1/provider-name-ceilings.json, the ratchet test |
| defaulted ids | 83 | 82 | the same |
| registry lookups, launch-style tests, remote CLI terms | 18, 2, 0 | 18, 2, 0 | the same |
| R8 files and importers | 68, 110 | 68, 110 | tests/wp1/harness-outside-packages.json (no file left or entered the lists) |
| PTY_MANAGER_LINE_CAP (scripts/ci/pr-numbers.mjs) | 6945 | 6595 | the cap check |

The R4 deep-import allowlist and the R2 allowlist stay `entries: []`.

### What moved (old to new)

Claude Code's interactive branch of the PTY manager's local start, 379 lines,
moved with no line it builds changed, into `src/main/providers/claude/local-launch.ts`:
`startClaudeLocalLaunch(request, core)` and `CLAUDE_LOCAL_LAUNCH`, which
`ClaudeProvider.localLaunch` (providers/claude/index.ts) gives. The manager calls
it from its Claude Code branch, after refusing a package that has no such group
(`notStartable`: a package without the group is no way to start it). The manager
keeps what a terminal tab shares with the start, as the tab rows say: the
account the session runs under, the deferrals for a refresh or the project
settings check, the profile home's variables, the designated worktree and the
shell. It hands the start `LocalLaunchPrepared` (providers/types.ts): the shell
and variables it built, the account, the worktree, the Ask Conductor git
ceiling, and four of its own steps the start asks for (`resolveProgram`,
`getResumePickerPath`, `assertGatedDirectory`, `askGitEnvironment`). The
start's options are the request's own `options`, passed once. The start answers
`LocalLaunchStarted` with three more fields: the folder it launched in, the
conversation it resumes and the line the manager types after its 300 ms wait
while the run is still the registered one. The wait and its guard stay in the
manager, which holds the run, so no run record crosses into the package.

The start takes the manager's records and doors only through the core it is
handed: the run folder (`noteAgentRunFolder`), and five doors added to
`LocalLaunchCore` for it (`releaseRunFiles`, `releaseRunToken`,
`removeFailedLaunchFiles`, `resumeTargetTaken`, `resourcesDirectory`; each read
when called, not when the manager loads). It imports no module from
`sessions/launch-bindings`, `sessions/process-gone` or `ipc/setup-handlers`
(a seams test holds it). The path-for-log rule is one function now
(`describePathForLog`, shared/safe-text.ts), used by the manager and by both
harnesses' starts.

No file moved. Members added: `ClaudeProvider.localLaunch`.

### The rename, and why it is undone

Commit `da106b4d7` moved the four launch modules (`spawn-claude-command.ts`,
`claude-direct-launch.ts`, `claude-launch-walk.ts`, `claude-start-lookup.ts`)
into the package as import-path-only changes (151 specifiers in 81 files), as
the brief asks. The ten files outside the package that import them (the
cli-handlers, setup-handlers, pty-handlers, insights-runner, index.ts,
profile-read-at-start, local-sign-in-tab, resume-picker-worktrees,
launch-bindings and the manager) call fifteen functions of them. The dependency
boundaries (R4 deep import, R7 reachability, R8 the harness code outside its
package) refuse them in the package until each importer reaches them through a
member of the package, and about fifty tests mock the old paths. That route
(one optional group on the session for the lookups and one for the pure
launch-line helpers, the tests' registry stand-in extended to carry both) is a
part of its own, so `e2172b590` puts the four files back, again with import
paths only (the exact inverse). The moves are a net nothing in this branch.
If the aggregate takes this branch commit by commit, the history holds `f07124821`
(red by design, the table at 0) and the rename pair; squash it.

### Red and green

- `84594e9eb` (record first): the characterisation of a local Claude Code
  launch, `tests/unit/main/claude-local-launch-characterisation.test.ts` and
  `tests/fixtures/claude-local-launch-characterisation.json`, run against the
  real manager, registry and packages with only the binary lookup, the
  telemetry, and the writers of files stood in; recorded green on the manager as
  it was, and a mutant (one extra space in the effort flag) turned one case red.
  Windows only (the launch it records is Windows's PowerShell line and direct
  start); skipped elsewhere.
- `f07124821` (red): the conformance table at BUILT_IN 0, and
  `claude-launch-seams.test.ts` (14 cases red).
- `10b79d803` (the move): the move did edit the record and its test. The record
  lost 480 lines and gained none: the code-review registration observations (28
  registrations and 71 releases), because the two review stand-ins that recorded
  them name the second harness's review calls, which the legacy-name gate
  refuses in a new file; the test lost those two stand-ins (15 lines changed,
  with the second harness's review name out of the log filter). Every other
  observation held without a line changed. The registration came back in
  `51ad311c6` (item 3 below).
- The record was taken again three times after that, each time on the manager,
  package and types as they were before the move (never on the moved start),
  and each time the moved start produced it case for case:
  1. `98b6da214`: the first record left out any variable whose value the
     machine already carried, and a machine that runs a session of the app
     carries the five variables a launch stamps, so the record was blind to
     them. The test now clears the app's own names first (28 cases gain those
     five variables).
  2. `5f17ab4ba`: a refused command line's message states its length, which
     holds the test's own folders' spelling; it is `<n>` now.
  3. `51ad311c6`, the review round (below): the code-review registration,
     restored by reading `reviewRegistrationOf` from the app's own registry in
     place of a stand-in.
- `36be8f79b`, `15072edd6`, `c94b69608`: the list of the per-session writers'
  callers, the fresh-conversation wiring test, the CI-only stand-in session of
  the account characterisation and the Start in PowerShell test follow the code
  to the package.

### The fix round after review (every finding)

1. Part one only (MAJOR). Recorded as such throughout this fragment. The tab
   rows are back (finding 2). Part two is owed before the cut, with its jobs
   named below; this part does not close the list and does not delete the kind.
2. The tab rows are built in again, naming `spawnPty` with a doc that says what
   remains in the manager (providers/claude/index.ts). The shared types lose
   the harness name `resolveClaudeForPty` (it is `resolveProgram`); `options`
   is passed once. The Claude Code part fields of the shell start's options
   (`legacyVersion`, `agentsConfig`, `permissionMode`, `extraArgs`) stay typed
   in `LocalLaunchShellOptions` until PR 5 and PR 6 type the launch's parts
   (the manager's start reads the flat options today; PR 3's adapter folds them
   for the spawn request, not for this call). The package's imports of the
   manager's records are replaced by the core's doors, as above. Counted as
   the distinct main-process modules the Claude Code package's files import
   from outside `src/main/providers`: 41 at the base, 54 at the reviewed tip,
   51 now. The ten the move added and kept are the start's own (the config
   read, the hooks and per-session settings writers, the canvas plugin, the
   resume target and fresh-conversation rules, the transcript binder and
   companion folder, the launch-line terms, the session name and the path
   rule); the app-module list PR 10 records starts from this count.
3. The record observes the code-review registration again: the folder the
   session is registered for (read from the app's own registry after the launch
   and after its end) and how many reviews it is registered for. One case more:
   a launch in the home folder, registered for none. The record gained 484
   lines and lost none. Mutants: the pre-override folder registered (the
   exact-resume case turns red) and the home refusal off (the home case turns
   red). The log line that states the refusal is not kept in the record (it
   names the second harness's tool, which a new file may not under the legacy
   name gate); the registration itself is read instead.
4. `resolveResumeLaunch` is no longer imported by the manager.
5. The manager's import of the container-command names has the base's four
   lines again, and the five blank lines left where imports went are gone: the
   manager's diff against the base now holds the removed names and the moved
   branch, and nothing else outside the doors and docs named here.
6. A package with no local launch group is refused by the manager with its own
   sentence, nothing started (`notStartable`), in place of an assertion that
   threw a type error. A test in the record's file holds it (it turns red with
   the assertion form back).
7. The ADR-009 note below is complete; this fragment has a surfaces line; the
   area is called "renderer", as the ratchet names it.
8. The stale docs: the claude package's two blocks, the launch style doc, and
   the hooks writer's comment about where the settings file is written. Two
   comments of the same sentence in `hooks/per-session-settings.ts` and
   `session-helper/manager.ts` are in files this lane does not own; part two
   takes them.
9. `launchCwd` is optional on the shared answer because the second harness's
   start answers none; the manager's read of it keeps the fallback and the type
   says so. The leftovers that were real are gone: the cast on the launch time
   (it starts at 0 and is set before the start returns), the duplicated options,
   the third copy of the path-for-log rule, the wrapper `lifecycleCore`, the
   wrong indentation.
10. Not changed, by nature: the stat-dirty files in the worktree have the
    committed content (hash equal), only a line-ending stat; the guards were run
    again at the end (below); the PR numbers job is skipped by a dispatch, so
    the cap was read by hand and by `pty-manager-route.test.ts` (6595 lines, the
    cap 6595).

### Verification

- Typecheck (node, web, bridge): green.
- The legacy-name gate: 8 of 8 first and last; the manifest's path digest is
  the base's (`0bd4059f...`): no new file matches a predicate.
- Conformance, ratchet, dependency boundaries, session contract lock,
  pr-numbers, the seams file, the harness claim test and the record: green. A
  sweep of the 269 unit and WP1 tests that name the manager, the registry
  stand-in or the provider types (the ones that are not host quarantined): green.
- The repo-wide guards (436 files, the host-quarantined ones left to CI) were
  run again on the final tree and after the last source change: every file
  green but one. On the PC this was built on the installer branding guard
  fails (the installed `app-builder-lib` is 26.15.3, the test's pin 26.18.0): it
  reads installer files this PR does not touch, so the script ends red on that
  one test alone.

### ADR-009 note (no pass run: betas defer it)

Security-sensitive paths touched, for the one pre-stable round:
- PTY argv construction and the launch line: the manager's launch branch moved
  byte for byte into the package; the launch line, the extra flags, the direct
  start's command line and the 300 ms typed line are built by the same lines,
  and the record asserts them.
- The code-review and Agent Canvas serving roots: `lifecycle.bind`, which
  registers them, is now called from the package's start with the manager's
  core (before, from the manager with the launch bindings' core; the call line
  is the same). The root registered for a review is the folder the launch
  ACTUALLY started in, after any resume override, and never the home folder (an
  earlier round's fix); the record holds both facts (the exact-resume case and
  the home case), and a mutant of each turns it red. The Agent Canvas root stays
  the configured folder, and is not the one the resume override names.
- The project-settings gate: the check that a folder the launch runs in is one
  the gate covered (`assertGatedDirectory`, the managed launch's refusal) is
  still the manager's function; the start now calls it through the prepared
  bag, at the same point (after the resume decision, before the shell).
- The per-run files and the gateway token: the start takes and gives them back
  through the core's doors (`releaseRunFiles`, `releaseRunToken`,
  `removeFailedLaunchFiles`), the manager's own functions, called at the same
  places as before.
- Credential code: `withProfileHome` is NOT touched; the start still receives
  the home's variables from the manager's call to it.
- The hooks writer and the per-session settings writer (called from the start,
  unchanged).
- No IPC channel is added, renamed or removed; no `webPreferences` change; no
  dependency changed. The run of the pass is deferred to the beta's gate with
  the rest of the lane.

### Surfaces (the user-facing sweep)

No change a user can see: no changelog entry, no change to `app-knowledge.ts`,
the tips library, the guided tour, the Feature Guide or the README. The Claude
Code launch a user starts is the same line, the same files and the same
registrations, as the record holds.

### The owner questions: the defaults taken

None was answered, so each default stands: each harness's config rows move into
its descriptor in PR 6 with the same rows and order; the harness id opens in PR
10; the budget usage kind is data and definition only.

### What part two takes (rows still built in)

- launchLine: the four launch modules into the package, once their ten
  importers reach them through the package (the route above), the R8 lists
  shrinking by those files and the importers. The seven manager imports of the
  pure helpers (`modelFlag`, `expandResumeTargetCwd`, `buildResumeTranscriptPath`)
  belong to that route.
- tab, local and held: the prologue the manager keeps for the start (profile
  resolution, the deferrals, the home's variables, the shell it builds), into
  one neutral module, so the manager starts every harness through
  `session.localLaunch` and the `claude-shell` row goes; `LocalLaunchPrepared`,
  `LocalLaunchShellOptions` and the three fields of the answer then leave the
  shared types. PTY_MANAGER_LINE_CAP lowers again then.
- status x3: `lifecycle.attentionOf` for both packages (the five blocking
  notification types and the clearing events leave `ssh-attention.ts`; the
  second harness's mapping, its approval record and its idle mark leave
  `attention-source.ts` and its idle-record file). The attention source asks the
  session's package; today it asks by "is this a second-harness session".
- events x2: `prepareSessionHooks` and `rewriteSessionHooks` for Claude Code
  (its settings shape moves in; the neutral writer stays), `lifecycle.hookEvent`
  already exists.
- accountIsolation x2: `realmFolders.prepare` and `launch.prepare` over the
  profile store, and `withProfileHome`'s harness half. Giving Claude Code a
  `realmFolders` flips `managesAccounts` (core/accounts-service.ts:771, which
  keys on `p.auth && p.realmFolders && providerRealmKind(id)`) onto the
  managed-account flows, so it needs a re-key (an explicit flag on the
  operations) in the same change, with a test that Claude Code's flows do not
  change.
- agentTools, held place: `heldToolLaunch` for Claude Code. The held relay
  switches a settings file with a `back` for a refused launch
  (session-helper/manager.ts), which the answer shape of `heldToolLaunch` does
  not carry; it needs an optional `back` first.
- deleting the `builtIn` cell kind (the definition, the judge, `BUILT_IN`,
  `BUILT_IN_CEILING`), with the harness claim test proving a built-in cell is
  refused: only when the list is empty.
- the comments in `hooks/per-session-settings.ts` and `session-helper/manager.ts`
  that say the settings file is written "pty-manager.ts: spawnAgentPty, then
  writeLocalSessionSettings": they are in files this lane does not own.
- the double read of the three terminal-copy settings between the manager and
  `claudeTerminalTabEnv` (PR 3's note) stays; the typed shared part and Claude
  part literals PR 3 asked for are PR 5's.
