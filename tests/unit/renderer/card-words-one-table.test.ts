/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, review fix): a left-running card says its states in the words the app already holds them in, and
 * keeps no table of its own: Checking, Unreachable and Needs Check are the title bar's machine words (lib/linkRetry.ts
 * MACHINE_STATE_WORDS) and Ended is the tab's (lib/tab-toast-words.ts TOAST_WORDS), so that PR 7's renames change each word in ONE place.
 * Only Resumable is the card's own, until PR 7 names the group.
 *
 * Mutants this must catch: a second table of those four words in the card's helper or in the card; the card reading a word from nowhere.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const read = (rel: string): string => fs.readFileSync(path.resolve(__dirname, '../../../', rel), 'utf8')
/** Source with its comments taken out, so a word in a comment is not a table. */
const code = (rel: string): string => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/.*$/gm, '$1')

const LITERAL = /(['"`])(Checking|Unreachable|Needs Check|Ended)\1/

describe('the card keeps no table of the machine words', () => {
  for (const rel of ['src/renderer/utils/cardState.ts', 'src/renderer/components/sidebar/RemoteResumableSection.tsx']) {
    it(`${rel} holds no literal Checking, Unreachable, Needs Check or Ended`, () => {
      expect(LITERAL.exec(code(rel))?.[0]).toBeUndefined()
    })
  }

  it('the pills read the title bar\'s machine words and the tab\'s Ended', () => {
    const c = code('src/renderer/components/sidebar/RemoteResumableSection.tsx')
    expect(c).toMatch(/MACHINE_STATE_WORDS\.checking/)
    expect(c).toMatch(/MACHINE_STATE_WORDS\.unreachable/)
    expect(c).toMatch(/MACHINE_STATE_WORDS\['needs-check'\]/)
    expect(c).toMatch(/TOAST_WORDS\.ended/)
    expect(c).toMatch(/from '\.\.\/\.\.\/lib\/linkRetry'/)
    expect(c).toMatch(/from '\.\.\/\.\.\/lib\/tab-toast-words'/)
  })

  it('the card\'s own word is Resumable alone, until the group is named', () => {
    const c = read('src/renderer/utils/cardState.ts')
    expect(c).toMatch(/export const RESUMABLE_WORD = 'Resumable'/)
    expect(c).not.toMatch(/CARD_WORDS/)
  })
})
