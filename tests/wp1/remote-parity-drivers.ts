// The provider-specific half of the remote parity scans (2.1.3-beta.42, remote parity, ADR-067). The scans themselves are in
// tests/unit/architecture/remote-parity.test.ts and name no assistant; what has to know each one's own functions is here, in
// the folder the legacy-assistant manifest leaves out. One driver per registered provider id:
//  - status: the names of the fields one recorded status gives the tab, read through the local mapping and through the
//    remote one (the keep list, then the mapping). Local names of Claude Code are every name the whole deployed script sets on the
//    status (the keys of its object and each `s.name =` anywhere in it, the shared gather included), a value or not, so a field
//    added to the local mapping with no value in the recording is still found; remote names count when the mapping gives them a
//    value from the recording, which holds every field the assistant sends.
//  - start: the names of the settings, permissions, variables and flags one start is given, the local side read from the source of
//    the functions that build it and the remote side from the real launch on a fixture machine (scan B). Each driver names its start's
//    call list (`calls`): every function the start passes its environment through, from pty-manager's spawnPtyResolved down to the
//    spawn, read by the one reader of variables (variablesSetBy) or not read with the reason a reviewer can check in its code. Both
//    packages have a local launch group; what differs is the row. Claude Code keeps its `claude-shell` row, so pty-manager runs its
//    prologue and its finish and then calls the package's start with the finished environment; the second assistant has no row, so
//    pty-manager calls its package's start first, and the finish is not on its list.
// Nothing here starts a process, reads a file or opens a connection: the local mapping of Claude Code is the text of its
// status line script, taken from the source as the template writes it and read by its syntax tree.
import { ROOT, keyName, parseSource, walk, type N } from '../unit/architecture/renderer-scan'
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { CLAUDE_STATUS_KEEP, claudeRemoteStatusLine } from '../../src/main/providers/claude/remote-launch'
import { CODEX_REMOTE_STATUS_KEEP, codexRemoteStatusLine } from '../../src/main/providers/codex/remote-status'
import { keepFields } from '../../src/main/remote-helper/session-files'
import { machineCopyReading } from '../../src/main/usage/machine-copy'
import { mapTokenCountToStatusline, withAllowance } from '../../src/main/providers/codex/telemetry'
import { normaliseCodexRateLimits } from '../../src/main/providers/codex/rate-limits'
import { commandSecretEnvName } from '../../src/shared/command-secret'
import { SHIM_GATHER_JS, SHIM_STATUS_URL_JS } from '../../src/main/providers/claude/statusline-gather'
import { claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../src/main/providers/codex/remote-launch'
import { remoteLaunchOf } from '../../src/main/remote-helper'
import { remoteSessionId } from '../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../src/main/remote-helper/machines'

type Obj = Record<string, unknown>

/** The status as the CLI sends it, every field it has: what the keep list cuts and the local mapping reads. */
export const CLAUDE_RECORDED_STATUS: Obj = {
  session_id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  session_name: 'a name',
  transcript_path: '/home/u/.claude/projects/p/0f8fad5b.jsonl',
  cwd: '/work/p',
  version: '2.1.0',
  model: { id: 'claude-model-1', display_name: 'Model 1' },
  effort: { level: 'high' },
  fast_mode: true,
  workspace: { current_dir: '/work/p', project_dir: '/work/p' },
  context_window: {
    used_percentage: 12.5,
    remaining_percentage: 87.5,
    context_window_size: 200000,
    current_usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 30, cache_read_input_tokens: 40 },
  },
  cost: { total_cost_usd: 1.25, total_duration_ms: 90000, total_lines_added: 12, total_lines_removed: 3 },
  rate_limits: {
    five_hour: { used_percentage: 41, resets_at: 1900000000 },
    seven_day: { used_percentage: 62, resets_at: 1900500000 },
  },
}

/** A recorded status cut to a keep list, by the app's own rule (remote-helper/session-files.ts keepFields, lists included). */
export function cutToKeep(payload: Obj, keep: readonly string[]): Obj {
  return keepFields(payload, keep)
}

/** The text of the status line script the app deploys for a local session, from the template in the source (not from a file), with the two
 *  shared snippets it embeds put in their places: the gather (the account's email, the usage and its buckets) and the status URL's
 *  resolution. Both are read whole, because a field of the status is set in either. A piece the template embeds that is not one of
 *  these two ends the scan, so a third snippet cannot be left unread. */
function claudeBridgeSource(): string {
  const file = 'src/main/providers/claude/statusline.ts'
  const program = parseSource(readFileSync(join(ROOT, file), 'utf8'), file)
  const embedded: Record<string, string> = { SHIM_GATHER_JS, SHIM_STATUS_URL_JS }
  let text = null as string | null
  walk(program, (n) => {
    if (text !== null || n.type !== 'TemplateLiteral' || !n.quasis[0]?.value.cooked?.startsWith('#!/usr/bin/env node')) return
    text = n.quasis
      .map((q: any, i: number) => {
        const piece = n.expressions[i]
        if (piece === undefined) return q.value.cooked as string
        if (piece.type !== 'Identifier' || !(piece.name in embedded)) throw new Error('the deployed status line script embeds a piece this scan does not read: ' + (piece.name ?? piece.type))
        return (q.value.cooked as string) + embedded[piece.name as string]
      })
      .join('')
  })
  if (text === null) throw new Error('the deployed status line script was not found in statusline.ts')
  return text
}

/**
 * The names of what the local bridge puts on the status it sends, read from the WHOLE deployed script (the syntax tree of its
 * text, the gather snippet in its place): the keys of the object `s` is declared with, and every `s.name = ...` (or `s['name'] = ...`)
 * anywhere after it, in whichever condition or function. A name counts when the script has a place that sets it, a value or not.
 * What it cannot see: a field put on `s` by another way (Object.assign, a spread, a name built from a variable).
 */
export function claudeLocalStatusNames(source: string = claudeBridgeSource()): string[] {
  const program = parseSource(source, 'claude-multi-statusline.js')
  const names = new Set<string>()
  // A name written out: an identifier that is not computed, or a string (computed or not).
  const written = (k: N | undefined, computed: boolean): string | undefined => (k === undefined || (computed && k.type === 'Identifier') ? undefined : keyName(k))
  walk(program, (n) => {
    if (n.type === 'VariableDeclarator' && n.id?.name === 's' && n.init?.type === 'ObjectExpression') {
      for (const p of n.init.properties) if (p.type === 'ObjectProperty') { const name = written(p.key, p.computed === true); if (name !== undefined) names.add(name) }
    }
    if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression' && n.left.object?.type === 'Identifier' && n.left.object.name === 's') {
      const name = written(n.left.property, n.left.computed === true)
      if (name !== undefined) names.add(name)
    }
  })
  return [...names].sort()
}

const definedNames = (o: Obj | null): string[] => (o === null ? [] : Object.keys(o).filter((k) => o[k] !== undefined).sort())

/** The second provider's recorded status as its helper posts it, and the rollout event the local tail reads. */
const SECOND_RECORDED_HELPER_STATUS: Obj = {
  model: 'gpt-5.5',
  effort: 'high',
  window: 200000,
  tokens: { input: 1000, cached: 200, output: 300, reasoning: 100, total: 1300 },
  last: { input: 900, output: 100 },
  limits: {
    id: 'codex',
    plan: 'plus',
    primary: { used: 41, minutes: 300, resets: 1900000000 },
    secondary: { used: 62, minutes: 10080, resets: 1900500000 },
  },
  at: '2030-03-17T17:46:40Z',
  // The helper's own clock when it made the status (PARI42 PR 8), which dates each report.
  now: Date.parse('2030-03-17T17:50:00Z'),
  // From helper 0.5.0 (PARI42 PR 8): every limit's report, the lines and the time.
  reports: [{ id: 'codex', plan: 'plus', at: '2030-03-17T17:46:40Z', primary: { used: 41, minutes: 300, resets: 1900000000 }, secondary: { used: 62, minutes: 10080, resets: 1900500000 }, credits: { has: true, unlimited: false, balance: '10' } }],
  lines: { added: 3, removed: 1 },
  ms: 60000,
}

/** The same, with counts and no limits: the status a limit-less report gives. */
const SECOND_RECORDED_NO_LIMITS: Obj = { ...SECOND_RECORDED_HELPER_STATUS, limits: undefined, at: undefined, reports: undefined }

function secondLocalStatusNames(): string[] {
  const tc = {
    total_token_usage: { input_tokens: 1000, cached_input_tokens: 200, output_tokens: 300, reasoning_output_tokens: 100, total_tokens: 1300 },
    last_token_usage: { input_tokens: 900, output_tokens: 100 },
  }
  const meta = { id: 'r', cwd: '/work/p', model: 'gpt-5.5', reasoningEffort: 'high', cli_version: '0.164.0' }
  const reading = normaliseCodexRateLimits(
    {
      limit_id: 'codex',
      plan_type: 'plus',
      primary: { used_percent: 41, window_minutes: 300, resets_at: 1900000000 },
      secondary: { used_percent: 62, window_minutes: 10080, resets_at: 1900500000 },
      credits: { has_credits: true, unlimited: false, balance: '10' },
    },
    'rollout',
    Date.parse('2030-03-17T17:46:40Z'),
    Date.parse('2030-03-17T17:50:00Z'),
  )
  const base = mapTokenCountToStatusline(tc as never, meta as never, 'sid', 200000)
  // With a reading, and with none yet once a report has come: the two ways its status is filed.
  const names = new Set([...Object.keys(withAllowance(base, reading, true)), ...Object.keys(withAllowance(base, null, true))])
  // The lines and the time the tail adds beside the mapping (telemetry.ts).
  for (const n of ['linesAdded', 'linesRemoved', 'totalDurationMs']) names.add(n)
  return [...names].sort()
}

/** The remote names over both recordings. */
function secondRemoteStatusNames(): string[] {
  const now = Date.parse('2030-03-17T17:50:00Z')
  const names = new Set<string>()
  for (const rec of [SECOND_RECORDED_HELPER_STATUS, SECOND_RECORDED_NO_LIMITS]) {
    for (const n of definedNames(codexRemoteStatusLine(cutToKeep(rec, CODEX_REMOTE_STATUS_KEEP), now) as Obj | null)) {
      // Main alone delivers the mapping's two names as the strip's fields (helper-status.ts dispatchHelperStatus).
      names.add(n === 'machineLimits' ? 'usageBuckets' : n === 'machineCredits' ? 'allowanceCredits' : n)
    }
  }
  return [...names].sort()
}

export interface StatusDriver {
  /** The names of the fields the local mapping builds from one recorded status. */
  readonly local: () => string[]
  /** The names of the fields the remote mapping gives from the same recording, after the keep list. */
  readonly remote: () => string[]
}

/**
 * The fields main joins to a tab's status from the machine's own saved copy of the limits (PARI42 PR 8: the limits read,
 * helper-status.ts noteHelperLimits): the windows, the weekly one of each model among them, and the extra usage. A made-up copy.
 */
function machineCopyNames(): string[] {
  const at = Date.parse('2030-03-17T17:00:00Z')
  const reading = machineCopyReading({
    now: at + 60_000,
    copy: { at, accountUuid: 'u', limits: [{ group: 'weekly', kind: 'weekly_scoped', percent: 10, resetsAt: '2030-03-20T00:00:00Z', severity: 'normal', model: 'M' }], extra: { is_enabled: true, utilization: 1, used_credits: 10, monthly_limit: 1000 } },
    account: { uuid: 'u', email: 'a@example.com' },
  }, at + 60_000)
  return [...(reading && reading.buckets.length > 0 ? ['usageBuckets'] : []), ...(reading?.extra ? ['rateLimitExtra'] : [])]
}

/** The drivers by provider id. A registered provider with no driver is a failure of the scan, named. */
export const STATUS_DRIVERS: Readonly<Record<string, StatusDriver>> = {
  claude: {
    local: () => claudeLocalStatusNames(),
    remote: () => [...new Set([...definedNames(claudeRemoteStatusLine(cutToKeep(CLAUDE_RECORDED_STATUS, CLAUDE_STATUS_KEEP)) as Obj | null), ...machineCopyNames()])].sort(),
  },
  codex: {
    local: () => secondLocalStatusNames(),
    remote: () => secondRemoteStatusNames(),
  },
}

/** The keep lists, for the scan's own control that a cut recording is not empty. */
export const KEEP_LISTS: Readonly<Record<string, readonly string[]>> = { claude: CLAUDE_STATUS_KEEP, codex: CODEX_REMOTE_STATUS_KEEP }

/** The recorded status each provider's remote side is cut from, by provider id (the control cuts it with the same keep list). */
export const RECORDED_STATUSES: Readonly<Record<string, Obj>> = { claude: CLAUDE_RECORDED_STATUS, codex: SECOND_RECORDED_HELPER_STATUS }

// ---------------------------------------------------------------------------------------------------------------------------
// What a start is given (scan B). The remote side is the real function, remoteLaunchOf, on a fixture machine with every option
// of the start set: its program's arguments, the variables of the launch (the provider's and the terminal's), and the files it
// sends. The local side is what the local launch code names, read from its source: the launch writes a settings file under the
// owner's folder (with its permissions hardened), builds a shell's environment from the login shell and types a line into a
// terminal, none of which a unit test may do; so the names it sets are read from the functions that set them, each named on the
// start's call list (below) and read by the one reader of variables, variablesSetBy.
// ---------------------------------------------------------------------------------------------------------------------------

/** The text of every string and template piece in a node, comments left out (the syntax tree has none). */
function literalsIn(node: N): string[] {
  const out: string[] = []
  walk(node, (n) => {
    if (n.type === 'StringLiteral') out.push(n.value as string)
    else if (n.type === 'TemplateElement') out.push((n.value.cooked ?? '') as string)
  })
  return out
}

const PROGRAMS = new Map<string, N>()
/** A file of the repository as a syntax tree, parsed once. */
const programOf = (file: string): N => {
  let program = PROGRAMS.get(file)
  if (program === undefined) PROGRAMS.set(file, (program = parseSource(readFileSync(join(ROOT, file), 'utf8'), file)))
  return program
}

/** The functions of a program's top level by name: each declaration and each `const f = (...) => ...` or `const f = function (...)`,
 *  exported or not. */
function topLevelFunctionsOf(program: N | undefined): Map<string, N> {
  const out = new Map<string, N>()
  for (const s of (program?.body ?? []) as N[]) {
    const decl = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (decl?.type === 'FunctionDeclaration' && decl.id != null) out.set(decl.id.name as string, decl)
    if (decl?.type === 'VariableDeclaration' && decl.kind === 'const') {
      for (const d of decl.declarations as N[]) if (d.id?.type === 'Identifier' && /^(?:ArrowFunctionExpression|FunctionExpression)$/.test(d.init?.type ?? '')) out.set(d.id.name as string, d.init)
    }
  }
  return out
}

/** A function of a file by name, as a node: a function of its top level (a declaration, or a const that holds an arrow or a function
 *  expression, exported or not), or a declaration or a method of a class or an object anywhere in it. */
function functionNamed(program: N, name: string): N {
  let found = topLevelFunctionsOf(program).get(name) ?? (null as N | null)
  walk(program, (n) => {
    if (found !== null) return
    if (n.type === 'FunctionDeclaration' && n.id?.name === name) found = n
    else if ((n.type === 'ClassMethod' || n.type === 'ObjectMethod') && n.computed !== true && keyName(n.key) === name) found = n
  })
  if (found === null) throw new Error(`the function ${name} was not found`)
  return found
}

/** The long flags a source's strings and templates name: `--word`, at the start of a string or after a space. */
function flagsInLiterals(literals: readonly string[]): string[] {
  const flags = new Set<string>()
  for (const t of literals) for (const m of t.matchAll(/(?:^|[\s=])(--[a-z][a-z-]{2,})/g)) flags.add(m[1])
  return [...flags]
}

/** A module-level `const NAME = [ ... ]` of strings. */
function stringArrayConst(program: any, name: string): string[] {
  for (const s of program.program?.body ?? program.body ?? []) {
    const decl = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (decl?.type !== 'VariableDeclaration') continue
    for (const d of decl.declarations) if (d.id?.name === name && d.init?.type === 'ArrayExpression') return d.init.elements.map((e: any) => e.value as string)
  }
  throw new Error(`the list ${name} was not found`)
}

export interface StartNames {
  /** Top-level keys of the settings file the session is given. */
  readonly settings: string[]
  /** What `permissions.allow` names. */
  readonly allow: string[]
  /** The names of the variables the launch carries. */
  readonly env: string[]
  /** The long flags the program is started with. */
  readonly flags: string[]
}

/** The `const NAME = '...'` strings of the top level of a program (exported or not; a `let` is no constant), so a key that names a constant is read as its text. */
export function stringConstantsOf(program: N): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of (program.body ?? []) as N[]) {
    const decl = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (decl?.type !== 'VariableDeclaration' || decl.kind !== 'const') continue
    for (const d of decl.declarations) if (d.id?.type === 'Identifier' && d.init?.type === 'StringLiteral') out[d.id.name as string] = d.init.value as string
  }
  return out
}

/** The file of the repository an import of `file` names (`./x`, `../y/z`): the `.ts` or `.tsx` file, or the folder's index. */
function importedFile(file: string, source: string): string | null {
  const base = posix.join(posix.dirname(file), source)
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) if (existsSync(join(ROOT, candidate))) return candidate
  return null
}

/** The text of a name `file` imports from a file of the repository, when that file declares it as a top-level string constant. */
function importedConstant(program: N, file: string, name: string): string | undefined {
  for (const s of (program.body ?? []) as N[]) {
    if (s.type !== 'ImportDeclaration' || s.importKind === 'type' || !String(s.source?.value).startsWith('.')) continue
    for (const spec of s.specifiers ?? []) {
      if (spec.type !== 'ImportSpecifier' || spec.local?.name !== name) continue
      const from = importedFile(file, s.source.value as string)
      const imported = spec.imported === undefined ? undefined : keyName(spec.imported)
      return from === null || imported === undefined ? undefined : stringConstantsOf(programOf(from))[imported]
    }
  }
  return undefined
}

// ---- The one reader of the variables a function sets -----------------------------------------------------------------------
// Every driver reads the variables of a start through variablesSetBy, and no other function here decides which names a function
// sets (remote-parity-drivers.test.ts holds that: a second one fails). Four rounds of review found a reader beside the shared one
// that left a write out without saying so, one step further along each time; there is one reader now, and its steps below.

/** A name a variable of an environment has by its spelling alone: a first letter in upper case or an underscore (`PATH`, `CCC_X`, `X`,
 *  `Path`, `SystemRoot`, `NoDefaultCurrentDirectoryInExePath`), or lower-case with an underscore (`npm_config_userconfig`). It makes an
 *  object literal an environment. Any other name (`windir`) is a variable too where it is written onto an object of a start: Windows
 *  reads a name in any case. */
const spelledAsVariable = (s: string): boolean => /^(?:[A-Z_][A-Za-z0-9_]*|[a-z][a-z0-9]*(?:_[a-z0-9]+)+)$/.test(s)

/** A node without what is said of its type (`x as T`, `x!`, `x satisfies T`, `<T>x`); none for none (undefined, or the null of a
 *  declarator with no initialiser). */
const bare = (n: N | null | undefined): N | undefined => (n == null ? undefined : /^(?:TSAsExpression|TSNonNullExpression|TSSatisfiesExpression|TSTypeAssertion)$/.test(n.type) ? bare(n.expression) : n)

/** A node's text as a key or an object is written, for the name an unreadable key is reported by. */
function writtenAs(node: N | undefined): string {
  const n = bare(node)
  if (n === undefined) return ''
  if (n.type === 'Identifier') return n.name as string
  if (n.type === 'StringLiteral') return JSON.stringify(n.value)
  if (n.type === 'ThisExpression') return 'this'
  if (n.type === 'PrivateName') return `#${writtenAs(n.id)}`
  if (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') return `${writtenAs(n.object)}${n.computed ? `[${writtenAs(n.property)}]` : `.${writtenAs(n.property)}`}`
  if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') return `${writtenAs(n.callee)}()`
  if (n.type === 'NewExpression') return `new ${writtenAs(n.callee)}()`
  return n.type
}

/** Whether a node is written as an environment: its text ends in `env`, in any case (`env`, `finalSpawnEnv`, `i.env`, `process.env`). */
const namesAnEnvironment = (n: N | undefined): boolean => /env$/i.test(writtenAs(n))

/** The family of the Button secrets' variables, as the function that names them gives it (src/shared/command-secret.ts
 *  commandSecretEnvName: the family's first letters, then the button's id). */
export const BUTTON_SECRET_FAMILY = `${(commandSecretEnvName('id') ?? '<no family>id').slice(0, -'id'.length)}*`

/** The files of the functions a start passes its environment through that the holds and the call lists name. */
const CLAUDE_SPAWN = 'src/main/providers/claude/spawn.ts'
const TERMINAL_TAB = 'src/main/terminal-tab.ts'
const START_PREPARATION = 'src/main/start-preparation.ts'
const CLAUDE_PREPARE = 'src/main/providers/claude/prepare.ts'
const WINDOWS_PROGRAMS = 'src/main/windows-programs.ts'
const ACCOUNT_HOME = 'src/main/providers/claude/account-home.ts'
const PTY_MANAGER = 'src/main/pty-manager.ts'
const CLAUDE_DIRECT = 'src/main/providers/claude/direct-launch.ts'
const SESSION_HELPER = 'src/main/session-helper/manager.ts'

/** What a key held by hand stands for, with the reason read from its code. Every hold is checked AT THE WRITE it holds: the key's
 *  variable has exactly ONE binding in its function (every declarator, for-of or for-in variable, parameter, catch binding and
 *  function or class name of that name counts), and that binding is the shape the hold names:
 *   - `name`: the one variable it is: the one binding is `const key = <boundTo>`, that expression node for node (its source text,
 *     parsed), and the write is in the block of that binding;
 *   - `family`: one family of variables, written by its first letters and a star: the one binding is `const name = <madeBy>(...)`,
 *     the write is in the block of that binding, and `madeBy` is proven by its ONE binding in the whole program (functionAt) to be
 *     the function of that name in the file `from` (so neither shadowed nor another function of the same name);
 *   - `copies`: the one binding is the const variable of a loop over the names of the object named (`for (const k of
 *     Object.keys(env))`, or the first of `for (const [k, v] of Object.entries(env))`), the write is in that loop's body, and the
 *     object's root is what `from` says: a parameter of the function never set again, or `const root = <fn>(...)` where `fn` is
 *     proven by its ONE binding in the whole program to be the function of that name in the file named, never by its text. A copy
 *     writes names that object has already and adds none; each is read where the object is set, by a member write or a call the reader
 *     proves, but not where it is set through Object or Reflect onto a field of the object that holds it (`Reflect.set(direct.env,
 *     ...)`: a named limit of the one reader, ADR-067), so a name set that way is copied unread.
 *  Anything else is reported as unreadable. */
export type Held =
  | { readonly name: string; readonly boundTo: string; readonly why: string }
  | { readonly family: string; readonly madeBy: string; readonly from: string; readonly why: string }
  | { readonly copies: string; readonly from: 'parameter' | { readonly fn: string; readonly file: string }; readonly why: string }

/** Keys whose text the syntax tree does not give, each held for ONE variable of ONE function (`function:variable`), so a hold cannot
 *  cover another function or another key. A hold whose condition does not hold at the write, and a key held for none, are reported
 *  as unreadable. */
export const KEYS_HELD: Readonly<Record<string, Held>> = {
  'profileHomeLaunchBase:pathKey': { name: 'PATH', boundTo: "Object.keys(next).find((k) => k.toLowerCase() === 'path') ?? 'PATH'", why: 'the spelling the environment already has for PATH (Path or PATH), under which the account\'s launch adds the redirected home\'s bin folder; both sides have PATH' },
  'buildTerminalShell:name': { family: BUTTON_SECRET_FAMILY, madeBy: 'commandSecretEnvName', from: 'src/shared/command-secret.ts', why: 'one variable for each Button secret of a terminal tab, named from the button\'s id by commandSecretEnvName' },
  'spellCodexTmpdir:name': { name: 'TMPDIR', boundTo: "Object.keys(env).find((k) => k.toUpperCase() === 'TMPDIR') ?? 'TMPDIR'", why: 'the spelling the environment already has for TMPDIR, under which the local start gives the temp folder in the disk\'s spelling on Windows' },
  'withFullyQualifiedProgramLookup:key': { copies: 'out', from: { fn: 'withoutCurrentFolderLookup', file: WINDOWS_PROGRAMS }, why: 'it rewrites the folders of the one name among its own whose upper case is PATH, in the spelling that name has' },
  'withoutCurrentFolderLookup:k': { copies: 'env', from: 'parameter', why: 'it copies the environment it is handed, but for the lookup setting in another spelling, and then sets that setting in one' },
  'askGitEnvironment:k': { copies: 'env', from: 'parameter', why: 'it copies the environment it is handed, but for the variables that name a repository, and then sets the git ceiling' },
  'claudeDirectStart:name': { copies: 'direct.env', from: { fn: 'buildClaudeDirectLaunch', file: CLAUDE_DIRECT }, why: 'it copies the direct launch\'s own environment, which buildClaudeDirectLaunch sets and the driver reads' },
}

/** Calls whose function the syntax tree does not give, because the function is handed in through an object (pty-manager hands a
 *  package's start its launch core and its prepared request; a direct start is handed the Ask git rule). Each is held for ONE call
 *  text of ONE function (`function:callee`), stands for ONE function of the start's call list (`is`, which the list reads or says
 *  why not), and is held only where the callee's root has ONE binding in the function, a const or a parameter of the function
 *  itself, never set again. An environment handed to any other call the reader cannot prove is a finding by name and line. */
export const CALLS_HELD: Readonly<Record<string, { readonly is: string; readonly why: string }>> = {
  'prepareClaudeStart:provider.buildSpawnCommand': { is: 'buildSpawnCommand', why: 'the builder of the package whose start is prepared, which gives the environment prepareClaudeStart finishes: Claude Code\'s buildSpawnCommand' },
  'buildTerminalShell:parts.keeps': { is: 'terminalTabKeepsOf', why: 'the words an elevated tab keeps through sudo, asked of the registered packages; start-preparation hands terminalTabKeepsOf in, and it reads the tab\'s environment and writes none' },
  'startClaudeLocalLaunch:spawnAgentPty': { is: 'spawnAgentPty', why: 'the manager\'s spawn, handed in through the launch core pty-manager builds (localLaunchCore)' },
  'startClaudeLocalLaunch:askGitEnvironment': { is: 'askGitEnvironment', why: 'the Ask git rule, handed in through the prepared request; the arrow that calls it is the askGit a direct start is handed' },
  'claudeDirectStart:i.askGit': { is: 'askGitEnvironment', why: 'the Ask git rule its one caller on this list (startClaudeLocalLaunch) hands in: an arrow that calls askGitEnvironment' },
  'startCodexLocalLaunch:spawnAgentPty': { is: 'spawnAgentPty', why: 'the manager\'s spawn, handed in through the launch core pty-manager builds (localLaunchCore)' },
}

/** The parents of the nodes of a tree read, built once by the architecture tests' walker for each tree. */
const PARENTS = new WeakMap<N, Map<N, N | null>>()
function parentsIn(root: N): Map<N, N | null> {
  let parents = PARENTS.get(root)
  if (parents === undefined) {
    const made = new Map<N, N | null>()
    walk(root, (n, parent) => { made.set(n, parent) })
    PARENTS.set(root, (parents = made))
  }
  return parents
}

/** Whether `node` is `ancestor` or sits in it, by the parents of the tree both are in. */
function sitsIn(node: N, ancestor: N, parents: Map<N, N | null>): boolean {
  for (let at: N | null | undefined = node; at != null; at = parents.get(at)) if (at === ancestor) return true
  return false
}

/** The identifiers a binding pattern binds (`x`, `[x, y]`, `{ a: x, ...y }`, `x = 1`, a constructor's `private x`). */
function namesBound(pattern: N | null | undefined): N[] {
  const p = pattern?.type === 'TSParameterProperty' ? pattern.parameter : pattern
  if (p == null) return []
  if (p.type === 'Identifier') return [p]
  if (p.type === 'AssignmentPattern') return namesBound(p.left)
  if (p.type === 'RestElement') return namesBound(p.argument)
  if (p.type === 'ArrayPattern') return (p.elements as Array<N | null>).flatMap((e) => namesBound(e))
  if (p.type === 'ObjectPattern') return (p.properties as N[]).flatMap((q) => namesBound(q.type === 'RestElement' ? q.argument : q.value))
  return []
}

/** One binding of a name: its identifier, how it is made (`const`, `let`, `var`, `parameter`, `catch`, `function`, `class`, `import`), the node that
 *  makes it (a declarator, a function, a catch clause, an import's specifier), where its name is seen (the block, loop, function or
 *  program), the loop whose variable it is, and an import's declaration. */
interface Binding { readonly id: N; readonly kind: string; readonly by: N; readonly scope: N; readonly loop?: N; readonly declaration?: N }

const FUNCTION_NODE = /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod|TSDeclareFunction|TSDeclareMethod)$/

/** Every binding of a tree (a function read, or its program) by name, gathered in one walk and kept: each declarator, loop variable,
 *  parameter, catch binding, function or class name and import, in any function nested in it too. A signature with no body (an
 *  overload, `declare function`) binds nothing at run time and is left out. */
const BINDINGS = new WeakMap<N, Map<string, Binding[]>>()
function bindingIndex(root: N): Map<string, Binding[]> {
  const kept = BINDINGS.get(root)
  if (kept !== undefined) return kept
  const parents = parentsIn(root)
  const out = new Map<string, Binding[]>()
  const add = (pattern: N | null | undefined, binding: Omit<Binding, 'id'>): void => {
    for (const id of namesBound(pattern)) { const list = out.get(id.name as string) ?? []; list.push({ id, ...binding }); out.set(id.name as string, list) }
  }
  const outerOf = (n: N): N => { const holder = parents.get(n) ?? root; return holder.type === 'ExportNamedDeclaration' ? (parents.get(holder) ?? root) : holder }
  walk(root, (n, parent) => {
    if (n.type === 'VariableDeclarator' && parent !== null) {
      const holder = parents.get(parent) ?? root
      add(n.id, { kind: parent.kind as string, by: n, scope: outerOf(parent), loop: /^For(?:Of|In)Statement$/.test(holder.type) && holder.left === parent ? holder : undefined })
    } else if (n.type === 'TSDeclareFunction' || n.type === 'TSDeclareMethod') return
    else if (FUNCTION_NODE.test(n.type)) {
      for (const p of (n.params ?? []) as N[]) add(p, { kind: 'parameter', by: n, scope: n })
      add(n.id, { kind: 'function', by: n, scope: n.type === 'FunctionDeclaration' ? outerOf(n) : n })
    } else if (n.type === 'CatchClause') add(n.param, { kind: 'catch', by: n, scope: n })
    else if (/^(?:ClassDeclaration|ClassExpression|TSEnumDeclaration)$/.test(n.type)) add(n.id, { kind: 'class', by: n, scope: outerOf(n) })
    else if (/^Import(?:Default|Namespace)?Specifier$/.test(n.type)) add(n.local, { kind: 'import', by: n, scope: root, declaration: parent ?? undefined })
  })
  BINDINGS.set(root, out)
  return out
}

/** Every binding of `name` in a tree (a function read, or its program), in any function nested in it too. */
function bindingsIn(root: N, name: string): Binding[] {
  return bindingIndex(root).get(name) ?? []
}

/** The identifiers of every binding of a tree: they declare a name, and are no use of one. */
const DECLARED = new WeakMap<N, Set<N>>()
function declaredIn(root: N): Set<N> {
  let ids = DECLARED.get(root)
  if (ids === undefined) DECLARED.set(root, (ids = new Set([...bindingIndex(root).values()].flat().map((b) => b.id))))
  return ids
}

/** The binding a use of a name refers to, by the scopes around it: the nearest binding whose scope the use sits in, in the program read
 *  (or the function, with no program); none for a name bound nowhere there (a global, or one the made-up source leaves out). */
function bindingOf(ref: N, at: KeyContext): Binding | undefined {
  const root = at.program ?? at.fn
  const parents = parentsIn(root)
  let best: Binding | undefined
  for (const b of bindingsIn(root, ref.name as string)) if (sitsIn(ref, b.scope, parents) && (best === undefined || sitsIn(b.scope, best.scope, parents))) best = b
  return best
}

/** Whether a binding is one of the program's top level (a declaration of it, exported or not). */
function topLevelIn(b: Binding, program: N): boolean {
  return b.scope === program
}

/** What a node writes to, when it writes: the left of an assignment, the operand of `++` or `--`, the target of a for-in or for-of
 *  that declares nothing. */
const writeTarget = (n: N): N | undefined =>
  n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' ? n.argument : /^For(?:Of|In)Statement$/.test(n.type) && n.left?.type !== 'VariableDeclaration' ? n.left : undefined

/** The members a write's target sets: the member itself (`x.a`, `x[k]`), or each member in a pattern (`({ a: x.b } = o)`, `[x.c] = l`). */
function membersWritten(target: N | null | undefined): N[] {
  const t = bare(target)
  if (t === undefined) return []
  if (t.type === 'MemberExpression' || t.type === 'OptionalMemberExpression') return [t]
  if (t.type === 'AssignmentPattern') return membersWritten(t.left)
  if (t.type === 'RestElement') return membersWritten(t.argument)
  if (t.type === 'ArrayPattern') return (t.elements as Array<N | null>).flatMap((e) => membersWritten(e))
  if (t.type === 'ObjectPattern') return (t.properties as N[]).flatMap((q) => membersWritten(q.type === 'RestElement' ? q.argument : q.value))
  return []
}

/** Whether a variable named `name` is set again anywhere in a tree: an assignment to it (also in a pattern), `name++`, or a for-in or
 *  for-of over it with no declaration. */
function setAgain(root: N, name: string): boolean {
  let found = false
  walk(root, (n) => {
    if (found) return
    const target = writeTarget(n)
    if (target !== undefined && namesBound(bare(target)).some((id) => id.name === name)) found = true
  })
  return found
}

/** A node's shape, its positions and source spellings left out (`'a'` and `"a"` are one shape), so two nodes compare node for node. */
const shapeOf = (n: N): string => JSON.stringify(n, (k, v) => (/^(?:loc|start|end|extra|range|leadingComments|trailingComments|innerComments)$/.test(k) ? undefined : v))
const SHAPES = new Map<string, string>()
/** Whether a node is, node for node, the expression `text` is. */
function sameShape(node: N, text: string): boolean {
  let shape = SHAPES.get(text)
  if (shape === undefined) SHAPES.set(text, (shape = shapeOf(parseSource(`(${text})`, 'held.ts').body[0].expression)))
  return shapeOf(node) === shape
}

/** Whether an expression names an environment anywhere in it (an identifier or a field whose name ends in `env`, in any case). */
function mentionsAnEnvironment(value: N): boolean {
  let found = false
  walk(value, (n) => { if (n.type === 'Identifier' && /env$/i.test(n.name as string)) found = true })
  return found
}

/** Whether a write its call row holds as a record of the launch is one HERE, by the ONE binding its own write uses (bindingOf, never
 *  every binding of the name): that binding is in the function, a const, let or var that is no loop's variable, or a parameter of the
 *  function read itself (not of a function inside it, which is handed what its caller gives; a program read whole is read as its
 *  top-level functions); and no value it is bound or set to (its declarator's, its default, an assignment's to that binding) names an
 *  environment. */
function recordAt(member: N, at: KeyContext): boolean {
  const root = rootOf(member.object)
  const b = root === undefined ? undefined : bindingOf(root, at)
  if (b === undefined || !sitsIn(b.id, at.fn, parentsIn(at.program ?? at.fn))) return false
  const values: N[] = []
  if (b.kind === 'parameter') {
    if (b.by !== at.fn && !(at.fn.type === 'Program' && [...topLevelFunctionsOf(at.fn).values()].includes(b.by))) return false
    for (const p of b.by.params as N[]) walk(p, (n) => { if (n.type === 'AssignmentPattern' && namesBound(n.left).includes(b.id)) values.push(n.right) })
  } else if (/^(?:const|let|var)$/.test(b.kind) && b.loop === undefined && b.by.type === 'VariableDeclarator') {
    if (b.by.init != null) values.push(b.by.init)
  } else return false
  walk(at.fn, (n) => {
    if (n.type === 'AssignmentExpression' && namesBound(bare(n.left)).some((id) => bindingOf(id, at) === b)) values.push(n.right)
  })
  return values.every((v) => !mentionsAnEnvironment(v))
}

/** The name a key of an object literal that is an environment writes, when the key is written out: a name, a string, a number. */
function literalKeyNames(p: N, at: KeyContext): string[] {
  if (p.computed === true) return computedKeyNames(p.key, undefined, at)
  const k = bare(p.key)
  if (k?.type === 'Identifier') return [k.name as string]
  if (k?.type === 'StringLiteral' && k.value !== '') return [k.value as string]
  if (k?.type === 'NumericLiteral') return [String(k.value)]
  return [`<unreadable {${writtenAs(k)}}>`]
}

/** The variable a member chain starts from (`direct` of `direct.env`). */
const rootName = (node: N | undefined): string | undefined => {
  const n = bare(node)
  return n?.type === 'Identifier' ? (n.name as string) : n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression' ? rootName(n.object) : undefined
}

/** The file of the repository that declares a function `name` exports from `file`: `file` itself when its top level declares it, or
 *  the file it passes it on from (`export { name } from`, `export { other as name } from`, `export * from`), followed a few files
 *  deep. Nothing when no file is found. */
function fileDeclaring(file: string, name: string, depth = 0): { file: string; name: string } | undefined {
  if (depth > 8 || !existsSync(join(ROOT, file))) return undefined
  const program = programOf(file)
  if (topLevelFunctionsOf(program).has(name)) return { file, name }
  for (const s of (program.body ?? []) as N[]) {
    if (s.exportKind === 'type' || s.source == null || !String(s.source.value).startsWith('.')) continue
    const next = importedFile(file, s.source.value as string)
    if (next === null) continue
    if (s.type === 'ExportNamedDeclaration') {
      for (const spec of (s.specifiers ?? []) as N[]) {
        if (spec.type === 'ExportSpecifier' && spec.exportKind !== 'type' && keyName(spec.exported) === name) return fileDeclaring(next, keyName(spec.local) as string, depth + 1)
      }
    } else if (s.type === 'ExportAllDeclaration' && s.exported == null) {
      const found = fileDeclaring(next, name, depth + 1)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** The function a callee is, proven by its ONE binding in the whole program read (so no function, variable or parameter anywhere in
 *  the program shadows it): a top-level function of the program (a declaration, or a const that holds an arrow or a function
 *  expression), which is in the program's own file, or one value import of it, followed to the file that declares it. Nothing for
 *  any other callee, and nothing without the program; a top-level function's file is unknown without the program's file. */
function functionAt(callee: N | undefined, at: KeyContext): { file: string | undefined; name: string } | undefined {
  const id = bare(callee)
  if (id?.type !== 'Identifier' || at.program === undefined) return undefined
  const name = id.name as string
  const bindings = bindingsIn(at.program, name)
  if (bindings.length !== 1) return undefined
  const one = bindings[0]
  if (one.kind === 'import') {
    const spec = one.by
    const declaration = one.declaration
    const source = String(declaration?.source?.value ?? '')
    if (spec.type !== 'ImportSpecifier' || spec.importKind === 'type' || declaration?.importKind === 'type' || !source.startsWith('.') || at.file === undefined) return undefined
    const from = importedFile(at.file, source)
    const imported = keyName(spec.imported)
    return from === null || imported === undefined ? undefined : fileDeclaring(from, imported)
  }
  if (!topLevelIn(one, at.program)) return undefined
  const fnLike = one.kind === 'function' || (one.kind === 'const' && /^(?:ArrowFunctionExpression|FunctionExpression)$/.test(bare(one.by.init)?.type ?? ''))
  return fnLike ? { file: at.file, name } : undefined
}

/** Whether a callee is proven to be the function `fn` of the file `file` (functionAt). */
const isFunction = (callee: N | undefined, fn: string, file: string, at: KeyContext): boolean => {
  const found = functionAt(callee, at)
  return found !== undefined && found.name === fn && found.file === file
}

/** Whether the object a copy reads is what its hold says, by its root's ONE binding in the function: a parameter of the function
 *  itself that is never set again (`from: 'parameter'`), or `const root = <fn>(...)`, `fn` proven by its one binding in the program
 *  to be the function of that name in the file the hold names. */
function copiedAsHeld(object: N, from: Extract<Held, { copies: string }>['from'], at: KeyContext): boolean {
  const root = rootName(object)
  const bindings = root === undefined ? [] : bindingsIn(at.fn, root)
  if (bindings.length !== 1) return false
  const one = bindings[0]
  if (from === 'parameter') return one.kind === 'parameter' && one.by === at.fn && !setAgain(at.fn, root as string)
  const init = one.kind === 'const' && one.by.type === 'VariableDeclarator' && one.by.id?.type === 'Identifier' ? bare(one.by.init) : undefined
  return init?.type === 'CallExpression' && isFunction(init.callee, from.fn, from.file, at)
}

/** What a key held by hand stands for at THIS write (`keyNode`, the key as the write holds it), or nothing when the hold's condition
 *  does not hold here (Held says each condition). */
function heldAt(held: Held, keyNode: N, name: string, at: KeyContext): string[] | undefined {
  const bindings = bindingsIn(at.fn, name)
  if (bindings.length !== 1 || bindings[0].kind !== 'const') return undefined
  const one = bindings[0]
  const parents = parentsIn(at.fn)
  if ('copies' in held) {
    const loop = one.loop
    if (loop?.type !== 'ForOfStatement' || !sitsIn(keyNode, loop.body, parents)) return undefined
    const id = one.by.id as N
    const call = bare(loop.right)
    const over = call?.type === 'CallExpression' ? writtenAs(call.callee) : ''
    const keysOf = over === 'Object.keys' && id.type === 'Identifier'
    const firstOfEntries = over === 'Object.entries' && id.type === 'ArrayPattern' && id.elements?.[0]?.type === 'Identifier' && id.elements[0].name === name
    if (!(keysOf || firstOfEntries) || call?.arguments?.length !== 1 || writtenAs(call.arguments[0]) !== held.copies) return undefined
    return copiedAsHeld(call.arguments[0], held.from, at) ? [] : undefined
  }
  if (one.loop !== undefined || one.by.type !== 'VariableDeclarator' || one.by.id?.type !== 'Identifier' || !sitsIn(keyNode, one.scope, parents)) return undefined
  const init = bare(one.by.init)
  if ('name' in held) return init !== undefined && sameShape(init, held.boundTo) ? [held.name] : undefined
  return init?.type === 'CallExpression' && isFunction(init.callee, held.madeBy, held.from, at) ? [held.family] : undefined
}

/** What the one reader knows of the function it reads: its node and name, the text of a constant a key names, the program and file
 *  it is in (for what a hold must prove there), and the call list of the start it is on (the functions an environment may be
 *  handed to). */
interface KeyContext {
  readonly fn: N
  readonly fnName: string
  readonly constant: (name: string) => string | undefined
  readonly program?: N
  readonly file?: string
  readonly calls?: ReadonlyArray<{ readonly file: string; readonly fn: string }>
}

/** What a computed key of a write onto an environment (`x[key] = ...`, `{ [key]: ... }`, a setter's name argument) stands for, the
 *  one reader's step for a key: a string gives its text; a number its text; a template its text, or with holes a family (its text
 *  before the first hole and a star); a constant (of the file, of a file it imports it from, or given) its text, where no binding in
 *  the function or around it shadows it (every binding of the name in the program is a top-level const or an import); a key held by
 *  hand (KEYS_HELD) what it holds, where its condition holds at this write (heldAt). Every other key is a name the reader cannot
 *  read, and is reported as one, `<unreadable x[key]>`, which reaches scan B's findings like any variable the list does not name. */
function computedKeyNames(keyNode: N, object: N | undefined, at: KeyContext): string[] {
  const key = bare(keyNode) as N
  const unreadable = [`<unreadable ${writtenAs(object)}[${writtenAs(key)}]>`]
  if (key.type === 'NumericLiteral') return [String(key.value)]
  if (key.type === 'StringLiteral') return key.value === '' ? unreadable : [key.value as string]
  if (key.type === 'TemplateLiteral') {
    const head = (key.quasis[0]?.value.cooked ?? '') as string
    if (key.expressions.length === 0) return head === '' ? unreadable : [head]
    return /^[A-Za-z_][A-Za-z0-9_]*_$/.test(head) ? [`${head}*`] : unreadable
  }
  if (key.type !== 'Identifier') return unreadable
  const text = at.constant(key.name as string)
  if (text !== undefined && bindingsIn(at.program ?? at.fn, key.name as string).every((b) => (b.kind === 'const' || b.kind === 'import') && b.scope === at.program)) return text === '' ? unreadable : [text]
  const held = KEYS_HELD[`${at.fnName}:${key.name as string}`]
  return (held === undefined ? undefined : heldAt(held, keyNode, key.name as string, at)) ?? unreadable
}

/** A setter of a program: the place of the key it is handed and of the object it writes, and whether it is proven to write that key
 *  and no other: the key's parameter is its one binding there and is never set again, the function has no other write (no member
 *  written another way, no object literal), and the allow-list proves every use of its object and its key (handedOn, strictly: no
 *  call but one that reads, no copy, no hand-off, so neither Object.assign, Reflect.set, Object.defineProperty nor another setter). */
interface Setter { readonly key: number; readonly object: number; readonly clean: boolean }

/** The setters of a program, the one reader's step for a call: each top-level function that writes onto an object a key it is handed
 *  (`function setOwned(env, name, value) { env[name] = value }`). A call of a clean one, proven by its one binding in the program,
 *  writes the key its caller hands it, which is read at the call like any computed key; a call of one that is not clean or not
 *  proven is reported, `<unreadable setter()>`. */
function settersOf(program: N | undefined): Readonly<Record<string, Setter>> {
  const out: Record<string, Setter> = {}
  for (const [setterName, fn] of topLevelFunctionsOf(program)) {
    const params = (fn.params as N[]).map((p) => (p.type === 'Identifier' ? (p.name as string) : ''))
    let found: { key: number; object: number } | undefined
    let others = 0
    walk(fn, (n) => {
      const target = writeTarget(n)
      for (const m of target === undefined ? [] : membersWritten(target)) {
        const key = m.computed === true ? bare(m.property) : undefined
        const at = key?.type === 'Identifier' ? params.indexOf(key.name as string) : -1
        if (at >= 0 && (found === undefined || found.key === at)) found = { key: at, object: params.indexOf(rootName(m.object) ?? '') }
        else others++
      }
      if (n.type === 'ObjectExpression') others++
    })
    if (found === undefined) continue
    const keyParam = params[found.key]
    const own: KeyContext = { fn, fnName: setterName, constant: () => undefined, program }
    const objectParam = found.object >= 0 ? (fn.params as N[])[found.object] : undefined
    const unproven = handedOn(own, {}, {}, { objects: objectParam === undefined ? [] : [objectParam], keys: [(fn.params as N[])[found.key]] }).findings
    out[setterName] = { ...found, clean: others === 0 && unproven.length === 0 && bindingsIn(fn, keyParam).length === 1 && !setAgain(fn, keyParam) }
  }
  return out
}

/** The calls of Object and Reflect that read an object and change nothing. */
const READS_AN_OBJECT = /^(?:Object\.(?:keys|values|entries|hasOwn|getOwnPropertyNames|getOwnPropertyDescriptors?|getPrototypeOf|isFrozen|isSealed|isExtensible)|Reflect\.(?:has|ownKeys|get|getOwnPropertyDescriptor|getPrototypeOf|isExtensible))$/

/** The identifier a member chain starts from (`direct` of `direct.env`), or none. */
const rootOf = (node: N | null | undefined): N | undefined => {
  const n = bare(node)
  return n?.type === 'Identifier' ? n : n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression' ? rootOf(n.object) : undefined
}

/** The call of Object or Reflect a callee is (`Object.assign`), where Object or Reflect is the global one (bound nowhere in the program
 *  read); none for any other callee. */
function globalObjectCall(callee: N | undefined, at: KeyContext): string | undefined {
  const c = bare(callee)
  if (c?.type !== 'MemberExpression' || c.computed === true || bare(c.object)?.type !== 'Identifier') return undefined
  const text = writtenAs(c)
  return /^(?:Object|Reflect)\./.test(text) && bindingOf(bare(c.object) as N, at) === undefined ? text : undefined
}

/** A function of the read function's own that a callee is: its ONE binding in the function is a function declared in it, or a const
 *  that holds an arrow or a function expression, never set again. Its node, whose parameters carry what it is handed; or none. */
function ownFunctionAt(callee: N | undefined, at: KeyContext): N | undefined {
  const id = bare(callee)
  if (id?.type !== 'Identifier') return undefined
  const b = bindingOf(id, at)
  if (b === undefined || !sitsIn(b.id, at.fn, parentsIn(at.program ?? at.fn)) || bindingsIn(at.fn, id.name as string).length !== 1 || setAgain(at.fn, id.name as string)) return undefined
  if (b.kind === 'function' && b.by.type === 'FunctionDeclaration') return b.by
  const init = b.kind === 'const' && b.loop === undefined && b.by.type === 'VariableDeclarator' && b.by.id?.type === 'Identifier' ? bare(b.by.init) : undefined
  return init !== undefined && /^(?:ArrowFunctionExpression|FunctionExpression)$/.test(init.type) ? init : undefined
}

/** Whether a call is one CALLS_HELD holds HERE: held for this function and this callee's text, standing for a function of the start's
 *  call list, and its callee's root has ONE binding in the function, a const or a parameter of the function itself, never set again. */
function heldCallAt(call: N, at: KeyContext): boolean {
  const held = CALLS_HELD[`${at.fnName}:${writtenAs(call.callee)}`]
  const root = rootOf(call.callee)
  if (held === undefined || root === undefined || !(at.calls ?? []).some((row) => row.fn === held.is)) return false
  const bindings = bindingsIn(at.fn, root.name as string)
  if (bindings.length !== 1) return false
  const one = bindings[0]
  return ((one.kind === 'parameter' && one.by === at.fn) || (one.kind === 'const' && one.loop === undefined)) && !setAgain(at.fn, root.name as string)
}

/** Whether a call's function is proven to be one on the start's call list (by its one binding in the program, functionAt). */
function onTheCallList(callee: N | undefined, at: KeyContext): boolean {
  const found = functionAt(callee, at)
  return found !== undefined && (at.calls ?? []).some((row) => row.fn === found.name && row.file === found.file)
}

/** The part of what an environment is made of or given that the reader cannot prove, or none: a call of a function that is neither on
 *  the start's call list, nor the function's own, nor held, nor a read of Object, nor an Object.assign of what is proven; an object
 *  made by `new`, a tagged template, a yield. A literal is read where it stands (its keys, when it is an environment); a variable, a
 *  member or a value brings the names it has, which are set where it is built. */
function unprovenSource(e: N | null | undefined, at: KeyContext): N | undefined {
  const v = bare(e)
  if (v === undefined) return undefined
  if (v.type === 'ConditionalExpression') return unprovenSource(v.consequent, at) ?? unprovenSource(v.alternate, at)
  if (v.type === 'LogicalExpression') return unprovenSource(v.left, at) ?? unprovenSource(v.right, at)
  if (v.type === 'SequenceExpression') return unprovenSource((v.expressions as N[])[(v.expressions as N[]).length - 1], at)
  if (v.type === 'AwaitExpression' || v.type === 'ParenthesizedExpression') return unprovenSource(v.argument ?? v.expression, at)
  if (v.type === 'CallExpression' || v.type === 'OptionalCallExpression') {
    const global = globalObjectCall(v.callee, at)
    if (global === 'Object.assign') { for (const a of v.arguments as N[]) { const u = unprovenSource(a.type === 'SpreadElement' ? a.argument : a, at); if (u !== undefined) return u } return undefined }
    if (global !== undefined && READS_AN_OBJECT.test(global)) return undefined
    return onTheCallList(v.callee, at) || ownFunctionAt(v.callee, at) !== undefined || heldCallAt(v, at) ? undefined : v
  }
  return /^(?:NewExpression|TaggedTemplateExpression|YieldExpression|ImportExpression|ClassExpression)$/.test(v.type) ? v : undefined
}

/** What passes a value on unchanged (a type said of it, parentheses, a branch of `?:`, a side of `&&`, `||` or `??`, the last of a
 *  sequence, `await`): the node a value reaches through them, and that node's parent. */
function reached(node: N, parents: Map<N, N | null>): { node: N; parent: N | null } {
  let at = node
  for (;;) {
    const p = parents.get(at) ?? null
    if (p === null) return { node: at, parent: null }
    const passes = /^(?:TSAsExpression|TSNonNullExpression|TSSatisfiesExpression|TSTypeAssertion|ParenthesizedExpression|AwaitExpression|LogicalExpression)$/.test(p.type) ||
      (p.type === 'ConditionalExpression' && p.test !== at) || (p.type === 'SequenceExpression' && (p.expressions as N[])[(p.expressions as N[]).length - 1] === at)
    if (!passes) return { node: at, parent: p }
    at = p
  }
}

/** Where a value is only read: a test, a comparison, a text, a statement of its own, the object iterated. */
const A_READ = /^(?:IfStatement|WhileStatement|DoWhileStatement|ForStatement|SwitchStatement|SwitchCase|BinaryExpression|UnaryExpression|TemplateLiteral|ExpressionStatement|TSTypeQuery|SequenceExpression|ConditionalExpression|ThrowStatement)$/

/** What the allow-list found in a function: each use it cannot prove, by name and line, and the literals it made environments. */
interface HandedOn { readonly findings: string[]; readonly environments: ReadonlySet<N> }

/**
 * THE ALLOW-LIST, the one reader's step for what a function hands on. The ENVIRONMENTS of the function read are the bindings of it that
 * an environment is in: the object a member write sets (but for a record its row names), the object a setter, Object or Reflect is
 * handed (but a read of it), a binding named as an environment (`env`, `spawnEnv`; a name in capitals, `AGENTS_ENV`, is the constant
 * of a key), one made `{}` or an environment literal, and what
 * one of them is handed on to (an alias, a field of a literal it is put in, a parameter of the function's own it is handed to). Every
 * use of one of these, once counted, is one of the forms below, or a finding of its own, `<unreadable name in where at line N>`. What is
 * not counted is not read, and four ways to miss one are the named limits of the one reader in ADR-067: a source of Object.assign or a
 * spread into an environment literal that is a variable (counted only when its name ends in `env`; an array is not looked into), a
 * binding declared outside the function (track drops it, no finding), the variable of a for-of or for-in over an environment or over an
 * array that holds one (a read), and an Object or Reflect write onto a field (`direct.env`: only the root is counted, and the field is
 * read as a member). The forms:
 *  - a member of it read or written (not a method called on it), `delete`, a test, a comparison, a text, iterated, a key;
 *  - a spread into a literal; handed back (by the function read, or by a function of its own at a call the same check proves);
 *  - an argument of a read of Object or Reflect (Object.keys), the target of Object.assign (each source proven, unprovenSource), or a
 *    call of a setter (the setter step proves it), of a function on the start's call list (by its one binding in the program), of a
 *    function of its own (its parameter then carries it), or a call CALLS_HELD holds;
 *  - the value of a declarator, an assignment or a default (which then carries it), or of a member written (which is read);
 *  - set again.
 * What a counted environment binding is made of or set to is proven by unprovenSource; a literal it is made of, when the binding is written
 * as one, is an environment (its keys are read). A key held by hand (KEYS_HELD) is used only as a key, read, compared or tested, or
 * handed to a setter. A setter's own object and key are read strictly (`strict`): no call but a read, no copy, no hand-off.
 */
function handedOn(at: KeyContext, setters: Readonly<Record<string, Setter>>, records: Readonly<Record<string, string>>, strict?: { objects: N[]; keys: N[] }): HandedOn {
  const root = at.program ?? at.fn
  const parents = parentsIn(root)
  const declared = declaredIn(root)
  const local = (b: Binding): boolean => sitsIn(b.id, at.fn, parents)
  const bindingAt = (id: N): Binding | undefined => (declared.has(id) ? bindingsIn(root, id.name as string).find((b) => b.id === id) : bindingOf(id, at))
  const tracked = new Set<Binding>()
  const written = new Set<Binding>()
  const keys = new Set<Binding>()
  const findings = new Set<string>()
  const environments = new Set<N>()
  let changed = true
  const track = (pattern: N | null | undefined, isWritten = false): void => {
    for (const id of namesBound(bare(pattern))) {
      const b = bindingAt(id)
      if (b === undefined || !local(b)) continue
      if (!tracked.has(b)) { tracked.add(b); changed = true }
      if (isWritten) written.add(b)
    }
  }
  const lineOf = (n: N): number => (n.loc?.start?.line as number | undefined) ?? 0
  if (strict !== undefined) {
    for (const p of strict.objects) track(p, true)
    for (const p of strict.keys) for (const id of namesBound(p)) { const b = bindingAt(id); if (b !== undefined) keys.add(b) }
  } else {
    walk(at.fn, (n) => {
      const target = writeTarget(n)
      for (const m of target === undefined ? [] : membersWritten(target)) if (!Object.hasOwn(records, writtenAs(m))) track(rootOf(m.object), true)
      if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') {
        const global = globalObjectCall(n.callee, at)
        const first = (n.arguments as N[])[0]
        if (global !== undefined && !READS_AN_OBJECT.test(global) && first !== undefined) {
          const r = rootOf(first.type === 'SpreadElement' ? first.argument : first)
          const b = r === undefined ? undefined : bindingAt(r)
          if (b !== undefined && local(b)) track(r, true)
          else if (global !== 'Object.assign' && namesAnEnvironment(first)) findings.add(`<unreadable ${writtenAs(first)} in ${writtenAs(n)} at line ${lineOf(first)}>`)
        }
        const setter = bare(n.callee)?.type === 'Identifier' && Object.hasOwn(setters, bare(n.callee)?.name as string) ? setters[bare(n.callee)?.name as string] : undefined
        if (setter !== undefined && setter.object >= 0) track(rootOf((n.arguments as N[])[setter.object]), true)
      }
      if (n.type === 'VariableDeclarator' && bare(n.init)?.type === 'ObjectExpression') {
        const init = bare(n.init) as N
        if ((init.properties as N[]).length === 0 || isEnvironmentLiteral(init, n, environments)) track(n.id, true)
      }
    })
    for (const [name, list] of bindingIndex(root)) {
      if (/env$/i.test(name) && !/^[A-Z0-9_]+$/.test(name)) for (const b of list) if (local(b) && /^(?:const|let|var|parameter|catch)$/.test(b.kind) && !/Function/.test(bare(b.by.type === 'VariableDeclarator' ? b.by.init : null)?.type ?? '')) track(b.id)
      if (KEYS_HELD[`${at.fnName}:${name}`] !== undefined) for (const b of list) if (local(b)) keys.add(b)
    }
  }
  const isReference = (n: N, p: N | null): boolean => {
    if (declared.has(n) || p === null) return !declared.has(n)
    if ((p.type === 'MemberExpression' || p.type === 'OptionalMemberExpression') && p.property === n && p.computed !== true) return false
    if (/^(?:ObjectProperty|ObjectMethod|ClassProperty|ClassMethod|ClassPrivateProperty|TSPropertySignature|TSMethodSignature|TSEnumMember)$/.test(p.type) && p.key === n && p.computed !== true) return false
    return !/^(?:LabeledStatement|BreakStatement|ContinueStatement|ImportSpecifier|ImportDefaultSpecifier|ImportNamespaceSpecifier|ExportSpecifier|TSQualifiedName|TSTypeReference|TSExpressionWithTypeArguments|TSInterfaceHeritage)$/.test(p.type)
  }
  /** A use of a key held by hand: a key, read, compared or tested, a method of the key's text, or handed to a setter; set again. */
  const keyUse = (ref: N): void => {
    const { node: v, parent: p } = reached(ref, parents)
    const bad = (where: string): void => { findings.add(`<unreadable ${ref.name as string} in ${where} at line ${lineOf(ref)}>`) }
    if (p === null || A_READ.test(p.type) || p.type === 'UpdateExpression') return
    if (p.type === 'MemberExpression' || p.type === 'OptionalMemberExpression') return
    if (p.type === 'ObjectProperty' && p.computed === true && p.key === v) return
    if (p.type === 'AssignmentExpression' && p.left === v) return
    if (p.type === 'CallExpression' && p.callee !== v) {
      const global = globalObjectCall(p.callee, at)
      if (global !== undefined && READS_AN_OBJECT.test(global)) return
      if (strict === undefined && bare(p.callee)?.type === 'Identifier' && Object.hasOwn(setters, bare(p.callee)?.name as string)) return
    }
    bad(writtenAs(p))
  }
  /** Where a function of the read function's own hands a value back: each call of it, at its own place; any other use of it is a finding. */
  const handedBackBy = (fn: N, name: string, line: number): void => {
    if (fn === at.fn) return
    const holder = parents.get(fn) ?? null
    const id = fn.type === 'FunctionDeclaration' ? fn.id : holder?.type === 'VariableDeclarator' && holder.init === fn ? holder.id : undefined
    const b = id?.type === 'Identifier' ? bindingAt(id) : undefined
    if (strict !== undefined || b === undefined || ownFunctionAt(id, at) === undefined) {
      const call = holder !== null && /^(?:CallExpression|OptionalCallExpression|NewExpression)$/.test(holder.type) ? holder : fn
      findings.add(`<unreadable ${name} in ${writtenAs(call)} at line ${line}>`)
      return
    }
    walk(at.fn, (n, p) => {
      if (n.type !== 'Identifier' || n.name !== b.id.name || !isReference(n, p) || bindingOf(n, at) !== b) return
      if ((p?.type === 'CallExpression' || p?.type === 'OptionalCallExpression') && p.callee === n) envUse(p, name, line)
      else findings.add(`<unreadable ${name} in ${writtenAs(p ?? undefined)} at line ${line}>`)
    })
  }
  /** A value an environment is in, handed to a call as one of its arguments (`arg`). */
  const handedTo = (call: N, arg: N, name: string, line: number): void => {
    const bad = (): void => { findings.add(`<unreadable ${name} in ${writtenAs(call)} at line ${line}>`) }
    const global = globalObjectCall(call.callee, at)
    if (global !== undefined && READS_AN_OBJECT.test(global)) return
    if (strict !== undefined) return bad()
    if (global === 'Object.assign') {
      const target = bare((call.arguments as N[])[0])
      if (target === arg) return
      if (target?.type === 'ObjectExpression') return envUse(call, name, line)
      const r = rootOf(target)
      const b = r === undefined ? undefined : bindingAt(r)
      return b !== undefined && local(b) ? undefined : bad()
    }
    if (global !== undefined) return bad()
    const callee = bare(call.callee)
    if (callee?.type === 'Identifier' && Object.hasOwn(setters, callee.name as string)) return
    if (onTheCallList(call.callee, at) || heldCallAt(call, at)) return
    const own = ownFunctionAt(call.callee, at)
    if (own === undefined) return bad()
    const params = own.params as N[]
    const index = (call.arguments as N[]).indexOf(arg)
    if (index < 0 || arg.type === 'SpreadElement') { for (const p of params) track(p); return }
    const param = params[Math.min(index, params.length - 1)]
    if (param !== undefined && (index < params.length || param.type === 'RestElement')) track(param.type === 'AssignmentPattern' ? param.left : param)
  }
  /** A use of a value an environment is in (`node`: the reference, or the literal or call it is in, at its own place). */
  function envUse(node: N, name: string, line: number): void {
    const { node: v, parent: p } = reached(node, parents)
    const bad = (where: string): void => { findings.add(`<unreadable ${name} in ${where} at line ${line}>`) }
    if (p === null || A_READ.test(p.type) || p.type === 'UpdateExpression') return
    if (p.type === 'MemberExpression' || p.type === 'OptionalMemberExpression') {
      const above = parents.get(p) ?? null
      if (p.object === v && (above?.type === 'CallExpression' || above?.type === 'OptionalCallExpression') && above.callee === p) return bad(writtenAs(above))
      return
    }
    if (p.type === 'SpreadElement') {
      const holder = parents.get(p) ?? null
      if (holder?.type === 'ObjectExpression' || holder?.type === 'ArrayExpression') return
      if (holder !== null && (holder.type === 'CallExpression' || holder.type === 'OptionalCallExpression')) return handedTo(holder, p, name, line)
      return bad(writtenAs(holder ?? undefined))
    }
    if (p.type === 'CallExpression' || p.type === 'OptionalCallExpression') return p.callee === v ? bad(writtenAs(p)) : handedTo(p, v, name, line)
    if (p.type === 'ObjectProperty') {
      if (p.computed === true && p.key === v) return
      const holder = parents.get(p) ?? null
      if (holder?.type === 'ObjectPattern') return
      if (strict === undefined && holder?.type === 'ObjectExpression') return envUse(holder, name, line)
      if (holder?.type === 'ObjectExpression' && (parents.get(holder) ?? null)?.type === 'ReturnStatement') return
      return bad(writtenAs(holder ?? undefined))
    }
    if (p.type === 'ArrayExpression') return strict === undefined ? envUse(p, name, line) : bad('ArrayExpression')
    if (p.type === 'ArrayPattern' || p.type === 'RestElement') return
    if (p.type === 'AssignmentPattern') { if (p.left === v) return; return strict === undefined ? track(p.left) : bad('a default') }
    if (p.type === 'ReturnStatement' || (p.type === 'ArrowFunctionExpression' && p.body === v)) {
      let fn: N | null = p
      while (fn !== null && !FUNCTION_NODE.test(fn.type)) fn = parents.get(fn) ?? null
      return fn === null || fn === at.fn ? undefined : handedBackBy(fn, name, line)
    }
    if (p.type === 'VariableDeclarator') return strict === undefined ? track(p.id) : bad(`const ${writtenAs(p.id)}`)
    if (p.type === 'AssignmentExpression') {
      if (p.left === v) return
      const left = bare(p.left)
      if (left?.type === 'MemberExpression' || left?.type === 'OptionalMemberExpression') return
      return strict === undefined ? track(left) : bad(writtenAs(left))
    }
    if (p.type === 'ForOfStatement' || p.type === 'ForInStatement') return
    bad(writtenAs(p))
  }
  while (changed) {
    changed = false
    walk(at.fn, (n, p) => {
      if (n.type !== 'Identifier' || !isReference(n, p)) return
      const b = bindingOf(n, at)
      if (b === undefined) return
      if (keys.has(b)) keyUse(n)
      if (tracked.has(b)) envUse(n, n.name as string, lineOf(n))
    })
  }
  if (strict === undefined) {
    for (const b of tracked) {
      const sources: N[] = []
      if (b.by.type === 'VariableDeclarator' && b.loop === undefined && b.by.init != null) sources.push(b.by.init)
      walk(b.by.type === 'VariableDeclarator' ? b.by.id : b.by, (n) => { if (n.type === 'AssignmentPattern' && namesBound(n.left).includes(b.id)) sources.push(n.right) })
      walk(at.fn, (n) => {
        if (n.type !== 'AssignmentExpression') return
        if (namesBound(bare(n.left)).some((id) => !declared.has(id) && bindingOf(id, at) === b)) sources.push(n.right)
      })
      for (const s of sources) {
        const u = unprovenSource(s, at)
        if (u !== undefined) findings.add(`<unreadable ${writtenAs(u)} in ${b.id.name as string} at line ${lineOf(u)}>`)
        if (written.has(b)) for (const literal of literalsOf(s)) environments.add(literal)
      }
    }
    walk(at.fn, (n, p) => {
      if ((n.type === 'CallExpression' || n.type === 'OptionalCallExpression') && globalObjectCall(n.callee, at) === 'Object.assign') {
        for (const a of (n.arguments as N[]).slice(1)) { const u = unprovenSource(a.type === 'SpreadElement' ? a.argument : a, at); if (u !== undefined) findings.add(`<unreadable ${writtenAs(u)} in Object.assign() at line ${lineOf(u)}>`) }
      }
      if (n.type === 'ObjectExpression' && (environments.has(n) || isEnvironmentLiteral(n, p, environments))) {
        for (const s of n.properties as N[]) {
          const u = s.type === 'SpreadElement' ? unprovenSource(s.argument, at) : undefined
          if (u !== undefined) findings.add(`<unreadable ...${writtenAs(u)} at line ${lineOf(u)}>`)
        }
      }
    })
  }
  return { findings: [...findings], environments }
}

/** The object literals a value an environment is made of is, through `?:`, `&&`, `||`, `??` and what is said of its type. */
function literalsOf(e: N | null | undefined): N[] {
  const v = bare(e)
  if (v === undefined) return []
  if (v.type === 'ObjectExpression') return [v]
  if (v.type === 'ConditionalExpression') return [...literalsOf(v.consequent), ...literalsOf(v.alternate)]
  if (v.type === 'LogicalExpression') return [...literalsOf(v.left), ...literalsOf(v.right)]
  return []
}

/** Whether an object literal is an environment, the one reader's step for a literal: the allow-list made it one (what a binding written
 *  as an environment is made of or set to), it has a computed key or a key spelled as a variable (a property or a method), it spreads
 *  an object written as an environment, or it stands where an environment goes (the value of a name or a field written as one, or a
 *  later argument of `Object.assign` onto one). The other literals of a start are the options of a call. */
function isEnvironmentLiteral(n: N, parent: N | null, made: ReadonlySet<N> = new Set()): boolean {
  if (made.has(n)) return true
  for (const p of n.properties as N[]) {
    if (p.type === 'SpreadElement' && namesAnEnvironment(p.argument)) return true
    if ((p.type === 'ObjectProperty' || p.type === 'ObjectMethod') && (p.computed === true || spelledAsVariable(keyName(p.key) ?? ''))) return true
  }
  if (parent?.type === 'VariableDeclarator') return parent.init === n && namesAnEnvironment(parent.id)
  if (parent?.type === 'AssignmentExpression') return parent.right === n && namesAnEnvironment(parent.left)
  if (parent?.type === 'ObjectProperty') return parent.value === n && parent.computed !== true && namesAnEnvironment(parent.key)
  if (parent?.type === 'CallExpression') return writtenAs(parent.callee) === 'Object.assign' && (parent.arguments as N[]).indexOf(n) > 0 && namesAnEnvironment(parent.arguments[0])
  return false
}

/** How a function is read by the one reader. */
export interface Reading {
  /** Texts of constants a key may name, beside the program's own (which win) and the ones its file imports. */
  readonly constants?: Readonly<Record<string, string>>
  /** The program the function is in: its own constants and its setters. */
  readonly program?: N
  /** The program's file in the repository: the constants it imports from other files of the repository. */
  readonly file?: string
  /** The function's name as its file gives it (a `const f = () => ...` has none of its own): the name a hold is keyed by. */
  readonly name?: string
  /** The launch's own records the function writes beside its environment (the finish), by the exact text of the write (`run.logSup`)
   *  and why it sets no variable: a write of exactly that text, whose root no environment gives (recordAt), is not read; a record the
   *  function no longer writes is a finding, `<record x.y is not written>`. Every other write is read. */
  readonly records?: Readonly<Record<string, string>>
  /** The start's call list: the functions an environment may be handed to (handedOn), each proven by its one binding in the program. */
  readonly calls?: readonly CallRow[]
}

/**
 * THE ONE READER: the names of the variables a function sets, however it spells them. It FAILS CLOSED: whatever it cannot prove at the
 * write is a finding of its own, never left out. What it reads: every member a write sets (an assignment, also through a pattern,
 * `++`, the target of a for-in or for-of): `x.NAME` as its name, `x[key]` through computedKeyNames, a private field as unreadable; a call
 * of a setter of its program (settersOf: its name argument, read as a key, where the setter is proven clean and the callee is proven
 * by its one binding in the program to be that setter; a setter named in any other way is reported, `<unreadable setter>`); and the
 * keys of an object literal that is an environment (isEnvironmentLiteral), a property or a method, a number or a name as its text. A
 * name of any case and any length counts. Every object a function writes is taken for an environment (in the functions of a start each
 * one is), so a write onto another object is a finding a person reads, but for the records the reading names (the finish's), each
 * proven at its write. It reads by an ALLOW-LIST (handedOn): every use of an environment it has counted, and of a key held by hand, is
 * one of the forms it proves, or a finding of its own by name and line, so a write it has no step for (Reflect.set or
 * Object.defineProperty onto a binding of the function, an environment handed to a function that is not proven) is reported.
 * What it cannot see: a key of a literal that is no environment by its signs, whose name starts with a lower-case letter and has no
 * underscore, where no binding written as an environment is made of it (a `{ windir: x }` handed back with no sign: options look the
 * same); the names an object brings in by a spread or an `Object.assign` of a variable or a member (they are set where that object is
 * built, on the call list or inherited; a call that builds such a variable is proven only when its name ends in `env`); a write in a
 * function the call list names but does not read (`no`, with its reason); and, by ADR-067's named limits of this reader, a binding
 * declared outside the function that is set to an environment, the variable of a for-of or for-in over an environment (or an array
 * that holds one), and an Object or Reflect write onto a field environment (`direct.env`).
 */
export function variablesSetBy(fn: N, reading: Reading = {}): string[] {
  const names = new Set<string>()
  const own = reading.program === undefined ? {} : stringConstantsOf(reading.program)
  const at: KeyContext = {
    fn,
    fnName: reading.name ?? (fn.id?.name as string | undefined) ?? (fn.key === undefined ? undefined : keyName(fn.key)) ?? '<anonymous>',
    constant: (name) => own[name] ?? reading.constants?.[name] ?? (reading.program !== undefined && reading.file !== undefined ? importedConstant(reading.program, reading.file, name) : undefined),
    program: reading.program,
    file: reading.file,
    calls: reading.calls,
  }
  const setters = settersOf(reading.program)
  const records = reading.records ?? {}
  const recordsWritten = new Set<string>()
  const handed = handedOn(at, setters, records)
  walk(fn, (n, parent) => {
    const target = writeTarget(n)
    for (const member of target === undefined ? [] : membersWritten(target)) {
      const p = member.property as N
      if (member.computed === true) { for (const name of computedKeyNames(p, member.object, at)) names.add(name); continue }
      const text = writtenAs(member)
      if (Object.hasOwn(records, text)) { recordsWritten.add(text); if (recordAt(member, at)) continue }
      names.add(p.type === 'Identifier' ? (p.name as string) : `<unreadable ${text}>`)
    }
    if (n.type === 'Identifier' && Object.hasOwn(setters, n.name as string)) {
      const name = n.name as string
      const called = parent?.type === 'CallExpression' && parent.callee === n
      const notAReference = (parent?.type === 'MemberExpression' || parent?.type === 'OptionalMemberExpression') && parent.property === n && parent.computed !== true
      const aKey = (parent?.type === 'ObjectProperty' || parent?.type === 'ObjectMethod') && parent.key === n && parent.computed !== true && parent.value !== n
      const aBinding = bindingsIn(fn, name).some((b) => b.id === n)
      if (called) {
        const setter = setters[name]
        const key = parent.arguments[setter.key] as N | undefined
        const callee = functionAt(n, at)
        const proven = setter.clean && callee !== undefined && callee.name === name && callee.file === at.file && key !== undefined && key.type !== 'SpreadElement'
        for (const set of proven ? computedKeyNames(key, parent.arguments[setter.object], at) : [`<unreadable ${name}()>`]) names.add(set)
      } else if (!notAReference && !aKey && !aBinding) names.add(`<unreadable ${name}>`)
    }
    if (n.type === 'ObjectExpression' && isEnvironmentLiteral(n, parent, handed.environments)) {
      for (const p of n.properties as N[]) if (p.type === 'ObjectProperty' || p.type === 'ObjectMethod') for (const name of literalKeyNames(p, at)) names.add(name)
    }
  })
  for (const text of Object.keys(records)) if (!recordsWritten.has(text)) names.add(`<record ${text} is not written>`)
  for (const finding of handed.findings) names.add(finding)
  return [...names]
}

/** The variables a package's own start function sets on the environment it spawns with, read by the one reader. `fnName` is the
 *  function of `program` that the package's local launch group names as its start; a key that names a constant is read through the
 *  program's own constants and `others` (the constants of the files it imports them from); `file`, the program's place in the
 *  repository, resolves what it imports; `calls`, the start's call list, the functions its environment may be handed to. */
export function ownLaunchNamesOf(program: N, fnName: string, others: Readonly<Record<string, string>> = {}, file?: string, calls?: readonly CallRow[]): string[] {
  return variablesSetBy(functionNamed(program, fnName), { program, constants: others, file, name: fnName, calls }).sort()
}

// ---- The call list of each local start ---------------------------------------------------------------------------------------

/** One function a local start passes its environment through, from pty-manager's spawnPtyResolved down to the spawn: read by the one
 *  reader (`all`: every object it writes is an environment, but for the launch's own `records` the row names, each by the exact text
 *  of its write and why it sets no variable), or not (`no`), with the reason a reviewer can check in its code. The test holds that
 *  every function named here is still in its file. */
export type CallRow =
  | { readonly file: string; readonly fn: string; readonly read: 'all'; readonly records?: Readonly<Record<string, string>> }
  | { readonly file: string; readonly fn: string; readonly read: 'no'; readonly why: string }


/** The functions of the Claude Code package's account-home.ts that make up the local launch of an account: withProfileHome
 *  composes it through the other three (the home and the stores it moves, the base it starts from, the git and npm files it
 *  points back at). */
const ACCOUNT_LAUNCH_FUNCTIONS = ['withProfileHome', 'profileHomeLaunchBase', 'profileRealmSet', 'sharedConfigPins']

/** The spawn of a local session's PTY, the last step of both starts. */
const SPAWN_ROWS: readonly CallRow[] = [
  { file: SESSION_HELPER, fn: 'spawnAgentPty', read: 'no', why: 'it spawns with node-pty or through the local session helper\'s holder, which copies the environment it is handed and, on a Unix computer, sets PWD and TERM as node-pty does' },
]

/** Claude Code's local start, in its order: its package prepares it (the builder's environment, the account's launch, the finish),
 *  the manager hands what was prepared to the package's own start function, which is called last. A terminal tab's rows are on the
 *  list too: its environment is prepared by the same shared steps. */
export const CLAUDE_LOCAL_START: readonly CallRow[] = [
  { file: 'src/main/providers/claude/index.ts', fn: 'buildSpawnCommand', read: 'no', why: 'the package\'s method: it refuses a remote tab and hands the options to buildClaudeLocalSpawn, which is read; it writes nothing' },
  { file: CLAUDE_SPAWN, fn: 'buildClaudeLocalSpawn', read: 'all' },
  { file: TERMINAL_TAB, fn: 'buildTerminalShell', read: 'all' },
  { file: TERMINAL_TAB, fn: 'localShellEnv', read: 'all' },
  { file: TERMINAL_TAB, fn: 'localShellArgs', read: 'no', why: 'it gives the shell\'s login flag; it writes nothing' },
  { file: CLAUDE_SPAWN, fn: 'claudeProtectiveEnv', read: 'all' },
  { file: CLAUDE_SPAWN, fn: 'claudeTerminalTabEnv', read: 'no', why: 'it hands back what claudeProtectiveEnv (read) gives for the settings; it writes nothing itself' },
  { file: 'src/main/providers/core/spawn-part.ts', fn: 'terminalTabEnvOf', read: 'no', why: 'start-preparation hands it to the shell of a terminal tab: it merges the terminalTabEnv of each registered package (today only Claude Code\'s, the next row) and writes no name of its own; a package that adds terminalTabEnv adds its row here' },
  { file: 'src/main/providers/claude/index.ts', fn: 'terminalTabEnv', read: 'no', why: 'Claude Code\'s package method: it hands back claudeTerminalTabEnv, which gives claudeProtectiveEnv\'s names (read); it writes nothing' },
  { file: 'src/main/providers/core/spawn-part.ts', fn: 'terminalTabKeepsOf', read: 'no', why: 'it asks each registered package for the words an elevated tab keeps through sudo (the next row); it writes no environment' },
  { file: 'src/main/providers/claude/index.ts', fn: 'terminalTabKeeps', read: 'no', why: 'Claude Code\'s package method: it hands back elevatedKeptVariables (read as words); it writes no environment' },
  { file: CLAUDE_SPAWN, fn: 'withAskModPluginDir', read: 'all' },
  { file: WINDOWS_PROGRAMS, fn: 'withFullyQualifiedProgramLookup', read: 'all' },
  { file: WINDOWS_PROGRAMS, fn: 'withoutCurrentFolderLookup', read: 'all' },
  { file: CLAUDE_SPAWN, fn: 'elevatedKeptVariables', read: 'no', why: 'it reads five names of the environment and gives NAME=value words for sudo to run; it writes no environment' },
  { file: 'src/main/providers/account-start.ts', fn: 'withAccountHome', read: 'no', why: 'it asks the package that keeps the home and hands it the environment, the home and the context: its composition (withProfileHome, next rows) builds what comes back, and this function writes no name of its own' },
  ...ACCOUNT_LAUNCH_FUNCTIONS.map((fn): CallRow => ({ file: ACCOUNT_HOME, fn, read: 'all' })),
  { file: 'src/main/providers/core/registry.ts', fn: 'realmEnvForProvider', read: 'no', why: 'it hands the base and the patch withProfileHome builds (profileRealmSet\'s names, read) to applyRealmEnvPatch, with the package\'s ambient and owned names; it writes nothing' },
  { file: 'src/shared/providers/realm-env.ts', fn: 'applyRealmEnvPatch', read: 'no', why: 'it copies the base, takes the package\'s ambient authority variables away and sets the names of the patch it is handed, which are read where the patch is built' },
  {
    file: PTY_MANAGER, fn: 'spawnPtyResolved', read: 'all',
    records: {
      'input.launchPending': 'the run\'s held input (const input = run?.input): whether a write waits for the launch to finish',
      'input.pending.length': 'the run\'s held input: its buffered writes, emptied once they are replayed or dropped',
      'run.logSup': 'the run the session adopts (adoptRun): its logging supervisor, ended with the session',
      'failed.sessionEnded': 'the caller\'s mark (a parameter) that the start failed and its session ended',
    },
  },
  { file: CLAUDE_PREPARE, fn: 'prepareClaudeStart', read: 'all' },
  { file: START_PREPARATION, fn: 'prepareTerminalTab', read: 'all' },
  { file: START_PREPARATION, fn: 'accountHomeEnv', read: 'all' },
  { file: START_PREPARATION, fn: 'setStartFolders', read: 'all' },
  { file: CLAUDE_PREPARE, fn: 'askGitEnvironment', read: 'all' },
  { file: 'src/main/managed-launch-diagnostics.ts', fn: 'recordManagedLaunchPreflight', read: 'no', why: 'it records the launch\'s preflight for the managed-launch panel: it is handed the environment read-only (Readonly) and writes none' },
  { file: 'src/main/resume-picker-worktrees.ts', fn: 'pickerCandidateDirs', read: 'no', why: 'it lists the worktrees for the resume list with git, run with a copy of the environment it is handed (pickerGitEnv); the launch\'s own environment is not changed' },
  { file: 'src/main/providers/claude/local-launch.ts', fn: 'startClaudeLocalLaunch', read: 'all' },
  { file: CLAUDE_DIRECT, fn: 'claudeDirectStart', read: 'all' },
  { file: CLAUDE_DIRECT, fn: 'buildClaudeDirectLaunch', read: 'all' },
  { file: 'src/main/login-env.ts', fn: 'withProfileDifference', read: 'no', why: 'it sets the names the user\'s PowerShell profile changes, read from that profile at the launch: data and not code, so no list can name them; then withFullyQualifiedProgramLookup (read) again' },
  { file: CLAUDE_DIRECT, fn: 'claudeShellLine', read: 'no', why: 'it builds the line typed into the shell from the environment, which it reads, and writes no environment; the line names variables, and for the resume list sets CCC_CLAUDE_BIN in the shell on every system where the list runs; scan B finds that name where a direct start on Windows sets it (buildClaudeDirectLaunch, read)' },
  { file: CLAUDE_DIRECT, fn: 'claudeShellLineTextRoom', read: 'no', why: 'it measures the opening text\'s room on the same line, reading the environment; it writes none' },
  ...SPAWN_ROWS,
  { file: SESSION_HELPER, fn: 'spawnPlainPty', read: 'no', why: 'a terminal or sign-in tab\'s spawn, which starts no provider: node-pty or the holder, as spawnAgentPty, with the environment buildTerminalShell (read) gave' },
  { file: 'src/main/sessions/launch-bindings.ts', fn: 'takeOverKeptLaunch', read: 'no', why: 'it hands back a session that is held already, with the launch it was started with; it builds no environment' },
]

/** The names the functions of a call list that are read set, each read by the one reader with its own file's constants (and the
 *  files it imports them from) and setters. `load` gives a file's syntax tree (the repository's by default). */
export function namesSetAlong(rows: readonly CallRow[], load: (file: string) => N = programOf, calls: readonly CallRow[] = rows): string[] {
  const names = new Set<string>()
  for (const row of rows) {
    if (row.read === 'no') continue
    const program = load(row.file)
    for (const n of variablesSetBy(functionNamed(program, row.fn), { program, file: row.file, name: row.fn, records: row.records, calls })) names.add(n)
  }
  return [...names].sort()
}

/** Whether each function of a call list is still in its file, read or not: the names of the ones that are not (renamed or gone). */
export function callRowsMissing(rows: readonly CallRow[], load: (file: string) => N = programOf): string[] {
  return rows.flatMap((row) => { try { functionNamed(load(row.file), row.fn); return [] } catch { return [`${row.file} ${row.fn}`] } })
}

/** The functions that finish the environment Claude Code's builder returned, after it: the package's preparation and the two shared
 *  steps it takes (the account's home, the two folder variables). */
const FINISHING = ['prepareClaudeStart', 'accountHomeEnv', 'setStartFolders']

/** The variables Claude Code's local start is finished with, after its builder: the config folder for the resume list, the project
 *  gate's folders, the worktree the session designates, the git ceiling of an Ask session. A package with no preparation (Codex's)
 *  is not finished so. So scan B counts these on Claude Code's local side ONLY. A remote start is finished by the session helper's
 *  launch instead. */
export function localLaunchFinishNames(): string[] {
  const names = namesSetAlong(CLAUDE_LOCAL_START.filter((row) => FINISHING.includes(row.fn)), programOf, CLAUDE_LOCAL_START)
  if (names.length < 2) throw new Error('the local launch\'s finishing of the environment was not found')
  return names
}

/** The variables a local start of Claude Code is given to keep its account apart from the others: the home the CLI runs in, the
 *  stores moved with it, and the git and npm files pointed back at the real home. Read from the functions that set them by the one
 *  reader, since the launch cannot be run here (it needs the account's folders and checks them). A machine keeps an account apart
 *  another way (its own folder, named by CLAUDE_CONFIG_DIR, in a home that is not redirected). */
export function localAccountNames(program?: N): string[] {
  const rows = ACCOUNT_LAUNCH_FUNCTIONS.map((fn): CallRow => ({ file: ACCOUNT_HOME, fn, read: 'all' }))
  return namesSetAlong(rows, program === undefined ? programOf : () => program, CLAUDE_LOCAL_START)
}

/** The keys a function sets on a session's settings file, `sesCfg.key = ...`: settings, not variables. */
function settingsKeysSet(writer: N): string[] {
  const keys = new Set<string>()
  walk(writer, (n) => {
    if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression' && n.left.object?.name === 'sesCfg' && !n.left.computed) keys.add(n.left.property.name as string)
  })
  return [...keys]
}

/** The local start of Claude Code, as its source names it: the settings file's keys and permissions, the variables of its call list
 *  (CLAUDE_LOCAL_START, read by the one reader), and the flags of its command builder and of its package's own start. */
export function claudeLocalStartNames(load: (file: string) => N = programOf): StartNames {
  // The one function both launches build the settings file with (PARI42 PR 6: session-settings.ts sessionSettings): the local
  // writer and the remote launch both call it, so its keys and the tools it allows are the ones a start is given.
  const settingsProgram = load('src/main/hooks/session-settings.ts')
  const keys = new Set<string>(settingsKeysSet(functionNamed(settingsProgram, 'sessionSettings')))
  // And the local writer's own body, where `sesCfg` is still in scope after that call: a setting set there is given to a local start
  // only, and the shared function's keys alone would not show it (found by the review of the pull request).
  for (const key of settingsKeysSet(functionNamed(load('src/main/hooks/per-session-settings.ts'), 'writeLocalSessionSettings'))) keys.add(key)
  // The hooks block is overlaid on this same file by the hook writer (session-hooks-writer.ts injectHooks) for every local session.
  keys.add('hooks')
  const allow = [...stringArrayConst(settingsProgram, 'CANVAS_TOOL_PERMISSIONS'), ...stringArrayConst(settingsProgram, 'ASK_TOOL_PERMISSIONS')]
  const flags = new Set<string>()
  for (const file of ['src/main/providers/claude/launch-command.ts', 'src/main/providers/claude/local-launch.ts']) for (const f of flagsInLiterals(literalsIn(load(file)))) flags.add(f)
  return { settings: [...keys].sort(), allow: allow.sort(), env: namesSetAlong(CLAUDE_LOCAL_START, load), flags: [...flags].sort() }
}

const SHA = 'a'.repeat(64)
/** A machine as its last Check records it: a Linux box with the helper installed and Claude Code found. */
const FIXTURE_MACHINE = {
  did: '0123456789abcdef0123456789abcdef', host: 'fixture.lan', port: 22, user: 'dev', label: 'Fixture', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null,
  helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
} as unknown as RemoteMachineRecord

/** The real remote launch of Claude Code on the fixture machine, with every option of a start set and every app setting on. */
export function claudeRemoteStartLaunch(): ReturnType<typeof remoteLaunchOf> {
  const options = {
    sessionId: 'probe', provider: 'claude', model: 'a-model', effortLevel: 'high', permissionMode: 'plan', disableAutoMemory: true,
    ssh: { host: 'fixture.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true, reconnect: true }, configLabel: 'a config',
  }
  // disableClaudeWorkflows and statusLineEnabled are the app's own two switches the session's settings take (PARI42 PR 6): on here,
  // as every other app setting, so the file shows the keys they set.
  const settings = { classicTerminalCopyPaste: true, clickableQuestions: false, disableBackgroundTasks: true, theme: 'dark', disableClaudeWorkflows: true, statusLineEnabled: true }
  return remoteLaunchOf(claudeRemoteLaunch, FIXTURE_MACHINE, options as never, settings, () => true, remoteSessionId('probe-tab'), 120, 40, true, false,
    { configDir: '/home/dev/.aicc/accounts/p1', conversation: CLAUDE_RECORDED_STATUS.session_id as string })
}

/** The remote start of Claude Code, from the real launch on a fixture machine, every option of the start set. */
export function claudeRemoteStartNames(launch: ReturnType<typeof claudeRemoteStartLaunch> = claudeRemoteStartLaunch()): StartNames {
  const file = launch.first.files.find((f: { name?: string }) => f.name === 'settings.json')
  const text = file && typeof (file as { content?: unknown }).content === 'string' ? ((file as { content: string }).content) : '{}'
  const settings = JSON.parse(text) as Obj
  const allow = ((settings.permissions as Obj | undefined)?.allow as string[] | undefined) ?? []
  return {
    settings: Object.keys(settings).sort(),
    allow: [...allow].sort(),
    env: Object.keys(launch.spec.env as Record<string, string>).sort(),
    flags: flagsInLiterals(launch.first.args).sort(),
  }
}


// ---------------------------------------------------------------------------------------------------------------------------
// The second provider's start. Its local launch (buildCodexSpawn) reads this computer's tool server, the deployed hook forwarder,
// the resume list's node and the files under the owner's folder, and takes a path of this computer's for each, so as for the first
// provider's the variables are read from the functions on its call list by the one reader (its setter `setOwned` is read at each
// call), and the `-c` keys and long flags from its builders' own literals. What its flags get from the shared builders
// (session-flags.ts, hooks.ts: the model, the sandbox, the tool server's entries, the hooks) both launches call, so nothing there is
// read here. This provider has no row in pty-manager (Claude Code keeps `claude-shell`) and no preparation, so pty-manager calls its
// package's start and nothing finishes the environment for it. The remote side is the real launch on a fixture machine.
// ---------------------------------------------------------------------------------------------------------------------------

/** The `-c key` of every `'-c', 'key=value'` pair a function writes into a list or a call (the value a string or a template). */
function dashCKeysIn(fn: N): string[] {
  const keys = new Set<string>()
  const pieceOf = (n: any): string | null => (n?.type === 'StringLiteral' ? (n.value as string) : n?.type === 'TemplateLiteral' ? ((n.quasis[0]?.value.cooked ?? '') as string) : null)
  const pairs = (list: any[]): void => {
    for (let i = 0; i + 1 < list.length; i++) {
      if (list[i]?.type !== 'StringLiteral' || list[i].value !== '-c') continue
      const m = /^([A-Za-z][A-Za-z0-9_.-]*)=?/.exec(pieceOf(list[i + 1]) ?? '')
      if (m) keys.add(m[1])
    }
  }
  walk(fn, (n) => {
    if (n.type === 'ArrayExpression') pairs(n.elements)
    if (n.type === 'CallExpression') pairs(n.arguments)
  })
  return [...keys]
}

const CODEX_SPAWN = 'src/main/providers/codex/spawn.ts'

/** The second provider's local start, in its order: no row in pty-manager, so its package's start function is called first; it takes
 *  the account's realm environment, has the package build the launch, and spawns. */
export const CODEX_LOCAL_START: readonly CallRow[] = [
  { file: 'src/main/providers/codex/local-launch.ts', fn: 'startCodexLocalLaunch', read: 'all' },
  { file: 'src/main/providers/codex/rollout-lookup.ts', fn: 'spellCodexTmpdir', read: 'all' },
  { file: 'src/main/providers/core/accounts-service.ts', fn: 'prepareLaunch', read: 'no', why: 'it builds the account\'s realm environment with realmEnvForProvider, whose patch sets the account folder (CODEX_HOME, the driver\'s inherited name: its remote launch sets it too)' },
  { file: 'src/main/canvas/codex-canvas-launch.ts', fn: 'prepareCodexCanvasLaunch', read: 'no', why: 'it gives the worktree the session designates and the skills folder; the launch sets the worktree\'s variable itself (read there); it writes no environment' },
  { file: 'src/main/providers/codex/index.ts', fn: 'buildSpawnCommand', read: 'no', why: 'the package\'s method: it hands the options to buildCodexSpawn, which is read; it writes nothing' },
  { file: CODEX_SPAWN, fn: 'buildCodexSpawn', read: 'all' },
  { file: CODEX_SPAWN, fn: 'buildCodexSpawnCommand', read: 'all' },
  { file: CODEX_SPAWN, fn: 'setOwned', read: 'no', why: 'a setter: it writes the name it is handed and no name of its own; the one reader reads that name at each call in the functions it reads' },
  { file: CODEX_SPAWN, fn: 'dropVariable', read: 'no', why: 'it takes a name away, in every spelling on Windows; it sets none' },
  { file: CODEX_SPAWN, fn: 'codexCmdExeTarget', read: 'no', why: 'it reads the environment for cmd.exe\'s path and gives a command line; it writes no environment' },
  { file: 'src/main/providers/codex/cli-runner.ts', fn: 'codexShellEnv', read: 'no', why: 'it gives the two names cmd.exe is found by, read from the environment, for the command line; it writes no environment' },
  { file: CODEX_SPAWN, fn: 'pickerNodeFor', read: 'no', why: 'it reads the environment for the node that runs the resume list; it writes none' },
  ...SPAWN_ROWS,
]

/** The second provider's local start, as its source names it: the variables of its call list, and its builders' flags. */
export function codexLocalStartNames(): StartNames {
  const program = programOf(CODEX_SPAWN)
  const flags = new Set<string>()
  for (const fn of ['buildCodexSpawn', 'buildCodexSpawnCommand'].map((n) => functionNamed(program, n))) {
    for (const k of dashCKeysIn(fn)) flags.add(`-c ${k}`)
    for (const f of flagsInLiterals(literalsIn(fn))) flags.add(f)
  }
  return { settings: [], allow: [], env: namesSetAlong(CODEX_LOCAL_START), flags: [...flags].sort() }
}

/** A machine as its last Check records it, with Codex found on it. */
const FIXTURE_CODEX_MACHINE = { ...FIXTURE_MACHINE, codex: { path: '/home/dev/.local/bin/codex', version: '0.177.0' } } as unknown as RemoteMachineRecord

/** The real remote launch of the second provider on the fixture machine, with the tools served and a conversation to resume. */
export function codexRemoteStartLaunch(): ReturnType<typeof remoteLaunchOf> {
  const options = {
    sessionId: 'probe', provider: 'codex', model: 'gpt-5.5', effortLevel: 'high', extraArgs: '--search',
    codexOptions: { model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'unrestricted', extraArgs: '--search' },
    ssh: { host: 'fixture.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: true, reconnect: true }, configLabel: 'a config',
  }
  const settings = { classicTerminalCopyPaste: true, clickableQuestions: false, disableBackgroundTasks: true, theme: 'dark' }
  return remoteLaunchOf(codexRemoteLaunch, FIXTURE_CODEX_MACHINE, options as never, settings, () => true, remoteSessionId('probe-tab'), 120, 40, true, false,
    { configDir: '/home/dev/.aicc/accounts/p1', conversation: '0f8fad5b-d9cb-469f-a165-70867728950e' })
}

/** Whether a remote `-c` key is the local key or sits under it: the same text, or the local key and then a dot (a local key built
 *  from a tool's name ends in its own dot, so it is already followed by one). A key that merely starts with the local key's letters
 *  (`model` and `model_reasoning_effort`) is another key. */
const underLocalKey = (key: string, local: string): boolean => key === local || key.startsWith(local.endsWith('.') ? local : `${local}.`)

/** The remote start of the second provider: its variables, and its arguments as `-c key` and long flags. A remote `-c` key under a
 *  local one (a key the launch builds from a tool's name) is named by the local key, so the two compare. */
export function codexRemoteStartNames(launch: ReturnType<typeof remoteLaunchOf> = codexRemoteStartLaunch(), localKeys: readonly string[] = []): StartNames {
  const args = launch.first.args as string[]
  const flags = new Set<string>()
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c' && i + 1 < args.length) {
      const key = /^([A-Za-z][A-Za-z0-9_.-]*)=?/.exec(args[i + 1])?.[1]
      if (key) flags.add(`-c ${localKeys.find((l) => underLocalKey(key, l)) ?? key}`)
    } else if (/^--[a-z][a-z-]{2,}$/.test(args[i])) flags.add(args[i])
  }
  return { settings: [], allow: [], env: Object.keys(launch.spec.env as Record<string, string>).sort(), flags: [...flags].sort() }
}

/** The second provider's remote start under a name that says no assistant, for the controls of the drivers (tests/unit/architecture/
 *  remote-parity-drivers.test.ts), which name none. */
export const secondRemoteStartNames = codexRemoteStartNames

/** The second provider's local start under a name that says no assistant, for the same controls. */
export const secondLocalStartNames = codexLocalStartNames

export interface StartDriver {
  /** What the local start names, read from the source of the functions on its call list (`calls`) by the one reader, and of its
   *  settings and flags. Both packages have a local launch group, so each call list holds its package's start function; what differs
   *  is the row: Claude Code keeps `claude-shell`, so pty-manager's prologue and finish come before its start function (its list has
   *  them), and the second assistant has no row, so its start function is called first and the finish is not on its list. */
  readonly local: () => StartNames
  /** What the remote start names, from the real launch on a fixture machine. */
  readonly remote: () => StartNames
  /** Every function the local start passes its environment through, read (by the one reader) or not (with its reason). */
  readonly calls: readonly CallRow[]
  /** Variables both starts have though no function of the start names them: here the second assistant's account folder, which
   *  the realm patch of its package sets locally (the patch sets the home and nothing else) and its remote launch sets from the
   *  account's folder on the machine. Claude Code's account folder is NOT here: its two sides keep an account apart in different
   *  ways, and the list says so (N2). */
  readonly inherited: readonly string[]
  /** The kinds of name compared one way only: what the local start gives that the remote one does not. What the remote start adds
   *  there is its own shape, built by code both starts do not share (the helper's relay, its hook mode), and is not listed. */
  readonly localOnly: ReadonlyArray<keyof StartNames>
  /** What the scan must find on each side for this provider, or it has stopped working (the control of scan B). */
  readonly control: { readonly localSettings: readonly string[]; readonly localEnv: readonly string[]; readonly remoteSettings: readonly string[]; readonly remoteFlags: readonly string[] }
}

/** The drivers by provider id. A registered provider with no driver is a failure of scan B, named. */
export const START_DRIVERS: Readonly<Record<string, StartDriver>> = {
  claude: {
    local: () => claudeLocalStartNames(),
    remote: () => claudeRemoteStartNames(),
    calls: CLAUDE_LOCAL_START,
    inherited: [],
    localOnly: [],
    control: {
      localSettings: ['statusLine'],
      localEnv: ['USERPROFILE', 'ANTHROPIC_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_KEY_*', 'npm_config_userconfig', 'CCC_AGENTS', 'CCC_SESSION_NAME', 'NoDefaultCurrentDirectoryInExePath', 'CCC_CLAUDE_BIN', 'CLAUDE_CODE_PLUGIN_DIRS', BUTTON_SECRET_FAMILY],
      remoteSettings: ['statusLine'],
      remoteFlags: ['--settings', '--mcp-config', '--effort', '--model', '--permission-mode', '--name', '--resume'],
    },
  },
  codex: {
    local: () => codexLocalStartNames(),
    remote: () => codexRemoteStartNames(undefined, codexLocalStartNames().flags.filter((f) => f.startsWith('-c ')).map((f) => f.slice(3))),
    calls: CODEX_LOCAL_START,
    inherited: ['CODEX_HOME'],
    localOnly: ['flags'],
    control: { localSettings: [], localEnv: ['CCC_SESSION_WORKTREE'], remoteSettings: [], remoteFlags: ['--sandbox', '--ask-for-approval', '-c model_reasoning_effort', '-c features.daemon_auto_start'] },
  },
}
