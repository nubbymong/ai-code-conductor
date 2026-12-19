## 2026-12-19 -- Feature map, PR 1: the scan, the judge, the tab strip and the page (2.1.3-beta.41, lane FMAP)

The map of every layer, feature and element a user can see or touch, held against the code by a test
(ADR-065). This PR builds the scanner, the types, the judge with its mutants, one mapped layer (the tab
strip, as beta.40 left it) and the page; the other layers are later PRs.

### What was built

- `tests/unit/architecture/renderer-scan.ts`: one parser pass over `src/renderer` that finds every
  site (an intrinsic element with a handler, a title or a role, a `summary`, or one mount of a shared part;
  the props it spreads from an object of its own file are read as its own), its test ids (a literal, a
  template prefix, each branch of a condition), whether it is loose (no test id, or one a prop supplies),
  and the kinds the code shows. A role or type a condition decides is read in every value it can be. One
  gap is named: a spread of a received prop (`{...rest}`) cannot be read; no site is missed because of
  it today, one element (TrayRow) would become one if a caller passed it a handler, and 5 sites spread a
  received prop that may add a kind. A spread name is read in the function the element is in first, then those
  around it, then the file; a name written inside a spread object is read from where that object is written. The menu inventory moved out of
  `one-menu.test.ts` into `menu-inventory.ts` (45 live menus, each with the function that writes its
  entries); `one-menu.test.ts` passes on the same rules and mutants.
- `src/shared/feature-map`: types, the state vocabulary (17 words, each once), the tab strip layer, and
  `NOT_YET` (per-file counts of sites not on the map). Tips have an optional `map` field; three tips name
  their node. No tip id changed.
- `tests/unit/architecture/feature-map.test.ts`: five rules (shape, coverage, links, kinds, consistency)
  and 70 mutants, each a mutated copy of the whole world that a rule must refuse with its message. A
  rising count of unmapped sites is refused with the element to paste, never with a higher number; the
  pasted entry is refused until its `<...>` slots are filled.
  `feature-map-world.ts` reads the world for the judge and the page.
- `tests/release/feature-map-page.ts` and `scripts/feature-map.mjs`: `npm run feature-map:page` writes
  `.ccc-canvas/feature-map/index.html` (ignored by git), one self-contained file with filters by kind,
  harness, place and layer, a search, and the reports. vitest now also reads `tests/release`.
- Test ids added: `tab-rename`, `session-tab-close`, `page-tab-close` (TabBar); ids on the eight tour
  steps; the optional `map` field on `Tip` and its value on three tips (`src/renderer/tips-library.ts`).
  Nothing else in the renderer changed.

### The legacy-harness manifest

The repository-wide manifest of harness mentions (tests/wp1) reads every tracked code file. The first CI run
failed on it: two new files named the second harness. The page test now uses a made-up harness id and so
matches nothing. `src/shared/feature-map/index.ts` cannot avoid it: six of the screen files its table counts
are named after that harness. It has one ledger row (`added`), and the committed manifest and the ledger's
digest are rebound in one commit of their own, so it can be dropped or redone without touching the rest.
Every later map PR that adds a file naming that harness needs the same row; whether the map's data files
belong in that gate at all is for the owner of the manifest to say.

### Counts at this tip (scan of `src/renderer`)

- Sites: 1,344 in 251 files, of which 616 have a literal or prefix test id and 728 are loose. The rough
  scan in the plan said 1,176 sites and 610 with a test id; the difference is the beta.40 screens, that a
  mount of a shared part counts as a site (93 of them), and the sites a review found the first scan
  missed (a role a condition decides, props spread from an object, a summary).
- By derived kind: action 623, hover 549, choice 131, input 84, status 70, context 35, drag 13 (a site
  may carry several).
- Mapped: 15 sites (14 in TabBar.tsx, 1 in CanvasDecisionNotices.tsx); 1,329 are left in 250 files.
- The map: 1 layer, 4 features, 28 elements (23 on the top level, 5 menu items and rows). By kind:
  action 10, hover 12, status 9, key 7, context 2, input 1; three menus carry no kind of their own.
- The rest of each list, each held to an exact ceiling: menus 42 of 45, settings 85, pages 11, shortcuts
  5, harness items 19, usage ids 29, guide cards 25, tour steps 7 of 8, knowledge sections 21 of 24,
  tips 137 of 140.

### What moved since the plan was written

- The tour has eight steps, not seven (beta.40 added the statuses step); all eight have ids.
- 45 live menus, with Logs' three; settings 85 keys (plan 78); harness items 19 (13); tips 140 (136).
- The shortcut labels say session, not tab ("Next session"); F2 rename is handled in Sidebar.tsx.
- The page tab's menu has Pin tab when the page is not pinned and Close alone when it is; the code has
  no "Unpin tab" item. The map says what the code does.
- A tab's notice (the toast) belongs to the session area and is mapped with it, not here.

### Departures from the plan, and why

- The plan asked for explicit NOT_YET id lists. There are none: the rest of each list is read from the
  code and pinned by an exact ceiling, so there is one number to lower per list and no second copy of the
  ids to drift. Per-file counts of unmapped sites stay explicit and exact, as the plan said.
- The plan counted a prop-driven test id as anchored when its literal is passed somewhere in the renderer.
  Here it is counted as unanchored until its layer gives it a literal one or the later walk of the running
  app closes the gap, because the scan cannot tell which mount reaches which site and an element could be
  "mapped" with no site behind it. Roughly a fifth of the loose sites have such an id; the first mapping PR
  that needs it owes the rule.

Where the plan was silent: anchors use the existing `data-testid` only; `data-ux-id` stays the canvas's own
anchor and the page writes it from the map id.

### Left for the next PRs

The other layers (each lowers its file counts and ceilings), the change report, the walk of the running
app in the desktop test, the tips migration, and the Settings step, which is last.

### ADR-009 note

ADR-009 paths touched: none. No IPC channel, preload, main-process, PTY, credential, updater, Electron
`webPreferences` or dependency change. The renderer edits are three test ids, tour step ids and the
optional `map` field of `Tip` with its value on three tips; the rest is tests, a script that reads source text, shared data and docs. The adversarial pass is not
required; betas defer it in any case.
