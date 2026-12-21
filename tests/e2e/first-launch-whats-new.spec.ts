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
import { currentTrainingVersion } from '../../src/renderer/training-steps'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const APP_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'),
).version as string

/**
 * A build the user came FROM. Two couplings decide it:
 *
 * 1. It must be >= the NEWEST step `sinceVersion` (still `commandBar` at
 *    2.1.0-beta.17), so `stepsNewSince` returns nothing and the What's-New
 *    page is the WHOLE upgrade run — which is what lets this spec test the
 *    notes→resume handover directly. beta.14 (the value before beta.17) was
 *    older than that, so the run also included the commandBar setup step: the
 *    last CTA read "Set it up →", not "Continue", and dismissing the notes
 *    handed to that step rather than to resume — the staleness #448 is about.
 * 2. It must be past RENAME_SHIPPED_IN (2.1.0-beta.6), so the rename/roadmap
 *    prelude (#525) stays down and the run OPENS on the notes summary. (The
 *    beta-channel tester arm that once showed the prelude on every prerelease
 *    is gone, O2 2026-10-11; the channel no longer decides it.)
 * 3. What's New diffs from it (whatsNewAnchorFor): rc.9 is a prerelease of an
 *    OLDER release than this build, so it counts as 2.1.0, and the run shows
 *    the pages new since 2.1.0 (the 2.1.1 Codex pages): a summary plus at
 *    least one page, which the showcase test below needs. Moving PREV_VERSION
 *    to the release before the running one keeps that true.
 *
 * 4. 2.1.3-beta.40 (STAT40, PR 3): the Title bar statuses page is a step that is new since 2.1.3-beta.40 and gated by nothing, so
 *    every PREV_VERSION below it sees it after the notes, and no PREV_VERSION on this line can be at or past it while the
 *    build is still below it. The notes are therefore no longer the last page of this run: the last test walks them, then the
 *    page that follows (its Continue ends the run). Once a build after 2.1.3-beta.40 ships, PREV_VERSION can be set to
 *    '2.1.3-beta.40' and the walk goes back to the notes alone.
 *
 * Bump this when ANY trigger fires: a later step ships with a newer
 * `sinceVersion` (the frozen table in tests/unit/renderer/onboarding-registry.test.ts
 * is where you will see it change), OR this build crosses into a new release
 * line (e.g. 2.2.0) — a line crossing forces the FULL flow, not the notes-only
 * run, and re-breaks these assertions the same way #448 did. Set it to a
 * version on the CURRENT line, at or past the newest step and below the
 * running build (rc.9 is the RC that shipped before rc.10). The last test
 * guards the coupling: the final CTA reads "Continue" only when the notes
 * page is genuinely last.
 */
const PREV_VERSION = '2.1.0-rc.9'

let app: ElectronApplication | undefined
let page: Page
let dataDir: string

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
      lastTrainingVersion: currentTrainingVersion(),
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
      // The one-time "Do you use Codex?" page (codex-reconfirm-gate) sits
      // between the notes and resume; answered here, so the notes hand over to
      // resume as this spec pins.
      codexAnswered: true,
      // Agent sessions through the session helper off, past the one-time move
      // to the 2.1.3-beta.38 default, as seedCleanConfig saves it.
      agentSessionsThroughHelper: false,
      agentHelperDefaultOnMigrated: true,
    }),
  )
  // Retire the legacy GitHub onboarding modal. It sits BETWEEN the harness and
  // resume in the priority chain, so leaving it armed means the notes hand over
  // to it rather than to resume — which is the chain working correctly, and
  // which is exactly what the first run of this spec caught.
  fs.writeFileSync(
    path.join(config, 'github-config.json'),
    JSON.stringify({ ...emptyGitHubConfig(), seenOnboardingVersion: 'permanent' }),
  )
  // Saved sessions, so the resume prompt is genuinely pending at the same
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

test('the resume prompt comes first and the notes wait behind it: sessions are decided before the notes are read', async () => {
  // 2.1.3-beta.42 (#825, every session back behind one cover): the restore, and the prompt that asks for it, come BEFORE the release notes, so
  // the sessions are back (or declined) by the time the notes are read. Only the pages that decide how a session starts stay ahead of the prompt
  // (none is due in this seed). One surface at a time: with the prompt up the notes are not drawn at all. Don't open ends the prompt here so the
  // notes that follow are the run every test below walks, and no session is started.
  await expect(page.locator('#resume-sessions-heading')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.ob-root')).toHaveCount(0)
  await page.getByTestId('resume-sessions-dont-open').click()
  await expect(page.locator('#resume-sessions-heading')).toHaveCount(0, { timeout: 15000 })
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

test('the notes open on the summary page of the multi-page showcase', async () => {
  // The 2.1 line has a per-feature showcase behind the summary (#441): the
  // footer carries dot navigation, page 0 is the summary, and its CTA advances
  // rather than ending the run. Assert the SHAPE (summary + N showcases), not a
  // fixed page count, so adding a showcase page does not re-break this.
  await expect(page.locator('[data-ux-id="whatsnew-heading"]')).toContainText("What's new since")
  const dots = page.locator('[data-ux-id="whatsnew-dots"] .wn-fdot')
  const total = await dots.count()
  expect(total).toBeGreaterThan(1) // summary + at least one showcase
  await expect(page.locator('[data-ux-id="whatsnew-dot-summary"]')).toHaveClass(/(^|\s)on(\s|$)/)
  // On the summary the CTA advances and a Skip is offered — it does not end here.
  await expect(page.locator('.ob-root .cta')).toHaveText('Next →')
  await expect(page.locator('[data-ux-id="whatsnew-skip"]')).toBeVisible()
  // A notes-only run shows NO setup breadcrumbs (the shell hides them when the
  // run is What's-New-only). This is the sole guard on that behaviour, so it
  // rides here rather than being dropped with the old single-page test.
  await expect(page.locator('.ob-root .crumbs')).toHaveCount(0)
})

test('the resume prompt does not paint over it', async () => {
  // THE REPORTED DEFECT. The resume prompt stood aside only for the onboarding
  // harness — and the release notes were a SEPARATE gate, so that guard never
  // covered them. It is now a gate of its own, and (2.1.3-beta.42) it is ahead
  // of the notes: it was answered above, so it is gone while they are read.
  //
  // Sentinel is not asserted here on purpose: it renders nothing when there are
  // no findings, so an absence check would pass on a machine with the bug still
  // in it. Its suppression is pinned in the bootGates unit tests instead.
  await expect(page.locator('#resume-sessions-heading')).toHaveCount(0)
})

test('paging to the last showcase page, then the Title bar statuses page, ends the run and hands over to the app', async () => {
  // Advance through the showcase with the footer CTA. On every inner page it
  // reads "Next →"; on the LAST page it says what follows. When the notes are
  // the only page of the run that label is "Continue" (the harness passes it
  // when the page ends the run); 2.1.3-beta.40 added the Title bar statuses
  // page after them for every PREV_VERSION below it, so it reads "Set it up →"
  // and the page that follows ends the run (see PREV_VERSION above).
  const cta = page.locator('.ob-root .cta')
  // Bound the walk by the actual page count (summary + showcases), not a magic
  // number, and settle each click with a web-first assertion so the read is
  // never racing React's flush.
  const dots = page.locator('[data-ux-id="whatsnew-dots"] .wn-fdot')
  const pages = await dots.count()
  for (let i = 0; i < pages; i++) {
    if ((await cta.textContent())?.trim() !== 'Next →') break
    await cta.click()
    // A real settle (not a decorative enabled-check — the CTA has no disabled
    // state): wait for the page to actually advance, i.e. dot i+1 is now active.
    await expect(dots.nth(i + 1)).toHaveClass(/(^|\s)on(\s|$)/)
  }
  await expect(cta).toHaveText('Set it up →')
  await cta.click()
  await expect(page.locator('[data-ux-id="statuses-heading"]')).toHaveText('Title bar statuses')
  await page.getByTestId('statuses-continue').click()
  await expect(page.locator('.ob-root')).toHaveCount(0, { timeout: 10000 })
  // The saved session was decided at the prompt before the notes (Don't open), so nothing is left to ask: the prompt does not come back.
  await expect(page.locator('#resume-sessions-heading')).toHaveCount(0)
})
