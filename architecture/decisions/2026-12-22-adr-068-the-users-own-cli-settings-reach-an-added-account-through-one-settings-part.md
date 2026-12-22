# ADR-068: The user's own CLI settings reach an added account through one settings part of the session contract

- Status: Accepted (owner, 2026-12-22, issue #846: a value set once in the
  user's own settings is in effect in every account the app added, and it is one
  structure in the session contract). Built in parts by lane SETC42 of
  2.1.3-beta.42. This record comes with the first part: the contract, with Claude
  Code moved onto it.
- Date: 2026-12-22
- Related: ADR-045 (the checklist), ADR-049 (the app's own Codex keys),
  ADR-050 (one session contract), ADR-067 (a session on another machine is held
  against a local one), ADR-009 (adversarial review; tabled to the round before
  stable)

## Context

An account the app added has a home of its own, so the program's settings file
the user wrote is not in it. For Claude Code the app copies it there, less what
would change who signs in or where the account's work goes. That copy was written
twice over one cleaner: by account-profiles.ts for this computer and by a member
of the remote launch (`settingsCopy`) for a machine. For Codex nothing carries
the file, so an added account ignores the user's `config.toml` (#846). A third
assistant would have had to copy the Claude Code path to do what it does.

## Decision

1. **One part, four members.** `ProviderPackage.settings` is a
   `ProviderSettingsPart`: `file` (the file's name), `accountFolder` (the folder
   of an account's home on this computer that holds it; `''` for the home
   itself), `whole` (true: the account's file is the app's copy; false: it is the
   program's own file, in which the app keeps what it brought) and
   `compose(user, account)`, which is pure: text in, and out the text the
   account's file shall hold (or none), the keys left out, the keys the account
   sets itself and, when nothing was taken, why, in one sentence with no path and
   no content. Nothing in the part reads a disk, knows a machine or names an
   assistant.
2. **The same object on the machine.** It is also `RemoteAccounts.settings` on the
   package's remote launch, so what an account takes is one rule here and there.
   The conformance test holds that it is the same object.
3. **What each assistant gives.** Claude Code: `settings.json`, `.claude`,
   `whole`, and its cleaner as it was. Codex: nothing yet. Its claim names the gap
   `userSettings` at each place. Its fill is `config.toml`, the home itself, not
   `whole` (the file in an account is Codex's own: it holds trust and what Codex
   itself writes) and a merge as below.
4. **One reader and writer here.** `src/main/account-settings.ts`
   (`bringAccountSettings`) is the only code that reads the user's file and writes
   the account's, with the guards: the two files being one file, the account's
   config folder redirected outside its home, the copy being a link, a file over
   128 KB (one descriptor, one read of at most the bound and one byte), an
   unreadable file named by its errno alone, the write staged and renamed, the
   record the launch report reads. `whole` decides three things and nothing else:
   whether the account's file is read, whether an unreadable or refused user file
   removes it, and whether a write is skipped when the text is the same. A copy
   that is `whole` is written at every start, equal or not: the rename is what
   breaks a hard link to the user's own file. Only `whole` is built; a file the
   program owns is not written until its assistant needs it.
5. **On a machine** the app asks the user's file among the reads of a start on an
   added account, for every program whose accounts have the part, unless its
   launch reads it already. The `account` script writes what the part composed
   where the file is the app's copy, and keeps the program's own otherwise.
6. **The checklist gains the item `settings`** (level Full, at each place),
   "the user's own settings of the program reach an account the app added, less
   what would change who signs in or where its work goes". It is 20 items. A
   package that claims it has the part, composes purely, and one test starts an
   added account and reads the key in its file; a new assistant cannot claim Full
   without saying how its settings are handled.

### The merge rules, for a file the program owns (decided with the part)

These are built with the assistant that needs them. With U the user's file, A the
account's, R a line the app writes as a comment in A naming each key it brought
with a short hash of its decoded value:

1. A key with the same value in A and U is the app's, and is in R.
2. A key in A, not in R, with another value is the account's own, and U's is not
   taken.
3. A key in A and R with the same hash is the app's: U's value goes in; if U no
   longer has it, or the key is no longer allowed, it goes from A.
4. A key in A and R with another hash was changed in the account: it is the
   account's own from now on.
5. A key in R and not in A was taken out in the account: it stays out.
6. A key in neither and in U is put in, and named in R.
7. Where a key of U and one of A overlap without being the same, the account's
   stays.

Keys the program takes as one decision are taken or left whole. The account
always wins, and it is said. A file that cannot be read changes nothing, the tab
starts, and it is said once with the line number. Values are copied as written
and the account's own comments, order and line ends stay. No record is kept
beside the file: a second record can be behind, and is one more file on every
machine.

## Why this is not ADR-049 rule 3

Rule 3 keeps the app's own Codex keys (effort, hooks, the tool server and the
rest) on `-c`, never written into an account's `config.toml`. Those are the app's
instructions for one launch. The settings part carries the user's own keys, which
Codex reads from that file by design and which no per-launch argument reaches for
every kind of launch, on this computer and on a machine. The app's own keys stay
where rule 3 puts them.

## Consequences

- A third assistant gives four members. On another machine that is enough today
  for a file that is the app's copy (`whole`): the app asks the read, composes
  and writes with no line of its own changed. On this computer the part is so far
  brought in only by the profile home build (`account-profiles.ts`); the call
  from the accounts service's launch, for every package that has the part, comes
  with the part of this lane that brings Codex on this computer, and until then
  another assistant's file does not reach its accounts here or in a held tab. A
  file the program owns (not `whole`) is written nowhere yet. When those are in,
  filling the part needs no line of the app changed: if it does, the part is
  wrong.
- Claude Code's copy is 0600 on macOS and Linux (it had the default rights inside
  a folder that is 0700). That is the one difference this part makes on disk.
- Codex's gaps are on the closed lists (the conformance test, the parity list's
  N6) until the parts of the lane that close them.
- Not chosen: a separate copy path per assistant; a second record of what the app
  brought; writing the user's keys as `-c` arguments (they would not reach a
  program that reads its file, and the launch line would hold the user's values).
