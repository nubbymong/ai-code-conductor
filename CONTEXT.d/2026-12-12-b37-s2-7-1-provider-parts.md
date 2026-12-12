## 2026-12-12 -- S2.7.1: the second provider's run part and the tab's slot (beta.37, built ahead)

S2.7 PR 1 (planning #307 phase 3): thirteen per-session stores of the second
provider leave `src/main/pty-manager.ts`. No behaviour change: every fact
keeps its lifetime (its ledger CLASS), its bound and the moment it is let go;
no release row added, moved or dropped; every export of `pty-manager.ts`
keeps its name, signature and answer.

### Where they live now

- **The run part** (`session-directory.ts` `Run.provider: { id, part }`, made
  in the record's spawn slot `Slots.spawnPart` by the first door that writes,
  placed on the run by `adoptRun`, dropped with the spawn's claims by
  `dropSpawnClaims`): the ten run facts (the account lease, the telemetry, the
  hook file, the hooked and heard marks, the conversation resumed by id, the
  refused-path mark, the last hook rollout, the Ask mark, the folder
  spellings). Only the provider's own folder knows the part's type
  (`OwnRunPart` in its `lifecycle.ts`); `pty-manager.ts` and
  `src/main/sessions/` never read a part's property.
- **The tab's slot** (`Slots.tab`, one slot per provider id): the kept
  conversation and the context rollout, 512 each, each with its own order
  (delete then set: the newest is last), kept through the kill, the exit and
  the close. A record holding only a slot is kept by `settle` and is never live.
- **The gateway token mark**: one per-session set inside the provider's
  package, its reason written beside it, named for S2.10 (Q3).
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
  `notIndexedKeys`, `factsForTest`).
- **Ledger reader**: `sessionStoresForTest` answers each moved fact through
  the package's own reader; `SESSION_STORE_NAMES` names them as
  `session-directory ...` facts. RATCHET 29 -> 16.
- **Provider-name ceilings**: `pty-manager.ts` comparisons 18 -> 17 (total
  254 -> 253); the rest stay.
- `pty-manager.ts` 7207 -> 7012 lines (the 7464 cap untouched);
  `launch-bindings.ts` 959 -> 1027.

### Questions, each default taken

- Q1: the part is the only storage; the bodies moved into the package;
  `pty-manager.ts` keeps one-line pass-throughs; the port and core fields of
  the moved stores are gone; the fake-port tests changed in a commit of their own.
- Q2: no harness contract and no account field here.
- Q3: the token mark is one named per-session set in the package (the key
  table records which run holds the token, not which provider minted it, and
  a session served while its tab is not shown has no run).
- Q4: the indexed and not-indexed records stay for PR 2. Q5: the shell-only
  profile hold is not here. Q6: the last resume target is PR 2.
- Q7, taken in spirit and named: the launch hands its part to the record's
  spawn slot through a core door rather than in its answer, so a failed
  launch's and a take-over's by-id unwinds reach it; never a second map by
  session id.
- Q9: the runs-by-id view stays. Q10: the line cap stays. Q11: the PR 2
  branch name is the default.

### Named deviations and limits

- The thirteen stores moved in one source commit, not one group a commit:
  every group's core fields were removed together (Q1) and no tree in between
  compiled. The reader, RATCHET and the lowered ceiling are in that commit.
- The four launch-bindings bodies (mint and keep hooks, bind lease, bind pane)
  stay exported there (the launch journal test names them); the keep and the
  lease are now pass-throughs to the package's `holdHooks` / `holdLease`; the
  mint and the pane touch no moved store.
- A telemetry a failed launch's bind had started is stopped at the failure
  (its spawn part is dropped with the spawn's claims); before, the tab's next
  teardown stopped it by the tab's id.
- Two orders become the directory's: the telemetry walks (a refuted claim,
  a re-check after a stop) go current runs first, then spawns under way; only
  the order of log lines can differ.
- The folder spellings' 512 bound is moot as a run-part field (one per run).
- In the fake-port tests, a journal entry that named a removed port whose body
  is now internal (the folder note, the kept conversation and rollout writes)
  became a read of the same value at the same point; the hook forgetting is
  recorded under its old name through the lifecycle object.
- A third provider borrowing the lease (core lease door with no launch
  provider yet) makes a part of the second provider on its spawn: S2.10.

### Remote (S2.8)

A remote tab of the second provider has the provider as its run's agent and
no part (its run is no local launch). Its hook path still answers "the
provider's" through the run's agent; nothing of the part is held for it.

### Security-sensitive surfaces (for planning #320; betas skip the adversarial pass)

- Credential custody in `pty-manager.ts`, `launch-bindings.ts` and the two
  packages: the account lease (who holds it, the failure unwind, its release
  keyed to the process).
- The gateway token mark, and the per-session hook file that carries a
  gateway token (minted, kept, written again at a take-over, disposed).
- The doors of a session served while its tab is not shown (called, not edited).
- The Claude Code account capture and watch calls (called, not edited).
- PTY teardown in `pty-manager.ts`. SSH status line blast radius: yes (the
  live matrix is retired; not run).

### Tests

- New: `tests/unit/sessions/provider-facts-pins.test.ts` (pins, green on the
  base and unchanged), `provider-part.test.ts`, `provider-part-run.test.ts`
  (the part's life and the agreement of run, record and part after an
  adoption and a take-over); both red on the base.
- Changed mechanically: `tests/helpers/provider-package-parts.ts` (+9),
  `launch-bindings.test.ts` (+44 -36), `launch-bindings-kept.test.ts`
  (+18 -30), `launch-bindings-kept-pick.test.ts` (+23 -19); ratchets:
  `teardown-ledger.test.ts` (+3 -1), `provider-name-ratchet.test.ts` (+1 -1),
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
29 -> 16.
