## 2026-12-23 -- GOAL43: the app types unless something is in the way (#880, #881)

A goal's mark beside Codex's footer made the whole screen "not readable", so
every pick, command and broadcast was refused. The rule is turned round: the
app types unless a question or a list is open, or the user's own unsent text is
at the prompt. Claude Code tabs follow the same rule. After a paste the app is
silent unless it knows the picture did not arrive. Codex's Persistent mode has
an on and off at the end of the Effort menu and goes back to the level before.
ADR-053 has the rule.

Proof: unit tests; and real Codex 0.179.0 cases in the conformance suite (a
goal at work, paused, resumed and cleared; Persistent on, off, after a resume
and with /goal; a conversation opened with /resume, wide and narrow).

Left open:
- A tab on another machine, after the app starts again with the mode on: its
  status carries only the latest effort, so turning the mode off uses the saved
  tab's level, else Codex's own choice. The helper was not changed.
- A goal "finished" or "stalled" is not reached by a run with no sign-in.
- The one adversarial pass over the release candidate (ADR-009) takes this
  change: what the app now types into, on both assistants.
