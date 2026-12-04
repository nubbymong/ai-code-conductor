## 2026-12-04 -- planning #526: a working session's status line is no longer cut at 1280x768

Planning #526, filed by the lead from the planning #525 round-2 recheck. At 1280x768 on a helper
tab the text row of a working session's status line was cut at its right end: the duration past
the row's end and the lines removed part cut. Every figure at that end (the API-equivalent cost,
lines added, lines removed, the duration) was `shrink-0`, so nothing there could give way.

Premise, measured in the headless probe of `tests/e2e/session-strip-1280.spec.ts` (1024 px strip,
helper tab, 212.86 px controls; Chromium headless shell with the app's compiled `styles.css` and
bundled Inter, not the app):

- Fresh tab ("500 / 1.0m"): 0 px cut on the integration branch (5dc34ccfe) and with the classes of
  released 2.1.3-beta.28 (origin/beta, 37a8bbd20, the commit the v2.1.3-beta.28 tag names).
- Working session, no auto-compact level: 73 px on both, "-38" cut by 20.3 px of 23.3, "2h 14m"
  gone, the track at its 24 px floor. So released beta.28 has the same cut.
- Working session with a level: 62 px on 5dc34ccfe (the window in brackets dropped, the track at
  24 px, "-38" cut by 10 px, "2h 14m" gone). Beta.28 has no level figure, so no such row.

The fix is the lead's call, made while the owner is away under the owner's rule of 11 Nov 2026
(decide by what the user sees); the owner may override it before beta.29 is cut. Once the context
track is at its floor and the window has dropped (planning #525's order, unchanged), the duration
drops, whole, then the lines changed, + and - together, then the cost. Only those three give way;
the context reading, the meters, the account and the note are unchanged. Each keeps its colour and
the cost its own title. Their give box carries a title naming all three, one to a line ("API eq
$12.5159", "Lines changed +152 -38", "Duration 2h 14m"), always present. The cost, the figure that
stays on screen longest, keeps its own title as the first line and names the other two after it
("API equivalent cost (not billed on Max plan)", "Lines changed +152 -38", "Duration 2h 14m"), so
hovering the cost shows what dropped; the lines changed and the duration have no title of their
own, so hovering either shows the box's title.

How, in CSS alone with no resize listener (`src/renderer/components/session-strip-layout.ts`,
`STRIP_FIGURES_GIVE_CLASS` and its siblings): the three sit in a wrapping flex row one line high
that clips up and down, the pattern of planning #525's give box, so a figure is either whole on the
first line or on the clipped second one. A flex line always takes its first item, so the first item
is an empty one with the line's 16 px height and no width, and the cost can leave the line too. The
row's order is the drop order (last in, first out), so the box is not reversed. The + and - are one
item. For the order between the two boxes, the context meter's give box now counts its 32 px floor
in the row (`basis-8`) and grows with the room left up to its whole content (`grow max-w-max`)
instead of shrinking from its content: while the row has room past every item at its basis, that
box alone takes the difference, and the figures' box keeps its whole width; only then does the
row's shortfall fall on the figures. The figures' box is a `div`, so tests that find the cost as
the first span whose text starts "API eq" still find the cost.

Now, at the same width: the fresh tab and the Fable 5.2 tab are drawn exactly as on 5dc34ccfe;
the working session cuts nothing, with or without a level: the cost shown, the lines changed and
the duration dropped, the track at 24 px. The last strip widths that still show the duration, the
lines changed and the cost: 1086.22, 1034.13 and 963.57 px with a level; 1096.59, 1044.51 and
973.95 px without. With room every item is where it was on 5dc34ccfe, to 0.05 px.

Tests. The e2e spec's sixth case (working, level) now asserts nothing in the row is cut instead of
the ratchet against planning #525's base; a seventh does the same with no level, and asserts the
fault with the classes of 5dc34ccfe and of beta.28 first. Both sweep the width to a quarter pixel
for the order (the track at its floor and the window dropped before the duration goes; then + and
- together; then the cost; nothing cut at any of those widths, and, 40 px under the cost's last
width, all four dropped with the context reading whole and blank room after it). The roomy cases
and the fresh and Fable 5.2 tabs at 1024 px compare every item's edges with the classes of
5dc34ccfe. 7 of 7 green in the scratch harness. The unit tests
(`session-status-strip-remote-usage.test.tsx`, `context-meter-one-reading.test.tsx`) pin the box's
classes, its empty first item, the order, the pair as one item, the box's title and the cost's (its
own line first, then the other figures; a mutant giving the cost only its own title fails two unit
tests). Red then green, each mutant restored after: the box keeping its whole width with the items plain `shrink-0` fails cases 6 and 7 (the duration cut at 1024 px) and
two unit tests; + and - as separate items (`STRIP_LINES_CLASS` as `contents`) fails cases 6 and 7
and the unit pair test, and, with the 1024 px figure checks taken out of a scratch copy, the sweep's
own pair check; the context box back to shrinking from its content fails cases 1, 5, 6 and 7 and
three unit tests.

Open points:

- After a figure drops, the room it held stays empty at the end of the row; it does not go back to
  the track, which is already at its floor, and the CSS-only wrapping box cannot hand it on. The
  range, in the headless probe (with a level, then without): at 1024 px 60.5 px and 50.1 px after
  the cost; about 70 px just after the lines changed drop; about 105 px just after the cost drops,
  from the context percentage to the row's end. It narrows a pixel per pixel of strip and is gone
  at about 858 px with a level and 868 px without, where the context reading itself starts to be
  cut. All along that range both reset texts are at 0 px and the note is at its 3-character floor
  (22.7 px), so the user sees blank room beside truncated text. The owner can judge this when
  deciding whether to override.
- The dropped figures stay one hover away: the cost's title ends with the other two, and the box's
  title, on the blank room after the cost, names all three. Once the cost has dropped, that blank
  room is the hover target, and it is there down to the widths above (about 858 to 868 px), not
  only down to about 964 to 974 px where the cost drops.
- The row's scroll width stops measuring a cut once the cost has dropped: its overflow-x stays
  visible on the box's clipped second line, so where the box is narrower than the cost (a strip of
  about 964 px and less with no level) the row reports 3 to 93 px of "cut" down to 873 px with the
  context reading whole and blank room after it. `expectNothingCut` in the e2e spec reads the cut
  from the context reading's right edge there (the "forty px under the last width with the cost"
  check pins it).
- The e2e spec has run only in the headless harness, not in the app.
