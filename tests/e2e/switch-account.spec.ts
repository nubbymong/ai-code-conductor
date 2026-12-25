/**
 * 2.1.3-beta.44, lane SIDE44: Switch account is one list, in the built app. Two restored Claude Code tabs on one account of
 * three (two signed in here, one not), each on a stand-in for Claude Code that records what it is started with. The list
 * opens from the account on the status line, from the account in the tab's header and from a card's right-click menu, each
 * time the same one, with no scrollbar, and there is only ever one. A pick asks its one question about the
 * conversation in the list's own frame, and the tab starts again under the picked account.
 *
 * Each press goes through clickOrRead (helpers/launch-stall.ts): on a CI runner a press is sometimes sent and never answered,
 * and the helper then reads the page, makes the press through the DOM and still asserts what the press is for.
 *
 * The other two places (the notice that a machine is not signed in, and the notice of a refused start) need a machine or a
 * refused start; the unit tests drive them over the real components. All names are made up. Windows only: the stand-in is
 * a cmd shim.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp } from './helpers/electron-app'
import { isolatedHomeDir } from './helpers/isolated-env'
import { claudeProjectDirName } from '../../src/main/logging/transcript-discovery'
import { clickOrRead } from './helpers/launch-stall'

const WORK = 'profile-e2e-work'
const PERSONAL = 'profile-e2e-personal'
const SPARE = 'profile-e2e-spare'
const SHOWN = 'e2e-switch-shown'
const HIDDEN = 'e2e-switch-hidden'
const TAB_FOLDER: Record<string, string> = { [SHOWN]: 'work-shown', [HIDDEN]: 'work-hidden' }
const CONVERSATION: Record<string, string> = { [SHOWN]: '44444444-4444-4444-8444-444444444444', [HIDDEN]: '55555555-5555-4555-8555-555555555555' }
/** No press is taken for 400 ms after a door was pressed, nor by the list after what is under the pointer changed. */
const PAST_THE_HUSH = 600

interface Start { cwd: string; home: string }

function installStandIn(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), [
    "const fs = require('fs'), path = require('path')",
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    // A check the app runs through pipes (not a tab): answer nothing.
    'if (!process.stdin.isTTY) process.exit(0)',
    "fs.appendFileSync(path.join(__dirname, 'starts.jsonl'), JSON.stringify({ cwd: process.cwd(), home: process.env.CLAUDE_CONFIG_DIR || process.env.USERPROFILE || '' }) + String.fromCharCode(10))",
    "process.stdout.write('Switch stand-in: ready' + String.fromCharCode(13, 10))",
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

/** Every start of the tab's program so far, oldest first. */
function startsOf(dir: string, id: string): Start[] {
  let text = ''
  try { text = fs.readFileSync(path.join(dir, 'stand-in', 'starts.jsonl'), 'utf-8') } catch { return [] }
  return text.split('\n').flatMap((line) => { try { return [JSON.parse(line) as Start] } catch { return [] } })
    .filter((s) => path.basename(s.cwd).toLowerCase() === TAB_FOLDER[id])
}

function seed(dir: string): void {
  installStandIn(path.join(dir, 'stand-in'))
  const profiles = path.join(dir, 'resources', 'account-profiles')
  fs.mkdirSync(profiles, { recursive: true })
  fs.writeFileSync(path.join(profiles, 'profiles.json'), JSON.stringify({
    profiles: [
      { id: WORK, name: 'Work', accountEmail: 'work@example.com', isPrimary: true },
      { id: PERSONAL, name: 'Personal', accountEmail: 'personal@example.com' },
      { id: SPARE, name: 'Spare', accountEmail: 'spare@example.com' },
    ],
  }, null, 2))
  // Signed in: a refresh token and no access token, so nothing reads it in the background.
  for (const id of [WORK, PERSONAL]) {
    const claude = path.join(profiles, id, '.claude')
    fs.mkdirSync(claude, { recursive: true })
    fs.writeFileSync(path.join(claude, '.credentials.json'), JSON.stringify({ claudeAiOauth: { refreshToken: 'e2e-placeholder' } }))
  }
  const config = path.join(dir, 'resources', 'CONFIG')
  const sessions = Object.keys(TAB_FOLDER).map((id) => {
    const folder = path.join(dir, TAB_FOLDER[id])
    fs.mkdirSync(folder, { recursive: true })
    const kept = path.join(isolatedHomeDir(dir), '.claude', 'projects', claudeProjectDirName(folder))
    fs.mkdirSync(kept, { recursive: true })
    fs.writeFileSync(path.join(kept, `${CONVERSATION[id]}.jsonl`), JSON.stringify({ type: 'user', cwd: folder, sessionId: CONVERSATION[id], message: { role: 'user', content: 'hello' } }) + '\n')
    return { id, label: `E2E ${TAB_FOLDER[id]}`, workingDirectory: folder, color: '#89b4fa', sessionType: 'local', provider: 'claude', profileId: WORK, resumeUuid: CONVERSATION[id], resumeCwd: folder }
  })
  // Saved for an update by an earlier version: the tabs reopen with nothing asked, each on its account.
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: SHOWN, savedAt: Date.now(), savedForUpdate: { fromVersion: '2.0.0' } }))
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }))
}

/** The one list, open from `from`: every account, the one not signed in with Sign in, and no scrollbar. */
async function theList(page: Page, from: 'strip' | 'head' | 'card'): Promise<Locator> {
  const list = page.getByTestId('switch-list')
  await expect(list).toHaveCount(1)
  await expect(list).toHaveAttribute('data-from', from)
  for (const id of [WORK, PERSONAL, SPARE]) await expect(list.getByTestId(`switch-row-${id}`)).toBeVisible()
  await expect(list.getByTestId(`switch-row-${SPARE}`)).toHaveAttribute('data-action', 'sign-in')
  await expect(list.getByTestId(`switch-row-${WORK}`)).toHaveAttribute('aria-current', 'true')
  expect(await list.locator('.sw-scroll').evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth)).toBe(0)
  return list
}

test('Switch account is one list from the status line, the header and a card, and a pick starts the tab under that account', async () => {
  test.skip(process.platform !== 'win32', 'the stand-in is a cmd shim; the job that runs this spec is Windows')
  test.setTimeout(150_000)
  const app = await launchIsolatedApp({ seedExtra: seed, env: (dir) => ({ PATH: [path.join(dir, 'stand-in'), process.env.PATH ?? ''].join(path.delimiter) }) })
  try {
    const { page, dataDir } = app
    for (const id of Object.keys(TAB_FOLDER)) {
      await expect.poll(() => startsOf(dataDir, id).length, { timeout: 45_000, message: `no start of ${TAB_FOLDER[id]}` }).toBe(1)
    }
    await expect(page.getByTestId('restoring-overlay')).toHaveCount(0, { timeout: 30_000 })
    // The app notes which conversation a start resumed a moment after it (the transcript bind's debounce): the pick then
    // has a conversation to ask about.
    await page.waitForTimeout(3000)
    const list = page.getByTestId('switch-list')
    const strip = page.locator(`[data-switch-door="strip-${SHOWN}"]`)
    const head = page.locator(`[data-switch-door="head-${SHOWN}"]`)

    // One list, and each door closes it by a second press. A press anywhere else only closes it and reaches nothing under
    // it, so the card's list, which no second press closes, comes last. No key is sent here (the list's own keys are
    // driven by the unit tests).
    await clickOrRead(strip, 'switch-status-line', () => theList(page, 'strip'))
    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(strip, 'switch-status-line-closed', () => expect(list).toHaveCount(0))
    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(head, 'switch-header', () => theList(page, 'head'))
    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(head, 'switch-header-again', () => expect(list).toHaveCount(0))

    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(strip, 'switch-status-line-again', () => theList(page, 'strip'))
    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(list.getByTestId(`switch-row-${PERSONAL}`), 'switch-row', () => expect(page.getByTestId('switch-ask')).toBeVisible())
    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(page.getByTestId('switch-ask-new'), 'switch-new-conversation', () => expect(list).toHaveCount(0))
    await expect.poll(() => startsOf(dataDir, SHOWN).length, { timeout: 45_000, message: 'the tab did not start again' }).toBe(2)
    expect(startsOf(dataDir, SHOWN)[1].home).toContain(PERSONAL)

    // The other tab's card, from the Running list.
    await page.waitForTimeout(PAST_THE_HUSH)
    await clickOrRead(page.getByTestId('panel-tab-running'), 'switch-running-tab', () => expect(page.getByTestId('running-tab')).toBeVisible())
    await page.locator(`.session-card[data-session-id="${HIDDEN}"]`).click({ button: 'right' })
    await clickOrRead(page.getByTestId('session-ctx-switch'), 'switch-card-menu', () => theList(page, 'card'))
  } finally {
    await closeIsolatedApp(app)
  }
})
