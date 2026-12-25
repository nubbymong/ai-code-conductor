// What goes along when a tab's account changes on this computer: the MCP servers
// Claude Code keeps in an account's settings file (`.claude.json`), the account's
// own (top level) and those of the folder the session starts in.
//  - A name the new account does not have is added, with its entry as it is.
//  - A name it has is not touched, whatever its entry holds.
//  - Another folder's entries stay where they are.
//  - A file that cannot be read is left as it is, and nothing throws.
//  - The answer and the log hold names and counts, never an entry's values.
// Both accounts' folders are made here, under a root the test sets.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

import { _setRootsForTest, getProfileConfigDir } from '../../../../src/main/account-profiles'
import { carryServers, carryServersAtStart } from '../../../../src/main/providers/claude/carried-servers'
import { openSession, setAccount } from '../../../../src/main/sessions/session-directory'
import { IS_JSON, NOT_JSON } from '../../remote-helper/carried-servers-cases'

const FROM = 'profile-carry0001-aaaaaa'
const TO = 'profile-carry0002-bbbbbb'
/** A value no log line or answer may hold. */
const SECRET = 'value-that-stays-in-the-file'

let sandbox = ''
let folder = ''
let logged: string[] = []
const log = (line: string): void => { logged.push(line) }

const fileOf = (id: string): string => path.join(getProfileConfigDir(id), '.claude.json')
const write = (id: string, value: unknown): void => {
  fs.mkdirSync(getProfileConfigDir(id), { recursive: true })
  fs.writeFileSync(fileOf(id), typeof value === 'string' ? value : JSON.stringify(value, null, 2))
}
const read = (id: string): any => JSON.parse(fs.readFileSync(fileOf(id), 'utf8'))
/** The name Claude Code files a folder under: forward slashes. */
const keyOf = (p: string): string => p.replace(/\\/g, '/')
const server = (command: string): object => ({ type: 'stdio', command, args: ['--flag'], env: { TOKEN: SECRET } })

beforeEach(() => {
  // The native real path, as the program finds the repository by (a short name in a Windows temp path is not the long one).
  sandbox = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-carried-servers-')))
  folder = path.join(sandbox, 'work', 'project')
  fs.mkdirSync(folder, { recursive: true })
  _setRootsForTest({ resourcesDir: path.join(sandbox, 'resources'), sharedRoot: path.join(sandbox, 'home', '.claude') })
  logged = []
})
afterEach(() => {
  _setRootsForTest(null)
  fs.rmSync(sandbox, { recursive: true, force: true })
})

describe('a settings file that is not JSON is left as it is, the one read and the one written', () => {
  it.each(NOT_JSON.map((c) => [c.what, c.bytes] as const))('%s', (_what, bytes) => {
    const good = { mcpServers: { here: server('here-cmd') } }
    const failed = { done: 'failed', why: 'unreadable' }
    write(FROM, good)
    fs.mkdirSync(getProfileConfigDir(TO), { recursive: true })
    fs.writeFileSync(fileOf(TO), bytes)
    expect(carryServers(FROM, TO, folder, log)).toEqual(failed)
    expect(fs.readFileSync(fileOf(TO)).equals(bytes)).toBe(true)
    fs.writeFileSync(fileOf(FROM), bytes)
    write(TO, good)
    const before = fs.readFileSync(fileOf(TO))
    expect(carryServers(FROM, TO, folder, log)).toEqual(failed)
    expect(fs.readFileSync(fileOf(TO)).equals(before)).toBe(true)
  })

  it.each(IS_JSON.map((c) => [c.what, c.bytes] as const))('carries from a file with %s', (_what, bytes) => {
    fs.mkdirSync(getProfileConfigDir(FROM), { recursive: true })
    fs.writeFileSync(fileOf(FROM), bytes)
    write(TO, { mcpServers: {} })
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'carried', added: ['odd'], kept: [] })
    // And into it, when it is the file written.
    write(FROM, { mcpServers: { here: server('here-cmd') } })
    fs.writeFileSync(fileOf(TO), bytes)
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'carried', added: ['here'], kept: [] })
    expect(Object.keys(read(TO).mcpServers).sort()).toEqual(['here', 'odd'])
  })
})

describe('the servers that go with an account change', () => {
  it('adds the account\'s own server and the folder\'s, with their entries as they are, and names them', () => {
    write(FROM, { mcpServers: { own: server('own-cmd') }, projects: { [keyOf(folder)]: { mcpServers: { here: server('here-cmd') } } } })
    write(TO, { numStartups: 3 })
    const answer = carryServers(FROM, TO, folder, log)
    expect(answer).toEqual({ done: 'carried', added: ['own', 'here'], kept: [] })
    expect(read(TO)).toEqual({ numStartups: 3, mcpServers: { own: server('own-cmd') }, projects: { [keyOf(folder)]: { mcpServers: { here: server('here-cmd') } } } })
  })

  it('leaves a server the new account has as it is, in either place, and says which differ', () => {
    write(FROM, {
      mcpServers: { own: server('old-own'), same: server('same-cmd'), extra: server('extra-cmd') },
      projects: { [keyOf(folder)]: { mcpServers: { here: server('old-here') } } },
    })
    write(TO, { mcpServers: { own: server('new-own'), same: server('same-cmd') }, projects: { [keyOf(folder)]: { mcpServers: { here: server('new-here') }, history: [1] } } })
    const answer = carryServers(FROM, TO, folder, log)
    expect(answer).toEqual({ done: 'carried', added: ['extra'], kept: ['own', 'here'] })
    expect(read(TO).mcpServers).toEqual({ own: server('new-own'), same: server('same-cmd'), extra: server('extra-cmd') })
    expect(read(TO).projects[keyOf(folder)]).toEqual({ mcpServers: { here: server('new-here') }, history: [1] })
  })

  it('leaves another folder\'s servers where they are', () => {
    const other = keyOf(path.join(sandbox, 'work', 'other'))
    write(FROM, { projects: { [other]: { mcpServers: { away: server('away-cmd') } }, [keyOf(path.dirname(folder))]: { mcpServers: { above: server('above-cmd') } } } })
    write(TO, { mcpServers: {} })
    const before = fs.readFileSync(fileOf(TO), 'utf8')
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'nothing', kept: [] })
    expect(fs.readFileSync(fileOf(TO), 'utf8')).toBe(before)
  })

  it('adds to the entry the new account already keeps for the folder, however it spells it', () => {
    write(FROM, { projects: { [keyOf(folder)]: { mcpServers: { here: server('here-cmd') } } } })
    const spelled = process.platform === 'win32' ? `${folder}` : `${keyOf(folder)}/`
    write(TO, { projects: { [spelled]: { allowedTools: ['a'] } } })
    expect(carryServers(FROM, TO, folder, log).done).toBe('carried')
    expect(Object.keys(read(TO).projects)).toEqual([spelled])
    expect(read(TO).projects[spelled]).toEqual({ allowedTools: ['a'], mcpServers: { here: server('here-cmd') } })
  })

  it('finds the entry of a session below the top of a repository under the repository', () => {
    const repo = path.join(sandbox, 'work', 'project')
    fs.mkdirSync(path.join(repo, '.git'))
    const below = path.join(repo, 'src', 'inner')
    fs.mkdirSync(below, { recursive: true })
    write(FROM, { projects: { [keyOf(repo)]: { mcpServers: { repoWide: server('repo-cmd') } } } })
    write(TO, {})
    expect(carryServers(FROM, TO, below, log)).toEqual({ done: 'carried', added: ['repoWide'], kept: [] })
    expect(read(TO).projects[keyOf(repo)].mcpServers.repoWide).toEqual(server('repo-cmd'))
  })

  it('carries the folder\'s approvals of its own server file by the same rule', () => {
    write(FROM, { projects: { [keyOf(folder)]: { enabledMcpjsonServers: ['yes', 'refused-there'], disabledMcpjsonServers: ['no', 'allowed-there'], enableAllProjectMcpServers: true, hasTrustDialogAccepted: true } } })
    write(TO, { projects: { [keyOf(folder)]: { enabledMcpjsonServers: ['allowed-there'], disabledMcpjsonServers: ['refused-there'], enableAllProjectMcpServers: false } } })
    expect(carryServers(FROM, TO, folder, log).done).toBe('carried')
    expect(read(TO).projects[keyOf(folder)]).toEqual({
      enabledMcpjsonServers: ['allowed-there', 'yes'],
      disabledMcpjsonServers: ['refused-there', 'no'],
      enableAllProjectMcpServers: false,
    })
  })

  it('keeps every other member of the file, and its rights', () => {
    write(FROM, { mcpServers: { own: server('own-cmd') }, oauthAccount: { emailAddress: 'from@example.test' }, userID: 'from-user' })
    write(TO, { oauthAccount: { emailAddress: 'to@example.test' }, userID: 'to-user', projects: { '/elsewhere': { history: ['x'] } }, __proto__extra: 1 })
    if (process.platform !== 'win32') fs.chmodSync(fileOf(TO), 0o600)
    expect(carryServers(FROM, TO, folder, log).done).toBe('carried')
    const after = read(TO)
    expect(after.oauthAccount).toEqual({ emailAddress: 'to@example.test' })
    expect(after.userID).toBe('to-user')
    expect(after.projects).toEqual({ '/elsewhere': { history: ['x'] } })
    if (process.platform !== 'win32') expect(fs.statSync(fileOf(TO)).mode & 0o777).toBe(0o600)
    expect(fs.readdirSync(getProfileConfigDir(TO))).toEqual(['.claude.json'])
  })

  it('takes a server name that is also a member every object has', () => {
    write(FROM, `{"mcpServers":{"__proto__":{"command":"p"},"constructor":{"command":"c"}}}`)
    write(TO, { mcpServers: {} })
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'carried', added: ['__proto__', 'constructor'], kept: [] })
    const text = fs.readFileSync(fileOf(TO), 'utf8')
    expect(text).toContain('"__proto__"')
    expect(text).toContain('"constructor"')
  })

  it('does not carry the app\'s own entries', () => {
    write(FROM, { mcpServers: { conductor: server('a'), 'conductor-vision': server('b') } })
    write(TO, {})
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'nothing', kept: [] })
  })

  it.each([
    ['the new account\'s file is not JSON', JSON.stringify({ mcpServers: { own: { command: 'x' } } }), '{ half'],
    ['the new account\'s file is a list', JSON.stringify({ mcpServers: { own: { command: 'x' } } }), '[1]'],
    ['the old account\'s file is not JSON', '{ half', '{"a":1}'],
  ])('leaves the files as they are when %s', (_what, from, to) => {
    write(FROM, from)
    write(TO, to)
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'failed', why: 'unreadable' })
    expect(fs.readFileSync(fileOf(TO), 'utf8')).toBe(to)
    expect(fs.readFileSync(fileOf(FROM), 'utf8')).toBe(from)
  })

  it('makes the new account\'s file when it has none, and does nothing when the old account has none', () => {
    write(FROM, { mcpServers: { own: server('own-cmd') } })
    fs.mkdirSync(getProfileConfigDir(TO), { recursive: true })
    expect(carryServers(FROM, TO, folder, log).done).toBe('carried')
    expect(read(TO)).toEqual({ mcpServers: { own: server('own-cmd') } })
    fs.rmSync(fileOf(FROM))
    expect(carryServers(FROM, TO, folder, log)).toEqual({ done: 'nothing', kept: [] })
  })

  it('says counts and cleaned names only: no value of an entry is in the answer or a log line', () => {
    const spoofed = 'na‮me\n[x]'
    write(FROM, { mcpServers: { [spoofed]: server('own-cmd'), plain: server('p') } })
    write(TO, { mcpServers: { plain: server('other') } })
    const answer = carryServers(FROM, TO, folder, log)
    const said = JSON.stringify(answer) + logged.join('\n')
    expect(said).not.toContain(SECRET)
    expect(said).not.toContain('‮')
    expect(logged.join(' ')).toContain('plain')
    expect(logged.every((l) => !l.includes('\n'))).toBe(true)
    expect(read(TO).mcpServers[spoofed]).toEqual(server('own-cmd'))
  })

  it('logs no text of a file it could not read', () => {
    write(FROM, `{"mcpServers":{"own":{"env":{"TOKEN":"${SECRET}"}}}`)
    write(TO, {})
    carryServers(FROM, TO, folder, log)
    expect(logged.join('\n')).not.toContain(SECRET)
  })
})

describe('a start of a tab', () => {
  let tabs = 0
  let TAB = ''
  beforeEach(() => {
    TAB = 'tab-carry-' + (++tabs)
    write(FROM, { mcpServers: { own: server('own-cmd') } })
    write(TO, {})
    openSession(TAB)
  })

  it('on another account than the tab ran on carries the servers', () => {
    setAccount(TAB, { provider: 'claude', id: FROM })
    carryServersAtStart(TAB, 'claude', TO, folder, log)
    expect(read(TO).mcpServers).toEqual({ own: server('own-cmd') })
  })

  it.each([
    ['the tab ran on the same account', { provider: 'claude' as const, id: TO }],
    ['the tab ran another assistant', { provider: 'codex' as const, id: FROM }],
    ['the tab has run on no account', null],
  ])('carries nothing when %s', (_what, before) => {
    setAccount(TAB, before)
    carryServersAtStart(TAB, 'claude', TO, folder, log)
    expect(read(TO)).toEqual({})
  })
})
