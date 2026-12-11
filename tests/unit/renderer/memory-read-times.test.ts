// @vitest-environment jsdom
// When the Memory page last read each machine (2.1.3-beta.34, lane MB, review
// round 1; src/renderer/components/memory/memory-read-times.ts): kept in the
// app's config under `memoryReads`, read back strictly when the config is
// hydrated, and saved after each reading that lands. The bridge is a
// stand-in; nothing is written to disk.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  MEMORY_READS_KEY, MEMORY_READS_MAX, forgetMemoryReadTimes, hydrateMemoryReadTimes, lastMemoryReadAt, noteMemoryRead,
} from '../../../src/renderer/components/memory/memory-read-times'
import { hydrateStores } from '../../../src/renderer/utils/configHydration'

const DID = 'c'.repeat(32)
let save: ReturnType<typeof vi.fn>

beforeEach(() => {
  forgetMemoryReadTimes()
  save = vi.fn(async () => true)
  ;(window as any).electronAPI = { config: { save } }
})

const waitSave = () => new Promise((r) => setTimeout(r, 350))

describe('the last read times', () => {
  it('read back strictly: a machine id (here, or a device id) with a time; anything else is left out', () => {
    hydrateMemoryReadTimes({ here: 10, [DID]: 20, 'not-a-machine': 30, ['d'.repeat(31)]: 40, [`${'e'.repeat(32)}`]: -1, ['f'.repeat(32)]: 1.5 })
    expect(lastMemoryReadAt('here')).toBe(10)
    expect(lastMemoryReadAt(DID)).toBe(20)
    for (const id of ['not-a-machine', 'd'.repeat(31), 'e'.repeat(32), 'f'.repeat(32)]) expect(lastMemoryReadAt(id)).toBeUndefined()
    for (const bad of [null, [], 'x', 7]) {
      hydrateMemoryReadTimes(bad)
      expect(lastMemoryReadAt('here')).toBeUndefined()
    }
  })

  it('a reading that lands is kept and saved under its key; the same time again saves nothing', async () => {
    noteMemoryRead('here', 100)
    noteMemoryRead(DID, 200)
    await waitSave()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(MEMORY_READS_KEY, { here: 100, [DID]: 200 })
    noteMemoryRead(DID, 200)
    noteMemoryRead('nobody', 300)
    await waitSave()
    expect(save).toHaveBeenCalledTimes(1)
    expect(lastMemoryReadAt('nobody')).toBeUndefined()
  })

  it('at most MEMORY_READS_MAX machines', () => {
    const many = Object.fromEntries(Array.from({ length: MEMORY_READS_MAX + 5 }, (_, i) => [i.toString(16).padStart(32, '0'), i + 1]))
    hydrateMemoryReadTimes(many)
    expect(lastMemoryReadAt((MEMORY_READS_MAX - 1).toString(16).padStart(32, '0'))).toBe(MEMORY_READS_MAX)
    expect(lastMemoryReadAt(MEMORY_READS_MAX.toString(16).padStart(32, '0'))).toBeUndefined()
    noteMemoryRead(DID, 5)
    expect(lastMemoryReadAt(DID)).toBeUndefined()
  })

  it('the config\'s hydration reads them back', () => {
    hydrateStores({ memoryReads: { [DID]: 1234 } })
    expect(lastMemoryReadAt(DID)).toBe(1234)
    hydrateStores({})
    expect(lastMemoryReadAt(DID)).toBeUndefined()
  })
})
