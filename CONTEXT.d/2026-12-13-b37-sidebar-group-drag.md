## 2026-12-13 -- beta.37 lane DR37: drag a whole group by its header; the tab bar follows

Lane DR37 (branch feat/b37-sidebar-group-drag, base a1ccfe7c8, the beta.37 integration branch).
The owner on beta.36, 2026-12-13: "i noticed sidebbnar reordering still not there"; before that,
2026-12-10: "the draggable reordering of left bar (which should also then reorder top bar) hasnt
been done yet" and "Yes dragging wihtin a group is fine. BUt when i have one thing in one group i
cant drag the group." The approved roadmap item rm-b35-dr ("Sidebar: drag whole groups; tabs follow
the same order") slipped from beta.35 and lands here. The rule since 2026-12-09: the sidebar and the
tab bar "should mirror each other i.e. top to bottom equals left to right".

### Why it still read as not done (evidence on the base, a1ccfe7c8)

What worked, and is kept: a card drags inside the list it is drawn in (Sidebar.tsx sessionDropAt
1245, card draggable 1327; configs: configDropAt 1135, row draggable 1218), built from the lists the
sidebar draws (configScopes 930, sessionScopes 988), permuting only that list's slots
(utils/reorderWithinScope.ts); Alt+Up / Alt+Down move a focused card (moveSession 1286, the Running
list's keydown 1840) or row (moveConfig 1179, EntryRow.tsx 180). The tab bar already drew the
sessions in the sidebar's order (TabBar.tsx 343, lib/sessionOrder.ts), page tabs after (TabBar.tsx
601); after a drop, a new session (appended, sessionStore.ts 413, so it lands at the bottom of its
list), a close, and a restart (sessions saved in array order, useSessionAutosave.ts 44).

The gap:
1. No group could move. A group's header (GroupHead.tsx, `.grp-head`) took no drag and no key; the
   group blocks (Saved 1582 and 1614, Running 1928 and 1981) took no drop.
2. Nothing reordered groups. The group order is the `groups` array of configStore.ts; the only order
   action was reorderConfigs (282) and addGroup (172) appends, so groups stayed in creation order in
   both tabs, and so in the tab bar.
3. A card alone in its group could not move at all: its list holds only itself, so
   reorderWithinScope refuses a drop on itself (line 42) and any target outside the list (line 51),
   dragover is never accepted, and the drag shows a no-drop cursor. That is the owner's "when i have
   one thing in one group i cant drag the group".
4. The tab bar has no drag of its own (TabBar.tsx: none), so it offered no other way.

### What changed

- Every group drawn in Saved or Running drags by its header to just above or below another group of
  its list: the groups of one section, or the groups in no section (a group whose section is gone is
  drawn there, so it moves there). Its cards go with it: both tabs and the tab bar draw a group's
  cards where the group is. The place comes from which half of the target group's whole block the
  pointer is over (sidebar/GroupBlock.tsx), so a drop over one of its cards lands by the group. A drop
  on any other list, on the group itself or where it already is is not offered (no preventDefault).
  A card's drag is left to the card's handlers; the block acts only while a group is dragged.
- configStore.reorderGroups makes a move only when it changes the order of the list drawn
  (reorderWithinScope is the check), and makes it as a move of the dragged group alone on the live
  array (taken out, put just before or after the target; see the review round below for why not the
  slot permutation). It keeps every record whole and saves config-groups.json in the new order. That is
  the file and shape every earlier version wrote and reads (configHydration.ts reads the array as it
  is), so a stored order from a beta or stable install is read, never dropped, and a downgrade reads
  the new order. A no-op saves nothing.
- Alt+Up / Alt+Down on a focused group header move the group the same way; the header keeps the
  focus; the keys are consumed there, at either end too, so the Running list never moves the card its
  ring is on instead.
- The drop line is the card's (.cd-drop), on the side the group would land on; the drag's picture is
  the whole block; the moved group settles in (a 0.3 s fade up, none under reduced motion).
- The tab bar needed no change: it reads the same group array (sidebarSessionOrder).

Decisions:
- Sections stay put. The approved v8 mockup draws no drag at all (no movable section, no drop mark),
  and the owner, 2026-12-11, asked for sections to go from the left panel (groups only).
- No drag in the tab bar: the code has none, so "a tab drag moves the card" has nothing to follow.
- No explanatory text in the app; the changelog line, the Feature Guide's shortcuts and a new tip
  (tip.sidebar-group-drag; a header drag is not found alone) say it.

### Proof

- Red first: tests/unit/renderer/sidebar-group-drag.test.tsx, 20 of 21 red on the base (no group
  block, no reorderGroups); the green one pins that a row drag still moves inside its group. Green
  with the build, 22 with the copy case.
- Mutants, each red then restored: the scope check dropped from the group drop (a drop outside its
  list is offered); the key handler not stopping the event (the ringed card moves); the changelog
  line changed (the copy case); the Snap e2e job timeout put back to 88 ("expected 88 to be 92").
- Locally: typecheck clean; the 110 test files that import a changed file (Sidebar, the two group
  headers, configStore, styles.css) and the 53 that read the changelog, the Feature Guide or the tips
  all green; the WP1 legacy gate and traceability green.
- tests/e2e/sidebar-group-drag.spec.ts (CI only, the dispatched Snap e2e job): a one-card group
  dragged above another in the built app, the tab bar and config-groups.json read after it, then
  Alt+Down moves it back. Budget: 4 minutes more (start hook 150 s, two tests and the close hook at
  30 s), so the job's timeout is 92, 125 and 124 minutes.

### Review round (independent review, one round)

- MAJOR, fixed: reorderGroups first applied reorderWithinScope's slot permutation, which is safe
  only when the scopes split the array into separate parts. The tabs draw overlapping sets of
  groups (Running only those with a session, Saved those with a saved config), so with groups A, B,
  C and sessions from A and C only, dragging C above A in Running stored C, B, A: Saved then drew A
  below B, and Running and the tab bar did too once B ran. The move is now of the dragged group
  alone, so every other pair keeps its order in every view; Alt+Up/Down goes through the same
  action. Four Sidebar cases with a group drawn in Saved only (drag up, drag down, Alt+Up, the order
  once it runs) and the corrected store case were red on the slot permutation (5 of 26).
- MINOR, fixed: a header that drags showed no cue. A header with the draggable attribute now shows
  the grab pointer, grabbing while held; the fold and the actions keep their own. Pinned by a case
  that reads styles.css, red before the rules.
- NIT, fixed: the GroupDrag type now sits in GroupHead.tsx, built from its props; both headers and
  the Sidebar import it there, and GroupHeader.tsx is again the sole export of its file.
- NIT, fixed: cases for the drop line on a dragleave (kept inside the block, cleared out of it and
  off the page) and for the settle mark's time (gone after 400 ms; a move within it keeps the last
  group's mark for its whole time), each red under a mutant.
- NIT, handed on: docs/USER_GUIDE.md does not name the group drag yet; it goes to the beta.37
  user-facing sweep, as below.

### ADR-009 note (for the pre-stable round)

None. Renderer only: the sidebar, its group header components, one new block component, the config
store and a stylesheet rule; config-groups.json is written through the existing config save. No IPC
channel, preload field, main-process code, PTY argv, credential, updater or webPreferences change.

### For the owner's beta.37 round

- A desktop check of the drag in the real app: the drop line and the settle, the drag picture of a
  long group, and a drop over a collapsed group (the e2e drives the drag with drag events at real
  positions, not a pointer drag).
- docs/USER_GUIDE.md ("Announce, and the order of the sidebar" and its fixed keys table) does not
  name the group drag yet; it was not this lane's file, so it is handed to the beta.37 user-facing
  sweep: a group drags by its header, Alt+Up / Alt+Down on a focused header.
- Done in the beta.37 merge batch (00edc5ef4), so the guide hand-off here and in the review round
  is closed: docs/USER_GUIDE.md has a bullet on dragging a whole group by its header, after the
  sidebar rows bullet, and its fixed keys row names the group whose header has the focus; both are
  pinned in sidebar-group-drag.test.tsx.
- Try the grab pointer on a group header, and a drag in Running past a group that has no session.
