/**
 * E2E: session-state DURABILITY + fail-open restore (#397), driven in the REAL
 * packaged app across TWO launches sharing one data dir.
 *
 * This is the desktop-gate evidence for #397. The feature's whole promise is that
 * an open session survives "no matter how the app closes" — including a hard crash,
 * not a graceful quit — and that a CORRUPT persisted session-state file never
 * wedges boot (it fails OPEN: recover from the .bak, else start clean). A single
 * launch cannot prove either; this spec launches, creates a session, HARD-KILLS the
 * process tree to simulate a crash, then RELAUNCHES against the same data dir and
 * asserts what came back.
 *
 * Why a Terminal x Local session: it needs no real `claude` binary (absent in CI),
 * yet it is a first-class persisted session (shellOnly, provider 'claude') that the
 * autosave writes to session-state.json exactly like any other — so the durability
 * path under test is the real one, with no external dependency to flake.
 *
 * The isolated-app helper (helpers/electron-app) mkdtemps a FRESH data dir per
 * launch and rm's it on close, which is wrong for a two-launch test. So launch #1
 * uses the helper only to SEED + boot (it hands back its dataDir), and every
 * relaunch here re-launches Electron directly against that SAME dataDir with its own
 * --user-data-dir (a killed instance's single-instance lock lives in the userdata
 * dir, so a fresh one per relaunch sidesteps it). The dataDir is rm'd once, in
 * afterAll — never by closeIsolatedApp.
 *
 * 2.1.3-beta.42 (WAIT42 PR 7, #825): a restore is one run behind the Restoring cover, started by the app itself, and the snap-e2e job runs this
 * spec (it ran in no job before) with the same no-retry rule as its neighbours. The update's way is its fourth test: a set saved for an update by an
 * older version reopens with nothing asked. Its fifth is a choice of some in the Resume sessions window (2.1.3-beta.43, PR 8).
 *
 * Boundaries (NOT covered here, and why):
 *   - The per-field fail-open repair of a restored SPAWN (invalid resume uuid /
 *     codex preset) is unit-tested (sanitize-restored-spawn-options.test.ts): it is
 *     pure argv-construction logic with no DOM surface, and exercising it E2E would
 *     need a real resumable Claude conversation on disk.
 *   - The read-failure latch (EBUSY/EACCES makes a load a non-absence) is unit-
 *     tested (session-state-read-failure.test.ts): reliably holding a file
 *     unreadable mid-launch is not scriptable cross-platform.
 */
import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { launchIsolatedApp, endAppHard, IsolatedApp } from './helpers/electron-app'
import { alive, endTree } from './helpers/running-app'
import { APP_HELPER } from './helpers/app-helper'
import { jsonIn } from './helpers/kept-sessions'
import { isolatedHomeDir, isolatedLaunchEnv } from './helpers/isolated-env'
import { claudeProjectDirName } from '../../src/main/logging/transcript-discovery'
import { createLocalTerminalConfig } from './helpers/config-editor'
import { clickOrRead } from './helpers/launch-stall'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const SESSION_NAME = 'E2E Restore'
const OTHER_NAME = 'E2E Left out'

let seeded: IsolatedApp
let dataDir: string
let workDir: string
let stateFile: string
let bakFile: string
/** The state launch #1 saved, kept for the update's way. */
let savedState: Record<string, unknown>
let configDir: string

// Live app under test at any given moment (so teardown can always kill it).
let live: { app: ElectronApplication; page: Page } | null = null

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(120000)
  // Launch #1 via the helper: seeds past the boot gates and hands back its dataDir.
  seeded = await launchIsolatedApp()
  live = { app: seeded.app, page: seeded.page }
  dataDir = seeded.dataDir
  configDir = path.join(dataDir, 'resources', 'CONFIG')
  stateFile = path.join(configDir, 'session-state.json')
  bakFile = `${stateFile}.bak`
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-restore-work-'))

  await createTerminalSession(seeded.page)

  // The autosave debounces ~1s after a session is added, then writes
  // session-state.json (+ a .bak mirror). Wait for BOTH to hit disk — that on-disk
  // file is the entire thing a crash must not lose.
  await expect
    .poll(() => (fs.existsSync(stateFile) && fs.existsSync(bakFile) ? readState(stateFile)?.sessions?.length ?? 0 : 0), {
      timeout: 20000,
      intervals: [250],
    })
    .toBeGreaterThan(0)

  // Prove the persisted record carries the identity we will assert on restore.
  const saved = readState(stateFile)!
  savedState = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>
  const row = saved.sessions.find((s) => s.label === SESSION_NAME)
  expect(row, 'the created session was not persisted to session-state.json').toBeTruthy()
  expect(row!.workingDirectory).toBe(workDir)

  // HARD crash: tree-kill launch #1. NOT a graceful app.close() — the point of #397
  // is durability across a non-graceful death. The debounced autosave already
  // flushed above, so nothing is lost by killing now.
  await endAppHard({ app: live.app, dataDir })
  live = null
})

test.afterAll(async () => {
  test.setTimeout(60000)
  try {
    if (live) {
      const { app } = live
      live = null
      await endAppHard({ app, dataDir })
    }
  } finally {
    // Remove ONLY the unique dirs we created.
    for (const d of [dataDir, workDir]) {
      try {
        if (d) fs.rmSync(d, { recursive: true, force: true })
      } catch {
        /* a spawned shell may still hold a handle on Windows */
      }
    }
  }
})

test('restores a session after a HARD crash (relaunch, same data dir)', async () => {
  test.setTimeout(90000)
  const { page } = await launchAppAt('relaunch-1')

  // The restore surfaces as the "Resume sessions" window, a chip for the saved
  // session by name — proof the crashed session's record was read back on boot.
  const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
  await expect(prompt).toBeVisible({ timeout: 20000 })
  await expect(prompt.getByText(SESSION_NAME, { exact: false })).toBeVisible()
  await shot(page, '01-resume-prompt-after-crash')

  // Accept the restore: the session card comes back with the same name. Session
  // rows render only inside the RUNNING tabpanel of the two-mode panel (the
  // unselected tabpanel is unmounted), so select it before asserting.
  await prompt.getByRole('button', { name: 'Resume' }).click()
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card').filter({ hasText: SESSION_NAME }).first()).toBeVisible({ timeout: 30000 })
  await shot(page, '02-session-restored')

  await endAppHard({ app: live!.app, dataDir })
  live = null
})

test('fail-open: a CORRUPT session-state.json recovers from the .bak, never wedges', async () => {
  test.setTimeout(90000)

  // Corrupt ONLY the primary; leave the .bak (the last known-good mirror) intact.
  fs.writeFileSync(stateFile, '{ "sessions": [ this is deliberately not valid JSON', 'utf-8')
  expect(fs.existsSync(bakFile), 'precondition: the .bak mirror should exist from launch #1').toBe(true)

  const { page } = await launchAppAt('relaunch-corrupt-bak')

  // 1) It BOOTED — the main shell rendered (new-config present), so a corrupt file
  //    did not wedge startup.
  await expect(page.locator('[data-tour="new-config"]').first()).toBeVisible({ timeout: 20000 })

  // 2) It RECOVERED the last-good set from the .bak: the Resume sessions window lists the
  //    session that was only in the (now-corrupt) primary.
  const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
  await expect(prompt).toBeVisible({ timeout: 20000 })
  await expect(prompt.getByText(SESSION_NAME, { exact: false })).toBeVisible()
  await shot(page, '03-recovered-from-bak')

  // 3) The unparseable primary was moved aside (never silently destroyed).
  const asideExists = fs
    .readdirSync(configDir)
    .some((f) => f.startsWith('session-state.json.corrupt-'))
  expect(asideExists, 'the corrupt primary should have been moved aside to *.corrupt-*').toBe(true)

  await endAppHard({ app: live!.app, dataDir })
  live = null
})

test('fail-open: a CORRUPT primary with NO usable .bak boots clean (no wedge, no phantom)', async () => {
  test.setTimeout(90000)

  // Corrupt the primary AND remove the .bak, so there is nothing to recover.
  fs.writeFileSync(stateFile, 'not json at all }{', 'utf-8')
  try {
    if (fs.existsSync(bakFile)) fs.unlinkSync(bakFile)
  } catch {
    /* ignore */
  }

  const { page } = await launchAppAt('relaunch-corrupt-nobak')

  // Booted to the main shell...
  await expect(page.locator('[data-tour="new-config"]').first()).toBeVisible({ timeout: 20000 })
  // ...and offered NO resume (nothing recoverable => clean start, not a wedge and
  // not a phantom prompt). Give the async session.load time to have fired first.
  await page.waitForTimeout(3000)
  await expect(page.getByRole('dialog', { name: /Resume sessions/i })).toHaveCount(0)
  await shot(page, '04-clean-start-no-bak')

  await endAppHard({ app: live!.app, dataDir })
  live = null
})

test('the update\'s way: a set saved for an update by an older version reopens with nothing asked, behind the Restoring turn', async () => {
  test.setTimeout(90000)
  // Save sessions at an update marks the file with the version that saved it (markSavedForUpdate); the next start of a NEWER version reopens it
  // with no prompt (2.1.3-beta.42: the restoring turn, one run behind one cover). A fresh primary with the mark, and no .bak to fall back on.
  fs.writeFileSync(stateFile, JSON.stringify({ ...savedState, savedAt: Date.now(), savedForUpdate: { fromVersion: '2.0.0' } }), 'utf-8')
  try {
    if (fs.existsSync(bakFile)) fs.unlinkSync(bakFile)
  } catch {
    /* ignore */
  }

  const { page } = await launchAppAt('relaunch-update')

  // The session is back in its tab with no question asked: no prompt is ever drawn, and the Restoring cover (drawn only if the run is 300 ms old)
  // has gone by the time the row is there to read.
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card').filter({ hasText: SESSION_NAME }).first()).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('dialog', { name: /Resume sessions/i })).toHaveCount(0)
  await expect(page.getByTestId('restoring-overlay')).toHaveCount(0, { timeout: 15000 })
  await shot(page, '05-update-way-restored')

  // The start that read the mark used it up: a later start asks as before.
  await expect.poll(() => (readState(stateFile) as Record<string, unknown> | null)?.savedForUpdate, { timeout: 15000, intervals: [250] }).toBeUndefined()

  await endAppHard({ app: live!.app, dataDir })
  live = null
})

test('a choice of some: only the ticked session comes back, and the one left out is not in the file', async () => {
  test.setTimeout(90000)
  const row = (savedState.sessions as Array<Record<string, unknown>>).find((s) => s.label === SESSION_NAME)!
  const id = String(row.id)
  const other = { ...row, id: id.slice(0, -1) + (id.endsWith('0') ? '1' : '0'), label: OTHER_NAME }
  fs.writeFileSync(stateFile, JSON.stringify({ ...savedState, sessions: [row, other], activeSessionId: row.id, savedAt: Date.now() }), 'utf-8')
  try {
    if (fs.existsSync(bakFile)) fs.unlinkSync(bakFile)
  } catch {
    /* ignore */
  }

  const { page } = await launchAppAt('relaunch-choice')

  const prompt = page.getByRole('dialog', { name: /Resume sessions/i })
  await expect(prompt).toBeVisible({ timeout: 20000 })
  await expect(prompt.getByTestId('resume-chip')).toHaveCount(2)
  const leftOut = prompt.getByRole('checkbox', { name: new RegExp(OTHER_NAME) })
  await expect(leftOut).toHaveAttribute('aria-checked', 'true')
  await clickOrRead(leftOut, 'choice-untick', () => expect(leftOut).toHaveAttribute('aria-checked', 'false'))
  await shot(page, '06-resume-window-one-left-out')
  await clickOrRead(prompt.getByRole('button', { name: 'Resume', exact: true }), 'choice-resume', () => expect(prompt).toHaveCount(0, { timeout: 15000 }))

  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card').filter({ hasText: SESSION_NAME }).first()).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.session-card').filter({ hasText: OTHER_NAME })).toHaveCount(0)
  // The file holds the session that came back and not the one left out (it stays in the history).
  await expect
    .poll(() => (readState(stateFile)?.sessions ?? []).map((s) => s.label), { timeout: 20000, intervals: [250] })
    .toEqual([SESSION_NAME])

  await endAppHard({ app: live!.app, dataDir })
  live = null
})

// ──────────────────────────────── a card's Restart, and a config that starts new each time
// 2.1.3-beta.44. A stand-in for Claude Code records the line each tab's program is started with. The app opens a saved set as a
// closed app leaves it, with a conversation on every tab: two ordinary tabs, and one of a config with New conversation each time.

const SHOWN = 'e2e-restart-shown'
const HIDDEN = 'e2e-restart-hidden'
const EACH_TIME = 'e2e-restart-each-time'
const TAB_FOLDER: Record<string, string> = { [SHOWN]: 'work-shown', [HIDDEN]: 'work-hidden', [EACH_TIME]: 'work-each-time' }
const CONVERSATION: Record<string, string> = {
  [SHOWN]: '11111111-1111-4111-8111-111111111111',
  [HIDDEN]: '22222222-2222-4222-8222-222222222222',
  [EACH_TIME]: '33333333-3333-4333-8333-333333333333',
}

interface Start { argv: string[]; cwd: string; pid: number }

/** A stand-in for Claude Code behind npm's cmd shim: each tab's start is recorded, then it stays up. */
function installStandIn(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), [
    "const fs = require('fs'), path = require('path')",
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    // A check the app runs through pipes (not a tab): answer nothing.
    'if (!process.stdin.isTTY) process.exit(0)',
    "fs.appendFileSync(path.join(__dirname, 'starts.jsonl'), JSON.stringify({ argv, cwd: process.cwd(), pid: process.pid }) + String.fromCharCode(10))",
    "process.stdout.write('Restart stand-in: ready' + String.fromCharCode(13, 10))",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.on('data', (c) => { if (String(c).includes(String.fromCharCode(3))) process.exit(0) })",
    "process.stdin.on('end', () => process.exit(0))",
    'setInterval(() => {}, 60000)',
    '',
  ].join('\n'))
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
}

const standInEnv = (dir: string): Record<string, string> => ({ PATH: [path.join(dir, 'stand-in'), process.env.PATH ?? ''].join(path.delimiter) })

/** Every start of the tab's program so far, oldest first. */
function startsOf(dir: string, id: string): Start[] {
  let text = ''
  try { text = fs.readFileSync(path.join(dir, 'stand-in', 'starts.jsonl'), 'utf-8') } catch { return [] }
  return text.split('\n').flatMap((line) => { try { return [JSON.parse(line) as Start] } catch { return [] } })
    .filter((s) => path.basename(s.cwd).toLowerCase() === TAB_FOLDER[id])
}

const resumed = (s: Start): string | undefined => (s.argv.includes('--resume') ? s.argv[s.argv.indexOf('--resume') + 1] : undefined)

/** The running holder of each held terminal of this run, by tab id, as the session helper's store in its data folder names
 *  them (helpers/kept-sessions.ts). Each holder has an endpoint of its own, so one started again reads as another. */
function holdersOf(dir: string): Record<string, { pid: number; endpoint: string }> {
  return Object.fromEntries(jsonIn(path.join(dir, 'helper', 'store')).flatMap((r): Array<[string, { pid: number; endpoint: string }]> =>
    typeof r.label === 'string' && typeof r.pid === 'number' && typeof r.endpoint === 'string' && alive(r.pid) ? [[r.label, { pid: r.pid, endpoint: r.endpoint }]] : []))
}

/** All three tabs held, each by a running holder: waited for, and answered as they then stand. */
async function heldTabs(dir: string, when: string): Promise<ReturnType<typeof holdersOf>> {
  await expect
    .poll(() => Object.keys(holdersOf(dir)).sort(), { timeout: 30000, message: `the session helper does not hold every tab ${when}` })
    .toEqual(Object.keys(TAB_FOLDER).sort())
  return holdersOf(dir)
}

/** The conversation main holds for the tab now, which is the one its Restart resumes; null while it holds none. */
const conversationOf = (page: Page, id: string): Promise<string | null> => page.evaluate(async (sid) => {
  const api = (window as unknown as { electronAPI: { logsdb: { getResumeTarget: (s: string) => Promise<{ uuid: string } | null> } } }).electronAPI
  return (await api.logsdb.getResumeTarget(sid))?.uuid ?? null
}, id)

/** The app closed as a user who ends the sessions closes it: a quit, the app asks, Close all, and it goes by itself. */
async function quitWithCloseAll(app: ElectronApplication, page: Page): Promise<void> {
  const child = app.process()
  await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0) })
  await page.getByTestId('close-dialog-discard').click({ timeout: 20000 })
  await expect.poll(() => child.exitCode, { timeout: 30000, message: 'the app did not end by its own quit' }).not.toBeNull()
}

/** The saved set as a closed app leaves it: three Claude Code tabs, each with its conversation kept by Claude Code. */
function seedThreeTabs(dir: string): void {
  installStandIn(path.join(dir, 'stand-in'))
  const config = path.join(dir, 'resources', 'CONFIG')
  const sessions = Object.keys(TAB_FOLDER).map((id) => {
    const folder = path.join(dir, TAB_FOLDER[id])
    fs.mkdirSync(folder, { recursive: true })
    const kept = path.join(isolatedHomeDir(dir), '.claude', 'projects', claudeProjectDirName(folder))
    fs.mkdirSync(kept, { recursive: true })
    fs.writeFileSync(path.join(kept, `${CONVERSATION[id]}.jsonl`), JSON.stringify({ type: 'user', cwd: folder, sessionId: CONVERSATION[id], message: { role: 'user', content: 'hello' } }) + '\n')
    return {
      id, label: `E2E ${TAB_FOLDER[id]}`, workingDirectory: folder, color: '#89b4fa', sessionType: 'local', provider: 'claude',
      resumeUuid: CONVERSATION[id], resumeCwd: folder, ...(id === EACH_TIME ? { configId: 'e2e-each-time' } : {}),
    }
  })
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify([{
    id: 'e2e-each-time', label: 'E2E each time', workingDirectory: path.join(dir, TAB_FOLDER[EACH_TIME]), color: '#cba6f7', sessionType: 'local', provider: 'claude', alwaysNewConversation: true,
  }]))
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: SHOWN, savedAt: Date.now(), savedForUpdate: { fromVersion: '2.0.0' } }))
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }))
}

// One test with an app of its own (the job's time budget counts each bound). Windows only: the stand-in is a cmd shim.
// The session helper is beside the app, as the job puts it: from 2.1.3-beta.44 it holds every terminal, so the Restart is
// read on held tabs, and so is the opening after a close that ends them.
test('a card that is not on show is restarted from its menu, and a config with New conversation each time names none, also closed and opened again', async () => {
  test.skip(process.platform !== 'win32', 'the stand-in is a cmd shim; the job that runs this spec is Windows')
  test.setTimeout(150000)

  expect(fs.existsSync(APP_HELPER), `the job puts the built session helper beside the app (${APP_HELPER})`).toBe(true)
  const first = await launchIsolatedApp({ seedExtra: seedThreeTabs, env: standInEnv })
  const dir = first.dataDir
  let again: ElectronApplication | undefined
  let firstUp = true
  try {
    const { page } = first
    for (const id of Object.keys(TAB_FOLDER)) {
      await expect.poll(() => startsOf(dir, id).length, { timeout: 45000, message: `no start of ${TAB_FOLDER[id]}` }).toBe(1)
    }
    // The ordinary tabs are on their saved conversations; the config that starts new each time names none.
    expect(resumed(startsOf(dir, SHOWN)[0])).toBe(CONVERSATION[SHOWN])
    expect(resumed(startsOf(dir, HIDDEN)[0])).toBe(CONVERSATION[HIDDEN])
    expect(resumed(startsOf(dir, EACH_TIME)[0])).toBeUndefined()
    expect(startsOf(dir, EACH_TIME)[0].argv.join(' ')).not.toContain(CONVERSATION[EACH_TIME])
    const held = await heldTabs(dir, 'at the first start')

    // The card that is not on show, restarted from its menu: the tab on show stays, and the restarted one is back on its own.
    await expect(page.getByTestId('restoring-overlay')).toHaveCount(0, { timeout: 30000 })
    await page.locator('[data-testid="panel-tab-running"]').click()
    const onShow = page.locator('[data-terminal-active]')
    await expect(onShow).toHaveAttribute('data-terminal-session', SHOWN)
    const shownPid = startsOf(dir, SHOWN)[0].pid
    // A start's conversation is bound to its tab a moment after it: waited for, as the Restart reads it.
    await expect.poll(() => conversationOf(page, HIDDEN), { timeout: 30000, message: 'the hidden tab has no conversation yet' }).toBe(CONVERSATION[HIDDEN])
    await page.locator(`.session-card[data-session-id="${HIDDEN}"]`).click({ button: 'right' })
    await page.locator('[data-testid="session-ctx-restart"]').click()
    await expect(page.locator('[data-testid="restart-warning"]')).toBeVisible({ timeout: 10000 })
    await page.locator('[data-testid="restart-warning-restart"]').click()
    await expect.poll(() => startsOf(dir, HIDDEN).length, { timeout: 30000, message: 'the restarted tab did not start again' }).toBe(2)
    expect(resumed(startsOf(dir, HIDDEN)[1])).toBe(CONVERSATION[HIDDEN])
    await expect(onShow).toHaveAttribute('data-terminal-session', SHOWN)
    expect(startsOf(dir, SHOWN)).toHaveLength(1)
    expect(alive(shownPid), 'the tab on show kept its session').toBe(true)
    // The restarted tab is held again, by a holder of its own; the other two keep theirs.
    const restarted = await heldTabs(dir, 'after the restart')
    expect(restarted[HIDDEN].endpoint).not.toBe(held[HIDDEN].endpoint)
    expect([restarted[SHOWN], restarted[EACH_TIME]]).toEqual([held[SHOWN], held[EACH_TIME]])

    // Closed and opened again, from the app's own saved set, naming each tab's conversation as a run that was on it saves it.
    // The set is read while the app runs: Close all takes its cards out of it.
    const stateOf = path.join(dir, 'resources', 'CONFIG', 'session-state.json')
    const state = JSON.parse(fs.readFileSync(stateOf, 'utf-8')) as { sessions: Array<Record<string, unknown>> }
    expect(state.sessions.map((s) => s.id).sort()).toEqual(Object.keys(TAB_FOLDER).sort())
    // The held programs and their holders end with that close, so the next opening can only start new ones.
    const running = [...Object.values(restarted).map((h) => h.pid), shownPid, startsOf(dir, HIDDEN)[1].pid, startsOf(dir, EACH_TIME)[0].pid]
    expect(running.filter(alive), 'each held program and its holder runs before the close').toEqual(running)
    await quitWithCloseAll(first.app, first.page)
    firstUp = false
    await expect.poll(() => running.filter(alive), { timeout: 30000, message: 'a held program or its holder outlived Close all' }).toEqual([])
    const sessions = state.sessions.map((s) => ({ ...s, resumeUuid: CONVERSATION[String(s.id)], resumeCwd: s.workingDirectory }))
    fs.writeFileSync(stateOf, JSON.stringify({ ...state, sessions, savedAt: Date.now(), savedForUpdate: { fromVersion: '2.0.0' } }))
    try { fs.unlinkSync(`${stateOf}.bak`) } catch { /* none */ }
    const before = startsOf(dir, EACH_TIME).length
    again = await electron.launch({
      args: [APP_PATH, `--user-data-dir=${path.join(dir, 'electron-userdata-again')}`],
      env: isolatedLaunchEnv(dir, standInEnv(dir)),
    })
    await expect.poll(() => startsOf(dir, EACH_TIME).length, { timeout: 45000, message: 'the tab did not start again' }).toBe(before + 1)
    const start = startsOf(dir, EACH_TIME)[before]
    expect(resumed(start)).toBeUndefined()
    expect(start.argv.join(' ')).not.toContain(CONVERSATION[EACH_TIME])
    // The same opening does carry an ordinary tab's conversation.
    await expect.poll(() => startsOf(dir, SHOWN).length, { timeout: 45000, message: 'the tab on show did not start again' }).toBe(2)
    expect(resumed(startsOf(dir, SHOWN)[1])).toBe(CONVERSATION[SHOWN])
    // Each of them is held again, by a holder of its own.
    const reopened = await heldTabs(dir, 'at the opening after the close')
    for (const id of Object.keys(TAB_FOLDER)) expect(reopened[id].endpoint, TAB_FOLDER[id]).not.toBe(restarted[id].endpoint)
  } finally {
    if (again) await endAppHard({ app: again, dataDir: dir })
    if (firstUp) await endAppHard(first)
    // A held program outlives a hard end: the holders still running are ended, with their programs.
    for (const h of Object.values(holdersOf(dir))) endTree(h.pid)
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* a spawned shell may still hold a handle on Windows */ }
  }
})

// ─────────────────────────────────────────────────────────────── helpers

/** Create + launch a Terminal x Local session named SESSION_NAME in workDir. */
async function createTerminalSession(page: Page): Promise<void> {
  // The folder is optional for a terminal config; it is filled so we can assert
  // it round-trips through persist -> crash -> restore.
  await createLocalTerminalConfig(page, { label: SESSION_NAME, folder: workDir })
  // Creating from the sidebar launches the config immediately (App.onConfirm ->
  // launchConfig), so a real running session row appears — in the RUNNING
  // tabpanel. Creation leaves the panel on the Saved tab (the config row's
  // running-count badge, not a tab switch, is the affordance there) and the
  // unselected tabpanel is unmounted, so switch tabs before asserting the row.
  await page.locator('[data-testid="panel-tab-running"]').click()
  await expect(page.locator('.session-card').filter({ hasText: SESSION_NAME }).first()).toBeVisible({
    timeout: 30000,
  })
}

/**
 * Launch the packaged app directly against the SHARED dataDir (mirrors
 * helpers/electron-app's launch env), with a per-launch --user-data-dir so a prior
 * killed instance's single-instance lock does not collide. Waits until the main
 * shell has hydrated.
 */
async function launchAppAt(tag: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: [APP_PATH, `--user-data-dir=${path.join(dataDir, `electron-userdata-${tag}`)}`],
    // P3.16 (M7): with a home inside dataDir, as the helper's launch.
    env: isolatedLaunchEnv(dataDir),
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('[data-tour="new-config"]', { timeout: 20000 })
  live = { app, page }
  return { app, page }
}

/** Read + parse a session-state file, tolerating an absent/garbage file. */
function readState(file: string): { sessions: Array<{ label: string; workingDirectory: string }> } | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch {
    return null
  }
}

/** Capture desktop-gate evidence: write the PNG to the test output dir (persists
 *  under any reporter) AND attach it by path (shows inline in the report). */
async function shot(page: Page, name: string): Promise<void> {
  const file = test.info().outputPath(`${name}.png`)
  await page.screenshot({ path: file })
  await test.info().attach(name, { path: file, contentType: 'image/png' })
}
