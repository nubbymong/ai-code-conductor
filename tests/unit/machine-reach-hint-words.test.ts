/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the words of the address hint live in ONE table (src/shared/machine-reach.ts REACH_HINT_WORDS,
 * next to REACH_WORDS), so the PR that decides the mockup's words changes them in one place.
 *
 * - The table, and the two sentences built from it: the hover of a tab's notice or a card (how far the last try got, then
 *   Address changed; never an address) and the Machines page's hover of the hint (both addresses and a POSSIBLE cause, worded as
 *   possible and never as the cause).
 * - Source pin: the files that draw these words on screen hold none of them as text; they take them from the table.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { REACH_HINT_WORDS, REACH_STATES, REACH_WORDS, reachChangedHover, reachHover } from '../../src/shared/machine-reach'

const ROOT = path.resolve(__dirname, '..', '..')
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8')

describe('REACH_HINT_WORDS', () => {
  it('is the one table, frozen, and says Address changed', () => {
    expect(Object.isFrozen(REACH_HINT_WORDS)).toBe(true)
    expect(REACH_HINT_WORDS.changed).toBe('Address changed')
    expect(REACH_HINT_WORDS.was).toBe('Was')
    expect(REACH_HINT_WORDS.now).toBe('Now')
    expect(REACH_HINT_WORDS.cause.startsWith('Possible')).toBe(true)
    for (const w of Object.values(REACH_HINT_WORDS)) {
      expect(w).not.toMatch(/[\u2014\u2013]/)
      expect(w.endsWith('.')).toBe(false)
    }
  })
})

describe('reachHover', () => {
  it('is how far the last try got, then Address changed, and never an address', () => {
    expect(reachHover('silent', false)).toBe('No answer')
    expect(reachHover('silent', true)).toBe('No answer \u00b7 Address changed')
    expect(reachHover('ping', true)).toBe('Ping only \u00b7 Address changed')
    expect(reachHover('refused', true)).toBe('SSH refused \u00b7 Address changed')
  })

  it('has nothing to say without a word or a change, and says the change alone when a try has no word', () => {
    expect(reachHover(undefined, false)).toBeUndefined()
    expect(reachHover('lost', false)).toBeUndefined()
    expect(reachHover('sign-in', false)).toBeUndefined()
    expect(reachHover(undefined, true)).toBe('Address changed')
    expect(reachHover('lost', true)).toBe('Address changed')
  })

  it('every state of the closed list reads one way or the other', () => {
    for (const how of REACH_STATES) {
      const w = REACH_WORDS[how]
      expect(reachHover(how, false), how).toBe(w ?? undefined)
      expect(reachHover(how, true), how).toBe(w ? `${w} \u00b7 Address changed` : 'Address changed')
    }
  })
})

describe('reachChangedHover', () => {
  it('carries both addresses, each named, and a cause worded as possible', () => {
    const t = reachChangedHover({ was: '192.0.2.7', now: '198.51.100.9' })
    expect(t).toContain('Was 192.0.2.7')
    expect(t).toContain('Now 198.51.100.9')
    expect(t).toContain('Possible cause')
    expect(t.toLowerCase()).toContain('firewall')
    expect(t.toLowerCase()).not.toMatch(/\b(is|was) the cause\b|because|definitely|certainly/)
    expect(t.split('\n')).toHaveLength(3)
  })
})

describe('the words are in the table only', () => {
  it('the files that draw them hold none as text and reach the table', () => {
    for (const rel of ['src/renderer/utils/reachToast.ts', 'src/renderer/components/sidebar/RemoteResumableSection.tsx', 'src/renderer/components/machines/Cards.tsx']) {
      const src = read(rel)
      expect(src, rel).not.toContain('Address changed')
      expect(src, rel).not.toContain('Possible cause')
      expect(src, rel).toMatch(/reachHover|reachChangedHover|REACH_HINT_WORDS/)
    }
    // And the table is not copied into any other module of the app's code that draws on screen (the changelog, the tips and the
    // Feature Guide name the hint in their own text: they are prose about it, not a second table of its words).
    for (const rel of ['src/main/remote-helper/reach.ts', 'src/main/remote-helper/reach-push.ts', 'src/shared/reach-view.ts']) {
      expect(read(rel), rel).not.toContain('Address changed')
    }
  })
})
