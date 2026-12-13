/**
 * 2.1.3-beta.37 lane DR37: a whole group dragged by its header in the built
 * app, and the tab bar read after it. The owner, 2026-12-10: "when i have one
 * thing in one group i cant drag the group"; the rule since 2026-12-09: the
 * sidebar and the tab bar "should mirror each other i.e. top to bottom equals
 * left to right".
 *
 * Three Claude Code tabs are restored from a seeded session list, each on a
 * quiet stand-in for the CLI first on the app's PATH (as sidebar-refresh.spec.ts
 * does): two started from configs of the group Alpha, one from the one config
 * of the group Solo. config-groups.json holds Alpha then Solo, so Running
 * draws Alpha's two cards, then Solo's one, and the tab bar the same.
 *
 * - The one-card group Solo is dragged by its header onto the top half of
 *   Alpha's block (drag events with a DataTransfer, at the block's real
 *   position on the laid-out page): the drop line is drawn above Alpha, Solo's
 *   card moves above Alpha's two, the tab bar reads the same order, and
 *   config-groups.json is written in the new order.
 * - Alt+Down on Solo's header moves it back below Alpha, and the tab bar and
 *   the file follow again.
 *
 * Each reading is printed as one `[group-drag]` line and kept in
 * group-drag-readings.json, with a shot of the sidebar after the drop, in
 * GROUP_DRAG_E2E_OUT (default test-results/sidebar-group-drag).
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'

const OUT = process.env.GROUP_DRAG_E2E_OUT ?? path.resolve(__dirname, '../../test-results/sidebar-group-drag')

const ALPHA = { id: 'grp-alpha', name: 'Alpha' }
const SOLO = { id: 'grp-solo', name: 'Solo' }
/** The tabs, in the order they were started (the session list's order). */
const TABS = [
  { id: 'gd-alpha-1', label: 'Alpha one', config: 'cfg-alpha-1', key: 'slate-blue' },
  { id: 'gd-solo', label: 'Solo one', config: 'cfg-solo', key: 'pink' },
  { id: 'gd-alpha-2', label: 'Alpha two', config: 'cfg-alpha-2', key: 'indigo' },
] as const
const ALPHA_FIRST = ['gd-alpha-1', 'gd-alpha-2', 'gd-solo']
const SOLO_FIRST = ['gd-solo', 'gd-alpha-1', 'gd-alpha-2']

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[group-drag] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'group-drag-readings.json'), JSON.stringify(readings, null, 2))
}

/** A quiet stand-in for the CLI: it answers --version and waits. */
function standInScript(): string {
  return [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    'if (!process.stdin.isTTY) process.exit(0)',
    "process.stdout.write('Group drag stand-in: ready' + String.fromCharCode(13, 10))",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.on('data', (c) => { if (String(c).includes(String.fromCharCode(3))) process.exit(0) })",
    "process.stdin.on('end', () => process.exit(0))",
    'setInterval(() => {}, 60000)',
    '',
  ].join('\n')
}

/** Writes the stand-in into `dir` behind npm's cmd shim; answers the folder
 *  to put first on PATH. */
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

const configDir = (dataDir: string) => path.join(dataDir, 'resources', 'CONFIG')

function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const config = configDir(dataDir)
  fs.mkdirSync(config, { recursive: true })
  const sessions = TABS.map((t) => ({ id: t.id, label: t.label, workingDirectory: work, color: '', identityColorKey: t.key, sessionType: 'local', provider: 'claude', configId: t.config }))
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TABS[0].id, savedAt: Date.now() }, null, 2))
  const configs = [
    { id: 'cfg-alpha-1', label: 'Alpha one', identityColorKey: 'slate-blue', groupId: ALPHA.id },
    { id: 'cfg-solo', label: 'Solo one', identityColorKey: 'pink', groupId: SOLO.id },
    { id: 'cfg-alpha-2', label: 'Alpha two', identityColorKey: 'indigo', groupId: ALPHA.id },
  ].map((c) => ({ workingDirectory: work, color: '', sessionType: 'local', provider: 'claude', ...c }))
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify(configs, null, 2))
  fs.writeFileSync(path.join(config, 'config-groups.json'), JSON.stringify([ALPHA, SOLO], null, 2))
  // The Allow Multi Spawn page is shown once over the whole app when a start
  // finds saved configs; marked as offered, as sidebar-refresh.spec.ts does.
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }, null, 2))
}

const page = () => ctx!.page
const running = () => page().getByTestId('running-tab')
const block = (id: string) => running().locator(`[data-group-id="${id}"]`)
const header = (id: string) => block(id).locator('.grp-head')
/** Top to bottom: the cards of the Running list. */
const sidebarOrder = (): Promise<(string | null)[]> => page().evaluate(() =>
  [...document.querySelectorAll('[data-testid="running-tab"] [data-session-id]')].map((el) => el.getAttribute('data-session-id')))
/** Left to right: the session tabs of the tab bar. */
const tabOrder = (): Promise<(string | null)[]> => page().evaluate(() =>
  [...document.querySelectorAll('[data-testid="session-tab"]')].map((el) => el.closest('[data-tab-key]')?.getAttribute('data-tab-key') ?? null))
/** The group order config-groups.json holds now. */
const savedGroups = (): string[] => (JSON.parse(fs.readFileSync(path.join(configDir(ctx!.dataDir), 'config-groups.json'), 'utf8')) as { id: string }[]).map((g) => g.id)

test.describe('Sidebar: a whole group dragged by its header, and the tab bar after it (lane DR37)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (the stand-in is a cmd shim)')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({
      seedExtra: seed,
      env: (dataDir) => {
        const bin = installStandIn(path.join(dataDir, 'stand-in'))
        return { PATH: [bin, process.env.PATH ?? ''].join(path.delimiter) }
      },
    })
    // The window on the primary display at 1280 by 720, shown, so it is laid
    // out and the blocks have their real boxes.
    const area = await ctx.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    const win = await ctx.app.browserWindow(ctx.page)
    await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) })
    const prompt = ctx.page.getByRole('dialog', { name: /Resume previous sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await ctx.page.locator('[data-testid="panel-tab-running"]').click()
    await expect(running().locator('.session-card')).toHaveCount(TABS.length, { timeout: 45_000 })
    await expect(page().locator('[data-testid="session-tab"]')).toHaveCount(TABS.length, { timeout: 15_000 })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
    ctx = undefined
  })

  test('the one-card group dragged above the other: its card goes with it, the tab bar reads the same order, and the order is saved', async () => {
    expect(await sidebarOrder()).toEqual(ALPHA_FIRST)
    expect(await tabOrder()).toEqual(ALPHA_FIRST)
    await expect(header(SOLO.id)).toHaveAttribute('draggable', 'true')
    const box = await block(ALPHA.id).boundingBox()
    expect(box, 'Alpha\'s block is laid out').not.toBeNull()
    const at = { clientX: Math.round(box!.x + box!.width / 2), clientY: Math.round(box!.y + Math.min(6, box!.height / 4)) }
    const dt = await page().evaluateHandle(() => new DataTransfer())
    await header(SOLO.id).dispatchEvent('dragstart', { dataTransfer: dt })
    await block(ALPHA.id).dispatchEvent('dragover', { dataTransfer: dt, ...at })
    await expect(block(ALPHA.id).getByTestId('group-drop-line')).toHaveAttribute('data-place', 'before')
    await block(ALPHA.id).dispatchEvent('drop', { dataTransfer: dt, ...at })
    await header(SOLO.id).dispatchEvent('dragend', { dataTransfer: dt })
    await expect.poll(sidebarOrder, { timeout: 5_000 }).toEqual(SOLO_FIRST)
    const tabs = await tabOrder()
    expect(tabs).toEqual(SOLO_FIRST)
    await expect.poll(savedGroups, { timeout: 10_000 }).toEqual([SOLO.id, ALPHA.id])
    await expect(page().getByTestId('group-drop-line')).toHaveCount(0)
    record('afterDrop', { sidebar: await sidebarOrder(), tabs, saved: savedGroups() })
    await page().getByTestId('sidebar').screenshot({ path: path.join(OUT, 'group-dragged.png') })
  })

  test('Alt+Down on the group\'s header moves it back below the other, and the tab bar and the file follow', async () => {
    await header(SOLO.id).locator('button.grp-tw').focus()
    await page().keyboard.press('Alt+ArrowDown')
    await expect.poll(sidebarOrder, { timeout: 5_000 }).toEqual(ALPHA_FIRST)
    const tabs = await tabOrder()
    expect(tabs).toEqual(ALPHA_FIRST)
    await expect.poll(savedGroups, { timeout: 10_000 }).toEqual([ALPHA.id, SOLO.id])
    await expect(header(SOLO.id).locator('button.grp-tw')).toBeFocused()
    record('afterKeys', { sidebar: await sidebarOrder(), tabs, saved: savedGroups() })
  })
})
