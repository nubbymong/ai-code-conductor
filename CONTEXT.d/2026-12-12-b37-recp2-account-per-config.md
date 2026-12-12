## 2026-12-12 -- beta.37 lane RECP2: a saved config remembers the account it last ran on

Lane RECP2 (branch fix/b37-recp2-account-per-config, base e037995d2), crash recovery phase 2,
"Account per config". The owner approved the Crash recovery plan on 12 Dec 2026 ("Approved v1 ·
canvas dc3c9452aad50911771eefce"), after answering each of its questions. ADR-041 has the why and
the decision; this is the running log of what was built.

### The problem

A config's account lived in only two places: the config itself (the account its dialog saved)
and the saved tabs (each tab's own account). Neither remembers which account the config last
ran on. After a Switch account the tab ran on B while the config still named A; after a crash
or Don't open, the saved tabs were gone or unused, so a fresh start of the config opened the
Start picker on A (or the primary), not B.

### What was built

- `src/main/config-accounts.ts` (new, Electron-free): `config-accounts.json` in the config
  folder, one entry per (config id, machine device id or none, provider id), ids and a time
  only, at most 2000 (the oldest goes first). Load latch as session-accounts.ts: a file that
  does not read is never written over until a read succeeds. Writes and pushes only on a
  change.
- Writes: only a start that names its account. `spawnSession` (pty-handlers.ts) notes a start
  on This computer once the launch is taken; `remoteHelperPty` (remote-helper/index.ts) notes a
  start through the session helper with the machine's device id. A restored tab's first start
  and a kept tab's re-attach only fill an empty entry (seedOnly), so Multi Spawn's copy started
  or switched last wins. A terminal only tab, Ask Conductor, a start with no config, a sign-in
  tab, a start on a machine's own sign-in and the usual SSH path write nothing. Nor does a start
  that names a registry provider's default only to carry its acknowledgement: the spawn says so
  (`accountFromDefault: true`) and the record leaves it out (round 3).
- Seed: the session:load handler's text is unchanged (two tests pin it); instead index.ts wraps
  the durability core's `loadNewest` once with `seedConfigAccountsOnLoad`
  (`sessionDurability.loadNewest = seedConfigAccountsOnLoad(...)`), so the state session:load
  answers is handed to `seedConfigAccounts`, which fills each config that has no entry from its
  last saved tab (no SSH tab unless it is a helper tab with a valid device id) and keeps each
  saved This computer tab's own account in memory for that tab's first start.
- Removals: a config gone from the saved list (`onConfigsSaved` now gets the list just saved;
  an empty or malformed list removes nothing), a profile whose delete succeeded, a registry
  account whose archive succeeded, and the config dialog's pick (the forget channel). Don't
  open, the tab clean-ups and making an account inactive remove nothing.
- Renderer: `stores/configAccountsStore.ts` (hydrated once in App, kept current by the push),
  `utils/configAccount.ts lastAccountFor` (pure). `buildLaunchSession` takes the recorded
  account first on a fresh start (no reused id), while it can start a session: a profile while
  it is active, a registry account while it is active and not blocked (on a machine, never
  this computer's own sign-in). The Start picker then preselects it; the Most recent row is
  unchanged.
- The Codex config dialog shows the recorded account first (local and on a machine); an
  untouched save keeps what is stored; a pick saves and lets the record go.

### ADR-009 surfaces (for the pre-stable adversarial round; betas skip the pass)

- Three new IPC channels in `src/shared/ipc-channels.ts`, handled in
  `src/main/ipc/accounts-handlers.ts` behind the trusted-sender check and bridged in
  `src/preload/index.ts`: `accounts:config-accounts` (the list, ids only),
  `accounts:config-account-forget` (exact keys: a config id `^[A-Za-z0-9]{1,64}$` and an
  optional provider id; the only write a renderer can ask for), and the push
  `accounts:config-accounts-changed` (main to the window, ids only).
- PTY argv construction is not changed: the record is read in the renderer to choose the
  account a start names, and main's existing launch checks still decide (an inactive, archived
  or blocked account is refused there as before). The two launch calls in
  `src/main/ipc/pty-handlers.ts` and `src/main/remote-helper/index.ts` only note what was
  launched (the config id, the provider, the account named and whether it is a seed; on This
  computer also the tab's id), after the launch is taken, inside a try.
- `pty:spawn` gains one optional field, `accountFromDefault` (`spawnOptionsSchema` and the
  handler's type in `src/main/ipc/pty-handlers.ts`, the bridge's types in `src/preload/index.ts`
  and `src/renderer/types/electron.d.ts`; set by `launchStep` in
  `src/renderer/utils/launchAccount.ts` only when `resolveLaunchAccount` named the provider
  default for its acknowledgement). Checked as a strict boolean (any other value is refused at
  the door with the request) and refused on a start of the profiles provider, in the same door
  rule as `providerAccountId` and `acknowledgeRealmOnly` (round 4). Only `true` counts, and
  only while the account the start named is the provider default as main's own registry has it
  (`isProviderDefaultAccount` in `pty-handlers.ts`: the accounts service's snapshot, an active
  account marked default; never a value the renderer sends); a marked start of any other
  account is noted as the choice it is (round 4). Its one effect is that the config-account
  note gets no registry account for the default's start. The account named, the acknowledgement
  check, the lease, argv and env are unchanged. A compromised renderer gains nothing from it:
  it can already omit the config id or call the forget channel.
- `src/main/ipc/config-handlers.ts`: the `onConfigsSaved` hook's type changes from
  `() => void` to `(configs: unknown[]) => void`, and it is handed the list just saved (already
  checked by `isValidConfigsPayload`); index.ts passes it to `forgetConfigsNotIn`. The save, its
  guards and the SSH credential invalidation are unchanged.
- `src/main/ipc/account-profiles-handlers.ts`: `forgetAccountEverywhere(p.id)` after a profile's
  delete has succeeded. No channel or check changes.
- `src/main/ipc/provider-accounts-handlers.ts`: the `PROVIDER_ACCOUNTS_SET_LIFECYCLE` handler
  becomes an async wrapper that awaits `svc.setLifecycle`, returns its answer unchanged, and
  calls `forgetAccountEverywhere` only on an `ok` answer to an archive. The schema and the
  trusted-sender check are unchanged.
- A new file on disk, `CONFIG/config-accounts.json`: config ids, provider ids, account ids,
  machine device ids and times. No e-mail, token, password or path; not a credential or
  keychain path; written with the same atomic write as session-accounts.json.
- Credential code is not touched; the record holds no credential, e-mail or path.

### Tests

- `tests/unit/main/config-accounts.test.ts` (R1 to R4 main halves, the latch, the cap, seed,
  removals), `config-accounts-launch.test.ts` (the This computer call; the marker's door and
  main's own default check), `config-accounts-machine.test.ts`
  (the helper call, R3 with a machine), `config-accounts-doors.test.ts` (the removal doors and
  the index.ts wiring), `tests/unit/stores/configAccountsStore.test.ts`,
  `tests/unit/renderer/account-launch-gate-config-account.test.tsx` (R1 and R2 renderer halves,
  the inactive guard); extended: accounts-handlers, ipc-channels-accounts, use-launch-config (R4),
  session-dialog-codex-account (R5).

### Review round 1 (independent Opus review: 2 MAJOR, 3 MINOR, 4 NIT; all handled)

- MAJOR 1: a Switch account on a kept helper tab restarts the same tab with its mark and its
  path kept, so `seedOnly: marked` made every such restart a seed and the record stayed on the
  old account. Now `seedOnly: marked && !lastPath.has(sessionId)` (remote-helper/index.ts): only
  a marked tab's first start this run (a re-attach, a restored kept tab) is a seed.
- MAJOR 2: nothing read the added machines at start-up when no tab ran on one (after Don't open),
  so a machine config's first fresh start found no place for its record and named the config's
  own account, which main then wrote over the record. The store now asks for the machines once
  (`useHostAccountsStore.load()`: their last reads, no exec) as soon as the record names one.
- MINOR 1 (an unbound registry provider's config whose default needs an acknowledgement is
  recorded on that default): kept as built in round 1, as ADR-041's exception 8; decided and
  built in round 3 (below).
- MINOR 2: with Ask each time, a restored tab on This computer started on another account than
  its saved tab named was taken as a seed. The seed keeps each saved This computer tab's account
  in memory, `spawnSession` passes the tab's id, and such a start writes as a choice. This
  computer only: see round 2.
- MINOR 3: this list of ADR-009 surfaces and the seed sentence above, corrected.
- NIT 1: `lastAccountForNow` (used only by a test) removed; the test reads `lastAccountFieldsNow`.
- NIT 2: a push main sent before it took the dialog's forget no longer brings the dropped entry
  back: the entry stays out until the forget answers.
- NIT 3: a machine's record is read only while a start there goes through the session helper
  (the switch on, or a provider that runs there through the helper only), so a config on the
  usual SSH path is not labelled with an account it does not run on.
- NIT 4: ADR-041 says why the record wins over a registry provider config's stored account.

### Review round 2 (independent Opus recheck: 1 MAJOR; handled)

- MAJOR: round 1's MINOR 2 rule also reached machines, because the helper's call passed the
  tab's id too. A tab on a machine never gets the Start picker (`shouldGateAccountChoice` is
  false for SSH), so there a first start on another account than its saved tab named is not a
  choice: it is the Machines page's re-attach of a kept session, which reuses the tab's id and
  is built with the config's own stored account. After Switch account to B and Don't open, that
  re-attach wrote the config's old account A over B. Now the helper's call passes no tab id, and
  the seed keeps a saved tab's account for This computer tabs only, so the rule cannot reach a
  machine either way. A Switch account on a kept tab still writes (round 1's MAJOR 1 rule). Two
  regression tests, both red at the round 1 tip: the helper re-attach in
  `config-accounts-machine.test.ts`, and the record's own rule in `config-accounts.test.ts`.

### Round 3 (the review's MINOR 1, decided)

- The orchestrator decided round 1's MINOR 1 on 12 Dec 2026 under the owner's scope grant:
  take the review's first option, not the recorded exception. A start that names the provider
  default only to carry its acknowledgement now says so on the spawn (`accountFromDefault:
  true`, set by the renderer's launch step only when `resolveLaunchAccount` had no bound
  account), and `spawnSession` hands the record no registry account for it. The config goes on
  following the default: after the default moves, its next fresh start names the new default.
  A start bound to an account still writes. The acknowledgement still covers one launch only.
  ADR-041 decision 8 says the decision and why.
- Tests, red at the round 2 tip (6 of 163 in the three files): the record stays empty on such a
  start and the next fresh start after the default moves takes the new default
  (`config-accounts-launch.test.ts`, through the real `pty:spawn` handler, the real record and
  the renderer's real launch step and record read), a non-boolean marker is refused at the door;
  the launch step marks the default's start, asked or not (`launch-account.test.ts`, two); the
  view's spawn carries the marker and a Restart asks again (`terminalview-account-launch.test.tsx`).
  Guards green at that tip and red under their mutants: a marker of `false` is no marker; a
  bound start is never marked and still writes; the marker changes nothing else of the launch
  and does not reach a profile start's note; the marker never carries the acknowledgement.

### Round 4 (the recheck's three NITs; each fixed, none noted)

- NIT 1: main honoured `accountFromDefault === true` without checking that the account named is
  the provider default, so a compromised renderer could mark a bound start and skip its note.
  Built: main's own source for the default is the accounts service's snapshot
  (`getAccountsService().snapshot().accounts`, an active account with `isProviderDefault`, the
  rule `providerDefaultAccount` in `src/shared/providers/registry.ts` applies for
  `chooseSessionAccount`); the one new function is `isProviderDefaultAccount` in
  `pty-handlers.ts`, asked only when the marker is `true`. A marked start whose account is not
  that default, or whose registry cannot be read, is noted as the unmarked start it is. The
  renderer sends no value main trusts for this. If the default moves during the launch, the
  start that ran is recorded as a choice, which is harmless.
- NIT 2: the door refused `providerAccountId` and `acknowledgeRealmOnly` on a start of the
  profiles provider but accepted the marker. Now the same `superRefine` rule refuses all three
  (a marker of `false` too: the field has no meaning there), and its issue names the first of
  them present as its path.
- NIT 3: `src/renderer/types/electron.d.ts` (the renderer's copy of the spawn options type) gains
  `accountFromDefault?: boolean` with the same comment as the bridge's type, so the two match.
  This is a type-only line in a file outside the lane's first list; the orchestrator allowed it.
  No unit test pins it: the typecheck passes either way, because `TerminalView` hands the
  field through a spread, which is not checked for excess properties. The pin is the type
  itself, read by the typecheck wherever a caller names the field.
- Tests, red at the round 3 tip (6 of 24 in `config-accounts-launch.test.ts`): a marked start
  naming an account that is not the default still writes its record; the same for an inactive
  default, a default of another provider, and no list or one that cannot be read; a start of the
  profiles provider carrying the marker is refused at the door (with an account, with the other
  two fields, alone, with the provider left out, and as `false`). Each guard is red under its
  own mutant: the marker honoured on its own word (4 red); the default need not be active (1);
  a default of any provider (1); a registry that cannot be read throws (1); the door lets the
  marker through (2).
- CI: run 48984675852 on the round 3 tip failed on one job, Remote helper e2e (windows-arm64),
  with GitHub's own annotation "The hosted runner lost communication with the server" and no job
  log; it was not re-run. This round's commits make a new tip, and one fresh dispatch of
  `ci.yml` with `windows_tests` and `remote_helper_e2e` is its evidence.

### Open

- A start through the session helper notes its account when the tab opens there, before the
  machine's account read answers; a start that then fails on that machine (the account not
  signed in there, for example) has still written its entry. Its next start asks again there.
- The owner's Windows check on the released beta: start on A, Switch account to B, end the app,
  Don't open, start the config: B is preselected.
- ADR-041 decision 8 was decided under the owner's scope grant (round 3); the owner may reverse
  it on return.
