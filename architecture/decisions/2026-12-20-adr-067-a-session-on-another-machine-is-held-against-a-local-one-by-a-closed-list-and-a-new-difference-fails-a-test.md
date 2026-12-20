# ADR-067: A session on another machine is held against a local one by a closed list, and a new difference fails a test

- Status: Accepted (2.1.3-beta.42, lane PARI42, PR 3)
- Date: 2026-12-20
- Related: ADR-045 (a harness claims one of three levels, and one test holds it to the claim), ADR-050 (one session
  contract, held by one guard and one list), ADR-046 (one remote path), ADR-066 (one owner tries a machine again);
  tests/wp1/remote-parity.json (the list), tests/unit/architecture/remote-parity.test.ts (the test),
  tests/unit/architecture/remote-places.ts (the finder of places); CONTEXT.d/2026-12-20-pari42-pr3-the-list.md (what was
  built, what is left). ADR-009 is not touched: the change adds a list and tests, and no path that ADR names.

## Context

The owner's rule is that a session on another machine shows and does what a local one shows and does, on Linux,
Windows and macOS; where it cannot, the screen says why in a word. Two things the app already holds come near it and
neither is it.

- ADR-045 holds what each assistant's package claims for the harness, in three levels (the app, the helper here, the
  helper there), and one test fails when a claim is false. It is about what a package says it can do, one claim at a
  time. It does not know a place in the app where a session is asked whether it is remote.
- ADR-050 holds the contract of a session by one guard and one list, by count: a store a tab holds, a way a tab ends. It
  does not know a field a status carries, a flag a start is given, or a tool the server offers.

Between them is where the differences were. The record of the lane's comparison (85 differences, each a place in the
code, found by hand) shows what they look like: a limit that is drawn from a window's percent on this computer and
from a machine's last figure on the other, a settings file a local start writes and a remote start does not, a tool
one side is offered and the other is not, a component that asks `sessionType === 'ssh'` and shows less. None of them
was wrong by intent. Each one was a question somebody asked in a place, and nobody was asked in return. A list written by
hand once would be true on the day it was written and false on the next merge, so the owner's rule would hold until
the first new field.

## Decision

1. **One list, by place and by field, closed.** `tests/wp1/remote-parity.json` has two arrays.
   - `entries`: every difference between a session on another machine and a local one, one entry each, in one of three
     states. **same**: one rule serves both and a test holds it. **different**: the remote session shows or does
     it differently, and the entry gives the reason (a natural difference: the machine, not the app, owns the thing) or
     the pull request that closes it. **missing**: the remote session does not have it at all; the entry names the
     issue and, when one is built, the pull request that builds it. An entry is one state, has a reason or an issue,
     and appears once.
   - `places`: every line of the app that asks whether a session is remote, one line each: the file, the function
     around it, the text of the question, and its number when a function asks the same text twice; the entry it belongs
     to; and the reason this place asks (read by someone reading the place, never copied from another place).
2. **A test reads the code and holds the list in both directions.**
   `tests/unit/architecture/remote-parity.test.ts` finds what the code does today, by four scans, and compares it with
   the list both ways round: found and not listed is red, listed and not found is red.
   - A: the fields of a recorded status, for each assistant: the local mapping and the remote keep list with its mapping,
     by their keys. Claude Code's local names are every name its whole deployed status line script sets on the status,
     the shared gather included, not a slice of it.
   - B: what a start is given, for each assistant (a driver by provider id; an assistant with no driver fails the test):
     the remote start is the real launch on a fixture machine with every option set; the local start is read from the
     source of the code its own start leaves through, compared by the settings file's top-level keys, its allowed
     permissions, the environment's names and the flags' names. For Claude Code that is the functions that build it,
     the finish `pty-manager.ts` gives its environment (the config folder, the gate's folders, the worktree, the git
     ceiling of an Ask session) and the functions that set the variables of its account's launch
     (`account-profiles.ts`: the home it runs in, the stores moved with it, the git and npm pins). The second
     assistant's start leaves through its package's own local launch, which pty-manager does not finish: its builder and
     that launch's start function are read (the launch sets the worktree it designates), and the finish is not counted
     for it. The second assistant's flags are
     compared one way, because most of them come from builders both launches call. The two sides keep an account apart
     in different ways (this computer: a profile home with its stores and pins; a machine: its own folder, named by
     `CLAUDE_CONFIG_DIR`), and that is one natural entry (N2) under the account kind, with the true reason read from
     both launches; the second assistant's account folder is set the same way on both sides, so it is not a difference.
   - C: the tools the server offers each side, from the remote tool list and the review tools' rows.
   - D: the places (`remote-places.ts`): every comparison of a session's place with `ssh`, `ssh-tmux`, `local` or
     `remote`, every read of `isSsh`, `isRemote`, `sshConfig`, `mainRunsOn`, `partnerRunsOn` or `runsOn` that is asked, a
     start's `options.ssh`, and every call of a function that asks (`isRemoteHelperTab`, `runsThroughRemoteHelper`,
     `useHelperTabHost`, `restartTabKind`, `isFarKind`, `runsElsewhere`, `cliSignInOf`, `useRunsOnAMachine`).
   Each scan has a control that must find something, so a scan that stopped working fails instead of passing on nothing.
   A new place reads as: "a new place asks whether a session is remote: make one rule serve both, or add it here with its
   reason", naming the file, the function and the text. Two places in one function are two lines and may not share a reason.
   An entry that says `same` carries no scan name and no harness gap: those compare against every entry whatever its state,
   so a name left on a same entry would keep a difference that is still in the code looking listed.
3. **The harness contract's gaps are tied in.** Every gap the contract still names in its helper-there column has its
   entry, and no entry names a gap the contract has closed. A package that closes a gap takes its entry out in the same
   change, or the test is red.
4. **A difference leaves the list when it is gone, not when it is hidden.** An entry whose difference no scan finds any
   more is red until it is removed; a place that no longer asks is red until its line is removed. A difference is fixed in
   a pull request that says which entries it closes, and the pull request removes them or turns them to `same`.

It extends ADR-045 and ADR-050 on one point and does not replace either. ADR-045 holds what a package claims; this holds
what the app does with a session once it knows the session is remote. ADR-050 holds that a session ends and is held
the same way on every route; this holds that it is shown and fed the same way. The list sits beside ADR-050's
`session-contract.json`, but it is by place, not by count: a count of questions can stay the same while one question
moves into a place nobody has read.

## What the test cannot see

It reads the app's source, not the app, and it reads names, not meaning. Said here so nobody takes a green run for more
than it is.

- **A question under another name.** A question asked through a variable that was set from the connection (`const far =
  session.sessionType; ... far ? a : b`) is not found where it is used; only the first read is, and only when it is itself
  asked. A helper that hides the question behind a new name (`isSomewhereElse(s)`) is not found until the name is added
  to the finder's list.
- **A difference that asks nothing.** A feature built for local only, with no question about where the session is, is
  never asked about, so nothing finds it. The scans over the fields of a status, a start and the tool list are there for
  this: they compare what each side is given and need no question. A field of a payload that is copied by a spread is
  seen only through the keys of the recorded status the scan builds.
- **What a start takes away.** An account's start strips the ambient variables its package names (an inherited
  `CLAUDE_CONFIG_DIR` among them) and gives values; scan B compares the names a start sets. A variable whose name
  is held in another variable (the PATH the account's launch extends) is not named either.
- **What a driver does not read.** Each driver names the functions its assistant's local start is built and finished by;
  a variable set anywhere else is not seen. A third assistant's driver reads its own launch, not Claude Code's finish,
  and a driver that reads too little finds too little: its control names what the scan must find.
- **What a program does.** The assistant's own program, the helper on the other machine and the machine itself are not
  run. The scans build the same inputs for both sides and compare what the app produces; whether the machine then
  answers is for the live checks.
- **What is shown.** A place that is listed as the same is the same in what it asks and is told. Whether it draws the
  same pixels is for the renderer tests and the owner's look.
- **A reason's truth.** The test holds that a reason exists, that it is unique to its place and that it is not a stub. It
  cannot hold that it is right. That is for the review of the pull request that adds the line.

## Consequences

- A change that adds a field to a status, a setting to a start, a tool, or a question in a component fails a test with a
  message that names the place, until the change either makes one rule serve both sides or adds the line with its
  reason. The cost lands on the author of the change, at the time, with the code open.
- The list is long (a line for every place that asks, at the time of writing 258 in 98 files) and the first reading of a
  new place is a few minutes. It is the price of a list that stays true. Most lines say that the place is the one rule for
  both sides, and are short.
- A pull request that closes a difference edits the list in the same change, so what is left reads off the file: the
  entries still `different` or `missing` with their issue are the work.
- The finder of places has its own tests on made-up source, so a rule that stops matching fails there, with the
  fixture that shows it.

## Not chosen

- **A count, as ADR-050's lock has.** A count passes when one question is removed and another is added. By place and by
  text, it does not.
- **A lint rule that forbids asking.** A great many of the questions are right: the machine's name is shown only for a
  session that has a machine. The point is that each is read and written down, not that none exists.
- **Generating the list from the code.** A list the code writes cannot disagree with the code, and so cannot say
  anything. The reasons are the content; the scan only finds what needs one.
- **One scan only (the places).** The places are the questions somebody asked. The fields a status carries, the flags a
  start is given and the tools a server offers are differences where nobody asked, so they have scans of their own.
