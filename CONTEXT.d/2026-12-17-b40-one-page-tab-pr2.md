## 2026-12-17 -- PAGE39 pull request 2: one page tab, pin, and the pages keep their view state (ships in beta.40)

Built on cebced789 (the beta.40 line, pull request 1 of PAGE39 already in it: a hidden page does no work,
React Activity, PageHost, usePageCloseEffect), branch feat/b40-one-page-tab. This is pull request 2 and
the last of the lane. The plan said beta.39; it ships in 2.1.3-beta.40, so the changelog lines are in the
existing beta.40 entry.

### What it does

- **The model is one pure file**, `src/renderer/page-tabs.ts`: `{ page, pinned }`, a reducer with four
  actions (open, pin, unpin, close), `tabs()` (the pinned pages in pin order, then the page tab) and
  `viewAfterClose`. App holds it through one `useReducer` (`App.tsx`, `pageTabsReducer`), and the page
  panes still map `tabs()` into one PageHost each, so a page that is not on screen draws nothing.
- **Open**: a pinned page shows its own tab; any other page takes the page tab's place, and the page it
  showed closes (its close effects run once). **Pin**: the page tab's page becomes its own tab and the page
  tab is empty until the next open. **Unpin**: a pinned page on screen moves into the page tab (the page that
  tab held closes); one not on screen closes. **Close**: the view goes back to the sessions.
- **Nothing closes by itself and nothing is saved.** No timer in the model or in App (two source scans in
  `page-tabs-model.test.ts`); no page field in `buildSessionState`, the settings or the model's imports
  (`page-tabs-not-saved.test.ts`).
- **The strip** (`TabBar.tsx`): `[session tabs, scrolling] [More tabs] [pinned page tabs] [the page tab]`.
  The block is `div.tab-pages[data-testid=tab-pages]` (`TabBar.tsx:658`), after the More tabs button, one CSS
  rule beside `.tab-strip` (`styles.css:844`). A page tab is never in the row, never in More tabs and never
  measured (so it cannot make the row a tab longer). It keeps `data-testid="page-tab"`, `data-page`,
  `aria-current`, the icon and label from PAGE_TAB_META and its close button as the next sibling; a pinned
  one carries `data-pinned`.
- **Menu 43, Page tab**, on the tab menu's existing mount (`TabBar.tsx:296` `pageTabMenu`, mounted at
  `:700`): Pin tab or Unpin tab, then Close. A right-click chooses nothing (the page stays where it was), so
  Unpin on a page that is not on screen closes it. Its words are in `menuWords.ts` once (`pinTab`,
  `unpinTab`, `close`). `one-menu.test.ts`: TabBar menus `[10, 11, 43]` at 2 mounts, CONTEXT count 2, the
  inventory 1 to 43. `menu-pins.test.tsx` pins 43 unpinned and pinned.
- **Keyboard**: Ctrl+Tab still walks sessions, then the pinned pages, then the page tab
  (`useKeyboardShortcuts.ts`); Ctrl+W closes the page on screen (`:143`) and goes back to the sessions.
- **Tokenomics keeps its list** (addendum, below).

### Defaults taken for the owner's open questions (to change on a word)

1. Pin is through the right-click menu 43 (Pin tab, Unpin tab); no new glyph on the tab.
2. Nothing is saved: after a restart the app opens on the sessions, with no page tab and no pins.
3. Unpin on a page that is on screen moves it into the page tab; off screen it closes.

### Designs dropped

- A pin glyph or a lock mark on the tab: the brief said no new glyph. The pinned tab has no cue beyond
  `data-pinned` today. This is a point for the UX review.
- Page tabs inside the scrolling row with a sticky end: they would be measured, scrolled out of sight and
  listed in More tabs.
- Saving the pages across a restart: left for a later run (see below).
- The brief's e2e line says right-click the page tab, Pin tab, "two page tabs". The model it states is
  that a pin leaves the page tab empty until the next open, so there is one tab after the pin and two after
  Logs is opened. The e2e test follows the model.

### The addendum: a page keeps its view state across a hide and a show, and only refreshes its data

The page host runs a page's effects again at every show. One page reset the reader's place in that read; the
other nine were read for it. Each of the ten, by its code and its test:

1. **Tokenomics: it did, now fixed.** `init()` called `refresh()`, which wrote `sessions: page.rows` and
   `nextCursor` from the first page, so a reader who had pressed Load more came back to 50 rows. `init` and
   `refresh` take `{ keepList }`; the page passes it when it is shown again (not when it is opened,
   `TokenomicsPage.tsx:214`), and a pass that ends on screen keeps it too. The list is read again as many rows
   as were loaded, 200 an answer at most (main caps `limit` at 200), in turn past that. A filter change,
   a search and an open still start from the first page. TK1 is intact: the page still tells main it is on
   screen at show and hide, and the store is disposed at hide (`tokenomics-page-hold.test.tsx`, five new
   cases beside the old ones; the open session detail, the Rescan word and the search are PR 1's cases in
   `page-hidden-idle.test.tsx`).
2. **Logs: kept.** The loaded window and the jumped-to hit are kept; no loading row comes up
   (`page-hidden-idle.test.tsx`, PR 1).
3. **Insights: kept.** The report stays drawn, no spinner; the open confirmation is closed only by a changed
   choice (`useOnChange`); `loadCatalogue` only re-reads the catalogue and selects a run only when none is
   selected, so the run the reader chose stays (`insightsStore.ts`).
4. **Orchestration preview (the `cloud-agents` view): kept.** The chapter and the selection trail live in
   `usePreviewState` state; the board goes back to the top only when the chapter changes (`useOnChangeLayout`),
   and the focus is restored once per selection. The chapter strip is centred again at each show on purpose:
   a hidden strip loses its scroll. No camera or user-set view is held in the scene.
5. **Machines: kept.** A name half written keeps its caret, a name typed and not sent is not put back, a
   new name stays until the list confirms it (PR 1 cases).
6. **Agent tools (`vision`): kept.** The page holds no view state beyond what it reads: the in-use list is
   read again at a show (data only) and on each window focus; there is nothing to reset.
7. **Memory: kept.** The search text, the opened projects (`opened`), the lit row and the deleted-note
   ledger are state; the first-paint open is guarded by a ref so it happens once; `useMemoryMap` reads again
   at a show and keeps the last readings (`kept`). The one thing that goes at a hide is a half-done Delete
   confirmation (the `armed` and `word` marks), which is cancelled on purpose.
8. **Accounts: kept.** The open bar, the chosen context, the edit drafts and the cards' order basis are
   state; the effects that run again at a show are keyed on the data (`baseKey`, `keysNow`) and only drop
   edits the data has caught up with. Accounts added while it is open keep leading their group.
9. **Settings: kept.** The tab asked for is applied once per request, not at each show (PR 1 cases: a link
   that names another tab opens it; a show carrying the same request changes nothing).
10. **Feature Guide: kept.** The section, the search, the question and the card asked for are state; the
    card is scrolled to once, not at each show (PR 1 case).

`page-hidden-idle.test.tsx` is closed against ViewType (a view with no case fails it), so a page added later
has to be listed there, and a case for what it keeps, before it can ship.

### Commits, red then green

1. `9e3826252` test: model tests and the not-saved guard, RED (the model file did not exist: both failed to
   import). `a4966b1ef` feat: `page-tabs.ts`, App through one reducer, the keyboard hook and TabBar prop
   types, the machines-focus text pin: GREEN (23 of 23).
2. `ad89ffe0f` test: the strip tests, tab-order, keyboard-tab-cycle, one-menu, menu-pins, no-sentence-ui:
   RED, 17 tests failed (strip: the block, scroll ends, More tabs, menu 43, pin, unpin, close, an hour of
   fake time, the CSS rule; one-menu rules 3 and 4; the two menu-pins). `0975c9cd0` feat: the TabBar block,
   menu 43, words and the CSS rule: GREEN (60 files, 1,133 tests with the neighbours).
3. `8f2cece93` test: the Tokenomics list cases, RED (3 failed). `460c8eca2` fix: GREEN (11 Tokenomics files,
   204 tests).
4. `6e97c07df` test(e2e): the one new test in `views.spec.ts`. It is not run by any `ci.yml` job (that spec
   is not named in the workflow), so the run on the VM is where it and its dark and light shots of the strip
   happen.
5. `635220bf0` docs: the surfaces (below).

### Mutants (each turned its named test red, then restored)

- open adds a second page tab: `page-tabs-model` (another page replaces..., by replacement/close/unpin) and
  `page-tab-strip` (three pages opened, the replaced host goes, a pinned page stays): 5 red.
- the page tab drawn inside the scrolling row: `page-tab-strip` "after More tabs, outside the scrolling row"
  and 14 more: 15 red.
- a page listed in More tabs: `page-tab-strip` "More tabs never lists a page" and "never makes the row a tab
  longer": 2 red.
- close goes to another page instead of the sessions: `page-tabs-model` `viewAfterClose`, and two strip
  close tests: 3 red.
- a timer that closes the page tab: `page-tabs-model` "App closes a page tab on a press ... and on nothing
  else": 1 red.
- pin leaves the page in the page tab as well: `page-tabs-model` (3) and `page-tab-strip` (5): 8 red.
- a page field written into the saved session state: `page-tabs-not-saved`: 1 red.

### The surfaces

Done: `changelog.ts` (a feature line and a fix line in the beta.40 entry) and `CHANGELOG.md`;
`app-knowledge.ts` (the pages section, the Machines line "opens in the page tab like them", the shortcuts:
Ctrl+Tab and Ctrl+W); `tips-library.ts` (`tip.pages-as-tabs` rewritten, id kept); `GuidedTour.tsx`
("Everything has a home"); `training-steps.ts` (the Tips and Shortcuts step, both variants); `README.md` (a
bullet); `docs/USER_GUIDE.md` (a bullet); `docs/agent-conventions.md` ("1 to 43"). Needs nothing: no
known-issues entry (nothing ships with a workaround); no README screenshot (none shows the strip: the
sidebar shot was already taken off); no new onboarding step, so no `sinceVersion`.

### ADR-009 note

No ADR-009 path is touched: no IPC, preload, Conductor MCP server, PTY argv, credential or keychain code,
updater verification, webPreferences or runtime-dependency major. The change is renderer-only, plus one
store. No adversarial pass was run, and none is owed. The SSH statusline radius is untouched, so the live
matrix is not owed.

### What PR 2 leaves for later runs

- The `active` props and the `useSurfaceOnScreen` gates stay as they are. With one host per page, a hidden
  page is already idle through PageHost; removing the duplicate gates is a separate, smaller change.
- Saving the pages across a restart (default 2 above): a decision for the owner, then the model's shape is
  what would be written, and `page-tabs-not-saved.test.ts` is the guard to change on purpose.
- A visual cue for a pinned tab, if the review asks for one.
- The Double Review (Opus, twice; Fable on a screenshot, light and dark) is the orchestrator's; a follow-up
  mockup may be owed.
