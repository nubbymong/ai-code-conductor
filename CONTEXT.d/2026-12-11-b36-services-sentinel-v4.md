## 2026-12-11 -- beta.36 lane SVB, PR 1: usage on click in the Services overlay (Services and Sentinel v4)

Lane SVB (branch feat/b36-services-sentinel-v4, base a8cad29fa). The owner
approved the Services and Sentinel mockup v4 with no notes ("Approved v1,
canvas 2db7e0ab91292cecba6c3577", 2026-12-11). This is PR 1 of the brief: the
Services usage reads (parts 1, 2 and 3) and their share of the user-facing
surfaces (part 6). PR 2, the Sentinel panel in the Services place and format
(parts 4 and 5), is the next lane's. The decision is ADR-037.

### What was built

- **Helper 0.4.0, capability `usage`** (helper/src/usage.rs): offered last
  in the holder hello, asked for in the ack. `usage.read {t, id}` is answered
  by `usage.report {t, re, at, own: {cpu_us, rss}, session: {cpu_us, rss,
  procs}}`, measured only when asked (no timer, no state between reads).
  Windows reads the session's job accounting; Linux walks /proc for the
  session's process session; macOS lists pids and reads each one's task
  info. At most 512 bytes (194 at the largest figures), numbers only, the
  walk capped at 256 processes and 32768 entries. A figure the system did
  not give is null. Frozen in docs/remote/helper-protocol.md section 15 and
  helper/fixtures (frames.json, limits.json, hello.json).
- **Main** (src/main/services/app-usage.ts, src/main/helper-usage.ts): the
  app's own read (getAppMetrics twice, 400 ms apart: main = Browser and
  Utility, window = Tab, GPU) and a machine's read (every usage-acked holder
  link of that machine, all at once, twice, 400 ms apart, under one 3 s
  deadline). Two invoke-only channels, serviceHealth:appUsage and
  serviceHealth:machineUsage (one string, capped at 128 in preload and
  checked again in main). HolderConnection acks `usage` and gains
  readUsage(), refused on a link that did not ack it.
- **Renderer** (ConductorServicesPanel.tsx, services/UsageBlock.tsx,
  services/useUsageRead.ts, servicesModel.ts, ServicesParts.tsx,
  servicesCss.ts): in Advanced, the App head's chevron (its whole line) and
  one after each machine card's name; one read per open, figures and time
  together; a card's stats line led by Helper; the sections scroll under the
  head with a fade at the foot; v3's pixel fixes (panel 8 px under the title
  bar, the state pill's own wrapper, the note's ellipsis).
- **Surfaces:** changelog 2.1.3-beta.36 (and CHANGELOG.md), the Feature
  Guide's Services entry and two known issues (a pre-0.4.0 helper's dashes;
  the console host and setsid processes in no figure), the Services tip, the
  Settings training step, docs/USER_GUIDE.md. The Machines step's pointer
  (training-steps.ts, Services -> Session helpers) needed nothing.

### Decisions and deviations

- The report carries `re` (the read's id), as every other reply does, not
  the brief's `id`.
- A machine read asks one link per holder (session id and start time), a
  usage-acked link first, so a holder with two links is counted once.
- Main reports each session by the holder's session id; the renderer names
  it as the sidebar does (This computer: the held sessions' tab ids; a
  machine: each remote tab's helper id, the SHA-256 main makes, worked out in
  the window). A partner terminal reads as its tab's name and "terminal"; a
  holder no tab names reads Session.
- Owner-question defaults used: Q5 (a session with an older helper or no
  link is a line of dashes, totals add what answered, the chevron stays on,
  a known-issues entry); Q8 (the helper goes to 0.4.0); Q9 (the 10 s health
  ask is left as it is).
- Files outside the lane's list, each for a reason: the plain-Node import
  pin (tests/unit/remote-helper/no-electron-import.test.ts) lists the new
  module the live device check imports; the remote preview e2e
  (tests/e2e/remote-app-machine.spec.ts, S1) presses both chevrons over a
  real helper, the one e2e with real held sessions; the Snap e2e job's
  timeout test (tests/unit/scripts/snap-e2e-job.test.ts) counts the new
  spec's slots (76, 108 and 108 minutes).

### Security-sensitive touches (for the round before stable, planning #320)

Betas skip the ADR-009 pass; these are the touches that round must attack:

1. Two new IPC channels, serviceHealth:appUsage (no argument) and
   serviceHealth:machineUsage (one string: a machine key, capped and checked;
   an unknown key answers empty and sends nothing).
2. A new helper protocol capability, `usage`: a new request a connected app
   can make of a holder, refused unless acked, its report bounded and
   numbers only.
3. The helper's process walk: /proc reads on Linux, proc_listallpids and
   proc_pidinfo on macOS, job accounting and process memory on Windows (new
   unsafe FFI, each site with its SAFETY note, held by
   helper/tests/unsafe_notes.rs).

### Proof so far

- CI run 48834475458 (helper only, commit 23111d42f): every Helper leg green
  (Windows x64 and arm64, Linux x64 and arm64, macOS arm64 and x64 under
  Rosetta); each printed a real report before and after a grandchild
  (procs 1 then 2, session memory up).
- Unit: the helper-usage line pins, the main reads (grouping, two reads, the
  shared answer, no timer left, the deadline, an unknown key, the collector
  untouched, the preload's two functions), the renderer (services-usage).
