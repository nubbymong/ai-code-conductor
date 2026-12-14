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
  groups, Not in use then In use, each least weekly first
  (`switchGroups(rows, false)`). An account not signed in here keeps its
  row and can be picked; its state word (Sign in, Signing in) stands where
  the share is. An account the list has no row for is drawn by its name, its
  dot in the colour the stores hold (the chip rule), with no figure.
- The rows come from `useSwitchList` for the tab being started, read once
  per showing (the dialog body is keyed by the tab). A row takes from a
  SwitchRow only its name, role, colour, share, band and hover, hours and
  hover, and In use; never its action, ready or reason to allow or refuse a
  press (`switch-account/startRows.tsx`).
- The account control is a button drawing the selected row and a chevron
  (aria-haspopup="menu", aria-expanded, focus on open). Enter launches,
  Space, Down or a press opens the menu, Escape cancels. In the menu one
  tick (a radio item) marks the selection; a press selects, closes and gives
  the focus back. Escape in the open menu closes the menu only.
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

### Dropped, by the simplification rule

- The tick in the account's colour: the part's tick is the accent
  (`ui/MenuTick.tsx`), and the dot already carries the colour. A coloured
  tick needs the part to take one (the one-menu lane's call).
- A row's own hover on the shortcut ("No account was saved with this
  session, so it ran on your primary account."): a sentence; the mark says
  it.

### Tests

`start-session-dialog-pin.test.tsx` (the nine states, pinned first as they
drew, then edited to the new words only), `start-session-accounts.test.tsx`
(red first; the parts against the Switch account dialog's, no "@" in text,
hovers or aria, no sentence in any state, the keys, the shortcut, the tab
being started), `start-rows.test.tsx`, menu-pins row 41 (seven states), and
the one-menu scan's mount and trigger rows. The lastused, config-account and
chip-identity tests keep every case, read through the control and the menu.
Nine mutants, each turning a named test red: order by name, the tab being
started counted In use, an account not signed in refused, Escape in the menu
cancelling the dialog, an e-mail in a title, the tick on another row, the
shortcut shown while its account is selected, a sentence put back, an
inactive account offered. No e2e spec reaches the dialog (no
`account-launch-` hit under `tests/e2e`), so its cover is unit only.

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

Paths touched of the ADR-009 kinds: none (no IPC, preload, MCP server, PTY
argv, credential, updater or webPreferences change). SSH status line blast
radius: none.
