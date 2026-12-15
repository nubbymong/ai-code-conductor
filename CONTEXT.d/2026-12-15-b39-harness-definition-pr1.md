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
  session contract; the three states are `HARNESS_STATUSES`: working,
  needs-you, done; the first two are the app's own words, and `done` is the
  attention list's word for the finished state, which the app's ask state
  calls `idle`); a usage reading that is
  a budget (`PROVIDER_USAGE_KINDS`: windows, budget; `ProviderUsageBudget`;
  `ProviderUsageAllowance`, a pair that cannot be wrong, on the package's own
  `UsageReading` and on the account usage view; a kind a view does not know is
  never drawn as zero, ADR-042); a price with a declared basis
  (`HARNESS_PRICE_BASES`: perToken, allowance, none; an optional `basis` on the
  package's pricing operations); a launch that owns one side process
  (`LaunchSideProcess`, optional on `LocalLaunchStarted`); the icon as data
  (`HarnessIcon`, optional `icon` on the window descriptor). Neither shipped
  harness uses any of them, and the app reads none of them yet (see "What this
  PR leaves").
- No allowance is not a third usage kind. Two ways to say it exist already, and
  the definition keeps one way for each: an account whose key is paid per use is
  the `per-token` status the accounts view sets from the account's own sign-in
  method (nothing is read), and a harness with no allowance at all (a local
  model) gives a reading with no window, which the view words as no limits. The
  kind `none` of the first cut is dropped. The other design, dropping
  `per-token` in favour of a kind, was not taken: it touches the page's words.

### The cells (the table the conformance test prints)

Each harness has 47 cells: 5 items with none, 14 items at 3 places.

- Claude Code: 24 members, 17 built-in rows, 4 seam gaps, 2 parity gaps.
- Codex: 36 members, 1 built-in row (its icon), 1 seam gap, 9 parity gaps.

The six new items, per harness: modelEffort is `descriptor.modelControl` at
all three places (ADR-053 says a run on another machine answers the harness's
own picker); imagePaste is `session.clipboardPaste` at local and helperHere and
a named gap at helperThere (below); signIn is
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

### Parity gaps: two added (11 rows; Claude Code 2, Codex 9)

Image paste into a tab on a machine, both harnesses, at helperThere: the gap
`pictureOnMacMachine`. The first cut named `session.clipboardPaste` there, and
that member is never read for a tab on a machine, so the cell claimed work it
does not do. The code is the evidence, no macOS host is needed:

- `paste/index.ts` (`pasteImageKey`, `pasteSnapPicture`) sends a tab on a
  machine (`where` is `helper`) to the remote route and returns before it reads
  the provider's clipboard rule. The key and the stand-in come from the remote
  launch (`clipStandIn` and `imagePasteKey` of the first harness's, `wayland`
  and `imagePasteKey` of the second's).
- The route serves a picture only when the tab has a stand-in
  (`paste/helper-route.ts`, `if (!tab.standIn) return notAvailable(tab)`, for a
  press and for Snap). `remote-helper/session.ts` gives it for a Linux host
  through the helper's clipboard stand-in (`clipStandInFolder`, `m.os !==
  'Linux'` gives none, about :266-267) or, for the second harness, its
  data-control socket (`asksWayland`, a Linux host only, about :1951), and for a
  Windows host through the host's own clipboard (`hostClipboardPaste`, about
  :248-249). A macOS host has none of the three, so its tab answers "not
  available".

Why a gap and not `session.remoteLaunch.launch`: the member that does the work
on a machine is the remote launch together with the route and the session
helper, and the route does not serve every machine. A cell is members or a gap,
never both, and the rule of the status line on a machine (a gap on a cell whose
members exist) is the precedent. Closing it is parity work (a macOS machine's
paste route), outside this lane.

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
window 61 files 169/49, shared 3 files 10/3). BUILT_IN stays 18. KNOWN_GAPS went
from 9 rows to 11 (the two image paste rows above). The legacy Codex ledger and
manifest are untouched, and no file the legacy gate scans gained the word (this
fragment is outside the gate's scope).

### Red and green

Commits 1 to 3 are red on purpose (the suite is red there, and green from the
fourth): the checklist test (25 of 26 cases red), the conformance block (7 red),
and R8 with empty lists (the live case red; the synthetic cases green). The
fourth seeds R8 and is green for it; the fifth adds the six items, the judge's
descriptor root and both claims, and turns the first two green.

The review round is two more red and green pairs. A test commit with four red
cases (a descriptor with no id; the usage kinds; the statuses; the price bases)
and its fix; a test commit with three red cases (the two image paste gap rows;
the stale rule reading window members) and its fix. The pair of types
(`ProviderUsageAllowance`) has no runtime to turn red. It was proved once, by
hand, against a scratch file outside the repository: four expect-error lines (a
budget with no budget, a budget beside the windows kind, a budget with no kind,
a third kind) were clean on the pair and unused on the first cut's two loose
fields. Nothing in the repository holds the pair: the typecheck covers `src`
only and the tests are not typechecked, so loosening it back to two optional
fields would pass every gate. No type-assertion file was added under `src` for
this.

### The owner questions: the defaults taken

None of the three was answered when this PR was built, so each default stands:

- Where a harness's own config rows live: CFG39 builds as planned, and this
  lane's PR 6 moves each harness's rows out of the editor's table into its own
  window descriptor (`options`), with the same rows, ux ids and order, so
  nothing on screen changes. The other reading (this PR lands the options shape
  first and CFG39 reads from it) is not taken.
- When the harness id opens: in beta.39, in PR 10, with the built-in rule and
  the decision record. The other reading (with the plugin interface, after
  simplification) is not taken.
- A harness whose allowance is a budget or none: beta.39 adds the kind to the
  data and the definition only. No view draws a budget, and a kind a view does
  not know is shown as nothing, never as 0. The other reading (rename the item
  to usage now, and design the drawing with this lane) is not taken.

### What this PR leaves for the later PRs

Everything else in the lane: the icon data and the marks (PR 2), the eight
Claude Code rows to PR 2 and the ten to PR 4, the SpawnOptions split (PR 3),
the screens and the open `harnessOptions` slot (PR 5 and PR 6), each harness's
code into its package and R8's lists to zero (PR 7 and PR 8), main's name checks
(PR 9), and the open id, the built-in rule and the decision record (PR 10). The
seam list falls as they land and reaches 0 by PR 6. Drawing a budget kind of
usage waits for a mockup: the question's default is taken (the data and the
definition only; every view draws only what it draws today).

The widened types describe behaviour that nothing in the app does yet, and the
type docs say so. Who wires each:

- A budget reading to the view, and the guard. The accounts service builds the
  view from the package's reading (`usageView` in `accounts-service.ts`) and
  copies no kind or budget. It is to carry the pair in PR 2, where usage moves
  into the package and that function is edited, and in the same PR the usage
  cell must draw nothing for a kind it does not know. Until then a budget
  reading with status ok and no windows would be worded as no limits
  (`UsageCell.tsx`, `FIGURE_NO_LIMITS`), which is not the "nothing" the default
  promises; no harness gives one, so no view meets it. The test that pins the
  guard (a mutant that draws an unknown kind as zero turns it red) is written
  with the guard. The orchestrator adds this to PR 2's brief.
- The remote path's own usage read (`RemoteAccountUsage.usage`, the strip of a
  tab on a machine) returns the older windows-only shape and is not widened: a
  budget on a machine tab draws nothing, which waits with the drawing (the
  mockup).
- A side process: the release table has no row that stops one, and only a local
  launch can declare it (`LocalLaunchStarted.sideProcess`). A held launch and a
  machine's launch have no member for one. Both come with the first harness that
  owns a side process (plugin work, outside this lane); a harness that sets it
  before then would leak what it started.
- A status stream: nothing subscribes, and nothing turns what it reports into a
  session's attention. The subscription, and its read again at every reconnect,
  come with the first harness that has a stream (plugin work, outside this lane).
- A price basis: nothing reads `basis`. The tokenomics views read it in PR 6
  (scope item 9, "the price basis"); until then both shipped harnesses price
  every model per token.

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
