/**
 * What the graphics process holds as the tabs are changed, in the built app
 * (#848; 2.1.3-beta.43, lane MEM43).
 *
 * The terminal on screen draws with a WebGL context of its own, taken off when
 * its tab is left (and one more while the earlier lines lie over it). A context
 * that was taken off is given back at once (terminalWebgl.ts). For 1, 6 and 12
 * plain terminals (no assistant, no session helper), each filled, this reads
 * after each tab was shown once (0 rounds), after one round and after five
 * rounds through the tabs with the same tab shown at the end, after two forced
 * collections, and after a minute at rest. With one tab, the earlier lines are
 * opened and closed as well. At each step: the number of WebGL contexts made,
 * still alive and not lost (the page's getContext is wrapped and holds weak
 * references), and the memory of the graphics and window processes
 * (app.getAppMetrics; private bytes are Windows only). The runner's graphics kind
 * is recorded: a runner without a graphics card draws in software, where the
 * buffers lie in the graphics process itself, and no reading says what a real
 * card's driver adds.
 *
 * Judged, all with no forced collection: after any tab change no more than one
 * context is not lost (the shown terminal's); the graphics process after five
 * rounds holds no more than 20 per cent over what it held after one; the
 * earlier lines' context is given back as they are let go of; and a tab shown
 * again draws the text it drew before (a cut of its first rows is compared
 * pixel by pixel).
 *
 * The counting is installed after the app has started and before any terminal is
 * made (the premise is asserted), so every terminal's context is counted.
 *
 * And one picture (2.2.0-rc.1): a Codex tab on a stand-in that leaves the cursor
 * on a letter, with GPU rendering on and off and Cursor Style Block. The cell
 * under the cursor is compared pixel by pixel with the same letter two rows
 * lower.
 *
 * It runs on a dispatch of CI only (ci.yml, input terminal_memory, windows-2025
 * and macos-15, the job of terminal-memory.spec.ts), with retries off. Readings
 * go to graphics-readings.json under MEMORY_E2E_OUT when the job names it (else
 * the test's output folder), and each is printed as one `[terminal-graphics]`
 * line.
 */
import { test, expect, type CDPSession } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { installFakeCodex, fakeCodexEnv, FAKE_CODEX_VERSION } from './helpers/fake-codex'
import { seedCodexAccount, fakeDirOf, createCodexConfig, openSession } from './helpers/codex-mode'
import { TERMINAL_SCROLLBACK_LINES } from '../../src/shared/terminal-scrollback'

/** How many tabs each run has: 1 says what one context costs, 6 and 12 how it grows with the tabs. */
const TAB_COUNTS = [1, 6, 12]
const ROUNDS = 5
const REST_MS = 60_000
/** More lines than a terminal keeps, so the earlier lines have something to draw. */
const PRINTED = TERMINAL_SCROLLBACK_LINES + 500
const WIDTH = 1920
const HEIGHT = 1000
/** Contexts not lost that any tab change may leave: the shown terminal's alone. No earlier lines are open at a tab change; their step judges its own. */
const CONTEXTS_ALLOWED = 1
/** How far over its first round the graphics process may be after all of them. */
const GRAPHICS_GROWTH_ALLOWED = 1.2
/** Of the cut's pixels: how many may differ after a tab is shown again, and how many must hold drawn text. */
const CUT_DIFFER_ALLOWED = 0.005
const CUT_DRAWN_AT_LEAST = 0.02
/** Of one cell's pixels: how many must hold the drawn letter, and how many may differ between its two places. */
const LETTER_DRAWN_AT_LEAST = 0.05
const LETTER_DIFFER_ALLOWED = 0.02
const LETTER_SHOTS = 3
/** For a runner whose page gets no WebGL2 as the app starts: the software renderer is allowed for this check alone. */
const SOFTWARE_GL = ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']
const COLORS = ['#89b4fa', '#a6e3a1', '#f9e2af']

let ctx: IsolatedApp | undefined
let cdp: CDPSession | null = null

interface Contexts { made: number; alive: number; notLost: number; inPage: number; shown: string | null }

function out(): string {
  const dir = process.env.MEMORY_E2E_OUT || test.info().outputPath('terminal-graphics')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Kept in the file as each is read, so a later failure loses none. A worker Playwright starts again reads what is there. */
function record(key: string, value: unknown): void {
  console.log(`[terminal-graphics] ${key} ${JSON.stringify(value)}`)
  const file = path.join(out(), 'graphics-readings.json')
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown> : {}
  all[key] = value
  fs.writeFileSync(file, JSON.stringify(all, null, 2))
}

/** Prints `count` numbered lines, then a mark. */
function fillScript(): string {
  return [
    'const count = Number(process.argv[2])',
    "let text = ''",
    "for (let i = 1; i <= count; i++) text += 'line ' + String(i).padStart(6, '0') + ' ' + 'x'.repeat(40) + String.fromCharCode(10)",
    // The mark is put together here, so the typed command never holds it.
    "process.stdout.write(text + 'GFX' + 'DONE' + String.fromCharCode(10))",
    '',
  ].join('\n')
}

/** Plain terminals to restore, the first shown. */
function seed(dataDir: string, ids: string[]): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, 'fill.js'), fillScript())
  const sessions = ids.map((id, i) => ({
    id, label: `Graphics ${i + 1}`, workingDirectory: work, color: COLORS[i % COLORS.length], sessionType: 'local', provider: 'claude', shellOnly: true,
  }))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: ids[0], savedAt: Date.now() }, null, 2))
}

/** The window at this width on the primary display, shown, and the page laid out at it. */
async function setWidth(width: number): Promise<void> {
  const { app, page } = ctx!
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page)
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(HEIGHT, area.height) })
  try { await page.setViewportSize({ width, height: HEIGHT }) } catch { /* the window's own size is used; the next line reads it */ }
  await expect.poll(() => page.evaluate(() => window.innerWidth), { message: `the page is ${width} px wide`, timeout: 15_000 }).toBe(width)
}

/** What draws on this runner, read on a context of its own that is let go of at once (not counted). */
async function graphicsKind(): Promise<{ webgl2: boolean; [key: string]: unknown }> {
  const drawn = await ctx!.page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return { webgl2: false }
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const kind = {
      webgl2: true,
      vendor: String(gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
      renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      devicePixelRatio: window.devicePixelRatio,
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return kind
  })
  const status = await ctx!.app.evaluate(({ app }) => app.getGPUFeatureStatus() as unknown as Record<string, string>)
  return { ...drawn, status }
}

/** Every WebGL context the page makes from here on is counted and held weakly. */
async function countContexts(): Promise<void> {
  await ctx!.page.evaluate(() => {
    const w = window as unknown as { __gl: Array<WeakRef<WebGL2RenderingContext>> }
    w.__gl = []
    const seen = new WeakSet<object>()
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (original as (this: HTMLCanvasElement, ...a: unknown[]) => unknown).apply(this, args)
      if (context && (args[0] === 'webgl2' || args[0] === 'webgl') && !seen.has(context as object)) {
        seen.add(context as object)
        w.__gl.push(new WeakRef(context as WebGL2RenderingContext))
      }
      return context
    } as typeof original
  })
}

const contexts = (): Promise<Contexts> => ctx!.page.evaluate(() => {
  const made = (window as unknown as { __gl: Array<WeakRef<WebGL2RenderingContext>> }).__gl
  let alive = 0
  let notLost = 0
  let inPage = 0
  let shown: string | null = null
  for (const ref of made) {
    const gl = ref.deref()
    if (!gl) continue
    alive++
    if (!gl.isContextLost()) notLost++
    const canvas = gl.canvas as HTMLCanvasElement
    if (canvas.isConnected) {
      inPage++
      shown = `${canvas.width}x${canvas.height}`
    }
  }
  return { made: made.length, alive, notLost, inPage, shown }
})

interface Proc { type: string; workingSetKB: number; privateKB?: number }

const processes = (): Promise<Proc[]> => ctx!.app.evaluate(({ app }) => app.getAppMetrics()
  .filter((m) => m.type === 'GPU' || m.type === 'Tab')
  .map((m) => ({ type: m.type, workingSetKB: m.memory.workingSetSize, privateKB: m.memory.privateBytes })))

/** Two frames drawn: what a click or a key changed is on screen. */
const frames = (): Promise<void> => ctx!.page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

/** The graphics process's memory: its private bytes where they are given (Windows), else its working set. */
const graphicsKB = (list: Proc[]): number => list.filter((p) => p.type === 'GPU').reduce((sum, p) => sum + (p.privateKB ?? p.workingSetKB), 0)

/** The contexts and the processes now, recorded under `tag`. */
async function reading(tag: string): Promise<Contexts & { graphicsKB: number }> {
  await frames()
  const now = await contexts()
  const list = await processes()
  record(tag, { contexts: now, processes: list })
  return { ...now, graphicsKB: graphicsKB(list) }
}

/** A cut of the shown terminal's first rows, away from the cursor and the scroll bar. */
async function cut(id: string): Promise<Buffer> {
  const box = (await paneOf(id).locator('.xterm-screen').first().boundingBox())!
  return ctx!.page.screenshot({ clip: { x: box.x, y: box.y, width: Math.min(400, box.width), height: Math.min(150, box.height) } })
}

/** The share of the pixels that differ between two cuts, and of those in the second that are not its first pixel's colour. */
function compareCuts(a: Buffer, b: Buffer): Promise<{ sameSize: boolean; differ: number; drawn: number }> {
  return ctx!.app.evaluate(({ nativeImage }, [first, second]) => {
    const bitmap = (data: string): Buffer => nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap()
    const x = bitmap(first)
    const y = bitmap(second)
    let differ = 0
    let drawn = 0
    for (let i = 0; i < y.length; i += 4) {
      if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2]) differ++
      if (y[i] !== y[0] || y[i + 1] !== y[1] || y[i + 2] !== y[2]) drawn++
    }
    const pixels = y.length / 4
    return { sameSize: x.length === y.length, differ: differ / pixels, drawn: drawn / pixels }
  }, [a.toString('base64'), b.toString('base64')] as const)
}

async function collect(): Promise<void> {
  cdp ??= await ctx!.page.context().newCDPSession(ctx!.page)
  await cdp.send('HeapProfiler.enable')
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
}

const paneOf = (id: string) => ctx!.page.locator(`[data-terminal-session="${id}"]`)

/** The tab shown, its terminal laid out, and (where the page draws with WebGL) its canvas in place. */
async function show(id: string, webgl: boolean): Promise<void> {
  await ctx!.page.locator(`[data-session-id="${id}"]`).click()
  await ctx!.page.waitForFunction(({ id, webgl }) => {
    const pane = document.querySelector(`[data-terminal-session="${id}"]`)
    const terminal = pane?.querySelector('.xterm') as HTMLElement | null | undefined
    if (!terminal || terminal.offsetWidth === 0) return false
    return !webgl || pane!.querySelectorAll('.xterm-screen canvas').length > 0
  }, { id, webgl }, { timeout: 30_000 })
  await frames()
}

/** Every question main is asked for earlier lines, from here on. */
async function recordAsks(): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }) => {
    const all: number[] = []
    ;(globalThis as Record<string, unknown>).__graphicsAsks = all
    ipcMain.on('pty:earlier', () => { all.push(Date.now()) })
  })
}

const asks = (): Promise<number> => ctx!.app.evaluate(() => ((globalThis as Record<string, unknown>).__graphicsAsks as number[]).length)

/** The earlier lines opened by the keys, then let go of by the keys, with a reading at each step. */
async function readerStep(tag: string, id: string): Promise<void> {
  const { page } = ctx!
  const earlier = paneOf(id).locator('[data-testid="earlier-reader"]')
  await recordAsks()
  await paneOf(id).locator('.xterm-helper-textarea').first().focus()
  const before = await asks()
  await expect.poll(async () => {
    if (await earlier.count() === 0 && (await asks()) === before) await page.keyboard.press('Shift+PageUp')
    return earlier.count()
  }, { message: 'the earlier lines are on view', timeout: 60_000, intervals: [50] }).toBe(1)
  await frames()
  const open = await reading(`${tag}: with the earlier lines on view`)
  expect.soft(open.inPage, 'premise: the earlier lines draw with a context of their own, beside the terminal\'s').toBe(2)

  for (let i = 0; i < 2_000 && await earlier.count() === 1; i++) await page.keyboard.press('Shift+PageDown')
  await expect(earlier, 'let go of at their bottom').toHaveCount(0)
  const closed = await reading(`${tag}: the earlier lines let go of`)
  expect.soft(closed.notLost, 'the earlier lines give their context back as they are let go of').toBe(1)
  await collect()
  await reading(`${tag}: let go of, after two forced collections`)
}

async function run(tabs: number): Promise<void> {
  const ids = Array.from({ length: tabs }, (_, i) => `graphics-e2e-${tabs}-${i + 1}`)
  const tag = `${tabs} tab${tabs === 1 ? '' : 's'}`
  await closeIsolatedApp(ctx)
  cdp = null
  ctx = await launchIsolatedApp({ seedExtra: (dir) => seed(dir, ids) })
  await setWidth(WIDTH)
  let kind = await graphicsKind()
  if (!kind.webgl2) {
    record(`${tag}: graphics without the switches`, kind)
    await closeIsolatedApp(ctx)
    ctx = await launchIsolatedApp({ seedExtra: (dir) => seed(dir, ids), electronArgs: SOFTWARE_GL })
    await setWidth(WIDTH)
    kind = { ...await graphicsKind(), switches: SOFTWARE_GL }
  }
  record(`${tag}: graphics`, kind)
  expect.soft(kind.webgl2, 'premise: the page draws with WebGL2, so there is something to read').toBe(true)
  const { page } = ctx
  const lines: string[] = []
  page.on('console', (m) => { if (/webgl/i.test(m.text())) lines.push(m.text().slice(0, 160)) })
  await countContexts()
  await expect(page.locator('.xterm'), 'premise: no terminal is made yet, so none has a context that was not counted').toHaveCount(0)

  // Each session's output, listened for before any of them starts.
  await page.evaluate((ids) => {
    const w = window as unknown as { electronAPI: { pty: { onData: (id: string, cb: (data: string) => void) => () => void } }; __graphicsStarted: Record<string, boolean>; __graphicsDone: Record<string, boolean> }
    w.__graphicsStarted = {}
    w.__graphicsDone = {}
    for (const id of ids) {
      let tail = ''
      w.electronAPI.pty.onData(id, (data) => {
        w.__graphicsStarted[id] = true
        tail = (tail + data).slice(-200)
        if (tail.includes('GFXDONE')) w.__graphicsDone[id] = true
      })
    }
  }, ids)

  const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await prompt.getByRole('button', { name: 'Resume' }).click()
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card')).toHaveCount(tabs, { timeout: 60_000 })
  for (const id of [...ids].reverse()) {
    await show(id, kind.webgl2)
    await expect.poll(() => page.evaluate((id) => (window as unknown as { __graphicsStarted: Record<string, boolean> }).__graphicsStarted[id] === true, id),
      { message: `${id} has started`, timeout: 60_000 }).toBe(true)
  }
  for (const id of ids) {
    await page.evaluate(({ id, count }) => {
      (window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI.pty.write(id, `node fill.js ${count}\r`)
    }, { id, count: PRINTED })
  }
  await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { __graphicsDone: Record<string, boolean> }).__graphicsDone).length),
    { message: 'every terminal printed its lines', timeout: 180_000 }).toBe(tabs)

  /** The most contexts not lost after any one tab change. */
  let most = 0
  const change = async (id: string): Promise<void> => {
    await show(id, kind.webgl2)
    most = Math.max(most, (await contexts()).notLost)
  }
  // Each tab shown once, the first last: it is the tab on screen at every reading from here on.
  for (const id of [...ids].reverse()) await change(id)
  const zero = await reading(`${tag}: 0 rounds`)
  if (kind.webgl2) {
    expect.soft(zero.made, 'premise: each tab that was shown drew with a context').toBeGreaterThanOrEqual(tabs)
    expect.soft(zero.inPage, 'premise: the tab on screen alone has a canvas').toBe(1)
  }
  const drawnBefore = await cut(ids[0])

  let first = 0
  for (let round = 1; round <= ROUNDS; round++) {
    for (const id of [...ids.slice(1), ids[0]]) await change(id)
    if (round === 1) first = (await reading(`${tag}: after 1 round`)).graphicsKB
  }
  const last = (await reading(`${tag}: after ${ROUNDS} rounds`)).graphicsKB
  const drawnAfter = await compareCuts(drawnBefore, await cut(ids[0]))
  record(`${tag}: judged`, { mostContextsNotLost: most, graphicsAfterOneRoundKB: first, graphicsAfterAllKB: last, cut: drawnAfter })
  if (kind.webgl2) {
    expect.soft(most, 'contexts not lost after any tab change').toBeLessThanOrEqual(CONTEXTS_ALLOWED)
    expect.soft(last, `the graphics process after ${ROUNDS} rounds, against after 1`).toBeLessThanOrEqual(first * GRAPHICS_GROWTH_ALLOWED)
    expect.soft(drawnAfter.drawn, 'premise: the cut holds drawn text').toBeGreaterThan(CUT_DRAWN_AT_LEAST)
    expect.soft(drawnAfter.sameSize, 'premise: the cuts are of one size').toBe(true)
    expect.soft(drawnAfter.differ, 'a tab shown again draws the text it drew before').toBeLessThanOrEqual(CUT_DIFFER_ALLOWED)
  }
  await collect()
  await reading(`${tag}: after two forced collections`)
  await page.waitForTimeout(REST_MS)
  await reading(`${tag}: after ${REST_MS / 1_000} s at rest`)
  if (tabs === 1 && kind.webgl2) await readerStep(tag, ids[0])
  record(`${tag}: console lines about WebGL`, { count: lines.length, first: lines.slice(0, 5) })
}

test.afterAll(async () => {
  test.setTimeout(60_000)
  await closeIsolatedApp(ctx)
  ctx = undefined
})

for (const tabs of TAB_COUNTS) {
  test(`what the graphics process holds across tab changes, ${tabs} plain terminal${tabs === 1 ? '' : 's'}`, async () => {
    test.setTimeout(6 * 60_000)
    await run(tabs)
  })
}

/**
 * A Codex tab on a stand-in that writes a row, shows the cursor on the row's first letter and writes the row again two
 * rows lower (helpers/fake-codex.ts, `hint`); Cursor Style Block, the terminal focused. The cell under the cursor is
 * compared with the same letter's cell two rows lower, so neither a letter lost under the cursor nor a cursor drawn
 * over it passes.
 */
async function letterUnderCursor(gpu: boolean): Promise<void> {
  const tag = `the letter under the cursor, GPU rendering ${gpu ? 'on' : 'off'}`
  const seedAgent = (dir: string): void => {
    seedCodexAccount(dir, { fake: true, domTerminal: !gpu })
    installFakeCodex(fakeDirOf(dir), FAKE_CODEX_VERSION, { hint: true })
    const file = path.join(dir, 'resources', 'CONFIG', 'settings.json')
    const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as { terminal?: Record<string, unknown> }
    fs.writeFileSync(file, JSON.stringify({ ...settings, terminal: { ...settings.terminal, cursorStyle: 'block' } }, null, 2))
  }
  const launch = (electronArgs?: string[]): Promise<IsolatedApp> => launchIsolatedApp({
    seedExtra: seedAgent, env: (d) => fakeCodexEnv(fakeDirOf(d), path.join(d, 'codex-home')), electronArgs,
  })
  await closeIsolatedApp(ctx)
  cdp = null
  ctx = await launch()
  await setWidth(WIDTH)
  let kind = await graphicsKind()
  if (gpu && !kind.webgl2) {
    await closeIsolatedApp(ctx)
    ctx = await launch(SOFTWARE_GL)
    await setWidth(WIDTH)
    kind = { ...await graphicsKind(), switches: SOFTWARE_GL }
  }
  record(`${tag}: graphics`, kind)
  if (gpu) expect.soft(kind.webgl2, 'premise: the page draws with WebGL2').toBe(true)

  const { page, dataDir } = ctx
  const found = await page.evaluate(() => (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } })
    .electronAPI.providerAccounts.discover('codex'))
  expect(found, 'main did not find the stand-in for Codex').toMatchObject({ installation: { discoveryState: 'found' } })
  const work = path.join(dataDir, 'project')
  fs.mkdirSync(work, { recursive: true })
  await createCodexConfig(page, { label: 'Letter', dir: work })
  await openSession(page, 'Letter')
  const pane = page.locator('[data-terminal-active]')
  const input = pane.locator('.xterm-helper-textarea').first()
  await input.focus()
  // xterm paints the letter under its cursor in another colour only while the page and the terminal have the focus.
  await expect.poll(() => pane.locator('.xterm').first().evaluate((el) => document.hasFocus() && el.classList.contains('focus')),
    { message: 'premise: the terminal has the focus', timeout: 30_000 }).toBe(true)

  // xterm keeps the box an input method types into on the cursor's cell, drawn or not: it says where that cell is.
  const cursorCell = () => input.evaluate((t) => {
    const at = (t as HTMLElement).style
    const screen = t.closest('.xterm-screen')!.getBoundingClientRect()
    const width = parseFloat(at.width)
    const left = parseFloat(at.left)
    return { column: Math.round(left / width), x: screen.x + left, y: screen.y + parseFloat(at.top), width, height: parseFloat(at.height) }
  })
  await expect.poll(async () => (await cursorCell()).column, { message: 'the cursor is on the first letter of the row', timeout: 60_000 }).toBe(2)
  const byWebgl = () => pane.locator('.xterm-screen canvas').evaluateAll((all) => all.some((c) => !!(c as HTMLCanvasElement).getContext('webgl2')))
  if (gpu && kind.webgl2) await expect.poll(byWebgl, { message: 'the terminal draws with WebGL', timeout: 30_000 }).toBe(true)
  const webgl = await byWebgl()
  record(`${tag}: drawn by WebGL`, webgl)
  if (!gpu) expect.soft(webgl, 'premise: the terminal draws with the DOM renderer').toBe(false)

  /** The cell under the cursor against the same letter two rows lower; `drawn` is read from the lower one. */
  const cells = async () => {
    const { x, y, width, height } = await cursorCell()
    const shot = (rowsDown: number) => page.screenshot({ clip: { x, y: y + rowsDown * height, width, height } })
    return compareCuts(await shot(0), await shot(2))
  }
  await expect.poll(async () => (await cells()).drawn, { message: 'the row is drawn two rows below the cursor', timeout: 30_000 })
    .toBeGreaterThan(LETTER_DRAWN_AT_LEAST)
  await frames()
  const screen = (await pane.locator('.xterm-screen').first().boundingBox())!
  const { height } = await cursorCell()
  await page.screenshot({
    path: path.join(out(), `letter-under-cursor-gpu-${gpu ? 'on' : 'off'}.png`),
    clip: { x: screen.x, y: screen.y, width: Math.min(300, screen.width), height: Math.min(screen.height, 4 * height) },
  })
  // More than once, across the time a cursor takes to blink.
  for (let i = 1; i <= LETTER_SHOTS; i++) {
    const seen = await cells()
    record(`${tag}: shot ${i}`, seen)
    expect.soft(seen.sameSize, 'premise: the two cells are of one size').toBe(true)
    expect.soft(seen.differ, `the cell under the cursor shows its letter as the letter is drawn elsewhere (${tag})`).toBeLessThanOrEqual(LETTER_DIFFER_ALLOWED)
    await page.waitForTimeout(400)
  }
}

test('an agent tab draws the letter under its cursor, with GPU rendering on and off', async () => {
  test.setTimeout(4 * 60_000)
  await letterUnderCursor(true)
  await letterUnderCursor(false)
})
