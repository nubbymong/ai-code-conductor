/**
 * After an update, in the built app (2.1.3-beta.45, the approved drawing): What
 * is new on one page, Finish setting up only when something is left, then the
 * sessions.
 *
 * Two starts on data folders as earlier builds left them:
 *  - 2.1.2: two sessions of this computer and one on a remote config whose
 *    machine is not set up (an address that resolves nowhere), and a saved
 *    Codex config nobody was ever asked about. Page 1, then page 2 with a row
 *    for the machine; Set up says why it did not get there, and the way on
 *    stays open.
 *  - the previous beta: page 1, and on to the app.
 * Either way the sessions that ran come back with no Resume sessions window
 * asking, and a second start shows no page.
 *
 * These builds carry no session helper for the remote row, so nothing is
 * dialled here. A Set up that does reach a machine, from page 2 on a real
 * sshd, is remote-app-machine.spec.ts E23 (the Remote helper e2e jobs).
 *
 * The upgrade row of the mode matrix (WP1.5, WP1.60): a saved Codex config
 * nobody was ever asked about brings no question. That it is switched on is
 * held by tests/unit/renderer/update-flow.test.tsx.
 *
 * CI ONLY: this launches the Electron app (never on the owner's workstation).
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'
import { closeIsolatedApp, seedCleanConfig } from './helpers/electron-app'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const APP_VERSION = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8')).version as string
/** The beta before the running one: the running one itself would be no update at all. */
const BETA_BEFORE = APP_VERSION === '2.1.3-beta.44' ? '2.1.3-beta.43' : '2.1.3-beta.44'
const MACHINE = 'dev@build-server.invalid:22'
const SHOTS = process.env.UPDATE_FLOW_SHOTS ?? path.resolve(__dirname, '../../test-results/update-flow')

test.describe.configure({ mode: 'serial', timeout: 150_000 })

let app: ElectronApplication | undefined
let page: Page
const folders: string[] = []

/** A picture of the window in each theme; the theme is left dark. */
async function shoot(name: string): Promise<void> {
  fs.mkdirSync(SHOTS, { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}.png`), animations: 'disabled' })
  }
}

/** A data folder of an earlier build: the clean config, then that build's marks and saved sessions. */
function seed(from: string, opts: { remote: boolean }): string {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-update-flow-'))
  folders.push(dataDir)
  seedCleanConfig(dataDir)
  const config = path.join(dataDir, 'resources', 'CONFIG')
  const write = (name: string, v: unknown) => fs.writeFileSync(path.join(config, name), JSON.stringify(v, null, 2))
  write('app-meta.json', {
    setupVersion: from, lastSeenVersion: from, hasCreatedFirstConfig: true, accountGateDecided: true,
    onboardingCompletedVersion: '3', onboardingAppVersion: from, multiSpawnIntroVersion: from,
  })
  write('settings.json', { loggingConsentSeen: true, loggingConsentVersion: 2, localMachineName: 'e2e-host', updateChannel: 'stable', updateChannelChosen: true })
  const home = isolatedHomeDir(dataDir)
  const local = (id: string, label: string) => ({ id, label, workingDirectory: home, color: '#89b4fa', sessionType: 'local' })
  const ssh = { host: 'build-server.invalid', port: 22, username: 'dev', remotePath: '~' }
  const configs: unknown[] = [local('cfg-checkout', 'Checkout flow'), local('cfg-docs', 'Docs site')]
  const sessions: unknown[] = [
    { ...local('tab-checkout', 'Checkout flow'), configId: 'cfg-checkout' },
    { ...local('tab-docs', 'Docs site'), configId: 'cfg-docs' },
  ]
  if (opts.remote) {
    const remote = { id: 'cfg-api', label: 'API tests', workingDirectory: '~', color: '#a6e3a1', sessionType: 'ssh', provider: 'claude', sshConfig: ssh }
    configs.push(remote, { id: 'cfg-review', label: 'Staging review', workingDirectory: home, color: '#f9e2af', sessionType: 'local', provider: 'codex' })
    sessions.push({ ...remote, id: 'tab-api', configId: 'cfg-api' })
  }
  write('configs.json', configs)
  write('session-state.json', { sessions, activeSessionId: 'tab-checkout', savedAt: Date.now() })
  return dataDir
}

async function start(dataDir: string): Promise<void> {
  app = await electron.launch({ args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`], env: isolatedLaunchEnv(dataDir) })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

async function stop(dataDir: string): Promise<void> {
  if (!app) return
  const a = app
  app = undefined
  await closeIsolatedApp({ app: a, dataDir }, { keepDataDir: true })
}

/** Press the way on until no page of the flow is left. The sessions that ran then come back, with no window asking. */
async function onToTheApp(): Promise<void> {
  const flow = page.locator('[data-testid="update-new"], [data-testid="update-finish"]')
  for (let i = 0; i < 3 && (await flow.count()) > 0; i++) {
    await page.getByTestId('setup-next').click()
    await page.waitForTimeout(500)
  }
  await expect(flow).toHaveCount(0, { timeout: 20_000 })
  await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 30_000 })
  await page.locator('[data-testid="panel-tab-running"]').click()
  for (const label of ['Checkout flow', 'Docs site']) {
    await expect(page.locator('.session-card').filter({ hasText: label }).first(), `${label} did not come back`).toBeVisible({ timeout: 60_000 })
  }
  await expect(page.getByTestId('resume-sessions-dont-open')).toHaveCount(0)
}

/** The app itself is up and no page of the flow covers it. */
async function noPage(): Promise<void> {
  await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.getByTestId('update-new')).toHaveCount(0)
  await expect(page.getByTestId('update-finish')).toHaveCount(0)
}

let old = ''

test.afterAll(async () => {
  if (app) await stop(old)
  for (const d of folders) {
    if (path.dirname(d) === os.tmpdir() && path.basename(d).startsWith('ccc-e2e-update-flow-')) {
      try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* best effort */ }
    }
  }
})

test('from 2.1.2: What is new on one page, then Finish setting up with a row for the machine that is not set up', async () => {
  old = seed('2.1.2', { remote: true })
  await start(old)
  await expect(page.getByTestId('update-new')).toBeVisible({ timeout: 40_000 })
  await expect(page.getByTestId('update-picture')).toBeVisible()
  await expect(page.getByTestId('codex-reconfirm')).toHaveCount(0)
  await shoot('from-212-whats-new')
  await page.getByTestId('setup-next').click()
  const finish = page.getByTestId('update-finish')
  await expect(finish).toBeVisible({ timeout: 40_000 })
  const row = page.locator(`[data-testid="machine-row"][data-target="${MACHINE}"]`)
  await expect(row).toBeVisible()
  await expect(row.getByTestId('machine-sessions')).toContainText('API tests')
  await expect(row.getByTestId('machine-name')).toHaveValue('build-server')
  // The words of a session's status never stand on this page.
  await expect(finish).not.toContainText(/needs you/i)
  await shoot('from-212-finish')
})

test('Set up that cannot get there says why on the row, and the way on stays open: the two local sessions come back and the remote one waits', async () => {
  const row = page.locator(`[data-testid="machine-row"][data-target="${MACHINE}"]`)
  await row.getByTestId('machine-set-up').click()
  await expect(row.getByTestId('machine-note')).toHaveText(/The helper could not be put there\.|It does not answer\./, { timeout: 90_000 })
  await expect(row).not.toHaveAttribute('data-state', 'done')
  await shoot('from-212-finish-not-reached')
  await onToTheApp()
  // The remote session has its card and waits for its machine: no window to set it up opens by itself.
  await expect(page.locator('.session-card').filter({ hasText: 'API tests' }).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('set-up-machine')).toHaveCount(0)
  await shoot('from-212-app')
})

test('a second start on the same folder shows no page', async () => {
  await stop(old)
  await start(old)
  await noPage()
  await stop(old)
})

test('from the beta before: page 1, on to the app, and no page at the next start', async () => {
  old = seed(BETA_BEFORE, { remote: false })
  await start(old)
  await expect(page.getByTestId('update-new')).toBeVisible({ timeout: 40_000 })
  await shoot('from-beta-whats-new')
  await onToTheApp()
  await stop(old)
  await start(old)
  await noPage()
})
