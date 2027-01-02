// HOST QUARANTINE: starts the REAL Claude Code CLI in tabs held by the REAL session helper, against a loopback model stand-in, with background shells running. [CI] only -- never run on the owner's machine.
//
// [CI] The app's quit with background work in tabs the session helper holds, which every local tab of the app is.
// It runs only in CI's `quit-exit-real-cli` job (a dispatch with `quit_exit_real_cli`) on Windows, which installs
// Claude Code into a prefix of its own and builds the helper, and sets CCC_QUIT_EXIT_CLAUDE_BIN and
// CCC_QUIT_HELD_HELPER; without both the case is skipped. claude-quit-exit-question.test.ts beside it reads the
// quit's keys in a tab ended through node-pty; this one runs the whole quit of tabs started by the app's own launch
// (spawnPty, the direct start of claude.exe) and held by the app's own session helper manager.
//
// The quit run here is the app's, without Electron: what `session:gracefulExit` runs (endSessionsForClose over
// gracefulExitAllPty), then what before-quit and will-quit run for the terminals (killAllPty, shutdownSessionHelper,
// holdQuitForSessionHelper). Not run: the window and its close dialog, and the app's other services (no hooks
// gateway and no Conductor tools server is started, so a tab has neither).
//
// The tabs: one idle, two with a background shell running (which needs the setting that leaves background tasks on;
// they are off by default). The model is a stand-in on a loopback port (claude-messages-stand-in.ts): no sign-in, no
// network, no secret, and the API key given is made up. The run has a Claude folder, work folders, resources and a
// helper folder of its own in its temp folder, and a tab gets no CI, account or key variable of the runner's.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Terminal } from '@xterm/headless'
import type { BrowserWindow } from 'electron'
import { createMessagesStandIn } from './claude-messages-stand-in'
import { rowsOf, settled, idleAtPrompt, START_RULES, questionShown } from './claude-quit-screen'
import { processes, under, endTree, alive, type Proc } from '../e2e/helpers/running-app'
import { jsonIn } from '../e2e/helpers/kept-sessions'

const h = vi.hoisted(() => ({ logs: [] as string[], resources: '' }))
vi.mock('electron', () => {
  const none = (): void => {}
  return {
    app: { getPath: () => process.env.TEMP, getAppPath: () => process.cwd(), getVersion: () => '0.0.0', getName: () => 'test', isPackaged: false, on: none, once: none, quit: none, exit: none, whenReady: () => Promise.resolve() },
    BrowserWindow: Object.assign(class {}, { getAllWindows: () => [], getFocusedWindow: () => null, fromWebContents: () => null }),
    nativeTheme: { shouldUseDarkColors: false, on: none },
    ipcMain: { handle: none, on: none, removeHandler: none, removeListener: none, removeAllListeners: none },
    webContents: { getAllWebContents: () => [] },
    safeStorage: { isEncryptionAvailable: () => false },
    Menu: { buildFromTemplate: none, setApplicationMenu: none },
    protocol: { registerSchemesAsPrivileged: none, handle: none },
    powerMonitor: { on: none },
    clipboard: {}, nativeImage: {}, dialog: {}, shell: {}, net: {}, session: {}, screen: {}, utilityProcess: {},
    Notification: class {}, Tray: class {}, MessageChannelMain: class {},
  }
})
vi.mock('../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/debug-logger')>()),
  logInfo: (...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) },
  logWarn: (...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) },
  logError: (...a: unknown[]) => { h.logs.push(a.map(String).join(' ')) },
}))
vi.mock('../../src/main/ipc/setup-handlers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/main/ipc/setup-handlers')>()),
  getResourcesDirectory: () => h.resources,
}))
vi.mock('../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(), stopGlobalVision: vi.fn(), isGlobalVisionRunning: () => false, getGlobalVisionConfig: vi.fn(),
  cleanupLegacyVisionMarkers: vi.fn(), getGlobalManager: () => null, launchBrowser: vi.fn(),
}))

const BIN = process.env.CCC_QUIT_EXIT_CLAUDE_BIN ?? ''
const HELPER = process.env.CCC_QUIT_HELD_HELPER ?? ''
const OUT_FILE = process.env.CCC_QUIT_HELD_OUT ?? ''
const LIVE = BIN.length > 0 && HELPER.length > 0 && process.platform === 'win32'
const ROOT = path.resolve(__dirname, '..', '..')

const COLS = 120
const ROWS = 40
/** What the app types at a quit into a Claude Code it started: Escape, Ctrl-C, then /exit and Enter. Nothing else. */
const THREE_KEYS = ['\x1b', '\x03', '/exit\r']
const API_KEY = 'sk-ant-qa-quit-placeholder-not-a-key-000000000000'
/** One idle tab, and two whose background shell sleeps that many seconds: numbers of this file's own (the neighbour
 *  file leaves a `sleep 297` behind on the runner), so a shell found by its command line is this run's. */
const TABS = [
  { id: 'quit-held-idle', bg: 0 },
  { id: 'quit-held-bg-one', bg: 611 },
  { id: 'quit-held-bg-two', bg: 613 },
] as const
/** What of the runner's environment the app of this test keeps: the system's own names and the test run's folders. */
const KEEP_ENV = /^(PATH|PATHEXT|SystemRoot|windir|ComSpec|SystemDrive|ProgramFiles|ProgramFiles\(x86\)|ProgramW6432|CommonProgramFiles|CommonProgramFiles\(x86\)|CommonProgramW6432|ProgramData|ALLUSERSPROFILE|PUBLIC|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS|USERNAME|USERDOMAIN|COMPUTERNAME|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|NODE_ENV|VITEST.*|CCC_.*)$/i

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The app's modules, loaded only where the case runs. */
async function loadApp() {
  const pm = await import('../../src/main/pty-manager')
  const { composeProviders } = await import('../../src/main/providers/compose')
  const { SessionHelperManager, setSessionHelper } = await import('../../src/main/session-helper/manager')
  const { HelperPty } = await import('../../src/main/session-helper/helper-pty')
  const { bundledConptySource } = await import('../../src/main/session-helper/install')
  const { shutdownSessionHelper, holdQuitForSessionHelper, QUIT_WAIT_MS } = await import('../../src/main/session-helper/app-wiring')
  const { endSessionsForClose, SESSION_CAP_MS } = await import('../../src/main/close-sessions')
  const { currentRun } = await import('../../src/main/sessions/session-directory')
  const { startClaudeProfileRead, awaitProfileRead } = await import('../../src/main/login-env')
  const { deployClaudeStatuslineScript } = await import('../../src/main/providers/claude/statusline')
  const { __markScriptFoldersCheckedForTests } = await import('../../src/main/script-folders')
  return { __markScriptFoldersCheckedForTests, pm, composeProviders, SessionHelperManager, setSessionHelper, HelperPty, bundledConptySource, shutdownSessionHelper, holdQuitForSessionHelper, QUIT_WAIT_MS, endSessionsForClose, SESSION_CAP_MS, currentRun, startClaudeProfileRead, awaitProfileRead, deployClaudeStatuslineScript }
}
type App = Awaited<ReturnType<typeof loadApp>>

interface Tab {
  id: string
  /** Its background shell's seconds, 0 for the idle tab. */
  bg: number
  /** The run its stand-in prompts name (a background one ends in those seconds). */
  tag: string
  pane: Terminal
  /** What was written into the tab, the pane's own answers to the CLI's terminal queries left out. */
  writes: string[]
  exit: { code: number; at: number } | null
  /** Its background shell's processes, as they were found once it ran. */
  shell: Proc[]
}

describe.skipIf(!LIVE)('the app\'s quit with background work in tabs the session helper holds (real CLI, Windows)', () => {
  const standIn = createMessagesStandIn({ slowMs: 0 })
  const tabs = new Map<string, Tab>()
  /** Every process seen as a tab's own, to end what a failed run left. */
  const seen: Proc[] = []
  const envBefore = { ...process.env }
  const env: Record<string, string> = {}
  let app: App
  let base = ''
  let helperRoot = ''
  let port = 0
  let version = ''
  let manager: InstanceType<App['SessionHelperManager']> | null = null

  /** The window the app's output goes to: each tab's output into its pane. */
  const win = {
    isDestroyed: () => false,
    webContents: {
      send: (channel: string, data: unknown) => {
        if (channel.startsWith('pty:data:')) tabs.get(channel.slice('pty:data:'.length))?.pane.write(String(data))
      },
    },
  } as unknown as BrowserWindow

  const screen = (t: Tab): string => rowsOf(t.pane).join('\n')

  /** A helper manager as the app makes one, over the same folder: a start of the app. */
  async function startHelper(): Promise<void> {
    const made = new app.SessionHelperManager({
      root: helperRoot,
      bundled: path.resolve(ROOT, HELPER),
      log: (m) => { h.logs.push(m) },
      conptySource: () => app.bundledConptySource(),
      takeOver: { claude: true },
      screens: { claude: true },
    })
    manager = made
    await made.start({ atStartup: true })
    const until = Date.now() + 120_000
    while (made.serviceState().state !== 'ready') {
      if (Date.now() > until) throw new Error(`the session helper was not ready:\n${h.logs.slice(-40).join('\n')}`)
      await sleep(200)
    }
    app.setSessionHelper(made)
  }

  async function waitFor(t: Tab, label: string, ok: (s: string) => boolean, ms: number): Promise<void> {
    const started = Date.now()
    const used = new Map<string, number>()
    const failed = (why: string): Error => new Error(`${t.id}: ${why}\n${screen(t)}\n--- log ---\n${h.logs.slice(-40).join('\n')}`)
    for (;;) {
      await sleep(150)
      if (t.exit) throw failed(`ended before ${label}`)
      await settled(t.pane)
      const s = screen(t)
      if (ok(s)) return
      const rule = START_RULES.find((r) => r.re.test(s) && (used.get(r.label) ?? 0) < 3)
      if (rule) {
        used.set(rule.label, (used.get(rule.label) ?? 0) + 1)
        for (const key of rule.keys) { app.pm.writePty(t.id, key); await sleep(250) }
        await sleep(800)
      }
      if (Date.now() - started > ms) throw failed(`${label} not within ${ms} ms`)
    }
  }

  async function submit(t: Tab, line: string): Promise<void> {
    app.pm.writePty(t.id, line)
    await sleep(300)
    app.pm.writePty(t.id, '\r')
  }

  /** A tab of the app's own launch, held by the helper: one turn answered and, for a background one, its shell started. */
  async function openTab(id: string, bg: number): Promise<Tab> {
    const work = path.join(base, 'work', id)
    const pane = new Terminal({ cols: COLS, rows: ROWS, scrollback: 500, allowProposedApi: true })
    const t: Tab = { id, bg, tag: `${id}-${Date.now().toString(36)}${bg ? `-${bg}` : ''}`, pane, writes: [], exit: null, shell: [] }
    let replying = false
    pane.onData((x) => { replying = true; try { app.pm.writePty(id, x) } finally { replying = false } })
    tabs.set(id, t)
    app.pm.spawnPty(win, id, { cwd: work, cols: COLS, rows: ROWS })
    const proc = app.currentRun(id)?.ptyProcess
    expect(proc instanceof app.HelperPty, `${id} is a terminal of the session helper:\n${h.logs.slice(-40).join('\n')}`).toBe(true)
    const write = proc!.write.bind(proc)
    proc!.write = (data: string | Buffer) => { if (!replying) t.writes.push(String(data)); write(data as string) }
    proc!.onExit(({ exitCode }) => { t.exit = { code: exitCode, at: Date.now() } })
    await waitFor(t, 'the first prompt', idleAtPrompt, 90_000)
    await sleep(800)
    await submit(t, `qa say ${t.tag}`)
    await waitFor(t, 'the first turn', (s) => idleAtPrompt(s) && s.includes(`qa said ${t.tag}`), 60_000)
    await sleep(1200)
    if (bg) {
      const before = await processes()
      await submit(t, `qa bg ${t.tag}`)
      await waitFor(t, 'the background shell', (s) => idleAtPrompt(s) && /qa done/.test(s) && /shell still running|1 shell/i.test(s), 60_000)
      await sleep(2000)
      // The shell's processes: those of a shell that are new since it was asked for (the tabs are opened one at a time),
      // and any whose command line names these seconds. A Git Bash child is not always under its parent by process id.
      const named = new RegExp(`\\bsleep(\\.exe)?"?\\s+${bg}\\b`)
      t.shell = (await processes()).filter((p) => named.test(p.cmd) || (/^(bash|sh|sleep)\.exe$/i.test(p.name) && !before.some((q) => q.pid === p.pid && q.started === p.started)))
    }
    expect((proc as InstanceType<App['HelperPty']>).throughHelper, `${id} is held: it did not fall back to a terminal of the app's own:\n${h.logs.slice(-40).join('\n')}`).toBe(true)
    return t
  }

  /** The tab's own processes now: its holder (by the helper's record of the tab) with all under it, and its shell's. */
  function ownProcesses(t: Tab, all: Proc[]): { holder: Proc | undefined; own: Proc[] } {
    const record = jsonIn(path.join(helperRoot, 'store')).find((r) => r.label === t.id)
    const holder = record ? all.find((p) => p.pid === Number(record.pid)) : undefined
    const tree = holder ? [holder, ...under(all, holder.pid)] : []
    return { holder, own: [...new Map([...tree, ...stillRunning(t.shell, all)].map((p) => [p.pid, p])).values()] }
  }

  /** Those of `was` still running: the same process id with the same start time. */
  const stillRunning = (was: Proc[], now: Proc[]): Proc[] => was.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started))
  const named = (list: Proc[]): string[] => list.map((p) => `${p.name} ${p.pid}`)

  /** Waits, at most `ms`, until no process has one of the ids of `was`. The wait asks the system for each id, which takes
   *  no time: the runner's process list takes many seconds to read, so a wait made of those would not be the time it
   *  says. Then the list is read once: `left` is what still runs, told by id and start time, and `overdue` what still had
   *  its id at the last look before the limit passed, less an id the system has given to a new process since. */
  async function goneWithin(was: Proc[], ms: number): Promise<{ left: Proc[]; overdue: Proc[]; first: string[]; ms: number }> {
    const started = Date.now()
    const held = (): Proc[] => was.filter((p) => alive(p.pid))
    let open = held()
    let last = open
    const first = named(open)
    while (open.length > 0 && Date.now() - started < ms) { last = open; await sleep(100); open = held() }
    const waited = Date.now() - started
    const now = await processes()
    const givenAgain = (p: Proc): boolean => now.some((q) => q.pid === p.pid && q.started !== '' && q.started !== p.started)
    return { left: stillRunning(was, now), overdue: waited < ms ? [] : last.filter((p) => !givenAgain(p)), first, ms: waited }
  }

  /** Whether the tab's conversation file ends with a new line and every line of it reads. */
  function transcriptWhole(t: Tab): boolean | null {
    const projects = path.join(env.CLAUDE_CONFIG_DIR, 'projects')
    let files: string[] = []
    try { files = fs.readdirSync(projects).flatMap((d) => fs.readdirSync(path.join(projects, d)).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(projects, d, f))) } catch { return null }
    const own = files.map((f) => fs.readFileSync(f, 'utf8')).filter((text) => text.includes(t.tag))
    if (own.length === 0) return null
    return own.every((text) => text.endsWith('\n') && text.split('\n').filter(Boolean).every((line) => { try { JSON.parse(line); return true } catch { return false } }))
  }

  beforeAll(async () => {
    base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-quit-held-')))
    h.resources = path.join(base, 'resources')
    helperRoot = path.join(base, 'helper')
    for (const d of ['resources/CONFIG', 'helper', 'claude', 'documents', ...TABS.map((t) => `work/${t.id}`), 'work/quit-held-next']) fs.mkdirSync(path.join(base, d), { recursive: true })
    // Background tasks are off by default: a tab with background work is one whose owner turned them on.
    fs.writeFileSync(path.join(h.resources, 'CONFIG', 'settings.json'), JSON.stringify({ disableBackgroundTasks: false }))
    await new Promise<void>((r) => standIn.server.listen(0, '127.0.0.1', r))
    port = (standIn.server.address() as { port: number }).port
    Object.assign(env, {
      CLAUDE_CONFIG_DIR: path.join(base, 'claude'),
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: API_KEY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
      DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    })
    app = await loadApp()
    app.composeProviders()
  }, 120_000)

  afterAll(async () => {
    app?.pm.killAllPty()
    app?.setSessionHelper(null)
    await manager?.shutdown()
    // What a failed run left: each process seen as a tab's, and anything run from this run's helper folder.
    try {
      const now = await processes()
      const helpers = helperRoot ? now.filter((p) => p.exe.toLowerCase().startsWith(helperRoot.toLowerCase())) : []
      for (const p of [...stillRunning(seen, now), ...helpers]) endTree(p.pid)
    } catch { /* the runner is thrown away after the job */ }
    standIn.server.close()
    standIn.server.closeAllConnections?.()
    for (const t of tabs.values()) t.pane.dispose()
    for (const name of Object.keys(process.env)) if (!(name in envBefore)) delete process.env[name]
    Object.assign(process.env, envBefore)
    // Only the folder this file made; a program still ending may hold a file for a moment.
    if (/^ccc-quit-held-/.test(path.basename(base))) { try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }) } catch { /* left in the worker's temp folder */ } }
  }, 120_000)

  it('the idle tab ends by itself; the tabs with background work get the three keys, no answer, and are ended at the cap; nothing of a tab is left; the next start works', async () => {
    // The app's own environment from here: a tab is given this process's variables.
    for (const name of Object.keys(process.env)) if (!KEEP_ENV.test(name)) delete process.env[name]
    Object.assign(process.env, env)
    const pathName = Object.keys(process.env).find((n) => n.toUpperCase() === 'PATH') ?? 'PATH'
    process.env[pathName] = `${path.dirname(BIN)};${process.env[pathName] ?? ''}`
    version = (execFileSync(BIN, ['--version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }).match(/\d+\.\d+\.\d+/) ?? [''])[0]
    const project = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
    const works = [...TABS.map((t) => t.id), 'quit-held-next'].map((id) => path.join(base, 'work', id))
    fs.writeFileSync(path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({
      hasCompletedOnboarding: true, lastOnboardingVersion: version, theme: 'dark', numStartups: 3, autoUpdates: false,
      hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [API_KEY.slice(-20)], rejected: [] },
      projects: Object.fromEntries(works.flatMap((w) => [[w, project], [w.replace(/\\/g, '/'), project]])),
    }, null, 2))
    // The person's own settings: the background command runs with no question.
    fs.writeFileSync(path.join(env.CLAUDE_CONFIG_DIR, 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash'] } }))
    // As the app's start does before its deploys: the scripts folder there, and passed by the check.
    fs.mkdirSync(path.join(h.resources, 'scripts'), { recursive: true })
    app.__markScriptFoldersCheckedForTests(h.resources)
    await app.deployClaudeStatuslineScript(h.resources)
    // As the app at its start: the PowerShell profile is read, so a native claude.exe starts directly.
    app.startClaudeProfileRead(() => path.join(base, 'documents'), () => true)
    await app.awaitProfileRead()
    await startHelper()
    console.log(`QUIT-HELD: Claude Code ${version}, node ${process.version}, stand-in 127.0.0.1:${port}`)

    const open: Tab[] = []
    for (const t of TABS) open.push(await openTab(t.id, t.bg))
    const idle = open.filter((t) => !t.bg)
    const busy = open.filter((t) => t.bg)
    for (const t of open) expect(h.logs.some((l) => l.includes(`Claude ${t.id} starts directly, with no PowerShell under the tab`)), `${t.id} started directly`).toBe(true)

    const all = await processes()
    const own = new Map(open.map((t) => [t.id, ownProcesses(t, all)]))
    for (const t of open) {
      const mine = own.get(t.id)!
      seen.push(...mine.own)
      console.log(`QUIT-HELD ${t.id} before: ${JSON.stringify(named(mine.own))}`)
      expect(mine.holder?.name.toLowerCase(), `${t.id}: its holder`).toBe('aicc-helper.exe')
      expect(mine.own.map((p) => p.name.toLowerCase()), `${t.id}: its CLI`).toContain('claude.exe')
      if (t.bg) expect(stillRunning(t.shell, all).map((p) => p.name.toLowerCase()), `${t.id}: its background shell is running`).toContain('sleep.exe')
    }

    // The quit, as the app runs it for its terminals.
    for (const t of open) t.writes = []
    const t0 = Date.now()
    const at = (ms: number): Promise<void> => sleep(Math.max(0, t0 + ms - Date.now()))
    const asked = async (): Promise<Record<string, boolean>> => {
      const out: Record<string, boolean> = {}
      for (const t of busy) { await settled(t.pane); out[t.id] = questionShown(rowsOf(t.pane)) }
      return out
    }
    const looks = (async () => {
      await at(700)
      const at700 = await asked()
      await at(app.SESSION_CAP_MS - 100)
      const at4900 = await asked()
      await at(app.SESSION_CAP_MS - 10)
      return { at700, at4900, upBeforeCap: Object.fromEntries(busy.map((t) => [t.id, t.exit === null])) }
    })()
    await app.endSessionsForClose({
      closeRequest: () => 1, hideWindow: () => {}, showWindow: () => {},
      gracefulExitAll: (progress) => app.pm.gracefulExitAllPty(app.SESSION_CAP_MS, progress),
    })
    const sessionsMs = Date.now() - t0
    app.pm.killAllPty()
    app.shutdownSessionHelper()
    await new Promise<void>((resolve) => {
      let held = false
      app.holdQuitForSessionHelper({ preventDefault: () => { held = true } }, () => resolve())
      if (!held) resolve()
    })
    const quitMs = Date.now() - t0
    const looked = await looks
    const left = await goneWithin(open.flatMap((t) => own.get(t.id)!.own), 10_000)
    const helpersLeft = (await processes()).filter((p) => p.exe.toLowerCase().startsWith(helperRoot.toLowerCase()))

    const reading = {
      version, sessionsMs, quitMs, leftAtFirstLook: left.first, leftGoneAfterMs: left.ms, left: named(left.left), helpersLeft: named(helpersLeft),
      records: jsonIn(path.join(helperRoot, 'store')).map((r) => r.label),
      tabs: open.map((t) => ({ id: t.id, writes: t.writes, endedMs: t.exit ? t.exit.at - t0 : null, code: t.exit?.code ?? null, questionAt700: looked.at700[t.id], questionAt4900: looked.at4900[t.id], upBeforeCap: looked.upBeforeCap[t.id], transcriptWhole: transcriptWhole(t) })),
    }
    console.log(`QUIT-HELD readings: ${JSON.stringify(reading)}`)
    if (OUT_FILE) { try { fs.writeFileSync(OUT_FILE, JSON.stringify(reading, null, 2)) } catch { /* the console has it */ } }

    for (const t of open) expect.soft(t.writes, `${t.id}: the three keys and nothing else`).toEqual(THREE_KEYS)
    for (const t of idle) {
      expect.soft(t.exit?.code, `${t.id}: ends by itself with code 0`).toBe(0)
      expect.soft(t.exit ? t.exit.at - t0 : null, `${t.id}: inside 2 s`).toBeLessThan(2000)
    }
    for (const t of busy) {
      expect.soft(looked.at700[t.id], `${t.id}: the question is up 700 ms into the quit`).toBe(true)
      expect.soft(looked.at4900[t.id], `${t.id}: and still at 4,900 ms: nothing answered it`).toBe(true)
      expect.soft(looked.upBeforeCap[t.id], `${t.id}: still running just before the cap`).toBe(true)
      expect.soft(h.logs.some((l) => l.includes(`Graceful exit timeout for ${t.id}, force killing`)), `${t.id}: ended by the cap, not by the kill that follows it`).toBe(true)
    }
    expect.soft(named(left.left), 'nothing of a tab is left running: its CLI, its background shell, its holder').toEqual([])
    expect.soft(named(left.overdue), `all of it gone within 10 s of the quit's end (${left.first.length} still ran as it ended)`).toEqual([])
    expect.soft(named(helpersLeft), 'no holder of this run is left').toEqual([])
    for (const t of open) expect.soft(transcriptWhole(t), `${t.id}: its conversation file is whole`).toBe(true)
    // The sessions' cap, then the bounded wait for the holders' answers the app's will-quit makes. A run that passed took
    // 5,044 ms, 28 ms after the sessions' part: the bound leaves the app's own 1,500 ms for it.
    expect.soft(quitMs, 'the whole quit').toBeLessThanOrEqual(app.SESSION_CAP_MS + app.QUIT_WAIT_MS)

    // The next start: a manager over the same folder, and a tab of it answers and ends.
    await startHelper()
    const next = await openTab('quit-held-next', 0)
    const nextOwn = ownProcesses(next, await processes())
    seen.push(...nextOwn.own)
    expect(nextOwn.holder?.name.toLowerCase(), 'the next start holds its tab').toBe('aicc-helper.exe')
    await app.pm.gracefulExitAllPty(app.SESSION_CAP_MS)
    app.pm.killAllPty()
    app.shutdownSessionHelper()
    const nextLeft = await goneWithin(nextOwn.own, 10_000)
    expect.soft(next.exit?.code, 'the next tab ends by itself with code 0').toBe(0)
    expect.soft(named(nextLeft.left), 'nothing of the next tab is left running').toEqual([])
    expect.soft(named(nextLeft.overdue), 'and it was gone within 10 s').toEqual([])
  }, 600_000)
})
