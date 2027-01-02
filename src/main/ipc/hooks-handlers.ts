import { BrowserWindow, ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import type { HooksGatewayLike } from '../hooks'
import type { HooksToggleRequest, HooksHeardRequest, HooksGatewayStatus } from '../../shared/hook-types'
import { getActivePtySessionIds } from '../pty-manager'
import { providerMembers } from '../providers'
import { logWarn } from '../debug-logger'
import { getLocalSessionSettingsPath } from '../hooks/per-session-settings'
import { dropHeardHooks, hooksHeard } from '../session-signals'

/** The longest tab id the answer is given for: the app's own ids are short; a
 *  longer string is not one of them. */
const SESSION_ID_MAX = 256

function broadcastStatus(status: HooksGatewayStatus): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) {
      try { w.webContents.send(IPC.HOOKS_STATUS, status) } catch { /* destroyed */ }
    }
  }
}

export function registerHooksHandlers(gateway: HooksGatewayLike): void {
  ipcMain.handle(IPC.HOOKS_TOGGLE, async (_e, req: HooksToggleRequest) => {
    let status: HooksGatewayStatus
    if (req.enabled) {
      status = await gateway.start()
    } else {
      // Master-toggle off: strip hook entries from every active session's
      // per-session settings file before stopping the gateway, so live
      // Claude processes stop POSTing to a dying endpoint on their next
      // /reload. SSH sessions never POST here: their remote files carry
      // the attention command hooks, which report over the session's own
      // terminal, and are rewritten on the next connect (without the
      // attention hooks while this is off). Until then pty-manager drops
      // their raises while the setting reads off (remoteAttentionTaken)
      // and still lets their clears through.
      for (const sid of getActivePtySessionIds()) {
        // By each package that writes such a file (SessionProvider.removeSessionHooks): one that throws never stops the others.
        for (const { id, call } of providerMembers(['removeSessionHooks'])) {
          try {
            call(getLocalSessionSettingsPath(sid))
          } catch (err) {
            logWarn(`[hooks] ${sid}: ${id} could not take the app's hooks out of its settings file (${err instanceof Error ? err.name : 'error'})`)
          }
        }
      }
      await gateway.stop()
      // Nothing is taken while the switch is off, so no session counts as having
      // sent an event: what was heard before says nothing about the run after.
      dropHeardHooks()
      status = gateway.status()
    }
    broadcastStatus(status)
    return status
  })

  // Has the session sent any hook event in its run (either transport)? The one
  // thing the window asks of the events that went by; nothing keeps them.
  ipcMain.handle(IPC.HOOKS_HEARD, async (_e, req: HooksHeardRequest) => {
    const id = req?.sessionId
    return typeof id === 'string' && id.length > 0 && id.length <= SESSION_ID_MAX && hooksHeard(id)
  })

  ipcMain.handle(IPC.HOOKS_GET_STATUS, async () => gateway.status())
}
