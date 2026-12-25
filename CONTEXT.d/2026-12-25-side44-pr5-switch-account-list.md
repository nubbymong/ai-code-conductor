## 2026-12-25 -- Switch account is one list

Built to the approved drawing "Switch account" v4, on top of the Restart and
warning change.

### What changed

- One list, opened at what was pressed: the account on the status line, the
  account in the tab's header, Switch account in a card's menu, the notice that
  a machine is not signed in, and the notice of a refused start. The old dialog
  and the card menu's second layer are gone, with their tests and styles.
- One panel in the same frame asks what a switch needs: when to switch while
  work runs or a question is open, and what happens to the conversation. An
  idle tab is asked about the conversation only. Presses are ignored for 400 ms
  after the content changes.
- A waiting switch shows on its row and on the status line. When the work ends
  while the panel is open, its part about the work goes.
- After a sign-in started from the list, the session goes on to that account by
  itself. A cancelled or failed sign-in changes nothing.
- A Linux account page closed for its key store, with no sign-in kept on it,
  offers Start again. A page with a sign-in on record is unchanged.

### Why this shape

- What is open and which sign-in the list started are held in the list's own
  store; what waits stays in the switch's store. No new store per tab, no new
  setting, no new dialog.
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
and no new argument. One change touches the kept browser store: the question
whether a page's store is open can now answer that nothing is kept there, only
from the app's own window, only for an account page, only when its record was
read and says no sign-in. To attack: Start again offered where a sign-in is on
record or its record cannot be read; a switch that goes ahead after Cancel, or
after a sign-in that failed; a press that lands on content that had just changed.

### Lines for the beta.44 entry

- What is new: Switch account is one list. It opens at what you pressed, asks
  what it needs in one panel, and after a sign-in the session goes on to that
  account by itself.
- What is new: On Linux, an account page closed because the key store does not
  answer offers Start again when no sign-in is kept on it.
- app-knowledge, tips, the training steps, README and the user guide: the lines
  this made untrue are changed here. The two known issues about the old list and
  the Other accounts dialog are taken out, as both are resolved.

### Left for later

The header's account, the card's menu item and the refused start's item have
test ids but are not yet elements of the feature map; their files are counted
there as before.
