import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import type { HelperHealthSnapshot } from '../../shared/service-health'
import type { ServiceRegistry } from '../services/service-registry'
import { HelperHealthCollector } from '../helper-health'
import { openHolderLinks } from '../session-helper/connection'
import { logDebug } from '../debug-logger'

/** What the helpers' channel needs of the collector (src/main/helper-health.ts). */
export type HelperHealthSource = Pick<HelperHealthCollector, 'read'>

let helpers: HelperHealthCollector | null = null

/** 2.1.3-beta.32 (lane L17 step L17.2, planning #552): the one collector of
 *  the helpers' reports, asking on the holder connections the app has open;
 *  made at the handlers' registration, and asking in the background from then. */
function helperHealth(): HelperHealthCollector {
  if (!helpers) {
    helpers = new HelperHealthCollector({ links: openHolderLinks, log: (line) => logDebug(line) })
    helpers.start()
  }
  return helpers
}

/** The diagnostics IPC. Both channels are answered by the one service registry
 *  (src/main/services/service-registry.ts): the snapshot is every row it
 *  lists, and a restart goes to whatever owns that row. With hooks off in
 *  Settings the hooks row is still there, and reads stopped.
 *
 *  2.1.3-beta.32 (lane L17 step L17.2, planning #552): and the helpers'
 *  reports (HELPER_HEALTH_GET), answered by the collector: `true` from the
 *  Services overlay while it is open, which reads every 10 s; anything else
 *  reads as false. A second argument of exactly `false` answers the figures
 *  held now at once (the overlay's first read as it opens), anything else
 *  waits for the asks. Typed figures only (shared/service-health.ts
 *  HelperHealthSnapshot). */
export function registerServiceHealthHandlers(registry: Pick<ServiceRegistry, 'snapshot' | 'restart'>, source: () => HelperHealthSource = helperHealth): void {
  ipcMain.handle(IPC.SERVICE_HEALTH_GET, async () => registry.snapshot())
  ipcMain.handle(IPC.SERVICE_RESTART, async (_e, serviceId: string) => registry.restart(serviceId))
  // Made now, so it asks once a minute from the start, open or not.
  const helpersSource = source()
  ipcMain.handle(IPC.HELPER_HEALTH_GET, async (_e, watching: unknown, wait: unknown): Promise<HelperHealthSnapshot> => helpersSource.read(watching === true, wait !== false))
}
