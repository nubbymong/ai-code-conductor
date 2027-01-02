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
     source of the code its own start passes through, compared by the settings file's top-level keys, its allowed
     permissions, the environment's names and the flags' names. Each driver names its start's call list: every function
     the start passes its environment through, from `spawnPtyResolved` down to the spawn, each either read by the one
     reader of variables (`variablesSetBy`) or not read, with a reason a reviewer can check in its code (the list is
     below, under what a driver does not read). The drivers have that one reader and no other: their own test fails on
     a second function that decides which variables a function sets. It fails closed: every shortcut it takes is taken
     only where its condition is proven at the write, and whatever it cannot prove there is a finding of its own,
     `<unreadable x[key]>`, which the list must name like any variable. It takes a name of any case and any length
     written onto an object (also through a pattern, `++` or a loop's target; Windows reads a name in any case); a key
     that names a constant (of the function's file, or of the file it imports it from) as the constant's text, where no
     binding in the function or around it shadows the constant; a template with holes as a family (`GIT_CONFIG_KEY_*`);
     a number as its text; a setter of the file (a top-level function, const arrow or function expression that writes
     the key it is handed) at each call, where the setter is proven to write that key and nothing else (its object and
     key are used in no other way, which the allow-list below proves strictly) and the callee is proven to be that
     setter by its ONE binding in the whole program; and a key held by hand. A hold is for one variable of one function,
     and holds a write only where that variable has ONE binding in the function, of the shape the hold names, with the
     write in its reach: one name (its binding is the lookup the hold names, node for node), one family (its binding is
     `const name = commandSecretEnvName(...)`, that function proven by its one binding in the program to be the one of
     the file the hold names) or a copy (its binding is the const variable of a loop over the names of the object it
     copies, the write is in that loop's body, and that object is a parameter never set again, or made by a call of the
     function and file the hold names, proven by the callee's ONE binding in the whole program, never by its text; a copy
     adds no name). Every object a function of a start writes is taken for an environment, so a write onto another one
     is a finding a person reads; the finish alone also writes the launch's own records, and its row names its four,
     each by the exact text of its write, held only where the one binding that write uses (by scope, never every binding
     of the name) is a variable of the function, or a parameter of the function itself, and no value that binding takes
     names an environment (a record no longer written is a finding). An object literal counts when it is an environment
     by its signs (a key spelled as a variable, an upper-case first letter included, a spread of an environment, or
     standing where one goes), or when a binding written as an environment is made of it; not when it is a call's
     options. The reader reads by an ALLOW-LIST (seventh round): it does not list the ways a name can be written and
     skip the rest. Every use of an environment the reader has counted as one (an object a member write sets, the
     object a setter, Object or Reflect is handed, a binding of the function named or made as one, and whatever carries
     it on: an alias, a field of a literal, a parameter of the function's own, what that function hands back) and every
     use of a key held by hand is one of the forms it proves, or a finding of its own, `<unreadable env in
     Reflect.set() at line N>`. What the reader does not count as an environment is not read at all; the four ways it
     misses one are named under "The one reader's named limits" below. The forms are: a member read or written (not a
     method called on it), `delete`, a test, a comparison, a text, a loop over it (the loop's own variable is not
     followed), a spread into a literal, handed back, a read of Object or Reflect (`Object.keys`), the target of
     `Object.assign` with each source proven, or a call of a setter, of a function on the start's call list (proven by
     its one binding in the program, following re-exports), of a function of its own, or of a call held by hand
     (`CALLS_HELD`: a function handed in through an object, `provider.localLaunch.start` or `i.askGit`, each held for
     one function and one callee text, standing for a function of the same list, with its root bound once and never set
     again; the drivers' test holds that each is still called). What a counted environment is made of or set to (a
     declarator, an assignment or a default of the binding) is proven the same way: a call there that is not proven,
     `new`, or a tagged template is a finding. A source of `Object.assign` and a spread into an environment literal are
     proven where the source is itself such a call, `new` or tagged template; a source that is a variable or a member
     is followed only when it is itself counted (in practice, a variable whose name ends in `env`), and what an array holds is not
     looked into. So a write
     through `Reflect.set`, `Reflect.defineProperty`, `Object.defineProperty` or `Object.defineProperties` onto a
     binding of the function that is an environment, and an environment handed to a function nobody named, are each
     reported, not skipped; the same write onto a field of another object (`direct.env`, `i.env`) is not seen. What
     differs between the starts is
     the row `pty-manager.ts` gives them. Claude Code keeps its `claude-shell` row: pty-manager runs its prologue and its
     finish and then calls the package's start with the finished environment, so its list holds the function that builds
     the environment, the account's launch (`providers/claude/account-home.ts`: the home it runs in, the stores moved with it, the git
     and npm pins), the finish (the config folder, the gate's folders, the worktree, the git ceiling of an Ask session),
     the package's start function (the agent templates' variable, the tab name's) and the direct start on Windows. The
     second assistant has no row: pty-manager calls its package's start first and never finishes the environment for it,
     so its list holds that start function (it sets the worktree it designates) and its builders, and not the finish. The
     second assistant's flags are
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
  is held in another variable is read when the variable is a constant and reported when it is not, but for six keys
  held by hand, each for one variable of one function and checked at each write it holds: the PATH the account's
  launch extends (a name both sides have; the key's one binding is the lookup of PATH's spelling, node for node), the
  Button secrets' family in Claude Code's builder (the key's one binding is made by `commandSecretEnvName`, imported
  from `src/shared/command-secret.ts`), and four copies, each write held only where the key's one binding is the const
  variable of a loop over the names it copies and the write is in that loop's body (`withFullyQualifiedProgramLookup`,
  `withoutCurrentFolderLookup`, `askGitEnvironment`, `claudeDirectStart`). A second key of the same variable name in
  the same function is reported, and the held one with it. A hold whose name or reason is wrong is not seen.
- **A write with no sign of an environment.** A key of an object literal that has no key spelled as a variable (an
  upper-case first letter or an underscore counts), spreads no environment, does not stand where one goes and is not
  what a binding written as an environment is made of, handed back as an environment (`return { windir: x }`), is not
  read: options look the same. Nor are the names an object brings in by a spread, an `Object.assign` or a declarator
  of a variable or a member (`{ ...env }`, `i.env`, `process.env`): they are set where that object is built, which the
  call list reads, or they are the inherited environment. A call there is proven where it stands in the source itself
  (`Object.assign(env, launchExtras())`, `{ ...launchExtras() }`); where the source is a variable, the call that built
  the variable is proven only when the variable is counted as an environment (the first named limit of the one reader,
  below).
- **What a driver does not read.** Each driver's call list (`calls`, in tests/wp1/remote-parity-drivers.ts) names every
  function its assistant's local start passes its environment through, from `spawnPtyResolved` down to the spawn, as
  R (read by the one reader) or N (not read, with its reason in the list, which the drivers' test holds to be there and
  every function on it to be in its file). Since the seventh round an environment a read function hands to a function
  the list does not name is a finding (the allow-list above), so a function a later change adds to the start shows
  up the first time the environment is handed to it; what the list cannot see is a function marked N, which is
  trusted by its reason, and one that writes a name with no environment handed to it (into shared state the start
  later copies, which the scan sees as the inherited environment). A third assistant brings its own list. A package
  that offers `terminalTabEnv` adds its row beside `terminalTabEnvOf` on the list of the start whose builder takes a
  terminal tab's variables (Claude Code's, today): the drivers' test reads every registered package's index for the
  member in any form a package can give it (a method or field of a class, a method or member of an object literal, a
  property assigned), fails closed on an index that names it any other way or whose class inherits members it does
  not show, and compares what it read with what the registered packages offer as they run (`providerMembers`).
  - Claude Code (row `claude-shell`), in its order. R: `buildClaudeLocalSpawn` (with the Button secrets' family,
    CCC_CMD_SECRET_*, on D70 beside CCC_ARG_SECRET: both are set for a terminal tab only, from the same builder),
    `claudeProtectiveEnv`, `withAskModPluginDir` (CLAUDE_CODE_PLUGIN_DIRS, an Ask launch with the mod; on D79 beside
    CCC_ASK_PROMPT), `withFullyQualifiedProgramLookup` and `withoutCurrentFolderLookup` (NoDefaultCurrentDirectoryInExePath
    on Windows; on D84 beside the second assistant's), `withProfileHome`, `profileHomeLaunchBase`, `profileRealmSet`,
    `sharedConfigPins`, the finish in `spawnPtyResolved` (with its four records, each held at its write), `askGitEnvironment`,
    `startClaudeLocalLaunch`, `claudeDirectStart` and `buildClaudeDirectLaunch` (CCC_CLAUDE_BIN, the Claude Code the
    resume list starts; on D84 beside the second assistant's CCC_CODEX_EXECUTABLE). N: the package's
    `buildSpawnCommand` and `claudeTerminalTabEnv` (they hand on what a read function gives), `terminalTabEnvOf` (it
    merges each registered package's `terminalTabEnv`, today only Claude Code's, and writes no name of its own) and the
    package's `terminalTabEnv` (it hands back `claudeTerminalTabEnv`, so `claudeProtectiveEnv`'s names, read), `elevatedKeptVariables`
    (it reads four names for sudo's words), `withAccountHome` (it hands the environment to the package that keeps the
    home, whose composition is read), `realmEnvForProvider` and `applyRealmEnvPatch` (the patch they set is
    profileRealmSet's, read; they take the package's ambient authority variables away), `withProfileDifference` (the
    names the user's PowerShell profile changes: data and not code, so no list can name them; then the lookup rule
    again, read), `claudeShellLine` and `claudeShellLineTextRoom` (they read the environment for the typed line, which
    names variables and sets none but the resume list's CCC_CLAUDE_BIN: the line sets it on every system where the list
    runs, and the driver finds that name where a direct start on Windows sets it, in `buildClaudeDirectLaunch`, read),
    `spawnAgentPty` and `spawnPlainPty` (node-pty or the local session helper's holder, which copies the environment
    and, on a Unix computer, sets PWD and TERM as node-pty does), `takeOverKeptLaunch` (it hands back a session
    that is held already and builds no environment), `recordManagedLaunchPreflight` (it records the preflight for the
    managed-launch panel and is handed the environment read-only) and `pickerCandidateDirs` (it lists the resume list's
    worktrees with git, run with a copy of the environment). Held calls: `provider.buildSpawnCommand` and
    `provider.localLaunch.start` in the finish, `spawnAgentPty` and `askGitEnvironment` handed in to
    `startClaudeLocalLaunch`, and `i.askGit` in `claudeDirectStart`.
  - The second assistant (no row), in its order. R: `startCodexLocalLaunch`, `buildCodexSpawn`, `buildCodexSpawnCommand`
    (its setter `setOwned` is read at each call). N: `prepareLaunch` of the accounts service (the realm environment;
    its patch sets the account folder, the driver's inherited name, which its remote launch sets too),
    `prepareCodexCanvasLaunch` (it gives the worktree, and the launch sets the variable, read there), the package's
    `buildSpawnCommand` (it hands on to the builder), `setOwned` (a setter, read at each call), `dropVariable` (it takes a
    name away), `codexCmdExeTarget`, `codexShellEnv` and `pickerNodeFor` (they read the environment and write none),
    and `spawnAgentPty` (a call held by hand: handed in through the launch core).
- **The one reader's named limits.** The allow-list reads the variables of a function, by scope, and only the bindings
  it has counted as environments (the signs are listed in decision 2, scan B); a use of one it has not counted is not
  read. Four ways it misses one, each with what would close it:
  - A source that flows into an environment is proven only when its variable is itself counted. A source of
    `Object.assign`, or a spread into an environment literal, that is a variable, or an array or spread that holds one,
    is not followed to its declarator unless the variable's name ends in `env`: `const extra = launchExtras();
    Object.assign(env, extra)` is not reported where the same with `extraEnv` is. Close it by counting the root binding
    of every `Object.assign` source and of every spread into an environment literal, so its declarator goes through
    the proof of sources, and by letting that proof look inside array elements and spread arguments.
  - A binding declared outside the function that is set to an environment is not counted: the reader drops it without
    a finding, so `shared = env` with `shared` declared at the top of the file, then `Reflect.set(shared, ...)`, is not
    seen, where the same with `shared` declared in the function is reported. Close it by reporting such a binding as
    `<unreadable env in shared at line N>` instead of dropping it.
  - A loop over an environment, or over an array that holds one (`for (const e of [env]) tag(e)`), is taken as a read:
    the loop's own variable is not counted, so what the loop hands the environment to is not read. Close it by
    counting the loop's variable.
  - A write through Object or Reflect onto a field environment (`Reflect.set(direct.env, ...)`, `Object.defineProperty(
    i.env, ...)`) is not seen: only the root (`direct`, `i`) is counted, and the field is read as a member read. The
    copy hold copies one such field (`direct.env`) into the environment, so a name written onto it that way is
    carried by the copy unread. Close it by reporting an Object or Reflect write call whose first argument is a member
    rather than a binding of the function.

  Beside these: the reader does not follow an environment that is only ever a field of another object (`options.env`,
  `this.env`) where it is handed on, only where a member of it is written and where a counted variable takes it; it
  reads a `var` declared in a block as that block's; it does not
  run what is dynamic (`eval`, `with`, `arguments`, a function made from text); a binding named in capitals
  (`AGENTS_ENV`) is taken for the constant of a key, not an environment; a call held by hand stands for the function its
  reason names, which a reviewer checks; and a function marked N is trusted by its reason. Since the review's seventh
  round these limits are where anything a later review still names goes: it is added here, with what would close it,
  not made another round of the reader.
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
- The list is long (a line for every place that asks: 258 in 98 files when it was written, 265 in 105 when it was merged into
  the beta.42 aggregate) and the first reading of a new place is a few minutes. It is the price of a list that stays true. Most lines say that the place is the one rule for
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
