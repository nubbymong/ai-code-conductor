/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D5): the
 * install step's shared rules (src/shared/program-update.ts).
 *
 * - Only a plain release number reaches an updater's argv: a prerelease, a
 *   tag, a range, an option, a path or anything a shell would read is
 *   refused, and so is anything that is not a string.
 * - A failure is said by the machine's own reason as a short state, and its
 *   whole last line is kept for Copy line, its control characters gone.
 *
 * Mutants this must catch: a version rule that lets a space, a quote, a
 * `;`, a leading dash or a `latest` tag through; a reason that drops the
 * permission case; a Copy line that keeps an escape sequence.
 */
import { describe, it, expect } from 'vitest'
import { lastSaidLine, safeUpdateVersion, updateFailureReason, UPDATE_FAILURE_WORDS, NO_UPDATE_READING } from '../../../src/shared/program-update'

describe('safeUpdateVersion: a plain release number and nothing else', () => {
  it('takes three numbers', () => {
    for (const v of ['0.172.0', '2.1.340', '10.0.1', '999999.0.0']) expect(safeUpdateVersion(v), v).toBe(true)
  })

  it('refuses every hostile or loose version', () => {
    const hostile = [
      '', 'latest', '1.2', '1.2.3.4', '1.2.3-beta.1', 'v1.2.3', '01.2.3', '1.2.3 ', ' 1.2.3', '1.2.3;rm -rf ~', '1.2.3 && id',
      '$(id)', '`id`', '1.2.3\n', '--registry=evil', '-1.2.3', '1.2.3"', "1.2.3'", '../1.2.3', '1.2.x', '1000000.0.0', '1.2.3|x',
    ]
    for (const v of hostile) expect(safeUpdateVersion(v), JSON.stringify(v)).toBe(false)
    for (const v of [null, undefined, 1, {}, ['1.2.3']]) expect(safeUpdateVersion(v)).toBe(false)
  })
})

describe('the words a failure is said in', () => {
  it('names the cause every package manager prints', () => {
    expect(updateFailureReason('npm error code EACCES\nnpm error syscall mkdir')).toBe(UPDATE_FAILURE_WORDS.permission)
    expect(updateFailureReason('Permission denied (publickey)')).toBe('Permission denied')
    expect(updateFailureReason('Error: EPERM: operation not permitted, rename')).toBe('Permission denied')
    expect(updateFailureReason('ENOSPC: no space left on device')).toBe('Disk full')
    expect(updateFailureReason('EBUSY: resource busy or locked')).toBe('File in use')
    expect(updateFailureReason('npm error getaddrinfo ENOTFOUND registry.npmjs.org')).toBe('No network')
    expect(updateFailureReason('sh: 1: npm: not found\nENOENT')).toBe('Not found')
  })

  it('else the last line, cut short; with nothing said, No answer', () => {
    expect(updateFailureReason('first\nsomething odd happened')).toBe('something odd happened')
    expect(updateFailureReason('x'.repeat(80)).length).toBe(40)
    expect(updateFailureReason('')).toBe('No answer')
    expect(updateFailureReason('\n  \n')).toBe('No answer')
  })

  it('Copy line keeps the last line said, with no control characters or escapes, cut to 200', () => {
    const esc = String.fromCharCode(27)
    expect(lastSaidLine(`one\n${esc}[31mred line${esc}[0m\n\n`)).toBe('[31mred line [0m')
    expect(lastSaidLine(`a${String.fromCharCode(0x202e)}b`)).toBe('a b')
    expect(lastSaidLine('y'.repeat(300)).length).toBe(200)
    expect(lastSaidLine('')).toBe('')
  })

  it('the reading before main answers says no update', () => {
    expect(NO_UPDATE_READING).toEqual({ latest: {}, localInstall: [], localEndsFirst: [], maxTested: {}, remoteNoInstall: {} })
  })
})
