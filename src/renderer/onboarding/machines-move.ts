/**
 * The update flow's machines page, as data (2.1.3-beta.38, the upgrade
 * migration): each row's state, its words and actions from the closed maps
 * (shared/upgrade-move-words.ts), what Install all asks and in which order,
 * and what Continue records. Pure: the page (MachinesMoveStep.tsx) draws
 * it and presses the doors.
 */
import type { MachineReasonCode } from '../../shared/machine-reason-words'
import { containerRowText } from '../../shared/container-rows'
import type { RemoteConsentAsk } from '../../shared/remote-machines'
import type { UpgradeMoveLeft, UpgradeMovePlan, UpgradeMoveRow } from '../../shared/upgrade/move-types'
import { MOVE_ACTION_WORDS, MOVE_LEFT_STATES, MOVE_ROW_STATES, refusedState, type MoveAction, type MoveLeftState, type MoveRowState } from '../../shared/upgrade-move-words'

export interface MoveRowView {
  row: UpgradeMoveRow
  state: MoveRowState
  /** The consent asked now (PREPARE's answer), shown as the Add panel shows it. */
  ask?: RemoteConsentAsk
  /** Why the last Install did not add it: a code's line, else data. */
  reason?: { code?: MachineReasonCode; data?: string }
}

export interface MoveLeftView {
  left: UpgradeMoveLeft
  state: MoveLeftState
  /** Needs sudo: the command to run there, as data. */
  command?: string
  /** Not reachable: ssh's reason, as data. */
  why?: string
}

export function initialRows(plan: UpgradeMovePlan): MoveRowView[] {
  return plan.rows.map((row) => ({ row, state: row.state === 'added' ? 'added' : row.state === 'refused' ? 'refused' : 'needsHelper' }))
}

export function initialLeft(plan: UpgradeMovePlan): MoveLeftView[] {
  return plan.left.map((left) => ({ left, state: 'underTmux' }))
}

/** A row's state words and its actions' words. */
export function rowWords(v: MoveRowView): { state: string; actions: Array<{ action: MoveAction; word: string }> } {
  if (v.state === 'refused') return { state: refusedState(v.row.code), actions: [] }
  const s = MOVE_ROW_STATES[v.state]
  return { state: s.state, actions: s.actions.map((action) => ({ action, word: MOVE_ACTION_WORDS[action] })) }
}

export function leftWords(v: MoveLeftView): { state: string; actions: Array<{ action: MoveAction; word: string }> } {
  const s = MOVE_LEFT_STATES[v.state]
  return { state: s.state, actions: s.actions.map((action) => ({ action, word: MOVE_ACTION_WORDS[action] })) }
}

/** The rows Install all asks, in the page's order: each that offers Install or Retry. */
export function installAllTargets(rows: readonly MoveRowView[]): string[] {
  return rows.filter((v) => v.state === 'needsHelper' || v.state === 'notReached').map((v) => v.row.target)
}

/** What Continue records as not reached (every other unanswered row is skipped by main). */
export function notReachedTargets(rows: readonly MoveRowView[]): string[] {
  return rows.filter((v) => v.state === 'notReached').map((v) => v.row.target)
}

/** One row changed. */
export function withRow(rows: readonly MoveRowView[], target: string, change: Partial<MoveRowView>): MoveRowView[] {
  return rows.map((v) => {
    if (v.row.target !== target) return v
    const next: MoveRowView = { ...v, ...change }
    if (!('ask' in change)) delete next.ask
    if (!('reason' in change)) delete next.reason
    return next
  })
}

export function withLeft(left: readonly MoveLeftView[], sessionId: string, change: Partial<MoveLeftView>): MoveLeftView[] {
  return left.map((v) => (v.left.sessionId === sessionId ? { left: v.left, state: change.state ?? v.state, ...(change.command !== undefined ? { command: change.command } : {}), ...(change.why !== undefined ? { why: change.why } : {}) } : v))
}

/** A row's configs, as its quiet second part. */
export function configsText(row: UpgradeMoveRow): string {
  return row.configs.map((c) => c.label).join(', ')
}

/** 2.1.3-beta.39 (containers under machines): a row's container lines, one each, as the row's name and the container's. */
export function containerLines(row: UpgradeMoveRow): string[] {
  return (row.containers ?? []).map((c) => containerRowText(row.name, c))
}

/** Whether a label is a state (no full stop) and an action one to three words: the page's rule for every word it shows. */
export function isStateWords(s: string): boolean {
  return s.length > 0 && !/[.!?]$/.test(s) && s.split(/\s+/).length <= 3
}
export function isActionWords(s: string): boolean {
  const n = s.trim().split(/\s+/).length
  return n >= 1 && n <= 3 && !/[.!?]$/.test(s)
}
