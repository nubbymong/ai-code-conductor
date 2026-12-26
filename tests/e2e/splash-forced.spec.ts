/**
 * The splash, forced on, in the built app (2.1.3-beta.42, WAIT42 PR 6, #825). Every other spec pins the splash off (CCC_FORCE_SPLASH=0, isolated-env.ts: the
 * first window must be the app's own); this is the one that starts the app with it on and the app's window shown (E2E_HEADLESS removed), and reads what
 * the user would have: two windows, the splash's page and the app's, the app's address carrying splash=1, nothing waiting drawn in the app's window
 * while the splash is up, a splash that ends of itself inside its 15 s backstop and not before its 5.2 s (1.6 s when main chose the still form for a machine
 * with animation off, as a CI runner is), and the app's window told it is gone.
 *
 * Its readings are printed as `[splash]` lines; no GPU is needed or read (the debug readings are off here).
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows runner); no pull request or push runs it.
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { closeIsolatedApp, seedCleanConfig } from './helpers/electron-app'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const SPLASH_PAGE = /resources[\\/]splash[\\/]index\.html/
const say = (line: string): void => console.log(`[splash] ${line}`)

const windowsOf = (app: ElectronApplication): Page[] => app.windows()
const splashOf = (app: ElectronApplication): Page | undefined => windowsOf(app).find((p) => SPLASH_PAGE.test(p.url()))
const appOf = (app: ElectronApplication): Page | undefined => windowsOf(app).find((p) => !SPLASH_PAGE.test(p.url()) && p.url() !== '' && p.url() !== 'about:blank')

async function until<T>(what: string, limitMs: number, read: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const t0 = Date.now()
  for (;;) {
    const v = await read()
    if (v !== undefined) return v
    if (Date.now() - t0 > limitMs) throw new Error(`${what}: not within ${limitMs} ms`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

/** A module Electron loads before the app: when the splash's window was ready to show (main counts its time from there, splash-window.ts) and when it
 *  was closed, by main's own clock. The page's first paint and the test's first sight of it can both come well after main has begun to count. */
function splashClock(dir: string): string {
  const file = path.join(dir, 'splash-clock.cjs')
  fs.writeFileSync(file, `const { app } = require('electron')
globalThis.__splashClock = {}
app.on('browser-window-created', (_e, w) => {
  let splash = false
  w.once('ready-to-show', () => { splash = /resources[\\\\/]splash[\\\\/]index\\.html/.test(decodeURI(w.webContents.getURL())); if (splash) globalThis.__splashClock.up = Date.now() })
  w.once('closed', () => { if (splash) globalThis.__splashClock.gone = Date.now() })
})
`)
  return file
}

test('the splash stands with the app\'s window under it, and the window draws nothing that waits until the splash is gone', async () => {
  test.setTimeout(90_000)
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-splash-'))
  seedCleanConfig(dataDir)
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: ['-r', splashClock(dataDir), APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`],
      env: isolatedLaunchEnv(dataDir, { CCC_FORCE_SPLASH: '1', E2E_HEADLESS: undefined }),
    })

    // Two windows: the splash's page, and the app's (the splash is the first to open).
    const splash = await until('the splash window', 30_000, () => splashOf(app!))
    const seenAt = Date.now()
    const main = await until('the app window', 30_000, () => appOf(app!))
    say(`splash page ${new URL(splash.url()).pathname.split('/').slice(-3).join('/')}; app window at +${Date.now() - seenAt} ms`)

    // The splash's address: its build line, no flag that was not asked for. The app's address: splash=1.
    const splashUrl = new URL(splash.url())
    expect(splashUrl.searchParams.get('build'), 'the build line main passes').toMatch(/^v\d/)
    expect(splashUrl.searchParams.get('readings'), 'readings are off').toBeNull()
    // A machine that has animation off (a CI runner has) is shown the still form, 1.6 s, and main says so in the address; the others get the whole 5.2 s.
    const still = splashUrl.searchParams.get('still') === '1'
    say(`the form asked for: ${still ? 'still (reduced motion), 1.6 s' : 'the whole show, 5.2 s'}`)
    expect(new URL(main.url()).searchParams.get('splash'), 'the app window\'s address while the splash is up').toBe('1')

    // While the splash stands: the app's window draws no waiting block, no set-up screen, no prompt (read until it ends).
    let sawWaiting = 0
    let reads = 0
    const ended = new Promise<void>((resolve) => { splash.once('close', () => resolve()) })
    const stop = { v: false }
    void ended.then(() => { stop.v = true })
    while (!stop.v && reads < 400) {
      reads++
      try {
        sawWaiting += await main.locator('[data-testid="app-loading-wait"], [data-testid="resume-sessions-dont-open"], [data-testid="setup-continue"]').count()
      } catch { /* a page mid-load: read again */ }
      await new Promise((r) => setTimeout(r, 100))
    }
    let backstop: NodeJS.Timeout | undefined
    await Promise.race([ended, new Promise<never>((_r, rej) => { backstop = setTimeout(() => rej(new Error('the splash did not end within its backstop')), 20_000) })])
    if (backstop) clearTimeout(backstop)
    const clock = await until('the moments main shows and closes the splash', 10_000, async () => {
      const c = await app!.evaluate(() => (globalThis as unknown as { __splashClock: { up?: number; gone?: number } }).__splashClock)
      return c.up !== undefined && c.gone !== undefined ? { up: c.up, gone: c.gone } : undefined
    })
    const stood = clock.gone - clock.up
    say(`the splash stood ${stood} ms by main's clock (from its show to its close; first seen ${seenAt - clock.up} ms after that); ${reads} reads of the app window, ${sawWaiting} waiting blocks or prompts seen`)

    // Not before its time from its show, and inside its backstop. The splash stands until the app is ready, however long that takes, so the
    // upper bound is the backstop for both forms (the still form is told apart by still=1 in the address above); the whole show must not have ended
    // as the still form does.
    if (still) {
      expect(stood, 'the still splash stood at least its 1.6 s').toBeGreaterThanOrEqual(1_590)
      expect(stood, 'the still splash ended inside its backstop').toBeLessThan(18_000)
    } else {
      expect(stood, 'the splash stood at least its 5.2 s').toBeGreaterThanOrEqual(5_190)
      expect(stood, 'the splash ended inside its backstop').toBeLessThan(18_000)
    }
    expect(sawWaiting, 'nothing that waits for the user was drawn under the splash').toBe(0)

    // At its end: the preload holds the word, and the app's window draws its shell.
    await until('the word that the splash is gone', 10_000, async () => ((await main.evaluate(() => (window as unknown as { electronAPI: { splash: { gone: () => boolean } } }).electronAPI.splash.gone())) ? true : undefined))
    await expect(main.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 20_000 })
    expect(await main.locator('[data-testid="app-loading-wait"]').count(), 'no waiting block once the shell is up').toBe(0)
    expect(splashOf(app), 'the splash window is gone').toBeUndefined()
  } finally {
    if (app) await closeIsolatedApp({ app, dataDir }).catch(() => {})
    else fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
