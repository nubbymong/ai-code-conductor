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

1. **One part, five members.** `ProviderPackage.settings` is a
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
   `whole`, its cleaner as it was, and no `choices`. Codex: `config.toml`, the home
   itself, not `whole` (the file in an account is Codex's own: it holds trust and
   what Codex itself writes), a merge as below, and one choice, `tools`. Both have
   the part on this computer and on a machine.
   - **The fifth member, `choices`,** is the groups of settings the user may turn
     off for one account: each an id, a label and a help line, in the program's own
     words. `compose` takes the ids left out. Why a member: the choice is per
     account and per program, and the page and the reader and writer must handle it
     without knowing which program it is. The answer is a fact of the account
     record (`settingsLeftOut`, plain ids; the account list schema is 5), shown as
     one switch on the account's details, and it counts wherever the account runs.
     A part with none shows no switch.
   - **Tool connections** (`mcp_*` root keys) and `notify` are carried, whole with
     their addresses and tokens, or not at all (owner, 2026-12-22). A server entry
     with neither a command nor a URL, or with both, is carried to no account and
     named on it, since Codex loads no file with one.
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
   breaks a hard link to the user's own file. A file the program owns is never
   removed, and is written only when the text differs and only while it still
   holds what was read.
5. **On a machine** the app asks the user's file among the reads of a start on an
   added account, for every program whose accounts have the part, unless its
   launch reads it already. Where the account's file is the app's copy (`whole`),
   the `account` script writes what the part composed. Where it is the program's
   own, the account's file is read too, the two are decoded, bounded and composed
   by the same function as on this computer, with the account's switches, and the
   script writes the result only while the file still holds the bytes that were
   read (their SHA-256, or `-` for none). A file that is there and was not taken
   (the user's over 128 KiB, the account's over the 256 KiB a read on a machine
   takes, one that cannot be opened, or one whose read ends short) is never read
   as none. The script travels with each start, so a machine holds no older one.
   **What is promised about another writer, here and on a machine:** the app
   writes an account's own file only over the bytes it read, compared right
   before the new file is moved into place, so a write by the program that lands
   between that compare and the move is lost.
   A sign-in tab writes nothing.
6. **What an account says.** A start that could not read a file, or left a tool
   entry out, leaves a line on that account's details (the same channel as the
   launch reports, asked by the account's id), in fixed words with no content of
   either file, for the place it was in, this computer or a machine, which the
   line names; a later start in that place that brings everything takes it away,
   and no other place's, and a machine taken off the list takes its line with it.
   The part's
   `compose` throwing is a refusal in fixed words, here and on a machine: its
   message is never logged, as a parser's message can hold text of the file. A
   merged text that does not read back as it should is not written, and the
   account says the app could not combine the two: neither file is the user's to
   mend. What stays out of the account's file, or stays the account's own, is
   logged by name when it changes, whether or not the file was written.
7. **The checklist gains the item `settings`** (level Full, at each place),
   "the user's own settings of the program reach an account the app added, less
   what would change who signs in or where its work goes". It is 20 items. A
   package that claims it has the part, composes purely, and one test starts an
   added account and reads the key in its file; a new assistant cannot claim Full
   without saying how its settings are handled.

### The merge rules, for a file the program owns

With U the user's file, A the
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
8. A group, or a tool's connection, that A took a key out of is A's own as it
   stands, whole: nothing of it follows U, and R keeps the taken key marked while
   U has a key of that group. Nothing is added to a tool that would be left with
   neither a command nor a URL.

A key Codex itself drops when it writes a tool's entry again (`codex mcp add`
writes every one: a key it does not know, an empty list or table, a default
written out) was not taken out by the account. Rules 5 and 8 do not count it, and
a new value the user writes for it is brought. Codex also writes a tool's two
timeouts in seconds as decimals (`5` as `5.0`), so for those two keys a whole
number and its decimal are one value. A `startup_timeout_ms` is written again
under the seconds name, and after that rewrite that timeout is the account's own.

A table written as one inline value takes no further key, so when U adds one, or
changes its only one, A's statement is taken out and U's is brought again. Whose
a key is, is decided as if every choice were on: a choice turned off takes out
what equals the user's even where the app's line was lost, also an equal entry
somebody typed into A.

A tool that goes, because its choice is turned off or U drops it, takes A's own
settings of it along (the log names it), and one A had switched off (`enabled =
false`) comes back switched off: R keeps that one fact. A tool changed in the
account, or with a key taken out of it, stays when its choice is turned off, and
is named with the keys that stay the account's own. A choice turned off counts
from the first start at which both files read.

Keys the program takes as one decision are taken or left whole. The account
always wins, and it is said. A file that cannot be read changes nothing, the tab
starts, and it is said once with the line number. Values are copied as written
and the account's own comments, order and line ends stay. No record is kept
beside the file: a second record can be behind, and is one more file on every
machine.

Codex's groups, each from Codex's own code: the sandbox and permission keys; the
two ways of filtering the shell environment; the key bindings; web search; the two
instruction pairs; model with its effort; the old and new names of one setting; the
rollout budget; the three wait times of its agents (`windows.allow_mxc`, which
Codex checks against the account's sandbox, stays the account's own); and
each tool server's connection and, apart from it, the two names of its start
timeout (how else a server is used, such as `enabled` or a tool's approval, is its
own key). The app's own server names are never carried. The write
is staged and placed only while the account's file still holds what was read, asked
before each rename attempt.

The file is the only record, so a rewrite that loses every comment (Codex's
`/import` writes it anew) costs three things. A key the user changes in their own
file after it and before the account's next start reads as the account's own, and
stays until it is deleted there, a tool with its choice turned off included. A key the
account had taken out comes back once. And a tool the account had switched off,
and that is away just then, comes back switched on. A second record beside the
file would close all three, and would be a record that can be behind.

## Amended 2026-12-22 (#866): the user's instructions file

The part has a sixth member, `instructions`: the program's name for the user's
own instructions file in an added account, and the names it reads in the user's
folder before it (Codex: `AGENTS.md`, and `AGENTS.override.md` first), or
`null`. Every run on an added account on this computer (a session, a background
run, a review, an analysis) is preceded by one copy of it, by the rule a Windows
machine's account has (ADR-030): written while the account has no such file or
still holds what the app wrote (the hash is recorded beside it), taken out when
the user's is gone, and a file the account made its own is never touched. A
review and an analysis read the account folder's file whatever their switches
say, as they do on the user's own sign-in, so they are given it whatever the
account has run before; the settings file they ignore is not brought for them. A
name read before the plain one that cannot be read is passed by, as Codex passes
it by; a new copy whose record cannot be written is taken out again. Claude Code says `null`: its `CLAUDE.md` is composed by the home build
with a header and the account's own overlay, so the app owns that file whole, the
opposite rule; its writer stays in account-profiles.ts. On a machine the account
folder links the same name (`CODEX_SHARED_FILES`, built from the declaration);
the names read before it are not carried there.

## Why this is not ADR-049 rule 3

Rule 3 keeps the app's own Codex keys (effort, hooks, the tool server and the
rest) on `-c`, never written into an account's `config.toml`. Those are the app's
instructions for one launch. The settings part carries the user's own keys, which
Codex reads from that file by design and which no per-launch argument reaches for
every kind of launch, on this computer and on a machine. The app's own keys stay
where rule 3 puts them.

## Consequences

- A third assistant gives six members and needs no line of the app changed: if
  it does, the part is wrong. The profile home build brings a file that is the
  app's copy; the accounts service's launch brings the part, for every package
  that has one, into an added account before a session or an agent starts there
  (a review brings the instructions file only, amended 2026-12-22, #866), and a
  start on a machine brings it into the account's folder there.
- Claude Code's copy is 0600 on macOS and Linux (it had the default rights inside
  a folder that is 0700). That is the one difference this part makes on disk.
- Codex's gaps of this item are closed: none is left on the conformance test's
  list, and the parity list's N6 reads the same on both sides.
- Not chosen: a separate copy path per assistant; a second record of what the app
  brought; writing the user's keys as `-c` arguments (they would not reach a
  program that reads its file, and the launch line would hold the user's values).
