# ADR-052: A closed Codex account's own model list, read under the usage read's bounds

- Status: Accepted (2.1.3-beta.38, lane CXF38, Codex parity part 1). The
  owner's question on it was open when it was built and took the brief's
  stated default (see the lane's fragment, "Defaults taken").
- Date: 2026-12-14
- Related: ADR-022 (a closed Codex account's usage read: this widens it by
  one read kind under its bounds 2 to 4). ADR-009 (a new CLI run in an
  account's folder is security-sensitive; the lane's fragment has the
  note). aicc_planning#362 (the Codex picker offers the installed Codex's
  bundled list). Numbered 052 because ADR-051 is the last ADR on the
  beta.38 aggregate at this lane's base.

## Context

The Codex model picker offers the list bundled in the installed Codex
(`codex debug models --bundled`, read in a fresh empty folder, no sign-in,
no network). OpenAI can offer an account a model before the installed
binary carries it; Codex's own picker then shows it, because Codex builds
its list from the account's own catalogue (fetched online with the
account's sign-in, kept five minutes in the account folder's
models_cache.json; signed out, the bundled list). The owner's parity rule
("parity means the same as Claude") asks the app's picker to offer what
Codex's offers. The same command without `--bundled` prints that catalogue
in the same JSON (read at rust-v0.153.4 and rust-v0.177.4, the lane's
fragment names the files and lines). It needs the account's sign-in, so it
has to run in the account's own folder: credential territory.

## Decision

1. **Where.** Only in a managed account's own folder (never this computer's
   own Codex folder, never another machine), as one constant argv,
   `debug models` (the runner's `account-models`): no `--bundled`, no `-c`,
   `--enable` or `--disable`.
2. **Under ADR-022 bounds 2 to 4, exactly as the usage read.** Only an
   enabled, signed-in (ChatGPT), managed account nothing uses; the realm's
   status-run checks; the allowlisted environment; the realm held with its
   sign-in lock (the CLI may refresh the sign-in and writes its cache
   there); the executable captured once and re-checked before the start
   and after the answer; the caller's last word (required) asked with
   nothing awaited before the spawn; one helper at a time, shared with the
   usage read; 20 s; output capped (4 MiB) and read by the bundled read's
   strict parser; the realm let go only once the process chain has ended.
   Unlike the usage read it may run on a too-new CLI, as the bundled read
   does: its output is the bundled read's JSON, and a shape the reader does
   not take is no list.
3. **When.** Right after a closed account's usage read has ended, under
   that read's lease and in its turn, the last word asked again (an
   account opened meanwhile is not read); at most once per account in six
   hours (a read refused before it started spends none). On Sentinel's
   Re-run (waited for, at most 45 s) and on every check that finds the CLI
   (in the background; PRIVACY.md names each: Check again, Add it to PATH
   for me, the Set up Codex page on entry and on each return from its
   terminal, an install or update tab's end, a row shown not found looking
   by itself, the app's own Codex update): one read, whatever the spacing,
   in one account the background check may read, the one whose list was
   never asked for first, then the one asked longest ago (amended at the
   beta.38 merge: it was the first in the registry, so with two idle
   accounts a press never reached the second). Never at start-up by itself.
4. **What is kept.** Each model's id, name and levels, the CLI version that
   printed the list and the read time; never an account. Seven days, in
   the CONFIG folder in use (codex-account-models.json), read back at the
   next start, each entry checked again when read; what that read or a
   later use drops (past seven days, or not a kept model) leaves the file
   too (amended at the beta.38 merge).
5. **What the picker offers.** The bundled list (always read; the offline
   fallback) overlaid with the kept lists: union by id, the account list's
   name and levels winning, its models first. A failed or unreadable
   account read changes nothing. No bundled list (the CLI off or not
   found): no kept list is offered.
6. **Sentinel** names the source of the list it compared with: the account
   list (and the day it was read) over the bundled one, or the bundled one
   alone, or the shipped list.

## Alternatives considered

- **`model/list` on the usage read's app-server connection.** The
  app-server protocol has a `model/list` request (app-server-protocol
  common.rs, at rust-v0.153.4 and rust-v0.177.4; the lane's fragment has
  the lines). Not taken: it would be a fourth message beside ADR-022's
  exactly three, widening that bound and its per-version comparison of the
  messages' schemas; it would run only on the supported versions the usage
  read runs on, where `debug models` may run on a too-new CLI as the
  bundled read does; and its answer is one more schema to check at each
  version, where `debug models` prints the JSON the bundled read's strict
  parser already takes.
- **Reading beside an open session.** It would reach an account that
  always has a session open, but it runs a second Codex in the folder that
  session holds (its sign-in, which the CLI may refresh, and its cache).
  Not taken without the owner's word.

## Consequences

- One more network call on an account's behalf, made by Codex itself with
  that account's sign-in, to OpenAI only, at most once per account in six
  hours, and once for each Re-run or check that finds the CLI (Codex
  fetches only when its own five-minute cache is stale). PRIVACY.md and
  the Feature Guide say so, naming each check.
- An account that always has a session open is never read: its pickers show
  the bundled list and what other accounts' lists added. The Feature Guide
  says so, as a known issue with its workaround. Reading beside an open
  session would need the owner's word.
- The list run's argv, environment and kill chain are security-sensitive
  (ADR-009): the pre-stable round reads them with the usage read's.
