// What a user reads about the account usage fixes (owner, 12 Dec 2026): a
// window past its reset with no newer reading says No reading since reset,
// never 0%; Refresh reads that one account; a helper tab's figures are filed
// only when they fit the account; a throwaway account becomes inactive on its
// day, and Make active sticks. Pinned on the Feature Guide, the tip and the
// release note, so a later edit that says the old thing fails here.
import { describe, it, expect } from 'vitest'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const flat = (s: string): string => s.replace(/\s+/g, ' ')
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const EM_DASH = String.fromCharCode(0x2014)

describe('the Feature Guide', () => {
  it('a window past its reset is not known, never 0%, and Refresh reads that account', () => {
    expect(knowledge).not.toMatch(/reads 0% used/)
    expect(knowledge).not.toContain('past its reset at 0%')
    expect(knowledge).not.toContain('has no Refresh button')
    const a = section('accounts')
    expect(a).toContain('it says No reading since reset, with the age of the last reading')
    expect(a).toContain('the account sorts after every account with a known figure there, on the page and in Sentinel Auto')
    expect(a).toContain('when its sign-in has lapsed, or Anthropic refused it, it says Sign-in lapsed and offers Sign in, and a refused sign-in is not sent again until the account is signed in again')
  })

  it('a helper tab files only what fits its account, and an attach uses its launch account', () => {
    const a = section('accounts')
    expect(a).toContain('a figure whose 5-hour or weekly reset time is more than 5 minutes from the account\'s last reading (both still ahead) is not filed')
    expect(a).toContain('a tab that attaches to a session its machine kept files under the account that session was launched on')
  })

  it('a throwaway account becomes inactive after its day; Make active sticks; never the primary or the last active', () => {
    const a = section('accounts')
    expect(a).toContain('and on the day itself Last day; at the midnight that ends that day it says Free plan and becomes inactive. Make it active again in its details and it stays active; a later day you set arms it again.')
    expect(a).toContain('The primary account and the last active account are never made inactive this way, and a session running on it is left alone.')
  })

  it('no em dash in a section this change touched', () => {
    for (const id of ['accounts', 'known-issues', 'multi-account']) {
      const s = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)
      if (s) expect(s.body, id).not.toContain(EM_DASH)
    }
  })
})

describe('the tip and the release note', () => {
  it('the usage tip says Refresh and never says 0% used', () => {
    const tip = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account usage, without the extra calls')!.variants.primary.body
    expect(tip).toContain('Press Refresh on a card to read that account now.')
    expect(tip).not.toContain('**0% used**')
  })

  it('the 2.1.3-beta.37 entry carries each fix, and the warning for an account already past its day', () => {
    const entry = changelog.find((e) => e.version === '2.1.3-beta.37')
    expect(entry).toBeDefined()
    const all = [entry!.highlights ?? '', ...(entry!.warnings ?? []), ...entry!.changes.map((c) => c.description)].join('\n')
    expect(all).toContain('No reading since reset')
    expect(all).toContain('Refresh')
    expect(all).toContain('A throwaway account becomes inactive on its day.')
    expect(entry!.warnings!.join(' ')).toContain('becomes inactive the first time this version starts')
    expect(all).not.toContain(EM_DASH)
  })
})
