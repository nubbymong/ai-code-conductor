/**
 * 2.1.3-beta.34 (lane UH; planning #532): credentialReader answers many keys
 * from ONE read of ssh-credentials.json, each key as loadCredential does, so
 * the restore notice's handler reads the file once for a whole list of SSH
 * tabs and not once for each key (src/main/credential-store.ts).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const dirs = vi.hoisted(() => ({ config: '', encryption: true }))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => dirs.encryption,
    encryptString: (s: string) => Buffer.from('enc:' + s, 'utf8'),
    decryptString: (b: Buffer) => {
      const text = b.toString('utf8')
      if (text.startsWith('bad:')) throw new Error('the entry does not decrypt')
      return text.replace(/^enc:/, '')
    },
  },
}))
vi.mock('../../../src/main/config-manager', () => ({ getConfigDir: () => dirs.config, ensureConfigDir: () => {} }))
vi.mock('../../../src/main/account-profiles', async () => {
  const fs = await import('fs')
  return { atomicWriteSecure: (p: string, data: string) => { fs.writeFileSync(p, data, 'utf8') } }
})

const { credentialReader, loadCredential } = await import('../../../src/main/credential-store')

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')
let dir: string
const file = () => join(dir, 'ssh-credentials.json')
const store = (entries: Record<string, string>) => writeFileSync(file(), JSON.stringify(entries), 'utf8')

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ccc-cred-reader-'))
  dirs.config = dir
  dirs.encryption = true
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('credentialReader', () => {
  it('each key answers as loadCredential does: the plaintext, or null when none is stored or the entry does not decrypt', () => {
    store({ cfgA: b64('enc:pw-a'), cfgB_sudo: b64('enc:pw-b'), broken: b64('bad:x'), empty: '' })
    const read = credentialReader()
    for (const key of ['cfgA', 'cfgB_sudo', 'broken', 'empty', 'absent']) expect(read(key), key).toBe(loadCredential(key))
    expect([read('cfgA'), read('cfgB_sudo')]).toEqual(['pw-a', 'pw-b'])
    expect([read('broken'), read('empty'), read('absent')]).toEqual([null, null, null])
  })

  it('reads the file once, when the reader is made: a change to the file after that is not seen by it', () => {
    store({ cfgA: b64('enc:pw-a'), cfgB: b64('enc:pw-b') })
    const read = credentialReader()
    store({})
    expect([read('cfgA'), read('cfgB')]).toEqual(['pw-a', 'pw-b'])
    // A new reader reads it again.
    expect(credentialReader()('cfgA')).toBeNull()
  })

  it('no file is no credential; encryption not available answers null for every key', () => {
    expect(credentialReader()('cfgA')).toBeNull()
    store({ cfgA: b64('enc:pw-a') })
    dirs.encryption = false
    const read = credentialReader()
    expect([read('cfgA'), read('cfgB')]).toEqual([null, null])
    expect(loadCredential('cfgA')).toBeNull()
  })
})
