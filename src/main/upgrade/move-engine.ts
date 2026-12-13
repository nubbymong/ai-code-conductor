/**
 * The upgrade migration's engine (2.1.3-beta.38), once only: reads the old
 * data (shared/upgrade/old-data.ts), plans (./move-plan.ts) and keeps the
 * mark (./move-record.ts). The doors (ipc/upgrade-move-handlers.ts) are its
 * only callers; machines are added through the Machines page's own
 * PREPARE and ADD, never here.
 *
 * - `plan()`: what the page shows, and whether it is due. While the mark is
 *   absent it logs the one counts line (once a run); with nothing to ask
 *   it writes the mark silently; with configs that did not read it does
 *   nothing and writes no mark.
 * - `pass(notReached)`: the page was passed (Continue, or its last page's
 *   Next): the mark, each row's answer as the machines list reads now.
 * - `leftRow(sessionId)`: a session the plan offers to end, and its config.
 */
import { readOldData, type OldConfig } from '../../shared/upgrade/old-data'
import { movePlan, type MoveLeftRow, type MoveMachines, type MovePlan, type MoveRow } from './move-plan'
import { moveCountsLine, moveRecordOf, moveRecordText, moveStartOf, type MoveStart } from './move-record'

/** The files as main reads them: each value as parsed; `read` false when configs.json did not read. */
export interface MoveFiles {
  configs: unknown
  sessionState: unknown
  settings: unknown
  read: boolean
}

export interface MoveEngineDeps {
  files(): MoveFiles
  /** The machines list; null when this run has none. */
  machines(): (MoveMachines & { findByTarget(t: { host: string; port: number; username: string }): unknown }) | null
  mark: { present(): boolean; write(text: string): boolean }
  version: () => string
  now(): number
  log(line: string): void
}

/** What the page is given. */
export interface MovePlanAnswer {
  due: boolean
  rows: MoveRow[]
  left: MoveLeftRow[]
}

export interface MoveEngine {
  plan(): MovePlanAnswer
  pass(notReached: readonly string[]): boolean
  leftRow(sessionId: string): { row: MoveLeftRow; config: OldConfig; left: ReturnType<typeof readOldData>['leftRunning'][number] } | null
}

const NOT_DUE: MovePlanAnswer = { due: false, rows: [], left: [] }

function targetOf(target: string): { host: string; port: number; username: string } | null {
  const m = /^(.+)@(.+):(\d+)$/.exec(target)
  return m ? { username: m[1], host: m[2], port: Number(m[3]) } : null
}

export function moveEngine(deps: MoveEngineDeps): MoveEngine {
  let logged = false
  const read = (): { start: MoveStart; plan: MovePlan | null; files: MoveFiles } => {
    const files = deps.files()
    const machines = deps.machines()
    const present = deps.mark.present()
    const plan = files.read && machines ? movePlan(files.configs, readOldData(files), machines) : null
    return { start: moveStartOf(present, files.read, plan), plan, files }
  }
  return {
    plan() {
      if (deps.mark.present()) return NOT_DUE
      const { start, plan } = read()
      if (!logged) {
        logged = true
        deps.log(plan ? moveCountsLine(plan.counts, start) : '[upgrade] old configs: not read; nothing done')
      }
      if (start === 'mark' && plan) {
        if (!deps.mark.write(moveRecordText(moveRecordOf(plan, () => false, [], deps.version(), deps.now(), false)))) deps.log('[upgrade] the mark could not be written; asked again at the next start')
        return NOT_DUE
      }
      return start === 'ask' && plan ? { due: true, rows: plan.rows, left: plan.left } : NOT_DUE
    },
    pass(notReached) {
      if (deps.mark.present()) return true
      const { plan, files } = read()
      const machines = deps.machines()
      if (!plan || !files.read || !machines) return false
      const added = (target: string) => { const t = targetOf(target); return t !== null && machines.findByTarget(t) !== undefined }
      const ok = deps.mark.write(moveRecordText(moveRecordOf(plan, added, notReached, deps.version(), deps.now(), true)))
      if (!ok) deps.log('[upgrade] the mark could not be written; asked again at the next start')
      return ok
    },
    leftRow(sessionId) {
      if (deps.mark.present()) return null
      const { plan, files } = read()
      const row = plan?.left.find((l) => l.sessionId === sessionId)
      if (!row) return null
      const old = readOldData(files)
      const config = old.configs.find((c) => c.id === row.configId)
      const left = old.leftRunning.find((l) => l.sessionId === sessionId && l.old)
      return config && left ? { row, config, left } : null
    },
  }
}
