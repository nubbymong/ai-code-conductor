/**
 * Playwright E2E -- the Cloud Agents page once cloud agents is retired
 * (2.1.3-beta.37; replaced in 2.2 with new features).
 *
 * Runs against an isolated temp data dir (helpers/electron-app), seeded with a
 * saved agent list as an earlier version left it: a Claude Code agent a quit
 * left running, and a finished Codex agent. The page keeps its place on the
 * rail and shows one line; nothing counts the agent left running as running; a
 * request to start or retry one is refused with the same words; and the saved
 * list stays byte for byte as it was, for 2.2 to take over.
 */

import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import fs from 'fs'
import path from 'path'

const WORDS = 'Cloud agents is being replaced in 2.2 with new features.'

/** CRLF and a four-space indent, which the app's own writes never use, so a
 *  rewrite of the file shows. */
const SAVED = JSON.stringify([
  { id: 'ca-running', name: 'Nightly tidy', description: 'Tidy the imports', status: 'running', createdAt: 1, updatedAt: 2, projectPath: 'C:\\dev\\p', provider: 'claude', output: 'half way' },
  { id: 'ca-done', name: 'Docs', description: 'Write the docs', status: 'completed', createdAt: 3, updatedAt: 4, projectPath: 'C:\\dev\\p', provider: 'codex', output: 'done' },
], null, 4).replace(/\n/g, '\r\n') + '\r\n'

let ctx: IsolatedApp
let page: IsolatedApp['page']
const savedFile = () => path.join(ctx.dataDir, 'resources', 'CONFIG', 'cloud-agents.json')
const rail = () => page.locator('aside [data-tour="nav-cloud-agents"]')

test.describe('Cloud Agents page (retired)', () => {
  test.beforeAll(async () => {
    ctx = await launchIsolatedApp({
      seedExtra: (dataDir) => fs.writeFileSync(path.join(dataDir, 'resources', 'CONFIG', 'cloud-agents.json'), SAVED),
    })
    page = ctx.page
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('keeps its place on the rail and shows the one message, with no control', async () => {
    await rail().click()
    await expect(
      page.locator('[data-testid="page-tab"][data-page="cloud-agents"][aria-current="page"]'),
    ).toBeVisible({ timeout: 5000 })
    const retired = page.getByTestId('cloud-agents-retired')
    await expect(retired).toHaveText(WORDS)
    await expect(retired.locator('button, input, select, textarea, a')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'New agent' })).toHaveCount(0)
  })

  test('the agent a quit left running is not counted as running, and the saved list is untouched', async () => {
    await expect(rail()).toHaveAttribute('aria-label', 'Cloud Agents')
    expect(fs.readFileSync(savedFile(), 'utf8')).toBe(SAVED)
  })

  test('a request to start or retry one is refused with the words, and the saved list is still untouched', async () => {
    const started = await page.evaluate(() => (window as any).electronAPI.cloudAgent.dispatch({ name: 'n', description: 'd', projectPath: 'C:/p' }))
    expect(started).toEqual({ rejected: WORDS })
    const retried = await page.evaluate(() => (window as any).electronAPI.cloudAgent.retry('ca-running'))
    expect(retried).toEqual({ rejected: WORDS })
    expect(fs.readFileSync(savedFile(), 'utf8')).toBe(SAVED)
  })
})
