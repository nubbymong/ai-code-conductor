/**
 * The window's memory across widening and narrowing, and the earlier lines read
 * back, in the built app (#848; 2.1.3-beta.43, lane MEM43).
 *
 * xterm.js keeps a line's wide buffer after a narrowing, so a full terminal
 * widened once stayed at that width in memory until its tab closed. Twelve plain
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
 * A tab keeps 1,000 lines on screen, and scrolling to its top draws the earlier
 * ones from main's copy: its newest 2 MiB first, the whole copy when that is
 * scrolled to its top. The third test prints 5,000 numbered lines and reads
 * them back a screen at a time, twice, the first time with the program still
 * printing: every line once and in order, the first row on view the same just before and just
 * after they open, with the typed arrays before, with and after them. The fourth
 * prints past the copy's 8 MiB at eight widths, a new text and ground colour every
 * two cells (so a row is large and the reader is not full), and judges the page's long tasks
 * while the newest part and then the whole copy are drawn: none over 200 ms,
 * each counted from the moment main was asked. The fifth leaves a tab and comes
 * back: the earlier lines are over its terminal at the size it has then, and
 * none opens for a tab that is not on screen.
 *
 * The earlier lines are asked for by Shift+Page Up in the terminal, one press at
 * a time until main has been asked, and once by the wheel, after the program has
 * printed its last line: the keys stop short of the line at which main is asked
 * and notches of the mouse wheel go on, one at a time, and the notch that brings
 * the view to that line asks.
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
import { joinScreens } from './helpers/earlier-lines'
import { TERMINAL_SCROLLBACK_LINES } from '../../src/shared/terminal-scrollback'
import { NEAR_TOP_LINES } from '../../src/renderer/components/terminal/terminalReader'

const TERMINALS = 12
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
/** The tab of the read back, and of its long tasks. */
const READ_ID = 'memory-e2e-read'
/** The second tab of the check that leaves it and comes back. */
const OTHER_ID = 'memory-e2e-other'
/** Lines printed before the program slows down, and the slow ones after. */
const READ_LINES = 5_000
const READ_MORE = 200
/** The eight widths of the long-task check, and what each prints: together past the copy's 8 MiB, with a new text and
 *  ground colour every two cells (about 1.1 KB and 50 runs a row), so the whole copy is about 7,700 rows and its newest
 *  2 MiB about 1,900. A colour of its own for every cell is not used: without the GPU, the frame that lays the reader
 *  over the terminal costs about twice a normal paint of that screen, up to 285 ms with a colour for every cell
 *  (macOS), so the check prints a colour every two cells. */
const WIDTHS = [1280, 1360, 1440, 1520, 1600, 1680, 1760, 1840]
const BATCH_LINES = 1_200
const BATCH_CHARS = 100
const LONG_TASK_MS = 200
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

/** Prints `count` numbered lines, a mark, then `more` of them a quarter of a second apart. */
function streamScript(): string {
  return [
    'const count = Number(process.argv[2])',
    'const more = Number(process.argv[3])',
    "const line = (i) => 'line ' + String(i).padStart(6, '0') + String.fromCharCode(10)",
    "let text = ''",
    'for (let i = 1; i <= count; i++) text += line(i)',
    "process.stdout.write(text + 'MEM' + 'DONE:' + process.stdout.columns + ':END' + String.fromCharCode(10))",
    'let n = count',
    'const t = setInterval(() => { process.stdout.write(line(++n)); if (n >= count + more) clearInterval(t) }, 250)',
    '',
  ].join('\n')
}

/** Prints `count` lines of `chars` characters, a new text and ground colour every two cells, then a mark with `tag`. */
function batchScript(): string {
  return [
    'const count = Number(process.argv[2])',
    'const chars = Number(process.argv[3])',
    "let text = ''",
    "for (let i = 1; i <= count; i++) {",
    "  for (let c = 0; c < chars; c += 2) text += String.fromCharCode(27) + '[38;5;' + (16 + ((i + c) % 200)) + ';48;5;' + (232 + ((i + c / 2) % 20)) + 'mxx'",
    "  text += String.fromCharCode(27) + '[39;49m' + String.fromCharCode(10)",
    "}",
    "process.stdout.write(text + 'MEM' + 'DONE:' + process.argv[4] + ':END' + String.fromCharCode(10))",
    '',
  ].join('\n')
}

/** Plain terminals to restore, the first shown; `panel` names one whose GitHub panel is open. */
function seed(dataDir: string, ids: string[] = IDS, panel?: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, 'fill.js'), fillScript())
  fs.writeFileSync(path.join(work, 'stream.js'), streamScript())
  fs.writeFileSync(path.join(work, 'batch.js'), batchScript())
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
  test.setTimeout(16 * 60_000)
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
  const empty = await figures('started, before the fill')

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
  record('a full terminal, and twelve', { each: mb((a - empty) / TERMINALS), twelve: mb(a - empty), lines: TERMINAL_SCROLLBACK_LINES, columns: narrow })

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

// --- the earlier lines (#848) ---------------------------------------------------

/** Plain terminals whose rows can be read (the DOM renderer), the first shown. */
function seedRead(dataDir: string, ids: string[] = [READ_ID]): void {
  seed(dataDir, ids)
  const file = path.join(dataDir, 'resources', 'CONFIG', 'settings.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(file, JSON.stringify({
    ...settings,
    terminal: { ...((settings.terminal as Record<string, unknown> | undefined) ?? {}), gpuRendering: false },
    gpuDefaultOnMigrated: true,
  }, null, 2))
}

/** Every question main is asked for earlier lines, from here on, with its time. */
async function recordAsks(): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }) => {
    const all: Array<{ at: number; all: boolean }> = []
    ;(globalThis as Record<string, unknown>).__asks = all
    ipcMain.on('pty:earlier', (_e, _id: string, whole?: boolean) => { all.push({ at: Date.now(), all: whole === true }) })
  })
}

const asks = (): Promise<Array<{ at: number; all: boolean }>> => ctx!.app.evaluate(() => [...((globalThis as Record<string, unknown>).__asks as Array<{ at: number; all: boolean }>)])

/** The tabs of a run restored, the first started and shown, and its output's marks listened for. */
async function openReadTab(seedExtra: (dir: string) => void, tabs = 1): Promise<void> {
  await closeIsolatedApp(ctx)
  cdp = null
  ctx = await launchIsolatedApp({ seedExtra })
  const { page } = ctx
  await recordSizes()
  await recordAsks()
  await setWidth(NARROW_WIDTH)
  await page.evaluate((id) => {
    const w = window as unknown as { electronAPI: { pty: { onData: (id: string, cb: (data: string) => void) => () => void } }; __memoryStarted: boolean; __memoryMarks: string[] }
    w.__memoryStarted = false
    w.__memoryMarks = []
    let tail = ''
    w.electronAPI.pty.onData(id, (data) => {
      w.__memoryStarted = true
      tail += data
      const mark = /MEMDONE:(\w+):END/g
      let at = 0
      for (let m = mark.exec(tail); m; m = mark.exec(tail)) { w.__memoryMarks.push(m[1]); at = mark.lastIndex }
      tail = tail.slice(at).slice(-200)
    })
  }, READ_ID)
  const prompt = page.getByRole('dialog', { name: /Resume previous sessions/i })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await prompt.getByRole('button', { name: 'Resume' }).click()
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card')).toHaveCount(tabs, { timeout: 60_000 })
  await show(READ_ID)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __memoryStarted: boolean }).__memoryStarted), { message: 'the tab has started', timeout: 60_000 }).toBe(true)
}

async function type(command: string): Promise<void> {
  await ctx!.page.evaluate(({ id, line }) => {
    (window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI.pty.write(id, line)
  }, { id: READ_ID, line: `${command}\r` })
}

const marks = (): Promise<string[]> => ctx!.page.evaluate(() => (window as unknown as { __memoryMarks: string[] }).__memoryMarks)

const pane = () => ctx!.page.locator(`[data-terminal-session="${READ_ID}"]`)
const earlierLines = () => pane().locator('[data-testid="earlier-reader"]')

/** Two frames drawn: a scroll's rows are on screen. */
const frames = (): Promise<void> => ctx!.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))

const wholeLines = () => pane().locator('[data-testid="earlier-reader"][data-earlier="all"]')

/** Shift+Page Up in the terminal, a press at a time until main has been asked for the earlier lines (within 100 lines of
 *  the terminal's top), then until they are on view. */
async function openEarlier(): Promise<void> {
  await pane().locator('.xterm-helper-textarea').first().focus()
  const before = (await asks()).length
  await expect.poll(async () => {
    if (await earlierLines().count() === 0 && (await asks()).length === before) await ctx!.page.keyboard.press('Shift+PageUp')
    return earlierLines().count()
  }, { message: 'the earlier lines are on view', timeout: 60_000, intervals: [50] }).toBe(1)
}

/** The same, asked by the wheel: Shift+Page Up to a screen or so short of the line at which main is asked, then notches of the mouse wheel over
 *  the terminal, ONE at a time, until one brings the view's top row to that line: that notch is the one that asks, and no other is sent. The wheel
 *  is heard before xterm has moved the view, and the view is read in a 0 ms timer after it (terminal/personScroll.ts), so an xterm that moved it
 *  later than that would ask only at the next notch. From the bottom of a full terminal whose program (stream.js: `count` lines, its mark, then
 *  `more` lines) has printed its last line, so the view moves by the keys and the notches alone and the view's top row says which of the kept rows
 *  it is: at the bottom it is row TERMINAL_SCROLLBACK_LINES, counted from 0, and each line and the mark is one row. */
async function openEarlierByWheel(count: number, more: number): Promise<void> {
  const { page } = ctx!
  await pane().locator('.xterm-helper-textarea').first().focus()
  const lastLine = `line ${String(count + more).padStart(6, '0')}`
  await expect.poll(async () => (await rows(false)).includes(lastLine), { message: 'premise: the program has printed its last line', timeout: 90_000 }).toBe(true)
  await shiftPage('PageDown')
  /** The view's top row in what the program printed: a line's number, and one more past the mark, which follows line `count`. */
  const printedRow = async (): Promise<number> => {
    const text = (await rows(false))[0] ?? ''
    if (text.startsWith('MEMDONE:')) return count + 1
    const line = Number(/^line (\d{6})/.exec(text)?.[1] ?? NaN)
    return line > count ? line + 1 : line
  }
  const atBottom = await printedRow()
  /** The view's top row among the rows the terminal keeps. */
  const viewTop = async (): Promise<number> => TERMINAL_SCROLLBACK_LINES - (atBottom - await printedRow())
  const before = (await asks()).length
  // A page is a screen less one row.
  const pageRows = (await rows(false)).length - 1
  const presses = Math.floor((TERMINAL_SCROLLBACK_LINES - NEAR_TOP_LINES - 30) / pageRows)
  for (let i = 0; i < presses; i++) await shiftPage('PageUp')
  let at = await viewTop()
  expect(at, 'premise: a page key moves the view a screen less one row, a line a row').toBe(TERMINAL_SCROLLBACK_LINES - presses * pageRows)
  expect(at, 'premise: the keys stopped short of the line at which main is asked').toBeGreaterThan(NEAR_TOP_LINES)
  expect((await asks()).length, 'premise: the keys asked for nothing').toBe(before)
  await pane().locator('.xterm-screen').first().hover()
  for (let notch = 1; at > NEAR_TOP_LINES; notch++) {
    expect(notch, `the wheel brings the view to row ${NEAR_TOP_LINES}`).toBeLessThanOrEqual(80)
    await page.mouse.wheel(0, -120)
    await expect.poll(viewTop, { message: `notch ${notch} moves the view up`, intervals: [20] }).toBeLessThan(at)
    await frames()
    at = await viewTop()
    if (at > NEAR_TOP_LINES) expect((await asks()).length, `notch ${notch} left the view at row ${at}, so nothing is asked`).toBe(before)
  }
  await expect.poll(async () => (await asks()).length, { message: `the notch that brought the view to row ${at} asked for the earlier lines, with no further notch`, timeout: 30_000 }).toBeGreaterThan(before)
  await expect.poll(() => earlierLines().count(), { message: 'the earlier lines are on view', timeout: 60_000 }).toBe(1)
}

/** The rows of the earlier lines on view, or of the terminal under them. */
const rows = (over: boolean): Promise<string[]> => ctx!.page.evaluate(({ id, over }) => {
  const at = document.querySelector(`[data-terminal-session="${id}"]`)
  const earlier = at?.querySelector('[data-testid="earlier-reader"]') ?? null
  const root = over ? earlier : at
  return Array.from(root?.querySelectorAll('.xterm-rows > div') ?? [])
    .filter((row) => over || !row.closest('[data-earlier]'))
    .map((row) => (row.textContent ?? '').replace(/\u00a0/g, ' ').trim())
}, { id: READ_ID, over })

/** The first row on view is the same under the earlier lines and in them: they opened where the view was. */
async function expectSamePlace(what: string): Promise<void> {
  await frames()
  const under = await rows(false)
  const over = await rows(true)
  expect(under[0], `${what}: premise: a numbered line is at the top of the terminal's view`).toMatch(/^line \d{6}$/)
  expect(over[0], `${what}: the first row on view`).toBe(under[0])
}

/** Shift+Page Up or Down, typed in the terminal (the keyboard stays with it). */
async function shiftPage(key: 'PageUp' | 'PageDown'): Promise<void> {
  await ctx!.page.keyboard.press(`Shift+${key}`)
  await frames()
}

/** Every numbered line from the top of the earlier lines down to the terminal's own end, a screen at a time. */
async function readThrough(): Promise<{ seen: number[]; problem: string | null }> {
  await pane().locator('.xterm-helper-textarea').first().focus()
  // To the top: at the top of the newest part the whole copy takes its place.
  let last = ''
  for (let i = 0; i < 2_000; i++) {
    await shiftPage('PageUp')
    const now = (await rows(true)).join('\n')
    if (now === last) {
      if (await earlierLines().getAttribute('data-earlier') === 'all') break
      await expect(wholeLines(), 'the whole copy takes its place').toHaveCount(1, { timeout: 60_000 })
      last = ''
      continue
    }
    last = now
  }
  const numbers = (list: string[]): number[] => list.flatMap((row) => {
    const m = /^line (\d{6})$/.exec(row)
    return m ? [Number(m[1])] : []
  })
  const joined = joinScreens()
  for (let i = 0; i < 2_000 && await earlierLines().count() === 1; i++) {
    joined.add(numbers(await rows(true)))
    await shiftPage('PageDown')
  }
  joined.add(numbers(await rows(false)), true)
  return joined
}

/** Every number once, from 1, in order, at least `atLeast` of them. */
function expectWhole(read: { seen: number[]; problem: string | null }, atLeast: number, what: string): void {
  expect(read.problem, `${what}: every screen goes on from the one before`).toBeNull()
  expect(read.seen.length, `${what}: the lines read`).toBeGreaterThanOrEqual(atLeast)
  const at = read.seen.findIndex((n, i) => n !== i + 1)
  expect(at < 0 ? '' : `after ${at === 0 ? 'the start' : read.seen[at - 1]} came ${read.seen[at]}`, `${what}: none missing`).toBe('')
}

test('scrolling to the top draws the earlier lines, every one once and in order, twice over, the first time with the program still printing', async () => {
  test.setTimeout(5 * 60_000)
  await openReadTab(seedRead)
  await type(`node stream.js ${READ_LINES} ${READ_MORE}`)
  await expect.poll(marks, { message: 'the lines are printed', timeout: 90_000 }).toHaveLength(1)
  const before = await figures('one full terminal, before its earlier lines')

  await openEarlier()
  await expectSamePlace('the first time')
  const withEarlier = await figures('with the earlier lines on view')
  const first = await readThrough()
  expectWhole(first, READ_LINES, 'the first time')
  await expect(earlierLines(), 'let go of at its bottom').toHaveCount(0)
  const after = await figures('after the earlier lines were let go')
  record('the memory of the earlier lines', { open: mb(withEarlier - before), afterwards: mb(after - before) })
  expect(after - before, 'let go of, their lines are given back').toBeLessThan((withEarlier - before) / 2)

  await openEarlierByWheel(READ_LINES, READ_MORE)
  await expectSamePlace('the second time, by the wheel')
  expectWhole(await readThrough(), READ_LINES, 'the second time')
  record('earlier lines read', { first: first.seen.length })
})

test('the newest part and then the whole of a full copy at eight widths are drawn with no long task over 200 ms', async () => {
  test.setTimeout(8 * 60_000)
  await openReadTab((dir) => seedRead(dir))
  for (let k = 0; k < WIDTHS.length; k++) {
    await setWidth(WIDTHS[k])
    await noMoreSizes()
    await type(`node batch.js ${BATCH_LINES} ${BATCH_CHARS} ${k + 1}`)
    await expect.poll(async () => (await marks()).includes(String(k + 1)), { message: `batch ${k + 1} is printed`, timeout: 90_000 }).toBe(true)
  }
  record('widths given', widthsOf(await given(), READ_ID))
  const before = await figures('a full copy, before its earlier lines')
  await ctx!.page.evaluate(() => {
    const w = window as unknown as { __long: Array<[number, number]>; __frames: unknown[] }
    w.__long = []
    w.__frames = []
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__long.push([Math.round(performance.timeOrigin + e.startTime), Math.round(e.duration)]) }).observe({ entryTypes: ['longtask'] })
    // What a long frame was made of, printed beside the long tasks: how long it was, its rendering, its styling and
    // layout, and each script with the layout it forced.
    type Frame = PerformanceEntry & { renderStart: number; styleAndLayoutStart: number; scripts: Array<{ invoker: string; duration: number; forcedStyleAndLayoutDuration: number }> }
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Frame[]) {
        if (e.duration < 100) continue
        const since = (from: number): number => from ? Math.round(e.startTime + e.duration - from) : 0
        w.__frames.push({
          at: Math.round(performance.timeOrigin + e.startTime), ms: Math.round(e.duration), render: since(e.renderStart), styleAndLayout: since(e.styleAndLayoutStart),
          scripts: e.scripts.map((s) => [s.invoker.split('/').pop(), Math.round(s.duration), Math.round(s.forcedStyleAndLayoutDuration)]),
        })
      }
    }).observe({ type: 'long-animation-frame' })
  })

  await openEarlier()
  await frames()
  const shownFirst = Date.now()
  const askedFirst = (await asks())[0].at
  // Its top: the whole copy is asked for and drawn in its place.
  await pane().locator('.xterm-helper-textarea').first().focus()
  await expect.poll(async () => {
    if (!(await asks()).some((a) => a.all)) for (let i = 0; i < 40; i++) await ctx!.page.keyboard.press('Shift+PageUp')
    return wholeLines().count()
  }, { message: 'the whole copy takes the newest part\'s place', timeout: 120_000, intervals: [50] }).toBe(1)
  const askedAll = (await asks()).find((a) => a.all)!.at
  const shownAll = Date.now()
  await frames()
  const long = await ctx!.page.evaluate(() => (window as unknown as { __long: Array<[number, number]> }).__long)
  const during = (from: number, to: number): number[] => long.filter(([at]) => at >= from - 50 && at < to).map(([, ms]) => ms)
  const newest = during(askedFirst, askedAll)
  const whole = during(askedAll, Number.POSITIVE_INFINITY)
  record('the newest part drawn', { ms: shownFirst - askedFirst, longTasks: newest })
  record('the whole copy drawn', { ms: shownAll - askedAll, longTasks: whole })
  record('the long frames', { askedFirst, askedAll, frames: await ctx!.page.evaluate(() => (window as unknown as { __frames: unknown[] }).__frames) })
  const withWhole = await figures('with the whole copy on view')
  record('the memory of the whole copy on view', { open: mb(withWhole - before) })
  expect(Math.max(0, ...newest), 'the longest task while the newest part was drawn').toBeLessThanOrEqual(LONG_TASK_MS)
  expect(Math.max(0, ...whole), 'the longest task while the whole copy was drawn').toBeLessThanOrEqual(LONG_TASK_MS)
})

/** The page's own turns taken (its timers, which the drawing of the earlier lines gives way to between steps), so what
 *  was waiting on them has run. */
const turns = (count: number): Promise<void> => ctx!.page.evaluate((count) => new Promise<void>((done) => {
  let left = count
  const step = (): void => { if (left-- > 0) setTimeout(step, 0); else done() }
  step()
}), count)
const TURNS = 500

/** Whether the earlier lines lie over the tab's terminal, at its size. */
async function overItsTerminal(): Promise<boolean> {
  const box = await earlierLines().boundingBox()
  const live = await pane().locator('.xterm').first().boundingBox()
  return !!box && !!live && box.width > 0 && (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(box[k] - live[k]) <= 1)
}

test('a tab left and shown again has its earlier lines over its terminal, and none opens for a tab not on screen', async () => {
  test.setTimeout(5 * 60_000)
  await openReadTab((dir) => seedRead(dir, [READ_ID, OTHER_ID]), 2)
  await type(`node stream.js ${READ_LINES} 0`)
  await expect.poll(marks, { message: 'the lines are printed', timeout: 90_000 }).toHaveLength(1)

  // Left with them on view; the window takes another width; shown again.
  await openEarlier()
  await show(OTHER_ID)
  await setWidth(WIDE_WIDTH)
  await noMoreSizes()
  await show(READ_ID)
  await expect.poll(overItsTerminal, { message: 'over its terminal at the size it has now', timeout: 30_000 }).toBe(true)
  // Down to their end: they are let go of.
  await pane().locator('.xterm-helper-textarea').first().focus()
  for (let i = 0; i < 2_000 && await earlierLines().count() === 1; i++) await shiftPage('PageDown')
  await expect(earlierLines()).toHaveCount(0)

  // Asked for with a mouse button held, and the tab left before it is let go.
  const screen = (await pane().locator('.xterm-screen').first().boundingBox())!
  await ctx!.page.mouse.move(screen.x + 40, screen.y + 40)
  await ctx!.page.mouse.down()
  const before = (await asks()).length
  await expect.poll(async () => {
    if ((await asks()).length === before) await ctx!.page.keyboard.press('Shift+PageUp')
    return (await asks()).length
  }, { message: 'main is asked with the button held', timeout: 60_000, intervals: [50] }).toBeGreaterThan(before)
  await turns(TURNS)
  await expect(earlierLines(), 'not laid over a drag').toHaveCount(0)
  // By the card itself, so the button stays held.
  await ctx!.page.evaluate((id) => (document.querySelector(`[data-session-id="${id}"]`) as HTMLElement).click(), OTHER_ID)
  await ctx!.page.mouse.up()
  await turns(TURNS)
  await expect(earlierLines(), 'none opened while the tab was not on screen').toHaveCount(0)
  // Shown again, what was dropped is taken up by itself, with the view where it was left.
  await show(READ_ID)
  await expect(earlierLines(), 'taken up when the tab is shown').toHaveCount(1, { timeout: 60_000 })
  await expect.poll(overItsTerminal, { message: 'over its terminal', timeout: 30_000 }).toBe(true)
})
