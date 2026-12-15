## 2026-12-14 -- Start session lists the accounts as Switch account does (beta.38)

The Start session dialog (`src/renderer/components/AccountLaunchGate.tsx`)
drops its native account dropdown for the approved Switch account v3 rows,
drawn on the one menu part (`ui/ItemMenu.tsx`) as menu 41, the Account menu.
A follow-up of the approved Switch account v3 design, so no canvas round.
Branch `feat/b38-start-session-accounts`, base `9302e403c`.

### What it shows

- Every account a start may pick (the active ones; all of them only when
  none is active, as before) is a row: its dot, its name and role, its
  weekly share in its band and the hours to its reset, in Switch account's
  groups, Not in use then In use, each the least used this week first
  (`switchGroups(rows, false)`). An account not signed in here keeps its
  row and can be picked; its state word (Sign in, Signing in) stands where
  the share is. An account the list has no row for is drawn by its name, its
  dot in the colour the stores hold (the chip rule), with no figure.
- The rows come from `useSwitchList` for the tab being started, read once
  per showing (the dialog body is keyed by the tab). A row takes from a
  SwitchRow only its name, role, colour, share, band and hover, hours and
  hover, and In use; never its action, ready or reason to allow or refuse a
  press (`switch-account/startRows.tsx`). An account the list has no row
  for comes after every listed row it ties with.
- The account control is a button drawing the selected row and a chevron
  (aria-haspopup="menu", aria-expanded, focus on open). Enter launches,
  Space, Down or a press opens the menu, Escape cancels. In the menu one
  tick (a radio item) marks the selection, in the account's colour as
  Switch account v3 draws it; a press selects, closes and gives the focus
  back. Escape in the open menu closes the menu only. The group names are
  the part's own (menuLabel: muted, weight 600), not v3's GroupHead (text
  colour), so the menu matches every menu on the part. MENU38 PR 2, merged
  after it, keeps v3's GroupHead blocks (their counts and hours) in the
  session menu's Switch account layer, so the two account menus' group
  names still differ (owed, below).
- The shortcut (Most recent for a new session, This session's account for a
  resume) shows only while its account is not the selection, with Use; while
  it is, the control carries its mark. A resume whose own account cannot be
  used says its state alone: Account removed, Account inactive, No saved
  account. The subtitle is the session name alone.
- Gone: "Choose the account for", "(setup incomplete)", " (this session)",
  the arrow, "selected" and its hover sentence, the three state sentences,
  the e-mail titles and the cut e-mail fallback.

Unchanged: `isSelectable`, `selectableProfiles`, `defaultSelectedId`, Launch
and each Cancel (words, hovers, handlers, test ids), `persistLastUsedAccount`,
the queue and the boot gate's hold.

### Behaviour change, own commit and red test

The Switch account list counted the tab being started as running on the
account it was pinned to, so its own account read In use (red first in
`start-session-accounts.test.tsx`). `useSwitchList(session, did, starting)`
gains `starting`: that tab's own entry leaves the sessions on each account
before In use is read; another tab on the same account still counts. A
SwitchRow carries In use as a yes or no, so the dialog could not take one
session out of it without a copy of the list's merge.

### The tick in the account's colour (built at the beta.38 merge)

The approved v3 ticks the chosen account in its own colour (RowTick). The
lane first drew the part's accent tick, as the part could only draw that.
At the merge the one menu part took one optional field: an item's
`tickColour` (`ui/ItemMenu.tsx`), passed to MenuTick's optional `colour`
(`ui/MenuTick.tsx`); with none it is the accent, so every other menu is
unchanged. `startMenu` gives each row v3's mix of its colour
(`rowTickColour` in `switch-account/SwitchRows.tsx`, which RowTick now
uses too, and, since the MENU38 PR 2 merge, the session menu's Switch
account layer). Pinned by menu-pins row 41 (the ticked row names the account
whose v3 tick its tick's colour is), `menu-tick.test.tsx` and
`item-menu.test.tsx`, each red first.

### Dropped, by the simplification rule

- A row's own hover on the shortcut ("No account was saved with this
  session, so it ran on your primary account."): a sentence; the mark says
  it.

### Files outside the brief's list, accepted

- `stores/accountGateStore.ts`, a comment only: the old one quoted the
  words this lane removed ("Choose the account for X"), so it would have
  been stale. No behaviour; no test.
- `switch-account/useSwitchList.ts`, the `starting` option (above): a
  SwitchRow says In use as a yes or no, so the dialog could not take one
  session out without a copy of the list's merge. Red first in
  `start-session-accounts.test.tsx`; it defaults to false, so the Switch
  account menu and dialog are unchanged. The file is shared with MENU38
  PR 2: watch for overlap there. The call reads
  `useSwitchList(session, undefined, true)`; a later tidy may make the
  trailing arguments an options object.

### Tests

`start-session-dialog-pin.test.tsx` (the nine states, pinned first as they
drew, then edited to the new words only), `start-session-accounts.test.tsx`
(red first; the parts against the Switch account dialog's, no "@" in text,
hovers or aria, no sentence in any state, the keys, the shortcut, the tab
being started), `start-rows.test.tsx`, menu-pins row 41 (seven states), and
the one-menu scan's mount and trigger rows. The lastused, config-account and
chip-identity tests keep every case, read through the control and the menu;
at the merge the chip-identity case put the tab being started in the
session store, so it draws the Switch account list's rows and dots (p-a In
use, which a name-only row never is) and goes red with the list's rows
dropped.
Nine mutants, each turning a named test red: order by name, the tab being
started counted In use, an account not signed in refused, Escape in the menu
cancelling the dialog, an e-mail in a title, the tick on another row, the
shortcut shown while its account is selected, a sentence put back, an
inactive account offered. No e2e spec reaches the dialog (no
`account-launch-` hit under `tests/e2e`), so its cover is unit only. A
Snap e2e check of its keys was weighed at the merge and not added: the
dialog shows only when a session starts with more than one active
account, the e2e helpers decide the account gate up front
(`accountGateDecided`) and seed no second account, so a check needs saved
accounts, a session start in the built app and the Snap job's time budget
counted again, not a cheap addition. The keys (Space or Down opens, focus
into the menu, Enter on an item selects and gives the focus back, Enter
on the control launches) stay pinned in jsdom; a real window's check is
for the pre-stable experience review.

Remote parity: the dialog reads the list for the tab's own machine, as
Switch account does; no gap.

### ADR-009 note

No adversarial pass in a beta; for the one round before stable, three
properties this lane keeps:

1. This dialog decides which account a session starts on. The id handed to
   `resolveChoice` is always one of today's selectable set, by pointer (a
   menu row, Use, Launch) and by key (Enter): the menu lists only that set,
   the shortcut only an active account, and an inactive account is never
   offered while an active one exists (the all-inactive fallback is as
   before, and main refuses a session on such an account).
2. No account e-mail is shown beyond the name the Switch account list
   already shows, in text, hovers or aria attributes.
3. The dialog only reads: the list's own quiet reads (the sign-ins here,
   the last known usage, the sessions held here), never a usage fetch per
   account, a sign-in or a switch. A press in the menu only selects.

SSH status line blast radius: none.

Paths touched of the ADR-009 kinds: the renderer account choice
(account-profile selection, no secret handling), covered by properties 1-3
above; no IPC, preload, MCP server, PTY argv, credential store, updater or
webPreferences change.

### Owed

- Open point 1: Test matrix.os runs only at the aggregate PR's ci-run (a
  dispatch cannot give the label), so it has not run on this dialog's
  change yet; owed to that PR.
- The group names of the two account menus: the Start session menu's are
  the part's labels, the session menu's Switch account layer's are v3's
  GroupHead blocks; one of the two is to settle both.
