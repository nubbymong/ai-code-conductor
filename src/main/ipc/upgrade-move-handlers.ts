/**
 * The upgrade migration's doors (2.1.3-beta.38): two channels, from the app
 * window only, each request schema-checked.
 *
 * - UPGRADE_MOVE_PLAN: the update flow's machines page, read with the
 *   config load before the flow fixes its pages. While the mark is absent
 *   main logs its one counts line; with nothing to ask it writes the mark.
 * - UPGRADE_MOVE_ANSWER: the page passed (each row's answer becomes the
 *   mark), or the End of a session an older build left under tmux (the
 *   user's press; the ender runs through the session helper path's ssh).
 *
 * Machines are added only through the Machines page's existing PREPARE and
 * ADD (remote-machines-handlers.ts), whose consent this page shows as the
 * Add panel shows it. Registered from registerRemoteMachinesHandlers, which
 * owns the machines list and its ssh runner.
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { IPC } from '../../shared/ipc-channels'
import { reasonDataText } from '../../shared/machine-reason-words'
import { upgradeMoveRequestOf, type UpgradeMovePlan, type UpgradeMoveResult } from '../../shared/upgrade/move-types'
import { readConfigChecked } from '../config-manager'
import type { RemoteMachines } from '../remote-helper/machines'
import { newNonce, type SshRunner } from '../remote-helper/ssh-exec'
import { endLeftTmux } from '../upgrade/end-left-tmux'
import { moveEngine, type MoveFiles } from '../upgrade/move-engine'
import { MOVE_RECORD_FILE } from '../upgrade/move-record'

export interface UpgradeMoveDeps {
  trusted: (event: IpcMainInvokeEvent) => boolean
  machines: () => RemoteMachines | null
  runner: SshRunner
  /** remote-machines.json's path; the mark is written beside it. */
  recordsFile: string
  /** The app version, read when the mark is written. */
  version: () => string
  log: (line: string) => void
  /** The old files as main reads them (default: the config store, read only, nothing moved aside). */
  files?: () => MoveFiles
}

/** The mark's path, beside remote-machines.json. */
export function moveRecordPath(recordsFile: string): string {
  return join(dirname(recordsFile), MOVE_RECORD_FILE)
}

/** The config store's three files, read only: an unparseable file is not moved aside here. */
export function storeFiles(): MoveFiles {
  const configs = readConfigChecked('configs', { quarantineUnparseable: false })
  const read = configs.outcome === 'ok' || configs.outcome === 'absent'
  return {
    configs: configs.value ?? [],
    sessionState: readConfigChecked('sessionState', { quarantineUnparseable: false }).value,
    settings: readConfigChecked('settings', { quarantineUnparseable: false, kept: true }).value,
    read,
  }
}

/** The mark's text; null when it cannot be read (it is then left as it is). */
function readMark(file: string): string | null {
  try { return readFileSync(file, 'utf8') } catch { return null }
}

/** Written whole or not at all (a new file, then a rename over the old). */
function writeWhole(file: string, text: string): boolean {
  try {
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

const NOT_DUE: UpgradeMovePlan = { due: false, rows: [], left: [] }

export function registerUpgradeMoveHandlers(deps: UpgradeMoveDeps): void {
  const markFile = moveRecordPath(deps.recordsFile)
  const engine = moveEngine({
    files: deps.files ?? storeFiles,
    machines: deps.machines,
    mark: { present: () => existsSync(markFile), read: () => readMark(markFile), write: (text) => writeWhole(markFile, text) },
    version: deps.version,
    now: () => Date.now(),
    log: deps.log,
  })

  ipcMain.handle(IPC.UPGRADE_MOVE_PLAN, (event): UpgradeMovePlan => {
    if (!deps.trusted(event)) { deps.log('[upgrade] plan refused: not the app window'); return NOT_DUE }
    try { return engine.plan() } catch (err) {
      deps.log(`[upgrade] the plan was not read (${(err as Error).message}); nothing done`)
      return NOT_DUE
    }
  })

  ipcMain.handle(IPC.UPGRADE_MOVE_ANSWER, async (event, req: unknown): Promise<UpgradeMoveResult> => {
    if (!deps.trusted(event)) { deps.log('[upgrade] answer refused: not the app window'); return { kind: 'refused' } }
    const r = upgradeMoveRequestOf(req)
    if (!r) return { kind: 'refused' }
    try {
      if (r.kind === 'pass') return { kind: 'passed', ok: engine.pass(r.notReached) }
      const found = engine.leftRow(r.sessionId)
      const m = deps.machines()
      if (!found || !m) return { kind: 'moved' }
      const ssh = found.config.ssh!
      const windows = ssh.system === 'windows' || m.findByTarget({ host: ssh.host, port: ssh.port, username: ssh.user })?.flavour === 'windows'
      const out = await endLeftTmux({ runner: deps.runner, nonce: newNonce }, found.left, found.config, windows)
      deps.log(`[upgrade] a session left under tmux: End ${out.kind}`)
      return out.kind === 'notReached' ? { kind: 'notReached', why: reasonDataText(out.why) } : out
    } catch (err) {
      deps.log(`[upgrade] the answer failed (${(err as Error).message})`)
      return { kind: 'refused' }
    }
  })
}
