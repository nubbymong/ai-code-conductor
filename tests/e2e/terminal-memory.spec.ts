/**
 * The window's memory across widening and narrowing, in the built app (#848;
 * 2.1.3-beta.43, lane MEM43).
 *
 * xterm.js keeps a line's wide buffer after a narrowing, so a full terminal
 * widened once stayed at that width in memory until its tab closed. Three plain
 * terminals (no assistant, no session helper) are restored from a seeded list,
 * and each prints more numbered lines than it keeps. The window's typed-array
 * bytes are read settled at the narrow width (A), after one round of wide and
 * narrow (B) and after ten rounds (C); only the first tab is on screen, the
 * others follow by themselves (the one rule of terminal widths). A
 * terminal's lines are typed arrays, so they are in Runtime.getHeapUsage's
 * backingStorageSize, read after two forced collections: that is the figure
 * judged. The fault is worked out from the run itself: terminals x lines kept x
 * (wide - narrow columns) x 12 bytes. B - A and C - B each pass under 15 per
 * cent of it. The heap and the process figures are printed, never judged.
 *
 * The premises are asserted, so the check cannot pass by accident: both widths
 * reached in every terminal, the wide columns under twice the narrow ones
 * (above that xterm frees the wide buffers itself), A, B and C each at least
 * the bytes the lines must hold (no line was lost on the way), and the line
 * storage's settled mark seen at every step. A
 * build that never sets the mark is waited for once and then given a fixed wait
 * at each step, so its figures are still read and printed. Nothing else waits
 * for a time: a tab's first output says its session has started, and A is read
 * once the typed arrays hold the lines and have stopped growing (what a hidden
 * tab holds back is written on its own time).
 *
 * The second test counts the sizes main is given, a start's and each resize, for
 * four restored tabs, one with its GitHub panel open: each tab gets one width,
 * showing one sends nothing, and at a page zoom of 1.25 each gets one more, after
 * which showing one sends no new width (only its own height, which the zoom changed).
 * That nothing more is sent is read as no new size for a few seconds: the tabs
 * off screen follow a second after a width has held.
 *
 * Widths: the window is set to each size and the page is also laid out at it
 * (a runner's screen can be smaller than the size asked), as other specs do.
 *
 * It runs on a dispatch of CI only (ci.yml, input terminal_memory, windows-2025
 * and macos-15), with retries off. Readings go to MEMORY_E2E_OUT when the job
 * names it (else the test's output folder), and each is printed as one
 * `[terminal-memory]` line.
 */
import { test, expect, type CDPSession } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { TERMINAL_SCROLLBACK_LINES } from '../../src/shared/terminal-scrollback'

const TERMINALS = 3
const IDS = Array.from({ length: TERMINALS }, (_, i) => `memory-e2e-${i + 1}`)
/** The four tabs of the second test; the second has its GitHub panel open. */
const FOUR = Array.from({ length: 4 }, (_, i) => `width-e2e-${i + 1}`)
const PANEL_TAB = FOUR[1]
/** No new size for this long: the tabs off screen have had their turn. */
const QUIET_SIZES_MS = 4_000
const COLORS = ['#89b4fa', '#a6e3a1', '#f9e2af']
/** The window widths: the narrow one is the app's own minimum. */
const NARROW_WIDTH = 1280
const WIDE_WIDTH = 1920
const HEIGHT = 1000
const ROUNDS = 10
const BYTES_PER_CELL = 12
const ALLOWED_SHARE = 0.15
/** More lines than a terminal keeps, so its lines are full. */
const PRINTED = TERMINAL_SCROLLBACK_LINES + 500
/** How long a walk is waited for before the build is taken to have no mark. */
const MARK_WAIT_MS = 30_000
/** The wait at each step of a build with no mark. */
const UNMARKED_WAIT_MS = 3_000

let ctx: IsolatedApp | undefined
let cdp: CDPSession | null = null
let markMissed = false
const readings: Record<string, unknown> = {}

function out(): string {
  const dir = process.env.MEMORY_E2E_OUT || test.info().outputPath('terminal-memory')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[terminal-memory] ${key} ${JSON.stringify(value)}`)
  fs.writeFileSync(path.join(out(), 'readings.json'), JSON.stringify(readings, null, 2))
}

const mb = (bytes: number): string => `${(bytes / 1048576).toFixed(1)} MB`

/** Prints `count` numbered lines, then a mark with the terminal's columns. */
function fillScript(): string {
  return [
    'const count = Number(process.argv[2])',
    "let text = ''",
    "for (let i = 1; i <= count; i++) text += 'line ' + String(i).padStart(6, '0') + ' ' + 'x'.repeat(40) + String.fromCharCode(10)",
    // The mark is put together here, so the typed command never holds it.
    "process.stdout.write(text + 'MEM' + 'DONE:' + process.stdout.columns + ':END' + String.fromCharCode(10))",
    '',
  ].join('\n')
}

/** Plain terminals to restore, the first shown; `panel` names one whose GitHub panel is open. */
function seed(dataDir: string, ids: string[] = IDS, panel?: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, 'fill.js'), fillScript())
  const sessions = ids.map((id, i) => ({
    id, label: `Memory ${i + 1}`, workingDirectory: work, color: COLORS[i % COLORS.length], sessionType: 'local', provider: 'claude', shellOnly: true,
    ...(id === panel ? { githubIntegration: { enabled: true, autoDetected: false } } : {}),
  }))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: ids[0], savedAt: Date.now() }, null, 2))
}

/** The window at this width on the primary display, shown, and the page laid out at it. */
async function setWidth(width: number): Promise<void> {
  const app = ctx!.app
  const page = ctx!.page
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page)
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(HEIGHT, area.height) })
  try { await page.setViewportSize({ width, height: HEIGHT }) } catch { /* the window's own size is used; the next line reads it */ }
  await expect.poll(() => page.evaluate(() => window.innerWidth), { message: `the page is ${width} px wide`, timeout: 15_000 }).toBe(width)
}

interface Given { id: string; cols: number; rows: number; how: 'start' | 'resize' }

/** Every size main is given from here on, in order: each start's (pty:spawn) and each resize. */
async function recordSizes(): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }) => {
    const all: Array<{ id: string; cols: number; rows: number; how: 'start' | 'resize' }> = []
    ;(globalThis as Record<string, unknown>).__givenSizes = all
    ipcMain.on('pty:resize', (_e, id: string, cols: number, rows: number) => { all.push({ id, cols, rows, how: 'resize' }) })
    // A start's size is in its options: the handler main registered is called on, unchanged.
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (e: unknown, ...args: unknown[]) => unknown> })._invokeHandlers
    const spawn = handlers.get('pty:spawn')
    if (!spawn) throw new Error('main has no pty:spawn handler to read a start\'s size from')
    handlers.set('pty:spawn', (e, ...args) => {
      const [id, options] = args as [string, { cols?: number; rows?: number } | undefined]
      all.push({ id, cols: options?.cols ?? 0, rows: options?.rows ?? 0, how: 'start' })
      return spawn(e, ...args)
    })
  })
}

const given = (): Promise<Given[]> => ctx!.app.evaluate(() => [...((globalThis as Record<string, unknown>).__givenSizes as Given[])])

/** The size each session was last given. */
const sizes = async (): Promise<Record<string, { cols: number; rows: number }>> =>
  Object.fromEntries((await given()).map((s) => [s.id, { cols: s.cols, rows: s.rows }]))

/** The widths a session was given, in order, a repeat left out. */
const widthsOf = (all: Given[], id: string): number[] =>
  all.filter((s) => s.id === id).map((s) => s.cols).filter((cols, i, list) => i === 0 || cols !== list[i - 1])

/** Waits until main has been given no size for QUIET_SIZES_MS. */
async function noMoreSizes(): Promise<void> {
  let count = -1
  let since = 0
  await expect.poll(async () => {
    const now = (await given()).length
    if (now !== count) { count = now; since = Date.now() }
    return Date.now() - since >= QUIET_SIZES_MS
  }, { message: `no new size for ${QUIET_SIZES_MS} ms`, timeout: 60_000, intervals: [500] }).toBe(true)
}

async function show(id: string): Promise<void> {
  await ctx!.page.locator(`[data-session-id="${id}"]`).click()
}

/** Waits for the settled mark on every terminal. */
async function settled(): Promise<void> {
  const page = ctx!.page
  if (!markMissed) {
    const seen = await page.waitForFunction((n) => {
      const all = Array.from(document.querySelectorAll('.xterm'))
      return all.length >= n && all.every((e) => e.getAttribute('data-line-storage') === 'settled')
    }, TERMINALS, { timeout: MARK_WAIT_MS }).then(() => true, () => false)
    if (seen) return
    markMissed = true
    record('settled mark', 'not seen: a fixed wait at each step from here on')
  }
  await page.waitForTimeout(UNMARKED_WAIT_MS)
}

/** The window's heap figures after two forced collections. */
async function heapUsage(): Promise<{ usedSize: number; totalSize: number; backingStorageSize: number }> {
  cdp ??= await ctx!.page.context().newCDPSession(ctx!.page)
  await cdp.send('HeapProfiler.enable')
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const usage = await cdp.send('Runtime.getHeapUsage') as { usedSize: number; totalSize: number; backingStorageSize?: number }
  if (typeof usage.backingStorageSize !== 'number') {
    throw new Error('Runtime.getHeapUsage of this Electron gives no backingStorageSize: typed arrays cannot be read, and no other figure stands in')
  }
  return { ...usage, backingStorageSize: usage.backingStorageSize }
}

/** Waits until the typed arrays hold at least `bytes` of lines and have stopped growing. */
async function linesIn(bytes: number): Promise<void> {
  let last = 0
  await expect.poll(async () => {
    const now = (await heapUsage()).backingStorageSize
    const still = now >= bytes && Math.abs(now - last) < bytes / 100
    last = now
    return still
  }, { message: `the typed arrays hold the lines (${mb(bytes)}) and have stopped growing`, timeout: 120_000, intervals: [1_000] }).toBe(true)
}

/** The window's typed-array bytes after two forced collections; every figure is recorded. */
async function figures(tag: string): Promise<number> {
  const usage = await heapUsage()
  const processes = await ctx!.app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ type: m.type, workingSetKB: m.memory.workingSetSize, privateKB: m.memory.privateBytes })))
  record(tag, { backingStorage: mb(usage.backingStorageSize), backingStorageSize: usage.backingStorageSize, heapUsed: mb(usage.usedSize), heapTotal: mb(usage.totalSize), processes })
  return usage.backingStorageSize
}

test.afterAll(async () => {
  test.setTimeout(60_000)
  await closeIsolatedApp(ctx)
  ctx = undefined
})

test('ten widenings and narrowings leave the window\'s memory where it was', async () => {
  test.setTimeout(20 * 60_000)
  ctx = await launchIsolatedApp({ seedExtra: seed })
  const { app, page } = ctx
  await recordSizes()
  await setWidth(NARROW_WIDTH)

  // Each session's output, listened for before any of them starts: whether it has
  // said anything, and the columns its fill says it printed at.
  await page.evaluate((ids) => {
    const w = window as unknown as { electronAPI: { pty: { onData: (id: string, cb: (data: string) => void) => () => void } }; __memoryStarted: Record<string, boolean>; __memoryDone: Record<string, string> }
    w.__memoryStarted = {}
    w.__memoryDone = {}
    for (const id of ids) {
      let tail = ''
      w.electronAPI.pty.onData(id, (data) => {
        w.__memoryStarted[id] = true
        tail = (tail + data).slice(-400)
        const mark = /MEMDONE:(\d+):END/.exec(tail)
        if (mark) w.__memoryDone[id] = mark[1]
      })
    }
  }, IDS)

  const prompt = page.getByRole('dialog', { name: /Resume previous sessions/i })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await prompt.getByRole('button', { name: 'Resume' }).click()
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card')).toHaveCount(TERMINALS, { timeout: 60_000 })
  // Each tab shown once, last to first, so each has started and taken the pane's width; the first is shown at the end.
  for (const id of [...IDS].reverse()) {
    await show(id)
    await expect.poll(() => page.evaluate((id) => (window as unknown as { __memoryStarted: Record<string, boolean> }).__memoryStarted[id] === true, id),
      { message: `${id} has started`, timeout: 60_000 }).toBe(true)
  }

  // Fill each past what it keeps; each program says the columns it printed at.
  for (const id of IDS) {
    await page.evaluate(({ id, count }) => {
      const api = (window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI
      api.pty.write(id, `node fill.js ${count}\r`)
    }, { id, count: PRINTED })
  }
  await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { __memoryDone: Record<string, string> }).__memoryDone).length),
    { message: 'every terminal printed its lines', timeout: 180_000 }).toBe(TERMINALS)
  const done = await page.evaluate(() => (window as unknown as { __memoryDone: Record<string, string> }).__memoryDone)
  const narrow: Record<string, number> = {}
  for (const id of IDS) narrow[id] = Number(done[id])
  record('narrow columns at the fill', narrow)

  // What a hidden tab holds back is written when it is shown.
  for (const id of [...IDS].reverse()) await show(id)
  await settled()
  await linesIn(IDS.reduce((sum, id) => sum + TERMINAL_SCROLLBACK_LINES * narrow[id] * BYTES_PER_CELL, 0))
  const a = await figures('A settled at the narrow width')

  const wide: Record<string, number> = {}
  const beforeRounds = (await given()).length
  // The first tab stays on screen; the others take the width by themselves.
  const toWidth = async (width: number): Promise<void> => {
    await setWidth(width)
    await expect.poll(async () => {
      const now = await sizes()
      return IDS.every((id) => now[id] !== undefined && (width === WIDE_WIDTH ? now[id].cols > narrow[id] : now[id].cols === narrow[id]))
        && new Set(IDS.map((id) => now[id].cols)).size === 1
    }, { message: `every tab takes the ${width === WIDE_WIDTH ? 'wide' : 'narrow'} width, the ones off screen too`, timeout: 60_000 }).toBe(true)
    if (width === WIDE_WIDTH) for (const id of IDS) wide[id] = (await sizes())[id].cols
    await settled()
  }

  let b = 0
  for (let round = 1; round <= ROUNDS; round++) {
    await toWidth(WIDE_WIDTH)
    await toWidth(NARROW_WIDTH)
    if (round === 1) b = await figures('B after one round of wide and narrow')
  }
  const c = await figures(`C after ${ROUNDS} rounds`)
  const inRounds = (await given()).slice(beforeRounds)
  record('sizes given in the rounds', Object.fromEntries(IDS.map((id) => [id, { sizes: inRounds.filter((x) => x.id === id).length, widthChanges: widthsOf(inRounds, id).length }])))

  const held = IDS.reduce((sum, id) => sum + TERMINAL_SCROLLBACK_LINES * narrow[id] * BYTES_PER_CELL, 0)
  const fault = IDS.reduce((sum, id) => sum + TERMINAL_SCROLLBACK_LINES * (wide[id] - narrow[id]) * BYTES_PER_CELL, 0)
  const allowed = ALLOWED_SHARE * fault
  record('judged', {
    lines: TERMINAL_SCROLLBACK_LINES, narrow, wide, devicePixelRatio: await page.evaluate(() => window.devicePixelRatio),
    linesMustHold: mb(held), fault: mb(fault), allowed: mb(allowed), firstRound: mb(b - a), tenRounds: mb(c - b),
  })

  for (const id of IDS) {
    expect(wide[id], `${id}: the wide width was reached`).toBeGreaterThan(narrow[id])
    expect(wide[id], `${id}: under twice the narrow width, above which xterm frees the wide buffers itself`).toBeLessThan(2 * narrow[id])
  }
  for (const [name, figure] of [['A', a], ['B', b], ['C', c]] as const) {
    expect(figure, `${name} (${mb(figure)}) holds at least the lines (${mb(held)})`).toBeGreaterThanOrEqual(held)
  }
  expect.soft(b - a, `B - A (${mb(b - a)}) under ${mb(allowed)} of the ${mb(fault)} the wide lines would take`).toBeLessThan(allowed)
  expect.soft(c - b, `C - B (${mb(c - b)}) under ${mb(allowed)}`).toBeLessThan(allowed)
  expect(markMissed, 'the line storage said settled at every step').toBe(false)
})

/** The window at this size on the primary display, shown; the page takes what the window gives it, so a page zoom counts. */
async function setWindow(width: number, height: number): Promise<void> {
  const app = ctx!.app
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(ctx!.page)
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
}

const setZoom = async (factor: number): Promise<void> => {
  const win = await ctx!.app.browserWindow(ctx!.page)
  await win.evaluate((w, f) => w.webContents.setZoomFactor(f), factor)
}

/** Each tab shown once, the first last: no new width may follow. `silent`: no size at all, where no height changed either. */
async function showEach(tag: string, silent: boolean): Promise<void> {
  for (const id of [...FOUR.slice(1), FOUR[0]]) {
    const before = await given()
    await show(id)
    await noMoreSizes()
    const after = (await given()).slice(before.length)
    record(`${tag}: sizes given at showing ${id}`, after)
    if (silent) expect(after, `${tag}: showing ${id} sends no size`).toEqual([])
    else expect(widthsOf([...before, ...after], id), `${tag}: showing ${id} sends no new width`).toEqual(widthsOf(before, id))
    expect(after.filter((s) => s.id !== id), `${tag}: showing ${id} sends nothing for another tab`).toEqual([])
  }
}

test('four restored tabs get one width each, one with a panel open, and showing one sends none', async () => {
  test.setTimeout(6 * 60_000)
  await closeIsolatedApp(ctx)
  cdp = null
  ctx = await launchIsolatedApp({ seedExtra: (dir) => seed(dir, FOUR, PANEL_TAB) })
  const { page } = ctx
  await recordSizes()
  await setWindow(WIDE_WIDTH, HEIGHT)

  const prompt = page.getByRole('dialog', { name: /Resume previous sessions/i })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await prompt.getByRole('button', { name: 'Resume' }).click()
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card')).toHaveCount(FOUR.length, { timeout: 60_000 })
  // The restore starts every tab by itself.
  await expect.poll(async () => new Set((await given()).filter((s) => s.how === 'start').map((s) => s.id)).size,
    { message: 'every restored tab has started', timeout: 90_000 }).toBe(FOUR.length)
  await noMoreSizes()

  const restored = await given()
  record('restored: sizes given', restored)
  for (const id of FOUR) expect(widthsOf(restored, id), `${id}: one width from its start on`).toHaveLength(1)
  const cols = (all: Given[], id: string): number => widthsOf(all, id).at(-1)!
  expect(cols(restored, PANEL_TAB), 'premise: the tab with a panel has fewer columns').toBeLessThan(cols(restored, FOUR[0]))
  await showEach('zoom 1', true)

  const scale = await page.evaluate(() => window.devicePixelRatio)
  await setZoom(1.25)
  await expect.poll(() => page.evaluate(() => window.devicePixelRatio), { message: 'premise: the page is zoomed', timeout: 15_000 }).toBeGreaterThan(scale)
  await expect.poll(async () => {
    const all = await given()
    return FOUR.every((id) => cols(all, id) < cols(restored, id))
  }, { message: 'every tab takes the zoomed width', timeout: 60_000 }).toBe(true)
  await noMoreSizes()
  const zoomed = (await given()).slice(restored.length)
  record('zoom 1.25: sizes given', zoomed)
  for (const id of FOUR) expect(widthsOf(zoomed, id), `${id}: one new width at the zoom`).toHaveLength(1)
  // The zoom changed the height too: a tab off screen takes its own rows when it is shown, and no new width.
  await showEach('zoom 1.25', false)
  await setZoom(1)
})
