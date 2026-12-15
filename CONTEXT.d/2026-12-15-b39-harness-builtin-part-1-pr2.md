## 2026-12-15 -- HDEF39 PR 2: the built-in list 18 to 10 (beta.39)

The second of the harness lane's ten PRs. Eight of Claude Code's 18 built-in
rows leave the closed list: its two marks, its weekly usage at two places, its
switch-account carry at two places and its Sentinel range at two places. Its
price table also leaves the app, which closes the one seam gap PR 1 pinned for
it. No screen changes. Branch `feat/b39-harness-builtin-part-1`, base
`55aa2c82c` (the aggregate with PR 1 and PR 3 in it).

### The rows (BUILT_IN 18 to 10, SEAM_GAPS 5 to 4)

| # | Row | Member now |
|---|-----|------------|
| 1, 2 | icon, both harnesses | `descriptor.icon` (`src/renderer/providers/claude/index.ts` :15, the second harness's :175) |
| 3, 4 | Claude weeklyUsage local, helperHere | `usage.live` + `usage.lastSeen` (`providers/claude/usage.ts` `createClaudeUsageOperations`, wired at `claude/index.ts` :465; claim :390) |
| 5, 6 | Claude switchCarry local, helperHere | `session.lifecycle.switchCarry` + `session.lifecycle.hookEvent` (`claude/lifecycle.ts` :245 and :247; claim :392) |
| 7, 8 | Claude sentinel local, helperHere | `setup.supportedVersions` + `review` (`claude/review-launch.ts` :158; claim :394) |
| seam | Claude tokenomics | `pricing` + `session.ingestSessionTelemetry` (`claude/pricing.ts` :96 `CLAUDE_PRICING`; claim :437) |

Rows 1 and 2 were the harness's icon in each package's claim (`claude/index.ts`
:423, the second harness's claim :694). The ten left: Claude launchLine; tab at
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
- Sentinel range. `sentinel/supported-range.ts` (`supportedVersionsOf`,
  `testedVersionOf`) reads any harness's range from the registry; the lookup
  of one harness's package and the table of tested versions with one empty row
  are gone. Claude declares `{ minimum: '2.1.278' }`, no `maximumTested`.
- Usage view and guard. `allowanceOfReading` (`accounts-service.ts` :397)
  carries a reading's kind and budget to the view: none gives none, `windows`
  is kept, a budget is copied whole when it is a plain used-of-allowed and is
  dropped with its kind when it is not, an unknown kind is carried by name.
  `usageKindKnown` (`UsageCell.tsx` :443) makes the cell, the line and the
  heading aside draw nothing for a kind that is not windows or absent (never a
  0%, ADR-042). The line is the grey no-figure mark with no words; the budget
  drawing itself waits for its mockup, as PR 1 recorded.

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
  new check. The app has never stated a tested version for Claude Code, so a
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

Touches credential and keychain code, moves only: the usage read with the
account's own token (`providers/claude/usage-read.ts`: the same file read, the
same retries and the same one request, none added). No IPC channel was added,
renamed or removed. The usage view that already crosses IPC gains two optional
keys (`kind`, `budget`), validated in main before they are sent. No preload,
Conductor MCP, PTY argument building, updater or `webPreferences` change. No
adversarial pass was run (betas skip it); this note is the record.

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
