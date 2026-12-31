/**
 * E2E: the versioned model picker (#385), driven in the real built app.
 *
 * Before the versioned rows the starting-model picker offered only family ALIASES (opus,
 * sonnet, …); a user could not pin an exact release, and a stored versioned id
 * had no row to show as selected. This proves the fix end-to-end:
 *   1. a PINNED versioned row ("Opus 4.6" -> claude-opus-4-6) appears in the
 *      config editor's Model menu and is selectable, and
 *   2. the chosen id round-trips UNCHANGED into the persisted config on disk
 *      (configs.json in the isolated data dir) — no alias flattening.
 *
 * Runs against an isolated temp data dir (helpers/electron-app) so it never
 * touches real user config. Screenshot evidence is attached by PATH (the `list`
 * reporter drops body attachments — see AGENTS.md, driving the desktop gate).
 */
import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import { editorOf, editorSave, fillEditorFolder, fillEditorName, openNewConfigEditor, pickEditorHarness } from './helpers/config-editor'

let ctx: IsolatedApp
let page: IsolatedApp['page']

test.beforeAll(async () => {
  ctx = await launchIsolatedApp()
  page = ctx.page
})

test.afterAll(async () => {
  // Creating a Claude config launches it, leaving a live shell/agent PTY as an
  // Electron child. On Windows app.close()/process().kill() does NOT reap that
  // subtree, and the orphan's inherited pipes hang Playwright's worker teardown
  // (AGENTS.md: tree-kill with taskkill /pid <electron> /T /F, stdio ignored).
  test.setTimeout(120000)
  const pid = ctx?.app.process().pid
  if (pid && process.platform === 'win32') {
    try {
      const { execFileSync } = await import('child_process')
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      /* already gone */
    }
  }
  await closeIsolatedApp(ctx)
})

// Attach a screenshot as persistent evidence. Write to the test's outputPath and
// attach by PATH — a `body` attach is silently dropped by the `list` reporter.
async function shot(name: string) {
  const file = test.info().outputPath(name)
  await page.screenshot({ path: file })
  await test.info().attach(name, { path: file, contentType: 'image/png' })
}

// One shared app instance: a previously-open editor would block the sidebar
// button, so the helper closes it via Cancel first (Escape does not close it).
// The editor's own testids (config-editor-cancel/-submit) are the stable
// anchors — bare `button:has-text("Cancel")` can match other dialogs.

test.describe('Model picker — versioned ids (#385)', () => {
  test('a pinned versioned row is selectable and round-trips into the persisted config', async () => {
    // A real config create launches the config (spawns a PTY) — needs headroom.
    test.setTimeout(120000)

    await openNewConfigEditor(page)
    await pickEditorHarness(page, 'claude')

    // The editor's Model field is a menu (the one the status strip draws): the
    // PINNED versioned row carries the EXACT versioned id as its value (not a
    // flattened alias) — the row that was added. An older pin sits in the menu's
    // More versions fold, so the fold is opened when the row is not shown.
    await page.locator('[data-testid="model-control"]').click()
    const pinned = page.locator('[data-testid="model-menu"] [data-testid="model-menu-item"][data-value="claude-opus-4-6"]')
    if (!(await pinned.isVisible().catch(() => false))) await page.locator('[data-testid="model-menu-more"]').click()
    await expect(pinned).toHaveCount(1)
    await expect(pinned).toContainText('Opus 4.6')

    // Selectable: choosing it sticks, and the field says it.
    await pinned.click()
    await expect(page.locator('[data-testid="model-control"]')).toContainText('Opus 4.6')

    // Fill the remaining required fields (Claude × Local needs an absolute
    // working directory and a label). The isolated data dir is an absolute path.
    await fillEditorFolder(page, ctx.dataDir)
    await fillEditorName(page, 'E2E Opus46')

    await shot('model-picker-opus46-selected.png')

    await editorSave(page).click()
    // The editor closes on a successful create...
    await expect(editorOf(page)).toHaveCount(0, { timeout: 15000 })
    // ...and the config appears as a row in the Saved panel. The create also
    // launches the config, and the sidebar follows the new session to the
    // Running tab (Sidebar.tsx launchFromConfig), which hides the Saved
    // tabpanel openDialog had selected: open Saved again first. Scoped to the
    // saved tabpanel: a bare `text=` first() could resolve to a hidden node
    // elsewhere (session tab strip, quick start) and fail on visibility even
    // though the row rendered.
    await expect(page.locator('[data-testid="panel-tab-running"]')).toHaveAttribute('aria-selected', 'true', { timeout: 15000 })
    await page.locator('[data-testid="panel-tab-saved"]').click()
    await expect(page.getByTestId('saved-tab').getByText('E2E Opus46')).toBeVisible({ timeout: 30000 })

    // The chosen id round-trips UNCHANGED into the persisted config on disk.
    const configsPath = path.join(ctx.dataDir, 'resources', 'CONFIG', 'configs.json')
    await expect
      .poll(
        () => {
          if (!fs.existsSync(configsPath)) return null
          try {
            const list = JSON.parse(fs.readFileSync(configsPath, 'utf8')) as Array<{
              label?: string
              claudeOptions?: { model?: string }
            }>
            const c = list.find((x) => x.label === 'E2E Opus46')
            return c?.claudeOptions?.model ?? null
          } catch {
            return null // a torn read mid-write: poll again
          }
        },
        { timeout: 30000, intervals: [500] },
      )
      .toBe('claude-opus-4-6')
  })
})
