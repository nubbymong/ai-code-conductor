/**
 * Back after an update (2.1.3-beta.43, #877), in the built app: when the Restoring cover goes, every tab is as it would be after a click.
 *
 * On the Windows runner (the dispatched Snap e2e input, job back-after-update), agent sessions through the session helper on the fake CLI
 * this commit built (helper/target/release/aicc-fake-cli.exe, AICC_FAKE_CLI_AS=claude) copied as claude.exe first on the app's PATH:
 *
 * 1. three Claude Code tabs start in a window 1800 wide, each with a status (the context percentage its card shows), one of them then left
 *    alone for a minute;
 * 2. the app updates (helpers/as-an-update.ts: the Update button, Keep running, the sessions let go of, an installer that does nothing);
 * 3. it starts again with a window 1280 wide, and nothing is clicked.
 *
 * When the cover goes, no tab is kept with a word, no CLI was started again, each session was told the narrower width, and only once, each
 * card shows its status, and the front tab's screen is drawn at that width. The hidden tabs' screens can be read only once they are shown:
 * each tab is then shown, and its terminal holds a screen drawn at that width, no size goes to any session and nothing is drawn again (the
 * stand-in draws only at its start, at a key and at a new size).
 *
 * Windows only: macOS and Linux end their held sessions at an update, so no tab takes one over there. No pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { plantStandInInstaller, savedByAnOlderVersion, updateAsTheAppDoes } from './helpers/as-an-update'

const OUT = process.env.BACK_E2E_OUT ?? path.resolve(__dirname, '../../test-results/back-after-update')
const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const FAKE_CLI = path.resolve(__dirname, '../../helper/target/release/aicc-fake-cli.exe')
const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const ACCOUNT = 'profile-e2e-back'
const TABS = ['back-update-a', 'back-update-b', 'back-update-c'] as const
/** What each card is to show when the update starts, and so after it. The third tab's is given once and then left alone. */
const PERCENT: Record<string, number> = { 'back-update-a': 45, 'back-update-b': 60, 'back-update-c': 70 }
const IDLE_MS = 60_000
const WIDE = { width: 1800, height: 1000 }
const NARROW = { width: 1280, height: 800 }

test.skip(process.platform !== 'win32', 'an update keeps sessions on Windows alone')

const readings: Record<string, unknown> = {}
function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[back-after-update] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'back-after-update-readings.json'), JSON.stringify(readings, null, 2))
}

type CliLine = { t: string; pid: number; cwd?: string; cols?: number; rows?: number }
const cliLines = (file: string): CliLine[] => {
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { return [] }
  return text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) as CliLine } catch { return null } }).filter((r): r is CliLine => !!r)
}
/** The stand-in of a tab: the one start of the tab's own folder, and the size it was last told. */
function toldSize(log: string, tab: string): { pid: number; cols: number; rows: number } | null {
  const lines = cliLines(log)
  const start = lines.filter((l) => l.t === 'start' && path.basename(l.cwd ?? '') === tab)
  if (start.length !== 1) return null
  const last = lines.filter((l) => l.pid === start[0].pid && (l.t === 'start' || l.t === 'resize')).pop()
  return last?.cols && last.rows ? { pid: start[0].pid, cols: last.cols, rows: last.rows } : null
}
const starts = (log: string) => cliLines(log).filter((l) => l.t === 'start').length
const resizes = (log: string) => cliLines(log).filter((l) => l.t === 'resize').length
/** How many sizes each tab's stand-in has been told since it started. */
const resizesOf = (log: string, pids: Record<string, { pid: number } | null>) => {
  const lines = cliLines(log)
  return Object.fromEntries(TABS.map((id) => [id, lines.filter((l) => l.t === 'resize' && l.pid === pids[id]?.pid).length]))
}

const holderPids = (dataDir: string): number[] => {
  const dir = path.join(dataDir, 'helper', 'store')
  let names: string[] = []
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')) } catch { return [] }
  return names.map((n) => { try { return Number((JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) as { pid?: number }).pid) } catch { return 0 } }).filter((p) => p > 0)
}
const kill = (pid: number) => { spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 }) }
const keepLog = (dataDir: string, tag: string): void => {
  fs.mkdirSync(OUT, { recursive: true })
  try {
    const text = fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8').split(dataDir).join('<data>')
    fs.writeFileSync(path.join(OUT, `app-log-${tag}.txt`), text.split('\n').slice(-600).join('\n'))
  } catch { /* none */ }
}

const windowState = (dataDir: string, size: { width: number; height: number }) =>
  fs.writeFileSync(path.join(dataDir, 'resources', 'CONFIG', 'window-state.json'), JSON.stringify({ ...size, x: 0, y: 0, isMaximized: false }))

/** The set the first start restores by itself: three tabs on one account (no sign-in: the stand-in reads none), agent sessions through the helper. */
function seed(dataDir: string): void {
  const resources = path.join(dataDir, 'resources')
  const config = path.join(resources, 'CONFIG')
  const profiles = path.join(resources, 'account-profiles')
  fs.mkdirSync(path.join(profiles, ACCOUNT, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(profiles, 'profiles.json'), JSON.stringify({ profiles: [{ id: ACCOUNT, name: 'Account A', accountEmail: '', createdAt: 1, isPrimary: true }] }))
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
  // The DOM renderer, so the terminal's rows can be read; agent sessions through the session helper.
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, agentSessionsThroughHelper: true, terminal: { gpuRendering: false }, gpuDefaultOnMigrated: true }, null, 2))
  const sessions = TABS.map((id, i) => {
    const work = path.join(dataDir, 'work', id)
    fs.mkdirSync(work, { recursive: true })
    return { id, label: `Tab ${i + 1}`, workingDirectory: work, color: '#89b4fa', sessionType: 'local', provider: 'claude', profileId: ACCOUNT }
  })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TABS[0], savedAt: Date.now(), savedForUpdate: { fromVersion: '2.0.0' } }))
  windowState(dataDir, WIDE)
}

/** Watches the Restoring cover from the page's load: that it stood, what it kept, and that it went. */
function watchCover(): void {
  const w = window as unknown as { __cover: { seen: boolean; gone: boolean; kept: string[] } }
  w.__cover = { seen: false, gone: false, kept: [] }
  const read = (): void => {
    const cover = document.querySelector('[data-testid="restoring-overlay"]')
    if (cover) {
      w.__cover.seen = true
      w.__cover.kept = [...cover.querySelectorAll('[data-testid="restoring-chip"][data-st="kept"]')].map((c) => c.getAttribute('aria-label') ?? '')
    } else if (w.__cover.seen) w.__cover.gone = true
  }
  new MutationObserver(read).observe(document.documentElement, { childList: true, subtree: true, attributes: true })
  read()
}

/** Main counts the sizes the window tells it, from the start of the app. */
const countSizes = (app: ElectronApplication) => app.evaluate(({ ipcMain }) => {
  const g = globalThis as unknown as { __sizes: Array<{ id: string; cols: number; rows: number }> }
  g.__sizes = []
  ipcMain.on('pty:resize', (_event, id: string, cols: number, rows: number) => { g.__sizes.push({ id, cols, rows }) })
})
const sizesTold = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __sizes: Array<{ id: string; cols: number; rows: number }> }).__sizes)

/** Each card's context percentage, read as it stands. */
const cards = (page: Page) => page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, document.querySelector(`[data-session-id="${id}"] [data-testid="card-percent"]`)?.textContent ?? null])), [...TABS])

/** The widths of the full-width lines a tab's terminal holds: the stand-in draws its prompt box's rules one short of its width. */
const ruleWidths = (page: Page, id: string) => page.evaluate((tab) => [...document.querySelectorAll(`[data-terminal-session="${tab}"] .xterm-rows > div`)]
  .map((row) => (row.textContent ?? '').trim()).filter((text) => text.length > 20 && /^\u2500+$/.test(text)).map((text) => text.length), id)

let current: { ctx?: IsolatedApp; next?: ElectronApplication; unplant?: () => void } = {}

test.afterEach(async () => {
  const dataDir = current.ctx?.dataDir
  if (dataDir) keepLog(dataDir, 'at-end')
  for (const pid of dataDir ? holderPids(dataDir) : []) kill(pid)
  if (current.next && current.ctx) await closeIsolatedApp({ app: current.next, dataDir: current.ctx.dataDir }).catch(() => undefined)
  else await closeIsolatedApp(current.ctx).catch(() => undefined)
  current.unplant?.()
  current = {}
})

test('after an update and a start at another width, every tab is back with its screen and its status, with no click', async () => {
  test.setTimeout(420_000)
  expect(fs.existsSync(FAKE_CLI), 'build the stand-in first: cargo build --release --bin aicc-fake-cli').toBe(true)
  current.unplant = plantStandInInstaller()
  let cliLog = ''
  const env = (dataDir: string): Record<string, string | undefined> => {
    const bin = path.join(dataDir, 'bin')
    fs.mkdirSync(bin, { recursive: true })
    if (!fs.existsSync(path.join(bin, 'claude.exe'))) fs.copyFileSync(FAKE_CLI, path.join(bin, 'claude.exe'))
    cliLog = path.join(dataDir, 'fake-cli.jsonl')
    const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'Path'
    return { [pathKey]: `${bin}${path.delimiter}${process.env[pathKey] ?? ''}`, AICC_FAKE_CLI_AS: 'claude', AICC_FAKE_CLI_LOG: cliLog }
  }

  // 1. The first run: the three tabs restore by themselves.
  current.ctx = await launchIsolatedApp({ seedExtra: seed, env })
  const { app, page, dataDir } = current.ctx
  const config = path.join(dataDir, 'resources', 'CONFIG')
  await expect.poll(() => starts(cliLog), { timeout: 60_000, message: 'each tab starts its CLI' }).toBe(TABS.length)
  await expect(page.getByTestId('restoring-overlay')).toHaveCount(0, { timeout: 60_000 })
  // A status for each, as its status line would write it where the app's own post did not arrive. Once the card shows it the file is taken
  // away, so only what the app holds can bring it back.
  const give = async (id: string, percent: number): Promise<void> => {
    const file = path.join(dataDir, 'resources', 'status', `${id}.json`)
    fs.writeFileSync(file, JSON.stringify({ sessionId: id, contextUsedPercent: percent, contextWindowSize: 200_000 }))
    await expect(page.locator(`[data-session-id="${id}"] [data-testid="card-percent"]`)).toHaveText(`${percent}%`, { timeout: 20_000 })
    fs.rmSync(file, { force: true })
  }
  await give(TABS[2], PERCENT[TABS[2]])
  await give(TABS[0], 30)
  await give(TABS[1], 50)
  await page.waitForTimeout(IDLE_MS)
  await give(TABS[0], PERCENT[TABS[0]])
  await give(TABS[1], PERCENT[TABS[1]])
  const wide = Object.fromEntries(TABS.map((id) => [id, toldSize(cliLog, id)]))
  record('wide', wide)
  // An update keeps a session whose Conductor tools go through its holder: without that each would be ended, and started again.
  const appLog = (): string => { try { return fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8') } catch { return '' } }
  await expect.poll(() => TABS.filter((id) => appLog().includes(`${id}: its Conductor tools go through its holder`)).length, { timeout: 30_000, message: 'each session is one an update keeps' }).toBe(TABS.length)

  // 2. The app updates.
  const asked = path.join(dataDir, 'asked.txt')
  await updateAsTheAppDoes(app, page, asked)
  keepLog(dataDir, 'first-run')
  expect(fs.existsSync(asked), 'the release check asked, and was refused').toBe(true)
  record('saved for the update by', savedByAnOlderVersion(config))
  // What each stand-in had been told before the app starts again.
  const resizedBefore = resizesOf(cliLog, wide)

  // 3. It starts again, narrower. Nothing is clicked until the cover has gone and everything has been read.
  windowState(dataDir, NARROW)
  const next = await electron.launch({ args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`], env: isolatedLaunchEnv(dataDir, env(dataDir)) })
  current.next = next
  await countSizes(next)
  const shown = await next.firstWindow()
  await shown.waitForLoadState('domcontentloaded')
  await shown.evaluate(watchCover)
  await shown.waitForFunction(() => (window as unknown as { __cover: { gone: boolean } }).__cover.gone, null, { timeout: 90_000 })

  const kept = await shown.evaluate(() => (window as unknown as { __cover: { kept: string[] } }).__cover.kept)
  const resizedNow = resizesOf(cliLog, wide)
  const sinceStart = Object.fromEntries(TABS.map((id) => [id, resizedNow[id] - resizedBefore[id]]))
  // The front tab's screen, as it stands: nothing has been clicked.
  const frontLines = await ruleWidths(shown, TABS[0])
  const atGone = { cards: await cards(shown), sizes: Object.fromEntries(TABS.map((id) => [id, toldSize(cliLog, id)])), starts: starts(cliLog), sinceStart, frontLines, kept }
  record('when the cover went', atGone)
  expect(atGone.kept, 'no tab is kept with a word').toEqual([])
  expect(atGone.starts, 'each tab took its session over: no CLI started again').toBe(TABS.length)
  const front = atGone.sizes[TABS[0]]
  expect(front, 'the stand-in of the front tab').not.toBeNull()
  expect(front!.cols, 'the window is narrower now').toBeLessThan(wide[TABS[0]]!.cols)
  for (const id of TABS) {
    expect.soft(atGone.sizes[id], `${id} was told its tab's size`).toEqual({ pid: wide[id]!.pid, cols: front!.cols, rows: front!.rows })
    expect.soft(atGone.sinceStart[id], `${id}'s session was told a size once since the app started again`).toBe(1)
    expect.soft(atGone.cards[id], `${id}'s card shows its status`).toBe(`${PERCENT[id]}%`)
  }
  expect.soft(new Set(atGone.frontLines), 'the front tab is drawn at its width, before any click').toEqual(new Set([front!.cols - 1]))
  await expect(shown.getByRole('dialog', { name: /Resume previous sessions/i })).toHaveCount(0)
  expect(test.info().errors, 'every tab as it would be after a click').toHaveLength(0)

  // 4. Each tab is shown: its screen is there at its width, and showing it tells no session anything.
  await shown.waitForTimeout(3_000)
  const toldSoFar = await sizesTold(next)
  const before = { told: toldSoFar.length, drawn: resizes(cliLog) }
  record('sizes told before any tab is shown', toldSoFar)
  expect(Object.fromEntries(TABS.map((id) => [id, toldSoFar.filter((s) => s.id === id).length])), 'main was told one size for each tab').toEqual(Object.fromEntries(TABS.map((id) => [id, 1])))
  for (const id of [...TABS].reverse()) {
    await shown.locator(`[data-session-id="${id}"]`).click({ timeout: 10_000 })
    // A hidden tab's rows are painted when it is shown, a frame after the click: until then they are what was last painted. So the screen is
    // waited for; nothing but the paint may change it (no size is told and nothing is drawn again, below).
    await expect.poll(async () => [...new Set(await ruleWidths(shown, id))], { timeout: 15_000, message: `${id}: every full-width line is of its width` }).toEqual([front!.cols - 1])
  }
  await shown.waitForTimeout(3_000)
  const after = { told: (await sizesTold(next)).length, drawn: resizes(cliLog) }
  record('after each tab was shown', { before, after, sizes: (await sizesTold(next)).slice(before.told) })
  expect(after, 'no size went to a session and nothing was drawn again').toEqual(before)
})
