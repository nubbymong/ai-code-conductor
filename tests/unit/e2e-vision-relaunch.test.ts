/**
 * 2.1.3-beta.40, lane SNAPEND40: the e2e app's vision browser is started once, not again
 * every 30 s (tests/e2e/helpers/vision-relaunch.ts, read at the end of the Services shots spec).
 *
 * The isolated home holds the AppData folders Chrome needs to open its debug port
 * (HOME_FOLDERS, tests/unit/e2e-isolated-env.test.ts pins the folders). This pins the
 * effect those folders are for: with a home that lacks them the app's log says, every 30 s,
 * "Browser gone on port 9322 -- auto-relaunching", and a later Chrome that needs another
 * folder is read by the same line on the first run, not as a teardown timeout in about one
 * run in eight. The sample line is the app's own, from a CI run before the folders were made
 * (run 50153134289, a lost end's app log).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { readVisionRelaunches, visionRelaunchLines } from '../e2e/helpers/vision-relaunch'

const RELAUNCH = '[2026-12-17T20:57:32.687Z] [INFO] [vision] Browser gone on port 9322 \u2014 auto-relaunching (attempt 1/4)'
const LOG = [
  '[2026-12-17T20:57:02.660Z] [INFO] [vision] Launching browser: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --remote-debugging-port=9322',
  '[2026-12-17T20:57:02.685Z] [INFO] [vision] Browser not reachable yet on port 9322 \u2014 heartbeat will reconnect when it launches',
  RELAUNCH,
  '[2026-12-17T20:57:32.774Z] [INFO] [vision] Ended the previous app-started browser (pid 3148) before relaunch',
  '[2026-12-17T20:57:32.776Z] [INFO] [vision] Launching browser: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --remote-debugging-port=9322',
].join('\n')

describe('the vision browser\'s relaunch, read from the app\'s log', () => {
  let dir: string | undefined
  afterEach(() => {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
    dir = undefined
  })

  it('names the line that says the browser was gone and started again, and no other vision line', () => {
    expect(visionRelaunchLines(LOG)).toEqual([RELAUNCH])
    expect(visionRelaunchLines(LOG.split('\n').filter((l) => l !== RELAUNCH).join('\r\n'))).toEqual([])
    expect(visionRelaunchLines('')).toEqual([])
  })

  it('reads the log the app writes in its data dir, and answers null (not none) when it has none, so a moved log is not read as a clean one', () => {
    dir = mkdtempSync(join(tmpdir(), 'vision-relaunch-'))
    expect(readVisionRelaunches(dir)).toBeNull()
    mkdirSync(join(dir, 'debug'), { recursive: true })
    writeFileSync(join(dir, 'debug', 'app.log'), LOG.split('\n').filter((l) => l !== RELAUNCH).join('\n'))
    expect(readVisionRelaunches(dir)).toEqual([])
    writeFileSync(join(dir, 'debug', 'app.log'), LOG)
    expect(readVisionRelaunches(dir)).toEqual([RELAUNCH])
  })

  it('still reads what the app says: the line is logged by the vision manager', () => {
    const src = readFileSync(resolve(__dirname, '../../src/main/vision-manager.ts'), 'utf8')
    expect(src).toMatch(/logInfo\(`\[vision\] Browser gone on port \$\{debugPort\} \u2014 auto-relaunching/)
  })

  it('is read at the end of the Services shots spec, after every shot', () => {
    const spec = readFileSync(resolve(__dirname, '../e2e/services-sentinel-v4.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
    const last = spec.slice(spec.lastIndexOf('\n  test(\''))
    expect(last).toContain('readVisionRelaunches(')
    expect(spec.split('readVisionRelaunches(')).toHaveLength(2)
  })
})
