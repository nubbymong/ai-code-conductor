## 2026-12-12 -- beta.37 (built ahead): an account's reading is filed only where it fits; a window past its reset reads No reading since reset; Refresh; throwaway expiry

Branch fix/b37-account-usage, base 21aa102a7 (the beta.36 integration tip). PR 1 of two: the
usage fixes, Refresh and the throwaway expiry. The sign-in guard is a later PR. Decision record:
ADR-041.

### What changed

- A window past its reset with no newer reading says No reading since reset with the age of its
  last reading, never 0%, and sorts after every known figure (Switch account, the Accounts page,
  Sentinel Auto). One shared rule: usage-labels.ts noReadingSinceReset over judgedBucket.
- Refresh on the card and in the details bar, only in that state: one read of one account, at
  most one a minute, never while the host is paused, never a sign-in renewal.
- A helper tab's frame whose 5-hour or weekly reset is more than 5 minutes from the account's held
  reading is refused; the watcher keeps the windows it saw across an account change; an attach
  files under the account its session was launched on (tab-launch-accounts.json, by profile id).
- Repair once per build: removed profiles' readings pruned at start; an account's first full
  reading repairs its weekly history; removing an account forgets its readings.
- A throwaway account becomes inactive on its day (throwawayExpiredOn kept, so Make active
  sticks); never the primary or the last active account; at start and at a checker turn on a new
  local day.

### ADR-009 surfaces for the pre-stable security round (not attacked in this lane)

- IPC: the new channel accounts:usage-refresh (accounts-handlers.ts), its preload bridge
  accounts.refreshUsage and its request check (exact keys {source, id}, profile id or registry
  id shape) in account-usage.ts readUsageOnAsk.
- The helper session's start signal (remote-helper signals.ts and session.ts `started`) that
  records a tab's launch account, and the stored file tab-launch-accounts.json it writes.
- The usage-history.json repair and prune (usage-history.ts repairWeeklyHistory, pruneOrphans,
  forget) and the removal hook in account-profiles-handlers.ts.
- The throwaway expiry's writes: profiles.json (active false plus the day, one strict write) and
  the registry's setLifecycle call.

### Open

- Two separate reviews (spec, then quality) by other agents are still owed.
- The registry accounts' weekly history is not repaired (the profiles' history is the one the
  earlier builds wrote into).
