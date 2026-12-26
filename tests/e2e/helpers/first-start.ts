/**
 * The first start in the built and packaged app, for first-start.spec.ts and the ci.yml job `first-start` alone
 * (2.1.3-beta.45, the one short setup): a computer the app was never used on, stand-ins for an assistant's account,
 * and the readings. The spec installs programs from the network, writes the registry and sets a proxy, so nothing
 * here runs anywhere but in that job.
 *
 * The app is the packaged one (AICC_FIRST_START_APP names it): a dev run keeps a data folder of its own and never
 * changes it, so the setup's page of the folder could not be walked in one.
 */
import { _electron as electron, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { listRunning } from './app-end'
import { closeIsolatedApp } from './electron-app'
import { FAKE_CODEX_VERSION, installFakeCodex } from './fake-codex'
import { isolatedHomeDir, isolatedLaunchEnv } from './isolated-env'

export const IS_WIN = process.platform === 'win32'
export const IS_MAC = process.platform === 'darwin'
const REPO_ROOT = path.resolve(__dirname, '../../..')
const REGISTRY_KEY = 'HKCU\\Software\\AI Code Conductor'
const USER_ENV_KEY = 'HKCU\\Environment'
/** Every computer's own folder starts with this, so what one added to the PATH is told apart. */
const COMPUTER_PREFIX = 'ccc-first-'
/** The password of a computer's own keychain: it holds nothing but what this run puts there. */
const KEYCHAIN_WORD = 'first-start'
const PROXY_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
/** A port nothing listens on: a proxy that refuses. */
const REFUSING = '127.0.0.1:9'

export const OUT = process.env.FIRST_START_OUT || path.join(REPO_ROOT, 'test-results', 'first-start')
/** The account the stand-ins are signed in to: the address the approved drawing shows. */
export const STAND_IN_EMAIL = 'jane@example.com'
const CLAUDE_STAND_IN_VERSION = '2.1.332'

function guard(): void {
  if (process.env.AICC_FIRST_START !== '1' || !process.env.CI) throw new Error('the first start helpers run only in the first_start job')
}

function reg(args: string[]): void {
  try { execFileSync('reg', args, { stdio: 'ignore', windowsHide: true, timeout: 20_000 }) } catch { /* not there */ }
}

/** The user's PATH without the folders an earlier computer of this run added to it. */
function forgetAddedFolders(): void {
  let out = ''
  try { out = execFileSync('reg', ['query', USER_ENV_KEY, '/v', 'Path'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }) } catch { return }
  const saved = /\sPath\s+(REG_[A-Z_]+)[ \t]+([^\r\n]*)/i.exec(out)
  if (!saved) return
  const kept = saved[2].split(';').filter((d) => d && !d.includes(COMPUTER_PREFIX))
  reg(['add', USER_ENV_KEY, '/v', 'Path', '/t', saved[1], '/d', kept.join(';'), '/f'])
}

/** A computer the app was never used on: a home of its own with nothing in it. */
export interface Computer { dir: string; home: string }

/** A Mac has a login keychain before any app starts: this computer gets one of its own, unlocked, as its default. With
 *  none, macOS asks a question on the screen that holds the app and every program that keeps a sign-in there. */
function giveKeychain(home: string): void {
  for (const dir of ['Preferences', 'Keychains']) fs.mkdirSync(path.join(home, 'Library', dir), { recursive: true })
  const keychain = path.join(home, 'Library', 'Keychains', 'login.keychain-db')
  const env = { HOME: home, PATH: '/usr/bin:/bin', USER: process.env.USER ?? '', TMPDIR: process.env.TMPDIR ?? '' }
  const security = (...args: string[]): void => { execFileSync('security', args, { env, stdio: 'ignore', timeout: 20_000 }) }
  security('create-keychain', '-p', KEYCHAIN_WORD, keychain)
  security('set-keychain-settings', keychain)
  security('unlock-keychain', '-p', KEYCHAIN_WORD, keychain)
  security('list-keychains', '-d', 'user', '-s', keychain)
  security('default-keychain', '-d', 'user', '-s', keychain)
}

export function newComputer(): Computer {
  guard()
  // The folders an earlier scenario saved, and what its installers added to the user's PATH: a computer never used has
  // neither. (An earlier computer's real claude.exe on that PATH would be found before this one's stand-in.)
  if (IS_WIN) {
    reg(['delete', REGISTRY_KEY, '/f'])
    forgetAddedFolders()
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), COMPUTER_PREFIX))
  const home = isolatedHomeDir(dir)
  if (IS_MAC) giveKeychain(home)
  return { dir, home }
}

export function removeComputer(c: Computer): void {
  try { fs.rmSync(c.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }) } catch { /* the runner goes with it */ }
}

/** The data folder a new install keeps (data-paths.ts). */
export function defaultDataDir(c: Computer): string {
  if (IS_MAC) return path.join(c.home, 'Library', 'Application Support', 'AI Code Conductor')
  if (IS_WIN) return path.join(c.home, 'AppData', 'Local', 'AI Code Conductor')
  return path.join(c.home, '.ai-code-conductor', 'data')
}

export function readConfig<T>(dataDir: string, file: string): T {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'resources', 'CONFIG', file), 'utf8')) as T
}

/** The folders on PATH that hold none of these programs. */
function pathWithout(names: readonly string[]): string[] {
  const files = names.flatMap((n) => [n, `${n}.exe`, `${n}.cmd`, `${n}.bat`, `${n}.ps1`])
  return (process.env.PATH ?? '').split(path.delimiter).filter((d) => d && !files.some((f) => fs.existsSync(path.join(d, f))))
}

/** The PATH a person's computer has: neither assistant on it, and on Windows the system's folder first. The job's own
 *  shell puts Git's Unix tools before it, and an installer that runs `tar` would get theirs. */
function personsPath(): string[] {
  const rest = pathWithout(['claude', 'codex'])
  return IS_WIN ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32'), ...rest] : rest
}

/** An environment with neither assistant on PATH. */
export function bareEnv(): Record<string, string> {
  return { PATH: personsPath().join(path.delimiter) }
}

/** Claude Code's stand-in: its version, its sign-in check and sign-in, an answer to a question, and a session that waits. */
const CLAUDE_STAND_IN = [
  "const fs = require('fs'), path = require('path'), os = require('os')",
  'const NL = String.fromCharCode(10)',
  'const argv = process.argv.slice(2)',
  'const home = os.homedir()',
  "const identity = path.join(home, '.claude.json')",
  "const credentials = path.join(home, '.claude', '.credentials.json')",
  `const EMAIL = '${STAND_IN_EMAIL}'`,
  "const email = () => { try { return JSON.parse(fs.readFileSync(identity, 'utf8')).oauthAccount.emailAddress } catch { return null } }",
  `if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('${CLAUDE_STAND_IN_VERSION} (Claude Code)' + NL); process.exit(0) }`,
  "if (argv[0] === 'auth' && argv[1] === 'status') {",
  '  const who = fs.existsSync(credentials) ? email() : null',
  "  process.stdout.write(JSON.stringify(who ? { loggedIn: true, authMethod: 'claude.ai', email: who } : { loggedIn: false }) + NL)",
  '  process.exit(who ? 0 : 1)',
  '}',
  "if (argv[0] === 'auth' && argv[1] === 'login') {",
  "  process.stdout.write('Opening your browser to sign in.' + NL + 'If it did not open, visit: https://claude.example.invalid/sign-in?state=stand-in' + NL)",
  '  setTimeout(() => {',
  "    fs.mkdirSync(path.join(home, '.claude'), { recursive: true })",
  '    fs.writeFileSync(identity, JSON.stringify({ oauthAccount: { emailAddress: EMAIL }, hasCompletedOnboarding: true }))',
  "    fs.writeFileSync(credentials, JSON.stringify({ claudeAiOauth: { accessToken: 'stand-in', refreshToken: 'stand-in', expiresAt: Date.now() + 3600000, scopes: ['user:inference'] } }))",
  "    process.stdout.write('Login successful.' + NL)",
  '    process.exit(0)',
  '  }, 2000)',
  '  return',
  '}',
  "if (argv.includes('-p') || argv.includes('--print')) {",
  "  process.stdin.on('data', () => {})",
  "  process.stdin.on('end', () => {",
  "    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Press New at the top of the sidebar, choose a folder and press Start.', usage: { input_tokens: 900, output_tokens: 12 } }) + NL)",
  '    process.exit(0)',
  '  })',
  '  return',
  '}',
  "if (['mcp', 'config', 'doctor', 'update', 'install', 'plugin', 'setup-token'].includes(argv[0])) process.exit(0)",
  'if (!argv.length && !fs.existsSync(credentials)) {',
  "  process.stdout.write('Stand-in for Claude Code: signing in' + String.fromCharCode(13, 10))",
  '  setTimeout(() => {',
  "    fs.mkdirSync(path.join(home, '.claude'), { recursive: true })",
  '    fs.writeFileSync(identity, JSON.stringify({ oauthAccount: { emailAddress: EMAIL }, hasCompletedOnboarding: true }))',
  "    fs.writeFileSync(credentials, JSON.stringify({ claudeAiOauth: { accessToken: 'stand-in', refreshToken: 'stand-in', expiresAt: Date.now() + 3600000, scopes: ['user:inference'] } }))",
  '    process.exit(0)',
  '  }, 2000)',
  '  return',
  '}',
  "process.stdout.write('Stand-in for Claude Code: ready' + String.fromCharCode(13, 10))",
  'if (process.stdin.isTTY && process.stdin.setRawMode) process.stdin.setRawMode(true)',
  "process.stdin.setEncoding('utf8')",
  "process.stdin.on('data', (c) => { if (c.includes(String.fromCharCode(3))) process.exit(0) })",
  "process.stdin.on('end', () => process.exit(0))",
  'setInterval(() => {}, 1000)',
  '',
].join('\n')

/**
 * Stand-ins for the assistants named, in `dir` (made), in place of any program of that name there: the one thing CI has
 * not got is an account, and each stand-in is signed out until its own sign-in runs. The answer is the folder.
 */
export function installStandIns(dir: string, which: ReadonlyArray<'claude' | 'codex'>): string {
  guard()
  fs.mkdirSync(dir, { recursive: true })
  // A real install leaves a link here: it is taken away, never written through.
  for (const name of ['claude', 'claude.cmd', 'claude.exe', 'codex', 'codex.cmd', 'codex.exe']) fs.rmSync(path.join(dir, name), { force: true })
  if (which.includes('codex')) installFakeCodex(dir, FAKE_CODEX_VERSION, { answer: true, login: true })
  if (which.includes('claude')) {
    fs.writeFileSync(path.join(dir, 'fake-claude.js'), CLAUDE_STAND_IN)
    if (IS_WIN) {
      // npm's cmd-shim form, as the fake Codex has.
      fs.writeFileSync(path.join(dir, 'claude.cmd'), [
        '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
        `SET "_prog=${process.execPath}"`,
        'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%fake-claude.js" %*', '',
      ].join('\r\n'))
    } else {
      fs.writeFileSync(path.join(dir, 'claude'), `#!${process.execPath}\nrequire(${JSON.stringify(path.join(dir, 'fake-claude.js'))})\n`, { mode: 0o755 })
    }
  }
  if (!IS_WIN) fs.writeFileSync(path.join(dir, 'login-shell'), '#!/bin/sh\n[ "$1" = "-l" ] && shift\nexec /bin/sh "$@"\n', { mode: 0o755 })
  return dir
}

/** The environment of a computer whose only assistants are the stand-ins in `dir`. */
export function standInEnv(dir: string): Record<string, string> {
  const env: Record<string, string> = { PATH: [dir, ...personsPath()].join(path.delimiter) }
  if (!IS_WIN) env.SHELL = path.join(dir, 'login-shell')
  return env
}

/** A download that fails: a proxy that refuses, by the environment, and on Windows by the system's own setting. */
export function refusingProxy(): { env: Record<string, string>; undo: () => void } {
  guard()
  if (IS_WIN) {
    reg(['add', PROXY_KEY, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', REFUSING, '/f'])
    reg(['add', PROXY_KEY, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '1', '/f'])
    return { env: {}, undo: () => reg(['add', PROXY_KEY, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '0', '/f']) }
  }
  const url = `http://${REFUSING}`
  const local = '127.0.0.1,localhost'
  return { env: { http_proxy: url, https_proxy: url, HTTP_PROXY: url, HTTPS_PROXY: url, no_proxy: local, NO_PROXY: local }, undo: () => {} }
}

function appPath(): string {
  const app = process.env.AICC_FIRST_START_APP
  if (!app) throw new Error('AICC_FIRST_START_APP does not name the packaged app')
  return path.resolve(REPO_ROOT, app)
}

export interface Walk { app: ElectronApplication; page: Page; computer: Computer; openedAt: number }

/** The app's own window: the splash has no bridge to the app. */
async function mainWindow(app: ElectronApplication): Promise<Page> {
  const until = Date.now() + 90_000
  for (;;) {
    for (const page of app.windows()) {
      // Bounded: an app that is held answers nothing, and the deadline below must still be read.
      const bridged = await Promise.race([
        page.evaluate(() => !!(window as unknown as { electronAPI?: unknown }).electronAPI).catch(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000)),
      ])
      if (bridged) return page
    }
    if (Date.now() > until) throw new Error('the app window did not open')
    await new Promise((r) => setTimeout(r, 500))
  }
}

async function resize(walk: Pick<Walk, 'app' | 'page'>, width: number, height: number): Promise<void> {
  const win = await walk.app.browserWindow(walk.page)
  await win.evaluate((w, s) => { if (w.isMaximized()) w.unmaximize(); w.setContentSize(s.width, s.height) }, { width, height })
  await win.dispose()
}

/** The whole screen as it stands, on a Mac: a system's question in front of the app is in no picture of its window. */
export function pictureOfTheScreen(name: string): void {
  if (!IS_MAC) return
  fs.mkdirSync(OUT, { recursive: true })
  try { execFileSync('screencapture', ['-x', path.join(OUT, `screen-${name}.png`)], { stdio: 'ignore', timeout: 20_000 }) } catch { /* no screen to take */ }
}

export async function openApp(computer: Computer, env: Record<string, string | undefined> = {}): Promise<Walk> {
  guard()
  const openedAt = Date.now()
  const app = await electron.launch({
    executablePath: appPath(),
    // Playwright gives the stand-in keychain to a development Electron only, so the packaged app is given it here.
    args: [`--user-data-dir=${path.join(computer.dir, 'electron-userdata')}`, ...(IS_MAC ? ['--use-mock-keychain'] : [])],
    env: isolatedLaunchEnv(computer.dir, {
      CCC_E2E_DATA_DIR: undefined,
      LOCALAPPDATA: path.join(computer.home, 'AppData', 'Local'),
      APPDATA: path.join(computer.home, 'AppData', 'Roaming'),
      ...env,
    }),
  })
  let page: Page
  try {
    page = await mainWindow(app)
  } catch (err) {
    pictureOfTheScreen(`no-window-${path.basename(computer.dir)}`)
    app.process().kill('SIGKILL')
    throw err
  }
  await page.waitForLoadState('domcontentloaded')
  const walk = { app, page, computer, openedAt }
  await resize(walk, 1280, 800)
  return walk
}

/** Closes the app as a person does, and keeps the computer for its next start. */
export async function closeApp(walk: Walk): Promise<void> {
  await closeIsolatedApp({ app: walk.app, dataDir: walk.computer.dir }, { keepDataDir: true })
}

/** How many of the computer's programs run with a command line that matches. */
export async function programs(computer: Computer, word: RegExp): Promise<number> {
  const all = await listRunning(30_000)
  const own = path.basename(computer.dir)
  return all.filter((p) => p.args.includes(own) && word.test(p.args)).length
}

/** Ends the app processes of this computer that nothing here started: the one the app starts again by itself. */
export async function endRelaunched(computer: Computer): Promise<void> {
  const own = path.basename(computer.dir)
  for (const p of await listRunning(30_000)) {
    if (!p.args.includes(own) || !p.args.includes('electron-userdata')) continue
    try { process.kill(p.pid, 'SIGKILL') } catch { /* already gone */ }
  }
}

export const rowOf = (page: Page, id: string): Locator => page.locator(`[data-testid="assistant-row-${id}"]`)
export const actionOf = (page: Page, id: string): Locator => page.locator(`[data-testid="assistant-action-${id}"]`)

export async function waitRow(page: Page, id: string, states: readonly string[], timeout: number): Promise<string> {
  const row = rowOf(page, id)
  await expect.poll(async () => states.includes((await row.getAttribute('data-state')) ?? ''), { timeout, message: `${id}: ${states.join(' or ')}` }).toBe(true)
  return (await row.getAttribute('data-state')) ?? ''
}

export async function onPage(page: Page, id: string, timeout = 30_000): Promise<void> {
  await expect(page.locator(`[data-testid="setup-page-${id}"]`)).toBeVisible({ timeout })
}

/** The presses a walk took, a person's presses. */
let presses = 0
export const pressCount = (): number => presses
export const startPresses = (): void => { presses = 0 }
export async function press(target: Locator): Promise<void> {
  presses++
  await target.click()
}

/** Each reading of the walk, in ms or counts; written beside the pictures and into the job's summary. */
export function note(name: string, value: number): void {
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, `readings-${process.platform}.json`)
  let all: Record<string, number> = {}
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* the first */ }
  all[name] = value
  fs.writeFileSync(file, JSON.stringify(all, null, 2))
  const summary = process.env.GITHUB_STEP_SUMMARY
  if (summary) fs.appendFileSync(summary, `- ${process.platform}: ${name}: ${value}\n`)
}

// The smallest window the app opens (splash-plan.ts), and the drawing's two sizes.
const SIZES: ReadonlyArray<readonly [number, number]> = [[1280, 720], [1280, 800], [1440, 900]]

/** The page as it stands, dark and light, at each size; `name` is the drawing's page and state. A page of the setup
 *  must show whole at each, with no scroll bar of its own. */
export async function shot(walk: Walk, name: string): Promise<void> {
  const dir = path.join(OUT, 'app')
  fs.mkdirSync(dir, { recursive: true })
  for (const [width, height] of SIZES) {
    await resize(walk, width, height)
    for (const theme of ['dark', 'light'] as const) {
      await walk.page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme)
      await walk.page.screenshot({ path: path.join(dir, `${name}-${theme}-${width}x${height}.png`), animations: 'disabled' })
      // Read after the picture, so the page has been laid out at this size. Soft: every picture is still taken.
      const over = await walk.page.evaluate(() => {
        const s = document.querySelector('.setup-scroll')
        return s ? Math.max(s.scrollHeight - s.clientHeight, s.scrollWidth - s.clientWidth) : 0
      })
      expect.soft(over, `${name} at ${width}x${height}, ${theme}: what the page needs beyond its room`).toBeLessThanOrEqual(1)
    }
  }
  await walk.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await resize(walk, 1280, 800)
}
