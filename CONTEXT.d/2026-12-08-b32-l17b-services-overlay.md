## 2026-12-08 -- beta.32 lane L17b step L17.2: the app reads the helpers' reports; the Services overlay rebuilt (planning #552)

Plan v3.3, lane L17, step L17.2 (the app's side; L17.1 gave the holder its `health.read`,
helper 0.3.0). Built from the approved Services mockup v3 (canvas 3a630ec365a28249cda4d8c6,
review R3; R1's flat pill and R2's "less grey" carried: colour on states, charts and times).
Base d8145b32c. The owner's direction for #552: the helpers report their usage and health
to the app, shown in an uplifted overlay with a Simple and an Advanced view, local and
remote helpers told apart.

### What changed

- `src/main/helper-health.ts` (new): the collector. It asks each holder the app has a
  connection to now, on that connection, and keeps each holder's last report and the time
  it was read. At most one ask in flight per holder; each holder at most once a minute
  while the overlay is closed, once every 10 s while it is open (the overlay counts as open
  for 15 s after its last read); an ask with no answer in 3 s is no report, and a late
  answer is not taken. A holder that did not ack `health` (before 0.3.0) is never asked
  and reads as "No report", as a silent one does; neither is an error. Every field is read
  against the contract's bounds (`readHealthReport`: the exact field set, whole numbers
  within their bounds, CPU at most 1,000,000, history arrays of equal length at most 30,
  the version at most 64 characters with no control or format character, the message at
  most 4096 bytes); a report out of any bound is dropped whole. A machine's figures are
  its holders' summed (CPU, memory, each history slot), its uptime and start the longest
  holder's, its errors the change since the last report read of each holder (the whole
  count at the first read; a lower count is another holder, read whole).
- `src/main/session-helper/connection.ts` (additive): the connection acks `health` when a
  holder offers it, keeps the machine's device id it was opened for, lists the open
  connections (`openHolderLinks`), and `readHealth()` asks on it (refused, without a
  write, when `health` was not acked). `src/main/remote-helper/session.ts`: one line, the
  machine's device id passed to the connection. These two files are outside the lane's
  list; asking "on the existing connection" needs them, and nothing in them is removed.
- One channel, added: `serviceHealth:helpers` (`IPC.HELPER_HEALTH_GET`), in
  `src/shared/ipc-channels.ts`, `src/preload/index.ts` and
  `src/renderer/types/electron.d.ts`; answered in `src/main/ipc/service-health-handlers.ts`
  by one collector, made when the handlers are registered at app start and asking in the
  background from then (once a minute per holder while the overlay is closed). Shared
  types added in `src/shared/service-health.ts`: `HelperHealthMachine`,
  `HelperHealthEvent`, `HelperHealthSnapshot` and the cadence constants.
- `src/renderer/components/ConductorServicesPanel.tsx` (rebuilt) and
  `src/renderer/components/services/` (new: `servicesModel.ts`, `ServicesParts.tsx`,
  `servicesCss.ts`). Simple by default: one line per service of the app, one card per
  machine's session helper (This computer, then each added machine by its own name), each
  a state word and at most one short action. Advanced: every item open (a service's
  counters; a helper's half hour of CPU and memory, Up, Errors, Report and the started
  line), and a second column with PTY integrity, the Watchdog's list and the event log.
  A click opens one item; in Advanced the log shows that item's lines alone. Reason lines
  use D57's words (`machine-reason-words.ts`). Transitions only, by L1's motion rule, and
  none under reduced motion.
- Tests: `tests/unit/main/helper-health.test.ts` (new),
  `tests/unit/main/session-helper-connection-health.test.ts` (new),
  `tests/unit/renderer/services-overlay.test.tsx` (new),
  `tests/unit/renderer/conductor-services-panel.test.tsx` (rewritten for v3),
  `tests/unit/services/service-health-handlers.test.ts` (the channel). The live device
  test reads a real holder's report on a tab's own connection; the real-app run (step S1
  of `tests/e2e/remote-app-machine.spec.ts`) opens the overlay over a machine whose helper
  holds a tab and photographs Simple and Advanced into the run's readings.

### Decisions taken inside the lane

- The view it opens in is the last one chosen this run (in memory, not saved: saving it
  needs a settings field, outside this lane's files). Round F5 since saves it
  (`servicesView`), so the overlay opens in the view chosen last across runs
  (2026-12-09-b32-f5n-followups.md).
- The MCP server's "Relaunch" is not drawn: there is no relaunch call, and its menu shows
  Restart, not allowed, "Restarts with the app", as v3's menu does.
- The started line has no reason: the holder is not told why it started (L17.1).
- A holder with no open connection (a kept session no tab holds now) is not counted.
- The menu stands beside the dialog, not in it, so the panel stays one occlusion layer.

### For #320's pre-stable round (no adversarial pass in this beta)

- A18 (L17b) Numbers from another machine: the app takes only the holder's report, on a connection it opened and that acked `health`; each field is checked against the contract's bounds and a report out of any bound is dropped whole, so a holder can make the overlay show wrong figures within the bounds but no text, markup or oversized value; the version is passed on as three numbers of at most six digits, never as the string.
- A19 (L17b) What reaches the window: from the collector, a machine by its device id and typed figures only (numbers, the version as three numbers, event kinds). The overlay also draws text that came from machine records, each as data on one line through `reasonDataText` (control and format characters removed, bounded): the machine's name from the app's own record (the user's name, else the host name read at Check, else the saved config's name; at most 64 characters), the record's OS, architecture and helper version, the last Check's data, and This computer's system name, architecture and helper version from its status.
- A20 (L17b) Load: at most one ask in flight per holder, once a minute closed and once every 10 s open (also across a dropped and restored connection to the same holder), each with a 3 s timeout; the background timer keeps no process alive; the event list holds at most 50 entries; past a connection only a gone holder's last report, error count and ask time (30 minutes, at most 256) and, for each machine, its last link time and the time a tab gave up its link there (each at most 256 machines) are kept (the report and the given-up time came with review round 2, 2026-12-09-b32-l17bn-recheck-fixes.md). The new channel takes two booleans and changes nothing. Like its two siblings (`serviceHealth:get`, `serviceHealth:restart`) it is not gated to the app window's top frame (`trusted-sender.ts` appWindowSender), so any frame with the preload could read the figures and keep the 10 s cadence going; it stays bounded and answers numbers only. Gating all three needs the window getter passed at registration (`src/main/index.ts`), outside this lane.

### Review round 1 (independent Opus review)

- A machine whose holders answer in part (the normal state after an update: re-attached
  tabs keep the old helper, new tabs get 0.3.0) counts every holder as its session and
  marks the figures with how many gave no report ("4 no report"); Copy report carries it.
- The card's figures are separate parts with an unseen separator between them, so their
  text and a screen reader read "2 sessions, 0.3% CPU, 4 MB, reachable".
- A holder whose connection drops and comes back (same session, same start) keeps its
  error count and its last ask: Errors shows the change, and it is not asked sooner than
  its cadence.
- The states follow the live reads: This computer from the Session helper row main pushes
  at each change (the status adds the reason, the system and the version); the status read
  with every overlay read and the machines' list every third (each of its reads checks the
  bundled helpers' files); a machine whose tabs go through its helper but have no link to
  it reads "reconnecting" for 2 minutes, then "unreachable" with "Last seen <time>" and
  Reconnect, never "reachable". (Round 2 changed what the 2 minutes count from: the latest of
  the last link or answer and when the overlay first read the tabs with no link, never main's
  start, and "Last seen" never prints main's start; see 2026-12-09-b32-l17bn-recheck-fixes.md.)
- v3's actions: while a card needs you its action and the menu's first item are v3's verbs,
  Start (This computer: the self-test, which brings a failed helper back) and Reconnect (a
  machine: its Check, which reaches it again); otherwise Check now. Open machine is drawn
  when the app gives the overlay a way to open the Machines page (`onOpenMachine`), never
  as an item that does nothing: wiring it is one prop through `TitleBar.tsx` from the app
  root's machine focus, outside this lane's files. Round F5 wired it
  (2026-12-09-b32-f5n-followups.md).
- The overlay's first read answers the figures held at once (`helpers(true, false)`), then
  a read that waits for the asks; it reads a little past every 10 s (10.5 s), so each read
  finds each holder due while main's bound of one ask every 10 s holds exactly.
- Removed: an unused field of the collector's holder state, `restartOf`'s Session helper
  branch (that row is a card, never a row), and a reason computed for the off state that
  no fold showed.
