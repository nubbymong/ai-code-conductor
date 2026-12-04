## 2026-12-04 -- beta.29: review fixes for the context meter's auto-compact level (planning #525)

The review of the planning #525 build found one MAJOR and three NITs. Each is fixed on the same
branch; the MAJOR leaves one choice for the owner.

MAJOR, the strip at 1280x768. The approved mockup (canvas version 2) gives the strip's context bar
`min-width: 48px` (version 1 had 24 px), so the build raised the track's floor from 24 px to 48 px.
That reopens the 1280x768 cut that PR 763 fix rounds 9-12 closed, and the build left the e2e
spec's release-smoke case asserting "nothing in the row is cut", which it expected to fail.
Measured now with a headless Chromium probe of the strip's markup, using the app's compiled
Tailwind CSS and the bundled Inter (not the app; the same kind of probe as fix round 11, and it
gives the same 212.9 px controls), at the release smoke's 1024 px strip on a helper tab:

- The release smoke's row ("500 / 1.0m", 0%): with the 24 px floor the track gives way down to
  44.3 px and nothing is cut. With the 48 px floor the row is cut by 4 px at its right end (the end
  of "1m 17s"). A floor of 44 px or less cuts nothing here.
- The same row with a level ("258k / 400k (1.0m)", 64%) is 56.9 px longer. It is cut by 61 px at
  the 48 px floor ("1m 17s" gone, "+0" cut), 37 px at 24 px, and 13 px with no bar at all, so no
  floor saves it. The review estimated about 41 px more; the figure also gains a digit ("258k" for
  "500"), and so does the percentage ("64%" for "0%").
- A working session with readings (the spec's third case, once the reset texts have given way):
  its row was already cut by 73 px on the base (24 px floor; fix round 10 allows that cut, after
  the reset texts give way); 97 px at 48 px; 128 px with the level figure.

The spec (`tests/e2e/session-strip-1280.spec.ts`) now asserts what is decided. The track gives way
first and only down to its 48 px floor. With the 24 px floor nothing in the row was cut. Past the
floor the row is cut at its right end by what the floor holds back and no more. The context
reading (figure, bar, percentage) stays whole. A fifth case measures the level row: the same holds,
and its cut is the release smoke's plus the level figure's extra width. Each case reports its cut
as an annotation. The spec ran green through a scratch-only harness that swaps the app launch for
that headless page. The builder's version of the spec failed there at "nothing in the row is cut"
(4 px). Each new check failed under a mutant: no floor (the track at 44.3 px, the level row's at
0), and a 6ch note (the 24 px floor's row cut).

Open, for the owner: keep the 48 px floor and accept the cut (4 px on a fresh helper tab, 61 px
with a level), or pick another floor (44 px cuts nothing on the fresh tab but leaves the level
row's cut), or name an item that gives way before the row is cut (the window in brackets, for
example). This fix does not choose.

NIT, the render case "another model starts the level again"
(`tests/unit/renderer/context-meter-one-reading.test.tsx`) passed without the model rule, as its
ranges never met. It is renamed to what it proves (an update outside the level's range starts it
again). A new case gives the other model a 500k level: its first update (8,000 tokens at 2) meets
Fable's range, and the meter reads "8k / 1.0m" and 1%, then "300k / 500k (1.0m)" and 60%. With the
model check taken out of `nextAutoCompactBounds` it fails, as kept bounds would name 400k.

NIT, a 140-character line in the `statusContextReading` comment
(`src/renderer/components/terminal/contextPercent.ts`) is wrapped to the file's width.

NIT, the session store imported `AutoCompactBounds` from a component module. The interface is now
in `src/shared/types.ts` beside `StatuslineData`, and `autoCompactLevel.ts`, the store and the
unit test import it from there.
