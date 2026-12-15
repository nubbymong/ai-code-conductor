## 2026-12-15 -- HDEF39 PR 1: the harness definition, written for a third harness (beta.39)

The harness checklist went from 13 items to 19, and the judge learned to read a
harness's window part. This is the first of the lane's ten PRs: the definition
and its guards, with no behaviour change and no screen change. Branch
`feat/b39-harness-definition`, base `e1d6ef5e0` (the beta.39 aggregate after the
public hygiene PR 2).

### What the definition says now

- 19 items, in this order. Basic: name, icon, launchLine, options, tab,
  restartClose, status. Middle: events, statusLine, modelEffort, imagePaste,
  agentTools. Full: accountIsolation, signIn, weeklyUsage, tokenomics,
  switchCarry, resume, sentinel. Only name, icon, launchLine, options and
  tokenomics have no places; the other 14 are owed at local, helperHere and
  helperThere. `src/shared/providers/harness.ts`.
- A cell may name `descriptor.<path>`: a member of the harness's window part,
  read on the window descriptor the caller hands the judge for the same id,
  under the same rules as a package member (a function, a record with members,
  a non-empty list or string, or `true`). With none handed it is a problem,
  never a pass; a descriptor of another id is one problem, before any cell.
  `src/main/providers/core/harness.ts` (`memberProblem`, `harnessProblems`).
- One gap name, `doneInAppCode` (`HARNESS_SEAM_GAP`), for an item the app's own
  code does today and the package has no member for yet. The judge reads it as
  any gap. The conformance block keeps it apart from the parity gaps: its own
  list (`SEAM_GAPS`) with a ceiling that only goes down, and the stale rule
  reads parity gaps only.
- The widened rules, as types with no user: a status or events source that is
  the program's own event stream, read again at every connect
  (`ProviderStatusStream`, `StatusStreamSink`, an optional `statusStream` on the
  session contract); a usage that is a budget or none
  (`PROVIDER_USAGE_KINDS`, `ProviderUsageBudget`, optional `kind` and `budget`
  on the account usage view; a kind a view does not know is never drawn as
  zero, ADR-042); a launch that owns one side process (`LaunchSideProcess`,
  optional on `LocalLaunchStarted`); the icon as data (`HarnessIcon`, optional
  `icon` on the window descriptor). Neither shipped harness uses any of them.

### The cells (the table the conformance test prints)

Each harness has 47 cells: 5 items with none, 14 items at 3 places.

- Claude Code: 25 members, 17 built-in rows, 4 seam gaps, 1 parity gap.
- Codex: 37 members, 1 built-in row (its icon), 1 seam gap, 8 parity gaps.

The six new items, per harness: modelEffort is `descriptor.modelControl` at
all three places (ADR-053 says a run on another machine answers the harness's
own picker); imagePaste is `session.clipboardPaste` at all three; signIn is
`auth` and `descriptor.authMethods` at the first two places (Claude Code adds
`session.localSignInTab`) and `session.remoteLaunch.accounts` on a machine;
agentTools is `session.remoteLaunch.launch` on a machine for both, Codex's
`session.localLaunch.start` and `session.buildSpawnCommand` at the local place
and `session.heldToolLaunch` at the held one; tokenomics is Codex's `pricing`
and `session.ingestSessionTelemetry`.

### The seam gaps (5; the brief expected 3)

- options, both harnesses: the config editor's rows and the launch's fields
  are the app's (until PR 6 moves them into each window descriptor).
- tokenomics, Claude Code: its price table is `src/main/tokenomics/tk-pricing.ts`
  (until PR 2).
- agentTools, Claude Code at local and helperHere: two more than the brief
  expected. The tool config of a local tab is written by the app's PTY manager
  (`writeLocalSessionMcpConfig` in `hooks/per-session-settings.ts`, called at
  `pty-manager.ts` where the launch is built) and the tool relay of a held tab
  by `session-helper/app-wiring.ts` (`useRelayConfig`). The package's
  `configureMcpServer` is a documented no-op (its own comment: no active
  callers), so naming it as the member would claim work it does not do. Both
  close in PR 4 (the local launch moves into the package, and the relay
  becomes its `heldToolLaunch`). If the owner prefers the brief's three, the
  two cells name `session.configureMcpServer` and the ceiling is 3: one line
  each.

### Parity gaps: none added

The pinned list stays at 9 rows (Claude Code 1, Codex 8). For each of the six
new items at each place a member was found, so no row was added. One candidate
is not pinned, because proving it needs a macOS host and none may be used
here: image paste into a tab on a machine whose system is macOS, for both
harnesses. `remote-helper/session.ts` serves the picture through the helper's
clipboard stand-in only on a Linux host (`clipStandInFolder`, `:265-266`) and
through the host's own clipboard only on a Windows one (`hostClipboardPaste`,
`:247-248`); a macOS host has neither. It would be one parity gap per harness
at helperThere, named for what is missing.

### R8: harness code outside its package (the new guard)

`tests/wp1/dependency-boundaries.test.ts` R8 and
`tests/wp1/harness-outside-packages.json`, two lists that only shrink (a new
entry fails and so does a stale one). Seeded on the base:

- files: 68 outside every package folder whose name holds a harness id (38 main,
  23 window, 7 shared). It equals the tracked files the same rule finds.
- importers: 110 files outside every package folder that import one of them
  (60 main, 48 window, 2 shared). The brief's 46 is a grep of main files against
  main targets; by the guard's own AST measure the same set is 52 (34 not
  themselves harness-named), and the guard also counts the shared and window
  targets.

### Unchanged, and recounted

The provider-name ratchet is the same (248 comparisons, 83 defaulted ids, 20
lookups, 2 launch-style tests, 0 remote-CLI terms; main 30 files 69/31/20/2,
window 61 files 169/49, shared 3 files 10/3). BUILT_IN stays 18. KNOWN_GAPS stays
9. The legacy Codex ledger and manifest are untouched, and no file gained the
word (the new text names no harness by its word).

### Red and green

Commits 1 to 3 are red on purpose (the suite is red there, and green from the
fourth): the checklist test (25 of 26 cases red), the conformance block (7 red),
and R8 with empty lists (the live case red; the synthetic cases green). The
fourth seeds R8 and is green for it; the fifth adds the six items, the judge's
descriptor root and both claims, and turns the first two green.

### What this PR leaves for the later PRs

Everything else in the lane: the icon data and the marks (PR 2), the eight
Claude Code rows to PR 2 and the ten to PR 4, the SpawnOptions split (PR 3),
the screens and the open `harnessOptions` slot (PR 5 and PR 6), each harness's
code into its package and R8's lists to zero (PR 7 and PR 8), main's name checks
(PR 9), and the open id, the built-in rule and the decision record (PR 10). The
seam list falls as they land and reaches 0 by PR 6. Drawing a budget kind of
usage waits for a mockup: the question's default is taken (the data and the
definition only; every view draws only what it draws today).

### ADR-009 note (betas skip the pass; for the pre-stable round)

None: types, a pure judge and tests. No IPC channel, preload member, Conductor
MCP code, PTY argument building, credential or keychain code, updater path,
`webPreferences` or dependency is touched. The claims name `auth` and the
window's `authMethods` as members of the sign-in item by name; nothing reads
or calls them.

### Surfaces (user-facing sweep)

No change a user can see: no changelog entry, no app-knowledge, tips, tour or
README change.

### CI

`ci.yml` on the branch tip with `windows_tests=true`. `helper`,
`windows_installer`, `paste_e2e`, `snap_e2e` and `remote_helper_e2e` are not
needed: no helper source, installer file, paste route or screen changes.
