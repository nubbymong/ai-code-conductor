# ADR-042: An account's reading is filed only where it fits, and an unknown window is never 0%

- Status: Accepted (owner decisions, 12 Dec 2026, on a report that an account
  showed 0% used in the Accounts view where it was at 100% on switch). Built
  ahead for 2.1.3-beta.37.
- Date: 2026-12-12
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-038 (usage is read only when asked), ADR-029 and ADR-030 (remote
  sessions run through one session helper on every machine)

## Context

Three things together showed one account as empty while it was spent:

1. A window past its reset with no newer reading read 0% used, on the
   reasoning that an idle account has used none of its new window. The
   account may well have been used elsewhere since; the app does not know.
   The figure then sorted the account to the top of Switch account and made
   it the Sentinel Auto pick.
2. A tab through the session helper reports its 5-hour and weekly figures
   with no account on them. The app filed them under the account the tab
   started on, and a start on another account could replay the earlier
   account's windows, so one account's figures (and false resets) landed in
   another account's reading and weekly history. An attach to a kept session
   had no launch account at all.
3. Nothing repaired what earlier builds had filed that way, and a removed
   account's readings stayed in the store.

A separate ask: a throwaway account carries the day it drops to the free
plan, and nothing acted on that day.

## Decision

1. **Unknown is not zero.** One shared rule (usage-labels.ts
   `noReadingSinceReset` over sentinel-account-pick.ts `judgedBucket`)
   decides that the judged window is past its reset with no newer reading.
   Every surface then says No reading since reset with the age of the last
   reading, and the account sorts after every account with a known figure,
   in Switch account, on the Accounts page and in Sentinel Auto.
2. **Refresh is one read, asked.** In that state only, the card and the
   details bar offer Refresh. One main function (`readUsageOnAsk`, on the
   channel `accounts:usage-refresh`) takes `{source, id}` with exact keys
   from the app's own window, and decides everything: the account is active,
   it is in that state by the same rule, one read per account at a time, at
   most one a minute, never while a rate limit pauses the host, never a
   sign-in renewal. The read is the background check's own (a Claude Code
   profile's with its stored sign-in; a registry account's through the
   accounts service's background read, whose failure feeds that host's
   back-off). The reading is stored whole, counted into the history and told
   to the background checker, so the checker does not read it again inside
   its interval. A lapsed sign-in, or one the service refused (HTTP 401 or
   403), comes back as Sign-in lapsed with the existing Sign in; a refused
   sign-in is not sent again, by a check or a Refresh, until it is written
   again. The card offers Refresh by the same rule main reads by, so it is
   never offered where main would read nothing (a reading with no
   account-wide weekly window shows the state without it).
3. **A helper tab's frame is filed only where it fits.** A frame whose
   5-hour or weekly reset is more than 5 minutes from the account's held
   reading (both still ahead) is another account's and is refused
   (reset-agreement.ts). The watcher carries the windows it last saw across
   an account change, so a start on another account does not replay them.
   A tab's launch account is recorded by profile id
   (`tab-launch-accounts.json`, at most 200), so an attach files under the
   account the session was launched on, unless that account has since been
   signed in as another one here (the record keeps a one-way digest of the
   launch's address, and the tab is named by no other address where no account
   here is the session's); an attach with no record files only frames that
   agree. The record is dropped when the session ends, not when
   the tab only lets go of a kept session (its link stayed down): a Restart
   attaches to it again.

   The refusal's bound: the held reading may itself be the foreign one, and
   then the tab's true frames are refused until a whole reading replaces it
   or its window resets. For an account read only through a helper tab, that
   is until a session on this computer reports for it, or until the held
   window's own reset (at most 5 hours for the 5-hour window, 7 days for the
   weekly one). The background check can end it earlier only when two
   things hold: the tab is closed, and this computer's stored sign-in for
   the account is still valid (checkCandidates reads only such an account).
   An account used only through a helper tab has no local session to renew
   that sign-in, so it has usually lapsed, and then the check never reads
   it. When it does, the read comes after the later of the held reading plus
   3 hours and the tab's close, in turn with the other accounts: within
   about 3 hours of the close, and at the next turn when the tab stayed
   open past the reading's due time. Refresh does not shorten it: a held
   window whose reset is still ahead is not in the state. The workaround
   that always works is a session on that account on this computer;
   closing the tab helps only while the stored sign-in is valid.
4. **Repair once.** At the first start of a build, the readings of profiles
   that no longer exist are dropped (the build is stored in
   usage-history.json). An account's first full reading after the update
   repairs its weekly history once: points above that reading inside its
   current week and the false resets there go, the days are recounted.
   Removing an account forgets its readings and history.
5. **A throwaway's day.** On its day a throwaway account becomes inactive
   through the existing inactive state, with the day its expiry applied for
   kept on the account (`throwawayExpiredOn`). Make active leaves that day,
   so the reactivation sticks; a later day re-arms the rule. Never the
   primary, never the last active account. A running session is left alone.
   It runs at start (an account already past its day, once) and at a
   checker turn once the local day has changed. A registry account goes
   through the accounts service and is tried again when refused.

## Where the build differs from the plan

- Refresh is not offered for an account in use (a session open on it, here
  or through a helper tab), and main refuses it there. Such an account is
  shown from its session's own figure, which takes the place of a stored
  reading for every window the session reports, so a read then would not
  change what the card shows; and the state the refusal bound above is about
  (a held window still ahead) is not one Refresh is offered in.
- The strip of a session and of a tab on another machine keeps its own
  no-reading words ("5h reset 3:10 pm, no reading since", the D2 form the
  dot and the rate limit bar share): it shows no figure, as the shared rule
  says, and names the reset time because the strip is about the window's
  time, not the reading's age.
- The throwaway expiry is its own module (throwaway-expiry.ts), not part of
  account-profiles.ts: it reads both stores through injected writes and is
  tested apart. The removed-account rule is usage-repair.ts `orphansOf`,
  imported by the held readings' prune and usage-history.ts
  `pruneOrphans`; the weekly repair is usage-history.ts
  `repairWeeklyHistory`, beside the record it reads. A removed account's
  held reading is dropped from the held map, which writes the snapshot file,
  so usage-snapshots.ts has no forget of its own.

## Consequences

- No surface shows a figure the app does not hold. A user who wants the
  figure now has a one-press read that cannot be used to hammer the host.
- Every field added is optional: a file from an older build loads, and the
  repair runs once per build, so it is safe for beta and stable upgraders.
- Nothing here deletes a sign-in, signs anyone out or ends a session.
- The repair of a registry account's history is not built: the profiles'
  history is the one earlier builds wrote into.
- The new channel, the start signal from the helper session, the launch
  record and the repair are on the list for the security round before
  stable (ADR-009).
