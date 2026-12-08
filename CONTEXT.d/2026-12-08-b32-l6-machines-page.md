## 2026-12-08 -- beta.32 lane L6: the Machines page (planning #540, #535, #551)

Plan v3.3 (section 3.4 and its two words tables, D4, D41, D54, D57; section 5's L6 tests).
Base 9270336e6 (lane L5 merged). The owner approved the mockup "Accounts and Machines" v3
on 2026-12-08 with one note: "Approved but please reduce the group header fgont size to be
the sane as quick start - ensure fable does a review of the real UX after". That note's
size rule is the mockup's `.grp-name` (CSS line 1435), the sidebar's session-group names
(lane L16); the Machines page has no group header. "Other machines" is the mockup's
`.oh h2`: 14 px, weight 500, the primary text, its preview at 11 px, as in beta.31 (the
fix round below put it back after the build had made it 10 px upper case). The review of
the built page is still to come (open point below). Where the mockup and the plan's words
differ, the mockup wins (D4).

### What changed

- The page is rebuilt under `src/renderer/components/machines/` (Cards, Bars, BarParts,
  parts, model, words, AddMachinePanel). `MachinesPage.tsx` holds the state and the right
  bar; `RemoteMachinesSection.tsx` keeps only the list's reasons and the bar's pure readers
  (needsCheckOf, connectionRowsOf, harnessesOf), so its WP1 ledger entry stays as it is.
- Cards: This computer full width on top, the other machines two to a row, one to a row
  under 600 px of list. The width is the list's own content width (its box less its
  padding), the same box the mockup's container query reads. Each card has the machine's
  own name, its state word in its tone's colour, its facts, its stamps (sky glyphs, muted
  when off or down; no row at all on a tile with no tool there), its sessions pill and
  chips, and a count of the accounts signed in or in use there (This computer included:
  see Accounts). A card that needs a Check wears the one Check pill in its state's place.
- The mockup's v7 card light: the card the bar is open on is lit (its light down the left
  edge, a spill of it over the raised surface, its rim along the border), the others step
  back to .72 (their words and parts, not their mark; full again under the pointer or the
  focus; never one that needs you or does not answer), and a card that needs you wears a
  low amber gradient from its right edge. Drawn inline in `MachineRows.tsx`: styles.css is
  not this lane's file.
- The harness mark is the owner's R1 pill on every row: flat dark, fully round, 18 px, the
  logo alone in its colour. The bar's state word is lavender over muted (R2).
- Contexts replace the filter bar: All, Reachable, Needs Check, Not reachable, each with
  its count above 0; a context with none reads "No machines match". A machine under Check
  stays in its context until the Check settles.
- The right bar gains two modes: Machine (dot, name, state word, menu) and Add a machine.
  The page opens with it on This computer (plan 3.4, the mockup's first frame).
  This computer's bar: Running, VMs and containers ("Reading" until the reading lands, then
  its rows fade in), Accounts, Software (the self-test, or "Not available" while the helper
  cannot run one). A machine's bar: Needs Check or Not reachable at the top ("Last seen
  <time>" when it last answered, else its last Check's reason), Name and Address, Running,
  VMs and containers as of its last Check (Hyper-V's pips count its VMs and how many run;
  "Checked <day>" beside the heading when that was not today), Accounts, Connection,
  Software, Last seen with Check. A session on no account carries the mockup's connection
  pill: the link mark and "SSH" in green for SSH Persistent (its full name in the hover and
  to a screen reader), "SSH" in blue for plain SSH.
  Remove sits in the head's menu and asks first, Keep it focused, with a second line
  counting the accounts signed in there.
- Accounts (D54): only those signed in or in use there, as a count that opens the bar on
  them. On This computer the page reads each profile's sign-in through the bridge the
  Accounts page already reads (`accountProfiles.authInfo`, quiet), and the second
  provider's from the account registry's snapshot: one signed out with no session here is
  left out; one whose sign-in is not known (not read yet, a build with no door for it, a
  read that failed) stays listed, so an upgrader's accounts never vanish. Refresh reads
  them again. Each row has Open in Accounts. Sign out is on another machine's rows only, never on
  This computer's (two guards: the row model and the bar). Sign in and Adopt are not on
  this page; they are the Accounts page's (plan D37).
- Add a machine (#551): address, user, port, Key or Password, name; Fill from config
  prefills from any saved SSH config, inactive ones included; a machine added already
  reads "Already added as <name>" with Open, the name the page gives it (never main's
  "label (target)" form); then the install question, then "Added", and the new machine's
  bar opens. An Install refused because the machine was added meanwhile (another window's
  Add) shows the duplicate's row, "Already added" with Open, once the list read after the
  refusal names it, in place of the reason line.
- "How remote tabs work" is gone from the page, menu and all (plan 3.4: the Feature
  Guide's Machines card carries it, L10). The walker exempts nothing but data now.
- Rename in place: the card's pencil and the bar's Name field. Enter keeps it, Escape puts
  it back, an empty name gives the machine its own name back. A name main refuses toasts
  its reason and goes from the card and the field, so leaving the field sends nothing again. A record a beta.31 or stable
  build saved under a config's name shows its host's name after its first Check (main
  renames it, lane L5; the page shows main's label).
- Stamps land after the page without moving anything: This computer's row keeps its height
  and reads "Reading" while the reading is on its way, then they fade in (opacity only, off
  under reduced motion); "Not read" when the call fails. VMs and containers reads "None
  found" when the reading found none installed (the macOS runner's screen showed the
  heading with nothing under it).
- No sentences (#565): a state, then 1 to 3 word actions. Every reason main sends with a
  code reads its line from the shared words file; text with no code is drawn as data on
  one line, with the whole of it in the hover.
- Pre-existing issues fixed on the way:
  - The list showed "No other machines" and offered Add when the build has no helper for
    other machines, or when main could not read the list (available, bundled not ok). It
    now shows the reason and holds Add back.
  - Re-attach was offered on a kept row while remote sessions were off, and answered
    "Helper is off". It is no longer offered there.
- D41: a machine with no saved config gets a sign-in config made from its record (its
  user, address and port, the user's keys, path `~`, id `machine:<device id>`). A
  password machine gets none, and the sign-in notice says why.

### Tests

- New: `machines-add`, `machines-words` (the walker over every text node and the
  reason-line rule) and the shared harness `machines-harness.tsx`. Rewritten for the new
  page: machines-page, machines-page-518 (every row of section 3.4's two tables),
  remote-machines-section, -list, -accounts, -kept-sessions, -windows-card,
  machines-this-computer, machines-add-list-password-saved, the second provider's host
  accounts test, host-accounts-lines, right-bar, host-signin-notice (D41 split in two).
- Guards updated: the native-pane test pins the page's two new menus (its row and bar
  menu, and Fill from config), each drawn only while open; the e2e job test's pins follow
  the spec's new Add (Fill from config's wait for the read after the save, Install by its
  id). This computer's accounts are read through the keyed account lookup, so the page
  adds no provider-name comparison to the ratchet.
- Every regression test went red under a mutant, and green again with the file put back
  byte for byte (20 mutants).
- The e2e spec `remote-app-machine.spec.ts` drives the new page (the Add panel with Fill
  from config, the toast, the bar's Check, the menu's Remove). Its password row saves four
  screens under `machines-screens/` in the job's `remote-helper-e2e` output: This
  computer's bar at 1280, a machine's bar with its accounts open, the Add panel, and one
  column (the sidebar dragged wider at 1280, since the window cannot go under 1280). Where
  the password account is another account (the macOS entry) the key machine is added
  beside it for two cards; where it is the key's own account, one helper serves both and
  the screens have one card. Add with Password types the password in ssh's question in
  the app window, as a user does: a machine's first connection takes no saved password it
  does not own (lane L5, D56).

### Fix round (the independent Opus review: 6 MAJOR, 10 MINOR, 5 NIT)

All fixed but two. The card chips' radius NIT stands as built: the mockup's `.schips i`
are circles (CSS line 883, `border-radius: 50%`, over line 384's 2 px). The commit-subject
NIT needs no change (the aggregate PR's squash title replaces it). Also in the round:
- A menu whose every item is refused ("2 tabs open") takes the focus itself, so Escape
  shuts it from the keyboard; Escape on its trigger shuts an open menu and not the bar.
- The walker holds plan section 5's "a reason line, one per section at most".
- The page's toast fades out before it leaves.
- 26 more mutants, each red under its test and put back byte for byte.

### Open points

- L5.5 (main, not this lane): a key file input; a password typed in the Add panel; a
  password machine's sign-in config; a machine recorded as `key` when a saved config's
  password let it in. Fill from config on a config that keeps a password still asks for it
  at Add: Connect's first contact takes no saved password (askpass lease, `first` without
  `ownPassword`); L5.5 decides whether Connect may take the filled config's.
- L10: the Feature Guide's Machines card carries "How remote tabs work". A way to open the
  Feature Guide on that card from the page needs an app event (App.tsx, not this lane).
- The page's toast is its own until L19's statusline toast (#553) lands.
- L6 merges after L7; Open in Accounts relies on L7 opening the account's details.
- The Fable review of the real page after the build (the owner's note a3).
- The two-column screen at 1280 has two cards on the macOS entry only (see Tests).

### ADR-009 notes for #320

No IPC handler, preload line or main file changed. One more read of an existing bridge:
the page calls `accountProfiles.authInfo({ quiet: true })`, the call the Accounts page
already makes, for each profile's sign-in window (whether credentials are there, and when
the refresh token runs out); it reads nothing else, and a missing door or a failed read
leaves every account listed. Points for the pre-stable round (A7, A16):

- A16: reason text. A code picks a line from the app's own words file. Text with no code
  (a system error, another machine's output) is drawn as a React text node, never markup,
  on one line, cut in length, with the whole text in the hover.
- A7: a machine's own name comes from another machine and is shown on its card, in its
  bar's head and in the toasts, always as a text node, with its user and address beside it
  in the bar.
- D41's record sign-in config takes the user, address and port from main's record
  (checked by main's Add patterns when it was added) and is never saved. It is not made
  from a record whose user or host begins with `-` or holds a space or a control character
  (targetParts; a test and a mutant hold it). The ssh command line is built by main's SSH
  path as for any config.
