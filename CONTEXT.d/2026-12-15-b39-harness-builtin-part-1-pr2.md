## 2026-12-15 -- HDEF39 PR 2: the built-in list 18 to 10 (beta.39)

The second of the harness lane's ten PRs. Eight of Claude Code's 18 built-in
rows leave the closed list: its two marks, its weekly usage at two places, its
switch-account carry at two places and its Sentinel version backstop at two places. Its
price table also leaves the app, which closes the one seam gap PR 1 pinned for
it. No screen changes. Branch `feat/b39-harness-builtin-part-1`, base
`55aa2c82c` (the aggregate with PR 1 and PR 3 in it).

### The rows (BUILT_IN 18 to 10, SEAM_GAPS 5 to 4)

| # | Row | Member now |
|---|-----|------------|
| 1, 2 | icon, both harnesses | `descriptor.icon` (`src/renderer/providers/claude/index.ts` :15, the second harness's :175) |
| 3, 4 | Claude weeklyUsage local, helperHere | `usage.live` + `usage.lastSeen` (`providers/claude/usage.ts` `createClaudeUsageOperations`, wired at `claude/index.ts` :473; claim :396) |
| 5, 6 | Claude switchCarry local, helperHere | `session.lifecycle.switchCarry` + `session.lifecycle.hookEvent` (`claude/lifecycle.ts` :245 and :247; claim :398) |
| 7, 8 | Claude sentinel local, helperHere | `setup.supportedVersions` + `setup.versionCheck` (`claude/review-launch.ts`; the floors check is `claude/version-check.ts`; Sentinel asks the registry through `sentinel/supported-range.ts` `versionCheckOf`; claim `CLAUDE_SENTINEL`) |
| seam | Claude tokenomics | `pricing` + `session.ingestSessionTelemetry` (`claude/pricing.ts` :96 `CLAUDE_PRICING`; claim :445) |

Rows 1 and 2 were the harness's icon in each package's claim (`claude/index.ts`
:430, the second harness's claim :694). The ten left: Claude launchLine; tab at
local and helperHere; status at all three places; events at local and
helperHere; accountIsolation at local and helperHere. They are PR 4's. The
seam list is now options (both harnesses, PR 6) and agentTools at Claude's
local and helperHere places (PR 4). KNOWN_GAPS stays 11.

### What moved

- Marks. The sidebar's two per-harness glyph names, the pair table and
  the comparisons that picked a mark are gone: `HarnessGlyph` in
  `components/sidebar/Badges.tsx` draws the registered descriptor's `icon`
  data (viewBox, stroke width, paths), a neutral mark for an id with none, and
  the shell its own. The same paths and widths as before, one place each. One
  provider-name comparison goes with them (Badges.tsx, 3 to 2).
- Prices. `tokenomics/tk-pricing.ts` no longer holds Claude's table, the two
  readers that check the shared list and the saved copy, or a lookup of the
  second harness (its one comparison and one lookup are gone from the ratchet). It fetches the shared LiteLLM list once, hands every
  registered package its part, keeps each package's saved copy for the day and
  merges what the packages price, first registered wins. The table and
  readers are `providers/claude/pricing.ts`. The contract grew three optional
  or required fields so both packages say how, never by a name: `savedAs` (the
  file name each already had), `takesEmptyList` (the second harness's saved an
  empty list so the day's window held; Claude's never did), and
  `cacheWritePer1M` on a price (only Claude bills a cache write).
- Anthropic usage read. `readProfileToken`, the credentials type and
  `fetchUsageRaw` moved from `usage/account-usage.ts` to
  `providers/claude/usage-read.ts` unchanged (`claudeUsageRead`). The neutral
  module keeps the figures, the kept readings, the pause and the checker, and
  is handed the reader by the composition root (`setClaudeUsageRead` in
  `compose.ts`). It also exports the two figures the package's operations
  answer from (`liveUsageFigure`, `lastSeenUsageFigure`).
- Carry. `sessions/local-journal-carries.ts` is `providers/claude/journal-carries.ts`
  (a rename commit that changed import paths only). The app now tells every
  registered lifecycle through three doors in the new light module
  `sessions/carry-doors.ts` (`carryLaunched`, `carryTranscriptReported`,
  `carryForgotten`; light so the close handler imports no launch bindings); main no
  longer subscribes to the hooks for the prompt, because `hookEventHeard`
  already reaches each lifecycle's `hookEvent`. The session contract's list of
  calls after a close takes `carryForgotten` for `forgetLocalClaudeCarry`.
- Sentinel range and backstop. `sentinel/supported-range.ts`
  (`supportedVersionsOf`, `testedVersionOf`, and, from the fix round,
  `versionCheckOf`) reads any harness's range and version backstop from the
  registry; the lookup of one harness's package and the table of tested
  versions with one empty row are gone. Claude declares
  `{ minimum: '2.1.278' }`, no `maximumTested`, and its floors check
  (`minVersionFindings`, `staleMinVersionFindingIds`, the manifest type and the
  shipped manifest) is the package's `setup.versionCheck`: the same findings,
  ids and words, moved out of `sentinel/sentinel-version.ts`, which keeps the
  version parse and compare. The claim names `setup.supportedVersions` and
  `setup.versionCheck`, not `review` (Claude's `review` is the code-review
  reviewer, which Sentinel does not use).
- Usage view and guard. `allowanceOfReading` (`accounts-service.ts` :397)
  carries a reading's kind and budget to the view: none gives none, `windows`
  is kept, a budget is copied whole when it is a plain used-of-allowed and is
  dropped with its kind when it is not, an unknown kind is carried by name.
  `usageKindKnown` (`UsageCell.tsx` :443) makes the cell, the line and the
  heading aside draw nothing for a kind that is not windows or absent (never a
  0%, ADR-042). The line is the grey no-figure mark with no words; the budget
  drawing itself waits for its mockup, as PR 1 recorded.

### The fix round (the independent review's nine findings)

One round, new commits on top, regression tests first (7 files, 23 cases, red
on purpose in the first commit of the round, then green one finding at a time).

| Finding | What was done |
|---------|---------------|
| MAJOR: rows 7 and 8 left BUILT_IN while the Claude check still ran `minVersionFindings` by name | The floors check is the package's `setup.versionCheck` (`claude/version-check.ts`), Sentinel asks the registry (`versionCheckOf`), the claim names the two members that now act. A test fails if `sentinel/index.ts` names the floors functions or the manifest. The version read and the analysis run are named above as PR 7's. BUILT_IN stays 10. |
| MINOR: usage members never called by the app's own path; a setter named after the harness; silent fallback | The fallback is no longer silent (one log line, no account named; test). The rest is named above as left for PR 7, which the finding allowed. |
| MINOR: a second contract shape for the carry; one payload sent to every lifecycle | `carryLaunched` now names the launching harness: its carry gets the launch, every other carry gets none. The two shapes are one in PR 4 (above). |
| MINOR: `pricing.savedAs` unchecked | `packageRegistrationProblem` refuses a name that is not a plain lower-case .json name, and `registerProviderPackage` refuses a name another package already holds (new test file, 19 cases). |
| MINOR: `ingestSessionTelemetry` is not the token counts | Not changed in code: the cell copies the second harness's accepted cell, and the brief's PR 2 closes the price table only. Named above for PR 7 and PR 8. |
| NIT: stale comments in `accounts-view.ts` | Rewritten (and a test reads the comments as one text and fails on the old phrases). |
| NIT: double cast for an unknown kind | The allowance type has a member for it, made only by `unknownUsageKind`; no cast. |
| NIT: `tk-pricing.ts` header names the harness to satisfy the ledger | Not changed, with the reason above: removing the word turns the legacy gate red (STALE row), and the ledger is not this lane's to edit. |
| NIT: the red commit holds only the new tests, the ceiling fell one commit at a time | A process note; nothing to change. This round did put its red tests in one commit first. |

The importer sweep of the round (316 test files that name the registry, Sentinel, the
usage module, the launch bindings or the pty handlers; the quarantined ones
and the native ones left out) found one more suite red: the retire suite, which
runs the real Sentinel service with no package registered, so the check found
no backstop and closed no stored floor finding. It now registers the real
Claude package, as the running app has it. A Sentinel with no Claude package
registered raises and retires nothing from the version alone; the app always
registers it at start.

### Decisions where the brief and the code differed

- Claude's carry cell does not name `realmFolders.copyConversation` and
  `session.lifecycle.keptConversationSource`, as the second harness's does.
  The accounts service treats a package as managing accounts when it has
  `auth`, `realmFolders` and a realm kind (`accounts-service.ts` :746 in the
  base), so a `realmFolders` on Claude would switch Claude's profile accounts
  onto the managed-account flows, and a Claude `keptConversationSource` would
  change `carryForRespawn`. Both are behaviour. The cell names the lifecycle's
  own doors instead. PR 4 decides how `managesAccounts` keys when Claude's
  launch moves in.
- Claude's range has no tested-up-to version, and its `minimum` is read by no
  check (its backstop is the manifest's floors, which the shipped manifest has
  none of today). The app has never stated a tested version for Claude Code, so a
  value would change the Version check's word on the Sentinel panel, and a new
  too-old finding would be a visible change. The Version check keeps its
  stand-in (the highest version Sentinel has checked). If the owner wants
  either, it is a value and a few lines, and a screen change.
- Claude's package has `live` and `lastSeen` and no fresh `read`: the
  background check stays the app's, so no account is read twice. `account.usage`
  is `supported` where the figures are handed over (`claudeFullyWiredCapabilities`)
  and `unknown` where they are not, so the package declares only what it backs.
- Claude's usage readings carry no credits: Claude's are money, and a reading's
  `credits` is a count.
- Two designs dropped for fewer parts: tk-pricing fetching per package (one
  fetch of the shared list and a loop is simpler); a `saveEmpty`-always rule
  (it would have written a new empty file for Claude where there was none).

### Left in place, and named

- `credentialFilesOf` and `storedTokenValid` stay in `usage/account-usage.ts`:
  the background queue reads whether a stored token is still valid,
  synchronously, from the same credentials files (sign-in change detection).
  Moving them is a second move of credential reading for no row; it is for the
  PR that gives the registry one sign-in reader.
- Sentinel's analysis runner still looks up the second harness's review
  operations by name (`sentinel/index.ts`): that is the review item, not the
  range. Ratchet lookups there 2 to 1.
- Claude's Sentinel version READ and its analysis run are still the app's:
  both go through `claude-headless.ts` (`spawnClaudeHeadless`, in
  `claudeUpdateAtStart`, `claudeRerunCheck` and `claudeAnalysisRunner`), which
  moves with PR 7. The cell is honest about the half that moved (the floors
  check and the range); the other half is PR 7's, named here.
- The usage module still names Claude's reader by a setter of its own
  (`setClaudeUsageRead`, handed over by the composition root) and keeps
  `parseUsage` (Anthropic's five-hour and seven-day shape, in
  `usage/usage-buckets.ts`) and `credentialFilesOf` / `storedTokenValid`. The
  `usage.live` and `usage.lastSeen` members answer an account from the figures
  the neutral module keeps; the app's own usage path (`fetchAccountUsage`, the
  background check) still runs in the neutral module. Moving the reader behind a
  member the module asks the registry for, and the parser into the package, is
  PR 7's (it goes with the headless run and the credential readers).
- Tokenomics: `session.ingestSessionTelemetry` is the status-line watcher for
  Claude Code, not the per-turn token counts. Those are read by the app's own
  parsers in `tokenomics/tk-parse.ts` (`parseClaudeUsageLine`, and the second
  harness's rollout reader beside it). The seam gap closed for the price table,
  as this PR's scope says; the token-count half moves with PR 7 (Claude Code) and
  PR 8 (the second harness).
- The two carry shapes (`switchCarry`, and the second harness's
  `realmFolders.copyConversation` with `keptConversationSource`) become one
  when `managesAccounts` is re-keyed in PR 4; the doors in
  `sessions/carry-doors.ts` then call the one.
- `tokenomics/tk-pricing.ts` keeps a mention of the second harness's name in
  its header, on purpose: its row in the legacy ledger is matched by that
  word, and dropping the word makes the gate fail with a STALE row (tried, and
  run). The ledger is the orchestrator's: drop the row and the word together at
  the merge.
- The remote path's usage strip (`RemoteAccountUsage`) is still windows-only,
  as PR 1 said.

### The four totals, before and after

| Total | Base | Now |
|-------|------|-----|
| BUILT_IN rows | 18 | 10 |
| SEAM_GAPS | 5 | 4 |
| KNOWN_GAPS | 11 | 11 |
| Name checks: comparisons | 247 (main 68, window 169, shared 10) | 245 (67, 168, 10) |
| Name checks: defaulted ids | 83 | 83 |
| Name checks: lookups | 20 (all main) | 18 |
| Name checks: launch-style tests, remote-CLI terms | 2, 0 | 2, 0 |

R8 (`harness-outside-packages.json`): files 68 (38 main, 23 window, 7 shared)
and importers 110 (60 main, 48 window, 2 shared), both unchanged. No file the
lists name moved, and none of the moved files had a harness id in its name
(`local-journal-carries.ts` did not), so there is nothing to take off. The
ceilings were lowered in the same commit as each drop and recomputed from the
test output.

### Red and green

Commit 1 is seven test files, red on purpose (22 cases): marks, price
operations, carry, range, usage operations, the view's kind and the cell's
unknown kind. Each turned green in its own area's commit: marks with the icon
commit; prices with the pricing commit; the carry test with the lifecycle
commit (the rename commit between them changed import paths only, and is red
for the dependency-boundaries rules on deep imports, reachability and
cross-package reach by design); the range test with the range commit; the usage
operations test with the usage commit; the view and cell tests with the guard
commit. Two mutants were run against the cell test: reading an unknown kind as
known turned six of its cases red, and drawing it as a zero figure turned the
line case red.

### The owner questions: the defaults taken

None was answered, so each default stands: each harness's config rows move
into its own descriptor in PR 6 with the same rows and order; the harness id
opens in PR 10; the budget kind is data and definition only, and a view draws
only what it draws today.

### What this PR leaves for the later PRs

PR 4: the ten rows above, the two agentTools seam gaps and how `managesAccounts`
keys. PR 6: the two options seam gaps, the price basis read. PR 5 to PR 10 as
PR 1 set out. The budget drawing waits for a mockup.

### ADR-009 note (betas skip the pass; for the pre-stable round)

The fix round adds a refusal in the registry: a package's saved-prices file
name (`pricing.savedAs`), which Tokenomics joins onto the config folder to
read and to write, must be a plain lower-case .json name and unique among the
registered packages. That closes a write outside the config folder by package
data, in a field the later plugin host API starts from. The Sentinel floors
check moved into the package changes no finding.

Touches credential and keychain code, moves only: the usage read with the
account's own token (`providers/claude/usage-read.ts`: the same file read, the
same retries and the same one request, none added). No IPC channel was added,
renamed or removed. The usage view that already crosses IPC gains two optional
keys (`kind`, `budget`), validated in main before they are sent. No preload,
Conductor MCP, PTY argument building, updater or `webPreferences` change. In
`src/main/ipc/pty-handlers.ts` (path table `src/main/ipc/**`) the pty close
handler calls the door `carryForgotten` in place of `forgetLocalClaudeCarry`,
with the same session-id check and the same Restart exclusion; no channel,
schema or validation change. No adversarial pass was run (betas skip it); this
note is the record.

### Surfaces (user-facing sweep)

No change a user can see: no changelog entry, and no app-knowledge, tips, tour
or README change.

### Quarantined tests edited and not run here

Two tests this host will not run were edited and run in CI only (the windows
leg): `tests/unit/main/claude-account-identity-only-restore-r4.test.ts` (installs
the usage reader) and `tests/unit/providers/provider-entry-routing.test.ts`
(registers the Claude package where it prices).

### CI

`ci.yml` on the branch tip with `windows_tests=true` and `snap_e2e=true` (the
marks, and the Account usage page, on a built app). `helper`,
`windows_installer`, `paste_e2e` and `remote_helper_e2e` are not needed: no
helper source, installer file or paste route changes.
