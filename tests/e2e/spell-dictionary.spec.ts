/**
 * The spelling check fetches no dictionary (2.1.3-beta.43, #872; src/main/spell-check.ts).
 *
 * Two readings, each from the browser's own network log (--log-net-log: every request it makes) and the Dictionaries
 * folder of its user data:
 *   1. a plain Electron window with Electron's own defaults (helpers/spell-probe-main.cjs): whether this system
 *      fetches a dictionary at all, from where and when. It is printed, not judged: it is what the choice rests on.
 *   2. the built app, with words typed into a text box: no dictionary is asked for from any server and none is kept.
 *      On Linux no dictionary address is asked for at all and the check is off. On Windows only the app's dead
 *      address may stand in the log, in any form (a file under it, or its origin alone): a language the system has no
 *      checker for.
 *
 * CI runs it in the Test job (Linux) and the Build and native tests job (Windows).
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp } from './helpers/electron-app'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { localEvidenceScrub, scrubEvidence } from './helpers/launch-evidence'
import { bounded, countFrames, FRAME_WINDOW_MS, PRESS_ANSWER_MS, READING_LIMIT_MS, readClickPage, readMainState } from './helpers/launch-stall'
import { NO_DICTIONARY_URL } from '../../src/main/spell-check'

const PROBE = path.resolve(__dirname, 'helpers', 'spell-probe-main.cjs')
const REPO_ROOT = path.resolve(__dirname, '../..')
/** How long a download is given to begin: Chromium starts it as the first window's process comes up. */
const WAIT_MS = 20_000
/** Every address in the log that is a dictionary's: Google's download servers, a .bdic file, or the app's dead address. */
const DICTIONARY = /gvt1\.com|\/edgedl\/|\.bdic|no-dictionary-download\.invalid/i
const DEAD_HOST = new URL(NO_DICTIONARY_URL).hostname

/** The host an address in the log names; an address that does not read as one is returned as it stands. */
function hostOf(url: string): string {
  try { return new URL(url).hostname } catch { return url }
}

function dictionaryAddresses(netLog: string): string[] {
  const found = fs.readFileSync(netLog, 'utf8').match(/https?:\/\/[^"\\\s]+/g) ?? []
  return [...new Set(found.filter((url) => DICTIONARY.test(url)))]
}

function dictionaryFiles(userData: string): string[] {
  try { return fs.readdirSync(path.join(userData, 'Dictionaries')) } catch { return [] }
}

/**
 * Real typing, one character at a time, each raced against the press limit (launch-stall.ts). Playwright sends a key with no limit of
 * its own, and one that is never acknowledged (#816) holds the case for its whole limit with nothing said, as in CI run 51569346060.
 * A character with no answer is read (main, the page, its frames) and stops the case, naming it. Nothing is typed again.
 */
async function typeRead(app: ElectronApplication, page: Page, text: string, dataDir: string): Promise<void> {
  const scrub = localEvidenceScrub(dataDir, REPO_ROOT)
  const clean = (words: string): string => scrubEvidence(words, scrub)
  const chars = [...text]
  for (let i = 0; i < chars.length; i++) {
    const press = await bounded(() => page.keyboard.type(chars[i]), PRESS_ANSWER_MS, clean)
    if (press.outcome === 'answered') continue
    const place = `typing character ${i + 1} of ${chars.length}`
    if (press.outcome === 'threw') throw new Error(`${place}: ${press.error}`)
    const [main, renderer, frames] = await Promise.all([
      bounded(() => app.evaluate(readMainState), READING_LIMIT_MS, clean),
      bounded(() => page.evaluate(readClickPage), READING_LIMIT_MS, clean),
      bounded(() => page.evaluate(countFrames, FRAME_WINDOW_MS), READING_LIMIT_MS, clean),
    ])
    const readings = clean(JSON.stringify({ main, renderer, frames }))
    await test.info().attach('typing-stall', { body: readings, contentType: 'application/json' })
    throw new Error(`${place}: no answer in ${press.ms} ms (issue #816); ${readings}`)
  }
}

test.describe('the spelling check', () => {
  test.describe.configure({ timeout: 150_000 })

  test("a plain Electron window on this system: what its spelling check fetches (read, not judged)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-spell-'))
    const netLog = path.join(dir, 'net.json')
    try {
      const plain = await electron.launch({
        args: [PROBE, `--user-data-dir=${path.join(dir, 'electron-userdata')}`, `--log-net-log=${netLog}`],
        env: isolatedLaunchEnv(dir),
      })
      await new Promise((done) => setTimeout(done, WAIT_MS))
      const read = await plain.evaluate(() => (globalThis as unknown as { spellProbe: () => Record<string, unknown> }).spellProbe())
      await plain.close()
      console.log(`[spelling] ${process.platform} default Electron: ${JSON.stringify({
        enabled: read.enabled, languages: read.languages, events: read.events,
        addresses: dictionaryAddresses(netLog), files: dictionaryFiles(String(read.userData)),
      })}`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
    }
  })

  test('the built app fetches no dictionary and keeps none, and on Linux does not check', async () => {
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-spell-log-'))
    const netLog = path.join(logDir, 'net.json')
    const ctx = await launchIsolatedApp({ electronArgs: [`--log-net-log=${netLog}`] })
    let closed = false
    try {
      await ctx.page.evaluate(() => {
        const box = document.createElement('textarea')
        box.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647'
        document.body.appendChild(box)
        box.focus()
      })
      await typeRead(ctx.app, ctx.page, 'teh mispelled wrod ', ctx.dataDir)
      await ctx.page.waitForTimeout(WAIT_MS)
      const read = await ctx.app.evaluate(({ session, app }) => ({
        enabled: session.defaultSession.isSpellCheckerEnabled(),
        languages: session.defaultSession.getSpellCheckerLanguages(),
        userData: app.getPath('userData'),
      }))
      const files = dictionaryFiles(read.userData)
      // Closed before the log is read: it is written whole only then. The data dir goes at the end.
      await closeIsolatedApp(ctx, { keepDataDir: true })
      closed = true
      const addresses = dictionaryAddresses(netLog)
      console.log(`[spelling] ${process.platform} built app: ${JSON.stringify({ enabled: read.enabled, languages: read.languages, addresses, files })}`)
      if (process.platform === 'linux') {
        // Nothing is asked for: the load the engine began is dropped before it looks up any address.
        expect(addresses).toEqual([])
        expect(read.languages).toEqual([])
      } else {
        // Only the dead host may stand there: what Windows would have fetched for a language it cannot check.
        expect(addresses.filter((url) => hostOf(url) !== DEAD_HOST)).toEqual([])
      }
      expect(files.filter((name) => name.endsWith('.bdic'))).toEqual([])
      expect(read.enabled).toBe(process.platform !== 'linux')
    } finally {
      if (!closed) await closeIsolatedApp(ctx).catch(() => {})
      else fs.rmSync(ctx.dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
      fs.rmSync(logDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
    }
  })
})
