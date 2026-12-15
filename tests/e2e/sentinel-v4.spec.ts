/**
 * 2.1.3-beta.36 (lane SVS): the Sentinel overlay, its marks and its Settings,
 * shot in the built app with its real stylesheet, dark, beside the approved
 * Services and Sentinel mockup v4 (canvas 2db7e0ab91292cecba6c3577, approved
 * with no notes). The owner's ask: "We should probably uplift the sentinel UX
 * as well to align with services location/format". Each shot is asserted on
 * what it must show before it is taken:
 *
 * - sentinel-findings.png (1600 by 1000): the overlay under the AICC group,
 *   one row for each assistant; the first open with a breaking, a warning, an
 *   info and a muted finding (three counted, the muted one dimmed), the second
 *   with one warning; Checks and the account line.
 * - sentinel-offer.png (1600 by 1000): the first row not checked (Limit
 *   reached) on the account set in Settings, offering Use with the other
 *   profile, its Checks saying not checked where the time stands (the record
 *   as main writes it: the time of the last check that ran stays).
 * - sentinel-offer-findings.png (1600 by 1000): the same, with that
 *   assistant's findings kept: its row names them (1 breaking) and the head
 *   still says not checked (the UX review's wording for the failed check).
 * - sentinel-in-titlebar.png: the title bar with the overlay open under the
 *   AICC group beside Services, the Sentinel part pressed.
 * - sentinel-checking.png (1280 by 720): the second row checking, Re-run busy.
 * - sentinel-marks.png (1600 by 1000): the title bar: a red count on the first
 *   assistant's group and an amber one on the second's; a mark takes no width
 *   (the logo measured with and without it).
 * - sentinel-settings.png (1280 by 720): Settings, General, Sentinel: Enable
 *   Sentinel and one Account select for each assistant, Auto first.
 *
 * Every shot is at rest: the pointer is moved off everything and the focus
 * stands on the overlay before the wait, so no hover or focus fill is in it,
 * and the open row shows its own light (asserted: its lit layer paints, and
 * its small text is a step up from a closed row's).
 *
 * Sentinel's state and the service status are answered as main answers them
 * (sentinel:getState, sentinel:stateUpdate, serviceStatus:get and
 * serviceStatus:update, handled in the main process by this spec, main's own
 * sends of those two dropped), so each shot shows the state it names. Two
 * account profiles are seeded (stand-in names), with the first's weekly
 * reading. The assistants are named from SENTINEL_PROVIDERS.
 *
 * The shots and sentinel-v4-readings.json go to SENTINEL_E2E_OUT (default
 * test-results/sentinel-v4); each reading is printed as one `[sentinel-v4]`
 * line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import {
  SENTINEL_ACCOUNT_SETTING, SENTINEL_HARNESS_NAME, SENTINEL_PROVIDERS,
  type SentinelFinding, type SentinelHarnessRecord, type SentinelStateSnapshot,
} from '../../src/shared/sentinel-types'

const OUT = process.env.SENTINEL_E2E_OUT ?? path.resolve(__dirname, '../../test-results/sentinel-v4')
const [A, B] = SENTINEL_PROVIDERS
const HOUR = 3_600_000
const HOME = 'profile-e2e-home'
const SPARE = 'profile-e2e-spare'

/** An open analysis finding a beta stored as breaking, of the second assistant's: its quote is the line of the
 *  release notes of 0.175.0 about -c and --config (a list mark, the line, no author's mention). */
const HANDLED_ENTRY = 'config-overrides-legacy-keys'
const HANDLED_SEEDED = {
  id: `${B}-update:0.177.4:e2e0handled1`, kind: 'compat', severity: 'high', title: 'CLI configuration overrides restrict the keys',
  evidence: '- Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings. (#65357)',
  badgeText: 'Launches stop applying the Conductor settings.', surface: 1, provider: B, status: 'open', createdAt: 1_000, ccVersionFrom: '0.177.1', ccVersionTo: '0.177.4',
}

/** Both assistants on, Sentinel on, the first's account set to Home; two
 *  profiles, Home with a weekly reading. */
function seed(dataDir: string): void {
  const config = path.join(dataDir, 'resources', 'CONFIG')
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  const on = Object.fromEntries(SENTINEL_PROVIDERS.map((h) => [`${h}Enabled`, true]))
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, ...on, sentinelEnabled: true, [SENTINEL_ACCOUNT_SETTING[A]]: HOME }, null, 2))
  // The second assistant's one-time hello, seen (as its own specs seed it).
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'))
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, [`hello${SENTINEL_HARNESS_NAME[B]}SeenVersion`]: meta.setupVersion ?? 'seen' }, null, 2))
  const profilesDir = path.join(dataDir, 'resources', 'account-profiles')
  fs.mkdirSync(profilesDir, { recursive: true })
  fs.writeFileSync(path.join(profilesDir, 'profiles.json'), JSON.stringify({
    profiles: [
      { id: HOME, name: 'Home', accountEmail: 'home@example.com', isPrimary: true, createdAt: 1 },
      { id: SPARE, name: 'Spare', accountEmail: 'spare@example.com', createdAt: 2 },
    ],
  }, null, 2))
  // 2.1.3-beta.39 (SENT39): a state file from a beta, holding an open analysis finding of the second assistant's
  // that quotes a line of a release note the app is proven to handle (written out here, as the
  // spec imports no main code). The app's start closes it: beforeAll reads what main holds before it takes over.
  fs.mkdirSync(path.join(dataDir, 'resources', 'sentinel'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'resources', 'sentinel', 'sentinel-state.json'), JSON.stringify({
    lastSeenCcVersion: null, analyzing: false, lastAnalysisAt: null, lastAnalysisError: null, findings: [HANDLED_SEEDED],
  }, null, 2))
  const now = Date.now()
  const iso = (ms: number) => new Date(ms).toISOString()
  fs.writeFileSync(path.join(config, 'usage-snapshots.json'), JSON.stringify({
    [HOME]: {
      fetchedAt: now - 4 * 60_000,
      buckets: [
        { key: 'session:', label: '5h', group: 'session', percent: 100, resetsAt: iso(now + 2 * HOUR), severity: 'critical' },
        { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 64, resetsAt: iso(now + 40 * HOUR), severity: 'normal' },
      ],
    },
  }, null, 2))
}

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[sentinel-v4] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'sentinel-v4-readings.json'), JSON.stringify(readings, null, 2))
}

const page = (): Page => {
  if (!ctx) throw new Error('the app did not start')
  return ctx.page
}
const overlay = (): Locator => page().locator('[data-testid="sentinel-panel"]')
const part = (): Locator => page().locator('[data-testid="sentinel-cap"]')
const row = (h: string): Locator => page().locator(`[data-testid="sentinel-row-${h}"]`)
const mark = (h: string): Locator => page().locator(`[data-testid="sentinel-mark-${h}"]`)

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

/** From now on main's own sends of Sentinel's state and the service status
 *  are dropped, and these two channels answer what this spec says. */
async function takeOver(status: Record<string, unknown>): Promise<void> {
  await ctx!.app.evaluate(({ BrowserWindow, ipcMain }, s) => {
    const g = globalThis as unknown as { senSnap?: unknown; senStatus?: unknown }
    g.senStatus = s
    for (const channel of ['sentinel:getState', 'serviceStatus:get']) ipcMain.removeHandler(channel)
    ipcMain.handle('sentinel:getState', () => g.senSnap ?? null)
    ipcMain.handle('serviceStatus:get', () => g.senStatus)
    // Re-run and the status presses are taken here: a press reaches nothing in main, and each is recorded.
    const sent = ((g as { senCalls?: unknown[] }).senCalls ??= [])
    for (const channel of ['sentinel:rerun', 'sentinel:setStatus']) { ipcMain.removeHandler(channel); ipcMain.handle(channel, (_e, ...args: unknown[]) => { sent.push([channel, args]) }) }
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

/** Both assistants' service status read, each operational. */
function serviceStatus(): Record<string, unknown> {
  const at = new Date().toISOString()
  const comp = (id: string, label: string) => ({ id, label, status: 'operational' })
  const [nameA, nameB] = [SENTINEL_HARNESS_NAME[A], SENTINEL_HARNESS_NAME[B]]
  return {
    fetchedAt: at,
    claudeCode: comp('e2e-a-cli', nameA), claudeAi: comp('e2e-a-web', 'Claude.ai'), api: comp('e2e-a-api', 'API'),
    [`${B}Cli`]: comp('e2e-b-cli', `${nameB} CLI`), [`${B}Api`]: comp('e2e-b-api', `${nameB} API`),
    [`${A}ReadAt`]: at, [`${B}ReadAt`]: at,
    worst: 'operational',
  }
}

const rec = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => ({
  installed: '2.1.332', tested: '2.1.332', versionState: 'in range', modelsFound: 6, modelsKnown: 6, checkedAt: Date.now() - 12 * 60_000,
  running: false, failed: null, account: { id: HOME, auto: false }, ...over,
})
const recB = (over: Partial<SentinelHarnessRecord> = {}): SentinelHarnessRecord => rec({ installed: '0.172.0', tested: '0.172.0', modelsFound: 4, modelsKnown: 3, account: null, ...over })
/** Findings that reach this setup (they meet the status line, the launch). */
const finding = (id: string, severity: SentinelFinding['severity'], title: string, over: Partial<SentinelFinding> = {}): SentinelFinding => ({
  id, kind: severity === 'info' ? 'info' : 'compat', severity, title, evidence: `${title}: the release notes say the statusline JSON payload changes (stand-in evidence ${id}).`,
  affectedFeature: 'statusline', surface: 3, status: 'open', createdAt: Date.now() - HOUR, ccVersionTo: '2.1.332', ...over,
})
const snapOf = (harnesses: SentinelStateSnapshot['harnesses'], findings: SentinelFinding[]): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.332', analyzing: false, lastAnalysisAt: Date.now() - 12 * 60_000, lastAnalysisError: null, findings, harnesses,
})
const FINDINGS: SentinelFinding[] = [
  finding('e2e-h1', 'high', 'Statusline model.id renamed'),
  finding('e2e-w1', 'warn', 'Hook payload adds a field'),
  finding('e2e-i1', 'info', 'New effort level offered'),
  finding('e2e-m1', 'warn', 'Session file layout moved', { status: 'muted' }),
  finding('e2e-b1', 'warn', 'Rollout file name changed', { provider: B, ccVersionTo: '0.172.0' }),
]

/** The pointer off everything, so a shot shows no hover. */
const away = (): Promise<void> => page().mouse.move(2, 2)
/** At rest for a shot: the focus on the overlay itself (off any row, so no row shows its focus fill), the pointer away, then the wait. */
async function atRest(): Promise<void> {
  if (await overlay().count()) await overlay().focus()
  await away()
  await page().waitForTimeout(500)
}
/** What an open row paints: its lit layer's background and opacity, and its version's colour beside a closed row's. */
function litReading(open: string, closed: string): Promise<{ image: string; opacity: string; small: string; smallClosed: string }> {
  return row(open).evaluate((el, other) => {
    const layer = getComputedStyle(el, '::before')
    const small = (r: Element | null) => (r?.querySelector('.sen-ver') ? getComputedStyle(r.querySelector('.sen-ver')!).color : '')
    return { image: layer.backgroundImage, opacity: layer.opacity, small: small(el), smallClosed: small(document.querySelector(`[data-testid="sentinel-row-${other}"]`)) }
  }, closed)
}
async function closeAll(): Promise<void> {
  if (await overlay().count()) {
    if ((await overlay().getAttribute('data-open')) === 'true') await part().click()
    await expect(overlay()).toHaveCount(0, { timeout: 5_000 })
  }
}

test.describe('The Sentinel overlay, its marks and its Settings, beside mockup v4 (beta.36 lane SVS)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ seedExtra: seed })
    // Whatever the boot left open (a notice, a tour step), closed.
    for (let i = 0; i < 3; i++) { await page().keyboard.press('Escape'); await page().waitForTimeout(200) }
    // What main holds, read before this spec takes over (SENT39): the seeded finding of a change the app is proven to
    // handle was closed at the start, and is one of the findings the rows below are given (a dismissed one is not listed).
    const readState = (): Promise<SentinelStateSnapshot | null> => page().evaluate(() => (window as unknown as { electronAPI: { sentinel: { getState(): Promise<SentinelStateSnapshot | null> } } }).electronAPI.sentinel.getState())
    await expect.poll(async () => (await readState())?.findings.some((f) => f.id === HANDLED_SEEDED.id) ?? false, { timeout: 30_000 }).toBe(true)
    const held = (await readState())!.findings.filter((f) => f.id.startsWith(`${B}-update:`))
    record('handled-at-start', held.map((f) => ({ id: f.id, status: f.status, severity: f.severity, closedBy: f.closedBy })))
    const seeded = held.find((f) => f.id === HANDLED_SEEDED.id)
    // Closed, and a warning like every analysis finding: none is left in the file as breaking.
    expect([seeded?.status, seeded?.severity, seeded?.closedBy]).toEqual(['dismissed', 'warn', HANDLED_ENTRY])
    FINDINGS.push(...held)
    await takeOver(serviceStatus())
    await push(snapOf({ [A]: rec(), [B]: recB() }, FINDINGS))
    await expect(part()).toBeVisible({ timeout: 30_000 })
    await expect(page().locator(`.cap-logo[data-harness="${B}"]`)).toBeVisible({ timeout: 30_000 })
    await size(1600, 1000)
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('the overlay under the AICC group: a row each, the first open with its findings', async () => {
    await closeAll()
    await part().click()
    await expect(overlay()).toHaveAttribute('data-open', 'true')
    await expect(overlay().locator('[data-sen-h]')).toHaveCount(2)
    expect(await overlay().locator('[data-sen-h]').evaluateAll((els) => els.map((e) => e.getAttribute('data-sen-h')))).toEqual([A, B])
    await expect(row(A).locator(`[data-testid="sentinel-row-${A}-state"]`)).toHaveText('1 breaking')
    await expect(row(B).locator(`[data-testid="sentinel-row-${B}-state"]`)).toHaveText('1 warning')
    await row(A).locator(`[data-testid="sentinel-row-${A}-toggle"]`).click()
    await expect(row(A).locator(`[data-testid="sentinel-row-${A}-toggle"]`)).toHaveAttribute('aria-expanded', 'true')
    await expect(row(A).locator('[data-testid="sentinel-finding"]')).toHaveCount(4)
    await expect(row(A).locator(`[data-testid="sentinel-row-${A}-count"]`)).toHaveText('3')
    await expect(row(A).locator('[data-testid="sentinel-finding"][data-muted]')).toHaveCount(1)
    await expect(row(A).locator(`[data-testid="sentinel-row-${A}-account"]`)).toBeVisible()
    await expect(row(A)).toHaveAttribute('aria-current', 'true')
    // Each finding row: its dot, name, Mute, Dismiss and the chevron (no word that reads as closing it).
    await expect(row(A).locator('[data-testid="sentinel-finding-dismiss"]')).toHaveCount(4)
    await expect(row(A).locator('[data-testid="sentinel-finding-dismiss"]').first()).toHaveText('Dismiss')
    await expect(row(A).locator('[data-testid="sentinel-finding-open"]').first()).toHaveAttribute('aria-label', 'Details')
    expect(await row(A).locator('[data-testid="sentinel-finding-open"]').evaluateAll((els) => els.map((e) => e.textContent))).toEqual(['', '', '', ''])
    // The seeded finding of a handled change is closed: no finding row of the second assistant's update is listed.
    expect(await overlay().locator('[data-find]').evaluateAll((els, p) => els.filter((e) => (e.getAttribute('data-find') ?? '').startsWith(p)).length, `${B}-update:`)).toBe(0)
    await atRest()
    // The open row is lit as the design draws it: a bar at its left edge, a glow, the raised surface and a lit outline
    // (its ::before layer paints), and its small text is a step up from a closed row's.
    const lit = await litReading(A, B)
    record('lit-row', lit)
    expect(lit.image).not.toBe('none')
    expect(lit.opacity).toBe('1')
    expect(lit.small).not.toBe(lit.smallClosed)
    // Where it stands: under the title bar, at the right of the AICC group, as Services does.
    const box = await overlay().boundingBox()
    const group = await page().locator('[data-testid="status-group-aicc"]').boundingBox()
    record('findings', { overlay: box, group, width: box?.width })
    // The Services frame's width (380 px), as drawn.
    expect(Math.abs(box!.width - 380)).toBeLessThanOrEqual(4)
    expect(box!.y).toBeGreaterThanOrEqual(group!.y + group!.height)
    await overlay().screenshot({ path: path.join(OUT, 'sentinel-findings.png') })
    // The title bar with it open: the overlay under the AICC group beside Services, the Sentinel part pressed.
    await expect(part()).toHaveAttribute('aria-expanded', 'true')
    const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const left = Math.max(0, Math.min(group!.x, box!.x) - 12)
    const right = Math.min(drawn.width, Math.max(group!.x + group!.width, box!.x + box!.width) + 12)
    const bottom = Math.min(drawn.height, box!.y + box!.height + 12)
    await page().screenshot({ path: path.join(OUT, 'sentinel-in-titlebar.png'), clip: { x: left, y: 0, width: right - left, height: bottom } })
    // Dismiss on a finding (SENT39): the press reaches the channel main takes, with the value main already takes.
    await row(A).locator('[data-find="e2e-w1"] [data-testid="sentinel-finding-dismiss"]').click()
    await expect.poll(() => ctx!.app.evaluate(() => JSON.stringify((globalThis as unknown as { senCalls?: unknown[] }).senCalls ?? []))).toContain('["sentinel:setStatus",["e2e-w1","dismissed"]]')
    // Main sets the status and pushes the state: the finding is no longer listed and no longer counts.
    await push(snapOf({ [A]: rec(), [B]: recB() }, FINDINGS.map((f) => (f.id === 'e2e-w1' ? { ...f, status: 'dismissed' as const } : f))))
    await expect(row(A).locator('[data-testid="sentinel-finding"]')).toHaveCount(3)
    await expect(row(A).locator('[data-find="e2e-w1"]')).toHaveCount(0)
    await expect(row(A).locator(`[data-testid="sentinel-row-${A}-count"]`)).toHaveText('2')
    // One finding's details open (no new shot): the chevron turned, its name read whole (it goes on to more lines
    // when open and is one cut line when closed), then At, Since, what was found and Copy under the line.
    const opened = row(A).locator('[data-find="e2e-h1"]')
    await expect(opened.locator('.sen-find-n')).toHaveCSS('white-space', 'nowrap')
    await opened.locator('[data-testid="sentinel-finding-open"]').click()
    await expect(opened.locator('[data-testid="sentinel-finding-open"]')).toHaveAttribute('aria-expanded', 'true')
    await expect(opened).toHaveAttribute('data-open', '')
    await expect(opened.locator('.sen-find-n')).toHaveCSS('white-space', 'normal')
    await expect(opened.locator('[data-testid="sentinel-finding-evidence"]')).toBeVisible()
    await atRest()
    await overlay().screenshot({ path: path.join(OUT, 'sentinel-dismissed.png') })
    await opened.locator('[data-testid="sentinel-finding-open"]').click()
    await expect(opened.locator('[data-testid="sentinel-finding-open"]')).toHaveAttribute('aria-expanded', 'false')
    // Put back for the cases that follow.
    await push(snapOf({ [A]: rec(), [B]: recB() }, FINDINGS))
  })

  test('not checked on the set account: Limit reached, and Use offers the other profile', async () => {
    // A check that could not run, as main writes it: its code, and the time of the last check that ran stays.
    const failed = rec({ failed: 'limit' })
    const [stateA, voidA] = [`[data-testid="sentinel-row-${A}-state"]`, '[data-testid="sentinel-checks-void"]']
    const use = row(A).locator(`[data-testid="sentinel-row-${A}-use"]`)
    // Counting nothing, the row says not checked (the design's failed state), and so does the head, where the time stood.
    await push(snapOf({ [A]: failed, [B]: recB() }, FINDINGS.filter((f) => f.provider === B)))
    await expect(row(A).locator(stateA)).toHaveText('not checked')
    await expect(row(A).locator(`[data-testid="sentinel-row-${A}-why"] [data-reason]`)).toHaveText('Limit reached')
    await expect(row(A).locator(voidA)).toHaveText('not checked')
    await expect(row(A).locator('.sen-at')).toHaveCount(0)
    await expect(use).toBeVisible()
    await expect(use).toHaveAttribute('aria-label', 'Use Spare')
    record('offer', { label: await use.getAttribute('aria-label'), tip: await use.getAttribute('title') })
    await atRest()
    await overlay().screenshot({ path: path.join(OUT, 'sentinel-offer.png') })
    // Its findings kept (they still reach the setup): the row names them, so the row, its mark and the dot agree.
    await push(snapOf({ [A]: failed, [B]: recB() }, FINDINGS))
    await expect(row(A).locator(stateA)).toHaveText('1 breaking')
    await expect(row(A).locator(voidA)).toHaveText('not checked')
    await expect(row(A).locator('.sen-at')).toHaveCount(0)
    await expect(use).toBeVisible()
    await expect(part()).toHaveAttribute('data-state', 'down')
    await atRest()
    await overlay().screenshot({ path: path.join(OUT, 'sentinel-offer-findings.png') })
  })

  test('a row checking: its result says so, Re-run is busy', async () => {
    await size(1280, 720)
    await push(snapOf({ [A]: rec(), [B]: recB({ running: true }) }, FINDINGS))
    await expect(row(B).locator(`[data-testid="sentinel-row-${B}-state"]`)).toHaveText('checking')
    await expect(overlay().locator('[data-testid="sentinel-rerun"]')).toHaveAttribute('aria-busy', 'true')
    await expect(overlay()).toHaveAttribute('data-running', '')
    await atRest()
    await overlay().screenshot({ path: path.join(OUT, 'sentinel-checking.png') })
  })

  test('the marks: a red count on the first group, an amber one on the second, taking no width', async () => {
    await size(1600, 1000)
    await closeAll()
    // The pointer off the Sentinel part that closed it, so it is at rest (it speaks with its dot alone).
    await away()
    // No finding: each mark shut; the logos measured.
    await push(snapOf({ [A]: rec(), [B]: recB() }, []))
    const logo = (h: string) => page().locator(`.cap-logo[data-harness="${h}"]`)
    const widths = async () => Promise.all([A, B].map(async (h) => (await logo(h).boundingBox())!.width))
    const bare = await widths()
    await expect(mark(A)).toHaveAttribute('data-off', '')
    await push(snapOf({ [A]: rec(), [B]: recB() }, FINDINGS))
    await expect(mark(A)).not.toHaveAttribute('data-off', '')
    await expect(mark(A)).toHaveText('1')
    await expect(mark(A)).not.toHaveAttribute('data-tone', 'warn')
    await expect(mark(B)).toHaveText('1')
    await expect(mark(B)).toHaveAttribute('data-tone', 'warn')
    await away()
    await page().waitForTimeout(400)
    const marked = await widths()
    record('marks', { bare, marked, tipA: await mark(A).getAttribute('title'), tipB: await mark(B).getAttribute('title') })
    expect(marked).toEqual(bare)
    // Each mark stands over its group's top edge, and the group's clip does not
    // reach it: the point of a mark between its own top and the group's is the
    // mark itself (a group or a logo that became a containing block would clip it).
    const reach: Record<string, unknown> = {}
    for (const h of [A, B]) {
      const m = (await mark(h).boundingBox())!
      const g = (await page().locator(`[data-testid="status-group-${h}"]`).boundingBox())!
      expect(m.y).toBeLessThan(g.y)
      const hit = await page().evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-sen-mark]')?.getAttribute('data-sen-mark') ?? null, [m.x + m.width / 2, (m.y + g.y) / 2] as [number, number])
      reach[h] = { mark: m, group: g, hit }
      expect(hit).toBe(h)
    }
    record('marks-reach', reach)
    await away()
    await page().waitForTimeout(450)
    // The three groups whole: AICC, then each assistant's.
    const bar = (await page().locator('[data-testid="status-group-aicc"]').boundingBox())!
    const last = (await page().locator(`[data-testid="status-group-${B}"]`).boundingBox())!
    const left = Math.max(0, bar.x - 12)
    record('marks-clip', { aicc: bar, last })
    await page().screenshot({ path: path.join(OUT, 'sentinel-marks.png'), clip: { x: left, y: 0, width: last.x + last.width + 12 - left, height: bar.y + bar.height + 12 } })
    // A press opens Sentinel at that row.
    await mark(B).click()
    await expect(overlay()).toHaveAttribute('data-open', 'true')
    await expect(row(B).locator(`[data-testid="sentinel-row-${B}-toggle"]`)).toHaveAttribute('aria-expanded', 'true')
    await closeAll()
  })

  test('Settings, Sentinel: Enable Sentinel and an Account for each assistant, Auto first', async () => {
    await size(1280, 720)
    await page().locator('aside [data-tour="nav-settings"]').click()
    const section = page().locator('[data-testid="settings-sentinel"]')
    await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
    await expect(section.locator('[data-testid^="sentinel-account-"]')).toHaveCount(2)
    for (const h of [A, B]) {
      const select = section.locator(`[data-testid="sentinel-account-${h}"] select`)
      await expect(select.locator('option').first()).toHaveText('Auto')
      await expect(select).toHaveAttribute('aria-label', `${SENTINEL_HARNESS_NAME[h]} account for Sentinel`)
    }
    await expect(section.locator(`[data-testid="sentinel-account-${A}"] select`)).toHaveValue(HOME)
    await expect(section.locator(`[data-testid="sentinel-account-${B}"] select`)).toHaveValue('')
    await expect(section).not.toContainText('Auto-open')
    // Each row is named for its assistant, beside its logo.
    for (const h of [A, B]) await expect(section.locator(`[data-testid="sentinel-account-${h}"] > span`)).toHaveText(`${SENTINEL_HARNESS_NAME[h]} account`)
    await atRest()
    await section.screenshot({ path: path.join(OUT, 'sentinel-settings.png') })
  })
})
