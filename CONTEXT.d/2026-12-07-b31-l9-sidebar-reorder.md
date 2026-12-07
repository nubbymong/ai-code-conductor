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
  The Running tab's keyboard ring is the id of a card (`focusedSessionId`), not a place in the
  list: a launch into a group drawn above it, a collapse and a mouse drag all change the list,
  and a number would then sit on another card (Delete closes the card the ring is on). The
  ring is drawn only while its card is on screen, and comes back with the card when its list is
  expanded. Delete hands the ring to the card after the closed one on screen (before it at the
  end of the list), but leaves it where it is when the card waits for its close dialog (a
  persistent SSH card). Escape clears the selection and the ring even when every list is
  collapsed.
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
- `reorderLoose` (`src/renderer/utils/reorderLoose.ts`) has no product caller left: the sidebar
  calls `reorderWithinScope` for every list. The plan says "reorderLoose becomes a call of it",
  and that is what it is. It is NOT deleted in this lane, on purpose: its test file is pinned
  by `docs/wp1/baseline-test-inventory.json`, and removing a pinned file needs a mapping in the
  WP1 ledger, which this lane may not edit. Delete the util and its test together, with that
  mapping, in a later cleanup (its `grouped configs keep their own index` case is covered by
  the property test in `reorder-within-scope.test.ts`).
- The tip, the Feature Guide entry and the changelog line belong to lane L11.
- Tested in jsdom unit tests only; the drag has not been tried in the running app.

### Scope matrix of what was built and tried

- Built: one renderer path. Every session card is one `SessionRow` and every saved config is one
  `ConfigRow`, whatever the provider (the Claude Code card or the other provider's card), the
  tab kind (local, held, helper, usual SSH) or the host the app runs on (Windows, macOS,
  Linux). Nothing in the drag, the drop line or the keys branches on any of them.
- Tried: jsdom unit tests with local sessions of the first provider only, and the stores' own
  persistence tests. No other provider's card, no held, helper or SSH tab (apart from the
  Delete-key case that uses a persistent SSH record to prove the ring stays while the close
  dialog waits), and the app itself on Windows, macOS and Linux: not tried live.

### For lane L11 (the user-facing surfaces)

- A session has no "Move to group" of its own: it is drawn in its saved config's group. To put a
  session in another group, move its saved config (right-click the config, Move to Group or
  Move to Section).
- The tab strip: the tabs of the reordered group swap places inside their own slots in the
  strip; the tabs of other groups do not move.
