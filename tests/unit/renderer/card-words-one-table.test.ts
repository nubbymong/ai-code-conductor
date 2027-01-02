/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, review fix): a left-running card says its states in the words the app already holds them in, and
 * keeps no table of its own: Checking, Unreachable and Needs Check are the title bar's machine words (lib/linkRetry.ts
 * MACHINE_STATE_WORDS) and Ended is the tab's (lib/tab-toast-words.ts TOAST_WORDS), so that PR 7's renames change each word in ONE place.
 * 2.1.3-beta.42 (PR 7): the words the approved mockup gives the group itself (Left running, Ready, Open, Continue, Try now, Next try N min) are
 * ONE table, shared/machine-reach.ts LEFT_RUNNING_WORDS, beside the words of how far a try got, and the card holds none as text.
 *
 * Mutants this must catch: a second table of those words in the card's helper or in the card; the card reading a word from nowhere.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { LEFT_RUNNING_WORDS } from '../../../src/shared/machine-reach'

const read = (rel: string): string => fs.readFileSync(path.resolve(__dirname, '../../../', rel), 'utf8')
/** Source with its comments taken out, so a word in a comment is not a table. */
const code = (rel: string): string => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/.*$/gm, '$1')

const LITERAL = /(['"`])(Checking|Unreachable|Needs Check|Ended|Ready|Open|Continue|Try now|Left running)\1/

describe('the card keeps no table of the machine words', () => {
  for (const rel of ['src/renderer/utils/cardState.ts', 'src/renderer/components/sidebar/LeftRunningSection.tsx']) {
    it(`${rel} holds no literal Checking, Unreachable, Needs Check, Ended, Ready, Open, Continue, Try now or Left running`, () => {
      expect(LITERAL.exec(code(rel))?.[0]).toBeUndefined()
    })
  }

  it('the pills read the title bar\'s machine words and the tab\'s Ended', () => {
    const c = code('src/renderer/components/sidebar/LeftRunningSection.tsx')
    expect(c).toMatch(/MACHINE_STATE_WORDS\.checking/)
    expect(c).toMatch(/MACHINE_STATE_WORDS\.unreachable/)
    expect(c).toMatch(/MACHINE_STATE_WORDS\['needs-check'\]/)
    expect(c).toMatch(/TOAST_WORDS\.ended/)
    expect(c).toMatch(/LEFT_RUNNING_WORDS\.ready/)
    expect(c).toMatch(/LEFT_RUNNING_WORDS\.group/)
    expect(c).toMatch(/LEFT_RUNNING_WORDS\.tryNow/)
    expect(c).toMatch(/from '\.\.\/\.\.\/lib\/linkRetry'/)
    expect(c).toMatch(/from '\.\.\/\.\.\/lib\/tab-toast-words'/)
  })

  it('the group\'s own words are one frozen table, as the approved mockup writes them', () => {
    expect(Object.isFrozen(LEFT_RUNNING_WORDS)).toBe(true)
    expect(LEFT_RUNNING_WORDS.group).toBe('Left running')
    expect(LEFT_RUNNING_WORDS.ready).toBe('Ready')
    expect(LEFT_RUNNING_WORDS.open).toBe('Open')
    expect(LEFT_RUNNING_WORDS.continue).toBe('Continue')
    expect(LEFT_RUNNING_WORDS.tryNow).toBe('Try now')
    expect(LEFT_RUNNING_WORDS.nextTry(4)).toBe('Next try 4 min')
    expect(LEFT_RUNNING_WORDS.nextTry(1)).toBe('Next try 1 min')
    for (const w of [LEFT_RUNNING_WORDS.group, LEFT_RUNNING_WORDS.ready, LEFT_RUNNING_WORDS.open, LEFT_RUNNING_WORDS.continue, LEFT_RUNNING_WORDS.tryNow, LEFT_RUNNING_WORDS.nextTry(2)]) {
      expect(w).not.toMatch(/[\u2014\u2013]/)
      expect(w.endsWith('.')).toBe(false)
    }
  })

  it('the word Resumable is gone from the card: no table of its own, no state called resumable', () => {
    const c = read('src/renderer/utils/cardState.ts')
    expect(c).not.toMatch(/RESUMABLE_WORD/)
    expect(c).not.toMatch(/'resumable'/)
    expect(c).toMatch(/'ready'/)
    expect(c).not.toMatch(/CARD_WORDS/)
  })
})
