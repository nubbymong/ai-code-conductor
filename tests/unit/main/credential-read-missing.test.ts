// 2.1.3-beta.30 (lane L8 part 2, item E): the credential store's read tells
// "none saved" from "could not be read". A machine whose config says it keeps
// a password, with nothing in this computer's store for it, read as "could not
// be read" on the Machines page (loadCredential's null is both); readCredential
// says which. PURE: Electron's safeStorage is a fake that wraps a text, and the
// store's file is in a throwaway folder under the system's temp folder.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ dir: '', encryption: true }))

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => h.encryption,
    encryptString: (s: string) => Buffer.from(`sealed:${s}`, 'utf8'),
    decryptString: (b: Buffer) => {
      const s = b.toString('utf8')
      if (!s.startsWith('sealed:')) throw new Error('not sealed here')
      return s.slice('sealed:'.length)
    },
  },
}))
vi.mock('../../../src/main/config-manager', () => ({ getConfigDir: () => h.dir, ensureConfigDir: () => {} }))
vi.mock('../../../src/main/account-profiles', () => ({ atomicWriteSecure: () => {} }))

const { loadCredential, readCredential } = await import('../../../src/main/credential-store')

const sealed = (s: string) => Buffer.from(`sealed:${s}`, 'utf8').toString('base64')
const store = (v: unknown) => writeFileSync(join(h.dir, 'ssh-credentials.json'), typeof v === 'string' ? v : JSON.stringify(v))

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'cred-read-'))
  h.encryption = true
})
afterEach(() => {
  rmSync(h.dir, { recursive: true, force: true })
})

describe('readCredential: none saved is not a store that does not read', () => {
  it('a saved password reads as itself', () => {
    store({ 'cfg-pw': sealed('a saved password 1') })
    expect(readCredential('cfg-pw')).toEqual({ password: 'a saved password 1' })
  })

  it('no file yet, a file without the key, an empty entry or an empty password: none saved', () => {
    expect(readCredential('cfg-pw')).toEqual({ missing: true })
    store({ other: sealed('x') })
    expect(readCredential('cfg-pw')).toEqual({ missing: true })
    // A key named as an object's own (never a stored one): none saved.
    expect(readCredential('constructor')).toEqual({ missing: true })
    expect(readCredential('__proto__')).toEqual({ missing: true })
    store({ 'cfg-pw': '' })
    expect(readCredential('cfg-pw')).toEqual({ missing: true })
    store({ 'cfg-pw': sealed('') })
    expect(readCredential('cfg-pw')).toEqual({ missing: true })
  })

  it('a file that does not read or parse, an entry that does not decrypt, or no encryption to open one that is there: failed', () => {
    store('{ not json')
    expect(readCredential('cfg-pw')).toEqual({ failed: true })
    store([1, 2])
    expect(readCredential('cfg-pw')).toEqual({ failed: true })
    store({ 'cfg-pw': Buffer.from('plain', 'utf8').toString('base64') })
    expect(readCredential('cfg-pw')).toEqual({ failed: true })
    store({ 'cfg-pw': sealed('a saved password 1') })
    h.encryption = false
    expect(readCredential('cfg-pw')).toEqual({ failed: true })
    // With no encryption, a key that is not there is still none saved.
    expect(readCredential('cfg-other')).toEqual({ missing: true })
  })

  it('loadCredential is as before: the password, or null for either', () => {
    store({ 'cfg-pw': sealed('a saved password 1') })
    expect(loadCredential('cfg-pw')).toBe('a saved password 1')
    expect(loadCredential('cfg-none')).toBeNull()
    store('{ not json')
    expect(loadCredential('cfg-pw')).toBeNull()
  })
})
