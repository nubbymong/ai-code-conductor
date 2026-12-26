// Nothing opens by itself (2.1.3-beta.45, SET45).
//
// The tour, the walkthrough, the first run card, the Allow Multi Spawn page,
// the Codex introduction, the GitHub window and the release's showcase are
// gone: what a person has to know is in What's new, the Feature Guide and Ask
// Conductor. What may still stand in front at start is the boot gates below
// and nothing else: a new one here is a new page that opens by itself, and it
// needs the owner's word first.
//
// The gates are read from the union in src/renderer/utils/bootGates.ts, in
// the order it lists them, which is the order of the chain.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SOURCE = readFileSync(resolve(__dirname, '../../../src/renderer/utils/bootGates.ts'), 'utf8').replace(/\r\n/g, '\n')

/** The names of the `export type BootGate` union, one `| 'name'` line each. */
function gates(): string[] {
  const block = SOURCE.match(/export type BootGate =\n((?:\s*\|\s*'[^']+'\n)+)/)
  if (!block) return []
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
}

describe('nothing opens by itself', () => {
  it('the boot gates are exactly the ones a start can need an answer from', () => {
    expect(gates()).toEqual([
      'logsWipe',
      // The one short setup (2.1.3-beta.45, the approved drawing): a computer the app was never used on. It takes the place
      // of the old setup window and its pages.
      'setup',
      // "After an update" (2.1.3-beta.45, the approved drawing): what is new and what is left to do, once for each
      // version. It takes the place of the harness run, the Codex question and the Codex replacement page.
      'update',
      'guidedConfig',
      'loggingConsent',
      'restoring',
      'resume',
    ])
  })
})

// A person who never saw one of the pages that went gets no mark, no dot and no count for it: nothing in the window
// reads what those pages stored as seen. The fields stay in the files, so an earlier version still finds them.
const SEEN = /(\.|\[['"])(multiSpawnIntroVersion|lastTrainingVersion|firstRunCardDismissed|hasCreatedFirstConfig|seenOnboardingVersion|hello\w*SeenVersion)\b/

const renderer = resolve(__dirname, '../../../src/renderer')
const sources = (readdirSync(renderer, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))

describe('what a page that went had stored as seen', () => {
  it('is read by nothing in the window, so no mark, dot or count can come from it', () => {
    expect(sources.length).toBeGreaterThan(200)
    const found = sources.filter((f) => SEEN.test(readFileSync(resolve(renderer, f), 'utf8'))).map((f) => f.replace(/\\/g, '/'))
    expect(found).toEqual([])
    // shared/first-setup.ts, which the window and main both ask, reads two of them only to know that an older app was in
    // use on this computer, so that no setup is shown to it. It makes no mark, dot or count.
    const shared = resolve(__dirname, '../../../src/shared')
    const sharedSources = (readdirSync(shared, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
    const readers = sharedSources.filter((f) => SEEN.test(readFileSync(resolve(shared, f), 'utf8'))).map((f) => f.replace(/\\/g, '/'))
    expect(readers).toEqual(['first-setup.ts'])
  })
})
