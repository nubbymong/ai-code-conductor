/**
 * 2.1.3-beta.40 (lane LOGS40, PR 1): the Logs page, shot in the built app with its
 * real stylesheet, dark, at 1440 by 900, beside the approved Logs page v2
 * mockup. Each shot is asserted on what it must show before it is taken:
 *
 * - logs-list.png: Recent, the live conversation in its tray, then a day with
 *   its rows (a harness mark, the title, the project, the prompts, the time),
 *   one Earlier fold for everything older than the last seven days (a name and
 *   a count, as the store answers it: it never answers a day that old), the
 *   latest finished conversation open on the right with its outline beside it.
 * - logs-dates.png: the Dates grouping, reached by pressing the Earlier fold:
 *   the days of the last week, then a month as a name and a count; the month
 *   opened, its row saying its day (not a time, a month holds many days) while a
 *   day's rows say their time.
 * - logs-search.png: the search field with a word in it, the matches in place of
 *   the groups (the line with the word marked, the time, the project) and the
 *   open conversation kept on the right.
 * - logs-outline.png: the open conversation with its outline: a tick for each
 *   prompt, a longer one where it was resumed, a line for a new day, and a mark
 *   where the search matched.
 *
 * - logs-chat.png, logs-plain.png and logs-tools.png: the open conversation with its head
 *   (where it ran, the chips with their counts, the facts with the cost Tokenomics
 *   answered), drawn as Chat, then as Plain with the same line at the top, then its Tools.
 *
 * - logs-head.png, logs-conversation-more.png and logs-more.png (PR 3): the head with Resume (the one brand button,
 *   on the config the conversation last ran on, a saved config of this app) and its Export menu open; the open
 *   conversation's More (Rename, Open project folder, Open in Tokenomics, a rule, Delete); the page's More (Export
 *   all, Transcripts settings, a rule, Delete all). Nothing is pressed that does something: the channels of the actions answer a made-up
 *   target, and the menus are shot open and closed again.
 *
 * - logs-resume-off.png, logs-resume-start.png and logs-rename.png (PR 3, the same test): the head of a live conversation with
 *   Resume off and its reason (Live) beside it; the head of one whose file is gone where the harness carries the opening
 *   text (the button says Start from this); the title as a field. The field is closed with Escape. (Light mode is not
 *   shot: it waits for the light-mode pass.)
 *
 * - settings-logs.png, settings-logs-keep.png and settings-logs-noroom.png (PR 4, the fourth test): the page's More, Logging
 *   settings, opens Settings on General with the Logs group scrolled into view; the group after Sentinel (Logging, an Index
 *   row for each assistant in use, Index subagents, Keep for, Size with Reclaim space and Delete all), shot as it is; then Keep
 *   for 90 days, which asks first (the count, Export first, Delete, Cancel; focus is on Cancel), shot with the dialog open, and
 *   closed again with Escape with nothing saved; then Reclaim space with no room for it, shot with its word. Nothing that
 *   deletes anything is pressed: the sizes, and the answer that there is no room, are made up.
 *
 * - busy-order (2.1.3-beta.42, WAIT42 PR 4, the last test, in an app of its own under the e2e gate): a job of the
 *   Transcripts process says busy before its long call, and main hears it while the call still runs (no shot; its
 *   readings only). See the test's own head.
 *
 * Every shot is at rest: the pointer is moved off everything and the focus is
 * off the rows, so no hover or focus fill is in it.
 *
 * The conversations are made up here (stand-in titles, folders and text). The
 * Logs channels are answered in the main process by this spec, as the page asks
 * them (groups, a group's rows, the outline, the messages, the search), so each
 * shot shows the data it names; the app's own log worker is not asked.
 *
 * The shots and logs-readings.json go to LOGS_E2E_OUT (default
 * test-results/logs-page); each reading is printed as one `[logs-page]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { PROVIDER_IDS } from '../../src/shared/providers'
import { PROVIDER_NAMES } from '../../src/renderer/provider-names'
import { formatPictureBytes } from '../../src/shared/pictures'

/** The config the open conversation last ran on: a saved config of the app, so Resume is on. */
const CONFIG_ID = 'lgcfg-alpha'
function seedConfig(dataDir: string): void {
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify([
    { id: CONFIG_ID, label: 'Alpha site', workingDirectory: work, color: '', identityColorKey: 'indigo', sessionType: 'local', provider: 'claude' },
  ], null, 2))
  // The Allow Multi Spawn page is shown once over the whole app when a start finds saved configs: marked as offered.
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }, null, 2))
}

const OUT = process.env.LOGS_E2E_OUT ?? path.resolve(__dirname, '../../test-results/logs-page')
const HOUR = 3_600_000
const DAY = 24 * HOUR

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[logs-page] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'logs-readings.json'), JSON.stringify(readings, null, 2))
}

const page = (): Page => {
  if (!ctx) throw new Error('the app did not start')
  return ctx.page
}
const count = (): Locator => page().locator('[data-testid="logs-count"]')
const list = (): Locator => page().locator('[data-testid="logs-list"]')
const open = (): Locator => page().locator('[data-testid="logs-conversation"]')
const searchBox = (): Locator => page().locator('[role="searchbox"]')

/** The local day's key, as the page's groups are named. */
const dayKey = (ts: number): string => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Noon of a day, so a time of day is stable whatever the hour the run starts. */
const noon = (daysAgo: number, hour = 12, minute = 0): number => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo, hour, minute, 0).getTime()
}

const now = Date.now()
/** Stand-in conversations: titles, folders and machines are made up. */
const row = (id: number, title: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  conversationId: id, title, provider: 'claude', projectCwd: '/work/alpha', machineId: null, accountEmail: 'dev@example.test',
  sessionId: `s${id}`, nPrompt: 6, nReply: 9, nTool: 14, firstTs: noon(0, 9), lastTs: noon(0, 10), live: false, ...over,
})
const ROWS = {
  live: [row(1, 'Plan the cache migration', { live: true, nPrompt: 3, lastTs: now - 40_000, firstTs: now - 2 * HOUR })],
  today: [
    row(2, 'Fix the flaky retry test', { nPrompt: 7, lastTs: noon(0, 11, 20), firstTs: noon(0, 9, 5) }),
    row(3, 'Explain the build error', { projectCwd: '/work/beta', nPrompt: 4, lastTs: noon(0, 9, 40), firstTs: noon(0, 9, 10) }),
  ],
  yesterday: [
    row(4, 'Draft the release notes', { nPrompt: 9, lastTs: noon(1, 16, 5), firstTs: noon(1, 13) }),
    row(5, 'Review the parser change', { machineId: 'pi', nPrompt: 5, lastTs: noon(1, 10, 30), firstTs: noon(1, 9, 50) }),
  ],
  // 45 days ago is always in an earlier month than today's, and past the last seven days
  old: [row(6, 'Tidy the settings page', { projectCwd: '/work/beta', lastTs: noon(45, 15), firstTs: noon(45, 14) })],
}
/** A month's key (YYYY-MM), as Dates names the months before this one. */
const monthKey = (ts: number): string => dayKey(ts).slice(0, 7)
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** What the page calls that month: its name, with the year when it is not this one. */
const monthLabel = (ts: number): string => {
  const d = new Date(ts)
  return d.getFullYear() === new Date().getFullYear() ? MONTH_NAMES[d.getMonth()] : `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
}
// What the store answers: Recent is Live, the days of the last seven, then ONE 'earlier' group for all the rest
// (the page never gets a day that old by name); Dates is days for the last seven and a month for each before.
const GROUPS = {
  recent: {
    building: false,
    groups: [
      { key: 'live', name: null, count: 1, live: 1, lastTs: ROWS.live[0].lastTs },
      { key: dayKey(noon(0)), name: null, count: 2, live: 0, lastTs: noon(0, 11, 20) },
      { key: dayKey(noon(1)), name: null, count: 2, live: 0, lastTs: noon(1, 16, 5) },
      { key: 'earlier', name: null, count: 1, live: 0, lastTs: noon(45, 15) },
    ],
  },
  dates: {
    building: false,
    groups: [
      { key: dayKey(noon(0)), name: null, count: 2, live: 0, lastTs: noon(0, 11, 20) },
      { key: dayKey(noon(1)), name: null, count: 2, live: 0, lastTs: noon(1, 16, 5) },
      { key: monthKey(noon(45)), name: null, count: 1, live: 0, lastTs: noon(45, 15) },
    ],
  },
}
/** The open conversation: the latest finished one (id 2), over two runs and two days. */
const MESSAGES = [
  { runId: 7, idx: 0, ts: noon(1, 17, 40), role: 'user', kind: 'message', content: 'The retry test fails one run in five. Can you find out why?', toolName: null, toolMeta: null },
  { runId: 7, idx: 1, ts: noon(1, 17, 41), role: 'assistant', kind: 'message', content: 'It waits a fixed 200 ms for the server. I will read the helper that starts it first.', toolName: null, toolMeta: null },
  { runId: 7, idx: 2, ts: noon(1, 17, 41), role: 'assistant', kind: 'tool_call', content: '', toolName: 'Read', toolMeta: '{"file_path":"tests/helpers/server.ts"}' },
  { runId: 7, idx: 3, ts: noon(1, 17, 46), role: 'assistant', kind: 'message', content: 'The server is ready when it prints its port, not after a delay. I will wait for that line.', toolName: null, toolMeta: null },
  { runId: 8, idx: 0, ts: noon(0, 9, 5), role: 'user', kind: 'command', content: '/clear', toolName: null, toolMeta: null },
  { runId: 8, idx: 1, ts: noon(0, 9, 6), role: 'user', kind: 'message', content: 'Run the retry test fifty times and tell me how many fail.', toolName: null, toolMeta: null },
  { runId: 8, idx: 2, ts: noon(0, 9, 8), role: 'assistant', kind: 'tool_call', content: '', toolName: 'Bash', toolMeta: '{"command":"npx vitest run retry --repeat 50"}' },
  { runId: 8, idx: 3, ts: noon(0, 9, 12), role: 'assistant', kind: 'message', content: 'Fifty of fifty pass with the port wait in place. The delay was the cause.', toolName: null, toolMeta: null },
  { runId: 8, idx: 4, ts: noon(0, 11, 18), role: 'user', kind: 'message', content: 'Good. Add a note to the changelog.', toolName: null, toolMeta: null },
  { runId: 8, idx: 5, ts: noon(0, 11, 20), role: 'assistant', kind: 'message', content: 'Added: "Fixed the flaky retry test by waiting for the server to say it is ready."', toolName: null, toolMeta: null },
]
// what the worker answers: the reader's prompts, and where a run took the conversation up again
const OUTLINE = {
  prompts: [
    { runId: 7, idx: 0, ts: noon(1, 17, 40) },
    { runId: 8, idx: 1, ts: noon(0, 9, 6) },
    { runId: 8, idx: 4, ts: noon(0, 11, 18) },
  ],
  resumes: [{ runId: 8, idx: 0, ts: noon(0, 9, 5) }],
}
// the matched words sit between two control characters (SNIPPET_MARK_OPEN, SNIPPET_MARK_CLOSE of the shared types)
const M = (word: string): string => `\u0001${word}\u0002`
const HITS = [
  { runId: 8, idx: 3, conversationId: 2, ts: noon(0, 9, 12), role: 'assistant', provider: 'claude', projectCwd: '/work/alpha', machineId: null, title: 'Fix the flaky retry test', live: false, snippet: `Fifty of fifty pass with the port wait in place. The delay was the ${M('cause')}.` },
  { runId: 4, idx: 6, conversationId: 4, ts: noon(1, 15, 2), role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null, title: 'Draft the release notes', live: false, snippet: `Say what the ${M('cause')} of the retry change was, in one line.` },
  { runId: 5, idx: 2, conversationId: 5, ts: noon(1, 10, 41), role: 'assistant', provider: 'claude', projectCwd: '/work/alpha', machineId: 'pi', title: 'Review the parser change', live: false, snippet: `The parser change is the ${M('cause')} of the extra allocation.` },
]

/** What the worker answers for the open conversation's head: its facts, its tools and its files (made-up names). */
const DETAIL = {
  facts: {
    conversationId: 2, provider: 'claude', projectCwd: '/work/alpha', machineId: null, sessionId: 's2', live: false,
    firstTs: noon(1, 17, 40), lastTs: noon(0, 11, 20), nPrompt: 7, nReply: 9, nTool: 14, nFile: 3, activeMs: 2.5 * HOUR, runs: 2,
    accounts: ['dev@example.test'], fileKeys: ['k-7', 'k-8'],
  },
  tools: [{ name: 'Bash', count: 6 }, { name: 'Read', count: 5 }, { name: 'Edit', count: 3 }],
  files: [
    { path: '/work/alpha/tests/helpers/server.ts', count: 2 },
    { path: '/work/alpha/tests/retry.test.ts', count: 1 },
    { path: '/work/alpha/CHANGELOG.md', count: 1 },
  ],
}
/** What Tokenomics answers for each of the conversation's files: a cost and a model id. */
const COST = { costUsd: 1.84, model: 'claude-opus-4-8' }
/** What main answers for the open conversation's resume target: its newest file is there, on the saved config above. */
const TARGET = { uuid: '5b6f8f0e-3c1a-4f55-9d0e-2a7c1b9d4e11', cwd: '/work/alpha', configId: CONFIG_ID, provider: 'claude', machineId: null, fileThere: true }

/** From now on main answers this resume target (the head reads it again when a conversation is opened). */
async function answerTarget(target: Record<string, unknown>): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }, t) => {
    ipcMain.removeHandler('logs2:resumeTarget')
    ipcMain.handle('logs2:resumeTarget', () => t)
  }, target)
}

/** The window on the primary display at this size, shown; what was drawn is recorded. */
async function size(width: number, height: number): Promise<void> {
  const app = ctx!.app
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page())
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  let emulated = true
  try { await page().setViewportSize({ width, height }) } catch { emulated = false }
  await page().waitForTimeout(600)
  const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  record(`size-${width}x${height}`, { asked: { width, height }, workArea: { width: area.width, height: area.height }, emulated, drawn })
}

/** From now on the Logs channels the page reads answer what this spec says. */
async function takeOver(): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }, data) => {
    const answers: Record<string, (args: Record<string, any>) => unknown> = {
      'logs2:conversationGroups': (a) => (a.by === 'dates' ? data.groups.dates : data.groups.recent),
      'logs2:conversations': (a) => {
        const byKey: Record<string, unknown[]> = { live: data.rows.live, [data.keys.today]: data.rows.today, [data.keys.yesterday]: data.rows.yesterday, [data.keys.month]: data.rows.old }
        return (byKey[a.key] ?? []).slice(0, a.limit)
      },
      'logs2:outline': () => data.outline,
      'logs2:readMessages': () => data.messages,
      'logs2:search': () => data.hits,
      'logs2:conversationForSession': () => null,
      'logs2:conversation': () => data.detail,
      'tokenomics2:sessionDetail': () => data.cost,
      'logs2:resumeTarget': () => data.target,
    }
    for (const [channel, answer] of Object.entries(answers)) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (_e, args) => answer(args ?? {}))
    }
  }, { groups: GROUPS, rows: ROWS, outline: OUTLINE, messages: MESSAGES, hits: HITS, detail: DETAIL, cost: COST, target: TARGET, keys: { today: dayKey(noon(0)), yesterday: dayKey(noon(1)), month: monthKey(noon(45)) } })
}

/** What the Settings Logs group reads: a made-up size and counts (nothing older than a year is two hundred and more). */
const STORAGE = { bytes: 412_000_000, conversations: 2493, ready: true, older: { 365: 31, 90: 412, 30: 988 } }

/** The pointer off everything and the focus off the rows, so a shot shows no hover or focus fill. */
async function atRest(): Promise<void> {
  await page().mouse.move(2, 2)
  await page().evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
  await page().waitForTimeout(500)
}

test.describe('The Logs page: the list, the search and the outline (beta.40 lane LOGS40)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ seedExtra: seedConfig })
    // Whatever the boot left open (a notice, a tour step), closed.
    for (let i = 0; i < 3; i++) { await page().keyboard.press('Escape'); await page().waitForTimeout(200) }
    await takeOver()
    await size(1440, 900)
    await page().locator('aside [data-tour="nav-logs"]').click()
    await expect(page().locator('[data-testid="page-tab"][data-page="logs"][aria-current="page"]')).toBeVisible({ timeout: 15_000 })
    await expect(open()).toBeVisible({ timeout: 15_000 })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('the list: Recent, a live tray, days, one Earlier fold; the latest finished conversation open', async () => {
    await expect(count()).toHaveText('6 conversations')
    // The chips, Recent pressed.
    const chips = page().locator('[role="group"][aria-label="Group by"] button')
    expect(await chips.evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute('aria-pressed')]))).toEqual([
      ['Recent', 'true'], ['Projects', 'false'], ['Machines', 'false'], ['Accounts', 'false'], ['Dates', 'false'],
    ])
    // Live in its tray, then two days with their rows, then everything older as ONE Earlier fold (a name and a count).
    const groups = page().locator('[data-testid="log-group"]')
    await expect(groups).toHaveCount(4)
    expect(await groups.locator('[data-testid="log-group-name"]').allTextContents()).toEqual(['Live', 'Today', 'Yesterday', 'Earlier'])
    await expect(list().locator('[data-testid="log-conversation"]')).toHaveCount(5)
    const earlier = groups.nth(3).locator('[data-testid="log-group-earlier"]')
    await expect(earlier).toContainText('Earlier')
    await expect(earlier).toContainText('1')
    await expect(groups.nth(3).locator('[data-testid="log-conversation"]')).toHaveCount(0) // it reads no rows: it leads to Dates
    // The live row: a green dot with its label, and its age.
    const live = list().locator('[data-testid="log-conversation"]', { hasText: 'Plan the cache migration' })
    await expect(live.locator('[role="img"][aria-label="Live"]')).toBeVisible()
    await expect(live).toContainText(/now|\d+ min/)
    // A row is a button; the open one is the current one, and its title heads the right side.
    await expect(list().locator('button[data-testid="log-conversation"]')).toHaveCount(5)
    await expect(list().locator('[data-testid="log-conversation"][aria-current="true"]')).toContainText('Fix the flaky retry test')
    await expect(open().locator('h2')).toHaveText('Fix the flaky retry test')
    // The transcript is drawn, and the outline beside it.
    await expect(page().locator('[data-testid="chat-transcript"]')).toBeVisible()
    // Everything between two messages is one folded line, here the command that took the conversation up again; it opens to its
    // one quiet line, and is closed again before the shots.
    const commandFold = open().locator('[data-fold] .lg-run', { hasText: '1 command' })
    await expect(commandFold).toHaveCount(1)
    await commandFold.click()
    await expect(open().locator('[data-quiet="command"]')).toHaveCount(1)
    await expect(page().locator('.lg-rail')).toHaveAttribute('aria-hidden', 'true')
    // The page's own CSS must not take the padding off a row, the border off a chip, or the padding off the transcript's
    // own buttons: a rule over every button of the page once did (an unlayered rule beats the utilities of a chip).
    const row = await list().locator('[data-testid="log-conversation"]').first().evaluate((el) => {
      const s = getComputedStyle(el)
      return { top: parseFloat(s.paddingTop), left: parseFloat(s.paddingLeft), right: parseFloat(s.paddingRight), cursor: s.cursor }
    })
    expect(row.left).toBeGreaterThanOrEqual(8)
    expect(row.right).toBeGreaterThanOrEqual(8)
    expect(row.top).toBeGreaterThanOrEqual(4)
    expect(row.cursor).toBe('pointer')
    const chip = await page().locator('[data-testid="logs-by-recent"]').evaluate((el) => {
      const s = getComputedStyle(el)
      return { border: parseFloat(s.borderTopWidth), left: parseFloat(s.paddingLeft), height: el.getBoundingClientRect().height }
    })
    expect(chip.border).toBeGreaterThanOrEqual(1)
    expect(chip.left).toBeGreaterThanOrEqual(8)
    expect(chip.height).toBeGreaterThanOrEqual(26)
    const tool = await page().locator('[data-testid="chat-transcript"] .lg-qline').first().evaluate((el) => ({ left: parseFloat(getComputedStyle(el).paddingLeft) }))
    expect(tool.left).toBeGreaterThanOrEqual(8)
    await commandFold.click()
    await expect(commandFold).toHaveAttribute('aria-expanded', 'false')
    const fold = await list().locator('[data-testid="log-group-earlier"]').evaluate((el) => ({ left: parseFloat(getComputedStyle(el).paddingLeft) }))
    expect(fold.left).toBeGreaterThanOrEqual(8)
    await atRest()
    record('list', { padding: { row, chip, tool, fold }, rows: await list().locator('[data-testid="log-conversation"]').count(), head: await page().locator('[data-testid="logs-count"]').textContent() })
    await page().screenshot({ path: path.join(OUT, 'logs-list.png') })

    // A step and not a test of its own: the Snap e2e job's timeout is summed from the specs' tests.
    await test.step('Dates: the Earlier fold leads to it; days, then a month that opens to rows saying their day', async () => {
      await list().locator('[data-testid="log-group-earlier"]').click()
      await expect(page().locator('[data-testid="logs-by-dates"]')).toHaveAttribute('aria-pressed', 'true')
      const dateGroups = page().locator('[data-testid="log-group"]')
      await expect(dateGroups).toHaveCount(3)
      expect(await dateGroups.locator('[data-testid="log-group-name"]').allTextContents()).toEqual(['Today', 'Yesterday', monthLabel(noon(45))])
      // A month is a name and a count until it is pressed.
      const month = dateGroups.nth(2).locator('[data-testid="log-group-fold"]')
      await expect(month).toHaveAttribute('aria-expanded', 'false')
      await expect(dateGroups.nth(2).locator('[data-testid="log-conversation"]')).toHaveCount(0)
      await month.click()
      await expect(month).toHaveAttribute('aria-expanded', 'true')
      const monthRow = dateGroups.nth(2).locator('[data-testid="log-conversation"]')
      await expect(monthRow).toHaveCount(1)
      // A month holds many days, so its row says its day; a day's rows say their time.
      const d = new Date(noon(45, 15))
      const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      const monthAge = (await monthRow.locator('.lg-age').textContent())?.trim()
      expect(monthAge).toBe(`${d.getDate()} ${MON[d.getMonth()]}`)
      const dayAge = (await dateGroups.nth(0).locator('[data-conversation="2"] .lg-age').textContent())?.trim()
      expect(dayAge).toBe('11:20')
      await atRest()
      record('dates', { groups: await dateGroups.locator('[data-testid="log-group-name"]').allTextContents(), monthRowAge: monthAge, dayRowAge: dayAge })
      await page().screenshot({ path: path.join(OUT, 'logs-dates.png') })
      // Back to Recent for the shots that follow.
      await page().locator('[data-testid="logs-by-recent"]').click()
      await expect(page().locator('[data-testid="logs-by-recent"]')).toHaveAttribute('aria-pressed', 'true')
      await expect(page().locator('[data-testid="log-group"]')).toHaveCount(4)
    })
  })

  test('the search: matches in place of the groups, the open conversation kept', async () => {
    await searchBox().click()
    await page().keyboard.type('cause')
    await expect(page().locator('[data-testid="log-hit"]')).toHaveCount(3, { timeout: 10_000 })
    // Each match: the line with the word marked, its time and its project; one names its machine.
    const hits = page().locator('[data-testid="log-hit"]')
    await expect(hits.locator('mark')).toHaveCount(3)
    expect(await hits.locator('mark').allTextContents()).toEqual(['cause', 'cause', 'cause'])
    await expect(hits.nth(2)).toContainText('pi')
    await expect(hits.nth(0)).toContainText('alpha')
    // The groups are gone while the matches stand, and the open conversation is still open.
    await expect(page().locator('[data-testid="log-group"]')).toHaveCount(0)
    await expect(open().locator('h2')).toHaveText('Fix the flaky retry test')
    // The clear button is there, with the field's own label.
    await expect(page().locator('[aria-label="Clear search"]')).toBeVisible()
    await expect(searchBox()).toHaveAttribute('aria-label', 'Search conversations')
    const box = await searchBox().evaluate((el) => (el.parentElement as HTMLElement).getBoundingClientRect().width)
    expect(Math.abs(box - 300)).toBeLessThanOrEqual(2)
    await atRest()
    record('search', { hits: await hits.count(), fieldWidth: box })
    await page().screenshot({ path: path.join(OUT, 'logs-search.png') })
  })

  test('the outline, then the open conversation as Chat, as Plain and its Tools', async () => {
    const rail = page().locator('.lg-rail')
    await expect(rail.locator('i[data-k="prompt"]')).toHaveCount(3)
    await expect(rail.locator('i[data-k="resume"]')).toHaveCount(1)
    await expect(rail.locator('i[data-k="day"]')).toHaveCount(1)
    // The match in this conversation is marked on the strip; the others are not.
    await expect(rail.locator('i[data-k="hit"]')).toHaveCount(1)
    const widths = await rail.evaluate((el) => {
      const w = (k: string) => (el.querySelector(`i[data-k="${k}"]`) as HTMLElement).getBoundingClientRect().width
      return { prompt: w('prompt'), resume: w('resume'), day: w('day') }
    })
    record('outline', widths)
    expect(widths.resume).toBeGreaterThan(widths.prompt)
    expect(widths.day).toBeGreaterThan(widths.resume)
    // Picking a match stays on the matches and takes the reader to its line.
    await page().locator('[data-testid="log-hit"]').nth(0).click()
    await expect(page().locator('[data-testid="log-hit"]')).toHaveCount(3)
    await expect(open().locator('h2')).toHaveText('Fix the flaky retry test')
    await atRest()
    await page().screenshot({ path: path.join(OUT, 'logs-outline.png') })
    // The open conversation, drawn two ways: Chat and Plain, the same conversation with the same line at the top,
    // then its Tools. The search is cleared first, so the list stands as it did and the shots are of the page at rest.
    await searchBox().click()
    await page().keyboard.press('Escape')
    await expect(searchBox()).toHaveValue('')
    const messages = page().locator('[data-testid="chat-transcript"]')
    await expect(messages).toHaveAttribute('data-mview', 'chat')
    await expect(page().locator('[data-testid="logs-chip-messages"]')).toHaveAttribute('aria-pressed', 'true')
    // The head: where it ran, the chips with their counts, the facts with the cost Tokenomics answered.
    await expect(page().locator('[data-testid="logs-chip-tools"]')).toHaveText('Tools14')
    await expect(page().locator('[data-testid="logs-chip-files"]')).toHaveText('Files3')
    const facts = page().locator('[data-testid="logs-facts"] .lg-fact')
    await expect(facts).toHaveCount(5, { timeout: 10_000 })
    expect(await facts.allTextContents()).toEqual(['7prompts', '9replies', '2.5h', '2runs', '$3.68'])
    await expect(page().locator('[data-testid="logs-meta"] .lg-where')).toHaveText('alpha')
    // a group named View of two buttons, one pressed (the sidebar's switch look, 24 px)
    await expect(page().locator('[data-testid="logs-view"]')).toHaveAttribute('role', 'group')
    const switchButtons = page().locator('[data-testid="logs-view"] button[aria-pressed]')
    expect(await switchButtons.allTextContents()).toEqual(['Chat', 'Plain'])
    // The line at the top: the first message in view, by its key.
    const topKey = (): Promise<string | null> => messages.evaluate((el) => {
      const box = el.getBoundingClientRect()
      for (const n of Array.from(el.querySelectorAll('[data-msgkey]'))) if (n.getBoundingClientRect().bottom > box.top) return n.getAttribute('data-msgkey')
      return null
    })
    await messages.evaluate((el) => { el.scrollTop = 0 })
    await page().waitForTimeout(300)
    const chatTop = await topKey()
    expect(chatTop).toBe('7:0')
    await atRest()
    record('conversation-chat', { top: chatTop, head: await page().locator('[data-testid="logs-chip-tools"]').evaluate((el) => ({ height: el.getBoundingClientRect().height })) })
    await page().screenshot({ path: path.join(OUT, 'logs-chat.png') })
    await page().locator('[data-testid="logs-view-plain"]').click()
    await expect(messages).toHaveAttribute('data-mview', 'plain')
    await expect(page().locator('[data-testid="logs-view-plain"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(messages.locator('.lg-plain')).toBeVisible()
    const plainTop = await topKey()
    expect(plainTop).toBe(chatTop)
    await atRest()
    record('conversation-plain', { top: plainTop, switchHeight: await page().locator('[data-testid="logs-view"]').evaluate((el) => el.getBoundingClientRect().height) })
    await page().screenshot({ path: path.join(OUT, 'logs-plain.png') })
    // Tools: the list in the place of the messages, with no view switch while it is shown.
    await page().locator('[data-testid="logs-chip-tools"]').click()
    await expect(page().locator('[data-testid="logs-tools"] .lg-li')).toHaveCount(3)
    expect(await page().locator('[data-testid="logs-tools"] .lg-li .lg-nm').allTextContents()).toEqual(['Bash', 'Read', 'Edit'])
    await expect(page().locator('[data-testid="logs-view"]')).toHaveCount(0)
    // the messages stay in place, unseen, under the list (the reader's place is kept)
    await expect(messages).toBeHidden()
    await atRest()
    await page().screenshot({ path: path.join(OUT, 'logs-tools.png') })
    // Back to the messages, to the same line at the top, and to Chat (the saved choice).
    await page().locator('[data-testid="logs-chip-messages"]').click()
    await expect(messages).toBeVisible()
    expect(await topKey()).toBe(plainTop)
    await page().locator('[data-testid="logs-view-chat"]').click()
    await expect(messages).toHaveAttribute('data-mview', 'chat')

    // A step and not a test of its own (the Snap e2e job's timeout is summed from the specs' tests): the head's
    // Resume and Export, and the two More menus, each shot open and closed again with nothing pressed.
    await test.step('the head: Resume and Export; the conversation\'s More and the page\'s More', async () => {
      const head = open().locator('header')
      const resume = page().locator('[data-testid="logs-resume"]')
      // left to right: the title, the View switch, Resume, Export, More
      await expect(resume).toBeEnabled({ timeout: 10_000 })
      await expect(resume).toHaveText('Resume')
      const x = async (loc: Locator): Promise<number> => (await loc.boundingBox())!.x
      const order = [await x(head.locator('h2')), await x(page().locator('[data-testid="logs-view"]')), await x(resume), await x(page().locator('[data-testid="logs-export"]')), await x(page().locator('[data-testid="logs-conversation-more"]'))]
      expect(order).toEqual([...order].sort((a, b) => a - b))
      const look = await resume.evaluate((el) => {
        const s = getComputedStyle(el)
        return { height: el.getBoundingClientRect().height, background: s.backgroundColor, color: s.color, radius: parseFloat(s.borderTopLeftRadius) }
      })
      expect(look.height).toBe(24)
      const exportLook = await page().locator('[data-testid="logs-export"]').evaluate((el) => {
        const s = getComputedStyle(el)
        return { height: el.getBoundingClientRect().height, border: parseFloat(s.borderTopWidth), radius: parseFloat(s.borderTopLeftRadius) }
      })
      expect(exportLook.height).toBe(24)
      expect(exportLook.border).toBe(1)
      // Export, open: Markdown, JSON, Copy text
      await page().locator('[data-testid="logs-export"]').click()
      const exportMenu = page().locator('[data-testid="logs-export-menu"]')
      await expect(exportMenu).toBeVisible()
      expect(await exportMenu.locator('[role="menuitem"]').allTextContents()).toEqual(['Markdown', 'JSON', 'Copy text'])
      await page().mouse.move(2, 2)
      await page().waitForTimeout(500)
      record('head', { resume: look, export: exportLook })
      await page().screenshot({ path: path.join(OUT, 'logs-head.png') })
      await page().keyboard.press('Escape')
      await expect(exportMenu).toHaveCount(0)
      // The open conversation's More: Rename, Open project folder, Open in Tokenomics, a rule, Delete
      await page().locator('[data-testid="logs-conversation-more"]').click()
      const conversationMenu = page().locator('[data-testid="logs-conversation-menu"]')
      await expect(conversationMenu).toBeVisible()
      expect(await conversationMenu.locator('[role="menuitem"], [role="separator"]').evaluateAll((els) => els.map((e) => (e.getAttribute('role') === 'separator' ? '---' : e.textContent?.trim())))).toEqual(
        ['Rename', 'Open project folder', 'Open in Tokenomics', '---', 'Delete'],
      )
      await page().mouse.move(2, 2)
      await page().waitForTimeout(500)
      await page().screenshot({ path: path.join(OUT, 'logs-conversation-more.png') })
      await page().keyboard.press('Escape')
      await expect(conversationMenu).toHaveCount(0)
      // The page's More: Export all, Transcripts settings, a rule, Delete all
      await page().locator('[data-testid="logs-more"]').click()
      const pageMenu = page().locator('[data-testid="logs-menu"]')
      await expect(pageMenu).toBeVisible()
      expect(await pageMenu.locator('[role="menuitem"], [role="separator"]').evaluateAll((els) => els.map((e) => (e.getAttribute('role') === 'separator' ? '---' : e.textContent?.trim())))).toEqual(
        ['Export all', 'Transcripts settings', '---', 'Delete all'],
      )
      await page().mouse.move(2, 2)
      await page().waitForTimeout(500)
      await page().screenshot({ path: path.join(OUT, 'logs-more.png') })
      await page().keyboard.press('Escape')
      await expect(pageMenu).toHaveCount(0)
      await atRest()
    })

    // The head where Resume cannot be pressed (the reason is beside it, not on hover only), where the file is gone and the
    // harness carries the opening text (Start from this), and the title as a field. Nothing that does something is pressed:
    // the target is a made-up answer and the field is closed with Escape.
    await test.step('the head: Resume off with its reason, Start from this, the rename field', async () => {
      const resume = page().locator('[data-testid="logs-resume"]')
      const why = page().locator('[data-testid="logs-resume-why"]')
      const row = (name: string): Locator => list().locator('[data-testid="log-conversation"]', { hasText: name })
      // a live conversation: Resume is off, and says Live beside the button
      await row('Plan the cache migration').click()
      await expect(open().locator('h2')).toHaveText('Plan the cache migration')
      await expect(resume).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 })
      await expect(why).toHaveText('Live')
      await expect(resume).toHaveAttribute('aria-describedby', 'logs-resume-why')
      const offWidth = (await resume.boundingBox())!.width
      await atRest()
      await page().screenshot({ path: path.join(OUT, 'logs-resume-off.png') })
      // its file gone, on a harness that carries the opening text: the button says Start from this and is on
      await answerTarget({ ...TARGET, uuid: null, cwd: null, fileThere: false, canStartFrom: true })
      await row('Draft the release notes').click()
      await expect(open().locator('h2')).toHaveText('Draft the release notes')
      await expect(resume).toHaveText('Start from this', { timeout: 10_000 })
      await expect(resume).toBeEnabled()
      await expect(why).toHaveCount(0)
      const startWidth = (await resume.boundingBox())!.width
      record('resume-width', { off: offWidth, start: startWidth })
      await atRest()
      await page().screenshot({ path: path.join(OUT, 'logs-resume-start.png') })
      // its file gone where the opening text is not carried: off, with File gone beside it
      await answerTarget({ ...TARGET, uuid: null, cwd: null, fileThere: false, canStartFrom: false })
      await row('Fix the flaky retry test').click()
      await expect(open().locator('h2')).toHaveText('Fix the flaky retry test')
      await expect(why).toHaveText('File gone', { timeout: 10_000 })
      // the title as a field: focus is in it, and Escape closes it and puts the focus back on More
      await page().locator('[data-testid="logs-conversation-more"]').click()
      await page().locator('[data-testid="logs-conversation-menu"] [role="menuitem"]', { hasText: 'Rename' }).click()
      const field = open().locator('h2 input')
      await expect(field).toBeFocused()
      // (not atRest: it takes the focus off, and leaving the field sets the name)
      await page().mouse.move(2, 2)
      await page().waitForTimeout(500)
      await expect(field).toBeFocused()
      // the field has the head's free room and shows the title from its first letter (it was about 140 px wide, with the first letter cut off)
      const fit = await field.evaluate((el) => { const i = el as HTMLInputElement; return { width: i.clientWidth, scrollWidth: i.scrollWidth, scrollLeft: i.scrollLeft } })
      record('rename-field', fit)
      expect(fit.scrollLeft).toBe(0)
      expect(fit.scrollWidth).toBeLessThanOrEqual(fit.width)
      await page().screenshot({ path: path.join(OUT, 'logs-rename.png') })
      await page().keyboard.press('Escape')
      await expect(field).toHaveCount(0)
      await expect(page().locator('[data-testid="logs-conversation-more"]')).toBeFocused()
      // as it was for the shots that follow
      await answerTarget(TARGET)
      await atRest()
    })
  })

  // PR 4. The sizes the group reads are a made-up answer; nothing is pressed that does something (Export first and Delete
  // are not, and the dialog is closed with Escape).
  test('Settings, Logs: the link from the Logs page, the group after Sentinel, and Keep for asking first', async () => {
    await ctx!.app.evaluate(({ ipcMain }, s) => {
      ipcMain.removeHandler('logs2:storage')
      ipcMain.handle('logs2:storage', () => s)
    }, STORAGE)
    // The page's More, Transcripts settings: Settings opens on General with the group scrolled into view.
    await page().locator('aside [data-tour="nav-logs"]').click()
    await expect(page().locator('[data-testid="page-tab"][data-page="logs"][aria-current="page"]')).toBeVisible({ timeout: 15_000 })
    await page().locator('[data-testid="logs-more"]').click()
    await page().locator('[data-testid="logs-menu"] [role="menuitem"]', { hasText: 'Transcripts settings' }).click()
    await expect(page().locator('[data-testid="page-tab"][data-page="settings"][aria-current="page"]')).toBeVisible({ timeout: 15_000 })
    const section = page().locator('[data-testid="settings-logs"]')
    // (0.95, not 1: the runner drew it with 0.9992 of its height in view, a pixel under a sticky edge)
    await expect(section).toBeInViewport({ ratio: 0.95, timeout: 15_000 })
    const top = (await section.boundingBox())!.y
    expect(top, 'the group was scrolled to, not left where the page puts it').toBeLessThan(450)
    // After Sentinel; the words of each row; the switches on; Forever; the size as it reads it.
    await expect(page().locator('[data-testid="settings-sentinel"] + [data-testid="settings-logs"]')).toHaveCount(1)
    await expect(section.locator('[data-testid="settings-logs-row-logging"]')).toHaveText('Indexing')
    // An Index row for each assistant in use: this app's one config is for the first assistant, so the others have none.
    const [first, ...others] = PROVIDER_IDS
    await expect(section.locator(`[data-testid="settings-logs-row-${first}"]`)).toHaveText(`Index ${PROVIDER_NAMES[first]}`)
    await expect(section.locator(`[data-testid="settings-logs-switch-${first}"]`)).toHaveAttribute('aria-checked', 'true')
    for (const id of others) await expect(section.locator(`[data-testid="settings-logs-row-${id}"]`)).toHaveCount(0)
    await expect(section.locator('[data-testid="settings-logs-row-subagents"]')).toHaveText('Index subagents')
    for (const name of ['logging', 'subagents']) await expect(section.locator(`[data-testid="settings-logs-switch-${name}"]`)).toHaveAttribute('aria-checked', 'true')
    const keep = section.locator('[data-testid="settings-logs-keep"]')
    expect(await keep.locator('option').allTextContents()).toEqual(['Forever', '1 year', '90 days', '30 days'])
    await expect(keep).toHaveValue('')
    await expect(section.locator('[data-testid="settings-logs-size"]')).toHaveText(formatPictureBytes(STORAGE.bytes))
    await expect(section.locator('[data-testid="settings-logs-reclaim"]')).toHaveText('Reclaim space')
    await expect(section.locator('[data-testid="settings-logs-delete-all"]')).toHaveText('Delete all')
    // Security no longer holds the switch or Clear index.
    await expect(page().getByText('Index conversation logs')).toHaveCount(0)
    await expect(page().getByText('Clear index')).toHaveCount(0)
    await atRest()
    await section.screenshot({ path: path.join(OUT, 'settings-logs.png') })
    // Keep for a shorter time asks first: how many, Export first, Delete, Cancel. Escape is Cancel and saves nothing.
    await keep.selectOption('90')
    const dialog = page().locator('[data-testid="settings-logs-keep-dialog"]')
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    await expect(dialog.locator('h2')).toHaveText('Keep for 90 days')
    await expect(dialog.locator('[data-testid="settings-logs-keep-count"]')).toHaveText(`${STORAGE.older[90]} conversations older`)
    // a modal: focus is inside it, on Cancel (never on the red Delete)
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    expect((await dialog.locator('button').allTextContents()).map((t) => t.trim()).filter((t) => t)).toEqual(['Export first', 'Cancel', 'Delete'])
    await atRest()
    await page().screenshot({ path: path.join(OUT, 'settings-logs-keep.png') })
    await page().keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(keep).toHaveValue('')
    // Reclaim space with no room for it says so, with the room it needs, beside the buttons and inside the group (a made-up answer).
    const NEED = 1_800_000_000
    await ctx!.app.evaluate(({ ipcMain }, need) => {
      ipcMain.removeHandler('logs2:reclaim')
      ipcMain.handle('logs2:reclaim', () => ({ noRoom: true, need }))
    }, NEED)
    await section.locator('[data-testid="settings-logs-reclaim"]').click()
    const word = section.locator('[data-testid="settings-logs-reclaimed"]')
    await expect(word).toHaveText(`Not enough room, needs ${formatPictureBytes(NEED)}`)
    const wordBox = (await word.boundingBox())!
    const sectionBox = (await section.boundingBox())!
    expect(wordBox.x + wordBox.width, 'the word stays inside the group').toBeLessThanOrEqual(sectionBox.x + sectionBox.width)
    await atRest()
    await section.screenshot({ path: path.join(OUT, 'settings-logs-noroom.png') })
    record('settings-logs', { top, size: formatPictureBytes(STORAGE.bytes) })
  })
})

/**
 * WAIT42 PR 4 (#823): a job's busy reaches main while the job's own synchronous call still holds the Transcripts process,
 * through the pipe that ships (Electron's utility process, fork-transcripts-worker.ts), in the built app. Its own app,
 * started under the e2e gate (CCC_E2E_WATCHDOG=1 with the e2e data folder, an app that is not packaged), so main has the
 * hook index.ts sets only then; the page is not touched.
 *
 * The process is asked to hold itself for HOLD_MS in ONE synchronous call behind the same job helper as every long call of
 * the index (worker-job.ts: busy, the call, done), started on its next turn as a timer's job is, so that no question of
 * main's is open meanwhile and only the busy keeps the ask from naming it. Main stamps when busy and done arrived; the
 * process stamps when its call began and ended; both are Date.now() on the one machine. Judged:
 * - busy arrived while the call still ran, at least a second before it ended (it is posted just before the call);
 * - done arrived after the call ended;
 * - during a hold longer than the ask's slowest naming (a ping 30 s after the last word, two 5 s misses: 40 s), main sent
 *   no ping and never named the process silent, and the row listens after it.
 * The readings are printed as one `[logs-page] busy-order` line and kept in logs-readings.json.
 *
 * Windows only: the proof through the utility process pipe is made on the Windows runner alone. The Snap e2e job, the one job
 * that runs this spec, has one runner (windows-2025) and no input of the workflow runs the spec on macOS or Linux, and no CI
 * plumbing was added for them. The order itself (busy before the call, done after it, also when the call throws, no ping while
 * busy holds) is proved on every system by worker-job.test.ts and transcripts-worker-answers.test.ts, which the Windows, Ubuntu
 * and macOS test jobs run; what this test adds, the pipe, rests on the same Electron on the other two systems and is unproved there.
 */
test.describe('Transcripts: a job says busy before its long call, and main hears it while the call runs (WAIT42 PR 4)', () => {
  test.skip(process.platform !== 'win32', 'the pipe proof runs on the Windows runner of the Snap e2e job only; the unit tests prove the order on every system')
  const HOLD_MS = 50_000

  test('the busy of a 50 s synchronous call reaches main while the call runs; no ping, no silence, the row listening', async () => {
    test.setTimeout(180_000)
    const own = await launchIsolatedApp({ env: () => ({ CCC_E2E_WATCHDOG: '1' }) })
    try {
      type Hold = { askedAt: number; busyAt: number | null; doneAt: number | null; pings: number; silences: number; startedAt: number | null; endedAt: number | null; answeredAt: number; state: string }
      // The process answers once it has opened its index (a question before that is refused at once): ask until it takes it.
      let r: Hold | { error: string } = { error: 'not asked' }
      const until = Date.now() + 60_000
      while (Date.now() < until) {
        r = await own.app.evaluate(async (_electron, ms) => {
          const hold = (globalThis as Record<string, unknown>).__cccTranscriptsHoldForTest as ((n: number) => Promise<unknown>) | undefined
          if (typeof hold !== 'function') return { error: 'no hook: the e2e gate is not on' }
          try { return await hold(ms) } catch (e) { return { error: String((e as Error)?.message ?? e) } }
        }, HOLD_MS) as Hold | { error: string }
        if (!('error' in r) || /no hook/.test(r.error)) break
        await new Promise((res) => setTimeout(res, 1_000))
      }
      if ('error' in r) throw new Error(`the hold was not taken: ${r.error}`)
      const lead = r.busyAt !== null && r.endedAt !== null ? r.endedAt - r.busyAt : null
      record('busy-order', { holdMs: HOLD_MS, ...r, busyLeadMs: lead, busyAfterStartMs: r.busyAt !== null && r.startedAt !== null ? r.busyAt - r.startedAt : null })
      expect(r.startedAt, 'the process stamped the start of its call').not.toBeNull()
      expect(r.endedAt, 'the process stamped the end of its call').not.toBeNull()
      expect(r.endedAt! - r.startedAt!, 'the call held the process for the whole hold').toBeGreaterThanOrEqual(HOLD_MS)
      expect(r.busyAt, 'busy reached main').not.toBeNull()
      expect(lead!, 'busy reached main at least a second before the call ended').toBeGreaterThanOrEqual(1_000)
      expect(r.doneAt, 'done reached main').not.toBeNull()
      expect(r.doneAt!, 'done reached main after the call ended').toBeGreaterThanOrEqual(r.endedAt! - 50)
      expect(r.pings, 'no ping went while the job said it was busy').toBe(0)
      expect(r.silences, 'the working process was never named not answering').toBe(0)
      expect(r.state).toBe('listening')
    } finally {
      await closeIsolatedApp(own)
    }
  })
})
