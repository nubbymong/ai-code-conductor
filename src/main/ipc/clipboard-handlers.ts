/**
 * Clipboard reads for the terminal paste keybindings + the opt-in input
 * diagnostics stream. Lifted out of `index.ts` (2.1.1) as a pure move; called
 * from inside the once-guarded registerMainWindowIpc() block, never per window.
 */
import { clipboard, ipcMain, type BrowserWindow } from 'electron'
import { readClipboardTextWithRetry } from '../clipboard-text'
import { logInfo } from '../debug-logger'
import { IPC } from '../../shared/ipc-channels'
import { isProgramCopyText } from '../../shared/program-clipboard'
import { appWindowSender } from './trusted-sender'

export function registerClipboardHandlers(getWindow: () => BrowserWindow | null): void {
  const fromApp = appWindowSender(getWindow)
  // #854 (ADR-069): a program's copy, taken by the window's rule. For the app's
  // own window alone, the text's shape checked again, and none of it logged.
  ipcMain.handle(IPC.CLIPBOARD_WRITE_PROGRAM_COPY, (e, text: unknown): boolean => {
    if (!fromApp(e) || !isProgramCopyText(text)) return false
    clipboard.writeText(text)
    return true
  })

  // Clipboard TEXT read for the terminal paste keybinding (#145). Deliberately
  // main-process: navigator.clipboard.readText() requires the document to be
  // focused, which is exactly the condition that fails when an external tool
  // (dictation, snippet expander) takes focus and synthesizes Ctrl+V. Retried
  // for the same Windows delayed-render reason as the image reads (paste/).
  ipcMain.handle(IPC.CLIPBOARD_READ_TEXT, async (): Promise<string> => {
    return readClipboardTextWithRetry()
  })

  // Input diagnostics (#145). Opt-in via CCC_INPUT_DEBUG=1 so it costs nothing
  // normally: the renderer asks once and only then attaches listeners. Lines land
  // in the debug log (<dataDir>/debug/app.log) prefixed [input-diag].
  // `on`, not `handle` — this is a fire-and-forget stream; a round trip per
  // keystroke would itself perturb what we are trying to measure.
  ipcMain.handle(IPC.DEBUG_INPUT_ENABLED, () => process.env.CCC_INPUT_DEBUG === '1')
  ipcMain.on(IPC.DEBUG_LOG_INPUT, (_e, line: string) => {
    if (process.env.CCC_INPUT_DEBUG !== '1') return
    logInfo(`[input-diag] ${String(line).slice(0, 400)}`)
  })

  // No clipboard:saveImage channel since 2.1.3-beta.22 (ADR-032):
  // the renderer asked for a saved picture's path only on
  // the path route behind the test switch, deleted with it. The old SSH
  // path's fetch request (2.1.3-beta.40: gone) was the last picture main saved.
}
