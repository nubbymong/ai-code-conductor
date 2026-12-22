## 2026-12-22 -- One right click in a Codex session does one thing (#854)

- Codex copies its own selection on a right press from 0.156.0 (the selection
  is drawn in reverse video) and pastes with nothing selected from 0.158.0, on
  Windows and Linux, never over SSH. The app opened its menu on the same click.
- The package says it (`rightPress` in the descriptor); one rule in
  `terminalInput.ts` reads it for any assistant: where it does both and drew
  nothing selected at the press, the click is left to it; otherwise the menu
  opens unless the press showed a sign of a copy (a clipboard write, OSC 52, or
  a highlight taken off text that did not change). With something drawn
  selected, no click ends with nobody doing anything. Where the click is left to
  Codex and it shows a list, a popup or an approval, or its own
  `right_click_paste` setting is off, a plain right click may do nothing, and
  Shift and right click still opens the menu. The clipboard is never read, and
  nothing written to it is decoded. No name check; plain shells and Claude Code
  as before.
- Whose click it was is settled at the right mousedown (the context menu comes
  at the release on Windows), and the wait for a sign is bounded by the clock.
- A real-Codex step in `codex-conformance` (pinned leg, each OS, the newest
  supported version) checks the signs, on a selection in the composer and one in
  the conversation: `tests/integration/codex-right-press.test.ts`. Not seen
  anywhere: a paste on Linux (declared from Codex's source; the runner has no
  clipboard). The end-to-end check's fake Codex does not react to the mouse, so
  it does not show that the press reached the program.
- The version is the one the app knows for the run: a tab restored or resumed
  when the app opened has none, so it counts as a program that only copies. An
  empty right click in such a tab may still paste and open the menu, until the
  tab is restarted.
- Until the app takes a clipboard write from another machine, a copy Codex makes
  there does not arrive here: a known issue with Shift and drag as the way.
- Left for later PRs of the plan: what Codex's own review found in the merged
  beta.42 work; a copy made on another machine reaching this computer's
  clipboard (with its ADR and adversarial pass); Needs you for
  request_user_input (#855) and background tasks on screen for Codex (#857).
