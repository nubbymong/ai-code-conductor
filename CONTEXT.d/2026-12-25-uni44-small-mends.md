## 2026-12-25 -- UNI44 PR 5: small mends, and the small points on asking Ask Conductor (branch fix/b44-small-mends)

Commit groups by subject, each red first.

- A user name ssh refuses on its command line (an apostrophe, brackets and the
  like) is named in a small configuration file of the app's own, read with the
  user's and the system's. Every other name's ssh arguments are unchanged. A
  refusal is given once that file is gone, and the start removes one a day old.
- The config editor checks the host and user name when you save.
- On Codex, a prompt button or Watchdog retry that is one of Codex's commands is
  confirmed under its list and sent. The rule is in Codex's own package.
- A link in an account's claude.ai or ChatGPT page pressed by a screen reader or
  Voice Access opens: a trusted click with no key and no mouse before it counts
  once, and a click counts from the moment it was made. A click made by the
  page's script does not.
- On a Mac, the app says so once before macOS asks about a guarded folder or the
  local network: at a tab's start, and at Connect, Add and Check for a machine.
  One flow with the screen recording one; macOS is given a one line text for
  each. A small mark file in userData remembers which were said. A start waits
  five seconds for its folder, and the start that has just said the notice up to
  sixty. On a Mac, the notice comes after the connection is checked against the
  saved config.
- Ask Conductor: a question that waits says so, with Cancel on Claude Code and
  Codex; a Cancel is refused once the text is written and then says it was
  already sent, and is taken again where Codex's text was taken back to wait for
  the turn to end; each question's notice is its own; the last five questions not
  sent are kept; the Ask tab's notice names the reason, its Dismiss ends the note
  everywhere and its buttons give the keyboard back.
- A throwaway account works all of its day and goes inactive at the midnight that
  ends it (Refs #899); on the day its card says Last day, after it Free plan. A
  mark an older version wrote for the day itself counts as not applied.
- Codex's /usage and /analytics are recorded signed out by the conformance job
  (0.180.0 and later), with what the list rule reads of them.
- On Codex, a panel such as /status is read as an open list, not as text left at
  the prompt.

Decisions

- The question's state has one home (the renderer's ask store, read through
  shownAsk by the card, the rail and the tab notice).
- One Cancel for both assistants: the ask member in providers/types.ts takes a
  stillWanted option, and the Codex door honours it while the text is not written
  (one taken back to wait for the turn to end is not).
- macOS keeps its answers for each Mac and each user, so the mark file stays
  beside this installation and not in the data folder, which can move.
- The folder picker is not hooked for the Mac notice: a folder picked in the open
  panel is granted by the pick, and macOS asks when the session starts, which is
  where the notice is.

For the security pass before merge (ADR-009): ssh's arguments for ordinary names
are unchanged; the new configuration file holds a user name only, is readable by
its owner alone and is removed after use, and the start's clean-up removes one a
day old of this user's; what now arms the opening of a link in the account view,
where a click counts from the moment it was made; the new channel
askConductor:cancel (the app's own window only, the hand-off's strict payload);
a Mac start now waits as a prepared spawn, so a close or a Restart cancels it;
the notice before macOS asks comes at more of the user's own presses; a Codex
question taken back is not typed.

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
- Ask Conductor shows when your question is waiting and lets you cancel it, and
  keeps your last five questions that were not sent.
- On Codex, an open panel such as /status is no longer read as text at your
  prompt.
- A throwaway account now works all of its last day and goes inactive at
  midnight after it.

app-knowledge: changed in this lane (known issues, the Ask Conductor text and the
Accounts paragraph). Tips: the throwaway tip changed. README: nothing.
docs/USER_GUIDE.md: changed for the user name and the throwaway day.
docs/remote/helper-protocol.md: changed for the user name.
