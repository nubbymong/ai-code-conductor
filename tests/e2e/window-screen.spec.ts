/**
 * The window's own screen, in the built app (issue #848; lane MEM43, pull
 * request 3).
 *
 * The first part reads the order of the events a change of screen sends to the
 * main process: every screen event, the window's 'move', 'resize',
 * 'will-resize' and the rest, every 'input-event' the web contents reports and
 * the list of displays, each with its time. It also reads which input events
 * the system makes by itself when it moves a window under a still pointer.
 * The list is printed and uploaded. At its end, after screen events stated by
 * the test, it holds that a window moved with no drag is put back by the app,
 * with one resize: this is where the app's own putting back is shown.
 *
 * The second part fills twelve plain terminals and changes the real resolution
 * twice (Windows only), with a CPU profile of the main process and of the page
 * and the freeze record's line of the change, printed and uploaded. It shows
 * what a change costs, that the record has its line, and that each change gives
 * each terminal one width at most. It does not show the
 * putting back: when a resolution comes back, Windows puts the window back
 * itself.
 *
 * It CHANGES THE SCREEN'S RESOLUTION and MOVES THE POINTER, so it runs only in
 * the window-screen job (ci.yml), which sets WINDOW_SCREEN_CI=1. Anywhere else
 * every test is skipped before anything starts.
 */
import { test, expect } from '@playwright/test'
import { execFileSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'

const IN_CI = process.env.WINDOW_SCREEN_CI === '1' && process.env.GITHUB_ACTIONS === 'true'
/** Only the Windows runner can change its screen; the other system reads the
 *  events the test states. */
const CAN_CHANGE_SCREEN = process.platform === 'win32'
const WIDE = { width: 1920, height: 1080 }
const NARROW = { width: 1280, height: 720 }

const TERMINALS = 12
const SESSION_IDS = Array.from({ length: TERMINALS }, (_, i) => `screen-e2e-${i + 1}`)
/** Where the user leaves the window in the second part. */
const LEFT_AT = { x: 100, y: 80, width: 1400, height: 850 }
/** Where the window is held before the screen events the test states, and
 *  where the test then moves it. */
const HELD_AT = { x: 160, y: 130, width: 1400, height: 850 }
const MOVED_TO = { x: 120, y: 100, width: 1200, height: 800 }
/** Long enough for a place to be the window's home: 10 s after any screen event, and 2 s held. */
const HOME_SURE_MS = 12_000

test.describe.configure({ timeout: 240_000 })
test.skip(!IN_CI, 'changes the screen and the pointer: the window-screen CI job only')

let ctx: IsolatedApp | undefined
let winId = 0

function outDir(): string {
  const dir = process.env.WINDOW_SCREEN_OUT || test.info().outputPath('window-screen')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function say(name: string, value: unknown): void {
  console.log(`[window-screen] ${name} ${JSON.stringify(value)}`)
  fs.writeFileSync(path.join(outDir(), `${name.replace(/[^a-z0-9-]+/gi, '-')}.json`), JSON.stringify(value, null, 2))
}

/** A line of Windows PowerShell, on the CI runner only. */
function powershell(script: string): string {
  if (!IN_CI) throw new Error('refused outside CI')
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 60_000 }).trim()
}

function setResolution(size: { width: number; height: number }): void {
  powershell(`$ErrorActionPreference = 'Stop'; Set-DisplayResolution -Width ${size.width} -Height ${size.height} -Force | Out-Null`)
}

/** The pointer put at a place on the screen (physical pixels; the runner's scale is 1). */
function setPointer(x: number, y: number): void {
  const members = '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);'
  powershell(`Add-Type -Namespace Ws -Name Pointer -MemberDefinition '${members}'; [void][Ws.Pointer]::SetCursorPos(${Math.round(x)}, ${Math.round(y)})`)
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Every event the change sends to main, in order, with its time from here. */
async function startReading(): Promise<void> {
  await ctx!.app.evaluate(({ screen, BrowserWindow }, id) => {
    const w = BrowserWindow.fromId(id)!
    const g = globalThis as unknown as { __screenRead?: Array<Record<string, unknown>>; __screenStop?: () => void }
    g.__screenStop?.()
    const lines: Array<Record<string, unknown>> = []
    g.__screenRead = lines
    const from = Date.now()
    const displays = () => screen.getAllDisplays().map((d) => `${d.bounds.x},${d.bounds.y} ${d.bounds.width}x${d.bounds.height} work ${d.workArea.width}x${d.workArea.height} scale ${d.scaleFactor}`)
    const add = (what: string, more: Record<string, unknown> = {}) => lines.push({ t: Date.now() - from, what, ...more })
    const offs: Array<() => void> = []
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) {
      const fn = (_e: unknown, _d: unknown, changed?: string[]) => add(`screen ${ev}`, { changed: changed ?? null, displays: displays() })
      ;(screen as unknown as NodeJS.EventEmitter).on(ev, fn)
      offs.push(() => (screen as unknown as NodeJS.EventEmitter).removeListener(ev, fn))
    }
    for (const ev of ['move', 'moved', 'will-move', 'resize', 'resized', 'will-resize', 'maximize', 'unmaximize']) {
      const fn = () => add(`window ${ev}`, { bounds: w.getBounds(), displays: displays() })
      ;(w as unknown as NodeJS.EventEmitter).on(ev, fn)
      offs.push(() => (w as unknown as NodeJS.EventEmitter).removeListener(ev, fn))
    }
    const onInput = (_e: unknown, input: { type: string; globalX?: number; globalY?: number; movementX?: number; movementY?: number }) =>
      add(`input ${input.type}`, { pointer: screen.getCursorScreenPoint(), global: [input.globalX ?? null, input.globalY ?? null], movement: [input.movementX ?? null, input.movementY ?? null] })
    w.webContents.on('input-event', onInput)
    offs.push(() => w.webContents.removeListener('input-event', onInput))
    add('start', { bounds: w.getBounds(), pointer: screen.getCursorScreenPoint(), displays: displays() })
    g.__screenStop = () => { for (const off of offs) off() }
  }, winId)
}

/** The lines read since startReading. */
async function readLines(): Promise<Array<Record<string, unknown>>> {
  return ctx!.app.evaluate(() => (globalThis as unknown as { __screenRead?: Array<Record<string, unknown>> }).__screenRead ?? [])
}

/** The window shown on the primary display, at a place of its own. */
async function placeWindow(bounds: { x: number; y: number; width: number; height: number }): Promise<void> {
  await ctx!.app.evaluate(({ BrowserWindow }, { id, bounds }) => {
    const w = BrowserWindow.fromId(id)!
    if (w.isMaximized()) w.unmaximize()
    w.setBounds(bounds)
    w.showInactive()
  }, { id: winId, bounds })
}

async function windowBounds(): Promise<{ x: number; y: number; width: number; height: number }> {
  return ctx!.app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)!.getBounds(), winId)
}

/** Two places within a pixel or two of each other. */
const isAt = (a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean =>
  (['x', 'y', 'width', 'height'] as const).every((key) => Math.abs(a[key] - b[key]) <= 2)

async function primarySize(): Promise<{ width: number; height: number }> {
  return ctx!.app.evaluate(({ screen }) => screen.getPrimaryDisplay().size)
}

async function launch(opts?: Parameters<typeof launchIsolatedApp>[0]): Promise<void> {
  ctx = await launchIsolatedApp(opts)
  const win = await ctx.app.browserWindow(ctx.page)
  winId = await win.evaluate((w) => w.id)
}

async function close(): Promise<void> {
  if (CAN_CHANGE_SCREEN && IN_CI) {
    try { setResolution(WIDE) } catch { /* the runner is thrown away after the job */ }
  }
  const was = ctx
  ctx = undefined
  if (was) await closeIsolatedApp(was)
}

test.describe('the order of the events', () => {
  test.beforeAll(async () => { await launch() })
  test.afterAll(close)

  test('the order of the events a change of screen sends, and the input the system makes by itself', async () => {
    await placeWindow({ x: 100, y: 80, width: 1400, height: 850 })
    await pause(4_000)
    if (CAN_CHANGE_SCREEN) {
      // The pointer over the window, then the window moved under it, still.
      setPointer(800, 500)
      await pause(2_000)
      await startReading()
      await placeWindow({ x: 160, y: 130, width: 1400, height: 850 })
      await pause(2_000)
      say('window-moved-under-a-still-pointer', await readLines())

      await startReading()
      setResolution(NARROW)
      await pause(8_000)
      say('resolution-narrower', await readLines())
      expect(await primarySize(), 'premise: the screen did change').toEqual(NARROW)

      await startReading()
      setResolution(WIDE)
      await pause(8_000)
      say('resolution-wider', await readLines())
      expect(await primarySize(), 'premise: the screen did change back').toEqual(WIDE)
    }

    // The same events stated by the test, on both systems, and the window moved
    // with no drag event while the change settles, as a system moves it.
    await placeWindow({ x: 200, y: 150, width: 1300, height: 800 })
    await placeWindow(HELD_AT)
    await pause(HOME_SURE_MS)
    const home = await windowBounds()
    await startReading()
    for (const ev of ['display-removed', 'display-added'] as const) {
      await ctx!.app.evaluate(({ screen }, ev) => {
        ;(screen as unknown as NodeJS.EventEmitter).emit(ev, {}, screen.getPrimaryDisplay())
      }, ev)
      await pause(1_000)
    }
    // The last event and the move in one turn: the change cannot settle between them.
    const moved = await ctx!.app.evaluate(({ screen, BrowserWindow }, { id, to }) => {
      ;(screen as unknown as NodeJS.EventEmitter).emit('display-metrics-changed', {}, screen.getPrimaryDisplay(), ['bounds'])
      const w = BrowserWindow.fromId(id)!
      w.setBounds(to)
      return w.getBounds()
    }, { id: winId, to: MOVED_TO })
    expect(isAt(moved, home), 'premise: the window did move').toBe(false)
    await expect.poll(async () => isAt(await windowBounds(), home), { timeout: 30_000, message: 'the app put the window back' }).toBe(true)
    await pause(3_000)
    expect(isAt(await windowBounds(), home), 'and it stays there').toBe(true)
    const lines = await readLines()
    say('events-stated-by-the-test', lines)
    expect(lines.some((l) => String(l.what).startsWith('screen ')), 'premise: the stated events arrived').toBe(true)
    // The test's move and the app's one putting back: no other size on the way.
    const resizes = lines.filter((l) => l.what === 'window resize')
    say('events-stated-resizes', resizes)
    expect(resizes, 'one resize for the move of the test, one for the putting back').toHaveLength(2)
  })
})

// ── Twelve full terminals ───────────────────────────────────────────────────

/** Twelve plain terminals to restore, the first one shown. */
function seedTerminals(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const sessions = SESSION_IDS.map((id, i) => ({
    id, label: `Screen ${i + 1}`, workingDirectory: work, color: '#89b4fa', sessionType: 'local', shellOnly: true, provider: 'claude',
  }))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: SESSION_IDS[0], savedAt: Date.now() }, null, 2))
}

/** The shell's line that fills a terminal past its scrollback with lines wider
 *  than a narrow window, then leaves a file to say it has. */
function fillLine(marker: string): string {
  if (process.platform === 'win32') {
    return `$p = 'x' * 180; [Console]::Out.WriteLine([string]::Join([Environment]::NewLine, [string[]](1..10200 | ForEach-Object { "$_ $p" }))); Set-Content -LiteralPath '${marker}' -Value ok\r`
  }
  return `p=$(printf 'x%.0s' {1..180}); for i in {1..10200}; do echo "$i $p"; done; echo ok > '${marker}'\r`
}

/** Each function's own time in a CPU profile, the largest first. */
interface Profile {
  nodes: Array<{ id: number; callFrame: { functionName: string; url: string; lineNumber: number } }>
  samples?: number[]
  timeDeltas?: number[]
}

function largest(profile: Profile, n = 25): Array<{ fn: string; ms: number }> {
  const self = new Map<number, number>()
  const deltas = profile.timeDeltas ?? []
  ;(profile.samples ?? []).forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (deltas[i] ?? 0)))
  const byName = new Map<string, number>()
  for (const node of profile.nodes) {
    const us = self.get(node.id)
    if (!us) continue
    const name = `${node.callFrame.functionName || '(anonymous)'} ${path.basename(node.callFrame.url || '')}:${node.callFrame.lineNumber + 1}`
    byName.set(name, (byName.get(name) ?? 0) + us)
  }
  return [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([fn, us]) => ({ fn, ms: Math.round(us / 1000) }))
}

async function startMainProfile(): Promise<void> {
  await ctx!.app.evaluate(async () => {
    const inspector = process.getBuiltinModule('node:inspector')
    const session = new inspector.Session()
    session.connect()
    const post = (method: string) => new Promise<unknown>((done, fail) => session.post(method, (error: Error | null, result?: unknown) => (error ? fail(error) : done(result))))
    await post('Profiler.enable')
    await post('Profiler.start')
    ;(globalThis as unknown as { __mainProfile?: () => Promise<unknown> }).__mainProfile = async () => {
      const result = (await post('Profiler.stop')) as { profile: unknown }
      session.disconnect()
      return result.profile
    }
  })
}

const stopMainProfile = (): Promise<Profile> =>
  ctx!.app.evaluate(() => (globalThis as unknown as { __mainProfile: () => Promise<unknown> }).__mainProfile()) as Promise<Profile>

/** Every size main is given from here on, the session's id and its columns, in order. */
async function recordSizes(): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }) => {
    const all: Array<{ id: string; cols: number }> = []
    ;(globalThis as unknown as { __screenSizes?: typeof all }).__screenSizes = all
    ipcMain.on('pty:resize', (_e, id: string, cols: number) => { all.push({ id, cols }) })
  })
}

const givenSizes = (): Promise<Array<{ id: string; cols: number }>> =>
  ctx!.app.evaluate(() => [...((globalThis as unknown as { __screenSizes?: Array<{ id: string; cols: number }> }).__screenSizes ?? [])])

/** The widths each terminal was given, in order, a repeat left out. */
const widthsByTerminal = (all: Array<{ id: string; cols: number }>): Record<string, number[]> =>
  Object.fromEntries(SESSION_IDS.map((id) => [id, all.filter((s) => s.id === id).map((s) => s.cols).filter((cols, i, list) => i === 0 || cols !== list[i - 1])]))

/** The lines of the freeze record. */
function freezeLines(): Array<Record<string, unknown>> {
  const file = path.join(ctx!.dataDir, 'debug', 'freezes.jsonl')
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>)
}

test.describe('twelve full terminals', () => {
  test.skip(!CAN_CHANGE_SCREEN, 'only the Windows runner can change its screen')

  test.beforeAll(async () => {
    test.setTimeout(420_000)
    await launch({ seedExtra: seedTerminals })
    const page = ctx!.page
    const prompt = page.getByRole('dialog', { name: /Resume previous sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await page.locator('[data-testid="panel-tab-running"]').click()
    await expect(page.locator('.session-card')).toHaveCount(TERMINALS, { timeout: 60_000 })
    await placeWindow(LEFT_AT)
    // Each tab shown once, so each has its shell; the first is shown at the end.
    for (const id of [...SESSION_IDS].reverse()) {
      await page.locator(`[data-session-id="${id}"]`).click()
      await page.waitForTimeout(1500)
    }
    await page.waitForTimeout(8_000)
    const markers = SESSION_IDS.map((id) => path.join(ctx!.dataDir, 'work', `filled-${id}`))
    for (let i = 0; i < TERMINALS; i++) {
      await page.evaluate(({ id, data }) => {
        ;(window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI.pty.write(id, data)
      }, { id: SESSION_IDS[i], data: fillLine(markers[i]) })
    }
    await expect.poll(() => markers.filter((m) => fs.existsSync(m)).length, { timeout: 240_000, message: 'premise: every terminal was filled' }).toBe(TERMINALS)
    await page.waitForTimeout(8_000)
  })

  test.afterAll(close)

  test('a change of resolution and back: the window ends where it was left, and what it cost is recorded', async () => {
    const page = ctx!.page
    const left = await (await ctx!.app.browserWindow(page)).evaluate((w) => w.getBounds())
    await page.evaluate(() => {
      const held = window as unknown as { __longTasks?: Array<{ at: number; ms: number }> }
      held.__longTasks = []
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) held.__longTasks!.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) })
      }).observe({ type: 'longtask' })
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.start')
    await startMainProfile()

    await recordSizes()
    await startReading()
    setResolution(NARROW)
    await pause(8_000)
    expect(await primarySize(), 'premise: the screen did change').toEqual(NARROW)
    const narrow = await (await ctx!.app.browserWindow(page)).evaluate((w) => w.getBounds())
    const atNarrow = await givenSizes()
    setResolution(WIDE)
    // Settled, put back, and the record's 10 s after it.
    await pause(20_000)
    expect(await primarySize(), 'premise: the screen did change back').toEqual(WIDE)
    say('twelve-terminals-events', await readLines())
    const atWide = (await givenSizes()).slice(atNarrow.length)
    const widths = { narrower: widthsByTerminal(atNarrow), wider: widthsByTerminal(atWide) }
    say('twelve-terminals-widths', widths)

    const main = await stopMainProfile()
    const { profile } = (await cdp.send('Profiler.stop')) as unknown as { profile: Profile }
    fs.writeFileSync(path.join(outDir(), 'main.cpuprofile'), JSON.stringify(main))
    fs.writeFileSync(path.join(outDir(), 'page.cpuprofile'), JSON.stringify(profile))
    const ended = await (await ctx!.app.browserWindow(page)).evaluate((w) => w.getBounds())
    say('twelve-terminals-window', { left, narrow, ended })
    say('twelve-terminals-main-profile', largest(main))
    say('twelve-terminals-page-profile', largest(profile))
    say('twelve-terminals-long-tasks', await page.evaluate(() => (window as unknown as { __longTasks?: unknown }).__longTasks ?? []))
    say('twelve-terminals-freeze-record', freezeLines())

    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(ended[key] - left[key]), `the window is where it was left: ${key}`).toBeLessThanOrEqual(2)
    }
    expect(freezeLines().some((l) => l.kind === 'display'), 'the change wrote its line in the freeze record').toBe(true)
    for (const [name, byTerminal] of Object.entries(widths)) {
      for (const [id, given] of Object.entries(byTerminal)) {
        expect(given.length, `${id}: at most one width for the screen ${name} (${given.join(', ')})`).toBeLessThanOrEqual(1)
      }
    }
  })
})
