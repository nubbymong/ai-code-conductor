/**
 * After an update, in the built app (2.1.3-beta.45, the approved drawing): What
 * is new on one page, Finish setting up only when something is left, then the
 * sessions.
 *
 * Each start is on a data folder as an earlier build left it, with the account
 * it kept for the person's Claude Code sign-in:
 *  - 2.1.2: two sessions of this computer and one on a remote config whose
 *    machine is not set up (an address that resolves nowhere), a saved Codex
 *    config nobody was ever asked about, and a computer never named. Page 1,
 *    then page 2 with a row for the machine. Set up says why it did not get
 *    there, and the way on stays open: the two local sessions come back with no
 *    window asking, and the remote one waits, its tab saying what is missing.
 *  - the earlier betas: page 1 with the lines new to that person, then the app.
 *  - the other cases of page 2: a name only, nothing, two and three machines,
 *    the old terminal logs, and a page closed and opened again.
 * A second start on the same folder shows no page.
 *
 * These builds carry no session helper for the remote row, so nothing is
 * dialled here. What needs a real machine (setting up, a password, a key file
 * and its passphrase, done) is remote-app-machine.spec.ts E23 and E24 (the
 * Remote helper e2e jobs).
 *
 * The upgrade row of the mode matrix (WP1.5, WP1.60): a saved Codex config
 * nobody was ever asked about brings no question. That it is switched on is
 * held by tests/unit/renderer/update-flow.test.tsx.
 *
 * PICTURES: each case is shot at the drawing's three sizes, light and dark
 * (helpers/flow-shots.ts).
 *
 * CI ONLY: this launches the Electron app (never on the owner's workstation).
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'
import { closeIsolatedApp, seedCleanConfig } from './helpers/electron-app'
import { settled, shootSizes } from './helpers/flow-shots'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const SHOTS = process.env.UPDATE_FLOW_SHOTS ?? path.resolve(__dirname, '../../test-results/update-flow')
const MACHINE = 'dev@build-server.invalid:22'
const EMAIL = 'jane@example.com'
const IS_WIN = process.platform === 'win32'
/** The version the stand-in for Claude Code says it is: one the app supports. */
const CLAUDE_VERSION = '2.1.332'

test.describe.configure({ mode: 'serial', timeout: 300_000 })

let app: ElectronApplication | undefined
let page: Page
let running = ''
const folders: string[] = []

/**
 * A signed-in Claude Code for the data folder's own home, so a person who used
 * it before the update has no row for it: its version, its sign-in check, and a
 * session that waits. Its folder goes first on PATH.
 */
function claudeStandIn(dataDir: string): Record<string, string> {
  const home = isolatedHomeDir(dataDir)
  const bin = path.join(dataDir, 'stand-ins')
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: EMAIL }, hasCompletedOnboarding: true }))
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'stand-in', refreshToken: 'stand-in', expiresAt: Date.now() + 3_600_000, scopes: ['user:inference'] } }))
  fs.writeFileSync(path.join(bin, 'fake-claude.js'), [
    'const argv = process.argv.slice(2)',
    `if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('${CLAUDE_VERSION} (Claude Code)\\n'); process.exit(0) }`,
    `if (argv[0] === 'auth' && argv[1] === 'status') { process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: '${EMAIL}' }) + '\\n'); process.exit(0) }`,
    "if (['mcp', 'config', 'doctor', 'update', 'install', 'plugin'].includes(argv[0])) process.exit(0)",
    "process.stdout.write('Stand-in for Claude Code: ready\\r\\n')",
    'if (process.stdin.isTTY && process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.on('data', (c) => { if (String(c).includes(String.fromCharCode(3))) process.exit(0) })",
    'setInterval(() => {}, 1000)',
    '',
  ].join('\n'))
  if (IS_WIN) {
    fs.writeFileSync(path.join(bin, 'claude.cmd'), `@ECHO off\r\n"${process.execPath}" "%~dp0fake-claude.js" %*\r\n`)
  } else {
    fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}\nrequire(${JSON.stringify(path.join(bin, 'fake-claude.js'))})\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(bin, 'login-shell'), '#!/bin/sh\n[ "$1" = "-l" ] && shift\nexec /bin/sh "$@"\n', { mode: 0o755 })
  }
  const PATH = [bin, process.env.PATH ?? process.env.Path ?? ''].join(path.delimiter)
  return IS_WIN ? { PATH } : { PATH, SHELL: path.join(bin, 'login-shell') }
}

interface Seed {
  /** Saved remote configs whose machines are not set up. */
  remotes?: number
  /** A saved Codex config. */
  codexConfig?: boolean
  /** This computer's name was given. */
  named?: boolean
  /** The old terminal logs are still on the disk. */
  logs?: boolean
}

const HOSTS = ['build-server', 'mac-mini', 'data-box'] as const
const SESSION_NAMES = ['API tests', 'Search index', 'Nightly reports'] as const
const SESSION_COLOURS = ['#a6e3a1', '#89b4fa', '#f9e2af'] as const

/** The account an earlier build kept: the person's own sign-in, listed as the first one, with its own folder. */
function seedAccount(dataDir: string): void {
  const profiles = path.join(dataDir, 'resources', 'account-profiles')
  const home = path.join(profiles, 'profile-e2ejane-000001')
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(profiles, 'profiles.json'), JSON.stringify({ profiles: [{ id: 'profile-e2ejane-000001', name: 'Jane', accountEmail: EMAIL, createdAt: 1, isPrimary: true }] }))
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: EMAIL }, hasCompletedOnboarding: true }))
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'stand-in', refreshToken: 'stand-in', expiresAt: Date.now() + 3_600_000, scopes: ['user:inference'] } }))
}

/** A data folder of an earlier build: the clean config, then that build's account, marks and saved sessions. */
function seed(from: string, opts: Seed = {}): string {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-update-flow-'))
  folders.push(dataDir)
  seedCleanConfig(dataDir)
  seedAccount(dataDir)
  const config = path.join(dataDir, 'resources', 'CONFIG')
  const write = (name: string, v: unknown) => fs.writeFileSync(path.join(config, name), JSON.stringify(v, null, 2))
  write('app-meta.json', {
    setupVersion: from, lastSeenVersion: from, hasCreatedFirstConfig: true, accountGateDecided: true,
    onboardingCompletedVersion: '3', onboardingAppVersion: from, multiSpawnIntroVersion: from,
  })
  write('settings.json', {
    loggingConsentSeen: true, loggingConsentVersion: opts.logs ? 1 : 2, updateChannel: 'stable', updateChannelChosen: true,
    theme: 'system', ...(opts.named ? { localMachineName: 'STUDIO-PC' } : {}),
  })
  const home = isolatedHomeDir(dataDir)
  const local = (id: string, label: string, color: string) => ({ id, label, workingDirectory: home, color, sessionType: 'local' })
  const configs: unknown[] = [local('cfg-checkout', 'Checkout flow', '#cba6f7'), local('cfg-docs', 'Docs site', '#fab387')]
  const sessions: unknown[] = [
    { ...local('tab-checkout', 'Checkout flow', '#cba6f7'), configId: 'cfg-checkout' },
    { ...local('tab-docs', 'Docs site', '#fab387'), configId: 'cfg-docs' },
  ]
  for (let i = 0; i < (opts.remotes ?? 0); i++) {
    const remote = { id: `cfg-remote-${i}`, label: SESSION_NAMES[i], workingDirectory: '~', color: SESSION_COLOURS[i], sessionType: 'ssh', provider: 'claude', sshConfig: { host: `${HOSTS[i]}.invalid`, port: 22, username: 'dev', remotePath: '~' } }
    configs.push(remote)
    sessions.push({ ...remote, id: `tab-remote-${i}`, configId: remote.id })
  }
  if (opts.codexConfig) configs.push({ id: 'cfg-review', label: 'Staging review', workingDirectory: home, color: '#f9e2af', sessionType: 'local', provider: 'codex' })
  write('configs.json', configs)
  write('session-state.json', { sessions, activeSessionId: 'tab-checkout', savedAt: Date.now() })
  if (opts.logs) {
    const old = path.join(dataDir, 'logs', 'old-session', 'a1')
    fs.mkdirSync(old, { recursive: true })
    fs.writeFileSync(path.join(old, 'terminal.log'), Buffer.alloc(3 * 1024 * 1024, 'x'))
    fs.writeFileSync(path.join(dataDir, 'logs.db'), Buffer.alloc(2 * 1024 * 1024, 'y'))
  }
  return dataDir
}

async function start(dataDir: string): Promise<void> {
  await stop()
  const standIn = claudeStandIn(dataDir)
  app = await electron.launch({ args: [APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`], env: isolatedLaunchEnv(dataDir, standIn) })
  running = dataDir
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

async function stop(): Promise<void> {
  if (!app) return
  const a = app
  app = undefined
  await closeIsolatedApp({ app: a, dataDir: running }, { keepDataDir: true })
}

const shoot = (name: string): Promise<void> => shootSizes(page, SHOTS, name)

/** The page as it stands fits without scrolling, with every line of a command box in view. */
async function standsWhole(): Promise<void> {
  const own = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  for (const size of [{ width: 1280, height: 720 }, { width: 1500, height: 940 }]) {
    await page.setViewportSize(size)
    await expect.poll(() => page.evaluate(() => {
      const p = document.querySelector('.lk-p2')!
      const boxes = [...p.querySelectorAll('.lk-ac-out')]
      return { over: Math.max(0, p.scrollHeight - p.clientHeight), cut: boxes.filter((b) => b.scrollHeight > b.clientHeight).length }
    })).toEqual({ over: 0, cut: 0 })
  }
  await page.setViewportSize(own)
}

/** Page 1 is up: each of its lines is lifted in turn and shot, and the first is chosen again. */
async function shootLines(prefix: string): Promise<string[]> {
  const picks = page.locator('[data-testid^="look-pick-"]')
  const ids = await picks.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid!.slice('look-pick-'.length)))
  for (const id of ids) {
    await page.getByTestId(`look-pick-${id}`).click()
    await settled(page)
    await shoot(`${prefix}-${id}`)
  }
  if (ids.length) await page.getByTestId(`look-pick-${ids[0]}`).click()
  return ids
}

const flow = () => page.locator('[data-testid="look-whats-new"], [data-testid="look-finish"]')

async function toPageOne(): Promise<void> {
  await expect(page.getByTestId('look-whats-new')).toBeVisible({ timeout: 40_000 })
}

async function toPageTwo(): Promise<void> {
  await page.getByTestId('look-main').click()
  await expect(page.getByTestId('look-finish')).toBeVisible({ timeout: 40_000 })
}

const card = (label: string) => page.locator('.session-card').filter({ hasText: label }).first()

/** Codex's row has its answer: its card stands with the button that goes on. */
const codexAnswered = () => expect(page.getByTestId('look-assistant-codex').getByTestId('look-assistant-act')).toHaveText(/^(Install|Sign in)$/, { timeout: 40_000 })

/** Which page of the flow stands. */
const pageNow = (): Promise<'new' | 'finish' | 'none'> => page.evaluate(() =>
  document.querySelector('[data-testid="look-whats-new"]') ? 'new' : document.querySelector('[data-testid="look-finish"]') ? 'finish' : 'none')

/** Press the way on until no page of the flow is left. The sessions of this computer then come back, with no window asking. */
async function onToTheApp(): Promise<void> {
  for (let i = 0; i < 3 && (await flow().count()) > 0; i++) {
    const before = await pageNow()
    await page.getByTestId('look-main').click()
    await expect.poll(pageNow, { timeout: 30_000 }).not.toBe(before)
  }
  await theSessionsAreBack()
}

/** Page 1 has nothing after it: its one press leaves for the app, and page 2 never stands. */
async function straightToTheApp(): Promise<void> {
  const main = page.getByTestId('look-main')
  await expect(main).toHaveText('Open my sessions', { timeout: 40_000 })
  await page.evaluate(() => {
    const seen = window as unknown as { pageTwoStood?: boolean }
    new MutationObserver(() => { if (document.querySelector('[data-testid="look-finish"]')) seen.pageTwoStood = true }).observe(document.body, { childList: true, subtree: true })
  })
  await main.click()
  await theSessionsAreBack()
  expect(await page.evaluate(() => (window as unknown as { pageTwoStood?: boolean }).pageTwoStood ?? false), 'page 2 stood').toBe(false)
}

async function theSessionsAreBack(): Promise<void> {
  await expect(flow()).toHaveCount(0, { timeout: 20_000 })
  await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 30_000 })
  await page.locator('[data-testid="panel-tab-running"]').click()
  for (const label of ['Checkout flow', 'Docs site']) {
    await expect(card(label), `${label} did not come back`).toBeVisible({ timeout: 60_000 })
  }
  await expect(page.getByTestId('resume-sessions-dont-open')).toHaveCount(0)
}

/**
 * Leaves the last page in light and takes the real Restoring cover as it stands,
 * for the sheet that sets the drawing's last picture beside it. The cover passes
 * by itself, so a run that ends before it is drawn leaves no picture.
 */
async function shootCover(): Promise<void> {
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html[data-theme="light"]')).toHaveCount(1)
  await page.getByTestId('look-main').click()
  const drawn = await page.getByTestId('restoring-cover').waitFor({ timeout: 15_000 }).then(() => true, () => false)
  if (drawn) await page.screenshot({ path: path.join(SHOTS, 'restoring-cover-light.png') })
  await expect(flow()).toHaveCount(0, { timeout: 20_000 })
  await page.emulateMedia({ colorScheme: 'dark' })
}

/** The app itself is up and no page of the flow covers it. */
async function noPage(): Promise<void> {
  await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(flow()).toHaveCount(0)
}

/** The tab of the remote session in front, its pane saying what is missing. */
async function openRemoteTab(): Promise<void> {
  await page.locator('[data-testid="panel-tab-running"]').click()
  await card('API tests').click()
  await expect(page.getByTestId('look-not-set-up')).toBeVisible({ timeout: 20_000 })
}

test.afterAll(async () => {
  await stop()
  for (const d of folders) {
    if (path.dirname(d) === os.tmpdir() && path.basename(d).startsWith('ccc-e2e-update-flow-')) {
      try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* best effort */ }
    }
  }
})

let older = ''

test('from 2.1.2: What is new on one page, each line with its part lifted, then Finish setting up with a row for the machine that is not set up', async () => {
  older = seed('2.1.2', { remotes: 1, codexConfig: true })
  await start(older)
  await toPageOne()
  await expect(page.getByTestId('look-picture')).toBeVisible()
  await expect(page.getByTestId('codex-reconfirm')).toHaveCount(0)
  expect(await shootLines('p1'), 'the lines of page 1').toEqual(['needs', 'machines', 'away', 'switch', 'back'])
  await toPageTwo()
  const row = page.getByTestId(`look-machine-${MACHINE}`)
  await expect(row).toBeVisible()
  await expect(row.getByTestId('look-machine-sessions')).toContainText('API tests')
  await expect(row.getByTestId('look-machine-name')).toHaveValue('build-server')
  // The computer was never named: the page asks, and the name stands on a session's header beside it.
  await expect(page.getByTestId('look-computer-name')).toBeVisible()
  // Codex is asked for by its saved config. The person is signed in to Claude Code, so nothing is asked of them for it.
  await codexAnswered()
  await expect(page.getByTestId('look-assistant-claude').getByTestId('look-assistant-act')).toHaveCount(0, { timeout: 30_000 })
  // The words of a session's status never stand on this page.
  await expect(page.getByTestId('look-finish')).not.toContainText(/needs you/i)
  await shoot('p2-default')
  // One machine, this computer not yet named and Codex not installed: the page stands whole at the app's smallest window.
  if ((await page.getByTestId('look-sub-screen').count()) === 0) await standsWhole()
})

test('Set up that cannot get there says why on the row, and the way on stays open: the two local sessions come back and the remote one waits', async () => {
  const row = page.getByTestId(`look-machine-${MACHINE}`)
  await row.getByTestId('look-machine-act').click()
  await expect(row).toHaveAttribute('data-state', /^(helper|silent)$/, { timeout: 90_000 })
  const state = await row.getAttribute('data-state')
  await shoot(state === 'silent' ? 'p2-no-answer' : 'p2-helper-failed')
  await shootCover()
  await onToTheApp()
  // The remote session has its card and waits for its machine: no window to set it up opens by itself.
  await expect(card('API tests')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('look-machine-window')).toHaveCount(0)
  await shoot('app-after-the-pages')
})

test('a second start on the same folder shows no page', async () => {
  await start(older)
  await noPage()
})

test('the tab of a machine not set up says what is missing, and its button opens the window that sets it up', async () => {
  await start(seed('2.1.2', { remotes: 1 }))
  await toPageOne()
  await toPageTwo()
  await onToTheApp()
  await openRemoteTab()
  await shoot('c-tab')
  await page.getByTestId('look-not-set-up').getByTestId('look-machine-act').click()
  const dialog = page.getByTestId('look-machine-window')
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  await expect(dialog).toContainText('Set up this machine')
  await shoot('c-window')
  await dialog.getByTestId('look-machine-act').click()
  await expect(dialog).toHaveAttribute('data-state', /^(helper|silent)$/, { timeout: 90_000 })
  await shoot('c-window-not-reached')
  await dialog.getByTestId('look-window-cancel').click()
  await expect(page.getByTestId('look-machine-window')).toHaveCount(0)
  await shoot('c-tab-not-reached')
})

test('from the beta before: page 1 with what is new since, on to the app, and no page at the next start', async () => {
  const folder = seed('2.1.3-beta.43', { named: true })
  await start(folder)
  await toPageOne()
  await expect(page.getByTestId('look-main')).toHaveText('Open my sessions', { timeout: 40_000 })
  expect(await shootLines('p1-from-one-back')).toContain('switch')
  await straightToTheApp()
  await start(folder)
  await noPage()
})

test('from a beta further back: page 1 with what is new since', async () => {
  await start(seed('2.1.3-beta.42', { named: true }))
  await toPageOne()
  await expect(page.getByTestId('look-main')).toHaveText('Open my sessions', { timeout: 40_000 })
  await shoot('p1-from-a-beta')
  await straightToTheApp()
})

test('nothing left to do: page 1 goes straight to the sessions; a name only: page 2 asks just that', async () => {
  await start(seed('2.1.2', { named: true }))
  await toPageOne()
  await expect(page.getByTestId('look-main')).toHaveText('Open my sessions', { timeout: 40_000 })
  await shoot('p1-nothing')
  await straightToTheApp()
  await start(seed('2.1.2'))
  await toPageOne()
  await toPageTwo()
  await expect(page.getByTestId('look-computer-name')).toBeVisible()
  await expect(page.locator('[data-kind="machine"]')).toHaveCount(0)
  await expect(page.getByTestId('look-assistant-claude').getByTestId('look-assistant-act')).toHaveCount(0, { timeout: 30_000 })
  await shoot('p2-name-only')
})

test('two and three machines, each with its sessions', async () => {
  for (const [remotes, name] of [[2, 'p2-two-machines'], [3, 'p2-three-machines']] as const) {
    await start(seed('2.1.2', { remotes, codexConfig: true }))
    await toPageOne()
    await toPageTwo()
    await expect(page.locator('[data-kind="machine"]')).toHaveCount(remotes)
    await codexAnswered()
    await shoot(name)
  }
})

test('the old terminal logs: Delete asks once more, deletes them and says so', async () => {
  const folder = seed('2.1.2', { logs: true, remotes: 1, codexConfig: true })
  await start(folder)
  await toPageOne()
  await toPageTwo()
  const logs = page.getByTestId('look-sub-logs')
  await expect(logs).toBeVisible()
  await codexAnswered()
  await shoot('p2-logs')
  await logs.getByTestId('look-sub-act').click()
  await expect(logs).toHaveAttribute('data-state', 'confirm')
  await shoot('p2-logs-asking')
  await logs.getByTestId('look-sub-act').click()
  await expect(logs).toHaveAttribute('data-state', 'done', { timeout: 30_000 })
  await shoot('p2-logs-deleted')
  expect(fs.existsSync(path.join(folder, 'logs.db')), 'the old log database is still there').toBe(false)
})

test('closed on page 2, the next start shows page 2 again', async () => {
  const folder = seed('2.1.2', { remotes: 1, codexConfig: true })
  await start(folder)
  await toPageOne()
  await toPageTwo()
  await start(folder)
  await expect(page.getByTestId('look-finish')).toBeVisible({ timeout: 40_000 })
  await expect(page.getByTestId('look-whats-new')).toHaveCount(0)
  await expect(page.getByTestId(`look-machine-${MACHINE}`)).toBeVisible()
  await codexAnswered()
  await shoot('p2-closed-on-page-2')
})
