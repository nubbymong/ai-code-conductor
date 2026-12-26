/**
 * What's New for a "seen" stamp no build of that version wrote (#369), against
 * the real app: the stamp names the RUNNING build, but the last build that
 * actually ran was 2.0.x. The stamp is not taken at its word: the launch reads
 * it as stamped ahead, the notes open, and they diff from the 2.0.x that ran.
 * So the run opens on the rename page (2.0.x predates the rename), then the
 * list headed "What's new since 2.0.5", with nothing behind it.
 *
 * The seed is as close to first-launch-whats-new.spec.ts's as the case
 * allows. The ONE witness of 2.0.x is `lastRunVersion`: setupVersion and
 * onboardingAppVersion name the running build, so neither the CLI setup page
 * nor a crossed-line re-onboard can open anything. Without the #369 clamp the
 * launch would read "same version" and show nothing at all, so the notes
 * opening is itself the proof that the clamp decided it.
 *
 * VM / CI ONLY: this launches the Electron app (never on the owner's
 * workstation).
 */
import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { STEPS, ONBOARDING_VERSION } from '../../src/renderer/onboarding/steps'
import { emptyGitHubConfig } from '../../src/shared/github-constants'
import { isolatedLaunchEnv } from './helpers/isolated-env'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const APP_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'),
).version as string

/** The 2.0.x build that last ran. Any 2.0 final works: everything the 2.1
 *  line added is new to it, and it is before the rename (2.1.0-beta.6). */
const LAST_RUN = '2.0.5'

test.describe.configure({ mode: 'serial' })

let app: ElectronApplication | undefined
let page: Page
let dataDir: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-stamped-ahead-'))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  for (const sub of ['CONFIG', 'insights', 'screenshots', 'skills', 'scripts', 'status']) {
    fs.mkdirSync(path.join(dataDir, 'resources', sub), { recursive: true })
  }
  fs.writeFileSync(
    path.join(config, 'app-meta.json'),
    JSON.stringify({
      setupVersion: APP_VERSION,
      // Stamped ahead: names this build, which has never run here.
      lastSeenVersion: APP_VERSION,
      // The witness: what actually ran last.
      lastRunVersion: LAST_RUN,
      hasCreatedFirstConfig: true,
      accountGateDecided: true,
      completedSteps: Object.fromEntries(STEPS.map((s) => [s.id, APP_VERSION])),
      onboardingCompletedVersion: ONBOARDING_VERSION,
      onboardingAppVersion: APP_VERSION,
    }),
  )
  fs.writeFileSync(
    path.join(config, 'settings.json'),
    JSON.stringify({
      loggingConsentSeen: true,
      loggingConsentVersion: 2,
      localMachineName: 'e2e-host',
      // A within-line move on stable, as first-launch-whats-new.spec.ts: the
      // channel decides nothing here. The one-time assistants question after
      // an update comes before the notes (bootGates.ts, 2.1.3-beta.42), so it
      // is answered here: the notes are what this spec reads.
      codexEnabled: false,
      codexAnswered: true,
      updateChannel: 'stable',
      updateChannelChosen: true,
    }),
  )
  fs.writeFileSync(
    path.join(config, 'github-config.json'),
    JSON.stringify({ ...emptyGitHubConfig(), seenOnboardingVersion: 'permanent' }),
  )

  app = await electron.launch({
    args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`],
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

test('the stamp is read as stamped ahead: the notes open, on the rename page', async () => {
  await expect(page.locator('.ob-root')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('[data-ux-id="rename-page"]')).toBeVisible()
})

test('the rename page has one way on: Next, with no dot and no skip beside it', async () => {
  await expect(page.locator('.ob-root .cta')).toHaveText(/^Next\b/)
  await expect(page.locator('.ob-root .foot button')).toHaveCount(1)
})

test('the list diffs from the 2.0.x that last ran, not from the stamp', async () => {
  await page.locator('.ob-root .cta').click()
  await expect(page.locator('[data-ux-id="whatsnew-heading"]')).toHaveText(`What's new since ${LAST_RUN}`)
})

test('the list is the last page of the notes: its button leaves them', async () => {
  const cta = page.locator('.ob-root .cta')
  await expect(cta).not.toHaveText(/^Next\b/)
  await expect(page.locator('.ob-root .foot button')).toHaveCount(1)
  await cta.click()
  await expect(page.locator('[data-ux-id="whatsnew-heading"]')).toHaveCount(0)
})
