/**
 * What the exits through `app.exit` that skip the quit teardown run first.
 *
 * `app.exit` skips before-quit, so the quit teardown (quitTeardown in
 * index.ts) does not run on two paths: an update install, once the installer
 * has started (ipc/update-handlers.ts), and SIGTERM (index.ts).
 * hardExitTeardown is what they run instead. Each step is synchronous,
 * idempotent and never throws, so it cannot stop the exit.
 *
 * Two other `app.exit` calls do not need it: the one when the providers
 * cannot be registered at start-up (index.ts, composeProviders), which comes
 * before vision has started anything, and the one that ends a normal quit
 * that was held, for the session helper's holders to answer or for at most
 * 1 s for the terminals the quit killed to end (session-helper/app-wiring.ts,
 * holdQuitForSessionHelper), which comes after the quit teardown has run. The
 * update install waits for its killed terminals the same way, before it starts
 * the installer.
 *
 * Today it has three steps, each in its own guard so one failing never skips
 * the others or the exit: stop the GitHub sync's timers (stopGitHubSync,
 * 2.1.3-beta.40), so none fires into the window the exit is destroying (the
 * owner's log of an update showed "Object has been destroyed" from a sync
 * timer there); refuse any later start of the vision browser
 * (refuseVisionStartsAtQuit), as the quit teardown does, so a start of the
 * boot's timers or the heartbeat's relaunch cannot begin after the next step;
 * and end the vision browser the app started (killSpawnedBrowser), which would
 * otherwise outlive the app. (A step that deleted the old SSH path's pending
 * fetch pictures went in 2.1.3-beta.40 with that path.)
 *
 * And the steps the app registers (onHardExit, index.ts, 2.1.3-beta.40 FRZ40):
 * end what the setup left running, an installer or a first sign-in
 * (2.1.3-beta.45), and end the file threads and write the usage saves that
 * still wait for one, as the normal quit does. These exits skip the quit teardown, so without them a
 * save that always landed before the saves moved to the file thread was lost.
 * Only the usage text that waits is written here. A waiting rotation backup of
 * an account's identity is dropped at every exit, this one and the normal quit,
 * on purpose: it is a reading of files that others write too, and writing it at
 * an exit could put an older credential over a newer one. The next rotation, or
 * the exit-time backup of a normal quit, makes it again.
 * They run last: the sync's stop and the browser's end matter more to the exit,
 * and a write on a drive that does not answer must not hold them back.
 */

import { killSpawnedBrowser, refuseVisionStartsAtQuit } from './vision-manager'
import { stopGitHubSync } from './github/sync-lifecycle'
import { logError } from './debug-logger'

/** The steps the app registered (onHardExit), in order. */
const registered: Array<() => void> = []

/**
 * Register a step the update install and SIGTERM exits run last, each guarded on its own. A step is
 * synchronous, idempotent and never throws (one that does is skipped). index.ts registers the end of the
 * file threads and the write of the usage saves that wait; this module imports neither, so loading it
 * (the update handlers do) pulls in none of their graph.
 */
export function onHardExit(step: () => void): void {
  registered.push(step)
}

/** Test seam: forget the registered steps. */
export function _resetHardExitStepsForTest(): void {
  registered.length = 0
}

/** The steps the update install and SIGTERM exits run before `app.exit`. */
export function hardExitTeardown(): void {
  try { stopGitHubSync() } catch { /* the exit goes ahead */ }
  try { refuseVisionStartsAtQuit() } catch { /* the exit goes ahead */ }
  try { killSpawnedBrowser() } catch { /* the exit goes ahead */ }
  for (const step of registered) {
    try { step() } catch { /* the exit goes ahead */ }
  }
}

/** What the SIGTERM exit needs from the app (index.ts passes them in). */
export interface SigtermExitDeps {
  /** Persist the sessions (sessionDurability.flushOnExit). */
  flushSessions(): void
  /** Write the conversations written while not indexed (flushIndexingGaps). */
  flushIndexingGaps(): void
  /** app.exit. */
  exit(code: number): void
}

/**
 * The SIGTERM handler's body (task manager terminate, OS teardown): persist
 * the sessions, write the indexing gaps, run the hard-exit teardown, then
 * exit hard with code 0. app.quit() would be vetoed by the close dialog, so a
 * signal must not route through it. A step that throws is logged and skips
 * none of the ones after it, so the exit always comes.
 */
export function exitOnSigterm(deps: SigtermExitDeps): void {
  try { deps.flushSessions() } catch (err) { logStepFailed('The session flush', err) }
  try { deps.flushIndexingGaps() } catch (err) { logStepFailed('The indexing-gap flush', err) }
  hardExitTeardown()
  deps.exit(0)
}

/** One line in the debug log for a SIGTERM step that threw. The log itself
 *  never stops the exit either. */
function logStepFailed(step: string, err: unknown): void {
  try { logError(`[exit] ${step} at SIGTERM failed:`, err) } catch { /* the exit goes ahead */ }
}
