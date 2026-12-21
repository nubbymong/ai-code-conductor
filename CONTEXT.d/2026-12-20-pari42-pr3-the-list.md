## 2026-12-20 -- a closed list of what a remote session shows and does differently, and a test that fails when a new difference appears (PARI42 pull request 3, 2.1.3-beta.42, #829)

**What was missing.** A session on another machine should show and do what a local one does. Nothing held that: the
differences were found by reading, 85 of them (the comparison of 20 December), and the next new field, setting, tool or
question about where a session runs would have made another one with nobody told. The harness contract (ADR-045) holds what
a package claims, and the session contract's lock (ADR-050) holds a tab's stores by count; neither knew a field, a flag or a
question.

**What was built (tests and a list only; no product code changed).**
- `tests/wp1/remote-parity.json`: 116 entries and 258 places. Entries: the 85 differences (24 different with their closing
  pull request, 39 missing with their issue, 21 natural with their reason, and D53, which is the same since the broadcast lane),
  14 sames, the twelve kinds of the issue and three more (connection and machine, what a start is given, configs and pages),
  N1 and N2, which the scans found and the comparison had not: agent templates reach a local start only (`--agents`), and how
  a start keeps its account apart (this computer's profile home, its stores and its git and npm pins; a machine's own folder, named
  by `CLAUDE_CONFIG_DIR`; natural, under the account kind). Places: every
  place the finder finds (`remote-places.ts`) in `src/main` and `src/renderer` that asks whether a session is remote, with the
  reason it asks, each read in its context; a question asked through an alias or a name the finder does not know is not found.
- `tests/unit/architecture/remote-places.ts` (and its own tests on made-up source): the finder of those places.
- `tests/unit/architecture/remote-parity.test.ts` (+ `tests/wp1/remote-parity-drivers.ts`, where the provider-specific functions
  live, as the legacy-assistant gate leaves that folder out): the form of the list, then scan A (status fields, each provider's
  local mapping against the keep list and the remote mapping, on one recorded status; Claude Code's local names come from the
  whole deployed script, the shared gather included), scan B (what a start is given, for each provider by its id, a provider with
  no driver failing: the real remote launch on a fixture machine against the local launch's source; for Claude Code also the
  variables pty-manager finishes its start with, the variables its account's launch sets and the variables its package's own start
  function sets; for the second assistant the variables its own local launch sets), scan C (tools: every row of the remote tool list not
  served), scan D (the places), and the tie to the harness contract's helper-there gaps. Each both ways round, each with a
  control. Run time under 10 seconds.
- ADR-067 (the rule, the three states, why it extends ADR-045 and ADR-050, what the test cannot see) and a line in CONTRIBUTING.

**What the scans found at this base (56 findings, each on an entry).** A (9): effort level, fast mode, the account's email, extra
usage and the model buckets (Claude Code); cost, credits, the model buckets and their age (the second assistant). B (46): for Claude
Code (30) the setting that turns workflows off, the canvas tools' permissions, the session id and the worktree, the Ask and secret
variables (the Ask mod's plugin folders, CLAUDE_CODE_PLUGIN_DIRS, on D79; the Button secrets' family, CCC_CMD_SECRET_*, on D70), the
plugin folder, agent templates (the flag, and the variable they travel in on Windows when the line is typed, N1), the tab name's
variable, the lookup setting on Windows and the resume list's Claude Code (NoDefaultCurrentDirectoryInExePath, CCC_CLAUDE_BIN; D84),
the variables pty-manager finishes its start with and the nine that keep an account apart (N2); for the second assistant 16
variables and flags of its own start (the resume list's program, the hook forwarder's file, the tool server's token, Ask's limits,
the worktree its own launch designates). C (1): the Ask tool alone is not served.

**Where it differs from the plan.** The base is newer than the plan's (it holds GITS42 PR 1, REACH41 PR 1 and 2, MACP41 stages
1 to 3, ASKS41 PR 1 and WAIT42 PR 2): 258 places in 98 files, not about 245 in 89. The finder reads `ssh-tmux`, `where` and
`conn` as well as `sessionType`, and a read that is turned to a boolean. Scan B reads the local side from source, because the
local start writes under the owner's folder with its permissions hardened and types into a terminal; the remote side is the real
function. The second assistant's start is scanned the same way, but its flags one way only (what its own start gives and the remote
one does not), because most of them come from builders both launches call, and its local start is not called: it needs the app's
tool server, the deployed hook forwarder and this computer's files. Scan B does not compare the files a start sends (the plan
asked for it): it reads the keys of the session settings file, and the plugin folder is held through its flag (`--plugin-dir`,
D45). The tie reads the claims of the
registered packages directly instead of exporting from the conformance test. D53 is closed in this base, so it is `same`.

**Pull requests of the lane not in this base.** PR 1 (`fix/b42-remote-git-guard`) makes D1 the same and adds seven places, which
the merge must put on the list, each with its own reason: `runs-elsewhere.ts` (runsElsewhere), `github-handlers.ts`
(rememberSavedType, elsewhereIn), `useRunsOnAMachine.ts` (the hook's own question), and the three calls of that hook, which the
finder reads since the review of this pull request: `AutoDetectBanner.tsx`, `SessionGitHubConfig.tsx` and `useLocalGitRead.ts`
(each `useRunsOnAMachine(sessionId)`). PR 2 (`fix/b42-limits-age`) makes D2, D3, D9, D10 and D24 the same and adds no place. D6 is REACH41 PR 3;
D11 stays until PARI42 PR 7. Each later pull request takes its own entries from different or missing to same in its own change.

**What the review of this pull request changed.** Scan A reads the whole deployed status line script (the gather snippet was not read,
so the account's email, extra usage and the model buckets were invisible; they are on D8 and D30 now). Scan B runs for every
registered assistant by its id (a driver each, a missing one fails), reads the variables pty-manager finishes Claude Code's start
with (CCC_SESSION_WORKTREE is on D46 for both assistants, each found where it is set: see the third round), and compares the
second assistant's start. An entry that says `same`
may carry no scan name and no harness gap, or a difference still in the code would look listed. The finder reads the hook that
the remote git guard asks with (`useRunsOnAMachine`). Each kind has a reason of its own.

**What the second review round changed.** Scan B reads how an account is kept apart on a local start of Claude Code: the
functions of `account-profiles.ts` that set the home it runs in, the stores moved with it and the git and npm pins, the way the
finish of the launch is read. `CLAUDE_CONFIG_DIR` is no longer exempted as a variable both sides have (no local start sets it; an
account's start removes it, and only the machine's launch sets it), so the nine names are on one natural entry, N2, with the
reason read from both launches: 116 entries, and 51 scan findings then (A 9, B 41, C 1; 50 after the third round). The drivers read syntax trees with the one
walker the architecture tests have (`renderer-scan.ts`), and a remote `-c` key is taken for a local one only when it is the same key
or sits under it after a dot.

**What the third review round changed.** The four variables pty-manager sets at the finish of a local start (the config folder,
the git ceiling, the gate's folders, the worktree) belong to Claude Code's start alone: the second assistant leaves through its
package's own local launch before that finish. Scan B had counted them on both, so it listed `B:codex:env:CCC_GATED_DIRS`, a
difference no code makes, and credited the second assistant's worktree to pty-manager when its own launch sets it. Now the finish
is counted for Claude Code only, and the second assistant's own start function is read (the launch's `CCC_SESSION_WORKTREE`,
found where it is set; the control names it, and a mutant that takes the line out is red). D84, D46, the drivers' comments, the
header of the test and ADR-067 (Decision B, and a new bullet on what a driver does not read) say what is true for each start. 116
entries; 50 scan findings then (A 9, B 40: Claude Code 24, second assistant 16; C 1; 52 after the fourth round). Scan C, the one reader still walking a tree by hand,
reads the tool lists with the architecture tests' walker and finds its files with their `sourceFiles` (what it read before and after:
the two files that declare the lists and their 29 and 2 rows, byte for byte), and the control that no reader walks a tree by hand
now reads the scans as well as the drivers.

**What the fourth review round changed.** Claude Code's start also goes through its package's own start function
(`startClaudeLocalLaunch`), which pty-manager calls last with the finished environment: both packages have a local launch group,
and the difference between the starts is the row (Claude Code keeps `claude-shell`, so the prologue and the finish come first; the
second assistant has no row and is called first), not whether the package has a launch. That function sets two variables no driver
read: the agent templates' variable (CCC_AGENTS, Windows, line typed; on N1 beside `--agents`) and the tab name's (CCC_SESSION_NAME;
on D84, whose reason is read from the code: a typed line names the variable after `--name` so that no shell parses the name, and a
direct start and a machine's launch pass the name as an argument). Scan B now reads that function for variables as well as flags,
through the step the account's launch is read with: a key that names a constant (of the program or of the two files the names
are imported from) is read as its text, and a key that names none is a finding of its own (`<unreadable x[key]>`). That held only
for the readers built on that step (the account's launch and the two start functions): the builders and the finish still had
readers of their own, which left a computed key, a lower-case and a short name out in silence (the fifth round found it and closed
it). The one key read by hand is the PATH of the account's launch (`pathKey`), which both sides have, so the account names now carry
PATH. 116 entries; 52 scan findings then (A 9, B 42: Claude Code 26, second assistant 16; C 1; 56 after the fifth round); 258
places in 98 files. Mutants 19 (the
name's line out of the function), 20 (a new variable through a constant) and 21 (a key naming no constant) are red; 15 to 18 stay
red. What the drivers read before and after: byte-identical but for CCC_AGENTS, CCC_SESSION_NAME and PATH on Claude Code's local
side, PATH on the account names, and the two scan names.

That round's call list said the builders and the finish were read through the shared step; they were read by readers of their own
(the fifth round below). It named four local-only variables no driver read, left for a ruling; the fifth round lists them.

**What the fifth review round changed.** The class four rounds had come back in (a place that sets a variable is not read, or is
skipped without saying so) was gathered into one place (the sixth round found two of this round's holds still checked once for the
whole function, and made the reader fail closed: below). The drivers have ONE reader of the variables a function sets, `variablesSetBy`,
and every driver reads its start through it; `upperNamesSet` (the builders), `envMembersSet` (the finish) and `setOwnedNames` (the
second assistant's setter) are gone. The drivers' own test fails on a second function that decides which variables a function sets
(seen red on a made-up one), and every function a start passes its environment through is on the driver's call list (`calls`), read
or not read with its reason, each still in its file. The reader takes a name of any case and any length written onto an environment
(Windows reads a name in any case); a constant from the function's file or the file it imports it from; a setter of the file at each
call; an object literal that is an environment by its signs, not a call's options; every object a function of a start writes as an
environment, but in the finish, which also writes the launch's own records and is held to objects written as environments and names
spelled as variables (the sixth round put the finish's four records in that place's stead). A key held by hand stays keyed by
function and variable, and may now be one family (the Button secrets') or a copy; this round checked each once for the whole function,
and the sixth round checks each at the write it holds.
Claude Code's list now also reads `claudeProtectiveEnv`, `withAskModPluginDir`, `withFullyQualifiedProgramLookup`,
`withoutCurrentFolderLookup`, `askGitEnvironment`, `claudeDirectStart` and `buildClaudeDirectLaunch`, which found the four names the
fourth round left for a ruling. Ruled in, each is on the entry where its twin sits: CCC_CMD_SECRET_* on D70 beside CCC_ARG_SECRET (both
set for a terminal tab only, by the same builder: the earlier reason for leaving it out, that a terminal tab starts no provider, was
wrong, since its sibling is read from that builder), CLAUDE_CODE_PLUGIN_DIRS on D79 beside CCC_ASK_PROMPT, NoDefaultCurrentDirectoryInExePath
and CCC_CLAUDE_BIN on D84 beside the second assistant's, and Claude Code's control names the four. D84's last sentence now says what the
code does with the tab's name on a Windows host (the machine's launch writes the argument into the one line Windows hands the program).
116 entries; 56 scan findings (A 9, B 46: Claude Code 30, second assistant 16; C 1); 258 places in 98 files. What the drivers read
before and after: the same names on every side but the four on Claude Code's local side. Mutants 22 to 31 (the review's P1 to P8, and
two in the small functions now read) and 32 (a second reader in the drivers) are red; 3, 14, 15 and 17 to 21 were run again, red.

The call list (R: read by the one reader; N: not read, its reason in the driver's list), from `spawnPtyResolved`:
- Claude Code (row `claude-shell`). R: `buildClaudeLocalSpawn`, `claudeProtectiveEnv`, `withAskModPluginDir`,
  `withFullyQualifiedProgramLookup`, `withoutCurrentFolderLookup`, `withProfileHome`, `profileHomeLaunchBase`, `profileRealmSet`,
  `sharedConfigPins`, the finish in `spawnPtyResolved` (its four records named, from the sixth round), `askGitEnvironment`, `startClaudeLocalLaunch`,
  `claudeDirectStart`, `buildClaudeDirectLaunch`. N: the package's `buildSpawnCommand` and `claudeTerminalTabEnv` (they hand on what a
  read function gives), from the sixth round `terminalTabEnvOf` (it merges each registered package's `terminalTabEnv`, today only
  Claude Code's) and the package's `terminalTabEnv` (it hands back `claudeTerminalTabEnv`, so `claudeProtectiveEnv`'s names, read),
  `elevatedKeptVariables` (it reads four names for sudo's words), `realmEnvForProvider` and
  `applyRealmEnvPatch` (they set the patch profileRealmSet builds, read, and take the ambient authority variables away),
  `withProfileDifference` (the user's PowerShell profile's names, data; then the lookup rule again, read), `claudeShellLine` and
  `claudeShellLineTextRoom` (they read the environment for the typed line), `spawnAgentPty` and `spawnPlainPty` (node-pty or the local
  session helper's holder, which copies the environment and on a Unix computer sets PWD and TERM), `takeOverKeptLaunch` (it builds no
  environment).
- The second assistant (no row). R: `startCodexLocalLaunch`, `buildCodexSpawn`, `buildCodexSpawnCommand`. N: the accounts service's
  `prepareLaunch` (the realm environment; its patch sets CODEX_HOME, the driver's inherited name), `prepareCodexCanvasLaunch` (it gives
  the worktree; the launch sets the variable, read), the package's `buildSpawnCommand`, `setOwned` (a setter, read at each call),
  `dropVariable` (it takes a name away), `codexCmdExeTarget`, `codexShellEnv` and `pickerNodeFor` (they read the environment),
  `spawnAgentPty`.

The same round, the walker check. The control that no reader walks a tree by hand read the drivers and the parity test and said every scan
walks with the architecture tests' walker; scan D's finder (`remote-places.ts`) keeps its own recursion, `walkUp`, which the check did
not read. `walkUp` is the one hand walker kept, and it has a reason: the architecture tests' `walk` gives a node its parent only, never
the chain of parents a place needs to name its function and see what it is asked in, and it walks the type-only declarations, where
nothing asks (their `walkWithin` is not exported). The check now reads that file too: the loop over the keys of a node is in `walkUp`
and nowhere else in it, there is one loop in `walkUp`, and `walkUp`'s own comment says it is the one hand walker kept and why. Seen
red on a made-up second hand walker in `remote-places.ts` and written back; the file's reader of folders (`readdirSync`) is held out
as the parity test's is.

**What the sixth review round changed.** Two of the fifth round's holds checked their condition once for the whole function, not at
the write: a second key of the same variable name in the same function was folded into the Button secrets' family, or skipped as a
copy, without a word (the review's P12 to P14). The one reader now FAILS CLOSED: a shortcut is taken only where its condition is
proven at the write, and anything it cannot prove there is a finding of its own. A held key's variable must have ONE binding in its
function (every declarator, loop variable, parameter, catch binding, function and class name of that name, nested functions
included), of the shape the hold names, with the write in its reach: for PATH, the lookup of its spelling, node for node; for the
family, `const name = commandSecretEnvName(...)`, that function imported from src/shared/command-secret.ts and shadowed nowhere; for a
copy, the const variable of a loop over the names of the object it names, the write in that loop's body, the object a parameter never
set again or made by the call the hold names (by its text: the seventh round proves that call by its binding). A constant key is its text only where nothing in the function or around it shadows the
constant. The finish is no longer held to environments: its row names its four records by the exact text of their writes, each held
only where no value its root takes names an environment, and a record no longer written is a finding. A setter (also a top-level const
arrow or function expression) is read at a call only where it is proven to write the key it is handed and nothing else and is called
by its own name; any other mention of it is a finding. Writes through a pattern, `++`, a loop's target and a private field are read; so
are a literal's methods and its number and empty keys, and a key with an upper-case first letter makes a literal an environment. A
function of a call list may be a top-level const arrow. `terminalTabEnvOf` and Claude Code's `terminalTabEnv` are on its call list
(P17), and the drivers' test reads every registered package for that method. D84 says CCC_CLAUDE_BIN is set wherever the resume list
runs: by the typed line, and on Windows also by a direct start. Mutants 33 to 42 are red; 33 to 41 stayed green on the fifth round's
reader. 3, 14, 17, 21, 30 and 31 were run again, red. Each proof step of the reader was taken out alone (twelve mutants): 11 of the 12
turned their own made-up control red; the twelfth, bare's null case (R12), stayed green, and the case it was written for is caught
by the copy hold's loop check, as the parity test's header says. The list and the scans are the fifth round's: 116 entries; 56 scan findings (A 9, B 46: Claude Code 30, second assistant 16;
C 1); 258 places in 98 files. Still not seen, and said in ADR-067: a lower-case key with no underscore in a literal with no sign of an
environment (options look the same), the names a spread or an `Object.assign` of an object that is not a literal brings in (set where
that object is built), and a setter of another file.

**What the seventh review round changed.** The recheck found the reader still listed the ways a name can be written and skipped
the rest: a write through `Reflect.set`, `Reflect.defineProperty`, `Object.defineProperty` or `Object.defineProperties` was
neither read nor reported, and the copy hold proved its source call by its text, so a shadowed or local direct launch, a lookup
shadowed by a parameter, and a setter shadowed by a parameter around the function all passed. The reader now reads by an
ALLOW-LIST (`handedOn`): every use of an environment the reader has counted (the object a member write sets, the object a setter,
Object or Reflect is handed, a binding of the function named or made as one, and what carries it on: an alias, a field of a literal, a
parameter of a function of its own, what that function hands back) and of a key held by hand is one of the forms it proves, or a
finding of its own by name and line, `<unreadable env in Reflect.set() at line N>`. An environment handed to a function is proven only where that
function is on the start's call list (by its one binding in the program, following re-exports), is the function's own, is a setter,
or is a call held by hand (`CALLS_HELD`, for a function handed in through an object, each held for one function and one callee text
and checked to be still called). What a counted environment is made of or set to is proven the same way; what the reader does not
count is not read (see the next paragraph). A call the reader holds (a
setter, the family's maker, a copy's source) is proven by its ONE binding in the whole program, never by its text; a setter is clean
only where the allow-list proves its object and key strictly. Two functions the finish hands the environment to have rows now
(`recordManagedLaunchPreflight`, `pickerCandidateDirs`). A record is held at the one binding its own write uses, so a parameter of
a function inside the finish no longer holds it (NIT 3). P17 reads a package's `terminalTabEnv` in any form a package can give it,
fails closed on an index it cannot read for it, and compares with the registered packages as they run (NIT 4). Ten real mutants
that stayed green on the sixth round's reader (43 to 52, in the parity test's header) are red; 33 to 41 and the control run again,
red; twenty-one mutants of the new steps each turned their own control red; each held call and new row taken out alone turns scan B
red on the real code. The list and the scans are unchanged: 116 entries; A 9, B 46, C 1; 258 places in 98 files. What a later review
still names goes into ADR-067's named limits of the one reader, with what would close it, not into another round.

**What the recheck of the seventh round named, folded as words (no change to the reader, a test or a mutant).** The reader counts an
environment by its signs and proves each use of what it has counted; four ways an environment, or what one is made of, falls outside
what it counts are now named limits in ADR-067, each with what would close it: a source of `Object.assign`, or a spread into an
environment literal, that is a variable (followed to its declarator only when its name ends in `env`; an array is not looked into); a
binding declared outside the function that is set to an environment (dropped, no finding); the variable of a for-of or for-in over an
environment or over an array that holds one (taken as a read); and a write through Object or Reflect onto a field environment such as
`direct.env`, which the copy hold copies (only the root is counted). The sentences that said every use, or what an environment is
made of, is proven or reported, never skipped, now say what the reader does: in ADR-067 (the allow-list, the part on what a start
takes away, and the limits), in the drivers' docs for the copy hold, `handedOn` and `variablesSetBy`, and in the parity test's header.

**At the merge into the beta.42 aggregate.** The list was written on a base that did not hold pull requests 1 and 2 of this lane,
MACU42 PR 1 and REACH41 PR 3, and the merge corrects it to the code those leave. D1 (PR 1), D2, D3, D9, D10 and D24 (PR 2) and
D6 (REACH41 PR 3) are the same now, each with the sentence of what closed it, and none of the seven carried a scan name or a gap, so
none moves. S13's words said http links fail on both sides; they now say a click on an http address opens it (MACU42 PR 1). The
eight places those lanes add are listed (the GitHub panel's guard in main and its three window hooks under D1, the terminal's door
under S13) and the one REACH41 PR 3 took out (`recover` in `useRestartSession.ts`) is not: the list is 116 entries (22 same, 54
different, 40 missing) and 265 places in 105 files. The sentences of the rounds above give the numbers of their own day.

**ADR-009 note.** PR 3 touches no ADR-009 path (no IPC, preload, MCP server, PTY argv, credential, updater or webPreferences
code; it reads sources and writes tests and a list). What an attacker should try: a scan that passes on nothing (each has a
control; try emptying a keep list or the tool list); a second question in a function that already has a line (the number is part
of the key); reasons copied from line to line (they must be unique); a difference hidden by a wrong `covers` (a kind says same
only when everything under it is); the run time.

**User-facing surfaces (the sweep).** Changelog: none, nothing a user reads changes. app-knowledge, tips, the Feature Guide and
README: nothing made untrue. CONTRIBUTING: one line.

**Left for later.** PR 4 to 9 of the lane close their entries (4 conversations at a start and a Restart; 5 account and sign-in
state; 6 what a start is given and the status fields; 7 words and offers; 8 the helper's Codex status and limits; 9 the machine
reads its own figure). 19 entries carry `closes: later`: 15 missing ones no pull request of beta.42 builds (transcripts and counts of a machine, the
choice of account at a start, the Memory notes, the canvas's built site and others), D62 to D64, which stay unsettled until the one
recorded look each names, and N1 (agent templates).
