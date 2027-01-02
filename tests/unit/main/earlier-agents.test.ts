/**
 * Earlier agents (2.1.3-beta.39, nothing lost): the one read of the list a
 * user saved with cloud agents before it was retired. Main reads
 * CONFIG/cloud-agents.json and answers rows and one agent's output, and
 * nothing else:
 *
 *  - a row is { id, name, prompt, status, at, hasOutput } and `error` only when
 *    one was saved: no folder, no config or profile id, no account, no cost,
 *    no token figure;
 *  - a status of completed, failed or cancelled reads as saved, and every
 *    other (running, pending, anything else) reads stopped, because a quit
 *    ended it and nothing resumes it;
 *  - newest first; a record with no id is skipped; no description is a prompt
 *    of '';
 *  - a file that is missing, is not a list or does not parse is an empty list;
 *  - the read is a plain read: the file's bytes and time are as they were, a
 *    file that does not parse is not moved aside, and no other file appears;
 *  - the module reaches the saved list only through config-manager's readConfig:
 *    it imports neither the cloud agent manager nor the persist latch, and
 *    calls no write.
 *
 * A real folder: the saved file is written to a temporary CONFIG, and the
 * settings folder is pointed at it the way the other config tests do.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'earlier-agents-'))
const CONFIG = path.join(TMP, 'CONFIG')
const FILE = path.join(CONFIG, 'cloud-agents.json')

vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => TMP }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }))
// A faithful stand-in for the hardening helpers: a write through config-manager
// really lands on disk, so a write this module should not make would show.
vi.mock('../../../src/main/account-profiles', () => ({
  atomicWriteSecure: (file: string, data: string) => { fs.writeFileSync(file, data) },
  mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
  hardenCredentialDir: vi.fn(),
  hardenCredentialFile: vi.fn(),
}))

const { listEarlierAgents, earlierAgentOutput } = await import('../../../src/main/earlier-agents')

const put = (text: string) => { fs.mkdirSync(CONFIG, { recursive: true }); fs.writeFileSync(FILE, text) }
const putList = (list: unknown) => put(JSON.stringify(list))
/** CRLF and a four-space indent, which the app's own writes never use, so a rewrite shows. */
const putOdd = (list: unknown) => put(JSON.stringify(list, null, 4).replace(/\n/g, '\r\n') + '\r\n')
const OLD = new Date('2001-09-09T01:46:40Z')
const stamp = () => fs.utimesSync(FILE, OLD, OLD)
const snapshot = () => ({
  bytes: fs.readFileSync(FILE).toString('latin1'),
  mtime: fs.statSync(FILE).mtimeMs,
  names: fs.readdirSync(CONFIG).sort(),
})

/** What a record carries beyond what a row may show. */
const PRIVATE = {
  projectPath: 'C:\\dev\\private-folder',
  configId: 'cfg-private-1',
  profileId: 'profile-private-1',
  accountEmail: 'someone@example.test',
  providerAccountId: 'acct-0123456789abcdef0123456789abcdef',
  cost: 4.321987,
  duration: 98765,
  tokenUsage: { inputTokens: 123457, outputTokens: 765431 },
}
const PRIVATE_WORDS = ['private-folder', 'cfg-private-1', 'profile-private-1', 'someone@example.test', 'acct-', '4.321987', '98765', '123457', '765431', 'projectPath', 'configId', 'profileId', 'accountEmail', 'cost', 'tokenUsage']

const rec = (over: Record<string, unknown> = {}) => ({
  id: 'ca-1', name: 'Nightly tidy', description: 'Tidy the imports', status: 'completed',
  createdAt: 1000, updatedAt: 2000, output: 'half way', ...PRIVATE, ...over,
})

beforeEach(() => { fs.rmSync(CONFIG, { recursive: true, force: true }) })
afterAll(() => { fs.rmSync(TMP, { recursive: true, force: true }) })

describe('the rows', () => {
  it('a row is exactly id, name, prompt, status, at and hasOutput', () => {
    putList([rec()])
    const rows = listEarlierAgents()
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]).sort()).toEqual(['at', 'hasOutput', 'id', 'name', 'prompt', 'status'])
    expect(rows[0]).toEqual({ id: 'ca-1', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'completed', at: 2000, hasOutput: true })
  })

  it('a saved error adds the key error, and only then', () => {
    putList([rec({ id: 'ca-a', error: 'It stopped: exit 1' }), rec({ id: 'ca-b' }), rec({ id: 'ca-c', error: '' })])
    const byId = Object.fromEntries(listEarlierAgents().map((r) => [r.id, r]))
    expect(byId['ca-a'].error).toBe('It stopped: exit 1')
    expect(Object.keys(byId['ca-a']).sort()).toEqual(['at', 'error', 'hasOutput', 'id', 'name', 'prompt', 'status'])
    expect('error' in byId['ca-b']).toBe(false)
    expect('error' in byId['ca-c']).toBe(false)
  })

  it('carries no folder, config or profile id, account, provider account, cost or token figure', () => {
    putList([rec({ error: 'e' })])
    const said = JSON.stringify(listEarlierAgents())
    for (const word of PRIVATE_WORDS) expect(said, word).not.toContain(word)
  })

  it('hasOutput says whether an output was saved, without carrying it', () => {
    putList([rec({ id: 'ca-a', output: 'text' }), rec({ id: 'ca-b', output: '' }), rec({ id: 'ca-c', output: undefined }), rec({ id: 'ca-d', output: 7 })])
    const byId = Object.fromEntries(listEarlierAgents().map((r) => [r.id, r]))
    expect(byId['ca-a'].hasOutput).toBe(true)
    expect(byId['ca-b'].hasOutput).toBe(false)
    expect(byId['ca-c'].hasOutput).toBe(false)
    expect(byId['ca-d'].hasOutput).toBe(false)
    expect(JSON.stringify(listEarlierAgents())).not.toContain('text')
  })

  it('completed, failed and cancelled read as saved; running, pending and anything else read stopped', () => {
    const statuses = ['completed', 'failed', 'cancelled', 'running', 'pending', 'stopped', 'queued', '', 5, null]
    putList(statuses.map((status, i) => rec({ id: `ca-${i}`, status, updatedAt: 100 - i })))
    expect(listEarlierAgents().map((r) => r.status)).toEqual([
      'completed', 'failed', 'cancelled', 'stopped', 'stopped', 'stopped', 'stopped', 'stopped', 'stopped', 'stopped',
    ])
  })

  it('a record with no status at all reads stopped', () => {
    const { status: _unused, ...noStatus } = rec()
    void _unused
    putList([noStatus])
    expect(listEarlierAgents()[0].status).toBe('stopped')
  })

  it('newest first, by the time it was last saved', () => {
    putList([rec({ id: 'ca-a', updatedAt: 5 }), rec({ id: 'ca-b', updatedAt: 9 }), rec({ id: 'ca-c', updatedAt: 7 })])
    expect(listEarlierAgents().map((r) => r.id)).toEqual(['ca-b', 'ca-c', 'ca-a'])
  })

  it('at is the time it was last saved, else the time it was made', () => {
    const { updatedAt: _unused, ...noUpdate } = rec({ id: 'ca-a', createdAt: 321 })
    void _unused
    putList([noUpdate, rec({ id: 'ca-b', createdAt: 1, updatedAt: 654 })])
    const byId = Object.fromEntries(listEarlierAgents().map((r) => [r.id, r]))
    expect(byId['ca-a'].at).toBe(321)
    expect(byId['ca-b'].at).toBe(654)
  })

  it('a record with no description has a prompt of an empty string', () => {
    const { description: _unused, ...noPrompt } = rec()
    void _unused
    putList([noPrompt])
    expect(listEarlierAgents()[0].prompt).toBe('')
  })

  it('a record with no id is skipped, and so is one whose id is not text', () => {
    const { id: _unused, ...noId } = rec()
    void _unused
    putList([noId, rec({ id: 12 }), rec({ id: '' }), rec({ id: null }), 'text', 7, null, [], rec({ id: 'ca-kept' })])
    expect(listEarlierAgents().map((r) => r.id)).toEqual(['ca-kept'])
  })

  it('a record that carries a name that is not text has an empty name', () => {
    putList([rec({ name: 5 })])
    expect(listEarlierAgents()[0].name).toBe('')
  })
})

describe('what is not a list of agents', () => {
  it('a missing file is an empty list', () => {
    expect(fs.existsSync(FILE)).toBe(false)
    expect(listEarlierAgents()).toEqual([])
    expect(earlierAgentOutput('ca-1')).toBe('')
  })

  it('a file that is not a list is an empty list', () => {
    for (const text of ['{"id":"ca-1","status":"completed"}', '"text"', '12', 'null', 'true']) {
      put(text)
      expect(listEarlierAgents(), text).toEqual([])
      expect(earlierAgentOutput('ca-1'), text).toBe('')
    }
  })

  it('a file that does not parse is an empty list', () => {
    put('[{"id": "ca-1", "name": "Nightly')
    expect(listEarlierAgents()).toEqual([])
    expect(earlierAgentOutput('ca-1')).toBe('')
  })
})

describe('the saved output', () => {
  const OUTPUT = 'first line\r\nsecond line  \n\tindented \u001b[31mred\u001b[0m\n\u202eflipped\u202c\n'

  it('is given exactly as it was saved', () => {
    putList([rec({ id: 'ca-a', output: 'other' }), rec({ id: 'ca-b', output: OUTPUT })])
    expect(earlierAgentOutput('ca-b')).toBe(OUTPUT)
    expect(earlierAgentOutput('ca-a')).toBe('other')
  })

  it('a long one is given whole', () => {
    const long = 'x'.repeat(512 * 1024)
    putList([rec({ output: long })])
    expect(earlierAgentOutput('ca-1')).toHaveLength(512 * 1024)
  })

  it('is an empty string for an id that is not saved', () => {
    putList([rec()])
    expect(earlierAgentOutput('ca-unknown')).toBe('')
  })

  it('is an empty string for an id that is not text', () => {
    putList([rec(), rec({ id: '7', output: 'seven' })])
    for (const id of [7, null, undefined, {}, ['ca-1'], true, Symbol('x')]) expect(earlierAgentOutput(id)).toBe('')
  })

  it('is an empty string for a record that saved none, or one that is not text', () => {
    putList([rec({ id: 'ca-a', output: '' }), rec({ id: 'ca-b', output: undefined }), rec({ id: 'ca-c', output: 7 })])
    expect(earlierAgentOutput('ca-a')).toBe('')
    expect(earlierAgentOutput('ca-b')).toBe('')
    expect(earlierAgentOutput('ca-c')).toBe('')
  })
})

describe('a plain read: nothing is written, moved or added', () => {
  it('the file keeps its bytes and its time after both reads', () => {
    putOdd([rec({ id: 'ca-a', status: 'running' }), rec({ id: 'ca-b' })])
    stamp()
    const before = snapshot()
    expect(listEarlierAgents()).toHaveLength(2)
    expect(earlierAgentOutput('ca-a')).toBe('half way')
    expect(earlierAgentOutput('ca-none')).toBe('')
    expect(snapshot()).toEqual(before)
    expect(before.names).toEqual(['cloud-agents.json'])
  })

  it('a file that does not parse stays where it is, and no copy of it appears', () => {
    put('[{"id": "ca-1", "name": "Nightly\r\n')
    stamp()
    const before = snapshot()
    expect(listEarlierAgents()).toEqual([])
    expect(earlierAgentOutput('ca-1')).toBe('')
    expect(snapshot()).toEqual(before)
    expect(fs.readdirSync(CONFIG)).toEqual(['cloud-agents.json'])
    expect(fs.readdirSync(CONFIG).some((n) => n.includes('.corrupt-'))).toBe(false)
  })

  it('a file that is not a list stays as it is', () => {
    put('{"agents": []}\r\n')
    stamp()
    const before = snapshot()
    listEarlierAgents()
    expect(snapshot()).toEqual(before)
  })

  it('reading with no CONFIG folder makes none', () => {
    expect(fs.existsSync(CONFIG)).toBe(false)
    listEarlierAgents()
    earlierAgentOutput('ca-1')
    expect(fs.existsSync(CONFIG)).toBe(false)
  })
})

describe('the module', () => {
  // Comments hold the words these checks look for; only the code is read.
  const code = fs.readFileSync(path.resolve(__dirname, '../../../src/main/earlier-agents.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

  it('imports neither the cloud agent manager nor the persist latch', () => {
    const imports = code.match(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+['"][^'"]+['"]/g) ?? []
    expect(imports.length).toBeGreaterThan(0)
    for (const line of imports) {
      expect(line).not.toMatch(/cloud-agent-manager/)
      expect(line).not.toMatch(/persist-latch/)
    }
    expect(code).not.toMatch(/import\(\s*['"][^'"]*(cloud-agent-manager|persist-latch)/)
  })

  it('reads through readConfig and no other config call', () => {
    expect(code).toMatch(/\breadConfig\b/)
    expect(code).not.toMatch(/\b(readConfigChecked|writeConfig|saveConfig|loadAllConfig|loadConfigLatched|ensureConfigDir|snapshotConfig)\b/)
  })

  it('imports no file system module and calls no write', () => {
    expect(code).not.toMatch(/from\s+['"](node:)?(fs|fs\/promises)['"]/)
    expect(code).not.toMatch(/\b(writeFile|writeFileSync|appendFile|appendFileSync|rename|renameSync|copyFile|copyFileSync|unlink|unlinkSync|rmSync|rm|mkdir|mkdirSync|truncate|utimes|createWriteStream)\s*\(/)
  })
})
