## 2026-12-07 -- beta.31 lane L9: drag to reorder inside a group, and Alt+Up / Alt+Down (planning #542)

Premise: the owner asked for it ("I want to beable to drag to reorder items within a group"),
approved the beta.31 scope on 2026-12-07, and answered the ticket's proposals "Yes please": a
new session in a reordered group goes at the bottom, and Alt+Up / Alt+Down are in scope with
the same rule. Before this lane session cards had no drag at all, and config rows dragged only
in the loose list. Built from plan v4, section 3.6, steps L9.1 to L9.5.

### The rule

- The store's one flat array stays the only source of order (sessions: the sidebar, the tab
  strip and the saved session set all read it; configs: the Saved tab and configs.json).
- A row moves only inside the list it is drawn in: one group, one section's loose list, or the
  unsectioned loose list. A drop on any other list does nothing and is not offered (no
  preventDefault on dragover, so no drop cursor and no line).
- A move permutes only the array slots that list's members hold
  (`src/renderer/utils/reorderWithinScope.ts`). Every other row keeps its index, so no other
  group's order can change. A property test proves it: 5,000 random lists and scopes for the
  drag and 2,000 for the keys; no row outside the scope ever changes index.
- The lists are built from the same values the JSX draws (`scopeIndex` in `Sidebar.tsx`), so a
  config naming a removed group (drawn loose) moves among the loose, and a session follows its
  config's group. On the Saved tab the lists are the search-filtered lists, so a row hidden by
  the search keeps its index.
- The stores act on their live array at the moment of the drop or key, never on a render's
  copy: `sessionStore.reorderSessions` and the hardened `configStore.reorderConfigs`, which now
  refuses an order that drops, adds or repeats a config, keeps each config's newest record, and
  does nothing (no save) for an unchanged order.

### What changed

- L9.1: `reorderWithinScope` (new, pure) with `neighbourInScope`, `moveWithinScope`,
  `scopeIndex`, `dropPlaceAt`; `reorderLoose` is now a call of it.
- L9.2: Running tab: session cards drag inside their list (`SessionRow` drag props).
- L9.3: Saved tab: config rows drag inside a group and a section's loose list too.
- L9.4: Alt+Up / Alt+Down move the focused card or row one place inside its list; nothing moves
  at either end. The Running list's arrow keys now walk the cards in the order on screen
  (collapsed groups skipped), not the array. Config rows are focusable. A moved row keeps the
  focus (React restores the focus to an element it moves; the tests emulate the browser's
  blur on a move to prove it).
- L9.5: a 2 px accent drop line on the side of the row a drop would land on, drawn only where a
  drop would move something; it replaces the config row's old top-border mark.

### Persistence

Sessions are saved in array order and restored in it (`session-persistence.ts`); configs save
through `saveConfigNow`. A new session is appended, so it lands at the bottom of its list. A
test reorders, saves, restores and reads the same order back.

### ADR-009

No security-sensitive path is touched: renderer only (sidebar, two row components, two stores,
a pure util); no IPC, preload, PTY argv, credential, updater or webPreferences change. Nothing
for #320.

### Follow-ups

- `sessionInstanceOrdinals` (`savedConfigsView.ts`, not this lane's file) numbers a config's
  live instances by array order, so a reorder of two sessions of one config swaps their #1/#2.
- `reorderLoose` has no product caller left (its test still pins it).
- The tip, the Feature Guide entry and the changelog line belong to lane L11.
- Tested in jsdom unit tests only; the drag has not been tried in the running app.
