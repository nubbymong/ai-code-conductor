/**
 * The judges of tests/e2e/way-back.spec.ts, its stand-in and the script of
 * way-back.yml: each judge passes the right reading and names a fault for each
 * wrong one and for one that was not taken. Then the workflow's own rules: its
 * permissions, its pinned actions and that an input reaches a command only after
 * its check.
 */
import { afterAll, describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import * as J from '../../e2e/helpers/way-back-judges'
import { EXPLAINED, ALLOWED_LOG, KEPT_COPIES, SAME_VALUES } from '../../e2e/helpers/way-back-explained'

type Build = { run: string; commit: string; branch: string }
const W = require('../../../scripts/ci/way-back.cjs') as {
  asked: (env: Record<string, string>) => { new: string; build_run: string }
  packageName: (names: string[], platform: string) => string
  sumsOf: (text: string) => Map<string, string>
  manifestVersion: (text: string) => string
  buildProblem: (number: string, run: unknown, listed: unknown, repo: string) => string | null
  buildOf: (env: Record<string, string>) => Build
  fromBuild: (dir: string, platform: string, build: Build) => { version: string; sha256: string; source: string; build: Build }
  scrubTokens: (dir: string) => string[]
  recordLines: (record: unknown) => string[]
  notRun: (record: unknown) => string | null
}
const S = require('../../e2e/helpers/way-back-claude.cjs') as {
  folderOf: (dir: string | undefined, own: string) => string
  environmentRead: (env: Record<string, string>, own: string) => { fromHome: string; fromUserProfile: string; configDirSet: string; signInVarSet: string }
  SIGN_IN_VARIABLES: string[]
}

const first: J.ExpectedAccount = { role: 'first', id: 'profile-a-000001', email: 'first@example.invalid' }
const second: J.ExpectedAccount = { role: 'second', id: 'profile-b-000002', email: 'second@example.invalid' }
const both = [first, second]
const step = (n: number) => J.CHAIN[n]

/** A session start on `account`, as a version that sets both variables gives it. */
const start = (account: string, over: Partial<J.Start> = {}): J.Start => ({ at: 1, kind: 'session', cwd: '/w', fromHome: account, fromUserProfile: account, configDirSet: 'no', signInVarSet: 'no', args: [], ...over })
/** The same on a Mac, where HOME stays the computer's own. */
const macStart = (account: string, over: Partial<J.Start> = {}): J.Start => start(account, { fromHome: J.OWN_HOME, ...over })
const read = (role: 'first' | 'second', account: string, over: Partial<J.StartRead> = {}): J.StartRead => ({ role, chosen: account, starts: [start(account)], said: '', ...over })
const macRead = (role: 'first' | 'second', account: string): J.StartRead => read(role, account, { starts: [macStart(account)] })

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
  const signer = 'A1'.repeat(20)
  const good: J.InstallState = {
    entries: [{ displayName: 'AI Dev Conductor', version: '2.2.0', hive: 'HKEY_CURRENT_USER' }],
    folders: [{ path: 'C:\\p\\AI Code Conductor', exes: ['AI Code Conductor.exe', 'Uninstall AI Dev Conductor.exe'] }],
    links: [{ place: 'startMenuUser', name: 'AI Dev Conductor.lnk', target: 'x', targetThere: true }, { place: 'desktopUser', name: 'AI Dev Conductor.lnk', target: 'x', targetThere: true }],
    signatures: [{ name: 'AI-Code-Conductor-2.2.0.exe', status: 'Valid', signer }, { name: 'Uninstall AI Code Conductor.exe', status: 'Valid', signer }],
    administrator: true,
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
    expect(J.installFaults({ ...good, signatures: [good.signatures[0], { name: 'u.exe', status: 'NotSigned', signer: '' }] }, '2.2.0')).toEqual(['install: the signature of u.exe reads NotSigned, not Valid'])
  })
  it('faults a signature whose signer was not read', () => {
    expect(J.installFaults({ ...good, signatures: [good.signatures[0], { name: 'u.exe', status: 'Valid', signer: '' }] }, '2.2.0')).toEqual(['install: who signed u.exe was not read (not proven)'])
    const ps1 = readFileSync(resolve(__dirname, '../../e2e/helpers/way-back-install.ps1'), 'utf8')
    expect(ps1).toContain('SignerCertificate.Thumbprint')
  })
  it('wants the one program of a Linux or Mac user', () => {
    expect(J.programsFaults(['/a'], '/a')).toEqual([])
    expect(J.programsFaults(['/a', '/b'], '/a')).toHaveLength(1)
    expect(J.programsFaults([], '/a')).toHaveLength(1)
    expect(J.programsFaults(null, '/a')[0]).toContain('not proven')
  })
})

const accountLines = (...a: Parameters<typeof J.accountFaults>) => J.linesOf(J.accountFaults(...a))
const startLines = (...a: Parameters<typeof J.startFaults>) => J.linesOf(J.startFaults(...a))

describe('the accounts', () => {
  const profiles = both.map((a) => ({ id: a.id, name: '', accountEmail: a.email }))
  const auth = both.map((a) => ({ profileId: a.id, oauthEmail: a.email, hasRefreshToken: true }))
  const rows: J.AccountRowRead[] = [{ role: 'first', signIn: 'Code session — signed in · max', words: 'first@example.invalid Code session — signed in' }, { role: 'second', signIn: 'Signed in', words: 'Second Signed in' }]
  it('passes two accounts listed and read as signed in', () => {
    expect(accountLines(both, profiles, auth, rows)).toEqual([])
  })
  it('faults one gone from the list, one with no sign-in and one signed in as another', () => {
    expect(accountLines(both, profiles.slice(0, 1), auth, rows).join(' ')).toContain('the second account is not in the list')
    expect(accountLines(both, profiles, [auth[0], { ...auth[1], credentialsMissing: true }], rows)).toEqual(['accounts: the app reads the second account as having no sign-in'])
    expect(accountLines(both, profiles, [{ ...auth[0], identityMismatch: true }, auth[1]], rows)).toHaveLength(1)
    expect(accountLines(both, profiles, [{ ...auth[0], oauthEmail: 'other@example.invalid' }, auth[1]], rows)).toHaveLength(1)
    expect(accountLines(both, profiles, [auth[0]], rows)).toHaveLength(1)
  })
  it('faults a row that says it is not signed in, says nothing, or is not there', () => {
    const said = (signIn: string, words = 'x') => accountLines(both, profiles, auth, [rows[0], { role: 'second', signIn, words }])
    expect(said('Code session — not signed in')).toHaveLength(1)
    expect(said('Not signed in')).toHaveLength(1)
    expect(said('Code session (not checked)')).toHaveLength(1)
    expect(said('Signed in', 'setup incomplete')).toHaveLength(1)
    expect(said('', 'a row with no sign-in line')).toHaveLength(1)
    expect(said('12 Dec')).toEqual([])
    expect(accountLines(both, profiles, auth, [rows[0]])).toHaveLength(1)
  })
  it('faults each reading that was not taken', () => {
    expect(accountLines(both, null, null, null).filter((f) => f.includes('not proven'))).toHaveLength(3)
  })
  it('counts in the table no account a fault is about, and none under a fault about neither', () => {
    expect(J.signedInCell('linux', both, [])).toBe('first, second')
    expect(J.signedInCell('linux', both, J.accountFaults(both, profiles, [auth[0], { ...auth[1], credentialsMissing: true }], rows))).toBe('first')
    expect(J.signedInCell('linux', both, J.accountFaults(both, profiles, auth, null))).toBe('none')
    // Whose a fault is does not hang on the words it quotes.
    expect(J.signedInCell('linux', both, J.accountFaults(both, profiles, auth, [rows[0], { role: 'second', signIn: 'Use the first account', words: 'x' }]))).toBe('first')
    expect(J.signedInCell('linux', both, J.accountFaults(both, profiles, auth, [{ role: 'first', signIn: 'Use the second account', words: 'x' }, rows[1]]))).toBe('second')
    expect(J.signedInCell('darwin', both, [])).toBe('first, second (its files only)')
  })
})

describe('the sessions', () => {
  const faults = (os: J.Os, s: J.Start) => startLines(os, 'old', [first], [read('first', first.id, { starts: [s] })])
  it('passes one start each, on the account of its config', () => {
    for (const os of ['win32', 'linux'] as const) expect(startLines(os, 'new', both, [read('first', first.id), read('second', second.id)])).toEqual([])
  })
  it('faults none, two, the other account, the wrong choice and a config never started', () => {
    expect(startLines('linux', 'old', [first], [read('first', first.id, { starts: [] })])).toHaveLength(1)
    expect(startLines('linux', 'old', [first], [read('first', first.id, { starts: [start(first.id), start(first.id)] })])).toHaveLength(1)
    expect(startLines('linux', 'old', both, [read('first', first.id), read('second', second.id, { starts: [start(first.id)] })])[0]).toContain('another account')
    expect(startLines('win32', 'old', [first], [read('first', first.id, { starts: [start('another folder')] })])[0]).toContain('not given its account\'s folder')
    expect(startLines('win32', 'old', [first], [read('first', first.id, { chosen: second.id })])[0]).toContain('another account')
    expect(startLines('win32', 'old', both, [read('first', first.id)])[0]).toContain('not proven')
  })
  it('judges HOME on Linux: the account\'s folder in USERPROFILE alone is not enough', () => {
    expect(faults('linux', start(first.id, { fromHome: J.OWN_HOME }))).toEqual([`start: the config on the first account was not given its account's folder in HOME (${J.OWN_HOME})`])
    expect(faults('linux', start(first.id, { fromHome: 'another folder' }))).toHaveLength(1)
    expect(faults('linux', start(first.id, { fromHome: 'none' }))).toHaveLength(1)
    expect(faults('linux', start(first.id, { fromUserProfile: 'none' }))).toEqual([])
  })
  it('judges USERPROFILE on Windows', () => {
    expect(faults('win32', start(first.id, { fromUserProfile: J.OWN_HOME }))[0]).toContain('in USERPROFILE')
    expect(faults('win32', start(first.id, { fromHome: 'none' }))).toEqual([])
  })
  it('on a Mac, wants the computer\'s own home and the account\'s folder named', () => {
    expect(faults('darwin', macStart(first.id))).toEqual([])
    expect(faults('darwin', start(first.id))[0]).toContain('in HOME, where on a Mac it is')
    expect(faults('darwin', macStart(first.id, { fromUserProfile: 'none' }))[0]).toContain('in USERPROFILE')
  })
  it('faults CLAUDE_CONFIG_DIR or a sign-in variable set, and either not recorded', () => {
    expect(faults('linux', start(first.id, { configDirSet: 'yes' }))).toEqual(['start: the config on the first account had CLAUDE_CONFIG_DIR set'])
    expect(faults('linux', start(first.id, { signInVarSet: 'yes' }))).toEqual(['start: the config on the first account had a sign-in variable set'])
    expect(faults('linux', start(first.id, { configDirSet: undefined }))[0]).toContain('not proven')
    expect(faults('linux', start(first.id, { signInVarSet: undefined }))[0]).toContain('not proven')
  })
  it('on a Mac, wants the new version to start the first account only, and to say why', () => {
    const refused = read('second', second.id, { starts: [], said: 'On a Mac, only your normal Claude sign-in can be used, so this account cannot start it.' })
    expect(startLines('darwin', 'new', both, [macRead('first', first.id), refused])).toEqual([])
    expect(startLines('darwin', 'new', both, [macRead('first', first.id), macRead('second', second.id)])).toHaveLength(2)
    expect(startLines('darwin', 'new', both, [macRead('first', first.id), { ...refused, said: '' }])).toHaveLength(1)
    // 2.1.2 and 2.1.0 have no such rule.
    for (const which of ['old', 'older'] as const) expect(startLines('darwin', which, both, [macRead('first', first.id), macRead('second', second.id)])).toEqual([])
    expect(J.refusesOnMac('linux', 'new', 'second')).toBe(false)
  })
  it('says in the table who a session runs as, and on a Mac never that the second ran on its own account', () => {
    expect(J.startedCell('linux', 'old', both, [read('first', first.id), read('second', second.id)])).toBe('first, second')
    expect(J.startedCell('linux', 'old', [first], [read('first', first.id, { starts: [start(first.id, { fromHome: J.OWN_HOME })] })])).toBe('first (another folder)')
    expect(J.startedCell('darwin', 'old', both, [macRead('first', first.id), macRead('second', second.id)])).toBe('first (the computer\'s sign-in), second config: the computer\'s sign-in')
    expect(J.startedCell('darwin', 'new', both, [macRead('first', first.id), read('second', second.id, { starts: [] })])).toBe('first (the computer\'s sign-in), second: none (the Mac rule)')
    expect(J.startedCell('win32', 'old', both, [read('first', first.id, { starts: [] })])).toBe('first: none, second: not read')
  })
})

describe('the stand-in\'s record of a start', () => {
  const root = mkdtempSync(join(tmpdir(), 'way-back-standin-'))
  const own = join(root, 'home')
  const account = join(root, 'account-profiles', 'profile-mabc12-0123ab')
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(own, { recursive: true })
  mkdirSync(join(account, 'work'), { recursive: true })
  it('names an account\'s folder, the computer\'s own home, another folder or none', () => {
    expect(S.folderOf(account, own)).toBe('profile-mabc12-0123ab')
    expect(S.folderOf(`${account}/`, own)).toBe('profile-mabc12-0123ab')
    expect(S.folderOf(own, own)).toBe(J.OWN_HOME)
    expect(S.folderOf(join(account, 'work'), own)).toBe('another folder')
    expect(S.folderOf(root, own)).toBe('another folder')
    expect(S.folderOf(undefined, own)).toBe('none')
    expect(S.folderOf('', own)).toBe('none')
  })
  it('keeps of the sign-in variables only whether one is set', () => {
    const clean = S.environmentRead({ HOME: own, USERPROFILE: account }, own)
    expect(clean).toEqual({ fromHome: J.OWN_HOME, fromUserProfile: 'profile-mabc12-0123ab', configDirSet: 'no', signInVarSet: 'no' })
    expect(S.environmentRead({ CLAUDE_CONFIG_DIR: '' }, own).configDirSet).toBe('yes')
    for (const name of S.SIGN_IN_VARIABLES) {
      const out = S.environmentRead({ [name]: 'made-up-value' }, own)
      expect(out.signInVarSet, name).toBe('yes')
      expect(JSON.stringify(out)).not.toContain('made-up-value')
    }
    expect(S.SIGN_IN_VARIABLES).toContain('ANTHROPIC_API_KEY')
    expect(S.SIGN_IN_VARIABLES).toContain('CLAUDE_CODE_OAUTH_TOKEN')
  })
})

describe('code reviews on 2.1.2, and the one account of a Mac', () => {
  const email = first.email
  const uses = `Code reviews use: ${email} (default)`
  const none = 'No account can run code reviews yet.'
  it('is read on 2.1.2 only', () => {
    for (const n of [1, 3, 4, 5]) expect(J.reviewerVerdict(step(n), null, email)).toEqual({ cell: '-', faults: [], named: null })
  })
  it('passes the first account, and names none as a result at step 2 only', () => {
    expect(J.reviewerVerdict(step(0), uses, email)).toEqual({ cell: 'first account', faults: [], named: null })
    expect(J.reviewerVerdict(step(2), uses, email).faults).toEqual([])
    const back = J.reviewerVerdict(step(2), none, email)
    expect(back.faults).toEqual([])
    expect(back.cell).toContain('none can run')
    expect(back.named).toContain(none)
    const start_ = J.reviewerVerdict(step(0), none, email)
    expect(start_.faults[0]).toContain(none)
    expect(start_.named).toBeNull()
  })
  it('faults a line not read and a line naming another account', () => {
    for (const line of [null, '']) expect(J.reviewerVerdict(step(2), line, email).faults[0]).toContain('not proven')
    expect(J.reviewerVerdict(step(0), 'Code reviews use: Second', email).faults).toHaveLength(1)
    expect(J.reviewerVerdict(step(2), 'something else', email).faults).toHaveLength(1)
  })
  it('wants the older versions to say on a Mac that they have one account', () => {
    const said = 'Multiple accounts are not available on macOS yet: Claude Code stores its sign-in in the Keychain.'
    for (const which of ['old', 'older'] as const) {
      expect(J.macOneAccountFaults('darwin', which, said)).toEqual([])
      expect(J.macOneAccountFaults('darwin', which, '')).toHaveLength(1)
      expect(J.macOneAccountFaults('darwin', which, null)[0]).toContain('not proven')
      expect(J.macOneAccountFaults('linux', which, null)).toEqual([])
    }
    expect(J.macOneAccountFaults('darwin', 'new', null)).toEqual([])
  })
})

const buf = (v: unknown) => Buffer.from(JSON.stringify(v))

describe('the user\'s files', () => {
  const configs = [{ id: 'c1', label: 'One', workingDirectory: '/a', sessionType: 'local', profileId: 'p1' }, { id: 'c2', label: 'Two', sessionType: 'ssh', sshConfig: { host: '192.0.2.10', port: 22, detachable: false } }]
  const before = J.readOf('the saved configs', 'configs', buf(configs))
  const judged = (now: unknown, explained: readonly J.Explained[] = []) => J.judgeFile(before, J.readOf('the saved configs', 'configs', now === null ? null : buf(now)), explained)
  it('holds hashes, never contents', () => {
    const got = J.readOf('the sign-in', 'credentials', buf({ claudeAiOauth: { accessToken: 'made-up-value', refreshToken: 'another', expiresAt: 5, scopes: ['a'] } }))
    expect(JSON.stringify(got)).not.toContain('made-up-value')
    expect(Object.keys(got.parts!)).toEqual(['claudeAiOauth.accessToken', 'claudeAiOauth.refreshToken', 'claudeAiOauth.expiresAt'])
    expect(Object.keys(got.rest!)).toEqual(['claudeAiOauth.scopes'])
  })
  it('passes equal bytes', () => {
    expect(judged(configs).state).toBe('equal')
  })
  it('passes the same values written again only where the code that writes them is named', () => {
    const again = J.readOf('the saved configs', 'configs', Buffer.from(JSON.stringify(configs, null, 2)))
    expect(J.judgeFile(before, again, []).faults[0]).toContain('by nothing this check can name')
    expect(J.judgeFile(before, again, [], { sameValues: [{ name: /other file/, why: 'w' }] }).state).toBe('fault')
    expect(J.judgeFile(before, again, [], { sameValues: [{ name: /saved configs/, why: 'the writer' }] })).toMatchObject({ state: 'changed', faults: [], named: ['written again with the same values: the writer'] })
    const kept = J.readOf(J.FILE_NAMES.settingsCopy('second'), 'claude-json', buf({ oauthAccount: { emailAddress: 'a' } }))
    const line = J.readOf(kept.name, 'claude-json', Buffer.from('{ "oauthAccount": { "emailAddress": "a" } }'))
    expect(J.judgeFile(kept, line, [], { sameValues: SAME_VALUES }).named[0]).toContain('writeCanonicalIdentity')
    for (const w of SAME_VALUES) expect(w.why).toMatch(/src\/[\w./-]+\.tsx?/)
  })
  it('faults a file gone, one that no longer reads, a config gone and a changed value the user made', () => {
    expect(judged(null)).toMatchObject({ state: 'fault', gone: true, faults: ['files: the saved configs is gone'] })
    expect(J.judgeFile(before, J.readOf('the saved configs', 'configs', Buffer.from('{')), []).faults[0]).toContain('JSON')
    expect(judged(configs.slice(0, 1)).faults.join(' ')).toContain('c2: label')
    expect(judged([{ ...configs[0], profileId: 'p2' }, configs[1]]).faults[0]).toContain('c1: profileId')
    expect(judged([configs[0], { ...configs[1], sshConfig: { ...configs[1].sshConfig, port: 23 } }]).faults[0]).toContain('c2: sshConfig.port')
    expect(J.judgeFile(before, undefined, []).faults[0]).toContain('not proven')
    expect(J.judgeFiles([before], null, [])[0].faults[0]).toContain('not proven')
    expect(J.judgeFile(J.readOf('x', 'configs', null), J.readOf('x', 'configs', null), []).faults[0]).toContain('not proven')
  })
  it('names a file that comes back against the step before', () => {
    const none = J.readOf('the sign-in', 'credentials', null)
    const there = J.readOf('the sign-in', 'credentials', buf({ claudeAiOauth: {} }))
    expect(J.judgeFile(none, there, [], { previous: true })).toMatchObject({ state: 'changed', faults: [] })
    expect(J.judgeFile(none, there, [], { previous: true }).named[0]).toContain('came back')
    expect(J.judgeFile(none, none, [], { previous: true })).toMatchObject({ state: 'equal', faults: [] })
    expect(J.judgeFile(there, none, [], { previous: true }).gone).toBe(true)
  })
  it('passes the parts of what the check itself made, and no other addition', () => {
    const now = J.readOf('the saved configs', 'configs', buf([...configs, { id: 'c3', label: 'Made here', sessionType: 'local' }]))
    expect(J.judgeFile(before, now, [], { made: ['c3'] })).toMatchObject({ state: 'changed', faults: [] })
    expect(J.judgeFile(before, now, [], { made: ['c4'] }).faults.length).toBeGreaterThan(0)
    expect(J.judgeFile(before, now, []).faults.length).toBeGreaterThan(0)
    // Never a value of an item that was there at the start.
    expect(J.judgeFile(before, J.readOf('the saved configs', 'configs', buf([{ ...configs[0], label: 'Uno' }, configs[1]])), [], { made: ['c1'] }).faults[0]).toContain('c1: label')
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
    expect(J.judgeFile(state, J.readOf(state.name, 'whole', Buffer.from('{ "y": 2, "x": 1 }')), []).state).toBe('fault')
    expect(J.judgeFile(state, J.readOf(state.name, 'whole', buf({ x: 1, y: 3 })), []).faults[0]).toContain('"y" changed')
    expect(J.judgeFile(state, J.readOf(state.name, 'whole', null), []).faults[0]).toContain('is gone')
  })
  it('passes the command bar\'s lost setting only where the buttons are shown at that step', () => {
    const bar = J.readOf('the app\'s file command-bar-ui.json', 'whole', buf({ barCollapsed: false, overflow: 'fold' }))
    const now = J.readOf(bar.name, 'whole', buf({ barCollapsed: false, lastButtonKind: 'shell' }))
    expect(J.judgeFile(bar, now, EXPLAINED, { buttonsShown: true })).toMatchObject({ state: 'changed', faults: [] })
    for (const known of [{}, { buttonsShown: false }]) {
      expect(J.judgeFile(bar, now, EXPLAINED, known).faults).toEqual(['files: the app\'s file command-bar-ui.json: a part "overflow" gone, which is right only where the user\'s button and the made one are both shown at this step'])
    }
    expect(J.judgeFile(bar, J.readOf(bar.name, 'whole', buf({ overflow: 'fold' })), EXPLAINED, { buttonsShown: true }).faults[0]).toContain('barCollapsed')
  })
  it('keeps the conversation to its bytes', () => {
    const t = J.readOf('the saved conversation', 'transcript', Buffer.from('a\n'))
    expect(J.judgeFile(t, J.readOf('the saved conversation', 'transcript', Buffer.from('a\nb\n')), EXPLAINED).faults).toHaveLength(1)
  })
  it('names each explained change with its source, and never one that drops a user\'s value', () => {
    for (const e of EXPLAINED) {
      expect(e.why).toMatch(/src\/[\w./-]+\.tsx?/)
      // Never a value of an account, a config or a button; of the settings, never one the user made.
      if (e.how === 'gone') {
        expect(['whole', 'settings']).toContain(e.kind)
        if (e.kind === 'settings') for (const own of J.USER_FIELDS.settings) expect(e.part.test(own), own).toBe(false)
      }
    }
    for (const a of ALLOWED_LOG) expect(a.why).toMatch(/src\/[\w./-]+\.tsx?/)
    for (const k of KEPT_COPIES) expect(k.by).toMatch(/src\/[\w./-]+\.tsx?/)
  })
})

describe('the app\'s settings', () => {
  const seeded = { theme: 'dark', localMachineName: 'example-pc', updateChannel: 'stable', conductorTools: { vision: true, canvas: true }, debugMode: false }
  const before = J.readOf('the app\'s settings', 'settings', buf(seeded))
  const judged = (now: unknown, newVersion = '2.2.0') => J.judgeFile(before, J.readOf(before.name, 'settings', buf(now)), EXPLAINED, { newVersion, buttonsShown: true })
  it('is compared by top-level name, one level into a group', () => {
    expect(Object.keys(before.parts!)).toEqual(['theme', 'localMachineName', 'updateChannel'])
    expect(Object.keys(before.rest!)).toEqual(['conductorTools.vision', 'conductorTools.canvas', 'debugMode'])
    expect(J.readOf('s', 'settings', Buffer.from('[1]')).parts).toBeNull()
    expect(judged({ ...seeded, conductorTools: { vision: false, canvas: true } }).faults[0]).toContain('"conductorTools.vision" changed')
    expect(judged({ ...seeded, theme: 'light' }).faults[0]).toContain('what the user made "theme" changed')
    expect(judged({ ...seeded, updateChannelChosen: true }).faults[0]).toContain('"updateChannelChosen" added')
    expect(judged({ ...seeded, somethingNew: 1 }).faults[0]).toContain('by nothing this check can name')
  })
  it('passes the channel saved as beta only where the new version is a beta or rc build', () => {
    const beta = { ...seeded, updateChannel: 'beta' }
    for (const v of ['2.2.0-rc.2', '2.2.0-beta.1']) expect(judged(beta, v)).toMatchObject({ state: 'changed', faults: [] })
    expect(judged(beta, '2.2.0').faults).toEqual(['files: the app\'s settings: what the user made "updateChannel" changed, which is right only where the new version is a beta or rc build'])
    expect(judged(beta, '').faults).toHaveLength(1)
    expect(judged({ ...seeded, updateChannel: 'nightly' }, '2.2.0-rc.2').faults[0]).toContain('right only where it is "beta"')
    const { updateChannel: _gone, ...without } = seeded
    expect(judged(without, '2.2.0-rc.2').faults[0]).toContain('"updateChannel" gone')
  })
  it('passes what the new version writes, at the values the source gives', () => {
    const now = { ...seeded, conductorTools: { vision: true }, statusPins: { '*': true }, logsView: 'chat', tokenomicsEnabled: true, startClaudeInPowerShell: false, commandPromptButtons: 'send' }
    const { debugMode: _gone, ...written } = now
    expect(judged(written)).toMatchObject({ state: 'changed', faults: [] })
    expect(judged({ ...seeded, statusPins: { '*': false } }).faults[0]).toContain('right only where it is true')
    expect(judged({ ...seeded, logsView: 'plain' }).faults).toHaveLength(1)
    expect(judged({ ...seeded, tokenomicsEnabled: false }).faults).toHaveLength(1)
    expect(judged({ ...seeded, startClaudeInPowerShell: true }).faults).toHaveLength(1)
    expect(judged({ ...seeded, commandPromptButtons: 'type' }).faults).toHaveLength(1)
  })
})

describe('a setting an older version saves again', () => {
  const file = (held: unknown) => J.readOf('the settings', 'settings', buf(held))
  const judge = (now: unknown, known: J.Known) => J.judgeFile(file({ theme: 'x' }), file(now), EXPLAINED, known)
  it('passes at a step back, against the step before, with the older version\'s default only', () => {
    const back = { previous: true, goingBack: true }
    for (const now of [{ theme: 'x', debugMode: false }, { theme: 'x', conductorTools: { canvas: true } }]) {
      expect(judge(now, back)).toMatchObject({ state: 'changed', faults: [] })
      for (const known of [{}, { previous: true }, { goingBack: true }]) expect(judge(now, known).faults).toHaveLength(1)
    }
    expect(judge({ theme: 'x', debugMode: true }, back).faults).toHaveLength(1)
    expect(judge({ theme: 'x', conductorTools: { canvas: false } }, back).faults).toHaveLength(1)
  })
})

describe('a kept copy of a sign-in that is gone', () => {
  const copyOf = (role: 'first' | 'second') => KEPT_COPIES.find((k) => k.name === J.FILE_NAMES.keptSignIn(role))!
  const verdict = (name: string, state: J.FileVerdict['state'] = 'equal'): J.FileVerdict => ({ name, state, named: [], faults: [] })
  const gone = (name: string): J.FileVerdict => ({ name, state: 'fault', named: [], faults: [`files: ${name} is gone`], gone: true })
  const live = [J.FILE_NAMES.computerSignIn, J.FILE_NAMES.signIn('first'), J.FILE_NAMES.signIn('second')]
  const equal = live.map((n) => verdict(n))
  const right: J.StepFacts = { os: 'linux', accountFaults: [], starts: [read('first', first.id), read('second', second.id)], startFaults: [] }
  const why = (role: 'first' | 'second', over: Partial<J.StepFacts> = {}, verdicts = equal, taken = true) => J.removedCopyReasons(copyOf(role), { ...right, ...over }, verdicts, taken)
  const about = (role: J.Role): J.Fault[] => [{ role, line: `accounts: the app reads the ${role} account as having no sign-in` }]
  const unstarted = (role: J.Role): J.Fault[] => [{ role, line: `start: the config on the ${role} account was not given its account's folder in HOME (none)` }]

  it('covers each account\'s copy and the first run\'s, each with its live files', () => {
    expect(KEPT_COPIES.map((k) => k.name)).toEqual([J.FILE_NAMES.keptSignIn('first'), J.FILE_NAMES.keptSignIn('second'), J.FILE_NAMES.firstRunSignIn])
    expect(KEPT_COPIES.find((k) => k.name === J.FILE_NAMES.firstRunSignIn)!.live).toEqual([J.FILE_NAMES.computerSignIn, J.FILE_NAMES.signIn('first')])
    expect(copyOf('second').live).toEqual([J.FILE_NAMES.signIn('second')])
  })
  it('passes where the account is right at the same step in all three things', () => {
    expect(why('first')).toEqual([])
    expect(why('second')).toEqual([])
    // A fault that names only the other account says nothing of this one.
    expect(why('first', { accountFaults: about('second'), startFaults: unstarted('second') })).toEqual([])
  })
  it('does not pass without the app\'s own line that it took it away', () => {
    expect(why('first', {}, equal, false)).toEqual(['no line of app.log says the app took it away'])
  })
  it('does not pass where the account is not read as signed in', () => {
    expect(why('second', { accountFaults: about('second') })).toEqual(['the account is not read as signed in'])
    for (const role of ['first', 'second'] as const) expect(why(role, { accountFaults: J.accountFaults(both, null, null, null) })).toEqual(['the account is not read as signed in'])
    expect(why('second', { accountFaults: null })).toEqual(['the accounts were not read'])
  })
  it('does not pass where the account\'s session did not start from its own folder', () => {
    expect(why('second', { startFaults: unstarted('second') })).toEqual(['its session did not start as it should'])
    expect(why('second', { starts: [read('first', first.id)] })).toEqual(['no session start of the account was read'])
    expect(why('second', { starts: null })).toEqual(['no session start of the account was read'])
    expect(why('second', { startFaults: null })).toHaveLength(1)
  })
  it('does not pass where nothing started and the window\'s words name the other account', () => {
    for (const [role, other] of [['first', 'second'], ['second', 'first']] as const) {
      const starts = both.map((a) => (a.role === role ? { ...read(role, a.id, { starts: [] }), said: `Choose the ${other} account and try again.` } : read(a.role, a.id)))
      const startFaults = J.startFaults('linux', 'new', both, starts)
      expect(startFaults).toHaveLength(1)
      expect(why(role, { starts, startFaults })).toEqual(['its session did not start as it should'])
      expect(why(other, { starts, startFaults })).toEqual([])
    }
  })
  it('says on a Mac that the first account\'s session runs on the computer\'s sign-in, and nothing of a session on the second', () => {
    const taken = new Set(KEPT_COPIES.map((k) => k.name))
    const said = (os: J.Os, role: J.Role) => J.passRemovedCopies([...equal, gone(copyOf(role).name)], KEPT_COPIES, { ...right, os }, taken).at(-1)!.named[0]
    expect(said('darwin', 'first')).toContain('started on the computer\'s own sign-in')
    expect(said('darwin', 'first')).not.toContain('own folder')
    expect(said('darwin', 'second')).not.toContain('session')
    for (const os of ['win32', 'linux'] as const) expect(said(os, 'second')).toContain('its session started from its own folder')
  })
  it('on a Mac asks a session start of the first account only', () => {
    const none = { os: 'darwin' as const, starts: null, startFaults: null }
    expect(why('second', none)).toEqual([])
    expect(why('first', none)).toHaveLength(1)
    expect(why('second', { ...none, accountFaults: about('second') })).toHaveLength(1)
    expect(why('second', none, [verdict(J.FILE_NAMES.signIn('second'), 'changed')])).toHaveLength(1)
  })
  it('does not pass where a live sign-in file is changed, gone or not read', () => {
    for (const state of ['changed', 'fault'] as const) {
      expect(why('second', {}, [...equal.filter((v) => v.name !== J.FILE_NAMES.signIn('second')), verdict(J.FILE_NAMES.signIn('second'), state)])).toEqual([`${J.FILE_NAMES.signIn('second')} is not there and equal`])
    }
    expect(why('second', {}, [])).toHaveLength(1)
    // The first account is the computer's own sign-in: both of its files have to be right.
    for (const name of [J.FILE_NAMES.computerSignIn, J.FILE_NAMES.signIn('first')]) {
      expect(why('first', {}, equal.filter((v) => v.name !== name))).toEqual([`${name} is not there and equal`])
    }
  })
  it('turns only a kept copy into a change by design, and leaves every other file that is gone', () => {
    const taken = new Set(KEPT_COPIES.map((k) => k.name))
    const verdicts = [...equal, gone(copyOf('second').name), gone(J.FILE_NAMES.settingsCopy('second'))]
    const passed = J.passRemovedCopies(verdicts, KEPT_COPIES, right, taken)
    expect(passed.find((v) => v.name === copyOf('second').name)).toMatchObject({ state: 'changed', removedByDesign: true, faults: [] })
    expect(passed.find((v) => v.name === copyOf('second').name)!.named[0]).toContain('changed by design')
    expect(passed.find((v) => v.name === J.FILE_NAMES.settingsCopy('second'))).toEqual(gone(J.FILE_NAMES.settingsCopy('second')))
    const kept = J.passRemovedCopies(verdicts, KEPT_COPIES, { ...right, accountFaults: about('second') }, taken)
    expect(kept.find((v) => v.name === copyOf('second').name)!.faults[0]).toContain('is gone, and it is not passed as removed by design: the account is not read as signed in')
    // By its name alone, never.
    expect(J.passRemovedCopies([gone(copyOf('first').name)], KEPT_COPIES, right, taken)[0].state).toBe('fault')
  })
  it('counts as taken by the app only what went where app.log says so, and no more than it says', () => {
    const line = (n: number) => `[x] [INFO] [profiles] removed ${n} stored sign-in copies the app no longer keeps and rewrote 0 identity files without token fields; 0 could not be done`
    const files = (present: string[]) => KEPT_COPIES.map((k) => J.readOf(k.name, 'credentials', present.includes(k.name) ? buf({}) : null))
    const all = KEPT_COPIES.map((k) => k.name)
    expect(J.copiesTheAppTookAway(`${line(3)}\n${line(2)}`)).toBe(5)
    expect(J.copiesTheAppTookAway('nothing')).toBe(0)
    const took = J.takenByApp(KEPT_COPIES, new Set(), files(all), files([]), line(3))
    expect([...took.taken].sort()).toEqual([...all].sort())
    expect(took.faults).toEqual([])
    const silent = J.takenByApp(KEPT_COPIES, new Set(), files(all), files([]), 'no such line')
    expect(silent.taken.size).toBe(0)
    expect(silent.faults[0]).toContain('app.log says the app took away 0')
    const more = J.takenByApp(KEPT_COPIES, new Set(), files(all), files([all[2]]), line(1))
    expect(more.faults[0]).toContain('2 kept copies of a sign-in went at this step')
    // Still gone at the next step: still the app's. Back again: forgotten.
    expect([...J.takenByApp(KEPT_COPIES, took.taken, files([]), files([]), '').taken]).toHaveLength(3)
    expect([...J.takenByApp(KEPT_COPIES, took.taken, files([]), files([all[0]]), '').taken]).not.toContain(all[0])
    // Gone already at the step before, by something else: a later line of the app does not cover it.
    expect(J.takenByApp(KEPT_COPIES, new Set(), files([]), files([]), line(3)).taken.size).toBe(0)
  })
})

describe('the app\'s error lines', () => {
  const registry = '[2026-01-01T00:00:00.000Z] [ERROR] [registry] claude: reconcile not applied (recovery): the account registry is in recovery mode'
  const newer = '[2026-01-01T00:00:00.000Z] [INFO] [registry] recovery mode (newer-schema): schema 5 is newer than 4'
  const refused = (account: string) => `[2026-01-01T00:00:00.000Z] [ERROR] [profiles] session 0a1b: fresh deferred spawn failed with no PTY -- notifying the renderer | machine=this-computer account=${account} feature=x`
  const left = (line: string, os: J.Os, n: number, said = '') => J.unexpectedErrors([line], ALLOWED_LOG, os, step(n), said)
  it('passes the newer registry\'s line at step 2 only, and only where the log says that is why', () => {
    expect(left(registry, 'linux', 2, newer)).toEqual([])
    expect(left(registry, 'linux', 0, newer)).toHaveLength(1)
    expect(left(registry, 'linux', 2, '')).toHaveLength(1)
    expect(left(registry, 'linux', 2, newer.replace('newer-schema', 'invalid'))).toHaveLength(1)
    expect(left(registry, 'linux', 1, newer)).toHaveLength(1)
    expect(left(registry, 'win32', 4, newer)).toHaveLength(1)
  })
  it('passes the other lines only where they are right', () => {
    expect(left(refused('Second'), 'darwin', 1)).toEqual([])
    expect(left(refused('Second'), 'darwin', 2)).toHaveLength(1)
    expect(left(refused('Second'), 'win32', 1)).toHaveLength(1)
    expect(left(refused('first@example.invalid'), 'darwin', 1)).toHaveLength(1)
    expect(left('[2026-01-01T00:00:00.000Z] [ERROR] [profiles] something else', 'linux', 0)).toHaveLength(1)
    const limit = '[2026-01-01T00:00:00.000Z] [ERROR] [github-update] Public API rate-limited (resets at 2026-01-01T01:00:00.000Z) -- skipping update check'
    for (const n of [0, 2, 4]) expect(left(limit, 'darwin', n)).toEqual([])
    expect(left(limit, 'darwin', 1)).toHaveLength(1)
  })
})

describe('what was made in the new version, and what is shown', () => {
  const made: J.Made = { configId: 'c', configLabel: 'Made', commandId: 'b', commandLabel: 'Say', parts: { 'c: label': '1', 'b: label': '2' } }
  const file = (parts: Record<string, string>): J.FileRead => ({ name: 'n', kind: 'configs', sha256: 'x', parts, rest: {} })
  const labels = { config: 'Made', command: 'Say', seeded: 'List the notes' }
  it('wants it in the files, unchanged', () => {
    const all = file({ 'c: label': '1' })
    const buttons = file({ 'b: label': '2' })
    expect(J.madeFaults(made, all, buttons)).toEqual([])
    expect(J.madeFaults(made, file({}), buttons)).toHaveLength(1)
    expect(J.madeFaults(made, file({ 'c: label': 'z' }), buttons)).toHaveLength(1)
    expect(J.madeFaults(null, all, buttons)[0]).toContain('not proven')
  })
  it('wants the made config, the made button and the user\'s own button shown', () => {
    const shown: J.Shown = { config: true, command: true, seededCommand: true }
    expect(J.shownFaults(shown, labels)).toEqual([])
    expect(J.shownFaults({ ...shown, config: false }, labels)[0]).toContain('the config made in the new version (Made)')
    expect(J.shownFaults({ ...shown, command: false }, labels)[0]).toContain('the button made in the new version (Say)')
    expect(J.shownFaults({ ...shown, seededCommand: false }, labels)).toEqual(['shown: the command bar does not show the user\'s own button (List the notes)'])
    expect(J.shownFaults(null, labels)[0]).toContain('not proven')
  })
  it('is asked at every step from the one that makes them', () => {
    const spec = readFileSync(resolve(__dirname, '../../e2e/way-back.spec.ts'), 'utf8')
    expect(spec.match(/J\.shownFaults\(shown, LABELS\)/g)).toHaveLength(2)
    expect(spec).not.toContain('not asked')
  })
})

describe('the table and the tokens', () => {
  it('counts the invented tokens a text holds', () => {
    expect(J.tokensIn('a made-up-x b', ['made-up-x', 'made-up-y'])).toBe(1)
  })
  it('keeps one row to a line', () => {
    const table = J.summaryTable([{ step: '0', version: '2.1.2', place: 'a|b', signedIn: 'first', started: 'first', reviews: 'first account', equal: '1 of 1', changed: 'x\ny', faults: 0 }])
    expect(table.split('\n')).toHaveLength(3)
    expect(table).toContain('a/b')
    expect(table).toContain('Code reviews (2.1.2)')
    expect(table).toContain('| first account |')
  })
  it('takes every file that holds a token out of what is uploaded', () => {
    const dir = mkdtempSync(join(tmpdir(), 'way-back-upload-'))
    try {
      const tokens = [J.TOKENS.first.access, J.TOKENS.first.refresh, J.TOKENS.second.access, J.TOKENS.second.refresh]
      tokens.forEach((t, i) => writeFileSync(join(dir, `f${i}.log`), `a line with ${t} in it\n`))
      mkdirSync(join(dir, 'deeper'))
      writeFileSync(join(dir, 'deeper', 'readings.json'), JSON.stringify({ x: tokens[0] }))
      writeFileSync(join(dir, 'clean.log'), 'no token here\n')
      writeFileSync(join(dir, 'picture.png'), tokens[0])
      expect(W.scrubTokens(dir).sort()).toEqual(['deeper/readings.json', 'f0.log', 'f1.log', 'f2.log', 'f3.log'])
      for (const n of ['f0.log', join('deeper', 'readings.json')]) expect(J.tokensIn(readFileSync(join(dir, n), 'utf8'), tokens)).toBe(0)
      expect(readFileSync(join(dir, 'clean.log'), 'utf8')).toBe('no token here\n')
      expect(W.scrubTokens(dir)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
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
  it('takes the packages of a finished, green release.yml run of this repository only', () => {
    const repo = 'owner/name'
    const run = { id: 123456789, path: '.github/workflows/release.yml', event: 'workflow_dispatch', status: 'completed', conclusion: 'success', head_sha: 'a'.repeat(40), head_branch: 'release/v2.2.0', repository: { full_name: repo }, head_repository: { full_name: repo } }
    const artifacts = ['windows-installer', 'linux-appimage', 'macos-dmg'].map((name) => ({ name, expired: false }))
    const problem = (over: Record<string, unknown> = {}, held: unknown[] = artifacts, number = '123456789', at = repo) => W.buildProblem(number, { ...run, ...over }, { artifacts: held }, at)
    expect(problem()).toBeNull()
    expect(problem({ conclusion: 'failure' })).toContain('not ended green')
    expect(problem({ conclusion: null, status: 'in_progress' })).toContain('not ended green')
    expect(problem({ repository: { full_name: 'other/name' } })).toContain('not of this repository')
    expect(problem({ head_repository: { full_name: 'other/name' } })).toContain('another repository')
    expect(problem({ path: '.github/workflows/ci.yml' })).toContain('not of .github/workflows/release.yml')
    expect(problem({ event: 'push' })).toContain('not started by hand')
    expect(problem({ head_sha: 'abc' })).toContain('names no commit')
    expect(problem({ head_branch: 'a\nsha=b' })).toContain('names no branch')
    expect(problem({ id: 5 })).toContain('not about the run')
    expect(problem({}, artifacts, '12')).toContain('not the number')
    expect(problem({}, artifacts, '123456789', '')).toContain('not about the run')
    expect(problem({}, artifacts.slice(1))).toContain('0 artifacts named windows-installer')
    expect(problem({}, [...artifacts.slice(0, 2), { name: 'macos-dmg', expired: true }])).toContain('0 artifacts named macos-dmg')
  })
  it('needs the run, the commit and the branch of a build, and checks its package against its manifest', () => {
    const build = { run: '123456789', commit: 'b'.repeat(40), branch: 'release/v2.2.0' }
    expect(W.buildOf({ BUILD_RUN: build.run, BUILD_SHA: build.commit, BUILD_BRANCH: build.branch })).toEqual(build)
    for (const env of [{ BUILD_SHA: build.commit, BUILD_BRANCH: 'x' }, { BUILD_RUN: build.run, BUILD_BRANCH: 'x' }, { BUILD_RUN: build.run, BUILD_SHA: build.commit }]) expect(() => W.buildOf(env as Record<string, string>)).toThrow()
    const dir = mkdtempSync(join(tmpdir(), 'way-back-build-'))
    try {
      const name = 'AI-Code-Conductor-2.2.0.exe'
      const sum = createHash('sha512').update('package').digest('base64')
      const manifest = (sha512: string, url = name) => writeFileSync(join(dir, 'latest.yml'), `version: 2.2.0\nfiles:\n  - url: ${url}\n    sha512: ${sha512}\n`)
      writeFileSync(join(dir, name), 'package')
      expect(() => W.fromBuild(dir, 'win32', build)).toThrow(/no update manifest/)
      manifest(sum)
      expect(W.fromBuild(dir, 'win32', build)).toMatchObject({ version: '2.2.0', source: 'release.yml run 123456789', build })
      manifest('other')
      expect(() => W.fromBuild(dir, 'win32', build)).toThrow(/SHA-512/)
      manifest(sum, 'another.exe')
      expect(() => W.fromBuild(dir, 'win32', build)).toThrow(/does not list/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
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
  const whole = {
    new: '2.2.0', complete: true, rows: [1, 2, 3, 4, 5, 6],
    record: { check: { commit: 'c'.repeat(40), run: '7' }, runner: { image: 'ubuntu24', version: '1', system: 'Linux' }, build: { run: '123456789', commit: 'b'.repeat(40), branch: 'release/v2.2.0' }, startedAt: 'a', endedAt: 'z' },
  }
  it('calls a run whole only with every step read and what ran said', () => {
    expect(W.notRun(whole)).toBeNull()
    expect(W.notRun({ ...whole, complete: false })).toContain('last reading')
    expect(W.notRun({ ...whole, rows: [] })).toContain('six steps')
    expect(W.notRun({ ...whole, new: '' })).toContain('which version')
    expect(W.notRun({ ...whole, record: { ...whole.record, check: { commit: '' } } })).toContain('commit of the check')
    expect(W.notRun({ ...whole, record: { ...whole.record, runner: { image: '' } } })).toContain('runner\'s image')
    expect(W.notRun({ ...whole, record: { ...whole.record, endedAt: null } })).toContain('start and end time')
    expect(W.notRun({ ...whole, record: { ...whole.record, startedAt: '' } })).toContain('start and end time')
    expect(W.notRun(null)).toContain('no record')
  })
  it('says in the run\'s summary what ran', () => {
    const lines = W.recordLines(whole).join('\n')
    expect(lines).toContain(`release.yml run 123456789 (commit ${'b'.repeat(40)}, branch release/v2.2.0)`)
    expect(lines).toContain(`commit ${'c'.repeat(40)}, run 7`)
    expect(lines).toContain('ubuntu24 1')
    expect(lines).toContain('From a to z')
    expect(W.recordLines({ ...whole, record: { ...whole.record, build: null } }).join('\n')).toContain('from its release')
    expect(W.recordLines(null)).toEqual([])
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
  it('checks a build run before it takes its packages, and hands on its commit and branch', () => {
    expect(yml.indexOf('way-back.cjs build --run')).toBeGreaterThan(0)
    expect(yml.indexOf('way-back.cjs build --run')).toBeLessThan(yml.indexOf('gh run download'))
    for (const line of ['sha: ${{ steps.run.outputs.sha }}', 'branch: ${{ steps.run.outputs.branch }}', 'BUILD_SHA: ${{ needs.build.outputs.sha }}', 'BUILD_BRANCH: ${{ needs.build.outputs.branch }}']) expect(yml).toContain(line)
  })
  it('takes out any token before the run is shown or uploaded', () => {
    const tokens = yml.indexOf('way-back.cjs tokens --dir')
    expect(tokens).toBeGreaterThan(yml.indexOf('tests/e2e/way-back.spec.ts --retries=0'))
    expect(tokens).toBeLessThan(yml.indexOf('way-back.cjs summary'))
    expect(tokens).toBeLessThan(yml.indexOf('name: way-back-${{ matrix.os }}'))
    expect(yml.slice(0, tokens).split('\n').slice(-2)[0].trim()).toBe('if: always()')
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
