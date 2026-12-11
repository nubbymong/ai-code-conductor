# ADR-038: Usage is read only when asked, the app apart from its helpers

- Status: Accepted (the owner approved the Services and Sentinel mockup v4 on
  the Agent Canvas with no notes, "Approved v1, canvas
  2db7e0ab91292cecba6c3577", 2026-12-11; the asks behind it: "I was thikning
  in advanced mode perhaps yes but obviously only when clciked so its not
  slamming stats int he background - also would be good to sepaarte the main
  AICC app as well on this machine?" and, on review round 3, "IM really
  confused where do i see the app usage vs helper usage here?"). Built by
  lane SVB of 2.1.3-beta.36 (PR 1 of the brief: the helper, main and the
  Services overlay).
- Date: 2026-12-11
- Related: ADR-009 (adversarial review; tabled to the round before stable,
  #320), ADR-029 and ADR-030 (remote sessions run through one session helper
  on every machine), helper protocol section 15 (the frozen frames)

## Context

Up to 2.1.3-beta.35 the Services overlay showed CPU and memory only as each
session helper reported them on its own minute (the health report, from
helper 0.3.0): a machine's figure was its helper's own, added up over the
helpers there. Nothing showed what the app itself used, apart from its
helpers, and nothing showed what each session used. The owner asked for both
in Advanced, read only on a click, so that nothing gathers stats in the
background.

## Decision

1. **A read is one press.** The chevron on the App head, or after a machine
   card's name, asks once. The figures and the time they were read arrive
   together; closing drops them; opening again is a new read. Nothing
   re-arms it: no interval and no refresh while a block is open, in the
   renderer, in main or in the helper, which keeps no state between reads.
   A read's own timers (the 400 ms gap and the 3 s deadline) are cleared when
   it ends, so no timer outlives a read.
2. **CPU is a rate over a short window, read twice.** Each source is read at
   two points 400 ms apart, and CPU is the change in cumulative CPU time over
   the time between them, in hundredths of a percent of one core. Memory is
   the second point's resident memory. A process seen at only one point
   counts for memory, not CPU.
3. **The app is read by main, apart from its helpers.** `app.getAppMetrics()`
   gives the app's own processes: Browser and Utility are main (the main
   process and its services), Tab is the window, GPU is the GPU. Session
   helpers are not Electron processes and never appear there.
4. **A machine is read through the links the app already has.** Main asks
   every holder link of that machine that acked the new `usage` capability,
   one link per holder, the holders side by side: each is read, waits its own
   400 ms and is read again, all under one 3 s deadline, so a holder that does
   not answer is unread alone. The holder answers with its own figures
   and its session's (the process tree it launched: on Windows the job's
   accounting, on Linux and macOS the processes of the session's process
   session, capped at 256 and a 32768-entry walk). A figure the system did
   not give is null, never 0. The health collector and its 10 s ask are
   untouched.
5. **Capability, not version.** `usage` is offered last in the holder hello
   (helper 0.4.0) and asked for in the ack. A link that did not ack it is
   never sent `usage.read`; its sessions show as a line of dashes and the
   totals add only what answered.
6. **Names stay in the renderer.** Main reports each session by the holder's
   session id. The renderer names it as the sidebar does: on this computer
   through the held sessions' tab ids, on a machine by computing each remote
   tab's helper id the way main does (SHA-256, as remote-helper/session.ts).

## Consequences

- Reading usage costs nothing until a press, and one press costs two reads
  per holder of that machine (one link each), 400 ms apart, under 3 s.
- The Windows console host (conhost.exe) runs outside the job, and a process
  that called setsid runs outside the session on Linux and macOS; neither is
  in any figure (a known issue in the Feature Guide).
- A machine whose helpers are all older than 0.4.0 reads a Helper line of
  dashes and its sessions as dashes until they restart on 0.4.0.
- The report is at most 512 bytes of numbers only (194 at the largest
  figures), so it carries no name, path or command line off the machine.
