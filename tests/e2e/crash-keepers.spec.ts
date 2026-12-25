/**
 * Crash recovery phase 3, PR 1 (2.1.3-beta.38, "Sessions outlive the app"):
 * the app keeps and takes back, in the built app (out/main, not packaged).
 *
 * On the Windows runner (the dispatched Snap e2e job), with agent sessions
 * through the session helper and the fake CLI this commit built
 * (helper/target/release/aicc-fake-cli.exe, AICC_FAKE_CLI_AS=claude) copied
 * as claude.exe first on the app's PATH, two Claude Code tabs on two accounts
 * (A and B) are resumed and shown, each through its holder, and each with
 * its record (`<data>/helper/kept/<session>.json`: its tab entry and its
 * account). Then the app's main process is ended with `taskkill /T /F` (a
 * crash, not a quit), 150 s pass (the helper's own away clock is 120 s, so a
 * holder still running is on the agent hold's 30-minute clock), and the app
 * starts again at the same data folder:
 *
 * - both holders are the same processes, still running, each tab takes its
 *   session over with no new CLI (the fake CLI's log has no second start),
 *   each on its account, and no Resume sessions window is shown;
 * - the same with the saved file (and its .bak) deleted: the session load
 *   answers both tabs from the records;
 * - one holder ended beside a live one: the live one is taken over, the
 *   window offers the other alone.
 *
 * On macOS and Linux (the dispatched Paste e2e job), the guard, with agent
 * sessions through the helper off and on: two tabs resumed and shown, the
 * app killed with SIGKILL, the next start's Resume sessions window offers each tab,
 * and each comes back on its own account after Resume. And a terminal closes
 * with the app (2.1.3-beta.38, #791), three soft checks, each recorded before
 * any fails the test: on Linux, the vision browser the app starts at boot
 * holds no terminal master (its /proc/<pid>/fd read before the kill; not
 * made, and said so, when no browser is listed in time); each resume list
 * the tabs that can start opened (both, but on a Mac only the primary
 * account's: the app refuses the other, and that tab says why), and the
 * CLI stand-in under it, with the route off, is gone within 10 s of the
 * kill, before the next start; with the route on or nothing saved, the
 * session helper holds each tab's session, and off Windows a holder keeps
 * its session, a resume list included, for the helper's own away clock
 * (store::DEFAULT_AWAY_SECS, 120 s; ADR-048 lengthens it on Windows alone)
 * once the app is gone, so each one still running 10 s after the kill runs
 * under a holder of this run's store (its parent chain reaches
 * `aicc-helper hold --store <data>/helper/store`), and each one's holder is
 * recorded: a resume list the app itself leaks still fails; and in every
 * route the teardown's sweep finds no resume list.
 *
 * 2.1.3-beta.38 (RECP3 PR 3, the local default): with nothing saved (the
 * setting absent, as a new install has it), each tab's session is in a
 * keeper (its record and its holder): the first Windows test starts that
 * way, and the macOS and Linux check runs a third time that way; the Paste
 * e2e job builds the helper and puts it beside out/main for this, as the
 * Snap e2e job does. The shared seed (seedCleanConfig) saves the route off
 * by name; each mode here sets its own.
 *
 * Each reading is one `[crash-keepers]` line and is kept in
 * crash-keepers-readings.json under CRASH_E2E_OUT (default
 * test-results/crash-keepers). No pull request or push runs it.
 *
 * 2.1.3-beta.39 (SNAP39): every click goes through clickKept (clickOrRead)
 * (helpers/launch-stall.ts), bounded at 10 s with its effect asserted. A click
 * Playwright cannot finish, as in run 49615652130 (the Don't open click after
 * the relaunch: Input.dispatchMouseEvent never acknowledged), is read and
 * logged as one `[click-stall]` line, then made through the DOM; a
 * `click-stall-*` reading is kept and attached to the report, and the test
 * fails (2.1.3-beta.40, issue #816): the window took no input.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test, expect, _electron as electron, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { clickKept, stripColour } from './helpers/launch-stall'
import { appLog, jsonIn, readJson, sessionLines, tookOver } from './helpers/kept-sessions'
import { hostPipeIo, hostSweepIo, identityOf, readPipeHolders, readSweepRows, runSweep, sameProcess, startIdentity, type HeldStart, type Identity } from './helpers/leftover-sweep'
import { resolveCdpPort } from '../../src/shared/cdp-ports'

const IS_WIN = process.platform === 'win32'
const OUT = process.env.CRASH_E2E_OUT ?? path.resolve(__dirname, '../../test-results/crash-keepers')
const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const FAKE_CLI = path.resolve(__dirname, '../../helper/target/release/aicc-fake-cli.exe')
/** What the fake CLI's Claude Code mode answers to `--version`. */
const VERSION_LINE = '2.1.332 (Claude Code)'
/** The helper's own away clock is 120 s: a holder still running after this is on the agent hold's clock. */
const AWAY_WAIT_MS = 150_000
const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const TAB_A = 'crash-keepers-a'
const TAB_B = 'crash-keepers-b'
const ACCOUNT_A = 'profile-e2e-crash-a'
const ACCOUNT_B = 'profile-e2e-crash-b'
const LABEL = { [TAB_A]: 'Keeper A', [TAB_B]: 'Keeper B' } as Record<string, string>

const readings: Record<string, unknown> = {}
function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[crash-keepers] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'crash-keepers-readings.json'), JSON.stringify(readings, null, 2))
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
async function until<T>(what: string, ms: number, get: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await get()
    if (v) return v
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`)
    await sleep(250)
  }
}

const keptRecords = (dataDir: string) => jsonIn(path.join(dataDir, 'helper', 'kept'))
const storeRecords = (dataDir: string) => jsonIn(path.join(dataDir, 'helper', 'store'))
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }

/** The fake CLI's starts, from its log (one JSON object a line). */
function cliStarts(log: string): Array<{ pid: number; at: number; cwd: string }> {
  let text = ''
  try { text = fs.readFileSync(log, 'utf8') } catch { return [] }
  return text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) } catch { return null } })
    .filter((r): r is { t: string; pid: number; at: number; cwd: string } => !!r && r.t === 'start')
}

/** Kill a process and its tree (Windows) or the process (elsewhere). */
function kill(pid: number | undefined): void {
  if (!pid) return
  if (IS_WIN) spawnSync(path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 })
  else { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
}
const pidOf = (app: ElectronApplication | undefined): number | undefined => { try { return app?.process().pid } catch { return undefined } }

/** A start at the same data folder (after a crash), with a user data folder of its own as a relaunch has. No key is pressed, so the Resume sessions window, if any, stays. */
async function launchAt(dataDir: string, tag: string, env: Record<string, string | undefined>): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: [APP_PATH, `--user-data-dir=${path.join(dataDir, `electron-userdata-${tag}`)}`],
    env: isolatedLaunchEnv(dataDir, env),
  })
  noteStart(app)
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('[data-tour="new-config"]', { timeout: 30_000 })
  return { app, page }
}

/**
 * How a start has agent sessions through the session helper: saved on, saved
 * off (past the one-time move to the default, so it stays off), or nothing
 * saved (2.1.3-beta.38: the default, on).
 */
type Route = 'on' | 'off' | 'default'

/** The two tabs to resume, each on its account, and the two accounts (no sign-in: the fake CLI reads none). */
function seed(dataDir: string, route: Route): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const resources = path.join(dataDir, 'resources')
  const config = path.join(resources, 'CONFIG')
  const profiles = path.join(resources, 'account-profiles')
  fs.mkdirSync(profiles, { recursive: true })
  fs.writeFileSync(path.join(profiles, 'profiles.json'), JSON.stringify({
    profiles: [
      // Shape-complete (AccountProfile): no address, as an account not signed in has none.
      { id: ACCOUNT_A, name: 'Account A', accountEmail: '', createdAt: 1, isPrimary: true },
      { id: ACCOUNT_B, name: 'Account B', accountEmail: '', createdAt: 2 },
    ],
  }, null, 2))
  // Each account's own folder, with no sign-in in it.
  for (const id of [ACCOUNT_A, ACCOUNT_B]) fs.mkdirSync(path.join(profiles, id, '.claude'), { recursive: true })
  const settingsFile = path.join(config, 'settings.json')
  const settings = readJson(settingsFile) ?? {}
  // The Settings switch for agent sessions through the session helper
  // (session-helper/app-wiring.ts AGENT_SESSIONS_SETTING, AGENT_DEFAULT_ON_GUARD).
  const { agentSessionsThroughHelper: _route, agentHelperDefaultOnMigrated: _moved, ...rest } = settings
  const saved = route === 'on' ? { agentSessionsThroughHelper: true } : route === 'off' ? { agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true } : {}
  fs.writeFileSync(settingsFile, JSON.stringify({ ...rest, ...saved }, null, 2))
  const sessions = [[TAB_A, ACCOUNT_A, '#89b4fa'], [TAB_B, ACCOUNT_B, '#a6e3a1']].map(([id, profileId, color]) => ({
    id, label: LABEL[id], workingDirectory: work, color, sessionType: 'local', provider: 'claude', profileId,
  }))
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TAB_A, savedAt: Date.now() }, null, 2))
}

/** Windows: the fake CLI as claude.exe in its own folder; answers the folder to put first on PATH. */
function fakeCliBin(dataDir: string): string {
  const bin = path.join(dataDir, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.copyFileSync(FAKE_CLI, path.join(bin, 'claude.exe'))
  return bin
}

/** What the stand-in for Claude Code ends as: it execs this, so it is the process under a resume list's picker whose command line is this. */
const STAND_IN_SLEEP = 'sleep 3600'
/**
 * What the stand-in answers to `claude auth status`: the form a signed-out Claude Code gives (JSON with `loggedIn: false`, and exit 1), which
 * the app's sign-in check reads (src/main/account-web/claude-cli-auth.ts parseAuthStatus; on an exit 1 it goes on to the credential file, and
 * these accounts have none, which is the answer it reached when the stand-in did not answer at all).
 */
const STAND_IN_AUTH_STATUS = '{"loggedIn":false}'
/**
 * macOS and Linux: a stand-in for Claude Code that answers its version and its sign-in check, and otherwise waits. The app runs the sign-in check
 * at its start through `sh -c claude auth status`, and the stand-in used to wait there for good: the test ends the app with SIGKILL, so nobody ended
 * that `sh` or the `sleep` under it, and both held the app's output (Playwright's pipes 3 and 4), which the worker teardown waits for past its 30 s
 * (CI runs 50511914191 and 50515915012). The real CLI answers and exits; so does this.
 */
function standInBin(dataDir: string): string {
  const bin = path.join(dataDir, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'claude'), [
    '#!/bin/sh',
    `case "$1" in --version|-v) echo "${VERSION_LINE}"; exit 0;; esac`,
    `case "$1 $2" in 'auth status') echo '${STAND_IN_AUTH_STATUS}'; exit 1;; esac`,
    'echo "Crash keepers stand-in: ready"',
    `exec ${STAND_IN_SLEEP}`,
    '',
  ].join('\n'), { mode: 0o755 })
  return bin
}

const resumePrompt = (page: Page) => page.getByRole('dialog', { name: /Resume sessions/i })

/** What the window shows when a step does not come: its text (raced, so a page that does not answer says so) and a screenshot, kept in OUT. */
async function screenOf(page: Page, tag: string): Promise<string> {
  const race = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, sleep(ms).then(() => null)])
  const text = (await race(page.evaluate(() => document.body?.innerText ?? '').catch((e: unknown) => `the page did not answer: ${stripColour(String(e))}`), 5_000)) ?? 'the page did not answer in 5 s'
  fs.mkdirSync(OUT, { recursive: true })
  await race(page.screenshot({ path: path.join(OUT, `${tag}-${process.platform}.png`) }).catch(() => null), 10_000)
  fs.writeFileSync(path.join(OUT, `${tag}-${process.platform}.txt`), text)
  return text.replace(/\s+/g, ' ').trim().slice(0, 800)
}

/** The repo's folder, for the scrub of what a click stall keeps (a public artifact). */
const REPO_ROOT = path.resolve(__dirname, '../..')

/**
 * One click in the app the spec started (2.1.3-beta.39, lane SNAP39), through clickKept (launch-stall.ts): bounded at 10 s, and a click
 * Playwright cannot finish (Input.dispatchMouseEvent never acknowledged: CI run 49615652130 stopped here, at the Don't open click after
 * launchAt's relaunch, with the element visible, enabled and stable and then 30 s of nothing) is read once, logged as one `[click-stall]`
 * line, and made through the DOM, its readings kept, and then the test fails (issue #816: the window took no input). `effect` fails unless the
 * click did what it is for, so a click that did nothing still fails. Every click of this spec goes through it; none is made with a bare locator.click.
 */
async function click(locator: Locator, label: string, effect: () => Promise<unknown>): Promise<void> {
  await clickKept(locator, label, effect, {
    dataDir: current.ctx?.dataDir, repoRoot: REPO_ROOT, record, keySuffix: `-${process.platform}`,
    attach: (name, body) => test.info().attach(name, { body, contentType: 'application/json' }),
  })
}

/** Show each tab. 2.1.3-beta.42 (#825): a restored tab starts, and takes its kept session over, by itself behind the Restoring cover, shown or not; showing is only the click. */
async function showEach(page: Page, ids: string[]): Promise<void> {
  const running = page.locator('[data-testid="panel-tab-running"]')
  try {
    await expect(running).toHaveCount(1, { timeout: 20_000 })
  } catch {
    throw new Error(`the sidebar's Running tab did not show; the window reads: ${await screenOf(page, 'no-running-tab')}`)
  }
  await click(running, 'running-tab', () => expect(running).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 }))
  for (const id of ids) {
    await expect(page.locator(`[data-session-id="${id}"]`)).toHaveCount(1, { timeout: 45_000 })
    await click(page.locator(`[data-session-id="${id}"]`), `session-tab-${id}`, () => expect(page.locator(`[data-terminal-session="${id}"] .xterm`)).toHaveCount(1, { timeout: 30_000 }))
  }
}

/** Keeps what main writes into a tab from now on. A start the app refuses says why there, in the tab; the app's log
 *  holds only the kind of the error (log-marks.ts errorKind). Called before the tab starts. */
async function hearTab(page: Page, id: string): Promise<void> {
  await page.evaluate((tab) => {
    const w = window as unknown as { heardTabs?: Record<string, string>; electronAPI: { pty: { onData: (id: string, cb: (data: string) => void) => () => void } } }
    const heard = (w.heardTabs ??= {})
    heard[tab] = ''
    w.electronAPI.pty.onData(tab, (data) => { heard[tab] = (heard[tab] + data).slice(-20_000) })
  }, id)
}
const heardFrom = (page: Page, id: string): Promise<string> =>
  page.evaluate((tab) => (window as unknown as { heardTabs?: Record<string, string> }).heardTabs?.[tab] ?? '', id)

/** Resume the seeded tabs and show each. */
async function resumeAndShow(page: Page): Promise<void> {
  const prompt = resumePrompt(page)
  await expect(prompt).toBeVisible({ timeout: 30_000 })
  await click(prompt.getByRole('button', { name: 'Resume' }), 'resume', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }))
  await showEach(page, [TAB_A, TAB_B])
}

type Keeper = { tab: string; session: string; holderPid: number; account: unknown; tabEntry: unknown }

/** The helper's folders and its log lines, for a wait that did not come: made-up ids only, the data folder written <data>; kept in OUT. */
function helperStateOf(dataDir: string): string {
  const kept = keptRecords(dataDir).map((k) => ({ label: k.label, session: k.session, provider: k.provider, account: k.account, tab: !!k.tab }))
  const store = storeRecords(dataDir).map((r) => ({ label: r.label, session: r.session, pid: r.pid }))
  const lines = sessionLines(dataDir).slice(-60).map((l) => l.split(dataDir).join('<data>'))
  // RECP3 PR 3: the app's other lines that name either tab (its spawn, its
  // route), so a tab whose session no holder took says which way it started.
  const tabLines = appLog(dataDir).split('\n').filter((l) => !l.includes('[session-helper]') && (l.includes(TAB_A) || l.includes(TAB_B))).slice(-40).map((l) => l.split(dataDir).join('<data>'))
  const state = `kept ${JSON.stringify(kept)}\nstore ${JSON.stringify(store)}\n${lines.join('\n')}\ntabs:\n${tabLines.join('\n')}`
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, `helper-state-${process.platform}-${Date.now()}.txt`), state)
  return state
}

/** A failed step's error with the helper's folders and log after it (helperStateOf), once. */
function withHelperState(e: unknown): Error {
  const err = e instanceof Error ? e : new Error(String(e))
  const dataDir = current.ctx?.dataDir
  if (!dataDir || err.message.includes("the helper's folders and log")) return err
  err.message = `${err.message}; the helper's folders and log: ${helperStateOf(dataDir).slice(0, 4000)}`
  return err
}

/** Each tab's holder and record, once both records carry their tab entry (written at the session save). */
async function keepersOf(dataDir: string, ms: number): Promise<Keeper[]> {
  try {
    return await keepersBy(dataDir, ms)
  } catch (e) {
    throw new Error(`${(e as Error).message}; the helper's folders and log: ${helperStateOf(dataDir).slice(0, 4000)}`)
  }
}

async function keepersBy(dataDir: string, ms: number): Promise<Keeper[]> {
  return until('both records with their tab entries, and both holders', ms, () => {
    const kept = keptRecords(dataDir)
    const store = storeRecords(dataDir)
    const out: Keeper[] = []
    for (const tab of [TAB_A, TAB_B]) {
      const r = kept.find((k) => k.label === tab)
      const h = r && store.find((s) => s.session === r.session)
      if (!r || !r.tab || !h || typeof h.pid !== 'number') return null
      out.push({ tab, session: String(r.session), holderPid: h.pid, account: r.account, tabEntry: r.tab })
    }
    return out
  })
}

/** RECP3 PR 3, on macOS and Linux: the session of each of `tabs` in a holder
 *  of the helper's store. The kept records are Windows-only (manager.ts
 *  recordable: a start after a crash takes a session back on Windows alone),
 *  so here a keeper is its holder. */
async function holdersOf(dataDir: string, tabs: readonly string[], ms: number): Promise<Array<{ tab: string; session: string; holderPid: number }>> {
  try {
    return await until(`the sessions of ${tabs.join(' and ')} in a holder`, ms, () => {
      const store = storeRecords(dataDir)
      const out: Array<{ tab: string; session: string; holderPid: number }> = []
      for (const tab of tabs) {
        const h = store.find((s) => s.label === tab)
        if (!h || typeof h.pid !== 'number' || typeof h.session !== 'string') return null
        out.push({ tab, session: h.session, holderPid: h.pid })
      }
      return out
    })
  } catch (e) {
    throw new Error(`${(e as Error).message}; the helper's folders and log: ${helperStateOf(dataDir).slice(0, 6000)}`)
  }
}

const claudeTookOver = (dataDir: string, tab: string) => tookOver(dataDir, tab, 'claude')

let current: { ctx?: IsolatedApp; next?: { app: ElectronApplication; page: Page }; holders: number[] } = { holders: [] }

/**
 * A start still running, ended as closeIsolatedApp ends one: a close raced
 * against 5 s, then its process group (Playwright starts it as a group of its
 * own on macOS and Linux), then the process.
 */
async function endStart(app: ElectronApplication | undefined): Promise<void> {
  const pid = pidOf(app)
  if (!app || !pid) return
  await Promise.race([app.close().catch(() => undefined), sleep(5_000)])
  try { process.kill(-pid, 'SIGKILL') } catch { /* gone, or no group */ }
  kill(pid)
}

// macOS and Linux: what a start leaves running past its end, swept as
// paste-unix.spec.ts sweeps it. The app starts a vision browser at boot on
// this run's port, detached, so ending the app leaves it, and it keeps the
// app's output open: Playwright waits for that at its worker teardown, past
// 30 s (runs 49159210874 and 49160790931, once the next start lived through
// its Resume long enough to start one). What the browser started itself was left
// running too (run 50511914191: '[chrome]' with two cat programs under it), so
// the sweep takes every program under a leftover as well, and it is made
// by helpers/leftover-sweep.ts, as paste-unix.spec.ts makes it.
const ELECTRON_DIST = path.resolve(__dirname, '../../node_modules/electron/dist')
/** The vision browser's debug port here: the app is not packaged (out/main/index.js). */
const VISION_PORT = resolveCdpPort(false)
const visionBrowserOfThisPort = (args: string): boolean =>
  new RegExp(`--remote-debugging-port=${VISION_PORT}(?![0-9])`).test(args) && new RegExp(`(?:chrome|edge)-debug-${VISION_PORT}(?![0-9])`).test(args)

type Proc = { pid: number; ppid: number; stat: string; args: string }
/** Every process now, by its pid, its parent, its state and its command line. */
function processes(): Proc[] {
  const r = spawnSync('/bin/ps', ['-A', '-o', 'pid=,ppid=,stat=,args='], { env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 30_000 })
  return String(r.stdout ?? '').split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), stat: m[3], args: m[4] }))
}
/** Processes as a reading shows them: the data folder written <data>, each command line cut at 160. */
const shownProcesses = (dataDir: string, ps: Array<{ pid: number; args: string }>) => ps.map((p) => ({ pid: p.pid, args: p.args.split(dataDir).join('<data>').slice(0, 160) }))
/** Every program that ran before this test's first start (a developer's own, an earlier test's), by pid and start time: never swept (what is under it: helpers/leftover-sweep.ts). */
let runningBefore: Identity[] = []
/**
 * Each start of the app in this test (its pid and start time), noted when the start was made. Playwright starts the app as a group of its own,
 * so its pid is the id of its program group, and what the app starts without a group of its own stays in it when the test ends the app with
 * SIGKILL: the sign-in check's `sh -c claude auth status` and the stand-in's sleep under it (CI run 50515915012), which no command line names.
 * The sweep takes what still runs in each of those groups, the app itself ended or not (helpers/leftover-sweep.ts PickOf.starts).
 */
let starts: Identity[] = []
/** The process of each of those starts as Playwright holds it, for the reading of who holds its pipes (helpers/leftover-sweep.ts readPipeHolders). */
let startChildren: HeldStart[] = []
function noteRunningBefore(): void {
  runningBefore = readSweepRows().map(identityOf)
  starts = []
  startChildren = []
}
/** A start of the app, noted (off Windows, where the sweep is). */
function noteStart(app: ElectronApplication | undefined): void {
  const pid = pidOf(app)
  if (IS_WIN || !pid) return
  starts.push(startIdentity(pid))
  try { if (app) startChildren.push(app.process()) } catch { /* the process is gone */ }
}

/**
 * This test's leftovers: a program of its data folder, of this checkout's Electron, or the vision browser on this run's port, and every program under
 * one of them (helpers/leftover-sweep.ts pickLeftovers). Stopped, then ended, by pid and start time (runSweep); what was found, refused and left
 * after is recorded as it always was, with the programs taken for running under another (under) and the rounds that took something. Answers what was found.
 */
async function sweepLeftovers(dataDir: string, tag: string): Promise<Array<{ pid: number; args: string }>> {
  const swept = await runSweep(hostSweepIo, {
    self: process.pid,
    ours: (args) => args.includes(dataDir) || args.includes(ELECTRON_DIST) || visionBrowserOfThisPort(args),
    before: runningBefore,
    starts,
  })
  record(`teardown-${tag}`, {
    leftovers: shownProcesses(dataDir, swept.found),
    refused: swept.refused,
    after: shownProcesses(dataDir, swept.after),
    under: swept.under.map((p) => ({ ppid: p.ppid, ...shownProcesses(dataDir, [p])[0] })),
    rounds: swept.rounds,
    grouped: swept.grouped.map((p) => ({ ppid: p.ppid, pgid: p.pgid, ...shownProcesses(dataDir, [p])[0] })),
    starts: starts.map((s) => s.pid),
  })
  // Linux: a start that has not closed 5 s after the sweep is read for who holds its pipes (nothing is ended by it; a start that closed in time says nothing).
  if (process.platform === 'linux') {
    for (const [i, child] of startChildren.entries()) {
      const held = await readPipeHolders(child, hostPipeIo, (args) => args.split(dataDir).join('<data>').slice(0, 160))
      if (held) record(`pipe-holders-${tag}-start-${i + 1}`, held)
    }
  }
  return swept.found
}

// Linux (2.1.3-beta.38, #791): a terminal must close with the app. Its
// master, in the app, was passed to every child the app started while the
// terminal was open (node-pty marks it close-on-exec only in its own child),
// so the vision browser the app starts (at boot then, at the first vision call now) held it, and a resume list the
// killed app had open ran on with its CLI (runs 49162577795, 49171538747).
/** A resume list's picker in this run's data folder. */
const resumePicker = (dataDir: string) => path.join(dataDir, 'resources', 'scripts', 'resume-picker.js')
/** The processes now that are not zombies (a zombie is not running). */
const liveProcesses = (): Proc[] => processes().filter((p) => !p.stat.startsWith('Z'))
/**
 * This run's resume lists (the picker, by its path in the data folder) and
 * every process under each (the CLI stand-in, by its parent: its command line
 * names no data folder, so the sweep never lists it), among `all`.
 */
function resumeLists(dataDir: string, all: Proc[] = liveProcesses()): Proc[] {
  const out = all.filter((p) => p.args.includes(resumePicker(dataDir)))
  for (let i = 0; i < out.length; i++) for (const c of all) if (c.ppid === out[i].pid && !out.some((o) => o.pid === c.pid)) out.push(c)
  return out
}
// RECP3 PR 3 (the local default), off Windows: with the route on or nothing
// saved, each tab's session (its resume list and the CLI under it) runs in a
// holder, and a holder keeps its session for the helper's own away clock
// (helper/src/store.rs DEFAULT_AWAY_SECS, 120 s; manager.ts gives a tab's
// holder AGENT_AWAY_SECS on Windows alone) once the app is gone: run
// 49250343793 found both Linux lists, and the Mac's one, with their CLIs,
// still running 10 s after the kill in those two routes.
/** The holders' store of this run's data folder: manager.ts STORE in the helper's root, which an e2e start keeps in its data folder (install.ts helperRootDir: `<CCC_E2E_DATA_DIR>/helper`). */
const storeOf = (dataDir: string) => path.join(dataDir, 'helper', 'store')
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * Whether a command line is a holder of this run's store: the session helper
 * started as `aicc-helper hold --store <this run's store> ...` (manager.ts
 * starts `hold --store <store> ... --detach`, which starts the holder again
 * with `hold --store <store>` first: helper/src/main.rs detached).
 */
const holdsThisStore = (dataDir: string, args: string): boolean =>
  new RegExp(`(?:^|/)aicc-helper hold --store ${escapeRe(storeOf(dataDir))}(?: |$)`).test(args)
/**
 * The holder of this run's store that `pid` runs under: the first process up
 * its parent chain, among `all` (live processes), that is one (holdsThisStore).
 * Answers its pid, or null, and the chain read (each ancestor up to it, or up
 * to the first one not listed, or init).
 */
function holderAbove(dataDir: string, pid: number, all: Proc[]): { holder: number | null; chain: Proc[] } {
  const byPid = new Map(all.map((p) => [p.pid, p]))
  const seen = new Set<number>([pid])
  const chain: Proc[] = []
  for (let up = byPid.get(pid)?.ppid; up !== undefined && up > 1 && !seen.has(up);) {
    seen.add(up)
    const p = byPid.get(up)
    if (!p) break
    chain.push(p)
    if (holdsThisStore(dataDir, p.args)) return { holder: p.pid, chain }
    up = p.ppid
  }
  return { holder: null, chain }
}
/**
 * The tabs whose start the app allows. On a Mac only the primary account's
 * tab starts: the app refuses any other Claude account there
 * (MAC_NON_PRIMARY_REFUSAL in src/main/account-profiles.ts), so tab B, on the
 * second account, never opens a terminal or a resume list on macOS (runs
 * 49206284391, 49207503671 and 49214423493; the tab says so). Account A is
 * the primary one seeded.
 */
const TABS_THAT_START = process.platform === 'darwin' ? [TAB_A] : [TAB_A, TAB_B]
/** The app's refusal of a Claude account other than the primary one on a Mac, as the tab itself says it (the pin in paste-e2e-job.test.ts holds it to the app's text). */
const MAC_REFUSAL = 'On a Mac, only your normal Claude sign-in can be used'
/** How long the Mac check waits for tab B to say its refusal. It ends as soon as the line is there (55 ms after tab B was shown in run 49214423493). */
const REFUSAL_WAIT_MS = 15_000
/** How long the wait for each tab's resume list may last. It ends as soon as every tab has one with its CLI stand-in under it; the test's own limit is 240 s. */
const RESUME_LIST_WAIT_MS = 45_000
type SeenAt = { picker?: number; cli?: number }
/**
 * Waits until each of `tabs` has its resume list running (its picker, which
 * names the tab's own settings file) with the CLI stand-in under it (the
 * process whose command line is STAND_IN_SLEEP: the picker starts git, and on
 * a Mac the developer tools' license check, before it starts the CLI, and
 * those are not it), for at most RESUME_LIST_WAIT_MS. Answers every resume list then running, when each
 * tab's picker and stand-in were first seen (ms after the wait began; 0 is
 * there at the first look), and the tabs still missing a list or its stand-in.
 */
async function waitForResumeLists(dataDir: string, tabs: string[]): Promise<{ lists: Proc[]; seen: Record<string, SeenAt>; missing: string[] }> {
  const began = Date.now()
  const seen: Record<string, SeenAt> = Object.fromEntries(tabs.map((tab) => [tab, {}]))
  for (;;) {
    const all = liveProcesses()
    const lists = resumeLists(dataDir, all)
    const missing = tabs.filter((tab) => {
      const picker = lists.find((p) => p.args.includes(resumePicker(dataDir)) && p.args.includes(`settings-${tab}.json`))
      const cli = picker ? lists.find((c) => c.ppid === picker.pid && c.args === STAND_IN_SLEEP) : undefined
      if (picker && seen[tab].picker === undefined) seen[tab].picker = Date.now() - began
      if (cli && seen[tab].cli === undefined) seen[tab].cli = Date.now() - began
      return !picker || !cli
    })
    if (missing.length === 0 || Date.now() - began > RESUME_LIST_WAIT_MS) return { lists, seen, missing }
    await sleep(250)
  }
}
/**
 * What shows why a tab has no resume list: the app's own process tree (each
 * process by its pid, parent, state and cut command line), its log lines that
 * name a launch or a tab, and the window (kept in OUT as a picture and text).
 */
async function recordNoResumeList(ctx: IsolatedApp, tag: string, missing: string[]): Promise<void> {
  const all = processes()
  const root = pidOf(ctx.app)
  const tree: Proc[] = all.filter((p) => p.pid === root)
  for (let i = 0; i < tree.length; i++) for (const c of all) if (c.ppid === tree[i].pid && !tree.some((o) => o.pid === c.pid)) tree.push(c)
  const cut = (s: string, n: number) => s.split(ctx.dataDir).join('<data>').slice(0, n)
  const lines = appLog(ctx.dataDir).split('\n').filter((l) => /Launching Claude|crash-keepers-[ab]|spawn|resume/i.test(l)).slice(-60).map((l) => cut(l, 300))
  record(`no-resume-list-${tag}`, {
    missing,
    appTree: tree.slice(0, 80).map((p) => ({ pid: p.pid, ppid: p.ppid, stat: p.stat, args: cut(p.args, 200) })),
    logLines: lines,
    window: await screenOf(ctx.page, `no-resume-list-${tag}`),
  })
}
/** How long the reading waits for the vision browser to be started (2.1.3-beta.42, #787: the app starts it at the first vision call, not at boot, so the reading starts it as Start browser does). */
const VISION_WAIT_MS = 30_000
/** Linux: the terminal masters the vision browser on this run's port holds: each link under /proc/<its pid>/fd that is a ptmx. */
async function visionBrowserMasters(startBrowser: () => Promise<unknown>): Promise<{ browser: number | null; fds?: number; ptmx?: number; error?: string; launch?: unknown }> {
  let browser: { pid: number }
  let launch: unknown
  // The browser starts after the terminals are open, which is when a terminal's master could be passed to it (#791).
  try { launch = await startBrowser() } catch (e) { launch = { ok: false, error: String((e as Error)?.message ?? e) } }
  // A launch that failed started nothing to read: the caller fails on it, so there is nothing to wait for.
  if ((launch as { ok?: unknown } | null)?.ok !== true) return { browser: null, launch }
  try {
    browser = await until('the vision browser on this run\'s port', VISION_WAIT_MS, () => readSweepRows().find((p) => visionBrowserOfThisPort(p.args) && !runningBefore.some((b) => sameProcess(b, p))))
  } catch {
    return { browser: null, launch }
  }
  const dir = `/proc/${browser.pid}/fd`
  try {
    const links = fs.readdirSync(dir).map((n) => { try { return fs.readlinkSync(path.join(dir, n)) } catch { return '' } })
    return { browser: browser.pid, fds: links.length, ptmx: links.filter((l) => /(?:^|\/)ptmx$/.test(l)).length, launch }
  } catch (e) {
    return { browser: browser.pid, error: String((e as Error).message ?? e), launch }
  }
}

/** Ends what the test started; answers what the sweep found off Windows (none on Windows). */
async function cleanUp(tag?: string): Promise<Array<{ pid: number; args: string }>> {
  const { ctx, next, holders } = current
  current = { holders: [] }
  // On Windows its tree goes at once (taskkill /T /F); off Windows, as a start is closed.
  if (IS_WIN) kill(pidOf(next?.app))
  else await endStart(next?.app)
  const dataDir = ctx?.dataDir
  for (const pid of [...holders, ...(dataDir ? storeRecords(dataDir).map((s) => Number(s.pid)).filter((p) => p > 0) : [])]) kill(pid)
  await closeIsolatedApp(ctx)
  if (!IS_WIN && dataDir) return sweepLeftovers(dataDir, tag ?? process.platform)
  return []
}

/** Run 1: the two tabs resumed and shown, each held with its record; answers the keepers and the CLI log. */
async function firstRun(route: Route = 'on'): Promise<{ dataDir: string; keepers: Keeper[]; log: string; env: Record<string, string> }> {
  if (!fs.existsSync(FAKE_CLI)) throw new Error(`the fake CLI is not where the job builds it: ${FAKE_CLI}`)
  const version = spawnSync(FAKE_CLI, ['--version'], { encoding: 'utf8', timeout: 30_000, input: '', env: { AICC_FAKE_CLI_AS: 'claude', PATH: process.env.PATH ?? '', SystemRoot: SYSTEM_ROOT } })
  expect(String(version.stdout ?? '').trim(), 'the fake CLI the job built has a Claude Code mode').toBe(VERSION_LINE)
  let env: Record<string, string> = {}
  let log = ''
  const ctx = await launchIsolatedApp({
    seedExtra: (dir) => seed(dir, route),
    env: (dir) => {
      log = path.join(dir, 'fake-cli.jsonl')
      env = { PATH: `${fakeCliBin(dir)}${path.delimiter}${process.env.PATH ?? ''}`, AICC_FAKE_CLI_AS: 'claude', AICC_FAKE_CLI_LOG: log }
      return env
    },
  })
  current.ctx = ctx
  // The unpackaged app reads its own session helper beside out/main (app.getAppPath()); the job puts it there.
  const appPath = await ctx.app.evaluate(({ app }) => app.getAppPath())
  expect(fs.existsSync(path.join(appPath, 'helper', 'target', 'release', 'aicc-helper.exe')), `the job did not put the session helper where the app reads it (${appPath})`).toBe(true)
  await resumeAndShow(ctx.page)
  const keepers = await keepersOf(ctx.dataDir, 60_000)
  current.holders = keepers.map((k) => k.holderPid)
  await until('both CLIs started', 30_000, () => cliStarts(log).length >= 2)
  return { dataDir: ctx.dataDir, keepers, log, env }
}

/** The crash: the app's main process and its tree ended, then the wait. */
async function crashAndWait(keepers: Keeper[]): Promise<void> {
  kill(pidOf(current.ctx?.app))
  await sleep(AWAY_WAIT_MS)
  for (const k of keepers) expect(alive(k.holderPid), `tab ${k.tab}'s holder ${k.holderPid} still runs ${AWAY_WAIT_MS / 1000} s after the crash`).toBe(true)
}

test.describe('Sessions outlive the app: a crash keeps and takes back (Windows)', () => {
  test.skip(!IS_WIN, 'the dispatched Snap e2e job runs it on the Windows runner (the session helper takes over on Windows)')

  // 2.1.3-beta.38 (RECP3 PR 3, the local default): this one starts with
  // nothing saved, so each session is in a keeper because of the default
  // alone; the other two save the route on.
  test('nothing saved: two sessions on two accounts, each in a keeper; the same holders run 150 s after a crash, and each tab takes its own back with no new CLI and no prompt', async () => {
    test.setTimeout(480_000)
    try {
      const run = await firstRun('default')
      record('first-run', run.keepers)
      expect(run.keepers.map((k) => [k.tab, k.account])).toEqual([[TAB_A, ACCOUNT_A], [TAB_B, ACCOUNT_B]])
      // The window saved the one-time move to the default: on, with its guard.
      const saved = readJson(path.join(run.dataDir, 'resources', 'CONFIG', 'settings.json')) ?? {}
      expect({ route: saved.agentSessionsThroughHelper, moved: saved.agentHelperDefaultOnMigrated }).toEqual({ route: true, moved: true })
      const starts = cliStarts(run.log).length
      await crashAndWait(run.keepers)
      current.next = await launchAt(run.dataDir, 'next', run.env)
      // Restored at once, with nothing asked: no prompt, both tabs there. 2.1.3-beta.42 (#825): each takes its session back behind the Restoring
      // cover without being shown (the app starts them, the front one first), so the take-overs are read BEFORE any tab is clicked.
      await until('both take-overs, with no tab shown', 90_000, () => claudeTookOver(run.dataDir, TAB_A) && claudeTookOver(run.dataDir, TAB_B))
      await showEach(current.next.page, [TAB_A, TAB_B])
      await expect(resumePrompt(current.next.page)).toHaveCount(0)
      await expect(current.next.page.getByTestId('restoring-overlay')).toHaveCount(0, { timeout: 30_000 })
      const after = await keepersOf(run.dataDir, 30_000)
      record('after-restart', { keepers: after, cliStarts: cliStarts(run.log).length, lines: sessionLines(run.dataDir).slice(-40) })
      expect(after.map((k) => [k.tab, k.holderPid, k.account])).toEqual(run.keepers.map((k) => [k.tab, k.holderPid, k.account]))
      for (const k of after) expect(alive(k.holderPid)).toBe(true)
      expect(cliStarts(run.log).length, 'no new CLI was started').toBe(starts)
    } catch (e) {
      throw withHelperState(e)
    } finally {
      await cleanUp()
    }
  })

  test('the saved file deleted: the load answers both tabs from the records, and both are taken back', async () => {
    test.setTimeout(480_000)
    try {
      const run = await firstRun()
      const starts = cliStarts(run.log).length
      await crashAndWait(run.keepers)
      const config = path.join(run.dataDir, 'resources', 'CONFIG')
      for (const f of ['session-state.json', 'session-state.json.bak']) fs.rmSync(path.join(config, f), { force: true })
      current.next = await launchAt(run.dataDir, 'next', run.env)
      await until('both take-overs, with no tab shown', 90_000, () => claudeTookOver(run.dataDir, TAB_A) && claudeTookOver(run.dataDir, TAB_B))
      await showEach(current.next.page, [TAB_A, TAB_B])
      const lines = sessionLines(run.dataDir)
      record('saved-file-deleted', { lines: lines.slice(-40), cliStarts: cliStarts(run.log).length })
      expect(appLog(run.dataDir)).toContain('the saved tabs file is missing or did not read, so the session load answers the 2 tab(s)')
      await expect(resumePrompt(current.next.page)).toHaveCount(0)
      const after = await keepersOf(run.dataDir, 30_000)
      expect(after.map((k) => [k.tab, k.holderPid, k.account])).toEqual(run.keepers.map((k) => [k.tab, k.holderPid, k.account]))
      expect(cliStarts(run.log).length, 'no new CLI was started').toBe(starts)
    } catch (e) {
      throw withHelperState(e)
    } finally {
      await cleanUp()
    }
  })

  test('one holder ended beside a live one: the live one is taken back, the prompt offers the other alone', async () => {
    test.setTimeout(480_000)
    try {
      const run = await firstRun()
      await crashAndWait(run.keepers)
      const [live, gone] = run.keepers
      kill(gone.holderPid)
      await until('the ended holder to be gone', 30_000, () => !alive(gone.holderPid))
      current.next = await launchAt(run.dataDir, 'next', run.env)
      // The live one is restored first, behind the Restoring cover, and takes its session back by itself; the prompt offers the ended one alone
      // after it (2.1.3-beta.42, #825: the restoring turn stands ahead of the prompt).
      const prompt = resumePrompt(current.next.page)
      await expect(prompt).toBeVisible({ timeout: 60_000 })
      await expect(prompt).toContainText(LABEL[gone.tab])
      await expect(prompt).not.toContainText(LABEL[live.tab])
      await until('the live one\'s take-over, before the prompt is answered', 90_000, () => claudeTookOver(run.dataDir, live.tab))
      // Don't open ends no live session: the live tab is still there.
      await click(current.next.page.getByTestId('resume-sessions-dont-open'), 'resume-sessions-dont-open', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }))
      await showEach(current.next.page, [live.tab])
      record('one-ended', { live: live.tab, ended: gone.tab, lines: sessionLines(run.dataDir).slice(-40) })
      expect(alive(live.holderPid)).toBe(true)
      expect(claudeTookOver(run.dataDir, gone.tab)).toBe(false)
      await expect(current.next.page.locator(`[data-session-id="${gone.tab}"]`)).toHaveCount(0)
    } catch (e) {
      throw withHelperState(e)
    } finally {
      await cleanUp()
    }
  })
})

test.describe('A crash offers each tab resumed (macOS, Linux)', () => {
  test.skip(IS_WIN, 'the dispatched Paste e2e job runs it on its macOS and Linux runners')

  // Every install, the route on or off (2.1.3-beta.38 fix round 1: both
  // states, and each tab's own account checked after the resume), and with
  // nothing saved (RECP3 PR 3: the default, on), where each tab's session is
  // first seen held by the helper (a holder in its store: the kept records
  // are Windows-only).
  for (const route of ['off', 'on', 'default'] as const) {
    test(`agent sessions through the helper ${route === 'default' ? 'with nothing saved' : route}: two tabs resumed and shown${route === 'default' ? ', each in a keeper' : ''}, the app killed with SIGKILL, the next start's prompt offers each tab, and each comes back on its own account`, async () => {
      test.setTimeout(240_000)
      const tag = `${process.platform}-route-${route}`
      try {
        let env: Record<string, string> = {}
        noteRunningBefore()
        const ctx = await launchIsolatedApp({
          seedExtra: (dir) => seed(dir, route),
          env: (dir) => { env = { PATH: `${standInBin(dir)}${path.delimiter}${process.env.PATH ?? ''}` }; return env },
        })
        noteStart(ctx.app)
        current.ctx = ctx
        if (process.platform === 'darwin') await hearTab(ctx.page, TAB_B)
        await resumeAndShow(ctx.page)
        if (route === 'default') {
          // Nothing saved: the session helper holds each tab's session that
          // starts (the job put the helper beside out/main); each tab's
          // account is checked after the resume, below. On a Mac only the
          // primary account starts a Claude session (account-profiles.ts
          // MAC_NON_PRIMARY_REFUSAL), so tab B, on the second account, starts
          // none there in any route, and so has no holder.
          const startable = process.platform === 'darwin' ? [TAB_A] : [TAB_A, TAB_B]
          const holders = await holdersOf(ctx.dataDir, startable, 60_000)
          record(`default-holders-${process.platform}`, holders.map((h) => ({ tab: h.tab, held: alive(h.holderPid) })))
          expect(holders.map((h) => [h.tab, alive(h.holderPid)])).toEqual(startable.map((t) => [t, true]))
          if (process.platform === 'darwin') {
            // Tab B starts a moment after tab A is held: its refusal, then no holder for it.
            await until('tab B\'s start refused by the Mac\'s own rule', 30_000, async () => (await heardFrom(ctx.page, TAB_B)).includes(MAC_REFUSAL))
            expect(storeRecords(ctx.dataDir).some((r) => r.label === TAB_B), 'a holder for the tab the Mac refuses').toBe(false)
          }
        }
        const stateFile = path.join(ctx.dataDir, 'resources', 'CONFIG', 'session-state.json')
        const savedSet = () => {
          const saved = readJson(stateFile)
          const sessions = Array.isArray(saved?.sessions) ? (saved.sessions as Array<{ id?: string; profileId?: string }>) : []
          return { savedAt: typeof saved?.savedAt === 'number' ? saved.savedAt : 0, accounts: Object.fromEntries(sessions.map((s) => [s.id, s.profileId])) as Record<string, string | undefined> }
        }
        // The set saved with both tabs (the restore saves it at once).
        const before = await until('the saved set with both tabs', 30_000, () => {
          const set = savedSet()
          return TAB_A in set.accounts && TAB_B in set.accounts ? set : null
        })
        // A terminal closes with the app (#791). Each check is soft: recorded
        // and counted, so one red run shows all three (the third at teardown).
        // Linux: the vision browser the app starts holds no terminal master. Since 2.1.3-beta.42 (#787) it starts at the first
        // vision call, not at boot, so the reading starts it the way Start browser does (the app's own port, headless), now
        // that the terminals are open.
        if (process.platform === 'linux') {
          const masters = await visionBrowserMasters(() => ctx.page.evaluate(() => (window as unknown as { electronAPI: { vision: { launch: (b: string, p: number, u?: string, h?: boolean) => Promise<unknown> } } }).electronAPI.vision.launch('chrome', 0, undefined, true)))
          record(`vision-masters-${tag}`, masters)
          // Hard checks (2.1.3-beta.42 review): a launch that failed, or a browser that never showed, fails the test;
          // it is never a note that lets the #791 guard stop checking without a sound.
          expect((masters.launch as { ok?: unknown } | null)?.ok, `Start browser launched the vision browser: ${JSON.stringify(masters.launch)}`).toBe(true)
          expect(masters.browser, `the vision browser on port ${VISION_PORT} was listed within ${VISION_WAIT_MS / 1000} s`).not.toBeNull()
          expect.soft(masters.error, 'the vision browser\'s descriptors were read').toBeUndefined()
          expect.soft(masters.ptmx, 'the vision browser holds no terminal master').toBe(0)
        }
        // The resume list each tab that can start opened, and the CLI
        // stand-in under each: the wait ends when each has its own; a tab
        // without one is a soft failure, recorded with what shows why.
        const waited = await waitForResumeLists(ctx.dataDir, TABS_THAT_START)
        const listed = waited.lists
        record(`resume-list-timeline-${tag}`, { tabsThatStart: TABS_THAT_START, msAfterWaitBegan: waited.seen, missing: waited.missing })
        if (waited.missing.length > 0) await recordNoResumeList(ctx, tag, waited.missing)
        expect.soft(waited.missing, `each tab that can start opened its resume list, with its CLI stand-in under it, within ${RESUME_LIST_WAIT_MS / 1000} s`).toEqual([])
        // On a Mac the other tab is refused, and the tab says so: one list there is the app's rule seen.
        // The refusal comes after tab B is shown, behind the project-settings
        // gate, so the check waits for its line and ends the moment it is there.
        if (process.platform === 'darwin') {
          const refusalWaitBegan = Date.now()
          const refused = await until(`tab ${TAB_B} to say its refusal`, REFUSAL_WAIT_MS, async () => (await heardFrom(ctx.page, TAB_B)).includes(MAC_REFUSAL) || null).then(() => true, () => false)
          record(`tab-b-refused-${tag}`, { refused, msWaited: Date.now() - refusalWaitBegan })
          expect.soft(refused, `tab ${TAB_B} says its start was refused: ${MAC_REFUSAL}`).toBe(true)
        }
        kill(pidOf(ctx.app))
        // After SIGKILL, and before the next start: what is still running 10 s later.
        const ends = Date.now() + 10_000
        let left = listed
        let all: Proc[] = []
        for (;;) {
          all = liveProcesses()
          const live = new Set(all.map((p) => p.pid))
          left = listed.filter((p) => live.has(p.pid))
          if (left.length === 0 || Date.now() > ends) break
          await sleep(250)
        }
        // Each one still running, with the holder of this run's store it runs
        // under (null: none), read from the same look as `left`.
        const heldBy = left.map((p) => ({ p, ...holderAbove(ctx.dataDir, p.pid, all) }))
        record(`resume-lists-${tag}`, {
          listed: shownProcesses(ctx.dataDir, listed),
          leftAfterKill: shownProcesses(ctx.dataDir, left),
          holderOfEachLeft: heldBy.map((h) => ({
            pid: h.p.pid,
            holder: h.holder,
            inStore: h.holder !== null && storeRecords(ctx.dataDir).some((r) => r.pid === h.holder),
            ...(h.holder === null ? { chain: h.chain.map((c) => ({ pid: c.pid, ppid: c.ppid, stat: c.stat, args: c.args.split(ctx.dataDir).join('<data>').slice(0, 200) })) } : {}),
          })),
        })
        if (route === 'off') {
          // No session helper: each ends with the app (#791).
          expect.soft(shownProcesses(ctx.dataDir, left), 'every resume list, and the CLI under it, ended within 10 s of the kill').toEqual([])
        } else {
          // Off Windows a holder keeps its session 120 s once the app is gone,
          // by design; one the app ran itself, and left running, still fails.
          expect.soft(shownProcesses(ctx.dataDir, heldBy.filter((h) => h.holder === null).map((h) => h.p)), 'every resume list, and the CLI under it, still running 10 s after the kill runs under a holder of this run\'s store').toEqual([])
        }
        current.next = await launchAt(ctx.dataDir, 'next', env)
        const prompt = resumePrompt(current.next.page)
        await expect(prompt).toBeVisible({ timeout: 30_000 })
        for (const id of [TAB_A, TAB_B]) await expect(prompt).toContainText(LABEL[id])
        // Resume: each tab comes back on its own account (the restore saves the set it brought back at once).
        await click(prompt.getByRole('button', { name: 'Resume' }), 'resume-after-relaunch', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }))
        const after = await until('the set the resume saved', 30_000, () => {
          const set = savedSet()
          return set.savedAt > before.savedAt && TAB_A in set.accounts && TAB_B in set.accounts ? set : null
        })
        record(`resumed-${tag}`, { offered: [LABEL[TAB_A], LABEL[TAB_B]], accounts: after.accounts })
        expect(after.accounts).toEqual({ [TAB_A]: ACCOUNT_A, [TAB_B]: ACCOUNT_B })
      } catch (e) {
        throw withHelperState(e)
      } finally {
        const dataDir = current.ctx?.dataDir
        const swept = await cleanUp(tag)
        // The sweep still stops what it finds; a resume list among it fails the test.
        if (dataDir) expect.soft(shownProcesses(dataDir, swept.filter((p) => p.args.includes(resumePicker(dataDir)))), 'the sweep found no resume list left running').toEqual([])
      }
    })
  }
})
