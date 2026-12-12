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
  tab, a start on a machine's own sign-in and the usual SSH path write nothing.
- Seed: `session:load` hands the saved tabs to `seedConfigAccounts`, which fills each config
  that has no entry from its last saved tab (no SSH tab unless it is a helper tab with a valid
  device id).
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
  launched, after the launch is taken, inside a try.
- Credential code is not touched; the record holds no credential, e-mail or path.

### Tests

- `tests/unit/main/config-accounts.test.ts` (R1 to R4 main halves, the latch, the cap, seed,
  removals), `config-accounts-launch.test.ts` (the This computer call), `config-accounts-machine.test.ts`
  (the helper call, R3 with a machine), `config-accounts-doors.test.ts` (the removal doors and
  the index.ts wiring), `tests/unit/stores/configAccountsStore.test.ts`,
  `tests/unit/renderer/account-launch-gate-config-account.test.tsx` (R1 and R2 renderer halves,
  the inactive guard); extended: accounts-handlers, ipc-channels-accounts, use-launch-config (R4),
  session-dialog-codex-account (R5).

### Open

- A start through the session helper notes its account when the tab opens there, before the
  machine's account read answers; a start that then fails on that machine (the account not
  signed in there, for example) has still written its entry. Its next start asks again there.
- The owner's Windows check on the released beta: start on A, Switch account to B, end the app,
  Don't open, start the config: B is preselected.
