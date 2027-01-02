## 2026-12-12 -- S2.7.1: the second provider's run part and the tab's slot (beta.37, built ahead)

S2.7 PR 1 (the unified session, phase 3): thirteen per-session stores of the second
provider leave `src/main/pty-manager.ts`. No behaviour change apart from the
named deviations below: every fact keeps its lifetime (its ledger CLASS), its
bound and the moment it is let go; no release row added, moved or dropped;
every export of `pty-manager.ts` keeps its name, signature and answer.

### RE-FIND: the brief's lines, lane base 21aa102a7 -> this lane's tip

Taken after S2.6 merged (the base), and again on the tip after review round 1.
A name with the second provider's word in it is given by its role here.

| Item | Base | Tip |
|---|---|---|
| (a) `session-directory.ts`: `ProcessEnd` (its `run`) | :93 (:98) | :100 (:105) |
| (a) `Run` (seq, end, logSup, ended) | :138 (:142, :146, :149, :154) | :153 (:157, :161, :164, :169) |
| (a) `RunPart`, `Run.provider` | none | :147, :197 |
| (a) `ParkedEnd`; `PendingStart` (seq, parkedEnd); `AwaitedEnd` | :183; :199 (:202, :210); :226 | :202; :218 (:221, :229); :245 |
| (a) `SessionRecord` (starting, run, ending, sessionScope, tabScope) | :232 (:241, :243, :258, :267, :268) | :251 (:260, :262, :277, :286, :287) |
| (a) `Slots` (seqs/spawnSeq/keys; spawnPart; tab) | :275 (:279; none; none) | :294 (:298; :300; :302) |
| (a) settle; isCurrent; runsById; adoptRun (the part placed); dropRun | :299; :319; :343; :387; :407 | :322; :343; :367; :411 (:417); :433 |
| (a) markRestart; openScopes; releaseSessionScope; spawnSeq; takeKey | :442; :561; :569; :580; :586 | :468; :587; :595; :606; :612 |
| (a) dropSpawnClaims; keyHeldByNewer; takeRunKeys | :597; :604; :619 | :625; :635; :650 |
| (a) walkingEnd; partOf; spawnPartOf; partsOf; tabPartsOf; isCurrentProcess | none | :677; :686; :695; :704; :714; :722 |
| (a) setTabFact; tabFact; dropTabFact; tabFacts | none | :735; :753; :758; :769 |
| (b) `release-table.ts`: RELEASE_ROWS; RUN_KEYS (binderRun, gatewayToken, launchFiles, accountCapture, accountWatch); RUN_END; TAB_CLOSE; walkers; Scope; Scope.take; createScope | :65; :245; :256; :263; :266-:315; :323; :332; :352 | unchanged |
| (b) `process-gone.ts`: armSessionExit; checkWhenGone; holdRunFolder; closeWhenGone; releaseLeaseWhenGone; awaitRunEnded | :178; :192; :202; :216; :227; :242 | unchanged |
| (c) `pty-manager.ts`: unleased-agent count; the launch-lease answer | :303; :319 | :303; :319 |
| (c) the lease map; the telemetry map; the kept-conversation map; its rollout map (bound) | :291; :412; :430; :443 (:444) | gone (the part, the tab slot); the two bounds re-exported :414 |
| (c) indexedRuns; notIndexedSessions; claudeTranscripts; claudeFolders; the folder-spelling map | :462; :533; :538; :545; :557 | :425; :496; :501; :508; gone |
| (c) markSessionNotIndexed; the context-rollout answer; the hook stores; hook forgetting | :581; :699; :739; :747 | :511; :630; gone; gone (the package) |
| (c) noteGatewayToken; dropGatewayToken; the hook transcript; the hook event; routeHookTranscriptPath | :767; :774; :791; :828; :856 | :645; :651; :668; :685; :692 |
| (c) the Ask map; the doubt's drop (renamed, review round 1); the kept conversation; its source | :873; :971; :995; :1011 | gone; :801; :807; :822 |
| (c) held elsewhere; the run-ended wait; lastResumeTarget | :1067; :1090; :1110 | :875; :894; :914 |
| (c) the take-over call; the Claude Code token mint (its takeKey; its mark) | :5804; :6436 (:6436; :6438) | :5608; :6240 (:6240; :6242) |
| (c) adoptRun call; bindLoggingRun call; isAskSession port; setLaunchBindingPorts; localLaunchCore | :6589; :6627; :6758; :6762; :6773 | :6393; :6431; :6562; :6566; :6576 |
| (c) CLEANUP_ROWS; SESSION_END_ROWS (indexedRun); finishSession | :6862; :6898 (:6906); :6935 | :6665; :6701 (:6709); :6738 (walkingEnd :6740) |
| (c) RUN_END_ROWS; windDown's lease take; the gatewayToken row; endRun | :7039; :7044; :7055; :7088 | :6842; :6847; :6858; :6891 (walkingEnd :6894) |
| (c) killAllPty; gracefulExitPty | :7094; :7115 | :6897; :6918 |
| (c) gateway token taken | `pty-manager.ts` :6436; `launch-bindings.ts` :246 (mint), :503 (take-over) | :6240; :233, :491 |
| (c) gateway token released | `launch-bindings.ts` :645 (session-end launchFiles row, unless a newer run holds the key), :651 (releaseRunToken), failures `pty-manager.ts` :6538, :6573, `launch-bindings.ts` :280, :511, :609, :621 | :634, :640; :6342, :6377; :268, :499, :597, :609 |
| (d) take sites in the lifecycles: `claude/lifecycle.ts` accountCapture, accountWatch | :54, :58 | :54, :58 (the second package takes no key) |
| (e) `ptyProcess ===/!==` outside the directory | `claude/lifecycle.ts`:206; second `lifecycle.ts`:303; its `local-launch.ts`:248; `launch-bindings.ts`:313; `pty-manager.ts` :357, :945, :6706 | `claude/lifecycle.ts`:206 (PR 2); `pty-manager.ts` :357, :777, :6510 (they read the directory's currentRun, S2.5.2's: not this lane's); the other three became `isCurrentProcess` (second `lifecycle.ts`:317, `local-launch.ts`:247, `launch-bindings.ts`:301) |
| (f) `teardown-ledger.test.ts`: CLASS; HOLES; NOT_HELD; CALL_ONLY (lease note); RATCHET; its reader | :300; :338; :347; :361 (:363); :1040 (29); :1062 | unchanged to :363; :1042 (16); :1065 |
| (f) `launch-bindings.ts`: LaunchBindingPorts; LedgerStores; mint hooks; keep hooks; bind lease; bind pane; bindLoggingRun | :116; :167; :238; :266; :289; :309; :336 | :116; :154; :225; :253; :277; :298; :324 |
| (f) takeOverKeptLaunch; serve unseen; keepServedToken; settleServedToken; unserve; token held | :481; :563; :597; :607; :617; :627 | :469; :551; :585; :595; :605; :615 |
| (f) lifecyclesFor; holdersOf; lifecycleCore; SESSION_STORE_NAMES; sessionStoresForTest; unbindLaunchTelemetry; unbindLaunchRegistrations | :693; none; :705; :732; :748; :791; :834 | :682; :694; :720; :817; :833; :882; :915 |
| (g) `scripts/ci/pr-numbers.mjs`:56 PTY_MANAGER_LINE_CAP 7464; its pin `pty-manager-route.test.ts` | :56; :1275-:1276 | unchanged |

The token's take and release sites decided Q3: the key table says which run
holds the token key, not which provider minted it, and a session served while
its tab is not shown holds a token with no run.

### Where they live now

- **The run part** (`session-directory.ts` `Run.provider: { id, part }`, made
  in the record's spawn slot `Slots.spawnPart` by the first door that writes,
  placed on the run by `adoptRun`, dropped with the spawn's claims by
  `dropSpawnClaims`, kept with them while a start that deferred itself is
  pending): the ten run facts (the account lease, the telemetry, the hook
  file, the hooked and heard marks, the conversation resumed by id, the
  refused-path mark, the last hook rollout, the Ask mark, the folder
  spellings). Only the provider's own folder knows the part's type
  (`OwnRunPart` in its `lifecycle.ts`); `pty-manager.ts` and
  `src/main/sessions/` never read a part's property.
- **The tab's slot** (`Slots.tab`, one slot per provider id): the kept
  conversation and the context rollout, 512 each, each with its own order
  (delete then set: the newest is last), kept through the kill, the exit and
  the close. A record holding only a slot is kept by `settle` and is never live.
- **The gateway token mark**: one per-session set inside the provider's
  package, its reason written beside it, named for S2.10 (Q3). The seam's
  flag is the core's only fact (minted through its hook-file doors, or not);
  one provider only may keep a mark from it until the minter's id is passed
  (written on `ProviderLifecycle.gatewayTokenMinted`; S2.7.3, owner change 1).
- **Reach**: a read or a release by the tab's id reaches the run whose end is
  walked (`walkingEnd`, wrapped round `endRun`'s and `finishSession`'s walks:
  the cleanup rows run after the run is dropped), else the current run, else
  the spawn under way.
- **The current-run door** (`isCurrentProcess`) replaces the three process
  comparisons (the lifecycle's take-over pane, the local launch's output
  route, the launch bindings' pane).
- **Pass-throughs**: each export of `pty-manager.ts` whose body moved is one
  line through a neutral launch-bindings door, which asks the provider by the
  part's id, the tab slot or every registered lifecycle (optional
  `ProviderLifecycle` members: `partLease`, `takePartLease`, `holdLease`,
  `holdHooks`, `forgetHooks`, `gatewayTokenMinted`, `gatewayTokenDropped`,
  `holdsGatewayToken`, `hookTranscript`, `hookEvent`, `unbindTelemetry`,
  `isAsk`, `dropAsk`, `keptConversation`, `keptConversationSource`,
  `contextRollout`, `conversationsOpenElsewhere`, `conversationHeldElsewhere`,
  `notIndexedKeys`, `factsForTest`). The core's lease and hook doors ask
  `holdersOf`: the launch's provider when it keeps that, else every
  registered one that does.
- **Ledger reader**: `sessionStoresForTest` answers each moved fact through
  the package's own reader; `SESSION_STORE_NAMES` names the run facts and tab
  facts `session-directory ...` and the token mark `provider package
  gatewayTokens`; the ratchet's reader leaves both prefixes out. RATCHET 29 -> 16.
- **Provider-name ceilings**: `pty-manager.ts` comparisons 18 -> 17 (total
  254 -> 253); the rest stay.
- Lines, base -> tip: `pty-manager.ts` 7207 -> 7010 (the 7464 cap untouched);
  `launch-bindings.ts` 959 -> 1040; `session-directory.ts` 633 -> 771; the
  second package's `lifecycle.ts` 385 -> 819; `providers/types.ts` 1417 -> 1481.

### What a read or a clear by the tab's id finds, store by moment

Moments: M1 before the kill; M2 between the kill and the next start; M3
inside a start, before the adoption (the start's kill has run, so there is no
current run); M4 after the adoption; M5 after a stale exit (an older process's
end, a newer run adopted); M6 after the session's end; M7 a served session
with no run and no record; M8 a closed tab. R = the run's own value; S = what
the start has bound so far (none for a fact only a running process sets);
none = nothing; K = the tab's kept value. Each cell is base / as built.

| Store (ledger name) | M1 | M2 | M3 | M4 | M5 | M6 | M7 | M8 |
|---|---|---|---|---|---|---|---|---|
| launchLeases | R / R | none / none (1) | S / S | R / R | R / R (2) | none / none | none / none | none / none (1) |
| telemetrySources | R / R | none / none | S / S (3) | R / R | R / R | none / none | none / none | none / none |
| hookFiles | R / R | none / none (4) | S / S | R / R | R / R | none / none | none / none | none / none |
| hookedLaunches | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| hooksHeard | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| resumedById | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| refusedHookLogged | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| lastHookRollout | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| askSessions | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| folderSpellings | R / R | none / none | S / S | R / R | R / R | none / none | none / none | none / none |
| gatewayTokens | set / set | set until the killed process's end, then none (5) | set by the new mint, none after another launch's token / same | as M3 / as M3 | the newer run's / same (6) | none / none (5) | set / set (7) | none at its end / same |
| keptConversations | K / K | K / K | K, replaced by a claim / same | K / K | K / K | K / K | K / K (8) | K / K (8) |
| contextRollouts | K / K | K / K | K, none when the launch is on another account's folder / same | K / K | K / K | K / K | K / K (8) | K / K (8) |

1. The kill's head row takes the lease (windDown, `pty-manager.ts`:6847:
   base by the tab's id, as built from the run's part) and releases it when
   its process is gone (`releaseLeaseWhenGone`, keyed to the process).
2. The old process's lease is released from its own end record; the newer
   run's part is not touched (base: the map's entry was the newer launch's).
3. Named deviation: a start that fails after its bind started the telemetry
   stops it at the failure, as the teardown stops it (the sessions beside it
   re-check); base: the tab's next teardown stopped it by the tab's id.
4. Forgotten by the kill's cleanup and disposed, unless kept for an update.
5. The kill's gatewayToken row unregisters the session at the gateway; the
   mark goes at the session end's launchFiles row (dropGatewayToken), unless
   a newer run holds the token key.
6. A stale exit's session end does not drop a key a newer run holds.
7. Base: the core's set; as built: the package's set. No record is made.
8. Base: the map by the tab's id; as built: the tab slot, whose record
   `settle` keeps with no run (never live). Bound 512 and order the same.

During a teardown walk the cleanup rows run after the run is dropped; a read
by the tab's id inside the walk reaches the walked run (`walkingEnd`), as the
base's rows read the maps before their own deletes. Held by
`provider-facts-pins.test.ts` (green on the base and unchanged),
`provider-part-run.test.ts` and `second-provider-part.test.ts`.

### Questions, each default taken

- Q1: the part is the only storage; the bodies moved into the package;
  `pty-manager.ts` keeps one-line pass-throughs; the port and core fields of
  the moved stores are gone; the fake-port tests changed in a commit of their own.
- Q2: no harness contract and no account field here.
- Q3: the token mark is one named per-session set in the package (see the
  RE-FIND's take and release rows).
- Q4: the indexed and not-indexed records stay for PR 2. Q5: the shell-only
  profile hold is not here. Q6: the last resume target is PR 2.
- Q7, taken in spirit and named: the launch hands its part to the record's
  spawn slot through a core door rather than in its answer, so a failed
  launch's and a take-over's by-id unwinds reach it; never a second map by
  session id. Unmet: the brief's "a holder at every seq" (S2.6's spawnSeq is
  lazy, taken at the first claim, so a part made before any claim has no seq)
  and "nothing asks for the part by the tab's id before the adoption" (a read
  in a start answers the spawn's part, as the base's map answered it). Held
  instead (review round 1): inside the PTY spawn's synchronous stretch a read
  answers the part the adoption placed, and no spawn part outlives its spawn
  by any way out (a start that lands, a build failure, a spawn failure, a
  failure after the start, a take-over failing after its attach, a deferred
  start abandoned, cancelled by a close, superseded by a failing start, whose
  own spawn fails, or that lands). The deferred-start pins hold because no
  part exists before a deferral today (the pin "a deferred start: none while
  it waits" holds it: a pending start holds none), and a cancel of it (`killPty` ->
  `waiting.cancel()` -> `clearPendingStart`, which never reaches
  `dropSpawnClaims`) has nothing to drop. They prove that, not that a cancel
  would let go of a part (see the open points).
- Q9: the runs-by-id view stays. Q10: the line cap stays. Q11: the PR 2
  branch name is the default.

### Named deviations and limits

- The thirteen stores moved in one source commit (6677ca41e), not one group a
  commit. Recorded before as "no tree in between compiled": that was wrong.
  Keeping each group's port and core fields until its reader's commit would
  have compiled; the commit was not split again (no rework asked). S2.7.2
  moves one group a commit.
- The four launch-bindings bodies (mint and keep hooks, bind lease, bind pane)
  stay exported there (the launch journal test names them); the keep and the
  lease are pass-throughs to the package's `holdHooks` / `holdLease`; the
  mint and the pane touch no moved store.
- A failed launch's telemetry (note 3 above): a new release point, stopped
  as the teardown stops it (one stop, the others re-check), in
  `unwindFailedLaunch`. It breaks the lane rule "no new release, no hole
  fixed", and the design forces it: the failed spawn's part goes with its
  claims, so without the stop the poller is orphaned for good (keeping the
  part to the next teardown would keep its record past a close). SIGNED OFF
  by the orchestrator under the owner's scope grant (owner, 12 Dec 11:55Z,
  quoted exactly: "you can decide scope you knwo the score."): ACCEPTED as a
  named deviation. Pinned in `provider-part-run.test.ts` ("a start that fails
  after its bind started its telemetry"): a failure after the bind (the
  review's registration, inside the bind's last call, its tools' registration,
  after the telemetry has started) leaves the source its bind
  started stopped exactly once (not again by the process's end or the tab's
  teardown), the session beside it told to re-check, and no part of the
  session, a run's or a spawn's. Red with the stop removed (expected 1 stop,
  got 0), green on the source (review round 2).
- Two orders become the directory's: the telemetry walks (a refuted claim,
  a re-check after a stop) go current runs first, then spawns under way; only
  the order of log lines can differ.
- The folder spellings' 512 bound is moot as a run-part field (one per run).
- A provider whose lifecycle keeps no lease or hook file of its own (a third
  provider's take-over records its provider before it binds) has what it
  hands the core's doors held by the provider that keeps them, on its spawn,
  so the kill takes the lease again. On the base (21aa102a7) the core's map
  by the tab's id held it, whichever provider's launch borrowed the door; it
  was held nowhere only on this lane's tip before review round 1 (at
  a37b5d1b6), which `holdersOf` (4e72195fe) fixed. Whose part it is: S2.10.
- Commit a1f6b78cc's subject fails commitlint's subject-case; not amended
  (the squash title replaces it).

### Review round 1 (independent review; every finding fixed or answered)

- 392237b8f: a start that deferred itself keeps its part with its claims
  (before, `dropSpawnClaims` dropped the part ahead of the deferred guard).
- e6c9afe7d: a take-over on a spawn whose part is another provider's lets go
  of the hook file it wrote again (disposed, its token dropped).
- cd6b73952: the failed launch's telemetry stop (note 3).
- 357dd7c6e: the Q7 pins above.
- 4e72195fe: `holdersOf` for the lease and hook doors.
- 64eac6746, c65beede4: the core's doubt port is `dropConversationDoubt`,
  its contract written where it is declared (the guard is the package's).
- f7edcb3cf: the token mark's seam flag is `throughHookFile`, its contract
  written on the member, the door and the implementation.
- 43ebf5b09: the token mark's ledger name; CALL_ONLY's lease note names
  `pty-manager.ts`:6847.
- bee34da43: the fake-port tests read the folder note, the kept conversation
  and the rollout note at the call that followed each in the base's journal,
  so their order is held again; the journal lists are unchanged.
- ab1429ce0: the package's part test on its own.
- Every new regression test was red on the tip before its fix; twelve
  mutants of the round's fixes and pins each turned a test red.

### Review round 2 (tests and docs only; no source change, no CI dispatched)

- The telemetry stop of a failed launch (MINOR): accepted as a named
  deviation, sign-off quoted under "Named deviations". Its pin
  (`provider-part-run.test.ts`) was strengthened and shown red under a
  mutant that removes the stop from `unwindFailedLaunch` (expected 1 stop,
  got 0), green on the restored source.
- The deferred-start pins (NIT): they hold because no part exists before a
  deferral today (Q7 above); the precondition for S2.7.2 is in the open points.
- The borrowed door's wording (NIT): reworded under "Named deviations".

### Open points (hand-off to S2.7.2, the Claude part)

- PRECONDITION: no part may be made before a deferral, or the cancel of a
  pending start must drop the spawn part. Today `killPty` ->
  `waiting.cancel()` -> `clearPendingStart` never reaches `dropSpawnClaims`,
  and since 392237b8f a deferred spawn keeps its part with its claims, so a
  part made before a deferral would keep its record alive past a close. PR 1
  makes none (the deferred pins hold for that reason), so it is unreachable
  here; a Claude part that is made at the first claim must meet one of the two
  before it lands.
- The runs-by-id view and the port's `ptySessions` field stay for S2.7.2 (Q9);
  the indexed and not-indexed records, the Claude transcript and folder
  stores and the last resume target are PR 2's (Q4, Q6).

### Remote (S2.8)

A remote tab of the second provider has the provider as its run's agent and
no part (its run is no local launch). Its hook path still answers "the
provider's" through the run's agent; nothing of the part is held for it.

### Security-sensitive surfaces (for the ADR-009 pass owed before stable; betas skip it)

- Credential custody in `pty-manager.ts`, `launch-bindings.ts` and the two
  packages: the account lease (who holds it, the failure unwind, its release
  keyed to the process, the lease door's holder).
- The gateway token mark, and the per-session hook file that carries a
  gateway token (minted, kept, written again at a take-over, disposed; a
  take-over with no part of its own now disposes it and drops its token).
- The doors of a session served while its tab is not shown (called, not edited).
- The Claude Code account capture and watch calls (called, not edited).
- PTY teardown in `pty-manager.ts`. SSH status line blast radius: yes (the
  live matrix is retired; not run).

### Tests

- New: `tests/unit/sessions/provider-facts-pins.test.ts` (pins, green on the
  base and unchanged), `provider-part.test.ts`, `provider-part-run.test.ts`
  (the part's life and the agreement of run, record and part after an
  adoption and a take-over; the review round's pins), both red on the base;
  `tests/unit/providers/second-provider-part.test.ts` (the package with a
  fake core over the real directory).
- Changed: `tests/helpers/provider-package-parts.ts` (+9),
  `launch-bindings.test.ts` (+92 -43: the fake ports, the order reads, the
  borrowed doors), `launch-bindings-kept.test.ts` (+19 -31),
  `launch-bindings-kept-pick.test.ts` (+24 -20); the telemetry-stop pin in
  `provider-part-run.test.ts` (review round 2); ratchets:
  `teardown-ledger.test.ts` (+6 -3), `provider-name-ratchet.test.ts` (+1 -1),
  `tests/wp1/provider-name-ceilings.json` (+2 -2).

### Bench (outside the tree, base and branch alternately, 3 pairs; 400 tabs a round, 7 rounds after a warm-up)

Medians per tab or per call, base -> branch: the second provider's launch
2258 -> 2161 us, close 59 -> 93 us (1.56x: the stopped telemetry's re-check
walks the directory's records, as the base walked its telemetry map, plus a
tuple per part), exit 514 -> 473 us; the default provider's launch, close and
exit within the noise; heap after a forced collection 62.4 -> 62.5 MB. The hook
path, 100000 calls: the same path 33 -> 105 ns, a new path each call
196 -> 297 ns, the default provider's fall-through 576 -> 666 ns (after the
walk change; 287, 561 and 936 ns before it). 600 tabs keep a conversation and a
rollout: 7.6 -> 10.3 us a tab, their close 632 -> 690 us, heap 63.3 -> 63.8 MB,
512 kept after the close on both. One exit listener a process on both. Stores
29 -> 16. Not run again after review round 1 (a filter once a bind, a failure
path, names and comments).
