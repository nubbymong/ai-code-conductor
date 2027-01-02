import { app, ipcMain } from 'electron'
import { cpus } from 'os'
import { IPC } from '../../shared/ipc-channels'
import { USAGE_MACHINE_KEY_MAX, type AppUsage, type HelperHealthSnapshot, type MachineUsage } from '../../shared/service-health'
import type { ServiceRegistry } from '../services/service-registry'
import { HelperHealthCollector } from '../helper-health'
import { lastMinuteReading } from '../log-minute'
import { createMachineUsageReader } from '../helper-usage'
import { createAppUsageReader } from '../services/app-usage'
import { openHolderLinks } from '../session-helper/connection'
import { logInfo, logWarn } from '../debug-logger'

/** What the helpers' channel needs of the collector (src/main/helper-health.ts). */
export type HelperHealthSource = Pick<HelperHealthCollector, 'read'>

/** What the two usage channels need (2.1.3-beta.36, lane SVB): the app's own
 *  read (services/app-usage.ts) and a machine's (helper-usage.ts). */
export interface UsageSource {
  app: () => Promise<AppUsage>
  machine: (key: string) => Promise<MachineUsage>
}

let helpers: HelperHealthCollector | null = null

/** 2.1.3-beta.32 (lane L17 step L17.2): the one collector of
 *  the helpers' reports, asking on the holder connections the app has open;
 *  made at the handlers' registration, and asking in the background from then. */
function helperHealth(): HelperHealthCollector {
  if (!helpers) {
    helpers = new HelperHealthCollector({ links: openHolderLinks, processors: () => cpus().length, log: (line) => logWarn(line), note: (line) => logInfo(line) })
    helpers.start()
  }
  return helpers
}

/** 2.1.3-beta.36 (lane SVB): the usage readers. Neither runs until asked,
 *  and neither rides the collector above. */
function usageReaders(): UsageSource {
  const appReader = createAppUsageReader({ metrics: () => app.getAppMetrics(), recent: lastMinuteReading, started: () => process.getCreationTime?.() ?? null })
  const machineReader = createMachineUsageReader({ links: openHolderLinks, log: (line) => logWarn(line) })
  return { app: () => appReader.read(), machine: (key) => machineReader.read(key) }
}

/** A read that could not be made: every figure not read. */
function noAppUsage(): AppUsage {
  return { at: Date.now(), main: { cpu: null, mem: null }, window: { cpu: null, mem: null }, gpu: { cpu: null, mem: null }, started: null }
}

/** The diagnostics IPC. Both channels are answered by the one service registry
 *  (src/main/services/service-registry.ts): the snapshot is every row it
 *  lists, and a restart goes to whatever owns that row. With hooks off in
 *  Settings the hooks row is still there, and reads stopped.
 *
 *  2.1.3-beta.32 (lane L17 step L17.2): and the helpers'
 *  reports (HELPER_HEALTH_GET), answered by the collector: `true` from the
 *  Services overlay while it is open, which reads every 10 s; anything else
 *  reads as false. A second argument of exactly `false` answers the figures
 *  held now at once (the overlay's first read as it opens), anything else
 *  waits for the asks. Typed figures only (shared/service-health.ts
 *  HelperHealthSnapshot).
 *
 *  2.1.3-beta.36 (lane SVB): and usage, read once for each card as the overlay
 *  opens, in both views: the app's own (APP_USAGE_GET, no argument), and
 *  one machine's (MACHINE_USAGE_GET): its one argument is the machine's key,
 *  taken only as a string of 1 to USAGE_MACHINE_KEY_MAX characters; any
 *  other answers empty and asks nothing. Typed figures only. */
export function registerServiceHealthHandlers(
  registry: Pick<ServiceRegistry, 'snapshot' | 'restart'>,
  source: () => HelperHealthSource = helperHealth,
  usage: () => UsageSource = usageReaders,
): void {
  ipcMain.handle(IPC.SERVICE_HEALTH_GET, async () => registry.snapshot())
  ipcMain.handle(IPC.SERVICE_RESTART, async (_e, serviceId: string) => registry.restart(serviceId))
  // Made now, so it asks once a minute from the start, open or not.
  const helpersSource = source()
  ipcMain.handle(IPC.HELPER_HEALTH_GET, async (_e, watching: unknown, wait: unknown): Promise<HelperHealthSnapshot> => helpersSource.read(watching === true, wait !== false))
  const reads = usage()
  // Said once when the reading stops, not at every ask while it stays so.
  let appNotRead = false
  ipcMain.handle(IPC.APP_USAGE_GET, async (): Promise<AppUsage> => {
    try {
      const read = await reads.app()
      appNotRead = false
      return read
    } catch (err) {
      if (!appNotRead) logWarn(`[app-usage] not read: ${(err as Error)?.message ?? String(err)}`)
      appNotRead = true
      return noAppUsage()
    }
  })
  ipcMain.handle(IPC.MACHINE_USAGE_GET, async (_e, machine: unknown): Promise<MachineUsage> => {
    const key = typeof machine === 'string' && machine.length > 0 && machine.length <= USAGE_MACHINE_KEY_MAX ? machine : ''
    if (key === '') return { machine: '', at: Date.now(), helper: { cpu: null, mem: null }, sessions: [] }
    return reads.machine(key)
  })
}
