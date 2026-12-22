/**
 * E2E (2.1.3-beta.42, #854): one right click does one thing in a Codex tab.
 * Codex acts on its own right press: from 0.156.0 it copies its selection, and
 * from 0.158.0 on Windows and Linux it pastes when nothing is selected. The
 * app then opens no menu of its own on that click (Shift and right click still
 * does), or only where the press did not copy.
 *
 * The real app, a fake Codex that tracks the mouse and draws a selection in
 * reverse video (helpers/fake-codex.ts, `mouse`), the app's own ConPTY and
 * terminal. What the real Codex does on the press is proven apart, in CI
 * (tests/integration/codex-right-press.test.ts).
 *
 * ITS LIMITS: the fake does not react to the mouse. The spec drops its
 * highlight itself at the moment the context menu comes, so this does not show
 * that the press reached the program (the wiring test and the real-Codex test
 * do), and "no menu" is watched for longer than the app waits, not timed
 * (the wiring test moves the clock).
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { installFakeCodex, fakeCodexEnv } from './helpers/fake-codex'
import { seedCodexAccount, fakeDirOf, createCodexConfig, openSession, terminalText, activeSessionId } from './helpers/codex-mode'

/** It copies and pastes on Windows from here. */
const BOTH = '0.160.0'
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

/** A right click a little way into the terminal, well above the cursor's row. */
async function rightClick(shift = false): Promise<void> {
  const box = await page.locator('[data-terminal-active] .xterm-screen').boundingBox()
  expect(box, 'the active terminal has no screen').toBeTruthy()
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.click(box!.x + 200, box!.y + 30, { button: 'right' })
  if (shift) await page.keyboard.up('Shift')
}

const menu = () => page.locator('[data-testid="terminal-ctx-menu"]')

/** The fake's copy, at the moment of the next context menu: it drops its highlight. */
async function dropHighlightAtTheMenu(sid: string): Promise<void> {
  await page.evaluate((id) => {
    const api = (window as unknown as { electronAPI: { pty: { write: (id: string, data: string) => void } } }).electronAPI
    document.addEventListener('contextmenu', () => api.pty.write(id, 'unlit\r'), { capture: true, once: true })
  }, sid)
}

/** Watches for the menu for `ms`, longer than the app's own wait, and fails the
 *  moment it opens: it can only fail on a menu, never on a slow computer. */
async function menuStaysShut(ms = 1500): Promise<void> {
  const opened = await page.waitForSelector('[data-testid="terminal-ctx-menu"]', { state: 'attached', timeout: ms }).then(() => true, () => false)
  expect(opened, 'the app opened its menu').toBe(false)
}

const fakeDropped = () => expect.poll(() => terminalText(page), { timeout: 10_000, message: 'the fake did not drop its highlight' }).toContain('nothing picked now')

test('where Codex copies and pastes, a plain right click that copied or that it answers opens no menu; Shift and right click does', async () => {
  test.setTimeout(90_000)
  const sid = await startTab(BOTH, 'E2E right press')
  // Something selected: the click copies, so no menu.
  await dropHighlightAtTheMenu(sid)
  await rightClick()
  await fakeDropped()
  await menuStaysShut()
  // Nothing selected: the click is Codex's own.
  await rightClick()
  await menuStaysShut()
  await rightClick(true)
  await expect(menu()).toBeVisible({ timeout: 5000 })
  await page.keyboard.press('Escape')
  await expect(menu()).toHaveCount(0)
})

test('where Codex only copies, a press that took its highlight off opens no menu, and the next one does', async () => {
  test.setTimeout(90_000)
  installFakeCodex(fakeDirOf(dataDir), COPIES, { mouse: true })
  const sid = await startTab(COPIES, 'E2E right press copies')
  await dropHighlightAtTheMenu(sid)
  await rightClick()
  await fakeDropped()
  await menuStaysShut()
  // Nothing is selected now, so there is nothing to copy: the menu is the way to paste.
  await rightClick()
  await expect(menu()).toBeVisible({ timeout: 5000 })
  await page.keyboard.press('Escape')
})
