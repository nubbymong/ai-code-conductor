// Which rows "Finish setting up" has (2.1.3-beta.45, the approved drawing), from what the app knows now. Pure. A
// machine is set up when it is on the Machines page at its user, address and port, so a second config that names it
// is never asked about. An assistant has a row only when something uses it and it is not ready.
import { persistentTab } from '../../shared/ssh-persistent'
import type { TerminalConfig } from '../stores/configStore'
import { harnessOfConfig } from '../components/config-editor/draft'
import type { ProviderId } from '../../shared/providers'
import { PROVIDER_ANSWERED_SETTING } from '../stores/providerAccountsStore'
import type { AppSettings } from '../stores/settingsStore'
import type { RowState } from './assistant-row'

export interface WaitingSession {
  id: string
  label: string
  configId?: string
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
  return { target: `${s.username}@${s.host}:${s.port}`, user: s.username, host: s.host, port: s.port }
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

/** The label of the first saved config that uses `id`, or null when nothing uses it. */
export function firstUserOf(id: string, configs: readonly TerminalConfig[]): string | null {
  return configs.find((c) => harnessOfConfig(c) === id)?.label ?? null
}

/** The person was asked about this assistant and left it off. */
export function offOnPurpose(id: ProviderId, settings: Partial<AppSettings>): boolean {
  const answered = PROVIDER_ANSWERED_SETTING[id]
  return !!answered && settings[answered] === true && settings.codexEnabled !== true
}

/** Whether the assistant has a row: something uses it, it is not ready and it was not left off on purpose. */
export function assistantDue(row: { id: ProviderId; view: { state: RowState } }, configs: readonly TerminalConfig[], settings: Partial<AppSettings>): boolean {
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
