## 2026-12-13 -- S2.7.3: the harness contract (beta.38)

Owner change 1 of the one-session-record plan, carried by the approved
beta.38 scope plan as S2.7.3. There is one checklist of what a harness owes
the app (`src/shared/providers/harness.ts`: 13 items in three levels, owed at
three places), a required `harness` claim on every provider package, one pure
judge (`src/main/providers/core/harness.ts` `harnessProblems`, called only by
tests), and a conformance block in `tests/wp1/provider-conformance.test.ts`
that holds every registered package to its claim and prints the table. Claude
Code and Codex both claim Full. The gateway token mark is now told by the
minting provider's id. No behaviour change. ADR-045 records the decision.

### The pinned known gaps, with their evidence (lines at this lane's tip)

The owner named two, quoted exactly: "OK and also the model reasoninng level
doesnt come through or the active sttaus very well. THis should come into the
sesison contarct work".

- **status, Codex, all three places: `activeStatusInEveryState`.** Named by
  the owner.
  `src/main/attention-source.ts:37-45`: Codex sends no idle notification, so
  the app marks the session as waiting itself, 60 s after Stop
  (`CODEX_IDLE_ATTENTION_MS`, :45). `codexAttentionForEvent` (:58) maps only
  PermissionRequest, Stop, UserPromptSubmit, PreToolUse and PostToolUse;
  every other state goes unreported. Claude Code's cell is the built-in
  `attentionForEvent` (:29), from its own notifications.
- **statusLine, Codex, all three places: `runningModelAndReasoning`.**
  Named by the owner.
  `src/main/providers/codex/telemetry.ts:231-248`: session_meta carries no
  model (the comment at :235), and the model and effort come only from a
  turn_context event (:243-247). So before the first turn the status line has
  neither, and after it shows what the last turn said. On a machine the
  helper reads them the same way (`helper/src/codex_status.rs:347-354`, again
  turn_context only), and `session.remoteLaunch.statusLine`
  (`src/main/providers/codex/remote-launch.ts:473`, `remote-status.ts:114-120`)
  shows what that payload carries, so the gap holds at helperThere too. The
  cell is the gap although the member exists, as it is at the two places on
  this computer, where Codex also has `contextRollout` and
  `ingestSessionTelemetry`. The stale rule would call it closed (Claude
  Code's cell there is `session.remoteLaunch.statusLine`, which Codex has
  too), so the test names it in a short pinned list, SAME_MEMBER_GAPS: a
  gap whose members exist and whose shortfall is in what they report. Each
  row there must be a pinned gap and one the stale rule would call stale, or
  it fails as unneeded.
- **switchCarry, Codex, helperThere: `journalsCarriedOnMachine`.**
  What is missing is the carry of a resumed conversation's workflow journals
  to the id the CLI goes on under on that machine:
  `src/main/remote-helper/index.ts:1104-1111` does it only through
  `remoteLaunch.companionHome` (the config home the journals sit under).
  Claude Code's remote launch sets it
  (`src/main/providers/claude/remote-launch.ts:554`); Codex's
  (`src/main/providers/codex/remote-launch.ts:457`) has none. This gap does
  not say whether the conversation file itself is carried on a machine; that
  was not read here and is not pinned. An earlier name for this gap,
  `conversationCarriedOnMachine`, pointed at the wrong piece and is gone.
- **sentinel, both harnesses, helperThere: `versionOnMachine`.** Sentinel
  reads the CLI on this computer only: `src/main/sentinel/index.ts:1212-1213`
  runs `claude --version` here, and `runCodexChecks` (:448) reads the
  installed Codex here. Nothing in `src/main/sentinel/` reads a version on a
  machine through the helper.

### The closed built-in list (18 rows, pinned in the test with a ceiling; it only shrinks)

Built in is for the two first-party harnesses. That is a fact each claim
declares (`firstParty: true`, `src/shared/providers/harness.ts`
`HarnessClaim`), not a test of the package's id: every id the registry accepts
is in `PROVIDER_IDS`, so an id test could never refuse a package that can
register. The judge refuses a built-in row in any claim that does not declare
it, the conformance test pins the set of claims that do (`FIRST_PARTY`), and a
count ceiling on the closed list (`BUILT_IN_CEILING`, 18, which the count must
equal) shows a row added or taken out as a changed number. The list itself could not live in `core/harness.ts`: the legacy
gate (P14 in `scripts/wp1/legacy-codex-manifest.mjs`) matches any new main-side
source file that names the second provider, and its ledger is not this lane's
to edit.

Claude Code: icon (`src/renderer/components/sidebar/Badges.tsx`
`harnessGlyph`; the window's descriptor has no icon field); launchLine
(`spawn-claude-command.ts` `buildClaudeLaunchCommand`); tab at local and
helperHere (`pty-manager.ts` `spawnPty`); status at all three places
(`attention-source.ts` `attentionForEvent`); events at local and helperHere
(`hooks/session-hooks-writer.ts` `injectHooks`); accountIsolation
(`account-profiles.ts` `withProfileHome`), weeklyUsage
(`usage/account-usage.ts` `fetchAccountUsage`), switchCarry
(`sessions/local-journal-carries.ts` `makeLocalJournalCarries`) and sentinel
(`sentinel/sentinel-version.ts` `minVersionFindings`), each at local and
helperHere. Codex: icon (`harnessGlyph`) only.

Two classification calls, recorded:

- **Codex sentinel at local and helperHere is members, not built in.**
  Sentinel reads Codex's package for the two things it needs: the range it
  supports (`setup.supportedVersions`, `src/main/sentinel/index.ts:408`) and
  the runner that analyses an update on Codex's own account, per ADR-039
  (`review`, :727). The check itself (`codexVersionFindings`) is the app's
  code, as Claude Code's `minVersionFindings` is. Claude Code's package has
  no `setup.supportedVersions`. Its `review` is the reviewer for Codex
  sessions (`src/main/providers/claude/index.ts:407`), which Sentinel does
  not call for Claude Code. Sentinel reads only
  `managedLaunch.transportSettingsEnv` from it
  (`src/main/sentinel/sentinel-analysis.ts:119`), so the check and the
  runner are app code and the cell stays built in. An earlier version of this
  lane listed Codex's as two built-in rows (20 in all); that missed the
  members.
- **Claude Code tab at helperHere is built in (`spawnPty`), though its package
  has the held-session members** (`heldHookKinds`, `lifecycle.takeOver` and
  `serveUnseen`). Those adopt and serve a session the holder already runs; the
  start is the app's own (`spawnPty`, `src/main/pty-manager.ts:2227`), and so
  is the tool relay a held Claude Code session gets (`useRelayConfig` in
  `src/main/session-helper/app-wiring.ts:156`; the package has no
  `heldToolLaunch`, which only Codex gives, `types.ts:1060-1067`). Codex's
  held start is its package's `heldToolLaunch` (app-wiring.ts:157), so its
  cell is members. The
  starting map had Claude Code's cell as the held-session members; that is a
  correction of the map, not a lowering of the claim.

### What the test cannot see

It holds the seam, not the quality. A member named in a claim must resolve
on the package and be something that does work: a function, true, a
non-empty string or list, or a record with at least one member (an empty
record does nothing, and a function's own name or parameter count is not a
member). The test never runs it. A built-in
row's file must exist and export its name, and nothing more is checked. The
claim says which members do an item, and review checks that choice. The
stale rule only compares member names, so a gap that sits on members the
other harness names too (Codex's status line on a machine) is named in
SAME_MEMBER_GAPS rather than caught. The test cannot tell how well a member does its item, or
whether a status is right in every state. The live checks and S2.11's
surface work cover that.

### For S2.11 (surface lines, outside the pinned list)

The connection state; the account and Restart shown the same way for every
harness; the sandbox states; Keep running at an update. S2.11's first job is
to extend the gap list by surface, then to empty it.

### Where the two pending status changes would each add an item

- **Owner change 4** (status with structure: sub-agent and watcher counts on
  the card; mockup first) would add a Middle item to `HARNESS_ITEMS`, after
  `statusLine`, owed at each place. It needs the program's events, so it
  cannot be Basic. Both Full claims would then need a cell for it, members
  or a gap by name, or the conformance block goes red.
- **The OSC 7501 program-status read** would add a Basic item after
  `status`, owed at each place: a harness that writes its own status to its
  terminal has it read from there. That is the only status source for a
  Basic harness with no events. A harness that does not write it names a gap.

### The Codex-named core doors left for S2.10 (not yet neutral)

On `LifecycleCore` (`src/main/providers/types.ts`): the `codex` argument of
`noteGatewayToken` (:703), `markCodexConversationUncertain` (:705),
`codexRunWriters` (:739), `bindCodexLease` (:740) and `bindCodexPane` (:741).
On `LocalLaunchCore`, which extends it: `mintCodexHooks` (:753),
`keepCodexHooks` (:754), `takenCodexLeases` (:755) and
`releaseCodexLeaseOnExit` (:756). The question `holdsCodexGatewayToken`
(`src/main/sessions/launch-bindings.ts:611`) keeps its name, and its answers
are unchanged.

### The gateway token, told by provider id (step 5)

`ProviderLifecycle.gatewayTokenMinted(sessionId, minter)` (types.ts:886)
takes the id of the provider whose launch minted the token, in place of the
core's one `throughHookFile` flag, which had no other reader and is gone. A
lifecycle keeps its mark when the id is its own and drops it otherwise
(`codex/lifecycle.ts:415`). The core door keeps its boolean for S2.10. Its
one-line pass-through (`pty-manager.ts:584`) turns it into the id at the
one place. The holdsGatewayToken answers were pinned first, before the
checklist (`tests/unit/sessions/gateway-token-by-provider.test.ts`, 8
moments). They are unchanged, and the pin file was not edited after its
commit.

### Files outside the lane's list

- `src/main/providers/core/index.ts`: exports the judge, so the lane's own
  file is reachable from core's entry point (dependency-boundaries R7 was red
  without it).
- `tests/unit/remote-helper/windows-scripts-real-ps.test.ts` (one commit, on
  its own): a CI leg timed out a `beforeAll` that copies and hashes Node under
  vitest's 10 s default hook budget, while every test in that file has 120 s.
  The three hooks that copy Node now get the same 120 s. No expectation
  changed. The file is host-quarantined, so it was parse-checked here and is
  proved in CI. It has nothing to do with the harness contract: it can be
  cherry-picked out into its own change at the aggregate merge.

### ADR-009 note

Betas skip the adversarial pass (owner 2026-11-15: one round before stable).
For that round, this lane touches one security-sensitive area: credential
custody, narrowly. It changes which lifecycle keeps the mark of a session
that holds a minted gateway token (`gatewayTokenMinted` in
`providers/types.ts`, `noteTokenMinted` in `sessions/launch-bindings.ts`,
the mark in `providers/codex/lifecycle.ts`), plus the one-line pass-through
in `pty-manager.ts:584`. That line is outside the SSH branch, the sentinel
parsers and the statusline routing. The token itself, how it is minted, the
hook files, IPC, preload, argv and the keychain are not touched. The
behaviour is pinned before and after by the 8-moment pin and three mutants:
every lifecycle told the id is its own, none told, and the pass-through
giving the other id. Each mutant goes red.
