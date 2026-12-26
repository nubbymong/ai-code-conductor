// What confirming a new config does: saved, its secrets kept, counted and started. ONE way, for the empty app's New
// config (App) and the setup's first session (2.1.3-beta.45).
import { useConfigStore, type TerminalConfig } from '../../stores/configStore'
import { grantLaunchAcknowledgement } from '../../stores/launchAckStore'
import { trackUsage } from '../../stores/tipsStore'
import { saveConfigSecrets, tellSecretsNotSaved } from '../../utils/configSecrets'
import { generateId } from '../../utils/id'

export interface NewConfig {
  config: Omit<TerminalConfig, 'id'>
  password?: string
  sudoPassword?: string
  argSecret?: string
  /** The editor's ticked "confirm sign-in": it covers exactly this launch. */
  launchAck?: { accountId: string }
}

/** `saved` runs once the config is kept and before it starts (App closes its dialog there). */
export async function createAndStartConfig(n: NewConfig, o: { launch: (config: TerminalConfig) => string; saved?: () => void }): Promise<string> {
  const config = { ...n.config, id: generateId() } as TerminalConfig
  useConfigStore.getState().addConfig(config)
  const notSaved = await saveConfigSecrets(config.id, { password: n.password, sudoPassword: n.sudoPassword, argSecret: n.argSecret })
  trackUsage('sessions.create-config')
  o.saved?.()
  const sessionId = o.launch(useConfigStore.getState().configs.find((c) => c.id === config.id) ?? config)
  if (notSaved.length) tellSecretsNotSaved(sessionId)
  if (sessionId && n.launchAck) grantLaunchAcknowledgement(sessionId, n.launchAck.accountId)
  return sessionId
}
