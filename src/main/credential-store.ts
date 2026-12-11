/**
 * Credential Store — encrypted credential storage using Electron safeStorage.
 * Extracted from index.ts so credentials can be resolved in the main process
 * without transiting through the renderer.
 *
 * THREAT MODEL (P3.1)
 * -------------------
 * Secret VALUES (SSH / sudo passwords) are encrypted at rest with Electron
 * `safeStorage`, backed by the OS keychain (DPAPI on Windows, Keychain on macOS,
 * libsecret on Linux). The ciphertext is base64-encoded and stored as the VALUE
 * of each entry in `ssh-credentials.json`.
 *
 * METADATA is intentionally plaintext: the JSON object's KEYS are CCC `configId`
 * strings — opaque, randomly-generated internal identifiers. A reader of the
 * file on disk learns only WHICH configs have a stored credential, never the
 * secret. configIds are not secrets and map to nothing outside this install, and
 * without the OS keychain entry the encrypted values cannot be decrypted.
 *
 * Full-payload (whole-file) encryption is deliberately NOT implemented: it would
 * force CCC to manage its own master key — re-introducing the key-storage problem
 * `safeStorage` exists to solve — to hide only the low-value set of configIds, in
 * a file already inside the user's OS-permission-protected config dir. Encrypting
 * the metadata is YAGNI for non-sensitive config IDs.
 *
 * Residual risk: an attacker with BOTH the file AND a live session of the same OS
 * user (where safeStorage can decrypt) could read secrets — but that attacker
 * already owns the user's session and could read the same secrets from process
 * memory or the live SSH connection regardless. safeStorage's guarantee is
 * at-rest / cross-user protection, which this design preserves.
 */

import { safeStorage } from 'electron'
import { join } from 'path'
import { readFileSync, existsSync } from 'fs'
import { getConfigDir, ensureConfigDir } from './config-manager'
import { atomicWriteSecure } from './account-profiles'

function getCredentialsFile(): string {
  return join(getConfigDir(), 'ssh-credentials.json')
}

/**
 * The credentials file, read. `null` means the file EXISTS but could not be
 * read or parsed (a scanner holding it, a permissions hiccup, a torn write,
 * corruption) -- which is NOT the same as "no credentials yet". The writers
 * below refuse to touch a file they could not read: before the ADR-009 pass on
 * #386 an unreadable file read as `{}` and the next save or delete wrote that
 * `{}` back, destroying every stored SSH password, sudo password and command
 * secret in one go (the class the beta.16 config hardening closed elsewhere).
 */
export function readCredentialsFile(): Record<string, string> | null {
  const file = getCredentialsFile()
  if (!existsSync(file)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf-8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, string>
  } catch {
    return null
  }
}

/** Every stored credential, or `{}` when there are none or the file is unreadable (read-only callers). */
export function loadAllCredentials(): Record<string, string> {
  return readCredentialsFile() ?? {}
}

/** Write the whole file; false when the write failed. */
export function saveAllCredentials(creds: Record<string, string>): boolean {
  try {
    ensureConfigDir()
    // ssh-credentials.json holds the per-config safeStorage ciphertext. Write it
    // owner-only through the shared atomic helper (exclusive create + rename), not
    // a bare writeFileSync: the old shape landed 0644 and followed a link planted
    // at the path — the world-readable / link-redirect class the pwfw/58r3
    // hardening closed for the other credential writers.
    atomicWriteSecure(getCredentialsFile(), JSON.stringify(creds), 0o600)
    return true
  } catch {
    return false
  }
}

/**
 * Load and decrypt a credential by configId.
 * Returns the plaintext password or null if not found/unavailable.
 */
export function loadCredential(configId: string): string | null {
  return credentialReader()(configId)
}

/**
 * 2.1.3-beta.34 (lane UH): loadCredential's answer for many keys from ONE
 * read of the credentials file (a caller that asks for each tab's keys reads
 * the file once, not once a key). Each key answers as loadCredential does:
 * the plaintext, or null when none is stored, encryption is not available,
 * or the entry does not decrypt.
 */
export function credentialReader(): (configId: string) => string | null {
  if (!safeStorage.isEncryptionAvailable()) return () => null
  const creds = loadAllCredentials()
  return (configId) => {
    const encrypted = creds[configId]
    if (!encrypted) return null
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
    } catch { return null }
  }
}

/**
 * 2.1.3-beta.30 (lane L8 part 2, item E): a credential read that tells "none
 * saved" from "could not be read", which loadCredential's null does not.
 * `missing`: the store holds no entry for the key (no file yet, a file
 * without it, or an empty one). `failed`: the file is there and could not be
 * read or parsed, encryption is not available to open an entry that is
 * there, or the entry did not decrypt. The password itself only in
 * `password`, never in a log.
 */
export type CredentialRead = { password: string } | { missing: true } | { failed: true }
export function readCredential(configId: string): CredentialRead {
  const creds = readCredentialsFile()
  if (creds === null) return { failed: true }
  const encrypted = Object.prototype.hasOwnProperty.call(creds, configId) ? creds[configId] : undefined
  if (typeof encrypted !== 'string' || encrypted === '') return { missing: true }
  if (!safeStorage.isEncryptionAvailable()) return { failed: true }
  try {
    const password = safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
    return password === '' ? { missing: true } : { password }
  } catch { return { failed: true } }
}

/**
 * Encrypt and save a credential. False when encryption is unavailable, when the
 * existing file could not be read (never write over what we could not read),
 * or when the write failed -- the caller must not claim the secret is stored.
 */
export function saveCredential(configId: string, password: string): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  const creds = readCredentialsFile()
  if (creds === null) return false
  const encrypted = safeStorage.encryptString(password).toString('base64')
  creds[configId] = encrypted
  return saveAllCredentials(creds)
}

/**
 * Delete a credential. False when the file could not be read (nothing is
 * written) or the write failed; true when the key is gone (or was never there).
 */
export function deleteCredential(configId: string): boolean {
  const creds = readCredentialsFile()
  if (creds === null) return false
  if (!(configId in creds)) return true
  delete creds[configId]
  return saveAllCredentials(creds)
}

/**
 * 2.1.3-beta.32 (plan D41, D56; planning #551): a machine's own password, for
 * a machine added by Connect with Password. Kept in the same encrypted file
 * under `machine:<its id>`, a key the renderer's credential door never takes
 * (credential-key.ts: a colon is not in its shape), so only main reads,
 * writes or removes it. The machine's address, user and port never change in
 * its record, so the entry cannot be sent to another machine.
 */
const MACHINE_CREDENTIAL_DID_RE = /^[0-9a-f]{32}$/
export function machineCredentialKey(did: string): string | null {
  return MACHINE_CREDENTIAL_DID_RE.test(did) ? `machine:${did}` : null
}

/** Whether a machine's password can be kept now: encryption is available and the file reads. */
export function machineCredentialStoreAvailable(): boolean {
  try { return safeStorage.isEncryptionAvailable() && readCredentialsFile() !== null } catch { return false }
}

export function readMachineCredential(did: string): CredentialRead {
  const key = machineCredentialKey(did)
  return key ? readCredential(key) : { missing: true }
}

export function saveMachineCredential(did: string, password: string): boolean {
  const key = machineCredentialKey(did)
  return key !== null && password !== '' && saveCredential(key, password)
}

export function deleteMachineCredential(did: string): boolean {
  const key = machineCredentialKey(did)
  return key === null || deleteCredential(key)
}
