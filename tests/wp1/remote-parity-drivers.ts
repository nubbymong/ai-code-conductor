// The provider-specific half of the remote parity scans (2.1.3-beta.42, remote parity, ADR-067). The scans themselves are in
// tests/unit/architecture/remote-parity.test.ts and name no assistant; what has to know each one's own functions is here, in
// the folder the legacy-assistant manifest leaves out. One driver per registered provider id:
//  - status: the names of the fields one recorded status gives the tab, read through the local mapping and through the
//    remote one (the keep list, then the mapping). Local names of Claude Code are every name the whole deployed script sets on the
//    status (the keys of its object and each `s.name =` anywhere in it, the shared gather included), a value or not, so a field
//    added to the local mapping with no value in the recording is still found; remote names count when the mapping gives them a
//    value from the recording, which holds every field the assistant sends.
//  - start: the names of the settings, permissions, variables and flags one start is given, the local side read from the source of
//    the functions that build it and the remote side from the real launch on a fixture machine (scan B). Both packages have a local
//    launch group; what differs is the row. Claude Code keeps its `claude-shell` row, so pty-manager runs its prologue and its finish
//    and then calls the package's start with the finished environment: its driver reads the builder, the account's launch, the finish
//    and the package's own start function. The second assistant has no row, so pty-manager calls its package's start first: its
//    driver reads the builder and that start function, and not the finish. The list of every function a start passes its environment
//    into, and which of them are read, is in ADR-067 (what a driver does not read) and in the fragment of the pull request.
// Nothing here starts a process, reads a file or opens a connection: the local mapping of Claude Code is the text of its
// status line script, taken from the source as the template writes it and read by its syntax tree.
import { ROOT, keyName, parseSource, walk, type N } from '../unit/architecture/renderer-scan'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CLAUDE_STATUS_KEEP, claudeRemoteStatusLine } from '../../src/main/providers/claude/remote-launch'
import { CODEX_REMOTE_STATUS_KEEP, codexRemoteStatusLine } from '../../src/main/providers/codex/remote-status'
import { mapTokenCountToStatusline, withAllowance } from '../../src/main/providers/codex/telemetry'
import { normaliseCodexRateLimits } from '../../src/main/providers/codex/rate-limits'
import { claudeProtectiveEnv } from '../../src/main/providers/claude/spawn'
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

/** `payload` cut to the dotted paths of `keep`, as the helper's hook mode cuts a status before it crosses. */
export function cutToKeep(payload: Obj, keep: readonly string[]): Obj {
  const out: Obj = {}
  for (const path of keep) {
    const parts = path.split('.')
    let from: unknown = payload
    for (const p of parts) from = from !== null && typeof from === 'object' ? (from as Obj)[p] : undefined
    if (from === undefined) continue
    let into = out
    for (const p of parts.slice(0, -1)) {
      const next = into[p]
      into = (next !== null && typeof next === 'object' ? next : (into[p] = {})) as Obj
    }
    into[parts[parts.length - 1]] = from
  }
  return out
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
}

/** The same, with counts and no limits: the status a limit-less report gives. */
const SECOND_RECORDED_NO_LIMITS: Obj = { ...SECOND_RECORDED_HELPER_STATUS, limits: undefined, at: undefined }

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
  return [...names].sort()
}

/** The remote names over both recordings. */
function secondRemoteStatusNames(): string[] {
  const now = Date.parse('2030-03-17T17:50:00Z')
  const names = new Set<string>()
  for (const rec of [SECOND_RECORDED_HELPER_STATUS, SECOND_RECORDED_NO_LIMITS]) {
    for (const n of definedNames(codexRemoteStatusLine(cutToKeep(rec, CODEX_REMOTE_STATUS_KEEP), now) as Obj | null)) names.add(n)
  }
  return [...names].sort()
}

export interface StatusDriver {
  /** The names of the fields the local mapping builds from one recorded status. */
  readonly local: () => string[]
  /** The names of the fields the remote mapping gives from the same recording, after the keep list. */
  readonly remote: () => string[]
}

/** The drivers by provider id. A registered provider with no driver is a failure of the scan, named. */
export const STATUS_DRIVERS: Readonly<Record<string, StatusDriver>> = {
  claude: {
    local: () => claudeLocalStatusNames(),
    remote: () => definedNames(claudeRemoteStatusLine(cutToKeep(CLAUDE_RECORDED_STATUS, CLAUDE_STATUS_KEEP)) as Obj | null),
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
// terminal, none of which a unit test may do; so the names it sets are read from the functions that set them, and the ones that
// come from a function that can be called without a process (the protective variables) are called.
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

const programOf = (file: string): N => parseSource(readFileSync(join(ROOT, file), 'utf8'), file)

/** A function (declaration or `export function`) of a file by name, as a node. */
function functionNamed(program: N, name: string): N {
  let found = null as N | null
  walk(program, (n) => { if (found === null && n.type === 'FunctionDeclaration' && n.id?.name === name) found = n })
  if (found === null) throw new Error(`the function ${name} was not found`)
  return found
}

/** The upper-case names a function sets: `x.NAME = ...` and `{ NAME: ... }` of at least five characters. */
function upperNamesSet(fn: N): string[] {
  const names = new Set<string>()
  const ok = (s: string): boolean => /^[A-Z][A-Z0-9_]{4,}$/.test(s)
  walk(fn, (n) => {
    if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression' && !n.left.computed && n.left.property?.type === 'Identifier' && ok(n.left.property.name)) names.add(n.left.property.name as string)
    if (n.type === 'ObjectProperty' && !n.computed && n.key?.type === 'Identifier' && ok(n.key.name)) names.add(n.key.name as string)
  })
  return [...names]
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

/** The upper-case variables pty-manager finishes Claude Code's local start with: spawnPtyResolved finishes the environment that
 *  start's builder returned (the config folder for the resume list, the project gate's folders, the worktree the session designates,
 *  the git ceiling of an Ask session). That finish is the last branch of the function and belongs to the row Claude Code keeps
 *  (`claude-shell`): a start with no row leaves through `localLaunch.local.start` before it and is not finished there. Both packages
 *  have a local launch group, so the difference is the row and not the group: scan B counts these on Claude Code's local side ONLY, and
 *  reads each provider's own start function for what that function sets (ownLaunchNamesOf). A remote start is finished by the session
 *  helper's launch instead, so each of these is a name only the local side has unless the launch there sets it. */
export function localLaunchFinishNames(): string[] {
  const names = envMembersSet(functionNamed(programOf('src/main/pty-manager.ts'), 'spawnPtyResolved'))
  if (names.length < 2) throw new Error('the local launch\'s finishing of the environment was not found in pty-manager.ts')
  return names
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

/** The same for the top level of some files, together. A name that two of them give two texts is refused: a key naming it would be
 *  read as one of them without saying which. */
function stringConstants(files: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const file of files) {
    for (const [name, text] of Object.entries(stringConstantsOf(programOf(file)))) {
      if (name in out && out[name] !== text) throw new Error(`the constant ${name} has two texts in the files read together (${file}): a key that names it cannot be read`)
      out[name] = text
    }
  }
  return out
}

/** The name a variable of this kind has: the upper-case kind of four characters or more, or a lower-case one with an underscore
 *  (`npm_config_userconfig`). Anything else a write names is not a variable of the environment. */
const isVariableName = (s: string): boolean => /^(?:[A-Z][A-Z0-9_]{3,}|[a-z][a-z0-9]*(?:_[a-z0-9]+)+)$/.test(s)

/** Keys held in a variable of their own function whose text the syntax tree does not give, by function and variable, with the
 *  variable each stands for. The one place there is: the account's launch looks up the spelling the environment already has for
 *  PATH (`Path` or `PATH`) and adds the redirected home's bin folder under it; both sides have PATH, so it is no difference. A key
 *  that is not a constant of the files read together and not named here is reported as unreadable, never left out. */
const KEYS_HELD: Readonly<Record<string, string>> = { 'profileHomeLaunchBase:pathKey': 'PATH' }

/** A node's text as a key or an object is written, for the name an unreadable key is reported by. */
function writtenAs(n: N | undefined): string {
  if (n === undefined) return ''
  if (n.type === 'Identifier') return n.name as string
  if (n.type === 'StringLiteral') return JSON.stringify(n.value)
  if (n.type === 'ThisExpression') return 'this'
  if (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') return `${writtenAs(n.object)}${n.computed ? `[${writtenAs(n.property)}]` : `.${writtenAs(n.property)}`}`
  if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') return `${writtenAs(n.callee)}()`
  return n.type
}

/** What a computed key of a write onto an environment (`x[key] = ...`, `{ [key]: ... }`) stands for, the one step every reader of
 *  variables shares: a string, a family built in a template (named by its text before the first hole and a star), a constant of
 *  `constants` (read as its text), or a key held by hand (KEYS_HELD) gives its name, when the name is one of a variable; an array
 *  index gives none; every other key is a name this scan cannot read and is reported as one, `<unreadable x[key]>`, which reaches the
 *  scan's findings like any variable the list does not name. */
function computedKeyNames(key: N, object: N | undefined, fnName: string, constants: Readonly<Record<string, string>>): string[] {
  if (key.type === 'NumericLiteral') return []
  if (key.type === 'StringLiteral') return isVariableName(key.value) ? [key.value as string] : []
  if (key.type === 'TemplateLiteral') {
    const head = (key.quasis[0]?.value.cooked ?? '') as string
    if (key.expressions.length === 0) return isVariableName(head) ? [head] : []
    if (/^[A-Za-z][A-Za-z0-9_]*_$/.test(head)) return [`${head}*`]
  }
  if (key.type === 'Identifier') {
    const text = constants[key.name as string] ?? KEYS_HELD[`${fnName}:${key.name as string}`]
    if (text !== undefined) return isVariableName(text) ? [text] : []
  }
  return [`<unreadable ${writtenAs(object)}[${writtenAs(key)}]>`]
}

/** The names of the variables a function sets, however it spells them: `x.NAME = ...`, a key `{ NAME: ... }`, a computed key
 *  (computedKeyNames: a string, a template family, a constant of `constants`, one held by hand, or reported as unreadable). */
export function variablesSetBy(fn: N, constants: Readonly<Record<string, string>> = {}): string[] {
  const names = new Set<string>()
  const fnName = (fn.id?.name as string | undefined) ?? '<anonymous>'
  walk(fn, (n) => {
    if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression') {
      const p = n.left.property as N | undefined
      if (n.left.computed && p !== undefined) for (const name of computedKeyNames(p, n.left.object, fnName, constants)) names.add(name)
      else if (p?.type === 'Identifier' && isVariableName(p.name)) names.add(p.name as string)
    }
    if (n.type === 'ObjectProperty') {
      if (n.computed) for (const name of computedKeyNames(n.key, undefined, fnName, constants)) names.add(name)
      else {
        const name = keyName(n.key)
        if (name !== undefined && isVariableName(name)) names.add(name)
      }
    }
  })
  return [...names]
}

/** The variables a package's own start function sets on the environment it spawns with, read by the same reader the account's launch
 *  is read with. `fnName` is the function of `program` that the package's local launch group names as its start; a key that names a
 *  constant is read through the program's own constants and `others` (the constants of the files it imports them from). Both packages
 *  have such a start; what differs is whether pty-manager finishes the environment first (the row Claude Code keeps) or not. */
export function ownLaunchNamesOf(program: N, fnName: string, others: Readonly<Record<string, string>> = {}): string[] {
  return variablesSetBy(functionNamed(program, fnName), { ...others, ...stringConstantsOf(program) }).sort()
}

/** The functions of account-profiles.ts that make up the local launch of an account: withProfileHome composes it through the
 *  other three (the home and the stores it moves, the base it starts from, the git and npm files it points back at). */
const ACCOUNT_LAUNCH_FUNCTIONS = ['withProfileHome', 'profileHomeLaunchBase', 'profileRealmSet', 'sharedConfigPins']

/** The variables a local start of Claude Code is given to keep its account apart from the others: the home the CLI runs in, the
 *  stores moved with it, and the git and npm files pointed back at the real home. Read from the functions that set them, the way
 *  the finish of the launch is read, since the launch cannot be run here (it needs the account's folders and checks them). A
 *  machine keeps an account apart another way (its own folder, named by CLAUDE_CONFIG_DIR, in a home that is not redirected). */
export function localAccountNames(program: N = programOf('src/main/account-profiles.ts')): string[] {
  const names = new Set<string>()
  const constants = stringConstantsOf(program)
  for (const fn of ACCOUNT_LAUNCH_FUNCTIONS) for (const v of variablesSetBy(functionNamed(program, fn), constants)) names.add(v)
  return [...names].sort()
}

/** The local start of Claude Code, as its source names it: its builder, the finish pty-manager gives it, its account's launch, and its
 *  package's own start function, which pty-manager calls last with the finished environment (providers/claude/local-launch.ts
 *  startClaudeLocalLaunch: it sets the agent templates' variable and the tab name's, through constants of two other files, and the
 *  opening text's; its flags are read from the whole file below). */
export function claudeLocalStartNames(): StartNames {
  const settingsProgram = programOf('src/main/hooks/per-session-settings.ts')
  const writer = functionNamed(settingsProgram, 'writeLocalSessionSettings')
  const keys = new Set<string>()
  walk(writer, (n) => {
    if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression' && n.left.object?.name === 'sesCfg' && !n.left.computed) keys.add(n.left.property.name as string)
  })
  // The hooks block is overlaid on this same file by the hook writer (session-hooks-writer.ts injectHooks) for every local session.
  keys.add('hooks')
  const allow = [...stringArrayConst(settingsProgram, 'CANVAS_TOOL_PERMISSIONS'), ...stringArrayConst(settingsProgram, 'ASK_TOOL_PERMISSIONS')]
  const spawn = programOf('src/main/providers/claude/spawn.ts')
  const env = new Set<string>(upperNamesSet(functionNamed(spawn, 'buildClaudeLocalSpawn')))
  for (const n of localLaunchFinishNames()) env.add(n)
  for (const n of localAccountNames()) env.add(n)
  for (const n of Object.keys(claudeProtectiveEnv({ classicTerminalCopyPaste: true, clickableQuestions: false, disableBackgroundTasks: true }))) env.add(n)
  // The package's own start: the variables it sets through the constants the two modules it imports them from declare.
  const launchFile = 'src/main/providers/claude/local-launch.ts'
  const imported = stringConstants(['src/main/terminal-launch-line.ts', 'src/main/session-name-launch.ts'])
  for (const n of ownLaunchNamesOf(programOf(launchFile), 'startClaudeLocalLaunch', imported)) env.add(n)
  const flags = new Set<string>()
  for (const file of ['src/main/spawn-claude-command.ts', launchFile]) for (const f of flagsInLiterals(literalsIn(programOf(file)))) flags.add(f)
  return { settings: [...keys].sort(), allow: allow.sort(), env: [...env].sort(), flags: [...flags].sort() }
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
  const settings = { classicTerminalCopyPaste: true, clickableQuestions: false, disableBackgroundTasks: true, theme: 'dark' }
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
// provider's the names are read from the functions that build it: the variables its own code sets (`setOwned(env, NAME, ...)`, `x.NAME =`)
// in every route it has, and the `-c key` pairs and long flags its own literals name. What its flags get from the shared builders
// (session-flags.ts, hooks.ts: the model, the sandbox, the tool server's entries, the hooks) both launches call, so nothing there is
// read here. This provider has no row in pty-manager (Claude Code keeps `claude-shell`), so pty-manager calls its package's own local
// launch group first and does not finish the environment for it: the variables that launch sets itself (the worktree it designates)
// are read from its start function, beside spawn.ts. The remote side is the real launch on a fixture machine.
// ---------------------------------------------------------------------------------------------------------------------------

/** The names a function sets on an environment with `setOwned(env, NAME, ...)`: NAME a string, or a constant of `constants`. */
function setOwnedNames(fn: N, constants: Readonly<Record<string, string>>): string[] {
  const names = new Set<string>()
  walk(fn, (n) => {
    if (n.type === 'CallExpression' && n.callee?.type === 'Identifier' && n.callee.name === 'setOwned') {
      const arg = n.arguments[1]
      if (arg?.type === 'StringLiteral') names.add(arg.value as string)
      else if (arg?.type === 'Identifier' && arg.name in constants) names.add(constants[arg.name as string])
      else throw new Error('setOwned names a variable this scan cannot read in ' + (fn.id?.name ?? 'a function'))
    }
  })
  return [...names]
}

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

/** The upper-case names a function sets on an object whose name ends in Env (`finalSpawnEnv.CCC_X = ...`). */
function envMembersSet(fn: N): string[] {
  const names = new Set<string>()
  walk(fn, (n) => {
    if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression' && !n.left.computed && n.left.object?.type === 'Identifier' && /Env$/.test(n.left.object.name as string) && /^[A-Z][A-Z0-9_]{4,}$/.test(n.left.property?.name ?? '')) names.add(n.left.property.name as string)
  })
  return [...names]
}

/** The second provider's local start, as its source names it. */
export function codexLocalStartNames(): StartNames {
  const file = 'src/main/providers/codex/spawn.ts'
  const program = programOf(file)
  const fns = ['buildCodexSpawn', 'buildCodexSpawnCommand'].map((n) => functionNamed(program, n))
  const constants = stringConstants([file, 'src/main/providers/codex/hooks.ts'])
  // This start leaves through its package's local launch, not through pty-manager's finish (which is Claude Code's): what the
  // launch itself sets (the worktree it designates for the session) is read where it is set, beside what its builders set.
  const env = new Set<string>(ownLaunchNamesOf(programOf('src/main/providers/codex/local-launch.ts'), 'startCodexLocalLaunch'))
  const flags = new Set<string>()
  for (const fn of fns) {
    for (const n of setOwnedNames(fn, constants)) env.add(n)
    for (const n of upperNamesSet(fn)) env.add(n)
    for (const k of dashCKeysIn(fn)) flags.add(`-c ${k}`)
    for (const f of flagsInLiterals(literalsIn(fn))) flags.add(f)
  }
  return { settings: [], allow: [], env: [...env].sort(), flags: [...flags].sort() }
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
  /** What the local start names, read from the source of the functions that build it AND of whatever finishes it: each driver reads the
   *  code its own start passes through. Both packages have a local launch group, so each driver reads its package's start function;
   *  what differs is the row: Claude Code keeps `claude-shell`, so pty-manager's prologue and finish come before its start function
   *  (the driver reads those too), and the second assistant has no row, so its start function is called first and the finish is
   *  never read for it. */
  readonly local: () => StartNames
  /** What the remote start names, from the real launch on a fixture machine. */
  readonly remote: () => StartNames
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
    inherited: [],
    localOnly: [],
    control: { localSettings: ['statusLine'], localEnv: ['USERPROFILE', 'ANTHROPIC_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_KEY_*', 'npm_config_userconfig', 'CCC_AGENTS', 'CCC_SESSION_NAME'], remoteSettings: ['statusLine'], remoteFlags: ['--settings', '--mcp-config', '--effort', '--model', '--permission-mode', '--name', '--resume'] },
  },
  codex: {
    local: () => codexLocalStartNames(),
    remote: () => codexRemoteStartNames(undefined, codexLocalStartNames().flags.filter((f) => f.startsWith('-c ')).map((f) => f.slice(3))),
    inherited: ['CODEX_HOME'],
    localOnly: ['flags'],
    control: { localSettings: [], localEnv: ['CCC_SESSION_WORKTREE'], remoteSettings: [], remoteFlags: ['--sandbox', '--ask-for-approval', '-c model_reasoning_effort', '-c features.daemon_auto_start'] },
  },
}
