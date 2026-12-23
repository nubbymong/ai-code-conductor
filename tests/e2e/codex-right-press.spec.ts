/**
 * E2E (2.1.3-beta.42, #854): one right click does one thing in a Codex tab.
 * Codex acts on its own right press: from 0.156.0 it copies its selection, and
 * from 0.158.0 on Windows and Linux it pastes when nothing is selected. The
 * app then opens no menu of its own on that click (Shift and right click still
 * does), or only where the press did not copy.
 *
 * And one wheel notch (#874): the Codex tab asks main to write as many wheel
 * reports as rows the terminal's own scroll moves for the same notch.
 *
 * The real app, a fake Codex that tracks the mouse and draws a selection in
 * reverse video (helpers/fake-codex.ts, `mouse`), the app's own ConPTY and
 * terminal. What the real Codex does on the press is proven apart, in CI
 * (tests/integration/codex-right-press.test.ts).
 *
 * ITS LIMITS: the fake does not react to the mouse. The spec holds the right
 * button down, drops the fake's highlight itself, and only then lets go (on
 * Windows, where this job runs, the context menu comes at the release), so this
 * does not show that the press reached the program (the wiring test and the
 * real-Codex test do), and the app's own wait for a sign is covered by the
 * wiring test, which moves the clock.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { installFakeCodex, fakeCodexEnv } from './helpers/fake-codex'
import { seedCodexAccount, fakeDirOf, createCodexConfig, openSession, terminalText, activeSessionId, ptyWrite } from './helpers/codex-mode'

/** It copies and pastes on Windows, and moves one row for a wheel report (#874, from 0.162.0). */
const BOTH = '0.162.0'
/** It only copies: before the paste. */
const COPIES = '0.157.1'

let ctx: IsolatedApp
let page: Page
let dataDir: string
let workDir: string

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(150_000)
  ctx = await launchIsolatedApp({
    seedExtra: (d) => {
      seedCodexAccount(d, { fake: true, domTerminal: true })
      installFakeCodex(fakeDirOf(d), BOTH, { mouse: true })
    },
    env: (d) => fakeCodexEnv(fakeDirOf(d), path.join(d, 'codex-home')),
  })
  ;({ page, dataDir } = ctx)
  workDir = path.join(dataDir, 'project')
  fs.mkdirSync(workDir, { recursive: true })
})

test.afterAll(async () => {
  test.setTimeout(60_000)
  await closeIsolatedApp(ctx)
})

/** The app reads the fake at `version`, then starts a Codex tab on it. */
async function startTab(version: string, label: string): Promise<string> {
  const found = await page.evaluate(async () => {
    const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
    return api.providerAccounts.discover('codex')
  }) as { installation?: Record<string, unknown> }
  expect(found.installation, `main did not find the fake Codex: ${JSON.stringify(found)}`).toMatchObject({ discoveryState: 'found', version })
  await createCodexConfig(page, { label, dir: workDir })
  await openSession(page, label)
  await expect.poll(() => terminalText(page), { timeout: 30_000, message: 'the fake Codex did not start' }).toContain('pick this word')
  return activeSessionId(page)
}

/** A point a little way into the terminal, well above the cursor's row. */
async function aPoint(): Promise<{ x: number; y: number }> {
  const box = await page.locator('[data-terminal-active] .xterm-screen').boundingBox()
  expect(box, 'the active terminal has no screen').toBeTruthy()
  return { x: box!.x + 200, y: box!.y + 30 }
}

/** A right click there. */
async function rightClick(shift = false): Promise<void> {
  const at = await aPoint()
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.click(at.x, at.y, { button: 'right' })
  if (shift) await page.keyboard.up('Shift')
}

const menu = () => page.locator('[data-testid="terminal-ctx-menu"]')

/** A right click in which the fake copies: the button goes down, the fake drops
 *  its highlight while it is held, and then the button comes up, which is when
 *  the context menu comes (Windows). The app took its screen at the press and
 *  finds the highlight gone at its first look, so no time limit is involved. */
async function rightClickThatCopies(sid: string): Promise<void> {
  const at = await aPoint()
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: 'right' })
  await page.evaluate((id) => {
    const api = (window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI
    api.pty.write(id, 'unlit\r')
  }, sid)
  await fakeDropped()
  await page.mouse.up({ button: 'right' })
}

/** Watches for the menu for `ms`, longer than the app's own wait, and fails the
 *  moment it opens: it can only fail on a menu, never on a slow computer. */
async function menuStaysShut(ms = 1500): Promise<void> {
  const opened = await page.waitForSelector('[data-testid="terminal-ctx-menu"]', { state: 'attached', timeout: ms }).then(() => true, () => false)
  expect(opened, 'the app opened its menu').toBe(false)
}

/** #874: one notch of a mouse wheel up over the terminal, as Chromium gives it on Windows (100 px of deltaY, 120 of
 *  wheelDeltaY). Made in the page, so the two readings below are of one same event. */
async function notchUp(): Promise<void> {
  const at = await aPoint()
  await page.evaluate(({ x, y }) => {
    document.querySelector('[data-terminal-active] .xterm-screen')!.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, wheelDeltaY: 120, clientX: x, clientY: y, bubbles: true, cancelable: true } as WheelEventInit))
  }, at)
}

/** What one notch asks main to write to the tab's program. */
async function notchWrites(): Promise<string> {
  await ctx.app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as { notch: string; hear: (event: unknown, id: string, data: string) => void }
    g.notch = ''
    g.hear = (_event, _id, data) => { g.notch += data }
    ipcMain.on('pty:write', g.hear)
  })
  const read = () => ctx.app.evaluate(() => (globalThis as unknown as { notch: string }).notch)
  await notchUp()
  await expect.poll(read, { timeout: 10_000, message: 'the notch wrote nothing' }).toContain('\u001b[<64;')
  await page.waitForTimeout(500)
  const written = await read()
  await ctx.app.evaluate(({ ipcMain }) => { ipcMain.removeListener('pty:write', (globalThis as unknown as { hear: () => void }).hear) })
  return written
}

/** The first numbered line on screen. */
const topRow = async (): Promise<number> => Number(/row (\d{3})/.exec(await terminalText(page))?.[1] ?? Number.NaN)

/** The rows the terminal's own scroll of its history moves for the same notch: what a tab whose program does not
 *  track the mouse (a Claude Code tab as it ships, a plain terminal) does, at this font. */
async function ownScrollRows(sid: string): Promise<number> {
  await ptyWrite(page, sid, 'plain\r')
  await expect.poll(() => terminalText(page), { timeout: 10_000, message: 'the fake did not print its lines' }).toContain('row 120')
  const before = await topRow()
  await notchUp()
  await expect.poll(topRow, { timeout: 10_000, message: 'the terminal did not scroll' }).toBeLessThan(before)
  await page.waitForTimeout(500)
  return before - await topRow()
}

const fakeDropped = () => expect.poll(() => terminalText(page), { timeout: 10_000, message: 'the fake did not drop its highlight' }).toContain('nothing picked now')

test('where Codex copies and pastes, a plain right click that copied or that it answers opens no menu; Shift and right click does', async () => {
  test.setTimeout(90_000)
  const sid = await startTab(BOTH, 'E2E right press')
  // Something selected: the click copies, so no menu.
  await rightClickThatCopies(sid)
  await menuStaysShut()
  // Nothing selected: the click is Codex's own.
  await rightClick()
  await menuStaysShut()
  await rightClick(true)
  await expect(menu()).toBeVisible({ timeout: 5000 })
  await page.keyboard.press('Escape')
  await expect(menu()).toHaveCount(0)
  // #874: the wheel, in the same tab.
  const reports = (await notchWrites()).match(/\u001b\[<64;\d+;\d+M/g)?.length ?? 0
  const own = await ownScrollRows(sid)
  console.log(`[codex-wheel] one notch: ${reports} report(s) to Codex, ${own} row(s) of the terminal's own scroll`)
  expect(own, 'the terminal scrolled').toBeGreaterThan(1)
  // One report is what xterm sends by itself, and it would pass the tolerance below when the own scroll is 2 rows.
  expect(reports, 'more than the one report xterm sends by itself').toBeGreaterThan(1)
  expect(Math.abs(reports - own), `${reports} report(s) against ${own} row(s)`).toBeLessThanOrEqual(1)
})

test('where Codex only copies, a press that took its highlight off opens no menu, and the next one does', async () => {
  test.setTimeout(90_000)
  installFakeCodex(fakeDirOf(dataDir), COPIES, { mouse: true })
  const sid = await startTab(COPIES, 'E2E right press copies')
  await rightClickThatCopies(sid)
  await menuStaysShut()
  // Nothing is selected now, so there is nothing to copy: the menu is the way to paste.
  await rightClick()
  await expect(menu()).toBeVisible({ timeout: 5000 })
  await page.keyboard.press('Escape')
})
