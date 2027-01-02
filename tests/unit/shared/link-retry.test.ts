/**
 * 2.1.3-beta.40 (lane STAT40, PR 1): the one word main sends the window when a
 * tab's own terminal starts to attach again, gets its link back, or gives up
 * (src/shared/link-retry.ts, channel pty:linkRetry). The reader is the one check
 * the preload makes of what main sends.
 *
 * - { sessionId, terminal, word } with word retrying, back or gaveup is read as
 *   it is; an extra field is left out.
 * - A missing or overlong sessionId (over 200 characters), a terminal that is
 *   not a finite whole number of 0 or more, a word of another kind, a value of
 *   another type, and null all read as nothing.
 *
 * Mutants this must catch: an unknown word read; a terminal of 1.5, -1,
 * NaN or Infinity read; an id of 201 characters read; a field of another type
 * read; an extra field passed on.
 */
import { describe, it, expect } from 'vitest'
import { LINK_RETRY_WORDS, readLinkRetryWord } from '../../../src/shared/link-retry'

describe('readLinkRetryWord', () => {
  it('reads each of the three words as it is', () => {
    for (const word of ['retrying', 'back', 'gaveup']) {
      expect(readLinkRetryWord({ sessionId: 'tab-1', terminal: 3, word })).toEqual({ sessionId: 'tab-1', terminal: 3, word })
    }
    expect([...LINK_RETRY_WORDS]).toEqual(['retrying', 'back', 'gaveup'])
  })

  it('reads a terminal of 0, and an id of 200 characters', () => {
    expect(readLinkRetryWord({ sessionId: 'x'.repeat(200), terminal: 0, word: 'back' })).toEqual({ sessionId: 'x'.repeat(200), terminal: 0, word: 'back' })
  })

  it('leaves an extra field out', () => {
    expect(readLinkRetryWord({ sessionId: 'tab-1', terminal: 2, word: 'gaveup', extra: 'kept out', path: 'C:\\x' })).toEqual({ sessionId: 'tab-1', terminal: 2, word: 'gaveup' })
  })

  it('refuses a missing, empty or overlong sessionId', () => {
    expect(readLinkRetryWord({ terminal: 1, word: 'back' })).toBeNull()
    expect(readLinkRetryWord({ sessionId: '', terminal: 1, word: 'back' })).toBeNull()
    expect(readLinkRetryWord({ sessionId: 'x'.repeat(201), terminal: 1, word: 'back' })).toBeNull()
    expect(readLinkRetryWord({ sessionId: 7, terminal: 1, word: 'back' })).toBeNull()
  })

  it('refuses a terminal that is not a finite whole number of 0 or more', () => {
    for (const terminal of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', null, undefined, {}, [1]]) {
      expect(readLinkRetryWord({ sessionId: 'tab-1', terminal, word: 'back' })).toBeNull()
    }
    expect(readLinkRetryWord({ sessionId: 'tab-1', word: 'back' })).toBeNull()
  })

  it('refuses a word of another kind', () => {
    for (const word of ['up', 'off', 'none', 'Retrying', 'gave up', '', 'retrying ', null, undefined, 1, ['retrying'], {}]) {
      expect(readLinkRetryWord({ sessionId: 'tab-1', terminal: 1, word })).toBeNull()
    }
    expect(readLinkRetryWord({ sessionId: 'tab-1', terminal: 1 })).toBeNull()
  })

  it('refuses anything that is not an object', () => {
    for (const raw of [null, undefined, 'retrying', 7, true, [], ['tab-1', 1, 'back']]) {
      expect(readLinkRetryWord(raw)).toBeNull()
    }
  })
})
