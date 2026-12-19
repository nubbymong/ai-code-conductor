## 2026-12-19 -- Feature map, PR 1: the scan, the judge, the tab strip and the page (2.1.3-beta.41, lane FMAP)

The map of every layer, feature and element a user can see or touch, held against the code by a test
(ADR-065). This PR builds the scanner, the types, the judge with its mutants, one mapped layer (the tab
strip, as beta.40 left it) and the page; the other layers are later PRs.

### What was built

- `tests/unit/architecture/renderer-scan.ts`: one parser pass over `src/renderer` that finds every
  site (an intrinsic element with a handler, a title or a role, or one mount of a shared part), its
  test ids (a literal, a template prefix, each branch of a condition), whether it is loose (no test id,
  or one a prop supplies), and the kinds the code shows. The menu inventory moved out of
  `one-menu.test.ts` into `menu-inventory.ts` (45 live menus, each with the function that writes its
  entries); `one-menu.test.ts` passes on the same rules and mutants.
- `src/shared/feature-map`: types, the state vocabulary (15 words, each once), the tab strip layer, and
  `NOT_YET` (per-file counts of sites not on the map). Tips have an optional `map` field; two tips name
  their node. No tip id changed.
- `tests/unit/architecture/feature-map.test.ts`: five rules (shape, coverage, links, kinds, consistency)
  and 33 mutants, each a mutated copy of the whole world that a rule must refuse with its message.
  `feature-map-world.ts` reads the world for the judge and the page.
- `tests/release/feature-map-page.ts` and `scripts/feature-map.mjs`: `npm run feature-map:page` writes
  `.ccc-canvas/feature-map/index.html` (ignored by git), one self-contained file with filters by kind,
  harness, place and layer, a search, and the reports. vitest now also reads `tests/release`.
- Test ids added: `tab-rename`, `session-tab-close`, `page-tab-close` (TabBar); ids on the eight tour
  steps. Nothing else in the renderer changed.

### The legacy-harness manifest

The repository-wide manifest of harness mentions (tests/wp1) reads every tracked code file. The first CI run
failed on it: two new files named the second harness. The page test now uses a made-up harness id and so
matches nothing. `src/shared/feature-map/index.ts` cannot avoid it: six of the screen files its table counts
are named after that harness. It has one ledger row (`added`), and the committed manifest and the ledger's
digest are rebound in one commit of their own, so it can be dropped or redone without touching the rest.
Every later map PR that adds a file naming that harness needs the same row; whether the map's data files
belong in that gate at all is for the owner of the manifest to say.

### Counts at this tip (scan of `src/renderer`)

- Sites: 1,328 in 251 files, of which 612 have a literal or prefix test id and 716 are loose. The rough
  scan in the plan said 1,176 sites and 610 with a test id; the difference is the beta.40 screens and
  that a mount of a shared part counts as a site (93 of them).
- By derived kind: action 611, hover 546, choice 131, input 84, status 69, context 33, drag 13 (a site
  may carry several).
- Mapped: 15 sites (14 in TabBar.tsx, 1 in CanvasDecisionNotices.tsx); 1,313 are left in 250 files.
- The map: 1 layer, 4 features, 28 elements (23 on the top level, 5 menu items and rows). By kind:
  action 10, hover 12, status 9, key 7, context 2, input 1; three menus carry no kind of their own.
- The rest of each list, each held to an exact ceiling: menus 42 of 45, settings 85, pages 11, shortcuts
  5, harness items 19, usage ids 29, guide cards 25, tour steps 7 of 8, knowledge sections 21 of 24,
  tips 138 of 140.

### What moved since the plan was written

- The tour has eight steps, not seven (beta.40 added the statuses step); all eight have ids.
- 45 live menus, with Logs' three; settings 85 keys (plan 78); harness items 19 (13); tips 140 (136).
- The shortcut labels say session, not tab ("Next session"); F2 rename is handled in Sidebar.tsx.
- The page tab's menu has Pin tab when the page is not pinned and Close alone when it is; the code has
  no "Unpin tab" item. The map says what the code does.
- A tab's notice (the toast) belongs to the session area and is mapped with it, not here.

### Choices the plan left open

- No explicit NOT_YET id lists: the rest of each list is read from the code and pinned by an exact
  ceiling, so there is one number to lower per list and no second copy of the ids.
- Anchors use the existing `data-testid` only; `data-ux-id` stays the canvas's own anchor and the page
  writes it from the map id.
- A prop-driven test id is counted as unanchored until its layer gives it a literal one or the later
  walk of the running app closes the gap.

### Left for the next PRs

The other layers (each lowers its file counts and ceilings), the change report, the walk of the running
app in the desktop test, the tips migration, and the Settings step, which is last.

### ADR-009 note

ADR-009 paths touched: none. No IPC channel, preload, main-process, PTY, credential, updater, Electron
`webPreferences` or dependency change. The renderer edits are three test ids and tour step ids; the
rest is tests, a script that reads source text, shared data and docs. The adversarial pass is not
required; betas defer it in any case.
