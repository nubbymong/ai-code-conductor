## 2026-12-12 -- beta.36 lane CBB2, PR 2: where a command button runs, and the short dialog (Command buttons v1)

Lane CBB2 (branch feat/b36-command-buttons-2). PR 2 of the owner's approved
Command buttons mockup v1 ("Approved v1, canvas b02fbd202cb3fb4394897d10",
2026-12-11, no notes): parts 3, 4 and 5 of the brief. PR 1 (the second
partner, the Partner menu, the header) is lane CBB1's
(2026-12-12-b36-command-buttons-pr1.md). The decision is ADR-040, which gains
a dated PR 2 section; no new ADR.

### What was built

- **The place** (lib/command-place.ts): a button stores `place: 'session' |
  'here'`; absent is the session's machine, as every partner button ran
  before. No migration and no version bump: a load writes nothing. A place
  the app does not know fails closed (`placeOf` answers null): the button is
  greyed in "N more" with Unknown place and never runs. `partnerFor` answers
  'here' only for a This computer button on a tab on another machine; a tab
  on this computer has one partner, and every button runs there.
- **The press** (CommandBar.tsx typeIntoPty): a This computer press on a far
  tab writes only to `<id>-partner-here`. It opens that partner and brings it
  into view first, and types once its shell is up (`writeWhenUp`: one onData
  listener, gone at the first output or at a 10 s cap that says Not typed:
  partner not started). It never takes the machine's partner's connection
  gate. On Windows the GUI probe and the captured run of such a button use
  the home folder here (app:homeDir), never the session's folder on the
  machine.
- **Secrets** (lib/session-capabilities.ts canDeliverSecret): a secret is
  allowed when the shell it is typed into is on this computer. A secret
  button set to the session's machine on a far tab is greyed this computer
  only.
- **The bar**: a far tab's This computer button ends in the here mark
  (.cb-here, cb-mark-this-computer-*); one shell mark, Partner terminal; the
  machine badge and its this-PC words are gone. On a far tab a button's hover
  is its place; a tab on this computer has no hover. Flagged
  `ssh-partner-is-local` buttons are not rewritten; a save clears the tag.
- **The dialog** (CommandDialog.tsx): 440px, scrolling inside the window;
  New/Edit button with the button beside it; one Prompt/Command/Page switch
  (a new button opens on Command); Label and the field; Where it runs (rows
  per tab, the here mark on This computer); More closed at open (icon,
  colour, section, Shows in, arguments, secret, Send to all, page watch);
  Cancel and Create/Save; Escape closes. Ask Conductor left the dialog.
  Settings rows give the kind, the place and where it shows in words.
- **Surfaces**: changelog (four lines and a downgrade warning),
  app-knowledge's sessions topic, four tips, the command bar onboarding step,
  the Combined Mode card, README and USER_GUIDE.
- **e2e**: tests/e2e/command-buttons.spec.ts (the Snap e2e job, Windows): the
  row at 1600 by 1000 and 1280 by 720, the dialog at both and with More
  open, the Partner tool at rest, and the header of a This computer tab's
  partner. remote-app-machine.spec.ts E18 (after E17): a Global secret
  button set to This computer finds its variable in this computer's partner,
  and the machine's partner has none; a session's-machine button types into
  the machine's partner, in the session's folder; the far row is shot there.
  E17 saves that button's secret before this computer's partner starts.

### Carried from PR 1, closed here

1. The real-machine proof of the command secrets of this computer's partner
   (present here, absent on the machine): E18.
2. Write once the shell is up: `writeWhenUp`, pinned by
   commandbar-run-place.test.tsx.
3. Shots of the row and the dialog, the Partner tool at rest and the header
   of a This computer tab's partner: command-buttons.spec.ts.

### For the pre-stable ADR-009 round

The security surfaces this lane adds or changes, each to be attacked in that
round (with PR 1's list):

1. Command-button secrets typed into this computer's partner of a tab on
   another machine (canDeliverSecret by place; main's spawn rule unchanged).
2. The GUI probe and the captured run of a This computer button on Windows,
   in the home folder from app:homeDir.
3. The stored `place` field: read from the commands file, any value but the
   two fails closed.
4. `writeWhenUp`: one pty data listener per press, removed at the first
   output or at its cap.

### Mutants

Each was applied, the named tests ran red, and the file was put back
(baseline and after green, 78 tests):

- The place rule answers session for here on a far tab: red in
  command-place.test.ts and commandbar-run-place.test.tsx.
- canDeliverSecret ignores the place: red in command-place.test.ts and
  session-capabilities.test.ts.
- A load writes place into every button: red in command-place.test.ts
  (a load writes nothing and adds no place).
- An unknown place is read as session: red in command-place.test.ts and
  commandbar-run-place.test.tsx.
- A here press takes the machine's path: red in
  commandbar-run-place.test.tsx.

### Review fix round

An independent review of the six commits found one MAJOR, six MINOR and eight
NIT findings; all were fixed in new commits on top.

- **The far tab's shots** (MAJOR): E18 shoots the far row at rest at 1600 by
  1000 and 1280 by 720 (the Partner tool's motion over first: the first
  command-row-far.png caught it half green), then the dialog Add opens there,
  with More closed and open, at both sizes. Before each shot it asserts the
  machine's row by its name ending in its connection mark, This computer
  ending in this computer's mark, the session's machine note on a Global
  button, and Secret unavailable, this computer only, with the machine
  chosen.
- **The first press, on real machines**: E19, after E4's quit and start
  again, saves the This computer button's secret in that start (it keeps the
  app's own storage choice, so Linux saves it too), then presses the button
  before this computer's partner was ever opened in that start: the partner
  opens, the line runs once, and the secret is there.
- **The dialog**: This computer's row ends in the sidebar card's own mark
  (PlaceMark), as the machine's row and the Partner menu do; the approved
  ids for the title, Cancel, Save and the machine's note; the Section pick
  has its caret; the preview draws the bar chip's marks (one ChipMarks for
  both); Send to all's refusal is keyed on broadcastBlocker's reason, not its
  wording; the More tray's shadow is tokens. Where it runs keeps a tab stop
  when no row is picked (a place the app does not know), and its first arrow
  picks a row. A This terminal button edited from Settings or an agent tab
  keeps This terminal.
- **The press**: a partner on this computer already in view but still
  starting waits for its shell too. A Not typed toast on a tab with two
  partners names the one it was for (the machine by its given name, or This
  computer), and a partner on this computer that did not start by the cap
  has its own words (Not typed: partner not up, press again).
- **Dead code**: describeTarget and describeAgent (no caller left) and
  TargetMark's unused parameter are gone.
- **Changelog**: the downgrade warning says a This computer button with a
  secret is greyed on a session on another machine.

Fix round mutants, each red under its named test (the file put back after):
a partner in view writes at once while starting; the gate toast names no
machine; the cap says the session helper's words; no tab stop with no row
picked; a This terminal button moves on an edit; This computer's row ends in
another mark; the title loses its id; the preview loses the chip's marks; the
Section pick loses its caret; the arguments refusal word is wrong; the tray's
shadow in raw rgba(). And one that must hold: the arguments reason reworded
without the word argument keeps its refusal word, No arguments (only the
hover, which is the sentence itself, changes).
