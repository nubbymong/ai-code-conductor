/**
 * The update with sessions open, on macOS and Linux: the sibling of
 * update-keeps-sessions.spec.ts (Windows). update-mac-linux.yml installs a
 * PUBLISHED version on a GitHub-hosted runner as a user installs it (an
 * AppImage in a folder of the user's own; on a Mac the app in Applications);
 * this spec seeds it, has it start sessions of the real Codex and Claude Code
 * (model stand-ins on loopback, made-up keys), and lets it update itself by its
 * own button.
 *
 * On Linux the new version is waited for and never helped; it is to run from
 * the same folder under its new file name, the old file gone. On a Mac the one
 * step a user takes once the app has opened the disk image (drag the new app
 * onto Applications and start it) is done here, and recorded as such.
 *
 * A Linux job installs Xvfb, as the display, and libfuse2t64, without which the
 * AppImage does not mount (update-mac-linux.yml). Nothing else of the system is
 * changed.
 *
 * Every tab is judged as one the update ended: none of its processes is left
 * over, and in the new version it is back with no click, on its own
 * conversation. One named known fault of 2.1.2 on Linux is written down as
 * known instead (update-unix-judges.ts).
 *
 * The second test takes a build instead of a published version
 * (update-mac-linux.yml, build_run): the package of a release.yml run,
 * installed the same way as a new install, with no update in it. It starts a
 * session of each assistant from a saved config (Codex on an added account's
 * own folder), quits, and is to come back to the same conversations.
 *
 * The app under test is the installed one, in the runner's own profile and
 * folders, driven through its main process's inspector (helpers/running-app.ts),
 * so this refuses every machine but a GitHub-hosted runner. Every reading is
 * written before the verdict; each fault is one named line, and one fault does
 * not stop the next reading.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { test, expect } from '@playwright/test'
import { seedCleanConfig } from './helpers/electron-app'
import { CODEX_ACCOUNT, realmDirOf, runCodexOnce, seedCodexAccount } from './helpers/codex-mode'
import { nextFirstScreen, codexAtRest, codexStandInConfig, FIRST_SCREENS, type FirstScreenAnswer } from './helpers/codex-first-screens'
import { appLog, jsonIn, readJson } from './helpers/kept-sessions'
import { claudePromptBox, claudeScreenAtRest, CLAUDE_FIRST_SCREENS } from './helpers/claude-ready'
import { alive, attachApp, under, type RunningApp } from './helpers/running-app'
import { appMains, catchesSigUsr1, endUnixTree, processState, tabProcesses, topPrograms, unixProcesses, type UnixProc } from './helpers/running-app-posix'
import { watchCover, type CoverSeen } from './helpers/restoring-cover'
import { asksAboutSavedSessions, backFaults, coverFaults, dialogFaults, heldTurnFaults, type DialogRead, type Release } from './helpers/update-judges'
import {
  errorLineFaults, idleCardFaults, isOneOfTwo, knownLeftProcess, knownLine, leftoverFaults, logTroubles, offerFaults, otherConversationFaults,
  runningFaults, sameConversationFaults, serviceCrashFaults, sessionCountFaults, stillKnown, windowProcessFaults, workReadFaults,
  type KnownLater, type LeftRead, type StoppedRead, type WindowProcessRead,
} from './helpers/update-unix-judges'
import { emptyGitHubConfig } from '../../src/shared/github-constants'
import { createMessagesStandIn } from '../integration/claude-messages-stand-in'
import { createToolStandIn, type ScriptedStep, type ToolStandInEvent } from '../integration/codex-tool-stand-in'

const MAC = process.platform === 'darwin'
const REFUSED = (MAC || process.platform === 'linux') && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
  ? null : 'this installs and starts builds, so it runs only on a GitHub-hosted macOS or Linux runner'

const FROM = process.env.UML_FROM ?? ''
const EXPECT = process.env.UML_EXPECT ?? ''
/** The update channel the old version is set to: beta or stable. */
const CHANNEL = process.env.UML_CHANNEL ?? ''
/** The file the app will download, as the reading of what is published chose it (scripts/ci/update-target-unix.cjs). */
const ASSET = process.env.UML_ASSET ?? ''
/** The installed app: the AppImage file, or the app in Applications. */
const APP = process.env.UML_APP ?? ''
const LEG = process.env.UML_LEG ?? ''
/** The number of the release.yml run whose package is installed, for the new install. */
const BUILD = process.env.UML_BUILD ?? ''
/** The commit that run built its packages from. */
const BUILD_SHA = process.env.UML_SHA ?? ''
const CODEX_DIR = process.env.UML_CODEX_DIR ?? ''
const CLAUDE_DIR = process.env.UML_CLAUDE_DIR ?? ''
const OUT = process.env.UML_OUT ?? path.resolve(__dirname, '../../test-results/update-mac-linux')

const HOME = os.homedir()
/** Where an installed build keeps its data, its resources under it, and the session helper's folders (src/main/data-paths.ts, session-helper/install.ts). */
const DATA = MAC ? path.join(HOME, 'Library', 'Application Support', 'AI Code Conductor') : path.join(HOME, '.ai-code-conductor', 'data')
const HELPER = MAC ? path.join(DATA, 'helper') : path.join(HOME, '.ai-code-conductor', 'helper')
const WORK = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'uml', LEG || 'leg')

const CODEX_KEY = 'sk-uml-made-up-not-a-key-0000000000000000000000000000'
const CLAUDE_KEY = 'sk-ant-uml-made-up-not-a-key-000000000000000000000000'
const DEAD_PROXY = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }
const TURN_MS = 90_000
/** A turn held open at the model is let go after this at the latest. */
const HOLD_MS = 4 * 60_000
/** The longest the run waits, in all, for GitHub to answer an unsigned request from the runner's address again. */
const GITHUB_WAIT_MS = 30 * 60_000
/** How long after its window is back the tab nobody touched is read again, when its card must say idle. */
const IDLE_CARD_MS = 150_000

/** A command Codex asks about before it runs it: the question that raises Needs you. */
const asks = (file: string) => ({ cmd: `node -e "require('fs').writeFileSync('${file}','x')"`, sandbox_permissions: 'require_escalated', justification: 'uml probe' })

/** The Codex model's script; the held turn waits for `held`. */
const script = (held: Promise<unknown>): Record<string, ScriptedStep> => ({
  'say-before-1': { reply: 'uml first answer' },
  'say-after-1': { reply: 'uml later answer' },
  'back-ask-1': { reply: 'uml back ask done' },
  'back-work-1': { reply: 'uml back work done' },
  'approve-cmd-2': { tool: 'exec_command', args: asks('uml-asked.txt'), reply: 'uml left question done' },
  'hold-turn-1': { reply: 'uml held answer', wait: held },
})

interface Tab {
  /** The session's id. */
  id: string
  /** What names its work folder and its saved config, where the app gives the session an id of its own. */
  key?: string
  label: string
  kind: 'codex' | 'claude'
  /** The old app's turn: what is typed, and how it is left ('done': its answer is on the screen; 'asked': its question is left open; 'working': the model has not answered yet). */
  first: { prompt: string; leave: 'done'; answer: string } | { prompt: string; leave: 'asked' } | { prompt: string; leave: 'working'; run: string }
  /** The one message it is sent in the new version. */
  back: { prompt: string; answer: string }
}
const TABS: readonly Tab[] = [
  { id: 'uml-codex-rest', label: 'Codex rest', kind: 'codex', first: { prompt: 'p11 probe say-before-1', leave: 'done', answer: 'uml first answer' }, back: { prompt: 'p11 probe say-after-1', answer: 'uml later answer' } },
  { id: 'uml-claude-rest', label: 'Claude rest', kind: 'claude', first: { prompt: 'qa say first-1', leave: 'done', answer: 'qa said first-1' }, back: { prompt: 'qa say later-1', answer: 'qa said later-1' } },
  { id: 'uml-codex-ask', label: 'Codex question', kind: 'codex', first: { prompt: 'p11 probe approve-cmd-2', leave: 'asked' }, back: { prompt: 'p11 probe back-ask-1', answer: 'uml back ask done' } },
  // Started last, so its turn is still open at the update.
  { id: 'uml-codex-work', label: 'Codex at work', kind: 'codex', first: { prompt: 'p11 probe hold-turn-1', leave: 'working', run: 'hold-turn-1' }, back: { prompt: 'p11 probe back-work-1', answer: 'uml back work done' } },
]
const CLAUDE_TAB = TABS.find((t) => t.kind === 'claude')!

/** The new install's two sessions, each started from a saved config of the same name; `id` becomes the session's own once it runs. */
const NEW_TABS: Tab[] = [
  { id: 'uml-new-codex', key: 'uml-new-codex', label: 'Codex new', kind: 'codex', first: { prompt: 'p11 probe say-before-1', leave: 'done', answer: 'uml first answer' }, back: { prompt: 'p11 probe say-after-1', answer: 'uml later answer' } },
  { id: 'uml-new-claude', key: 'uml-new-claude', label: 'Claude new', kind: 'claude', first: { prompt: 'qa say first-1', leave: 'done', answer: 'qa said first-1' }, back: { prompt: 'qa say later-1', answer: 'qa said later-1' } },
]

/** The tabs of the test that runs: the ones the window is read for and the processes are told apart by. */
let shown: readonly Tab[] = TABS

/* ---------- the record ---------- */

const readings: Record<string, unknown> = { leg: LEG, platform: process.platform, from: FROM, channel: CHANNEL, expect: EXPECT }
const faults: string[] = []
const startedAt = Date.now()
const at = () => Math.round((Date.now() - startedAt) / 1000)

function save(): void {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'readings.json'), JSON.stringify({ ...readings, faults }, null, 2))
}
function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[uml ${at()}s] ${key} ${JSON.stringify(value)?.slice(0, 2000)}`)
  save()
}
/** The app's log as it stands: kept at each fault too, for a run that is cut off before its end. */
function keepLog(): void {
  const log = appLog(DATA)
  if (log) fs.writeFileSync(path.join(OUT, 'app.log'), log.split('\n').slice(-4000).join('\n'))
}
function fault(text: string): void {
  faults.push(text)
  console.log(`[uml ${at()}s] FAULT ${text}`)
  save()
  keepLog()
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** The app's own words in a terminal it could not start a program in: no wait will change them. */
class NotStarted extends Error {}
function notStarted(screen: string): void {
  const said = screen.split('\n').find((l) => l.startsWith('Not started:'))
  if (said) throw new NotStarted(`the app did not start the session: ${said.trim()}`)
}

async function until<T>(what: string, ms: number, get: () => T | null | undefined | false | Promise<T | null | undefined | false>, every = 500): Promise<T> {
  const end = Date.now() + ms
  let last = ''
  for (;;) {
    try {
      const v = await get()
      if (v) return v
    } catch (e) {
      if (e instanceof NotStarted) throw e
      last = (e as Error).message.slice(0, 300)
    }
    if (Date.now() > end) throw new Error(`waited ${Math.round(ms / 1000)} s for ${what}${last ? ` (last: ${last})` : ''}`)
    await sleep(every)
  }
}

/* ---------- the machine ---------- */

/** A process that runs: one that has ended and is not yet collected does not. */
function running(pid: number): boolean {
  if (!alive(pid)) return false
  if (MAC) return true
  try { return !/\)\s+Z\s/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')) } catch { return false }
}

const storeRecords = () => jsonIn(path.join(HELPER, 'store'))
/** A record without the token its holder asks for: these files are uploaded. */
const withoutSecrets = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !/nonce|token|secret/i.test(k)))
const holdersOf = (t: Tab): number[] => storeRecords().filter((r) => r.label === t.id).map((r) => Number(r.pid)).filter((p) => p > 0)

/** Each tab's own work folder, by its real path. */
const folderOf = (t: Tab): string => {
  const folder = path.join(WORK, `project-${t.key ?? t.id}`)
  fs.mkdirSync(folder, { recursive: true })
  return fs.realpathSync(folder)
}

const short = (p: UnixProc) => ({ pid: p.pid, ppid: p.ppid, name: p.name, started: p.started, cmd: p.cmd.slice(0, 260) })
/** Each tab's processes, and how many of them are its assistant. */
const tabsNow = (all: UnixProc[]) => shown.map((t) => {
  const processes = tabProcesses(all, folderOf(t), holdersOf(t))
  const programs = topPrograms(all, processes, t.kind)
  return { id: t.id, label: t.label, processes, programs: programs.length, commands: programs.map((p) => p.cmd), own: programs.map((p) => ({ pid: p.pid, started: p.started })) }
})

/** The process with that id as the known-fault judge reads it, or null where there is none now. */
async function stoppedRead(pid: number): Promise<StoppedRead | null> {
  const p = (await unixProcesses()).find((q) => q.pid === pid)
  if (!p) return null
  return { pid, started: p.started, name: p.name, ppid: p.ppid, state: String((await processState(pid)).state ?? '') }
}

/** The app's own process: the AppImage's mounted program on Linux; on a Mac, the program of this app in Applications
 *  (under either of its names: a browser the app itself starts is in Applications too). */
const isApp = (p: UnixProc): boolean => MAC ? /^\/Applications\/[^/]*Conductor[^/]*\.app\/Contents\/MacOS\//.test(p.cmd) : p.exe.startsWith('/tmp/.mount_')
const appProcess = async (not = 0) => appMains(await unixProcesses(), isApp).find((p) => p.pid !== not) ?? null
/** Where the app that runs as `pid` was started from: the AppImage file it names, or its app in Applications. */
function startedFrom(p: UnixProc): string {
  if (MAC) return /^(\/Applications\/[^/]+\.app)\//.exec(p.cmd)?.[1] ?? ''
  try {
    return fs.readFileSync(`/proc/${p.pid}/environ`, 'utf8').split('\0').find((v) => v.startsWith('APPIMAGE='))?.slice('APPIMAGE='.length) ?? ''
  } catch { return '' }
}

/** What a session's login shell is to have: the model stand-in, the made-up key, no other network. */
const sessionEnv = (claudePort: number): Record<string, string> => ({
  ...DEAD_PROXY, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${claudePort}`, ANTHROPIC_API_KEY: CLAUDE_KEY,
})

/** The user's own shell profile, as a user puts a tool on their PATH: the zsh one, and the one a bash login shell reads. */
function writeProfiles(claudePort: number): string[] {
  const text = [
    '', '# update-mac-linux: TEST HARNESS ONLY, a throwaway runner',
    `export PATH="${[CODEX_DIR, CLAUDE_DIR, path.dirname(process.execPath)].join(':')}:$PATH"`,
    ...Object.entries(sessionEnv(claudePort)).map(([k, v]) => `export ${k}='${v}'`),
    '',
  ].join('\n')
  const bash = ['.bash_profile', '.bash_login', '.profile'].map((n) => path.join(HOME, n)).find((f) => fs.existsSync(f)) ?? path.join(HOME, '.profile')
  const files = [path.join(HOME, '.zprofile'), bash]
  for (const f of files) fs.appendFileSync(f, text)
  return files.map((f) => path.basename(f))
}

/** The environment the check starts the app with on Linux: this one with the two CLIs on PATH, and no key or token. */
function appEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || /^(gh_token|github_token|ccc_e2e_data_dir|claude_config_dir)$/i.test(k) || /^(ANTHROPIC_|OPENAI_|CODEX_|UML_)/i.test(k)) continue
    env[k] = v
  }
  env.PATH = [CODEX_DIR, CLAUDE_DIR, process.env.PATH ?? ''].join(':')
  return env
}

/** Start the installed app as a user starts it. */
function startApp(file: string): void {
  if (MAC) {
    execFileSync('/usr/bin/open', [file], { timeout: 60_000 })
    return
  }
  fs.mkdirSync(OUT, { recursive: true })
  const log = fs.openSync(path.join(OUT, 'app-stdout.log'), 'a')
  spawn(file, [], { env: appEnv(), cwd: HOME, detached: true, stdio: ['ignore', log, log] }).unref()
  fs.closeSync(log)
}

/** Attach once the window is up: the signal that opens the inspector ends a process that does not handle it yet. */
async function attachWhenUp(pid: number): Promise<RunningApp> {
  await until('the window process of the app', 120_000, async () => under(await unixProcesses(), pid).some((p) => /--type=renderer/.test(p.cmd)), 2_000)
  if (!MAC) await until('the app to handle the signal that opens its inspector', 30_000, () => catchesSigUsr1(fs.readFileSync(`/proc/${pid}/status`, 'utf8')))
  await sleep(3_000)
  return attachApp(pid)
}

/** A picture of the whole Mac screen: what the app's own window does not show (the opened disk image, a system question). */
function desktop(name: string): void {
  if (!MAC) return
  fs.mkdirSync(OUT, { recursive: true })
  spawnSync('/usr/sbin/screencapture', ['-x', path.join(OUT, `${name}.png`)], { timeout: 30_000 })
}

/** The mounted volume of the disk image named `asset`, and the image's path, as hdiutil knows them. */
function volumeOf(asset: string): { image: string; volume: string } | null {
  const info = execFileSync('/usr/bin/hdiutil', ['info'], { encoding: 'utf8', timeout: 60_000 })
  for (const block of info.split(/^=+$/m)) {
    const image = /^image-path\s*:\s*(.+)$/m.exec(block)?.[1].trim()
    const volume = /\t(\/Volumes\/[^\t\n]+)\s*$/m.exec(block)?.[1]
    if (image && volume && path.basename(image) === asset) return { image, volume }
  }
  return null
}

/** The downloaded file, under the app's data folder. */
function downloaded(dir: string, name: string, depth = 0): string | null {
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return null }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isFile() && e.name === name) return full
    const found = e.isDirectory() && depth < 2 ? downloaded(full, name, depth + 1) : null
    if (found) return found
  }
  return null
}

/** The crash reports macOS wrote that name the app or a CLI. Nothing is read on Linux. */
function crashFiles(): string[] {
  if (!MAC) return []
  try {
    return fs.readdirSync(path.join(HOME, 'Library', 'Logs', 'DiagnosticReports')).filter((n) => /^(AI (Code|Dev) Conductor|claude|codex|aicc).*\.(ips|crash)$/i.test(n))
  } catch { return [] }
}

/* ---------- GitHub's hourly limit ---------- */

/** The app asks GitHub for its releases with no sign-in, and a runner shares its address with others. This asks how
 *  many such requests are left (a question that costs none). */
async function githubLeft(): Promise<{ remaining: number; resetMs: number }> {
  const res = await fetch('https://api.github.com/rate_limit', { signal: AbortSignal.timeout(20_000) })
  const core = ((await res.json()) as { resources?: { core?: { remaining?: number; reset?: number } } }).resources?.core
  return { remaining: Number(core?.remaining ?? 0), resetMs: Number(core?.reset ?? 0) * 1000 }
}

/** When the app's own log last said GitHub refused it for the limit: the time the limit ends, or 0. */
const limitedUntil = (): number => {
  const said = [...appLog(DATA).matchAll(/rate-limited[^\n]*?resets at (\d{4}-\d\d-\d\dT[\d:.]+Z)/g)].pop()
  return said ? Date.parse(said[1]) : 0
}

/* ---------- the seed ---------- */

/** The made-up key's sign-in, run once on the account's folder outside the app. */
function codexSignIn(realm: string): void {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(OPENAI_|CODEX_)/i.test(k)) env[k] = v
  Object.assign(env, { CODEX_HOME: realm, PATH: [CODEX_DIR, process.env.PATH ?? ''].join(':'), ...DEAD_PROXY })
  const run = runCodexOnce(path.join(CODEX_DIR, 'codex'), ['login', '--with-api-key'], { env, cwd: WORK, input: `${CODEX_KEY}\n`, timeoutMs: 90_000 })
  if (run.status !== 0) throw new Error(`the made-up key's sign-in failed (exit ${run.status}): ${run.stderr}`)
}

/** The old version's folders as it would have written them: set up and seen at its own version, on the channel asked
 *  for, one Codex account and the four tabs that were open. */
function seed(codexPort: number): void {
  const resources = path.join(DATA, 'resources')
  const config = path.join(resources, 'CONFIG')
  const meta = path.join(config, 'app-meta.json')
  const settings = path.join(config, 'settings.json')
  const write = (file: string, value: unknown) => fs.writeFileSync(file, JSON.stringify(value, null, 2))
  // The channel as Settings saves the choice. On stable, 2.1.2 is left as a new installation of it has it.
  const chosen = CHANNEL === 'beta' ? { updateChannel: 'beta', updateChannelChosen: true }
    : FROM === '2.1.2' ? {} : { updateChannel: 'stable', updateChannelChosen: true }
  const channel = { localMachineName: 'e2e-host', ...chosen }
  if (FROM === '2.1.2') {
    // The files a 2.1.2 install wrote (tests/fixtures/upgrade/stable-2.1.2).
    for (const sub of ['CONFIG', 'insights', 'screenshots', 'skills', 'scripts', 'status']) fs.mkdirSync(path.join(resources, sub), { recursive: true })
    const fixture = path.resolve(__dirname, '../fixtures/upgrade/stable-2.1.2')
    // Codex is set up here, so its one-time introduction was seen too, stamped as that version stamps it.
    write(meta, { ...readJson(path.join(fixture, 'app-meta.json')), helloCodexSeenVersion: FROM })
    write(settings, { ...readJson(path.join(fixture, 'settings.json')), ...channel })
    // Its one notice about GitHub was seen at this version, as its setup marks it (onboarding/settle.ts).
    write(path.join(config, 'github-config.json'), { ...emptyGitHubConfig(), seenOnboardingVersion: FROM })
  } else {
    seedCleanConfig(DATA)
    const steps = ['whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility', 'accounts', 'codexSetup', 'helloCodex', 'github', 'statusline', 'builtinTools', 'transparency', 'finish']
    write(meta, {
      ...readJson(meta), setupVersion: FROM, lastSeenVersion: FROM, lastRunVersion: FROM, onboardingAppVersion: FROM, setupDone: FROM,
      lastTrainingVersion: 5, onboardingCompletedVersion: '3', completedSteps: Object.fromEntries(steps.map((s) => [s, FROM])),
    })
    write(settings, { ...readJson(settings), ...channel })
  }
  seedCodexAccount(DATA, { fake: false, domTerminal: true, method: 'apiKey' })
  // The OLD app reads this file first, and takes a schema newer than its own as damage; 2.1.2 writes 4.
  const registry = path.join(resources, 'providers', 'registry.json')
  if (FROM === '2.1.2') write(registry, { ...readJson(registry), schemaVersion: 4 })
  const projects = TABS.map(folderOf)
  codexHome(codexPort, projects)
  const sessions = TABS.map((t) => ({
    id: t.id, label: t.label, workingDirectory: folderOf(t), color: '#89b4fa', sessionType: 'local', provider: t.kind,
    ...(t.kind === 'codex' ? { providerAccountId: CODEX_ACCOUNT.accountId, codexOptions: { permissionsPreset: 'standard' } } : {}),
  }))
  write(path.join(config, 'session-state.json'), { sessions, activeSessionId: TABS[0].id, savedAt: Date.now() })
  seedClaude(projects)
  pointInstalledAt(resources)
}

/** The added account's own folder: the model is the stand-in, the folders are trusted, the made-up key is signed in. */
function codexHome(codexPort: number, projects: string[]): void {
  const realm = realmDirOf(DATA)
  fs.writeFileSync(path.join(realm, 'config.toml'), codexStandInConfig({
    comment: '# update-mac-linux: TEST HARNESS ONLY, a throwaway Codex home. The model is the loopback stand-in; no network.',
    // Named: the CLI's own default model sends its tools another way, and the stand-in would not see the turn.
    model: 'gpt-5.5',
    provider: 'uml',
    name: 'update check model stand-in (loopback test harness)',
    port: codexPort,
    noUpdateCheck: true,
    projects,
    // The offer of a newer model is marked as seen: it can come up after the composer is ready.
    tables: ['[analytics]', 'enabled = false', '', '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', ''],
  }))
  codexSignIn(realm)
}

/** Where an installed build reads which folders are its own. */
function pointInstalledAt(resources: string): void {
  fs.mkdirSync(path.join(HOME, '.ai-code-conductor'), { recursive: true })
  fs.writeFileSync(path.join(HOME, '.ai-code-conductor', 'platform-config.json'), JSON.stringify({ DataDirectory: DATA, ResourcesDirectory: resources }, null, 2))
}

/** A new install of the build as its user has set it up: the first run seen at its own version, one added Codex account
 *  and one saved config for each assistant. No session is saved: each is started from its config. */
function seedNewInstall(codexPort: number, version: string): void {
  const resources = path.join(DATA, 'resources')
  const config = path.join(resources, 'CONFIG')
  const meta = path.join(config, 'app-meta.json')
  const settings = path.join(config, 'settings.json')
  const write = (file: string, value: unknown) => fs.writeFileSync(file, JSON.stringify(value, null, 2))
  seedCleanConfig(DATA)
  const steps = ['whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility', 'accounts', 'codexSetup', 'helloCodex', 'github', 'statusline', 'builtinTools', 'transparency', 'finish']
  write(meta, {
    ...readJson(meta), setupVersion: version, lastSeenVersion: version, lastRunVersion: version, onboardingAppVersion: version, setupDone: version,
    lastTrainingVersion: 5, onboardingCompletedVersion: '3', completedSteps: Object.fromEntries(steps.map((s) => [s, version])),
  })
  write(settings, { ...readJson(settings), localMachineName: 'e2e-host' })
  seedCodexAccount(DATA, { fake: false, domTerminal: true, method: 'apiKey' })
  const projects = NEW_TABS.map(folderOf)
  codexHome(codexPort, projects)
  write(path.join(config, 'configs.json'), NEW_TABS.map((t) => ({
    id: t.key, label: t.label, workingDirectory: folderOf(t), color: '#89b4fa', identityColorKey: 'slate-blue', sessionType: 'local', provider: t.kind,
    ...(t.kind === 'codex' ? { providerAccountId: CODEX_ACCOUNT.accountId, codexOptions: { permissionsPreset: 'standard' } } : {}),
  })))
  seedClaude(projects)
  pointInstalledAt(resources)
}

/** Claude Code's first-run questions answered beforehand (the runner's own profile, which is thrown away): onboarding done, the made-up key approved, the work folders trusted. */
function seedClaude(folders: readonly string[]): void {
  const trusted = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  // The default permission mode: auto mode cannot run its check against a stand-in and asks about that first.
  const userSettings = path.join(HOME, '.claude', 'settings.json')
  fs.mkdirSync(path.dirname(userSettings), { recursive: true })
  const own = readJson(userSettings) ?? {}
  fs.writeFileSync(userSettings, JSON.stringify({ ...own, permissions: { ...((own.permissions as object | undefined) ?? {}), defaultMode: 'default' } }, null, 2))
  const file = path.join(HOME, '.claude.json')
  fs.writeFileSync(file, JSON.stringify({
    ...readJson(file), hasCompletedOnboarding: true, lastOnboardingVersion: process.env.CLAUDE_VERSION ?? '2.1.351', theme: 'dark', numStartups: 3, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [CLAUDE_KEY.slice(-20)], rejected: [] },
    projects: Object.fromEntries(folders.map((p) => [p, trusted])),
  }, null, 2))
}

/* ---------- the window's process ---------- */

/** The app window's own contents, found as the driver finds them. */
const FIND_WINDOW = "const wc = process.mainModule.require('electron').BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).map((w) => w.webContents).find((c) => /\\/renderer\\/index\\.html/.test(c.getURL()));"

/** From now on the main process keeps every window process of the app that ends; answers the app window's process id. */
const watchWindowProcess = (app: RunningApp): Promise<number> => app.main<number>(`(() => { ${FIND_WINDOW} const gone = (globalThis.__umlGone = []);
  process.mainModule.require('electron').app.on('render-process-gone', (_e, contents, details) => { gone.push({ reason: details.reason, exitCode: details.exitCode, main: contents === wc }) });
  return wc ? wc.getOSProcessId() : 0 })()`)

const readWindowProcess = (app: RunningApp): Promise<WindowProcessRead> =>
  app.main<WindowProcessRead>(`(() => { ${FIND_WINDOW} return { pid: wc ? wc.getOSProcessId() : 0, gone: globalThis.__umlGone || null } })()`)

/** What a Linux runner has of what the AppImage needs. */
function linuxHost(): Record<string, unknown> {
  return {
    libfuse2: ['/usr/lib/x86_64-linux-gnu/libfuse.so.2', '/lib/x86_64-linux-gnu/libfuse.so.2'].some((f) => fs.existsSync(f)),
    fusermount: spawnSync('sh', ['-c', 'command -v fusermount fusermount3'], { encoding: 'utf8', timeout: 30_000 }).stdout.trim().split('\n'),
  }
}

/* ---------- the window ---------- */

type Card = { state: string | null; attention: boolean; percent: string | null; pill: string | null; needGlow: boolean }
type WindowRead = {
  cards: Record<string, Card | null>
  screens: Record<string, string[]>
  resumePrompt: boolean
  cover: boolean
  notice: string | null
  dialogs: string[]
  buttons: string[]
  terminals: string[]
  /** The tab whose terminal is on screen. */
  front: string | null
}
const named = (): Array<[string, string]> => shown.map((t) => [t.id, t.label])

const readPage = (app: RunningApp): Promise<Omit<WindowRead, 'resumePrompt'>> => app.page((tabs: Array<[string, string]>) => {
  const visible = (e: HTMLElement) => e.checkVisibility({ visibilityProperty: true })
  // A version before 2.1.3 puts no session id on its card: its card is the one that says the tab's name.
  const cardOf = (id: string, label: string) => document.querySelector(`[data-session-id="${id}"].session-card`)
    ?? [...document.querySelectorAll('.session-card')].find((c) => (c.querySelector('.nm span')?.textContent ?? '').trim() === label) ?? null
  return {
    cards: Object.fromEntries(tabs.map(([id, label]) => {
      const c = cardOf(id, label)
      return [id, c ? {
        state: c.getAttribute('data-state'), attention: c.getAttribute('data-attention') === 'true',
        percent: c.querySelector('[data-testid="card-percent"]')?.textContent ?? null,
        pill: c.querySelector('[data-testid="card-state-pill"]')?.getAttribute('aria-label') ?? null,
        needGlow: !!c.querySelector('[data-testid="card-need-glow"]'),
      } : null]
    })),
    screens: Object.fromEntries(tabs.map(([id]) => [id, [...document.querySelectorAll(`[data-terminal-session="${id}"] .xterm-rows > div`)]
      .map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\s+$/, ''))])),
    cover: !!document.querySelector('[data-testid="restoring-overlay"]'),
    notice: document.querySelector('[data-testid="update-handover-notice"]')?.textContent ?? null,
    dialogs: [...document.querySelectorAll('[role="dialog"]')].map((d) => (d.textContent ?? '').slice(0, 400)),
    buttons: [...document.querySelectorAll<HTMLElement>('button')].filter(visible).map((b) => (b.textContent ?? '').trim()).filter(Boolean).slice(0, 60),
    terminals: tabs.filter(([id]) => document.querySelector(`[data-terminal-session="${id}"]`)).map(([id]) => id),
    front: tabs.find(([id]) => [...document.querySelectorAll<HTMLElement>(`[data-terminal-session="${id}"] .xterm-rows`)].some(visible))?.[0] ?? null,
  }
}, named())

const readWindow = async (app: RunningApp): Promise<WindowRead> => {
  const read = await readPage(app)
  return { ...read, resumePrompt: asksAboutSavedSessions(read.dialogs) }
}

/** The close dialog: its whole text and, where it is the Keep running one, its counts and each session it names. */
const readDialog = (app: RunningApp): Promise<(DialogRead & { text: string; buttons: string[] }) | null> => app.page(() => {
  const d = document.querySelector('[data-testid="close-dialog"]')
  if (!d) return null
  const name = (e: Element, id: string) => e.querySelector(`[data-testid="${id}"]`)?.textContent ?? ''
  return {
    text: (d.textContent ?? '').slice(0, 800),
    buttons: [...d.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim()),
    summary: d.querySelector('[data-testid="keep-running-summary"]')?.textContent ?? '',
    sessions: [
      ...[...d.querySelectorAll('[data-testid="keep-running-chip"]')].map((c) => ({ name: name(c, 'keep-running-chip-name'), kept: c.hasAttribute('data-kept') })),
      ...[...d.querySelectorAll('[data-testid="keep-running-row"]')].map((r) => ({ name: name(r, 'keep-running-row-name'), kept: !!r.querySelector('[data-testid="keep-running-row-kept"]') })),
    ],
  }
}, null)

/** Click the first element shown that `selector` names (and, with `text`, that reads exactly that). */
const click = (app: RunningApp, selector: string, text?: string): Promise<boolean> => app.page(([sel, words]: [string, string | null]) => {
  const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.checkVisibility({ visibilityProperty: true }) && (words === null || (e.textContent ?? '').trim() === words))
  if (!el) return false
  el.click()
  return true
}, [selector, text ?? null] as [string, string | null])

const clickCard = (app: RunningApp, t: Tab): Promise<boolean> => app.page(([id, label]: [string, string]) => {
  const card = document.querySelector<HTMLElement>(`[data-session-id="${id}"].session-card`)
    ?? [...document.querySelectorAll<HTMLElement>('.session-card')].find((c) => (c.querySelector('.nm span')?.textContent ?? '').trim() === label)
  card?.click()
  return !!card
}, [t.id, t.label] as [string, string])

/** Close a page a version opens with by its own primary button, never one that starts something else. */
const pressPage = (app: RunningApp): Promise<string> => app.page(() => {
  const button = [...document.querySelectorAll<HTMLElement>('button')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
    .find((e) => {
      const words = (e.textContent ?? '').trim()
      if (e.dataset.testid === 'setup-next' || e.dataset.testid === 'look-main') return true
      return e.classList.contains('cta') ? /^(Set it up|Continue|Next|Done|Finish)\b/.test(words) : /^(Continue|Got it|Done|Skip to the app)$/.test(words)
    })
  button?.click()
  return button ? (button.textContent ?? '').trim() : ''
}, null)

const type = (app: RunningApp, id: string, data: string): Promise<boolean> => app.page(([sid, d]: [string, string]) => {
  (window as unknown as { electronAPI: { pty: { write: (s: string, t: string) => void } } }).electronAPI.pty.write(sid, d)
  return true
}, [id, data] as [string, string])

const screenText = (w: WindowRead, id: string) => (w.screens[id] ?? []).join('\n')
const tail = (rows: string[]) => rows.filter((l) => l.trim() !== '').slice(-16)
const screen = async (app: RunningApp, id: string) => screenText(await readWindow(app), id)

/** Bring a tab to the front from the sidebar's Running list. */
async function show(app: RunningApp, t: Tab): Promise<void> {
  await click(app, '[data-testid="panel-tab-running"]')
  await until(`the card of ${t.label}`, 30_000, () => clickCard(app, t))
  await until(`the terminal of ${t.label}`, 30_000, async () => (await readWindow(app)).screens[t.id]?.some((l) => l.trim() !== ''))
}

/** Answer Codex's first screens as a user who trusts the app's hooks does, until its composer is ready. */
async function codexReady(app: RunningApp, t: Tab, when: string): Promise<void> {
  const answered: FirstScreenAnswer[] = []
  let hooks = ''
  let pressed = 0
  const seen: string[] = []
  await until('Codex ready for a message', 150_000, async () => {
    const rows = (await readWindow(app)).screens[t.id] ?? []
    const text = rows.join('\n')
    notStarted(text)
    if (/Hooks need review/.test(text) && !codexAtRest(text)) {
      // A key sent before Codex takes keys is lost, so a screen that has not moved is answered again.
      if (text === hooks && Date.now() - pressed < 5_000) return false
      hooks = text
      pressed = Date.now()
      await type(app, t.id, /^\s*\u203a\s*2\.\s*Trust all/m.test(text) ? '\r' : '\u001b[B')
      seen.push('hooks')
      await sleep(1_000)
      return false
    }
    const next = nextFirstScreen(rows, answered)
    if (next.act === 'answer') {
      for (const key of FIRST_SCREENS[next.kind].keys) { await type(app, t.id, key); await sleep(300) }
      await sleep(600)
      await type(app, t.id, '\r')
      answered.push({ kind: next.kind, screen: text })
      seen.push(next.kind)
      await sleep(1_500)
      return false
    }
    if (!codexAtRest(text)) return false
    await sleep(1_500)
    return codexAtRest(await screen(app, t.id))
  }).finally(() => record(`first-screens-${when}-${t.id}`, seen))
}

async function claudeReady(app: RunningApp, t: Tab, when: string): Promise<void> {
  const answered: string[] = []
  await until('Claude Code ready for a message', 150_000, async () => {
    const text = await screen(app, t.id)
    notStarted(text)
    if (claudePromptBox(text)) return claudeScreenAtRest(text)
    const first = CLAUDE_FIRST_SCREENS.find((s) => s.re.test(text) && answered.filter((a) => a === s.re.source).length < 2)
    if (first) {
      answered.push(first.re.source)
      for (const k of first.keys) { await type(app, t.id, k); await sleep(300) }
      await sleep(1_000)
    }
    return false
  }).finally(() => record(`first-screens-${when}-${t.id}`, answered))
}

const ready = (app: RunningApp, t: Tab, when: string): Promise<void> => (t.kind === 'codex' ? codexReady(app, t, when) : claudeReady(app, t, when))

/** Type a message into a session's composer and send it, the text and the Enter apart. */
async function submit(app: RunningApp, id: string, text: string): Promise<void> {
  await type(app, id, text)
  await sleep(800)
  await type(app, id, '\r')
}

/* ---------- what the CLIs wrote ---------- */

interface Conversation { id: string; folder: string; said: string[]; version?: string }

/** Every Codex conversation of the account (or of another folder): its id, the folder it was started in and the user's messages. */
function codexWrote(home: string = realmDirOf(DATA)): Conversation[] {
  const out: Conversation[] = []
  const walk = (dir: string, depth: number): void => {
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory() && depth < 4) walk(full, depth + 1)
      else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) {
        let folder = ''
        let version: string | undefined
        const said: string[] = []
        for (const line of fs.readFileSync(full, 'utf8').split('\n')) {
          let row: { type?: string; payload?: Record<string, unknown> }
          try { row = JSON.parse(line) } catch { continue }
          const p = row.payload ?? {}
          if (row.type === 'session_meta' && typeof p.cwd === 'string') folder = p.cwd
          if (row.type === 'session_meta' && typeof p.cli_version === 'string') version = p.cli_version
          // The user's words, in either of the two histories Codex writes.
          const item = p.item as { type?: string; content?: Array<{ text?: string }> } | undefined
          const words = row.type !== 'event_msg' ? ''
            : p.type === 'user_message' ? String(p.message ?? '')
              : p.type === 'item_completed' && item?.type === 'UserMessage' ? (item.content ?? []).map((c) => c?.text ?? '').join(' ') : ''
          if (words) said.push(words)
        }
        try { folder = fs.realpathSync(folder) } catch { /* as written */ }
        out.push({ id: e.name.slice(-42, -6), folder, said, version })
      }
    }
  }
  walk(path.join(home, 'sessions'), 0)
  return out
}

/** Claude Code's transcripts in one project folder of its own: each one's id (its file name) and the user's messages. */
function claudeIn(name: string): Conversation[] {
  const dir = path.join(HOME, '.claude', 'projects', name)
  let files: string[] = []
  try { files = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')) } catch { return [] }
  return files.map((n) => {
    const said: string[] = []
    let version: string | undefined
    for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) {
      let row: { type?: string; version?: unknown; message?: { role?: string; content?: unknown } }
      try { row = JSON.parse(line) } catch { continue }
      if (typeof row.version === 'string') version = row.version
      if (row.type !== 'user' || row.message?.role !== 'user') continue
      const c = row.message.content
      said.push(typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: { type?: string; text?: string }) => (b?.type === 'text' ? b.text ?? '' : '')).join(' ') : '')
    }
    return { id: n.slice(0, -'.jsonl'.length), folder: name, said, version }
  })
}

function claudeAll(): Conversation[] {
  let names: string[] = []
  try { names = fs.readdirSync(path.join(HOME, '.claude', 'projects')) } catch { return [] }
  return names.flatMap(claudeIn)
}

const everyConversation = (): Conversation[] => [...codexWrote(), ...claudeAll()]
const conversationsOf = (t: Tab): Conversation[] => t.kind === 'codex'
  ? codexWrote().filter((c) => c.folder === folderOf(t))
  : claudeIn(folderOf(t).replace(/[^A-Za-z0-9]/g, '-'))

/* ---------- the steps ---------- */

/** What a failed step leaves to read: the window's picture and text. */
async function evidence(app: RunningApp | null, tag: string): Promise<void> {
  desktop(`desktop-${tag}`)
  if (!app) return
  try {
    await app.screenshot(path.join(OUT, `${tag}.png`))
    const w = await readWindow(app)
    record(`evidence-${tag}`, { dialogs: w.dialogs, buttons: w.buttons, screens: Object.fromEntries(Object.entries(w.screens).map(([k, v]) => [k, tail(v)])) })
  } catch (e) {
    record(`evidence-${tag}`, `the window did not answer: ${(e as Error).message}`)
  }
}

/** One step of the reading: a failure is a named fault, and the next step runs. */
async function step(name: string, app: RunningApp | null, run: () => Promise<void>): Promise<boolean> {
  try {
    await run()
    return true
  } catch (e) {
    fault(`${name}: ${(e as Error).message.slice(0, 600)}`)
    await evidence(app, name.replace(/[^a-z0-9]+/gi, '-').slice(0, 40))
    return false
  }
}

const updateLines = () => appLog(DATA).split('\n').filter((l) => /\[(update|github-update)\]/i.test(l)).slice(-40).map((l) => l.slice(0, 300))

test.describe('The update with sessions running (macOS and Linux, a GitHub runner only)', () => {
  test.skip(REFUSED !== null || !FROM, REFUSED ?? 'UML_FROM names the version to update from (update-mac-linux.yml)')

  test(`sessions of a published version are back after its own update (${LEG})`, async () => {
    test.setTimeout(41 * 60_000)
    const events: Array<ToolStandInEvent & { at: number }> = []
    let letGo = (): void => undefined
    const held = new Promise<void>((r) => { letGo = r })
    // Who let the held turn go, and when, written once: the tab at work proves nothing if its turn ended before the old app did.
    let released: Release | null = null
    const release = (by: string): void => { released ??= { at: at(), by }; letGo() }
    let holdTimer: NodeJS.Timeout | undefined
    const codexStandIn = createToolStandIn(script(held), (e) => { events.push({ ...e, at: at() }) })
    const claudeStandIn = createMessagesStandIn({ slowMs: 20_000 })
    let app: RunningApp | null = null
    let oldPid = 0
    let newPid = 0
    let clickedAt = ''
    let quitAt = ''
    // The known fault of 2.1.2 on Linux: the process, the faults held for it, and what each later reading found.
    const known: { process: LeftRead | null; held: string[]; later: KnownLater } = { process: null, held: [], later: { halfMinute: null, newVersion: null, afterQuit: null } }
    try {
      if (CHANNEL !== 'beta' && CHANNEL !== 'stable') throw new Error('UML_CHANNEL is not beta or stable')
      for (const [name, value] of Object.entries({ UML_EXPECT: EXPECT, UML_ASSET: ASSET, UML_APP: APP, UML_LEG: LEG, UML_CODEX_DIR: CODEX_DIR, UML_CLAUDE_DIR: CLAUDE_DIR })) {
        if (!value) throw new Error(`${name} is not set`)
      }
      if (!fs.existsSync(APP)) throw new Error(`the installed app is not at ${APP}`)
      const codexPort = await codexStandIn.listen()
      await new Promise<void>((r) => claudeStandIn.server.listen(0, '127.0.0.1', r))
      const claudePort = (claudeStandIn.server.address() as { port: number }).port
      fs.mkdirSync(WORK, { recursive: true })
      if (!MAC) record('linux-host', linuxHost())
      seed(codexPort)
      const profiles = writeProfiles(claudePort)
      const shell = process.env.SHELL || (MAC ? '/bin/zsh' : '/bin/bash')
      const probe = spawnSync(shell, ['-l', '-c', 'command -v codex; command -v claude; echo "$ANTHROPIC_BASE_URL"'], { encoding: 'utf8', timeout: 60_000 })
      record('login-shell', { shell, profiles, said: probe.stdout?.trim().split('\n'), status: probe.status })
      const crashesBefore = crashFiles()
      let waited = 0
      const limit = await githubLeft().catch(() => null)
      record('github-limit', limit)
      if (limit && limit.remaining < 10) {
        const wait = limit.resetMs + 15_000 - Date.now()
        if (wait > GITHUB_WAIT_MS) throw new Error(`not driven: GitHub takes no unsigned request from this runner's address for ${Math.round(wait / 60_000)} more minutes`)
        record('waiting-for-github', { minutes: Math.round(wait / 60_000) })
        await sleep(Math.max(0, wait))
        waited += Math.max(0, wait)
      }

      /* a. The old version, started as a user starts it. */
      startApp(APP)
      const oldProc = await until('the installed app to run', 90_000, () => appProcess(), 1_000)
      oldPid = oldProc.pid
      record('old-app-process', { pid: oldPid, from: startedFrom(oldProc) })
      app = await attachWhenUp(oldPid)
      const old = app
      const oldVersion = await old.main<string>("process.mainModule.require('electron').app.getVersion()")
      record('old-app', { version: oldVersion, shell: await old.main<string>("process.env.SHELL || ''") })
      if (oldVersion !== FROM) fault(`the old app says ${oldVersion}, not ${FROM}: the update read is not the one named`)
      await step('the old window', old, async () => {
        await until('the old window', 120_000, () => old.page(() => true, null), 500)
        const closed: string[] = []
        const asked = await until('the question about saved sessions, or their tabs', 120_000, async () => {
          const w = await readWindow(old)
          if (w.resumePrompt) return 'asked'
          if (w.terminals.length) return 'tabs'
          if (w.dialogs.some((d) => /^New: GitHub sidebar/.test(d)) && await click(old, '[role="dialog"] button', 'Later')) closed.push('Later')
          if (!w.cover) { const button = await pressPage(old); if (button) closed.push(button) }
          return null
        }, 1_000)
        record('old-window', { asked, closed })
        if (asked === 'asked') await until('its Resume button', 20_000, async () => (await click(old, '[data-testid="resume-window-resume"]')) || (await click(old, '[role="dialog"] button', 'Resume')))
      })
      for (const t of TABS) {
        // A tab that cannot be set up is a fault of its own, and the update is still read.
        try {
          await show(old, t)
          await ready(old, t, 'old')
          await submit(old, t.id, t.first.prompt)
          const first = t.first
          if (first.leave === 'done') await until(`the answer of ${t.label} on its screen`, TURN_MS, async () => (await screen(old, t.id)).includes(first.answer))
          else if (first.leave === 'asked') {
            await until(`the question of ${t.label} on its screen`, TURN_MS, async () => /Would you like to run the following command\?/.test(await screen(old, t.id)))
            await sleep(3_000)
            record(`old-card-${t.id}`, (await readWindow(old)).cards[t.id])
          } else {
            await until(`the turn of ${t.label} at the model`, TURN_MS, () => events.some((e) => e.run === first.run))
            holdTimer = setTimeout(() => release('the timer'), HOLD_MS)
          }
          await sleep(2_000)
          record(`old-screen-${t.id}`, tail((await readWindow(old)).screens[t.id] ?? []))
        } catch (e) {
          fault(`before the update, ${t.label}: ${(e as Error).message.slice(0, 600)}`)
          await evidence(old, `before-${t.id}`)
        }
      }
      await step('the tab in front before the update', old, () => show(old, TABS[0]))
      await old.screenshot(path.join(OUT, 'old-window.png'))
      const before = tabsNow(await unixProcesses())
      const beforeConversations = Object.fromEntries(TABS.map((t) => [t.id, conversationsOf(t)]))
      const beforeEvery = everyConversation().map((c) => c.id)
      const oldWindow = await readWindow(old)
      record('before', {
        tabs: before.map((t) => ({ label: t.label, programs: t.programs, processes: t.processes.map(short), conversations: beforeConversations[t.id] })),
        cards: oldWindow.cards, terminals: oldWindow.terminals, holders: storeRecords().map(withoutSecrets),
      })
      for (const t of before) {
        if (t.programs !== 1) fault(`before the update, ${t.label}: ${t.programs} programs run for it`)
        if (beforeConversations[t.id].length !== 1) fault(`before the update, ${t.label}: it has ${beforeConversations[t.id].length} conversations`)
      }

      /* b. The update, by the old version's own buttons. */
      const PILL = 'button[title*="click to install and restart"]'
      // The offer is the button in the bottom bar, or, after Check now, the one Settings shows in that place.
      const offered = () => old.page((sel: string) => {
        const pill = document.querySelector(sel)?.getAttribute('title')
        if (pill) return pill
        const install = [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.checkVisibility({ visibilityProperty: true }) && (b.textContent ?? '').trim() === 'Install now')
        return install ? `Settings, Install now: ${(install.parentElement?.textContent ?? '').trim()}` : ''
      }, PILL)
      let title = await until('the update the app offers by itself', 60_000, offered).catch(() => '')
      const byItself = !!title
      // The log as it stands before the check presses anything: only this excuses an offer that did not come.
      const logBeforeCheckNow = appLog(DATA)
      // As a user does where nothing is offered: Check now in Settings, again once GitHub takes requests again.
      for (let attempt = 1; !title && attempt <= 3; attempt++) {
        record(`update-check-${attempt}`, { log: updateLines().slice(-6) })
        const reset = limitedUntil()
        if (attempt > 1 && reset > Date.now()) {
          const wait = reset + 15_000 - Date.now()
          if (waited + wait > GITHUB_WAIT_MS) break
          record('waiting-for-github', { minutes: Math.round(wait / 60_000) })
          await sleep(wait)
          waited += wait
        }
        await click(old, '[data-tour="nav-settings"]')
        await until('Check now in Settings', 30_000, async () => (await offered()) || (await click(old, 'button', 'Check now')) || (await click(old, 'nav button', 'General') && false))
        title = await until('the update the app offers after Check now', 90_000, offered).catch(() => '')
      }
      if (!title) {
        throw new Error(limitedUntil() > startedAt
          ? 'not driven: GitHub refused the app\'s update check for the hourly limit of this runner\'s address'
          : 'update: the app offered no update, by itself or after Check now')
      }
      record('update-offered', { byItself, title, expect: EXPECT })
      for (const why of offerFaults(FROM, byItself, logBeforeCheckNow)) fault(why)
      await old.screenshot(path.join(OUT, 'old-offer.png'))
      // The turn at work, read while its tab is in front (a hidden terminal does not repaint), just before the click.
      const atWork = TABS.find((t) => t.first.leave === 'working')!
      let gaveUp = false
      await step('the turn at work, before the click', old, async () => {
        await show(old, atWork)
        await sleep(2_000)
        const w = await readWindow(old)
        const rows = w.screens[atWork.id] ?? []
        record('at-work-before-the-click', { front: w.front, rows: tail(rows) })
        gaveUp = rows.some((l) => /stream disconnected|stream error|timed out/i.test(l))
        for (const why of workReadFaults(atWork.label, w.front === atWork.id, rows)) fault(why)
      })
      await step('the tab in front again', old, () => show(old, TABS[0]))
      // Showing a tab leaves Settings, where an offer found after Check now stands: opened again at once.
      if (!byItself) await click(old, '[data-tour="nav-settings"]')
      await until('the offer, still there', 20_000, offered).catch(async () => {
        await click(old, '[data-tour="nav-settings"]')
        return until('the offer in Settings again', 30_000, offered)
      })
      clickedAt = new Date().toISOString()
      if (!(await click(old, PILL)) && !(await click(old, 'button', 'Install now'))) throw new Error('update: the offer was gone when it was pressed')
      await until('the dialog before the update', 30_000, async () => await readDialog(old))
      // The counts come with main's answer.
      await sleep(3_000)
      await old.screenshot(path.join(OUT, 'old-update-dialog.png'))
      const dialog = await readDialog(old)
      record('update-dialog', dialog)
      // Before 2.1.3 the dialog gives a count; from it, each session and whether it is kept. None is kept here.
      const said = FROM === '2.1.2' ? sessionCountFaults(dialog?.text ?? '', TABS.length) : dialogFaults(dialog, TABS.map((t) => ({ label: t.label, ends: true })))
      for (const why of said) fault(why)
      await until('the button that saves the sessions and updates', 15_000, () => click(old, '[data-testid="close-dialog-save"]'))
      // Let the click be taken, then leave: an app with a debugger on it does not exit.
      await sleep(1_500)
      old.detach()
      app = null
      const clicked = at()
      await until('the old app to end', 600_000, () => !running(oldPid), 1_000)
      record('old-app-ended', { seconds: at() - clicked, update: updateLines() })
      desktop('desktop-old-ended')
      // The turn held at the model ends with the app that asked it.
      release('the old app ended')
      record('held-turn-released', released)
      for (const why of heldTurnFaults(released, gaveUp)) fault(why.replace(/^R10:/, 'update:'))

      /* The old sessions' processes, ten seconds after the app that held them. */
      const left = async () => {
        await sleep(10_000)
        const now = await unixProcesses()
        const why = leftoverFaults(before, now)
        // Read, not judged: what else from Applications runs once the old app has ended (no session's process).
        const elsewhere = [...new Set(now.filter((p) => !isApp(p)).map((p) => /^\/Applications\/([^/]+\.app)\//.exec(p.cmd)?.[1] ?? '').filter(Boolean))]
        const still = before.flatMap((t) => t.processes.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started)).map((p) => ({ ...p, tab: t.label })))
        const read = async () => Promise.all(still.map((p) => processState(p.pid)))
        const first = await read()
        record('left-over', { faults: why, still: still.map(short), otherApplications: elsewhere })
        // What the known fault causes is held until every later reading has found that process as it was.
        known.process = knownLeftProcess(FROM, process.platform, CLAUDE_TAB.label, still.map((p, i) => (
          { tab: p.tab, pid: p.pid, started: p.started, name: p.name, ppid: Number(first[i].ppid), state: String(first[i].state ?? '') })))
        const without = known.process ? leftoverFaults(before, now.filter((q) => q.pid !== known.process!.pid)) : why
        for (const w of why) {
          if (without.includes(w)) fault(w)
          else known.held.push(w)
        }
        if (still.length) {
          // Whether what was left goes on working, or goes by itself a little later.
          await sleep(30_000)
          record('left-over-processes', { atTenSeconds: first, thirtySecondsLater: await read() })
          if (known.process) known.later.halfMinute = await stoppedRead(known.process.pid)
        }
      }

      /* c. The new version. */
      let started: UnixProc | null = null
      let installed = APP
      if (MAC) {
        await left()
        let mounted = await until('the downloaded disk image opened by the app', 90_000, () => volumeOf(ASSET), 2_000).catch(() => null)
        record('mac-image', { byTheApp: !!mounted, ...mounted })
        if (!mounted) {
          fault('update: the app did not open the disk image it downloaded (no volume from it is mounted after it ended)')
          const file = downloaded(path.join(DATA, 'updates'), ASSET)
          if (!file) throw new Error('update: the downloaded disk image is not under the app\'s data folder')
          execFileSync('/usr/bin/open', [file], { timeout: 60_000 })
          mounted = await until('the volume of the downloaded image', 90_000, () => volumeOf(ASSET), 2_000)
        }
        const volume = mounted.volume
        const bundle = fs.readdirSync(volume).find((n) => n.endsWith('.app'))
        if (!bundle) throw new Error(`update: there is no app on the volume ${volume}`)
        installed = path.join('/Applications', bundle)
        // THE USER'S STEP, done by the check: drag the new app onto Applications (which replaces one of the same name), then start it.
        const replaced = fs.existsSync(installed)
        if (replaced) execFileSync('/bin/rm', ['-rf', installed], { timeout: 60_000 })
        execFileSync('/usr/bin/ditto', [path.join(volume, bundle), installed], { timeout: 300_000 })
        const applications = fs.readdirSync('/Applications').filter((n) => /Conductor/i.test(n))
        record('mac-user-step', { by: 'the check, as the user does', from: path.join(volume, bundle), to: installed, replaced, applications })
        if (installed !== APP) fault(`update: on a Mac the new app is "${bundle}", so dragging it to Applications does not replace "${path.basename(APP)}": both are there, and the old one still starts ${FROM}`)
        startApp(installed)
        started = await until('the new app to run', 90_000, async () => {
          const p = await appProcess(oldPid)
          return p && startedFrom(p) === installed ? p : null
        }, 1_000)
      } else {
        // Seen, not helped: the old app is to start the new one itself.
        started = await until('the new version, started by the old app', 180_000, () => appProcess(oldPid), 2_000).catch(() => null)
        await left()
        if (!started) {
          fault('update: the new version did not start by itself within 180 s of the old app ending')
          const file = path.join(path.dirname(APP), ASSET)
          startApp(fs.existsSync(file) ? file : APP)
          started = await until('the app, started as a user starts it', 60_000, () => appProcess(oldPid), 1_000)
        }
      }
      newPid = started.pid
      app = await attachWhenUp(newPid)
      const next = app
      // The AppImage file the new app itself names.
      const from = MAC ? startedFrom(started) : await next.main<string>("process.env.APPIMAGE || ''")
      const folder = fs.readdirSync(path.dirname(APP)).filter((n) => /Conductor|\.AppImage/i.test(n))
      record('new-app-process', { pid: newPid, from, before: APP, samePath: from === APP, folder })
      if (!MAC) {
        // The same folder. The published name holds the version, so the new file has the new name and the old one is gone.
        if (path.dirname(from) !== path.dirname(APP)) fault(`update: the new version runs from ${from}, not from the folder the old one was in (${path.dirname(APP)})`)
        if (path.basename(from) !== ASSET) fault(`update: the new version runs from a file named ${path.basename(from)}, not ${ASSET}`)
        if (from !== APP && fs.existsSync(APP)) fault(`update: the old AppImage is still there beside the new one (${path.basename(APP)})`)
      }
      const version = await next.main<string>("process.mainModule.require('electron').app.getVersion()")
      record('new-app', { version })
      if (version !== EXPECT) fault(`update: the app that came up says ${version}, not ${EXPECT}`)

      /* d. What the window shows with no click on any tab. */
      await until('the new window answers', 120_000, () => next.page(() => true, null), 250)
      await next.page(watchCover, null)
      let windowPid = 0
      await step('the window process when the window is back', next, async () => {
        windowPid = await watchWindowProcess(next)
        record('window-process-when-back', { pid: windowPid })
      })
      await next.screenshot(path.join(OUT, 'new-window.png'))
      let seenPrompt = false
      const closed: Array<{ second: number; button: string }> = []
      const notices: string[] = []
      const back = Date.now()
      let lastPress = 0
      // Sixty seconds at least, and longer while pages are still being closed.
      while (Date.now() - back < 60_000 || (Date.now() - lastPress < 15_000 && Date.now() - back < 180_000)) {
        const w = await readWindow(next)
        if (w.resumePrompt && !seenPrompt) {
          seenPrompt = true
          await next.screenshot(path.join(OUT, 'new-resume-prompt.png'))
          fault('update: the new version asked whether to resume before it brought the tabs back')
          if (!(await click(next, '[data-testid="resume-window-resume"]'))) await click(next, '[role="dialog"] button', 'Resume')
          lastPress = Date.now()
        }
        if (w.notice && !notices.includes(w.notice)) notices.push(w.notice)
        if (!w.cover) {
          const button = await pressPage(next)
          if (button) {
            lastPress = Date.now()
            closed.push({ second: Math.round((lastPress - back) / 1000), button })
            await sleep(500)
            await next.screenshot(path.join(OUT, `new-page-${closed.length}.png`)).catch(() => undefined)
          }
        }
        await sleep(1_000)
      }
      const cover = await next.page(() => (window as unknown as { __cover?: CoverSeen }).__cover ?? null, null)
      const pageStillUp = await next.page(() => [...document.querySelectorAll<HTMLElement>('.ob-root, [data-testid^="setup-page-"], [data-testid="look-frame"]')].some((e) => e.checkVisibility({ visibilityProperty: true })), null)
      let quiet = await readWindow(next)
      record('opening-pages', { closed, pageStillUp, cover })
      record('restoring-cover', 'not covered by this check: it looks once the tabs are back, so only a cover that stays up would be seen')
      for (const why of coverFaults({ cover, coverStillUp: quiet.cover, pageStillUp })) fault(why)
      await next.screenshot(path.join(OUT, 'new-after-60s.png'))
      desktop('desktop-new-after-60s')
      if (Object.values(quiet.cards).every((c) => c === null)) {
        // The sidebar shows another list: the Running one is opened (no tab is clicked).
        record('running-list-opened', await click(next, '[data-testid="panel-tab-running"]'))
        await sleep(3_000)
        quiet = await readWindow(next)
      }
      const nowRun = tabsNow(await unixProcesses())
      record('after-60s-no-click', {
        cards: quiet.cards, terminals: quiet.terminals, front: quiet.front, notices, dialogs: quiet.dialogs, resumePrompt: seenPrompt,
        screens: Object.fromEntries(Object.entries(quiet.screens).map(([k, v]) => [k, tail(v)])),
        tabs: nowRun.map((t) => ({ label: t.label, programs: t.programs, commands: t.commands.map((c) => c.slice(0, 260)) })),
      })
      for (const t of TABS) {
        if (!quiet.cards[t.id] || !quiet.terminals.includes(t.id)) fault(`update: the tab ${t.label} is not back after the new version is up, with no click`)
      }
      if (known.process) known.later.newVersion = { process: await stoppedRead(known.process.pid), programs: nowRun.find((t) => t.label === CLAUDE_TAB.label)?.own ?? [] }
      for (const t of nowRun) {
        for (const why of runningFaults([t])) {
          if (known.process && t.label === known.process.tab && isOneOfTwo(t.own, known.process)) known.held.push(why)
          else fault(why)
        }
      }
      for (const why of otherConversationFaults(nowRun.map((t) => ({ label: t.label, own: beforeConversations[t.id].map((c) => c.id), commands: t.commands })))) fault(why)

      /* The Claude tab nobody touched, read again well after the window is back and before the first click on a tab. */
      await step('the card of the tab nobody touched', next, async () => {
        await sleep(Math.max(0, back + IDLE_CARD_MS - Date.now()))
        const later = await readWindow(next)
        const second = Math.round((Date.now() - back) / 1000)
        record('untouched-cards-later', { second, front: later.front, cards: later.cards })
        for (const why of idleCardFaults(CLAUDE_TAB.label, later.cards[CLAUDE_TAB.id], second)) fault(why)
      })

      /* e. Each tab on its own earlier conversation, and one message more. */
      for (const t of TABS) {
        await step(`${t.label} after the update`, next, async () => {
          await show(next, t)
          await sleep(3_000)
          record(`first-show-${t.id}`, tail((await readWindow(next)).screens[t.id] ?? []))
          await ready(next, t, 'new')
          const first = t.first
          const earlier = await until('the earlier message', 45_000, async () => (await screen(next, t.id)).includes(first.prompt)).catch(() => false)
          const answer = first.leave === 'done' ? (await screen(next, t.id)).includes(first.answer) : null
          record(`earlier-${t.id}`, { messageOnScreen: earlier, answerOnScreen: answer, rows: tail((await readWindow(next)).screens[t.id] ?? []) })
          if (!earlier) fault(`update: the earlier message of ${t.label} is not on its screen after it is back`)
          if (answer === false) fault(`update: the earlier answer of ${t.label} is not on its screen after it is back`)
          await submit(next, t.id, t.back.prompt)
          await until(`the answer to the new message of ${t.label} on its screen`, TURN_MS, async () => (await screen(next, t.id)).includes(t.back.answer))
            .catch((e: Error) => fault(`update: ${e.message}`))
          await sleep(5_000)
          await next.screenshot(path.join(OUT, `new-tab-${t.id}.png`))
          const conversations = conversationsOf(t)
          record(`after-${t.id}`, { conversations, rows: tail((await readWindow(next)).screens[t.id] ?? []) })
          for (const why of backFaults(t.label, conversations, first.prompt, t.back.prompt)) fault(why)
          for (const why of sameConversationFaults(t.label, beforeConversations[t.id].map((c) => c.id), conversations, first.prompt)) fault(why)
        })
      }
      const added = everyConversation().filter((c) => !beforeEvery.includes(c.id))
      record('conversations-started-after', added)
      if (added.length) fault(`update: ${added.length} new conversations were started after the update`)

      await step('the window process at the end', next, async () => {
        const end = await readWindowProcess(next)
        record('window-process-at-end', { whenBack: windowPid, ...end })
        for (const why of windowProcessFaults(windowPid, end)) fault(why)
      })

      /* f. The app is closed as a user quits it (what Cmd+Q asks of it). */
      await step('quitting at the end', next, async () => {
        const open = tabsNow(await unixProcesses())
        quitAt = new Date().toISOString()
        await next.main("(setTimeout(() => process.mainModule.require('electron').app.quit(), 300), true)")
        const shown = await until('the close dialog', 15_000, async () => await readDialog(next)).catch(() => null)
        record('quit-dialog', shown)
        if (shown) {
          await next.screenshot(path.join(OUT, 'quit-dialog.png'))
          await click(next, '[data-testid="close-dialog-discard"]')
          await sleep(1_500)
        }
        next.detach()
        app = null
        const asked = at()
        await until('the app to end after it is quit', 90_000, () => !running(newPid), 1_000)
        record('quit', { seconds: at() - asked })
        await sleep(10_000)
        const now = await unixProcesses()
        const still = open.flatMap((t) => t.processes.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started)).map((p) => ({ tab: t.label, ...short(p) })))
        record('after-quit', { left: still, mains: appMains(now, isApp).map((p) => p.pid) })
        const k = known.process
        if (k) known.later.afterQuit = await stoppedRead(k.pid)
        if (still.length) {
          const why = `quit: processes of the sessions are left over after the app ended (${still.map((p) => `${p.tab}: ${p.name} ${p.pid}`).join(', ')})`
          if (k && still.length === 1 && still[0].pid === k.pid && still[0].started === k.started) known.held.push(why)
          else fault(why)
        }
      })
      const crashes = crashFiles().filter((n) => !crashesBefore.includes(n))
      record('crash-files', MAC
        ? { covers: 'the reports macOS itself wrote to Library/Logs/DiagnosticReports that name the app or a CLI; a process that is ended may leave none', files: crashes }
        : 'not read on Linux; a window process that ends is judged instead')
      if (crashes.length) fault(`crash: ${crashes.length} crash files appeared (${crashes.slice(0, 4).join(', ')})`)
    } catch (e) {
      fault(`stopped: ${(e as Error).message.slice(0, 900)}`)
      await evidence(app, 'stopped')
    } finally {
      // The known fault: its one line, or, where a later reading did not find that process as it was, the faults held for it.
      if (known.process && stillKnown(known.process, known.later)) {
        readings.known = knownLine(known.process, known.held)
        console.log(`[uml ${at()}s] ${readings.known}`)
        save()
      } else for (const why of known.held) fault(why)
      try {
        const log = appLog(DATA)
        const troubles = logTroubles(log)
        const cut = (l: string) => l.slice(0, 500)
        record('log-errors', {
          updateClickedAt: clickedAt, count: troubles.errors.length,
          oldVersion: troubles.errors.filter((l) => !clickedAt || l.slice(1, 25) <= clickedAt).slice(-40).map(cut),
          afterTheClick: troubles.errors.filter((l) => clickedAt && l.slice(1, 25) > clickedAt).slice(-60).map(cut),
        })
        record('log-warnings', troubles.warnings.filter((l) => clickedAt && l.slice(1, 25) > clickedAt).slice(-60).map(cut))
        record('old-app-exit-line', !clickedAt ? 'not read: the update was not pressed'
          : log.includes('[update] Exiting app for installer') ? 'in app.log' : 'not in app.log, so a clean end of the old app is not shown')
        for (const why of serviceCrashFaults(log, EXPECT, quitAt)) fault(why)
        // Each error line after the click is a fault; before it (the old version at work) only what was not caught.
        for (const why of errorLineFaults(log, clickedAt)) fault(why)
        for (const line of troubles.crashes.filter((l) => !clickedAt || l.slice(1, 25) <= clickedAt).slice(0, 5)) fault(`crash: ${line.slice(0, 200)}`)
        record('log-update', updateLines())
        record('stand-in', events.map((e) => ({ run: e.run, step: e.step, at: e.at })))
        record('claude-stand-in', claudeStandIn.seen)
        keepLog()
        fs.writeFileSync(path.join(OUT, 'store-records.json'), JSON.stringify(storeRecords().map(withoutSecrets), null, 2))
        const saved = path.join(DATA, 'resources', 'CONFIG', 'session-state.json')
        if (fs.existsSync(saved)) fs.copyFileSync(saved, path.join(OUT, 'saved-tabs.json'))
      } catch (e) {
        fault(`the readings were not all kept: ${(e as Error).message.slice(0, 300)}`)
      }
      app?.detach()
      if (holdTimer) clearTimeout(holdTimer)
      release('the end of the run')
      // Only what this run started: the app, and what its tabs ran.
      try {
        for (const pid of [oldPid, newPid]) if (pid && running(pid)) await endUnixTree(pid)
        for (const t of tabsNow(await unixProcesses())) for (const p of t.processes) await endUnixTree(p.pid)
      } catch (e) {
        console.log(`[uml] not everything was ended: ${(e as Error).message}`)
      }
      await codexStandIn.close().catch(() => undefined)
      claudeStandIn.server.closeAllConnections()
      await new Promise<void>((r) => claudeStandIn.server.close(() => r()))
      save()
    }
    expect(faults, `the faults the update check found:\n${faults.join('\n')}`).toEqual([])
  })
})

/* ---------- a new install of a build ---------- */

/** The files a process runs, as the system names them: its program on Linux; on a Mac what lsof lists as its texts. */
function programFiles(pid: number): string[] {
  try {
    if (!MAC) return [fs.readlinkSync(`/proc/${pid}/exe`)]
    return execFileSync('/usr/sbin/lsof', ['-n', '-P', '-a', '-p', String(pid), '-d', 'txt', '-F', 'n'], { encoding: 'utf8', timeout: 60_000 })
      .split('\n').filter((l) => l.startsWith('n')).map((l) => l.slice(1))
  } catch { return [] }
}

/** The session ids that have a terminal in the window. */
const terminalIds = (app: RunningApp): Promise<string[]> => app.page(() => [...new Set([...document.querySelectorAll('[data-terminal-session]')]
  .map((e) => e.getAttribute('data-terminal-session') ?? '').filter(Boolean))], null)

/** The installed app started as a user starts it: it is to run from the installed place and to be the build. */
async function launch(tag: string, pids: number[]): Promise<{ app: RunningApp; pid: number; windowPid: number }> {
  startApp(APP)
  const proc = await until(`the installed app to run (${tag})`, 90_000, () => appProcess(), 1_000)
  pids.push(proc.pid)
  const from = startedFrom(proc)
  record(`app-process-${tag}`, { pid: proc.pid, from })
  if (from !== APP) fault(`install: the app runs from ${from || 'a place that was not read'}, not from where it was installed (${APP})`)
  const app = await attachWhenUp(proc.pid)
  const version = await app.main<string>("process.mainModule.require('electron').app.getVersion()")
  record(`app-version-${tag}`, version)
  if (version !== EXPECT) fault(`install: the app says ${version}, not ${EXPECT}`)
  await until('the window answers', 120_000, () => app.page(() => true, null), 500)
  return { app, pid: proc.pid, windowPid: await watchWindowProcess(app) }
}

/** What a start shows before the sidebar can be used: a page is closed by its own primary button, and the question
 *  about saved sessions is answered with Resume. Where sessions are saved (`saved`), the window is not ready until
 *  that question was answered or their terminals are there: it can come up after the sidebar. Says whether it was asked. */
async function pastOpening(app: RunningApp, tag: string, saved = false): Promise<boolean> {
  const closed: string[] = []
  let asked = false
  let standing = 0
  await until(`the window ready for the user (${tag})`, 180_000, async () => {
    const w = await readWindow(app)
    if (w.resumePrompt) {
      asked = true
      if (!(await click(app, '[data-testid="resume-window-resume"]'))) await click(app, '[role="dialog"] button', 'Resume')
      standing = 0
      return false
    }
    if (w.dialogs.some((d) => /^New: GitHub sidebar/.test(d)) && await click(app, '[role="dialog"] button', 'Later')) {
      closed.push('Later')
      standing = 0
      return false
    }
    if (!w.cover) {
      const button = await pressPage(app)
      if (button) {
        closed.push(button)
        standing = 0
        return false
      }
    }
    const sidebar = !w.cover && await app.page(() => !!document.querySelector('[data-testid="panel-tab-saved"]'), null)
    standing = sidebar && (!saved || asked || w.terminals.length > 0) ? standing + 1 : 0
    // Three readings in a row: a page can come up a moment after the sidebar.
    return standing >= 3
  }, 1_000)
  record(`opening-${tag}`, { asked, closed })
  return asked
}

/** One program of its assistant runs for each tab, and it is the one installed for this run. */
async function readPrograms(when: string): Promise<void> {
  const dirs = { codex: fs.realpathSync(path.dirname(CODEX_DIR)), claude: fs.realpathSync(CLAUDE_DIR) }
  const read = tabsNow(await unixProcesses()).map((t) => ({
    label: t.label, kind: shown.find((x) => x.id === t.id)!.kind, programs: t.programs, commands: t.commands.map((c) => c.slice(0, 260)),
    files: t.own.length ? programFiles(t.own[0].pid) : [],
  }))
  record(`programs-${when}`, read.map((t) => ({ ...t, files: t.files.slice(0, 3) })))
  for (const t of read) {
    if (t.programs !== 1) fault(`${when}: ${t.programs} programs run for ${t.label}`)
    else if (!t.files.some((f) => f.startsWith(`${dirs[t.kind]}/`))) fault(`${when}: the program of ${t.label} is not the ${t.kind} installed for this run (${t.files[0] ?? 'its file was not read'})`)
  }
}

/** Quit as a user does (what Cmd+Q asks of the app), with `button` of the close dialog; the app is to end and leave none
 *  of its sessions' processes. Answers the time the quit was asked. */
async function quit(app: RunningApp, pid: number, button: 'close-dialog-save' | 'close-dialog-discard', reading: string): Promise<string> {
  const open = tabsNow(await unixProcesses())
  const quitAt = new Date().toISOString()
  await app.main("(setTimeout(() => process.mainModule.require('electron').app.quit(), 300), true)")
  const dialog = await until('the close dialog', 15_000, async () => await readDialog(app)).catch(() => null)
  record(`dialog-${reading}`, dialog)
  if (!dialog) fault('quit: the app asked nothing with two sessions open')
  else {
    await app.screenshot(path.join(OUT, `${reading}.png`))
    await click(app, `[data-testid="${button}"]`)
    // Let the click be taken, then leave: an app with a debugger on it does not exit.
    await sleep(1_500)
  }
  app.detach()
  const asked = at()
  await until('the app to end after it is quit', 90_000, () => !running(pid), 1_000)
  const seconds = at() - asked
  await sleep(10_000)
  const now = await unixProcesses()
  const left = open.flatMap((t) => t.processes.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started)).map((p) => ({ tab: t.label, ...short(p) })))
  record(reading, { seconds, left, mains: appMains(now, isApp).map((p) => p.pid) })
  if (left.length) fault(`quit: processes of the sessions are left over after the app ended (${left.map((p) => `${p.tab}: ${p.name} ${p.pid}`).join(', ')})`)
  return quitAt
}

/** The judges of the update's conversations, in the words of a restart. */
const ofRestart = (faultsRead: string[]) => faultsRead.map((w) => w.replace(/^(R5b|update):/, 'restart:').replace(/the update/g, 'the restart'))

test.describe('A new install of a built package (macOS and Linux, a GitHub runner only)', () => {
  test.skip(REFUSED !== null || !BUILD, REFUSED ?? 'UML_BUILD names the release.yml run whose package is installed (update-mac-linux.yml)')

  test(`a new install of a build starts both assistants and comes back to their conversations (${LEG})`, async () => {
    test.setTimeout(30 * 60_000)
    shown = NEW_TABS
    readings.build = BUILD
    readings.commit = BUILD_SHA
    const events: Array<ToolStandInEvent & { at: number }> = []
    const codexStandIn = createToolStandIn(script(Promise.resolve()), (e) => { events.push({ ...e, at: at() }) })
    const claudeStandIn = createMessagesStandIn({ slowMs: 20_000 })
    const pids: number[] = []
    let app: RunningApp | null = null
    try {
      for (const [name, value] of Object.entries({ UML_EXPECT: EXPECT, UML_ASSET: ASSET, UML_APP: APP, UML_LEG: LEG, UML_CODEX_DIR: CODEX_DIR, UML_CLAUDE_DIR: CLAUDE_DIR })) {
        if (!value) throw new Error(`${name} is not set`)
      }
      if (!/^[0-9a-f]{40}$/.test(BUILD_SHA)) throw new Error('UML_SHA is not the commit the packages were built from')
      if (!fs.existsSync(APP)) throw new Error(`the installed app is not at ${APP}`)
      const codexPort = await codexStandIn.listen()
      await new Promise<void>((r) => claudeStandIn.server.listen(0, '127.0.0.1', r))
      const claudePort = (claudeStandIn.server.address() as { port: number }).port
      fs.mkdirSync(WORK, { recursive: true })
      if (!MAC) record('linux-host', linuxHost())
      const held = { dataFolder: fs.existsSync(DATA), platformConfig: fs.existsSync(path.join(HOME, '.ai-code-conductor', 'platform-config.json')) }
      record('new-install', { asset: ASSET, held })
      if (held.dataFolder || held.platformConfig) fault('install: the runner already held data of the app, so this is not a new install')
      seedNewInstall(codexPort, EXPECT)
      const profiles = writeProfiles(claudePort)
      const shell = process.env.SHELL || (MAC ? '/bin/zsh' : '/bin/bash')
      const probe = spawnSync(shell, ['-l', '-c', 'command -v codex; command -v claude; echo "$ANTHROPIC_BASE_URL"'], { encoding: 'utf8', timeout: 60_000 })
      record('login-shell', { shell, profiles, said: probe.stdout?.trim().split('\n'), status: probe.status })
      const crashesBefore = crashFiles()

      /* a. The first start: a session of each assistant, from its saved config. */
      const first = await launch('first', pids)
      app = first.app
      await step('the first window', first.app, async () => { await pastOpening(first.app, 'first') })
      for (const t of NEW_TABS) {
        await step(`${t.label}: the first session`, first.app, async () => {
          const before = await terminalIds(first.app)
          await click(first.app, '[data-testid="panel-tab-saved"]')
          await until(`the saved config of ${t.label}`, 30_000, () => click(first.app, `[data-config-id="${t.key}"]`))
          t.id = await until(`a terminal for ${t.label}`, 60_000, async () => (await terminalIds(first.app)).find((id) => !before.includes(id)))
          await show(first.app, t)
          await ready(first.app, t, 'first')
          await submit(first.app, t.id, t.first.prompt)
          if (t.first.leave === 'done') {
            const { answer } = t.first
            await until(`the answer of ${t.label} on its screen`, TURN_MS, async () => (await screen(first.app, t.id)).includes(answer))
          }
          await sleep(3_000)
          await first.app.screenshot(path.join(OUT, `first-${t.key}.png`))
        })
      }
      await step('the programs of the first sessions', first.app, () => readPrograms('first start'))
      const conversationsBefore = new Map(NEW_TABS.map((t) => [t, conversationsOf(t)]))
      const everyBefore = everyConversation().map((c) => c.id)
      record('first-sessions', {
        cards: (await readWindow(first.app)).cards, holders: storeRecords().map(withoutSecrets),
        conversations: NEW_TABS.map((t) => ({ label: t.label, conversations: conversationsBefore.get(t) })),
      })
      const versions = { codex: process.env.CODEX_VERSION ?? '', claude: process.env.CLAUDE_VERSION ?? '' }
      for (const t of NEW_TABS) {
        const read = conversationsBefore.get(t)!
        if (read.length !== 1) fault(`first start: ${t.label} has ${read.length} conversations`)
        else if (read[0].version !== versions[t.kind]) fault(`first start: the conversation of ${t.label} was written by version ${read[0].version ?? 'unknown'} of its CLI, not ${versions[t.kind]}`)
      }
      // The Codex conversation is in the added account's folder (where it was just read), and the default one has none.
      const inDefault = codexWrote(path.join(HOME, '.codex'))
      record('default-codex-folder', { conversations: inDefault.length })
      if (inDefault.length) fault(`first start: ${inDefault.length} Codex conversations are in the default folder, not in the added account's own`)
      await step('the window process of the first start', first.app, async () => {
        const end = await readWindowProcess(first.app)
        record('window-process-first', { whenUp: first.windowPid, ...end })
        for (const why of windowProcessFaults(first.windowPid, end)) fault(why)
      })
      const firstQuit = await quit(first.app, first.pid, 'close-dialog-save', 'first-quit')
      app = null
      const logAtFirstQuit = appLog(DATA)
      for (const why of serviceCrashFaults(logAtFirstQuit, EXPECT, firstQuit)) fault(why)
      const saved = (readJson(path.join(DATA, 'resources', 'CONFIG', 'session-state.json')) as { sessions?: Array<{ id?: string }> } | null)?.sessions?.map((s) => s.id) ?? []
      record('saved-at-first-quit', saved)
      for (const t of NEW_TABS) if (!saved.includes(t.id)) fault(`quit: ${t.label} is not among the saved sessions`)

      /* b. The second start: each session back on its own conversation. */
      const second = await launch('second', pids)
      app = second.app
      let asked = false
      await step('the second window', second.app, async () => { asked = await pastOpening(second.app, 'second', true) })
      await step('the sessions are back', second.app, async () => {
        await click(second.app, '[data-testid="panel-tab-running"]')
        await until('both sessions back', 90_000, async () => {
          const ids = await terminalIds(second.app)
          return NEW_TABS.every((t) => ids.includes(t.id))
        })
      })
      record('back', { asked, terminals: await terminalIds(second.app) })
      for (const t of NEW_TABS) {
        await step(`${t.label} after the restart`, second.app, async () => {
          await show(second.app, t)
          await sleep(3_000)
          await ready(second.app, t, 'second')
          const earlier = await until('the earlier message', 45_000, async () => (await screen(second.app, t.id)).includes(t.first.prompt)).catch(() => false)
          const answer = t.first.leave === 'done' && (await screen(second.app, t.id)).includes(t.first.answer)
          record(`earlier-${t.key}`, { messageOnScreen: earlier, answerOnScreen: answer, rows: tail((await readWindow(second.app)).screens[t.id] ?? []) })
          if (!earlier) fault(`restart: the earlier message of ${t.label} is not on its screen`)
          if (!answer) fault(`restart: the earlier answer of ${t.label} is not on its screen`)
          await submit(second.app, t.id, t.back.prompt)
          await until(`the answer to the new message of ${t.label} on its screen`, TURN_MS, async () => (await screen(second.app, t.id)).includes(t.back.answer))
            .catch((e: Error) => fault(`restart: ${e.message}`))
          await sleep(5_000)
          await second.app.screenshot(path.join(OUT, `second-${t.key}.png`))
          const conversations = conversationsOf(t)
          record(`after-${t.key}`, { conversations, rows: tail((await readWindow(second.app)).screens[t.id] ?? []) })
          const before = conversationsBefore.get(t)!.map((c) => c.id)
          for (const why of ofRestart([...backFaults(t.label, conversations, t.first.prompt, t.back.prompt), ...sameConversationFaults(t.label, before, conversations, t.first.prompt)])) fault(why)
        })
      }
      await step('the programs after the restart', second.app, () => readPrograms('second start'))
      const added = everyConversation().filter((c) => !everyBefore.includes(c.id))
      record('conversations-started-after', added)
      if (added.length) fault(`restart: ${added.length} new conversations were started after the restart`)
      await step('the window process of the second start', second.app, async () => {
        const end = await readWindowProcess(second.app)
        record('window-process-second', { whenUp: second.windowPid, ...end })
        for (const why of windowProcessFaults(second.windowPid, end)) fault(why)
      })
      const lastQuit = await quit(second.app, second.pid, 'close-dialog-discard', 'after-quit')
      app = null
      for (const why of serviceCrashFaults(appLog(DATA).slice(logAtFirstQuit.length), EXPECT, lastQuit)) fault(why)
      const crashes = crashFiles().filter((n) => !crashesBefore.includes(n))
      record('crash-files', MAC ? { files: crashes } : 'not read on Linux; a window process that ends is judged instead')
      if (crashes.length) fault(`crash: ${crashes.length} crash files appeared (${crashes.slice(0, 4).join(', ')})`)
    } catch (e) {
      fault(`stopped: ${(e as Error).message.slice(0, 900)}`)
      await evidence(app, 'stopped')
    } finally {
      try {
        // Every error line a new install writes is a fault.
        const troubles = logTroubles(appLog(DATA))
        record('log-errors', troubles.errors.slice(-60).map((l) => l.slice(0, 500)))
        record('log-warnings', troubles.warnings.slice(-60).map((l) => l.slice(0, 500)))
        for (const line of troubles.errors.slice(0, 40)) fault(`log: ${line.slice(0, 200)}`)
        record('stand-in', events.map((e) => ({ run: e.run, step: e.step, at: e.at })))
        record('claude-stand-in', claudeStandIn.seen)
        keepLog()
        fs.writeFileSync(path.join(OUT, 'store-records.json'), JSON.stringify(storeRecords().map(withoutSecrets), null, 2))
      } catch (e) {
        fault(`the readings were not all kept: ${(e as Error).message.slice(0, 300)}`)
      }
      app?.detach()
      // Only what this run started: the app, and what its sessions ran.
      try {
        for (const pid of pids) if (running(pid)) await endUnixTree(pid)
        for (const t of tabsNow(await unixProcesses())) for (const p of t.processes) await endUnixTree(p.pid)
      } catch (e) {
        console.log(`[uml] not everything was ended: ${(e as Error).message}`)
      }
      await codexStandIn.close().catch(() => undefined)
      claudeStandIn.server.closeAllConnections()
      await new Promise<void>((r) => claudeStandIn.server.close(() => r()))
      save()
    }
    expect(faults, `the faults the new install check found:\n${faults.join('\n')}`).toEqual([])
  })
})
