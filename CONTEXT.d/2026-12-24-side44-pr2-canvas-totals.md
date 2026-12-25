## 2026-12-24 -- SIDE44 PR 2: one read for what every tab's Canvas button shows

What changed. A new channel, `canvas:totals`, answers in one call for the tabs
asked about: the canvases each owns with what is owed on each, and the ownerless
ones it may resume. The window names its open tabs beside them, as the ones on
screen. The totals store asks it where each tab asked `canvas:listAll` and
`canvas:listResumables` on its own. Those two channels had no other caller and
are gone, with the four fields of a listed canvas that only the listing's handler
set.

When main is asked. At a start the window makes one call for all its tabs, where
each tab made its own. At a change it asks about the tab that changed, as before.
A change that names a closed tab's session (one of its canvases was deleted) asks
about every open tab. The pushes of one 150 ms go out in one call. No other
tab's figures are read again at a neighbour's push, as before.

How main answers. From the store as it is: `listAllCanvases` for each tab asked
about (the listing answers for one asker), `listResumableCanvases` for what may
be resumed, and each canvas's review counts read once for the whole call.
Ownership, privacy and resume are the same functions as before. Only main leaves
signed-off canvases out.

One difference in what a button shows. A canvas with no rounds file (shown, never
annotated) now counts nothing owed, so the queue list no longer says it could not
be read. A rounds file that is there and cannot be read still gives no count and
keeps that sentence.

Left out. The canvas library is still read whole at the first canvas call and its
records stay in memory. An index that changes that was built and not taken: what
it saved did not pay for the lines, nor for the risk to work a person made.

Seen on the way, not changed: a comment in `canvas-review-store.ts` still names
the bound of the removed listing sweep.

### ADR-009 note

Touches IPC and the preload: one new read, `canvas:totals`, and two channels
removed. It takes a strict payload from the app's own window, two lists of up to
256 session ids (asked about, and open), and answers ids, titles, times, flags,
counts and, of a canvas offered to resume, its kind and the name of the config it was
made under: no path, no folder and no text of a note. To attack: learn of a live other
session's canvas from any part of the answer; get an answer from another sender or
frame; pass a payload of another shape; use the open-tab ids to widen what is
offered to resume rather than narrow it. The adversarial pass is run once before
stable.

### Lines for the beta.44 entry

- What is new: The Canvas buttons on your tabs now share one read.
- What is new: The canvas list no longer says a canvas could not be read when it was only never annotated.
- Feature Guide, tips, README: no line changes.
