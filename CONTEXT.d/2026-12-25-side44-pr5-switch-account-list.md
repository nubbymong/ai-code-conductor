## 2026-12-25 -- Switch account is one list

Built to the approved drawing "Switch account" v4, on top of the Restart and
warning change.

### What changed

- One list, opened at what was pressed: the account on the status line, the
  account in the tab's header, Switch account in a card's menu, the notice that
  a machine is not signed in, and the notice of a refused start. The old dialog
  and the card menu's second layer are gone, with their tests and styles.
  Three of those doors are now on the feature map, with the two menus they sit
  in.
- One panel in the same frame asks what a switch needs: when to switch while
  work runs or a question is open, and what happens to the conversation. An
  idle tab is asked about the conversation only. Presses are ignored for 400 ms
  after the content changes, after a door is pressed, and after the list goes
  from under a press. A press outside the list or its panel closes it (the
  panel's Cancel) and reaches nothing under it, by the menus' one rule. Work
  that starts again while the panel is open brings its part back.
- A waiting switch shows on its row and on the status line. When the work ends
  while the panel is open, its part about the work goes.
- After a sign-in started from the list, the session goes on to that account by
  itself. A cancelled or failed sign-in changes nothing; for a sign-in made in
  a provider's own dialog, only how the dialog says it ended decides. While it
  runs, the status line and the row show where the tab is going. Choosing Sign
  in takes the place of any choice before it. A message or a question waits
  behind that dialog, and a sign-in tab closed with nothing signed in ends the
  wait at once.
- A Linux account page closed for its key store, with no sign-in kept on it,
  offers Start again. A page with a sign-in on record is unchanged.

### Why this shape

- A tab's wait for a sign-in is the one record the accounts of a machine
  already held: it now serves a sign-in tab there, one on this computer, or a
  provider's dialog, and holds the account the tab goes to. A closed tab, a
  newer pick, and a sign-in given up or ended let it go. What waits for work
  stays in the switch's store; the list's store holds only which list stands
  open. No new store per tab, no new setting, no new dialog.
- One function says whether a switch asks about the conversation, for the
  switch and for the panel.
- The list is a dialog, not a menu: the app's menus are one part with rules of
  their own.
- The tick and the share take the list's ink, so they are dark in the light
  theme. The Start session dialog's Account menu keeps its colours.
- A new end-to-end test (Windows) opens the list from the status line, the
  header and a card, and switches. The two notices are driven by unit tests
  over the real components.

### ADR-009 note

The switch itself is not changed: the wait, its two quiet reads, one question or
wait for each tab, the let-go when a tab closes and Switch back are as before.
The conversation's answer now comes with the running-work answer. No new channel
and no new argument. One change touches the kept browser store. The question how
a page's store stands, which answered open, refused, waiting or another key
store, can now also answer that nothing is kept there: only to the app's own
window, only for an account page, only while the store is refused and that page
is held back by its record, and only when the account's web record was read and
says no sign-in (a record that cannot be read counts as signed in). The one
adversarial pass of 2.1.3 before stable takes this answer in. To attack: Start
again offered where a sign-in is on record or its record cannot be read; a
switch that goes ahead after Cancel, or after a sign-in that failed; a press
that lands on content that had just changed.

### Also here

The CI step that drives the real CLI's http hooks ends after eight minutes, and
its test says which synchronous call is under way.

### Lines for the beta.44 entry

- What is new: Switch account is one list. It opens at what you pressed, asks
  what it needs in one panel, and after a sign-in the session goes on to that
  account by itself, the status line saying where it is going.
- What is new: On Linux, an account page closed because the key store does not
  answer offers Start again when no sign-in is kept on it.
- app-knowledge, tips, the training steps, README and the user guide: the lines
  this made untrue are changed here. The two known issues about the old list and
  the Other accounts dialog are taken out, as both are resolved.
