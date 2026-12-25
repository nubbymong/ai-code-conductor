// 2.1.3-beta.44: one place answers whether this computer has a key store of its own, and a save asks it.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const store = vi.hoisted(() => ({ available: true, backend: 'gnome_libsecret', tag: 'v11', throws: false, asked: false, gated: false }))
vi.mock('electron', () => ({
  safeStorage: {
    // `gated`: available under no key store only once the engine's own key was asked for.
    isEncryptionAvailable: () => store.available && (!store.gated || store.backend !== 'basic_text' || store.asked),
    setUsePlainTextEncryption: (use: boolean) => { store.asked = use },
    getSelectedStorageBackend: () => { if (store.throws) throw new Error('not asked'); return store.backend },
    encryptString: (s: string) => Buffer.from(store.tag + s),
  },
}))

import { canEncrypt, engineKeyCipher, keyStoreKind } from '../../../src/main/key-store'

beforeEach(() => { Object.assign(store, { available: true, backend: 'gnome_libsecret', tag: 'v11', throws: false, asked: false, gated: false }) })

describe('the key store of this computer', () => {
  it('is its own on Windows and macOS, and on Linux only with a key store\'s key', () => {
    expect([keyStoreKind('win32'), keyStoreKind('darwin'), keyStoreKind('linux')]).toEqual(['own', 'own', 'own'])
    store.backend = 'basic_text'
    expect([keyStoreKind('win32'), keyStoreKind('linux')]).toEqual(['own', 'none'])
    store.backend = 'gnome_libsecret'
    store.tag = 'v10'
    expect(keyStoreKind('linux')).toBe('none')
  })

  it('is not said to be its own where the question fails, and is closed where nothing can be encrypted', () => {
    store.throws = true
    expect(keyStoreKind('linux')).toBe('none')
    store.available = false
    expect([keyStoreKind('linux'), keyStoreKind('win32')]).toEqual(['closed', 'closed'])
  })

  it('refuses a save only where nothing can be encrypted', () => {
    store.backend = 'basic_text'
    expect(canEncrypt()).toBe(true)
    store.available = false
    expect(canEncrypt()).toBe(false)
  })

  // Electron, on Linux: where it chose no key store it encrypts with its own key only once asked to
  // (shell/browser/api/electron_api_safe_storage.cc). Unasked, it refuses, and a save would be refused with it.
  it('asks the engine for its own key on a Linux computer where it chose no key store, so a save goes through there', () => {
    Object.assign(store, { asked: false, gated: true, backend: 'basic_text', tag: 'v10' })
    expect([keyStoreKind('linux'), canEncrypt(), store.asked]).toEqual(['none', true, true])
  })

  it('asks for it nowhere else: where a key store is named and gives no key, nothing can be saved', () => {
    Object.assign(store, { asked: false, gated: true, backend: 'gnome_libsecret', available: false })
    expect([keyStoreKind('linux'), store.asked]).toEqual(['closed', false])
    Object.assign(store, { backend: 'basic_text', available: true, gated: false })
    expect([keyStoreKind('win32'), keyStoreKind('darwin'), store.asked]).toEqual(['own', 'own', false])
  })

  it('tells the engine\'s own key by the tag', () => {
    expect([engineKeyCipher(Buffer.from('v10abc')), engineKeyCipher(Buffer.from('v11abc'))]).toEqual([true, false])
  })
})
