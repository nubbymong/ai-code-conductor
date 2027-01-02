/**
 * The upgrade migration's plan (2.1.3-beta.38): what the update flow's
 * machines page offers, once, for the old configs an older build left.
 *
 * One row per machine, by the Machines page's own grouping (RemoteMachines
 * addMachines: one entry per user, address and port the saved SSH configs
 * reach), its configs as the row's quiet second part. A row is Added where
 * the machine is on the Machines page already (its record, by the one
 * matcher, findByTarget, through addMachines' `did`), refused where Add
 * refuses every config of it (its code from Add's own list,
 * RemoteMachines candidates), and needs the helper otherwise, with the
 * config whose PREPARE the row's Install presses. An address Add refuses
 * outright makes no addMachines entry: its configs are rows of their own,
 * from candidates, refused with Add's code.
 *
 * And the sessions an older build left running under tmux on a machine
 * (only tmux is old), each where its config still reaches the destination
 * it was left on (shared/detached-destination.ts): the page's End ends it
 * (end-left-tmux.ts). One whose config is gone or points elsewhere is
 * counted, never offered: ending it through that config would reach
 * another destination.
 *
 * Pure: the machines list is passed in; nothing is read, written or reached.
 */
import type { MachineReasonCode } from '../../shared/machine-reason-words'
import type { RemoteAddCandidate, RemoteAddMachine } from '../../shared/remote-machines'
import { detachedDestinationAgrees } from '../../shared/detached-destination'
import type { SshRuntime } from '../../shared/types'
import { containerMap } from '../../shared/upgrade/container-map'
import type { OldConfig, OldData, OldLeftRunning, OldSwitch } from '../../shared/upgrade/old-data'

/** What the plan asks of the machines list (RemoteMachines' own methods). */
export interface MoveMachines {
  addMachines(configs: unknown): RemoteAddMachine[]
  candidates(configs: unknown): RemoteAddCandidate[]
}

/** A machine row's state before the page acts on it. */
export type MoveRowState = 'needsHelper' | 'added' | 'refused'

export interface MoveRow {
  /** `user@host:port`, as the Machines page names a target. */
  target: string
  /** `user@host`, the row's name. */
  name: string
  /** Its configs, in the configs' own order. */
  configs: Array<{ configId: string; label: string }>
  state: MoveRowState
  /** The config whose PREPARE the row's Install presses (needsHelper only). */
  installConfig?: string
  /** A refused row's code (Add's own), and its data. */
  code?: MachineReasonCode
  data?: string
  /** An Added row's machine. */
  did?: string
  /** 2.1.3-beta.39: the containers its configs name (the field map's entries), by name; none: no field. */
  containers?: string[]
}

/** A session left running under tmux that the page can end. */
export interface MoveLeftRow {
  sessionId: string
  configId: string
  /** Its config's `user@host:port`. */
  target: string
  name: string
  /** The tab's label it was left with. */
  label: string
}

export interface MoveCounts {
  machines: number
  configs: number
  leftRunning: number
  /** Left running under tmux, its config gone or pointing elsewhere: not offered. */
  leftElsewhere: number
  /** Malformed entries the reader skipped. */
  skipped: number
  /** The remote sessions switch an earlier beta saved: for the log, it changes no route. */
  switch: OldSwitch
}

export interface MovePlan {
  rows: MoveRow[]
  left: MoveLeftRow[]
  counts: MoveCounts
  /** A machine to ask, or a session left running under tmux to end. */
  due: boolean
}

const nameOf = (target: string): string => target.replace(/:\d+$/, '')

/** Whether a config still reaches the destination a session was left on. */
export function leftDestinationAgrees(left: OldLeftRunning, config: OldConfig | undefined): boolean {
  const ssh = config?.ssh
  if (!ssh) return false
  return detachedDestinationAgrees(
    {
      host: left.host,
      username: left.user,
      remotePath: left.folder,
      ...(left.port !== null ? { port: left.port } : {}),
      ...(left.runtime !== null ? { runtime: left.runtime as SshRuntime } : {}),
    },
    {
      host: ssh.host,
      username: ssh.user,
      remotePath: ssh.folder,
      port: ssh.port,
      ...(ssh.runtime ? { runtime: ssh.runtime as SshRuntime } : {}),
      ...(ssh.postCommand !== null ? { postCommand: ssh.postCommand } : {}),
    },
  )
}

/** The plan, from the configs as loaded (`configs`), the reader's data and the machines list. */
export function movePlan(configs: unknown, old: OldData, machines: MoveMachines): MovePlan {
  const candidates = machines.candidates(configs)
  const byConfig = new Map(candidates.map((c) => [c.configId, c]))
  const rows: MoveRow[] = []
  for (const m of machines.addMachines(configs)) {
    const base = { target: m.target, name: nameOf(m.target), configs: m.configs.map((c) => ({ ...c })) }
    if (m.did !== undefined) { rows.push({ ...base, state: 'added', did: m.did }); continue }
    const addable = m.configs.find((c) => byConfig.get(c.configId)?.addable === true)
    if (addable) { rows.push({ ...base, state: 'needsHelper', installConfig: addable.configId }); continue }
    const why = m.configs.map((c) => byConfig.get(c.configId)).find((c) => c?.whyCode !== undefined)
    rows.push({ ...base, state: 'refused', ...(why?.whyCode ? { code: why.whyCode } : {}), ...(why?.whyData !== undefined ? { data: why.whyData } : {}) })
  }
  // An address Add refuses outright: no addMachines entry, a row per target from Add's list.
  const refused = new Map<string, MoveRow>()
  for (const c of candidates) {
    if (c.whyCode !== 'target-refused') continue
    const row = refused.get(c.target) ?? { target: c.target, name: nameOf(c.target), configs: [], state: 'refused' as const, code: c.whyCode, ...(c.whyData !== undefined ? { data: c.whyData } : {}) }
    row.configs.push({ configId: c.configId, label: c.label })
    refused.set(c.target, row)
  }
  rows.push(...refused.values())
  // 2.1.3-beta.39: each machine's containers, under its row (a refused one has no machine to put them under).
  const entries = new Map(containerMap(old.configs, 0).machines.map((m) => [m.target, m.entries.map((e) => e.name)]))
  for (const r of rows) {
    const names = r.state === 'refused' ? undefined : entries.get(r.target)
    if (names && names.length > 0) r.containers = names
  }

  const byId = new Map(old.configs.map((c) => [c.id, c]))
  const left: MoveLeftRow[] = []
  let leftElsewhere = 0
  for (const e of old.leftRunning) {
    if (!e.old) continue
    const config = e.configId !== null ? byId.get(e.configId) : undefined
    if (!config?.ssh || !leftDestinationAgrees(e, config)) { leftElsewhere++; continue }
    const target = `${config.ssh.user}@${config.ssh.host}:${config.ssh.port}`
    left.push({ sessionId: e.sessionId, configId: config.id, target, name: nameOf(target), label: e.label })
  }
  const counts: MoveCounts = {
    machines: rows.length,
    configs: old.configs.filter((c) => c.where === 'ssh').length,
    leftRunning: left.length,
    leftElsewhere,
    skipped: old.skipped.configs + old.skipped.tabs + old.skipped.leftRunning,
    switch: old.switch,
  }
  return { rows, left, counts, due: rows.some((r) => r.state === 'needsHelper') || left.length > 0 }
}
