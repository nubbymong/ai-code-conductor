## 2026-12-01 -- beta.25 phase 6: three small helper-tab defects (aicc_planning#484)

Plan 2.1.3-beta.25 phase 6. All three are on the session helper path only;
nothing was added to the old SSH path. #442 (named helper copies) shipped in
beta.24 and was not touched.

- **Restart of a helper tab whose Connection is SSH keeps its conversation.**
  Such a tab's holder has the away clock, so a Restart ends it and launches
  again; the launch had no `--continue`. Main now remembers (until the tab is
  closed) a tab with the away clock whose terminal attached this run, at its
  kill or its own exit (`clockShown`, remote-helper/index.ts), and its next
  start resumes the conversation, as a usual SSH tab's Restart does once its
  Claude ran. A first start that failed, or a closed tab opened again, starts
  fresh.
- **A tab that re-attaches to a kept session takes pictures again.** An attach
  runs no `files` exec, so it never knew whether the clipboard stand-in that
  session's own launch wrote was there. A new fixed script, `standin`, reads
  it (writes nothing) when this start's launch asks for the stand-in on a
  Linux host; `clip ok` makes image paste available. Left as known issues: an
  attach whose account does not read as signed in there (no key is read on
  that path), and a session started before 2.1.3-beta.21. The read stays on
  the attach's way (one more ssh connection before the terminal is shown),
  so the paste route sees a settled answer from the first moment; it is
  bounded by `STANDIN_READ_MS` (10 s, just over ssh's 8 s ConnectTimeout),
  not the 60 s of other execs. A host that stalls past it leaves image paste
  not available in that tab, logged as "no answer".
- **A canvas note sent as an SSH Persistent tab closes, restarts or quits is
  sent.** The note's Enter goes as its own write about 0.3 s after its line.
  It is now owed to the session (`RemoteHelperPty.owedWrite`, read off the
  run by session-input's `owedWrite`): a kept tab killed in that gap lets go
  of its holder only once the Enter went (at most `OWED_WRITE_WAIT_MS`, 3 s),
  its exit and the tab's next start wait for it, and the marker chain does
  not tell the canvas "not sent" while that Enter still goes. The let-go
  waits only while the tab's link is up and its program runs
  (`HelperPty.isAttached`); an Enter that comes due with the link down or
  the program gone answers false, so the canvas is told "not sent" once
  instead of being left believing it went. The app update path does not
  wait for it (it exits once the installer starts); a note in that
  sub-second window can still be left at the prompt.

Each fix removed or narrowed its known-issues entry in
`src/shared/app-knowledge.ts`. Real-sh coverage of `standin` is in the CI-only
`clip-stand-in-sh.test.ts`, and `tests/live/remote-helper-device.live.ts`
(CI's remote-helper-e2e) now asserts that the until-ended tab's launch wrote
the stand-in and its re-attach read it back over a real sshd. The live
checks on a Linux test host in plan block 6.2 are for the beta's smoke.
