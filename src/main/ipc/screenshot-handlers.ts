import { ipcMain, BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  captureRectangle,
  captureWindow,
  listWindows,
  keepNewSnapPicture,
  keepSnapForPaste,
} from '../screenshot-capture'
import { readConfig } from '../config-manager'
import { snapEngineFor } from '../../shared/snap-engine'
import { snapOnWindows } from '../snap/windows-engine'
import type { SnapPasteAnswer } from '../../shared/clipboard-paste'
import type { PicturesClearResult, PicturesSummaryAnswer } from '../../shared/pictures'
import { IPC } from '../../shared/ipc-channels'
import { clearPictures, summarizePictures } from '../pictures-sweep'
import { appWindowSender } from './trusted-sender'

const sourceIdSchema = z.string().min(1).max(500)
const sessionIdSchema = z.string().min(1).max(200)

/** The Snap choice the user saved (Settings, Custom Commands, Snap), read at
 *  each press so a change needs no restart. Undefined when none is saved. */
function savedSnapChoice(): unknown {
  try {
    return readConfig<{ snapEngineWindows?: unknown }>('magicButtons')?.snapEngineWindows
  } catch {
    return undefined
  }
}

/**
 * ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.5): what a kept Snap picture's
 * capture answers: a one-shot token for the picture main keeps, never a path
 * (`snapToken`), bound to the session the capture named. The renderer hands
 * the token to the paste module on the paste channel (paste:imageKey, chord
 * 'snap'), which takes the picture by it for that session only, writes the
 * picture to the clipboard and presses the CLI's own paste key. So the
 * capture ends, and the Snap button is usable again, while the paste runs.
 * (The path route's answer, the saved file and the session's image line
 * behind the test switch, was deleted in 2.1.3-beta.22: aicc_planning#459.
 * Since 2.1.3-beta.32, planning #554, the picture is kept in memory only.)
 */
export interface SnapPaste {
  /** A token for the picture kept under `key`, bound to the session the
   *  capture named (screenshot-capture keepSnapForPaste). */
  keep(key: string, sessionId: string): string
}

/** The real hand-off. */
const realSnapPaste: SnapPaste = {
  keep: (key, sessionId) => keepSnapForPaste(key, sessionId),
}

/** 2.1.3-beta.32 (plan D17, D18; planning #554): what the Settings line's two
 *  calls read and do, a test's fakes or the real folder. */
export interface PicturesCalls {
  summary(): Promise<PicturesSummaryAnswer>
  clear(): Promise<PicturesClearResult>
}

const realPicturesCalls: PicturesCalls = {
  summary: () => summarizePictures(),
  clear: () => clearPictures(),
}

/** `platform`, `snapPaste` and `pictures` are parameters for tests; the app
 *  passes none. Since 2.1.3-beta.21 (ADR-032) each capture names the session
 *  it is for; a capture that names none is not made. */
export function registerScreenshotHandlers(getWindow: () => BrowserWindow | null, platform: string = process.platform, snapPaste: SnapPaste = realSnapPaste, pictures: PicturesCalls = realPicturesCalls): void {
  /** A kept picture's answer: its token, bound to the capture's session. */
  const handOff = async (key: string | null, sessionId: string): Promise<SnapPasteAnswer | null> => {
    if (typeof key !== 'string' || !key) return null
    return { snapToken: snapPaste.keep(key, sessionId) }
  }

  ipcMain.handle('screenshot:captureRectangle', async (_event, sessionId: unknown) => {
    const win = getWindow()
    if (!win) return null
    if (!sessionIdSchema.safeParse(sessionId).success) return null
    // On Windows the new Snap, unless Previous is chosen: it runs first and
    // hands any press it cannot do to the previous one (ADR-030 S8 steps 2
    // and 3); elsewhere the previous.
    const useNew = snapEngineFor(platform, savedSnapChoice()) === 'new'
    const answer = await captureRectangle(win, undefined, useNew ? () => snapOnWindows(keepNewSnapPicture) : undefined)
    if (typeof answer !== 'string') return answer
    return handOff(answer, sessionId as string)
  })

  ipcMain.handle('screenshot:captureWindow', async (_event, sourceId: string, sessionId: unknown) => {
    try {
      sourceIdSchema.parse(sourceId)
      sessionIdSchema.parse(sessionId)
    } catch (err) {
      throw new Error(`Invalid parameters: ${err instanceof Error ? err.message : String(err)}`)
    }
    return handOff(await captureWindow(sourceId), sessionId as string)
  })

  ipcMain.handle('screenshot:listWindows', async () => {
    return listWindows(getWindow())
  })

  // 2.1.3-beta.32 (plan D17, D18; planning #554): the pictures an earlier
  // build kept, for the one Settings line. The app's own window only (its
  // main frame); neither call takes an argument, and Clear removes only the
  // app's pictures (the three name prefixes) directly in that one folder.
  // (The renderer's start-up clean-up channel is gone: the sweep runs in
  // main, src/main/pictures-sweep.ts.)
  const fromApp = appWindowSender(getWindow)
  // Both read or remove up to thousands of files, so both are asynchronous:
  // main answers every window's input while they run.
  ipcMain.handle(IPC.PICTURES_SUMMARY, async (e): Promise<PicturesSummaryAnswer> => {
    if (!fromApp(e)) return { ok: false, why: 'not the app window' }
    return pictures.summary()
  })
  ipcMain.handle(IPC.PICTURES_CLEAR, async (e): Promise<PicturesClearResult> => {
    if (!fromApp(e)) return { ok: false, why: 'not the app window' }
    return pictures.clear()
  })
}
