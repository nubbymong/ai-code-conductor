/**
 * 2.1.3-beta.32 lane L5 (plan D57): a short code beside every sentence main
 * sends the Machines page, so the page draws the code's line and never the
 * sentence as written. Red when a sentence is added without a code (or an
 * explicit "drawn as data" entry), and when an InstallError kind has none.
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { isMachineReasonCode, MACHINE_REASON_DATA_MAX, MACHINE_REASON_WORDS } from '../../../src/shared/machine-reason-words'
import { MACHINE_TEXT, MACHINE_TEXT_CODES, machineTextCode } from '../../../src/main/remote-helper/machines'
import { MACHINES_OFF_SELF_TEST, MACHINES_SENTENCE_CODES } from '../../../src/main/ipc/machines-handlers'
import { codedRemote } from '../../../src/main/ipc/remote-machines-handlers'
import { InstallError } from '../../../src/main/session-helper/install'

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
    expect(coded.filter((m) => m[2] === 'null').map((m) => m[1]).sort()).toEqual(['agentNotCleared', 'agentNotTakenOver', 'insideJob', 'runLost', 'runNotCleared'])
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
    expect(Object.entries(MACHINE_TEXT_CODES).filter(([, c]) => c).map(([k]) => k).sort()).toEqual(['connectRefused', 'nameRefused', 'notFound', 'passwordNoStore', 'passwordNotUsable'])
  })

  it('a coded sentence is read back to its code, and its data after the line', () => {
    expect(machineTextCode(MACHINE_TEXT.notFound)).toEqual({ code: 'machine-not-listed' })
    expect(machineTextCode(MACHINE_TEXT.nameRefused('it holds a control character'))).toEqual({ code: 'name-refused', data: 'it holds a control character' })
    expect(machineTextCode(MACHINE_TEXT.passwordNoStore)).toEqual({ code: 'password-no-store' })
    expect(machineTextCode(MACHINE_TEXT.noConsent)).toBeNull()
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
