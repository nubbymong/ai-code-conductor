import { ipcMain, BrowserWindow, type WebContents } from 'electron'
import { startGlobalVision, stopGlobalVision, getGlobalVisionStatus, launchBrowser, tryReconnectGlobalVision, resetVisionRelaunchBreaker, isGlobalVisionRunning } from '../vision-manager'
import { createReadFailureLatch, loadConfigLatched, saveConfigLatched } from '../persist-latch'
import { isPackagedApp } from '../update-watcher'
import { resolveCdpPort } from '../../shared/cdp-ports'
import { logInfo } from '../debug-logger'
import { readConductorToolSwitches, visionBrowserOffReasonOf } from '../conductor-tools-switch'
import { noteVisionStoppedByUser, noteVisionStartedByUser, noteVisionSessionsAtWork } from '../vision-switch'
import { appWindowSender } from './trusted-sender'
import { IPC } from '../../shared/ipc-channels'
import type { GlobalVisionConfig } from '../../shared/types'

/**
 * #371. `vision:getConfig` answering null for a read FAILURE is what makes this
 * one dangerous: the settings form renders its defaults for "not configured
 * yet", the user touches one control, and `vision:saveConfig` writes those
 * defaults over the config it never read. The old handler then returned
 * `{ ok: true }` unconditionally — it discarded `writeConfig`'s boolean — so a
 * failed save was reported to the user as a successful one either way.
 */
const visionLatch = createReadFailureLatch('vision-config')

/** Test seam — the latch is module state and outlives a test file otherwise. */
export function _resetVisionLatchForTest(): void {
  visionLatch.reset()
}

/** The refusal of a start or a launch while Vision's browser is not wanted
 *  (2.1.3-beta.39: the master on and Vision not saved off, by the checked read
 *  of the saved settings), with its reason; null while it is wanted. Both doors
 *  to the browser are held by it: vision:start starts the manager whose first
 *  failed heartbeat relaunches the browser, vision:launch launches it. */
function refusedWhileOff(what: string): { ok: false; error: string } | null {
  const why = visionBrowserOffReasonOf(readConductorToolSwitches())
  if (why === null) return null
  logInfo(`[vision] ${what} refused: ${why}`)
  return { ok: false, error: why }
}

/** The most ids one list of the sessions at work may carry, and the longest id: a session id is short (a random hex). */
const AT_WORK_MAX_IDS = 500
const AT_WORK_MAX_ID_LENGTH = 200

/** The list the window sent, as main takes it: strings only, none empty or overlong, and no more than a window holds. */
export function sessionIdList(ids: unknown): string[] {
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= AT_WORK_MAX_ID_LENGTH).slice(0, AT_WORK_MAX_IDS)
}

export function registerVisionHandlers(getWindow: () => BrowserWindow | null): void {
  // 2.1.3-beta.42 (#787): the sessions the window draws working (the session
  // list's own working mark, local and remote alike; renderer/lib/sessionsAtWork.ts),
  // sent when that list changes. A page one of them holds keeps Vision's browser
  // (vision-switch.ts). The app window's own frame only; when that window is gone
  // or its page dies, nothing it said holds the browser any longer.
  const fromAppWindow = appWindowSender(getWindow)
  let watched: WebContents | null = null
  ipcMain.on(IPC.VISION_SESSIONS_AT_WORK, (e, ids: unknown) => {
    if (!fromAppWindow(e)) return
    noteVisionSessionsAtWork(sessionIdList(ids))
    if (watched === e.sender) return
    const sender = e.sender
    watched = sender
    const forget = (): void => { if (watched === sender) { watched = null; noteVisionSessionsAtWork([]) } }
    sender.once('destroyed', forget)
    sender.once('render-process-gone', forget)
  })

  ipcMain.handle('vision:start', async () => {
    const refused = refusedWhileOff('Vision start')
    if (refused) return refused
    const config = loadConfigLatched<GlobalVisionConfig>('visionGlobal', visionLatch)
    // Say WHICH kind of nothing this is. "Not configured" sends the user to the
    // settings panel, which — on a read failure — is exactly where they would
    // overwrite the config they still have (#371 MINOR-5).
    if (!config && visionLatch.failed()) {
      return { ok: false, error: 'Vision settings could not be read this time, so vision was not started. They are still on disk — try again in a moment.' }
    }
    if (!config?.enabled) return { ok: false, error: 'Vision not configured' }
    try {
      await startGlobalVision(config, getWindow)
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to start vision' }
    }
  })

  ipcMain.handle('vision:stop', async () => {
    // Said before it stops (2.1.3-beta.42): the next vision call does not start
    // the browser again, it says it was stopped and where Start browser is.
    noteVisionStoppedByUser()
    await stopGlobalVision()
    return { ok: true }
  })

  ipcMain.handle('vision:status', async () => {
    return getGlobalVisionStatus()
  })

  ipcMain.handle('vision:launch', async (_event, browser: 'chrome' | 'edge', _debugPort: number, url?: string, headless: boolean = true) => {
    // 2.1.3-beta.39: the browser follows the Vision switch (vision-switch.ts),
    // so a launch while it is off is refused, with its reason.
    const refused = refusedWhileOff('Start browser')
    if (refused) return refused
    try {
      // P7.7.12: ignore the renderer-provided debugPort and resolve it main-
      // side. A stale saved config (e.g. debugPort=9222 from before the P7.7
      // CDP split) would otherwise defeat the dev/prod separation -- dev mode
      // would launch Chrome on 9222 and either collide with a running prod
      // CCC or attach back to its browser. The resolver is the single source
      // of truth for the CDP port; the renderer's value is now advisory only.
      const debugPort = resolveCdpPort(isPackagedApp())
      // Manual Start re-arms auto-relaunch (clears any tripped circuit breaker).
      resetVisionRelaunchBreaker()
      const result = await launchBrowser(browser, debugPort, url, headless)
      // If vision was previously Stopped, stopGlobalVision tore down the manager
      // (globalManager=null), so tryReconnect would be a no-op and the browser
      // would sit on "launching…" forever. Recreate the manager in that case
      // (mirrors boot: launchBrowser then startGlobalVision); otherwise just nudge
      // the existing manager to reconnect to the freshly-spawned browser.
      if (isGlobalVisionRunning()) {
        tryReconnectGlobalVision()
      } else {
        const saved = loadConfigLatched<GlobalVisionConfig>('visionGlobal', visionLatch)
        await startGlobalVision({ ...(saved ?? {}), browser, debugPort, headless } as GlobalVisionConfig, getWindow)
      }
      // The person's own start (2.1.3-beta.42): the idle end leaves it, and the
      // next vision calls use it.
      noteVisionStartedByUser()
      return { ok: true, ...result }
    } catch (err: any) {
      const error = err?.message || 'Failed to launch browser'
      // 2.1.3-beta.38: the window shows the reason only for a few seconds, in
      // its note, so the log keeps one plain line of it too.
      logInfo(`[vision] Start browser failed: ${error}`)
      return { ok: false, error }
    }
  })

  /**
   * `generation` is the token `vision:getConfig` handed out with the config the
   * form was built from (#371 MAJOR-5).
   *
   * The latch alone is not enough here, because the stale state lives in the
   * RENDERER: `getConfig` fails, the panel renders defaults, then something
   * else — `vision:start`, the launch path — reads the file successfully and
   * clears the latch. A save arriving after that looks perfectly healthy and
   * writes the defaults over the real config. The token closes that window: it
   * changes on recovery, so a form built while the file was unreadable can
   * never save over the file once it is readable again.
   */
  ipcMain.handle('vision:saveConfig', async (_event, config: GlobalVisionConfig, generation?: number) => {
    // The token is MANDATORY (#371, ADR-009 pass). Accepting a save without one
    // left the whole guard opt-in: any caller that omitted it — an older
    // renderer, a future one, a bug — got the unguarded path back.
    if (typeof generation !== 'number') {
      return {
        ok: false,
        error: 'Vision settings were not saved: this panel did not say which reading of the settings file it was built from. Reopen it and try again.',
      }
    }
    if (generation !== visionLatch.generation()) {
      return {
        ok: false,
        stale: true,
        error: 'Vision settings were not saved: these settings were shown before the settings file could be read, so saving them would overwrite the real ones. Reopen this panel to see what is actually saved.',
      }
    }
    // `retry: false`: a vision config is ONE object, so there is nothing to
    // merge. Letting the shared retry recover the file and then write would put
    // the renderer's defaults over the settings it had just rescued — the very
    // clobber the generation token is here to stop (#371, ADR-009 pass). A
    // latched save refuses, and the user reopens the panel to see what is really
    // stored.
    //
    // Report the real outcome. A refused save (the last read FAILED) and a
    // failed write both come back as ok:false rather than a false reassurance.
    const saved = saveConfigLatched('visionGlobal', config, visionLatch, { retry: false })
    if (saved) return { ok: true }
    return {
      ok: false,
      error: visionLatch.failed()
        ? 'Vision settings were not saved: the existing settings file could not be read, so it was left alone. Try again once it is readable.'
        : 'Vision settings could not be saved.',
    }
  })

  ipcMain.handle('vision:getConfig', async () => {
    const config = loadConfigLatched<GlobalVisionConfig>('visionGlobal', visionLatch)
    return {
      config,
      generation: visionLatch.generation(),
      /** True when `config` is null because the file could not be READ, rather
       *  than because there is none. The panel must not offer defaults as if
       *  this were a fresh install. */
      readFailed: visionLatch.failed(),
    }
  })
}
