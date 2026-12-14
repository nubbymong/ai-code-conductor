/**
 * 2.1.3-beta.32 lane L5 (plan D57): a short code beside every sentence main
 * sends the Machines page, so the page draws the code's line and never the
 * sentence as written. Red when a sentence is added without a code (or an
 * explicit "drawn as data" entry), when an InstallError kind has none, when a
 * sentence is written inline where no codes table reaches it, and when main
 * leaves empty a code slot the contract opened (the list's state, a card's
 * last Check and SSH Persistent row, the Add list, a machine's sessions, the
 * question asked again, each door's refusal). A text with no code crosses as
 * data, bounded and on one line.
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { isMachineReasonCode, MACHINE_REASON_DATA_MAX, MACHINE_REASON_WORDS, reasonDataText as reasonData } from '../../../src/shared/machine-reason-words'
import { MACHINE_TEXT, MACHINE_TEXT_CODES, RemoteMachines, machineTextCode, type MachineStore } from '../../../src/main/remote-helper/machines'
import { machineSessions } from '../../../src/main/remote-helper/kept'
import { CHANGED_HOST_HELPER, NO_HOST_HELPER, type BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { MACHINES_NOT_APP, MACHINES_OFF_SELF_TEST, MACHINES_SENTENCE_CODES } from '../../../src/main/ipc/machines-handlers'
import { REMOTE_NOT_AVAILABLE, REMOTE_STATE_UNREAD, codedConnect, codedConsent, codedRemote, remoteTextCode } from '../../../src/main/ipc/remote-machines-handlers'
import { InstallError } from '../../../src/main/session-helper/install'
import { MACHINES_NO_ANSWER } from '../../../src/shared/machines'
import { REMOTE_OTHER_HELPER } from '../../../src/shared/remote-machines'
import { FakeSsh } from './fake-ssh'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('no terminal in this test') } }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))
const { HELPER_SENTENCES, helperSentenceCode, installFailureCode } = await import('../../../src/main/session-helper/manager')

const ROOT = join(__dirname, '..', '..', '..')
const source = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')

/** The names of the sentence constants a file declares: a quoted string with a space in it, ending with a full stop. */
function sentenceConstants(text: string): string[] {
  return [...text.matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]+) = '((?:[^'\\]|\\.)* (?:[^'\\]|\\.)*\.)'/gm)].map((m) => m[1])
}
/** The constant names a codes table names as its keys (`[NAME]: 'code'`). */
function tableKeys(text: string, table: string): string[] {
  const start = text.indexOf(`export const ${table}`)
  const end = text.indexOf('})', start)
  return [...text.slice(start, end).matchAll(/\[([A-Z][A-Z0-9_]+)\]:/g)].map((m) => m[1])
}

describe('every sentence main sends has its code', () => {
  it('the session helper\'s sentences: each one coded, or one of the tab\'s own (drawn in its terminal), named here', () => {
    const manager = source('src/main/session-helper/manager.ts')
    const block = manager.slice(manager.indexOf('export const HELPER_SENTENCES = {'), manager.indexOf('} as const', manager.indexOf('export const HELPER_SENTENCES = {')))
    const sentences = [...block.matchAll(/^ {2}([a-zA-Z]+):/gm)].map((m) => m[1]).sort()
    const codesBlock = manager.slice(manager.indexOf('export const HELPER_SENTENCE_CODES'), manager.indexOf('})', manager.indexOf('export const HELPER_SENTENCE_CODES')))
    const coded = [...codesBlock.matchAll(/^ {2}([a-zA-Z]+): ('([a-z-]+)'|null),/gm)]
    expect(coded.map((m) => m[1]).sort()).toEqual(sentences)
    for (const m of coded) if (m[3]) expect(isMachineReasonCode(m[3]), m[1]).toBe(true)
    expect(coded.filter((m) => m[2] === 'null').map((m) => m[1]).sort()).toEqual(['agentNotCleared', 'agentNotTakenOver', 'agentNotTakenOverAfterCrash', 'insideJob', 'runLost', 'runNotCleared'])
  })

  it('every InstallError kind maps to a code; a copy that differs is its own line', () => {
    const kinds = /readonly kind: ((?:'[a-z]+'(?: \| )?)+)/.exec(source('src/main/session-helper/install.ts'))?.[1].split(' | ').map((k) => k.replace(/'/g, '')).sort()
    const manager = source('src/main/session-helper/manager.ts')
    const block = manager.slice(manager.indexOf('export const INSTALL_ERROR_CODES'), manager.indexOf('})', manager.indexOf('export const INSTALL_ERROR_CODES')))
    const mapped = [...block.matchAll(/^ {2}([a-z]+): '([a-z-]+)',/gm)]
    expect(mapped.map((m) => m[1]).sort()).toEqual(kinds)
    for (const m of mapped) expect(isMachineReasonCode(m[2]), m[1]).toBe(true)
    expect(Object.fromEntries(mapped.map((m) => [m[1], m[2]])).mismatch).toBe('helper-copy-differs')
  })

  it('the Machines doors\' own sentences: each one coded', () => {
    const text = source('src/main/ipc/machines-handlers.ts')
    const names = sentenceConstants(text)
    expect(names.length).toBeGreaterThanOrEqual(5)
    const keys = new Set(tableKeys(text, 'MACHINES_SENTENCE_CODES'))
    for (const n of names) expect(keys.has(n), n).toBe(true)
    for (const code of Object.values(MACHINES_SENTENCE_CODES)) expect(isMachineReasonCode(code)).toBe(true)
  })

  it('the remote machines\' doors\' own sentences: each one coded', () => {
    const text = source('src/main/ipc/remote-machines-handlers.ts')
    const names = sentenceConstants(text)
    expect(names).toEqual(expect.arrayContaining(['REMOTE_NOT_AVAILABLE', 'REMOTE_STATE_UNREAD', 'NOT_LISTED']))
    const keys = new Set(tableKeys(text, 'REMOTE_SENTENCE_CODES'))
    for (const n of names) expect(keys.has(n), n).toBe(true)
  })

  it('the remote list\'s sentences: each one coded, or drawn as data, named here', () => {
    expect(Object.keys(MACHINE_TEXT_CODES).sort()).toEqual(Object.keys(MACHINE_TEXT).sort())
    for (const code of Object.values(MACHINE_TEXT_CODES)) if (code) expect(isMachineReasonCode(code)).toBe(true)
    expect(Object.entries(MACHINE_TEXT_CODES).filter(([, c]) => c).map(([k]) => k).sort()).toEqual([
      'addedAlready', 'addedUseCheck', 'beingAdded', 'busy', 'configNotFound', 'connectRefused', 'keyFileRefused', 'nameRefused', 'noConsent', 'noPosixHelper', 'noWindowsHelper', 'notFound', 'passwordNoStore', 'passwordNotUsable', 'passwordRefused',
    ])
  })

  // 2.1.3-beta.32 step L5.5: Connect's two refusals of the Add panel's fields.
  it('the key file and password refusals read back to their codes, with the why as data', () => {
    expect(machineTextCode(MACHINE_TEXT.keyFileRefused('the key file path starts with a dash'))).toEqual({ code: 'key-file-refused', data: 'the key file path starts with a dash' })
    expect(machineTextCode(MACHINE_TEXT.passwordRefused('it holds a line break'))).toEqual({ code: 'password-refused', data: 'it holds a line break' })
    expect(MACHINE_REASON_WORDS['key-file-refused']).toMatchObject({ place: 'add', line: 'Key file not taken', withData: true })
    expect(MACHINE_REASON_WORDS['password-refused']).toMatchObject({ place: 'add', line: 'Password not taken', withData: true })
  })

  it('a coded sentence is read back to its code, and its data after the line', () => {
    expect(machineTextCode(MACHINE_TEXT.notFound)).toEqual({ code: 'machine-not-listed' })
    expect(machineTextCode(MACHINE_TEXT.nameRefused('it holds a control character'))).toEqual({ code: 'name-refused', data: 'it holds a control character' })
    expect(machineTextCode(MACHINE_TEXT.passwordNoStore)).toEqual({ code: 'password-no-store' })
    expect(machineTextCode(MACHINE_TEXT.noConsent)).toEqual({ code: 'question-expired' })
    expect(machineTextCode(MACHINE_TEXT.changed)).toBeNull()
    expect(machineTextCode('Something else.')).toBeNull()
    // The two codes this lane adds have their words.
    expect(MACHINE_REASON_WORDS['machine-not-listed'].line).toBe('Not on the list')
    expect(MACHINE_REASON_WORDS['name-refused']).toMatchObject({ line: 'Name not taken', withData: true })
  })
})

describe('the session helper codes, as main sends them', () => {
  it('a set-up failure: a copy that differs, a copy not made, no version, another failure with its words as data', () => {
    expect(installFailureCode(new InstallError('differs', 'mismatch'), 'differs')).toEqual({ code: 'helper-copy-differs' })
    expect(installFailureCode(new InstallError('in use', 'copy'), 'in use')).toEqual({ code: 'helper-not-set-up', data: 'in use' })
    expect(installFailureCode(new InstallError(HELPER_SENTENCES.noVersion), HELPER_SENTENCES.noVersion)).toEqual({ code: 'helper-no-version' })
    expect(installFailureCode(new Error('EACCES'), 'The session helper could not be set up: EACCES')).toEqual({ code: 'helper-not-set-up', data: 'EACCES' })
  })

  it('a code data crosses bounded and on one line, as the page draws it (D57)', () => {
    const long = `${'x'.repeat(3000)}\nsecond line.`
    const set = installFailureCode(new Error(long), long)
    expect(set.data!.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
    expect(set.data).not.toMatch(/\n/)
    const renamed = codedRemote({ ok: false, message: MACHINE_TEXT.nameRefused(long) })
    expect(renamed.messageCode).toBe('name-refused')
    expect(renamed.messageData!.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
    expect(renamed.messageData).not.toMatch(/\n/)
  })

  it('an action sentence is read back to its code; a sentence a tab shows has none', () => {
    expect(helperSentenceCode(HELPER_SENTENCES.notHeld)).toBe('not-held')
    expect(helperSentenceCode(HELPER_SENTENCES.updating)).toBe('app-updating')
    // The self-test while off is its Software row's Not available (section 3.4), on both doors.
    expect(helperSentenceCode(HELPER_SENTENCES.selfTestOff)).toBe('self-test-not-available')
    expect(helperSentenceCode(HELPER_SENTENCES.selfTestUnavailable)).toBe('self-test-not-available')
    expect(MACHINES_SENTENCE_CODES[MACHINES_OFF_SELF_TEST]).toBe('self-test-not-available')
    expect(helperSentenceCode(HELPER_SENTENCES.runLost)).toBeNull()
    expect(helperSentenceCode('Something else.')).toBeNull()
    expect(helperSentenceCode(undefined)).toBeNull()
  })
})

// 2.1.3-beta.32 lane L5's fix round (review MAJOR): the scan above reads only
// the codes tables and the sentence constants; a sentence written inline in a
// return passed it green. These read the two files where main writes the Add
// flow's and the doors' answers.
describe('no sentence is written inline where no codes table reaches it', () => {
  /** Each single-quoted sentence (a space in it, a full stop at its end) given as an answer's text,
   *  or as a fallback after `??` (lane L5's recheck, NIT: `cand.why ?? 'It cannot be added.'` passed it). */
  const inline = (text: string): string[] => [...text.matchAll(/(?:message: |why: |refuse\(|no\(|gone\(|fail\(|\?\? )'((?:[^'\\\n]|\\.)* (?:[^'\\\n]|\\.)*\.)'/g)].map((m) => m[1])

  it('the remote machines\' doors: every refusal is a constant of the file, and so in its codes table', () => {
    expect(inline(source('src/main/ipc/remote-machines-handlers.ts'))).toEqual([])
  })

  it('the remote list: every fixed sentence of an answer is one of MACHINE_TEXT\'s, and so in its codes table', () => {
    const text = source('src/main/remote-helper/machines.ts')
    const cls = text.slice(text.indexOf('export class RemoteMachines'))
    expect(inline(cls)).toEqual([])
    // The two sentences made from data that have codes are written once, in MACHINE_TEXT.
    expect(text.split('It cannot be added: ').length - 1).toBe(1)
    expect(text.split('which the session helper cannot use from this app now').length - 1).toBe(1)
  })

  it('verify the verifier: an inline sentence in a return is found', () => {
    expect(inline("    if (x) return { ok: false, message: 'That machine is gone.' }")).toEqual(['That machine is gone.'])
    expect(inline("return refuse('That is not a tab of this app.')")).toEqual(['That is not a tab of this app.'])
    expect(inline("message: 'removed'")).toEqual([])
    expect(inline("message: cand.why ?? 'It cannot be added.',")).toEqual(['It cannot be added.'])
  })
})

const SHA = 'a'.repeat(64)
const DID = 'd'.repeat(32)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
/** A Linux machine's record, as a Check of this build keeps it. */
const linux = (o: Record<string, unknown> = {}) => ({
  did: DID, host: 'build.lan', port: 22, user: 'dev', label: 'build', addedAt: 1, os: 'Linux', arch: 'x86_64',
  home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null,
  helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' }, ...o,
})
function list(machines: unknown[] = [], bundled: Awaited<ReturnType<NonNullable<ConstructorParameters<typeof RemoteMachines>[0]['bundled']>>> = { ok: true, helpers: [HELPER] }) {
  const store: MachineStore & { value: unknown } = { value: { v: 1, installId: 'f'.repeat(32), machines }, read: () => store.value, write: (v: unknown) => { store.value = JSON.parse(JSON.stringify(v)) } }
  const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
  return { ssh, m: new RemoteMachines({ runner: ssh, store, bundled: async () => bundled, readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} }) }
}

describe('main fills every code slot the contract opened (D57)', () => {
  it('the list\'s state above the machines: each of its four texts reads back to its code', () => {
    expect(remoteTextCode(REMOTE_NOT_AVAILABLE)).toEqual({ code: 'remote-not-available' })
    expect(remoteTextCode(REMOTE_STATE_UNREAD)).toEqual({ code: 'remote-state-unread' })
    expect(remoteTextCode(NO_HOST_HELPER)).toEqual({ code: 'no-host-helper' })
    expect(remoteTextCode(CHANGED_HOST_HELPER)).toEqual({ code: 'changed-host-helper' })
    expect(remoteTextCode('Something else.')).toBeNull()
  })

  it('a card: Needs Check by another helper is its code; a failed Check\'s detail is data, bounded; a passing one has neither', () => {
    const detail = `ssh: connect to host build.lan port 22: Connection refused\n${'x'.repeat(900)}.`
    const { m } = list([linux(), linux({ did: 'e'.repeat(32), host: 'other.lan', check: { at: 2, ok: false, detail } })])
    const [ok, failed] = m.views(() => SHA)
    expect(ok).not.toHaveProperty('lastCheckCode')
    expect(ok).not.toHaveProperty('lastCheckData')
    expect(failed).not.toHaveProperty('lastCheckCode')
    expect(failed.lastCheckData).toBe(reasonData(failed.lastCheck.detail))
    expect(failed.lastCheckData!.startsWith('ssh: connect to host build.lan port 22: Connection refused x')).toBe(true)
    expect(failed.lastCheckData!.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
    expect(failed.lastCheckData).not.toMatch(/\n/)
    const other = m.views(() => 'b'.repeat(64))[0]
    expect(other).toMatchObject({ lastCheck: { ok: false, detail: REMOTE_OTHER_HELPER }, lastCheckCode: 'other-helper' })
    expect(other).not.toHaveProperty('lastCheckData')
  })

  it('a card\'s SSH Persistent row: its code from the same reading as its note; none where there is no note', () => {
    const cases: Array<[Record<string, unknown>, string | undefined]> = [
      [{ logind: { kill: 'no', exclude: '', linger: 'no' } }, undefined],
      [{ logind: { kill: 'yes', exclude: '', linger: 'no' } }, 'persistent-off'],
      [{ logind: { kill: 'unread', exclude: '', linger: '' } }, 'persistent-usual-path'],
      [{ logind: undefined }, 'persistent-unknown'],
    ]
    for (const [o, code] of cases) {
      const view = list([linux(o)]).m.views(() => SHA)[0]
      expect(view.persistentCode, JSON.stringify(o)).toBe(code)
      expect(view.persistentNote !== undefined, JSON.stringify(o)).toBe(code !== undefined)
    }
  })

  it('the Add list: each reason with its code, and its problem as data; an addable config has none', () => {
    const configs = [
      { id: 'cfg-bad', label: 'Bad', sessionType: 'ssh', sshConfig: { host: '-oProxyCommand=x', port: 22, username: 'dev' } },
      { id: 'cfg-pw', label: 'Pw', sessionType: 'ssh', sshConfig: { host: 'pw.lan', port: 22, username: 'dev', hasPassword: true } },
      { id: 'cfg-added', label: 'Added', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev' } },
      { id: 'cfg-new', label: 'New', sessionType: 'ssh', sshConfig: { host: 'new.lan', port: 22, username: 'dev' } },
    ]
    const [bad, pw, added, fresh] = list([linux()]).m.candidates(configs)
    expect(bad).toMatchObject({ addable: false, whyCode: 'target-refused' })
    expect(bad.why).toBe(MACHINE_TEXT.connectRefused(bad.whyData!))
    expect(pw).toMatchObject({ addable: false, whyCode: 'password-not-usable' })
    expect(pw.why).toBe(MACHINE_TEXT.passwordNotUsable(pw.whyData!))
    expect(added).toEqual({ configId: 'cfg-added', label: 'Added', target: 'dev@build.lan:22', addable: false, why: MACHINE_TEXT.addedAlready, whyCode: 'added-already' })
    expect(fresh).toEqual({ configId: 'cfg-new', label: 'New', target: 'dev@new.lan:22', addable: true })
  })

  it('the question\'s refusals: a config not found, the Add list\'s own reason, and no helper for the system asked for', async () => {
    const configs = [
      { id: 'cfg-added', label: 'Added', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev' } },
      { id: 'cfg-win', label: 'Win', sessionType: 'ssh', sshConfig: { host: 'win.lan', port: 22, username: 'dev', remoteOs: 'windows' } },
    ]
    const { m, ssh } = list([linux()])
    expect(await m.prepare(configs, 'cfg-gone')).toEqual({ ok: false, message: MACHINE_TEXT.configNotFound, messageCode: 'config-not-found' })
    expect(await m.prepare(configs, 'cfg-added')).toEqual({ ok: false, message: MACHINE_TEXT.addedAlready, messageCode: 'added-already' })
    expect(await m.prepare(configs, 'cfg-win')).toEqual({ ok: false, message: MACHINE_TEXT.noWindowsHelper, messageCode: 'no-system-helper' })
    expect(ssh.calls).toEqual([])
    // The build's own refusal is coded at the door.
    const none = list([], { ok: false, why: NO_HOST_HELPER }).m
    expect(codedConsent(await none.prepare([{ id: 'cfg-new', label: 'New', sessionType: 'ssh', sshConfig: { host: 'new.lan', port: 22, username: 'dev' } }], 'cfg-new'))).toEqual({ ok: false, message: NO_HOST_HELPER, messageCode: 'no-host-helper' })
  })

  it('Add, Check and Connect: busy, added already and an expired question each with its code', async () => {
    const { m } = list([linux()])
    expect(await m.add('f'.repeat(32))).toEqual({ ok: false, message: MACHINE_TEXT.noConsent, messageCode: 'question-expired' })
    expect(await m.connect({ host: 'build.lan', user: 'dev', port: 22, signIn: 'key' })).toMatchObject({ ok: true, kind: 'existing' })
    expect(MACHINE_TEXT_CODES.beingAdded).toBe('being-added')
    expect(MACHINE_TEXT_CODES.busy).toBe('machine-busy')
    expect(MACHINE_TEXT_CODES.addedUseCheck).toBe('added-already')
  })

  it('a machine whose sessions were not listed: the Sessions row\'s code, with the cause as data', () => {
    const why = `build.lan could not be reached: ssh said\nsomething long ${'y'.repeat(900)}`
    const r = machineSessions(DID, { ok: false, why })
    expect(r).toMatchObject({ did: DID, ok: false, why, whyCode: 'sessions-not-listed' })
    if (r.ok) throw new Error('listed')
    expect(r.whyData).toBe(reasonData(why))
    expect(r.whyData!.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
  })

  it('each door\'s refusal: its code, else its text as data, bounded and on one line', () => {
    expect(codedConnect({ ok: false, message: MACHINES_NOT_APP })).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    expect(codedConnect({ ok: false, message: MACHINES_NO_ANSWER })).toEqual({ ok: false, message: MACHINES_NO_ANSWER, messageCode: 'no-answer' })
    expect(codedConnect({ ok: false, message: MACHINE_TEXT.beingAdded })).toEqual({ ok: false, message: MACHINE_TEXT.beingAdded, messageCode: 'being-added' })
    expect(codedConsent({ ok: false, message: REMOTE_NOT_AVAILABLE })).toEqual({ ok: false, message: REMOTE_NOT_AVAILABLE, messageCode: 'remote-not-available' })
    expect(codedRemote({ ok: false, message: MACHINE_TEXT.busy })).toEqual({ ok: false, message: MACHINE_TEXT.busy, messageCode: 'machine-busy' })
    // Text main cannot know in advance: data, never a code, bounded and on one line (A16).
    const ssh = `build.lan could not be reached: kex_exchange_identification: read: Connection reset\r\n${'z'.repeat(3000)}\nmore.`
    for (const r of [codedRemote({ ok: false, message: ssh }), codedConsent({ ok: false, message: ssh }), codedConnect({ ok: false, message: ssh })]) {
      if (r.ok) throw new Error('ok')
      expect(r.message).toBe(ssh)
      expect(r.messageCode).toBeUndefined()
      expect(r.messageData).toBe(reasonData(ssh))
      expect(r.messageData!.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
      expect(r.messageData).not.toMatch(/[\r\n]/)
    }
    // A code's own data is bounded too, wherever it was set.
    const set = codedConnect({ ok: false, message: MACHINE_TEXT.connectRefused('x'), messageCode: 'target-refused', messageData: `${'w'.repeat(2000)}\n.` })
    if (set.ok) throw new Error('ok')
    expect(set.messageData!.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
    expect(set.messageData).not.toMatch(/\n/)
  })
})
