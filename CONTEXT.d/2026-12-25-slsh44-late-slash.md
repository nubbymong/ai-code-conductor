## 2026-12-25 -- a prompt button on Codex, when Codex is slow to draw what the app types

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
that "/"; a Backspace in an empty composer does nothing. Ctrl+U takes the line
from its start to the cursor, and at a line's start takes the line break before
it.

Change.

- A "/" not shown in time gets its one Backspace behind it, seen or not, unless
  a question is up or the user pressed a key. The text then goes again by the
  same rule.
- Where the user pressed a key and the composer reads empty, the tab is told the
  text was not sent. Before, the app typed it again. A key of the user's ends
  this the same way whether or not a Backspace already stands there.
- A press that ends unsent takes its own text back, also where the composer does
  not show it yet: the take-back key goes behind the text. Not where a question
  is up, the user pressed a key, or a running turn gives that key another
  meaning. A text of several lines gets the key a counted number of times, only
  where the composer holds nothing but that text.
- The take-back waits while Codex is still drawing or removing that text.
- The log says "taken back" only where the key went and the composer read clear
  after it.
- Tests: the unit tests' composer draws the "/" and the text late, in pieces or
  never. The real CLI check (fact F6) reads the screen 900 ms late at a ready
  prompt and in a held turn, and once reads nothing new past the wait for the
  "/".

Not changed: a text that Codex draws later than the app waits for it is not
sent. It is taken back, and the tab says so.

## Lines for the beta.44 entry

- What is new: "A prompt button no longer puts /model in front of your text when
  Codex is slow."
- Feature Guide and Ask Conductor: no line. Nothing they say becomes untrue.
- Tips, README: no line needed.
