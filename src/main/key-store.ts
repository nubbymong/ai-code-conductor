/**
 * The one place that answers whether this computer has a key store of its own (2.1.3-beta.44). On Linux the engine can also
 * encrypt with a key of its own where the computer has none (the tag v10); Windows and macOS always have their own. Saving is
 * refused only where nothing can be encrypted at all ('closed'). No default export.
 */
import { safeStorage } from 'electron'
import type { KeyStoreKind } from '../shared/setup-token'

/** Whether a value was encrypted with the engine's own key: there is no key store's key in it. */
export function engineKeyCipher(cipher: Buffer): boolean {
  return cipher.subarray(0, 3).toString('latin1') === 'v10'
}

export function keyStoreKind(platform: NodeJS.Platform = process.platform): KeyStoreKind {
  try {
    if (!safeStorage.isEncryptionAvailable()) return 'closed'
  } catch {
    return 'closed'
  }
  if (platform !== 'linux') return 'own'
  // Where the question itself fails, this computer is not said to have one.
  try {
    if (safeStorage.getSelectedStorageBackend() === 'basic_text') return 'none'
    return engineKeyCipher(safeStorage.encryptString('probe')) ? 'none' : 'own'
  } catch {
    return 'none'
  }
}

/** Whether a secret can be encrypted now, with a key store's key or the engine's own: what a save asks. */
export function canEncrypt(): boolean {
  return keyStoreKind() !== 'closed'
}
