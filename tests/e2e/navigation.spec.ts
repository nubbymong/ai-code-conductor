/**
 * Playwright E2E tests — Sidebar navigation and view switching.
 *
 * Runs against an isolated temp data dir (helpers/electron-app) so the app
 * boots to a clean, setup-complete first-launch state with no real user data.
 */

import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'

let ctx: IsolatedApp
let page: IsolatedApp['page']

test.beforeAll(async () => {
  ctx = await launchIsolatedApp()
  page = ctx.page
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

/** The rail's buttons in the order they stand: the first group, the divider, the rest, then the Feature Guide. */
const RAIL = [
  'nav-cloud-agents', 'nav-insights', 'nav-tokenomics', 'nav-machines', 'nav-accounts',
  'nav-vision', 'nav-memory', 'nav-logs', 'nav-settings', 'help-button',
]
/** The page each rail button opens. */
const pageOf = (anchor: string) => (anchor === 'help-button' ? 'help' : anchor.slice('nav-'.length))

const railButtons = () => page.locator('aside [data-testid="nav-rail"] button')
const activeTab = (view: string) => page.locator(`[data-testid="page-tab"][data-page="${view}"][aria-current="page"]`)

test.describe('Sidebar Navigation', () => {
  test('sidebar is visible by default', async () => {
    await expect(page.locator('aside')).toBeVisible()
  })

  test('has all navigation buttons', async () => {
    await expect(railButtons()).toHaveCount(RAIL.length)
    const anchors = await railButtons().evaluateAll((els) => els.map((el) => el.getAttribute('data-tour')))
    expect(anchors).toEqual(RAIL)
  })

  test('clicking nav buttons switches views', async () => {
    for (const anchor of RAIL) {
      await page.locator(`aside [data-tour="${anchor}"]`).click()
      await expect(activeTab(pageOf(anchor)), anchor).toBeVisible({ timeout: 5000 })
    }
  })

  test('Orchestration preview nav button is first', async () => {
    // First nav button is the Orchestration preview (2.1.3-beta.39; its view id
    // is still cloud-agents, and Cloud Agents before that). The custom tooltip
    // replaced the native title attribute, so the durable handle is the
    // accessible name.
    const label = await railButtons().first().getAttribute('aria-label')
    expect(label).toContain('Orchestration preview')
  })

  test('clicking Orchestration preview shows the preview', async () => {
    const firstButton = railButtons().first()
    await firstButton.click()

    // PageFrame renders its title as a <span>, not an <h1>, so assert the nav
    // entry's active state — a robust "the Orchestration preview is showing" signal.
    await expect(firstButton).toHaveClass(/rail-active/)
    await expect(activeTab('cloud-agents')).toBeVisible()
  })

  test('Sessions panel exposes the two-mode tabs, Running selected by default', async () => {
    // The old "Saved Configs" fly-out header retired with the two-mode panel
    // (design pass 2026-08-24): the contract is now the tab pair.
    const sidebar = page.locator('aside')
    const savedTab = sidebar.locator('[data-testid="panel-tab-saved"]')
    const runningTab = sidebar.locator('[data-testid="panel-tab-running"]')
    await expect(savedTab).toBeVisible()
    await expect(runningTab).toBeVisible()
    await expect(runningTab).toHaveAttribute('aria-selected', 'true')
  })

  test('Saved tab reveals the launcher (+ New); Running returns to sessions', async () => {
    const sidebar = page.locator('aside')
    await sidebar.locator('[data-testid="panel-tab-saved"]').click()
    await expect(sidebar.locator('[data-testid="saved-tab"]')).toBeVisible()
    await expect(sidebar.locator('[data-testid="new-button"]')).toBeVisible()

    await sidebar.locator('[data-testid="panel-tab-running"]').click()
    await expect(sidebar.locator('[data-testid="running-tab"]')).toBeVisible()
    // Services v3 a3: the list starts directly, with no
    // "Active Sessions" label above it; its count is the Running tab's.
    await expect(sidebar.getByText('Active Sessions', { exact: true })).toHaveCount(0)
    await expect(sidebar.locator('[data-testid="panel-tab-running-count"]')).toBeVisible()
  })

  test('Check for Updates lives in Settings (moved off the sidebar)', async () => {
    // The big green sidebar update toast was removed; the update affordance is
    // now the footer pill (shown only when an update is available) plus a
    // Settings field. Assert the Settings field exists rather than the old
    // sidebar text.
    await page.locator('aside [data-tour="nav-settings"]').click()
    await expect(activeTab('settings')).toBeVisible({ timeout: 5000 })
    const main = page.locator('main')
    await expect(main.getByText('Check for Updates', { exact: true })).toBeVisible()
    await expect(main.getByRole('button', { name: 'Check now', exact: true })).toBeVisible()
    await expect(page.locator('aside').getByText('Check for Updates')).toHaveCount(0)
  })
})
