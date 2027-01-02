# ADR-062: The title bar folds its statuses into one button, and only news slides out

- Status: Accepted (2.1.3-beta.40, lane STAT40, pull request 2 of 3)
- Date: 2026-12-17
- Related: ADR-009 (the lane's fragment carries the note; this pull request expects no
  path of the table, see the fragment). The design is the owner-approved "Title bar
  statuses v1" (16 December 2026). Numbered 062: ADR-059 was the last ADR at this lane's
  base; the Logs lane took 060 first and 061 is kept for another lane, so this is the next free
  number at merge.

## Context

The bar shows every status all the time: the app's own group (machines, Services,
Sentinel), then one group for each assistant that is on. On a good day that is a row of
dots that say nothing. The approved design keeps the signals and changes when they are
drawn.

## Decision

1. **One Statuses button, just left of the theme toggle**, a dot in the worst state
   still inside and a caret. It is a real button (`aria-haspopup="dialog"`,
   `aria-expanded`, `aria-controls`, `aria-label="Statuses"`) whose hover says
   `Statuses: <worst word>`. It opens a fly-out with one row for each group, each with a
   pin. The fly-out is not mounted while closed, so a bar at rest has nothing of it to
   render or to wait on.
2. **A pinned group is on the bar as it is today. An unpinned group's part slides out
   only for news and goes back when the news clears.** Never a toast. News is: a machine
   part only while a tab is open on that machine (T1); Services Down, Degraded or
   Fallback held 10 s, never Starting or Restarting (T2); Slow (T3); a provider's status
   page not operational, only while that provider is on (T4); a new breaking Sentinel
   finding, or a check that could not run (T5). The button's dot counts what is not out
   on the bar, so nothing is counted twice, and opening the fly-out clears nothing.
3. **Pins are `AppSettings.statusPins: Record<string, boolean>`**, per group id, with
   `'*'` as the default for a group with no pin of its own: `isPinned(pins, id) = pins[id]
   ?? pins['*'] ?? false`. The first start decides once (`migrateStatusPins`, in the
   settings hydrate chain): an install that has run a build before (app meta's
   `lastSeenVersion` is text) gets `{'*': true}`, the bar it knows; a new install gets
   `{'*': false}`, the fold. A hydrate that is not told which kind of install this is does
   not migrate, and an absent pin reads as hidden. The key is its own guard: no flag, and
   the second start finds it and changes nothing.
4. **Sentinel's "seen" is kept in the app's meta** (`appMeta.sentinelSeen`, the keys of
   the findings and failed checks Sentinel has been opened on, the newest 200). Opening
   Sentinel marks every key that counts; a push marks nothing; nothing is written before
   the meta is loaded. A breaking finding on an install that already has one and an empty
   set slides out once: the default taken.
5. **No new polling, one subscriber.** The signals that were read where they were drawn
   (the diagnostics subscription, the helper cards and their one interval, the last hang
   notice, the link-retry listener, the T2 and Slow timers) are read once, by one
   null-rendering feed mounted in the title bar (`useTitleStatusFeed`), and written to a
   small store (`titleStatusStore`) as summaries, only when they change. The link
   incidents, the helper cards and Sentinel's own snapshot stay in their own stores; the
   new store holds what the bar needs to draw, not a second copy of them. The provider
   status stays the title bar's own state: moving it into the store added a commit per
   first push, measured.
6. **What a group says is data**: `lib/titleStatus.ts` (`StatusGroup`, `StatusPart`,
   `isPinned`, `partOnBar`, `groupOnBar`, `dotOf`, `buttonTitle`, `announcementsOf`)
   is pure, and the title bar passes each provider as a `ProviderSpec`, so the fold
   names no provider and a third one is a spec, not a branch.
7. **Accessibility is part of the contract.** Pins are `aria-pressed` buttons named `Pin
   <group>` / `Unpin <group>`; Escape closes the fly-out and gives focus back to the
   button; focus leaving or a press outside closes it; one visually hidden live region
   (`role="status"`, `aria-live="polite"`) says each incident once, when it becomes
   news, and not on a render, a pin or the fly-out opening. Every duration is the app's
   `--m`, which reduced motion sets to nothing.

## Consequences

- **Measured, not claimed** (tests/unit/renderer/title-bar-statuses-idle.test.tsx, the
  same fixture on the bar before and after): timers after mount 2 and after thirty
  minutes 1, unchanged; reads of the helper 31, machine status 31, machines list 11,
  provider status 1, Sentinel state 1, unchanged; React commits for twenty diagnostics
  pushes 40 before and 20 after, provider 5 and 5, Sentinel 5 and 5. Pinned or folded
  gives the same figures.
- PR 3 (not this one): the setup step (`statuses`, `sinceVersion` 2.1.3-beta.40)
  and the Settings row that says the same, both reading and writing `statusPins`. An
  upgrader already holds `{'*': true}` from this PR's migration, so the step asks every
  upgrader once (their pins stay until they answer) and shows a new install the page with
  Hidden chosen; it cannot tell an upgrader who has not chosen from one who has.
- A group's pin is per id, so a provider added later has no pin of its own and follows
  `'*'`.
