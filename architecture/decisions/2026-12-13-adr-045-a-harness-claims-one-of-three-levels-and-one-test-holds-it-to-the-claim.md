# ADR-045: A harness claims one of three levels, and one test holds it to the claim

- Status: Accepted (owner change 1 of the one-session-record plan, approved
  2026-12-11; the beta.38 scope plan v2, approved 2026-12-13, carries it as
  S2.7.3). Built by lane S273 of 2.1.3-beta.38.
- Date: 2026-12-13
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
   allowed only for the first-party harnesses, on one closed list that can
   only shrink), or a known `gap` by name. Claude Code and Codex both claim
   Full.
3. **One pure judge, called only by tests.** `harnessProblems(pkg)` in
   `src/main/providers/core/harness.ts` returns a claim's problems as plain
   strings. The registry does not refuse a package by it. That would be a
   behaviour path, and 2.2 decides it when a third harness exists.
4. **One test holds every registered package to its claim.**
   `tests/wp1/provider-conformance.test.ts` checks for each registered
   package: the claim exists; both shipped harnesses claim Full (pinned); the
   judge finds no problem; each built-in row is on the closed list pinned
   there, and its file exists and exports its name; the known gaps equal the
   pinned list (harness, item, place, name); no gap is stale (the other Full
   harness names members for that item and place and this package has every
   one of them too). It prints the table, harness by item by place.

## Consequences

- A third harness has a checklist to build against. It cannot use a
  built-in row, so each cell is its own members or a gap by name.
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
