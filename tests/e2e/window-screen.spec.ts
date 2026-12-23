/**
 * The window's own screen, in the built app (issue #848; lane MEM43, pull
 * request 3).
 *
 * The first part reads the order of the events a change of screen sends to the
 * main process: every screen event, the window's 'move', 'resize',
 * 'will-resize' and the rest, every 'input-event' the web contents reports and
 * the list of displays, each with its time. It also reads which input events
 * the system makes by itself when it moves a window under a still pointer.
 * The list is printed and uploaded. Nothing is judged in this part.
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

test.describe.configure({ mode: 'serial', timeout: 240_000 })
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

async function primarySize(): Promise<{ width: number; height: number }> {
  return ctx!.app.evaluate(({ screen }) => screen.getPrimaryDisplay().size)
}

test.beforeAll(async () => {
  ctx = await launchIsolatedApp()
  const win = await ctx.app.browserWindow(ctx.page)
  winId = await win.evaluate((w) => w.id)
})

test.afterAll(async () => {
  if (CAN_CHANGE_SCREEN && IN_CI) {
    try { setResolution(WIDE) } catch { /* the runner is thrown away after the job */ }
  }
  if (ctx) await closeIsolatedApp(ctx)
})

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

  // The same events stated by the test, on both systems: the display list does
  // not change, so this reads only what the app is told and in what order.
  await startReading()
  for (const [ev, changed] of [['display-removed', undefined], ['display-added', undefined], ['display-metrics-changed', ['bounds']]] as const) {
    await ctx!.app.evaluate(({ screen }, { ev, changed }) => {
      ;(screen as unknown as NodeJS.EventEmitter).emit(ev, {}, screen.getPrimaryDisplay(), changed)
    }, { ev, changed: changed as string[] | undefined })
    await pause(1_000)
  }
  await placeWindow({ x: 120, y: 100, width: 1200, height: 800 })
  await pause(2_000)
  say('events-stated-by-the-test', await readLines())
  expect((await readLines()).some((l) => String(l.what).startsWith('screen ')), 'premise: the stated events arrived').toBe(true)
})
