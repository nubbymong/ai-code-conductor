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
- Each window carries its own time all the way: `openSessionFigure` (account-usage.ts) keeps the older session's time
  on a window only it has, and `usageViewOf` (remote-tab-usage.ts) gives every window the figure's time.
- `windowShown(window, now)` (shared/usage-labels.ts) is the one rule of what a window shows: the figure alone while it
  is under 10 minutes old, the figure with its age (`3h old`), the figure muted with no age when its time is not known
  (`UsageBucket.timeUnknown`), `Not read` past its reset, or the waiting look. `WindowMeter` draws it on the strip, the
  footer and (through `windowOldAge`) each line of the Accounts page. The pending and no-reading looks lost their
  `--%`; a test searches the renderer for it. The strip and the footer draw again once a minute (`useRenderEvery`)
  while they show a limit with a time, and start no timer when they show none. A status the subscription receives is
  stamped with the time it came for each window that has none; main's mark `windowsTimeUnknown` (never taken from a
  host) says the time is not known.
- `windowsDrawn(own, readings, now)` (usage/reset-agreement.ts, pure) is what a tab draws: a reading the own windows
  contradict is another account's and nothing of it is drawn (its limits by model and its extra usage included); the
  same window in two places draws the higher percent, then the one whose time is known, then the newest; another window
  or one past its reset draws the one that resets later, and a window with no readable reset gives way. No step
  compares the clocks of two computers. A helper tab joins it in `helperAccountFields` and a local status in
  `deliverStatus`, for the windows whose keys are in both; a provider whose limits have other keys is drawn as it came,
  by key and not by name (no name check was added; the count of the ratchet did not rise). What is filed did not change.
- D9 (helper-status.ts): every window of a start is held back until the start's kind is known. A launch's first status
  is released, drawn with its time and filed; an attach's kept status, and a status replayed after a link that came back
  (a new connection of the same start; `RemoteSignals` tells it as `relinked`), stays held, muted and filed nowhere,
  until a status with other windows comes. The earlier account's windows replayed at a start on another account stay
  neither drawn nor filed, and a launch does not let go of them.
- The feature map's count of `RateLimitBar.tsx` went from 7 to 6 (the two `--%` spans left, one text span stayed).

**What was not run here.** The one end-to-end spec that builds the waiting meter's markup by hand
(`tests/e2e/session-strip-1280.spec.ts`) was changed to the new markup and could not be run on this PC. No machine was
reached. No live check of a real tab was made.

**ADR-009 note.** This pull request touches none of the paths that need the pass: no IPC channel or preload, no
Conductor tool server, no PTY argument, no credential code, no updater, no `webPreferences`, no runtime dependency. It
reads text from a host only through the existing sanitiser, which now also drops `windowsTimeUnknown`. What the round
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
