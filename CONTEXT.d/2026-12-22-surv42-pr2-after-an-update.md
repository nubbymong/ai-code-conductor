## 2026-12-22 -- What a session kept through the update to beta.42 says afterwards (#871, second part)

- A Codex session whose kept record names no run start (an earlier version wrote
  it) tells its tab at the take-over that its mode is not known, rather than
  leaving the pill to read as it was started. Default picked then restarts as
  Standard. The pill's hover says `Not known yet. A restart shows it`.
- A session this app did not start (taken over after an update or a crash, or
  attached to on another machine) has its screen read for a question, for every
  assistant that reads its screen. It raises Needs you once, the screen alone
  ends it, a hook event that tells of the same question stands in its place, and
  a screen that says nothing is read a few times and then left alone. One door
  (`watchKeptScreen`, question-watch.ts), asked by the local take-over
  (launch-bindings.ts) and by the start of a tab on another machine that
  attached (remote-helper/signals.ts, which both attach places go through).
- beta.41's shapes are held as fixtures (`tests/fixtures/update-from-beta41/`):
  two kept records, the saved tabs file, a Codex launch's hook file without its
  token, and three status payloads of helper 0.4.0. They were written from
  beta.41's code at its tag. The words a holder that takes no picture gets were
  already held (mac-paste-tab and linux-picture-tab tests).
- ADR-009: this part changes no preload, IPC handler, tool server, launch
  argument, credential or updater code. The adversarial pass is held to the one
  round before stable; none was run here.
- Left for the other part of #871: the proof on a runner that a running session
  lives through the update, and replacing the fixtures with beta.41's own bytes
  from that run. Not proven here: a real Linux machine or Mac, a turn at work
  during the update.
