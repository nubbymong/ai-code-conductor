## 2026-12-20 -- every limit says its age, and a tab draws its own windows (PARI42 pull request 2, 2.1.3-beta.42)

**What was wrong.** A limit drawn on the footer, a session's strip or the Accounts page did not say how old its
figure was. A window kept from an older reading (the one limit by model that only an older open session reported)
came back with the newer session's time. A figure read hours ago reached a tab on another machine with no time on
it, so it posed as current. A window past its reset drew a bare `--%`. A tab through the session helper drew the
saved reading of its account in place of its own two windows, also when the reading was another account's or older
than they were, and a local tab drew the windows its status line script read hours before in place of the live ones.
The machine's kept status, which its holder sends again when a start attaches to a kept session or a link comes back,
was filed as this account's reading and drawn as current.

**What changed.**
- Each window carries its own time all the way, by one rule stated once (`withWindowTime`, shared/usage-labels.ts): a
  window keeps the time or the mark of its own; the time of the whole status goes only to a window that has none; with
  no time at all it says its time is not known and never borrows another's. The builders put each limit's own time on
  its windows (`readingToBuckets`, providers/codex/rate-limits.ts: a reading is as old as its oldest limit, but a
  window is as old as its own limit, so a limit read just now beside one read yesterday is not drawn as old as it);
  the session's own two figures take the time of the limit they come from (`withAllowance`), the subscription stamps
  the windows it stores as they come (a later status's time is never laid over an earlier one's), and
  `openSessionFigure` (account-usage.ts), `mergeReadings`, `usageViewOf` (remote-tab-usage.ts) and `withKeptRead`
  read the same function. The status's own `rateLimitsAt` is the last resort. The Accounts page maps the same readings,
  and one rule serves a Claude Code and a Codex account, asked by field and never by provider: its Usage heading
  shows the time of the newest window of the reading (`headingTimeOf`, UsageCell.tsx), and a line says its own age
  only when its own time is older than that. So a reading all of one age says it once, in the heading, and no line
  repeats it (one limit read 20 hours ago: "Last reading 20 h ago" and no age on its line; a live reading 30 minutes
  old: no age on any line); with a limit read 20 hours ago and another just now the heading is the newer time, "20h
  old" stands on the first limit's lines and nothing on the second's. That time is worked out once for an account
  (`headingAtOf`, UsageCell.tsx) and every text of the heading reads it: its words, its hover (`readingLine` for
  Codex, `inSessionLine`, `estimateLine` and "Updated" for Claude Code, each given the time) and the age a line says
  against it, so the hover never says another age than the heading beside it, live or last seen. The account's
  freshness (its order, the stale judgement, the card) keeps the reading's own time exactly as before (`lastReadingAt`).
- `windowShown(window, now)` (shared/usage-labels.ts) is the one rule of what a window shows: the figure alone while it
  is under 10 minutes old, the figure with its age (`3h old`), the figure muted with no age when its time is not known
  (`UsageBucket.timeUnknown`), `Not read` past its reset, or the waiting look. `WindowMeter` draws it on the strip, the
  footer and (through `windowOldAge`) a line of the Accounts page that is older than its heading. The pending and no-reading looks lost their
  `--%`; a test searches the renderer for it. The strip and the footer draw again once a minute (`useRenderEvery`)
  while they show a limit with a time, and start no timer when they show none. A status the subscription receives is
  stamped with the time its reading was made where it says so (`rateLimitsAt`, by the field and not by the provider),
  else with the time it came, for each window that has none; main's mark `windowsTimeUnknown` (never taken from a
  host) says the time is not known. Extra usage follows the same rule with its own time (`rateLimitExtraAt`, main's
  alone too): the strip says its age beside the amount, and the footer's pill hover and dots carry the age of an old
  figure. At an equal percent of one window the footer takes the reading with a known time, then the newest.
- `windowsDrawn(own, readings, now)` (usage/reset-agreement.ts, pure) is what a tab draws: a reading the own windows
  contradict is another account's and nothing of it is drawn (its limits by model and its extra usage included); the
  same window in two places draws the higher percent, then the one whose time is known, then the newest; another window
  or one past its reset draws the one that resets later, and a window with no readable reset gives way. No step
  compares the clocks of two computers. A helper tab joins it in `helperAccountFields` and a local status in
  `deliverStatus`, for the windows whose keys are in both (a live window the read does not have is drawn too); a
  provider whose limits have other keys is drawn as it came, by key and not by name (no name check was added; the count
  of the ratchet did not rise). A local session keeps the last read its status line script made, with the time its
  status came (`withKeptRead`: the read is held under the release table's `keptRead` row and let go when the tab's run
  ends, so a Restart or a Switch account draws nothing of the earlier account's), so a status that carries its own
  figures and no read draws them over it and the limit by model says how old it is; a read the live figures contradict
  loses its extra usage with the rest. The session's own windows stand first, the 5-hour before the weekly, then the
  read's others in their order.
  What is filed did not change.
- D9 (helper-status.ts): every window of a start is held back until the start's kind is known. A launch's first status
  is released, drawn with its time and filed; an attach's kept status stays held, muted and filed nowhere, until a
  status with other windows comes, also for a tab whose account read was refused (a bare record) and after the earlier
  account's windows have passed. After a link that came back (a new connection of the same start) the first status the
  tab has not had is the one its holder kept while the link was down: `RemoteSignals` tells `relinked` just before it,
  and it is held whatever its windows are, a launch on another account whose first windows have not come included (a
  kept status with a seq already seen is dropped, nothing is held). Windows
  held back still let the account's reading be read again once it is due. The earlier account's windows replayed at a
  start on another account stay neither drawn nor filed, and a launch does not let go of them; when that replay is the
  frame a link's return was told for, the link's mark goes with it, so the new account's first status is judged by its
  start's kind again (a launch's own is drawn and filed).
- The feature map's count of `RateLimitBar.tsx` went from 7 to 6 (the two `--%` spans left, one text span stayed).

**What was not run here.** The one end-to-end spec that builds the meters' markup by hand
(`tests/e2e/session-strip-1280.spec.ts`) has one more shape whose meters carry an age, checked inside the working-meters
test, and could not be run on this PC (it runs in the Snap end-to-end job). Its waiting meters keep the `--%` of the
release smoke's row: that row is the calibration of the controls' width, and a first try with the new markup moved that
width and dropped the cost of two working rows in the Snap job. No machine was
reached. No live check of a real tab was made.

**ADR-009 note.** This pull request touches none of the paths that need the pass: no IPC channel or preload, no
Conductor tool server, no PTY argument, no credential code, no updater, no `webPreferences`, no runtime dependency. It
reads text from a host only through the existing sanitiser, which now also drops `windowsTimeUnknown` and `rateLimitExtraAt`. What the round
before stable should attack: a figure under the wrong account (every path to `fileLiveReading`: a frame after an
attach, a frame whose windows contradict the held reading, two accounts whose windows reset at the same minute, a
machine whose clock is hours off; the own two may be drawn, never filed) and a figure that poses as current (a window
past its reset, one merged from another session with no time of its own, one whose time lies in the future, which
`windowShown` counts as now; the LAST delivery and an idle tab an hour later).

**Left for later.** Pull request 3 (the list of remote places), 4 (its own conversation), 5 (who is signed in there, which
waits for this one), 6, 7, 8 (the machine's own saved figure, which uses these two rules) and 9. A tab whose start's kind
is never told (a start with no machine id) holds its windows muted for ever: the tab's signals tell the kind whenever the
machine is known, which is every tab through the session helper in the app. The Accounts page's pie still says
`No reading since reset`; only the footer and the strip say `Not read`.
