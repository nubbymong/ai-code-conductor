// A writer that composed from what a file held asks, right before EACH attempt to put its text in place, whether the
// file still holds that. A rename that is refused for a moment is tried again, and another program may write between
// the two tries (ADR-068, #846).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ refusals: 0, between: null as null | (() => void) }))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const patched = {
    ...real,
    renameSync: (from: string, to: string) => {
      if (h.refusals > 0) {
        h.refusals--
        h.between?.()
        // Retried on every platform.
        throw Object.assign(new Error('EBUSY: simulated'), { code: 'EBUSY' })
      }
      real.renameSync(from, to)
    },
  }
  return { ...patched, default: patched }
})

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { atomicWriteFileDurable, atomicWriteFileSync } from '../../../src/main/atomic-write'

let dir: string
let file: string
const stillBefore = (): boolean => readFileSync(file, 'utf8') === 'before'

beforeEach(() => {
  h.refusals = 0
  h.between = null
  dir = mkdtempSync(join(tmpdir(), 'ccc-atomic-wanted-'))
  file = join(dir, 'config.toml')
  writeFileSync(file, 'before')
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const writers = {
  'atomicWriteFileSync': async (stillWanted: () => boolean) => atomicWriteFileSync(file, 'ours', { stillWanted }),
  'atomicWriteFileDurable': (stillWanted: () => boolean) => atomicWriteFileDurable(file, 'ours', { stillWanted }),
}

describe.each(Object.entries(writers))('%s with stillWanted', (_name, write) => {
  it('puts the text in place while it is still wanted, through a refused rename', async () => {
    h.refusals = 1
    await expect(write(stillBefore)).resolves.toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('ours')
    expect(readdirSync(dir)).toEqual(['config.toml'])
  })

  it('leaves another writer\'s text that arrived between two tries, removes its staged file and answers false', async () => {
    h.refusals = 1
    h.between = () => writeFileSync(file, 'theirs')
    await expect(write(stillBefore)).resolves.toBe(false)
    expect(readFileSync(file, 'utf8')).toBe('theirs')
    expect(readdirSync(dir)).toEqual(['config.toml'])
  })

  it('writes nothing when the file has already changed', async () => {
    writeFileSync(file, 'theirs')
    await expect(write(stillBefore)).resolves.toBe(false)
    expect(readFileSync(file, 'utf8')).toBe('theirs')
    expect(readdirSync(dir)).toEqual(['config.toml'])
  })
})
