/**
 * The Agent tools page, as the approved "Agent tools" mockup v2 draws it
 * (2.1.3-beta.39, lane AGT39 PR 2; canvas 33df554d), in the built app with
 * its real stylesheet. jsdom lays nothing out and draws no colour: the unit
 * tests pin the page's parts and rules (agent-tools-page.test.tsx), and this
 * reads what they give, and takes the review's screenshots.
 *
 *  1. The page, opened from the rail at 1280 by 800: one tray 640 px wide
 *     with its head row (the name, On, the master switch named by it) and
 *     five rows in the mockup's order (Vision, Agent Canvas, the two review
 *     tools, Host screenshots), each with its icon, its whole name, its
 *     state word and a switch named by the name; Agent Canvas has no switch
 *     and reads Always on; no row shows a machine (nothing is using a tool)
 *     and no row's name is cut. A review that cannot run reads one word from
 *     the short list, its switch off and disabled, its reason as its title.
 *     Its screenshots, dark and light.
 *  2. The switches: Vision pressed Off then On, and the Claude review switch
 *     the same when it can run here (else it is read as the blocked row it
 *     is); then the master pressed Off: the rows inert and dimmed, every
 *     switch where it was, Agent Canvas reading Off; then On. The master-off
 *     screenshots, dark and light.
 *  3. The other users of the shared off switch (2.1.3-beta.38 gave it a thin
 *     ring): the GitHub account's feature rows and the app-wide features
 *     (Settings, GitHub, the account seeded here) and the Providers card
 *     (Settings, Accounts). Each off switch is shot with its ring as built
 *     and with its ring taken off in the page (the look before), in the dark
 *     and the light theme, and the ring is read: drawn, then gone.
 *
 * Settings, General draws no Built-in Tools section (asserted): each
 * switch has one home, this page.
 *
 * The light theme is stamped on the page the way the app's theme controller
 * stamps it (data-theme on the document element), and read back from a
 * colour that differs.
 *
 * The shots and agent-tools-readings.json go to AGENT_TOOLS_E2E_OUT (default
 * test-results/agent-tools); each reading is printed as one `[agent-tools]`
 * line. It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the
 * Windows runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'

const OUT = process.env.AGENT_TOOLS_E2E_OUT ?? path.resolve(__dirname, '../../test-results/agent-tools')
const ACCOUNT_ID = 'e2e-profile'
/** What a review row's state word can be: On or Off, or one reason from the
 *  short list (the provider-off words are the provider's name and off). */
const REVIEW_WORD = /^(On|Off|Checking|Not set up|No account|Unavailable|[A-Za-z ]+ off)$/

let ctx: IsolatedApp | undefined
const page = (): Page => ctx!.page
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[agent-tools] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'agent-tools-readings.json'), JSON.stringify(readings, null, 2))
}

/** One GitHub account, signed in by nothing (no token), so the Settings,
 *  GitHub page draws its feature rows for it. */
function seed(dataDir: string): void {
  const file = path.join(dataDir, 'resources', 'CONFIG', 'github-config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
  const now = Date.now()
  config.authProfiles = {
    [ACCOUNT_ID]: {
      id: ACCOUNT_ID, kind: 'pat-classic', label: 'E2E account', username: 'e2e-user',
      scopes: [], capabilities: [], createdAt: now, lastVerifiedAt: now, expiryObservable: false,
    },
  }
  config.defaultAuthProfileId = ACCOUNT_ID
  fs.writeFileSync(file, JSON.stringify(config, null, 2))
}

/** The window on the primary display at this size, shown, so it is laid out
 *  and drawn; the runner's screen can be smaller than the size asked, so the
 *  page is also laid out at that size where Playwright can set it, and what
 *  was drawn is recorded. The shots are named by what was asked. */
async function size(width: number, height: number): Promise<{ width: number; height: number }> {
  const app = ctx!.app
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page())
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  let emulated = true
  try { await page().setViewportSize({ width, height }) } catch { emulated = false }
  await page().waitForTimeout(600)
  const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  record(`size-${width}x${height}`, { asked: { width, height }, workArea: { width: area.width, height: area.height }, emulated, drawn })
  return drawn
}

/** The pointer off the rail and every control, on the empty page under the
 *  tray, so no tooltip (the rail's) and no hover is in a picture of the page. */
async function pointerAway(): Promise<void> {
  const box = await tray().boundingBox()
  if (!box) return
  const height = await page().evaluate(() => window.innerHeight)
  await page().mouse.move(box.x + box.width / 2, Math.min(box.y + box.height + 60, height - 40))
  await page().waitForTimeout(250)
}

/** A screenshot into the output folder, and attached to the test. A picture of
 *  the whole page is taken with the pointer away from it. */
async function shoot(name: string, target?: Locator): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, name)
  if (target) await target.screenshot({ path: file })
  else {
    await pointerAway()
    await page().screenshot({ path: file })
  }
  await test.info().attach(name, { path: file, contentType: 'image/png' })
}

type Theme = 'dark' | 'light'

/** The theme as the app's controller stamps it, read back from the page's own
 *  background so a stamp that took no effect fails here. */
async function setTheme(theme: Theme): Promise<string> {
  await page().evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
  await page().waitForTimeout(300)
  const read = await page().evaluate(() => ({ theme: document.documentElement.dataset.theme, back: getComputedStyle(document.body).backgroundColor }))
  expect(read.theme).toBe(theme)
  return read.back
}

const tray = (): Locator => page().locator('[data-testid="mcp-tools"]')
const rowIds = (): Promise<string[]> => page().locator('[data-testid="tools-list"] > [data-testid^="tool-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid') ?? ''))
const state = (id: string): Locator => page().locator(`[data-testid="${id}-state"]`)
const switchOf = (id: string): Locator => page().locator(`[data-testid="${id}-switch"]`)

async function openAgentTools(): Promise<void> {
  await page().locator('aside [data-tour="nav-vision"]').click()
  await expect(page().locator('[data-testid="page-tab"][data-page="vision"][aria-current="page"]')).toBeVisible({ timeout: 20_000 })
  await expect(tray()).toBeVisible({ timeout: 20_000 })
}

test.beforeAll(async () => {
  test.setTimeout(180_000)
  ctx = await launchIsolatedApp({ seedExtra: seed })
  // Any first-launch modal.
  for (let i = 0; i < 4; i++) {
    await page().keyboard.press('Escape')
    await page().waitForTimeout(200)
  }
  await size(1280, 800)
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  await closeIsolatedApp(ctx)
})

test.describe('the Agent tools page (mockup v2)', () => {
  test('one tray: the head row and five rows in order, each with its icon, its whole name, its state word and a switch named by it; no machine; no cut name', async () => {
    test.setTimeout(120_000)
    await openAgentTools()
    // The head row: the name, its word, the master switch named by the name.
    await expect(page().locator('[data-testid="tools-label"]')).toHaveText('Agent tools')
    await expect(state('tools-master')).toHaveText('On')
    await expect(page().getByRole('switch', { name: 'Agent tools', exact: true })).toHaveAttribute('aria-checked', 'true')
    // The five rows, in the mockup's order: the first, the second and the last
    // are named; the two between are the review tools (their ids end in -review).
    const ids = await rowIds()
    record('rows', ids)
    expect(ids).toHaveLength(5)
    expect([ids[0], ids[1], ids[4]]).toEqual(['tool-vision', 'tool-canvas', 'tool-host-screenshots'])
    expect(ids[2]).toMatch(/^tool-[a-z]+-review$/)
    expect(ids[3]).toMatch(/^tool-[a-z]+-review$/)
    // Each row: an icon, its whole name, its state word.
    const names: string[] = []
    for (const id of ids) {
      await expect(page().locator(`[data-testid="${id}-icon"]`)).toBeVisible()
      const name = (await page().locator(`[data-testid="${id}-name"]`).innerText()).trim()
      names.push(name)
      expect(name.length, `${id} has a name`).toBeGreaterThan(0)
      await expect(state(id)).toBeVisible()
    }
    expect(names[0]).toBe('Vision')
    expect(names[1]).toBe('Agent Canvas')
    expect(names[4]).toBe('Host screenshots')
    record('names', names)
    // Every switch is named by the name beside it; Agent Canvas has none.
    for (const id of ids) {
      const name = names[ids.indexOf(id)]
      if (id === 'tool-canvas') {
        await expect(page().locator(`[data-testid="${id}"] [role="switch"]`)).toHaveCount(0)
        await expect(state(id)).toHaveText('Always on')
      } else {
        await expect(page().locator(`[data-testid="${id}"]`).getByRole('switch', { name, exact: true })).toHaveCount(1)
      }
    }
    // The words: Vision and Host screenshots are On; a review reads On or one
    // reason, its switch off and disabled with the reason in its title when it
    // cannot run.
    await expect(state('tool-vision')).toHaveText('On')
    await expect(state('tool-host-screenshots')).toHaveText('On')
    const reviews: Record<string, unknown> = {}
    for (const id of [ids[2], ids[3]]) {
      const word = (await state(id).innerText()).trim()
      expect(word, `${id}: one word from the short list`).toMatch(REVIEW_WORD)
      const sw = switchOf(id)
      const blocked = !(await sw.isEnabled())
      const title = await sw.getAttribute('title')
      if (blocked) {
        await expect(sw).toHaveAttribute('aria-checked', 'false')
        expect(['On', 'Off']).not.toContain(word)
        expect((title ?? '').length, `${id}: a blocked review keeps its reason as its title`).toBeGreaterThan(0)
      } else {
        expect(['On', 'Off']).toContain(word)
      }
      reviews[id] = { word, blocked, title }
    }
    record('reviews', reviews)
    // Nothing is using a tool in a fresh app: no machine, no label.
    await expect(page().locator('[data-testid$="-in-use"] [data-testid*="-machine-"]')).toHaveCount(0)
    await expect(page().locator('[data-testid$="-in-use-label"]')).toHaveCount(0)
    // The tray's width and no cut name: each name whole in its column.
    const box = await tray().evaluate((el) => el.getBoundingClientRect().width)
    const cut = await page().locator('[data-testid="tools-list"] [data-testid$="-name"]').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))
    const drawn = await page().evaluate(() => window.innerWidth)
    record('tray', { width: box, drawn, cut })
    expect(cut, 'no row name is cut').toEqual([])
    if (drawn >= 1280) expect(Math.abs(box - 640), 'the tray is 640 px wide').toBeLessThanOrEqual(1)
    else expect(box).toBeLessThanOrEqual(640.5)
    await shoot('agent-tools-dark.png')
    const lightBackground = await setTheme('light')
    record('light-background', lightBackground)
    await shoot('agent-tools-light.png')
    expect(await setTheme('dark'), 'the two themes differ').not.toBe(lightBackground)
  })

  test('the switches: Vision, a review when it can run, then the master off and on', async () => {
    test.setTimeout(120_000)
    await openAgentTools()
    // Vision: Off, then On.
    const vision = switchOf('tool-vision')
    await vision.click()
    await expect(vision).toHaveAttribute('aria-checked', 'false')
    await expect(state('tool-vision')).toHaveText('Off')
    await vision.click()
    await expect(vision).toHaveAttribute('aria-checked', 'true')
    await expect(state('tool-vision')).toHaveText('On')
    // The Claude review switch: Off then On when it can run here; else the
    // blocked row it is (read in the first test) cannot be pressed.
    const review = switchOf('tool-claude-review')
    if (await review.isEnabled()) {
      await review.click()
      await expect(review).toHaveAttribute('aria-checked', 'false')
      await expect(state('tool-claude-review')).toHaveText('Off')
      await review.click()
      await expect(review).toHaveAttribute('aria-checked', 'true')
      await expect(state('tool-claude-review')).toHaveText('On')
      record('claude-review-pressed', true)
    } else {
      await expect(review).toBeDisabled()
      await expect(review).toHaveAttribute('aria-checked', 'false')
      record('claude-review-pressed', false)
    }
    // The master off: rows inert and dimmed, each switch where it was, Agent
    // Canvas reading Off.
    const ids = await rowIds()
    const positions = async (): Promise<(string | null)[]> => Promise.all(ids.filter((id) => id !== 'tool-canvas').map((id) => switchOf(id).getAttribute('aria-checked')))
    const before = await positions()
    const words = await Promise.all(ids.map(async (id) => (await state(id).innerText()).trim()))
    await page().locator('[data-testid="tools-master-switch"]').click()
    await expect(state('tools-master')).toHaveText('Off')
    const list = page().locator('[data-testid="tools-list"]')
    await expect(list).toHaveAttribute('inert', '')
    await expect(list).toHaveClass(/opacity-40/)
    await expect(state('tool-canvas')).toHaveText('Off')
    expect(await positions()).toEqual(before)
    const offWords = await Promise.all(ids.map(async (id) => (await state(id).innerText()).trim()))
    expect(offWords, 'only Agent Canvas changes its word').toEqual(words.map((w, i) => (ids[i] === 'tool-canvas' ? 'Off' : w)))
    // Let the 220 ms dimming settle before the shots.
    await page().waitForTimeout(500)
    await shoot('agent-tools-master-off-dark.png')
    await setTheme('light')
    await shoot('agent-tools-master-off-light.png')
    await setTheme('dark')
    await page().locator('[data-testid="tools-master-switch"]').click()
    await expect(state('tools-master')).toHaveText('On')
    await expect(list).not.toHaveAttribute('inert', '')
    await expect(state('tool-canvas')).toHaveText('Always on')
  })

  test('Settings, General has no Built-in Tools section: each switch has one home', async () => {
    test.setTimeout(120_000)
    await page().locator('aside [data-tour="nav-settings"]').click()
    await expect(page().locator('[data-testid="page-tab"][data-page="settings"][aria-current="page"]')).toBeVisible({ timeout: 20_000 })
    await page().getByRole('navigation').getByRole('button', { name: 'General', exact: true }).click()
    await expect(page().getByText('Built-in Tools')).toHaveCount(0)
    await expect(page().locator('[data-testid="builtin-tools-master"]')).toHaveCount(0)
    await expect(page().locator('[data-testid="builtin-tools-list"]')).toHaveCount(0)
  })
})

/** An off switch in `scope`: the first one already off, else the first one,
 *  pressed. Its row is the ancestor `row` names. */
async function offSwitch(scope: Locator): Promise<Locator> {
  const all = scope.locator('[role="switch"]')
  await expect(all.first()).toBeVisible({ timeout: 20_000 })
  const off = scope.locator('[role="switch"][aria-checked="false"]')
  if ((await off.count()) === 0) {
    await all.first().click()
    await expect(scope.locator('[role="switch"][aria-checked="false"]').first()).toBeVisible({ timeout: 20_000 })
  }
  return scope.locator('[role="switch"][aria-checked="false"]').first()
}

/** The ring's pair for one off switch, in each theme: its row with the ring
 *  as built, then with the ring taken off in the page (the look before). The
 *  ring is read: drawn, then gone. */
async function ringPair(surface: string, sw: Locator, row: Locator): Promise<void> {
  await expect(sw).toHaveClass(/switch-off-ring/)
  const light = await setTheme('light')
  const dark = await setTheme('dark')
  expect(light, 'the two themes differ').not.toBe(dark)
  const ring: Record<string, unknown> = {}
  for (const theme of ['dark', 'light'] as const) {
    await setTheme(theme)
    const drawn = await sw.evaluate((el) => getComputedStyle(el).boxShadow)
    expect(drawn, `${surface} ${theme}: the ring is drawn`).not.toBe('none')
    await shoot(`${surface}-ring-${theme}.png`, row)
    await sw.evaluate((el) => el.classList.remove('switch-off-ring'))
    await page().waitForTimeout(350)
    const gone = await sw.evaluate((el) => getComputedStyle(el).boxShadow)
    expect(gone, `${surface} ${theme}: the ring is gone with its class`).toBe('none')
    await shoot(`${surface}-no-ring-${theme}.png`, row)
    await sw.evaluate((el) => el.classList.add('switch-off-ring'))
    await page().waitForTimeout(350)
    ring[theme] = { drawn, gone }
  }
  await setTheme('dark')
  record(`ring-${surface}`, ring)
}

test.describe('the other users of the shared off switch (the ring, before and after)', () => {
  test('Settings, GitHub: an account\'s feature row and an app-wide feature', async () => {
    test.setTimeout(120_000)
    await page().locator('aside [data-tour="nav-settings"]').click()
    await expect(page().locator('[data-testid="page-tab"][data-page="settings"][aria-current="page"]')).toBeVisible({ timeout: 20_000 })
    await page().getByRole('button', { name: 'GitHub', exact: true }).click()
    await expect(page().getByText('E2E account').first()).toBeVisible({ timeout: 20_000 })
    const account = page().locator('section', { has: page().getByRole('heading', { name: 'Accounts', exact: true }) })
    const accountSwitch = await offSwitch(account)
    await ringPair('github-account', accountSwitch, accountSwitch.locator('xpath=ancestor::div[contains(@class,"settings-panel")][1]'))
    const appWide = page().locator('section', { has: page().getByRole('heading', { name: 'App-wide (no auth)', exact: true }) })
    const appWideSwitch = await offSwitch(appWide)
    await ringPair('github-appwide', appWideSwitch, appWideSwitch.locator('xpath=ancestor::div[contains(@class,"settings-card")][1]'))
  })

  test('Settings, Accounts: a provider\'s switch in the Providers card', async () => {
    test.setTimeout(120_000)
    await page().locator('aside [data-tour="nav-settings"]').click()
    await expect(page().locator('[data-testid="page-tab"][data-page="settings"][aria-current="page"]')).toBeVisible({ timeout: 20_000 })
    await page().getByRole('navigation').getByRole('button', { name: 'Accounts', exact: true }).click()
    const rows = page().locator('[data-testid^="provider-row-"]').filter({ has: page().locator('[role="switch"][aria-checked="false"]') })
    await expect(rows.first()).toBeVisible({ timeout: 20_000 })
    const row = rows.first()
    await ringPair('providers', row.locator('[role="switch"][aria-checked="false"]').first(), row)
  })
})
