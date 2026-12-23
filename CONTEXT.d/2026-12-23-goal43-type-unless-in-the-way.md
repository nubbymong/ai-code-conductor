## 2026-12-23 -- GOAL43: the app types unless something is in the way (#880, #881)

A goal's mark beside Codex's footer made the whole screen "not readable", so
every pick, command and broadcast was refused. The rule is turned round: the
app types unless a question or a list is open, or the user's own unsent text is
at the prompt. A turn that runs is no reason: prompt buttons, broadcasts, Snap
and the status line's picks go into it, on both assistants. On Windows a text
holding a digit, a tab or a line break goes in too from Codex 0.174.0, which
holds back a question as it holds back an approval; an older one, or a run whose
version the app does not know, still waits for the turn to end. A
goal tab whose prompt is read and shows no question answers none, so an answered
Needs you mark may clear; Codex's own report that it is asking stays above the
screen. A session a broadcast missed says so in its own tab, with Send again for
it alone. Claude Code tabs follow the same rule. After a paste the app is silent
unless it knows the picture did not arrive. Codex's Persistent mode has
an on and off at the end of the Effort menu and goes back to the level before.
ADR-053 has the rule.

Changelog line for 2.1.3-beta.43: "On Windows, text with digits, tabs or line
breaks now goes into a working Codex session (Codex 0.174.0 and later), as it
does on macOS and Linux."

Tests: unit tests. The conformance suite has real Codex 0.179.0 cases (a goal
set, paused, resumed, reopened and cleared, with a broadcast into its running
turn; Persistent on, off, after a resume and with a goal; a conversation opened
with /resume, wide and narrow; what one way of typing costs at an idle prompt).
They run in CI and count as proof once green there.

Left open:
- A tab on another machine, after the app starts again with the mode on: its
  status carries only the latest effort, so turning the mode off uses the saved
  tab's level, else Codex's own choice. The helper was not changed.
- A goal "finished" or "stalled" is not reached by a run with no sign-in.
- The one adversarial pass over the release candidate (ADR-009) takes this
  change: what the app now types into, on both assistants.

Later the same day, after a check and the run-anyway lane's merge:
- A half-drawn dim placeholder is no reading. A narrow pane's shorter queue hint is the
  queue hint. Every spinner frame within 300 ms of a resting title is one leftover (#859).
- A canvas note waits while auto mode's "Run anyway?" box stands (#882): the box leaves
  the prompt free, so the note's Enter ended the question. Its waiting word is kept per note.
