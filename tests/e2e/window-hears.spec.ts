/**
 * The app's window hears keys from the start of its page, in the built app on Windows (src/main/window-hears.ts, issue 816).
 *
 * Now and then (from once in several thousand starts to a few in a thousand, by version) Chromium gives a window that draws and gets no key and no
 * click until its page is loaded again. No test can make Chromium do it, so what it does is stood in for at the one place the check uses: main's
 * sendInputEvent, whose keys then reach no page. Everything after that is the app's own: the page is loaded again, and the app comes up as it does
 * from any start.
 *
 *  1. As a user starts it (the splash up, the window shown under it): the page hears its key, within a second of its question, and is not loaded again.
 *  2. A first page that gets no key: loaded again once. Its first question is never answered, so it read no config, saved none and started nothing
 *     (read from what each page asked main for); the second hears, and a press works.
 *  3. A window that never gets one: loaded again twice and no more, and the app still comes up.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows runner); the check is for Windows alone.
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { closeIsolatedApp, launchIsolatedApp, seedCleanConfig } from './helpers/electron-app'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { appLog } from './helpers/kept-sessions'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')

test.skip(process.platform !== 'win32', 'the check is for Windows alone')

/** The check's own lines: others are logged under the same tag (the screens, the window's home). */
const CHECK_LINE = /\[window\] (the page |whether the page hears |the check whether the page hears )/
const windowLines = (dataDir: string): string[] => appLog(dataDir).split(/\r?\n/).filter((l) => CHECK_LINE.test(l))
const HEARS = /\[window\] the page hears keys: (\d+) ms after its first question, (\d+) sent(, loaded again (\d+) time\(s\))?/
const AGAIN = /\[window\] the page is drawn and heard none of 10 keys in \d+ ms: it is loaded again \((\d) of 2\)/

/**
 * A module Electron loads before the app: main's keys reach no page before the window's `fromLoad`-th page. It also writes what each page asks main
 * for into `asked`, one line each: which load of its page, then the channel.
 */
function deafUntil(dir: string, fromLoad: number): { module: string; asked: string } {
  const file = path.join(dir, 'deaf-window.cjs')
  const asked = path.join(dir, 'asked.txt')
  fs.writeFileSync(file, `const { app, ipcMain } = require('electron')
const fs = require('fs')
const loads = new Map()
app.on('web-contents-created', (_e, wc) => {
  const id = wc.id
  const real = wc.sendInputEvent.bind(wc)
  loads.set(id, 0)
  wc.on('did-navigate', () => { loads.set(id, loads.get(id) + 1) })
  wc.sendInputEvent = (e) => { if (loads.get(id) >= ${fromLoad}) real(e) }
})
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, fn) => handle(channel, (event, ...args) => {
  fs.appendFileSync(${JSON.stringify(asked)}, loads.get(event.sender.id) + ' ' + channel + '\\n')
  return fn(event, ...args)
})
`)
  return { module: file, asked }
}

test('as a user starts it, the page hears its key under the splash and is not loaded again', async () => {
  test.setTimeout(90_000)
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-hears-'))
  seedCleanConfig(dataDir)
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`],
      env: isolatedLaunchEnv(dataDir, { CCC_FORCE_SPLASH: '1', E2E_HEADLESS: undefined }),
    })
    const appPage = (): Page | undefined => app!.windows().find((p) => /[\\/]renderer[\\/]index\.html/.test(p.url()))
    await expect.poll(() => appPage() !== undefined, { timeout: 30_000 }).toBe(true)
    await expect(appPage()!.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => windowLines(dataDir).length, { timeout: 5_000 }).toBeGreaterThan(0)
    const lines = windowLines(dataDir)
    console.log(`[window-hears] ${lines.join(' | ')}`)
    expect(lines).toHaveLength(1)
    const m = HEARS.exec(lines[0])
    expect(m, lines[0]).not.toBeNull()
    expect(m![3], 'not loaded again').toBeUndefined()
    expect(Number(m![1]), 'the question is held for less than a second').toBeLessThan(1_000)
  } finally {
    if (app) await closeIsolatedApp({ app, dataDir }).catch(() => {})
    else fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('a page that gets no key is loaded again before anything is open, and the app then takes a press', async () => {
  test.setTimeout(90_000)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-deaf-'))
  const deaf = deafUntil(dir, 2)
  const ctx = await launchIsolatedApp({ electronArgs: ['-r', deaf.module] })
  try {
    const lines = windowLines(ctx.dataDir)
    console.log(`[window-hears] ${lines.join(' | ')}`)
    expect(lines).toHaveLength(2)
    expect(AGAIN.exec(lines[0])?.[1], lines[0]).toBe('1')
    expect(HEARS.exec(lines[1])?.[4], lines[1]).toBe('1')
    await ctx.page.locator('[data-testid="panel-tab-saved"]').click({ timeout: 10_000 })
    await expect(ctx.page.locator('[data-tour="new-config"]')).toBeVisible()
    expect(ctx.app.windows()).toHaveLength(1)
    // What each page asked main for: the deaf one asked its first question, and nothing was read, saved or started by it.
    const asked = fs.readFileSync(deaf.asked, 'utf8').split('\n').filter(Boolean).map((l) => l.split(' '))
    const askedBy = (load: string): string[] => asked.filter(([n]) => n === load).map(([, channel]) => channel)
    expect(askedBy('1')).toContain('setup:windowHears')
    expect(askedBy('2')).toContain('config:loadAll')
    for (const channel of ['config:loadAll', 'config:save', 'config:migrateFromLocalStorage', 'pty:spawn']) {
      expect(askedBy('1'), `the first page asked for ${channel}`).not.toContain(channel)
    }
  } finally {
    await closeIsolatedApp(ctx)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a window that never gets a key is loaded again twice and no more, and the app still comes up', async () => {
  test.setTimeout(120_000)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-deaf-'))
  const ctx = await launchIsolatedApp({ electronArgs: ['-r', deafUntil(dir, 99).module] })
  try {
    const lines = windowLines(ctx.dataDir)
    console.log(`[window-hears] ${lines.join(' | ')}`)
    expect(lines).toHaveLength(3)
    expect([AGAIN.exec(lines[0])?.[1], AGAIN.exec(lines[1])?.[1]]).toEqual(['1', '2'])
    expect(lines[2]).toContain('[window] the page still hears no key after it was loaded again 2 time(s)')
    await expect(ctx.page.locator('[data-tour="new-config"]')).toBeVisible()
  } finally {
    await closeIsolatedApp(ctx)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
