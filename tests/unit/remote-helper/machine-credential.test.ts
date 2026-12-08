/**
 * 2.1.3-beta.32 lane L5.3 (plan D41, D56, A9; planning #551): a machine's own
 * password, in the credential store under `machine:<its id>`, a key the
 * renderer's credential door never takes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ dir: '', encryption: true }))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => h.encryption,
    encryptString: (s: string) => Buffer.from(`enc:${s}`, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8').replace(/^enc:/, ''),
  },
}))
vi.mock('../../../src/main/config-manager', () => ({ getConfigDir: () => h.dir, ensureConfigDir: () => {} }))
vi.mock('../../../src/main/account-profiles', () => ({ atomicWriteSecure: (f: string, data: string) => writeFileSync(f, data) }))

import { deleteMachineCredential, machineCredentialKey, machineCredentialStoreAvailable, readCredential, readMachineCredential, saveMachineCredential } from '../../../src/main/credential-store'
import { isAllowedCredentialKey } from '../../../src/main/credential-key'

const DID = '0123456789abcdef0123456789abcdef'
beforeEach(() => { h.dir = mkdtempSync(join(tmpdir(), 'aicc-l5-cred-')); h.encryption = true })
afterEach(() => { rmSync(h.dir, { recursive: true, force: true }) })

describe('a machine\'s own password in the credential store', () => {
  it('is kept under machine:<id>, encrypted, read back, and removed', () => {
    expect(machineCredentialKey(DID)).toBe(`machine:${DID}`)
    expect(saveMachineCredential(DID, 'pw')).toBe(true)
    const file = JSON.parse(readFileSync(join(h.dir, 'ssh-credentials.json'), 'utf8')) as Record<string, string>
    expect(Object.keys(file)).toEqual([`machine:${DID}`])
    expect(JSON.stringify(file)).not.toContain('"pw"')
    expect(readMachineCredential(DID)).toEqual({ password: 'pw' })
    expect(deleteMachineCredential(DID)).toBe(true)
    expect(readMachineCredential(DID)).toEqual({ missing: true })
  })

  it('takes only a machine id, and no empty password; the key is one the renderer\'s door refuses', () => {
    for (const bad of ['', 'x', DID.toUpperCase(), `${DID}0`, '../x']) {
      expect(machineCredentialKey(bad)).toBeNull()
      expect(saveMachineCredential(bad, 'pw')).toBe(false)
      expect(readMachineCredential(bad)).toEqual({ missing: true })
    }
    expect(saveMachineCredential(DID, '')).toBe(false)
    expect(isAllowedCredentialKey(`machine:${DID}`)).toBe(false)
    // A config's own key never reads a machine's entry.
    saveMachineCredential(DID, 'pw')
    expect(readCredential(DID)).toEqual({ missing: true })
  })

  it('is not available without encryption, or with a file that does not read (D56)', () => {
    expect(machineCredentialStoreAvailable()).toBe(true)
    h.encryption = false
    expect(machineCredentialStoreAvailable()).toBe(false)
    expect(saveMachineCredential(DID, 'pw')).toBe(false)
    h.encryption = true
    writeFileSync(join(h.dir, 'ssh-credentials.json'), '{not json')
    expect(machineCredentialStoreAvailable()).toBe(false)
    expect(readMachineCredential(DID)).toEqual({ failed: true })
  })
})
