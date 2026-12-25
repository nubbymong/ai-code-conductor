## 2026-12-25 -- a prompt button's text reaches Codex when Codex draws the app's "/" late

A run of the built app on a busy machine (Windows, Codex 0.180.0) pressed a
prompt button on a Codex tab and was left with "/model" and the button's text in
the composer, unsent, and every later press refused.

Cause. The app types "/" first and waits to see it. Where it was not shown in
time, an empty composer was read as the "/" already gone, so no Backspace was
sent and the app began again. The "/" was only late: Codex took it, opened its
command list, and the app's second "/" picked the list's first command.

Read in Codex's source, at rust-v0.180.0 and rust-v0.153.4: keys are handled in
the order they come; a lone first character held by the paste burst check is put
in before any other key is applied, so a Backspace written behind a "/" removes
that "/"; a Backspace in an empty composer does nothing.

Change.

- A "/" not shown in time gets its one Backspace behind it, seen or not, unless
  a question is up or the user pressed a key. The text then goes again by the
  same rule.
- One thing differs from before beside that: where the user pressed a key and
  the composer reads empty, the tab is now told the text was not sent. Before,
  the app typed it again.
- The log says "taken back" only where that Backspace went and the composer read
  clear after it.
- Tests: the unit tests' composer draws the "/" late or never. The real CLI check
  (fact F6) reads the screen 900 ms late at a ready prompt and in a held turn,
  and once reads nothing new past the wait for the "/".

Not changed, seen in the same side-by-side run under load: a text that Codex
itself draws later than the app waits for it can be left, whole or in part, at
the prompt, and later presses then say there is text at the prompt. That is the
take-back of the text, not of the "/".

## Lines for the beta.44 entry

- What is new: "A prompt button sends its text to Codex whole, also when the
  computer is very busy." This covers the "/" only, not the late text above.
- Feature Guide and Ask Conductor: no line. Nothing they say becomes untrue.
- Tips, README: no line needed.
