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
import { readFileSync } from 'node:fs'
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
      'onboarding',
      'guidedConfig',
      'codexReconfirm',
      'loggingConsent',
      'restoring',
      'resume',
      'codexReplace',
    ])
  })
})
