// Which rows "Finish setting up" has (2.1.3-beta.45, the approved drawing), from what the app knows now. Pure. A
// machine is set up when it is on the Machines page at its user, address and port, so a second config that names it
// is never asked about. An assistant has a row only when something on this computer uses it and it is not ready; what
// differs between two assistants is a field of its package or a setting the shared tables name for it.
import { persistentTab } from '../../shared/ssh-persistent'
import { sshTargetText } from '../../shared/remote-os'
import type { TerminalConfig } from '../stores/configStore'
import { harnessOfConfig } from '../components/config-editor/draft'
import type { ProviderId } from '../../shared/providers'
import type { IdentityColorKey } from '../../shared/identity-colors'
import { PROVIDER_ANSWERED_SETTING, PROVIDER_ENABLED_SETTING, savedOff } from '../stores/providerAccountsStore'
import { tryGetRendererProvider } from '../providers/core'
import type { AppSettings } from '../stores/settingsStore'
import type { RowState } from './assistant-row'

export interface WaitingSession {
  id: string
  label: string
  configId?: string
  /** What its card shows of it, as it was saved. */
  customName?: string
  color?: string
  identityColorKey?: IdentityColorKey
  provider?: ProviderId
  shellOnly?: boolean
}

export interface Target {
  /** `user@host:port`, as the Machines page names it. */
  target: string
  user: string
  host: string
  port: number
}

export interface MachineRow extends Target {
  configId: string
  /** The name the field starts with. */
  name: string
  sessions: WaitingSession[]
}

export function targetOf(config: Pick<TerminalConfig, 'sessionType' | 'sshConfig'> | undefined): Target | null {
  const s = config?.sessionType === 'ssh' ? config.sshConfig : undefined
  if (!s || !s.host || !s.username) return null
  // A config saved with no port is the machine at port 22, in the one form a target is written in.
  const port = s.port ?? 22
  return { target: sshTargetText({ username: s.username, host: s.host, port }), user: s.username, host: s.host, port }
}

/** A saved config whose session is kept on its machine (SSH Persistent). */
export function persistsThere(config: Pick<TerminalConfig, 'sshConfig' | 'shellOnly'> | undefined): boolean {
  return !!config?.sshConfig && persistentTab(config.sshConfig, config.shellOnly === true)
}

/** The name a machine starts with: the first part of its address; for a bare number address, the config's own name. */
export function startingName(host: string, label: string): string {
  if (/^[0-9.]+$/.test(host) || host.includes(':')) return label.slice(0, 40)
  return (host.split('.')[0] || label).slice(0, 40)
}

/** One row for each machine that a session about to come back runs on and that is not set up. */
export function machineRows(sessions: readonly WaitingSession[], configs: readonly TerminalConfig[], setUp: ReadonlySet<string>): MachineRow[] {
  const rows = new Map<string, MachineRow>()
  for (const session of sessions) {
    const config = configs.find((c) => c.id === session.configId)
    const t = targetOf(config)
    if (!config || !t || setUp.has(t.target)) continue
    const row = rows.get(t.target) ?? { ...t, configId: config.id, name: startingName(t.host, config.label), sessions: [] }
    row.sessions.push(session)
    rows.set(t.target, row)
  }
  return [...rows.values()]
}

const NOT_DUE: readonly RowState[] = ['ready', 'looking', 'unchecked']

/** The first saved config on this computer that uses `id`: one on another machine uses the program there, not here. */
export function firstConfigOf(id: string, configs: readonly TerminalConfig[]): TerminalConfig | undefined {
  return configs.find((c) => c.sessionType !== 'ssh' && harnessOfConfig(c) === id)
}

/** Its label, or null. */
export const firstUserOf = (id: string, configs: readonly TerminalConfig[]): string | null => firstConfigOf(id, configs)?.label ?? null

/** The person was asked about this assistant and left it off. */
export function offOnPurpose(id: ProviderId, settings: Partial<AppSettings>): boolean {
  const answered = PROVIDER_ANSWERED_SETTING[id]
  return answered ? settings[answered] === true && settings[PROVIDER_ENABLED_SETTING[id]] !== true : savedOff(settings, id)
}

/** Whether the floor of its program matters for this many accounts: its package says from how many. */
export function floorMatters(id: ProviderId, accounts: number): boolean {
  return accounts >= (tryGetRendererProvider(id)?.versionFloorFromAccounts ?? 0)
}

/** Whether the assistant has a row: something here uses it, it is not ready and it was not left off on purpose. A
 *  program that is only too old for what this computer does not do has none. */
export function assistantDue(row: { id: ProviderId; view: { state: RowState }; tooOld?: boolean }, configs: readonly TerminalConfig[], settings: Partial<AppSettings>, accounts = 0): boolean {
  if (row.view.state === 'update' && row.tooOld && !floorMatters(row.id, accounts)) return false
  return !NOT_DUE.includes(row.view.state) && firstUserOf(row.id, configs) !== null && !offOnPurpose(row.id, settings)
}

/** Every look the rows need has answered: the list is read, and nothing a saved config uses is still being looked at. */
export function assistantsSettled(read: boolean, rows: ReadonlyArray<{ id: ProviderId; view: { state: RowState } }>, configs: readonly TerminalConfig[]): boolean {
  return read && rows.every((r) => r.view.state !== 'looking' || firstUserOf(r.id, configs) === null)
}

/** Sizes as the row says them. */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`
}
