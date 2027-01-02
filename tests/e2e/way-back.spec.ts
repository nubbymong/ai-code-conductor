/**
 * The way back (public issue 967; WP1.31 in tests/wp1/traceability.json): from
 * the new version to the last stable one, and on to 2.1.0, a person can still
 * use their Claude accounts.
 *
 * Installed builds on a GitHub-hosted runner, started as a user starts them and
 * driven through the main process's inspector. The chain: 2.1.2 installed and
 * used, the new version over it, back to 2.1.2, the new one again, back to
 * 2.1.0, the new one again. Everything in it is made up: two Claude accounts
 * under example.invalid (the computer's own sign-in, and a second one 2.1.2
 * makes itself), their sign-in files with invented tokens, a local config on
 * each, one config for a documentation address, a command button and a saved
 * conversation. The assistant is a stand-in named claude (helpers/way-back-
 * claude.cjs). At every step each reading is written down before it is judged,
 * and one fault does not stop the next reading. readings.json also says what a
 * record of the run needs: the version, the build it came from where it was
 * one, the commit of the check, the runner's image and the start and end time.
 *
 * Started by .github/workflows/way-back.yml; it does nothing anywhere else.
 */
import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { attachApp, alive, endTree, mainProcessesOf, processes, under, type Proc, type RunningApp } from './helpers/running-app'
import { appMains, catchesSigUsr1, endUnixTree, unixProcesses } from './helpers/running-app-posix'
import { appLog } from './helpers/kept-sessions'
import { logTroubles } from './helpers/update-unix-judges'
import * as J from './helpers/way-back-judges'
import { ALLOWED_LOG, EXPLAINED, KEPT_COPIES, SAME_VALUES } from './helpers/way-back-explained'
import { emptyGitHubConfig } from '../../src/shared/github-constants'

const { scrubTokens } = require('../../scripts/ci/way-back.cjs') as { scrubTokens: (dir: string) => string[] }

const HOSTED = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
const PACKAGES = process.env.WAY_PACKAGES ?? ''
const OUT = process.env.WAY_OUT ?? path.resolve(__dirname, '../../test-results/way-back')
const LEG = process.env.WAY_LEG ?? process.platform
const OS = process.platform as J.Os
const WIN = OS === 'win32'
const MAC = OS === 'darwin'

const HOME = os.homedir()
/** Where an installed build of each of the three versions keeps its data (src/main/data-paths.ts). */
const DATA = WIN ? path.join(process.env.LOCALAPPDATA ?? '', 'AI Code Conductor')
  : MAC ? path.join(HOME, 'Library', 'Application Support', 'AI Code Conductor')
    : path.join(HOME, '.ai-code-conductor', 'data')
const RESOURCES = path.join(DATA, 'resources')
const CONFIG = path.join(RESOURCES, 'CONFIG')
const PROFILES = path.join(RESOURCES, 'account-profiles')
const WORK = path.join(HOME, 'way-back')
const FOLDERS = { first: path.join(WORK, 'alpha'), second: path.join(WORK, 'beta'), made: path.join(WORK, 'gamma'), notes: path.join(WORK, 'notes') }
const STANDIN = path.join(WORK, 'bin')
const EMAILS = { first: 'first@example.invalid', second: 'second@example.invalid' } as const
const TOKENS = J.TOKENS
const ALL_TOKENS = Object.values(J.TOKENS).flatMap((t) => [t.access, t.refresh])
const EXPIRES = Date.UTC(2099, 0, 1)
const CONFIGS = { first: { id: 'cfg-way-first', label: 'Alpha work' }, second: { id: 'cfg-way-second', label: 'Beta work' } } as const
const MADE = { configLabel: 'Gamma made here', commandLabel: 'Say made here', commandText: 'echo made in the new version' } as const
const SEEDED_BUTTON = 'List the notes'
const LABELS = { config: MADE.configLabel, command: MADE.commandLabel, seeded: SEEDED_BUTTON }
/** No way out for what honours a proxy; the workflow also points the providers' names at this computer. */
const QUIET: Record<string, string> = {
  HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost',
  DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1',
}
const APPIMAGE = /^AI-?Code-?Conductor.*\.AppImage$/i
const BUNDLE = /^AI (Code|Dev) Conductor\.app$/
const EXE = /^AI (Code|Dev) Conductor\.exe$/i

interface Package { version: string; file: string; sha256: string; source: string; build?: { run: string; commit: string; branch: string } }
type Packages = Record<J.Which, Package>

/* ---------- the record ---------- */

const faults: string[] = []
const notes: string[] = []
const rows: J.Row[] = []
const readings: Record<string, unknown> = {}
let complete = false
let newVersion = ''
const startedAt = Date.now()
const at = () => Math.round((Date.now() - startedAt) / 1000)
/** What a record of the run needs beside its readings. */
const runRecord = {
  check: { commit: process.env.GITHUB_SHA ?? '', ref: process.env.GITHUB_REF_NAME ?? '', run: process.env.GITHUB_RUN_ID ?? '', attempt: process.env.GITHUB_RUN_ATTEMPT ?? '' },
  runner: { image: process.env.ImageOS ?? '', version: process.env.ImageVersion ?? '', system: `${os.type()} ${os.release()} ${os.arch()}` },
  build: null as Package['build'] | null,
  startedAt: new Date(startedAt).toISOString(),
  endedAt: null as string | null,
}

function save(): void {
  fs.mkdirSync(OUT, { recursive: true })
  let text = JSON.stringify({ new: newVersion, leg: LEG, complete, record: runRecord, rows, table: J.summaryTable(rows), faults, notes, readings }, null, 2)
  // This file is written after each reading: it never holds a token. One that a reading held is a fault at the end.
  for (const token of ALL_TOKENS) text = text.split(token).join('(an invented token)')
  fs.writeFileSync(path.join(OUT, 'readings.json'), text)
}
function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[way-back ${at()}s] ${key} ${(JSON.stringify(value) ?? '').slice(0, 3000)}`)
  save()
}
function fault(step: string, lines: readonly string[]): void {
  for (const line of lines) {
    faults.push(`${step}: ${line}`)
    console.log(`[way-back ${at()}s] FAULT ${step}: ${line}`)
  }
  save()
}
function note(line: string): void {
  notes.push(line)
  console.log(`[way-back ${at()}s] NOTE ${line}`)
  save()
}
/** One reading: one that cannot be taken is a fault of its own, and the next one is taken. */
async function reading<T>(step: string, what: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (e) {
    fault(step, [`${what} was not read: ${(e as Error).message.split('\n')[0].slice(0, 400)}`])
    return null
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
async function until<T>(what: string, ms: number, get: () => T | null | undefined | false | Promise<T | null | undefined | false>, every = 500): Promise<T> {
  const end = Date.now() + ms
  let last = ''
  for (;;) {
    try {
      const v = await get()
      if (v) return v
    } catch (e) {
      last = (e as Error).message.slice(0, 300)
    }
    if (Date.now() > end) throw new Error(`waited ${Math.round(ms / 1000)} s for ${what}${last ? ` (last: ${last})` : ''}`)
    await sleep(every)
  }
}

const writeJson = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2))
}
const bytesOf = (file: string): Buffer | null => { try { return fs.readFileSync(file) } catch { return null } }
const jsonOf = <T>(file: string): T | null => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T } catch { return null } }

/* ---------- the made-up data ---------- */

const sshConfig = () => ({
  id: 'cfg-way-ssh', label: 'Documentation host', workingDirectory: '~', color: '#a6e3a1', sessionType: 'ssh', provider: 'claude', claudeOptions: {},
  sshConfig: { host: '192.0.2.10', port: 22, username: 'example', remotePath: '/srv/example', detachable: false },
})
const localConfig = (role: 'first' | 'second', profileId?: string) => ({
  ...CONFIGS[role], workingDirectory: FOLDERS[role], color: role === 'first' ? '#89b4fa' : '#f9e2af',
  sessionType: 'local', provider: 'claude', claudeOptions: {}, ...(profileId ? { profileId } : {}),
})

const signInFile = (role: 'first' | 'second') => ({
  claudeAiOauth: { accessToken: TOKENS[role].access, refreshToken: TOKENS[role].refresh, expiresAt: EXPIRES, scopes: ['user:inference', 'user:profile'], subscriptionType: 'max' },
})
const claudeJson = (role: 'first' | 'second') => ({
  hasCompletedOnboarding: true,
  oauthAccount: { emailAddress: EMAILS[role], accountUuid: `00000000-0000-4000-8000-00000000000${role === 'first' ? 1 : 2}`, organizationUuid: `00000000-0000-4000-9000-00000000000${role === 'first' ? 1 : 2}`, organizationName: 'Example' },
})

const transcriptFile = () => path.join(HOME, '.claude', 'projects', FOLDERS.notes.replace(/[^A-Za-z0-9]/g, '-'), '00000000-0000-4000-a000-000000000001.jsonl')

/** The folder and pointer an installed build reads to find its data: what its own setup page writes. */
function recordFolders(): void {
  if (WIN) {
    const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
    for (const [name, value] of [['DataDirectory', DATA], ['ResourcesDirectory', RESOURCES]]) {
      const r = spawnSync(reg, ['add', 'HKCU\\Software\\AI Code Conductor', '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], { windowsHide: true, timeout: 30_000, encoding: 'utf8' })
      if (r.status !== 0) throw new Error(`the data folder could not be recorded: ${r.stderr}`)
    }
  } else {
    writeJson(path.join(HOME, '.ai-code-conductor', 'platform-config.json'), { DataDirectory: DATA, ResourcesDirectory: RESOURCES })
  }
}

/** What a person with 2.1.2 has before the chain starts, written before it runs for the first time. */
function seed(): void {
  for (const dir of Object.values(FOLDERS)) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(FOLDERS.notes, 'notes.txt'), 'made up\n')
  for (const sub of ['CONFIG', 'insights', 'screenshots', 'skills', 'scripts', 'status']) fs.mkdirSync(path.join(RESOURCES, sub), { recursive: true })
  const fixture = path.resolve(__dirname, '../fixtures/upgrade/stable-2.1.2')
  writeJson(path.join(CONFIG, 'app-meta.json'), jsonOf(path.join(fixture, 'app-meta.json')))
  // The fixture's settings, with the terminal drawn in the page (so its words can be read) and the one question an
  // update asks about another assistant answered: not turned on. 2.1.2 saves that answer as both values together.
  writeJson(path.join(CONFIG, 'settings.json'), {
    ...jsonOf<Record<string, unknown>>(path.join(fixture, 'settings.json')), localMachineName: 'example-pc',
    codexAnswered: true, codexEnabled: false, terminal: { gpuRendering: false }, gpuDefaultOnMigrated: true,
  })
  writeJson(path.join(CONFIG, 'github-config.json'), { ...emptyGitHubConfig(), seenOnboardingVersion: '2.1.2' })
  writeJson(path.join(CONFIG, 'configs.json'), [localConfig('first'), sshConfig()])
  writeJson(path.join(CONFIG, 'commands.json'), [{ id: 'cmd-way-seeded', label: SEEDED_BUTTON, prompt: 'List the notes in this folder.', scope: 'global', kind: 'prompt', target: 'claude', color: '#89b4fa', order: 0 }])
  writeJson(path.join(HOME, '.claude.json'), claudeJson('first'))
  writeJson(path.join(HOME, '.claude', '.credentials.json'), signInFile('first'))
  const said = (role: string, text: string, n: number) => JSON.stringify({ type: role, uuid: `00000000-0000-4000-b000-00000000000${n}`, sessionId: '00000000-0000-4000-a000-000000000001', cwd: FOLDERS.notes, timestamp: '2026-01-01T10:00:00.000Z', message: { role, content: text } })
  fs.mkdirSync(path.dirname(transcriptFile()), { recursive: true })
  fs.writeFileSync(transcriptFile(), `${said('user', 'A made-up question.', 1)}\n${said('assistant', 'A made-up answer.', 2)}\n`)
  recordFolders()
}

/** The stand-in under the name claude, in a folder of its own, and on the PATH of a login shell. */
function placeStandIn(): void {
  fs.mkdirSync(STANDIN, { recursive: true })
  fs.copyFileSync(path.resolve(__dirname, 'helpers/way-back-claude.cjs'), path.join(STANDIN, 'way-back-claude.cjs'))
  if (WIN) {
    fs.writeFileSync(path.join(STANDIN, 'claude.cmd'), `@echo off\r\n"${process.execPath}" "%~dp0way-back-claude.cjs" %*\r\n`)
    return
  }
  fs.writeFileSync(path.join(STANDIN, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(STANDIN, 'way-back-claude.cjs')}" "$@"\n`)
  fs.chmodSync(path.join(STANDIN, 'claude'), 0o755)
  const text = `\n# way-back check, a throwaway runner\nexport PATH="${STANDIN}:$PATH"\n`
  const bash = ['.bash_profile', '.bash_login', '.profile'].map((n) => path.join(HOME, n)).find((f) => fs.existsSync(f)) ?? path.join(HOME, '.profile')
  for (const file of [path.join(HOME, '.zprofile'), bash]) fs.appendFileSync(file, text)
}

const startsRecorded = (): J.Start[] => (bytesOf(path.join(STANDIN, 'record.jsonl'))?.toString('utf8') ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l) as J.Start)
const sameFolder = (a: string, b: string): boolean => (OS === 'linux' ? path.resolve(a) === path.resolve(b) : path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase())

/* ---------- installing ---------- */

interface Installed { place: string; state: J.InstallState | null; programs: string[] }

const winState = (installer: string): J.InstallState => {
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return JSON.parse(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.resolve(__dirname, 'helpers/way-back-install.ps1'), '-Installer', installer], { encoding: 'utf8', timeout: 120_000, windowsHide: true }).trim()) as J.InstallState
}

/** The app's own processes: main, windows and helpers of the installed program. */
async function appProcesses(): Promise<Proc[]> {
  if (WIN) {
    const programs = path.join(process.env.LOCALAPPDATA ?? '', 'Programs').toLowerCase()
    return (await processes()).filter((p) => p.exe.toLowerCase().startsWith(programs) && /conductor/i.test(p.exe))
  }
  return (await unixProcesses()).filter((p) => (MAC ? /^\/Applications\/[^/]*Conductor[^/]*\.app\//.test(p.cmd) : p.exe.startsWith('/tmp/.mount_')))
}

/** The sessions' stand-ins that are still running. */
async function standInProcesses(): Promise<Proc[]> {
  const all = WIN ? await processes() : await unixProcesses()
  return all.filter((p) => /way-back-claude\.cjs/.test(p.cmd))
}

async function endProcesses(list: readonly Proc[]): Promise<void> {
  for (const p of list) {
    if (!alive(p.pid)) continue
    if (WIN) endTree(p.pid)
    else await endUnixTree(p.pid)
  }
}

/** Install one version as a user of that system does, over whatever is there. */
async function install(step: string, pkg: Package): Promise<Installed> {
  if (WIN) {
    // The installer, silently, for this user.
    const r = spawnSync(pkg.file, ['/S', '/currentuser'], { stdio: 'inherit', timeout: 10 * 60_000, windowsHide: true })
    record(`${step}-installer`, { version: pkg.version, exit: r.status, error: r.error?.message ?? null })
    if (r.status !== 0) fault(step, [`install: the installer of ${pkg.version} ended with ${r.status ?? r.error?.message}`])
    await sleep(8_000)
    const started = await appProcesses()
    if (started.length) {
      record(`${step}-running-after-the-installer`, started.map((p) => p.exe))
      await endProcesses(started)
    }
    const state = winState(pkg.file)
    const found = state.folders.flatMap((f) => f.exes.filter((x) => EXE.test(x)).map((x) => path.join(f.path, x)))
    const linked = state.links.map((l) => l.target).filter((t) => found.some((f) => sameFolder(f, t)))
    return { place: linked[0] ?? found[0] ?? '', state, programs: found }
  }
  if (MAC) {
    // The app dragged into Applications, the one that was there taken out of it.
    const volume = fs.mkdtempSync(path.join(os.tmpdir(), 'way-back-volume-'))
    execFileSync('hdiutil', ['attach', pkg.file, '-nobrowse', '-mountpoint', volume], { timeout: 300_000 })
    let bundle = ''
    try {
      bundle = fs.readdirSync(volume).find((n) => n.endsWith('.app')) ?? ''
      if (!bundle) throw new Error('the disk image holds no app')
      const before = fs.readdirSync('/Applications').filter((n) => BUNDLE.test(n))
      record(`${step}-replaces`, { before, with: bundle })
      for (const n of before) fs.rmSync(path.join('/Applications', n), { recursive: true, force: true })
      execFileSync('ditto', [path.join(volume, bundle), path.join('/Applications', bundle)], { timeout: 300_000 })
    } finally {
      execFileSync('hdiutil', ['detach', volume], { timeout: 120_000 })
    }
    return { place: path.join('/Applications', bundle), state: null, programs: fs.readdirSync('/Applications').filter((n) => BUNDLE.test(n)).map((n) => path.join('/Applications', n)) }
  }
  // Linux: the AppImage file replaced.
  const dir = path.join(HOME, 'Applications')
  fs.mkdirSync(dir, { recursive: true })
  for (const n of fs.readdirSync(dir).filter((f) => APPIMAGE.test(f))) fs.rmSync(path.join(dir, n))
  const to = path.join(dir, path.basename(pkg.file))
  fs.copyFileSync(pkg.file, to)
  fs.chmodSync(to, 0o755)
  return { place: to, state: null, programs: fs.readdirSync(dir).filter((f) => APPIMAGE.test(f)).map((f) => path.join(dir, f)) }
}

/* ---------- starting, the window, quitting ---------- */

interface Started { app: RunningApp; pid: number; step: string }

/** The environment the app is started with: this one, the stand-in first on the PATH, no way out, no token. */
function appEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || /^(path|gh_token|github_token|ccc_e2e_data_dir|claude_config_dir)$/i.test(k) || /^(ANTHROPIC_|OPENAI_|CODEX_|WAY_)/i.test(k)) continue
    env[k] = v
  }
  env[WIN ? 'Path' : 'PATH'] = [STANDIN, process.env.PATH ?? process.env.Path ?? ''].join(path.delimiter)
  return Object.assign(env, QUIET)
}

const isMain = async (place: string): Promise<number | null> => {
  if (WIN) return mainProcessesOf(await processes(), place)[0]?.pid ?? null
  const all = await unixProcesses()
  return appMains(all, (p) => (MAC ? p.cmd.startsWith(`${place}/Contents/MacOS/`) : p.exe.startsWith('/tmp/.mount_')))[0]?.pid ?? null
}

/** Start the installed program as a user does and attach to its window. */
async function startApp(step: string, place: string): Promise<Started> {
  let pid = 0
  if (WIN) {
    const child = spawn(place, [], { env: appEnv(), cwd: path.dirname(place), stdio: 'ignore' })
    child.on('error', (e) => note(`${step}: the program did not start: ${e.message}`))
    pid = child.pid ?? 0
  } else if (MAC) {
    execFileSync('/usr/bin/open', [...Object.entries(QUIET).flatMap(([k, v]) => ['--env', `${k}=${v}`]), place], { timeout: 60_000 })
    pid = await until('the program to run', 60_000, () => isMain(place), 2_000)
  } else {
    const out = fs.openSync(path.join(OUT, 'app-output.log'), 'a')
    spawn(place, [], { env: appEnv(), cwd: HOME, detached: true, stdio: ['ignore', out, out] }).unref()
    fs.closeSync(out)
    pid = await until('the program to run', 60_000, () => isMain(place), 2_000)
  }
  await until('the window process of the app', 120_000, async () => under(WIN ? await processes() : await unixProcesses(), pid).some((p) => /--type=renderer/.test(p.cmd)), 3_000)
  if (OS === 'linux') await until('the app to handle the signal that opens its inspector', 30_000, () => catchesSigUsr1(fs.readFileSync(`/proc/${pid}/status`, 'utf8')))
  await sleep(3_000)
  const app = await attachApp(pid)
  await until('the window to answer', 90_000, () => app.page(() => document.body.childElementCount > 0, null))
  return { app, pid, step }
}

const running = async (s: Started): Promise<J.Running> => ({
  version: await s.app.main<string>("process.mainModule.require('electron').app.getVersion()"),
  place: await s.app.main<string>(OS === 'linux' ? 'process.env.APPIMAGE || process.execPath' : MAC ? "process.execPath.split('/Contents/')[0]" : 'process.execPath'),
})

/** Click the first element shown that `selector` names; with `text`, one whose words hold it. */
const click = (s: Started, selector: string, text?: string): Promise<boolean> => s.app.page(([sel, words]: [string, string | null]) => {
  const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.checkVisibility({ visibilityProperty: true }) && (words === null || (e.textContent ?? '').includes(words)))
  if (!el) return false
  el.click()
  return true
}, [selector, text ?? null] as [string, string | null])

const must = async (what: string, ms: number, s: Started, selector: string, text?: string): Promise<void> => { await until(what, ms, () => click(s, selector, text)) }

const fill = (s: Started, selector: string, value: string): Promise<boolean> => s.app.page(([sel, v]: [string, string]) => {
  const el = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(sel)].find((e) => e.checkVisibility({ visibilityProperty: true }))
  if (!el) return false
  el.focus()
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}, [selector, value] as [string, string])

const bodyText = (s: Started): Promise<string> => s.app.page(() => [
  (document.body.innerText ?? '').slice(0, 4000),
  ...[...document.querySelectorAll('.xterm-rows')].map((r) => [...r.children].map((c) => (c.textContent ?? '').replace(/\u00a0/g, ' ').trimEnd()).filter(Boolean).join(' ')),
].join('\n'), null)

async function picture(s: Started, name: string): Promise<void> {
  try {
    await s.app.screenshot(path.join(OUT, `${s.step}-${name}.png`))
  } catch (e) {
    note(`${s.step}: no picture ${name} (${(e as Error).message.slice(0, 200)})`)
  }
}

/** Press through the pages a version shows at its start, by their own buttons, until the saved list can be pressed. */
async function reachWorkbench(s: Started): Promise<void> {
  const pressed: string[] = []
  let quiet = 0
  const end = Date.now() + 180_000
  while (Date.now() < end && quiet < 6) {
    const seen = await s.app.page(() => {
      if (document.querySelector('[data-testid="restoring-overlay"]')) return { pressed: '', ready: false }
      const shown = (e: Element) => (e as HTMLElement).checkVisibility({ visibilityProperty: true })
      const words = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => shown(b) && !b.disabled)
      // A way past a page before the way through it: nothing is set up that the person did not have.
      const pick = buttons.find((b) => /^(Skip for now|Not now|Later|Maybe later|Skip to the app|Skip|Continue anyway)( →)?$/.test(words(b)))
        ?? buttons.find((b) => b.dataset.testid === 'setup-next' || b.dataset.testid === 'look-main')
        ?? buttons.find((b) => (b.classList.contains('cta') ? /^(Set it up|Let's go|Continue|Next|Done|Finish)\b/.test(words(b)) : /^(Continue|Got it|Done)$/.test(words(b))))
        // A page that will not go on until something is connected is turned off, as a person without it does.
        ?? (document.querySelector('button.cta:disabled') ? buttons.find((b) => words(b) === 'Off') : undefined)
      if (pick) { const said = words(pick); pick.click(); return { pressed: said, ready: false } }
      const saved = document.querySelector<HTMLElement>('[data-testid="panel-tab-saved"]')
      if (!saved || !shown(saved)) return { pressed: '', ready: false }
      const box = saved.getBoundingClientRect()
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return { pressed: '', ready: !!top && (saved === top || saved.contains(top)) }
    }, null).catch(() => ({ pressed: '', ready: false }))
    if (seen.pressed) pressed.push(seen.pressed)
    quiet = seen.ready ? quiet + 1 : 0
    await sleep(1_000)
  }
  record(`${s.step}-pages`, pressed)
  if (quiet < 6) {
    await picture(s, 'stuck')
    throw new Error(`the main window was not reached; on screen: ${(await bodyText(s)).replace(/\s+/g, ' ').slice(0, 600)}`)
  }
}

interface Quit { clean: boolean; seconds: number; left: string[] }

/** Quit as a user does: the app's quit, and Close sessions where it asks. */
async function quit(s: Started): Promise<Quit> {
  const from = Date.now()
  await s.app.main("(setTimeout(() => process.mainModule.require('electron').app.quit(), 300), true)")
  for (let i = 0; i < 12; i++) {
    await sleep(500)
    if (await click(s, '[data-testid="close-dialog-discard"]').catch(() => false)) break
  }
  s.app.detach()
  let clean = true
  await until('the app to end', 60_000, () => !alive(s.pid)).catch(() => { clean = false })
  await until('its other processes and its sessions to end', 45_000, async () => (await appProcesses()).length === 0 && (await standInProcesses()).length === 0, 3_000).catch(() => { clean = false })
  const left = [...await appProcesses(), ...await standInProcesses()]
  const out = { clean, seconds: Math.round((Date.now() - from) / 1000), left: left.map((p) => `${p.name}: ${p.cmd.split(' ').filter((a) => a.startsWith('--')).slice(0, 3).join(' ')}`) }
  await endProcesses(left)
  return out
}

/* ---------- the readings in the window ---------- */

interface Ids { first: string; second: string }

interface AccountsRead { profiles: J.Profile[] | null; auth: J.AuthInfo[] | null; rows: J.AccountRowRead[] | null; whole: unknown; reviewer: string | null; oneAccount: string | null }

async function readAccounts(s: Started, which: J.Which, ids: Ids): Promise<AccountsRead> {
  const roles = ['first', 'second'] as const
  if (which === 'new') {
    await must('the Accounts button', 30_000, s, '[data-tour="nav-accounts"]')
    await until('the accounts page', 30_000, () => s.app.page(() => document.querySelectorAll('[data-testid="accounts-row"]').length > 0, null))
  } else {
    await must('the Settings button', 30_000, s, '[data-tour="nav-settings"]')
    await must('the Accounts tab', 30_000, s, 'button', 'Accounts')
    await until('the account rows', 30_000, () => s.app.page((id: string) => !!document.querySelector(`[data-testid="profile-row-${id}"]`), ids.first))
    await until('the sign-in lines', 40_000, () => s.app.page(() => (document.body.innerText.match(/Code session/g) ?? []).length >= 2, null)).catch(() => note(`${s.step}: a row shows no Code session line`))
  }
  // The page's own reads of each account (the address, the sign-in) come after it is drawn.
  await sleep(10_000)
  await picture(s, 'accounts')
  // 2.1.2 says which account code reviews use; on a Mac both older versions say they have one Claude account.
  const reviewer = which === 'old'
    ? await reading(s.step, 'the line about code reviews', () => s.app.page(() => (document.querySelector<HTMLElement>('[data-testid="reviewer-line-claude"]')?.innerText ?? '').split('\n')[0].trim(), null))
    : null
  const oneAccount = MAC && which !== 'new'
    ? await reading(s.step, 'what the page says about accounts on a Mac', () => s.app.page(() => (document.body.innerText ?? '').split('\n').find((l) => l.includes('Multiple accounts are not available'))?.trim() ?? '', null))
    : null
  // The older versions' rows are tall: the second account is below the first screen.
  if (which !== 'new') {
    await s.app.page((id: string) => (document.querySelector(`[data-testid="profile-row-${id}"]`)?.scrollIntoView({ block: 'start' }), true), ids.second)
    await sleep(1_000)
    await picture(s, 'accounts-second')
  }
  const profiles = await reading(s.step, 'the app\'s list of accounts', () => s.app.page(async () => {
    const got = await (window as unknown as { electronAPI: { accountProfiles: { list(): Promise<unknown> } } }).electronAPI.accountProfiles.list()
    return (Array.isArray(got) ? got : (got as { profiles: unknown[] }).profiles).map((p) => {
      const x = p as { id: string; name: string; accountEmail: string; isPrimary?: boolean }
      return { id: x.id, name: x.name, accountEmail: x.accountEmail, isPrimary: x.isPrimary }
    })
  }, null))
  const auth = await reading(s.step, 'the app\'s reading of the sign-ins', () => s.app.page(async () => {
    const got = await (window as unknown as { electronAPI: { accountProfiles: { authInfo(): Promise<Array<Record<string, unknown>>> } } }).electronAPI.accountProfiles.authInfo()
    // Only what is judged: never a token.
    return got.map((a) => ({ profileId: a.profileId, accountEmail: a.accountEmail, oauthEmail: a.oauthEmail, credentialsMissing: a.credentialsMissing, hasRefreshToken: a.hasRefreshToken, expiresAt: a.expiresAt, identityMismatch: a.identityMismatch, duplicateOfProfileIds: a.duplicateOfProfileIds }) as never)
  }, null)) as J.AuthInfo[] | null
  const whole: Record<string, unknown> = {}
  const seen = await reading(s.step, 'the accounts page', async () => {
    const out: J.AccountRowRead[] = []
    for (const role of roles) {
      const row = which === 'new'
        ? await s.app.page(([id, email]: [string, string]) => {
          const cards = [...document.querySelectorAll<HTMLElement>('[data-testid="accounts-row"]')]
          const card = cards.find((c) => (c.dataset.accountKey ?? '').includes(id)) ?? cards.find((c) => c.innerText.includes(email))
          if (!card) return { signIn: '', words: '', hovers: [] as string[] }
          const cell = card.querySelector<HTMLElement>('[data-testid="accounts-card-sign-in"]')
          // The cell shows a dot; its words are the version's own hover, "Sign-in: ...".
          return { signIn: (cell?.getAttribute('title') || cell?.innerText || '').replace(/\s+/g, ' ').trim(), words: card.innerText.replace(/\s+/g, ' ').trim(), hovers: [...card.querySelectorAll('[title]')].map((e) => e.getAttribute('title') ?? '') }
        }, [ids[role], EMAILS[role]] as [string, string])
        : await s.app.page((id: string) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="profile-row-${id}"]`)
          if (!el) return { signIn: '', words: '', hovers: [] as string[] }
          const text = el.innerText
          const web = text.indexOf('claude.ai web session')
          return {
            signIn: (text.split('\n').find((l) => l.includes('Code session')) ?? '').trim(),
            words: (web < 0 ? text : text.slice(0, web)).replace(/\s+/g, ' ').trim(),
            hovers: [...el.querySelectorAll('[title]')].map((e) => e.getAttribute('title') ?? ''),
          }
        }, ids[role])
      whole[role] = row
      out.push({ role, signIn: row.signIn, words: row.words })
    }
    return out
  })
  // What a version says about the list of accounts itself, kept for the record.
  const notice = await s.app.page(() => (document.body.innerText ?? '').split('\n').find((l) => l.includes('The account list is not available'))?.trim() ?? '', null).catch(() => '')
  if (notice) note(`${s.step}: the accounts page also says: ${notice}`)
  await reading(s.step, 'the way back to the saved list', () => must('the Saved tab', 20_000, s, '[data-testid="panel-tab-saved"]'))
  return { profiles: profiles as J.Profile[] | null, auth, rows: seen, whole, reviewer, oneAccount }
}

async function startConfig(s: Started, which: J.Which, role: 'first' | 'second'): Promise<J.StartRead> {
  const since = Date.now()
  const label = CONFIGS[role].label
  const mine = () => startsRecorded().filter((x) => x.kind === 'session' && x.at >= since && sameFolder(x.cwd, FOLDERS[role]))
  await must('the Saved tab', 20_000, s, '[data-testid="panel-tab-saved"]')
  if (which === 'new') {
    await must(`the row of ${label}`, 30_000, s, '[data-testid="config-row"]', label)
  } else {
    await until(`the Launch button of ${label}`, 30_000, () => s.app.page((name: string) => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-testid="config-row"]')].find((r) => (r.textContent ?? '').includes(name))
      const launch = row?.querySelector<HTMLButtonElement>('button[title="Launch"]')
      if (!launch) return false
      launch.click()
      return true
    }, label))
  }
  let chosen = ''
  const shown = () => s.app.page(() => {
    const el = document.querySelector<HTMLElement>('[data-testid="account-launch-select"]')
    return el ? (el instanceof HTMLSelectElement ? el.value : el.dataset.account ?? '') : ''
  }, null)
  const asked = await until(`the account dialog for ${label}, or its start`, 40_000, async () => (mine().length ? 'started' : (await shown()) || null)).catch(() => '')
  if (asked && asked !== 'started') {
    chosen = asked
    // The new version's dialog is right from its first drawing (#977). 2.1.2
    // and 2.1.0 draw it once with the account of the dialog before, so there
    // the account counts once two readings in a row agree.
    if (which !== 'new') {
      await until(`the account dialog for ${label} to settle`, 5_000, async () => {
        const before = chosen
        await sleep(300)
        chosen = await shown()
        return chosen !== '' && chosen === before
      }, 0)
    }
    await picture(s, `dialog-${role}`)
    await must('Launch in the account dialog', 10_000, s, '[data-testid="account-launch-confirm"]')
  }
  const refused = async () => J.MAC_REFUSAL_WORDS.test(await bodyText(s))
  await until('a start, or the words that none happens', 60_000, async () => mine().length > 0 || (await refused()), 1_000).catch(() => {})
  // A second start of the same config would show by now.
  await sleep(6_000)
  const starts = mine()
  const said = starts.length ? '' : (await bodyText(s)).replace(/\s+/g, ' ')
  const why = J.MAC_REFUSAL_WORDS.exec(said)
  return { role, chosen, starts, said: why ? said.slice(Math.max(0, why.index - 200), why.index + 200) : said.slice(0, 600) }
}

/** A config and a button made in the new version, by its own dialogs. */
async function makeThings(s: Started): Promise<void> {
  await must('the Saved tab', 20_000, s, '[data-testid="panel-tab-saved"]')
  await must('New', 10_000, s, '[data-testid="new-button"]')
  await must('New, Config', 10_000, s, '[data-testid="new-menu-config"]')
  await until('the editor', 15_000, () => s.app.page(() => !!document.querySelector('[data-testid="config-editor"]'), null))
  await click(s, '[data-testid="config-editor-tab-claude"]')
  await until('the folder field', 10_000, () => fill(s, '[data-testid="config-editor-folder"]', FOLDERS.made))
  await until('the name field', 10_000, () => fill(s, '[data-testid="config-editor-name"]', MADE.configLabel))
  await sleep(1_000)
  await must('Create', 10_000, s, '[data-testid="config-editor-submit"]')
  await until('the editor to close', 20_000, () => s.app.page(() => !document.querySelector('[data-testid="config-editor"]'), null))
  await sleep(2_000)
  // A new config asks which account its first session is for. No session is wanted of it: Cancel, which closes its tab.
  await click(s, '[data-testid="account-launch-cancel"]')
  // The button is made on the first account's tab, so it is given to that config (This config only, as Save leaves it).
  await must('the tab of the config on the first account', 20_000, s, '[data-testid="session-tab"]', CONFIGS.first.label)
  await sleep(1_500)
  await must('the Add button of the command bar', 30_000, s, '[data-testid="command-add-button"]')
  await must('a shell line', 10_000, s, '[data-testid="command-kind-shell"]')
  await until('the button\'s name', 10_000, () => fill(s, '[data-testid="command-label"]', MADE.commandLabel))
  await until('the button\'s text', 10_000, () => fill(s, '[data-testid="command-text"]', MADE.commandText))
  await sleep(500)
  await must('Save on the button', 10_000, s, '[data-testid="command-submit"]')
  await sleep(3_000)
}

/**
 * What the window shows of what was made and of the button the user had from the
 * start. A button given to one config is looked for on that config's tab.
 */
const madeShown = async (s: Started): Promise<J.Shown & { scopedTo: string }> => {
  const given = (jsonOf<Array<{ label: string; configId?: string }>>(path.join(CONFIG, 'commands.json')) ?? []).find((c) => c.label === MADE.commandLabel)?.configId
  const role = (['first', 'second'] as const).find((r) => CONFIGS[r].id === given)
  if (role) {
    await click(s, '[data-testid="session-tab"]', CONFIGS[role].label)
    await sleep(1_500)
  }
  await picture(s, 'made-shown')
  const command = await s.app.page(([made, seeded]: [string, string]) => {
    const shown = [...document.querySelectorAll<HTMLElement>('button, [data-command-id]')].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.textContent ?? '')
    return { command: shown.some((t) => t.includes(made)), seededCommand: shown.some((t) => t.includes(seeded)) }
  }, [MADE.commandLabel, SEEDED_BUTTON] as [string, string])
  await must('the Saved tab', 20_000, s, '[data-testid="panel-tab-saved"]')
  await sleep(1_000)
  const config = await s.app.page((label: string) => [...document.querySelectorAll('[data-testid="config-row"]')].some((r) => (r.textContent ?? '').includes(label)), MADE.configLabel)
  return { scopedTo: role ? `the config on the ${role} account` : given ? 'another config' : 'every config', config, ...command }
}

/* ---------- the files ---------- */

/** The files read at every step: fixed at the first reading, so that one that goes is seen as gone. */
let watched: Array<[string, J.FileKind, string]> | null = null

/** The files of a folder, to a small depth, by their path under it. */
const filesUnder = (dir: string, depth = 3): string[] => {
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] }
  return entries.flatMap((e) => (e.isDirectory() ? (depth > 1 ? filesUnder(path.join(dir, e.name), depth - 1).map((f) => path.join(e.name, f)) : []) : [e.name])).sort()
}

function userFiles(ids: Ids): J.FileRead[] {
  if (!watched) {
    const list: Array<[string, J.FileKind, string]> = [
      [J.FILE_NAMES.computerSignIn, 'credentials', path.join(HOME, '.claude', '.credentials.json')],
      ['the computer\'s Claude settings file', 'claude-json', path.join(HOME, '.claude.json')],
      ['the saved conversation', 'transcript', transcriptFile()],
      ['the saved configs', 'configs', path.join(CONFIG, 'configs.json')],
      ['the command buttons', 'commands', path.join(CONFIG, 'commands.json')],
      ['the accounts list', 'profiles', path.join(PROFILES, 'profiles.json')],
      ['the app\'s settings', 'settings', path.join(CONFIG, 'settings.json')],
    ]
    // The rest that the run by hand compared (docs/wp1/evidence/rollback.md), and the files of an account the app
    // keeps of its own: each where it is there before the first change.
    const there: Array<[string, J.FileKind, string]> = []
    for (const role of ['first', 'second'] as const) {
      const home = path.join(PROFILES, ids[role])
      list.push(
        [J.FILE_NAMES.signIn(role), 'credentials', path.join(home, '.claude', '.credentials.json')],
        [`the ${role} account's settings file`, 'claude-json', path.join(home, '.claude.json')],
      )
      there.push(
        [J.FILE_NAMES.keptSignIn(role), 'credentials', path.join(home, 'identity', '.credentials.json')],
        [J.FILE_NAMES.settingsCopy(role), 'claude-json', path.join(home, 'identity', '.claude.json')],
      )
    }
    for (const n of filesUnder(CONFIG, 2).filter((f) => /(^|[\\/])(window-state|command-bar-ui)[^\\/]*$/.test(f))) there.push([`the app's file ${n.replace(/\\/g, '/')}`, 'whole', path.join(CONFIG, n)])
    for (const n of filesUnder(path.join(RESOURCES, 'claude-config-backups'))) {
      // What the first run kept of the computer's own Claude settings.
      const at = n.replace(/\\/g, '/')
      const name = /\.credentials\.json$/.test(at) ? J.FILE_NAMES.firstRunSignIn : /\/\.claude\.json$/.test(at) ? 'the first run\'s kept settings file' : `the first run's kept file ${at}`
      there.push([name, 'whole', path.join(RESOURCES, 'claude-config-backups', n)])
    }
    watched = [...list, ...there.filter(([, , file]) => fs.existsSync(file))]
  }
  return watched.map(([name, kind, file]) => J.readOf(name, kind, bytesOf(file)))
}

/* ---------- the chain ---------- */

/** 2.1.2 run once on the made-up data: it takes in the computer's sign-in as the first account and makes the second itself. */
async function firstRun(installed: Installed): Promise<Ids> {
  const s = await startApp('setup', installed.place)
  try {
    const primary = await until('2.1.2 to take in the computer\'s sign-in as its first account', 90_000, () =>
      jsonOf<{ profiles: J.Profile[] }>(path.join(PROFILES, 'profiles.json'))?.profiles.find((p) => p.isPrimary)?.id, 1_000)
    await reachWorkbench(s)
    const second = await s.app.page(async () => (await (window as unknown as { electronAPI: { accountProfiles: { create(name: string): Promise<{ id: string }> } } }).electronAPI.accountProfiles.create('Second')).id, null)
    record('setup-accounts', { first: primary, second })
    await picture(s, 'made')
    return { first: primary, second }
  } finally {
    const end = await quit(s)
    record('setup-quit', end)
    if (!end.clean) fault('0-start', [`quit: the first run did not end cleanly (left running: ${end.left.join('; ') || 'the app'})`])
  }
}

test.describe('The way back to an older version, with the Claude accounts (a GitHub runner only)', () => {
  test.skip(!HOSTED || !PACKAGES, 'way-back.yml runs this on a GitHub-hosted runner, with the packages it fetched')

  test(`both accounts work at every step of the chain (${LEG})`, async () => {
    test.setTimeout(40 * 60_000)
    fs.mkdirSync(OUT, { recursive: true })
    const packages = jsonOf<Packages>(path.join(PACKAGES, 'packages.json'))!
    newVersion = packages.new.version
    runRecord.build = packages.new.build ?? null
    record('packages', Object.fromEntries(Object.entries(packages).map(([k, p]) => [k, { version: p.version, file: path.basename(p.file), sha256: p.sha256, source: p.source, build: p.build }])))
    // No request to a provider leaves this computer.
    const names: Record<string, string> = {}
    for (const host of ['api.anthropic.com', 'claude.ai', 'platform.claude.com']) names[host] = await lookup(host, { family: 4 }).then((r) => r.address, (e: Error) => e.message)
    record('provider-names', names)
    expect(Object.values(names), 'the providers\' names point at this computer').toEqual(['127.0.0.1', '127.0.0.1', '127.0.0.1'])

    placeStandIn()
    seed()
    // What the name claude finds with the environment the app is started with: a real one before the stand-in would record nothing.
    record('claude-on-path', spawnSync(WIN ? 'where.exe' : 'which', WIN ? ['claude'] : ['-a', 'claude'], { env: appEnv(), encoding: 'utf8', timeout: 30_000 }).stdout?.trim().split(/\r?\n/))

    if (MAC) {
      note('Mac: what is claimed for a person here is the first account only, which is the computer\'s own Claude sign-in. A session on either config is given the computer\'s own home, and the new version starts none on the second (src/main/account-profiles.ts, MAC_NON_PRIMARY_REFUSAL). The second account is a check that its files survive, nothing more.')
      note('Mac: 2.1.2 and 2.1.0 say on their accounts page that multiple accounts are not available on macOS, so a person cannot make the second account there from the screens. The check made it through the app\'s own internal channel.')
      note('Mac: Claude Code keeps its sign-in in the Keychain there (CHANGELOG, 2.1.3-beta.43). The sign-in files of this run are files the check wrote, so what a Keychain holds is not read.')
    }

    let ids: Ids | null = null
    let expected: J.ExpectedAccount[] = []
    let baseline: J.FileRead[] | null = null
    let previous: J.FileRead[] | null = null
    let made: J.Made | null = null
    /** The kept copies of a sign-in the app has said it took away, and that are still gone. */
    let taken = new Set<string>()

    for (const step of J.CHAIN) {
      const pkg = packages[step.which]
      const row: J.Row = { step: step.id, version: pkg.version, place: '', signedIn: 'not read', started: 'not read', reviews: step.which === 'old' ? 'not read' : '-', equal: 'not read', changed: 'not read', faults: 0 }
      rows.push(row)
      const before = faults.length
      let s: Started | null = null
      // What this step read of the accounts, the sessions and the window: a copy that is gone is judged by them.
      let accountFaults: J.Fault[] | null = null
      let starts: J.StartRead[] | null = null
      let startFaults: J.Fault[] | null = null
      let shown: J.Shown | null = null
      const installed = await reading(step.id, `the install of ${pkg.version}`, () => install(step.id, pkg))
      if (installed) {
        row.place = installed.place
        record(`${step.id}-installed`, installed)
        if (WIN && step.n === 0) note(`Windows: every version is installed silently (/S /currentuser) by its own installer, run ${installed.state?.administrator ? 'by an administrator of the runner' : 'by a user who is not an administrator'}, not clicked through as a person would. No claude.ai sign-in is made, and no other assistant's sign-in file is compared.`)
        if (WIN) fault(step.id, J.installFaults(installed.state, pkg.version))
        else fault(step.id, J.programsFaults(installed.programs, installed.place))
        const logAt = appLog(DATA).length

        if (step.n === 0) {
          // The first run of 2.1.2 makes the second account; its sign-in and the config on it are then written, as a sign-in and a person would.
          ids = await reading(step.id, 'the first run of 2.1.2', () => firstRun(installed))
          if (ids) {
            const home = path.join(PROFILES, ids.second)
            writeJson(path.join(home, '.claude.json'), claudeJson('second'))
            writeJson(path.join(home, '.claude', '.credentials.json'), signInFile('second'))
            const configs = jsonOf<Array<{ id: string }>>(path.join(CONFIG, 'configs.json')) ?? []
            writeJson(path.join(CONFIG, 'configs.json'), [...configs.filter((c) => c.id !== CONFIGS.first.id), localConfig('first', ids.first), localConfig('second', ids.second)])
            expected = (['first', 'second'] as const).map((role) => ({ role, id: ids![role], email: EMAILS[role] }))
          }
        }

        if (!ids) fault(step.id, ['not read: the made-up accounts were never set up, so nothing of the app was read'])
        else {
          s = await reading(step.id, `the start of ${pkg.version}`, () => startApp(step.id, installed.place))
          if (s) {
            const app = s
            const ran = await reading(step.id, 'the running version', () => running(app))
            record(`${step.id}-running`, ran)
            fault(step.id, J.versionFaults(pkg.version, ran, installed.place))
            if (ran) row.version = ran.version
            const ready = await reading(step.id, 'the main window', async () => { await reachWorkbench(app); return true })
            if (ready) {
              await picture(app, 'start')
              const accounts = await reading(step.id, 'the accounts', () => readAccounts(app, step.which, ids!))
              record(`${step.id}-accounts`, accounts)
              accountFaults = J.accountFaults(expected, accounts?.profiles ?? null, accounts?.auth ?? null, accounts?.rows ?? null)
              fault(step.id, J.linesOf(accountFaults))
              row.signedIn = J.signedInCell(OS, expected, accountFaults)
              const reviews = J.reviewerVerdict(step, accounts?.reviewer ?? null, EMAILS.first)
              row.reviews = reviews.cell
              fault(step.id, reviews.faults)
              if (reviews.named) note(`${step.id}: ${reviews.named}`)
              fault(step.id, J.macOneAccountFaults(OS, step.which, accounts?.oneAccount ?? null))

              const reads: J.StartRead[] = []
              for (const role of ['first', 'second'] as const) {
                const read = await reading(step.id, `the start of the config on the ${role} account`, () => startConfig(app, step.which, role))
                if (read) reads.push(read)
              }
              starts = reads
              record(`${step.id}-starts`, starts)
              startFaults = J.startFaults(OS, step.which, expected, starts)
              fault(step.id, J.linesOf(startFaults))
              row.started = J.startedCell(OS, step.which, expected, starts)
              await sleep(2_000)
              await picture(app, 'sessions')
              if (step.n === 1) {
                await reading(step.id, 'the making of a config and a button', () => makeThings(app))
                shown = await reading(step.id, 'what was just made, as shown', () => madeShown(app))
                record(`${step.id}-made-shown`, shown)
                fault(step.id, J.shownFaults(shown, LABELS))
              }
              if (step.n >= 2) {
                shown = await reading(step.id, 'what was made in the new version, as shown', () => madeShown(app))
                record(`${step.id}-made-shown`, shown)
                fault(step.id, J.shownFaults(shown, LABELS))
                const files = userFiles(ids)
                const look = (kind: J.FileKind) => files.find((f) => f.kind === kind)
                fault(step.id, J.madeFaults(made, look('configs'), look('commands')))
              }
            }
            const end = await reading(step.id, 'the quit', () => quit(app))
            record(`${step.id}-quit`, end)
            if (end && !end.clean) fault(step.id, [`quit: the app did not end cleanly (left running: ${end.left.join('; ') || 'the app'})`])
          }
          await endProcesses([...await appProcesses(), ...await standInProcesses()])

          const whole = appLog(DATA)
          const said = whole.slice(whole.length >= logAt ? logAt : 0)
          const troubles = logTroubles(said)
          const errors = J.unexpectedErrors(troubles.errors, ALLOWED_LOG, OS, step, said)
          record(`${step.id}-log`, { lines: said.split('\n').length, errors: troubles.errors.map((l) => l.slice(0, 400)), warnings: troubles.warnings.length, allowed: troubles.errors.length - errors.length })
          if (s && !said.trim()) fault(step.id, ['log: app.log holds no line of this run (not proven)'])
          fault(step.id, errors.slice(0, 20).map((l) => `log: ${l.replace(/^\[[^\]]+\] /, '').slice(0, 240)}`))
          if (errors.length > 20) fault(step.id, [`log: ${errors.length - 20} more error lines (app.log)`])

          const files = userFiles(ids)
          record(`${step.id}-files`, files.map((f) => ({ name: f.name, sha256: f.sha256 })))
          if (step.n === 1) {
            const configs = jsonOf<Array<{ id: string; label: string }>>(path.join(CONFIG, 'configs.json')) ?? []
            const commands = jsonOf<Array<{ id: string; label: string }>>(path.join(CONFIG, 'commands.json')) ?? []
            const config = configs.find((c) => c.label === MADE.configLabel)
            const command = commands.find((c) => c.label === MADE.commandLabel)
            if (config && command) {
              const parts = { ...files.find((f) => f.kind === 'configs')!.parts, ...files.find((f) => f.kind === 'commands')!.parts }
              made = { configId: config.id, configLabel: config.label, commandId: command.id, commandLabel: command.label, parts: Object.fromEntries(Object.entries(parts).filter(([k]) => k.startsWith(`${config.id}: `) || k.startsWith(`${command.id}: `))) }
              record('made', { config: config.id, command: command.id, parts: Object.keys(made.parts) })
            } else {
              fault(step.id, [`made: ${!config ? 'the config' : 'the button'} made in the new version is not in its file`])
            }
          }
          if (step.n === 0) {
            baseline = files
            record('baseline-parts', files.map((f) => ({ name: f.name, parts: Object.keys(f.parts ?? {}), rest: Object.keys(f.rest ?? {}) })))
            row.equal = `${files.filter((f) => f.sha256).length} hashed`
            row.changed = 'the start of the chain'
            fault(step.id, files.filter((f) => !f.sha256).map((f) => `files: ${f.name} is not there before the first change`))
          } else if (baseline) {
            const took = J.takenByApp(KEPT_COPIES, taken, previous ?? baseline, files, said)
            taken = took.taken
            fault(step.id, took.faults)
            const known: J.Known = {
              made: made ? [made.configId, made.commandId] : [], newVersion, sameValues: SAME_VALUES,
              buttonsShown: !!shown && shown.command && shown.seededCommand,
            }
            const facts: J.StepFacts = { os: OS, accountFaults, starts, startFaults }
            const judged = (against: J.FileRead[], more: J.Known = {}) => J.passRemovedCopies(J.judgeFiles(against, files, EXPLAINED, { ...known, ...more }), KEPT_COPIES, facts, taken)
            const verdicts = judged(baseline)
            record(`${step.id}-files-against-start`, verdicts)
            if (previous) record(`${step.id}-files-against-the-step-before`, judged(previous, { previous: true, goingBack: step.which !== 'new' }).filter((v) => v.state !== 'equal').map((v) => ({ name: v.name, state: v.state, named: v.named, faults: v.faults })))
            fault(step.id, verdicts.flatMap((v) => v.faults))
            row.equal = `${verdicts.filter((v) => v.state === 'equal').length} of ${verdicts.length}`
            row.changed = verdicts.filter((v) => v.state === 'changed').map((v) => (v.removedByDesign ? `${v.name} (removed: changed by design)` : v.name)).join('; ') || 'none'
          }
          previous = files
        }
      }
      row.faults = faults.length - before
      save()
    }

    // What leaves the runner holds none of the invented tokens: every text file of the upload is read.
    fs.writeFileSync(path.join(OUT, 'app.log'), appLog(DATA))
    fs.writeFileSync(path.join(OUT, 'record.jsonl'), bytesOf(path.join(STANDIN, 'record.jsonl'))?.toString('utf8') ?? '')
    save()
    const inReadings = J.tokensIn(JSON.stringify({ readings, faults, notes }), ALL_TOKENS)
    if (inReadings) fault('end', [`log: the readings held ${inReadings} of the invented tokens, and are written without them`])
    const held = scrubTokens(OUT)
    record('files-that-held-a-token', held)
    if (held.length) fault('end', [`log: ${held.join(', ')} held an invented token, and was taken out before the upload`])
    runRecord.endedAt = new Date().toISOString()
    complete = true
    save()
    expect(faults, 'faults, each one line').toEqual([])
  })
})
