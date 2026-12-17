## 2026-12-17 -- PAGE39 pull request 2: one page tab, pin, and the pages keep their view state (ships in beta.40)

Built on cebced789 (the beta.40 line, pull request 1 of PAGE39 already in it: a hidden page does no work,
React Activity, PageHost, usePageCloseEffect), branch feat/b40-one-page-tab. This is pull request 2 and
the last of the lane. The plan said beta.39; it ships in 2.1.3-beta.40, so the changelog lines are in the
existing beta.40 entry.

### What it does

- **The model is one pure file**, `src/renderer/page-tabs.ts`: `{ page, pinned }`, a reducer with three
  actions (open, pin, close), `tabs()` (the pinned pages in pin order, then the page tab),
  `paneOrder()` and `viewAfterClose`. App holds it through one hook, `hooks/usePageTabs.ts` (the state, and
  show, close, pin and keep, each made once), which the strip's test harness uses too, so the wiring the
  tests cover is the wiring that ships. The page panes map `panes` (the pages' own fixed order, PAGE_ORDER),
  not `tabs()`, into one PageHost each, so a page that is not on screen draws nothing and a pane never moves
  in the DOM when the strip's order changes.
- **Open**: a pinned page shows its own tab; any other page takes the page tab's place, and the page it
  showed closes (its close effects run once), UNLESS it holds unfinished work (the keep rule, review round 2:
  it is pinned instead, below). **Pin**: the page tab's page becomes its own tab and the page tab is empty
  until the next open. There is no Unpin (review round 2): a pinned page leaves by Close alone.
  **Close**: the view goes back to the sessions.
- **Nothing closes by itself and nothing is saved.** No timer in the model or in App (two source scans in
  `page-tabs-model.test.ts`); no page field in `buildSessionState`, the settings or the model's imports
  (`page-tabs-not-saved.test.ts`).
- **The strip** (`TabBar.tsx`): `[session tabs, scrolling] [More tabs] [pinned page tabs] [the page tab]`.
  The block is `div.tab-pages[data-testid=tab-pages]` (`TabBar.tsx:655`), after the More tabs button, one CSS
  rule beside `.tab-strip` (`styles.css:850`). A page tab is never in the row, never in More tabs and never
  measured (so it cannot make the row a tab longer). It keeps `data-testid="page-tab"`, `data-page`,
  `aria-current`, the icon and label from PAGE_TAB_META and its close button as the next sibling; a pinned
  one carries `data-pinned`.
- **Menu 43, Page tab**, on the tab menu's existing mount (`TabBar.tsx:297` `pageTabMenu`, mounted at
  `:701`): Pin tab then Close on the page tab; Close alone on a pinned one. A right-click chooses nothing (the
  page stays where it was). Its words are in `menuWords.ts` once (`pinTab`, `close`). `one-menu.test.ts`:
  TabBar menus `[10, 11, 43]` at 2 mounts, CONTEXT count 2, the inventory 1 to 43. `menu-pins.test.tsx` pins 43
  unpinned and pinned.
- **Keyboard**: Ctrl+Tab still walks sessions, then the pinned pages, then the page tab
  (`useKeyboardShortcuts.ts`); Ctrl+W closes the page on screen (`:143`) and goes back to the sessions.
- **Tokenomics keeps its list** (addendum, below).

### Defaults taken for the owner's open questions (to change on a word)

1. Pin is through the right-click menu 43 (Pin tab on the page tab, Close on both); no new glyph on the tab.
2. Nothing is saved: after a restart the app opens on the sessions, with no page tab and no pins.
3. There is no Unpin (review round 2). First built as: Unpin on screen moves the page into the page tab, off
   screen it closes; then one result (it moves and shows the page, closing the page tab's page). Both could
   close a page the user did not press, so the orchestrator dropped it: a pinned tab's menu is Close alone.
   This is the orchestrator's decision under the delegated scope, not the owner's word.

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
(`useSignInRun` in `AddProviderAccountDialog.tsx`) run on the close-only hook `usePageCloseEffect`, so a
sign-in ends only when its page really closes. (The claude.ai web sign-in is run by main and only followed by
the Accounts page, a poll in `useAccountsPageData`; closing the page does not end it, but the page forgets
it was following, so it is under the keep rule too.) A page really closes in exactly these ways, and the table says which of them can still end a
sign-in after review round 2:

| How a page closes | Ends a sign-in on it? |
| --- | --- |
| Another page opens and replaces it in the page tab (the left rail, the bottom bar, a link on a page, the tips, the keyboard: all through `show` in `usePageTabs`, one `open` action) | NOT any more while the work is there: the keep rule pins a page that holds unfinished work (the sign-in cards say so with `usePageKeep`), so it is not replaced while a card is on it, whether the card was there when the page was left or began while a session showed. A page whose work has ended (the card or the panel is gone, hidden or not) is replaced, not pinned. On the base (several tabs) it did not end either, so this removes the one regression of the model. |
| The user closes the tab (its x, the x in the page's own header, Ctrl+W, menu 43 Close), page tab or pinned | YES, on purpose: the user pressed Close, and it was the same on the base. |
| The app quits | YES, as on the base. |
| The page unmounts for another reason (a sign-in card that finishes or is cancelled while its page is shown) | YES, the point of the cleanup. |
| A hide (a session tab comes to the front) | NO: a hide runs no close effect (PR 1). |

How a sign-in is stored is unchanged. The SSH statusline radius is untouched, so the live matrix is not owed.

### What PR 2 leaves for later runs

- The `active` props and the `useSurfaceOnScreen` gates stay as they are. With one host per page, a hidden
  page is already idle through PageHost; removing the duplicate gates is a separate, smaller change.
- Saving the pages across a restart (default 2 above): a decision for the owner, then the model's shape is
  what would be written, and `page-tabs-not-saved.test.ts` is the guard to change on purpose.
- What replacing a page loses (review round 1, finding 9) is decided: the keep rule is built, as the
  orchestrator's decision under the delegated scope, and the owner is told after round 2 (review round 2,
  below). The mockup of the pinned tab's cue (finding 8) is the one thing still owed: it goes to the owner
  after this merges, with the beta.40 notes, before any mark is built (any mark is a new part). It does not
  hold the merge.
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
9. **Replacing a page loses what was half done on it (major UX).** Round 1 left it as it was; round 2 builds the
   keep rule (below). A correction to the round 1 record: it said the replacement was "the owner's own words,
   'opening another page replaces what it shows'". Those are not the owner's words. The model (opening another
   page replaces what the page tab shows, and the page it showed closes) is the plan's and the orchestrator's,
   built from a swap proposal the owner accepted; the owner's recorded words are only: "OK dont fight it -
   yeah perhaps anchor it to the righ in terms of the tab - but also ensure its not actively drawing things
   when not on screen". The owner was not asked about unfinished work.
10. **Unpin had two results (major UX).** Round 1 gave it one result (it moves the page into the page tab and
    shows it); round 2 drops Unpin altogether (the third default above).
11. **Page tabs kept their full width while session tabs went out of sight, and the width followed the
    name (minor UX).** (Superseded in round 2: the page tab alone has the fixed width, numbers below.) One width, 136px (nine of the ten names fit whole; Orchestration preview ends in an
    ellipsis and its tooltip), and a block that takes half the strip at most, so the session tabs keep the
    other half. This is a cap, not a strict priority: giving the pages way before ANY session tab goes out of
    sight would squeeze the page on screen to an icon whenever there are many sessions, so the cap is the
    reading kept (a 1100px strip, three pins and the page tab, measured in headless Chrome: 544px for the
    pages and 515px for the session row, where the review measured 535px and 496px; the gain is the one
    width, the icon fallback and the page tab never leaving the strip, not much more room). Say if the
    owner wants a lower cap.
12. **At the narrow end a page tab was a 3px sliver (minor UX).** (Reworked in round 2, below.) The tabs shrink together to 56px (their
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

### Review round 2: what each finding became

Decisions of the orchestrator under the delegated scope (named so, not the owner's words; the owner is told
after the round): (a) build the keep rule, no dialog; (b) drop Unpin; (c) this record quotes the owner only in
the owner's own recorded words (finding 9 above); (d) the page tab alone has the fixed width; (e) the Snap shots
include a session tab on screen beside two pins and the page tab, dark and light.

1. **Replacing a page lost the form or the sign-in (major): the keep rule.** A part that holds unfinished work
   calls `usePageKeep(holds)` (`stores/paneOcclusionStore.ts`, beside `usePageCloseEffect`). The page pane
   (`PageHost` `onKept`) reports a change to App; the hook (`usePageTabs` `keep`) holds the set in a ref and
   sends it with the next `open` action (`kept`), and the reducer pins the page the page tab held instead of
   closing it (`page-tabs.ts`). A hide does not let go (the hold is parked while the page is hidden, and a part
   that goes while hidden is let go at once: see round 4), the page's real close does, and the strip's own Close drops a
   page's hold. No dialog. Nothing unpins by itself: a kept page stays a pin when the work is done, until the
   user closes it.
   Class audit. How I searched: every `usePageCloseEffect` and `useOnChange` call site in `src/renderer` (what
   a page ends or starts), every `useState` of a draft, a typed value, a busy flag or a run in the page
   bodies of the ten pages, and every `signIn`, `beginSetup`, `oauth` and `webSignIn` call; the list is closed
   by a census test (`page-keep.test.tsx` "no other file calls it" lists every `usePageKeep(` call site in
   `src`). Wired (file:line, what it keeps):
   - `components/machines/AddMachinePanel.tsx:205`: a field filled (host, user, key file, password, name, a
     port other than 22). A connect or an install needs a host and a user, so it is always a filled form.
   - `components/github/config/OAuthDeviceFlow.tsx:190`: always (the card exists only while a GitHub device
     sign-in runs).
   - `components/settings/accounts/AddProviderAccountDialog.tsx:217` (`useSignInRun`): the dialog is open
     (both the Add account and the Sign in again dialogs use it): the sign-in or setup runs under it.
   - `components/github/config/AddProfileModal.tsx:50`: a token, a label or repos typed, a save under way, or a
     sign-in that is being asked for (no code yet; round 4).
   - `components/github/config/HooksGatewaySection.tsx:147` (the port editor): a port typed and not saved.
   - `components/settings/CustomCommandsTab.tsx:125`: the button dialog open (a button half edited).
   - `components/accounts/bar/ViewEditor.tsx:159`: a view whose name or rules differ from the saved one.
   - `components/accounts/bar/AddAccount.tsx:55`: a name typed over the suggestion, a throwaway chosen, or an
     add under way.
   - `components/accounts/useAccountsPageData.ts:201`: a claude.ai sign-in the page is following.
   - `components/FeatureGuidePage.tsx:96`: a question typed and not sent.
   Not wired, and why: renames commit on blur or Enter (Machines `Bars.tsx`, `Cards.tsx` NameField, Accounts
   `AccountDetails.tsx` `commitName`, `AccountPanel.tsx`), so nothing is held; Settings fields save on change
   (`SettingsPage.tsx` `save(...)`), and its hotkey capture is transient; search boxes and filters are view
   state (Logs, Memory, Tokenomics, the Guide's search); popovers close at a hide by design (`IdentityEditor`);
   the Memory delete confirmation is cancelled at a hide on purpose; Insights runs live in the app-level
   `insightsStore` and its confirm is trivial to redo; the Machines Remove question is a confirmation, not
   work; the `usePageCloseEffect` calls that only clear a mounted flag (`useRemoteMachines`, `useThisComputer`,
   `useMemoryMap`) are not user operations, and `PathHintNotice` is onboarding, not a page.
   Red then green: `d83946a85` (65 tests failed, 45 passed, across five files: the model, the hook, the strip,
   the parts, the page pane) then `fbe4e7d05` (the same five files and `menu-pins`: 247 passed in six files). Mutants,
   each applied, its named tests run and the file restored (every one red): the reducer ignores `kept` (13);
   the hook sends no `kept` (8); `close` keeps the hold (1); a hide lets go (5); a show keeps the parked hold
   (2); a real close tells nothing (1); PageHost drops `onKept` (20); App drops `onKept` (1); and for each of
   six parts, `usePageKeep(false)` or `true` in place of its condition (1 to 4 each).
2. **Unpin closed a page the user did not press (major).** Dropped. A pinned tab's menu is Close alone (menu 43;
   `menuWords.ts` lost `unpinTab`; the hook, the model, TabBar and App have no unpin, read by a source scan in
   `page-tabs-model.test.ts`); the e2e step in `views.spec.ts` right-clicks a pinned tab and reads one item.
3. **The record misquoted the owner (major, record).** Corrected above (finding 9), and the ADR-009 note
   lists every way a page closes and which the keep rule stops.
4. **Tokenomics refresh starvation (minor).** Four passes faster than one read each started a read, and each
   newer one dropped the older one's answer, so the figures never moved. Now one read at a time: a pass during a
   read asks for ONE more read when it ends (never four), an answer is dropped only when the filter changed or
   the page left (not for being older), a `loadMore` answered for another filter adds nothing, and a page that
   left asks for nothing more and lets go of the spinner. Red `5d1dc7239` (3 failed, 15 passed), green
   `661cfd769` (18 passed; nine neighbouring Tokenomics files, 181 passed). Mutants: coalescing off (2 red),
   the filter check always false (2 red), the page-left check always false (2 red).
5. **Page tab width (minor).** The page tab alone has the 136px width; a pinned tab is as wide as its name and
   shrinks to its icon (56px) first; the page tab shrinks last (shrink factor 0.001) and gives its name up at
   99px (a container named `pagetab`, on the page tab only: a size container on a pinned tab would make it
   zero wide). Measured in headless Chrome against the stylesheet (`measure2.mjs`, a strip with six session
   tabs, two pins and the page tab): at 1100px Logs is 83px, Insights 97px, Memory 100.3px, Tokenomics 117.5px,
   the page tab 136px (a block of 322px, where one width made it 414px: the short names give 92px back to the
   session row with Logs and Insights pinned); at 540px Insights is 65.5px and Logs 56px, the page tab 136px, the
   block 264px (under half of 540); with nine pins in 940px every pin is at 56px and the page tab 135.4px; with
   seven in 800px, the same (135.5px). In the built app (the first Snap run of the round, a main column held to
   860px) the strip read Insights 106px, Logs 89px and the page tab 136px, the pins upright and the page tab italic;
   the shorter pins gave the session row about 77px back, so every session tab fit and More tabs was off, which
   failed that run's read of it. The stand-in is 760px now (`0758aa51e`), a row narrower than the old 860px one
   was with three 136px tabs. The strip test pins the rules as text (red on the old stylesheet: 1
   failed), the e2e reads follow it (no more "one width": the page tab 135 to 136, each pin 56 or more and
   narrower than the page tab, the pins narrower together at 540px).
6. **The cue at narrow widths (minor/nit).** The pinned tabs go first; the page tab keeps its name to the last.
   One more shot with a session tab on screen beside two pins and the page tab, dark and light
   (`page-tabs-session-dark.png`, `page-tabs-session-light.png`), in the tab headers test of
   `sidebar-refresh.spec.ts`, which reads that opening a session moves nothing and the page tab is still italic.
   A sliver came back on a pinned tab, and the Snap shot showed it: at a strip of 540px (the second dispatched
   run, `page-tabs-narrow.png`) the Insights pin was 66px with an "I" and an ellipsis (the name box is only
   4px wide at 66px: 2px border, 38px padding, the icon, the gap). A container query cannot hide it, because a
   size container on a pinned tab would take away the width the name gives it. So the name is a flex item on a
   wrapping line (`.tab-pages > .tab[data-pinned] .tab-main`): narrower than icon and name, it falls to a
   second line under the tab's clip, and the pin is its icon alone. Measured in headless Chrome: natural widths
   unchanged, at 540px the pins are 65.5px and 56px with the names 39px down in a 31px tab and the icons
   centred at 16px (`e86ad5d0d`, red `93816dca8`). The e2e reads each tab's name as whole, hidden or cut, and
   expects the narrow pins hidden. The built app's own read at 540px in the second run, before this fix: the
   pins 66px and 56px, the page tab 136px, More tabs counting 3.
7. **No CI-run test guarded App's props to TabBar (nit).** `page-tab-strip.test.tsx` pins, from App's text,
   `onClosePage`, `onPinPage`, `onActivatePage` and the PageHost `onKept` (three mutants, each 1 red), and
   `tab-on-screen.test.tsx` and `page-hidden-idle.test.tsx`, which pin the PageHost line, follow it (`2e029e52e`).

Commits of the round, in order: `5d1dc7239`, `661cfd769` (Tokenomics); `d83946a85`, `fbe4e7d05` (the keep rule, no
Unpin); `79530b262`, `c6f5d4c8f` (widths); `2e029e52e` (the older pins); `0758aa51e` (the e2e stand-in, after the first Snap run failed on it); `93816dca8`, `e86ad5d0d` (no sliver on a pinned tab, after the shot showed one); `702253f72` (the surfaces: What's New and
`CHANGELOG.md`, Feature Guide and Ask Conductor's knowledge, the tip `tip.pages-as-tabs` (id kept), the training
steps, the README and the user guide drop Unpin Tab and say the keep rule and the widths).
Touched tests together: 12 files, 398 passed. The WP1 gate: 8 of 8 (taken after the Tokenomics and keep-rule
commits, and again at the end). The two earlier commits' messages have a footer warning (a "Red:" line in the
body), not an error; they are not amended.

What is left: a mockup of the pinned tab's cue and of the keep rule's pin appearing by itself, for the owner
(any mark is a new part); the owner decides the other options for unfinished work if this reading is not wanted
(a dialog, or leaving it as the plan had it).

### Review round 3: what each finding of the recheck became (folded in at the merge into beta.40)

1. **A page whose work had ended was still pinned (minor).** Two causes, both fixed; red `a17e30a17` (15 tests
   failed, 77 passed, in the page pane, the strip and the hook), green `c93375805`.
   - The page's close scope was told "hidden" one step before React hid the page (a hide takes two steps).
     Work that ended in the first step (a question sent by Ask, an account added: the field cleared or the bar
     gone, and the session shown, in one step) was taken for work the hide had interrupted and parked, and the
     park was let go only at a show. `PageHost` now gives the scope `shown || !settled`, so it hears "hidden"
     in the commit that really hides the page. A cleanup in between is a real one.
   - Work that ended while the page was hidden was never heard, because nothing of a hidden page runs. Each part
     keeps what it holds as it is drawn (`usePageKeep`), the scope answers `holdsNow()` from the parts it parked
     and the ones whose effect is set up, `PageHost` gives App a reader (`onKeptReader`) and `usePageTabs` asks
     it when another page opens (`keepReader`; a page that hands over none is trusted as `keep` said). A page
     whose work ended is replaced and closed; one whose work is still running is pinned, as before.
   The four cases, through the real hook and the real page pane (`page-tab-strip.test.tsx`): a question sent,
   then Logs, the Guide is not pinned; an account added, then Logs, Accounts is not pinned; work that ends while
   hidden, then another page, not pinned; work still running while hidden, still pinned. The reader's own
   behaviour is in `page-keep.test.tsx` and `use-page-tabs.test.tsx`.
   Two limits were recorded here at the merge: a part removed while its page is hidden, and a part that mounts
   while its page is hidden. Both were wrong that they are not a path the pages take: the merge check found
   both on the real parts (round 4 below), and they are fixed, not limits any more.
2. **Load more stayed disabled while passes kept coming (nit).** A read that only a pass started, with rows
   already shown, no longer sets the loading flag for the list, so Load more is usable and does not read
   Loading; a read with no rows shown, and one for a changed filter, still read Loading. Rows the reader added
   with Load more while such a read ran are not overwritten when it answers: a counter of what Load more added
   is compared at the answer, the figures are shown and the list is left as the reader built it. Red
   `e5a96b87e` (3 failed, 20 passed), green `e70d91b77` (23 passed; eight neighbouring files, 177 passed).
   Not measured on a real install: nobody has measured real query times, so this may never have shown.
3. **The record contradicted itself (nit).** The "left for later runs" list said what replacing a page loses goes
   to the owner before this merges; round 2 says the orchestrator decided it and the owner is told after the
   round. The list now says round 2's, and keeps only the mockup of the pinned tab's cue as owed, after the merge.

### Round 4: what the check of the merge into beta.40 found (two minor, one nit; folded in after the merge of the status lane)

The check ran the real parts through the real `usePageKeep`, `PageHost` and `usePageTabs` (bundled outside the
worktree, with the bridge and the parent callbacks as stand-ins), and found that the two limits of round 3 are
ordinary flows, not paths that were not found.

1. **A flow that finishes while its page is hidden pinned the finished page (minor).** A part that finishes its
   work finishes by being removed (the add panel closes, the sign-in dialog goes, the Add account bar closes),
   and a part removed in a hidden page runs no cleanup, so its parked hold stayed true and the next page pinned
   it, with no Unpin: Machines after an install, Accounts after a Codex sign-in and after an add. React 19.2
   runs an insertion effect's cleanup when a component is deleted, hidden or not, and does not run it at a hide,
   so `usePageKeep` has one: a part that goes is let go at once.
2. **A flow that began while its page was hidden was not counted (minor).** A part that mounts in a hidden page
   runs no effect until the show, so a GitHub sign-in card whose code arrived while a session showed (the case
   `OAuthDeviceFlow` itself names: "the card can mount in a hidden Settings tab") was never counted: Logs
   replaced Settings and the card went with it, with no cancel sent to main. The same insertion effect parks a
   part that mounts while its page is hidden, read as it is drawn, and the show takes over. `AddProfileModal`
   also counts the sign-in that is only being asked for (`starting`), so it holds its page before the code
   comes.
   Both are red in `page-keep.test.tsx` with the real parts through `usePageTabs` and `PageHost` (nine cases),
   and the "limit" case is turned round. The red commit of round 3, `a17e30a17`, had a case for a part that
   mounts while its page is hidden, expected to be counted; its green commit, `c93375805`, dropped that case
   without saying so in its message or in the report. It is restored. Work that is still running while the
   page is hidden is still pinned (the same file, with the real parts).
3. **Load more could be pressed twice (nit).** The button stayed usable while a pass read ran, so a press that
   waited behind a slow request showed nothing and a second press asked for the same rows again (sampled with
   300 ms an answer: 150 rows, 100 of them the same keys, gone at the next read). `loadMore` now keeps one
   request at a time for a filter, with a flag of its own (`loadingMore`, apart from the pass read's
   `loadingSessions`), and the button reads Loading while its own request runs. A filter changed while one runs
   lets go of it.
