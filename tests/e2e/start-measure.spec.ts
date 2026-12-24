/**
 * 2.1.3-beta.43: what a start of the built app costs, and what the first open of the Agent Canvas costs.
 *
 * Read for this build and, when START_BASE_DIR names a built checkout of an earlier commit, for that build too, launches taken in turn so
 * the two meet the same runner:
 *  - the scripts and stylesheets the built window loads at its start (helpers/start-files.ts);
 *  - the window's memory ten seconds after its first draw;
 *  - the time to that first draw, from the page's own start and from the launch call;
 *  - the time from a press on the canvas button to the pane's first frame, the first open of a run.
 * One table: start-measure.md in START_MEASURE_OUT, the run's log and the run's summary.
 *
 * Held: the built start file of this build holds neither the panes that open on a press nor the drawing library; it is smaller than the
 * earlier build's by 1,500 KB or more; and the first open of the canvas, the median of the starts, is under 500 ms.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { readStartFiles, type StartFiles } from './helpers/start-files'

const OUT = process.env.START_MEASURE_OUT ?? path.resolve(__dirname, '../../test-results/start-measure')
const HEAD_DIR = path.resolve(__dirname, '../..')
const BASE_DIR = process.env.START_BASE_DIR
const TAB = 'start-measure-1'
/** Launches read per build, after one of each that is thrown away. */
const ROUNDS = 5
/** How long after the first draw the window's memory is read. */
const SETTLED_MS = 10_000
/** A first open over this is said in the table. */
const SLOW_OPEN_MS = 300
/** The most the first open of the canvas may take (the median of the starts). */
const OPEN_BOUND_MS = 500
/** The least the start scripts must be smaller than the earlier build's. */
const SMALLER_BY = 1500 * 1024

interface Build { name: 'before' | 'after'; dir: string }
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

async function readOneStart(build: Build): Promise<Reading> {
  let ctx: IsolatedApp | undefined
  let launchedAt = 0
  try {
    ctx = await launchIsolatedApp({
      appPath: path.join(build.dir, 'out', 'main', 'index.js'),
      probe: { step: (name, at) => { if (name === 'launch') launchedAt = at } },
      seedExtra: seed,
      env: (dataDir) => ({ PATH: [installStandIn(path.join(dataDir, 'stand-in')), process.env.PATH ?? ''].join(path.delimiter) }),
    })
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

    // The window on the primary display, shown, so it is laid out and drawn.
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

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function spread(values: number[], per: number): string {
  const shown = (v: number): string => Math.round(v / per).toLocaleString('en-US')
  return `${shown(median(values))} (${shown(Math.min(...values))} to ${shown(Math.max(...values))})`
}

function table(builds: Build[], files: StartFiles[], readings: Reading[][]): string {
  const cells = (cell: (i: number) => string): string => builds.map((_, i) => cell(i)).join(' | ')
  const read = (key: keyof Reading, per = 1): string => cells((i) => spread(readings[i].map((r) => r[key]), per))
  const lines = [
    `| median of ${ROUNDS} starts (least to most) | ${builds.map((b) => b.name).join(' | ')} |`,
    `|---|${builds.map(() => '---|').join('')}`,
    `| start scripts, KB | ${cells((i) => Math.round(files[i].scriptBytes / 1024).toLocaleString('en-US'))} |`,
    `| start stylesheets, KB | ${cells((i) => Math.round(files[i].styleBytes / 1024).toLocaleString('en-US'))} |`,
    `| loaded at start that could load later | ${cells((i) => files[i].holds.join(', ') || 'none')} |`,
    `| window memory 10 s after first draw, private MB | ${read('privateKb', 1024)} |`,
    `| window memory 10 s after first draw, working set MB | ${read('workingKb', 1024)} |`,
    `| first draw, ms from the page's start | ${read('drawMs')} |`,
    `| first draw, ms from the launch call | ${read('fromLaunchMs')} |`,
    `| first open of the canvas, press to first frame, ms | ${read('openMs')} |`,
  ]
  builds.forEach((b, i) => {
    const open = median(readings[i].map((r) => r.openMs))
    if (open > SLOW_OPEN_MS) lines.push('', `The first open of the canvas took over ${SLOW_OPEN_MS} ms on this runner (${b.name}: ${Math.round(open)} ms).`)
  })
  return lines.join('\n') + '\n'
}

test('a start: its files, its memory after ten seconds, its first draw, and the first open of the canvas', async () => {
  test.setTimeout(600_000)
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (the stand-in is a cmd shim)')
  const builds: Build[] = [...(BASE_DIR ? [{ name: 'before' as const, dir: BASE_DIR }] : []), { name: 'after' as const, dir: HEAD_DIR }]
  const files = builds.map((b) => readStartFiles(path.join(b.dir, 'out', 'renderer')))
  const readings: Reading[][] = builds.map(() => [])
  for (let round = 0; round <= ROUNDS; round++) {
    for (const [i, build] of builds.entries()) {
      const reading = await readOneStart(build)
      console.log(`[start-measure] round ${round} ${build.name} ${JSON.stringify(reading)}`)
      if (round > 0) readings[i].push(reading)
    }
  }
  const report = table(builds, files, readings)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'start-measure.md'), report)
  fs.writeFileSync(path.join(OUT, 'start-measure.json'), JSON.stringify({ builds: builds.map((b, i) => ({ name: b.name, files: files[i], readings: readings[i] })) }, null, 2))
  console.log(report)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### A start of the built app\n\n${report}`)

  for (const [i, build] of builds.entries()) {
    expect(readings[i].every((r) => r.privateKb > 0 && r.drawMs > 0 && r.fromLaunchMs > 0 && r.openMs > 0), `${build.name}: every figure was read`).toBe(true)
  }
  const after = builds.length - 1
  expect(files[after].holds, 'what the start scripts hold that loads when first opened').toEqual([])
  if (BASE_DIR) expect(files[0].scriptBytes - files[after].scriptBytes, 'the start scripts are smaller than the earlier build\'s').toBeGreaterThanOrEqual(SMALLER_BY)
  expect(median(readings[after].map((r) => r.openMs)), 'the first open of the canvas').toBeLessThan(OPEN_BOUND_MS)
})
