## 2026-12-25 -- UNI44 PR 5: small mends, and the small points on asking Ask Conductor (branch fix/b44-small-mends)

Six commit groups, each able to go without the others, each red first.

- A user name ssh refuses on its command line (an apostrophe, brackets and the
  like) is named in a small configuration file of the app's own, read with the
  user's and the system's. Every other name's ssh arguments are unchanged.
- The config editor checks the host and user name when you save.
- On Codex, a prompt button or Watchdog retry that is one of Codex's commands is
  confirmed under its list and sent. The rule is in Codex's own package.
- A link in an account's claude.ai or ChatGPT page pressed by a screen reader or
  Voice Access opens: a trusted click with no key and no mouse before it counts
  once. A click made by the page's script does not.
- On a Mac, the app says so once before macOS asks about a guarded folder or the
  local network. One flow with the screen recording one; macOS is given a one
  line text for each. A small mark file in userData remembers which were said.
- Ask Conductor: a question that waits says so (with Cancel on Claude Code),
  questions not sent are all kept (five), the Ask tab's notice names the reason,
  its Dismiss ends the note everywhere and its buttons give the keyboard back.

Decisions

- The question's state has one home (the renderer's ask store, read through
  shownAsk by the card, the rail and the tab notice).
- A waiting Codex question has no Cancel: its ask member has no way to be told.
  Giving it one is a stillWanted option on that member in providers/types.ts,
  which this lane was not to change.
- The folder picker is not hooked for the Mac notice: a folder picked in the open
  panel is granted by the pick, and macOS asks when the session starts, which is
  where the notice is.

For the security pass before merge (ADR-009): ssh's arguments for ordinary names
are unchanged; the new configuration file holds a user name only, is readable by
its owner alone and is removed after use; what now arms the opening of a link in
the account view; the new channel askConductor:cancel (the app's own window only,
the hand-off's strict payload).

Not proven here: the screen reader press is checked by a CI step on Windows only;
the macOS questions themselves can only be seen on a real Mac.

### Lines for the beta.44 entry

What is new:

- A user name with an apostrophe or brackets now works on a machine you added.
- The config editor checks the host and user name when you save.
- On Codex, a prompt button that starts with / is now sent.
- Links in an account's claude.ai or ChatGPT page open for screen readers and
  Voice Access.
- On a Mac, the app tells you once what it needs before macOS asks.
- Ask Conductor shows when your question is waiting, lets you cancel it on Claude
  Code, and keeps every question that was not sent.

app-knowledge: changed in this lane (known issues and the Ask Conductor text).
Tips: none needed. README: nothing. docs/USER_GUIDE.md and
docs/remote/helper-protocol.md: changed in this lane for the user name.
