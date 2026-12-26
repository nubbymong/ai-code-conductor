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
- The app waits while its text is still coming. Codex takes keys in as fast as
  the computer lets it (measured in the built app with one busy process a core:
  0.4 s a character on Windows 11, 0.9 s on Windows Server; with two a core 2 s
  on Windows 11). Each read that finds more of the text in the composer gives it
  15 s more (a typed space shows nothing, so a pause can be two keys long), no
  longer than five minutes from when the text first went: a stop for a box
  that never comes to rest. A key of the user's ends the longer wait.
- At a prompt at rest a "/" shown within 5 s is soon enough; the turn's shorter
  hold counts once a read shows a turn running. The hold before the Enter is as
  it was.
- After the Enter the composer gets 5 s to empty (it had 2 s), 15 s where its
  text was slow to come. A text not seen
  gone by then is answered as one that may have been sent, and is never typed
  again by itself.
- A long text that Codex draws as itself, taken in too slowly to be seen as one
  paste, is confirmed and sent.
- A Watchdog retry queued behind a text still coming is not dropped for the time
  it waited.
- Where a take-back went behind a text not drawn yet, the app looks on until that
  text has come and gone, or nothing of it has moved for 15 s, and only then
  types the next one. A question or a key of the user's ends the look.
- The same button pressed again while its text is still being typed is not sent
  a second time, unless another was pressed in between, which is on purpose.
- The app types on a fresh read of the screen only, at rest as in a turn.
- The log says "taken back" only where the key went and the composer read clear
  after it.
- Tests: the unit tests' composer draws the "/" and the text late, in pieces or
  never, and takes keys in at a set rate. The real CLI check (fact F6) reads
  the screen 900 ms late at a ready prompt and in a held turn, and once reads
  nothing new past the wait for the "/".

Not changed: a text not drawn in that time is not sent. It is taken back, and
the tab says so. A text taller than the composer cannot be confirmed on screen.

## Other surfaces

- What is new: "A prompt button sends its text to Codex whole, also when the
  computer is busy. When Codex is far too slow to take it in, the app takes the
  text back and says it was not sent." It is in the 2.1.3-beta.44 entry, under
  Fixed. Proven at one busy program a processor core; at two a core the text
  often does not go, and the app says so.
- Feature Guide and Ask Conductor: no line. Nothing they say becomes untrue.
- Tips, README: no line needed.
