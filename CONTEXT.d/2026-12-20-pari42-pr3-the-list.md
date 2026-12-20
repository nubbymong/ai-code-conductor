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

**What the scans found at this base (52 findings, each on an entry).** A (9): effort level, fast mode, the account's email, extra
usage and the model buckets (Claude Code); cost, credits, the model buckets and their age (the second assistant). B (42): for Claude
Code the setting that turns workflows off, the canvas tools' permissions, the session id and the worktree, the Ask and secret
variables, the plugin folder, agent templates (the flag, and the variable they travel in on Windows when the line is typed, N1), the
tab name's variable (D84), the variables pty-manager finishes its start with and the nine that keep an account
apart (N2); for the second assistant 16 variables and flags of its own start (the resume list's program, the hook forwarder's file,
the tool server's token, Ask's limits, the worktree its own launch designates). C (1): the Ask tool alone is not served.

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
through one shared step for every reader of variables: a key that names a constant (of the program or of the two files the names
are imported from) is read as its text, and a key that names none is a finding of its own (`<unreadable x[key]>`), never left out.
The one key read by hand is the PATH of the account's launch (`pathKey`), which both sides have, so the account names now carry
PATH. 116 entries; 52 scan findings (A 9, B 42: Claude Code 26, second assistant 16; C 1); 258 places in 98 files. Mutants 19 (the
name's line out of the function), 20 (a new variable through a constant) and 21 (a key naming no constant) are red; 15 to 18 stay
red. What the drivers read before and after: byte-identical but for CCC_AGENTS, CCC_SESSION_NAME and PATH on Claude Code's local
side, PATH on the account names, and the two scan names.

The call list, so the next reader can check it once (R: read by scan B; N: not read, with its reason in ADR-067, "what a driver does
not read"). From `spawnPtyResolved`:
- Claude Code (row `claude-shell`, the last branch). (1) `buildClaudeLocalSpawn` makes the environment: R; inside it
  `claudeProtectiveEnv`/`claudeTerminalTabEnv` (R, the same four names), `withAskModPluginDir` (N: an Ask launch only),
  `withFullyQualifiedProgramLookup` (N: Windows' lookup setting), the Button secrets' variables of a terminal tab (N, a computed
  key), `elevatedKeptVariables` (reads only). (2) `withProfileHome`, `profileHomeLaunchBase`, `profileRealmSet`,
  `sharedConfigPins` (R); `realmEnvForProvider` and `applyRealmEnvPatch` set the patch already read and take names away (N).
  (3) The finish in `spawnPtyResolved`: R; `askGitEnvironment` is a copy that takes names away (N). (4) `startClaudeLocalLaunch`
  (`provider.localLaunch.start`): R, new in this round, for variables and flags; what it passes the environment into:
  `claudeShellLine` and `claudeShellLineTextRoom` (read it only), `claudeDirectStart` (a Windows start of Claude Code itself: the
  user's PowerShell profile's names, CCC_CLAUDE_BIN and the git ceiling again: N), `spawnAgentPty` (N: node-pty or the local session
  helper's holder, which sets PWD and TERM).
- The terminal and sign-in rows (`shellOnly`) start no provider: they run 1 to 3, then `spawnPlainPty` (N), and type a line that names a
  variable and sets none. `takeOverKeptLaunch` hands back a held session and builds no environment.
- The second assistant (no row; `localLaunch.local.start`, called first, so 1 to 3 do not run for it). `startCodexLocalLaunch`: R.
  It starts from the account's realm environment (this computer's environment with its PATH narrowed, and the patch that sets CODEX_HOME
  through `realmEnvForProvider`; CODEX_HOME is the driver's `inherited` name), builds it with `buildCodexSpawn`/
  `buildCodexSpawnCommand` (R: `setOwned` through constants, members, keys, `-c` keys and flags; `dropVariable` takes away;
  `codexCmdExeTarget` and `codexShellEnv` read the environment and write none; `pickerNodeFor` reads it; the resume list's copy of it
  is read), asks `prepareCodexCanvasLaunch` for the worktree (it writes no environment; the launch sets the variable: R) and spawns
  with `spawnAgentPty` (N).
Names a driver does not read that are real differences, left for the owner to rule on (none is on the list): NoDefaultCurrentDirectoryInExePath
and CCC_CLAUDE_BIN on Claude Code's local side (D84 would carry them), CLAUDE_CODE_PLUGIN_DIRS (D79, an Ask launch only) and the Button
secrets' variables (D70).

The same round, the walker check. The control that no reader walks a tree by hand read the drivers and the parity test and said every scan
walks with the architecture tests' walker; scan D's finder (`remote-places.ts`) keeps its own recursion, `walkUp`, which the check did
not read. `walkUp` is the one hand walker kept, and it has a reason: the architecture tests' `walk` gives a node its parent only, never
the chain of parents a place needs to name its function and see what it is asked in, and it walks the type-only declarations, where
nothing asks (their `walkWithin` is not exported). The check now reads that file too: the loop over the keys of a node is in `walkUp`
and nowhere else in it, there is one loop in `walkUp`, and `walkUp`'s own comment says it is the one hand walker kept and why. Seen
red on a made-up second hand walker in `remote-places.ts` and written back; the file's reader of folders (`readdirSync`) is held out
as the parity test's is.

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
