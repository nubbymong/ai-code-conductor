## 2026-12-15 -- 2.1.3-beta.39 harness definition, PR 4: Claude Code's local start into its package (built-in list 10 to 8, part one of the launch move)

Branch `feat/b39-harness-builtin-part-2`, on the aggregate tip `007b19383`.

### What this PR delivers, and what it does not (scope matrix)

The brief for this part was the whole list, 10 to 0. This PR delivers the tab
rows (local and held), the agent tools row at the local place, the record and
the shared test seams, and leaves EIGHT built-in rows and ONE seam gap for the
next part. Nothing here claims the list is closed.

| Item at a place | Before | After |
|---|---|---|
| tab, local | built-in `src/main/pty-manager.ts` `spawnPty` (:2194) | members `session.localLaunch.start` (providers/claude/local-launch.ts:35), `session.lifecycle.bind`, `unbind`, `describe` |
| tab, helperHere | built-in `spawnPty` | members `session.localLaunch.start`, `session.heldHookKinds`, `session.lifecycle.takeOver`, `session.lifecycle.serveUnseen` |
| agentTools, local | seam gap `doneInAppCode` | members `session.localLaunch.start`, `session.buildSpawnCommand` |
| agentTools, helperHere | seam gap | seam gap (the relay a held tab gets is the app's: `session-helper/app-wiring.ts` `useRelayConfig`; the package has no `heldToolLaunch`) |
| launchLine | built-in `src/main/spawn-claude-command.ts` `buildClaudeLaunchCommand` (:1027) | built-in, unchanged (see "The rename") |
| status local, helperHere, helperThere | built-in `src/main/attention-source.ts` `attentionForEvent` (:32) | built-in, unchanged |
| events local, helperHere | built-in `src/main/hooks/session-hooks-writer.ts` `injectHooks` (:424) | built-in, unchanged |
| accountIsolation local, helperHere | built-in `src/main/account-profiles.ts` `withProfileHome` (:4822) | built-in, unchanged |

Totals, before and after, and where each is held:

| Number | Before | After | Held by |
|---|---|---|---|
| built-in rows (BUILT_IN_CEILING) | 10 | 8 | tests/wp1/provider-conformance.test.ts |
| seam gaps (SEAM_GAP_CEILING) | 4 | 3 | the same file |
| known gaps | 11 | 11 | the same file |
| provider-name ratchet: comparisons | 245 (main 67, window 168, shared 10) | 244 (main 66) | tests/wp1/provider-name-ceilings.json, the ratchet test |
| defaulted ids | 83 | 82 | the same |
| registry lookups, launch-style tests, remote CLI terms | 18, 2, 0 | 18, 2, 0 | the same |
| R8 files and importers (68 and 110) | 68, 110 | 68, 110 | tests/wp1/harness-outside-packages.json (unchanged: no file left or entered the lists) |
| PTY_MANAGER_LINE_CAP (scripts/ci/pr-numbers.mjs) | 6945 | 6590 | the cap check |

The ceilings were lowered in the commit that dropped what they count. The R4
deep-import allowlist and the R2 allowlist stay `entries: []`.

### What moved (old to new)

Claude Code's interactive branch of the PTY manager's local start, 379 lines,
moved with no line it builds changed, into `src/main/providers/claude/local-launch.ts`:
`startClaudeLocalLaunch(request, core)` (:35) and `CLAUDE_LOCAL_LAUNCH` (:425),
which `ClaudeProvider.localLaunch` (providers/claude/index.ts:215) gives. In
pty-manager.ts the call is at :5903. The manager keeps what a terminal tab
shares with the Claude start: the account the session runs under, the
deferrals for a refresh or the project settings check, the profile home's
variables, the designated worktree and what the launch says. It hands the start
`LocalLaunchPrepared` (providers/types.ts:806): the shell and variables it
built, the account, the worktree, the Ask Conductor git ceiling, and four of its
own steps the start asks for (`resolveClaudeForPty`, `getResumePickerPath`,
`assertGatedDirectory`, `askGitEnvironment`). The start answers
`LocalLaunchStarted` with three more fields: the folder it launched in
(`launchCwd`), the conversation it resumes (`conversation`) and the line the
manager types after its 300 ms wait while the run is still the registered one
(`typedLine`). The wait and its guard (`isCurrent(run)`, the launch hold) stay
in the manager, which holds the run, so no run record crosses into the package.

No file moved. Members added: `ClaudeProvider.localLaunch`
(providers/claude/index.ts:215). Nothing else is new on the package.

### The rename, and why it is undone

Commit `da106b4d7` moved the four launch modules (`spawn-claude-command.ts`,
`claude-direct-launch.ts`, `claude-launch-walk.ts`, `claude-start-lookup.ts`)
into the package as import-path-only changes (151 specifiers in 81 files), as
the brief asks. The ten files outside the package that import them (the
cli-handlers, setup-handlers, pty-handlers, insights-runner, index.ts,
profile-read-at-start, local-sign-in-tab, resume-picker-worktrees,
launch-bindings and the manager) call fifteen functions of them (the walk's and
the start's pending and await pair, the start way, the picker node warm-up,
the sign-in line, the worktree list, the transcript path, the model flag, the
resume folder, the boot start). The dependency boundaries (R4 deep import, R7
reachability, R8 the harness code outside its package) refuse them in the
package until each importer reaches them through a member of the package, and
about fifty tests mock the old paths. That route (one optional group on the
session for the lookups and one for the pure launch-line helpers, the tests'
registry stand-in extended to carry both) is a part of its own and was not
built here, so the very next commit `e2172b590` puts the four files back,
again with import paths only (151 specifiers, 81 files, the exact inverse).
The moves are a net nothing in this PR. The manager's call to the start does not
need the files in the package, because the package's start imports them as the
manager did.

### Red and green

- `84594e9eb` (record first): the characterisation of a local Claude Code
  launch, `tests/unit/main/claude-local-launch-characterisation.test.ts` and
  `tests/fixtures/claude-local-launch-characterisation.json`, 35 cases, run
  against the real manager, registry and packages with only the binary
  lookup, the telemetry, and the writers of files stood in; recorded green
  on the manager as it was, and a mutant (one extra space in the effort flag)
  turned one case red. Windows only (the launch it records is Windows's
  PowerShell line and direct start); it is skipped elsewhere.
- `f07124821` (red): the conformance table at BUILT_IN 0 with the Claude cells
  naming members, and `claude-launch-seams.test.ts` (14 cases red).
- `10b79d803` (green for the tab and local tool rows): the start moves. The
  record holds without a line changed (35 of 35, compared twice). Two things
  in the record changed, neither a behaviour: it no longer records the second
  harness's three review-bookkeeping calls (99 entries in the fixture, which
  a new file may not name under the legacy-name gate), and the registry is
  composed as the app composes it (`composeProviders`) instead of by naming
  that package.
- The conformance table was set at 0 in the red commit and is set back to the
  8 rows still built in, with the 3 seam gaps, in the green one. It never
  exceeds the base's 10 and 4.
- `36be8f79b`: the list of the callers of the per-session writers in
  `session-token-files-per-start.test.ts` names the package's start.
- `15072edd6`: the fresh-conversation wiring test counts the resume pick
  where it is now (the manager holds the gate's one, the package's start the
  other).
- `98b6da214`, after the first CI run (windows legs red, 31 of the record's 35
  cases): the record had left out any variable whose value the machine that
  recorded it already carried, and a machine that runs a session of the app
  carries the five variables a launch stamps (three terminal-copy switches,
  background tasks off, the colour scheme), so the record was blind to them
  there and the clean CI machines showed them as added. The test now clears the
  app's own names first; the record was taken again with the base tip's manager,
  package and types put in place and put back (a difference of those five
  variables in 28 cases and nothing else), and the moved start produces it
  35 of 35. The first record was wrong about the machine, never about the move.
- The second CI run (commit `6c3545fb0`) left one case red on the Windows legs:
  the agent templates case records the refusal of a too-long command line, and
  that message states the line's length, which holds the test's own folders'
  spelling (40451 on one machine, 40469 on CI). The record now holds the length
  as <n>, taken again on the unmoved manager (that one line is the whole
  difference).
- `c94b69608`, the first run too: the account characterisation's stand-in session
  (a CI-only suite) carries the real session's `localLaunch`, and the Start in
  PowerShell test reads the setting's line from the package's start.

The red commit asks for more than this PR delivers (hook, attention and account
members; the seams file there has since been cut to what is delivered).

### Verification

- Typecheck (node, web, bridge): green.
- The legacy-name gate: 8 of 8 first and last; the manifest's path digest is
  the base's (`0bd4059f...`): no new file matches a predicate.
- Conformance, ratchet, dependency boundaries, session contract lock,
  pr-numbers, the seams file and the record: green. A sweep of the 202 unit
  tests that name the manager or the registry stand-in: green after two fixes
  (the exact-resume condition was restored to its original spelling through a
  constant, and the token-file callers list).
- On this PC the installer branding guard fails (the installed
  `app-builder-lib` is 26.15.3, the test's pin 26.18.0): it reads installer
  files this PR does not touch, so the CI guard script ends red here on that
  one test alone. `pty-manager-route` failed here only because a script this
  change had rewritten carried CRLF line ends under a shebang; it is green with
  the file as the repository has it. The first CI run is described above
  (commits `98b6da214` and `c94b69608`).
- Two things went wrong on the way and are fixed: the helper that rewrote
  module specifiers also rewrote text inside `tests/wp1/traceability.test.ts`
  (strings that look like imports), restored from the base byte for byte; and
  a Python rewrite left CRLF in files the repository holds with LF, normalised.

### ADR-009 note (no pass run: betas defer it)

Security-sensitive paths touched: PTY argv construction and the launch line
(the manager's launch branch moved byte for byte into the package; the launch
line, the extra flags, the direct start's command line and the 300 ms typed
line are built by the same lines, and the 35-case record asserts them);
credential code (`withProfileHome` is NOT touched in this PR; the start still
receives the home's variables from the manager's call to it, so the harness half
of it has not moved); the hooks writer and the per-session settings writer (called
from the start, unchanged). No IPC channel is added, renamed or removed; no
`webPreferences` change; no dependency changed. The run of the pass is deferred
to the beta's gate with the rest of the lane.

### The owner questions: the defaults taken

None was answered, so each default stands: each harness's config rows move into
its descriptor in PR 6 with the same rows and order; the harness id opens in PR
10; the budget usage kind is data and definition only.

### What this PR leaves

For the next part of the launch move (rows still built in):
- launchLine: the four launch modules into the package, once their ten
  importers reach them through the package (the route above), the R8 lists
  shrinking by those files and the importers. The seven manager imports of
  the pure helpers (`modelFlag`, `expandResumeTargetCwd`,
  `buildResumeTranscriptPath`) belong to that route.
- status x3: `lifecycle.attentionOf` for both packages (the five blocking
  notification types and the clearing events leave `ssh-attention.ts`; the
  second harness's mapping, its approval record and its idle mark leave
  `attention-source.ts` and its idle-record file). The attention source asks
  the session's package; today it asks by "is this a second-harness session".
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
  (session-helper/manager.ts), which the answer shape of `heldToolLaunch`
  does not carry; it needs an optional `back` first.
- the manager's `LOCAL_LAUNCH_STYLE` row for Claude Code (pty-manager.ts) and
  the prologue a terminal tab shares with the start (profile resolution, the
  deferrals, the home's variables): to move into one neutral module so the
  manager starts every harness through `session.localLaunch` and the style
  rows go; PTY_MANAGER_LINE_CAP lowers again then.
- deleting the `builtIn` cell kind (the definition, the judge, `BUILT_IN`,
  `BUILT_IN_CEILING`): only when the list is empty.
- the double read of the three terminal-copy settings between the manager and
  `claudeTerminalTabEnv` (PR 3's note) stays; the typed shared part and Claude
  part literals PR 3 asked for are PR 5's.
