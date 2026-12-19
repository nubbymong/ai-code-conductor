/**
 * 2.1.3-beta.40 (lane STAT40, PR 2): the title bar's Statuses button, its fly-out and the fold, shot in the built app with
 * its real stylesheet, dark, beside the approved "Title bar statuses" v1 mockup (canvas aac8fd2c, approved by the owner on
 * 16 December 2026). Each shot is asserted on what it must show before it is taken:
 *
 * - statuses-rest-<w>.png: the bar folded, nothing pinned and everything well: the Statuses button, a dot and a caret,
 *   just left of the theme toggle, and no group (each shut in its place, its width eased to nothing).
 * - statuses-flyout-<w>.png and title-bar-statuses-1600.png: the fly-out open, one row for each group (the app's, and
 *   each assistant that is on), each with its pin; opening it clears nothing.
 * - statuses-pinned-<w>.png: one group pinned, which puts it on the bar as it was before the fold; the pin is saved in the
 *   settings; unpinned, it folds again.
 * - statuses-provider-<w>.png: an assistant's status page not operational slides its group out, and only that group; well
 *   again, it goes back. Never a toast.
 * - statuses-sentinel-<w>.png: a new breaking finding slides Sentinel out of the app's group; opening Sentinel marks it
 *   seen (saved in the app's meta), the part goes back and the button's dot stays as red as the finding is; a later
 *   finding slides it out again.
 * - the keyboard: the button opens the fly-out with Enter, focus goes into it, a pin is pressed with Space (aria-pressed
 *   follows), Escape closes it and gives focus back to the button.
 * - statuses-flyout-finding-<w>.png and statuses-flyout-finding-light-1600.png: a finding of an assistant is counted in
 *   that assistant's row while its group is folded (the bar's copy shut), dark at each width and light at 1600; a press of
 *   the count opens Sentinel, Escape gives focus back to the Statuses button.
 * - statuses-flyout-services-1600.png: Services pressed in the fly-out opens its overlay, the fly-out closes, and Escape
 *   gives focus back to the Statuses button (the part is folded, so there is nothing else to give it to).
 *
 * - statuses-setup-in-<w>.png, statuses-setup-out-<w>.png and statuses-setup-out-light-1600.png (PR 3, in the last two
 *   tests, on a second start of the app as an upgrader from 2.1.2): the setup page that follows the notes. It opens on
 *   Always shown (the migrated pins), its strip plays by itself (every group inside, then the lost-machine part slides
 *   out of the app's group, then it goes back), each frame shot once it has settled and only if it is still that frame
 *   after the shot; Hidden then Continue saves the one default and the bar is folded.
 * - statuses-settings-row-1600.png, statuses-settings-row-light-1600.png and statuses-settings-row-mix-1600.png: Settings,
 *   General, Defaults, the Title bar statuses row under Theme with Hidden pressed (dark, then light); Always shown puts the
 *   app's group on the bar and is saved; a pin pressed in the fly-out leaves neither pressed; every group un-pinned in the
 *   fly-out reads Hidden (over a default that still says Always shown) and pinned again reads Always shown; Hidden gives the
 *   mix up and folds the bar again; every group pinned in the fly-out reads Always shown (over a default that says Hidden).
 *
 * The lost-machine part is shot by services-sentinel-v4.spec.ts, the step before this one in the same job: on the PINNED bar
 * (that spec's app starts as an upgrader, which the seed reads as one: statuses-lost-*.png, dark and light, each at 1600 and
 * 1280) and, in its last test, on a FOLDED bar, every pin pressed off in the fly-out (statuses-lost-folded-bar-*.png, the
 * same widths and themes). It needs tabs and a helper's links, which that spec holds, and is not drawn a second time here.
 *
 * Every shot is at rest: the pointer is moved off everything before the wait. Sentinel's state and the service status are
 * answered as main answers them (sentinel:getState, sentinel:stateUpdate, serviceStatus:get and serviceStatus:update,
 * handled in the main process by this spec, main's own sends of those two dropped), as the Sentinel shots do, so each shot
 * shows the state it names. The assistants are named from SENTINEL_PROVIDERS; this spec names none itself.
 *
 * The shots and title-bar-statuses-readings.json go to STATUSES_E2E_OUT (default test-results/title-bar-statuses); each
 * reading is printed as one `[title-bar-statuses]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { currentTrainingVersion } from '../../src/renderer/training-steps'
import {
  SENTINEL_HARNESS_NAME, SENTINEL_PROVIDERS,
  type SentinelFinding, type SentinelHarnessRecord, type SentinelStateSnapshot,
} from '../../src/shared/sentinel-types'

const OUT = process.env.STATUSES_E2E_OUT ?? path.resolve(__dirname, '../../test-results/title-bar-statuses')
const [A, B] = SENTINEL_PROVIDERS
const HOUR = 3_600_000
const WIDTHS: [number, number][] = [[1600, 1000], [1280, 720]]

/** Both assistants on, Sentinel on, and nothing pinned: the bar folded, as a new install starts. */
function seed(dataDir: string): void {
  const config = path.join(dataDir, 'resources', 'CONFIG')
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  const on = Object.fromEntries(SENTINEL_PROVIDERS.map((h) => [`${h}Enabled`, true]))
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, ...on, sentinelEnabled: true, statusPins: { '*': false } }, null, 2))
  // The second assistant's one-time hello, seen (as the Sentinel shots seed it).
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'))
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, [`hello${SENTINEL_HARNESS_NAME[B]}SeenVersion`]: meta.setupVersion ?? 'seen' }, null, 2))
}

/** The same app as an upgrader from 2.1.2 (as upgrade-migration.spec.ts seeds one): the notes lead, then the pages that are new since,
 *  and no pin is saved, so the migration gives them the bar they know ({'*': true}). Both assistants and Sentinel on, as above. */
function seedUpgrade(dataDir: string): void {
  const config = path.join(dataDir, 'resources', 'CONFIG')
  const read = (name: string) => JSON.parse(fs.readFileSync(path.join(config, name), 'utf8')) as Record<string, unknown>
  const write = (name: string, v: unknown) => fs.writeFileSync(path.join(config, name), JSON.stringify(v, null, 2))
  const on = Object.fromEntries(SENTINEL_PROVIDERS.map((h) => [`${h}Enabled`, true]))
  write('settings.json', { ...read('settings.json'), ...on, sentinelEnabled: true, updateChannel: 'stable', updateChannelChosen: true })
  write('app-meta.json', {
    ...read('app-meta.json'),
    lastSeenVersion: '2.1.2', lastTrainingVersion: currentTrainingVersion(), multiSpawnIntroVersion: '2.1.2',
    [`hello${SENTINEL_HARNESS_NAME[B]}SeenVersion`]: '2.1.2',
  })
  write('command-bar-ui.json', { upgradeReviewVersion: 1 })
}

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[title-bar-statuses] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'title-bar-statuses-readings.json'), JSON.stringify(readings, null, 2))
}

const page = (): Page => {
  if (!ctx) throw new Error('the app did not start')
  return ctx.page
}
const button = (): Locator => page().locator('[data-testid="status-button"]')
const flyout = (): Locator => page().locator('[data-testid="status-flyout"]')
const group = (id: string): Locator => page().locator(`[data-testid="status-group-${id}"]`)
const pin = (id: string): Locator => page().locator(`[data-testid="status-pin-${id}"]`)
const row = (id: string): Locator => page().locator(`[data-testid="status-row-${id}"]`)
const sentinelPart = (): Locator => page().locator('[data-testid="sentinel-cap"]')
const overlay = (): Locator => page().locator('[data-testid="sentinel-panel"]')

/** The window on the primary display at this size, shown; what was drawn is recorded. */
async function size(width: number, height: number): Promise<void> {
  const app = ctx!.app
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page())
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  let emulated = true
  try { await page().setViewportSize({ width, height }) } catch { emulated = false }
  await page().waitForTimeout(600)
  const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  record(`size-${width}x${height}`, { asked: { width, height }, workArea: { width: area.width, height: area.height }, emulated, drawn })
}

/** From now on main's own sends of Sentinel's state and the service status are dropped, and these two channels answer what
 *  this spec says. */
async function takeOver(status: Record<string, unknown>): Promise<void> {
  await ctx!.app.evaluate(({ BrowserWindow, ipcMain }, s) => {
    const g = globalThis as unknown as { senSnap?: unknown; senStatus?: unknown }
    g.senStatus = s
    for (const channel of ['sentinel:getState', 'serviceStatus:get']) ipcMain.removeHandler(channel)
    ipcMain.handle('sentinel:getState', () => g.senSnap ?? null)
    ipcMain.handle('serviceStatus:get', () => g.senStatus)
    for (const w of BrowserWindow.getAllWindows()) {
      const wc = w.webContents as unknown as { send: (channel: string, ...args: unknown[]) => void; senOwn?: (channel: string, ...args: unknown[]) => void }
      if (wc.senOwn) continue
      wc.senOwn = wc.send.bind(wc)
      wc.send = (channel: string, ...args: unknown[]) => {
        if (channel === 'sentinel:stateUpdate' || channel === 'serviceStatus:update') return
        wc.senOwn!(channel, ...args)
      }
      wc.senOwn('serviceStatus:update', s)
    }
  }, status)
}

/** Sentinel's state, as main would push it. */
async function push(snap: SentinelStateSnapshot): Promise<void> {
  await ctx!.app.evaluate(({ BrowserWindow }, s) => {
    ;(globalThis as unknown as { senSnap?: unknown }).senSnap = s
    for (const w of BrowserWindow.getAllWindows()) {
      const wc = w.webContents as unknown as { senOwn?: (channel: string, ...args: unknown[]) => void }
      wc.senOwn?.('sentinel:stateUpdate', s)
    }
  }, snap)
  await page().waitForTimeout(250)
}

type Rows = { services: Array<{ id: string; state: string }> }
const readRows = (): Promise<Rows> => page().evaluate(() => (window as never as { electronAPI: { serviceHealth: { get: () => Promise<unknown> } } }).electronAPI.serviceHealth.get()) as Promise<Rows>

/** The app's own service rows once they have settled, with the session helper's row listening, answered for every read and
 *  kept in every update main sends after it, so Services reads well for the whole spec and the app's group stays folded
 *  (as the Services shots hold the helper's row). */
async function servicesWell(): Promise<void> {
  await expect.poll(async () => (await readRows()).services.filter((r) => r.id !== 'helper' && (r.state === 'starting' || r.state === 'restarting')).map((r) => r.id), { timeout: 45_000 }).toEqual([])
  const snap = await readRows()
  const rows = { ...snap, services: snap.services.map((r) => (r.id === 'helper' ? { ...r, state: 'listening' } : r)) }
  await ctx!.app.evaluate(({ BrowserWindow, ipcMain }, answered) => {
    ipcMain.removeHandler('serviceHealth:get')
    ipcMain.handle('serviceHealth:get', () => answered)
    for (const w of BrowserWindow.getAllWindows()) {
      const wc = w.webContents as unknown as { send: (channel: string, ...args: unknown[]) => void; svcKept?: boolean }
      if (wc.svcKept) continue
      const sendOn = wc.send.bind(wc)
      wc.send = (channel: string, ...args: unknown[]) => {
        const p = args[0] as { services?: Array<{ id: string }> } | undefined
        if (channel === 'serviceHealth:update' && p && Array.isArray(p.services)) args[0] = { ...p, services: p.services.map((r) => (r.id === 'helper' ? { ...r, state: 'listening' } : r)) }
        sendOn(channel, ...args)
      }
      wc.svcKept = true
      sendOn('serviceHealth:update', answered)
    }
  }, rows)
}

/** The service status, as main would push it. */
async function pushStatus(status: Record<string, unknown>): Promise<void> {
  await ctx!.app.evaluate(({ BrowserWindow }, s) => {
    ;(globalThis as unknown as { senStatus?: unknown }).senStatus = s
    for (const w of BrowserWindow.getAllWindows()) {
      const wc = w.webContents as unknown as { senOwn?: (channel: string, ...args: unknown[]) => void }
      wc.senOwn?.('serviceStatus:update', s)
    }
  }, status)
  await page().waitForTimeout(250)
}

/** Both assistants' service status read; the first assistant's CLI part as `first` says (operational unless told). */
function serviceStatus(first = 'operational'): Record<string, unknown> {
  const at = new Date().toISOString()
  const comp = (id: string, label: string, status = 'operational') => ({ id, label, status })
  const [nameA, nameB] = [SENTINEL_HARNESS_NAME[A], SENTINEL_HARNESS_NAME[B]]
  return {
    fetchedAt: at,
    claudeCode: comp('e2e-a-cli', nameA, first), claudeAi: comp('e2e-a-web', 'Claude.ai'), api: comp('e2e-a-api', 'API'),
    [`${B}Cli`]: comp('e2e-b-cli', `${nameB} CLI`), [`${B}Api`]: comp('e2e-b-api', `${nameB} API`),
    [`${A}ReadAt`]: at, [`${B}ReadAt`]: at,
    worst: first === 'operational' ? 'operational' : first,
  }
}

const rec = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({
  installed: '2.1.332', tested: '2.1.332', versionState: 'in range', modelsFound: 6, modelsKnown: 6, checkedAt: Date.now() - 12 * 60_000,
  running: false, failed: null, account: null, ...over,
})
const recB = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => rec({ installed: '0.172.0', tested: '0.172.0', modelsFound: 4, modelsKnown: 3, ...over })
const breaking = (id: string, title: string): SentinelFinding => ({
  id, kind: 'compat', severity: 'high', title, evidence: `${title}: the release notes say the statusline JSON payload changes (stand-in evidence ${id}).`,
  affectedFeature: 'statusline', surface: 3, status: 'open', createdAt: Date.now() - HOUR, ccVersionTo: '2.1.332',
})
const snapOf = (findings: SentinelFinding[]): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.332', analyzing: false, lastAnalysisAt: Date.now() - 12 * 60_000, lastAnalysisError: null, findings,
  harnesses: { [A]: rec(), [B]: recB() },
})

const settingsFile = (): string => path.join(ctx!.dataDir, 'resources', 'CONFIG', 'settings.json')
const metaFile = (): string => path.join(ctx!.dataDir, 'resources', 'CONFIG', 'app-meta.json')
const savedPins = (): Record<string, boolean> | undefined => {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')).statusPins } catch { return undefined }
}
const savedSeen = (): string[] | undefined => {
  try { return JSON.parse(fs.readFileSync(metaFile(), 'utf8')).sentinelSeen } catch { return undefined }
}

/** The pointer off everything, so a shot shows no hover. */
const away = (): Promise<void> => page().mouse.move(2, 2)
/** The bar's right-hand side, from its first group to the window's edge, and the fly-out under it when it is open. */
async function shoot(name: string): Promise<void> {
  await away()
  await page().waitForTimeout(700)
  await page().screenshot({ path: path.join(OUT, name), clip: await clipOfBar() })
}
/** The same state at each width: the bar and what it shows at 1600 by 1000 and at 1280 by 720. */
async function atEachWidth(prefix: string, ready: () => Promise<void>): Promise<void> {
  for (const [w, h] of WIDTHS) {
    await size(w, h)
    await ready()
    await shoot(`${prefix}-${w}.png`)
  }
}
/** The group is shut in its place: its attribute, and (once the ease has finished) no width at all. */
async function expectFolded(id: string): Promise<void> {
  await expect(group(id)).toHaveAttribute('data-gone', '', { timeout: 10_000 })
  await expect.poll(async () => (await group(id).boundingBox())?.width ?? 0, { timeout: 10_000 }).toBeLessThan(1)
}
async function expectOut(id: string): Promise<void> {
  await expect(group(id)).not.toHaveAttribute('data-gone', /.*/, { timeout: 10_000 })
  await expect.poll(async () => (await group(id).boundingBox())?.width ?? 0, { timeout: 10_000 }).toBeGreaterThan(10)
}
async function openFlyout(): Promise<void> {
  if ((await button().getAttribute('aria-expanded')) !== 'true') await button().click()
  await expect(button()).toHaveAttribute('aria-expanded', 'true')
  await expect(flyout()).toHaveAttribute('data-open', 'true')
  await expect(flyout()).toBeVisible()
}
async function closeFlyout(): Promise<void> {
  if ((await button().getAttribute('aria-expanded')) === 'true') await button().click()
  await expect(flyout()).toHaveCount(0, { timeout: 5_000 })
}

test.describe('The title bar statuses: the button, its fly-out and the fold (beta.40 lane STAT40)', () => {
  // Each test shoots at two widths and waits on the eases (the app's --m), so the default 30 s is tight.
  test.describe.configure({ mode: 'serial', timeout: 90_000 })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ seedExtra: seed })
    // Whatever the boot left open (a notice, a tour step), closed.
    for (let i = 0; i < 3; i++) { await page().keyboard.press('Escape'); await page().waitForTimeout(200) }
    await servicesWell()
    await takeOver(serviceStatus())
    await push(snapOf([]))
    await expect(button()).toBeVisible({ timeout: 30_000 })
    await size(1600, 1000)
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('folded at rest: the Statuses button and no group, at each width', async () => {
    await expect(button()).toHaveAttribute('aria-haspopup', 'dialog')
    await expect(button()).toHaveAttribute('aria-expanded', 'false')
    await expect(button()).toHaveAttribute('aria-label', 'Statuses')
    // The fly-out is not drawn at all while it is closed: nothing of it to render or to wait on.
    await expect(flyout()).toHaveCount(0)
    // One live region, never a toast.
    await expect(page().locator('[data-testid="status-live"]')).toHaveCount(1)
    const groups = [`aicc`, A, B]
    for (const id of groups) await expectFolded(id)
    // The button stands just left of the theme toggle.
    const b = (await button().boundingBox())!
    const t = (await page().locator('[data-testid="titlebar-theme"]').boundingBox())!
    record('button-and-toggle', { button: b, toggle: t })
    expect(b.x + b.width).toBeLessThanOrEqual(t.x + 1)
    expect(t.x - (b.x + b.width)).toBeLessThan(40)
    await atEachWidth('statuses-rest', async () => { for (const id of groups) await expectFolded(id) })
  })

  test('the fly-out: a row for each group, each with its pin; opening it clears nothing', async () => {
    const dot = await button().getAttribute('data-s')
    const title = await button().getAttribute('title')
    await openFlyout()
    await expect(flyout()).toHaveAttribute('role', 'dialog')
    await expect(flyout()).toHaveAttribute('aria-modal', 'false')
    await expect(button()).toHaveAttribute('aria-controls', (await flyout().getAttribute('id'))!)
    expect(await flyout().locator('[data-testid^="status-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice('status-row-'.length)))).toEqual(['aicc', A, B])
    for (const id of ['aicc', A, B]) {
      await expect(pin(id)).toBeVisible()
      await expect(pin(id)).toHaveAttribute('aria-pressed', 'false')
      // One name, whatever the state: aria-pressed says the state, the title says what a press does.
      await expect(pin(id)).toHaveAttribute('aria-label', new RegExp(`^Pin `))
      await expect(pin(id)).toHaveAttribute('title', 'Pin')
    }
    expect(await button().getAttribute('data-s')).toBe(dot)
    expect(await button().getAttribute('title')).toBe(title)
    for (const id of ['aicc', A, B]) await expectFolded(id)
    record('flyout', { dot, title, rows: await flyout().locator('[data-testid^="status-row-"]').count() })
    await atEachWidth('statuses-flyout', openFlyout)
    await size(1600, 1000)
    await openFlyout()
    await shoot('title-bar-statuses-1600.png')
    await closeFlyout()
  })

  test('a pin puts the group on the bar, is saved, and unpinned the group folds again', async () => {
    await size(1600, 1000)
    await openFlyout()
    await pin(A).click()
    await expect(pin(A)).toHaveAttribute('aria-pressed', 'true')
    await expect(pin(A)).toHaveAttribute('aria-label', /^Pin /)
    await expect(pin(A)).toHaveAttribute('title', 'Unpin')
    await expectOut(A)
    await expectFolded(B)
    await expect.poll(() => savedPins()?.[A], { timeout: 15_000 }).toBe(true)
    record('pinned', { saved: savedPins() })
    await atEachWidth('statuses-pinned', async () => { await openFlyout(); await expectOut(A) })
    await openFlyout()
    await pin(A).click()
    await expect(pin(A)).toHaveAttribute('aria-pressed', 'false')
    await expectFolded(A)
    await expect.poll(() => savedPins()?.[A], { timeout: 15_000 }).toBe(false)
    await closeFlyout()
  })

  test('an assistant\'s status page not operational slides its group out, only that one, and it goes back', async () => {
    await size(1600, 1000)
    await closeFlyout()
    await pushStatus(serviceStatus('partial_outage'))
    await expectOut(A)
    await expectFolded(B)
    await expect(group(A).locator('[data-tone]').first()).toBeVisible()
    record('provider-news', { title: await button().getAttribute('title'), s: await button().getAttribute('data-s') })
    await atEachWidth('statuses-provider', async () => { await closeFlyout(); await expectOut(A) })
    await size(1600, 1000)
    await pushStatus(serviceStatus())
    await expectFolded(A)
  })

  test('a new breaking finding slides Sentinel out; opening it marks it seen, the part goes back, a later one slides it again', async () => {
    await size(1600, 1000)
    await closeFlyout()
    await expect(sentinelPart()).toHaveAttribute('data-gone', '')
    await push(snapOf([breaking('e2e-h1', 'Statusline model.id renamed')]))
    await expect(sentinelPart()).not.toHaveAttribute('data-gone', /.*/, { timeout: 10_000 })
    await expectOut('aicc')
    record('sentinel-news', { title: await button().getAttribute('title'), s: await button().getAttribute('data-s') })
    await atEachWidth('statuses-sentinel', async () => { await closeFlyout(); await expectOut('aicc') })
    await size(1600, 1000)
    // Opening Sentinel is what marks it seen.
    expect(savedSeen() ?? []).not.toContain('e2e-h1')
    await sentinelPart().click()
    await expect(overlay()).toHaveAttribute('data-open', 'true')
    await expect.poll(() => savedSeen() ?? [], { timeout: 15_000 }).toContain('e2e-h1')
    await sentinelPart().click()
    await expect(overlay()).toHaveCount(0, { timeout: 5_000 })
    await away()
    await expect(sentinelPart()).toHaveAttribute('data-gone', '', { timeout: 10_000 })
    await expectFolded('aicc')
    // The dot stays as red as the finding is.
    await expect(button()).toHaveAttribute('data-s', 'down')
    expect(await button().getAttribute('title')).toBe('Statuses: 1 breaking')
    record('sentinel-seen', { seen: savedSeen(), title: await button().getAttribute('title') })
    // A finding that comes later slides it out again.
    await push(snapOf([breaking('e2e-h1', 'Statusline model.id renamed'), breaking('e2e-h2', 'Hook payload renamed')]))
    await expect(sentinelPart()).not.toHaveAttribute('data-gone', /.*/, { timeout: 10_000 })
    await push(snapOf([]))
    await expect.poll(async () => (await button().getAttribute('title')) ?? '', { timeout: 10_000 }).not.toContain('breaking')
  })

  test('the keyboard: Enter opens the fly-out and focus goes in, Space presses a pin, Escape closes it and gives focus back', async () => {
    await size(1600, 1000)
    await closeFlyout()
    await expectFolded('aicc')
    await page().evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await button().focus()
    await page().keyboard.press('Enter')
    await expect(button()).toHaveAttribute('aria-expanded', 'true')
    await expect(flyout()).toHaveAttribute('data-open', 'true')
    expect(await flyout().evaluate((el) => el.contains(document.activeElement))).toBe(true)
    // Tab reaches a pin, each one of the controls in the order of the rows.
    let onPin = ''
    for (let i = 0; i < 12 && !onPin.startsWith('status-pin-'); i++) {
      await page().keyboard.press('Tab')
      onPin = (await page().evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '')) ?? ''
    }
    expect(onPin.startsWith('status-pin-')).toBe(true)
    const focused = page().locator(`[data-testid="${onPin}"]`)
    await expect(focused).toHaveAttribute('aria-pressed', 'false')
    await page().keyboard.press('Space')
    await expect(focused).toHaveAttribute('aria-pressed', 'true')
    await page().keyboard.press('Space')
    await expect(focused).toHaveAttribute('aria-pressed', 'false')
    expect(await flyout().evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await page().keyboard.press('Escape')
    await expect(flyout()).toHaveCount(0, { timeout: 5_000 })
    await expect(button()).toHaveAttribute('aria-expanded', 'false')
    expect(await page().evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('status-button')
    record('keyboard', { pin: onPin })
  })

  test('the fly-out with a finding: the count is in the assistant\'s row (dark and light), a press opens Sentinel there, Escape gives focus back', async () => {
    await size(1600, 1000)
    await closeFlyout()
    await push(snapOf([breaking('e2e-h3', 'Statusline cost renamed')]))
    await openFlyout()
    await expectFolded(A)
    const inRow = page().locator(`[data-testid="status-${A}-sentinel"]`)
    await expect(inRow).toHaveText('1', { timeout: 10_000 })
    await expect(inRow).not.toHaveAttribute('data-off', /.*/)
    await expect(inRow).toHaveAttribute('data-opens', 'sentinel')
    // Each in one place: the bar's group is folded (shut in its place, out of reach), so the bar has none to press.
    await expect(group(A)).toHaveAttribute('data-gone', '')
    await expect(group(A)).toHaveAttribute('inert', '')
    record('flyout-finding', { count: await inRow.textContent(), tone: await inRow.getAttribute('data-tone'), label: await inRow.getAttribute('aria-label') })
    await atEachWidth('statuses-flyout-finding', openFlyout)
    await size(1600, 1000)
    await openFlyout()
    // The same state in the light theme (the attribute the app stamps on the document; the tokens flip).
    await page().evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await shoot('statuses-flyout-finding-light-1600.png')
    await page().evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await away()
    await openFlyout()
    // A press of the count opens Sentinel; Escape closes it and the Statuses button has focus, which is where the fly-out was.
    await inRow.click()
    await expect(overlay()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await page().keyboard.press('Escape')
    await expect(overlay()).toHaveCount(0, { timeout: 5_000 })
    await expect.poll(() => page().evaluate(() => document.activeElement?.getAttribute('data-testid') ?? ''), { timeout: 5_000 }).toBe('status-button')
    await expect.poll(() => savedSeen() ?? [], { timeout: 15_000 }).toContain('e2e-h3')
    record('flyout-finding-opened', { seen: savedSeen() })
    await push(snapOf([]))
  })

  test('Services pressed in the fly-out opens its overlay, and Escape gives focus back to the Statuses button', async () => {
    await size(1600, 1000)
    await closeFlyout()
    await expectFolded('aicc')
    await openFlyout()
    const inRow = page().locator('[data-testid="status-services"]')
    await expect(inRow).toBeVisible()
    await shoot('statuses-flyout-services-1600.png')
    await openFlyout()
    await inRow.click()
    const services = page().locator('[data-testid="services-panel"]')
    await expect(services).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(flyout()).toHaveCount(0, { timeout: 5_000 })
    await page().keyboard.press('Escape')
    await expect(services).toHaveCount(0, { timeout: 10_000 })
    await expect.poll(() => page().evaluate(() => document.activeElement?.getAttribute('data-testid') ?? ''), { timeout: 5_000 }).toBe('status-button')
    await expectFolded('aicc')
    record('flyout-services', { focus: 'status-button' })
  })

  // PR 3: a second start of the app, as an upgrader (the first one's data is closed and left; this one has its own folder).
  const setupHeading = (): Locator => page().locator('[data-ux-id="statuses-heading"]')
  const strip = (): Locator => page().locator('[data-testid="statuses-strip"]')
  const choice = (id: 'hidden' | 'shown'): Locator => page().locator(`[data-testid="statuses-choice-${id}"]`)
  const rowChoice = (id: 'hidden' | 'shown'): Locator => page().locator(`[data-testid="settings-statuses-${id}"]`)

  /** The strip's frame (in: every group inside; out: the machine part is on the bar): wait for it, let its ease finish, shoot the page, and keep the
   *  shot only if the strip is still in that frame (it changes by itself every second or two). */
  async function setupFrame(at: 'in' | 'out', name: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(strip()).toHaveAttribute('data-at', at, { timeout: 15_000 })
      await page().waitForTimeout(500)
      if ((await strip().getAttribute('data-at')) !== at) continue
      const capsule = strip().locator('.cap-aicc')
      const width = (await capsule.boundingBox())?.width ?? 0
      await away()
      const file = path.join(OUT, name)
      await page().screenshot({ path: file })
      if ((await strip().getAttribute('data-at')) !== at) continue
      if (at === 'in') expect(width, 'the capsule is shut while all is inside').toBeLessThan(1)
      else expect(width, 'the capsule is out while a part is news').toBeGreaterThan(10)
      return
    }
    throw new Error(`the strip never held the ${at} frame still long enough to shoot`)
  }

  test('the setup page: an upgrader reaches it after the notes, it opens on Always shown, and its strip plays and goes back (dark and light)', async () => {
    test.setTimeout(240_000)
    await closeIsolatedApp(ctx)
    ctx = undefined
    ctx = await launchIsolatedApp({ seedExtra: seedUpgrade })
    // Services and Sentinel are answered as in the first start, so the app's group is folded on its own account once the run is over.
    await servicesWell()
    await takeOver(serviceStatus())
    await push(snapOf([]))
    await size(1600, 1000)
    const root = page().locator('.ob-root')
    await expect(root).toBeVisible({ timeout: 30_000 })
    await expect(root.locator('h2').first()).toContainText('What\'s new since', { timeout: 15_000 })
    // The notes lead; the pages that are new since follow them.
    for (let i = 0; i < 12 && !(await setupHeading().isVisible().catch(() => false)); i++) {
      const skip = page().locator('[data-ux-id="whatsnew-skip"]')
      if (await skip.isVisible().catch(() => false)) await skip.click()
      else await root.locator('.cta').click()
      await page().waitForTimeout(400)
    }
    await expect(setupHeading()).toHaveText('Title bar statuses')
    // No paragraph: the title, the strip and the two choices.
    expect(await page().locator('.ob-root .p2-inner p').count()).toBe(0)
    expect(await page().locator('.ob-root .p2-inner').evaluate((el) => Array.from(el.children).map((c) => c.getAttribute('data-ux-id')))).toEqual(['statuses-heading', 'statuses-strip', 'statuses-choices'])
    await expect(strip()).toHaveAttribute('data-play', 'true')
    // The migration gave an upgrader the bar they know, written once; the page opens on it.
    await expect(choice('shown')).toHaveAttribute('aria-checked', 'true')
    await expect(choice('hidden')).toHaveAttribute('aria-checked', 'false')
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': true })
    record('setup-page', { heading: await setupHeading().textContent(), choices: await page().locator('[data-testid="statuses-choices"] [role="radio"]').allInnerTexts(), pins: savedPins() })
    await setupFrame('in', 'statuses-setup-in-1600.png')
    await setupFrame('out', 'statuses-setup-out-1600.png')
    // The same frame in the light theme (the attribute the app stamps on the document; the tokens flip).
    await page().evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await setupFrame('out', 'statuses-setup-out-light-1600.png')
    await page().evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await size(1280, 720)
    await setupFrame('out', 'statuses-setup-out-1280.png')
    await size(1600, 1000)
  })

  test('Hidden, then Continue: the one default is saved and the bar is folded; Settings has the row, Always shown puts the bar back, a pin leaves neither, Hidden gives the mix up', async () => {
    test.setTimeout(120_000)
    await choice('hidden').click()
    await expect(choice('hidden')).toHaveAttribute('aria-checked', 'true')
    await expect(choice('shown')).toHaveAttribute('aria-checked', 'false')
    await page().getByTestId('statuses-continue').click()
    await expect(page().locator('.ob-root')).toHaveCount(0, { timeout: 15_000 })
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': false })
    await expect(button()).toBeVisible({ timeout: 30_000 })
    for (const id of ['aicc', A, B]) await expectFolded(id)

    // Settings, General, Defaults: the row under Theme.
    await page().locator('aside [data-tour="nav-settings"]').click()
    await expect(page().locator('[data-testid="page-tab"][data-page="settings"][aria-current="page"]')).toBeVisible({ timeout: 10_000 })
    await expect(rowChoice('hidden')).toBeVisible({ timeout: 10_000 })
    await expect(rowChoice('hidden')).toHaveAttribute('aria-pressed', 'true')
    await expect(rowChoice('shown')).toHaveAttribute('aria-pressed', 'false')
    const card = page().locator('.settings-card').filter({ hasText: 'Default Working Directory' })
    expect(await card.locator('label').allInnerTexts()).toContain('Title bar statuses')
    const labels = await card.locator('label').allInnerTexts()
    expect(labels.indexOf('Title bar statuses')).toBe(labels.indexOf('Theme') + 1)
    await away()
    await page().waitForTimeout(500)
    await card.screenshot({ path: path.join(OUT, 'statuses-settings-row-1600.png') })
    // The same row in the light theme (the attribute the app stamps on the document; the tokens flip).
    await page().evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page().waitForTimeout(500)
    await card.screenshot({ path: path.join(OUT, 'statuses-settings-row-light-1600.png') })
    await page().evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await page().waitForTimeout(300)

    // Always shown: the app's group is on the bar, and the default is saved alone.
    await rowChoice('shown').click()
    await expect(rowChoice('shown')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': true })
    await expectOut('aicc')

    // A pin pressed in the fly-out is a mix: neither is pressed.
    await openFlyout()
    await pin('aicc').click()
    await expect(pin('aicc')).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': true, aicc: false })
    await expect(rowChoice('hidden')).toHaveAttribute('aria-pressed', 'false')
    await expect(rowChoice('shown')).toHaveAttribute('aria-pressed', 'false')
    await closeFlyout()
    await away()
    await page().waitForTimeout(500)
    await card.screenshot({ path: path.join(OUT, 'statuses-settings-row-mix-1600.png') })

    // The row reads the groups the bar has, not the keys the pins hold: every group un-pinned in the fly-out reads Hidden over a
    // default that still says Always shown, and pinned again reads Always shown.
    await openFlyout()
    for (const id of [A, B]) await pin(id).click()
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': true, aicc: false, [A]: false, [B]: false })
    await expect(rowChoice('hidden')).toHaveAttribute('aria-pressed', 'true')
    await expect(rowChoice('shown')).toHaveAttribute('aria-pressed', 'false')
    for (const id of ['aicc', A, B]) await expectFolded(id)
    for (const id of ['aicc', A, B]) await pin(id).click()
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': true, aicc: true, [A]: true, [B]: true })
    await expect(rowChoice('shown')).toHaveAttribute('aria-pressed', 'true')
    await expect(rowChoice('hidden')).toHaveAttribute('aria-pressed', 'false')
    await closeFlyout()

    // Hidden gives it up: the default alone, the bar folded again.
    await rowChoice('hidden').click()
    await expect(rowChoice('hidden')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': false })
    for (const id of ['aicc', A, B]) await expectFolded(id)

    // The other way: every group pinned in the fly-out reads Always shown over a default that says Hidden.
    await openFlyout()
    for (const id of ['aicc', A, B]) await pin(id).click()
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': false, aicc: true, [A]: true, [B]: true })
    await expect(rowChoice('shown')).toHaveAttribute('aria-pressed', 'true')
    await expect(rowChoice('hidden')).toHaveAttribute('aria-pressed', 'false')
    for (const id of ['aicc', A, B]) await expectOut(id)
    await closeFlyout()
    await rowChoice('hidden').click()
    await expect.poll(() => savedPins(), { timeout: 15_000 }).toEqual({ '*': false })
    for (const id of ['aicc', A, B]) await expectFolded(id)
    record('settings-row', { labels, pins: savedPins() })
  })
})

/** The bar's right-hand side with the fly-out under it, as a clip. */
async function clipOfBar(): Promise<{ x: number; y: number; width: number; height: number }> {
  const bar = (await page().locator('[data-testid="status-bar"]').boundingBox())!
  const width = await page().evaluate(() => window.innerWidth)
  let left = bar.x
  let bottom = bar.y + bar.height + 12
  // The fly-out stands under the button and reaches left of it: the clip takes all of it.
  if (await flyout().count()) {
    const f = await flyout().boundingBox()
    if (f) { left = Math.min(left, f.x); bottom = Math.max(bottom, f.y + f.height + 12) }
  }
  left = Math.max(0, left - 12)
  return { x: left, y: 0, width: width - left, height: bottom }
}
