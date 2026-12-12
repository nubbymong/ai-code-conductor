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
