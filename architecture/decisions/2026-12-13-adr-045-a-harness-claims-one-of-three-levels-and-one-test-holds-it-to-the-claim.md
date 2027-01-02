# ADR-045: A harness claims one of three levels, and one test holds it to the claim

- Status: Accepted (owner change 1 of the one-session-record plan, approved
  2026-12-11; the beta.38 scope plan v2, approved 2026-12-13, carries it as
  S2.7.3). Built by lane S273 of 2.1.3-beta.38.
- Date: 2026-12-13
- Changed: 2026-12-22 (ADR-068, #846): the checklist holds 20 items. The 13 of
  point 1 became 19 with the harness definition, and `settings` was added at
  Full: the user's own settings of the program reach an account the app added.
- Changed: 2027-01-02 (#1037): no claim holds a built-in row. The kind
  `builtIn` and the `firstParty` mark are gone from the types, the judge and the
  tests: a cell is its package's own members or a gap by name, and a row of any
  other kind is refused. Points 2 and 4 and the consequences below that speak of
  them describe what was.
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-044 (the last ADR before this one)

## Context

What a harness (Claude Code, Codex, a third one later) owes the app was
written nowhere. Parity was argued case by case ("does Codex do X?"), and a
third harness would have had no list to build against. The capability keys
(`src/shared/providers/capabilities.ts`) say what a build can do on a
system, not what a harness owes the app, and Claude Code still does much of
its work through the app's own modules rather than its package.

## Decision

1. **One checklist, three levels, three places.** `src/shared/providers/harness.ts`
   lists 13 items once. Basic: name, icon, launchLine, tab, restartClose,
   status. Middle adds events and statusLine. Full adds accountIsolation,
   weeklyUsage, switchCarry, resume and sentinel. Every item except name,
   icon and launchLine is owed at each of three places: `local`,
   `helperHere` (this computer through the session helper) and `helperThere`
   (another machine through the helper). The checklist is not a capability
   and is never merged with one.
2. **Each package claims a level.** `ProviderPackage.harness` is required:
   the level, and for every item at or below it (at each place where it has
   places) exactly one cell: the package's own `members` (dotted seam paths
   on the package), `builtIn` `{ file, export }` (the app's own code does it,
   allowed only in a claim that declares `firstParty: true`, on one closed
   list that can only shrink), or a known `gap` by name. Claude Code and Codex
   both claim Full and declare `firstParty`.
3. **One pure judge, called only by tests.** `harnessProblems(pkg)` in
   `src/main/providers/core/harness.ts` returns a claim's problems as plain
   strings. The registry does not refuse a package by it. That would be a
   behaviour path, and 2.2 decides it when a third harness exists.
   *2026-12-27: 2.2 is now the number of the release in work, so read that as "a later version decides it".*
4. **One test holds every registered package to its claim.**
   `tests/wp1/provider-conformance.test.ts` checks for each registered
   package: the claim exists; both shipped harnesses claim Full (pinned) and
   they alone declare `firstParty` (pinned); the judge finds no problem; each
   built-in row is on the closed list pinned there (with a count ceiling, so a
   row added shows as a changed number), and its file exists and exports its
   name; the known gaps equal the pinned list (harness, item, place, name); no
   gap is stale (the other Full harness names members for that item and place
   and this package has every one of them too), bar the gaps pinned as
   same-member gaps, where the members exist and what they report falls
   short (Codex's status line on a machine). It prints the table, harness by
   item by place.

## Consequences

- A third harness has a checklist to build against. Its claim does not
  declare `firstParty`, so the judge refuses a built-in row in it and each
  cell is its own members or a gap by name. First-party is a fact the claim
  declares and the conformance test pins, not a test of the package's id:
  every id the registry accepts would pass such a test. It is declared in the
  claim, not listed in the judge, because the judge's file cannot name the
  second provider without a new row in the legacy Codex gate's ledger.
- Lowering a claim, leaving a gap off the list, or closing a gap without
  taking it off the list is a red test, not a quiet change.
- The test holds the seam, not the quality: a named member resolves and is
  something that does work, but the test does not run it. Whether it does
  the item well stays with review and the live checks.
- S2.10 and the later launch move empty the built-in list. S2.11 extends the
  gap list by surface, then empties it.
- Not chosen: having the judge read the capability keys (both packages
  declare `realm.isolated` unknown while isolating accounts, so the keys
  would lie about the checklist), and having the registry refuse a package
  at registration (a behaviour change no harness needs yet).

## Items added since

- 2026-12-22 (2.1.3-beta.42, #847): `mode`, a Full item owed at each of the
  three places: the harness's mode control (ADR-053). Codex names one; Claude
  Code's is the known gap `modeFromTheApp`.
- 2026-12-23 (2.1.3-beta.43, #874): how a terminal feels is part of what a
  harness answers for: how far the wheel moves its screen (`wheelScroll`), what
  its right press does (`rightPress`) and the keys it copies on (`copyKeys`),
  each a fact of its renderer package, "none" meaning the terminal's own way.
  They are not items of the checklist of `harness.ts`, whose cells name the
  main package's members. `tests/unit/architecture/terminal-feel.test.ts` holds
  every registered assistant to an answer: a third one is red until it has one.
- 2026-12-23 (2.1.3-beta.43, #875): the terminal settings are part of the same
  answer. Settings, Terminal (General, and Font's Terminal part) is one list in
  the renderer's provider core: `ASSISTANT_TERMINAL_SETTINGS`, which act on a
  session's start or screen, and `EVERY_TERMINAL_SETTINGS`, which the app acts
  on itself for every tab. For each of the first, a renderer package states
  `terminalSettings`: it reaches the harness's sessions, or what the harness does
  instead. The page writes that under the switch where an assistant in use is not
  reached, and names no assistant itself.
  The same test is red when an assistant has no answer, when an answer says other
  than what the code of the harness's main package names (comments left out, a
  type's field counted), and when a section titled Terminal saves a setting that
  is not on the list.
