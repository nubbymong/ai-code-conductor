/**
 * 2.1.3-beta.44, lane SIDE44: the left panel with thirty cards, in the built app with its real stylesheet. Its lists draw
 * no scrollbar (on a Mac too, where the system draws its own over a list unless it is told not to: the list's width is read
 * beside its style); a chevron stands at the bottom while there is more below and at the top while there is more above; the
 * wheel moves the list, a press of a chevron moves it a page less a card, holding goes on to the end; Down walks the ring to
 * the last of the thirty and Up back, and Tab walks Saved, and each time the card is whole and not under a chevron.
 *
 * Thirty saved Terminal configs (a saved config starts nothing) and thirty restored tabs of an assistant this version of
 * the app does not have: each tab is a card in Running and starts no process, on any system. All names are made up.
 *
 * Where a chevron stands, a still fade lies under it over that edge, and takes no pointer events.
 *
 * Pictures of the left panel at the top, the middle and the end of Running, and at the top and in the middle of Saved, in
 * dark and light, one of Saved with a group just made and nothing in it,
 * and list-edges-readings.json go to LIST_EDGES_OUT (default test-results/list-edges). ci.yml keeps them as an artifact of
 * the run, on Windows, macOS and Linux.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'

const OUT = process.env.LIST_EDGES_OUT ?? path.resolve(__dirname, '../../test-results/list-edges')
const COUNT = 30
const two = (n: number): string => String(n).padStart(2, '0')
const NUMBERS = Array.from({ length: COUNT }, (_, i) => i + 1)
const COLOURS = ['mauve', 'violet', 'lavender', 'orchid', 'plum', 'indigo']

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[list-edges] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'list-edges-readings.json'), JSON.stringify(readings, null, 2))
}

function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  const shared = (n: number) => ({ identityColorKey: COLOURS[n % COLOURS.length], workingDirectory: work, color: '', sessionType: 'local' })
  const configs = NUMBERS.map((n) => ({ id: `cfg-${two(n)}`, label: `Project ${two(n)}`, shellOnly: true, ...shared(n) }))
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify(configs, null, 2))
  const sessions = NUMBERS.map((n) => ({ id: `edge-${two(n)}`, label: `Task ${two(n)}`, provider: 'example-assistant', ...shared(n) }))
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: 'edge-01', savedAt: Date.now() }, null, 2))
  // Tips off: the first tip docks under the list two seconds after a start, which moves the bottom chevron away from a
  // pointer that holds it, and a chevron dragged off lets go.
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, showTips: false }, null, 2))
  // The Allow Multi Spawn page a start with saved configs shows once: marked as offered, so the app opens on its own pages.
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }, null, 2))
}

const page = () => ctx!.page
const side = (): Locator => page().getByTestId('sidebar')
const running = (): Locator => page().getByTestId('running-list')
const saved = (): Locator => page().getByTestId('saved-list')
/** A list's chevrons stand beside it, in the one box around both. */
const up = (list: Locator): Locator => list.locator('xpath=..').getByTestId('list-edge-up')
const down = (list: Locator): Locator => list.locator('xpath=..').getByTestId('list-edge-down')
const fade = (list: Locator, way: 'up' | 'down'): Locator => list.locator('xpath=..').getByTestId(`list-fade-${way}`)

interface At { top: number; client: number; scroll: number; bar: number; style: string }
const at = (list: Locator): Promise<At> => list.evaluate((el) => ({
  top: Math.round(el.scrollTop), client: el.clientHeight, scroll: el.scrollHeight,
  // What a drawn bar takes of the list's width.
  bar: (el as HTMLElement).offsetWidth - el.clientWidth,
  style: getComputedStyle(el).scrollbarWidth,
}))
const scrollTo = (list: Locator, top: number): Promise<void> => list.evaluate((el, t) => { el.scrollTop = t }, top)

/** A card of a list: whether it is cut by the list's box, and whether a chevron lies over any of it. */
const place = (list: Locator, selector: string): Promise<{ cut: boolean; under: boolean; ringed: boolean }> => list.evaluate((el, sel) => {
  const card = el.querySelector(sel) as HTMLElement
  const c = card.getBoundingClientRect()
  const v = el.getBoundingClientRect()
  const chevrons = [...el.parentElement!.querySelectorAll(':scope > .ledge')].map((h) => h.getBoundingClientRect())
  return {
    cut: c.top < v.top - 0.5 || c.bottom > v.bottom + 0.5,
    under: chevrons.some((h) => h.bottom > c.top + 0.5 && h.top < c.bottom - 0.5),
    ringed: card.classList.contains('card-focus'),
  }
}, selector)

/** The three places a list is pictured at, each with the chevrons it must show there. */
async function goTo(list: Locator, where: 'top' | 'middle' | 'end'): Promise<void> {
  const { scroll, client } = await at(list)
  await scrollTo(list, where === 'top' ? 0 : where === 'end' ? scroll : Math.round((scroll - client) / 2))
  for (const [way, chevron, there] of [['up', up(list), where !== 'top'], ['down', down(list), where !== 'end']] as const) {
    await expect(chevron).toHaveCount(there ? 1 : 0)
    await expect(fade(list, way)).toHaveCount(there ? 1 : 0)
    if (there) await expect(fade(list, way)).toHaveCSS('pointer-events', 'none')
  }
}

test.describe('The left panel with no scrollbar, thirty cards', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ seedExtra: seed })
    const area = await ctx.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    const win = await ctx.app.browserWindow(ctx.page)
    await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) })
    const prompt = ctx.page.getByRole('dialog', { name: /Resume sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await ctx.page.getByTestId('panel-tab-running').click()
    await expect(running().locator('.session-card')).toHaveCount(COUNT, { timeout: 45_000 })
    await expect(side()).not.toHaveAttribute('data-swapping', /.*/)
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
    ctx = undefined
  })

  test('no scrollbar is drawn; at the top only Scroll down stands', async () => {
    await scrollTo(running(), 0)
    const read = await at(running())
    record('running-at-top', read)
    expect(read.scroll, JSON.stringify(read)).toBeGreaterThan(read.client + 100)
    expect(read.bar).toBe(0)
    expect(read.style).toBe('none')
    await expect(up(running())).toHaveCount(0)
    await expect(down(running())).toHaveCount(1)
    await expect(down(running())).toHaveAttribute('aria-label', 'Scroll down')
    const box = (await down(running()).boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24)
  })

  test('the wheel moves the list over a card and over each chevron alike, and right after a press on one; Scroll up comes', async () => {
    const reaches = (want: number, message: string) =>
      expect.poll(async () => Math.abs((await at(running())).top - want), { message }).toBeLessThanOrEqual(1)
    await scrollTo(running(), 0)
    await running().hover()
    await page().mouse.wheel(0, 200)
    await reaches(200, 'over a card')
    await expect(up(running())).toHaveCount(1)
    await down(running()).hover()
    await page().mouse.wheel(0, 200)
    await reaches(400, 'over Scroll down')
    await up(running()).hover()
    await page().mouse.wheel(0, -200)
    await reaches(200, 'over Scroll up')
    // A press leaves the pointer on the chevron: the wheel goes on from where the press took the list.
    const { client, scroll } = await at(running())
    const card = await running().locator('.session-card').first().evaluate((el) => (el as HTMLElement).offsetHeight)
    const pressed = Math.min(200 + Math.max(client - card, Math.ceil(client / 2)), scroll - client)
    await down(running()).click()
    await reaches(pressed, 'the press')
    await page().mouse.wheel(0, -200)
    await reaches(pressed - 200, 'right after a press')
  })

  test('a press moves a page less a card, both ways; holding goes on to the end; the list keeps the focus', async () => {
    await scrollTo(running(), 0)
    await running().focus()
    const card = await running().locator('.session-card').first().evaluate((el) => (el as HTMLElement).offsetHeight)
    const { client, scroll } = await at(running())
    const step = Math.min(Math.max(client - card, Math.ceil(client / 2)), scroll - client)
    await down(running()).click()
    await expect.poll(async () => Math.abs((await at(running())).top - step)).toBeLessThanOrEqual(1)
    record('press', { card, client, scroll, step, top: (await at(running())).top })
    await up(running()).click()
    await expect.poll(async () => (await at(running())).top).toBe(0)
    await expect(up(running())).toHaveCount(0)
    // That press took its chevron away: the keys still reach the list.
    await expect(running()).toBeFocused()
    await down(running()).hover()
    const held = await down(running()).boundingBox()
    await page().mouse.down()
    await expect(down(running())).toHaveCount(0, { timeout: 15_000 }).catch(async (error: unknown) => {
      // Where the chevron was pressed and where it is now, and how far the list got: what a stopped hold needs read.
      record('hold-stopped', { held, now: await down(running()).boundingBox(), list: await at(running()) })
      throw error
    })
    await page().mouse.up()
    const end = await at(running())
    expect(Math.abs(end.top - (end.scroll - end.client)), JSON.stringify(end)).toBeLessThanOrEqual(1)
    await expect(running()).toBeFocused()
  })

  test('Down to the last of the thirty and Up back: the ringed card is whole and under no chevron', async () => {
    test.setTimeout(90_000)
    await scrollTo(running(), 0)
    await running().focus()
    const clear = { cut: false, under: false, ringed: true }
    const card = (n: number) => `[data-session-id="edge-${two(n)}"]`
    for (const n of NUMBERS) {
      await page().keyboard.press('ArrowDown')
      await expect.poll(() => place(running(), card(n)), { message: `down to card ${n}` }).toEqual(clear)
    }
    await expect(down(running())).toHaveCount(0)
    // The list the keys are on has the app's own frame, thin and inside its box, not the system's; it is drawn over the box,
    // so that a card on an edge does not paint over it (the pictures of Running show it).
    await expect(running()).toHaveCSS('outline-style', 'none')
    expect(await running().evaluate((el) => {
      const frame = getComputedStyle(el.parentElement!, '::after')
      return { line: `${frame.borderTopWidth} ${frame.borderTopStyle}`, position: frame.position, pointer: frame.pointerEvents }
    })).toEqual({ line: '1px solid', position: 'absolute', pointer: 'none' })
    for (const n of [...NUMBERS].reverse().slice(1)) {
      await page().keyboard.press('ArrowUp')
      await expect.poll(() => place(running(), card(n)), { message: `up to card ${n}` }).toEqual(clear)
    }
    await expect(up(running())).toHaveCount(0)
  })

  test('the pictures of Running: top, middle and end, dark and light', async () => {
    await page().mouse.move(900, 400)
    const was = await page().evaluate(() => document.documentElement.dataset.theme ?? 'dark')
    for (const theme of ['dark', 'light']) {
      await page().evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      for (const where of ['top', 'middle', 'end'] as const) {
        await goTo(running(), where)
        await page().waitForTimeout(500)
        await side().screenshot({ path: path.join(OUT, `running-${where}-${theme}.png`), animations: 'disabled' })
      }
    }
    await page().evaluate((t) => { document.documentElement.dataset.theme = t }, was)
  })

  test('Saved: no scrollbar, and Tab brings each row in whole and under no chevron', async () => {
    test.setTimeout(90_000)
    await page().getByTestId('panel-tab-saved').click()
    await expect(side()).not.toHaveAttribute('data-swapping', /.*/)
    await expect(saved().locator('[data-testid="config-row"]')).toHaveCount(COUNT)
    await scrollTo(saved(), 0)
    const read = await at(saved())
    record('saved-at-top', read)
    expect(read.bar).toBe(0)
    expect(read.style).toBe('none')
    await expect(down(saved())).toHaveCount(1)
    await saved().locator('[data-config-id="cfg-01"]').focus()
    const seen = new Set<string>()
    // Each row takes the focus, and so does the button on it: two stops a row at the most.
    for (let i = 0; i < COUNT * 2 + 2; i++) {
      const focus = await saved().evaluate((el) => ({
        list: document.activeElement === el,
        row: el.contains(document.activeElement) ? document.activeElement!.closest('[data-config-id]')?.getAttribute('data-config-id') ?? null : null,
      }))
      // The hidden bar gives the list no tab stop of its own.
      expect(focus.list).toBe(false)
      if (focus.row === null) break
      seen.add(focus.row)
      await expect.poll(async () => {
        const p = await place(saved(), `[data-config-id="${focus.row}"]`)
        return { cut: p.cut, under: p.under }
      }, { message: `Tab at ${focus.row}` }).toEqual({ cut: false, under: false })
      await page().keyboard.press('Tab')
    }
    expect(seen.size).toBe(COUNT)
  })

  test('the pictures of Saved at the top and in the middle, dark and light', async () => {
    await page().evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page().mouse.move(900, 400)
    const was = await page().evaluate(() => document.documentElement.dataset.theme ?? 'dark')
    for (const theme of ['dark', 'light']) {
      await page().evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      for (const where of ['top', 'middle'] as const) {
        await goTo(saved(), where)
        await page().waitForTimeout(500)
        await side().screenshot({ path: path.join(OUT, `saved-${where}-${theme}.png`), animations: 'disabled' })
      }
    }
    await page().evaluate((t) => { document.documentElement.dataset.theme = t }, was)
  })

  // With sections gone this is the way to make a group: it is on the screen as soon as it has a name, with nothing in it.
  test('New, Group: the group is drawn with nothing in it, its count 0 and Start all off, whole and under no chevron', async () => {
    await page().getByTestId('new-button').click()
    await page().getByTestId('new-menu-group').click()
    await page().getByTestId('new-group-name').fill('Later')
    await page().getByTestId('new-group-ok').click()
    const block = saved().locator('[data-group-id]')
    await expect(block).toHaveCount(1)
    await expect(block.locator('.q2-count')).toHaveText('0')
    await expect(block.getByTestId('group-header-start-all')).toBeDisabled()
    await expect.poll(async () => {
      const p = await place(saved(), '[data-group-id]')
      return { cut: p.cut, under: p.under }
    }).toEqual({ cut: false, under: false })
    await page().mouse.move(900, 400)
    await side().screenshot({ path: path.join(OUT, 'saved-empty-group.png'), animations: 'disabled' })
  })
})
