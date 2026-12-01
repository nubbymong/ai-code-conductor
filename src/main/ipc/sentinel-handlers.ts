import { ipcMain, BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import {
  initSentinel, reconcileOnUpdate, sentinelStartupCheck,
  getSentinelState, sentinelApply, sentinelRevert, sentinelSetStatus, sentinelRerun,
} from '../sentinel/index'

/**
 * Sentinel at main's start-up (spec 2026-06-11: an optional service; off means
 * no service, the dot hidden and nothing run). Its setting is read once, at
 * start: switching it on or off takes effect after a restart, so this runs
 * once.
 *
 * aicc_planning#480: the renderer asks for Sentinel's state at every start
 * (sentinelStore.hydrate), whether Sentinel is on or off. With no handler for
 * that channel, Electron logged "No handler registered for 'sentinel:getState'"
 * at every start with Sentinel off. So the read-only state channel is
 * registered on both paths and answers null while Sentinel is off; the
 * channels that act, and the push of state updates, exist only while it is on.
 */
export function startSentinel(enabled: boolean, resourcesDir: string): void {
  if (enabled) initSentinel(resourcesDir)
  registerSentinelHandlers(enabled)
  if (!enabled) return
  reconcileOnUpdate()
  void sentinelStartupCheck()
}

/** Each channel is registered once on either path: ipcMain.handle throws on a
 *  second handler for the same channel. */
export function registerSentinelHandlers(enabled: boolean): void {
  ipcMain.handle(IPC.SENTINEL_GET_STATE, () => (enabled ? getSentinelState()?.snapshot() ?? null : null))
  if (!enabled) return
  ipcMain.handle(IPC.SENTINEL_APPLY, (_e, findingId: string) => sentinelApply(String(findingId)))
  ipcMain.handle(IPC.SENTINEL_REVERT, (_e, findingId: string) => { sentinelRevert(String(findingId)) })
  ipcMain.handle(IPC.SENTINEL_SET_STATUS, (_e, findingId: string, status: string) => {
    if (status === 'dismissed' || status === 'muted') sentinelSetStatus(String(findingId), status)
  })
  ipcMain.handle(IPC.SENTINEL_RERUN, () => { void sentinelRerun() })
  getSentinelState()?.subscribe((snap) => {
    for (const w of BrowserWindow.getAllWindows()) {
      try { w.webContents.send(IPC.SENTINEL_STATE_UPDATE, snap) } catch { /* destroyed */ }
    }
  })
}
