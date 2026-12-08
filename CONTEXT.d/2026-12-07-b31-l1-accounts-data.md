## 2026-12-07 -- beta.31 lane L1: the Accounts dashboard's data in main, and the session-accounts record (planning #534)

Premise: the owner approved the beta.31 scope on 2026-12-07 ("Yes") and plan v4 on the Agent
Canvas at 07:29Z ("Approved"). #534 (Accounts = dashboard + right bar, v3 approved 2026-12-06)
needs data the app did not keep: an account's use over days, a throwaway account and its day,
a default name, saved views, and which accounts have a session running when that session has
no tab in this window. This lane builds that data side (plan section 3.1, D3, D22); the page
(L2) and the shared bar parts (L14) read it. Built on the L0 contract (types and channel names).

### What changed

- Usage history (`src/main/usage/usage-history.ts`, new). Per account, two series of its weekly
  window (the account-wide one, never a per-model one): per day how far it rose (14 days; a
  rise counts on either side of a reset, the drop at a reset is not use, a day with no reading
  has no entry; a reset time that moves on counts as a reset only when the figure fell, else
  the rise is the plain difference), and its readings over 8 days at most one per 15 minutes (the first after a
  reset marked). Written where a reading is stored: `usage-snapshots.ts` saveSnapshots for an
  app profile, and the provider registry's reads (read, stream, background read, which also
  shows the cached figure when it read nothing because the last one was young enough) for a
  registry account. A reading already counted changes nothing. Known limit: an account in use
  is never a background candidate, so a registry account in use while the Accounts page is
  closed gets no entry until the page next reads it (the stored readings that would fill that
  are private to the registry's accounts service, not this lane's file). Kept in `usage-history.json` in CONFIG,
  figures only, under the persist-latch rule (a file that could not be read is never written
  over). Answered on `accounts:usage-history`, never `usage:history`.
- Throwaway and default name, both stores. App profiles (`account-profiles.ts`): a new account
  given no name, or the default sent back unchanged, is named "Claude Code N" (the provider's
  name and one more than the accounts listed, never a number already used) and marked
  `nameIsDefault`; the user's own sign-in taken in at start keeps no name, and accounts with
  none keep showing their email. This reverses the 2026-07-03 "no auto-name" comment; the
  owner's note of 6 Dec is the newer word. A rename clears the mark (upsertProfile, so the
  rename handler is unchanged). `setProfileThrowaway` writes the mark and its day where the
  record stands. Registry accounts (`provider-accounts.ts`): the same three fields kept in
  `account-dashboard.json` by registry account id, laid over the registry's snapshot
  (AccountView & AccountDashboardFields) by `DashboardAccountsService`, which also names a
  setup finished with no name and clears the mark on an identity rename. A day must be a
  calendar day (31 Feb refused) and goes only with the mark.
- Views (`src/shared/account-views.ts`): a view is a name and rules that must all hold (In use,
  Weekly left at least / at most N%, Provider, Throwaway, Expires within N days, Active); one
  pure matcher for the list and the editor's count; bounded readers for the two settings keys.
  `settingsStore.ts`: `accountViews` and `accountContext` replace `accountUsageSort` and
  `accountUsageProvider`; `migrateAccountViews` drops the two old keys at hydrate (they stay in
  the type, deprecated, until L2's page stops reading them). A provider that was chosen carries
  over as the new context's pressed tile (`{ kind: 'availability', providerId }`, unless a
  context was already saved); the old sort has no counterpart and is dropped. The views and the
  context are never rewritten at hydrate: they are read through `accountViewsOf` and
  `accountContextOf` where used, so a rule a newer build saved survives a downgrade.
- The session-accounts record (`src/main/session-accounts.ts`, `session-accounts.json`): per app
  session id the provider, the account, the tab's title and where it runs (This computer, a
  machine's id, or the usual SSH path). Fed at the call that feeds noteSavedTabs (app-wiring).
  A Claude Code tab on This computer that names no account is the primary's. An entry stays
  after its tab closes and goes only when its place was listed and holds no session for it (a
  machine's kept list in `kept.ts`; This computer's helper status, taken as complete only with
  the helper off or ready; the left-running list for the usual SSH path), when its machine is
  removed (the machine list's `forgotten` hook calls `forgetMachineSessions` as a Remove ends,
  Remove anyway included, so the machine's entries leave the record then and a session left
  running there stops counting its account; a Remove that failed forgets nothing; lane L12a
  moved the call there from the Remove door, so a Remove that outlives the door's wait still
  forgets), or past 500
  entries (the closed one seen longest ago first; any session the save's left-running list holds counts as
  seen now, whatever its place). A place that could not be listed, and
  any listing before this run's first save, removes nothing. `toHeld` falls back to it, and
  `RemoteKeptSession` gets `accountId` and `title` from it by `appSessionId`. Answered on
  `accounts:sessions`, with each This-computer entry's held id so a held session with no tab is
  matched. `sessionsOnAccounts` / `accountsInUse` merge tabs, held, kept (program running) and
  left-running sessions once per app session id; a session whose account is not known is not
  counted. `figuresAreEstimate` is not touched: it keeps reading this window's tabs.
- IPC: the three `accounts:*` handlers in `src/main/ipc/accounts-handlers.ts` (new), registered
  from `index.ts`, with their preload bridges (`window.electronAPI.accounts`).

### Hand-overs (outside this lane's files)

- A removed machine's entries leave the record: handed over at first, built in the fix round
  that followed the recheck (`2026-12-07-b31-l1n-remove-forgets-record.md`) as a call at the
  Remove door, and moved by lane L12a (`2026-12-07-b31-l12a-follow-ups.md`) into the machine
  list's `forgotten` hook (`ipc/remote-machines-handlers.ts`: `forgetHostAccounts(did);
  forgetMachineSessions(did)`), which runs on Remove and on Remove anyway.
- The renderer's own typing of `window.electronAPI.accounts` (`renderer/types/electron.d.ts`,
  lane L0's file) mirrors the block in `preload/index.ts`; lane L2's page needs it.
- This lane ships with lane L2: hydrate drops `accountUsageSort` and `accountUsageProvider`, and
  the page that still reads them is replaced by L2's, so the data side is not cut without it.

### ADR-009 (#320 list)

This lane adds IPC handlers and preload bridges, so it is on the security-sensitive list; by
the owner's rule for betas the adversarial round runs once before stable. Lines for #320:

- A13 (L1) The three `accounts:*` channels: each answers the app's own window only (trusted
  sender); `accounts:set-throwaway` takes exactly `source`, an id in that store's own shape, a
  boolean mark and a calendar day only with the mark, and refuses any other key; the registry
  write refuses an account the registry does not list and one that mirrors an app profile. The
  history and the record answer ids, days, figures and titles: no credential, email, path or
  token crosses. Attack: a crafted id or day reaching a path or a write; a bound on the history
  (200 accounts, 14 days, 8 days of 15-minute points) or the record (500 entries).
- A14 (L1) The session-accounts record: ids and a title only; a title carrying terminal text
  (control and spoofing characters become spaces, 120 characters); an entry kept for a machine
  that never answers again (it counts through the left-running list while that list names the
  session, and through the kept list only while a listing shows its program running; bounded
  at 500; dropped when the machine is removed from the app, by the machine list's `forgotten`
  hook calling `forgetMachineSessions` on both Remove and Remove anyway (lane L12a moved the
  call there from the Remove door), so a session left running on a removed machine stops
  counting its account); a record that cannot be
  read is never written over.
