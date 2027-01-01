// An assistant's own options on a config or a saved tab: the one pair that reads
// and writes them (src/shared/providers/options.ts), with a field the
// assistant's package names and without one (its entry of harnessOptions).
import { describe, it, expect } from 'vitest'
import { readOptions, writeOptions } from '../../../src/shared/providers'

describe('an assistant with a field of its own', () => {
  // Mutant: read the slot when a field is named.
  it('is read from that field, as it is, and from nowhere else', () => {
    const record = { claudeOptions: { model: 'opus' }, harnessOptions: { claude: { model: 'other' } } }
    expect(readOptions(record, 'claude', 'claudeOptions')).toEqual({ model: 'opus' })
    expect(readOptions({ harnessOptions: record.harnessOptions }, 'claude', 'claudeOptions')).toBeUndefined()
    expect(readOptions({ claudeOptions: 'not an object' }, 'claude', 'claudeOptions')).toBe('not an object')
    expect(readOptions(undefined, 'claude', 'claudeOptions')).toBeUndefined()
  })

  // Mutant: leave the key out when there are no options.
  it('is written to that field, present even with nothing in it', () => {
    expect(writeOptions({ harnessOptions: { a: 1 } }, 'claude', 'claudeOptions', { model: 'opus' })).toEqual({ claudeOptions: { model: 'opus' } })
    const none = writeOptions({}, 'codex', 'codexOptions', undefined)
    expect(Object.keys(none)).toEqual(['codexOptions'])
    expect(none.codexOptions).toBeUndefined()
  })
})

describe('an assistant with no field of its own', () => {
  // Mutant: read the whole slot, not the entry of the id.
  it('is read from its own entry of harnessOptions', () => {
    const record = { harnessOptions: { kite: { wind: 'north' }, other: { pace: 'slow' } } }
    expect(readOptions(record, 'kite', undefined)).toEqual({ wind: 'north' })
    expect(readOptions(record, 'absent', undefined)).toBeUndefined()
    // A name the object itself answers to is no entry.
    expect(readOptions(record, 'constructor', undefined)).toBeUndefined()
    for (const slot of ['not an object', ['a'], 7, null, undefined]) {
      expect(readOptions({ harnessOptions: slot }, 'kite', undefined), JSON.stringify(slot)).toBeUndefined()
    }
  })

  // Mutant: write the slot with this assistant's entry alone.
  it('is written to its own entry, and every other entry stays as it was', () => {
    const record = { harnessOptions: { other: { pace: 'slow' }, kite: { wind: 'south' } } }
    expect(writeOptions(record, 'kite', undefined, { wind: 'north' })).toEqual({ harnessOptions: { other: { pace: 'slow' }, kite: { wind: 'north' } } })
    // The record handed in is not changed.
    expect(record.harnessOptions.kite).toEqual({ wind: 'south' })
    expect(writeOptions({}, 'kite', undefined, { wind: 'north' })).toEqual({ harnessOptions: { kite: { wind: 'north' } } })
  })

  // Mutant: spread a slot that is a list into the new one.
  it('is written to a new slot where the one held is not a set of entries', () => {
    for (const slot of [['a'], 'ab', 7, null]) {
      expect(writeOptions({ harnessOptions: slot }, 'kite', undefined, { wind: 1 }), JSON.stringify(slot)).toStrictEqual({ harnessOptions: { kite: { wind: 1 } } })
    }
  })

  // Mutant: write an entry holding undefined, or an empty slot.
  it('with no options has no entry, and a slot with no entry left is no slot', () => {
    expect(writeOptions({ harnessOptions: { other: 1, kite: 2 } }, 'kite', undefined, undefined)).toEqual({ harnessOptions: { other: 1 } })
    const last = writeOptions({ harnessOptions: { kite: 2 } }, 'kite', undefined, undefined)
    expect(Object.keys(last)).toEqual(['harnessOptions'])
    expect(last.harnessOptions).toBeUndefined()
    // Nothing to remove is nothing to write.
    expect(writeOptions({}, 'kite', undefined, undefined)).toEqual({})
    expect(writeOptions({ harnessOptions: { other: 1 } }, 'kite', undefined, undefined)).toEqual({})
  })
})
