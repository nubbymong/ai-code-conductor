// The closed list of what a session on another machine shows and does differently from a local one, held both ways round
// (2.1.3-beta.42, lane PARI42, PR 3; ADR-067). The list is tests/wp1/remote-parity.json: `entries` (every difference, one
// state each: same, different or missing, with its reason or its issue) and `places` (every line of the app that asks whether a
// session is remote, with the reason it asks). This test reads the code and fails when:
//  - the list is malformed (an id twice, a state outside the three, a reason missing or copied, an issue or a closer missing,
//    a kind that says same over a difference, or one that says different over nothing but sames);
//  - a scan finds a difference the list does not name (a new field, setting, variable, flag, tool or question), or the list
//    names one no scan finds any more (the difference is gone and its entry stays);
//  - the harness contract still names a gap at the helper-there place that no entry carries, or an entry carries one the contract
//    has closed.
// THE FOUR SCANS (each compared with the list both ways; each has a control that must find something, so a scan that stopped
// working fails instead of passing on nothing):
//  A  status fields: for each registered provider, one recorded status through the local mapping and through the remote one
//     (the keep list, then the mapping), by the field names (tests/wp1/remote-parity-drivers.ts). For Claude Code the local names
//     are every name the WHOLE deployed script sets on the status, the shared gather included (the keys of its object and each
//     `s.name =` anywhere), not a slice of it. A name on one side only is a difference, but for what the receiver stamps on every
//     status (sessionId, timestamp) and the conversation's two names.
//  B  what a start is given, for each registered provider (tests/wp1/remote-parity-drivers.ts, START_DRIVERS by provider id; a provider
//     with no driver fails, so a third assistant brings its own): the remote side is the real launch (remoteLaunchOf) on a fixture
//     machine with every option of a start set; the local side is read from the source of the functions that build the local start
//     (its settings file's keys, the permissions it allows, the variables, the flags), because the local start writes under the
//     owner's folder with the permissions hardened and types into a terminal, which a unit test must not do. Claude Code's compares
//     both ways round. The second assistant's local start names few flags itself (the rest come from builders both launches call), so
//     it compares its flags one way (what the local start's own code gives and the remote one does not), and its variables both
//     ways. A driver reads the code its own start passes through: each names its start's call list (`calls`), every function the
//     start passes its environment through from pty-manager's spawnPtyResolved down to the spawn, and each function on it is read by
//     the ONE reader of variables (variablesSetBy; the drivers' own test fails on a second one) or not read with a reason a reviewer can
//     check in its code. The one reader FAILS CLOSED: a shortcut is taken only where its condition is proven at the write, and anything
//     it cannot prove there is a finding of its own, `<unreadable x[key]>`, never left out. It takes a name of any case and any length
//     written onto an object; a key that names a constant (of the function's file, or of the file it imports it from) as the constant's
//     text where nothing shadows it; a setter's name at each call, where the setter is proven to write that key alone and the callee
//     is proven to be that setter by its one binding in the program; a key held by hand (one name, one family, or a copy, each for one
//     variable of one function, and each held only at a write where that variable has one binding in the function, of the shape the
//     hold names, with the write in its reach; a call a hold names is proven by its one binding in the program, never by its text).
//     Every object the functions of a start write is taken for an environment, but the four records of the launch the finish's row
//     names, each held at the one binding its write uses. It reads by an ALLOW-LIST: every use of an environment the reader has counted
//     (a binding of the function), and of a key held by hand, is a form it proves (a member, a spread, a test, handed back, a read of
//     Object, Object.assign of what is proven, a call of a setter, of a function on the call list, of its own, or held by hand), or a
//     finding of its own by name and line, `<unreadable env in Reflect.set() at line N>`; what a counted environment is made of is
//     proven the same way. What it does not count it does not read: ADR-067 names four such ways, each with what would close it (a
//     source of Object.assign or a spread into an environment literal that is a variable, followed only when its name ends in `env`;
//     a binding declared outside the function; the variable of a for-of or for-in over an environment; an Object or Reflect write onto
//     a field, `direct.env`). What differs between the starts is the row pty-manager gives them: Claude Code keeps its
//     `claude-shell` row, so pty-manager runs its prologue and its finish and then calls its package's start function, and its list has
//     the builder, the account's launch (providers/claude/account-home.ts: the home it runs in, the stores moved with it, the git and npm pins; its
//     two sides keep an account apart in different ways, which one entry says, N2), the finish, the start function and the direct start
//     on Windows. The second assistant has no row, so pty-manager calls its package's start first and does not finish the environment
//     for it: its list has that start function (the worktree it designates) and its builders, not the finish.
//  C  tools: every row of the remote tool list (the Conductor server's own and the review tools') whose servedToRemote is false.
//  D  places: remote-places.ts, the finder of every question about where a session runs, by file, function, text and number.
// WHAT THE TEST CANNOT SEE: a difference that asks nothing and has no field of its own (a feature built for a local session only,
// with no question about where it is: the places miss it, and only a person reading the comparison finds it); a question asked
// through a name the finder does not know; a flag the second assistant's start gets from a builder both launches call, which neither
// side names itself; a field put on the local status by another way than a named assignment (Object.assign,
// a spread); what a start takes away (an account's start strips the ambient variables its package names, an inherited
// CLAUDE_CONFIG_DIR among them) and the values it gives: scan B compares the names a start sets; a variable set by a function of a
// start that its call list does not read (each such function is on the list with its reason, and the names it sets come from data,
// from a function that is read, or from nowhere: ADR-067), or set through a setter of another file; a key of an object literal that
// shows no sign of an environment (no key spelled as a variable, an upper-case first letter included, no spread of one, not where one
// goes) and is handed back (`{ windir: x }`); the names an object brings in by a spread or an Object.assign of an object that is not a
// literal (set where that object is built; a call that builds such a variable is proven only when its name ends in `env`); the four
// ways ADR-067 names under the one reader's limits (a binding declared outside the function that is set to an environment, the
// variable of a for-of or for-in over an environment, an Object or Reflect write onto a field such as `direct.env`, and the source
// just said); a key held by hand whose name or reason is wrong (the six holds are each for one variable
// of one function, and each is checked at every write it holds); what a program does once started, and
// what a machine answers; what is drawn; whether
// a reason is right (it holds that one exists, is unique and is not a stub). Each of these is for the live checks and the review
// of the pull request that adds the line.
// MUTANTS (each applied by hand, seen red with the message given, taken back; every one was red when it was written):
//   1  a field added to the local status mapping only (`foo: data.brand_new` in the deployed script's object):
//      "scan A (status fields) found a difference the list does not name: ... [ 'A:claude:foo' ]".
//   2  a field out of the remote keep list (effort.level out of CLAUDE_STATUS_KEEP, since PARI42 PR 6 closed D14; before it the mutant
//      was context_window.used_percentage, 'A:claude:contextUsedPercent'): "scan A ... found a difference the list does not
//      name: ... [ 'A:claude:effortLevel' ]".
//   3  a setting, a permission, a variable or a flag added to the local launch only (`sesCfg.newSetting`, in sessionSettings
//      (hooks/session-settings.ts) or, after its call, in writeLocalSessionSettings (hooks/per-session-settings.ts): scan B reads both
//      and a made-up source of the second is held by remote-parity-drivers.test.ts; a fourth canvas tool in CANVAS_TOOL_PERMISSIONS; `env.CCC_NEW_VARIABLE`; ` --new-flag` on the launch line): "scan B (start) found a difference the
//      list does not name: ..." with 'B:claude:settings:newSetting', 'B:claude:allow:mcp__conductor__canvas_extra',
//      'B:claude:env:CCC_NEW_VARIABLE' and 'B:claude:flag:--new-flag'.
//   4  a tool's servedToRemote set false (vision_status): "scan C (tools) found a difference the list does not name: ...
//      [ 'C:vision_status' ]".
//   5  one more `=== 'ssh'` in a component with no line: "a new place asks whether a session is remote: make one rule serve both,
//      or add it here with its reason (tests/wp1/remote-parity.json, places)", naming its file, function and text.
//   6  a second question in a function that has a line: another text (`|| caps.mainRunsOn === 'remote'`): the same message, naming
//      it; the same text again: the same message with "(number 1)" and "(number 2)", and "the list names a place that no longer
//      asks, or asks in another function or with another text", since the line had no number.
//   7  the old condition of the canvas stamp, `if (!options?.ssh)`, in a function with no line: the same message ("!options?.ssh").
//   8  an entry removed (D46, which is still open; before PARI42 PR 6 it was D14): "D46 is not on the list", "K14 covers D46, which is
//      not on the list" and "scan B (start) found a difference the list does not name: ..." with [ 'B:claude:env:CCC_SESSION_WORKTREE',
//      'B:<its id>:env:CCC_SESSION_WORKTREE' ] (the second assistant's own, by its provider id).
//   9  an entry left after its difference is gone (D14 given back its state `different`, its issue, its closer and its scan
//      `A:claude:effortLevel`, which PARI42 PR 6 closed by keeping and mapping the effort level on the remote side): "the list names a
//      difference no scan A finds any more: take it out of its entry ... [ 'A:claude:effortLevel' ]".
//  10  a harness gap closed with its entry left (the sentinel's helper-there gap replaced by the local member): "an entry names a
//      harness gap the contract has closed ... [ 'claude|sentinel|helperThere|versionOnMachine' ]".
//  11  a scan that finds nothing (the keep list empty): "claude: no keep list", "scan A claude: the remote mapping found no field".
//  12  an entry set to same with its issue and closer taken off and its scan names left (D46, the worktree variable still found; before
//      PARI42 PR 6 it was D14): "D46 says same over a difference that is still there" with "D46 is the same and a scan still finds its
//      difference"; the same for a
//      harness gap left on a same entry. (Found by the review of this pull request; before it the form test read neither.)
//  13  a field set on the local status one line below where the old reading stopped (`s.foo = 1;` after the seven_day line of the deployed
//      script): "scan A (status fields) found a difference the list does not name: ... [ 'A:claude:foo' ]". Before the script was
//      read whole this was green, and so were the account's email, the extra usage and the model buckets the gather sets.
//  14  a variable, a `-c` key or a long flag added to the SECOND assistant's local start only (`setOwned(env, 'CCC_NEW_VARIABLE', ...)`,
//      `flags.push('-c', 'new.key=1')`, `flags.push('--new-flag')` in the function that builds that start, which its driver in
//      tests/wp1/remote-parity-drivers.ts names): "scan B (start) found a difference the list does not name: ..." with
//      'B:<its id>:env:CCC_NEW_VARIABLE', 'B:<its id>:flag:-c new.key' and 'B:<its id>:flag:--new-flag'. A registered provider with
//      no start driver: "provider <id> has no start driver ... scan B cannot compare its two starts".
//  15  a variable put on the environment where pty-manager finishes Claude Code's start (`finalSpawnEnv.CCC_NEW_PTY_VARIABLE = 'x'`
//      after the config folder's): "scan B (start) found a difference the list does not name: ..." with
//      'B:claude:env:CCC_NEW_PTY_VARIABLE', and for Claude Code only: the second assistant's start does not pass through that finish
//      (it leaves through its package's local launch), so its side does not change. Before the finish was read, the four variables it
//      sets (CCC_CONFIG_DIR, GIT_CEILING_DIRECTORIES, CCC_GATED_DIRS, CCC_SESSION_WORKTREE) were not on the list.
//  17  a variable added to the realm set of an account's local launch (`realmSet.CCC_NEW_ACCOUNT_VARIABLE = home` in profileRealmSet,
//      src/main/providers/claude/account-home.ts, after the secure storage's): "scan B (start) found a difference the list does not name: ..."
//      with 'B:claude:env:CCC_NEW_ACCOUNT_VARIABLE'. Before the account's launch was read this was green, and so would a variable
//      added to withProfileHome, to the base it starts from or to the git and npm pins have been.
//  16  a `-c` key that is only the start of a longer remote one, added to the SECOND assistant's local start (`flags.push('-c', 'hooks.Pre=x')`
//      beside its other `-c` keys, where the remote launch has `hooks.PreToolUse`): "scan B (start) found a difference the list does
//      not name: ..." with 'B:<its id>:flag:-c hooks.Pre'. A remote key is taken for a local one only when it is the same key or sits
//      under it after a dot (tests/wp1/remote-parity-drivers.ts); before that it was taken for any local key it started with, so
//      this mutant was green.
//  18  the worktree line taken out of the second assistant's own local launch (the `CCC_SESSION_WORKTREE = ...` assignment in the
//      function its package names as its start, in the local-launch.ts of that package's folder): "the list names a difference no scan B
//      finds any more: ..." with [ 'B:<its id>:env:CCC_SESSION_WORKTREE' ] (D46), and the control "scan B <its id>: the local launch
//      lacks variables the scan must read". Before that launch was read, the name was found through pty-manager's finish, which that
//      start does not pass through, so the line could have gone with the scan still green.
//  19  the tab name's line taken out of Claude Code's own start function (`if (nameValue !== null) finalSpawnEnv[SESSION_NAME_ENV] =
//      nameValue` in startClaudeLocalLaunch, src/main/providers/claude/local-launch.ts): "the list names a difference no scan B finds
//      any more: ..." with [ 'B:claude:env:CCC_SESSION_NAME' ] (D84), and the control "scan B claude: the local launch lacks
//      variables the scan must read". Before that function was read for variables, neither it nor the agent templates' variable
//      (CCC_AGENTS, N1) was on the list, and a variable added there stayed green.
//  20  a new variable set through a constant in the same function (`export const NEW_VARIABLE_ENV = 'CCC_NEW_COMPUTED_VARIABLE'` beside
//      SESSION_NAME_ENV in src/main/session-name-launch.ts, the name added to local-launch.ts's import of that file, and
//      `finalSpawnEnv[NEW_VARIABLE_ENV] = 'x'` after the name's line): "scan B (start) found a difference the list does not name: ..."
//      with 'B:claude:env:CCC_NEW_COMPUTED_VARIABLE'. Since the fifth round a constant is read from the file the function's file
//      imports it from, found by its import, not from a list of files written here.
//  21  a key that names no constant in the same function (`finalSpawnEnv[someOtherName] = 'x'`): the same message with
//      'B:claude:env:<unreadable finalSpawnEnv[someOtherName]>'. A name the scan cannot read is a finding, not a gap.
//  22 to 31 (the fifth round: the builders, the finish and the small functions of a start are read by the one reader, and a name of
//      any case and length counts; before it, 22 to 31 were green, each found by the review in memory, P1 to P8): each line added after
//      the named one, each "scan B (start) found a difference the list does not name: ..." with the name given.
//  22  `env['CCC_NEW_BUILDER_LITERAL'] = '1'` after the auto memory's line in buildClaudeLocalSpawn (src/main/providers/claude/spawn.ts):
//      'B:claude:env:CCC_NEW_BUILDER_LITERAL'.
//  23  `export const NEW_BUILDER_ENV = 'CCC_NEW_BUILDER_CONSTANT'` beside PLUGIN_DIRS_ENV in the same file, and `env[NEW_BUILDER_ENV] =
//      '1'` in the same place: 'B:claude:env:CCC_NEW_BUILDER_CONSTANT'.
//  24  `env[someBuilderKey] = '1'` in the same place: 'B:claude:env:<unreadable env[someBuilderKey]>'.
//  25  `finalSpawnEnv['CCC_NEW_FINISH_LITERAL'] = 'x'` after the config folder's line in the finish (src/main/pty-manager.ts):
//      'B:claude:env:CCC_NEW_FINISH_LITERAL'.
//  26  `finalSpawnEnv[someFinishKey] = 'x'` in the same place: 'B:claude:env:<unreadable finalSpawnEnv[someFinishKey]>'.
//  27  `env['CCC_NEW_SECOND_BUILDER'] = 'x'` after the git ceiling's line in the second assistant's builder (spawn.ts of its folder):
//      'B:<its id>:env:CCC_NEW_SECOND_BUILDER'.
//  28  `env.npm_config_cache = '1'` after the auto memory's line in buildClaudeLocalSpawn: 'B:claude:env:npm_config_cache'.
//  29  `env.CCCX = '1'` in the same place: 'B:claude:env:CCCX'.
//  30  `out.CccNewLookup = '1'` after the lookup setting's line in withoutCurrentFolderLookup (src/main/windows-programs.ts), a
//      function Claude Code's start passes its environment through on Windows: 'B:claude:env:CccNewLookup'.
//  31  `ccc_new_direct: '1'` beside CLAUDE_BIN_ENV in the environment buildClaudeDirectLaunch gives (src/main/providers/claude/direct-launch.ts):
//      'B:claude:env:ccc_new_direct'.
//  32  a second reader of variables in the drivers (`function moreVariablesSet(fn)` that walks for an assignment, appended to
//      tests/wp1/remote-parity-drivers.ts): the drivers' own test, "a function of the drivers decides which variables a function sets
//      beside variablesSetBy ..." with 'moreVariablesSet looks at writes and is not the one reader'.
//  Mutant 14 now reaches the second assistant's setter through the one reader (setOwned is read at each call as a setter of its file),
//  and 3, 15, 17, 18, 19, 20 and 21 were run again in the fifth round, each red with the name given.
//  Sixth round (the one reader fails closed). 33 to 41 were run on the fifth round's reader too and stayed green there, each taken by
//  a hold, a constant, a skip or a setter it did not prove at the write; 42 is a check that round did not have. Each is red now with a
//  scan B finding "found a difference the list does not name" naming what is given, but 42.
//  33  P12: `{ const name = String(opts.sessionId); env[name] = '1' }` after the auto memory's line in buildClaudeLocalSpawn: a second
//      binding of the held family key: 'B:claude:env:<unreadable env[name]>', and the family itself is no longer read (the control).
//  34  P13: `for (const [k, v] of Object.entries(extraLookup)) out[k] = v` after the lookup setting's line in withoutCurrentFolderLookup:
//      'B:claude:env:<unreadable out[k]>'.
//  35  P14: `for (const [name, value] of Object.entries(i.extra)) env[name] = value` after the Ask git line in claudeDirectStart
//      (src/main/providers/claude/direct-launch.ts): 'B:claude:env:<unreadable env[name]>'.
//  36  the tab name's line in startClaudeLocalLaunch with `const SESSION_NAME_ENV = String(nameValue)` before the write, shadowing the
//      constant: 'B:claude:env:<unreadable finalSpawnEnv[SESSION_NAME_ENV]>'.
//  37  the PATH lookup in profileHomeLaunchBase (src/main/providers/claude/account-home.ts) ending `?? 'PATHS'`: 'B:claude:env:<unreadable next[pathKey]>'.
//  38  `run.logLater = logSup` after the finish's `run.logSup = logSup` (a write no record names): 'B:claude:env:logLater'.
//  39  `name = name.trim()` as the first line of the second assistant's setter, setOwned: 'B:<its id>:env:<unreadable setOwned()>'.
//  40  P15: a top-level `const putVar = (env, name, value): void => { env[name] = value }` in the second assistant's spawn.ts, called
//      after the git ceiling's line with 'CCC_NEW_ARROW': 'B:<its id>:env:CCC_NEW_ARROW'.
//  41  `env = { ...env };` before the copy loop of askGitEnvironment (src/main/pty-manager.ts): 'B:claude:env:<unreadable out[k]>'.
//  42  P17: Claude Code's terminalTabEnv row taken off its call list: the drivers' own test, "put the merge and each package's
//      terminalTabEnv on the call list ..." naming 'src/main/providers/claude/index.ts terminalTabEnv'.
//  3, 14, 17, 21, 30 and 31 were run again on the sixth round's reader, each red with the name given. Each proof step of the reader
//  was also taken out by itself (twelve mutants of the drivers), and each but bare's null case turned its own made-up control in
//  remote-parity-drivers.test.ts red; the for-of control bare's null case was written for is held by the hold's loop check too.
//  Seventh round (the one reader reads by an allow-list, and proves a held call by its binding). 43 to 52 stayed green on the sixth
//  round's reader (each a write it had no step for, or a call it proved by its text); each is red now with a scan B finding "found a
//  difference the list does not name" naming what is given. The anchor is the auto memory's line in buildClaudeLocalSpawn
//  (src/main/providers/claude/spawn.ts) unless another is named.
//  43  `Object.defineProperty(env, 'CCC_DEFINED', { value: '1', enumerable: true })`: 'B:claude:env:<unreadable env in Object.defineProperty() at line N>'.
//  44  `Reflect.set(env, 'CCC_REFLECTED', '1')`: 'B:claude:env:<unreadable env in Reflect.set() at line N>'.
//  45  `Reflect.defineProperty(env, ...)` and `Object.defineProperties(env, ...)`, each alone: the same finding, by the call's name.
//  46  `const buildClaudeDirectLaunch = (i as any).otherLaunch` before the direct launch's line in claudeDirectStart
//      (src/main/providers/claude/direct-launch.ts): 'B:claude:env:<unreadable env[name]>'.
//  47  withFullyQualifiedProgramLookup (src/main/windows-programs.ts) given a second parameter named withoutCurrentFolderLookup:
//      'B:claude:env:<unreadable out[key]>', with the hand-off and the source of `out` named.
//  48  a function of spawn.ts on no list, `markLaunchEnv(e) { e.CCC_MARKED = '1' }`, called with the builder's env:
//      'B:claude:env:<unreadable env in markLaunchEnv() at line N>'.
//  49  `Object.assign(env, launchExtras())`, launchExtras a function of the file on no list: 'B:claude:env:<unreadable launchExtras() in Object.assign() at line N>'.
//  50  `const extraEnv = Object.fromEntries([['CCC_FROM_ENTRIES', '1']]); Object.assign(env, extraEnv)`:
//      'B:claude:env:<unreadable Object.fromEntries() in extraEnv at line N>'.
//  51  after the finish's config folder line in spawnPtyResolved, `const tagRun = (run) => { run.logSup = 2 }; tagRun(finalSpawnEnv)`:
//      'B:claude:env:logSup' (a record is held only at the one binding its write uses).
//  52  the same line as `[finalSpawnEnv].forEach((run) => { run.logSup = 2 })`: 'B:claude:env:logSup', and the environment handed to
//      the array's forEach named.
//  33 to 41 were run again on the seventh round's reader, each red with the name given (38 now names, beside logLater, each use of
//  the run it writes); and the control, a plain `env.CCC_PLAIN_CONTROL = '1'`, is red as before. Each new step of the reader was taken
//  out by itself (twenty-one mutants of the drivers and of P17's reader), and each turned its own made-up control in
//  remote-parity-drivers.test.ts red. Each call held by hand and each of the two new rows, taken out alone, turns scan B red on the
//  real code, naming the hand-off.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import list from '../../wp1/remote-parity.json'
import { ROOT, parseSource, sourceFiles, walk } from './renderer-scan'
import { scanPlaces, type Place } from './remote-places'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { HARNESS_SEAM_GAP } from '../../../src/shared/providers/harness'
import { claimCells } from '../../../src/main/providers/core/harness'
import { composeProviders } from '../../../src/main/providers/compose'
import { listProviderPackages, _resetProviderRegistryForTest } from '../../../src/main/providers/core'
import { STATUS_DRIVERS, START_DRIVERS, KEEP_LISTS, RECORDED_STATUSES, cutToKeep, type StartNames } from '../../wp1/remote-parity-drivers'

type State = 'same' | 'different' | 'missing'
interface Entry {
  id: string
  what: string
  state: State
  why: string
  issues?: number[]
  closes?: string
  natural?: boolean
  covers?: string[]
  scans?: string[]
  gaps?: string[]
}
interface PlaceLine { file: string; in: string; asks: string; nth?: number; entry: string; why: string }
const entries = (list as unknown as { entries: Entry[] }).entries
const lines = (list as unknown as { places: PlaceLine[] }).places
const byId = new Map(entries.map((e) => [e.id, e]))

const STATES: readonly State[] = ['same', 'different', 'missing']
const CLOSERS = /^(PARI42 PR [1-9]|SETC42 PR [1-9]|REACH41 PR 3|later)$/
/** The twelve kinds of difference the issue names, in its order. */
const KINDS = ['Status fields', 'Limits', 'Account', 'Model and effort', 'Hooks and attention', 'Tools', 'Pictures', 'Links', 'Restart', 'Switch account', 'Transcripts', 'Usage']

/** What is wrong with an entry that says `same`: nothing of a difference may be left on it. */
function sameProblems(e: Entry): string[] {
  const out: string[] = []
  if (e.state !== 'same') return out
  if (e.issues !== undefined) out.push(`${e.id} is the same and names an issue`)
  if (e.closes !== undefined) out.push(`${e.id} is the same and names a closer`)
  if (e.natural !== undefined) out.push(`${e.id} is the same and natural`)
  // The scans compare against the scan names of EVERY entry whatever its state, so a name left here would keep a difference that is
  // still in the code looking listed; and a harness gap left here is a gap the contract still names, under an entry that says the
  // difference is gone.
  if ((e.scans?.length ?? 0) > 0) out.push(`${e.id} is the same and a scan still finds its difference (${e.scans!.join(', ')}): make the code the same, or the state different or missing`)
  if ((e.gaps?.length ?? 0) > 0) out.push(`${e.id} is the same and the harness contract still names its gap (${e.gaps!.join(', ')}): close the gap in the package, or the state different or missing`)
  return out
}

describe('the list is well formed', () => {
  it('every id once, in the three families, and every difference of the comparison (D1 to D85) once', () => {
    const ids = entries.map((e) => e.id)
    expect(new Set(ids).size, 'an id is on the list twice').toBe(ids.length)
    for (const id of ids) expect(id, `${id} is not D, S, K or N and a number`).toMatch(/^(D|S|K|N)[1-9]\d*$/)
    for (let n = 1; n <= 85; n++) expect(byId.has(`D${n}`), `D${n} is not on the list`).toBe(true)
    for (let n = 1; n <= 14; n++) expect(byId.has(`S${n}`), `S${n} (a same of the comparison) is not on the list`).toBe(true)
    expect(entries.filter((e) => e.id.startsWith('D')).length).toBe(85)
    expect(entries.filter((e) => e.id.startsWith('S')).length).toBe(14)
  })

  it('each entry has one state, a reason, and for a difference its issue and closer (or its natural reason)', () => {
    for (const e of entries) {
      expect(STATES, `${e.id}: ${e.state} is not a state`).toContain(e.state)
      expect(typeof e.what === 'string' && e.what.length >= 8, `${e.id}: what is missing`).toBe(true)
      expect(typeof e.why === 'string' && e.why.length >= 40, `${e.id}: its reason is missing or a stub`).toBe(true)
      if (e.state === 'same') {
        expect(sameProblems(e), `${e.id} says same over a difference that is still there`).toEqual([])
      } else if (e.natural === true) {
        expect(e.state, `${e.id}: a natural difference is a different one`).toBe('different')
        expect(e.closes, `${e.id}: a natural difference has no closer`).toBeUndefined()
      } else if (e.covers === undefined) {
        expect(Array.isArray(e.issues) && e.issues.length > 0 && e.issues.every((n) => Number.isInteger(n) && n > 0), `${e.id}: ${e.state} with no issue`).toBe(true)
        expect(e.closes ?? '', `${e.id}: its closer is not a pull request of the lane, or later`).toMatch(CLOSERS)
      }
    }
  })

  it('control: an entry that says same while a scan still finds its difference, or the contract still names its gap, is refused', () => {
    // The closing pull request of a difference moves its entry to same, and a scan name or a gap left on the entry would then be
    // read as listed (the scans compare against every entry whatever its state), so the list could part from the code silently.
    // The control is made up (an entry no pull request will close), so no later change to the live list can turn it red.
    const madeUp = (over: Partial<Entry>): Entry => ({ id: 'D999', what: 'a made-up difference', state: 'same', why: 'a made-up reason that is long enough to count as one', ...over })
    expect(sameProblems(madeUp({ scans: ['A:made:up'] })).join(' | '), 'a same entry that a scan still finds').toMatch(/D999.*scan.*A:made:up/)
    expect(sameProblems(madeUp({ gaps: ['made|up|helperThere|gap'] })).join(' | '), 'a same entry whose gap is still open').toMatch(/D999.*gap.*made\|up/)
    expect(sameProblems(madeUp({ issues: [1] })).join(' | '), 'a same entry that names an issue').toMatch(/D999.*issue/)
    expect(sameProblems(madeUp({ closes: 'later' })).join(' | '), 'a same entry that names a closer').toMatch(/D999.*closer/)
    expect(sameProblems(madeUp({ natural: true })).join(' | '), 'a same entry that is natural').toMatch(/D999.*natural/)
    // The entry as the list has it once its difference is gone, with nothing left on it, is clean; and a difference is not judged.
    expect(sameProblems(madeUp({}))).toEqual([])
    expect(sameProblems(madeUp({ state: 'different', scans: ['A:made:up'], issues: [1], closes: 'later' }))).toEqual([])
  })

  it('a kind is the same only when everything under it is, and covers only what is on the list', () => {
    for (const e of entries.filter((x) => x.covers !== undefined)) {
      expect(e.id.startsWith('K'), `${e.id} covers and is not a kind`).toBe(true)
      expect(e.covers!.length, `${e.id} covers nothing`).toBeGreaterThan(0)
      for (const c of e.covers!) expect(byId.has(c), `${e.id} covers ${c}, which is not on the list`).toBe(true)
      const allSame = e.covers!.every((c) => byId.get(c)!.state === 'same')
      expect(e.state === 'same', `${e.id} is ${e.state} over ${e.covers!.map((c) => `${c} ${byId.get(c)!.state}`).join(', ')}`).toBe(allSame)
    }
  })

  it('PARI42 PR 4 leaves three differences of the conversation word listed, each under the Restart kind: a restored Connection SSH tab says none (N3), a start on this computer of the other assistant says none (N4), a known id whose transcript is gone is not looked for first on a machine (N5)', () => {
    // The review of PR 4: D4 is the same only where both sides say the word. A Connection SSH tab through the helper that is restored
    // begins a new conversation with no word (its start carries on only within a run), and only a local Claude Code start sends the
    // word, so a tab of the other assistant on a machine says what its local start does not. The recheck of PR 4 added the third: a start
    // with an id the tab knows whose transcript is gone on the machine (a local start looks for the file first and says the word; a start
    // on a machine would need a look at the machine before it). None is closed here, and none may hide in D4's reason.
    for (const id of ['N3', 'N4', 'N5']) {
      const e = byId.get(id)
      expect(e, `${id} is not on the list`).toBeDefined()
      expect(e!.state, `${id} is a difference`).not.toBe('same')
      expect(e!.issues, `${id} names issue 829`).toEqual([829])
      expect(e!.closes, `${id} closes later`).toBe('later')
      expect(byId.get('K9')!.covers, `K9 covers ${id}`).toContain(id)
    }
    expect(byId.get('N3')!.state).toBe('missing')
    expect(byId.get('N3')!.why).toMatch(/Restart and pick a conversation/)
    expect(byId.get('N4')!.why).toMatch(/only a local Claude Code start sends the word/)
    expect(byId.get('D4')!.why, 'D4 compares with a local Claude Code start, and points at both').toMatch(/local Claude Code start.*N3.*N4|local Claude Code start.*N4.*N3/)
    // N5: an id the tab knows whose transcript is gone on the machine. A start with it launches the CLI on --resume <id> and says no word
    // (it carries something); a local start looks for the transcript first and says Conversation not found with Pick one. It is missing
    // (a look at the machine before the start does not exist), named in D4's reason beside the other two, and its way out is on the list.
    expect(byId.get('N5')!.state).toBe('missing')
    expect(byId.get('N5')!.why).toMatch(/looks for the transcript first/)
    expect(byId.get('N5')!.why).toMatch(/Restart and pick a conversation/)
    expect(byId.get('D4')!.why, 'D4 names N5 beside N3 and N4').toMatch(/N3.*N4.*N5/)
  })

  it('each kind says in its own words what it holds together, not one sentence for all', () => {
    const kinds = entries.filter((e) => /^K\d+$/.test(e.id))
    const seen = new Map<string, string>()
    for (const k of kinds) {
      const why = k.why.trim().toLowerCase()
      expect(seen.get(why), `${k.id} has the reason of ${seen.get(why)}: a kind's reason says what its entries share`).toBeUndefined()
      seen.set(why, k.id)
    }
  })

  it('the twelve kinds of the issue are there, and every difference of the comparison is under a kind', () => {
    const kinds = entries.filter((e) => /^K\d+$/.test(e.id))
    for (const [i, name] of KINDS.entries()) expect(kinds.find((k) => k.id === `K${i + 1}`)?.what.startsWith(`${name}:`), `K${i + 1} is not ${name}`).toBe(true)
    const covered = new Set(kinds.flatMap((k) => k.covers!))
    for (const e of entries.filter((x) => /^[DN]\d+$/.test(x.id))) expect(covered.has(e.id), `${e.id} is under no kind`).toBe(true)
  })

  it('a scan name or a gap sits on a difference, not on a kind or a same', () => {
    for (const e of entries) {
      if (e.scans === undefined && e.gaps === undefined) continue
      expect(/^[DN]\d+$/.test(e.id), `${e.id} carries a scan name or a gap`).toBe(true)
    }
    const all = entries.flatMap((e) => e.scans ?? [])
    expect(new Set(all).size, 'two entries name one scan finding').toBe(all.length)
    const gaps = entries.flatMap((e) => e.gaps ?? [])
    expect(new Set(gaps).size, 'two entries name one harness gap').toBe(gaps.length)
  })

  it('each place names an entry that is on the list, and has its own reason', () => {
    const seen = new Set<string>()
    const reasons = new Set<string>()
    const entryReasons = new Set(entries.map((e) => e.why.trim().toLowerCase()))
    for (const p of lines) {
      const at = `${p.file} ${p.in}: ${p.asks}`
      expect(byId.has(p.entry), `a place names an entry that is not on the list: ${p.entry} (${at})`).toBe(true)
      expect(typeof p.why === 'string' && p.why.trim().length >= 40, `no reason for ${at}`).toBe(true)
      const key = `${p.file}\n${p.in}\n${p.asks}\n${p.nth ?? 0}`
      expect(seen.has(key), `a place is on the list twice: ${at}`).toBe(false)
      seen.add(key)
      const why = p.why.trim().toLowerCase()
      expect(reasons.has(why), `two places share a reason (read each place on its own): ${at}`).toBe(false)
      reasons.add(why)
      expect(entryReasons.has(why), `a place's reason is an entry's: ${at}`).toBe(false)
      if (p.nth !== undefined) expect(Number.isInteger(p.nth) && p.nth > 0, `${at}: its number`).toBe(true)
    }
  })
})

// ---- the scans ---------------------------------------------------------------------------------------------------------------

const listed = (prefix: string): Set<string> => new Set(entries.flatMap((e) => e.scans ?? []).filter((s) => s.startsWith(`${prefix}:`)))
const same = (found: ReadonlySet<string>, prefix: string, label: string): void => {
  const named = listed(prefix)
  const unlisted = [...found].filter((f) => !named.has(f)).sort()
  const gone = [...named].filter((n) => !found.has(n)).sort()
  expect(unlisted, `scan ${prefix} (${label}) found a difference the list does not name: make one rule serve both sides, or add it to an entry's scans with its reason`).toEqual([])
  expect(gone, `the list names a difference no scan ${prefix} finds any more: take it out of its entry (and the entry's state when it was the last)`).toEqual([])
}
const onlyOne = (a: readonly string[], b: readonly string[]): string[] => [...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))]

describe('scan A: the fields of a status', () => {
  /** What the receiver stamps on every status on either side. */
  const RECEIVER_STAMPS = ['sessionId', 'timestamp']
  /** The conversation a status is from: the local status names it by its transcript path, the remote one by its id (S3). */
  const CONVERSATION = ['transcriptPath', 'conversationId']

  const found = new Set<string>()
  const counts: Array<[string, number, number]> = []
  for (const id of PROVIDER_IDS) {
    const driver = STATUS_DRIVERS[id]
    if (!driver) continue
    const local = driver.local()
    const remote = driver.remote()
    counts.push([id, local.length, remote.length])
    for (const n of onlyOne(local, remote)) if (!RECEIVER_STAMPS.includes(n) && !CONVERSATION.includes(n)) found.add(`A:${id}:${n}`)
  }

  it('every registered provider has a driver, and a recorded status that reaches the keep list', () => {
    for (const id of PROVIDER_IDS) {
      expect(STATUS_DRIVERS[id], `provider ${id} has no status driver in tests/wp1/remote-parity-drivers.ts`).toBeDefined()
      expect(KEEP_LISTS[id]?.length ?? 0, `${id}: no keep list`).toBeGreaterThan(5)
    }
    for (const id of PROVIDER_IDS) expect(Object.keys(cutToKeep(RECORDED_STATUSES[id], KEEP_LISTS[id])).length, `${id}: its recorded status does not reach its keep list`).toBeGreaterThan(5)
  })

  it('control: each side of each provider gives fields, or the scan has stopped working', () => {
    for (const [id, l, r] of counts) {
      expect(l, `scan A ${id}: the local mapping found no field`).toBeGreaterThanOrEqual(10)
      expect(r, `scan A ${id}: the remote mapping found no field`).toBeGreaterThanOrEqual(8)
    }
  })

  it('what the sides do not both give is on the list, and what the list names is still different', () => {
    same(found, 'A', 'status fields')
  })
})

describe('scan B: what a start is given', () => {
  /** Variables both sides have, whichever function sets them: the shell's and the terminal's. A driver names its own besides only where
   *  both sides really set it (the second assistant's account folder: its realm patch here, its launch there). Claude Code's account
   *  folder is not one: its two sides keep an account apart in different ways, and the list holds that (N2). */
  const INHERITED = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'PATH', 'LANG', 'TERM', 'COLORTERM']
  const found = new Set<string>()
  const counts: Array<[string, StartNames, StartNames]> = []
  for (const id of PROVIDER_IDS) {
    const driver = START_DRIVERS[id]
    if (!driver) continue
    const local = driver.local()
    const remote = driver.remote()
    counts.push([id, local, remote])
    const differ = (kind: keyof StartNames, a: readonly string[], b: readonly string[]): string[] => (driver.localOnly.includes(kind) ? a.filter((x) => !b.includes(x)) : onlyOne(a, b))
    for (const n of differ('settings', local.settings, remote.settings)) found.add(`B:${id}:settings:${n}`)
    for (const n of differ('allow', local.allow, remote.allow)) found.add(`B:${id}:allow:${n}`)
    for (const n of differ('env', local.env, remote.env)) if (!INHERITED.includes(n) && !driver.inherited.includes(n)) found.add(`B:${id}:env:${n}`)
    for (const n of differ('flags', local.flags, remote.flags)) found.add(`B:${id}:flag:${n}`)
  }

  it('every registered provider has a start driver, which a third assistant must bring with it', () => {
    for (const id of PROVIDER_IDS) expect(START_DRIVERS[id], `provider ${id} has no start driver in tests/wp1/remote-parity-drivers.ts: scan B cannot compare its two starts`).toBeDefined()
  })

  it('control: both launches of each provider give flags and variables, or the scan has stopped working', () => {
    for (const [id, local, remote] of counts) {
      // The second provider's own start names few flags itself (its model, sandbox and tool entries come from builders both launches
      // call), so what counts is that the scan read something there and that the real remote launch gave its many.
      expect(local.flags.length, `scan B ${id}: the local launch names no flag`).toBeGreaterThanOrEqual(1)
      expect(remote.flags.length, `scan B ${id}: the remote launch gave no flag`).toBeGreaterThanOrEqual(6)
      expect(local.env.length, `scan B ${id}: the local launch names no variable`).toBeGreaterThanOrEqual(4)
      expect(remote.env.length, `scan B ${id}: the remote launch gave no variable`).toBeGreaterThanOrEqual(4)
      const { control } = START_DRIVERS[id]
      expect(local.settings, `scan B ${id}: the local settings lack what the scan must read`).toEqual(expect.arrayContaining([...control.localSettings]))
      expect(local.env, `scan B ${id}: the local launch lacks variables the scan must read (the ones that keep an account apart, the ones its own launch sets)`).toEqual(expect.arrayContaining([...control.localEnv]))
      expect(remote.settings, `scan B ${id}: the remote settings lack what the scan must read`).toEqual(expect.arrayContaining([...control.remoteSettings]))
      expect(remote.flags, `scan B ${id}: the remote launch lacks flags the scan must read`).toEqual(expect.arrayContaining([...control.remoteFlags]))
    }
  })

  it('what only one launch gives is on the list, and what the list names is still different', () => {
    same(found, 'B', 'start')
  })
})

describe('scan C: the tools a remote session is served', () => {
  /** The rows of a tool list a source file declares: `{ name: '...', ..., servedToRemote: bool }`, found inside the declaration of the list. */
  const rowsOf = (file: string, listName: string): Array<{ name: string; served: boolean }> => {
    const program = parseSource(readFileSync(join(ROOT, file), 'utf8'), file)
    const rows: Array<{ name: string; served: boolean }> = []
    walk(program, (declarator) => {
      if (declarator.type !== 'VariableDeclarator' || declarator.id?.name !== listName || !declarator.init) return
      walk(declarator.init, (n) => {
        if (n.type !== 'ObjectExpression') return
        const name = n.properties.find((p: any) => p.key?.name === 'name')?.value
        const served = n.properties.find((p: any) => p.key?.name === 'servedToRemote')?.value
        if (name?.type === 'StringLiteral' && served?.type === 'BooleanLiteral') rows.push({ name: name.value as string, served: served.value as boolean })
      })
    })
    return rows
  }
  /** The files under src/main that declare the list (found by the declaration, not named here). */
  const filesDeclaring = (listName: string): string[] =>
    sourceFiles(join(ROOT, 'src/main'))
      .filter((full) => full.endsWith('.ts') && new RegExp(`export const ${listName}\\b`).test(readFileSync(full, 'utf8')))
      .map((full) => relative(ROOT, full).split(sep).join('/'))
  const own = filesDeclaring('REMOTE_TOOLS').flatMap((f) => rowsOf(f, 'REMOTE_TOOLS'))
  const review = filesDeclaring('REVIEW_REMOTE_TOOLS').flatMap((f) => rowsOf(f, 'REVIEW_REMOTE_TOOLS'))
  const rows = [...own, ...review]
  const found = new Set(rows.filter((r) => !r.served).map((r) => `C:${r.name}`))

  it('control: the server\'s own list and the review tools\' rows are read, and most tools are served', () => {
    expect(filesDeclaring('REMOTE_TOOLS')).toHaveLength(1)
    expect(filesDeclaring('REVIEW_REMOTE_TOOLS')).toHaveLength(1)
    expect(own.length, 'scan C: the server\'s own list gave no row').toBeGreaterThanOrEqual(25)
    expect(review.length, 'scan C: the review tools gave no row').toBeGreaterThanOrEqual(2)
    expect(rows.filter((r) => r.served).length).toBeGreaterThan(20)
    expect(new Set(rows.map((r) => r.name)).size, 'a tool has two rows').toBe(rows.length)
  })

  it('a tool that is not served is on the list, and what the list names is still not served', () => {
    same(found, 'C', 'tools')
  })
})

describe('scan D: the places that ask whether a session is remote', () => {
  const places: Place[] = scanPlaces()
  const keyOf = (p: { file: string; in: string; asks: string; nth?: number }): string => `${p.file}\n${p.in}\n${p.asks}\n${p.nth ?? 0}`
  const say = (p: { file: string; in: string; asks: string; nth?: number }): string => `${p.file}, in ${p.in}${p.nth ? ` (number ${p.nth})` : ''}: ${p.asks}`

  it('control: the finder finds the app\'s questions in both sides, or it has stopped working', () => {
    expect(places.length, 'scan D found no place').toBeGreaterThan(150)
    expect(places.some((p) => p.file.startsWith('src/main/'))).toBe(true)
    expect(places.some((p) => p.file.startsWith('src/renderer/'))).toBe(true)
  })

  it('every place found is on the list', () => {
    const named = new Set(lines.map(keyOf))
    const fresh = places.filter((p) => !named.has(keyOf(p))).map(say)
    expect(fresh, 'a new place asks whether a session is remote: make one rule serve both, or add it here with its reason (tests/wp1/remote-parity.json, places)').toEqual([])
  })

  it('every place on the list is still there', () => {
    const found = new Set(places.map(keyOf))
    const gone = lines.filter((p) => !found.has(keyOf(p))).map(say)
    expect(gone, 'the list names a place that no longer asks, or asks in another function or with another text: take its line out, or move it').toEqual([])
  })
})

describe('the harness contract at the helper-there place', () => {
  const registered = (): Array<{ id: string; cells: ReturnType<typeof claimCells> }> => {
    _resetProviderRegistryForTest()
    try {
      composeProviders()
      return listProviderPackages().map((pkg) => ({ id: pkg.id, cells: claimCells((pkg as unknown as { harness?: unknown }).harness) }))
    } finally {
      _resetProviderRegistryForTest()
    }
  }
  const open = registered().flatMap((p) => p.cells.flatMap((c) => ('gap' in c.cell && c.place === 'helperThere' && c.cell.gap !== HARNESS_SEAM_GAP ? [`${p.id}|${c.item}|${c.place}|${c.cell.gap}`] : [])))
  const named = entries.flatMap((e) => e.gaps ?? [])

  it('control: the claims are read, and at least one package claims cells at the place', () => {
    const all = registered()
    expect(all.length).toBeGreaterThanOrEqual(2)
    expect(all.every((p) => p.cells.length > 20), 'a package\'s claim gave few cells').toBe(true)
    expect(all.some((p) => p.cells.some((c) => c.place === 'helperThere'))).toBe(true)
  })

  it('every gap the contract still names there has its entry', () => {
    expect(open.filter((g) => !named.includes(g)), 'a harness gap at the helper-there place has no entry: add it to the entry of its difference (gaps)').toEqual([])
  })

  it('no entry names a gap the contract has closed', () => {
    expect(named.filter((g) => !open.includes(g)), 'an entry names a harness gap the contract has closed: take it out of the entry, and the entry\'s state when it was the last').toEqual([])
  })
})
