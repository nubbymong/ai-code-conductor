## 2026-12-12 -- beta.37 lane CBC: the command bar's Compact view

Owner, 12 Dec: a compact view for the command bar, each button its symbol
with the name hidden so more fit, the size of the Announce button, which
should stand out. Built for beta.37 with no canvas round; the owner gives
feedback on the beta.

### Premise, re-checked at the lane base (b080d92d3)

- Problem: a command button always draws its symbol AND its full name
  (`command-bar/chips.tsx`, CommandChip: the label span after the icon), in
  the shared chip class (`px-2 h-7`), so a handful of buttons fill a wide
  bar and the rest fold into "N more".
- Still open: no compact mode exists. `commandBarStore.ts` keeps
  collapsedSectionIds, barCollapsed, overflow, hiddenCoreTools and
  upgradeReviewVersion only; the bar menu (`menus.tsx`, BarMenu) offers the
  two overflow modes and nothing else for the look. The one `compact` in
  `command-bar/` is IconColourPicker's own prop (a shorter icon list in the
  button menu), unrelated.
- Found while reading:
  - Folding is measured, not planned: `planBand`/`planBar` (`layout.ts`)
    decide bands, clusters and sections and know no widths; the chips that
    fit are measured by `useBandFolding.ts`, which re-measures only on a new
    chip set, a new overflow mode or a resize. A narrower chip with the same
    chip set would keep the folds of the wider one, so the layout step is
    there: the compact flag joins the hook's signature.
  - The app has no tooltip component of its own: every element of the bar
    (Announce, the Core tools, a chip's place word, "N more") hovers through
    `title`. Compact uses the same hover, so a compact chip names itself the
    way Announce does.
  - Announce is not square today: `px-2` around a 13 px mark in a 28 px
    high chip draws 31 by 28. Compact draws Announce and every chip as one
    28 by 28 square; with Compact off Announce is unchanged.
- Why now: beta.37 takes UX sooner for feedback (owner, 12 Dec).

### Built

- The switch: Compact view in the bar's own right-click menu, after the two
  overflow modes, a ticked item (menuitemcheckbox; the menu's arrow keys
  walk it). The brief said "Compact"; the first review found that word
  already names the status strip's Compact (it compacts the conversation)
  and that the sidebar's own ticked switch is "Compact view", so the item,
  the changelog line, the app knowledge and the tip all say Compact view.
  The state field and the store action stay `compact` / `setCompact`. Kept in the bar's persisted UI state as `compact`, present only
  while on: off is the shape the file had before, so nothing is migrated and
  a file that never had it is written back as it was. The slim Ask Conductor
  bar, which draws no command buttons, does not offer it.
- The chip: with Compact on, a command button is its symbol (its icon, its
  letter tile with no icon, a page's globe), in its colour, in one 28 by 28
  square (`SQUARE_CHIP_CLASS`), and Announce becomes the same square in its
  own accent, still first in the Global band. A chip's name is its
  aria-label and its hover (`title`), with its place after it on a tab whose
  session runs on another machine. The all-sessions, secret and This
  computer marks stay as 8 px corner marks out of flow (top left, top right,
  bottom right); browser, arguments, pin and review are in its menu and its
  dialog. Every press path is the one it was: the chip's handlers are not
  touched, only its class, its hover, its name and its contents.
- The layout: Compact joins `useBandFolding`'s signature, so switching it
  unfolds the row and measures the squares; more buttons fit before
  "N more", whose list still names each one.
- Compact off: the same DOM as before (the existing command bar tests pass
  unchanged; a saved state with no compact field draws the same row as off).
- Left as they are: the Core tools (Snap, Canvas, Logs, Browser, Artifacts,
  Partner, Notes), the Add button, section labels, a collapsed section and
  the "N more" pill keep their look in both modes. First question for the
  owner's feedback on beta.37: should Compact view also square the Core
  tools, so the whole bar is one row of equal squares? The owner said
  "compact view for command bars", which the build reads as the command
  buttons.

### Tests

- `tests/unit/renderer/commandbar-compact.test.tsx` (21) and the Compact
  block of `tests/unit/stores/commandBarStore.test.ts` (5): red first at the
  lane base (17 of 32 in the two files), green after the switch, the chip and
  the layout landed in turn. `tests/unit/renderer/commandbar-compact-copy.test.ts`
  pins the three surfaces below.
- `tests/e2e/command-buttons.spec.ts`: a Compact step at the end of its row
  test, run by the dispatched Snap e2e job: the squares measured in the
  built app (Announce and each button the same width and height), the names
  in hover and aria-label, the choice in command-bar-ui.json, and every box
  back as it was with Compact off; shots command-row-compact-1600.png and
  -1280.png. A step, not a fourth test: the job's timeout is summed from
  each spec's test slots (snap-e2e-job.test.ts), and a fourth would need
  ci.yml's figure raised.
- Review round 1, each red before its fix: in commandbar-compact.test.tsx
  the item's name (Compact view), its tick seen and unseen, the all mark's
  meaning in the chip's hover and its aria-hidden mark, and no such words in
  a plain button's hover; `menu-tick.test.tsx` (new: MenuTick on and off,
  and one drawing of the check in both menus); the three copy checks now
  name Compact view. The e2e corner-mark measurement runs on CI only, with
  the Snap e2e job.

### Review round 1 (an independent review of the first build)

Every finding was taken; none was wrong.

- The all mark lost its meaning in Compact. The chip's aria-label replaces
  the name a button takes from its content, a button's children are not read
  to a screen reader, and the corner mark had no hover, so "sends to every
  open session" was gone for both. Fix: the chip's hover (its title, which
  is also its accessible description) is now the name, then that sentence on
  a button that sends to every session, then its place; the corner mark
  itself is aria-hidden, as the secret mark is, instead of carrying a role
  and name nothing reads. (The This computer mark keeps its meaning through
  the place word in the same hover.)
- The label: "Compact" to "Compact view" (see Built).
- The corner marks were checked in jsdom only. The e2e Compact step now
  seeds the two marks a tab on this computer can show (all sessions on
  Review, secret on Test), measures each against its own chip in the built
  app's stylesheet (inside the 28 by 28 square, no larger than 9 px, in the
  corner it is named for) and records how far each reaches into the symbol
  (command-buttons-readings.json, compact-corner-*); the row shots show them
  with Compact view off and on. The reach into the symbol is recorded and
  not judged: at 8 px in a 28 px square with a 14 px letter tile the boxes
  meet by about 3 px at a corner (the tile's own corner is rounded), and the
  shot is what the owner reacts to. The This computer mark needs a far tab
  and is not in this spec (remote-app-machine.spec.ts shows the far half).
  The two seeded buttons make the beta.36 off-mode row shots carry the all
  pill and the lock; at 1280 the row had about 145 px to spare, and the pill
  and the lock take about 45.
- The ticked-switch drawing was in two places. It is one component now,
  ui/MenuTick.tsx, used by the bar menu's MenuItem and the sidebar's
  CompactViewItem; menu-tick.test.tsx pins that neither draws the check by
  hand.
- Core tools stay as they are: an open question for the owner, above, not a
  code change.

### Release surfaces

- `src/renderer/changelog.ts`: a 2.1.3-beta.37 entry with one feature line
  (Compact view); `CHANGELOG.md` regenerated.
- `src/shared/app-knowledge.ts`: one sentence after Announce's in the
  sessions section ("The command bar's Compact view, ticked in its
  right-click menu, ..."), no em dash.
- `src/renderer/tips-library.ts`: tip.command-bar-compact.
- The guided tour and the Feature Guide cards do not describe the bar's
  look; nothing to change there.

### ADR-009

No security-sensitive path is touched (no IPC or preload, no PTY argv, no
credential code, no Electron webPreferences): no adversarial pass needed.
