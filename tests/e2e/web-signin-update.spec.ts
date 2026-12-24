/**
 * Web sign-ins over a real update (2.1.3-beta.43, lane WEBS43). On a
 * GitHub-hosted Windows or macOS runner, from ci.yml: this spec takes the
 * PUBLISHED 2.1.3-beta.42 from its release, checked against the release's sum,
 * saves made-up web sign-ins through it (one Claude account's, one Codex
 * account's, the browser pane's and the app's own), updates it to this run's
 * build and reads them in the new version:
 *   - every value and every attribute of it is as it was, and a page of a
 *     local test server is sent its value;
 *   - every made-up value is kept encrypted in the store files (the same
 *     search finds the names, so it reads the right files);
 *   - a second start changes nothing.
 *
 * The app under test is the installed program in a data folder of its own
 * (CCC_E2E_DATA_DIR), on a machine that is thrown away: the spec refuses any
 * other. Every value is made up, and none is printed. On macOS the build under
 * test is not signed, so what the Keychain asks of it is not what it asks of
 * the signed release: the readings say so. The Keychain is one made for the run:
 * the app's home is a folder of the run's, which names no keychain of its own.
 */
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { seedCleanConfig } from './helpers/electron-app'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'

const { getCurrentFuseWire } = require('@electron/fuses') as { getCurrentFuseWire: (program: string) => Promise<Record<number, number>> }
const env = process.env
const HOSTED = env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted'
const OLD_VERSION = '2.1.3-beta.42'
const OUT = env.WSU_OUT ?? path.resolve(__dirname, '../../test-results/web-signin-update')
const KEYCHAIN_SERVICE = 'claude-conductor Safe Storage'
/** The run's own keychain, once made (macOS). */
let keychain = ''
const PUBLISHED = {
  win32: { file: 'AI-Code-Conductor-2.1.3-beta.42.exe', sha256: '42b604c7b15dd0c376286b7c9bf219cc7e7d40bdbf27352f787addb40cedafb9' },
  darwin: { file: 'AICodeConductor-2.1.3-beta.42-macos13.dmg', sha256: '7cba38485e024fc653001fff4fb4ee6347ce611f2c7c30dd3899049188cb06ca' },
}
/** A start that does not come up, or a save that does not end, in this long is the reading: it is not tried again. */
const START_MS = 180_000
const SAVE_MS = 240_000
/** Past the point where a start begins its save: the app waits 90 s at most (wiring.ts SILENT_MS). */
const PAST_SAVE_MS = 110_000
const TAB = 'wsu0tab0'

interface Attributes {
  name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; session: boolean
  sameSite?: string; priority?: string; sourceScheme?: string; sourcePort?: number
  partitionKey?: { topLevelSite: string; hasCrossSiteAncestor: boolean }
}
type Rows = Record<string, Array<Record<string, unknown>>>

const readings: Record<string, unknown> = { platform: process.platform, from: OLD_VERSION }
function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[web-signin] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'readings.json'), JSON.stringify(readings, null, 2))
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** The made-up sign-ins, by the partition each is in ('' is the app's own). */
function madeUp(pagePort: number): Rows {
  const expires = Math.floor(Date.now() / 1000) + 30 * 24 * 3600
  const value = () => `wsu-made-up-${randomBytes(12).toString('hex')}`
  const row = (name: string, over: Record<string, unknown>) => ({ name, value: value(), path: '/', expires, secure: true, httpOnly: true, ...over })
  return {
    'persist:claude-web-profile-wsu-made-up': [
      row('wsu-name-claude', { domain: '.claude.ai', sameSite: 'Lax', priority: 'High' }),
      row('wsu-name-claude-host', { domain: 'claude.ai', httpOnly: false }),
      row('wsu-name-claude-apart', { domain: '.claude.ai', sameSite: 'None', partitionKey: { topLevelSite: 'https://example.com', hasCrossSiteAncestor: true } }),
    ],
    [`persist:codex-web-acct-${'0'.repeat(31)}1`]: [
      row('__Secure-wsu-name-codex', { domain: '.chatgpt.com', sameSite: 'Lax' }),
      row('wsu-name-codex-strict', { domain: 'chatgpt.com', path: '/backend', sameSite: 'Strict', priority: 'Low' }),
    ],
    [`persist:webview-${TAB}`]: [row('wsu-name-pane', { domain: '127.0.0.1', secure: false, httpOnly: true, sourceScheme: 'NonSecure', sourcePort: pagePort })],
    '': [row('wsu-name-app', { domain: 'example.com' })],
  }
}

/** In the app's main process: a hidden page on each partition writes the rows, or reads what the store holds. */
function throughTheEngine(app: ElectronApplication, partitions: string[], rows: Rows | null): Promise<Record<string, Attributes[]>> {
  return app.evaluate(async (electronModule, arg: { partitions: string[]; rows: Rows | null }) => {
    const out: Record<string, unknown[]> = {}
    for (const partition of arg.partitions) {
      const view = new electronModule.WebContentsView({ webPreferences: partition ? { partition, sandbox: true } : { sandbox: true } })
      const contents = view.webContents
      try {
        await contents.loadURL('about:blank')
        contents.debugger.attach('1.3')
        for (const row of arg.rows?.[partition] ?? []) {
          const said = (await contents.debugger.sendCommand('Network.setCookie', row)) as { success?: boolean }
          if (said.success !== true) throw new Error(`the engine did not take ${String(row.name)}`)
        }
        if (arg.rows) await contents.session.cookies.flushStore()
        const all = (await contents.debugger.sendCommand('Network.getAllCookies')) as { cookies: Array<{ name: string }> }
        out[partition] = all.cookies.filter((c) => /wsu-name/.test(c.name))
      } finally {
        try { contents.debugger.detach() } catch { /* never attached */ }
        contents.close()
      }
    }
    return out
  }, { partitions, rows }) as Promise<Record<string, Attributes[]>>
}

/** What differs between two readings, by partition, name and attribute: never a value. */
function differences(before: Record<string, Attributes[]>, after: Record<string, Attributes[]>): string[] {
  const out: string[] = []
  for (const [partition, list] of Object.entries(before)) {
    for (const was of list) {
      const now = (after[partition] ?? []).find((c) => c.name === was.name && c.domain === was.domain && c.path === was.path)
      if (!now) { out.push(`${partition || '(default)'} ${was.name} is gone`); continue }
      for (const key of ['value', 'httpOnly', 'secure', 'session', 'sameSite', 'priority', 'sourceScheme', 'sourcePort', 'partitionKey'] as const) {
        if (JSON.stringify(was[key]) !== JSON.stringify(now[key])) out.push(`${partition || '(default)'} ${was.name} ${key} differs`)
      }
      if (Math.abs(was.expires - now.expires) > 1) out.push(`${partition || '(default)'} ${was.name} expires differs`)
    }
    if ((after[partition] ?? []).length !== list.length) out.push(`${partition || '(default)'} holds ${(after[partition] ?? []).length} of the made-up names, it held ${list.length}`)
  }
  return out
}

function filesUnder(folder: string, depth = 6): string[] {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(folder, { withFileTypes: true }) } catch { return [] }
  return entries.flatMap((e) => {
    const full = path.join(folder, e.name)
    return e.isDirectory() ? (depth > 0 ? filesUnder(full, depth - 1) : []) : e.isFile() ? [full] : []
  })
}

/** Which made-up texts stand in which file of the session data: by the row's name, never the text. */
function foundInFiles(sessionData: string, wanted: Array<{ name: string; text: string }>): Array<{ name: string; file: string }> {
  return filesUnder(sessionData).flatMap((file) => {
    const bytes = fs.readFileSync(file)
    return wanted
      .filter((w) => bytes.includes(Buffer.from(w.text, 'utf8')) || bytes.includes(Buffer.from(w.text, 'utf16le')))
      .map((w) => ({ name: w.name, file: path.relative(sessionData, file) }))
  })
}

/** The store files and the record, each by a digest of its bytes. */
function digests(sessionData: string): Record<string, string> {
  return Object.fromEntries(filesUnder(sessionData)
    .filter((f) => /^(Cookies|Cookies-journal|browser-store\.json)$/.test(path.basename(f)) && (f.includes('Partitions') || f.endsWith('browser-store.json')))
    .sort()
    .map((f) => [path.relative(sessionData, f), createHash('sha256').update(fs.readFileSync(f)).digest('hex')]))
}

/** The saved tab whose browser pane has a store of its own: a tab the saved list does not hold has its store removed at start. */
function saveTab(data: string): void {
  const folder = path.join(data, 'project')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(data, 'resources', 'CONFIG', 'session-state.json'), JSON.stringify({
    sessions: [{ id: TAB, label: 'Made up', workingDirectory: folder, color: '#89b4fa', sessionType: 'local' }],
    activeSessionId: TAB,
    savedAt: Date.now(),
  }, null, 2))
}

/** `splash`: a user's start shows one, and the window then says when the sessions are back, which the save waits for. */
async function start(program: string, data: string, splash: boolean): Promise<ElectronApplication> {
  saveTab(data)
  const app = await electron.launch({
    executablePath: program,
    args: [`--user-data-dir=${path.join(data, 'electron-userdata')}`],
    env: isolatedLaunchEnv(data, { CCC_FORCE_SPLASH: splash ? '1' : '0' }),
    timeout: START_MS,
  })
  // The app's own window, not the splash's: the splash closes on its own.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .some((w) => w.webContents.getURL().includes('/renderer/') && !w.webContents.isLoading())), { timeout: START_MS }).toBe(true)
  return app
}

/** Quit as the app quits; one that does not end in time is stopped and said. */
async function quit(app: ElectronApplication, which: string): Promise<void> {
  const child = app.process()
  const ended = new Promise<boolean>((done) => {
    if (child.exitCode !== null) return done(true)
    child.once('exit', () => done(true))
    setTimeout(() => done(false), 60_000)
  })
  await app.evaluate(({ app: a }) => { setImmediate(() => a.quit()) }).catch(() => {})
  if (!(await ended)) {
    record(`quit-${which}`, 'did not end in 60 s; stopped')
    // On Windows Playwright starts the program through a shell: its whole tree is stopped, by the id of the one this spec started.
    if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { timeout: 30_000, windowsHide: true, stdio: 'ignore' })
    else child.kill('SIGKILL')
  }
  await sleep(3_000)
}

/* ---------- the machine ---------- */

/** The published version's file for this system, downloaded into `folder` and checked against its release's sum. */
async function published(folder: string): Promise<string> {
  const { file, sha256 } = PUBLISHED[process.platform as 'win32' | 'darwin']
  const url = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/releases/download/v${OLD_VERSION}/${file}`
  let bytes: Buffer | null = null
  for (let attempt = 1; !bytes; attempt++) {
    try {
      const reply = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) })
      if (!reply.ok) throw new Error(`the download answered ${reply.status}`)
      bytes = Buffer.from(await reply.arrayBuffer())
    } catch (err) {
      if (attempt === 3) throw err
      await sleep(10_000)
    }
  }
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`the downloaded ${file} is not the published one`)
  const to = path.join(folder, file)
  fs.writeFileSync(to, bytes)
  return to
}

/** The one installer of this run's build in `folder`. */
function builtInstaller(folder: string): string {
  const found = fs.readdirSync(folder).filter((n) => /^AI-Code-Conductor-.*\.exe$/.test(n))
  if (found.length !== 1) throw new Error(`expected one installer of this build, found ${found.length}`)
  return path.resolve(folder, found[0])
}

/** The app in the published disk image, copied into `folder`. */
function fromDiskImage(image: string, folder: string): string {
  const mount = path.join(folder, 'image')
  fs.mkdirSync(mount)
  execFileSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mount, image], { timeout: 300_000, stdio: 'ignore' })
  try {
    execFileSync('cp', ['-R', path.join(mount, 'AI Code Conductor.app'), folder], { timeout: 300_000 })
  } finally {
    spawnSync('hdiutil', ['detach', mount], { timeout: 120_000, stdio: 'ignore' })
  }
  return path.join(folder, 'AI Code Conductor.app')
}

/** The program Windows says is installed, from the uninstall record. */
function installedProgram(): string {
  const ps = "$r = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'AI Code Conductor*' } | Select-Object -First 1; if ($r.InstallLocation) { $r.InstallLocation } else { Split-Path -Parent $r.UninstallString.Split([char]34)[1] }"
  const folder = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim()
  return path.join(folder, 'AI Code Conductor.exe')
}

function install(installer: string): string {
  const done = spawnSync(installer, ['/S'], { timeout: 10 * 60_000, windowsHide: true })
  if (done.status !== 0) throw new Error(`the installer ${path.basename(installer)} exited ${done.status}`)
  return installedProgram()
}

/** `security` as the runner's account runs it. */
function securityHere(args: string[], input?: string): { status: number | null; stdout: string } {
  return spawnSync('/usr/bin/security', args, { encoding: 'utf8', timeout: 30_000, input })
}

/** A keychain of the run's in `folder`: unlocked, the account's default and the only one it searches. Answers how to put the account's own back. */
function makeRunKeychain(folder: string): () => void {
  const named = (args: string[]) => [...securityHere(args).stdout.matchAll(/"([^"]+)"/g)].map((m) => m[1])
  const searched = named(['list-keychains', '-d', 'user'])
  const usual = named(['default-keychain', '-d', 'user'])[0]
  keychain = path.join(folder, 'run.keychain-db')
  const password = randomBytes(24).toString('hex')
  // The password goes in on the input, not on a command line.
  for (const command of ['create-keychain', 'unlock-keychain']) securityHere(['-i'], `${command} -p "${password}" "${keychain}"\n`)
  if (!fs.existsSync(keychain)) throw new Error("the run's keychain was not made")
  securityHere(['set-keychain-settings', '-u', '-t', '7200', keychain])
  securityHere(['list-keychains', '-d', 'user', '-s', keychain])
  securityHere(['default-keychain', '-d', 'user', '-s', keychain])
  if (named(['default-keychain', '-d', 'user'])[0] !== keychain) throw new Error("the run's keychain is not the account's default")
  return () => {
    securityHere(['list-keychains', '-d', 'user', '-s', ...searched])
    if (usual) securityHere(['default-keychain', '-d', 'user', '-s', usual])
    securityHere(['delete-keychain', keychain])
  }
}

/** `security` as a program with `home` as HOME runs it: only what it needs, none of the runner's environment. */
function securityAt(home: string, args: string[]): { status: number | null; stdout: string } {
  const { username } = os.userInfo()
  return spawnSync('/usr/bin/security', args, { encoding: 'utf8', timeout: 30_000, env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: home, USER: username, LOGNAME: username } })
}

/** The app's home names no keychain: it is given the run's, its default and the only one it searches, before the first start. */
function useRunKeychain(home: string): void {
  for (const dir of ['Preferences', 'Keychains']) fs.mkdirSync(path.join(home, 'Library', dir), { recursive: true })
  for (const command of ['list-keychains', 'default-keychain']) {
    if (securityAt(home, [command, '-d', 'user', '-s', keychain]).status !== 0) throw new Error(`the app's home was not given the run's keychain (${command})`)
  }
  if (!securityAt(home, ['default-keychain', '-d', 'user']).stdout.includes(keychain)) throw new Error("the app's home has another default keychain")
}

/** Whether the run's Keychain holds the app's item: its name alone is asked, which opens no prompt. */
function keychainItem(): boolean {
  return spawnSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, keychain], { timeout: 30_000, stdio: 'ignore' }).status === 0
}

const bundleOf = (program: string) => program.slice(0, program.indexOf('.app/') + 4)

/** The program's cookie encryption switch (the second of Electron's): 49 is "on". */
const cookieSwitch = async (program: string) => (await getCurrentFuseWire(program.replace(/\/Contents\/MacOS\/[^/]+$/, '')))[1]

test('web sign-ins made in 2.1.3-beta.42 are still there after the update, and are kept encrypted', async () => {
  test.skip(!HOSTED || !(env.WSU_NEW_DIR || env.WSU_NEW_APP), 'runs only on a GitHub-hosted runner, from ci.yml')
  test.setTimeout(30 * 60_000)
  // The published version's files, and the run's keychain: by their true path, which `security` answers.
  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-websignin-old-')))
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-websignin-'))
  let putKeychainsBack: (() => void) | null = null
  const sessionData = path.join(data, 'session')
  seedCleanConfig(data)

  const sent: string[] = []
  const server = http.createServer((req, res) => {
    sent.push(String(req.headers.cookie ?? ''))
    res.end('<!doctype html><title>made up</title>')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const port = (server.address() as { port: number }).port
  const rows = madeUp(port)
  const partitions = Object.keys(rows)

  try {
    // The old version, as published.
    const mac = process.platform === 'darwin'
    const old = await published(work)
    let program = mac ? path.join(fromDiskImage(old, work), 'Contents', 'MacOS', 'AI Code Conductor') : install(old)
    if (mac) {
      putKeychainsBack = makeRunKeychain(work)
      useRunKeychain(isolatedHomeDir(data))
    }
    let app = await start(program, data, false)
    expect(await app.evaluate(({ app: a }) => a.getVersion())).toBe(OLD_VERSION)
    const before = await throughTheEngine(app, partitions, rows)
    await quit(app, 'old')
    expect(Object.values(before).flat()).toHaveLength(Object.values(rows).flat().length)
    if (mac) record('keychain-item-after-the-old-version', keychainItem())

    // The update, the way a user makes it.
    if (mac) {
      const bundle = bundleOf(program)
      fs.rmSync(bundle, { recursive: true, force: true })
      execFileSync('cp', ['-R', path.resolve(env.WSU_NEW_APP!), bundle], { timeout: 300_000 })
      if (keychainItem()) {
        // A build that is not signed has no lasting identity, so macOS would ask
        // about an item the signed version made, and a runner has nobody to
        // answer. The item is removed; this is no reading of the signed build.
        const removed = spawnSync('security', ['delete-generic-password', '-s', KEYCHAIN_SERVICE, keychain], { timeout: 30_000, stdio: 'ignore' }).status === 0
        record('keychain-item-removed-before-the-unsigned-build', removed)
      }
    } else {
      program = install(builtInstaller(env.WSU_NEW_DIR!))
    }
    expect(await cookieSwitch(program), 'the new program has cookie encryption on').toBe(49)

    // The new version's first start saves the stores of the old one again.
    const startedAt = Date.now()
    app = await start(program, data, true)
    const recordFile = path.join(sessionData, 'browser-store.json')
    const saved = (): { done: string[]; complete: boolean } | null => {
      try { return JSON.parse(fs.readFileSync(recordFile, 'utf8')) } catch { return null }
    }
    while (!saved()?.complete && Date.now() - startedAt < SAVE_MS) await sleep(2_000)
    const appLog = path.join(data, 'debug', 'app.log')
    const saveLines = () => (fs.existsSync(appLog) ? fs.readFileSync(appLog, 'utf8').split(/\r?\n/).filter((l) => l.includes('browser sign-ins')) : [])
    record('first-start', { seconds: Math.round((Date.now() - startedAt) / 1000), record: saved(), lines: saveLines().map((l) => l.slice(l.indexOf('browser sign-ins'))) })
    if (mac) record('keychain-item-after-the-new-build-unsigned', keychainItem())
    expect(saved()?.complete, 'every store was saved again').toBe(true)

    const after = await throughTheEngine(app, partitions, null)
    expect(differences(before, after), 'every value and attribute is as it was').toEqual([])
    const page = await app.evaluate(async (electronModule, arg: { partition: string; url: string }) => {
      const view = new electronModule.WebContentsView({ webPreferences: { partition: arg.partition, sandbox: true } })
      try {
        await view.webContents.loadURL(arg.url)
        return view.webContents.getTitle()
      } finally {
        view.webContents.close()
      }
    }, { partition: `persist:webview-${TAB}`, url: `http://127.0.0.1:${port}/` })
    expect(page).toBe('made up')
    const pane = rows[`persist:webview-${TAB}`][0]
    expect(sent.some((c) => c.includes(`${pane.name}=${pane.value}`)), 'the page was sent its value').toBe(true)
    await quit(app, 'new')

    const all = Object.values(rows).flat()
    expect(foundInFiles(sessionData, all.map((r) => ({ name: String(r.name), text: String(r.value) }))), 'every made-up value is kept encrypted in the store files').toEqual([])
    const named = new Set(foundInFiles(sessionData, all.map((r) => ({ name: String(r.name), text: String(r.name) }))).map((f) => f.name))
    expect([...named].sort(), 'the same search finds the names in the store files').toEqual(all.map((r) => String(r.name)).sort())

    // The second start.
    const stores = digests(sessionData)
    const lines = saveLines().length
    app = await start(program, data, true)
    await sleep(PAST_SAVE_MS)
    await quit(app, 'second')
    const changed = Object.keys({ ...stores, ...digests(sessionData) }).filter((f) => stores[f] !== digests(sessionData)[f])
    record('second-start', { filesCompared: Object.keys(stores).length, changed, newSaveLines: Math.max(0, saveLines().length - lines) })
    expect(changed, 'the second start changed no store file and not the record').toEqual([])
    expect(saveLines().length).toBeLessThanOrEqual(lines)
    record('result', 'passed')
  } finally {
    server.close()
    putKeychainsBack?.()
  }
})
