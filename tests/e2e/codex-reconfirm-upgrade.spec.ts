/**
 * "Do you use Codex?" after an update (owner decisions 2026-09-26), against the
 * real app: every user who updates answers again, nothing carries over from the
 * earlier Codex setting, and the answer is recorded only when given.
 *
 * The question comes first, before the release notes (2.1.3-beta.42: it decides
 * how a session starts). Three upgraders, as they arrive from an earlier build
 * (no `codexAnswered`):
 *   - Claude only (never touched Codex): No records Codex off and answered, the
 *     release notes follow, and a relaunch never asks again.
 *   - Codex only (Claude Code off, an earlier `codexEnabled: true`): No cannot
 *     be chosen and says why; Yes leads to the Set up Codex page, then the notes.
 *   - both (an earlier `codexEnabled: true`): the earlier setting does not carry
 *     over, and closing the app before answering asks again, the notes still to
 *     come.
 *
 * VM / CI ONLY: this launches the Electron app (never on the owner's workstation).
 * The seed is this spec's own, not `launchIsolatedApp`'s, which answers the
 * question so the other specs reach the app. `CODEX_HOME` names an empty
 * folder of the seed's, so the Set up Codex page never looks at the VM's own
 * `~/.codex`.
 */
import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { STEPS, ONBOARDING_VERSION } from '../../src/renderer/onboarding/steps'
import { emptyGitHubConfig } from '../../src/shared/github-constants'
import { currentTrainingVersion } from '../../src/renderer/training-steps'
import { isolatedLaunchEnv } from './helpers/isolated-env'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const APP_VERSION = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8')).version as string
/** The build the user came from: see first-launch-whats-new.spec.ts for why
 *  this value keeps the upgrade run to the release notes alone. */
const PREV_VERSION = '2.1.0-rc.9'

function seed(settings: Record<string, unknown>): string {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-codex-reconfirm-'))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  for (const sub of ['CONFIG', 'insights', 'screenshots', 'skills', 'scripts', 'status']) {
    fs.mkdirSync(path.join(dataDir, 'resources', sub), { recursive: true })
  }
  fs.writeFileSync(path.join(config, 'app-meta.json'), JSON.stringify({
    setupVersion: APP_VERSION,
    lastSeenVersion: PREV_VERSION,
    lastTrainingVersion: currentTrainingVersion(),
    hasCreatedFirstConfig: true,
    accountGateDecided: true,
    completedSteps: Object.fromEntries(STEPS.map((s) => [s.id, PREV_VERSION])),
    onboardingCompletedVersion: ONBOARDING_VERSION,
    onboardingAppVersion: PREV_VERSION,
  }))
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({
    loggingConsentSeen: true,
    // P3.12 round 1: the current indexing notice, so it is not shown again here.
    loggingConsentVersion: 2,
    localMachineName: 'e2e-host',
    updateChannel: 'stable',
    updateChannelChosen: true,
    // Agent sessions through the session helper off, past the one-time move
    // to the 2.1.3-beta.38 default, as seedCleanConfig saves it.
    agentSessionsThroughHelper: false,
    agentHelperDefaultOnMigrated: true,
    ...settings,
  }))
  fs.writeFileSync(path.join(config, 'github-config.json'), JSON.stringify({ ...emptyGitHubConfig(), seenOnboardingVersion: 'permanent' }))
  fs.mkdirSync(codexHome(dataDir), { recursive: true })
  return dataDir
}

/** This run's own Codex home: empty, so there is no sign-in on "this computer". */
const codexHome = (dataDir: string): string => path.join(dataDir, 'codex-home')

async function launch(dataDir: string): Promise<{ app: ElectronApplication; page: Page }> {
  // The runner's CODEX_HOME goes, whatever its case (Windows keeps one
  // variable per name, case-insensitively; two spellings leave the winner to
  // chance), and this run's own replaces it; the home is one inside dataDir
  // (P3.16, M7: isolated-env.ts).
  const app = await electron.launch({
    args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`],
    env: isolatedLaunchEnv(dataDir, { CODEX_HOME: codexHome(dataDir) }),
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

/** The app itself is showing, and nothing covers it: the sidebar's Saved tab
 *  (the anchor launchIsolatedApp waits on; it renders once the config has
 *  loaded) is visible, and the app behind the window-covering pages is not
 *  inert (App.tsx `app-behind`: inert while the release notes, the Codex
 *  question or the Set up Codex page shows). The start-up gates are decided
 *  in the effect that runs after that first render, so two animation frames
 *  pass before the check: a page that is going to show has shown by then.
 *  Only after this does an absence assertion prove anything; before the
 *  renderer boots, every page is absent. */
async function appUncovered(page: Page): Promise<void> {
  await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 20000 })
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByTestId('app-behind')).not.toHaveAttribute('inert', { timeout: 10000 })
}

async function close(app: ElectronApplication | undefined): Promise<void> {
  if (!app) return
  try { await Promise.race([app.close(), new Promise<void>((r) => setTimeout(r, 5000))]) } catch { /* ignore */ }
  try { app.process().kill() } catch { /* already gone */ }
}

/** The question comes first: on screen, with no release notes drawn yet. */
async function questionFirst(page: Page): Promise<void> {
  await expect(page.getByTestId('codex-reconfirm')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('[data-ux-id="whatsnew-dots"]')).toHaveCount(0)
}

/** Page through the release notes to their end, as the user does. They come after the question, so they say nothing more is to come. */
async function finishNotes(page: Page): Promise<void> {
  const dots = page.locator('[data-ux-id="whatsnew-dots"] .wn-fdot')
  await expect(dots.first()).toBeVisible({ timeout: 20000 })
  const cta = page.locator('.ob-root .cta')
  const pages = await dots.count()
  for (let i = 0; i < pages; i++) {
    if ((await cta.textContent())?.trim() !== 'Next →') break
    await cta.click()
    await expect(dots.nth(i + 1)).toHaveClass(/(^|\s)on(\s|$)/)
  }
  // 2.1.3-beta.40: the Title bar statuses page follows the notes (new since it, for PREV_VERSION), and its Continue ends the run.
  await expect(page.locator('[data-ux-id="whatsnew-hint"]')).toHaveText('Next: the settings this release added, and nothing else.')
  await expect(cta).toHaveText('Set it up →')
  await cta.click()
  await page.getByTestId('statuses-continue').click()
}

const savedSettings = (dataDir: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(dataDir, 'resources', 'CONFIG', 'settings.json'), 'utf-8'))

/** The version whose notes were seen, as the app has it on disk: written when the notes' run ends. */
const seenVersion = (dataDir: string): unknown => {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'resources', 'CONFIG', 'app-meta.json'), 'utf-8')).lastSeenVersion } catch { return undefined }
}

/** The saved settings, once the app has written them (the save is async). */
async function settled(dataDir: string, key: string): Promise<Record<string, unknown>> {
  await expect.poll(() => savedSettings(dataDir)[key], { timeout: 10000 }).not.toBeUndefined()
  return savedSettings(dataDir)
}

test.describe('Claude-only upgrader', () => {
  let app: ElectronApplication | undefined
  let dataDir: string
  test.beforeAll(() => { dataDir = seed({}) })
  test.afterAll(async () => {
    await close(app)
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  test('asks before the notes; No records Codex off and answered; a relaunch never asks again', async () => {
    test.setTimeout(120_000)
    let page: Page
    ;({ app, page } = await launch(dataDir))
    await questionFirst(page)
    await expect(page.getByRole('heading', { name: 'Do you use Codex?' })).toBeVisible()
    // Escape does nothing: the page cannot be left without an answer.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('codex-reconfirm')).toBeVisible()
    await page.getByTestId('codex-reconfirm-no').click()
    await page.getByTestId('codex-reconfirm-continue').click()
    await expect(page.getByTestId('codex-reconfirm')).toHaveCount(0, { timeout: 10000 })
    // No leads to the release notes, not to Set up Codex, and they lead to the app.
    await finishNotes(page)
    await appUncovered(page)
    await expect(page.getByTestId('codex-setup')).toHaveCount(0)
    const s = await settled(dataDir, 'codexAnswered')
    expect(s).toMatchObject({ codexEnabled: false, codexAnswered: true })
    await expect.poll(() => seenVersion(dataDir), { timeout: 10000 }).toBe(APP_VERSION)
    await close(app)
    ;({ app, page } = await launch(dataDir))
    // The app comes up with nothing over it: no release notes, no question.
    await appUncovered(page)
    await expect(page.locator('.ob-root')).toHaveCount(0)
    await expect(page.getByTestId('codex-reconfirm')).toHaveCount(0)
  })
})

test.describe('Codex-only upgrader', () => {
  let app: ElectronApplication | undefined
  let dataDir: string
  test.beforeAll(() => { dataDir = seed({ claudeEnabled: false, codexEnabled: true }) })
  test.afterAll(async () => {
    await close(app)
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  test('No cannot be chosen and says why; Yes leads to Set up Codex, and is recorded', async () => {
    test.setTimeout(120_000)
    let page: Page
    ;({ app, page } = await launch(dataDir))
    await questionFirst(page)
    await expect(page.getByTestId('codex-reconfirm-no')).toBeDisabled()
    await expect(page.getByTestId('codex-reconfirm-no-why')).toHaveText('Claude Code is off, and one assistant always stays on.')
    await page.getByTestId('codex-reconfirm-continue').click()
    await expect(page.getByTestId('codex-setup')).toBeVisible({ timeout: 10000 })
    const s = await settled(dataDir, 'codexAnswered')
    expect(s).toMatchObject({ codexEnabled: true, codexAnswered: true })
    await page.getByTestId('codex-setup-skip').click()
    await expect(page.getByTestId('codex-setup')).toHaveCount(0, { timeout: 10000 })
    // The release notes come after the setup page.
    await finishNotes(page)
    await appUncovered(page)
  })
})

test.describe('Claude and Codex upgrader', () => {
  let app: ElectronApplication | undefined
  let dataDir: string
  test.beforeAll(() => { dataDir = seed({ codexEnabled: true }) })
  test.afterAll(async () => {
    await close(app)
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  test('the earlier Codex setting does not carry over, and closing before answering asks again', async () => {
    test.setTimeout(120_000)
    let page: Page
    ;({ app, page } = await launch(dataDir))
    await questionFirst(page)
    // Nothing recorded by showing the page: the earlier value is gone (hydrate
    // drops it), and no answer is written.
    await expect.poll(() => savedSettings(dataDir).codexEnabled, { timeout: 10000 }).toBeUndefined()
    expect(savedSettings(dataDir).codexAnswered).toBeUndefined()
    await close(app)
    ;({ app, page } = await launch(dataDir))
    // The question was not answered: it is asked again, and the notes are still to come.
    await questionFirst(page)
    await page.getByTestId('codex-reconfirm-continue').click()
    await expect(page.getByTestId('codex-setup')).toBeVisible({ timeout: 10000 })
    expect(await settled(dataDir, 'codexAnswered')).toMatchObject({ codexEnabled: true, codexAnswered: true })
    await page.getByTestId('codex-setup-skip').click()
    await finishNotes(page)
  })
})
