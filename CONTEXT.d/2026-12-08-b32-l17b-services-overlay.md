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
  by one collector, made on the first ask and run in the background from then. Shared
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

- The overlay reads every 10 s while open and the machines once an opening; the view it
  opens in is the last one chosen this run (in memory, not saved).
- Actions the app has no call for are not drawn: no "Open machine" (no event reaches the
  Machines page from here), no "Relaunch" for the MCP server (no relaunch call; its menu
  shows Restart, not allowed, "Restarts with the app"). "Reconnect" is Check (the
  machine's own check); This computer's action is Check (the helper's self-test).
- The started line has no reason: the holder is not told why it started (L17.1).
- A holder with no open connection (a kept session no tab holds now) is not counted.
- The menu stands beside the dialog, not in it, so the panel stays one occlusion layer.

### For #320's pre-stable round (no adversarial pass in this beta)

- A18 (L17b) Numbers from another machine: the app takes only the holder's report, on a connection it opened and that acked `health`; each field is checked against the contract's bounds and a report out of any bound is dropped whole, so a holder can make the overlay show wrong figures within the bounds but no text, markup or oversized value; the version is passed on as three numbers of at most six digits, never as the string.
- A19 (L17b) What reaches the window: a machine by its device id and typed figures only; the one machine text drawn is its name, from the app's own record (the user's name, else the host name read at Add, else the saved config's name), on one line, control and format characters removed, at most 64 characters.
- A20 (L17b) Load: at most one ask in flight per holder, once a minute closed and once every 10 s open, each with a 3 s timeout; the background timer keeps no process alive; the event list holds at most 50 entries; the new channel takes one boolean and changes nothing.
