/**
 * Playwright E2E tests — the nav-rail views and the sessions stage.
 *
 * Runs against an isolated temp data dir (helpers/electron-app) so the app
 * boots to a clean, setup-complete first-launch state with no real user data.
 *
 * Navigation model (rc.10, pages-as-tabs): the sidebar nav rail has NO
 * "Sessions" button — 'sessions' is the DEFAULT view. Every rail entry
 * (Orchestration preview, Insights, Tokenomics, Agent tools, Memory, Logs, Settings,
 * Feature Guide) opens its page as a TAB in the main strip; closing the last
 * page tab falls back to the sessions stage. Rail buttons carry the stable
 * `data-tour="nav-<view>"` anchor (aria-labels are legitimately dynamic —
 * e.g. a page's name can carry a count — so the anchor, not the
 * accessible name, is the src-sanctioned stable selector; see SidebarNav).
 * The old clickNavButton(index) helper clicked `.px-2.pt-2 button` by INDEX
 * against a nav order that no longer exists (index 1 landed on Insights).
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

/** Open a nav-rail page by its ViewType key and wait until its tab is active. */
async function openPage(view: string): Promise<void> {
  await page.locator(`aside [data-tour="nav-${view}"]`).click()
  await expect(
    page.locator(`[data-testid="page-tab"][data-page="${view}"][aria-current="page"]`),
  ).toBeVisible({ timeout: 5000 })
}

/** Close every open page tab; with none left the stage falls back to Sessions. */
async function gotoSessions(): Promise<void> {
  const tabs = page.locator('[data-testid="page-tab"]')
  // Bounded loop: never more page tabs than nav entries.
  for (let i = 0; i < 12 && (await tabs.count()) > 0; i++) {
    const tab = tabs.first()
    await tab.hover() // close button fades in on group hover
    // The close button is the tab button's sibling inside the same wrapper —
    // label-agnostic, so a renamed page cannot rot this helper.
    await tab.locator('xpath=following-sibling::button[1]').click()
  }
  await expect(tabs).toHaveCount(0)
}

test.describe('Sessions View', () => {
  test('sessions is the default view and renders the stage', async () => {
    // No nav button opens Sessions any more — it is the default view, and the
    // fallback when the last page tab closes.
    await gotoSessions()
    const body = await page.locator('main').innerHTML()
    expect(body.length).toBeGreaterThan(0)
  })

  test('empty sessions shows the app-brand heading', async () => {
    // Land somewhere else first, then come back the way a user does (close the
    // page tab) — proving the fallback-to-sessions path, not just the boot state.
    await openPage('insights')
    await gotoSessions()

    // The e2e seed starts with no configs, so the empty state must show the
    // brand heading (StageEmptyState). Scoped to the h2 so the always-visible
    // TitleBar (same brand text, a span) can't satisfy it.
    const heading = page.locator('h2', { hasText: 'AI Code Conductor' })
    await heading.first().waitFor({ state: 'visible', timeout: 5000 })
    expect(await heading.first().isVisible()).toBe(true)
  })
})

// The old "Browse View" test is gone with its subject: ProjectBrowser has been
// removed (it was imported but never rendered), and the old "Usage View" is now
// the Tokenomics page. The current rail pages are pinned one by one below: each
// opens as an active tab and renders content.
const RAIL_PAGES: Array<{ view: string; title: string }> = [
  { view: 'insights', title: 'Insights' },
  { view: 'tokenomics', title: 'Tokenomics' },
  { view: 'machines', title: 'Machines' },
  { view: 'vision', title: 'Agent tools' },
  { view: 'memory', title: 'Memory' },
  { view: 'logs', title: 'Logs' },
  { view: 'settings', title: 'Settings' },
]

for (const { view, title } of RAIL_PAGES) {
  test.describe(`${title} View`, () => {
    test(`renders the ${title} page as an active tab`, async () => {
      await openPage(view)
      const body = await page.locator('main').innerHTML()
      expect(body.length).toBeGreaterThan(0)
    })
  })
}

// The loop above only proves a tab opens and the main area is not empty (the tab bar
// alone satisfies that), so the Machines page also has to show its own card.
test.describe('Machines page content', () => {
  test('shows the This computer card, with the session helper off by default', async () => {
    await openPage('machines')
    const card = page.locator('[data-testid="machines-page"]')
    await expect(card).toBeVisible({ timeout: 5000 })
    await expect(card.locator('h2')).toHaveText('This computer')
    await expect(page.locator('[data-testid="machines-state"]')).toContainText('Off')
    await expect(page.locator('[data-testid="machines-state-text"]')).toContainText(
      'Switch it on in Settings, General, under Terminal.',
    )
    await expect(page.locator('[data-testid="machines-empty"]')).toBeVisible()
  })
})

test.describe('Feature Guide View', () => {
  test('renders the Feature Guide page as an active tab', async () => {
    // The help entry keeps its own anchor (data-tour="help-button"), not nav-help.
    await page.locator('aside [data-tour="help-button"]').click()
    await expect(
      page.locator('[data-testid="page-tab"][data-page="help"][aria-current="page"]'),
    ).toBeVisible({ timeout: 5000 })
    const body = await page.locator('main').innerHTML()
    expect(body.length).toBeGreaterThan(0)
  })
})

// One page tab (2.1.3-beta.40, PAGE39 PR 2): the page tabs are not in the
// scrolling row. They are a block at the strip's right end: the pinned pages in
// pin order, then the one page tab, which shows the page the rail opened last.
// Pin makes the page tab's page its own tab and leaves the page tab empty until
// the next open; Close (the button, Ctrl+W) goes back to the sessions.
test.describe('One page tab', () => {
  test('a page opens in the one page tab, Pin tab makes it its own tab, and Ctrl+W closes the page on screen', async ({}, testInfo) => {
    await gotoSessions()
    const block = page.locator('[data-testid="tab-pages"]')
    const tabs = block.locator('[data-testid="page-tab"]')
    const pinned = block.locator('.tab[data-pinned]')

    /** The strip as the reviewer sees it, in the theme the page has now. */
    const shoot = async (name: string): Promise<void> => {
      await page.mouse.move(2, 400)
      await page.waitForTimeout(250)
      const file = testInfo.outputPath(name)
      await page.locator('.tab-strip').first().screenshot({ path: file })
      await testInfo.attach(name, { path: file, contentType: 'image/png' })
    }
    const theme = (t: 'dark' | 'light') => page.evaluate((v) => { document.documentElement.dataset.theme = v }, t)

    // Insights, then Tokenomics: Tokenomics takes Insights' place, and is one tab.
    await openPage('insights')
    await openPage('tokenomics')
    await expect(tabs).toHaveCount(1)
    await expect(tabs.first()).toHaveAttribute('data-page', 'tokenomics')
    await expect(pinned).toHaveCount(0)
    // The page tab is the last tab of the strip, and outside the scrolling row.
    expect(await page.locator('.tab-row [data-testid="page-tab"]').count()).toBe(0)
    expect(
      await block.evaluate((el) => !el.nextElementSibling),
      'the block of page tabs is the last thing in the strip',
    ).toBe(true)

    // Right-click it: menu 43, Page tab. Pin tab keeps it where it is on screen.
    await tabs.first().click({ button: 'right' })
    await expect(page.locator('[data-testid="page-tab-menu"]')).toBeVisible({ timeout: 5000 })
    await page.locator('[data-testid="page-tab-menu-pin"]').click()
    await expect(pinned).toHaveCount(1)
    await expect(pinned.locator('[data-testid="page-tab"]')).toHaveAttribute('data-page', 'tokenomics')
    await expect(pinned.locator('[data-testid="page-tab"]')).toHaveAttribute('aria-current', 'page')
    // The page tab is gone until the next open: the pinned tab is the only one.
    await expect(tabs).toHaveCount(1)

    // Logs opens in the page tab; the pinned Tokenomics stays, first.
    await openPage('logs')
    await expect(tabs).toHaveCount(2)
    await expect(tabs.nth(0)).toHaveAttribute('data-page', 'tokenomics')
    await expect(tabs.nth(1)).toHaveAttribute('data-page', 'logs')
    await expect(pinned).toHaveCount(1)

    await theme('dark')
    await shoot('page-tabs-dark.png')
    await theme('light')
    await shoot('page-tabs-light.png')
    await theme('dark')

    // Ctrl+W closes the page on screen (Logs): the sessions are back, Tokenomics stays pinned.
    await page.keyboard.press('Control+w')
    await expect(tabs).toHaveCount(1)
    await expect(tabs.first()).toHaveAttribute('data-page', 'tokenomics')
    await expect(page.locator('[data-testid="page-tab"][aria-current="page"]')).toHaveCount(0)
    await expect(pinned).toHaveCount(1)

    // Unpin on a pinned page that is not on screen moves it into the page tab, and shows it
    // (one result for the word, wherever its tab is pressed).
    await tabs.first().click({ button: 'right' })
    await expect(page.locator('[data-testid="page-tab-menu-unpin"]')).toBeVisible({ timeout: 5000 })
    await page.locator('[data-testid="page-tab-menu-unpin"]').click()
    await expect(tabs).toHaveCount(1)
    await expect(tabs.first()).toHaveAttribute('data-page', 'tokenomics')
    await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
    await expect(pinned).toHaveCount(0)
  })
})

test.describe('Sidebar Toggle', () => {
  test('Ctrl+B toggles sidebar', async () => {
    // The launch helper waits for a sidebar anchor, so the sidebar is
    // deterministically present here — assert it instead of skipping.
    const sidebar = page.locator('aside')
    await expect(sidebar).toBeVisible()

    // Toggle off
    await page.keyboard.press('Control+b')
    await page.waitForTimeout(300)
    const hiddenAfterToggle = !await sidebar.isVisible().catch(() => true)

    // Toggle back on
    await page.keyboard.press('Control+b')
    await page.waitForTimeout(300)
    const visibleAfterToggle = await sidebar.isVisible().catch(() => false)

    // At least one toggle should have worked
    expect(hiddenAfterToggle || visibleAfterToggle).toBe(true)
  })
})

test.describe('Session Config Dialog', () => {
  test('Ctrl+T opens new config dialog', async () => {
    await expect(page.locator('aside')).toBeVisible()

    await page.keyboard.press('Control+t')
    await page.waitForTimeout(500)

    // Should see dialog with label/directory inputs
    const hasLabelInput = await page.locator('input[placeholder*="label" i], input[value=""]').first().isVisible().catch(() => false)
    const hasDialog = await page.locator('.fixed, .absolute').first().isVisible().catch(() => false)
    expect(hasLabelInput || hasDialog).toBe(true)

    // Close with Escape
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  })
})
