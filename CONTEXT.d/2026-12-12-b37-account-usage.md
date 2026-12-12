## 2026-12-12 -- beta.37 (built ahead): an account's reading is filed only where it fits; a window past its reset reads No reading since reset; Refresh; throwaway expiry

Branch fix/b37-account-usage, base 21aa102a7 (the beta.36 integration tip). PR 1 of two: the
usage fixes, Refresh and the throwaway expiry. The sign-in guard is a later PR. Decision record:
ADR-041.

### What changed

- A window past its reset with no newer reading says No reading since reset with the age of its
  last reading, never 0%, and sorts after every known figure (Switch account, the Accounts page,
  Sentinel Auto). One shared rule: usage-labels.ts noReadingSinceReset over judgedBucket.
- Refresh on the card and in the details bar, only in that state (offered by the same rule main
  reads by): one read of one account, at most one a minute, never while the host is paused,
  never a sign-in renewal, and a sign-in the service refused is not sent again until it is
  written again (Sign-in lapsed, with Sign in). A registry account's Refresh is the background
  check's own read, its failure on that host's back-off.
- A helper tab's frame whose 5-hour or weekly reset is more than 5 minutes from the account's held
  reading is refused; the watcher keeps the windows it saw across an account change; an attach
  files under the account its session was launched on (tab-launch-accounts.json, by profile id),
  kept while a kept session only lost its link.
- Repair once per build: removed profiles' readings pruned at start; an account's first full
  reading repairs its weekly history; removing an account forgets its readings.
- A throwaway account becomes inactive on its day (throwawayExpiredOn kept, so Make active
  sticks); never the primary or the last active account; at start and at a checker turn on a new
  local day.

### ADR-009 surfaces for the pre-stable security round (not attacked in this lane)

- IPC (ipc-channels.ts, preload/index.ts, electron.d.ts, accounts-handlers.ts): the new
  renderer-to-main channel accounts:usage-refresh, its bridge accounts.refreshUsage, and its
  request check in account-usage.ts usageAskOf (exact keys {source, id}, profile id or registry
  id shape; the sender check is the handler's trusted wrapper). Attack: a read at will, a read in
  another state, a flood, a malformed request, an untrusted sender.
- A read made with a stored sign-in on request (account-usage.ts readUsageOnAsk,
  askedProfileRead, readAccountUsage, tokenUsableNow, the checker's refused-sign-in hold).
  Attack: any path to a renewal or a token rotation; a sign-in the service refused sent again; a
  read for an inactive, removed or in-use account; a read during a host pause.
- The registry side of that read (account-usage.ts askedRegistryRead; accounts-service.ts
  backgroundUsageRead and readAccountUsage, through provider-accounts.ts and main's
  ProviderUsageSource wiring in index.ts), and a lifecycle change the app makes itself
  (throwaway-expiry.ts through accounts-service.ts setLifecycle; provider-accounts.ts
  markRegistryThrowawayExpired). Attack: as above; a refused lifecycle change; the last active
  account of a provider.
- The throwaway expiry's profile write (throwaway-expiry.ts expireProfiles through
  account-profiles.ts updateProfilesStrict: active false plus the day, one write) and the
  removal hook in account-profiles-handlers.ts (forgetAccountUsage). The app switches an account
  off and deletes stored readings with no user action. Attack: the primary, the last active
  account, a clock set forward or back, a damaged day value.
- Deletion of stored data at start (account-usage.ts pruneRemovedAccountsUsage over
  usage-snapshots.json; usage-history.ts pruneOrphans, repairWeeklyHistory, repairWith and
  forget over usage-history.json; usage-repair.ts orphansOf). Attack: an unreadable or empty
  profile list, a half-written file, a marker from another build.
- Figures and an account identity that arrive from another machine: the filing rule
  (reset-agreement.ts windowsAgainstHeld; account-usage.ts recordHelperTabUsage), the watcher's
  carry and start handling (statusline-watcher.ts setHelperAccount, noteHelperStart,
  applyHelperStart, endHelperAccount), the start and end signals (remote-helper signals.ts
  `started` and `ended`'s runsOn, session.ts prepare and ending), the launch record
  (tab-launch-account.ts, tab-launch-accounts.json), and their wiring in
  remote-machines-handlers.ts. Attack: a frame crafted to agree with a held reset; a forged or
  stale launch record; a record file that will not parse; an end that claims its holder runs on.

### Open

- The first review round (spec and quality, by another agent) found two MAJOR, four MINOR and
  four NIT findings; all were fixed in a round on top. Its re-review is owed.
- The registry accounts' weekly history is not repaired (the profiles' history is the one the
  earlier builds wrote into).
- Where the build differs from the plan (Refresh not offered for an account in use, the strip's
  own no-reading words, the module layout): ADR-041.
