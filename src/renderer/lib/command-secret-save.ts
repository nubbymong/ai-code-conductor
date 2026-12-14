/**
 * A command button's secrets after its dialog's Save (2.1.3-beta.38, named
 * secrets): the one place the command bar and Settings > Custom Commands
 * write and delete them, through the two credential channels that exist
 * (save and delete; there is no read channel, and none is added).
 *
 * The keys come from the one helper (shared/command-secret
 * commandSecretKeys, through commandSecretIds and droppedSecretKeys), so the
 * keys written, the keys deleted and the keys main reads at a shell's start
 * are one list. A value goes straight to the keychain and is never kept,
 * logged or put in a record.
 */
import { commandSecretIds, commandSecretKey, droppedSecretKeys, type SecretFields } from '../../shared/command-secret'

/** NEW values typed in the button dialog, by secret id: the button's own id
 *  for its unnamed secret, a named secret's id for that one. Never part of a
 *  record. */
export type SecretValues = Readonly<Record<string, string>>

/**
 * Write each new value under its secret's key, for a secret the saved record
 * holds (`after`, with its id: the record as the store will hold it), then
 * delete each key of a secret the save dropped (`before`: the record as it
 * was; none for a new button). A write the keychain refuses, or that fails,
 * calls `notSaved` once, with the key only: the record already says the
 * button has the secret.
 */
export function writeButtonSecrets(
  before: SecretFields | undefined,
  after: SecretFields,
  values: SecretValues,
  notSaved: (key: string) => void,
): void {
  const held = new Set(commandSecretIds(after))
  let told = false
  const fail = (key: string) => { if (!told) { told = true; notSaved(key) } }
  for (const [id, value] of Object.entries(values)) {
    if (!held.has(id) || !value) continue
    const key = commandSecretKey(id)
    void Promise.resolve(window.electronAPI.credentials.save(key, value))
      .then((ok) => { if (ok === false) fail(key) })
      .catch(() => fail(key))
  }
  if (!before) return
  for (const key of droppedSecretKeys(before, after)) {
    void Promise.resolve(window.electronAPI.credentials.delete(key)).catch(() => {})
  }
}
