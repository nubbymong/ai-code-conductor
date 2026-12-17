## 2026-12-17 -- PAGE39 pull request 2: one page tab, pin, and the pages keep their view state (ships in beta.40)

Built on cebced789 (the beta.40 line, pull request 1 of PAGE39 already in it: a hidden page does no work,
React Activity, PageHost, usePageCloseEffect), branch feat/b40-one-page-tab. This is pull request 2 and
the last of the lane. The plan said beta.39; it ships in 2.1.3-beta.40, so the changelog lines are in the
existing beta.40 entry.

### What it does

- **The model is one pure file**, `src/renderer/page-tabs.ts`: `{ page, pinned }`, a reducer with four
  actions (open, pin, unpin, close), `tabs()` (the pinned pages in pin order, then the page tab),
  `paneOrder()` and `viewAfterClose`. App holds it through one hook, `hooks/usePageTabs.ts` (the state, and
  show, close, pin and unpin, each made once), which the strip's test harness uses too, so the wiring the
  tests cover is the wiring that ships. The page panes map `panes` (the pages' own fixed order, PAGE_ORDER),
  not `tabs()`, into one PageHost each, so a page that is not on screen draws nothing and a pane never moves
  in the DOM when the strip's order changes.
- **Open**: a pinned page shows its own tab; any other page takes the page tab's place, and the page it
  showed closes (its close effects run once). **Pin**: the page tab's page becomes its own tab and the page
  tab is empty until the next open. **Unpin**: a pinned page goes into the page tab and is shown, from wherever its tab was pressed (the
  page that tab held closes). **Close**: the view goes back to the sessions.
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
  `:700`): Pin tab or Unpin tab, then Close. A right-click chooses nothing (the page stays where it was), and Unpin
  shows the page it moves, so it has one result wherever it is pressed. Its words are in `menuWords.ts` once (`pinTab`,
  `unpinTab`, `close`). `one-menu.test.ts`: TabBar menus `[10, 11, 43]` at 2 mounts, CONTEXT count 2, the
  inventory 1 to 43. `menu-pins.test.tsx` pins 43 unpinned and pinned.
- **Keyboard**: Ctrl+Tab still walks sessions, then the pinned pages, then the page tab
  (`useKeyboardShortcuts.ts`); Ctrl+W closes the page on screen (`:143`) and goes back to the sessions.
- **Tokenomics keeps its list** (addendum, below).

### Defaults taken for the owner's open questions (to change on a word)

1. Pin is through the right-click menu 43 (Pin tab, Unpin tab); no new glyph on the tab.
2. Nothing is saved: after a restart the app opens on the sessions, with no page tab and no pins.
3. Unpin moves the page into the page tab and shows it. (First built as: on screen it moves, off screen it
   closes. The review found that on a right-clicked tab, which is not on screen, that did what Close does
   under another name; the reading kept is the one with one result for the word. The other reading, Unpin
   always closes, is still open to the owner.)

### Designs dropped

- A pin glyph or a lock mark on the tab: the brief said no new glyph. The cue a pinned tab has instead
  (review round 1) is typographic: the page tab, the one the next page replaces, is in italics, a pinned
  tab upright, and a pinned tab reads "<page>, pinned" to a screen reader and in its tooltip. A mockup of it
  for the owner is still owed, since any mark is a new part on the tab (see the review round, finding 8).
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
store. No adversarial pass was run: betas defer ADR-009, and the pass is deferred to the one round before
stable (owner 2026-11-15), not waived. For that round, one effect on sign-ins, from PAGE39 as a whole:
the cleanups that cancel a GitHub device sign-in (`OAuthDeviceFlow.tsx`) and end an account sign-in
(`useSignInRun` in `AddProviderAccountDialog.tsx`) run on the close-only hook `usePageCloseEffect`. A hide
(switching to a session tab) no longer ends a sign-in, but a REPLACEMENT does: opening another page closes
Settings, so a sign-in started there is cancelled, which on the base (several tabs) it was not. The brief
asks for this (a replaced page is a real close) and What's New says so; how a sign-in is stored is
unchanged. The SSH statusline radius is untouched, so the live matrix is not owed.

### What PR 2 leaves for later runs

- The `active` props and the `useSurfaceOnScreen` gates stay as they are. With one host per page, a hidden
  page is already idle through PageHost; removing the duplicate gates is a separate, smaller change.
- Saving the pages across a restart (default 2 above): a decision for the owner, then the model's shape is
  what would be written, and `page-tabs-not-saved.test.ts` is the guard to change on purpose.
- The owner's call on what replacing a page loses (review round 1, finding 9, below), and a mockup of the
  pinned tab's cue (finding 8): both go to the owner before this merges, as the plan says.
- Removing the `onClose` props of the six pages that have one (a page's own x now closes its tab through the
  page body), once the page body's close is the only one.
- The Double Review (Opus, twice; Fable on a screenshot, light and dark) is the orchestrator's.

### Review round 1: what each finding became

Fixed in new commits on top (the red tests are committed before their fixes):

1. **A newer Tokenomics read was overwritten by an older one (major).** `refresh()` takes a number
   (`refreshSeq`); a read that is not the newest when its answers come shows nothing, and a list read in
   turn stops asking once overtaken. Red: `tokenomics-page-hold.test.tsx` "a filter changed while the rows
   are read back shows the new filter" (300 rows, main answering one at a time, first in first out).
2. **A hidden page kept fetching (minor).** The same loop stops when `dispose()` moved `generation`, and
   lets go of the spinner. Red: "a page hidden while the rows are read back sends no more reads after it said
   it is off screen". Both reds were committed first (`53a9f8131`), then the fix (`9414fb9f8`).
3. **An unpin could put the reader back at the top.** The panes are drawn in PAGE_ORDER, not the strip's
   order, so no pane moves in the DOM (a MutationObserver in `page-tab-strip.test.tsx` sees no removal across
   an unpin with two pins; `page-tabs-model.test.ts` closes PAGE_ORDER against ViewType and PAGE_TAB_META).
4. **The block could run past the strip (minor), and the changelog said it could not.** One `.tab-pages`
   rule now: half the strip at most (`max-width: 50%`), `justify-content: flex-end` with
   `overflow-x: clip`, so with too many pins the left ones give way and the page tab, last, stays whole. The
   What's New line says what is true. Measured in headless Chrome with the real rules (`measure.mjs` in the
   lane's scratch folder): 940px strip, ten page tabs: the last tab ends at the strip's edge (before: 103px
   past it); 800px, eight: at the edge (before: 53px past).
5. **No test covered App's own wiring (minor).** The state and its four handlers moved into
   `hooks/usePageTabs.ts`; App and the strip harness both use it (`use-page-tabs.test.tsx`, 9 cases, and
   text pins that App calls it once and draws `panes`).
6. **The ADR-009 note** (above) says what a replacement does to a sign-in and that the pass is deferred, not
   "not owed"; What's New says it too.
7. **Wording**: tips, README, training steps and the user guide agree with what Unpin does now.
8. **A pinned tab looked the same as the page tab (major UX).** Fewest parts: no glyph. The page tab (the
   one the next page replaces) has its name in italics, a pinned tab upright (`.tab-pages > .tab:not([data-pinned])
   .tab-nm`), a pinned tab's label and tooltip read "<page>, pinned", and the block is a group named Pages.
   Seen in the built app by `sidebar-refresh.spec.ts` (computed font-style read, shots). A mockup of the cue
   is still owed to the owner (the plan's rule: any mark is a new part); italics are the cue the first reading
   of the review offered with no glyph.
9. **Replacing a page loses what was half done on it (major UX): NOT changed in code, on purpose.** The
   brief's model is that opening another page replaces what the page tab shows and the page it showed closes
   (`page-tabs.ts` `open`; the owner's own words, "opening another page replaces what it shows"). The review
   itself calls the fix the owner's call. What this PR does instead: What's New, the Feature Guide, the user
   guide and the tip say plainly that a page the next one replaces is closed and a pin keeps it, and a switch
   to a session tab keeps it. The options for the owner, fewest parts first: (a) a page with a bar or a form
   open is kept as its own tab when another page opens; (b) a link pressed on a page keeps the page it left;
   (c) leave it, and make Pin one visible press (a new part on the tab). Default taken: leave it (c without
   the press). Whichever is chosen needs the test the review names (Add machine half filled, How it works
   pressed: the form is still there).
10. **Unpin had two results (major UX).** Now one: it moves the page into the page tab and shows it, from
    wherever it was pressed; the reducer lost its `shown` flag, so it also lost its second result. This
    changes the third default above on the review's word (named above).
11. **Page tabs kept their full width while session tabs went out of sight, and the width followed the
    name (minor UX).** One width, 136px (nine of the ten names fit whole; Orchestration preview ends in an
    ellipsis and its tooltip), and a block that takes half the strip at most, so the session tabs keep the
    other half. This is a cap, not a strict priority: giving the pages way before ANY session tab goes out of
    sight would squeeze the page on screen to an icon whenever there are many sessions, so the cap is the
    reading kept (a 1100px strip, three pins and the page tab, measured in headless Chrome: 544px for the
    pages and 515px for the session row, where the review measured 535px and 496px; the gain is the one
    width, the icon fallback and the page tab never leaving the strip, not much more room). Say if the
    owner wants a lower cap.
12. **At the narrow end a page tab was a 3px sliver (minor UX).** The tabs shrink together to 56px (their
    icon) and the name goes at 99px and under (a container query on the tab); then the left pins give way.
    `sidebar-refresh.spec.ts` reads the built app at 860px (whole names, one width) and 540px (icons only,
    last tab inside the strip) and shoots both.
13. **Two buttons named Close, one above the other (minor UX).** A page's own x (six pages have one) now
    closes its tab and shows the sessions, through the page body (`PageActions.onClosePage`,
    `PageBody`'s `closeThis`; the Feature Guide gained an `onClose` prop). Red: "a page's own close button
    closes its tab" in `page-hidden-idle.test.tsx`, six pages, and the four that have no x are read to have none.
14. **The strip with a pinned tab and More tabs had never been seen in the built app (minor UX).** The shots
    are in the tab headers test of `sidebar-refresh.spec.ts`, which the dispatched Snap e2e job runs (no new
    test, so the job's time budget does not move): two pinned pages, the page tab, More tabs counting the
    rest, dark, light and squeezed (`page-tabs-dark.png`, `page-tabs-light.png`, `page-tabs-narrow.png`).
    The window cannot go under 1280px, so the main column is held to 860px and 540px as stand-ins for the
    sidebar at its widest. `views.spec.ts` is still named in no job; its Unpin line follows the new rule.

Commits of the round, red then green: `53a9f8131` (Tokenomics reds: 2 failed) then `9414fb9f8`; `0668f4b58` (the
hook, the pane order, one Unpin result, the pinned naming and the CSS: 7 failed and two files that could not
import) then `50f9446ee`; `d4c47e840` (surfaces); `af469a83a` (the Snap-run shots).

Mutants of the round (each applied, its named tests run, restored; the tree was clean after): an older read
not dropped (1 red); a page that left keeps asking (1 red); panes in the strip's order (3 red in the model, the
hook and the strip's DOM test); Unpin does not show the page (2 red); a pinned tab not named pinned (1 red);
a page's own close only shows the sessions (2 red: the page test and the machines text pin); the block at
60% (1 red); App with a second reducer (1 red); App mapping the strip's order into panes (1 red); the reducer
unpin that leaves the page tab as it was (9 red).

Known and left: the commit `0668f4b58` (red tests) has a 121-character subject (commitlint's limit is
120; its hook did not stop it, CI only lints the pull request title). It is not amended.
