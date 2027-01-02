// The user's own Codex settings (config.toml) in an account the app added (ADR-068, #846). Codex writes the account's
// file itself, so the app keeps in it only the keys it brought, and says which in one comment line it writes last:
// each key with a short hash of the value it put there. A key follows the user's file while the account holds that
// value; once the account has another, it is the account's own. Text in, text out: nothing here reads a disk.
import { createHash } from 'node:crypto'
import { readTomlStatements, singleLineString, type TomlStatement, type TomlValue } from '../../toml-statements'
import type { ComposedSettings, ProviderInstructionsFile, ProviderSettingsPart } from '../core'
import { MANAGED_SERVERS } from './mcp-config'

const MARK_START = '# AI Code Conductor: from your own Codex settings.'
export const CODEX_SETTINGS_MARK = `${MARK_START} Change a key above and it stays yours. `
/** The one group of settings the user may leave out of an account: the tool connections and notify. */
export const CODEX_TOOLS_CHOICE = 'tools'

type Path = readonly string[]
type KeyStatement = Extract<TomlStatement, { kind: 'key' }>
interface Leaf { path: Path; name: string; value: TomlValue; raw: string; stmt: KeyStatement }

const BARE = /^[A-Za-z0-9_-]+$/
const segment = (s: string): string => (BARE.test(s) ? s : JSON.stringify(s).replace(/\u007f/g, '\\u007f'))
const dotted = (p: Path): string => p.map(segment).join('.')
const under = (p: Path, prefix: Path): boolean => prefix.length <= p.length && prefix.every((s, i) => p[i] === s)
const split = (list: string[]): string[][] => list.map((k) => k.split('.'))
const same = (a: TomlValue, b: TomlValue): boolean => JSON.stringify(a) === JSON.stringify(b)
const hashOf = (v: TomlValue): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)

// ---------------------------------------------------------------------------
// Which keys cross
// ---------------------------------------------------------------------------

/** The account's own: never taken from the user's file, and nothing to say about it. */
const ACCOUNTS_OWN = split(['hooks.state', 'projects', 'notice', 'tui.model_availability_nux', 'windows.sandbox', 'windows.allow_mxc',
  'features.elevated_windows_sandbox', 'features.experimental_windows_sandbox', 'features.enable_experimental_windows_sandbox',
  'features.windows_sandbox_service', 'skills', 'plugins', 'marketplaces', 'apps', 'tool_suggest'])

/** Never taken, and said: what, and why. */
const REFUSED: ReadonlyArray<readonly [string, string[][]]> = [
  ['a program that runs by itself', split(['hooks', 'features.hooks', 'features.codex_hooks', 'features.chronicle', 'features.telepathy'])],
  ['sign-in', split(['cli_auth_credentials_store', 'forced_login_method', 'forced_chatgpt_workspace_id', 'features.secret_auth_storage',
    'features.chatgpt_account_switching', 'features.use_agent_identity', 'features.runtime_agent_instances'])],
  ['another provider', split(['model_provider', 'model_providers', 'oss_provider', 'model_catalog_json', 'apps_mcp_product_sku', 'responses_api_metadata'])],
  ['an address', split(['experimental_thread_store', 'otel', 'features.multi_agent_v2.message_board_remote',
    'features.network_proxy.credential_broker', 'features.network_proxy.credentials', 'features.psp'])],
  ['a folder', split(['log_dir', 'sqlite_home', 'features.local_thread_store_compression', 'features.background_paginated_rollout_migration'])],
  ['a profile', split(['profile', 'profiles'])],
]

/** A segment the user chose as a name (a role, a permission profile, a folder or domain in one, a variable). */
const userNamed = (p: Path, i: number): boolean =>
  (i === 1 && (p[0] === 'agents' || p[0] === 'permissions')) || (i >= 3 && p[0] === 'permissions' && (p[2] === 'filesystem' || p[2] === 'network'))

/** True: some key on the way says it is an address. The two proxies the user set for the sandbox are not one here,
 *  and the names under shell_environment_policy.set are the user's variables. */
function namesAnAddress(p: Path): boolean {
  if (p.length === 3 && under(p, ['features', 'network_proxy']) && (p[2] === 'proxy_url' || p[2] === 'socks_url')) return false
  if (under(p, ['shell_environment_policy', 'set'])) return false
  return p.some((s, i) => /(^|_)(url|endpoint)$/.test(s) && !userNamed(p, i))
}

type Rule = { kind: 'own' } | { kind: 'tools' } | { kind: 'refused'; why: string } | { kind: 'carried' }

/** The rule for one key, before what depends on the rest of the file or on the value. */
function ruleFor(p: Path): Rule {
  if (ACCOUNTS_OWN.some((k) => under(p, k))) return { kind: 'own' }
  // A tool is carried whole or not at all: its address and token are not asked about.
  if (p[0] === 'notify' || p[0]?.startsWith('mcp_')) return { kind: 'tools' }
  for (const [why, keys] of REFUSED) if (keys.some((k) => under(p, k))) return { kind: 'refused', why }
  if (namesAnAddress(p)) return { kind: 'refused', why: 'an address' }
  return { kind: 'carried' }
}

export const codexKeyRule = (p: Path): Rule['kind'] => ruleFor(p).kind

/** A model, or a limit of one: held back when the user chose it for another provider. */
function ofAModel(p: Path): boolean {
  if (under(p, ['shell_environment_policy', 'set'])) return false
  if (p[0].startsWith('model_') || /(^|_)model$/.test(p[p.length - 1])) return true
  if (p.length === 1) return p[0] === 'plan_mode_reasoning_effort' || p[0] === 'tool_output_token_limit'
  return dotted(p) === 'agents.default_subagent_reasoning_effort'
}

/** True when a file sends Codex to another provider than the one the account is signed in to. */
const anotherProvider = (leaves: Iterable<Leaf>): boolean =>
  [...leaves].some((l) =>
    (l.name === 'model_provider' && !(l.value.type === 'string' && l.value.value === 'openai')) || l.name === 'openai_base_url' || l.name === 'model_catalog_json')

const isFullPath = (v: TomlValue): boolean => v.type === 'string' && /^([A-Za-z]:[\\/]|[\\/]|~([\\/]|$))/.test(v.value)

/** True: a file or folder named from where the user's own settings stand, which is nowhere in an account. */
function relativePath(p: Path, v: TomlValue): boolean {
  const role = p.length === 3 && p[0] === 'agents' && p[2] === 'config_file'
  if (role || (p.length === 1 && (p[0] === 'model_instructions_file' || p[0] === 'experimental_compact_prompt_file'))) return !isFullPath(v)
  return p.length === 2 && p[0] === 'sandbox_workspace_write' && p[1] === 'writable_roots' && !(v.type === 'array' && v.value.every(isFullPath))
}

// ---------------------------------------------------------------------------
// Keys that are used together, and tool servers
// ---------------------------------------------------------------------------

/** Keys Codex reads together: taken or left whole. */
const GROUPS: string[][][] = [
  ['sandbox_mode', 'default_permissions', 'permissions', 'sandbox_workspace_write'],
  ['shell_environment_policy.filters', 'shell_environment_policy.exclude', 'shell_environment_policy.include_only'],
  ['tui.keymap'],
  ['web_search', 'features.web_search_cached', 'features.web_search_request', 'features.web_search'],
  ['instructions', 'model_instructions_file'],
  ['compact_prompt', 'experimental_compact_prompt_file'],
  ['model', 'model_reasoning_effort'],
  ['agents.max_threads', 'agents.max_concurrent_threads_per_session', 'features.multi_agent_v2.max_concurrent_threads_per_session'],
  ['memories.no_memories_if_mcp_or_web_search', 'memories.disable_on_external_context'],
  ['tui.whimsy', 'tui.effects.starfield'],
  ['ghost_snapshot.ignore_untracked_files_over_bytes', 'ghost_snapshot.ignore_large_untracked_files'],
  ['ghost_snapshot.large_untracked_dir_warning_threshold', 'ghost_snapshot.ignore_large_untracked_dirs'],
  ['features.connectors', 'features.apps'],
  ['features.collab', 'features.multi_agent'],
  ['features.memory_tool', 'features.memories'],
  ['features.imagegenext', 'features.image_generation'],
  ['features.request_permissions', 'features.exec_permission_approvals'],
  ['experimental_use_unified_exec_tool', 'features.experimental_use_unified_exec_tool', 'features.unified_exec'],
  // Codex checks these against each other and loads no file where they disagree.
  ['features.rollout_budget'],
  ['features.multi_agent_v2.min_wait_timeout_ms', 'features.multi_agent_v2.default_wait_timeout_ms', 'features.multi_agent_v2.max_wait_timeout_ms'],
].map(split)

/** The keys of a server entry that say how it is used, not what runs: an account may hold its own beside a
 *  connection that follows the user's file. */
const SERVER_HOW = new Set(['enabled', 'required', 'tools', 'enabled_tools', 'disabled_tools', 'default_tools_approval_mode',
  'startup_timeout_sec', 'startup_timeout_ms', 'tool_timeout_sec', 'startup_readiness', 'supports_parallel_tool_calls',
  'tool_input_schema_max_bytes', 'omit_tools_from'])

const serverOf = (p: Path): string | null => (p[0] === 'mcp_servers' && p.length > 1 ? p[1] : null)
const howOf = (p: Path): boolean => p.length > 2 && SERVER_HOW.has(p[2])

/** Codex writes a tool's two timeouts in seconds back as decimals (`5` as `5.0`), so for them a whole number and the
 *  decimal of the same value are one value. */
const SECONDS = new Set(['startup_timeout_sec', 'tool_timeout_sec'])
const valueOf = (p: Path, v: TomlValue): TomlValue =>
  v.type === 'integer' && p.length === 3 && serverOf(p) !== null && SECONDS.has(p[2]) ? { type: 'float', value: v.value } : v

/** A tool's connection keys that Codex writes back (0.153.4 to 0.179.0). */
const CONNECTION = new Set(['command', 'args', 'env', 'env_vars', 'cwd', 'url', 'bearer_token', 'bearer_token_env_var', 'http_headers',
  'env_http_headers', 'http_headers_helper', 'http_headers_helper_env_vars', 'environment_id', 'auth', 'scopes', 'oauth', 'oauth_resource'])
const EMPTY = new Set([hashOf({ type: 'array', value: [] }), hashOf({ type: 'table', value: [] })])
/** The values Codex does not write where they are the default. */
const DEFAULTS = new Map(Object.entries({
  auth: hashOf({ type: 'string', value: 'oauth' }), environment_id: hashOf({ type: 'string', value: 'local' }),
  enabled: hashOf({ type: 'boolean', value: true }), required: hashOf({ type: 'boolean', value: false }),
  supports_parallel_tool_calls: hashOf({ type: 'boolean', value: false }),
}))

/** True: Codex drops this key when it writes a tool's entry again (`codex mcp add` writes every one), so an account
 *  without it has not had it taken out. `hash` is the value's. */
function codexDrops(p: Path, hash: string): boolean {
  if (serverOf(p) === null || p.length < 3) return false
  return EMPTY.has(hash) || (!CONNECTION.has(p[2]) && !SERVER_HOW.has(p[2])) || (p.length === 3 && DEFAULTS.get(p[2]) === hash)
}

/** The group a key belongs to; null for a key on its own. A server's connection is one, and so are the two names of
 *  its start timeout, of which Codex takes the seconds whenever both stand. */
function groupOf(p: Path): string | null {
  const server = serverOf(p)
  if (server !== null) return !howOf(p) ? `server ${server}` : p[2].startsWith('startup_timeout_') ? `start ${server}` : null
  const at = GROUPS.findIndex((keys) => keys.some((k) => under(p, k)))
  return at < 0 ? null : String(at)
}

/** The servers with a key of this name. */
const serversWith = (leaves: Iterable<Leaf>, key: 'command' | 'url'): Set<string> =>
  new Set([...leaves].filter((l) => l.path.length === 3 && serverOf(l.path) !== null && l.path[2] === key).map((l) => l.path[1]))

/** The servers that have something to run or to call. */
const connected = (leaves: Iterable<Leaf>): Set<string> => new Set([...serversWith(leaves, 'command'), ...serversWith(leaves, 'url')])

/** The servers Codex can load an entry of: it takes one of the two, never both, and loads no file with any other. */
function loadable(leaves: Leaf[]): Set<string> {
  const called = serversWith(leaves, 'url')
  const run = serversWith(leaves, 'command')
  return new Set([...connected(leaves)].filter((name) => !(called.has(name) && run.has(name))))
}

/** A key's name for a log or a screen: a tool is its own name only, and a key that is a folder stops before it. */
function said(p: Path): string {
  if (serverOf(p) !== null) return dotted(p.slice(0, 2))
  const folder = p.findIndex((s) => /[\\/]/.test(s))
  return dotted(folder < 0 ? p : p.slice(0, folder))
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** A value's text without the comments written inside it. */
function bare(raw: string): string {
  const text = `v = ${raw}`
  const read = readTomlStatements(text)
  if (!read.ok) return raw
  let out = text
  for (const c of [...read.comments].reverse()) out = out.slice(0, c.start).replace(/[ \t]+$/, '') + out.slice(c.end)
  return out.slice(4)
}

/** Each single value a statement sets: an inline table is its keys. */
function leavesOf(stmt: KeyStatement): Leaf[] {
  const raws = new Map(stmt.inner.map((k) => [dotted(k.path), k.raw]))
  const out: Leaf[] = []
  const walk = (path: string[], value: TomlValue, raw: string): void => {
    if (value.type === 'table' && value.value.length) {
      for (const [k, v] of value.value) walk([...path, k], v, raws.get(dotted([...path, k])) ?? '')
    } else out.push({ path, name: dotted(path), value: valueOf(path, value), raw, stmt })
  }
  walk(stmt.path, stmt.value, stmt.raw)
  return out
}

const keysOf = (statements: TomlStatement[]): KeyStatement[] => statements.filter((s): s is KeyStatement => s.kind === 'key')

/** The two settings a session's launch line can also give (#879). */
export interface CodexFileChoices { effort?: string; reviewer?: string }
const FILE_CHOICES: Readonly<Record<string, keyof CodexFileChoices>> = { model_reasoning_effort: 'effort', approvals_reviewer: 'reviewer' }

/** What one config.toml says of them at its root, read from its text. Null: nothing can be taken from it. It is not
 *  TOML this reads, holds one of the two as something other than a one-line string, names its own project root
 *  markers, so the project files a start looks for would not be the ones Codex reads, or selects a profile, whose
 *  table could say otherwise than the root (newer releases refuse such a file). */
export function codexFileChoices(text: string): CodexFileChoices | null {
  const read = readTomlStatements(text)
  if (!read.ok) return null
  const out: CodexFileChoices = {}
  for (const stmt of keysOf(read.statements)) {
    if (stmt.path[0] === 'project_root_markers' || stmt.path[0] === 'profile') return null
    if (stmt.inArray || stmt.path.length !== 1 || !Object.hasOwn(FILE_CHOICES, stmt.path[0])) continue
    const value = singleLineString(stmt)
    if (value === null) return null
    out[FILE_CHOICES[stmt.path[0]]] = value
  }
  return out
}

interface Offered {
  /** What may be brought, by name, in the file's order. */
  carried: Map<string, Leaf>
  /** The names of every key the file holds. */
  all: Map<string, Leaf>
  leftOut: string[]
  unloadable: string[]
}

/** What of the user's file may cross into an account. */
function offered(statements: TomlStatement[], accountLeaves: Leaf[], off: readonly string[]): Offered {
  const keys = keysOf(statements)
  const leaves = new Map(keys.map((s) => [s, leavesOf(s)]))
  const all = new Map([...leaves.values()].flat().map((l) => [l.name, l]))
  const noModel = anotherProvider(all.values()) || anotherProvider(accountLeaves)
  const toolsOff = off.includes(CODEX_TOOLS_CHOICE)
  const leftOut = new Set<string>()
  const refuse = (p: Path, why: string): void => { leftOut.add(`${said(p)} (${why})`) }

  const excluded = new Set<KeyStatement>()
  const relativeRoles = new Set<string>()
  for (const s of keys) {
    // Every key at every depth, the ones inside inline tables and lists too.
    const asked = [...leaves.get(s)!, ...s.inner].map((l) => {
      const rule = ruleFor(l.path)
      if (rule.kind === 'own') return { path: l.path, why: null }
      if (rule.kind === 'tools') return toolsOff ? { path: l.path, why: 'turned off' } : undefined
      if (rule.kind === 'refused') return { path: l.path, why: rule.why }
      if (noModel && ofAModel(l.path)) return { path: l.path, why: 'a model chosen for another provider' }
      return relativePath(l.path, l.value) ? { path: l.path, why: 'a relative path' } : undefined
    }).filter((x) => x !== undefined)
    const rule = ruleFor(s.path)
    if (s.inArray && rule.kind !== 'own') asked.unshift({ path: s.path, why: 'an array of tables' })
    if (!asked.length) continue
    excluded.add(s)
    const first = asked.find((a) => a.why !== null)
    if (!first) continue
    // A table with anything of the account's own in it is named too, unless that is all it holds.
    refuse(first.path, first.why!)
    if (first.why === 'a relative path' && first.path[0] === 'agents') relativeRoles.add(first.path[1])
  }
  // A mixed inline table: the account's own key keeps the whole of it out, and is said.
  for (const s of excluded) {
    const own = leaves.get(s)!.filter((l) => ruleFor(l.path).kind === 'own')
    if (own.length && own.length < leaves.get(s)!.length) refuse(own[0].path, 'the account\'s own')
  }

  // A server entry with nothing to run or call, or with both, which Codex can not load a file with.
  const named = new Set<string>()
  for (const s of statements) {
    const server = serverOf(s.path)
    if (server !== null) named.add(server)
    if (s.kind === 'key') for (const l of leaves.get(s)!) if (serverOf(l.path) !== null) named.add(l.path[1])
  }
  const loads = loadable([...all.values()])
  const unloadable = toolsOff ? [] : [...named].filter((n) => !loads.has(n))
  const appOwn = [...named].filter((n) => MANAGED_SERVERS.includes(n) && loads.has(n))
  if (!toolsOff) for (const n of appOwn) leftOut.add(`${dotted(['mcp_servers', n])} (the app's own name)`)
  const notCarried = new Set([...unloadable, ...MANAGED_SERVERS])

  const carried = new Map<string, Leaf>()
  for (const s of keys) {
    if (excluded.has(s)) continue
    const own = leaves.get(s)!
    if (own.some((l) => (serverOf(l.path) !== null && notCarried.has(l.path[1])) || (l.path[0] === 'agents' && relativeRoles.has(l.path[1])))) {
      // The other tools written in the same one value stay out with it, so each is named.
      for (const l of own) if (serverOf(l.path) !== null && !notCarried.has(l.path[1])) refuse(l.path, 'in one value with an entry that stays out')
      continue
    }
    for (const l of own) carried.set(l.name, l)
  }
  return { carried, all, leftOut: [...leftOut], unloadable }
}

// ---------------------------------------------------------------------------
// The app's line
// ---------------------------------------------------------------------------

/** `out`: the account took the key out of its file. The hash `off` marks a tool's `enabled = false` of the account's
 *  own that went with the tool, so the tool comes back switched off. */
type Mark = { hash: string; out: boolean }

/** What the app's line says. No line, two of them or one that does not read: nothing. */
function readMarks(lines: readonly string[]): Map<string, Mark> {
  const out = new Map<string, Mark>()
  if (lines.length !== 1) return out
  try {
    const parsed: unknown = JSON.parse(lines[0].slice(lines[0].indexOf('{')))
    for (const [key, v] of Object.entries(parsed as Record<string, unknown>)) {
      const m = typeof v === 'string' ? /^(-?)([0-9a-f]{16}|off)$/.exec(v) : null
      if (m) out.set(key, { out: m[1] === '-' || m[2] === 'off', hash: m[2] })
    }
  } catch { /* none */ }
  return out
}

/** The path of a key as the app's line names it. */
function pathOfName(name: string): Path {
  const read = readTomlStatements(`${name} = 0`)
  return read.ok && read.statements[0]?.kind === 'key' ? read.statements[0].path : []
}

// ---------------------------------------------------------------------------
// The merge
// ---------------------------------------------------------------------------

/** Which of the account's keys the app holds for the user's file, and which are the account's own. */
function ownership(leaves: Leaf[], carried: Map<string, Leaf>, marks: Map<string, Mark>) {
  const app = new Set<string>()
  const byValueOnly = new Set<string>()
  for (const l of leaves) {
    if (l.stmt.inArray) continue
    const user = carried.get(l.name)
    const mark = marks.get(l.name)
    const marked = !!mark && !mark.out && mark.hash === hashOf(l.value)
    if (user && same(user.value, l.value)) {
      app.add(l.name)
      if (!marked) byValueOnly.add(l.name)
    } else if (marked) app.add(l.name)
  }
  // An inline table is the app's only when every key in it is.
  for (const l of leaves) {
    if (app.has(l.name)) continue
    for (const other of leaves) if (other.stmt === l.stmt) app.delete(other.name)
  }
  const groups = new Set<string>()
  const servers = new Set<string>()
  /** A group is the account's own as it stands; a tool's connection takes the whole tool with it. */
  const keep = (g: string, p: Path): void => { groups.add(g); if (serverOf(p) !== null && !howOf(p)) servers.add(p[1]) }
  // So is one the account took a key out of (a key Codex itself drops is not one): nothing of it follows the user's file.
  const held = new Set(leaves.map((l) => l.name))
  for (const [name, mark] of marks) {
    if (held.has(name)) continue
    const p = pathOfName(name)
    const g = groupOf(p)
    if (g !== null && !codexDrops(p, mark.hash)) keep(g, p)
  }
  for (const l of leaves) {
    const g = groupOf(l.path)
    if (g === null || groups.has(g)) continue
    const here = leaves.filter((o) => groupOf(o.path) === g)
    const theirs = [...carried.values()].filter((o) => groupOf(o.path) === g && (held.has(o.name) || (!marks.get(o.name)?.out && !codexDrops(o.path, hashOf(o.value)))))
    const whole = here.length === theirs.length && here.every((o) => theirs.some((t) => t.name === o.name))
    if (here.some((o) => !app.has(o.name) || (byValueOnly.has(o.name) && !whole))) keep(g, l.path)
  }
  for (const l of leaves) {
    const g = groupOf(l.path)
    if ((g !== null && groups.has(g)) || (serverOf(l.path) !== null && servers.has(l.path[1]))) app.delete(l.name)
  }
  const taken = (p: Path): boolean => {
    const g = groupOf(p)
    return (g !== null && groups.has(g)) || (serverOf(p) !== null && servers.has(p[1]))
  }
  return { app, taken }
}

interface Edit { start: number; end: number; text: string }

const lineStart = (src: string, at: number): number => src.lastIndexOf('\n', at - 1) + 1
const lineEnd = (src: string, at: number): number => {
  const nl = src.indexOf('\n', at)
  return nl < 0 ? src.length : nl + 1
}

/** The edit that takes a statement or header out: its lines, but a comment after it stays. */
function removal(src: string, s: { start: number; end: number }): Edit {
  const rest = src.slice(s.end, lineEnd(src, s.end))
  return rest.trim().startsWith('#')
    ? { start: s.start, end: s.end + rest.length - rest.trimStart().length, text: '' }
    : { start: lineStart(src, s.start), end: lineEnd(src, s.end), text: '' }
}

/** A new key: the whole statement of the user's, or one value of an inline table of theirs. */
interface Item { path: Path; raw: string }

interface Merge { text: string; brought: string[]; own: string[]; tookOwn: string[] }

/** `claimed`: what of the user's file would be carried with every choice on, which is what says whose a key is. */
function merge(account: string, statements: TomlStatement[], comments: { start: number; end: number; text: string }[], user: Offered, claimed: Map<string, Leaf>,
  eol: string): Merge {
  const keys = keysOf(statements)
  const leaves = keys.flatMap(leavesOf)
  const held = new Map(leaves.map((l) => [l.name, l]))
  const markLines = comments.filter((c) => c.text.startsWith(MARK_START))
  const marks = readMarks(markLines.map((c) => c.text))
  const { app, taken } = ownership(leaves, claimed, marks)

  const edits: Edit[] = []
  const brought: string[] = []
  const removed: KeyStatement[] = []
  const rewritten = new Map<KeyStatement, string>()
  /** The keys that will stand in the file for the user's. */
  const followed = new Set<string>()
  const own = new Set<string>()
  // Asked of every choice on: a key kept in the account with its choice turned off is the account's own too, and named.
  for (const l of leaves) if (!app.has(l.name) && claimed.has(l.name)) own.add(said(l.path))
  /** The switches of tools the account had turned off, kept while the tool is away from its file. */
  const offKept = new Set([...marks].filter(([name, m]) => m.hash === 'off' && !held.has(name)).map(([name]) => name))
  /** A key of the user's the account never held: not one it took out, and not one of keys it sets itself. */
  const isNew = (l: Leaf): boolean => !held.has(l.name) && !marks.has(l.name) && !taken(l.path)

  for (const s of keys) {
    const mine = leavesOf(s)
    if (!mine.every((l) => app.has(l.name))) continue
    const theirs = mine.map((l) => user.carried.get(l.name))
    // An inline table is closed: a key the user added to it arrives only when the statement is taken out and the
    // user's is brought again.
    const grown = s.value.type === 'table' && [...user.carried.values()].some((u) => under(u.path, s.path) && isNew(u))
    if (!grown && mine.every((l, i) => theirs[i] && same(theirs[i]!.value, l.value))) {
      for (const l of mine) followed.add(l.name)
    } else if (mine.length === 1 && mine[0].path.length === s.path.length && theirs[0]) {
      // Only where the statement is the key itself: an inline table with one key is taken out and brought again.
      const raw = bare(theirs[0].raw)
      edits.push({ start: s.end - s.raw.length, end: s.end, text: raw })
      rewritten.set(s, raw)
      followed.add(mine[0].name)
      brought.push(mine[0].name)
    } else {
      removed.push(s)
    }
  }
  const kept = keys.filter((s) => !removed.includes(s))
  const headers = statements.filter((s): s is Exclude<TomlStatement, KeyStatement> => s.kind !== 'key')

  // What is new to the file.
  const overlaps = (p: Path): boolean =>
    kept.some((s) => under(p, s.path) || under(s.path, p)) || headers.some((h) => under(h.path, p) || (h.kind === 'array-table' && under(p, h.path)))
  const standing = new Set(kept.flatMap(leavesOf).map((l) => l.name))
  const wanted: Leaf[] = []
  for (const l of user.carried.values()) {
    if (standing.has(l.name)) continue
    // Taken out in the account: it stays out. A key Codex dropped was not taken out, so a new value of the user's arrives.
    const mark = marks.get(l.name)
    if (!held.has(l.name) && mark && (!codexDrops(l.path, mark.hash) || hashOf(l.value) === mark.hash)) continue
    if (taken(l.path) || overlaps(l.path)) own.add(said(l.path))
    else wanted.push(l)
  }
  // Nothing is added to a tool that would have nothing to run or call: Codex loads no file with such an entry.
  const runs = connected([...kept.flatMap(leavesOf), ...wanted])
  const adds = wanted.filter((l) => {
    const server = serverOf(l.path)
    if (server === null || runs.has(server)) return true
    own.add(said(l.path))
    return false
  })
  // A tool the account switched off comes back switched off.
  const back = [...offKept].map((name) => ({ name, path: pathOfName(name) }))
    .filter(({ path }) => adds.some((l) => groupOf(l.path) === `server ${path[1]}`))
  const items: Item[] = []
  const done = new Set<KeyStatement>()
  for (const l of adds) {
    if (done.has(l.stmt)) continue
    const whole = l.stmt.value.type === 'table' && leavesOf(l.stmt).every((x) => adds.some((w) => w.name === x.name)) && !overlaps(l.stmt.path) &&
      !back.some(({ path }) => under(path, l.stmt.path))
    if (whole) {
      done.add(l.stmt)
      items.push({ path: l.stmt.path, raw: bare(l.stmt.raw) })
    } else items.push({ path: l.path, raw: bare(l.raw) })
    for (const x of whole ? leavesOf(l.stmt) : [l]) {
      followed.add(x.name)
      brought.push(x.name)
    }
  }
  for (const { name, path } of back) {
    items.push({ path, raw: 'false' })
    offKept.delete(name)
    // The same value as the user's is the user's, as anywhere.
    if (user.carried.get(name)?.value.value === false) followed.add(name)
    else own.add(said(path))
  }

  // A server the app takes out leaves nothing of its entry behind, or Codex could not load the file.
  const emptied = new Set(removed.filter((s) => serverOf(s.path) !== null && !runs.has(s.path[1])).map((s) => s.path[1]))
  // What is left of such an entry is the account's own settings of the tool: they go with it, and only that it was
  // switched off is kept.
  const tookOwn = new Set<string>()
  for (const s of kept) {
    if (serverOf(s.path) === null || !emptied.has(s.path[1])) continue
    removed.push(s)
    tookOwn.add(said(s.path))
    for (const l of leavesOf(s)) {
      followed.delete(l.name)
      if (l.path.length === 3 && l.path[2] === 'enabled' && l.value.type === 'boolean' && !l.value.value) offKept.add(l.name)
    }
  }
  for (const s of removed) edits.push(removal(account, s))

  // Where each new key goes.
  const still = keys.filter((s) => !removed.includes(s))
  const tables = headers.filter((h) => h.kind === 'table' && !h.inArray)
  /** Where each table ends, found once: the account's file can hold a table for every folder the user trusts. */
  const ends = new Map<TomlStatement, number>(headers.map((h, i) => [h, headers[i + 1]?.start ?? account.length]))
  const inTable = (h: TomlStatement, list: KeyStatement[]): KeyStatement[] => {
    const end = ends.get(h)!
    return list.filter((s) => s.start > h.start && s.start < end)
  }
  const filled = new Set<TomlStatement>()
  const added: Array<{ at: number; line: string }> = []
  const newTables = new Map<string, string[]>()
  const atRoot: string[] = []
  const after = (at: number, line: string): void => { added.push({ at, line }) }
  for (const item of items) {
    const parent = item.path.slice(0, -1)
    const last = segment(item.path[item.path.length - 1])
    if (!parent.length) {
      atRoot.push(`${last} = ${item.raw}`)
      continue
    }
    const header = tables.find((h) => dotted(h.path) === dotted(parent))
    if (header) {
      filled.add(header)
      const inside = inTable(header, still)
      after(lineEnd(account, inside.length ? inside[inside.length - 1].end : header.end), `${last} = ${item.raw}`)
      continue
    }
    const beside = still.filter((s) => s.table.length < parent.length && s.path.length > parent.length && under(s.path, parent)).pop()
    if (beside) {
      const h = tables.find((t) => dotted(t.path) === dotted(beside.table))
      if (h) filled.add(h)
      after(lineEnd(account, beside.end), `${dotted(item.path.slice(beside.table.length))} = ${item.raw}`)
      continue
    }
    const at = dotted(parent)
    newTables.set(at, [...(newTables.get(at) ?? []), `${last} = ${item.raw}`])
  }
  if (atRoot.length) {
    const roots = still.filter((s) => !s.table.length)
    let at = account.length
    if (roots.length) at = lineEnd(account, roots[roots.length - 1].end)
    else if (headers.length) {
      at = lineStart(account, headers[0].start)
      while (at > 0 && account.slice(lineStart(account, at - 1), at).trim().startsWith('#')) at = lineStart(account, at - 1)
    }
    for (const line of atRoot) after(at, line)
  }
  for (const h of tables) {
    const inside = inTable(h, keys)
    const gone = inside.filter((s) => removed.includes(s)).length
    const unloadable = serverOf(h.path) !== null && emptied.has(h.path[1])
    const commented = comments.some((c) => !c.text.startsWith(MARK_START) && c.start > h.end && c.start < ends.get(h)!)
    if (unloadable || (gone && gone === inside.length && !filled.has(h) && !commented)) edits.push(removal(account, h))
  }
  for (const c of markLines) edits.push(removal(account, { start: c.start, end: c.end }))

  // The insertions at one place go in as one, before anything taken out from there.
  const places = new Map<number, string[]>()
  for (const a of added) places.set(a.at, [...(places.get(a.at) ?? []), a.line])
  for (const [at, list] of places) {
    const lead = at > 0 && account[at - 1] !== '\n' ? eol : ''
    edits.push({ start: at, end: at, text: lead + list.map((l) => l + eol).join('') })
  }
  edits.sort((a, b) => a.start - b.start || (a.end - a.start) - (b.end - b.start))
  let text = ''
  let from = 0
  for (const e of edits) {
    if (e.start < from) continue
    text += account.slice(from, e.start) + e.text
    from = e.end
  }
  text += account.slice(from)
  const end = (): void => { if (text && !text.endsWith('\n')) text += eol }
  for (const [name, list] of newTables) {
    end()
    text += `[${name}]${eol}` + list.map((l) => l + eol).join('')
  }

  // The line: every key that follows the user's file, and every one the account took out while the user has it.
  const line: Record<string, string> = {}
  for (const l of user.all.values()) {
    const mark = marks.get(l.name)
    if (followed.has(l.name)) line[l.name] = hashOf(user.carried.get(l.name)!.value)
    else if (mark && mark.hash !== 'off' && !held.has(l.name)) line[l.name] = `-${mark.hash}`
  }
  for (const name of offKept) line[name] = 'off'
  // A key the account took out stays marked while the user's file has a key of its group, so the group stays the
  // account's own: without the mark a tool moved from a command to an address would come back at the second start.
  const used = new Set([...user.all.values()].map((l) => groupOf(l.path)))
  for (const [name, mark] of marks) {
    if (held.has(name) || user.all.has(name)) continue
    const group = groupOf(pathOfName(name))
    if (group !== null && used.has(group)) line[name] = `-${mark.hash}`
  }
  if (Object.keys(line).length) {
    end()
    text += CODEX_SETTINGS_MARK + JSON.stringify(line).replace(/\u007f/g, '\\u007f') + eol
  }

  verify(text, account, still.filter((s) => !rewritten.has(s)), followed, user.carried)
  return { text: text.trimEnd() === account.trimEnd() ? account : text, brought, own: [...own], tookOwn: [...tookOwn] }
}

/** The merged text must read, hold every statement of the account's the rules left, byte for byte, and each key that
 *  follows the user's file with the user's value. */
function verify(text: string, account: string, untouched: KeyStatement[], followed: Set<string>, carried: Map<string, Leaf>): void {
  const read = readTomlStatements(text)
  if (!read.ok) throw new Error('unreadable')
  const now = new Map(keysOf(read.statements).flatMap(leavesOf).map((l) => [l.name, l]))
  const exact = new Set(keysOf(read.statements).map((s) => `${dotted(s.path)} ${text.slice(s.start, s.end)}`))
  for (const s of untouched) if (!exact.has(`${dotted(s.path)} ${account.slice(s.start, s.end)}`)) throw new Error('a statement was lost')
  for (const name of followed) {
    const got = now.get(name)
    if (!got || !same(got.value, carried.get(name)!.value)) throw new Error('a value is wrong')
  }
}

const nothing = (extra: Partial<ComposedSettings>): ComposedSettings => ({ text: null, leftOut: [], own: [], ...extra })

function compose(user: string | null, account: string | null, off: readonly string[] = []): ComposedSettings {
  // A byte-order mark stays where it is, outside everything done to the text.
  const mark = account?.startsWith('\uFEFF') ? '\uFEFF' : ''
  const body = account === null ? '' : account.slice(mark.length)
  const theirs = readTomlStatements(user ?? '')
  if (!theirs.ok) {
    return nothing({ refused: `your own Codex settings could not be read at line ${theirs.line}, so nothing was taken`, refusedAt: { file: 'user', line: theirs.line } })
  }
  const mine = readTomlStatements(body)
  if (!mine.ok) {
    return nothing({ refused: `this account's own settings could not be read at line ${mine.line}, so nothing was added`, refusedAt: { file: 'account', line: mine.line } })
  }
  const accountLeaves = keysOf(mine.statements).flatMap(leavesOf)
  const offer = offered(theirs.statements, accountLeaves, off)
  // A choice turned off takes out what equals the user's, also where the app's line was lost with a rewrite of the file.
  const claimed = off.length ? offered(theirs.statements, accountLeaves, []).carried : offer.carried
  const eol = (account || user || '').includes('\r\n') ? '\r\n' : '\n'
  let result: Merge
  try {
    result = merge(body, mine.statements, mine.comments, offer, claimed, eol)
  } catch {
    // Fixed words only: a message could hold text of either file.
    return nothing({ refused: 'the merged settings did not read back as they should, so nothing was written', refusedAt: { file: 'result' } })
  }
  return {
    text: account === null && !result.text ? null : mark + result.text,
    leftOut: offer.leftOut,
    own: result.own,
    brought: [...new Set(result.brought.map((n) => said(offer.all.get(n)!.path)))],
    ...(result.tookOwn.length ? { tookOwn: result.tookOwn } : {}),
    ...(offer.unloadable.length ? { unloadable: offer.unloadable } : {}),
  }
}

/** The user's own instructions (#866): the name an added account's folder holds them under, here and on a machine
 *  (remote-launch.ts shares that name), and Codex's own order for the user's folder: AGENTS.override.md before
 *  AGENTS.md, the first that is a file with text (codex-rs/codex-home instructions, 0.153.4 and 0.179.0). */
export const CODEX_INSTRUCTIONS: ProviderInstructionsFile = Object.freeze({ file: 'AGENTS.md', readFirst: Object.freeze(['AGENTS.override.md']) })

export const CODEX_SETTINGS: ProviderSettingsPart = Object.freeze({
  file: 'config.toml',
  accountFolder: '',
  whole: false,
  instructions: CODEX_INSTRUCTIONS,
  choices: Object.freeze([Object.freeze({
    id: CODEX_TOOLS_CHOICE,
    label: 'Use the tools from your own Codex settings',
    help: 'A tool runs with this account. A token in your settings is copied with it.',
  })]),
  compose,
})
