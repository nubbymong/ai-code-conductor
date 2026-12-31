/**
 * The judges of tests/e2e/way-back.spec.ts and the script of way-back.yml: each
 * judge passes the right reading and names a fault for a wrong one and for one
 * that was not taken. Then the workflow's own rules: its permissions, its
 * pinned actions and that an input reaches a command only after its check.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import * as J from '../../e2e/helpers/way-back-judges'
import { EXPLAINED, ALLOWED_LOG, REMOVED_BY } from '../../e2e/helpers/way-back-explained'

const W = require('../../../scripts/ci/way-back.cjs') as {
  asked: (env: Record<string, string>) => { new: string; build_run: string }
  packageName: (names: string[], platform: string) => string
  sumsOf: (text: string) => Map<string, string>
  manifestVersion: (text: string) => string
  notRun: (record: unknown) => string | null
}

const first: J.ExpectedAccount = { role: 'first', id: 'profile-a-000001', email: 'first@example.invalid' }
const second: J.ExpectedAccount = { role: 'second', id: 'profile-b-000002', email: 'second@example.invalid' }
const both = [first, second]

describe('the chain', () => {
  it('starts on 2.1.2 and comes back to the new version after each step back', () => {
    expect(J.CHAIN.map((s) => s.which)).toEqual(['old', 'new', 'old', 'new', 'older', 'new'])
    expect(J.CHAIN.map((s) => s.n)).toEqual([0, 1, 2, 3, 4, 5])
  })
})

describe('what runs, and what is installed', () => {
  it('faults another version, another place, and a reading not taken', () => {
    expect(J.versionFaults('2.1.2', { version: '2.1.2', place: 'C:\\A\\x.exe' }, 'c:\\a\\x.exe')).toEqual([])
    expect(J.versionFaults('2.1.2', { version: '2.2.0', place: '/a' }, '/a')).toHaveLength(1)
    expect(J.versionFaults('2.1.2', { version: '2.1.2', place: '/b' }, '/a')).toHaveLength(1)
    expect(J.versionFaults('2.1.2', null, '/a')[0]).toContain('not proven')
  })
  const good: J.InstallState = {
    entries: [{ displayName: 'AI Dev Conductor', version: '2.2.0', hive: 'HKEY_CURRENT_USER' }],
    folders: [{ path: 'C:\\p\\AI Code Conductor', exes: ['AI Code Conductor.exe', 'Uninstall AI Dev Conductor.exe'] }],
    links: [{ place: 'startMenuUser', name: 'AI Dev Conductor.lnk', target: 'x', targetThere: true }, { place: 'desktopUser', name: 'AI Dev Conductor.lnk', target: 'x', targetThere: true }],
    signatures: [{ name: 'AI-Code-Conductor-2.2.0.exe', status: 'Valid' }, { name: 'Uninstall AI Code Conductor.exe', status: 'Valid' }],
  }
  it('wants one entry, one program folder and one link in a place, to a file that is there', () => {
    expect(J.installFaults(good, '2.2.0')).toEqual([])
    expect(J.installFaults({ ...good, entries: [...good.entries, ...good.entries] }, '2.2.0')[0]).toContain('2 entries')
    expect(J.installFaults(good, '2.1.2')[0]).toContain('the Apps list says')
    expect(J.installFaults({ ...good, folders: [...good.folders, { path: 'C:\\p\\AI Dev Conductor', exes: ['AI Dev Conductor.exe'] }] }, '2.2.0')[0]).toContain('2 program folders')
    expect(J.installFaults({ ...good, links: [...good.links, { place: 'startMenuUser', name: 'AI Code Conductor.lnk', target: 'x', targetThere: true }] }, '2.2.0')[0]).toContain('2 links in startMenuUser')
    expect(J.installFaults({ ...good, links: [{ ...good.links[0], targetThere: false }] }, '2.2.0')[0]).toContain('not there')
    expect(J.installFaults({ ...good, links: [] }, '2.2.0')[0]).toContain('no link')
    expect(J.installFaults(null, '2.2.0')[0]).toContain('not proven')
    expect(J.installFaults({ ...good, signatures: [good.signatures[0]] }, '2.2.0')[0]).toContain('not both read')
    expect(J.installFaults({ ...good, signatures: [good.signatures[0], { name: 'u.exe', status: 'NotSigned' }] }, '2.2.0')[0]).toContain('reads NotSigned, not Valid')
  })
  it('wants the one program of a Linux or Mac user', () => {
    expect(J.programsFaults(['/a'], '/a')).toEqual([])
    expect(J.programsFaults(['/a', '/b'], '/a')).toHaveLength(1)
    expect(J.programsFaults([], '/a')).toHaveLength(1)
    expect(J.programsFaults(null, '/a')[0]).toContain('not proven')
  })
})

describe('the accounts', () => {
  const profiles = both.map((a) => ({ id: a.id, name: '', accountEmail: a.email }))
  const auth = both.map((a) => ({ profileId: a.id, oauthEmail: a.email, hasRefreshToken: true }))
  const rows: J.AccountRowRead[] = [{ role: 'first', signIn: 'Code session — signed in · max', words: 'first@example.invalid Code session — signed in' }, { role: 'second', signIn: 'Signed in', words: 'Second Signed in' }]
  it('passes two accounts listed and read as signed in', () => {
    expect(J.accountFaults(both, profiles, auth, rows)).toEqual([])
  })
  it('faults one gone from the list, one with no sign-in and one signed in as another', () => {
    expect(J.accountFaults(both, profiles.slice(0, 1), auth, rows).join(' ')).toContain('the second account is not in the list')
    expect(J.accountFaults(both, profiles, [auth[0], { ...auth[1], credentialsMissing: true }], rows)).toEqual(['accounts: the app reads the second account as having no sign-in'])
    expect(J.accountFaults(both, profiles, [{ ...auth[0], identityMismatch: true }, auth[1]], rows)).toHaveLength(1)
    expect(J.accountFaults(both, profiles, [{ ...auth[0], oauthEmail: 'other@example.invalid' }, auth[1]], rows)).toHaveLength(1)
    expect(J.accountFaults(both, profiles, [auth[0]], rows)).toHaveLength(1)
  })
  it('faults a row that says it is not signed in, says nothing, or is not there', () => {
    const said = (signIn: string, words = 'x') => J.accountFaults(both, profiles, auth, [rows[0], { role: 'second', signIn, words }])
    expect(said('Code session — not signed in')).toHaveLength(1)
    expect(said('Not signed in')).toHaveLength(1)
    expect(said('Code session (not checked)')).toHaveLength(1)
    expect(said('Signed in', 'setup incomplete')).toHaveLength(1)
    expect(said('', 'a row with no sign-in line')).toHaveLength(1)
    expect(said('12 Dec')).toEqual([])
    expect(J.accountFaults(both, profiles, auth, [rows[0]])).toHaveLength(1)
  })
  it('faults each reading that was not taken', () => {
    expect(J.accountFaults(both, null, null, null).filter((f) => f.includes('not proven'))).toHaveLength(3)
  })
})

describe('the sessions', () => {
  const start = (account: string): J.Start => ({ at: 1, kind: 'session', cwd: '/w', account, fromHome: account, fromUserProfile: account, args: [] })
  const read = (role: 'first' | 'second', account: string, over: Partial<J.StartRead> = {}): J.StartRead => ({ role, chosen: account, starts: [start(account)], said: '', ...over })
  it('passes one start each, on the account of its config', () => {
    for (const os of ['win32', 'linux'] as const) expect(J.startFaults(os, 'new', both, [read('first', first.id), read('second', second.id)])).toEqual([])
  })
  it('faults none, two, the other account, the wrong choice and a config never started', () => {
    expect(J.startFaults('linux', 'old', [first], [read('first', first.id, { starts: [] })])).toHaveLength(1)
    expect(J.startFaults('linux', 'old', [first], [read('first', first.id, { starts: [start(first.id), start(first.id)] })])).toHaveLength(1)
    expect(J.startFaults('linux', 'old', both, [read('first', first.id), read('second', second.id, { starts: [start(first.id)] })])[0]).toContain('the other account')
    expect(J.startFaults('win32', 'old', [first], [read('first', first.id, { starts: [start('not an account folder')] })])[0]).toContain('no folder of its account')
    expect(J.startFaults('win32', 'old', [first], [read('first', first.id, { chosen: second.id })])[0]).toContain('another account')
    expect(J.startFaults('win32', 'old', both, [read('first', first.id)])[0]).toContain('not proven')
  })
  it('on a Mac, wants the new version to start the first account only, and to say why', () => {
    const refused = read('second', second.id, { starts: [], said: 'On a Mac, only your normal Claude sign-in can be used, so this account cannot start it.' })
    expect(J.startFaults('darwin', 'new', both, [read('first', first.id), refused])).toEqual([])
    expect(J.startFaults('darwin', 'new', both, [read('first', first.id), read('second', second.id)])).toHaveLength(2)
    expect(J.startFaults('darwin', 'new', both, [read('first', first.id), { ...refused, said: '' }])).toHaveLength(1)
    // 2.1.2 and 2.1.0 have no such rule.
    for (const which of ['old', 'older'] as const) expect(J.startFaults('darwin', which, both, [read('first', first.id), read('second', second.id)])).toEqual([])
    expect(J.refusesOnMac('linux', 'new', 'second')).toBe(false)
  })
})

describe('the user\'s files', () => {
  const buf = (v: unknown) => Buffer.from(JSON.stringify(v))
  const configs = [{ id: 'c1', label: 'One', workingDirectory: '/a', sessionType: 'local', profileId: 'p1' }, { id: 'c2', label: 'Two', sessionType: 'ssh', sshConfig: { host: '192.0.2.10', port: 22, detachable: false } }]
  const before = J.readOf('the saved configs', 'configs', buf(configs))
  const judged = (now: unknown, explained: readonly J.Explained[] = []) => J.judgeFile(before, J.readOf('the saved configs', 'configs', now === null ? null : buf(now)), explained)
  it('holds hashes, never contents', () => {
    const read = J.readOf('the sign-in', 'credentials', buf({ claudeAiOauth: { accessToken: 'made-up-value', refreshToken: 'another', expiresAt: 5, scopes: ['a'] } }))
    expect(JSON.stringify(read)).not.toContain('made-up-value')
    expect(Object.keys(read.parts!)).toEqual(['claudeAiOauth.accessToken', 'claudeAiOauth.refreshToken', 'claudeAiOauth.expiresAt'])
    expect(Object.keys(read.rest!)).toEqual(['claudeAiOauth.scopes'])
  })
  it('passes equal bytes, and the same values written again', () => {
    expect(judged(configs).state).toBe('equal')
    expect(J.judgeFile(before, J.readOf('the saved configs', 'configs', Buffer.from(JSON.stringify(configs, null, 2))), [])).toMatchObject({ state: 'changed', named: ['written again with the same values'], faults: [] })
  })
  it('faults a file gone, one that no longer reads, a config gone and a changed value the user made', () => {
    expect(judged(null).faults[0]).toContain('is gone')
    expect(J.judgeFile(before, J.readOf('the saved configs', 'configs', Buffer.from('{')), []).faults[0]).toContain('JSON')
    expect(judged(configs.slice(0, 1)).faults.join(' ')).toContain('c2: label')
    expect(judged([{ ...configs[0], profileId: 'p2' }, configs[1]]).faults[0]).toContain('c1: profileId')
    expect(judged([configs[0], { ...configs[1], sshConfig: { ...configs[1].sshConfig, port: 23 } }]).faults[0]).toContain('c2: sshConfig.port')
    expect(J.judgeFile(before, undefined, []).faults[0]).toContain('not proven')
    expect(J.judgeFiles([before], null, [])[0].faults[0]).toContain('not proven')
  })
  it('passes the parts of what the check itself made, and no other addition', () => {
    const now = J.readOf('the saved configs', 'configs', buf([...configs, { id: 'c3', label: 'Made here', sessionType: 'local' }]))
    expect(J.judgeFile(before, now, [], { made: ['c3'] })).toMatchObject({ state: 'changed', faults: [] })
    expect(J.judgeFile(before, now, [], { made: ['c4'] }).faults.length).toBeGreaterThan(0)
    expect(J.judgeFile(before, now, []).faults.length).toBeGreaterThan(0)
    // Never a value of an item that was there at the start.
    expect(J.judgeFile(before, J.readOf('the saved configs', 'configs', buf([{ ...configs[0], label: 'Uno' }, configs[1]])), [], { made: ['c1'] }).faults[0]).toContain('c1: label')
  })
  it('keeps a file that is gone a fault, and says who takes it away where the source does', () => {
    const kept = J.readOf('the first account\'s kept sign-in', 'credentials', buf({ claudeAiOauth: {} }))
    const gone = J.readOf('the first account\'s kept sign-in', 'credentials', null)
    const verdict = J.judgeFile(kept, gone, EXPLAINED, { removedBy: REMOVED_BY })
    expect(verdict.state).toBe('fault')
    expect(verdict.faults[0]).toContain('is gone (the new version takes such a file away')
    expect(J.judgeFile(before, J.readOf('the saved configs', 'configs', null), [], { removedBy: REMOVED_BY }).faults[0]).toBe('files: the saved configs is gone')
    for (const r of REMOVED_BY) expect(r.by).toMatch(/src\/[\w./-]+\.tsx?/)
  })
  it('faults a part that changed by nothing named, and passes one the source names', () => {
    const now = [{ ...configs[0], model: 'x' }, configs[1]]
    expect(judged(now).faults[0]).toContain('nothing this check can name')
    const named = judged(now, [{ kind: 'configs', how: 'added', part: /^model$/, why: 'the model the app keeps' }])
    expect(named).toMatchObject({ state: 'changed', faults: [] })
    expect(named.named[0]).toContain('the model the app keeps')
  })
  it('compares a file with no named part by all it holds', () => {
    const state = J.readOf('the app\'s file window-state.json', 'whole', buf({ x: 1, y: 2 }))
    expect(J.judgeFile(state, J.readOf(state.name, 'whole', Buffer.from('{ "y": 2, "x": 1 }')), []).state).toBe('changed')
    expect(J.judgeFile(state, J.readOf(state.name, 'whole', buf({ x: 1, y: 3 })), []).faults[0]).toContain('"y" changed')
    const bar = J.readOf('the app\'s file command-bar-ui.json', 'whole', buf({ barCollapsed: false, overflow: 'fold' }))
    expect(J.judgeFile(bar, J.readOf(bar.name, 'whole', buf({ barCollapsed: false, lastButtonKind: 'shell' })), EXPLAINED)).toMatchObject({ state: 'changed', faults: [] })
    expect(J.judgeFile(bar, J.readOf(bar.name, 'whole', buf({ overflow: 'fold' })), EXPLAINED).faults[0]).toContain('barCollapsed')
    expect(J.judgeFile(state, J.readOf(state.name, 'whole', null), []).faults[0]).toContain('is gone')
  })
  it('keeps the conversation to its bytes', () => {
    const t = J.readOf('the saved conversation', 'transcript', Buffer.from('a\n'))
    expect(J.judgeFile(t, J.readOf('the saved conversation', 'transcript', Buffer.from('a\nb\n')), EXPLAINED).faults).toHaveLength(1)
  })
  it('names each explained change with its source, and never one that drops a user\'s value', () => {
    for (const e of EXPLAINED) {
      expect(e.why).toMatch(/src\/[\w./-]+\.tsx?/)
      // Never a value of an account, a config or a button.
      if (e.how === 'gone') expect(e.kind).toBe('whole')
    }
    for (const a of ALLOWED_LOG) expect(a.why).toMatch(/src\/[\w./-]+\.tsx?/)
  })
})

describe('the app\'s error lines', () => {
  const registry = '[2026-01-01T00:00:00.000Z] [ERROR] [registry] claude: reconcile not applied (recovery): the account registry is in recovery mode'
  const refused = (account: string) => `[2026-01-01T00:00:00.000Z] [ERROR] [profiles] session 0a1b: fresh deferred spawn failed with no PTY -- notifying the renderer | machine=this-computer account=${account} feature=x`
  const left = (line: string, os: J.Os, which: J.Which) => J.unexpectedErrors([line], ALLOWED_LOG, os, which)
  it('passes a line only where it is right', () => {
    expect(left(registry, 'linux', 'old')).toEqual([])
    expect(left(registry, 'linux', 'new')).toHaveLength(1)
    expect(left(registry, 'win32', 'older')).toHaveLength(1)
    expect(left(refused('Second'), 'darwin', 'new')).toEqual([])
    expect(left(refused('Second'), 'darwin', 'old')).toHaveLength(1)
    expect(left(refused('Second'), 'win32', 'new')).toHaveLength(1)
    expect(left(refused('first@example.invalid'), 'darwin', 'new')).toHaveLength(1)
    expect(left('[2026-01-01T00:00:00.000Z] [ERROR] [profiles] something else', 'linux', 'old')).toHaveLength(1)
    const limit = '[2026-01-01T00:00:00.000Z] [ERROR] [github-update] Public API rate-limited (resets at 2026-01-01T01:00:00.000Z) -- skipping update check'
    for (const which of ['old', 'older'] as const) expect(left(limit, 'darwin', which)).toEqual([])
    expect(left(limit, 'darwin', 'new')).toHaveLength(1)
  })
})

describe('what was made in the new version', () => {
  const made: J.Made = { configId: 'c', configLabel: 'Made', commandId: 'b', commandLabel: 'Say', parts: { 'c: label': '1', 'b: label': '2' } }
  const file = (parts: Record<string, string>): J.FileRead => ({ name: 'n', kind: 'configs', sha256: 'x', parts, rest: {} })
  it('wants it in the files, unchanged, and shown', () => {
    const all = file({ 'c: label': '1' })
    const buttons = file({ 'b: label': '2' })
    expect(J.madeFaults(made, all, buttons, { config: true, command: true })).toEqual([])
    expect(J.madeFaults(made, all, buttons, 'not asked')).toEqual([])
    expect(J.madeFaults(made, file({}), buttons, 'not asked')).toHaveLength(1)
    expect(J.madeFaults(made, file({ 'c: label': 'z' }), buttons, 'not asked')).toHaveLength(1)
    expect(J.madeFaults(made, all, buttons, { config: false, command: false })).toHaveLength(2)
    expect(J.madeFaults(made, all, buttons, null)[0]).toContain('not proven')
    expect(J.madeFaults(null, all, buttons, 'not asked')[0]).toContain('not proven')
  })
})

describe('the table and the tokens', () => {
  it('counts the invented tokens a text holds', () => {
    expect(J.tokensIn('a made-up-x b', ['made-up-x', 'made-up-y'])).toBe(1)
  })
  it('keeps one row to a line', () => {
    const table = J.summaryTable([{ step: '0', version: '2.1.2', place: 'a|b', signedIn: 'first', started: 'first', equal: '1 of 1', changed: 'x\ny', faults: 0 }])
    expect(table.split('\n')).toHaveLength(3)
    expect(table).toContain('a/b')
  })
})

describe('what way-back.yml asks its script', () => {
  it('takes a version or a run number and nothing else', () => {
    expect(W.asked({})).toEqual({ new: '2.2.0-rc.2', build_run: '' })
    expect(W.asked({ ASKED_NEW: '2.2.0' })).toEqual({ new: '2.2.0', build_run: '' })
    expect(W.asked({ ASKED_BUILD_RUN: '123456789' })).toEqual({ new: '', build_run: '123456789' })
    for (const env of [{ ASKED_NEW: 'v2.2.0' }, { ASKED_NEW: '2.2.0; id' }, { ASKED_NEW: '2.2.0\nnew=x' }, { ASKED_BUILD_RUN: '12' }, { ASKED_BUILD_RUN: '123456x' }, { ASKED_NEW: '2.2.0', ASKED_BUILD_RUN: '123456789' }]) {
      expect(() => W.asked(env), JSON.stringify(env)).toThrow()
    }
  })
  it('picks each system\'s one package, by every name a release has used', () => {
    const names = ['AI-Code-Conductor-2.1.0-linux-x86_64.AppImage', 'AI-Code-Conductor-2.1.0-mac.dmg', 'AI-Code-Conductor-2.1.0-mac.dmg.blockmap', 'AI-Code-Conductor-2.1.0.exe', 'AI-Code-Conductor-2.1.0.exe.blockmap', 'latest.yml']
    expect(W.packageName(names, 'win32')).toBe('AI-Code-Conductor-2.1.0.exe')
    expect(W.packageName(names, 'linux')).toBe('AI-Code-Conductor-2.1.0-linux-x86_64.AppImage')
    expect(W.packageName(names, 'darwin')).toBe('AI-Code-Conductor-2.1.0-mac.dmg')
    expect(W.packageName(['AICodeConductor-2.2.0-rc.2-macos13.dmg', 'AICodeConductor-2.2.0-rc.2-macos13.dmg.blockmap'], 'darwin')).toBe('AICodeConductor-2.2.0-rc.2-macos13.dmg')
    expect(() => W.packageName(['latest.yml'], 'win32')).toThrow()
  })
  it('reads the sums a release lists and the version a build names', () => {
    expect(W.sumsOf(`${'A'.repeat(64)}  *dist/x.exe\nnot a line\n`).get('x.exe')).toBe('a'.repeat(64))
    expect(W.manifestVersion('version: 2.2.0-rc.3\nfiles: []\n')).toBe('2.2.0-rc.3')
    expect(() => W.manifestVersion('files: []')).toThrow()
  })
  it('calls a run whole only with every step read', () => {
    expect(W.notRun({ complete: true, rows: [1, 2, 3, 4, 5, 6] })).toBeNull()
    expect(W.notRun({ complete: false, rows: [1, 2, 3, 4, 5, 6] })).toBeTruthy()
    expect(W.notRun({ complete: true, rows: [] })).toBeTruthy()
    expect(W.notRun(null)).toBeTruthy()
  })
})

describe('way-back.yml', () => {
  const yml = readFileSync(resolve(__dirname, '../../../.github/workflows/way-back.yml'), 'utf8').replace(/\r\n/g, '\n')
  const ci = readFileSync(resolve(__dirname, '../../../.github/workflows/ci.yml'), 'utf8')
  it('reads the repository and, in the one job that takes a build, its runs', () => {
    expect(yml).toContain('\npermissions:\n  contents: read\n')
    expect(yml.match(/^\s*permissions:/gm)).toHaveLength(2)
    expect(yml.match(/^\s*[a-z-]+: (read|write)$/gm)!.map((l) => l.trim())).toEqual(['contents: read', 'contents: read', 'actions: read'])
    expect(yml).not.toContain('secrets.')
    expect(yml).not.toContain('pull_request')
  })
  it('pins every action to a commit ci.yml uses', () => {
    const used = [...yml.matchAll(/uses: (\S+)/g)].map((m) => m[1])
    expect(used.length).toBeGreaterThan(5)
    for (const u of used) {
      expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
      expect(ci, u).toContain(u)
    }
  })
  it('hands an input only to the check, through the environment, and uses what the check gave', () => {
    const uses = yml.split('\n').filter((l) => l.includes('inputs.'))
    expect(uses.map((l) => l.trim()).sort()).toEqual(['ASKED_BUILD_RUN: ${{ inputs.build_run }}', 'ASKED_NEW: ${{ inputs.new }}', 'group: way-back-${{ github.ref }}-${{ github.event_name }}-${{ inputs.new }}-${{ inputs.build_run }}'])
    // No expression is written into a command.
    for (const block of yml.split(/\n\s+run: \|\n/).slice(1)) expect(block.split(/\n\s{0,6}- /)[0]).not.toContain('${{')
    for (const line of yml.split('\n').filter((l) => /^\s+run: [^|]/.test(l))) expect(line).not.toContain('${{')
  })
  it('runs the three systems, each to its own end', () => {
    expect(yml).toContain('os: [windows-2025, ubuntu-24.04, macos-15]')
    expect(yml).toContain('fail-fast: false')
    expect(yml).toContain('timeout-minutes: 45')
    expect(yml).toContain('retention-days: 30')
  })
  it('points the providers\' names at the runner before anything runs', () => {
    expect(yml.indexOf('api.anthropic.com')).toBeGreaterThan(0)
    expect(yml.indexOf('api.anthropic.com')).toBeLessThan(yml.indexOf('tests/e2e/way-back.spec.ts --retries=0'))
  })
})
