## 2026-12-24 -- Left panel: no scrollbar, and groups only

Two changes to the left panel, built for the beta.44 line on top of the beta.43
integration tip. Only the first pull request of the lane is here.

### What changed

- The Saved list, the Running list and the Left running cards draw no
  scrollbar. While there is more above or below, a chevron (40 by 24 px) lies
  over that edge (`sidebar/ListEdges.tsx`). A press moves a page less a card,
  holding it goes on. The wheel, the trackpad, touch and the keys move the
  lists as before; the chevrons are out of the tab order and take no focus. A
  card that a key rings or moves, or that gets the ring when its neighbour is
  closed, comes into sight at once.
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
- The menu of a saved group's heading held section entries only, so it is gone
  (menu 3, retired in the menu inventory with the reason). A right-click on the
  heading opens the sidebar's own menu; on the group's name it renames, as before.
- As a new section before it, a new group is drawn once a config is in it.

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

Product code in `src`: 536 lines in, 825 out.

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
- app-knowledge, tips, README and USER_GUIDE lines that this made untrue are
  changed in this branch. No new tip.
- README pictures still show sections and a scrollbar: take them again when the
  pictures are next made (their sample data has groups now).
- Guided tour and Feature Guide cards: nothing to change.

### Left for the later pull requests of this lane

The canvas library's index, Restart and a new conversation in the card's menu,
the helper that is always on, and Switch account in one dropdown.
