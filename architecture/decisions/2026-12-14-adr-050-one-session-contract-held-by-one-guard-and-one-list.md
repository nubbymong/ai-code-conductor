# ADR-050: One session contract, held by one guard and one list

- Status: Accepted (part of the approved beta.38 scope plan: the unified
  session's last step, S2.10). Built by the S2.10 lane.
- Date: 2026-12-14
- Changed: 2026-12-26 (#906): where a start goes on with the session before it
  (`goesOn`: one an app update kept for the tab's take-over, or one another
  machine's helper keeps), its own kill leaves the held row `idleMarks`
  (`walkRunEnd`, `end.leaves`), so what that session waits on stays. On another
  machine that covers a start with no kill or exit before it (a reload of the
  window) alone; after an app update this computer holds nothing for such a tab,
  and what it missed comes from its holder.
  `letGoAtNewRun` lets go of the row once the take-over is decided and before a
  process is started, where the start goes on with none, so nothing the new run
  opens as it starts is let go with it.
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-030 (the pty-manager.ts line cap), ADR-045 (the harness contract),
  ADR-046 (one remote path), ADR-048 (a held agent session outlives the app),
  ADR-049 (the second provider's own launch keys stay on `-c`, on a closed
  list that only shrinks). ADR-049 is the last ADR before this one.

## Context

The unified session work moved what the app keeps for a tab out of separate
stores in `pty-manager.ts` and its neighbours, one step at a time, each step
proved by tests written from the code before it moved:

- S1 (beta.33): one output pipeline for every kind of tab.
- S2.1 (beta.33 and beta.34): the teardown ledger, parts 1 and 2: every
  store a tab holds, read at every ending of every kind of tab.
- S2.2 and S2.3 (beta.34): the session directory, one record per tab for its
  identity and liveness; the output pipeline reads it.
- S2.4 (beta.34): a run carries its own input.
- S2.5 (beta.35 and beta.36): the release table, one ordered table of what
  ending a run, a process, a session and a tab lets go of, and its walks.
- S2.6 (beta.36): the holes closed: keys claimed before they are taken, a
  process that never ends, a throw after the adoption, a broken pipe.
- S2.7 (beta.37 and beta.38): each provider's run part and tab slot, the
  harness contract (ADR-045), and the tab's account as one field.
- S2.8 (beta.38): the tab's transport part and every run's launch facts.
- S2.9 (beta.38): one register call, `hold`, for what a feature keeps per tab.

What was left was to write the contract down once, take away the names that
no longer said what they did, and make a new store per tab impossible to add
without a reviewer seeing it.

## Decision

### The record

The session directory (`src/main/sessions/session-directory.ts`) keeps one
record per tab id. On it: the run and its pending start, the Restart mark,
the live mark and the launch's provider (S2.2); the run's input (S2.4); each
process's end record and the runs still ending (S2.5); each provider's run
part and tab slot (S2.7); the two logging facts (S2.7); the tab's account
(S2.7); the transport part and the launch facts (S2.8); and the session's
keys: its key table and a mark that they are open (S2.6, S2.10).

Who writes it: `pty-manager.ts` (the run, the pending start, the Restart
mark, the keys' open mark), the session registry (the live mark), the launch
bindings (the launch's provider), the writers of each moment that names the
account, the remote helper module (its transport part), and each keyed
thing's taker through `takeKey` (its claim in the key table). Everyone else
reads. The
directory names no provider and imports nothing at run time.

The closed rule: a tab's close lets go of its account and marks it closed
(`markTabClosed`). Nothing of a closed tab is written until a spawn opens it
again (`openSession`); `isOpenTab` answers for a hold made for open tabs only.

The session's keys: a spawn opens them from its first lines (`openSession`),
and the session's end closes them (`closeSessionKeys`). While they are open, a
take claims its key in the record's key table for the spawn's identity, then
acquires (`takeKey`). The mark never keeps a record.

### The release table

`src/main/sessions/release-table.ts` holds every row an ending lets go of, in
one ordered table: the end of a run in four blocks (kill head, kill, cleanup,
kill tail), a process gone in two blocks around the session's end, the
session's end with the cleanup block walked again, and the tab's close. Its
order is written by hand, and it copies the order the code made these calls
in before the table existed, because some of that order is a security rule (a
token goes before its process is killed; the registrations go before the
Watchdog stops). The order test pins it, so a row moved, dropped or doubled
fails.

Every row is fixed or held. A fixed row is a call by the tab's id, kept when
its release is more than a let-go, must run at every walk, or has no take in
the app to hold it at; seven of them say why in their `fixed`. A held row has
no call. S2.9's contract for it, word for word:

> A feature that keeps something per tab calls `hold(tabId, row, release)`
> where it first stores it, under a held row of the release table. The table
> lets go of it once, at that row's own place: a cleanup row at every cleanup
> walk, a session-end row at the session's end, a tab-close row at the tab's
> close. A walk of a tab that holds nothing under the row does nothing. A hold
> never refuses, never lets go at once, and never makes, keeps or changes a
> tab's record. Each let-go is its own try, logged by the row.

Six session-end rows are keyed: what they let go of lives under the session
id outside a run (the binder's run, the gateway token, the three files, the
account capture and its watch), so the run that acquires it claims it first.
They stay at the session's end, skipped only for a key a newer run holds, and
an older run whose process is gone lets go of the keys still its own.

The third owner (a session served while its tab is not shown, and files kept
for an update) is never a key: its doors are asked first, unchanged.

T1, the pty:kill handler's eight calls after the tab's close, stays in that
handler: the remote helper module's door, the two legacy SSH launch marks, the
canvas markers, the Ask Conductor launch, the kept tab, the restored tab not
started and the local carry.

### The harness contract

ADR-045 stands: a harness claims one of three levels against one checklist,
item by item, and one test holds it to the claim. A first-party harness may
name a built-in row where the app's own code still does an item for it. S2.10
moved no built-in row. ADR-045's line that S2.10 and the launch move empty the
built-in list now reads: the launch move empties it.
*2027-01-02 (#1037): the list is empty and the built-in kind is gone (ADR-045).*

2.1.3-beta.42 (#847) added a tab's mode and its run's version with no new
store: what the record says is on the window's session record, and when the
run began and the version it was started with are on the run's own part,
which goes with the run.

## The lock

One test, `tests/unit/architecture/session-contract-lock.test.ts`, and one
reviewed list, `tests/wp1/session-contract.json`, beside the provider-name
ceilings and under the same rule: its numbers only go down, and a raised one
shows in review. It reads source as text and as a syntax tree, through the
one counter the teardown ledger's ratchet uses; nothing is started.

- A, stores. Every map or set under `src/main`, outside the directory, made
  at module level or as a class field, that the same file keys by a tab's id
  (by the names a tab's id goes by). Each must be on the list. Each held row
  must name the file that holds it and the stores it lets go of, and that file
  must call `hold` with the row. The number not held must equal the count. It
  catches a new store per tab, a store that went but stayed listed, and a held
  row whose hold went.
- B, teardown lines. The calls of the three places that end things by a
  tab's id outside the table: T1, `endRun` and `finishSession`. A call added
  to any is red; one taken out shortens the list in the same change.
- C, rows. How many rows are fixed. A new row is a held row, or the number
  changes in review.
- D, doors named after the second provider. The members of the two core
  interfaces a provider is handed (`LifecycleCore`, `LocalLaunchCore`) and
  of the launch bindings' ports, their methods' parameters, and the launch
  bindings' exports, whose name holds that provider's id: 21 today, as
  listed. One added is red; one renamed or gone comes off the list.

What it cannot see, and says so in its header: a store keyed by a tab's id
under another name, through a variable, or inside another object; a store
made inside a function; a class's private field, and a second class's field
named as the first's in one file; a store keyed by a run, a lease, a
conversation or a canvas; the failed start's own unwind; a feature's own door
in its own file. It guards against a slip, not against someone working round
it, and it is not a boundary.

Already held, and only named here: no new provider-name comparison in session
code (`tests/unit/architecture/provider-name-ratchet.test.ts`);
`pty-manager.ts`'s own stores, exactly (the teardown ledger's RATCHET, exact
since S2.10); the file's length (ADR-030's cap, set to the file's length by
S2.10); every store read at every ending (the teardown ledgers); and the
by-moment tables.

## The closed list, and who takes each entry

Each entry names who takes it. "Stays" means no lane is named: the entry
stays where it is, at its own door, and leaves the list only through a hold
under a held row or a move to the tab's record, its number falling in the
same change.

- The old SSH path: its eight stores in `pty-manager.ts`, its two launch
  marks in `pty-handlers.ts` (T1's second and third calls), its fixed rows,
  and the remote helper module's standing for it (today's tabs, restored
  tabs, and the last path's value for it): that path's deletion (beta.39).
- The rest of the remote helper module's twelve maps, behind its one door
  (T1's first call): the tab's facts across a Restart (sign-in tabs, kept
  on, kept shown, clock shown, conversations, fresh asked, program restarts,
  and the rest of the last path) stay, because several are written before a
  record exists; one start's facts (status models, prompts seen) are the
  transport part's by right, taken by the first lane that next edits that
  door.
- The canvas and vision stores (17 in nine files) and T1's canvas markers
  call: the Canvas service step.
- The two `pty-manager.ts` stores not keyed by a tab (the taken leases, by
  lease; the uncertain conversations, by conversation), and the 21 doors
  named after the second provider (check D): S2.11, the second provider's
  parity on the contract. They are not yet neutral; S2.10 renamed none of
  them.
- The second provider's gateway token mark stays in its package, on the list
  and not held, by decision: it outlives its run and marks a served session,
  which has no record. S2.11 meets the contract with it there.
- The session helper's 17 stores (the held terminal and its ending, the
  adoption surface, the saved tabs): stay, each let go of by the helper's own
  doors; the list's note names them.
- Everything else on the list (76 stores in 39 files: the Conductor MCP
  server's nine, the account identity's five, the hooks gateway's four, the
  carried journals' four, the account usage's four, the one-launch-at-a-time
  queue's three, and the rest): stays. Each is a neighbour's own store, kept
  in its module by design (S2.9 changed who says it is let go of, not where
  it lives), let go of by its own fixed row or its own door.
- T1's other four calls: the Ask Conductor launch mark, the kept tab's end (it
  ends a session an update kept: more than a let-go), the restored tab not
  started and the local carry: stay, each leaving check B's list only with
  the store it ends.
- The fixed rows (51): seven say why in their `fixed` and stay for that
  reason; six are keyed (the session's keys) and stay; the other 38 are calls
  by id that the order test and the ledgers pin. The old SSH path's leave
  with it (beta.39); any other leaves when a lane makes it held, and
  `fixedRows` falls.
- The built-in list (18 rows): the launch move.
- A known wrinkle for the next harness: a provider that keeps no lease or
  hook file of its own borrows the keeper's part on its spawn
  (`launch-bindings.ts` holdersOf).

## Consequences

- A new store per tab in main fails the lock unless it is held, or listed
  with a raised number a reviewer sees.
- `pty-manager.ts` cannot grow by one line without the override label.
- The Canvas service step, the old SSH path's deletion and S2.11 each start
  from a closed list they may only shorten. **As built in 2.1.3-beta.40
  (ADR-059):** the old SSH path's deletion shortened it: `notHeld` 132 to 122 (at the merged tree 131 to 121),
  `fixedRows` 51 to 41, the module-level stores of `pty-manager.ts` (RATCHET)
  10 to 2, and `PTY_MANAGER_LINE_CAP` 6,595 to 2,519.
- The names say what they do: `openSession`, `closeSessionKeys`,
  `markTabClosed`, and the rows `sessionKeys` and `closedMark`. The scope
  object, which held nothing of its own since S2.9, is gone.
- Nothing changes on screen.

## Not chosen

- Holdings on scopes: a scope per session that held things by row. S2.9
  showed the table's held rows do the same with no object per tab; the scope
  kept only a key claim and one log line's list, so it went.
- A list of every store in main: most are not per tab, and a list that big
  is not reviewed. The lock counts only what is keyed by a tab's id.
- Moving the remote helper module's maps now: several are written before a
  record exists and find a kept session again across a Restart, a quit and
  an update. A move needs its own by-moment table, not the last merge before
  a cut.
- Renaming the doors named after the second provider now: S2.11 decides
  them with that provider's parity, and check D keeps their number from
  growing until then.
