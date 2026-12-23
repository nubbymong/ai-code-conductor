// The user's own Codex settings in an account the app added (ADR-068, #846): what the account's config.toml holds
// after the app has merged the user's config.toml into it. Text in, text out; no disk, no program.
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readTomlStatements, type TomlValue } from '../../../../src/main/toml-statements'
import { CODEX_SETTINGS_MARK, CODEX_SETTINGS, codexKeyRule } from '../../../../src/main/providers/codex/settings'
import { CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION } from '../../../../src/main/providers/codex/cli-contract'
import { CODEX_SHARED_FILES } from '../../../../src/main/providers/codex/remote-launch'

/** On: a file the app wrote (it has the app's line) does not read back. */
const broken = vi.hoisted(() => ({ readBack: false }))
/** On: how often anything asks a statement where it begins is counted, which says how often the file is searched. */
const searched = vi.hoisted(() => ({ on: false, reads: 0 }))
vi.mock('../../../../src/main/toml-statements', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/main/toml-statements')>()
  const counted = (s: object & { start: number }) => Object.defineProperty({ ...s }, 'start', { enumerable: true, get: () => { searched.reads++; return s.start } })
  return {
    ...real,
    readTomlStatements: (text: string) => {
      if (broken.readBack && text.includes('# AI Code Conductor')) return { ok: false as const, line: 1 }
      const read = real.readTomlStatements(text)
      return searched.on && read.ok ? { ...read, statements: read.statements.map(counted) } : read
    },
  }
})

const lines = (...l: string[]): string => l.join('\n') + '\n'

const compose = (user: string | null, account: string | null, off?: string[]) =>
  CODEX_SETTINGS.compose(user, account, off)

/** The merged file of an account that is composed as the app composes it at a start. */
function merged(user: string | null, account: string | null = null, off?: string[]): string {
  const out = compose(user, account, off)
  expect(out.refused).toBeUndefined()
  return out.text ?? account ?? ''
}

function plain(v: TomlValue): unknown {
  if (v.type === 'array') return v.value.map(plain)
  if (v.type === 'table') return Object.fromEntries(v.value.map(([k, x]) => [k, plain(x)]))
  return v.value
}

/** Every value the file holds, by its dotted path, as a program that reads it would see it. */
function values(text: string): Record<string, unknown> {
  const read = readTomlStatements(text)
  if (!read.ok) throw new Error(`the composed file does not read, line ${read.line}:\n${text}`)
  const out: Record<string, unknown> = {}
  const add = (path: string[], v: TomlValue): void => {
    if (v.type === 'table' && v.value.length) for (const [k, x] of v.value) add([...path, k], x)
    else out[path.join('.')] = plain(v)
  }
  for (const s of read.statements) if (s.kind === 'key') add(s.path, s.value)
  return out
}

/** The app's line: the keys it says it brought, each with its hash ('-' first: the account took it out). */
function mine(text: string): Record<string, string> {
  const found = text.split(/\r?\n/).filter((l) => l.startsWith(CODEX_SETTINGS_MARK))
  expect(found.length).toBeLessThan(2)
  return found.length ? JSON.parse(found[0].slice(CODEX_SETTINGS_MARK.length)) : {}
}

/** The account's file with one line replaced, as a user or the program would change it. */
const changed = (text: string, from: string, to: string): string => {
  expect(text).toContain(from)
  return text.replace(from, to)
}

describe('the part', () => {
  it('is the account\'s config.toml, kept in place and never written whole', () => {
    expect([CODEX_SETTINGS.file, CODEX_SETTINGS.accountFolder, CODEX_SETTINGS.whole]).toEqual(['config.toml', '', false])
  })

  it('offers one choice, the user\'s own tools, with a label and a help line about a token', () => {
    expect(CODEX_SETTINGS.choices.map((c) => c.id)).toEqual(['tools'])
    expect(CODEX_SETTINGS.choices[0].label).toMatch(/tools from your own Codex settings/i)
    expect(CODEX_SETTINGS.choices[0].help).toMatch(/token/i)
  })

  it('writes nothing where the user has no file and the account none', () => {
    expect(compose(null, null)).toMatchObject({ text: null, leftOut: [], own: [] })
  })
})

describe('the merge, rule by rule', () => {
  const user = lines('approval_policy = "never"', '', '[tui]', 'animations = false')

  it('brings a key the account lacks and names it in its line, written last (rule 6)', () => {
    const out = merged(user, null)
    expect(values(out)).toEqual({ approval_policy: 'never', 'tui.animations': false })
    expect(Object.keys(mine(out))).toEqual(['approval_policy', 'tui.animations'])
    expect(out.trimEnd().split('\n').at(-1)!.startsWith(CODEX_SETTINGS_MARK)).toBe(true)
    expect(compose(user, null).brought).toEqual(['approval_policy', 'tui.animations'])
  })

  it('takes a key the account holds with the same value as the app\'s, so it follows the user\'s file (rule 1)', () => {
    const account = lines('approval_policy = "never"')
    const first = merged(user, account)
    expect(mine(first)).toHaveProperty('approval_policy')
    const later = merged(changed(user, '"never"', '"on-request"'), first)
    expect(values(later).approval_policy).toBe('on-request')
  })

  it('leaves a key the account set with another value as the account\'s own, and names it (rule 2)', () => {
    const account = lines('approval_policy = "untrusted" # mine')
    const out = compose(user, account)
    expect(values(out.text!).approval_policy).toBe('untrusted')
    expect(out.text).toContain('approval_policy = "untrusted" # mine')
    expect(mine(out.text!)).not.toHaveProperty('approval_policy')
    expect(out.own).toEqual(['approval_policy'])
  })

  it('follows the user\'s file for a key it brought: a new value, and gone when the user takes it out (rule 3)', () => {
    const first = merged(user, lines('# the account\'s', 'history.persistence = "none"'))
    const next = merged(changed(user, 'false', 'true'), first)
    expect(values(next)['tui.animations']).toBe(true)
    const gone = merged(lines('approval_policy = "never"'), next)
    expect(values(gone)).toEqual({ approval_policy: 'never', 'history.persistence': 'none' })
    expect(gone).not.toContain('[tui]')
    expect(gone).toContain('# the account\'s')
    expect(mine(gone)).toEqual({ approval_policy: mine(first).approval_policy })
  })

  it('takes out a key it brought when the user\'s own file is gone', () => {
    const first = merged(user, lines('history.persistence = "none"'))
    const out = merged(null, first)
    expect(out).toBe(lines('history.persistence = "none"'))
  })

  it('leaves a brought key the account changed as the account\'s own, out of the line (rule 4)', () => {
    const first = merged(user, null)
    const edited = changed(first, 'approval_policy = "never"', 'approval_policy = "untrusted"')
    const out = compose(changed(user, '"never"', '"on-failure"'), edited)
    expect(values(out.text!).approval_policy).toBe('untrusted')
    expect(mine(out.text!)).not.toHaveProperty('approval_policy')
    expect(out.own).toContain('approval_policy')
  })

  it('keeps a brought key the account took out, and marks it while the user has it (rule 5)', () => {
    const first = merged(user, null)
    const without = changed(first, 'approval_policy = "never"\n', '')
    const out = merged(user, without)
    expect(values(out)).not.toHaveProperty('approval_policy')
    expect(mine(out).approval_policy.startsWith('-')).toBe(true)
    expect(values(merged(changed(user, '"never"', '"on-request"'), out))).not.toHaveProperty('approval_policy')
    const dropped = merged(lines('[tui]', 'animations = false'), out)
    expect(mine(dropped)).not.toHaveProperty('approval_policy')
    expect(values(merged(user, dropped)).approval_policy).toBe('never')
  })

  it('leaves the account\'s form where the two files overlap without being the same (rule 7)', () => {
    const account = lines('features = { apps = true }')
    const out = compose(lines('[features]', 'unified_exec = true'), account)
    expect(out.text ?? account).toBe(account)
    expect(out.own).toContain('features.unified_exec')
  })

  it('does not put a table where the account has a single value, or the other way round', () => {
    const account = lines('tools = 1')
    expect(merged(lines('[tools]', 'view_image = true'), account)).toBe(account)
    const table = lines('[history]', 'persistence = "none"')
    expect(merged(lines('history = "x"'), table)).toBe(table)
  })

  it('takes an inline table of the account as the app\'s only when every key in it is', () => {
    const user = lines('sandbox_workspace_write = { network_access = true, exclude_slash_tmp = true }')
    const first = merged(user, null)
    expect(first).toContain('sandbox_workspace_write = { network_access = true, exclude_slash_tmp = true }')
    const next = merged(lines('sandbox_workspace_write = { network_access = false }'), first)
    expect(values(next)).toEqual({ 'sandbox_workspace_write.network_access': false })
    const edited = changed(first, 'exclude_slash_tmp = true', 'exclude_slash_tmp = false')
    const kept = merged(lines('sandbox_workspace_write = { network_access = false }'), edited)
    expect(values(kept)).toEqual(values(edited))
    expect(mine(kept)).toEqual({})
  })

  it('writes a value as the user wrote it, without the user\'s comments', () => {
    const user = lines('# mine alone', 'project_doc_fallback_filenames = [ # which', '  \'A.md\', # first', ']', 'project_doc_max_bytes = 65_536 # enough')
    const out = merged(user, null)
    expect(out).toContain('65_536')
    expect(out).toContain('\'A.md\',')
    expect(out).not.toContain('#  ')
    expect(out).not.toContain('which')
    expect(out).not.toContain('first')
    expect(out).not.toContain('mine alone')
    expect(out).not.toContain('enough')
    expect(values(out)).toEqual(values(user))
  })

  it('writes a key under the account\'s own table header, beside its dotted keys, or under a new header at the end', () => {
    const account = lines('[features]', 'apps = false', '', '[history]', 'persistence = "none"')
    const out = merged(lines('model = "m"', '[features]', 'unified_exec = true', '[tui]', 'animations = false'), account)
    expect(out).toContain('[features]\napps = false\nunified_exec = true')
    expect(out.indexOf('model = "m"')).toBeLessThan(out.indexOf('[features]'))
    expect(out.indexOf('[tui]')).toBeGreaterThan(out.indexOf('[history]'))
    expect(values(out)).toMatchObject({ model: 'm', 'features.unified_exec': true, 'tui.animations': false, 'features.apps': false })

    const dotted = lines('features.apps = false')
    const beside = merged(lines('[features]', 'unified_exec = true'), dotted)
    expect(beside).toContain('features.apps = false\nfeatures.unified_exec = true')

    const sub = lines('[features]', 'multi_agent_v2.enabled = true')
    const nested = merged(lines('[features.multi_agent_v2]', 'usage_hint_enabled = false'), sub)
    expect(values(nested)).toMatchObject({ 'features.multi_agent_v2.enabled': true, 'features.multi_agent_v2.usage_hint_enabled': false })
  })

  it('writes a key whose name needs quotes so that it reads back as the same name', () => {
    const user = lines('[tui.model_availability_nux]', '[permissions."my profile".filesystem]', '"/srv/a b" = "read"', '[shell_environment_policy.set]', '"A.B" = "1"')
    const out = merged(user, null)
    expect(values(out)).toEqual({ 'permissions.my profile.filesystem./srv/a b': 'read', 'shell_environment_policy.set.A.B': '1' })
    expect(merged(user, out)).toBe(out)
  })

  it('gives the same file from the same input twice, keeping the account\'s comments, order, blank lines and CRLF', () => {
    const account = ['# top', 'history.persistence = "none"', '', '[features] # mine', 'apps = false # off', ''].join('\r\n')
    const out = merged(user, account)
    expect(out.startsWith('# top\r\nhistory.persistence = "none"\r\n')).toBe(true)
    expect(out).toContain('[features] # mine\r\napps = false # off\r\n')
    expect(out.replace(/\r\n/g, '')).not.toContain('\n')
    expect(merged(user, out)).toBe(out)
    expect(compose(user, out).brought).toEqual([])
  })

  it('keeps a byte-order mark the account\'s file starts with', () => {
    const out = merged(user, '\uFEFFhistory.persistence = "none"\n')
    expect(out.charCodeAt(0)).toBe(0xfeff)
    expect(merged(user, out)).toBe(out)
  })

  it('finds its line wherever it stands and puts it back at the end; two of them count as none', () => {
    const first = merged(user, null)
    const line = first.trimEnd().split('\n').at(-1)!
    const moved = line + '\n' + first.replace(line + '\n', '') + 'history.persistence = "none"\n'
    const out = merged(changed(user, '"never"', '"on-request"'), moved)
    expect(values(out).approval_policy).toBe('on-request')
    expect(out.trimEnd().split('\n').at(-1)!.startsWith(CODEX_SETTINGS_MARK)).toBe(true)
    expect(mine(out)).toHaveProperty('approval_policy')

    const twice = merged(changed(user, '"never"', '"on-failure"'), first + line + '\n')
    expect(values(twice).approval_policy).toBe('never')
    expect(mine(twice)).not.toHaveProperty('approval_policy')
  })
})

describe('a table the app brought as one inline value', () => {
  it.each([
    ['a switch', 'features = { sleep_tool = true }', 'features = { sleep_tool = false }', 'features.sleep_tool', false],
    ['a tool\'s one variable', '[mcp_servers.mine]\ncommand = "run"\nenv = { KEY = "one" }', '[mcp_servers.mine]\ncommand = "run"\nenv = { KEY = "two" }', 'mcp_servers.mine.env.KEY', 'two'],
    ['the same key moved under a header', 'features = { sleep_tool = true }', '[features]\nsleep_tool = false', 'features.sleep_tool', false],
  ])('follows the user\'s new value of its one key: %s', (_what, before, after, key, value) => {
    const first = merged(`${before}\n`, null)
    const out = compose(`${after}\n`, first)
    expect(out.refused).toBeUndefined()
    expect(values(out.text!)).toEqual(values(`${after}\n`))
    expect(values(out.text!)[key]).toBe(value)
    expect(mine(out.text!)).toHaveProperty([key])
    expect(merged(`${after}\n`, out.text)).toBe(out.text)
  })

  it.each([
    ['a switch, inline', 'features = { sleep_tool = true }', 'features = { sleep_tool = true, apps = false }', 'features.apps'],
    ['a switch, under a header', 'features = { sleep_tool = true }', '[features]\nsleep_tool = true\napps = false', 'features.apps'],
    ['a tool\'s variable, inline', '[mcp_servers.mine]\ncommand = "run"\nenv = { A = "1" }', '[mcp_servers.mine]\ncommand = "run"\nenv = { A = "1", B = "2" }', 'mcp_servers.mine.env.B'],
    ['a tool\'s variable, under a header', '[mcp_servers.mine]\ncommand = "run"\nenv = { A = "1" }', '[mcp_servers.mine]\ncommand = "run"\n[mcp_servers.mine.env]\nA = "1"\nB = "2"', 'mcp_servers.mine.env.B'],
  ])('takes a key the user adds to it: %s', (_what, before, after, added) => {
    const first = merged(`${before}\n`, null)
    const out = merged(`${after}\n`, first)
    expect(values(out)).toEqual(values(`${after}\n`))
    expect(mine(out)).toHaveProperty([added])
    expect(merged(`${after}\n`, out)).toBe(out)
  })

  it('takes a new key and leaves out the one the account took out of it', () => {
    const first = merged(lines('features = { sleep_tool = true, apps = true }'), null)
    const without = changed(first, 'features = { sleep_tool = true, apps = true }', 'features = { sleep_tool = true }')
    const user = lines('features = { sleep_tool = true, apps = true, unified_exec = true }')
    const out = merged(user, without)
    expect(values(out)).toEqual({ 'features.sleep_tool': true, 'features.unified_exec': true })
    expect(merged(user, out)).toBe(out)
  })

  it('leaves it alone when the new key belongs to keys the account sets itself', () => {
    const first = merged(lines('features = { sleep_tool = true }'), null)
    const own = `web_search = "cached"\n${first}`
    const out = compose(lines('features = { sleep_tool = true, web_search_request = true }'), own)
    expect(out.text ?? own).toBe(own)
    expect(out.own).toContain('features.web_search_request')
  })

  it('a merged file that does not read back is said of the result, not of a file the user could mend', () => {
    broken.readBack = true
    let out: ReturnType<typeof compose>
    try { out = compose(lines('approval_policy = "never"'), lines('a = 1')) } finally { broken.readBack = false }
    expect(out).toMatchObject({ text: null, refusedAt: { file: 'result' } })
  })
})

describe('after the program has written the account\'s file anew', () => {
  const user = lines('approval_policy = "never"', 'sandbox_workspace_write = { network_access = true }', '[tui]', 'animations = false')
  /** What Codex's /import leaves: no comment, so no app's line; tables as tables; strings in other quotes. */
  const rewritten = lines('approval_policy = \'never\'', '', '[sandbox_workspace_write]', 'network_access = true', '', '[tui]', 'animations = false')

  it('takes the unchanged keys as the app\'s again, so a key the user then removes goes', () => {
    const first = merged(user, rewritten)
    const out = merged(lines('[tui]', 'animations = false'), first)
    expect(values(out)).toEqual({ 'tui.animations': false })
  })

  it('and a key the user then changes gets the new value', () => {
    const first = merged(user, rewritten)
    const out = merged(changed(user, 'network_access = true', 'network_access = false'), first)
    expect(values(out)['sandbox_workspace_write.network_access']).toBe(false)
  })

  it('a key changed before the first of those two starts stays the account\'s own and is named', () => {
    const out = compose(changed(user, '"never"', '"on-request"'), rewritten)
    expect(values(out.text!).approval_policy).toBe('never')
    expect(out.own).toContain('approval_policy')
  })
})

describe('keys that are used together are taken or left whole', () => {
  // [name, key A, the user's value, the account's other value, key B, the user's value, the account's other value]
  const groups: Array<[string, string, string, string, string, string, string]> = [
    ['sandbox mode and workspace settings', 'sandbox_mode', '"read-only"', '"workspace-write"', 'sandbox_workspace_write.network_access', 'true', 'false'],
    ['permission profiles', 'default_permissions', '"a"', '"z"', 'permissions.a.description', '"b"', '"c"'],
    ['environment filters', 'shell_environment_policy.exclude', '["A"]', '["Z"]', 'shell_environment_policy.include_only', '["B"]', '["C"]'],
    ['environment filter forms', 'shell_environment_policy.filters', '[{ pattern = "A" }]', '[{ pattern = "Z" }]', 'shell_environment_policy.exclude', '["B"]', '["C"]'],
    ['the key map', 'tui.keymap.chat.interrupt_turn', '"a"', '"z"', 'tui.keymap.global.open_transcript', '"b"', '"c"'],
    ['web search', 'web_search', '"live"', '"cached"', 'features.web_search_request', 'true', 'false'],
    ['instructions', 'instructions', '"a"', '"z"', 'model_instructions_file', '"/b.md"', '"/c.md"'],
    ['compact prompt', 'compact_prompt', '"a"', '"z"', 'experimental_compact_prompt_file', '"/b.md"', '"/c.md"'],
    ['model and effort', 'model', '"a"', '"z"', 'model_reasoning_effort', '"low"', '"high"'],
    ['agent threads', 'agents.max_threads', '2', '9', 'features.multi_agent_v2.max_concurrent_threads_per_session', '3', '4'],
    ['memories', 'memories.no_memories_if_mcp_or_web_search', 'true', 'false', 'memories.disable_on_external_context', 'true', 'false'],
    ['starfield', 'tui.whimsy', 'true', 'false', 'tui.effects.starfield', 'true', 'false'],
    ['old name of a size', 'ghost_snapshot.ignore_untracked_files_over_bytes', '1', '9', 'ghost_snapshot.ignore_large_untracked_files', '2', '3'],
    ['old name of a folder count', 'ghost_snapshot.large_untracked_dir_warning_threshold', '1', '9', 'ghost_snapshot.ignore_large_untracked_dirs', '2', '3'],
    ['apps', 'features.connectors', 'true', 'false', 'features.apps', 'true', 'false'],
    ['multi agent', 'features.collab', 'true', 'false', 'features.multi_agent', 'true', 'false'],
    ['memory feature', 'features.memory_tool', 'true', 'false', 'features.memories', 'true', 'false'],
    ['image generation', 'features.imagegenext', 'true', 'false', 'features.image_generation', 'true', 'false'],
    ['permission approvals', 'features.request_permissions', 'true', 'false', 'features.exec_permission_approvals', 'true', 'false'],
    ['unified exec', 'experimental_use_unified_exec_tool', 'true', 'false', 'features.unified_exec', 'true', 'false'],
    ['unified exec feature', 'features.experimental_use_unified_exec_tool', 'true', 'false', 'features.unified_exec', 'true', 'false'],
    ['rollout budget', 'features.rollout_budget.limit_tokens', '100', '9', 'features.rollout_budget.reminder_at_remaining_tokens', '[10]', '[1]'],
    ['agent waits, shortest and longest', 'features.multi_agent_v2.min_wait_timeout_ms', '1000', '2000', 'features.multi_agent_v2.max_wait_timeout_ms', '50000', '60000'],
    ['agent waits, usual and longest', 'features.multi_agent_v2.default_wait_timeout_ms', '3000', '4000', 'features.multi_agent_v2.max_wait_timeout_ms', '50000', '60000'],
    ['a tool\'s connection', 'mcp_servers.m.args', '["a"]', '["b"]', 'mcp_servers.m.command', '"run"', '"other"'],
  ]

  it.each(groups)('%s: one key the account sets keeps every key of the user\'s group out', (_n, a, va, a2, b, vb, b2) => {
    const user = lines(`${a} = ${va}`, `${b} = ${vb}`)
    for (const [key, value] of [[a, a2], [b, b2]]) {
      const account = lines(`${key} = ${value}`)
      const out = compose(user, account)
      expect(out.text ?? account, key).toBe(account)
    }
    expect(Object.keys(values(merged(user, null))).sort()).toEqual([a, b].sort())
  })

  it.each(groups)('%s: what the app brought becomes the account\'s own once the account changes one of them', (_n, a, va, a2, b, vb, b2) => {
    const first = merged(lines(`${a} = ${va}`, `${b} = ${vb}`), null)
    const own = b.slice(b.lastIndexOf('.') + 1)
    const edited = changed(first, `${own} = ${vb}`, `${own} = ${b2}`)
    const out = merged(lines(`${a} = ${a2}`), edited)
    expect(values(out)).toEqual(values(edited))
    expect(mine(out)).toEqual({})
  })

  it('a key the account holds with the user\'s value, but without the rest of the user\'s group, is the account\'s own', () => {
    const user = lines('sandbox_mode = "workspace-write"', '[sandbox_workspace_write]', 'network_access = true')
    const account = lines('sandbox_mode = "workspace-write"')
    const out = compose(user, account)
    expect(out.text ?? account).toBe(account)
    expect(out.own).toContain('sandbox_workspace_write.network_access')
  })

  it('a key the user adds to a group the app brought is brought too', () => {
    const first = merged(lines('sandbox_mode = "workspace-write"'), null)
    const out = merged(lines('sandbox_mode = "workspace-write"', '[sandbox_workspace_write]', 'network_access = true'), first)
    expect(values(out)['sandbox_workspace_write.network_access']).toBe(true)
  })

  it.each(groups)('%s: a key taken out in the account leaves the rest as they were, whatever the user then does', (_n, a, va, a2, b, vb, b2) => {
    const first = merged(lines(`${a} = ${va}`, `${b} = ${vb}`), null)
    const gone = changed(first, `${a.slice(a.lastIndexOf('.') + 1)} = ${va}\n`, '')
    for (const later of [lines(`${a} = ${a2}`, `${b} = ${b2}`), lines(`${b} = ${b2}`), lines(`${a} = ${va}`), lines(`${a} = ${va}`, `${b} = ${b2}`)]) {
      const once = merged(later, gone)
      expect(values(once), later).toEqual(values(gone))
      expect(values(merged(later, once)), later).toEqual(values(gone))
    }
  })
})

describe('what never crosses from the user\'s file, and is said', () => {
  const refused: Record<string, string[]> = {
    'sign-in': ['cli_auth_credentials_store = "file"', 'forced_login_method = "api"', 'forced_chatgpt_workspace_id = "w"',
      'features.secret_auth_storage = true', 'features.chatgpt_account_switching = true', 'features.use_agent_identity = true', 'features.runtime_agent_instances = true'],
    'another provider': ['model_provider = "openai"', 'model_providers.x.name = "x"', 'oss_provider = "ollama"', 'model_catalog_json = "/c.json"',
      'apps_mcp_product_sku = "s"', 'responses_api_metadata = "m"'],
    'an address': ['openai_base_url = "https://a"', 'chatgpt_base_url = "https://a"', 'experimental_realtime_ws_base_url = "wss://a"',
      'experimental_thread_store = "x"', 'otel.environment = "e"', 'features.multi_agent_v2.message_board_remote.bearer_token_env_var = "V"',
      'features.network_proxy.credential_broker = true', 'features.network_proxy.credentials.a.auth = ["x"]', 'features.psp = true',
      'some_endpoint = "https://a"', 'a.url = "https://a"', 'b.endpoint = "https://a"', 'c.token_url.d = 1'],
    'a folder': ['log_dir = "/l"', 'sqlite_home = "/s"', 'features.local_thread_store_compression = true', 'features.background_paginated_rollout_migration = true'],
    'a program that runs by itself': ['hooks.Stop = [{ hooks = [{ type = "command", command = "x" }] }]', 'features.hooks = true',
      'features.codex_hooks = true', 'features.chronicle = true', 'features.telepathy = true'],
    'a profile': ['profile = "p"', 'profiles.p.model = "m"'],
    'a relative path': ['model_instructions_file = "notes.md"', 'experimental_compact_prompt_file = "./c.md"',
      'agents.helper.config_file = "roles/h.toml"', 'sandbox_workspace_write.writable_roots = ["/ok", "rel"]'],
  }

  it.each(Object.entries(refused))('%s', (_kind, keys) => {
    for (const key of keys) {
      const name = key.slice(0, key.indexOf(' = '))
      const out = compose(lines(key), null)
      expect(out.text, key).toBeNull()
      expect(out.leftOut.join('\n'), key).toContain(name.startsWith('hooks.') ? 'hooks' : name)
    }
  })

  it('and once more when it stands inside an inline table: the whole table stays out, named with that key', () => {
    for (const [user, key] of [
      ['features = { apps = true, hooks = true }', 'features.hooks'],
      ['features = { apps = true, secret_auth_storage = true }', 'features.secret_auth_storage'],
      ['features = { apps = true, multi_agent_v2 = { message_board_remote = { url = "https://a" } } }', 'features.multi_agent_v2.message_board_remote'],
      ['x = { y = 1, z_url = "https://a" }', 'x.z_url'],
      ['features = { apps = true, network_proxy = { credentials = {} } }', 'features.network_proxy.credentials'],
      ['list = [{ endpoint = "https://a" }]', 'list.endpoint'],
    ]) {
      const out = compose(lines(user), null)
      expect(out.text, user).toBeNull()
      expect(out.leftOut.join('\n'), user).toContain(key)
    }
  })

  it('takes the two proxies the user set for the sandbox, and variables of any name the user set for commands', () => {
    const user = lines('[features.network_proxy]', 'enabled = true', 'proxy_url = "http://localhost:1"', 'socks_url = "socks5://localhost:2"',
      '[shell_environment_policy.set]', 'API_URL = "https://a"', 'MY_ENDPOINT = "e"', '[agents.fetch_url]', 'description = "d"', '[permissions.gate_endpoint]', 'description = "d"')
    expect(values(merged(user, null))).toEqual(values(user))
  })

  it('takes the rest of the sanitised list the plan names as carried', () => {
    const user = lines('features.respect_system_proxy = true', 'features.system_proxy_fallback = true', 'features.credential_masking = true',
      'features.guardianv3.max_instruction_tokens = 5', 'features.shell_snapshot = false', 'tui.keymap.chat.next_permission_mode = "x"',
      'shell_environment_policy.experimental_use_profile = true', 'project_doc_max_bytes = 65536', 'sandbox_mode = "workspace-write"',
      'approval_policy = "never"', 'web_search = "live"', 'memories.generate_memories = false', 'analytics.enabled = false', 'brand_new_key = 1',
      'model_instructions_file = "~/i.md"', 'experimental_compact_prompt_file = "C:\\\\c.md"', 'agents.h.config_file = "/h.toml"',
      'sandbox_workspace_write.writable_roots = ["/a", "D:/b", "~/c"]')
    expect(values(merged(user, null))).toEqual(values(user))
  })

  it('a role whose file stays out stays out whole', () => {
    const user = lines('[agents.helper]', 'description = "d"', 'config_file = "roles/h.toml"', '[agents.other]', 'description = "e"')
    expect(values(merged(user, null))).toEqual({ 'agents.other.description': 'e' })
  })

  it('an array of tables is not carried', () => {
    const out = compose(lines('[[later]]', 'name = "a"'), null)
    expect(out.text).toBeNull()
    expect(out.leftOut.join()).toContain('later')
  })

  it('the account\'s own things are not carried and not said, and an inline table of nothing else is not said either', () => {
    for (const user of [
      lines('projects."/p".trust_level = "trusted"', 'notice.hide_full_access_warning = true', 'tui.model_availability_nux.m = 1',
        'windows.sandbox = "elevated"', 'features.elevated_windows_sandbox = true', 'features.experimental_windows_sandbox = true',
        'features.enable_experimental_windows_sandbox = true', 'features.windows_sandbox_service = true', 'hooks.state.x.enabled = false',
        'plugins.p.enabled = true', 'marketplaces.m.source = "x"', 'apps.a.enabled = true', 'tool_suggest.disabled_tools = []', '[[skills.config]]', 'path = "/t"'),
      lines('windows = { sandbox = "elevated" }', 'skills = { config = [{ path = "/s", enabled = false }] }'),
      lines('windows.allow_mxc = false'),
    ]) {
      const out = compose(user, null)
      expect(out.text, user).toBeNull()
      expect(out.leftOut, user).toEqual([])
    }
  })

  describe('the model and its limits, only when the user chose them for another provider', () => {
    const model = ['model = "m"', 'review_model = "r"', 'model_context_window = 32000', 'model_reasoning_effort = "low"',
      'plan_mode_reasoning_effort = "low"', 'agents.default_subagent_reasoning_effort = "low"', 'tool_output_token_limit = 100', 'memories.extract_model = "x"']
    const names = model.map((l) => l.slice(0, l.indexOf(' = ')))

    it('a provider of the user\'s own with a small window: none of them', () => {
      const out = compose(lines('model_provider = "other"', ...model, 'approval_policy = "never"'), null)
      expect(Object.keys(values(out.text!))).toEqual(['approval_policy'])
      for (const n of names) expect(out.leftOut.join('\n')).toContain(n)
    })

    it('an address and no provider: none of them', () => {
      expect(compose(lines('openai_base_url = "https://a"', ...model), null).text).toBeNull()
    })

    it('a provider set in the account\'s own file: none of them', () => {
      const account = lines('model_provider = "other"')
      const out = compose(lines(...model), account)
      expect(out.text ?? account).toBe(account)
    })

    it('openai named, or oss_provider alone: they are carried', () => {
      for (const first of ['model_provider = "openai"', 'oss_provider = "ollama"']) {
        expect(Object.keys(values(merged(lines(first, ...model), null))).sort(), first).toEqual([...names].sort())
      }
    })

    it('a model already brought goes when the user turns to another provider', () => {
      const first = merged(lines(...model), null)
      expect(merged(lines('model_provider = "other"', ...model), first)).toBe('')
    })
  })
})

describe('the user\'s own tools', () => {
  const TOKEN = 'tok-standIn-5f31'
  const user = lines('notify = ["n", "--x"]', 'mcp_oauth_credentials_store = "file"',
    '[mcp_servers.mine]', 'command = "run"', 'args = ["a"]', '[mcp_servers.mine.env]', `API_TOKEN = "${TOKEN}"`,
    '[mcp_servers.web]', 'url = "https://tools.example/mcp"', 'bearer_token_env_var = "V"',
    '[mcp_servers.web.http_headers]', `Authorization = "${TOKEN}"`)

  it('are carried by default, whole, address and token and all', () => {
    const out = merged(user, null)
    expect(values(out)).toEqual(values(user))
    expect(mine(out)).toHaveProperty(['mcp_servers.web.url'])
    expect(out.split('\n').filter((l) => l.startsWith('#')).join()).not.toContain(TOKEN)
  })

  it('are named in what the app says by their own name only, never by a key inside them', () => {
    const on = compose(user, null)
    expect(on.brought).toEqual(['notify', 'mcp_oauth_credentials_store', 'mcp_servers.mine', 'mcp_servers.web'])
    const own = compose(user, lines('[mcp_servers.mine]', 'command = "own"'))
    expect(own.own).toEqual(['mcp_servers.mine'])
    const said = JSON.stringify([on.brought, on.leftOut, on.own, own.own, own.leftOut, compose(user, null, ['tools']).leftOut])
    for (const inside of ['API_TOKEN', 'Authorization', 'env', 'http_headers', 'tools.example', TOKEN]) expect(said, inside).not.toContain(inside)
  })

  it('a key that is a folder is named only as far as the folder', () => {
    const out = compose(lines('[permissions.p.filesystem]', '"/home/someone/notes" = "read"'), null)
    expect(out.brought).toEqual(['permissions.p.filesystem'])
  })

  it('are left out when the user turns the choice off, every one and notify, and said by name only', () => {
    const out = compose(user, null, ['tools'])
    expect(out.text).toBeNull()
    expect(out.leftOut.join()).toContain('notify')
    expect(out.leftOut.join()).toContain('mcp_servers.mine')
    expect(JSON.stringify(out)).not.toContain(TOKEN)
  })

  it('go from the account at its next start when turned off, and come back when turned on', () => {
    const account = lines('history.persistence = "none"')
    const on = merged(user, account)
    const off = merged(user, on, ['tools'])
    expect(off).toBe(account)
    expect(values(merged(user, off))).toEqual({ ...values(user), 'history.persistence': 'none' })
  })

  it('off takes out what equals the user\'s even after the program wrote the file anew and the app\'s line was lost', () => {
    const imported = merged(user, null).split('\n').filter((l) => !l.startsWith('#')).join('\n')
    const off = merged(user, imported, ['tools'])
    expect(Object.keys(values(off)).filter((k) => k.startsWith('mcp_') || k === 'notify')).toEqual([])
    expect(off).not.toContain(TOKEN)
    expect(merged(user, off, ['tools'])).toBe(off)
    // A tool of the same name that runs something else is the account's own, and stays.
    const other = merged(user, changed(imported, 'command = "run"', 'command = "own"'), ['tools'])
    expect(values(other)['mcp_servers.mine.command']).toBe('own')
    expect(values(other)).not.toHaveProperty(['mcp_servers.web.url'])
  })

  it('a server the account takes out stays out, on or off', () => {
    const on = merged(user, null)
    const without = on.replace(/\[mcp_servers\.web\][\s\S]*?(?=\n#|$)/, '')
    const again = merged(user, without)
    expect(values(again)).not.toHaveProperty(['mcp_servers.web.url'])
    const offOn = merged(user, merged(user, again, ['tools']))
    expect(values(offOn)).not.toHaveProperty(['mcp_servers.web.url'])
  })

  it.each([[undefined], [['tools']]])('an account\'s own tool of the same name wins (left out: %j)', (off) => {
    const account = lines('[mcp_servers.mine]', 'command = "own"')
    const out = merged(user, account, off)
    const got = values(out)
    expect(got['mcp_servers.mine.command']).toBe('own')
    expect(got).not.toHaveProperty(['mcp_servers.mine.env.API_TOKEN'])
    expect(got).not.toHaveProperty(['mcp_servers.mine.args'])
    expect(out).toContain('[mcp_servers.mine]\ncommand = "own"')
  })

  it('an approval the program wrote for a brought tool does not freeze the tool', () => {
    const first = merged(user, null)
    const approved = changed(first, '# AI Code', '[mcp_servers.mine.tools.read]\napproval_mode = "approve"\n# AI Code')
    const next = merged(changed(user, `API_TOKEN = "${TOKEN}"`, 'API_TOKEN = "new"'), approved)
    expect(values(next)['mcp_servers.mine.env.API_TOKEN']).toBe('new')
    expect(values(next)['mcp_servers.mine.tools.read.approval_mode']).toBe('approve')
  })

  it('a tool that is taken out leaves no entry behind that the program can not load', () => {
    const first = merged(user, null)
    const approved = changed(first, '# AI Code', '[mcp_servers.mine.tools.read]\napproval_mode = "approve"\n# AI Code')
    const account = changed(approved, 'bearer_token_env_var = "V"', 'bearer_token_env_var = "V"\nenabled = false')
    for (const out of [merged(user, account, ['tools']), merged(lines('approval_policy = "never"'), account)]) {
      expect(Object.keys(values(out)).filter((k) => k.startsWith('mcp_servers'))).toEqual([])
      expect(out).not.toContain('[mcp_servers')
      expect(out).not.toContain(TOKEN)
    }
  })

  it('an account\'s switch for one tool stays its own while the tool follows the user\'s file', () => {
    const first = merged(user, null)
    const disabled = changed(first, 'command = "run"', 'command = "run"\nenabled = false')
    const next = merged(changed(user, '["a"]', '["b"]'), disabled)
    expect(values(next)['mcp_servers.mine.args']).toEqual(['b'])
    expect(values(next)['mcp_servers.mine.enabled']).toBe(false)
  })

  it('a change of the account to what a brought tool runs makes the tool the account\'s own, as it stands', () => {
    const first = merged(user, null)
    const edited = changed(first, 'command = "run"', 'command = "other"')
    const off = merged(user, edited, ['tools'])
    expect(values(off)['mcp_servers.mine.command']).toBe('other')
    expect(values(off)['mcp_servers.mine.env.API_TOKEN']).toBe(TOKEN)
    expect(values(off)).not.toHaveProperty(['mcp_servers.web.url'])
  })

  it('a tool changed in the account stays with the choice turned off, and is named as the account\'s own', () => {
    const user = lines('[mcp_servers.m]', 'command = "run"', '[mcp_servers.m.env]', 'A = "1"', 'B = "2"')
    const gone = changed(merged(user, null), 'B = "2"\n', '')
    const off = compose(user, gone, ['tools'])
    expect(values(off.text ?? gone)['mcp_servers.m.env.A']).toBe('1')
    expect(off.own).toEqual(['mcp_servers.m'])
  })

  it('every tool written in one value with a tool changed in the account is named with it, the choice turned off', () => {
    const user = lines('mcp_servers = { a = { command = "x" }, b = { command = "y" } }')
    const edited = changed(merged(user, null), 'command = "x"', 'command = "z"')
    const off = compose(user, edited, ['tools'])
    expect(values(off.text ?? edited)['mcp_servers.b.command']).toBe('y')
    expect(off.own).toEqual(['mcp_servers.a', 'mcp_servers.b'])
  })

  it.each([
    ['an entry Codex can not load', 'mcp_servers = { lost = { args = ["x"] }, mine = { command = "y" } }'],
    ['an entry with the app\'s own name', 'mcp_servers = { conductor = { command = "x" }, mine = { command = "y" } }'],
  ])('names every other tool written in one value with %s, as it stays out too', (_what, user) => {
    const out = compose(lines(user), null)
    expect(out.text).toBeNull()
    expect(out.leftOut.filter((l) => l.startsWith('mcp_servers.mine'))).toHaveLength(1)
  })

  it('the app\'s own tool names are never carried', () => {
    const out = compose(lines('[mcp_servers.conductor]', 'command = "x"', '[mcp_servers.conductor-vision]', 'url = "https://a"'), null)
    expect(out.text).toBeNull()
    expect(out.leftOut.join()).toContain('mcp_servers.conductor')
  })

  it('a server entry with neither command nor url, or with both, is not carried, and is named as one Codex can not load', () => {
    const user = lines('[mcp_servers.conductor.tools.a]', 'approval_mode = "approve"', '[mcp_servers.lost.tools.b]', 'approval_mode = "approve"',
      '[mcp_servers.empty]', '[mcp_servers.fine]', 'command = "c"', '[mcp_servers.both]', 'command = "c"', 'url = "https://a"')
    const out = compose(user, null)
    expect(values(out.text!)).toEqual({ 'mcp_servers.fine.command': 'c' })
    expect(out.unloadable).toEqual(['conductor', 'lost', 'empty', 'both'])
    expect(compose(user, null, ['tools']).unloadable ?? []).toEqual([])
  })
})

describe('the two names of a tool\'s start timeout are one setting', () => {
  const tool = (...more: string[]): string => lines('[mcp_servers.m]', 'command = "run"', ...more)
  const withLine = (text: string, line: string): string => changed(text, 'command = "run"', `command = "run"\n${line}`)
  const name = (line: string): string => `mcp_servers.m.${line.split(' ')[0]}`
  const timeouts = (text: string): Record<string, unknown> => Object.fromEntries(Object.entries(values(text)).filter(([k]) => k.includes('timeout')))

  it.each([
    ['startup_timeout_ms = 60000', 'startup_timeout_sec = 5'],
    ['startup_timeout_sec = 9', 'startup_timeout_ms = 5000'],
  ])('%s of the account keeps %s of the user\'s out, and the tool still follows the user\'s file', (own, theirs) => {
    const out = compose(tool('args = ["b"]', theirs), withLine(merged(tool('args = ["a"]'), null), own))
    expect(Object.keys(timeouts(out.text!))).toEqual([name(own)])
    expect(values(out.text!)['mcp_servers.m.args']).toEqual(['b'])
    expect(out.own).toEqual(['mcp_servers.m'])
  })

  it.each([
    ['startup_timeout_sec = 5', 'startup_timeout_ms = 60000', 'startup_timeout_sec = 7'],
    ['startup_timeout_ms = 5000', 'startup_timeout_sec = 60', 'startup_timeout_ms = 7000'],
  ])('%s the app brought stays as it is once the account writes %s', (brought, own, later) => {
    const account = withLine(merged(tool(brought, 'args = ["a"]'), null), own)
    for (const user of [tool(later, 'args = ["b"]'), tool('args = ["b"]')]) {
      const out = merged(user, account)
      expect(timeouts(out), user).toEqual(timeouts(account))
      expect(values(out)['mcp_servers.m.args']).toEqual(['b'])
    }
  })

  it.each([
    ['startup_timeout_sec = 5', 'startup_timeout_ms = 5000'],
    ['startup_timeout_ms = 5000', 'startup_timeout_sec = 5'],
  ])('%s taken out in the account keeps %s of the user\'s out too, and nothing else', (brought, other) => {
    const gone = changed(merged(tool(brought), null), `${brought}\n`, '')
    const out = merged(tool(other, 'args = ["b"]'), gone)
    expect(values(out)).toEqual({ 'mcp_servers.m.command': 'run', 'mcp_servers.m.args': ['b'] })
  })
})

describe('a tool\'s two timeouts in seconds, which Codex writes back as decimals', () => {
  const tool = (start: string, call: string): string => lines('[mcp_servers.m]', 'command = "run"', `startup_timeout_sec = ${start}`, `tool_timeout_sec = ${call}`)
  /** The account's file as Codex leaves it once it has written the tool again. */
  const rewritten = (text: string): string => changed(changed(text, 'startup_timeout_sec = 5', 'startup_timeout_sec = 5.0'), 'tool_timeout_sec = 60', 'tool_timeout_sec = 60.0')

  it('still follow the user\'s file after that, and the tool is not said to be the account\'s own', () => {
    const out = compose(tool('9', '90'), rewritten(merged(tool('5', '60'), null)))
    expect(values(out.text!)).toMatchObject({ 'mcp_servers.m.startup_timeout_sec': '9', 'mcp_servers.m.tool_timeout_sec': '90' })
    expect(out.own).toEqual([])
  })

  it('are left as Codex wrote them while the user\'s say the same', () => {
    const account = rewritten(merged(tool('5', '60'), null))
    const out = compose(tool('5', '60'), account)
    expect(out.text).toBe(account)
    expect(out.own).toEqual([])
  })

  it('are the account\'s own with another value, a decimal too', () => {
    const account = changed(merged(tool('5', '60'), null), 'startup_timeout_sec = 5', 'startup_timeout_sec = 5.5')
    const out = compose(tool('9', '60'), account)
    expect(values(out.text!)['mcp_servers.m.startup_timeout_sec']).toBe('5.5')
    expect(out.own).toEqual(['mcp_servers.m'])
  })

  it('a start timeout given in milliseconds is written again under the seconds name, and is the account\'s own from then on', () => {
    const inMs = (ms: string): string => lines('[mcp_servers.m]', 'command = "run"', `startup_timeout_ms = ${ms}`)
    const account = changed(merged(inMs('5000'), null), 'startup_timeout_ms = 5000', 'startup_timeout_sec = 5.0')
    const got = values(merged(inMs('9000'), account))
    expect(got['mcp_servers.m.startup_timeout_sec']).toBe('5')
    expect(got['mcp_servers.m.startup_timeout_ms']).toBeUndefined()
  })
})

describe('one tool\'s settings of the account\'s own do not reach another tool', () => {
  it('a start timeout the account wrote for one tool leaves the other tool\'s following the user\'s file', () => {
    const user = (second: string): string => lines('[mcp_servers.m]', 'command = "run"', 'startup_timeout_sec = 5', '[mcp_servers.n]', 'command = "other"', `startup_timeout_sec = ${second}`)
    const account = changed(merged(user('6'), null), 'command = "run"', 'command = "run"\nstartup_timeout_ms = 60000')
    expect(values(merged(user('7'), account))['mcp_servers.n.startup_timeout_sec']).toBe('7')
  })
})

describe('a tool the account switched off for itself stays off when it comes back', () => {
  const USER = lines('[mcp_servers.m]', 'command = "run"', 'args = ["a"]')
  const NONE = lines('approval_policy = "never"')
  const switchedOff = (text: string): string => changed(text, 'command = "run"', 'command = "run"\nenabled = false')
  const account = (): string => switchedOff(merged(USER, null))
  const tool = (text: string): Record<string, unknown> => Object.fromEntries(Object.entries(values(text)).filter(([k]) => k.startsWith('mcp_servers')))
  const BACK = { 'mcp_servers.m.command': 'run', 'mcp_servers.m.args': ['a'], 'mcp_servers.m.enabled': false }

  it('the tools turned off, a start, turned on, a start: the tool does not run, and again the next time', () => {
    const out = compose(USER, account(), ['tools'])
    expect(tool(out.text!)).toEqual({})
    expect(out.tookOwn).toEqual(['mcp_servers.m'])
    const away = merged(USER, out.text!, ['tools'])
    expect(away).toBe(out.text)
    const back = merged(USER, away)
    expect(tool(back)).toEqual(BACK)
    expect(merged(USER, back)).toBe(back)
    expect(tool(merged(USER, merged(USER, back, ['tools'])))).toEqual(BACK)
  })

  it('the user takes the tool out of their file and adds it again', () => {
    const out = compose(NONE, account())
    expect(out.tookOwn).toEqual(['mcp_servers.m'])
    const away = merged(NONE, out.text!)
    expect(tool(away)).toEqual({})
    expect(tool(merged(USER, away))).toEqual(BACK)
  })

  it.each([
    lines('mcp_servers = { m = { command = "run", args = ["a"] } }'),
    lines('[mcp_servers]', 'm = { command = "run", args = ["a"] }'),
    lines('[mcp_servers.m]', 'command = "run"', 'args = ["a"]', 'enabled = true'),
    lines('mcp_servers.m.command = "run"', 'mcp_servers.m.args = ["a"]'),
  ])('however the user writes the tool when it comes back: %s', (user) => {
    const back = merged(user, merged(USER, account(), ['tools']))
    expect(tool(back)).toEqual(BACK)
    expect(merged(user, back)).toBe(back)
  })

  it('remembers only that it was switched off: what else the account had set on it goes, and is named', () => {
    const approved = changed(account(), '# AI Code', '[mcp_servers.m.tools.read]\napproval_mode = "approve"\n# AI Code')
    const out = compose(USER, approved, ['tools'])
    expect(tool(out.text!)).toEqual({})
    expect(out.tookOwn).toEqual(['mcp_servers.m'])
    expect(tool(merged(USER, out.text!))).toEqual(BACK)
  })

  it('comes back as the user\'s own where the user\'s file switches it off too, and the next start writes nothing', () => {
    const off = lines('[mcp_servers.m]', 'command = "run"', 'args = ["a"]', 'enabled = false')
    const back = merged(off, merged(USER, account(), ['tools']))
    expect(tool(back)).toEqual(BACK)
    expect(mine(back)).toHaveProperty(['mcp_servers.m.enabled'])
    expect(merged(off, back)).toBe(back)
  })

  it('runs again once the account takes that line out, and stays so', () => {
    const back = merged(USER, merged(USER, account(), ['tools']))
    const on = merged(USER, changed(back, 'enabled = false\n', ''))
    expect(tool(on)).not.toHaveProperty(['mcp_servers.m.enabled'])
    expect(tool(merged(USER, merged(USER, on, ['tools'])))).not.toHaveProperty(['mcp_servers.m.enabled'])
  })

  it('a tool the account had switched on comes back with no switch of its own', () => {
    const on = changed(merged(USER, null), 'command = "run"', 'command = "run"\nenabled = true')
    const back = merged(USER, merged(USER, on, ['tools']))
    expect(tool(back)).toEqual({ 'mcp_servers.m.command': 'run', 'mcp_servers.m.args': ['a'] })
  })

  it('a switch the app brought from the user\'s file is the user\'s: it follows that file', () => {
    const off = lines('[mcp_servers.m]', 'command = "run"', 'enabled = false')
    const out = compose(off, merged(off, null), ['tools'])
    expect(out.tookOwn ?? []).toEqual([])
    expect(tool(merged(off.replace('false', 'true'), out.text!))['mcp_servers.m.enabled']).toBe(true)
  })

  it('leaves an account\'s own tool of the same name as the account wrote it', () => {
    const own = lines('[mcp_servers.m]', 'command = "own"') + merged(USER, account(), ['tools'])
    expect(tool(merged(USER, own))).toEqual({ 'mcp_servers.m.command': 'own' })
  })
})

describe('a tool or a group the account took a key out of', () => {
  const USER = lines('[mcp_servers.mine]', 'command = "run"', 'env = { A = "1" }')
  /** An account that brought the tool and then took its whole entry out. */
  const without = (): string => merged(USER, null).replace(/\[mcp_servers\.mine\]\n(?:[^#\[\n].*\n)+/, '')
  const tools = (text: string): string[] => Object.keys(values(text)).filter((k) => k.startsWith('mcp_servers'))
  const LATER: Array<[string, string]> = [
    ['args', lines('[mcp_servers.mine]', 'command = "run"', 'env = { A = "1" }', 'args = ["x"]')],
    ['a switch', lines('[mcp_servers.mine]', 'command = "run"', 'env = { A = "1" }', 'enabled = true')],
    ['a tool allowed for good', lines('[mcp_servers.mine]', 'command = "run"', 'env = { A = "1" }', '[mcp_servers.mine.tools.read]', 'approval_mode = "approve"')],
    ['all of them', lines('[mcp_servers.mine]', 'command = "run"', 'env = { A = "1", B = "2" }', 'args = ["x"]', 'enabled = true', '[mcp_servers.mine.tools.read]', 'approval_mode = "approve"')],
    ['an address in place of the command', lines('[mcp_servers.mine]', 'url = "https://a"', 'enabled = true')],
  ]

  it.each(LATER)('brings nothing new of a tool the account took out, and writes no entry without one to run or call: %s', (_what, user) => {
    const gone = without()
    expect(tools(gone)).toEqual([])
    const once = merged(user, gone)
    const twice = merged(user, once)
    expect([tools(once), tools(twice)]).toEqual([[], []])
    expect(twice).toBe(once)
    // Turning the tools off and on again changes nothing about that.
    expect(tools(merged(user, merged(user, twice, ['tools'])))).toEqual([])
  })

  it('takes it as new once the user has taken the tool out and added it again', () => {
    const moved = lines('[mcp_servers.mine]', 'url = "https://a"')
    const dropped = merged(lines('approval_policy = "never"'), merged(moved, without()))
    expect(values(merged(moved, dropped))['mcp_servers.mine.url']).toBe('https://a')
  })

  it('brings no new key of a group the account took a key out of', () => {
    const first = merged(lines('sandbox_mode = "workspace-write"'), null)
    const gone = changed(first, 'sandbox_mode = "workspace-write"\n', '')
    const user = lines('sandbox_mode = "workspace-write"', 'default_permissions = "p"')
    const once = compose(user, gone)
    expect(values(once.text ?? gone)).toEqual({})
    expect(once.own).toContain('default_permissions')
    const other = lines('default_permissions = "p"')
    const after = merged(other, merged(other, gone))
    expect(values(after)).toEqual({})
  })

  /** What the account holds after a line was taken out of what it brought, and after the user's file then changed. */
  const after = (user: string, taken: string, later: string): [Record<string, unknown>, Record<string, unknown>] => {
    const gone = changed(merged(user, null), taken, '')
    return [values(merged(later, merged(later, gone))), values(gone)]
  }

  it('a profile the user renames or adds does not reach an account that took a permission out', () => {
    const user = lines('default_permissions = "work"', '[permissions.work.filesystem]', '"/a" = "read"', '"/b" = "write"')
    const renamed = user.replace(/work/g, 'job')
    const second = lines('default_permissions = "job"', '[permissions.work.filesystem]', '"/a" = "read"', '"/b" = "write"', '[permissions.job.filesystem]', '"/c" = "read"')
    for (const later of [renamed, second]) {
      const [got, was] = after(user, '"/b" = "write"\n', later)
      expect(got, later).toEqual(was)
    }
    const [got, was] = after(lines('default_permissions = ":workspace"', '[sandbox_workspace_write]', 'network_access = true'), 'network_access = true\n',
      lines('default_permissions = "job"', '[permissions.job.filesystem]', '"/c" = "read"'))
    expect(got).toEqual(was)
  })

  it('a budget with a weight taken out keeps its limit when the user moves to another kind of limit', () => {
    const budget = (limit: string): string => lines('[features.rollout_budget]', 'enabled = true', limit, 'reminder_at_remaining_tokens = [5]', 'sampling_token_weight = 1.0')
    const [got, was] = after(budget('limit_tokens = 1000'), 'sampling_token_weight = 1.0\n', budget('limit_budget = 1000.0'))
    expect(got).toEqual(was)
    expect(got['features.rollout_budget.limit_tokens']).toBe('1000')
  })

  it('a tool with a variable taken out keeps what it runs, whatever the user\'s file then runs', () => {
    const [got, was] = after(lines('[mcp_servers.m]', 'command = "my-server"', '[mcp_servers.m.env]', 'A = "1"', 'B = "2"'), 'B = "2"\n',
      lines('[mcp_servers.m]', 'command = "npx"', 'args = ["my-server"]', '[mcp_servers.m.env]', 'A = "1"', 'B = "2"'))
    expect(got).toEqual(was)
    expect(got['mcp_servers.m.command']).toBe('my-server')
  })

  it('nothing of a tool with a variable taken out follows the user\'s file, not even its switch', () => {
    const user = lines('[mcp_servers.m]', 'command = "run"', '[mcp_servers.m.env]', 'A = "1"', 'B = "2"')
    const off = lines('[mcp_servers.m]', 'command = "run"', 'enabled = false', '[mcp_servers.m.env]', 'A = "1"', 'B = "2"')
    const gone = changed(merged(user, null), 'B = "2"\n', '')
    expect(values(merged(off, gone))).toEqual(values(gone))
  })

  it('a key taken out and written back with the user\'s value is the user\'s again at the first start', () => {
    const user = lines('[mcp_servers.m]', 'command = "run"', 'args = ["a"]')
    const gone = merged(user, changed(merged(user, null), 'args = ["a"]\n', ''))
    const back = changed(gone, 'command = "run"', 'command = "run"\nargs = ["a"]')
    const out = compose(user, back)
    expect(out.own).toEqual([])
    expect(mine(out.text ?? back)).toHaveProperty(['mcp_servers.m.args'])
    expect(mine(out.text ?? back)).toHaveProperty(['mcp_servers.m.command'])
    expect(merged(user, out.text ?? back)).toBe(out.text ?? back)
  })

  it('a profile the user keeps is kept whole with its selector after the account took the sandbox mode out', () => {
    const profile = ['[permissions.work.filesystem]', '"/a" = "read"']
    const [got, was] = after(lines('sandbox_mode = "workspace-write"', 'default_permissions = "work"', ...profile), 'sandbox_mode = "workspace-write"\n',
      lines('sandbox_mode = "workspace-write"', ...profile))
    expect(got).toEqual(was)
    expect(got.default_permissions).toBe('work')
  })
})

// Codex writes a tool's entry anew (`codex mcp add` in the account rewrites every one; a skill's tools too) and leaves
// out what it does not keep: a key it does not know, an empty list or table, a default written out.
describe('a tool Codex wrote again without what it does not keep', () => {
  const run = (token: string, line: string): string => lines('[mcp_servers.m]', 'command = "run"', line, '[mcp_servers.m.env]', `API_TOKEN = "${token}"`)
  const call = (token: string, line: string): string => lines('[mcp_servers.m]', 'url = "https://a"', line, '[mcp_servers.m.http_headers]', `Authorization = "${token}"`)
  const tools = (text: string): string[] => Object.keys(values(text)).filter((k) => k.startsWith('mcp_servers'))
  const DROPPED: Array<[string, (token: string, line: string) => string, string]> = [
    ['args = []', run, 'mcp_servers.m.env.API_TOKEN'],
    ['env_vars = []', run, 'mcp_servers.m.env.API_TOKEN'],
    ['type = "stdio"', run, 'mcp_servers.m.env.API_TOKEN'],
    ['environment_id = "local"', run, 'mcp_servers.m.env.API_TOKEN'],
    ['auth = "oauth"', call, 'mcp_servers.m.http_headers.Authorization'],
  ]

  it.each(DROPPED)('%s gone: a new token of the user\'s still arrives', (line, tool, token) => {
    const rewritten = changed(merged(tool('t1', line), null), `${line}\n`, '')
    const next = merged(tool('t2', line), rewritten)
    expect(values(next)[token]).toBe('t2')
    expect(merged(tool('t2', line), next)).toBe(next)
  })

  it.each(DROPPED)('%s gone: the tools turned off take the tool out, token and all', (line, tool) => {
    const rewritten = changed(merged(tool('t1', line), null), `${line}\n`, '')
    for (const account of [rewritten, merged(tool('t1', line), rewritten)]) {
      const off = merged(tool('t1', line), account, ['tools'])
      expect(tools(off)).toEqual([])
      expect(off).not.toContain('t1')
    }
  })

  it.each(DROPPED)('%s gone, and the app\'s line with it: the tools turned off still take the tool out', (line, tool) => {
    const rewritten = changed(merged(tool('t1', line), null), `${line}\n`, '').split('\n').filter((l) => !l.startsWith('#')).join('\n')
    expect(tools(merged(tool('t1', line), rewritten, ['tools']))).toEqual([])
  })

  it.each([
    ['args = []', 'args = ["x"]', ['x']],
    ['enabled = true', 'enabled = false', false],
  ])('%s gone, and later %s in the user\'s file: the new value arrives', (before, after, value) => {
    const rewritten = changed(merged(run('t1', before), null), `${before}\n`, '')
    const kept = merged(run('t1', before), rewritten)
    expect(values(merged(run('t1', after), kept))[`mcp_servers.m.${after.split(' ')[0]}`]).toEqual(value)
  })
})

describe('the work a start does', () => {
  it('finds where each table of the account\'s file ends once, not again for every key', () => {
    const tables = 200
    const account = Array.from({ length: tables }, (_, i) => `[projects."/p${i}"]\ntrust_level = "trusted"\n`).join('')
    searched.reads = 0
    searched.on = true
    try { merged('project_doc_max_bytes = 5\n', account) } finally { searched.on = false }
    expect(searched.reads).toBeGreaterThan(tables)
    expect(searched.reads).toBeLessThan(10 * tables * tables)
  })
})

describe('a file that can not be read', () => {
  it('the user\'s: nothing is taken, and the line is said', () => {
    const out = compose(lines('approval_policy = "never"', 'x = '), lines('a = 1'))
    expect(out).toMatchObject({ text: null, refusedAt: { file: 'user', line: 2 } })
    expect(out.refused).toContain('line 2')
  })

  it('the account\'s: it is left as it is, and the line is said', () => {
    const out = compose(lines('approval_policy = "never"'), lines('a = 1', '', 'b = [', ''))
    expect(out.text).toBeNull()
    expect(out.refusedAt).toMatchObject({ file: 'account' })
    expect(out.refused).not.toContain('b = [')
  })
})

describe('the facts the rules stand on', () => {
  const fixture = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/codex/config-keys.json'), 'utf8')) as {
    versions: string[]; schemaKeys: string[]; projectLocalDenylist: string[]; projectSanitiserRemoves: string[]
  }
  /** Keys that name a file, an address or a credential and are carried all the same, and why. */
  const CARRIED_BECAUSE: Record<string, string> = {
    'agents.*.config_file': 'carried when absolute only',
    allow_login_shell: 'a switch, not a sign-in',
    experimental_compact_prompt_file: 'carried when absolute only',
    model_instructions_file: 'carried when absolute only',
    'features.apps_mcp_path_override': 'a path on the sign-in\'s own host',
    'features.apps_mcp_path_override.path': 'a path on the sign-in\'s own host',
    'features.auth_elicitation': 'a feature switch',
    'features.code_mode.direct_only_tool_namespaces': 'names of tools',
    'features.command_sessions_world_state': 'a feature switch',
    'features.compact_filesystem_context': 'a feature switch',
    'features.compress_skill_paths': 'a feature switch',
    'features.credential_masking': 'a feature switch',
    'features.critical_path_timing': 'a feature switch',
    'features.file_backed_tool_audio': 'a feature switch',
    'features.guardianv2.review_scope.sandboxed_exec_commands': 'a feature setting',
    'features.login_shell_package_path': 'a feature switch',
    'features.mcp_oauth_refresh_coordination': 'a feature switch',
    'features.multi_agent_v2.disable_direct_message': 'a feature switch',
    'features.multi_env_copy_file': 'a feature switch',
    'features.network_proxy.proxy_url': 'a proxy the user set for the sandbox',
    'features.network_proxy.socks_url': 'a proxy the user set for the sandbox',
    'features.output_token_replay': 'a feature switch',
    'features.pathless_host_skills': 'a feature switch',
    'features.rollout_budget.reminder_at_remaining_tokens': 'numbers',
    'features.send_message_to_user_async.direct_only': 'a feature switch',
    'features.token_budget': 'numbers',
    file_opener: 'the editor a file link opens in',
    model_auto_compact_token_limit_scope: 'a limit, held back with the model for another provider',
    project_doc_fallback_filenames: 'names of files read in the project',
    'sandbox_workspace_write.exclude_tmpdir_env_var': 'a switch',
    'shell_environment_policy.experimental_use_profile': 'a switch',
    'tui.close_command_center_on_chat_switch': 'a switch',
    'features.shell_snapshot': 'a feature switch',
    'features.respect_system_proxy': 'a feature switch',
    'features.system_proxy_fallback': 'a feature switch',
    'features.guardianv3.max_instruction_tokens': 'a limit',
    'features.guardianv3.shadow_board_limit_mib': 'a limit',
    'features.guardianv3.shadow_enabled': 'a switch',
    'features.guardianv3.housekeeper.routing_instructions': 'text',
    'features.guardianv3.reviewer.retrieval_instructions': 'text',
    'features.network_proxy': 'a feature switch or the sandbox\'s own network rules',
    'features.network_proxy.enabled': 'a feature switch',
    'shell_environment_policy.set': 'variables the user set for commands',
    'tui.keymap.chat.previous_permission_mode': 'a key of the keyboard',
    'tui.keymap.chat.next_permission_mode': 'a key of the keyboard',
  }
  const pathOf = (key: string): string[] => key.split('.').map((s) => (s === '*' || s === '[]' ? 'x' : s))

  it('the fixture covers the app\'s oldest and pinned Codex', () => {
    expect(fixture.versions).toContain(CODEX_MIN_SUPPORTED_VERSION)
    expect(fixture.versions).toContain(CODEX_PINNED_CLI_VERSION)
  })

  it('every key of the schema that names a file, an address or a credential is on the rule list, or carried for a reason', () => {
    const unexplained = fixture.schemaKeys.filter((k) => codexKeyRule(pathOf(k)) === 'carried' && !Object.hasOwn(CARRIED_BECAUSE, k))
    expect(unexplained).toEqual([])
  })

  it('every key Codex refuses from a project folder is on the rule list, or carried for a reason', () => {
    const unexplained = [...fixture.projectLocalDenylist, ...fixture.projectSanitiserRemoves]
      .filter((k) => codexKeyRule(pathOf(k)) === 'carried' && !Object.hasOwn(CARRIED_BECAUSE, k))
    expect(unexplained).toEqual([])
  })
})

describe('the user\'s own instructions file (#866)', () => {
  it('is named once: the file an added account holds here is the one a machine\'s account shares', () => {
    expect(CODEX_SETTINGS.instructions?.file).toBe('AGENTS.md')
    expect(CODEX_SHARED_FILES).toEqual([CODEX_SETTINGS.instructions?.file])
  })

  it('takes Codex\'s own order in the user\'s folder: the override first (codex-home instructions, 0.153.4 and 0.179.0)', () => {
    expect(CODEX_SETTINGS.instructions?.readFirst).toEqual(['AGENTS.override.md'])
  })
})
