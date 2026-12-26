/**
 * First launch after an update: ONE full-screen surface, and one queue.
 *
 * Pins the two halves of the 2026-08-21 report — "whats new is a horrible wall
 * of text" and "it came up at same time as resume prompt and the seintinal ui"
 * — against the real app rather than against the pure functions underneath it.
 * That distinction is the point: every unit test here passed while the app was
 * still opening the modal, because the bug was in which surface the boot path
 * chose, not in any single decision it made.
 *
 * The seed is deliberately NOT `launchIsolatedApp`'s: that one suppresses What's
 * New so the other specs can reach the UI. This one wants it to fire.
 */
import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { STEPS, ONBOARDING_VERSION } from '../../src/renderer/onboarding/steps'
import { emptyGitHubConfig } from '../../src/shared/github-constants'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const APP_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'),
).version as string

/**
 * The build the user came FROM. What decides it:
 *
 * 1. It is at or past the newest step's `sinceVersion` (statuses, 2.1.3-beta.40),
 *    so `stepsNewSince` returns nothing and What's New is the WHOLE upgrade
 *    run: the Resume sessions window, then the notes, then the app.
 * 2. It is past RENAME_SHIPPED_IN (2.1.0-beta.6), so the page on the new name
 *    stays down and the run opens on the list.
 * 3. It is a prerelease of the running release, so the list diffs from the last
 *    final release before it (whatsNewAnchorFor).
 *
 * Bump it when a later step ships with a newer `sinceVersion` (the frozen table
 * in tests/unit/renderer/onboarding-registry.test.ts is where you will see it),
 * or when the build crosses into a new release line: a line crossing forces the
 * full flow, not the notes-only run (#448). The last test guards the coupling:
 * the list's button reads "Continue" only when the list is the whole run.
 */
const PREV_VERSION = '2.1.3-beta.43'

/** Where the pictures of the run go; the job uploads test-results. */
const SHOTS = process.env.FIRST_LAUNCH_SHOTS ?? path.resolve(__dirname, '../../test-results/first-launch')

let app: ElectronApplication | undefined
let page: Page
let dataDir: string

/** A picture of the window in each theme; the theme is left dark. */
async function shoot(name: string): Promise<void> {
  fs.mkdirSync(SHOTS, { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`), animations: 'disabled' })
  }
}

test.beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-firstlaunch-'))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  for (const sub of ['CONFIG', 'insights', 'screenshots', 'skills', 'scripts', 'status']) {
    fs.mkdirSync(path.join(dataDir, 'resources', sub), { recursive: true })
  }
  // Someone who finished onboarding on PREV_VERSION and is now on this build.
  fs.writeFileSync(
    path.join(config, 'app-meta.json'),
    JSON.stringify({
      setupVersion: APP_VERSION,
      lastSeenVersion: PREV_VERSION,
      // Derived, not hardcoded: this spec is about the What's-New / resume
      // priority chain, so the training walkthrough must stay suppressed. A
      // literal goes stale the moment any card is added above it (#372), which
      // would arm the tour and change what this spec is actually testing.
      hasCreatedFirstConfig: true,
      accountGateDecided: true,
      completedSteps: Object.fromEntries(STEPS.map((s) => [s.id, PREV_VERSION])),
      onboardingCompletedVersion: ONBOARDING_VERSION,
      onboardingAppVersion: PREV_VERSION,
    }),
  )
  // `updateChannel: 'stable'`, deliberately (was 'beta'): it pins the
  // ordinary post-rename upgrade shape, summary first, and `decideUpgradeFlow`
  // still shows the notes for a within-line move on stable ('within-line').
  // (It once also kept the rename prelude's beta-channel tester arm away; that
  // arm is gone.) `updateChannelChosen` marks it an explicit choice so no
  // channel pre-selection may ever flip it back mid-run.
  fs.writeFileSync(
    path.join(config, 'settings.json'),
    JSON.stringify({
      loggingConsentSeen: true,
      // P3.12 round 1: the current indexing notice, so it is not shown again here.
      loggingConsentVersion: 2,
      localMachineName: 'e2e-host',
      updateChannel: 'stable',
      updateChannelChosen: true,
      // The one-time "Do you use Codex?" page (codex-reconfirm-gate) comes
      // before the sessions; answered here, so the Resume sessions window is the
      // first thing up, and it comes before the notes, as this spec pins.
      codexAnswered: true,
    }),
  )
  // Retire the legacy GitHub onboarding modal. It comes after the Resume sessions window
  // (and after the notes), so left armed it would stand over the app the last
  // test hands over to.
  fs.writeFileSync(
    path.join(config, 'github-config.json'),
    JSON.stringify({ ...emptyGitHubConfig(), seenOnboardingVersion: 'permanent' }),
  )
  // Saved sessions, so the Resume sessions window is genuinely pending at the same
  // moment the notes are due. Without this the stacking cannot be reproduced
  // and the test would pass for the wrong reason.
  fs.writeFileSync(
    path.join(config, 'session-state.json'),
    JSON.stringify({
      sessions: [
        // P3.16 (M7): the instance's own home, not the runner's.
        { id: 'e2e-a', label: 'alpha', workingDirectory: isolatedHomeDir(dataDir), color: '#89b4fa', sessionType: 'local' },
      ],
      activeSessionId: 'e2e-a',
      savedAt: 1755000000000,
    }),
  )

  app = await electron.launch({
    args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`],
    // P3.16 (M7): with a home inside dataDir, as the helper's launch.
    env: isolatedLaunchEnv(dataDir),
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  if (app) {
    try {
      await Promise.race([app.close(), new Promise<void>((r) => setTimeout(r, 5000))])
    } catch { /* ignore */ }
    try { app.process().kill() } catch { /* already gone */ }
  }
  try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

test('the Resume sessions window comes first and the notes wait behind it: sessions are decided before the notes are read', async () => {
  // 2.1.3-beta.42 (#825, every session back behind one cover): the restore, and the prompt that asks for it, come BEFORE the release notes, so
  // the sessions are back (or declined) by the time the notes are read. Only the pages that decide how a session starts stay ahead of the prompt
  // (none is due in this seed). One surface at a time: with the prompt up the notes are not drawn at all. Don't open ends the prompt here so the
  // notes that follow are the run every test below walks, and no session is started.
  await expect(page.locator('#resume-window-title')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.ob-root')).toHaveCount(0)
  await page.getByTestId('resume-sessions-dont-open').click()
  await expect(page.locator('#resume-window-title')).toHaveCount(0, { timeout: 15000 })
})

test('an upgrade opens the full-screen page, not the What\'s New modal', async () => {
  // .ob-root is the full-screen harness; the modal is a max-w-lg dialog with an
  // h2 of "What's New". Assert BOTH directions — the harness present AND the
  // modal absent — because the modal still exists for Settings and a regression
  // would put it back on the boot path rather than delete the page.
  await expect(page.locator('.ob-root')).toBeVisible({ timeout: 20000 })
  // O1: the heading names where the user comes from ("What's new since 2.1.0").
  await expect(page.locator('.ob-root h2')).toContainText('What\'s new since')
  await expect(page.getByRole('heading', { name: 'What\'s New', exact: true })).toHaveCount(0)
})

test('the notes open on their one page, the list, with nothing behind it', async () => {
  await expect(page.locator('[data-ux-id="whatsnew-heading"]')).toContainText("What's new since")
  await expect(page.locator('[data-ux-id="whatsnew-sections"] .wn-item').first()).toBeVisible()
  // One button, which leaves: the list is the whole run.
  await expect(page.locator('.ob-root .foot button')).toHaveCount(1)
  await expect(page.locator('.ob-root .cta')).toHaveText('Continue')
  // A notes-only run shows NO setup breadcrumbs (the shell hides them when the
  // run is What's-New-only). This is the sole guard on that behaviour.
  await expect(page.locator('.ob-root .crumbs')).toHaveCount(0)
  await shoot('update-beta43-whats-new-open')
})

test('the Resume sessions window does not paint over it', async () => {
  // THE REPORTED DEFECT. The resume prompt stood aside only for the onboarding
  // harness — and the release notes were a SEPARATE gate, so that guard never
  // covered them. It is now a gate of its own, and (2.1.3-beta.42) it is ahead
  // of the notes: it was answered above, so it is gone while they are read.
  //
  // Sentinel is not asserted here on purpose: it renders nothing when there are
  // no findings, so an absence check would pass on a machine with the bug still
  // in it. Its suppression is pinned in the bootGates unit tests instead.
  await expect(page.locator('#resume-window-title')).toHaveCount(0)
})

test('Continue on the list ends the run and hands over to the app', async () => {
  await page.locator('.ob-root .cta').click()
  await expect(page.locator('.ob-root')).toHaveCount(0, { timeout: 10000 })
  // The saved session was decided at the prompt before the notes (Don't open), so nothing is left to ask: the prompt does not come back.
  await expect(page.locator('#resume-window-title')).toHaveCount(0)
  await shoot('update-beta43-whats-new-closed')
})
