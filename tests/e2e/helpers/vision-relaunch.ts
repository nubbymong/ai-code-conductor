/**
 * Whether the e2e app's vision browser was started again (2.1.3-beta.40, lane SNAPEND40).
 *
 * The app starts a vision browser and, while it does not answer on its debug port, ends it and
 * starts another every 30 s, and logs why ("Browser gone on port 9322 -- auto-relaunching",
 * src/main/vision-manager.ts). Chrome started with a home that lacks AppData\Local and
 * AppData\Roaming never opens the port, so the e2e home holds both (HOME_FOLDERS,
 * isolated-env.ts). A start that meets the test's tree kill outlives the app holding its output
 * and the run ends red with a worker teardown timeout. A spec that reads this at its end names
 * a later browser that needs another folder on the first run.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-vision-relaunch.test.ts).
 */
import fs from 'fs'
import path from 'path'

/** The lines of an app log that say the vision browser was gone and was started again. */
export function visionRelaunchLines(log: string): string[] {
  return log.split(/\r?\n/).filter((line) => /\[vision\].*auto-relaunching/.test(line))
}

/** The same for the log the app writes in `dataDir` (debug/app.log, debug-logger.ts); null when it has none to read. */
export function readVisionRelaunches(dataDir: string): string[] | null {
  try {
    return visionRelaunchLines(fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8'))
  } catch {
    return null
  }
}
