## 2026-12-24 -- Left panel: no scrollbar, and groups only

Two changes to the left panel, built for the beta.44 line on top of the beta.43
integration tip. Only the first pull request of the lane is here.

### What changed

- The Saved list, the Running list and the Left running cards draw no
  scrollbar. While there is more above or below, a chevron (40 by 24 px) lies
  over that edge (`sidebar/ListEdges.tsx`). A press moves a page less a card,
  holding it goes on. The wheel, the trackpad, touch and the keys move the
  lists as before, the wheel with the pointer on a chevron too. The chevrons are
  out of the tab order, and a press on one does not take the keyboard focus: it
  stays where it was, also when the press takes the chevron away. While
  something is dragged the chevrons take no pointer events, so a drop reaches
  the row under them. A card that a key rings or moves, or that gets the ring
  when its neighbour is closed, comes into sight at once. Each list's box is a
  layer of its own, so the search's suggestions lie over the chevrons and take
  their own click.
- Where a chevron stands, a still fade (28 px) lies under it over that edge,
  from the list's own background to nothing, in dark and light. A list box with
  the focus on it has a thin frame in the app's accent colour, inside the box.
- Left running was a third box with a bar of its own, so it got the same
  chevrons.
- The panel has configs and groups. The sections of an earlier version are
  mapped into groups at start (`utils/foldSections.ts`): a section's groups stay
  where they were, its own configs become a group of the section's name (or join
  a group of that name inside the section), and groups of no section follow. The
  section's name goes in front of a group's name only where two groups of the
  panel would otherwise have the same one.
- Nothing is written at a start. The first change to the configs or the groups
  writes the mapped groups, then the configs, then the mark `sectionsFolded`,
  each only when the one before is on the disk. `config-sections.json` is never
  written or deleted by this build and every record keeps its `sectionId`, so an
  older build started on the same data draws its sections again, with the groups
  still in them.
- The old menu of a saved group's heading held section entries only (menu 3,
  retired in the menu inventory with the reason). The heading has a new one
  (menu 48): Start all, Rename and Delete. A right-click anywhere on the
  heading opens it, on the group's name too, as in Running: the name no longer
  renames on a right-click. A double click on it renames, as before.
- A group stays in Saved until you delete it, also when it is empty. Before, a
  group was drawn only once a config was in it, and with sections gone that made
  New, Group look as if it had failed. An empty group shows its count 0, Start
  all is off, and it takes a config dropped on it; a group just made is scrolled
  into sight. Running and the search draw no empty group.
- The small arrow beside a heading turned the wrong way (right while open, up
  when folded). It points down while the list is open and right when it is
  folded, for groups, Ungrouped, Quick Start and Left running.

Rare cases of the mapping, named plainly:

- A section "Work" with a group "Work" in it, beside a group "Work" of no
  section: both stay "Work" (no "Work: Work"), so the panel has two groups of
  one name.
- Where a section's own loose configs join its group of the same name, they
  move to just after that group's configs in the one list of configs, so the
  order of the pins in Quick Start can change too.
- A section with nothing in it makes no group.
- A group or a section without a name, in a damaged file, does not stop the
  mapping.

### Places that knew a section

Changed: `Sidebar.tsx`, `sidebar/sidebarMenus.tsx`, `sidebar/index.ts`,
`sidebar/sessionsPanelState.ts`, `sidebar/SectionHeader.tsx` and
`sidebar/SessionSectionHeader.tsx` (deleted), `lib/sessionOrder.ts`,
`TabBar.tsx`, `ConductorServicesPanel.tsx`, `statuses/useMachineParts.ts`,
`stores/configStore.ts`, `stores/sessionStore.ts`, `stores/appMetaStore.ts`,
`utils/configHydration.ts`, `ConfigEditor.tsx`, the config editor's `draft`,
`groups`, `places`, `summaries` and `hints`, the sample data of the README
pictures, the seed of the live matrix, and two end-to-end specs.

Kept on purpose: the sections of the command bar (a different thing: groups of
command buttons); the main process's name for `config-sections.json` and the
old move from local storage; `utils/reorderLoose.ts` (its test is pinned).

Product code in `src`: 634 lines in, 852 out.

### ADR-009 note

None of its paths: renderer only. No IPC or preload channel, no argument of a
terminal, no credential, updater or window setting changes. To try from outside:
odd or very long section and group names, ids that begin `section-`, and a
config that names a group no file has. Names are drawn as text.

### Lines for the beta.44 entry

- What is new: "The session list has no scrollbar. When there is more above or
  below, a chevron shows at that edge."
- What is new: "The left panel has groups only. Your sections show as groups, in
  the same order."
- What is new: "A group stays in Saved until you delete it, also when it is
  empty."
- What is new: "The small arrow beside a group's name now points down while its
  list is open, and right when it is folded."
- What is new: "Right-click a group's name for its menu; double-click it to
  rename."
- app-knowledge, tips, README and USER_GUIDE lines that this made untrue are
  changed in this branch. No new tip.
- README pictures still show sections and a scrollbar: take them again when the
  pictures are next made (their sample data has groups now).
- Guided tour and Feature Guide cards: nothing to change.

### Left for the later pull requests of this lane

The canvas library's index, Restart and a new conversation in the card's menu,
the helper that is always on, and Switch account in one dropdown.
