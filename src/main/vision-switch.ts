// The Vision switch governs Vision's browser (2.1.3-beta.39). Before, the
// browser started at every launch whatever the switch said and the switch only
// hid the vision tools; now the browser is wanted while the master and Vision
// are on (conductor-tools-switch.ts visionBrowserWanted, read through the
// checked read of the saved settings), and:
//
//  - at boot it is started only when wanted (startVisionAtBoot, whose read is
//    the first value the app has acted on);
//  - on a settings save (applyVisionSwitch) the app compares wanted with what
//    it last acted on: wanted turned false stops the browser the app spawned
//    (stopGlobalVision), turned true starts it (the one start the boot makes);
//    a save that does not change it does nothing, so a Stop browser pressed in
//    Services is not undone by an unrelated save;
//  - a save before the boot read does nothing: the boot reads the saved
//    switch itself.
//
// One chain, so a start and a stop never overlap: a switch turned off while the
// boot's start is still launching waits for it, then stops it. Each step reads
// the switches when it runs, so the last save wins.
import { readConductorToolSwitches, visionBrowserWanted } from './conductor-tools-switch'
import { stopGlobalVision } from './vision-manager'
import { startBrowserAtBoot } from './conductor-mcp-server'
import { logError, logInfo } from './debug-logger'
import type { BrowserWindow } from 'electron'

type GetWindow = () => BrowserWindow | null

/** What the app last acted on: null until the boot's read. */
let acted: boolean | null = null
let chain: Promise<void> = Promise.resolve()

/** Runs `step` after every step before it; an error is logged, never thrown,
 *  and never stops the chain. */
function enqueue(step: () => Promise<void>): Promise<void> {
  const next = chain.then(step).catch((err: unknown) => {
    logError(`[vision] The Vision switch's browser step failed: ${(err as Error)?.message ?? String(err)}`)
  })
  chain = next
  return next
}

/** The boot's start: reads the switches, and starts the browser only when it is wanted. */
export function startVisionAtBoot(getWindow: GetWindow): Promise<void> {
  return enqueue(async () => {
    const wanted = visionBrowserWanted(readConductorToolSwitches())
    acted = wanted
    if (!wanted) {
      logInfo('[vision] Vision is off: the browser is not started')
      return
    }
    await startBrowserAtBoot(getWindow)
  })
}

/** After a settings save: starts or stops the browser when what is wanted
 *  changed since the app last acted; otherwise nothing. */
export function applyVisionSwitch(getWindow: GetWindow): Promise<void> {
  return enqueue(async () => {
    if (acted === null) return
    const wanted = visionBrowserWanted(readConductorToolSwitches())
    if (wanted === acted) return
    acted = wanted
    if (wanted) {
      logInfo('[vision] Vision turned on: starting the browser')
      await startBrowserAtBoot(getWindow)
    } else {
      logInfo('[vision] Vision turned off: stopping the browser')
      await stopGlobalVision()
    }
  })
}

/** Test seam: the module's state outlives a test file otherwise. */
export function _resetVisionSwitchForTest(): void {
  acted = null
  chain = Promise.resolve()
}
