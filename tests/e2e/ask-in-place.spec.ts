/**
 * E2E (2.1.3-beta.45): Ask Conductor answers where you ask. A press on the card
 * at the foot of the sidebar opens a field with the cursor in it, Enter asks,
 * the answer stands under it and no tab opens; Cancel ends the program that was
 * answering and leaves the field ready; Escape closes it and gives the focus
 * back to the card.
 *
 * The real app, its window, its channel and its account service, and a fake
 * Codex for the program that answers (helpers/fake-codex.ts, `answer`). What the
 * real Claude Code and Codex are sent and send back is proven apart, in CI (the
 * two real-CLI conformance suites).
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { installFakeCodex, fakeCodexEnv, readFakeAskRecords, FAKE_CODEX_VERSION } from './helpers/fake-codex'
import { seedCodexAccount, fakeDirOf } from './helpers/codex-mode'

let ctx: IsolatedApp
let page: Page
let fakeDir: string

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(150_000)
  ctx = await launchIsolatedApp({
    seedExtra: (d) => {
      seedCodexAccount(d, { fake: true })
      installFakeCodex(fakeDirOf(d), FAKE_CODEX_VERSION, { answer: true })
      // Ask Conductor runs on the assistant this spec stands in for.
      const file = path.join(d, 'resources', 'CONFIG', 'settings.json')
      const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
      fs.writeFileSync(file, JSON.stringify({ ...settings, askConductorProvider: 'codex' }, null, 2))
    },
    env: (d) => fakeCodexEnv(fakeDirOf(d), path.join(d, 'codex-home')),
  })
  ;({ page } = ctx)
  fakeDir = fakeDirOf(ctx.dataDir)
  const found = await page.evaluate(async () => {
    const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
    return api.providerAccounts.discover('codex')
  }) as { installation?: Record<string, unknown> }
  expect(found.installation, `main did not find the fake Codex: ${JSON.stringify(found)}`).toMatchObject({ discoveryState: 'found' })
})

test.afterAll(async () => {
  test.setTimeout(60_000)
  await closeIsolatedApp(ctx)
})

const card = () => page.locator('[data-testid="sidebar-ask-card"]')
const field = () => page.locator('[data-testid="ask-input"]')
const answer = () => page.locator('[data-testid="ask-answer"]')
const tabs = () => page.locator('[data-testid="session-tab"]')

/** Whether a process with this id is still there. */
function running(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch { return false }
}

test('one press opens the field with the cursor in it, Enter asks, the answer stands there and no tab opens', async () => {
  test.setTimeout(90_000)
  const before = await tabs().count()
  await card().click()
  await expect(field()).toBeFocused()
  await field().fill('How do I start another session?')
  await field().press('Enter')
  await expect(answer()).toContainText('Fake answer: press New at the top of the sidebar.', { timeout: 30_000 })
  await expect(answer()).toContainText('> How do I start another session?')
  await expect(page.locator('[data-testid="ask-said"]')).toHaveText('Fake answer: press New at the top of the sidebar.')
  expect(await tabs().count(), 'no tab opened').toBe(before)
  const runs = readFakeAskRecords(fakeDir)
  expect(runs.map((r) => r.question)).toEqual(['How do I start another session?'])
  // The folder made for the run is taken away after it.
  await expect.poll(() => fs.existsSync(runs[0].cwd), { timeout: 15_000 }).toBe(false)
})

test('Cancel ends the program that was answering, and Escape gives the focus back to the card', async () => {
  test.setTimeout(90_000)
  fs.writeFileSync(path.join(fakeDir, 'hold-answer'), '')
  // The questions to try made way for the first answer; closing and opening the card brings them back.
  await expect(page.locator('[data-testid="ask-question-needs-you"]')).toHaveCount(0)
  await field().press('Escape')
  await card().click()
  await page.locator('[data-testid="ask-question-needs-you"]').click()
  await expect.poll(() => readFakeAskRecords(fakeDir).filter((r) => r.held).length, { timeout: 30_000, message: 'the second question reached no program' }).toBe(1)
  const held = readFakeAskRecords(fakeDir).find((r) => r.held)!
  expect(running(held.pid), 'the program is still answering').toBe(true)
  await page.locator('[data-testid="ask-cancel"]').click()
  await expect(answer()).toContainText('The answer shows here.')
  await expect(field()).toBeFocused()
  await expect.poll(() => running(held.pid), { timeout: 15_000, message: 'the program was not ended' }).toBe(false)
  await expect.poll(() => fs.existsSync(held.cwd), { timeout: 15_000 }).toBe(false)
  await field().press('Escape')
  await expect(page.locator('[data-testid="ask-box"]')).toHaveCount(0)
  await expect(card()).toBeFocused()
})
