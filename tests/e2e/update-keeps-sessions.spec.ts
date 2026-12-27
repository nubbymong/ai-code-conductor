/**
 * The update with sessions running (2.1.3-beta.43, #871). ci.yml's
 * update-keeps-sessions job installs a PUBLISHED version (update_from) on a
 * GitHub-hosted runner; this spec seeds it, has it start sessions of the real
 * Codex and Claude Code (model stand-ins on loopback, made-up keys), and lets
 * it update itself the way it does for a user: it asks GitHub, downloads the
 * newest release and starts Setup, whose buttons helpers/press-setup.ps1
 * presses. The sessions are then read in the new version: the same processes,
 * nothing started twice, the last answer on screen, a message sent from the app
 * arriving once, a question raising and clearing Needs you. A session the old
 * version started through cmd.exe ends with the update; what it is owed instead
 * is judged, with the rest, by helpers/update-judges.ts.
 *
 * The app under test is the installed one, in the runner's own profile and
 * folders (Setup and the app it starts get no environment of ours), so this
 * refuses every machine but a GitHub-hosted runner. It is not a Playwright
 * launch: the app is started as a user starts it and driven through its main
 * process's inspector (helpers/running-app.ts).
 *
 * Every reading is written before the verdict; each fault is one named line,
 * and one fault does not stop the next reading.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { test, expect } from '@playwright/test'
import { seedCleanConfig } from './helpers/electron-app'
import { CODEX_ACCOUNT, realmDirOf, runCodexOnce, seedCodexAccount } from './helpers/codex-mode'
import { nextFirstScreen, codexAtRest, codexStandInConfig, FIRST_SCREENS, type FirstScreenAnswer } from './helpers/codex-first-screens'
import { appLog, jsonIn, readJson, sessionLines, tookOver } from './helpers/kept-sessions'
import { claudePromptBox, claudeScreenAtRest, CLAUDE_FIRST_SCREENS } from './helpers/claude-ready'
import { alive, attachApp, endTree, mainProcessesOf, processes, under, type Proc, type RunningApp } from './helpers/running-app'
import { countSizesInMain, sizesToldInMain, watchCover, type CoverSeen, type SizeTold } from './helpers/restoring-cover'
import { asksAboutSavedSessions, backFaults, coverFaults, dialogFaults, firstShowFaults, heldTurnFaults, lastOnScreen, noClickFaults, noticeFaults, processFaults, restFaults, type DialogRead, type Release, type Rollout } from './helpers/update-judges'
import { createMessagesStandIn } from '../integration/claude-messages-stand-in'
import { createToolStandIn, type ScriptedStep, type ToolStandInEvent } from '../integration/codex-tool-stand-in'

/** The app's release order (1 when a is above b), asked of the job's script: a plain node runs it, as the test runner's own loader is not to read its modules. */
const order = (a: string, b: string): number => Number(execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/ci/update-target.cjs'), 'order', '--a', a, '--b', b], { encoding: 'utf8', timeout: 30_000, windowsHide: true }))
const { hostedRunnerRefusal } = require('../../scripts/perf/lib/guard.cjs') as { hostedRunnerRefusal: (o: { platform: string; env: NodeJS.ProcessEnv }) => string | null }
const REFUSED = hostedRunnerRefusal({ platform: process.platform, env: process.env })

const FROM = process.env.UKS_FROM ?? ''
const EXPECT = process.env.UKS_EXPECT ?? ''
/** The file the app will download, as the reading of what is published chose it (scripts/ci/update-target.cjs). */
const INSTALLER = process.env.UKS_INSTALLER ?? ''
const OLD_EXE = process.env.UKS_OLD_EXE ?? ''
const LEG = process.env.UKS_LEG ?? ''
const CODEX_DIR = process.env.UKS_CODEX_DIR ?? ''
const CLAUDE_DIR = process.env.UKS_CLAUDE_DIR ?? ''
const OUT = process.env.UKS_OUT ?? path.resolve(__dirname, '../../test-results/update-keeps-sessions')

const CODEX_KEY = 'sk-uks-made-up-not-a-key-0000000000000000000000000000'
const DEAD_PROXY = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }
const CLAUDE_KEY = 'sk-ant-uks-made-up-not-a-key-000000000000000000000000'
/** The command button the seed saves: its prompt is the message sent after the update (R4), one button for both assistants (each stand-in reads its own run in it). */
const CAST = { id: 'uks-cast', label: 'Cast' }
const CAST_PROMPT = 'qa say later-1 p11 probe say-after-1'
const TURN_MS = 90_000
/** A turn held open at the model is let go after this at the latest (Codex keeps a silent stream for five minutes). */
const HOLD_MS = 4 * 60_000

/** A command Codex asks about before it runs it: the question that raises Needs you. */
const asks = (file: string) => ({ cmd: `node -e "require('fs').writeFileSync('${file}','x')"`, sandbox_permissions: 'require_escalated', justification: 'uks probe' })

/** The Codex model's script; the held turn waits for `held`. */
const script = (held: Promise<unknown>): Record<string, ScriptedStep> => ({
  'say-before-1': { reply: 'uks first answer' },
  'say-after-1': { reply: 'uks later answer' },
  'back-ask-1': { reply: 'uks back ask done' },
  'back-work-1': { reply: 'uks back work done' },
  'approve-cmd-1': { tool: 'exec_command', args: asks('uks-asked-1.txt'), reply: 'uks approved done' },
  'approve-cmd-2': { tool: 'exec_command', args: asks('uks-asked-2.txt'), reply: 'uks left question done' },
  'hold-turn-1': { reply: 'uks held answer', wait: held },
})

/** What this check knows of each assistant it starts. Nothing else asks which one a tab is. */
interface Assistant {
  /** The saved tab's provider, and the word the app's take-over line uses. */
  provider: 'codex' | 'claude'
  /** The process its CLI is. */
  program: RegExp
  /** What its saved tab carries beyond the fields every tab has. */
  saved: Record<string, unknown>
  /** Its first screens answered, until it takes a message. */
  ready(app: RunningApp, id: string, when: string): Promise<void>
  /** The conversations kept for a tab's folder: each one's id and the user's messages in it. */
  conversations: (realm: string, project: string) => Array<{ id: string; said: string[] }>
}
const CODEX: Assistant = { provider: 'codex', program: /^codex\.exe$/i, saved: { providerAccountId: CODEX_ACCOUNT.accountId, codexOptions: { permissionsPreset: 'standard' } }, ready: (app, id, when) => codexReady(app, id, when), conversations: (realm) => codexWrote(realm).map((r) => ({ id: r.file.slice(-42, -6), said: r.said })) }
const CLAUDE: Assistant = { provider: 'claude', program: /^claude\.exe$/i, saved: {}, ready: (app, id) => claudeReady(app, id), conversations: (_realm, project) => claudeConversations(project) }

interface Tab {
  id: string
  label: string
  assistant: Assistant
  /** The old app's turn: what is typed, and how it is left ('done': its answer is on the screen; 'asked': its question is left open; 'working': the model has not answered yet). */
  first: { prompt: string; leave: 'done'; answer: string } | { prompt: string; leave: 'asked' } | { prompt: string; leave: 'working'; run: string; answer: string }
  /** What it is sent when the update ended it and the new version brought it back (the tabs the later steps do not send to). */
  back?: { prompt: string; answer: string }
}

const CODEX_REST: Tab = { id: 'uks-codex-rest', label: 'Codex rest', assistant: CODEX, first: { prompt: 'p11 probe say-before-1', leave: 'done', answer: 'uks first answer' } }
const CLAUDE_REST: Tab = { id: 'uks-claude-rest', label: 'Claude rest', assistant: CLAUDE, first: { prompt: 'qa say first-1', leave: 'done', answer: 'qa said first-1' } }
const CODEX_ASK: Tab = { id: 'uks-codex-ask', label: 'Codex question', assistant: CODEX, first: { prompt: 'p11 probe approve-cmd-2', leave: 'asked' }, back: { prompt: 'p11 probe back-ask-1', answer: 'uks back ask done' } }
const CODEX_WORK: Tab = { id: 'uks-codex-work', label: 'Codex at work', assistant: CODEX, first: { prompt: 'p11 probe hold-turn-1', leave: 'working', run: 'hold-turn-1', answer: 'uks held answer' }, back: { prompt: 'p11 probe back-work-1', answer: 'uks back work done' } }
/** The first is the tab in front at the update; the one at work is started last, so its turn is still open then. */
const TABS: readonly Tab[] = [CODEX_REST, CLAUDE_REST, CODEX_ASK, CODEX_WORK]

const readings: Record<string, unknown> = { leg: LEG, from: FROM, expect: EXPECT }
const faults: string[] = []
const startedAt = Date.now()
const at = () => Math.round((Date.now() - startedAt) / 1000)

function save(): void {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'readings.json'), JSON.stringify({ ...readings, faults }, null, 2))
}
function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[uks ${at()}s] ${key} ${JSON.stringify(value)?.slice(0, 1500)}`)
  save()
}
function fault(text: string): void {
  faults.push(text)
  console.log(`[uks ${at()}s] FAULT ${text}`)
  save()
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

const localAppData = () => process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local')
/** The installed app's name, as its own program is named: its folder under %LOCALAPPDATA% and its registry key. */
const appName = () => path.win32.basename(OLD_EXE, '.exe')
/** The program the update may start: the old app's name, or the words of the installer it takes. */
const appProgram = () => new RegExp(`^(${appName()}|${INSTALLER.replace(/-\d.*$/, '').replace(/-/g, ' ')})\\.exe$`, 'i')
/** An installed build keeps the session helper's folders here, whatever its data folder is. */
const helperRoot = () => path.join(localAppData(), appName(), 'helper')
const storeRecords = () => jsonIn(path.join(helperRoot(), 'store'))
const keptRecords = () => jsonIn(path.join(helperRoot(), 'kept'))
/** A record without the token its holder asks for: these files are uploaded. */
const withoutSecrets = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !/nonce|token|secret/i.test(k)))

function reg(name: string, value: string): void {
  const r = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'), ['add', `HKCU\\Software\\${appName()}`, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], { windowsHide: true, timeout: 30_000, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`reg add ${name} failed: ${r.stderr}`)
}

/** The environment the old app is started with, and so every session it holds. */
function appEnv(claudePort: number): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || /^(path|gh_token|github_token|ccc_e2e_data_dir|claude_config_dir)$/i.test(k) || /^(ANTHROPIC_|OPENAI_|CODEX_|UKS_)/i.test(k)) continue
    env[k] = v
  }
  const rest = (process.env.PATH ?? '').split(';').filter((p) => p && !fs.existsSync(path.join(p, 'codex.cmd')) && !fs.existsSync(path.join(p, 'codex.exe')))
  env.Path = [CODEX_DIR, CLAUDE_DIR, ...rest].join(';')
  Object.assign(env, DEAD_PROXY, { DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  Object.assign(env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claudePort}`, ANTHROPIC_API_KEY: CLAUDE_KEY })
  return env
}

/** The made-up key's sign-in, run once on the account's folder outside the app. */
function codexSignIn(root: string, realm: string): void {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(OPENAI_|CODEX_)/i.test(k)) env[k] = v
  Object.assign(env, { CODEX_HOME: realm, ...DEAD_PROXY })
  const shim = path.join(CODEX_DIR, 'codex.cmd')
  const program = fs.existsSync(shim) ? shim : path.join(CODEX_DIR, 'codex.exe')
  const run = runCodexOnce(program, ['login', '--with-api-key'], { env, cwd: root, input: `${CODEX_KEY}\n`, timeoutMs: 90_000 })
  if (run.status !== 0) throw new Error(`the made-up key's sign-in failed (exit ${run.status}): ${run.stderr}`)
}

/** Each tab's own work folder: a second Codex tab in one folder is asked which of its conversations to resume (run 51496803543). */
const projectOf = (root: string, t: Tab): string => path.join(root, `project-${t.id}`)

/** What a 2.1.3 beta wrote once its setup and its tour had been gone through (its onboarding/steps.ts and training-steps.ts, the same from beta.41 to beta.44). */
const OLD_SETUP_FINISHED = {
  lastTrainingVersion: '2.1.3',
  onboardingCompletedVersion: '3',
  completedSteps: Object.fromEntries([
    'whatsNewV2', 'machinesMove', 'welcome', 'assistants', 'commandBar', 'statuses', 'findClaude', 'compatibility', 'accounts',
    'codexSetup', 'helloCodex', 'github', 'statusline', 'builtinTools', 'transparency', 'finish',
  ].map((id) => [id, '2026-01-01T00:00:00.000Z'])),
}

/** The old version's folder: the shared seed, stamped with the old version, one command button and the tabs its question about saved sessions offers. */
function seed(root: string, codexPort: number): void {
  fs.mkdirSync(root, { recursive: true })
  seedCleanConfig(root)
  const config = path.join(root, 'resources', 'CONFIG')
  const metaFile = path.join(config, 'app-meta.json')
  // Its setup is finished by its own marks. The shared seed writes today's one, setupDone,
  // which that version neither reads nor wrote: without its own it opens on What's new.
  const meta = readJson(metaFile)
  delete meta.setupDone
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, ...OLD_SETUP_FINISHED, setupVersion: FROM, lastSeenVersion: FROM, onboardingAppVersion: FROM }, null, 2))
  seedCodexAccount(root, { fake: false, domTerminal: true, method: 'apiKey' })
  // The OLD app reads this file first, and takes a schema newer than its own as
  // damage (recovery: no account, no start). Schema 4 is what 2.1.3-beta.39 and
  // beta.41 write; it is today's without the optional settings choices, and every
  // later version reads it.
  const registry = path.join(root, 'resources', 'providers', 'registry.json')
  fs.writeFileSync(registry, JSON.stringify({ ...readJson(registry), schemaVersion: 4 }, null, 2))
  const projects = TABS.map((t) => projectOf(root, t))
  for (const p of projects) fs.mkdirSync(p, { recursive: true })
  const realm = realmDirOf(root)
  fs.writeFileSync(path.join(realm, 'config.toml'), codexStandInConfig({
    comment: '# update-keeps-sessions (#871): TEST HARNESS ONLY, a throwaway Codex home. The model is the loopback stand-in; no network.',
    // Named: the CLI's own default model sends its tools another way, and the
    // stand-in would not see the turn (run 51495856089).
    model: 'gpt-5.5',
    provider: 'uks',
    name: 'update check model stand-in (loopback test harness)',
    port: codexPort,
    noUpdateCheck: true,
    windowsSandbox: 'unelevated',
    projects,
    // The offer of a newer model is marked as seen: it can come up after the composer is ready.
    tables: ['[analytics]', 'enabled = false', '', '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', ''],
  }))
  codexSignIn(root, realm)
  fs.writeFileSync(path.join(config, 'commands.json'), JSON.stringify([{ id: CAST.id, label: CAST.label, kind: 'prompt', target: 'claude', prompt: CAST_PROMPT, color: '#89B4FA', scope: 'global', order: 0 }], null, 2))
  const sessions = TABS.map((t) => ({
    id: t.id, label: t.label, workingDirectory: projectOf(root, t), color: '#89b4fa', sessionType: 'local', provider: t.assistant.provider,
    ...t.assistant.saved,
  }))
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TABS[0].id, savedAt: Date.now() }, null, 2))
  seedClaude(projects)
  reg('DataDirectory', root)
  reg('ResourcesDirectory', path.join(root, 'resources'))
}

/** Claude Code's first-run questions answered beforehand (the runner's own profile, which is thrown away): onboarding done, the made-up key approved, the work folders trusted. */
function seedClaude(folders: readonly string[]): void {
  const trusted = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] }
  const spellings = new Set<string>(folders)
  for (const p of folders) { try { spellings.add(fs.realpathSync.native(p)) } catch { /* the name given */ } }
  const projects: Record<string, typeof trusted> = {}
  for (const p of spellings) { projects[p] = trusted; projects[p.replace(/\\/g, '/')] = trusted }
  // The default permission mode: auto mode, the CLI's own default, cannot run its check against a stand-in and asks about that first.
  const userSettings = path.join(os.homedir(), '.claude', 'settings.json')
  fs.mkdirSync(path.dirname(userSettings), { recursive: true })
  const own = readJson(userSettings) ?? {}
  fs.writeFileSync(userSettings, JSON.stringify({ ...own, permissions: { ...(own.permissions ?? {}), defaultMode: 'default' } }, null, 2))
  const file = path.join(os.homedir(), '.claude.json')
  fs.writeFileSync(file, JSON.stringify({
    ...readJson(file), hasCompletedOnboarding: true, lastOnboardingVersion: process.env.CLAUDE_VERSION ?? '2.1.351', theme: 'dark', numStartups: 3, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [CLAUDE_KEY.slice(-20)], rejected: [] }, projects,
  }, null, 2))
}

/* ---------- the window ---------- */

type WindowRead = {
  cards: Record<string, { state: string | null; attention: boolean; percent: string | null; pill: string | null; needGlow: boolean } | null>
  screens: Record<string, string[]>
  resumePrompt: boolean
  cover: boolean
  notice: string | null
  strip: { model: string | null; effort: string | null; mode: string | null }
  dialogs: string[]
  buttons: string[]
  terminals: number
  /** The tab whose terminal is on screen. */
  front: string | null
}

const readWindow = async (app: RunningApp): Promise<WindowRead> => {
  const read = await readPage(app)
  return { ...read, resumePrompt: asksAboutSavedSessions(read.dialogs) }
}

const readPage = (app: RunningApp): Promise<Omit<WindowRead, 'resumePrompt'>> => app.page((ids: string[]) => {
  const visible = (e: HTMLElement) => e.checkVisibility({ visibilityProperty: true })
  const shown = (testId: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)].find(visible)?.textContent ?? null
  const dialogs = [...document.querySelectorAll('[role="dialog"]')].map((d) => (d.textContent ?? '').slice(0, 300))
  return {
    cards: Object.fromEntries(ids.map((id) => {
      const c = document.querySelector(`[data-session-id="${id}"].session-card`)
      return [id, c ? {
        state: c.getAttribute('data-state'), attention: c.getAttribute('data-attention') === 'true',
        percent: c.querySelector('[data-testid="card-percent"]')?.textContent ?? null,
        pill: c.querySelector('[data-testid="card-state-pill"]')?.getAttribute('aria-label') ?? null,
        needGlow: !!c.querySelector('[data-testid="card-need-glow"]'),
      } : null]
    })),
    screens: Object.fromEntries(ids.map((id) => [id, [...document.querySelectorAll(`[data-terminal-session="${id}"] .xterm-rows > div`)]
      .map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\s+$/, ''))])),
    cover: !!document.querySelector('[data-testid="restoring-overlay"]'),
    notice: document.querySelector('[data-testid="update-handover-notice"]')?.textContent ?? null,
    strip: { model: shown('strip-model'), effort: shown('strip-effort'), mode: shown('strip-mode') },
    dialogs,
    buttons: [...document.querySelectorAll<HTMLElement>('button')].filter(visible).map((b) => (b.textContent ?? '').trim()).filter(Boolean).slice(0, 60),
    terminals: ids.filter((id) => document.querySelector(`[data-terminal-session="${id}"]`)).length,
    front: ids.find((id) => [...document.querySelectorAll<HTMLElement>(`[data-terminal-session="${id}"] .xterm-rows`)].some(visible)) ?? null,
  }
}, TABS.map((t) => t.id))

/** The Keep running dialog: its counts, and each session it names (chips, and the rows of those that work) with whether it is marked kept. */
const readDialog = (app: RunningApp): Promise<DialogRead | null> => app.page(() => {
  const d = document.querySelector('[data-testid="close-dialog"]')
  if (!d) return null
  const name = (e: Element, id: string) => e.querySelector(`[data-testid="${id}"]`)?.textContent ?? ''
  return {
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

const type = (app: RunningApp, id: string, data: string): Promise<boolean> => app.page(([sid, d]: [string, string]) => {
  (window as unknown as { electronAPI: { pty: { write: (s: string, t: string) => void } } }).electronAPI.pty.write(sid, d)
  return true
}, [id, data] as [string, string])

const screenText = (w: WindowRead, id: string) => (w.screens[id] ?? []).join('\n')
const tail = (rows: string[]) => rows.filter((l) => l.trim() !== '').slice(-14)

/** Bring a tab to the front from the sidebar's Running list. */
async function show(app: RunningApp, id: string): Promise<void> {
  await click(app, '[data-testid="panel-tab-running"]')
  await until(`the card of ${id}`, 30_000, () => click(app, `[data-session-id="${id}"].session-card`))
  await until(`the terminal of ${id}`, 30_000, async () => (await readWindow(app)).screens[id]?.some((l) => l.trim() !== ''))
}

/** Answer Codex's first screens as a user who trusts the app's hooks does, until its composer is ready. */
async function codexReady(app: RunningApp, id: string, when = 'old'): Promise<void> {
  const answered: FirstScreenAnswer[] = []
  let hooks = ''
  const seen: string[] = []
  await until('Codex ready for a message', 150_000, async () => {
    const rows = (await readWindow(app)).screens[id] ?? []
    const text = rows.join('\n')
    notStarted(text)
    if (/Hooks need review/.test(text) && !codexAtRest(text)) {
      if (text === hooks) return false
      hooks = text
      await type(app, id, /^\s*\u203a\s*2\.\s*Trust all/m.test(text) ? '\r' : '\u001b[B')
      seen.push('hooks')
      await sleep(1_000)
      return false
    }
    const next = nextFirstScreen(rows, answered)
    if (next.act === 'answer') {
      for (const key of FIRST_SCREENS[next.kind].keys) { await type(app, id, key); await sleep(300) }
      await sleep(600)
      await type(app, id, '\r')
      answered.push({ kind: next.kind, screen: text })
      seen.push(next.kind)
      await sleep(1_500)
      return false
    }
    if (!codexAtRest(text)) return false
    await sleep(1_500)
    return codexAtRest(((await readWindow(app)).screens[id] ?? []).join('\n'))
  }).finally(() => record(`first-screens-${when}-${id}`, seen))
}

async function claudeReady(app: RunningApp, id: string): Promise<void> {
  const answered: string[] = []
  await until('Claude Code ready for a message', 150_000, async () => {
    const text = ((await readWindow(app)).screens[id] ?? []).join('\n')
    notStarted(text)
    if (claudePromptBox(text)) return claudeScreenAtRest(text)
    const first = CLAUDE_FIRST_SCREENS.find((s) => s.re.test(text) && answered.filter((a) => a === s.re.source).length < 2)
    if (first) {
      answered.push(first.re.source)
      for (const k of first.keys) { await type(app, id, k); await sleep(300) }
      await sleep(1_000)
    }
    return false
  })
}

const ready = (app: RunningApp, t: Tab, when: string): Promise<void> => t.assistant.ready(app, t.id, when)

/** Type a message into a session's composer and send it, the text and the Enter apart. */
async function submit(app: RunningApp, id: string, text: string): Promise<void> {
  await type(app, id, text)
  await sleep(800)
  await type(app, id, '\r')
}

/* ---------- what the CLIs wrote ---------- */

function rollouts(realm: string): string[] {
  const out: string[] = []
  const walk = (dir: string, depth: number): void => {
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory() && depth < 4) walk(full, depth + 1)
      else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) out.push(full)
    }
  }
  walk(path.join(realm, 'sessions'), 0)
  return out
}

/** Per rollout: the last turn's approval, sandbox, model and effort, how many turns, and each user message and its run name. */
function codexWrote(realm: string): Array<Rollout & { mode: { approval?: unknown; sandbox?: unknown; model?: unknown; effort?: unknown } | null; said: string[] }> {
  return rollouts(realm).map((file) => {
    let mode: { approval?: unknown; sandbox?: unknown; model?: unknown; effort?: unknown } | null = null
    let turns = 0
    const runs: string[] = []
    const texts: string[] = []
    let text = ''
    try { text = fs.readFileSync(file, 'utf8') } catch { /* being written */ }
    for (const line of text.split('\n')) {
      let row: { type?: string; payload?: Record<string, unknown> }
      try { row = JSON.parse(line) } catch { continue }
      const p = row.payload ?? {}
      if (row.type === 'turn_context') turns++
      if (row.type === 'turn_context') mode = { approval: p.approval_policy, sandbox: (p.sandbox_policy as { type?: string; mode?: string } | undefined)?.type ?? (p.sandbox_policy as { mode?: string } | undefined)?.mode, model: p.model, effort: p.effort ?? p.reasoning_effort }
      // The user's words, in either of the two histories Codex writes (codex-rollout-normalizer.ts).
      const item = p.item as { type?: string; content?: Array<{ text?: string }> } | undefined
      const said = row.type !== 'event_msg' ? ''
        : p.type === 'user_message' ? String(p.message ?? '')
          : p.type === 'item_completed' && item?.type === 'UserMessage' ? (item.content ?? []).map((c) => c?.text ?? '').join(' ') : ''
      if (said) texts.push(said)
      const run = /p11 probe ([a-z]+-[a-z]+(?:-[a-z]+)?-\d{1,2})/.exec(said)?.[1]
      if (run) runs.push(run)
    }
    return { file: path.basename(file), mode, turns, runs, said: texts }
  })
}

/** Claude Code's transcripts of the project: each one's id (its file name) and the user's messages in it. */
function claudeConversations(project: string): Array<{ id: string; said: string[] }> {
  const folder = path.join(os.homedir(), '.claude', 'projects', project.replace(/[^A-Za-z0-9]/g, '-'))
  let names: string[] = []
  try { names = fs.readdirSync(folder).filter((n) => n.endsWith('.jsonl')) } catch { return [] }
  return names.map((n) => {
    const said: string[] = []
    let text = ''
    try { text = fs.readFileSync(path.join(folder, n), 'utf8') } catch { /* being written */ }
    for (const line of text.split('\n')) {
      let row: { type?: string; message?: { role?: string; content?: unknown } }
      try { row = JSON.parse(line) } catch { continue }
      if (row.type !== 'user' || row.message?.role !== 'user') continue
      const c = row.message.content
      said.push(typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: { type?: string; text?: string }) => (b?.type === 'text' ? b.text ?? '' : '')).join(' ') : '')
    }
    return { id: n.slice(0, -'.jsonl'.length), said }
  })
}

/** How many transcripts the project has, and how many user messages in them name `run`. */
function claudeWrote(project: string, run: string): { files: number; sent: number } {
  const all = claudeConversations(project)
  return { files: all.length, sent: all.flatMap((c) => c.said).filter((s) => s.includes(run)).length }
}

/* ---------- the sessions ---------- */

interface Held { tab: string; session: string; holder: { pid: number; started: string }; helper: unknown; tree: Array<{ pid: number; ppid: number; name: string; started: string; cmd: string }>; records: number }

const short = (p: Proc) => ({ pid: p.pid, ppid: p.ppid, name: p.name, started: p.started, cmd: p.cmd.slice(0, 260) })

/** Each tab's holder (by the tab id its record carries) and what runs under it. With no record (a session the old app did not give a holder),
 *  what runs under the app: read only while one tab of that assistant is open. */
async function held(appPid = 0, list?: Proc[]): Promise<Held[]> {
  const all = list ?? await processes()
  const records = storeRecords()
  return TABS.map((t) => {
    const mine = records.filter((r) => r.label === t.id)
    const record = mine.find((r) => alive(Number(r.pid))) ?? mine[0]
    const pid = Number(record?.pid ?? 0)
    const self = all.find((p) => p.pid === pid)
    const root = self ? pid : mine.length === 0 ? appPid : 0
    return { tab: t.id, session: String(record?.session ?? ''), holder: { pid, started: self?.started ?? '' }, helper: record?.helper ?? null, tree: root ? under(all, root).filter((p) => !/^conhost\.exe$/i.test(p.name)).map(short) : [], records: mine.length }
  })
}

/** The CLI process of a session, and whether cmd.exe stands between it and its holder. */
function startedAs(h: Held, assistant: Assistant): { cli: Held['tree'][number] | null; throughCmd: boolean; chain: string[] } {
  const cli = h.tree.find((p) => assistant.program.test(p.name)) ?? null
  const chain: string[] = []
  for (let p: Held['tree'][number] | undefined = cli ?? undefined; p; p = h.tree.find((q) => q.pid === p!.ppid)) chain.push(p.name)
  return { cli, throughCmd: chain.some((n) => /^cmd\.exe$/i.test(n)), chain }
}

const bootLines = (root: string) => appLog(root).split('\n').filter((l) => l.includes(`[boot] ${appName()} `))
const updateLines = (root: string) => appLog(root).split('\n').filter((l) => /\[(update|github-update)\]/i.test(l)).slice(-40).map((l) => l.slice(0, 300))

/** What a failed step leaves to read: the window's picture and text. */
async function evidence(app: RunningApp | null, tag: string): Promise<void> {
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

test.describe('The update with sessions running (Windows, a GitHub runner only)', () => {
  test.skip(REFUSED !== null || !FROM, REFUSED ?? 'UKS_FROM names the version to update from (ci.yml update-keeps-sessions)')

  test(`sessions of a published version live through its own update (${LEG})`, async () => {
    test.setTimeout(35 * 60_000)
    const root = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'uks', LEG || 'leg')
    const events: Array<ToolStandInEvent & { at: number }> = []
    let letGo = (): void => undefined
    const held1 = new Promise<void>((r) => { letGo = r })
    // Who let the held turn go, and when, written once: inside the release itself.
    let released: Release | null = null
    const release = (by: string): void => { released ??= { at: at(), by }; letGo() }
    let holdTimer: NodeJS.Timeout | undefined
    const codexStandIn = createToolStandIn(script(held1), (e) => { events.push({ ...e, at: at() }) })
    const claudeStandIn = createMessagesStandIn({ slowMs: 20_000 })
    const project = projectOf(root, CLAUDE_REST)
    const answered = (run: string) => events.some((e) => e.run === run && (e.step === 'reply' || e.step === 'answer'))
    let oldProc: ChildProcess | null = null
    let presser: ChildProcess | null = null
    let app: RunningApp | null = null
    let newPid = 0
    let before: Held[] = []
    try {
      for (const [name, value] of Object.entries({ UKS_EXPECT: EXPECT, UKS_INSTALLER: INSTALLER, UKS_OLD_EXE: OLD_EXE, UKS_LEG: LEG, UKS_CODEX_DIR: CODEX_DIR, UKS_CLAUDE_DIR: CLAUDE_DIR })) {
        if (!value) throw new Error(`${name} is not set`)
      }
      expect(order(EXPECT, FROM), `the version published to update to (${EXPECT}) is above ${FROM}`).toBe(1)
      const codexPort = await codexStandIn.listen()
      await new Promise<void>((r) => claudeStandIn.server.listen(0, '127.0.0.1', r))
      const claudePort = (claudeStandIn.server.address() as { port: number }).port
      seed(root, codexPort)
      record('codex-install', { dir: CODEX_DIR, cmd: fs.existsSync(path.join(CODEX_DIR, 'codex.cmd')), exe: fs.existsSync(path.join(CODEX_DIR, 'codex.exe')) })
      const env = appEnv(claudePort)

      /* The old version, started as a user starts it. */
      oldProc = spawn(OLD_EXE, [], { env, cwd: path.dirname(OLD_EXE), stdio: 'ignore' })
      const oldPid = oldProc.pid!
      app = await attachApp(oldPid)
      const old = app
      const oldVersion = await old.main<string>("process.mainModule.require('electron').app.getVersion()")
      record('old-app', oldVersion)
      if (oldVersion !== FROM) fault(`the old app says ${oldVersion}, not ${FROM}: the update read is not the one named`)
      await until('the question about saved sessions of the old version', 90_000, async () => (await readWindow(old)).resumePrompt)
      await until('its Resume button', 20_000, () => click(old, '[role="dialog"] button', 'Resume'))
      for (const t of TABS) {
        // The first tab must be had: without it there is nothing to update
        // over. A later one that cannot be set up is a fault of its own, and
        // the update is still read.
        try {
          await show(old, t.id)
          await ready(old, t, 'old')
          await submit(old, t.id, t.first.prompt)
          const first = t.first
          if (first.leave === 'done') await until(`the answer of ${t.label} on its screen`, TURN_MS, async () => screenText(await readWindow(old), t.id).includes(first.answer))
          else if (first.leave === 'asked') {
            // The question on the screen. A version before 2.1.3-beta.42 raises no
            // Needs you for the tab in front, so its card is written down only.
            await until(`the question of ${t.label} on its screen`, TURN_MS, async () => /Would you like to run the following command\?/.test(screenText(await readWindow(old), t.id)))
            await sleep(3_000)
            record(`old-card-${t.id}`, (await readWindow(old)).cards[t.id])
          }
          else {
            await until(`the turn of ${t.label} at the model`, TURN_MS, () => events.some((e) => e.run === first.run))
            holdTimer = setTimeout(() => release('the timer'), HOLD_MS)
          }
        } catch (e) {
          if (t === TABS[0]) throw e
          fault(`before the update, ${t.label}: ${(e as Error).message}`)
          record(`old-screen-${t.id}`, tail((await readWindow(old)).screens[t.id] ?? []))
        }
      }
      await show(old, TABS[0].id)

      /* R0, before: who runs what, and what the old app shows. */
      before = await until('a holder with its CLI for every tab', 60_000, async () => {
        const h = await held()
        return h.every((x, i) => x.holder.started && startedAs(x, TABS[i].assistant).cli) ? h : null
      }, 2_000).catch(async (e: Error) => {
        fault(`R0: ${e.message}`)
        return held(oldPid)
      })
      const realm = realmDirOf(root)
      const oldWindow = await readWindow(old)
      const launched = Object.fromEntries(TABS.map((t, i) => [t.id, startedAs(before[i], t.assistant)]))
      record('before', {
        held: before, started: launched, strip: oldWindow.strip, cards: oldWindow.cards,
        screens: Object.fromEntries(Object.entries(oldWindow.screens).map(([k, v]) => [k, tail(v)])),
        codex: codexWrote(realm), claude: claudeWrote(project, 'qa say first-1'), boot: bootLines(root).slice(-1), routes: sessionLines(root).filter((l) => /Conductor tools|keep/i.test(l)).map((l) => l.slice(0, 300)),
      })

      /* The update, by the old version's own buttons. */
      const PILL = 'button[title*="click to install and restart"]'
      const offered = () => old.page((sel: string) => document.querySelector(sel)?.getAttribute('title') ?? '', PILL)
      let title = await until('the update the app offers by itself', 60_000, offered).catch(() => '')
      if (!title) {
        record('update-offer', { byItself: false, log: updateLines(root) })
        await click(old, 'aside [data-tour="nav-settings"]')
        await until('Check now in Settings', 30_000, async () => (await click(old, 'button', 'Check now')) || (await click(old, 'nav button', 'General') && false))
        title = await until('the update the app offers after Check now', 90_000, offered)
      }
      record('update-offered', { title, expect: EXPECT })
      await click(old, PILL)
      await until('the Keep running dialog', 30_000, async () => (await readWindow(old)).dialogs.length > 0)
      // The kept count comes with main's answer; with none kept it never comes.
      await until('the kept count in the dialog', 15_000, async () => /kept/.test((await readDialog(old))?.summary ?? '')).catch(() => false)
      await old.screenshot(path.join(OUT, 'old-update-dialog.png'))
      const dialog = await readDialog(old)
      record('keep-running-dialog', { dialogs: (await readWindow(old)).dialogs, read: dialog })
      // Which sessions the update will end: those the old version started through cmd.exe.
      const ending = TABS.map((t) => ({ label: t.label, ends: launched[t.id].throughCmd }))
      for (const why of dialogFaults(dialog, ending)) fault(why)

      const setupLog = path.join(OUT, 'setup-pages.jsonl')
      fs.mkdirSync(OUT, { recursive: true })
      presser = spawn(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.resolve(__dirname, 'helpers/press-setup.ps1'), '-Name', INSTALLER, '-Out', setupLog, '-TimeoutSeconds', '720'],
        { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true })
      const pressed = new Promise<number | null>((resolve) => presser!.once('exit', (code) => resolve(code)))
      await until('the Keep running button', 15_000, () => click(old, '[data-testid="close-dialog-save"]'))
      // Let the click be taken, then leave: an app with a debugger on it does not exit.
      await sleep(1_500)
      old.detach()
      app = null
      const keptClick = at()
      await until('the old app to end', 600_000, () => !alive(oldPid), 1_000)
      record('old-app-ended', { seconds: at() - keptClick, kept: keptRecords().map(withoutSecrets), update: updateLines(root) })
      // The turn held at the model ends while no app runs.
      release('the old app ended')
      record('held-turn-released', released)

      const code = await pressed
      const setupEnded = at()
      const pages = fs.existsSync(setupLog) ? fs.readFileSync(setupLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l.replace(/^\uFEFF/, '')) as Record<string, unknown> } catch { return { line: l } } }) : []
      record('setup', { code, seconds: setupEnded - keptClick, pages })
      if (!pages.some((p) => p.event === 'setup-ended')) throw new Error(`update: Setup did not run to its end with its buttons pressed (the presser exited ${code}); what it saw is under "setup"`)

      /* The new version: the one Setup starts, or else the installed app as a user starts it. */
      const findNew = async () => {
        const all = await processes()
        return mainProcessesOf(all, OLD_EXE).find((p) => p.pid !== oldPid) ?? all.find((p) => appProgram().test(p.name) && p.pid !== oldPid && !/\s--type=/.test(p.cmd) && !/\.(c|m)?js(["'\s]|$)/i.test(p.cmd)) ?? null
      }
      let started = await until('the app Setup starts', 90_000, findNew, 2_000).catch(() => null)
      record('new-app-process', { bySetup: !!started, process: started ? short(started) : null })
      if (!started) {
        const own = spawn(OLD_EXE, [], { env, cwd: path.dirname(OLD_EXE), stdio: 'ignore', detached: true })
        own.unref()
        started = await until('the installed app, started as a user starts it', 30_000, async () => (await processes()).find((p) => p.pid === own.pid) ?? null)
      }
      newPid = started.pid
      app = await attachApp(newPid)
      const next = app
      const version = await next.main<string>("process.mainModule.require('electron').app.getVersion()")
      record('new-app', { version, boot: bootLines(root).slice(-2) })
      if (version !== EXPECT) fault(`update: the app that came up says ${version}, not ${EXPECT}`)

      // Every size the window tells a session from here on (a redraw it asks for).
      await next.main(`(${countSizesInMain})(process.mainModule.require('electron'))`)
      const sizesTold = async (id: string): Promise<number> => (await next.main<SizeTold[]>(`(${sizesToldInMain})()`)).filter((s) => s.id === id).length
      // The cover is watched from the window's first answer: it stands and goes
      // before the pages a new version opens with are pressed.
      await until('the new window answers', 120_000, () => next.page(() => true, null), 250)
      await next.page(watchCover, null)

      /* The window is back: what it shows with no click on any tab. */
      let seenPrompt = false
      await until('the new window with its tabs', 120_000, async () => {
        const w = await readWindow(next)
        seenPrompt ||= w.resumePrompt
        return Object.values(w.cards).some((c) => c !== null) || w.terminals > 0 || w.resumePrompt
      }, 500)
      const back = at()
      record('window-back', { secondsAfterSetup: back - setupEnded })
      await next.screenshot(path.join(OUT, 'new-window.png'))
      // For 60 seconds: the pages the new version opens with (What's new) cover
      // the window and are closed by their own buttons, which is not a click on a
      // tab. Each page's primary button (from 2.1.3-beta.45 the pages' own,
      // setup-next, and after an update look-main; before it button.cta:
      // "Continue", "Set it up", "Next"),
      // and the finish step's skip; never one that starts something else
      // (an account to add). Nothing is pressed while the cover stands.
      const pressPage = () => next.page(() => {
        const button = [...document.querySelectorAll<HTMLElement>('button')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
          .find((e) => {
            const words = (e.textContent ?? '').trim()
            if (e.dataset.testid === 'setup-next' || e.dataset.testid === 'look-main') return true
            return e.classList.contains('cta') ? /^(Set it up|Continue|Next|Done|Finish)\b/.test(words) : /^(Continue|Got it|Done|Skip to the app)$/.test(words)
          })
        button?.click()
        return button ? (button.textContent ?? '').trim() : ''
      }, null)
      const closed: Array<{ second: number; button: string }> = []
      const notices: string[] = []
      for (const end = Date.now() + 60_000; Date.now() < end;) {
        const w = await readWindow(next)
        seenPrompt ||= w.resumePrompt
        if (w.notice && !notices.includes(w.notice)) notices.push(w.notice)
        if (!w.cover) {
          const button = await pressPage()
          if (button) closed.push({ second: at() - back, button })
        }
        await sleep(1_000)
      }
      const cover = await next.page(() => (window as unknown as { __cover?: CoverSeen }).__cover ?? null, null)
      const pageStillUp = await next.page(() => [...document.querySelectorAll<HTMLElement>('.ob-root, [data-testid^="setup-page-"], [data-testid="look-frame"]')].some((e) => e.checkVisibility({ visibilityProperty: true })), null)
      let quiet = await readWindow(next)
      record('opening-pages', { closed, pageStillUp, cover })
      for (const why of coverFaults({ cover, coverStillUp: quiet.cover, pageStillUp })) fault(why)
      await next.screenshot(path.join(OUT, 'new-after-60s.png'))
      if (Object.values(quiet.cards).every((c) => c === null)) {
        // The sidebar shows another list: the Running one is opened (no tab is clicked).
        record('running-list-opened', await click(next, '[data-testid="panel-tab-running"]'))
        await sleep(3_000)
        quiet = await readWindow(next)
      }
      const takeOvers = Object.fromEntries(TABS.map((t) => [t.id, sessionLines(root).filter((l) => l.includes(`tab ${t.id} takes over the ${t.assistant.provider} session`)).length]))
      record('after-60s-no-click', {
        cards: quiet.cards, screens: Object.fromEntries(Object.entries(quiet.screens).map(([k, v]) => [k, tail(v)])),
        resumePrompt: seenPrompt, coverStill: quiet.cover, notice: quiet.notice, notices, dialogs: quiet.dialogs, takeOvers, strip: quiet.strip,
      })
      if (seenPrompt) fault('update: the new version asked whether to resume before it brought the tabs back')
      for (const why of noticeFaults([...notices, quiet.notice ?? ''], ending)) fault(why)
      const promised = order(EXPECT, '2.1.3-beta.43') >= 0
      // Each tab's card against its own card before the update, the screen of the tab in front, and the question left open.
      const cardsBefore = (readings.before as { cards: WindowRead['cards'] }).cards
      const noClick = TABS.map((t) => ({
        label: t.label, before: cardsBefore[t.id], after: quiet.cards[t.id], inFront: quiet.front === t.id,
        rows: tail(quiet.screens[t.id] ?? []).length, lastShown: screenText(quiet, t.id).includes(lastOnScreen(t.first, launched[t.id].throughCmd)),
        // A session the update ended has no question left to show.
        questionOpen: t === CODEX_ASK && !launched[t.id].throughCmd,
      }))
      record('no-click', { judged: promised, tabs: noClick })
      for (const why of noClickFaults(noClick, promised)) fault(why)
      // The end of the turn that was at work, given while no app ran: with another
      // tab in front, the mark of a finished turn comes after its minute. Read
      // before the tab is ever shown, since showing a tab clears that mark.
      const workMarked = launched[CODEX_WORK.id].throughCmd ? null
        : await until('the mark of the finished turn', 70_000, async () => (await readWindow(next)).cards[CODEX_WORK.id]?.needGlow).catch(() => false)

      // A hidden tab's rows are painted when it is shown. Showing it is the only
      // click: its screen is to be there without the session being told a size.
      for (const t of TABS.filter((x) => x.id !== (quiet.front ?? TABS[0].id))) {
        await step(`first show of ${t.label}`, next, async () => {
          const told = await sizesTold(t.id)
          await show(next, t.id)
          await sleep(1_500)
          let rows = tail((await readWindow(next)).screens[t.id] ?? [])
          const toldByShowing = await sizesTold(t.id) - told
          record(`first-show-${t.id}`, { sizesToldBefore: told, sizesToldByShowing: toldByShowing, rows })
          if (promised && rows.length === 0) fault(`update: the terminal of ${t.label} shows no screen when it is first shown`)
          for (const why of firstShowFaults(t.label, toldByShowing, promised)) fault(why)
          // A tab the update ended is started again: it comes back on its conversation.
          if (launched[t.id].throughCmd) {
            await ready(next, t, 'new')
            await until(`the earlier message of ${t.label} on its screen`, 60_000, async () => screenText(await readWindow(next), t.id).includes(t.first.prompt))
            const back = t.back
            if (back) {
              await submit(next, t.id, back.prompt)
              await until(`the answer to the new message of ${t.label} on its screen`, TURN_MS, async () => screenText(await readWindow(next), t.id).includes(back.answer))
              await sleep(3_000)
              for (const why of backFaults(t.label, t.assistant.conversations(realm, projectOf(root, t)), t.first.prompt, back.prompt)) fault(why)
            }
            rows = tail((await readWindow(next)).screens[t.id] ?? [])
            record(`back-${t.id}`, rows)
          }
        })
      }
      await show(next, TABS[0].id)

      /* R0 after, R1, R2: the same processes, taken over once, nothing started beside them. */
      const listAfter = await processes()
      const after = await held(0, listAfter)
      /** A tab's own conversation: the one that holds its first message. */
      const conversationOf = (t: Tab) => t.assistant.conversations(realm, projectOf(root, t)).find((c) => c.said.some((s) => s.includes(t.first.prompt)))?.id ?? null
      const judged = processFaults(listAfter, TABS.map((t, i) => {
        const launch = startedAs(before[i], t.assistant)
        return {
          label: t.label, ended: launch.throughCmd, records: after[i].records, old: { cli: launch.cli, holder: before[i].holder, tree: before[i].tree },
          holderNow: { pid: after[i].holder.pid, tree: after[i].tree.map((p) => p.pid) }, program: t.assistant.program, word: t.assistant.provider, conversation: conversationOf(t),
        }
      }))
      record('processes-after', judged.read)
      for (const why of judged.faults) fault(why)
      record('after', { held: after, kept: keptRecords().map(withoutSecrets), lines: sessionLines(root).slice(-60).map((l) => l.slice(0, 300)), codex: codexWrote(realm), claude: claudeWrote(project, 'qa say first-1') })
      for (const [i, t] of TABS.entries()) {
        const was = before[i]
        const now = after[i]
        const launch = startedAs(was, t.assistant)
        const cli = launch.cli
        if (!cli) {
          fault(`R1: what ran ${t.label} before the update was not read, so it cannot be compared`)
          continue
        }
        const liveCli = now.tree.find((p) => p.pid === cli.pid && p.started === cli.started)
        // Started through cmd.exe: the update ends it. Its old programs were judged above, and its return below.
        if (launch.throughCmd) continue
        if (!liveCli) fault(`update: the CLI of ${t.label} (pid ${cli.pid}, started ${cli.started}) is not the one running under a holder now`)
        if (now.holder.pid !== was.holder.pid || now.holder.started !== was.holder.started) fault(`update: ${t.label} has another holder (${was.holder.pid} then, ${now.holder.pid} now)`)
        if (now.session !== was.session) fault(`update: ${t.label} has another session id`)
        if (takeOvers[t.id] !== 1 || !tookOver(root, t.id, t.assistant.provider)) fault(`update: ${t.label} was taken over ${takeOvers[t.id]} times before any click`)
      }
      const codexFiles = codexWrote(realm).length
      const codexTabs = TABS.filter((t) => t.assistant === CODEX).length
      if (codexFiles !== codexTabs) fault(`update: ${codexFiles} Codex conversations are on disk for ${codexTabs} Codex tabs`)
      const claudeFiles = claudeWrote(project, 'qa say first-1').files
      const claudeTabs = TABS.filter((t) => t.assistant === CLAUDE).length
      if (claudeFiles !== claudeTabs) fault(`update: ${claudeFiles} Claude Code transcripts are on disk for ${claudeTabs} Claude Code tabs`)

      /* R7: the question left open shows Needs you, and its answer clears it. A
       * session the update ended has no question left to show. */
      await step('R7 the question left open', next, async () => {
        if (launched[CODEX_ASK.id].throughCmd) { record('R7', 'not read: the update ended this session'); return }
        record('R7-no-click', { card: quiet.cards[CODEX_ASK.id] })
        await show(next, CODEX_ASK.id)
        const marked = await until('Needs you on the card', 30_000, async () => (await readWindow(next)).cards[CODEX_ASK.id]?.needGlow).catch(() => false)
        record('R7-asked', { marked, rows: tail((await readWindow(next)).screens[CODEX_ASK.id] ?? []) })
        if (!marked) fault('R7: the question left open shows no Needs you after the update')
        await type(next, CODEX_ASK.id, 'y')
        await until('the answer on the screen and no Needs you', TURN_MS, async () => {
          const w = await readWindow(next)
          return answered('approve-cmd-2') && !w.cards[CODEX_ASK.id]?.needGlow && screenText(w, CODEX_ASK.id).includes('uks left question done')
        })
        // The command the question was about ran: the file it writes is in the tab's folder.
        await until('the file the approved command writes', 30_000, () => fs.existsSync(path.join(projectOf(root, CODEX_ASK), 'uks-asked-2.txt')))
      })
      /* R10: the turn that was at work. */
      await step('R10 the turn at work', next, async () => {
        if (launched[CODEX_WORK.id].throughCmd) { record('R10', 'not read: the update ended this session'); return }
        await show(next, CODEX_WORK.id)
        const first = (await readWindow(next)).screens[CODEX_WORK.id] ?? []
        const gaveUp = first.some((l) => /stream disconnected|stream error|timed out/i.test(l))
        const notProven = heldTurnFaults(released, gaveUp)
        for (const why of notProven) fault(why)
        if (gaveUp) {
          record('R10', { released, rows: tail(first) })
          return
        }
        await until('the held answer on the screen', 90_000, async () => screenText(await readWindow(next), CODEX_WORK.id).includes('uks held answer'))
        const rows = (await readWindow(next)).screens[CODEX_WORK.id] ?? []
        const requests = events.filter((e) => e.run === 'hold-turn-1').length
        const sent = codexWrote(realm).flatMap((r) => r.runs).filter((r) => r === 'hold-turn-1').length
        record('R10', { released, requests, inConversation: sent, answerRows: rows.filter((l) => l.includes('uks held answer')).length, marked: workMarked, rows: tail(rows) })
        if (requests !== 1) fault(`R10: the turn at work reached the model ${requests} times`)
        if (sent !== 1) fault(`R10: the message of the turn at work is in the conversation ${sent} times`)
        if (rows.filter((l) => l.includes('uks held answer')).length !== 1) fault('R10: the answer of the turn at work is not on the screen once')
        if (!workMarked) fault('R10: the finished turn raised no mark on its card')
      })

      /* R3, R4, R5, R6: in the tabs that were at rest. */
      const rest = CODEX_REST
      // The baseline is the reading taken before the update, not one read now.
      const restBefore = (readings.before as { codex: ReturnType<typeof codexWrote> }).codex.find((r) => r.runs.includes('say-before-1'))
      await step('R3 the conversation on the screen', next, async () => {
        await show(next, rest.id)
        // A tab the update ended is started again, and a new start can ask its first questions.
        await codexReady(next, rest.id, 'new')
        await until('the answer given before the update, on the screen', 60_000, async () => screenText(await readWindow(next), rest.id).includes('uks first answer'))
        const w = await readWindow(next)
        record('R3', { strip: w.strip, rows: tail(w.screens[rest.id] ?? []) })
      })
      await step('R4 a message sent from the app', next, async () => {
        const takes = await until('the command button', 30_000, () => click(next, `button[data-command-id="${CAST.id}"]`))
        await until('the answer to the command button on the screen', TURN_MS, async () => answered('say-after-1') && screenText(await readWindow(next), rest.id).includes('uks later answer'))
        await sleep(8_000)
        const sent = codexWrote(realm).flatMap((r) => r.runs).filter((r) => r === 'say-after-1').length
        const w = await readWindow(next)
        const wrote = codexWrote(realm).find((r) => r.runs.includes('say-before-1'))
        record('R4', { pressed: takes, inConversation: sent, requests: events.filter((e) => e.run === 'say-after-1'), strip: w.strip, rows: tail(w.screens[rest.id] ?? []), mode: wrote?.mode, modeBefore: restBefore?.mode })
        if (sent !== 1) fault(`R4: the message sent from the app is in the conversation ${sent} times`)
        for (const why of restFaults(restBefore, codexWrote(realm), 'say-after-1')) fault(why)
        const stripBefore = (readings.before as { strip: WindowRead['strip'] }).strip
        if (w.strip.model !== stripBefore.model || w.strip.effort !== stripBefore.effort) fault(`R6: the model or effort shown changed (${stripBefore.model} ${stripBefore.effort} then, ${w.strip.model} ${w.strip.effort} now)`)
        if (w.strip.mode !== null && /As started|Not known/i.test(w.strip.mode)) fault(`R6: after a turn the mode still reads "${w.strip.mode}"`)
        if (quiet.strip.mode !== null && /As started/i.test(quiet.strip.mode)) fault('R6: right after the take-over the mode reads As started')
      })
      await step('R3 R4 the Claude Code tab', next, async () => {
        await show(next, CLAUDE_REST.id)
        await claudeReady(next, CLAUDE_REST.id)
        await until('the answer given before the update, on the screen', 60_000, async () => screenText(await readWindow(next), CLAUDE_REST.id).includes('qa said first-1'))
        await until('the command button', 30_000, () => click(next, `button[data-command-id="${CAST.id}"]`))
        await until('the answer to the command button on the screen', TURN_MS, async () => screenText(await readWindow(next), CLAUDE_REST.id).includes('qa said later-1'))
        await sleep(8_000)
        const wrote = claudeWrote(project, 'qa say later-1')
        record('R4-claude', { inConversation: wrote.sent, transcripts: wrote.files, rows: tail((await readWindow(next)).screens[CLAUDE_REST.id] ?? []) })
        if (wrote.sent !== 1) fault(`R4: the message sent from the app is in the Claude Code conversation ${wrote.sent} times`)
      })
      await step('R5 a question of Claude Code raises and clears Needs you', next, async () => {
        await show(next, CLAUDE_REST.id)
        await submit(next, CLAUDE_REST.id, 'qa main q1')
        await until('Needs you on the card', TURN_MS, async () => (await readWindow(next)).cards[CLAUDE_REST.id]?.needGlow)
        record('R5-claude-asked', { rows: tail((await readWindow(next)).screens[CLAUDE_REST.id] ?? []) })
        const made = path.join(project, 'qa-q1.txt')
        let pressed = ''
        await until('Needs you gone after the answer', TURN_MS, async () => {
          const rows = tail((await readWindow(next)).screens[CLAUDE_REST.id] ?? [])
          const text = rows.join('\n')
          // Each box is answered once, as it stands: Yes is not always the highlighted answer.
          if (!fs.existsSync(made) && text !== pressed && /Do you want to proceed\?|enter to stay in auto mode/.test(text)) {
            pressed = text
            if (rows.some((l) => /\u276f\s*(?:\d+\.\s*)?No\b/.test(l))) { await type(next, CLAUDE_REST.id, '\u001b[B'); await sleep(500) }
            await type(next, CLAUDE_REST.id, '\r')
            await sleep(1_500)
          }
          return fs.existsSync(made) && !(await readWindow(next)).cards[CLAUDE_REST.id]?.needGlow
        })
      })
      await step('R5 a question raises and clears Needs you', next, async () => {
        await show(next, rest.id)
        await submit(next, rest.id, 'p11 probe approve-cmd-1')
        await until('Needs you on the card', TURN_MS, async () => (await readWindow(next)).cards[rest.id]?.needGlow)
        record('R5-asked', { rows: tail((await readWindow(next)).screens[rest.id] ?? []) })
        await type(next, rest.id, 'y')
        await until('Needs you gone after the answer', TURN_MS, async () => answered('approve-cmd-1') && !(await readWindow(next)).cards[rest.id]?.needGlow)
        await until('the file the approved command writes', 30_000, () => fs.existsSync(path.join(projectOf(root, rest), 'uks-asked-1.txt')))
        record('R5', { card: (await readWindow(next)).cards[rest.id] })
      })
    } catch (e) {
      fault(`stopped: ${(e as Error).message.slice(0, 900)}`)
      await evidence(app, 'stopped')
    } finally {
      try {
        record('stand-in', events)
        record('claude-transcripts', claudeWrote(project, 'qa'))
        record('log-update', updateLines(root))
        fs.mkdirSync(path.join(OUT, 'records'), { recursive: true })
        for (const [kind, list] of [['store', storeRecords()], ['kept', keptRecords()]] as const) fs.writeFileSync(path.join(OUT, 'records', `${kind}.json`), JSON.stringify(list.map(withoutSecrets), null, 2))
        fs.writeFileSync(path.join(OUT, 'app.log'), appLog(root).split('\n').slice(-4000).join('\n'))
        const saved = path.join(root, 'resources', 'CONFIG', 'session-state.json')
        if (fs.existsSync(saved)) fs.copyFileSync(saved, path.join(OUT, 'saved-tabs.json'))
      } catch (e) {
        console.log(`[uks] the readings were not all kept: ${(e as Error).message}`)
      }
      app?.detach()
      // Only what this run started, each by its own id.
      const holders = storeRecords().map((r) => Number(r.pid)).filter((p) => p > 0)
      for (const pid of [oldProc?.pid ?? 0, newPid, presser?.exitCode === null ? presser.pid ?? 0 : 0, ...holders]) if (pid && alive(pid)) endTree(pid)
      if (holdTimer) clearTimeout(holdTimer)
      release('the end of the run')
      await codexStandIn.close().catch(() => undefined)
      claudeStandIn.server.closeAllConnections()
      await new Promise<void>((r) => claudeStandIn.server.close(() => r()))
      record('claude-stand-in', claudeStandIn.seen)
      save()
    }
    expect(faults, `the faults the update check found:\n${faults.join('\n')}`).toEqual([])
  })
})
