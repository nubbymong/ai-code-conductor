/**
 * What the upgrade migration's two doors carry (2.1.3-beta.38): the pages
 * after an update read the plan and record that they were passed. Machines are
 * added through the Machines page's own PREPARE and ADD, never these.
 */
import type { MachineReasonCode } from '../machine-reason-words'

export interface UpgradeMoveRow {
  /** `user@host:port`. */
  target: string
  /** `user@host`, the row's name. */
  name: string
  configs: Array<{ configId: string; label: string }>
  state: 'needsHelper' | 'added' | 'refused'
  /** The config whose PREPARE the row's Install presses. */
  installConfig?: string
  code?: MachineReasonCode
  data?: string
  did?: string
  /** 2.1.3-beta.39: the containers its configs name, one line each under the row. Absent: none. */
  containers?: string[]
}

export interface UpgradeMoveLeft {
  sessionId: string
  configId: string
  target: string
  name: string
  label: string
}

export interface UpgradeMovePlan {
  due: boolean
  rows: UpgradeMoveRow[]
  left: UpgradeMoveLeft[]
}

export type UpgradeMoveRequest = { kind: 'pass'; notReached: string[] }

export type UpgradeMoveResult =
  | { kind: 'passed'; ok: boolean }
  /** Refused at the door: not the app window, or not a request of this shape. */
  | { kind: 'refused' }

/** Most rows the pass carries (one per machine target). */
export const UPGRADE_MOVE_TARGETS_MAX = 500
const TARGET_RE = /^[^\s@]{1,64}@[^\s@]{1,253}:\d{1,5}$/

/** The doors' schema check: a request of exactly that shape, or null. */
export function upgradeMoveRequestOf(v: unknown): UpgradeMoveRequest | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const keys = Object.keys(o).sort().join(',')
  if (o.kind === 'pass' && keys === 'kind,notReached' && Array.isArray(o.notReached) && o.notReached.length <= UPGRADE_MOVE_TARGETS_MAX
    && o.notReached.every((t) => typeof t === 'string' && TARGET_RE.test(t))) {
    return { kind: 'pass', notReached: [...o.notReached as string[]] }
  }
  return null
}
