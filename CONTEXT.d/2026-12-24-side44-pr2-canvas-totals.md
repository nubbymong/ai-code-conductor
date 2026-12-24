## 2026-12-24 -- SIDE44 PR 2: one read for what every tab's Canvas button shows

What changed. A new channel, `canvas:totals`, answers for all the window's tabs
at once: the canvases each owns with what is owed on each, and the ownerless ones
it may resume. The totals store asks it once, where each tab asked
`canvas:listAll` and `canvas:listResumables` on its own. Those two channels had no
other caller and are gone, with the four fields of a listed canvas that only the
listing's handler set.

How main answers. From the store as it is: `listAllCanvases` for each tab (the
listing answers for one asker), `listResumableCanvases` for what may be resumed,
and each canvas's review counts read once for the whole call. Ownership, privacy
and resume are the same functions as before. What a button shows is unchanged,
including "could not tell" staying apart from "nothing owed": a canvas with no
rounds file still gets no count, as the listing gave none.

One difference in when. A change now re-reads every open tab's totals in the one
call, not only the tab it names. A change that names a closed tab's session asks
for the open tabs alone, so that tab's other canvases stay offered to resume.

Left out. The canvas library is still read whole at the first canvas call and its
records stay in memory. An index that changes that was built and not taken: what
it saved did not pay for the lines, nor for the risk to work a person made.

Source lines: 168 in, 245 out.

Seen on the way, not changed: a comment in `canvas-review-store.ts` still names
the bound of the removed listing sweep.

### ADR-009 note

Touches IPC and the preload: one new read, `canvas:totals`, and two channels
removed. It takes a strict payload of up to 256 session ids from the app's own
window and answers ids, titles, times, flags and counts: no path, no folder and no
text of a note. To attack: learn of a live other session's canvas from any part of
the answer; get an answer from another sender or frame; pass a payload of another
shape; use the ids (which also count as the tabs on screen) to widen what is
offered to resume rather than narrow it. The adversarial pass is run once before
stable.

### Lines for the beta.44 entry

- What is new: The Canvas buttons on your tabs now share one read.
- Feature Guide, tips, README: no line changes; nothing on screen is different.
