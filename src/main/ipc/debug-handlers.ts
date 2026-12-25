import { ipcMain, shell } from 'electron'
import type { BrowserWindow } from 'electron'
import { getLogDir, logInfo } from '../debug-logger'
import { noteWindowMark } from '../log-marks'
import { IPC } from '../../shared/ipc-channels'
import { appWindowSender } from './trusted-sender'
import { listAccountLogFolders, openAccountLogFolder, realAccountFileFs } from '../account-folders'
import type { AccountFoldersSource, LogFolderDeps } from '../account-folders'

/** Settings, App log, "Open logs folder": the folder app.log is in. Answers only the app's own window,
 *  its main frame, and takes no argument: main names the folder. And log:mark (#849): what only the window
 *  knows for the minute line, from the same window alone; log-marks.ts checks the rest. */
export function registerDebugHandlers(getWindow: () => BrowserWindow | null): void {
  const trusted = appWindowSender(getWindow)
  ipcMain.handle(IPC.DEBUG_OPEN_FOLDER, async (e) => {
    if (!trusted(e)) throw new Error('That request was not accepted.')
    const dir = getLogDir()
    shell.openPath(dir)
    return dir
  })
  ipcMain.on(IPC.LOG_MARK, (e, kind: unknown, detail: unknown) => { if (trusted(e)) noteWindowMark(kind, detail) })
}

/**
 * WP2 PR 4, P4.4 (row 56): each provider account's own log folders, under
 * the button above. Two channels keyed by account id and folder KIND; main
 * resolves the folder from `accounts` (asked afresh per request) and never
 * takes a path from the renderer. Both answer only the app's own window, its
 * main frame, checked before any argument is read; what a folder must pass
 * before the shell sees it, and which folder is opened and which only
 * revealed, is account-folders.ts's. `deps`: test seams.
 */
export function registerAccountLogFolderHandlers(
  getWindow: () => BrowserWindow | null,
  accounts: AccountFoldersSource,
  deps: Partial<LogFolderDeps> = {},
): void {
  const trusted = appWindowSender(getWindow)
  const d: LogFolderDeps = {
    fs: deps.fs ?? realAccountFileFs,
    openPath: deps.openPath ?? ((p) => shell.openPath(p)),
    showItemInFolder: deps.showItemInFolder ?? ((p) => shell.showItemInFolder(p)),
    platform: deps.platform ?? process.platform,
    log: deps.log ?? ((m) => logInfo(m)),
  }
  ipcMain.handle(IPC.DEBUG_ACCOUNT_LOG_FOLDERS, async (e) => {
    if (!trusted(e)) throw new Error('That request was not accepted.')
    try { return await listAccountLogFolders(accounts, d) } catch { return [] }
  })
  ipcMain.handle(IPC.DEBUG_OPEN_ACCOUNT_LOG_FOLDER, async (e, input: unknown) => {
    if (!trusted(e)) throw new Error('That request was not accepted.')
    try { return await openAccountLogFolder(input, accounts, d) } catch { return { ok: false, code: 'refused' } }
  })
}
