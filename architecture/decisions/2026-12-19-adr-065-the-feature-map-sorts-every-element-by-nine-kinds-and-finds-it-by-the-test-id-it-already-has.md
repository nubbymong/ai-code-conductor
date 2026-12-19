# ADR-065: The feature map sorts every element by nine kinds and finds it by the test id it already has

- Status: Accepted (2.1.3-beta.41, lane FMAP, PR 1)
- Date: 2026-12-19
- Related: ADR-009 (the adversarial pass is not needed: no runtime code); CONTEXT.d/2026-12-19-b41-feature-map-pr1.md
  (what was built and counted); docs/agent-conventions.md ("Feature map": how to add to it).

## Context

Of the five surfaces a release sweep walks (What's New, the Feature Guide text Ask Conductor reads, the tips,
the tour and guide cards, the README), only the changelog has a guard. The rest drift: beta.15 shipped a README
for features never built, and a tips library two months old. The owner asked for the app's layers and features
to be held in one place that is trackable and machine readable, so a change to, for example, a right-click menu
shows which tip, guide text or tour step to amend, and so each thing a user can see or touch is sorted by how it
is used (hover, status, clickable and so on).

## Decision

**One typed map in code** (`src/shared/feature-map`): layer > feature > element. An element is one thing a user
can see or touch: a button, a menu item, a pill, a dot, a count, a field, a switch, a hover, a notice, a
shortcut, a drag handle. The map is data and types; a test (`tests/unit/architecture/feature-map.test.ts`) reads
the code the map describes and judges it. Nothing in the map is decoration: every field is read by the judge. A
name, a `where`, a state's word and meaning and an action's `does` are refused when blank; the optional fields
(`when`, `says`, `calls`, `explainedBy`, the lists of states and links) are refused when they name something
that is not there.

**Nine interaction kinds, a closed list**: action, choice, input, hover, status, context, drag, key, notice. An
element may carry several. Seven are derived from the code by a parser pass over the screens (an `onClick`, a
`title`, a role of status, `onContextMenu`, `draggable`): the judge refuses an element that lacks a kind its
site shows. Key and notice are declared (a key is backed by a shortcut; no site tells a dialog that opens by
itself from one a user opens).

**The anchor is the test id the app already carries.** About half the sites already have one (616 of 1,344). A
second attribute beside it would double what each element carries and what each lane maintains, so none is
added. A site without a test id gets one in the PR that maps its layer: an attribute, never seen. A menu item is
anchored by its menu's number and its entry id; a shortcut by its `DEFAULT_SHORTCUTS` action; a Settings row
by its `AppSettings` key. `data-ux-id` stays the Agent Canvas's anchor and the approved mockups' names; the
page draws its own rows with the map id as `data-ux-id`.

**Coverage comes from the code, and only the sites are listed.** The scan finds every site (an intrinsic
element a user can touch or read, or one mount of a shared part); each must be on exactly one element, or
counted per file in `NOT_YET.elements`. A file's count is exact and may only go down; a file not listed is at
zero, so a new screen file starts mapped. Every other list (menus, settings, pages, shortcuts, harness items,
usage ids, guide cards, tour steps, knowledge sections, tips) is read from its own source, and what is not on
the map is its rest, held to a ceiling that only goes down. This departs from the plan, which asked for each
unmapped item to be hand-listed in `NOT_YET`: that is a second copy of what the code already says, to edit
each time something is mapped, and one number per list is enough to hold the line. When a file's count would
rise the judge refuses it and prints the element to add; it offers a number only when the count falls.

**Links live in the map, not in the prose.** A feature links the knowledge section (or one paragraph, by its
opening words and the words of it that explain the feature) that explains it, its guide cards and tour steps; a tip names its node with one field, `map`.
So `app-knowledge.ts` stays plain prose for Ask Conductor and the map's lane never edits it, and a link to a
paragraph that has gone fails the judge.

**One vocabulary of states.** Where the app draws a state from a table of its own words (`CARD_STATE_SAY`,
`LINK_WORDS`, `TOAST_WORDS`) an element names the table and its keys; the vocabulary says what each word
means, lists a word once, and the judge compares the table's word with it. One word cannot mean two things.

**Five rules are checks that bite**, each with mutant maps and sources the judge must refuse (70 of them): a hover says
what it shows; an action is named in one to three words; one state word means one thing; every status and
choice lists its states; no two keys of a layer are the same, nor another action's shortcut. The entry the
judge prints for a new site is refused until its slots (`<as seen>`, `<what it does>`, `<what it shows>`) are
filled, so following the message to the letter cannot go green with a placeholder for a name.

**A page** (`npm run feature-map:page`) draws the whole map as one self-contained file for the release sweep to
render on the Agent Canvas, with filters by kind, harness and place and the reports (what nothing explains, one
name with two effects, the vocabulary, what is not mapped yet).

## Consequences

- A change to a screen element updates its map element in the same PR: the judge fails on a site that is not on
  the map and prints the element to add (a count never rises). A lane that adds a menu, setting, page, shortcut,
  card, step, tip or section adds its node, or the rest rises above its ceiling.
- PR 1 maps one layer (the tab strip: 4 features, 28 elements) to prove the shape; the other layers follow in
  later PRs, each lowering the ceilings. The change report the release answers, and a walk of the running app
  in the desktop test job that proves the scan sees what a user sees, are the next PRs.
- The scan is a parse of source, so a test id that comes from a prop, or no test id at all, is a site the map
  cannot hold yet (728 of the 1,344 today). It reads the props an element spreads from an object of its own
  file, but not a spread of a received prop (`{...rest}`): no site is missed because of it today, one element
  (`TrayRow`) would become a site if a caller passed it a handler, and five sites spread a received prop that may
  add a kind. The walk of the running app is what will close the gap.
  A prop-driven test id is not counted as anchored even where its literal is passed elsewhere (roughly a fifth of
  them have one); the plan counted it, and PR 1 leaves that to the first mapping PR that needs it, because the scan
  cannot tell which mount reaches which site.
- No runtime behaviour changes. No IPC channel, preload, main-process code, dependency or `webPreferences` is
  touched; three test ids and eight tour step ids are attributes and data, and three tips carry the optional `map`
  field (`src/renderer/tips-library.ts`).
