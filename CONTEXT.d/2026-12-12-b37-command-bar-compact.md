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

- The switch: Compact in the bar's own right-click menu, after the two
  overflow modes, a ticked item (menuitemcheckbox; the menu's arrow keys
  walk it). Kept in the bar's persisted UI state as `compact`, present only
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
  the "N more" pill keep their look in both modes.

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

### Release surfaces

- `src/renderer/changelog.ts`: a 2.1.3-beta.37 entry with one feature line;
  `CHANGELOG.md` regenerated.
- `src/shared/app-knowledge.ts`: one sentence after Announce's in the
  sessions section, no em dash.
- `src/renderer/tips-library.ts`: tip.command-bar-compact.
- The guided tour and the Feature Guide cards do not describe the bar's
  look; nothing to change there.

### ADR-009

No security-sensitive path is touched (no IPC or preload, no PTY argv, no
credential code, no Electron webPreferences): no adversarial pass needed.
