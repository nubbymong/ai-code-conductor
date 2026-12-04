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
$12.5159", "Lines changed +152 -38", "Duration 2h 14m"), always present.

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
- together; then the cost; nothing cut at any of those widths). The roomy cases and the fresh and
Fable 5.2 tabs at 1024 px compare every item's edges with the classes of 5dc34ccfe. 7 of 7 green in
the scratch harness. The unit tests (`session-status-strip-remote-usage.test.tsx`,
`context-meter-one-reading.test.tsx`) pin the box's classes, its empty first item, the order, the
pair as one item and the title. Red then green, each mutant restored after: the box keeping its
whole width with the items plain `shrink-0` fails cases 6 and 7 (the duration cut at 1024 px) and
two unit tests; + and - as separate items (`STRIP_LINES_CLASS` as `contents`) fails cases 6 and 7
and the unit pair test, and, with the 1024 px figure checks taken out of a scratch copy, the sweep's
own pair check; the context box back to shrinking from its content fails cases 1, 5, 6 and 7 and
three unit tests.

Open points:

- After a figure drops, the room it held stays empty at the end of the row; it does not go back to
  the track, which is already at its floor. At 1024 px that is 60.5 px after the cost with a level
  and 50.1 px without, before the 5-hour meter.
- Hovering the cost shows the cost's own title, as before; the three figures show on hovering the
  lines changed or the empty room after the cost. Once the cost too has dropped, the box may have
  no width left to hover.
- The e2e spec has run only in the headless harness, not in the app.
