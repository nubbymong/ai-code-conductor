## 2026-12-24 -- Restart in a card's menu, a config that starts new each time, a question before a switch

Three things built for the beta.44 line, on top of the left panel change.

### What changed

- A session card's right-click menu has Restart, with the same warning as the
  status line's, opened beside the card. The tab on show stays where it is.
  Where nothing runs in the tab, Restart is greyed out and says Nothing is
  running; the status line's Restart of that tab still starts it. What a press
  of Restart puts together is one hook now (`hooks/useRestartInput.ts`) for both.
- A config can carry `alwaysNewConversation` (config editor, Session
  behaviour, New conversation each time). Every start of its tabs then begins a
  new conversation: a start, a Restart, a tab brought back when the app opens,
  here and on another machine. It keeps the conversation through a Switch
  account, when a conversation is resumed on purpose, when a start is refused
  or its machine is not reached, and when the app only attaches to a session
  that is already there. For the last, the start option `freshConversation`
  has a second value, `when-started`: the conversation is let go only once a
  new session has really started.
- A Switch account asks first while the tab's turn runs or its assistant keeps
  background work running (Claude Code and Codex, from each package's own
  reading): Work is still running, then Wait for it, Switch now or Cancel, then
  the question it asked before. A wait is held in memory only; the card's menu
  says Switch waiting, with Cancel; closing the tab ends it. The work has
  ended when two reads in a row, three seconds apart, show none. A tab with no
  link, or whose connection ended, goes on waiting, and so does one with a
  question open. A tab has one switch question or wait at a time: a new pick
  takes its place. The switch a not-signed-in
  notice leads to asks too. The question is in the switch's own store and
  dialog file, so the one list for Switch account can take it over as it is.

### Why this shape

- A config's mark is taken at the spawn like the other one-shot marks, so no
  new store and no new channel.
- `when-started` exists because a tab the helper kept is attached to, not
  started: letting go of its conversation at the spawn would lose it for a
  Switch account made straight away.

### ADR-009 note

No new channel and no new argument. The start's option `freshConversation`,
checked by the start's own schema, has one more allowed value; it can only
leave a conversation out of a start, never name one. The switch question is in
the window only and reads what the Restart warning already reads. To attack: a
conversation let go of by a start that did not happen, or taken from a session
that was only attached to, here or on another machine; an old conversation
resumed with the switch on; a Switch account that loses the conversation; a
wait that never ends, or that switches after Cancel; two questions at once.

### Proof end to end

Both with stand-in programs. On this computer (the restore spec): a card that is
not on show is restarted from its menu while the tab on show stays, and a config
with New conversation each time names no old conversation when the app opens it
and opens it again. On another machine (the remote app spec): after a turn, a
Restart carries the conversation on without the switch and none with it. The real
Claude Code and Codex are not needed for these: a start with no conversation id
is every first start, which their jobs already prove.

### Left

- The one list for Switch account (a later change of this lane).
- A tab whose connection to its machine has ended is switched as before, with
  no question: the app cannot read what runs there.
- A switch asked for while the assistant's own question is open in the tab, with
  nothing else running, has no Work is still running question: the screen shows
  no turn at work then. The close dialog reads such a tab the same way.
- The new dialog, menu line and config switch are drawn by parts the feature
  map does not read or map yet; no figure of the map moved.

## Lines for the beta.44 entry

- What is new (feature): Restart is in a session's right-click menu.
- What is new (feature): A config can start a new conversation each time.
  Credit the contributor named in the co-author line of the config commit.
- What is new (improvement): Switch account asks first when work is still
  running.
- App guide, tips (one new: New conversation each time), README and user guide
  are changed in this pull request.
