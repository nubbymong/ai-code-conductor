/**
 * 2.1.3-beta.43: what a start of the built app costs, and what the first open of the Agent Canvas costs.
 *
 * Read for the build of this checkout:
 *  - the scripts and stylesheets the built window loads at its start (helpers/start-files.ts);
 *  - the window's memory ten seconds after its first draw;
 *  - the time to that first draw, from the page's own start and from the launch call;
 *  - the time from a press on the canvas button to the pane's first frame, the first open of a run.
 * One table: start-measure.md in START_MEASURE_OUT, the run's log and the run's summary.
 *
 * Held: the start scripts hold neither the panes that open on a press nor the drawing library; they and the stylesheets are under their
 * ceilings (helpers/start-files.ts); and the first open of the canvas, the median of the starts, is under 200 ms. And, against the built
 * files themselves: with the canvas pane's file gone the pane says to restart the app, and the window does not load the file once it is back.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { LATE_MARKERS, readStartFiles, startFileProblems, type StartFiles } from './helpers/start-files'

const OUT = process.env.START_MEASURE_OUT ?? path.resolve(__dirname, '../../test-results/start-measure')
const BUILD_DIR = path.resolve(__dirname, '../..')
const TAB = 'start-measure-1'
/** Launches read, after one that is thrown away. */
const ROUNDS = 5
/** How long after the first draw the window's memory is read. */
const SETTLED_MS = 10_000
/** A first open over this is said in the table. */
const SLOW_OPEN_MS = 300
/** The most the first open of the canvas may take (the median of the starts). */
const OPEN_BOUND_MS = 200
interface Reading { drawMs: number; fromLaunchMs: number; privateKb: number; workingKb: number; openMs: number }

/** Claude Code's stand-in: answers its version, then sits ready. */
function standInScript(): string {
  return [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    'if (!process.stdin.isTTY) process.exit(0)',
    "process.stdout.write('Start measure stand-in: ready' + String.fromCharCode(13, 10))",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.on('data', (c) => { if (c.includes(3)) process.exit(0) })",
    "process.stdin.on('end', () => process.exit(0))",
    'setInterval(() => {}, 60000)',
    '',
  ].join('\n')
}

/** Writes the stand-in into `dir` behind npm's cmd shim; answers the folder to put first on PATH. */
function installStandIn(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), standInScript())
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
  return dir
}

/** One Claude Code tab to restore. */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  const sessions = [{ id: TAB, label: 'Measured', workingDirectory: work, color: '#89b4fa', sessionType: 'local', provider: 'claude' }]
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TAB, savedAt: Date.now() }, null, 2))
}

/** A start of the app with the one tab to restore. `step`: the launch's steps, for a reading timed from them. */
function startApp(step: (name: string, at: number) => void = () => {}): Promise<IsolatedApp> {
  return launchIsolatedApp({
    probe: { step },
    seedExtra: seed,
    env: (dataDir) => ({ PATH: [installStandIn(path.join(dataDir, 'stand-in')), process.env.PATH ?? ''].join(path.delimiter) }),
  })
}

/** The window on the primary display, shown, so it is laid out and drawn; the tab resumed and in front, its canvas button there. */
async function toCanvasButton({ app, page }: IsolatedApp): Promise<void> {
  const win = await app.browserWindow(page)
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) })
  const prompt = page.getByRole('dialog', { name: /Resume previous sessions/i })
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await prompt.getByRole('button', { name: 'Resume' }).click()
  await page.locator('[data-testid="panel-tab-running"]').click()
  await page.locator(`[data-session-id="${TAB}"]`).click()
  await expect(page.locator(`[data-terminal-session="${TAB}"] .xterm`)).toHaveCount(1, { timeout: 30_000 })
  await expect(page.getByTestId('canvas-button')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(3000)
}

async function readOneStart(): Promise<Reading> {
  let ctx: IsolatedApp | undefined
  let launchedAt = 0
  try {
    ctx = await startApp((name, at) => { if (name === 'launch') launchedAt = at })
    const { app, page } = ctx
    const drawn = await page.waitForFunction(() => {
      const entry = performance.getEntriesByName('first-contentful-paint')[0]
      return entry ? { ms: entry.startTime, at: performance.timeOrigin + entry.startTime } : null
    }, undefined, { timeout: 30_000 }).then((h) => h.jsonValue())
    await page.waitForTimeout(Math.max(0, drawn!.at + SETTLED_MS - Date.now()))
    const win = await app.browserWindow(page)
    const pid = await win.evaluate((w) => w.webContents.getOSProcessId())
    const memory = await app.evaluate(({ app: electronApp }, p) => electronApp.getAppMetrics().find((m) => m.pid === p)?.memory ?? null, pid)
    expect(memory, 'the window\'s process is in the app\'s metrics').not.toBeNull()

    await toCanvasButton(ctx)

    // Pressed and timed in the page itself: to the pane's root, then two frames, so it has been drawn.
    const openMs = await page.evaluate(() => new Promise<number>((resolve, reject) => {
      const button = document.querySelector<HTMLButtonElement>('[data-testid="canvas-button"]')
      if (!button) { reject(new Error('no canvas button')); return }
      let from = 0
      const watch = new MutationObserver(() => {
        if (!document.querySelector('[data-testid="canvas-pane-root"]')) return
        watch.disconnect()
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - from)))
      })
      watch.observe(document.body, { childList: true, subtree: true })
      setTimeout(() => reject(new Error('the canvas pane never showed')), 30_000)
      from = performance.now()
      button.click()
    }))

    return {
      drawMs: drawn!.ms,
      fromLaunchMs: drawn!.at - launchedAt,
      privateKb: memory!.privateBytes ?? 0,
      workingKb: memory!.workingSetSize,
      openMs,
    }
  } finally {
    await closeIsolatedApp(ctx)
  }
}

/** The canvas pane's file taken away from the built app: the pane says to restart, offers nothing to press, and the window keeps the failed
 *  import, so putting the file back loads nothing until a restart. The file is put back whatever happens. */
async function paneFileGone(): Promise<void> {
  const rendererDir = path.join(BUILD_DIR, 'out', 'renderer')
  const assets = path.join(rendererDir, 'assets')
  const inStart = new Set(readStartFiles(rendererDir).scripts.map((s) => s.name))
  const chunks = fs.readdirSync(assets).filter((f) => f.endsWith('.js') && !inStart.has(f) && fs.readFileSync(path.join(assets, f), 'utf8').includes(LATE_MARKERS['the canvas pane']))
  expect(chunks, 'the canvas pane has a file of its own').toHaveLength(1)
  const file = path.join(assets, chunks[0])
  const gone = `${file}.gone`
  let ctx: IsolatedApp | undefined
  fs.renameSync(file, gone)
  try {
    ctx = await startApp()
    await toCanvasButton(ctx)
    await ctx.page.getByTestId('canvas-button').click()
    const failed = ctx.page.getByTestId('pane-load-failed')
    await expect(failed).toHaveText('This part of the app could not be loaded. Restart the app to try again.', { timeout: 30_000 })
    await expect(failed.locator('button')).toHaveCount(0)
    fs.renameSync(gone, file)
    // As a string: the test's own compiler would turn an import() in a function into a require.
    const again = await ctx.page.evaluate(`import(new URL(${JSON.stringify(`./assets/${chunks[0]}`)}, document.baseURI).href).then(() => 'loaded', () => 'failed')`)
    // True of the Chromium of this Electron (152); later releases fetch such a file again, and then a Retry can work.
    expect(again, 'the window now loads a file it failed to load before: a pane could offer Retry again (components/latePanes.tsx)').toBe('failed')
  } finally {
    if (fs.existsSync(gone)) fs.renameSync(gone, file)
    await closeIsolatedApp(ctx)
  }
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function spread(values: number[], per: number): string {
  const shown = (v: number): string => Math.round(v / per).toLocaleString('en-US')
  return `${shown(median(values))} (${shown(Math.min(...values))} to ${shown(Math.max(...values))})`
}

function table(files: StartFiles, readings: Reading[]): string {
  const read = (key: keyof Reading, per = 1): string => spread(readings.map((r) => r[key]), per)
  const lines = [
    `| median of ${ROUNDS} starts (least to most) | this build |`,
    '|---|---|',
    `| start scripts, KB | ${Math.round(files.scriptBytes / 1024).toLocaleString('en-US')} |`,
    `| start stylesheets, KB | ${Math.round(files.styleBytes / 1024).toLocaleString('en-US')} |`,
    `| loaded at start that could load later | ${files.holds.join(', ') || 'none'} |`,
    `| window memory 10 s after first draw, private MB | ${read('privateKb', 1024)} |`,
    `| window memory 10 s after first draw, working set MB | ${read('workingKb', 1024)} |`,
    `| first draw, ms from the page's start | ${read('drawMs')} |`,
    `| first draw, ms from the launch call | ${read('fromLaunchMs')} |`,
    `| first open of the canvas, press to first frame, ms | ${read('openMs')} |`,
  ]
  const open = median(readings.map((r) => r.openMs))
  if (open > SLOW_OPEN_MS) lines.push('', `The first open of the canvas took over ${SLOW_OPEN_MS} ms on this runner (${Math.round(open)} ms).`)
  return lines.join('\n') + '\n'
}

test('a start: its files, its memory after ten seconds, its first draw, and the first open of the canvas', async () => {
  test.setTimeout(600_000)
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (the stand-in is a cmd shim)')
  const files = readStartFiles(path.join(BUILD_DIR, 'out', 'renderer'))
  const readings: Reading[] = []
  for (let round = 0; round <= ROUNDS; round++) {
    const reading = await readOneStart()
    console.log(`[start-measure] round ${round} ${JSON.stringify(reading)}`)
    if (round > 0) readings.push(reading)
  }
  const report = table(files, readings)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'start-measure.md'), report)
  fs.writeFileSync(path.join(OUT, 'start-measure.json'), JSON.stringify({ files, readings }, null, 2))
  console.log(report)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### A start of the built app\n\n${report}`)

  await paneFileGone()

  expect(readings.every((r) => r.privateKb > 0 && r.drawMs > 0 && r.fromLaunchMs > 0 && r.openMs > 0), 'every figure was read').toBe(true)
  expect(startFileProblems(files), 'what the start loads').toEqual([])
  expect(median(readings.map((r) => r.openMs)), 'the first open of the canvas').toBeLessThan(OPEN_BOUND_MS)
})
