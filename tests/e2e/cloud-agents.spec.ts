/**
 * Playwright E2E -- the page that keeps the view id cloud-agents: from
 * 2.1.3-beta.39 the Orchestration preview (cloud agents is retired in 2.1.3 and
 * replaced in a later version), with Earlier agents in its header (nothing lost).
 *
 * Runs against an isolated temp data dir (helpers/electron-app), seeded with a
 * saved agent list as an earlier version left it: a Claude Code agent a quit
 * left running (with a long saved output), and a finished Codex agent. Three
 * tests on the built app:
 *  1. the tab opens on the preview, its eight chapters walk by keyboard, the
 *     page makes no http or https request, and three is in one lazy chunk: the
 *     entry script out/renderer/index.html names holds no isWebGLRenderer;
 *  2. the pane holds at most one live WebGL context, repaints in place when
 *     the theme flips, shows its SVG paths on a forced loss and the canvas
 *     again on a restore, and leaves no live context when the tab is left;
 *     coming back makes exactly ONE new context (paneMade rises by one);
 *  3. with four shell tabs open, twenty visits to the tab and back lose no
 *     terminal context and leave no terminal blank, and make exactly twenty
 *     pane contexts (one per visit, none thrown away); the header keeps Close
 *     as its rightmost control and the eight chapters inside their strip
 *     (at 1280 by 720, where the pane is wide enough, and at 1366 by 768);
 *     Earlier agents then lists both saved agents read-only (at 1280 by 720,
 *     with the long output), and the saved file is byte for byte as it was.
 *
 * Whether the runner gives WebGL at all is probed first, before the page is
 * instrumented. When it does not, test 2 asserts the SVG path, logs that it was
 * the one that ran, and is skipped for its WebGL assertions by that one named
 * condition; the run says which path it took.
 */

import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import { createLocalTerminalConfig } from './helpers/config-editor'
import fs from 'fs'
import path from 'path'

/** Long enough that the dialog's output block must scroll inside a 1280 by 720 window. */
const LONG_OUTPUT = 'half way\n' + Array.from({ length: 400 }, (_, i) => `output line ${i + 1}: the imports are tidy`).join('\n')

/** CRLF and a four-space indent, which the app's own writes never use, so a
 *  rewrite of the file shows. */
const SAVED = JSON.stringify([
  { id: 'ca-running', name: 'Nightly tidy', description: 'Tidy the imports', status: 'running', createdAt: 1, updatedAt: 2, projectPath: 'C:\\dev\\p', provider: 'claude', output: LONG_OUTPUT },
  { id: 'ca-done', name: 'Docs', description: 'Write the docs', status: 'completed', createdAt: 3, updatedAt: 4, projectPath: 'C:\\dev\\p', provider: 'codex', output: 'done' },
], null, 4).replace(/\n/g, '\r\n') + '\r\n'

const RENDERER_OUT = path.resolve(__dirname, '../../out/renderer')

/** Put in the page once, before the pane or any shell tab exists (the app draws
 *  no canvas of its own at start): every WebGL context made after it, which
 *  canvas it is on, whether that canvas is on the page, and the losses it saw. */
const INSTRUMENT = (): void => {
  const w = window as any
  if (w.__gl) return
  type Rec = { canvas: HTMLCanvasElement; gl: any; pane: boolean; lostOnPage: number }
  const recs: Rec[] = []
  const peak = { pane: 0 }
  const original = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    const gl = (original as any).call(this, type, ...rest)
    if (gl && /webgl/.test(type) && !recs.some((r) => r.canvas === this)) {
      const rec: Rec = { canvas: this, gl, pane: this.classList.contains('nc-wires'), lostOnPage: 0 }
      // On the canvas itself, in the capture phase, so the app's own listeners cannot hide it.
      this.addEventListener('webglcontextlost', () => { if (this.isConnected) rec.lostOnPage++ }, true)
      recs.push(rec)
      if (rec.pane) peak.pane = Math.max(peak.pane, recs.filter((r) => r.pane && !r.gl.isContextLost()).length)
    }
    return gl
  } as typeof original
  w.__gl = {
    read: () => ({
      made: recs.length,
      paneMade: recs.filter((r) => r.pane).length,
      paneLive: recs.filter((r) => r.pane && !r.gl.isContextLost()).length,
      panePeak: peak.pane,
      // The canvases that are not the pane's (the terminals'): how many hold a lost context while on the
      // page, and every loss one of them saw while it was on the page.
      otherOnPageLost: recs.filter((r) => !r.pane && r.canvas.isConnected && r.gl.isContextLost()).length,
      otherLostOnPage: recs.filter((r) => !r.pane).reduce((n, r) => n + r.lostOnPage, 0),
    }),
  }
}

type Contexts = { made: number; paneMade: number; paneLive: number; panePeak: number; otherOnPageLost: number; otherLostOnPage: number }

let ctx: IsolatedApp
let page: IsolatedApp['page']
let webgl = false
const savedFile = () => path.join(ctx.dataDir, 'resources', 'CONFIG', 'cloud-agents.json')
const rail = () => page.locator('aside [data-tour="nav-cloud-agents"]')
const pagePanel = () => page.getByTestId('cloud-agents-page')
const pane = () => pagePanel().locator('.nc')
const chapterButtons = () => pane().locator('.nc-chapters button')
const gl = (): Promise<Contexts> => page.evaluate(() => (window as any).__gl.read())

/** The window at this size: set on the display and emulated, so the pane lays out the same on any runner. */
async function size(width: number, height: number): Promise<{ width: number; height: number }> {
  const area = await ctx.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await ctx.app.browserWindow(page)
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  try { await page.setViewportSize({ width, height }) } catch { /* not emulated: the window's own size stands */ }
  await page.waitForTimeout(500)
  return page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
}

/** The tab opened by its rail button, the pane drawn in it. */
async function visit(): Promise<void> {
  await rail().click()
  await expect(page.locator('[data-testid="page-tab"][data-page="cloud-agents"][aria-current="page"]')).toBeVisible({ timeout: 10_000 })
  await expect(pane().locator('h1')).toHaveText('Advanced Orchestration Preview', { timeout: 20_000 })
}

/** Back to the sessions by the pane's own Close. */
async function leave(): Promise<void> {
  await pagePanel().getByTestId('orchestration-preview-close').click()
  await expect(pagePanel()).toBeHidden({ timeout: 10_000 })
}

/** The header as it stands: where Close is against every other control on its row and the pane's edge, and
 *  whether the chapter strip holds all eight chapters without scrolling. */
const headerFacts = () => pane().evaluate((nc) => {
  const right = (el: Element | null) => el?.getBoundingClientRect().right ?? Number.NaN
  const strip = nc.querySelector('.nc-chapters') as HTMLElement
  const close = nc.querySelector('.nc-bar [aria-label=Close]')!.getBoundingClientRect()
  // The controls on Close's own row: in the tall layout the chapters are a second row, which has no bearing.
  const controls = [...nc.querySelectorAll('.nc-bar button, .nc-chapters button')].filter((c) => {
    const r = c.getBoundingClientRect()
    return r.top < close.bottom && r.bottom > close.top
  })
  return {
    paneWidth: Math.round(nc.getBoundingClientRect().width),
    paneHeight: Math.round(nc.getBoundingClientRect().height),
    closeRight: Math.round(right(nc.querySelector('.nc-bar [aria-label=Close]'))),
    otherRight: Math.round(Math.max(...controls.filter((c) => c.getAttribute('aria-label') !== 'Close').map(right))),
    paneRight: Math.round(nc.getBoundingClientRect().right),
    stripScroll: strip.scrollWidth,
    stripClient: strip.clientWidth,
  }
})

/** Close is the header's rightmost control and sits at the pane's edge, as on every other page. */
function expectCloseAtTheEnd(f: Awaited<ReturnType<typeof headerFacts>>, where: string): void {
  expect(f.closeRight, where + ': the header\'s controls end at Close, which is the rightmost').toBeGreaterThanOrEqual(f.otherRight)
  expect(f.paneRight - f.closeRight, where + ': Close sits at the pane\'s right edge').toBeLessThanOrEqual(24)
}

/** What the layout was, for the message of a canvas that never came. */
const layoutNow = () => page.evaluate(() => {
  const left = (n: string) => document.querySelector<HTMLElement>(`[data-node="${n}"]`)?.getBoundingClientRect().left ?? null
  return { innerWidth: window.innerWidth, innerHeight: window.innerHeight, maya: left('maya'), leo: left('leo'), theme: document.documentElement.dataset.theme ?? null }
})

test.describe.configure({ mode: 'serial' })

test.describe('Orchestration preview page', () => {
  test.beforeAll(async () => {
    test.setTimeout(150_000)
    ctx = await launchIsolatedApp({
      seedExtra: (dataDir) => fs.writeFileSync(path.join(dataDir, 'resources', 'CONFIG', 'cloud-agents.json'), SAVED),
    })
    page = ctx.page
    // Probe first (this canvas is made before the page is instrumented, so it is not counted).
    webgl = await page.evaluate(() => {
      const probe = document.createElement('canvas')
      const g = probe.getContext('webgl2')
      g?.getExtension('WEBGL_lose_context')?.loseContext()
      return !!g
    })
    console.log(`[orchestration-preview e2e] WebGL2 on this runner: ${webgl}`)
    await page.evaluate(INSTRUMENT)
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('opens on the preview, walks its eight chapters by keyboard, makes no network request, and keeps three in one lazy chunk', async () => {
    const requests: string[] = []
    const onRequest = (r: { url: () => string }): void => { if (/^https?:/i.test(r.url())) requests.push(r.url()) }
    page.on('request', onRequest)
    try {
      await size(1440, 900)
      await visit()
      await expect(rail()).toHaveAttribute('aria-label', 'Orchestration preview')
      await expect(pagePanel().getByTestId('orchestration-preview-fallback')).toHaveCount(0)
      const buttons = chapterButtons()
      await expect(buttons).toHaveCount(8)
      await expect(buttons.nth(0)).toHaveAttribute('aria-current', 'step')
      await buttons.nth(0).focus()
      for (let i = 1; i < 8; i++) {
        await page.keyboard.press('ArrowRight')
        await expect(buttons.nth(i), `chapter ${i + 1} after ArrowRight`).toHaveAttribute('aria-current', 'step')
        await expect(buttons.nth(i)).toBeFocused()
        await expect(buttons.nth(i - 1)).not.toHaveAttribute('aria-current', 'step')
      }
      await expect(buttons.nth(7)).toContainText('Status')
      await page.keyboard.press('Home')
      await expect(buttons.nth(0)).toHaveAttribute('aria-current', 'step')
      await leave()
      expect(requests, 'the page asked the network for something').toEqual([])
    } finally {
      page.off('request', onRequest)
    }

    // The built renderer: the entry script holds no three, and one lazy chunk does.
    const html = fs.readFileSync(path.join(RENDERER_OUT, 'index.html'), 'utf8')
    const entry = /<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/.exec(html)?.[1]
    expect(entry, 'the script out/renderer/index.html names').toBeTruthy()
    const entryFile = path.resolve(RENDERER_OUT, entry!)
    expect(fs.readFileSync(entryFile, 'utf8'), 'the entry script holds three').not.toContain('isWebGLRenderer')
    const assets = path.join(RENDERER_OUT, 'assets')
    const holding = fs.readdirSync(assets).filter((f) => f.endsWith('.js') && fs.readFileSync(path.join(assets, f), 'utf8').includes('isWebGLRenderer'))
    expect(holding.length, `the chunks that hold three: ${holding.join(', ')}`).toBe(1)
    expect(path.resolve(assets, holding[0]), 'the one chunk with three is not the entry').not.toBe(entryFile)
    console.log(`[orchestration-preview e2e] entry ${path.basename(entryFile)} ${fs.statSync(entryFile).size} B; lazy chunk ${holding[0]} ${fs.statSync(path.join(assets, holding[0])).size} B`)
  })

  test('draws with at most one WebGL context, repaints in place, shows its SVG paths on a loss and the canvas on a restore, and leaves none when the tab is left', async () => {
    await size(1440, 900)
    await visit()
    const svg = pane().locator('svg.nc-wires')
    const canvas = pane().locator('canvas.nc-wires')
    if (!webgl) {
      // The runner gives no WebGL2: the pane draws its SVG paths and makes no canvas.
      console.log('[orchestration-preview e2e] path that ran: SVG (no WebGL2 here)')
      test.info().annotations.push({ type: 'path', description: 'SVG: this runner gives no WebGL2' })
      await expect(svg).toBeVisible({ timeout: 15_000 })
      await expect(canvas).toHaveCount(0)
      expect((await gl()).made).toBe(0)
      await leave()
      test.skip(true, 'this runner gives no WebGL2: the SVG path ran and its WebGL assertions are skipped')
    }
    console.log('[orchestration-preview e2e] path that ran: WebGL')
    test.info().annotations.push({ type: 'path', description: 'WebGL' })

    // One live context, a canvas on the page and no SVG paths under it.
    try {
      await expect(canvas).toHaveCount(1, { timeout: 15_000 })
      await expect(canvas).toBeVisible({ timeout: 15_000 })
    } catch (e) {
      throw new Error(`the pane drew no canvas: ${JSON.stringify(await layoutNow())} ${JSON.stringify(await gl())}\n${String(e)}`)
    }
    await expect(svg).toHaveCount(0)
    await expect.poll(async () => (await gl()).paneLive).toBe(1)
    // The walk through every chapter keeps it at one.
    for (let i = 0; i < 8; i++) await chapterButtons().nth(i).click()
    await expect(chapterButtons().nth(7)).toHaveAttribute('aria-current', 'step')
    await chapterButtons().nth(0).click()
    await expect(canvas).toHaveCount(1)
    expect((await gl()).panePeak, 'live pane contexts at once').toBe(1)

    // A theme flip on the page's root repaints in place: the canvas says which theme it drew, and no context is made.
    const made = (await gl()).paneMade
    const was = await page.evaluate(() => document.documentElement.dataset.theme ?? '')
    const flipped = was === 'light' ? 'dark' : 'light'
    try {
      await expect(canvas).toHaveAttribute('data-drawn-theme', was)
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, flipped)
      await expect(canvas).toHaveAttribute('data-drawn-theme', flipped, { timeout: 10_000 })
      expect((await gl()).paneMade, 'a context made for the repaint').toBe(made)
    } finally {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, was)
    }
    await expect(canvas).toHaveAttribute('data-drawn-theme', was, { timeout: 10_000 })

    // A forced loss shows the SVG paths; a restore shows the canvas again.
    await page.evaluate(() => {
      const el = document.querySelector<HTMLCanvasElement>('.nc canvas.nc-wires')!
      const ext = el.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
      ;(window as any).__loseExt = ext
      ext.loseContext()
    })
    await expect(svg).toBeVisible({ timeout: 10_000 })
    await expect(canvas).toBeHidden()
    await page.evaluate(() => (window as any).__loseExt.restoreContext())
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await expect(svg).toHaveCount(0)

    // Leaving the tab leaves no live context of the pane; coming back makes exactly one.
    const madeBeforeLeaving = (await gl()).paneMade
    await leave()
    await expect.poll(async () => (await gl()).paneLive, { message: 'live pane contexts with the tab left' }).toBe(0)
    await visit()
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await expect.poll(async () => (await gl()).paneLive, { message: 'live pane contexts on coming back' }).toBe(1)
    // One made for the return, none made and thrown away: the page host sets every effect up again at a show.
    expect((await gl()).paneMade - madeBeforeLeaving, 'pane contexts made by one return').toBe(1)
    expect((await gl()).panePeak, 'live pane contexts at once, over the whole test').toBe(1)
    await leave()
    await expect.poll(async () => (await gl()).paneLive).toBe(0)
  })

  test('loses no terminal context over twenty visits with four shell tabs open, and Earlier agents lists both saved agents read-only', async () => {
    test.setTimeout(120_000)
    const drawn = await size(1280, 720)
    console.log(`[orchestration-preview e2e] window ${drawn.width}x${drawn.height}`)
    for (let i = 1; i <= 4; i++) {
      await createLocalTerminalConfig(page, { label: `Shell ${i}`, folder: ctx.dataDir })
      await page.locator('[data-testid="panel-tab-running"]').click()
      await expect(page.locator('.session-card').filter({ hasText: `Shell ${i}` }).first()).toBeVisible({ timeout: 20_000 })
    }
    await expect(page.locator('.session-card')).toHaveCount(4)
    const terminal = page.locator('[data-terminal-active]').first()
    await expect(terminal).toBeVisible({ timeout: 20_000 })
    const before = await gl()

    for (let visits = 1; visits <= 20; visits++) {
      await visit()
      await leave()
      await expect(terminal, `a terminal after visit ${visits}`).toBeVisible({ timeout: 10_000 })
    }
    // Every terminal canvas on the page holds a live context (none was blanked by a loss), and none saw a
    // loss while on the page.
    await expect.poll(async () => (await gl()).otherOnPageLost, { message: 'terminal canvases on the page with a lost context' }).toBe(0)
    const after = await gl()
    console.log(`[orchestration-preview e2e] contexts: before ${JSON.stringify(before)}; after ${JSON.stringify(after)}`)
    expect(after.otherLostOnPage - before.otherLostOnPage, 'losses seen by a terminal canvas on the page').toBe(0)
    if (webgl) {
      expect(after.paneMade - before.paneMade, 'pane contexts made over twenty visits (one each)').toBe(20)
      expect(after.panePeak, 'live pane contexts at once').toBeLessThanOrEqual(1)
      await expect.poll(async () => (await gl()).paneLive).toBe(0)
    }

    // Earlier agents: both saved agents, read-only; the long output stays inside the dialog.
    await visit()
    await expect(pagePanel().getByTestId('earlier-agents-count')).toHaveText('2')
    // The header with Earlier agents in it: Close is its rightmost control. The strip holds all eight chapters
    // where the pane is wide enough for them (1024 px), and always at 1366 by 768.
    const small = await headerFacts()
    console.log(`[orchestration-preview e2e] header at ${drawn.width}x${drawn.height}: ${JSON.stringify(small)}`)
    expectCloseAtTheEnd(small, '1280 by 720')
    if (small.paneWidth >= 1024) expect(small.stripScroll, 'the chapter strip scrolls (pane ' + small.paneWidth + ' px wide)').toBeLessThanOrEqual(small.stripClient + 1)
    const wide = await size(1366, 768)
    const bigger = await headerFacts()
    console.log(`[orchestration-preview e2e] header at ${wide.width}x${wide.height}: ${JSON.stringify(bigger)}`)
    expectCloseAtTheEnd(bigger, '1366 by 768')
    expect(bigger.stripScroll, 'the chapter strip scrolls (pane ' + bigger.paneWidth + ' px wide)').toBeLessThanOrEqual(bigger.stripClient + 1)
    await size(1280, 720)
    await pagePanel().getByTestId('earlier-agents-open').click()
    const dialog = page.getByTestId('earlier-agents-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Earlier agents' })).toBeVisible()
    const rows = dialog.getByTestId('earlier-agent-row')
    await expect(rows).toHaveCount(2)
    // Newest first: the finished agent, then the one a quit left running, which reads Stopped.
    await expect(rows.nth(0)).toContainText('Docs')
    await expect(rows.nth(0)).toContainText('Completed')
    await expect(rows.nth(1)).toContainText('Nightly tidy')
    await expect(rows.nth(1)).toContainText('Stopped')
    await expect(dialog.getByText('Running', { exact: true })).toHaveCount(0)
    await rows.nth(1).click()
    const detail = dialog.getByTestId('earlier-agent-detail')
    await expect(detail).toContainText('Tidy the imports')
    await expect(detail).toContainText('half way')
    // At 1280 by 720 with 400 lines of output: the dialog fits the window, and each copy button is on its
    // block's label line, so it is on screen with the block's top.
    const box = await dialog.boundingBox()
    const view = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    expect(box, 'the dialog has a box').not.toBeNull()
    expect(box!.y, 'the dialog starts on the window').toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height, 'the dialog ends on the window').toBeLessThanOrEqual(view.height + 1)
    expect(box!.x + box!.width, 'the dialog fits the window across').toBeLessThanOrEqual(view.width + 1)
    await expect(dialog.getByRole('button', { name: 'Copy prompt' })).toBeInViewport()
    await expect(dialog.getByRole('button', { name: 'Copy output' })).toBeInViewport()
    await dialog.getByTestId('earlier-agents-close').click()
    await expect(dialog).toHaveCount(0)
    expect(fs.readFileSync(savedFile(), 'utf8')).toBe(SAVED)
    await leave()
  })
})
