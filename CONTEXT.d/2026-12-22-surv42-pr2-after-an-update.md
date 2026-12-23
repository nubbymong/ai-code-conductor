## 2026-12-22 -- What a session kept through the update to beta.42 says afterwards (#871, second part)

- A Codex session whose kept record names no run start (an earlier version wrote
  it) tells its tab at the take-over that its mode is not known, rather than
  leaving the pill to read as it was started. Default picked then restarts as
  Standard. The pill's hover says `Not known yet. A restart shows it`.
- beta.41's shapes are held as fixtures (`tests/fixtures/update-from-beta41/`):
  two kept records, the saved tabs file, a Codex launch's hook file without its
  token, and three status payloads of helper 0.4.0. They were written from
  beta.41's code at its tag. The words a holder that takes no picture gets were
  already held (mac-paste-tab and linux-picture-tab tests).
- Left for the next beta: the lane's fourth change, that a question open during
  the update raises Needs you again. Its review found that a Codex tab at rest
  could then raise Needs you with no question on it. Until then the guide's
  known issues say to look at each tab once after the update.
- ADR-009: this part changes no preload, IPC handler, tool server, launch
  argument, credential or updater code. The adversarial pass is held to the one
  round before stable; none was run here.
- Left for the other part of #871: the proof on a runner that a running session
  lives through the update, and replacing the fixtures with beta.41's own bytes
  from that run. Not proven here: a real Linux machine or Mac, a turn at work
  during the update.
