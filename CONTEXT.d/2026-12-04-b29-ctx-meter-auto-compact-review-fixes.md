## 2026-12-04 -- beta.29: review fixes for the context meter's auto-compact level (planning #525)

The review of the planning #525 build found one MAJOR and three NITs. Each is fixed on the same
branch. Round 1 measured the MAJOR and left one choice for the owner; round 2 made it, as the
lead's call (below).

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

Round 1 changed the spec (`tests/e2e/session-strip-1280.spec.ts`) to assert the 48 px floor and
measure what it cut (a fifth case for the level row), ran it green through a scratch-only harness
that swaps the app launch for that headless page, and left the choice to the owner: keep the
48 px floor, pick another, or name an item that gives way before the row is cut.

Decided, round 2 (4 Dec 2026): the lead's call while the owner is away, under the owner's
standing rule of 11 Nov 2026 ("i honestly just want this done in the most intuitive way - no more
questions"), deciding by what the user sees. It stands open to the owner's override. What the
owner approved on the canvas (version 2) is the figure "258k / 400k (1.0m)" and the percentage,
bar and colour measured against the auto-compact level, and the same percentage on the sidebar
card. The 48 px floor was a mockup detail the lead added; the owner never asked for it. A user at
1280 px sees clipped text at the row's end, and that is what this removes:

- At 1280x768 on a helper tab nothing in the strip's row is to be cut: on a fresh tab, on a Fable
  5.2 tab with a level, and on a working session with a level.
- As the strip tightens, the context track gives way first, from 64 px down to the 24 px floor it
  had before planning #525 (`min-w-6`). Only then does the window in brackets, " (1.0m)", drop,
  whole, so the strip reads "258k / 400k"; the figure's title keeps "258k / 400k (1.0m)", one hover
  away. With no level the figure is "258k / 1.0m" and nothing drops from it.
- The percentage and the "tokens / level" part are never cut. The 70/85 colour steps, the level
  and the sidebar card are unchanged.

How, in CSS alone (no resize listener; `src/renderer/components/session-strip-layout.ts`,
`STRIP_CONTEXT_GIVE_CLASS`): the track and the window share a give box, a reversed wrapping flex
row with the track first in its order. A flex line takes its items in that order, so the window is
the item that moves to a second line, which the one-line box clips away. The track's line counts
the track at its 24 px floor and grows it to 64 px with the room left, so the window stays while
the track at its floor fits beside it, and the room it frees goes back to the track. The window is
drawn where the figure ends, so with room the row is as wide, to half a pixel, as the figure drawn
whole. With the context bar turned off the figure keeps its window in its own text, as there is no
track to give way first.

Measured with the same headless probe (1024 px strip, helper tab, 212.9 px controls), before
planning #525 (619eb1dbd), at round 1 (0f655c4f2) and now:

- Fresh tab, "500 / 1.0m": 0 px (the track 44.3 px); 4 px; 0 px (the track 44.3 px).
- Fable 5.2 tab, "258k / 400k (1.0m)": no level figure before; 61 px; 0 px (the window dropped,
  the track 29.3 px, as the room the window freed went back to it).
- Working session with a level: its "250.3k / 1.0m" row was cut by 73 px before ("-38" cut by
  20.4 px of 23.3, "2h 14m" gone, the reset texts given way, the track at 24 px); 128 px; 62 px
  (the window dropped, the track at 24 px, "-38" cut by 10 px of 23.3, "2h 14m" gone).

So the first item holds for the first two cases and not for the third. That row was already cut
before planning #525, and with the window dropped it is cut by 11 px less than then. No further
give-way item is invented here: the 62 px residue, with "-38" and "2h 14m" at the row's right end,
is an open point for the owner.

Tests. The spec's first and fifth cases assert nothing in the row is cut (its scroll width within
1 px of its client width, the track whole in its box, the context reading inside the row), and the
track at or above 24 px. The fifth also asserts the window hidden at 1024 px with the figure's
title, the window shown where the figure ends when there is room, and, bisecting the strip's width,
the track at its floor at the last width that still shows the window. A sixth case, the working
session with a level, asserts the window dropped, the track at its floor, the context reading
whole, and the row cut no more than before planning #525, and notes its residue. The spec ran
green (6 of 6) in the scratch headless harness, and red under three mutants: the 48 px floor put
back on the track (cases 1, 5 and 6; the track pushed 3.7 px and 18.7 px out of its box), a 48 px
floor on the track and its box together (the row cut by 4 px and 19 px), and a box that does not
wrap (cases 5 and 6; the window never drops). The unit tests (`context-meter-one-reading.test.tsx`,
`session-status-strip-remote-usage.test.tsx`) pin the window's own element, the figure's title,
the give box's classes and the 24 px floor class; they fail under the same mutants and under a
strip that never draws the window as its own element. The e2e spec has still run only in that
harness, not in the app.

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
