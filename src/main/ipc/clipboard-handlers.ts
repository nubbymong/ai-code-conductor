/**
 * Clipboard reads for the terminal paste keybindings + the opt-in input
 * diagnostics stream. Lifted out of `index.ts` (2.1.1) as a pure move; called
 * from inside the once-guarded registerMainWindowIpc() block, never per window.
 */
import { ipcMain } from 'electron'
import { readClipboardImageWithRetry } from '../clipboard-image'
import { readClipboardTextWithRetry } from '../clipboard-text'
import { readClipboardImageFilePath, type PasteableImage } from '../clipboard-file'
import { noteTempPicture, picturesFolder, writeTempPicture } from '../pictures-sweep'
import { logInfo } from '../debug-logger'
import { IPC } from '../../shared/ipc-channels'

// Constrain to longest-edge max while preserving aspect ratio.
// Passing both width and height to nativeImage.resize() distorts non-square images.
const constrainToMaxDim = (img: Electron.NativeImage, maxDim: number) => {
  const size = img.getSize()
  if (size.width <= maxDim && size.height <= maxDim) return img
  if (size.width >= size.height) {
    return img.resize({ width: maxDim, quality: 'good' as const })
  }
  return img.resize({ height: maxDim, quality: 'good' as const })
}

export function registerClipboardHandlers(): void {
  // Clipboard TEXT read for the terminal paste keybinding (#145). Deliberately
  // main-process: navigator.clipboard.readText() requires the document to be
  // focused, which is exactly the condition that fails when an external tool
  // (dictation, snippet expander) takes focus and synthesizes Ctrl+V. Retried
  // for the same Windows delayed-render reason as the image path below.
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

  // No clipboard:saveImage channel since 2.1.3-beta.22 (ADR-032,
  // aicc_planning#459): the renderer asked for a saved picture's path only on
  // the path route behind the test switch, deleted with it. The old SSH
  // path's fetch request saves in main (saveClipboardImage, below, through
  // the paste module) and the renderer is handed the file's name only.
}

/**
 * The clipboard's picture saved as a JPEG in the shared screenshots folder
 * (a copied image FILE copied there when the clipboard holds no bitmap,
 * BUG-8), or why there is none: since 2.1.3-beta.21 (ADR-032 decision 9) the
 * old SSH path's save for its fetch request. Since 2.1.3-beta.32 (planning
 * #554, plan D21) the file carries the mark of a picture this build wrote,
 * is readable by this user only, and is on main's fetch list: it goes 60
 * seconds after the host fetch tool first fetches it, or 10 minutes after it
 * was written (../pictures-sweep.ts).
 */
export async function saveClipboardImage(): Promise<PasteableImage> {
  const screenshotsDir = picturesFolder()
  // Retry the read so the FIRST Alt+V after copying an image reliably detects
  // it -- Windows' delayed-render clipboard can return empty on the first read
  // after the window gains focus, which was the "no image detected" miss.
  const img = await readClipboardImageWithRetry()
  if (img) {
    // [perf] resize + JPEG encode is the suspected clipboard-paste freeze; time it
    // with the source dimensions, since cost scales with input size.
    const __t0 = Date.now()
    const resized = constrainToMaxDim(img, 1920)
    const jpeg = resized.toJPEG(85)
    const __dt = Date.now() - __t0
    if (__dt > 150) {
      const s = img.getSize()
      logInfo(`[perf] clipboard-image resize+encode took ${__dt}ms (${s.width}x${s.height})`)
    }
    try {
      return { path: writeTempPicture('clipboard', jpeg, '.jpg', screenshotsDir) }
    } catch {
      return { error: 'no-image' }
    }
  }
  // No bitmap on the clipboard: fall back to a copied image FILE (BUG-8),
  // copied there under a marked name and put on the same list.
  const copied = await readClipboardImageFilePath(screenshotsDir)
  if ('path' in copied) noteTempPicture(copied.path)
  return copied
}
