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
 *
 * 2.1.3-beta.39 (containers under machines): the containers pass. The
 * containers the old configs name (shared/upgrade/container-map.ts) are
 * written onto the records of the machines ALREADY added, as entries: at the
 * first start with no mark, and once at the next start of a computer whose
 * mark is beta.38's (it has no `containers` flag; the pass writes it). A
 * machine added through the page or later gets its entries as its record is
 * made (machines.ts). The pass writes the machines' own records and nothing
 * else: no ssh, no exec, nothing placed or started in a container, and a
 * running session is left as it is. An entry a record has is never written
 * over.
 */
import type { ContainerEntry } from '../../shared/container-entries'
import { containerMap } from '../../shared/upgrade/container-map'
import { readOldData, type OldConfig, type OldData } from '../../shared/upgrade/old-data'
import { movePlan, type MoveLeftRow, type MoveMachines, type MovePlan, type MoveRow } from './move-plan'
import { moveCountsLine, moveRecordOf, moveRecordRead, moveRecordText, moveStartOf, type MoveRecord, type MoveStart } from './move-record'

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
  machines(): (MoveMachines & {
    findByTarget(t: { host: string; port: number; username: string }): { did: string } | undefined
    /** Entries added to a machine's record, those whose names it lacks: how many, and whether the queued write landed. */
    addContainers(did: string, entries: readonly ContainerEntry[]): { added: number; saved: Promise<boolean> }
  }) | null
  mark: { present(): boolean; read(): string | null; write(text: string): boolean }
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
  let mapLogged = false
  /**
   * The containers pass over `old`: each entry the configs name, onto the
   * record of its machine where that machine is added (findByTarget). Records
   * only: nothing reaches a machine. One counts line (never a name, a host or
   * an id) when it wrote any; the map's own lines once a run.
   */
  type Machines = NonNullable<ReturnType<MoveEngineDeps['machines']>>
  /** Whether the machine at `target` is on the list now. */
  const addedOn = (machines: Machines) => (target: string): boolean => {
    const t = targetOf(target)
    return t !== null && machines.findByTarget(t) !== undefined
  }
  /**
   * The records writes the pass has queued and not seen land: null where none is outstanding. The mark says
   * "the pass ran" (its containers flag) only once they have landed: the entries are queued, not written, when
   * the pass returns, and a write that fails (a full disk, a refused rename) loses them, so a flag written
   * before it would stop the pass ever running again.
   */
  let outstanding: Promise<boolean> | null = null
  const track = (saved: Promise<boolean>): void => {
    const all: Promise<boolean> = outstanding ? Promise.all([outstanding, saved]).then(([a, b]) => a && b) : saved
    outstanding = all
    void all.then(() => { if (outstanding === all) outstanding = null })
  }
  /** The mark: written as `rec` says where no write is outstanding; else without the flag now, and with it once they have landed. */
  const markWritten = (rec: MoveRecord): boolean => {
    const waiting = outstanding
    if (!waiting || rec.containers !== true) return deps.mark.write(moveRecordText(rec))
    const open: MoveRecord = { ...rec }
    delete open.containers
    const ok = deps.mark.write(moveRecordText(open))
    void waiting.then((landed) => {
      if (!landed) { deps.log('[upgrade] container entries were not written; the containers pass runs again at the next start'); return }
      const now = moveRecordRead(deps.mark.read())
      if (now && now.containers !== true && !deps.mark.write(moveRecordText({ ...now, containers: true }))) deps.log('[upgrade] the mark could not be written; the containers pass runs again at the next start')
    })
    return ok
  }
  const containersPass = (old: OldData, machines: Machines): void => {
    const map = containerMap(old.configs, deps.now())
    if (!mapLogged) { mapLogged = true; for (const line of map.log) deps.log(line) }
    let written = 0
    let touched = 0
    for (const m of map.machines) {
      const t = targetOf(m.target)
      const rec = t ? machines.findByTarget(t) : undefined
      if (!rec) continue
      const r = machines.addContainers(rec.did, m.entries)
      if (r.added > 0) { written += r.added; touched++; track(r.saved) }
    }
    if (written > 0) deps.log(`[upgrade] containers: entries written ${written}, machines ${touched}`)
  }
  const read = (): { start: MoveStart; plan: MovePlan | null; files: MoveFiles; old: OldData | null; machines: Machines | null } => {
    const files = deps.files()
    const machines = deps.machines()
    const present = deps.mark.present()
    const old = files.read && machines ? readOldData(files) : null
    const plan = old && machines ? movePlan(files.configs, old, machines) : null
    return { start: moveStartOf(present, files.read, plan), plan, files, old, machines }
  }
  return {
    plan() {
      if (deps.mark.present()) {
        // A mark of beta.38 has no containers flag: the pass runs once, silently, and the flag is written
        // into that mark. A mark that does not read is left as it is; the pass is no harm run again.
        const rec = moveRecordRead(deps.mark.read())
        if (rec?.containers === true) return NOT_DUE
        const files = deps.files()
        const machines = deps.machines()
        if (!files.read || !machines) return NOT_DUE
        containersPass(readOldData(files), machines)
        if (rec && !markWritten({ ...rec, containers: true })) deps.log('[upgrade] the mark could not be written; the containers pass runs again at the next start')
        return NOT_DUE
      }
      const { start, plan, old, machines } = read()
      // Nothing is asked of a machine already added, and its containers are written now.
      if (plan && old && machines) containersPass(old, machines)
      if (!logged) {
        logged = true
        deps.log(plan ? moveCountsLine(plan.counts, start) : '[upgrade] old configs: not read; nothing done')
      }
      if (start === 'mark' && plan && machines) {
        if (!markWritten(moveRecordOf(plan, addedOn(machines), [], deps.version(), deps.now(), false))) deps.log('[upgrade] the mark could not be written; asked again at the next start')
        return NOT_DUE
      }
      return start === 'ask' && plan ? { due: true, rows: plan.rows, left: plan.left } : NOT_DUE
    },
    pass(notReached) {
      if (deps.mark.present()) return true
      const { plan, files, old, machines } = read()
      if (!plan || !old || !files.read || !machines) return false
      containersPass(old, machines)
      const ok = markWritten(moveRecordOf(plan, addedOn(machines), notReached, deps.version(), deps.now(), true))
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
