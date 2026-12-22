## 2026-12-22 -- A copy made on another machine reaches this computer (#854)

- Every terminal takes a program's clipboard write (OSC 52) by one rule, ADR-069:
  text only, the "c" selection, 100,000 bytes, control characters out, the tab in
  front of a focused window, within 2 seconds of the user's own click, right
  press or copy key (Ctrl+C, or Codex's Ctrl+O) that the program there is given.
  A query is answered with nothing. A dropped write says Copy not taken, once, in
  a tab on another machine alone. Main writes, for the app's window only, after
  its own check of the text. A write counts as the sign of a right press's copy
  only once main wrote it. A plain right press counts, also where it opens the
  app's menu; any new press in the window ends the wait for a release.
- The threat model and ADR-032 are brought in line with ADR-069.
- The session helper starts a program on Linux and macOS with no SSH variable,
  so Codex there copied to that machine alone. Its remote launch now sets
  SSH_TTY (parity list entry N7). Claude Code and plain shells start as before.
- A take-over's replay carries no OSC 52.
- Proved by unit tests through the real TerminalView, and by the real Codex in
  CI told only what the app tells it there. NOT run: a copy end to end from a
  real other machine; a Linux helper session's stand-in Wayland display with
  Codex; tmux's own clipboard writes (an empty selection is refused); which
  Claude Code versions write OSC 52, and when.
- Known limits, said in Known issues: a typed copy command (/copy) on another
  machine is not taken; a program in a Terminal only tab there may not know it
  is reached over the network.
- Left for the other PRs of the plan: PR 2 (what Codex's review found in the
  merged work) and PR 4 (#855, #857). The adversarial pass is
  held to the round before stable.
- README, tips and the guided tour need nothing: no new page, panel or control.
