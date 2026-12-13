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
- **statusLine, Codex, local and helperHere: `runningModelAndReasoning`.**
  Named by the owner.
  `src/main/providers/codex/telemetry.ts:231-248`: session_meta carries no
  model (the comment at :235), and the model and effort come only from a
  turn_context event (:243-247). So before the first turn the status line has
  neither, and after it shows what the last turn said. On a machine, the
  helper reads them the same way (`helper/src/codex_status.rs:347-354`), but
  the pinned list cannot hold helperThere: Codex has
  `session.remoteLaunch.statusLine`, the member Claude Code names there, so
  the stale rule would fail a gap at that place. It is listed for S2.11 below.
- **switchCarry, Codex, helperThere: `conversationCarriedOnMachine`.**
  `src/main/remote-helper/index.ts:1107-1111` carries a resumed
  conversation's journals on a machine only through
  `remoteLaunch.companionHome`. Claude Code's remote launch sets it
  (`src/main/providers/claude/remote-launch.ts:554`); Codex's
  (`src/main/providers/codex/remote-launch.ts:457`) has none.
- **sentinel, both harnesses, helperThere: `versionOnMachine`.** Sentinel
  reads the CLI on this computer only: `src/main/sentinel/index.ts:1212-1213`
  runs `claude --version` here, and `runCodexChecks` (:448) reads the
  installed Codex here. Nothing in `src/main/sentinel/` reads a version on a
  machine through the helper.

### The closed built-in list (20 rows, pinned in the test; it only shrinks)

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
helperHere. Codex: icon (`harnessGlyph`), and sentinel at local and helperHere
(`sentinel/sentinel-codex.ts` `codexVersionFindings`).

### What the test cannot see

It holds the seam, not the quality. A member named in a claim must resolve
on the package and be something that does work: a function, true, a
non-empty string or list, or a record. The test never runs it. A built-in
row's file must exist and export its name, and nothing more is checked. The
claim says which members do an item, and review checks that choice. The
stale rule only compares member names, as the helperThere status line case
above shows. The test cannot tell how well a member does its item, or
whether a status is right in every state. The live checks and S2.11's
surface work cover that.

### For S2.11 (surface lines, outside the pinned list)

The connection state; the account and Restart shown the same way for every
harness; the sandbox states; Keep running at an update. Also Codex's running
model and reasoning on a machine (helperThere), which the pinned list cannot
hold (see above). S2.11's first job is to extend the gap list by surface,
then to empty it.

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
