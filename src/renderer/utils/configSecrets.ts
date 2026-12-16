/**
 * A config's secrets after Save (2.1.3-beta.39): the one place the sidebar's
 * New and Edit and the guided first config write the three values a config
 * can hold, through the credential channels that exist (save and delete;
 * there is no read channel, and none is added).
 *
 * The values go after the config itself, each under its own key: the SSH
 * password under the config's id, the sudo password under <id>_sudo and a
 * Terminal config's secret argument under <id>_argsecret (the keys main
 * reads at a start). The config already says each is stored; a write the
 * keychain refuses (no keyring on this Linux, a torn credentials file) or
 * that fails must not leave it saying so. The flag goes back to what the
 * config held before this save (none for a new config), the kinds not saved
 * are answered, and the tab says Secret not saved, once, as the button
 * dialog's own secrets do (lib/command-secret-save). A console line names
 * the key only, never the value.
 */
import { useConfigStore, type TerminalConfig } from '../stores/configStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { SECRET_SAVE_ORIGIN, SECRET_SAVE_WORDS } from '../lib/command-secret-save'
import { TOAST_MS } from '../lib/tab-toast-words'
import { saveConfigPassword } from './passwordSaved'

export type SecretKind = 'password' | 'sudoPassword' | 'argSecret'

/** The new values typed in the editor; a kind not typed is not written. Never kept, logged or put in a record. */
export interface ConfigSecretValues {
  password?: string
  sudoPassword?: string
  argSecret?: string
}

/** Which of the three the config said were stored before this save. */
export type ConfigSecretFlags = Partial<Record<SecretKind, boolean>>

/** What a stored config says about its secrets. */
export function secretFlagsOf(c: Pick<TerminalConfig, 'sshConfig' | 'terminalOptions'> | undefined): ConfigSecretFlags {
  return {
    password: c?.sshConfig?.hasPassword === true,
    sudoPassword: c?.sshConfig?.hasSudoPassword === true,
    argSecret: c?.terminalOptions?.hasSecretArg === true,
  }
}

/**
 * What a save of `next` keeps valid of what `prev` held. A stored password
 * or sudo password belongs to the machine it was typed for: a changed host,
 * port or user does not carry it (rule 5.7, the same rule toConfig applies),
 * and a secret argument belongs to a Terminal config on this computer. A write
 * the keychain refuses is put back to this, never to what was held before the
 * save, so a flag cannot say a value is stored for a machine it was not.
 */
export function secretFlagsKept(prev: Pick<TerminalConfig, 'sshConfig' | 'terminalOptions'> | undefined, next: Pick<TerminalConfig, 'sshConfig' | 'terminalOptions'>): ConfigSecretFlags {
  const was = secretFlagsOf(prev)
  const a = prev?.sshConfig
  const b = next.sshConfig
  const same = !!a && !!b && (a.host ?? '').trim() === (b.host ?? '').trim() && a.port === b.port && (a.username ?? '').trim() === (b.username ?? '').trim()
  return { password: was.password === true && same, sudoPassword: was.sudoPassword === true && same, argSecret: was.argSecret === true && !!next.terminalOptions }
}

const keyOf = (id: string, kind: SecretKind): string => (kind === 'password' ? id : kind === 'sudoPassword' ? `${id}_sudo` : `${id}_argsecret`)

/** Put a kind's flag back to `held` on the stored config. */
function restoreFlag(id: string, kind: SecretKind, held: boolean): void {
  const store = useConfigStore.getState()
  const cur = store.configs.find((c) => c.id === id)
  if (!cur) return
  if (kind === 'argSecret') {
    if (cur.terminalOptions) store.updateConfig(id, { terminalOptions: { ...cur.terminalOptions, hasSecretArg: held || undefined } })
  } else if (cur.sshConfig) {
    store.updateConfig(id, { sshConfig: { ...cur.sshConfig, [kind === 'password' ? 'hasPassword' : 'hasSudoPassword']: held } })
  }
}

/**
 * Write each typed value after the config. Returns the kinds the keychain did
 * not take (empty when all were stored); each of those has its flag put back
 * to `had` (what this save keeps valid: secretFlagsKept, or none for a new
 * config), and where `had` holds nothing for it the key is deleted, so an
 * entry typed for another machine cannot stay under it.
 */
export async function saveConfigSecrets(configId: string, values: ConfigSecretValues, had: ConfigSecretFlags = {}): Promise<SecretKind[]> {
  const failed: SecretKind[] = []
  const kinds: SecretKind[] = ['password', 'sudoPassword', 'argSecret']
  for (const kind of kinds) {
    const value = values[kind]
    if (!value) continue
    const key = keyOf(configId, kind)
    let ok = false
    try {
      ok = kind === 'password'
        ? await saveConfigPassword(configId, value)
        : (await window.electronAPI.credentials.save(key, value)) !== false
    } catch {
      ok = false
    }
    if (ok) continue
    console.warn('[config] the secret for', key, 'was NOT stored (keychain unavailable); the config says', had[kind] ? 'the earlier one is kept' : 'none is stored')
    restoreFlag(configId, kind, had[kind] === true)
    if (had[kind] !== true) {
      try { await window.electronAPI.credentials.delete(key) } catch { /* a delete that fails leaves what the keychain held */ }
    }
    failed.push(kind)
  }
  return failed
}

/**
 * The tab an edit's Secret not saved is told on: the tab in view, else a tab
 * of the config itself, else any tab (a tab's toast waits until its tab is
 * seen). None where no tab is open at all: there is no surface to put it on,
 * and the config already says no secret is stored.
 */
export function tabToTell(configId: string, active: string | null | undefined, sessions: ReadonlyArray<{ id: string; configId?: string | null }>): string | null {
  if (active && sessions.some((s) => s.id === active)) return active
  return sessions.find((s) => s.configId === configId)?.id ?? sessions[0]?.id ?? null
}

/** Say Secret not saved on the tab's toast: the new tab of a created config, or the tab `tabToTell` chose after an edit. Nothing without a tab. */
export function tellSecretsNotSaved(sessionId: string | null | undefined): void {
  if (!sessionId) return
  usePasteHintStore.getState().notify(sessionId, { text: SECRET_SAVE_WORDS.notSaved, tone: 'error', ms: TOAST_MS.paste, origin: SECRET_SAVE_ORIGIN, untilSeen: true })
}
