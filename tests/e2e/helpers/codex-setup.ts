/**
 * What tests/e2e/codex-setup-rows.spec.ts does to the machine it runs on: the
 * account on this computer's own Codex sign-in, a PATH with no Claude Code, a
 * recording wrapper in front of Codex, the reading of running processes (once,
 * or about every second) and of folders, and the two things it does to a tab
 * (end its Codex, close it). What is judged is in codex-setup-judges.ts.
 *
 * Every folder is inside the run's own data dir (helpers/electron-app.ts,
 * helpers/isolated-env.ts). It runs on a CI runner or a test machine.
 */
import fs from 'fs'
import path from 'path'
import { createHash } from 'crypto'
import { spawnSync } from 'child_process'
import { expect, type Page } from '@playwright/test'
import {
  beginAccountSetup, checkRegistryInvariants, commitAccountSetup, createIdentity, parseRegistryDoc, recordProviderMigration, EXTERNAL_DEFAULT_PATH_REF,
} from '../../../src/shared/providers'
import type { ProviderRegistryDoc, RegistryResult } from '../../../src/shared/providers'
import { listRunning } from './app-end'
import { ptyWrite, terminalRows, terminalText } from './codex-mode'
import { programsNaming } from './codex-rows'
import { isCodexProgram } from './codex-row-judges'
import { unixProcesses } from './running-app-posix'
import type { Given, Moment, ProcessRow } from './codex-setup-judges'

/** The account on this computer's own sign-in: opaque ids, as the app makes them. */
export const OWN_ACCOUNT = {
  identityId: 'idn-e2e0c0de0000000000000023',
  accountId: 'acct-e2e0c0de0000000000000023',
  realmId: 'realm-e2e0c0de0000000000000023',
} as const

function ok(r: RegistryResult, step: string): ProviderRegistryDoc {
  if (!r.ok) throw new Error(`seeding the own sign-in failed at ${step}: ${r.code}: ${r.message}`)
  return r.doc
}

/**
 * Adds the account on this computer's own Codex sign-in to the registry
 * seedCodexAccount wrote, as 2.1.1-beta.2 registered one. No later version adds
 * one (the app refuses it as retired); one registered then keeps working and is
 * confirmed at each start.
 */
export function seedOwnSignIn(dataDir: string): void {
  const file = path.join(dataDir, 'resources', 'providers', 'registry.json')
  const read = parseRegistryDoc(JSON.parse(fs.readFileSync(file, 'utf8')))
  if (!read.ok) throw new Error(`the seeded registry does not parse: ${JSON.stringify(read)}`)
  const a = OWN_ACCOUNT
  let doc = ok(createIdentity(read.doc, { id: a.identityId, friendlyName: 'Rows own sign-in', colourKey: 'periwinkle' }, 7), 'createIdentity')
  doc = ok(beginAccountSetup(doc, {
    accountId: a.accountId, realmId: a.realmId, providerId: 'codex', method: 'external',
    realmKind: 'codex-home', ownership: 'external-default', pathRef: EXTERNAL_DEFAULT_PATH_REF,
  }, 8), 'beginAccountSetup')
  doc = ok(commitAccountSetup(doc, a.accountId, { identityId: a.identityId, authMethod: 'apiKey', lastKnownAuthState: 'signed-in', identityAssurance: 'realm-only' }, 9), 'commitAccountSetup')
  doc = ok(recordProviderMigration(doc, { providerId: 'codex', step: 'external-default', outcome: 'registered' }, 10), 'recordProviderMigration')
  const problems = checkRegistryInvariants(doc)
  if (problems.length) throw new Error(`the registry with the own sign-in breaks its invariants: ${problems.join('; ')}`)
  fs.writeFileSync(file, JSON.stringify(doc, null, 2))
}

const CLAUDE_NAMES = ['claude', 'claude.exe', 'claude.cmd', 'claude.bat', 'claude.ps1']

const holdsClaude = (folder: string): boolean => CLAUDE_NAMES.some((n) => {
  try { return fs.existsSync(path.join(folder, n)) } catch { return false }
})

/** The folders of a PATH that hold a claude program. */
export const claudeFoldersOn = (pathValue: string): string[] => pathValue.split(path.delimiter).filter((d) => d && holdsClaude(d))

/** The PATH without any folder that holds one. */
export const pathWithoutClaude = (pathValue: string): string => pathValue.split(path.delimiter).filter((d) => d && !holdsClaude(d)).join(path.delimiter)

/** The app's PATH, login shell and home, as the app has them. */
export interface AppHas { shell: string; path: string; home: string }

/** What a login shell with the app's PATH and home finds by a program's name ('' when nothing). */
function foundInShell(app: AppHas, name: string): string {
  const run = spawnSync(app.shell || '/bin/bash', ['-lc', `command -v ${name} || true`], { env: { PATH: app.path, HOME: app.home, SHELL: app.shell || '/bin/bash' }, encoding: 'utf8', timeout: 60_000 })
  if (run.status !== 0) throw new Error(`the login shell could not be asked for ${name}: ${run.stderr}`)
  return run.stdout.trim()
}

/** What a login shell finds by the name claude. macOS and Linux: the app asks a login shell, whose profile may add to PATH. */
export const claudeInShell = (app: AppHas): string => (process.platform === 'win32' ? '' : foundInShell(app, 'claude'))

/** What a look for `codex` on the app's PATH finds, as the app looks: on Windows the first folder that holds codex.exe or codex.cmd, elsewhere a login shell's answer. */
export function codexFound(app: AppHas): string {
  if (process.platform !== 'win32') return foundInShell(app, 'codex')
  for (const folder of app.path.split(path.delimiter).filter(Boolean)) {
    for (const name of ['codex.exe', 'codex.cmd']) {
      const at = path.join(folder, name)
      if (fs.existsSync(at)) return at
    }
  }
  return ''
}

/**
 * A recording wrapper in front of a real Codex, in a folder of the run to put
 * first on a PATH: for each call it writes a line to a file, then runs the real
 * program with the same arguments. codex.cmd on Windows, a shell script
 * elsewhere. `calls` reads the lines written so far (null: the file could not
 * be read).
 */
export function wrapCodex(dataDir: string, bin: string): { folder: string; program: string; calls: () => string[] | null } {
  const folder = path.join(dataDir, 'codex-wrapper')
  fs.mkdirSync(folder, { recursive: true })
  const log = path.join(folder, 'calls.log')
  fs.writeFileSync(log, '')
  const windows = process.platform === 'win32'
  const program = path.join(folder, windows ? 'codex.cmd' : 'codex')
  fs.writeFileSync(program, windows
    ? ['@echo off', `>>"${log}" echo called %*`, `${/\.cmd$/i.test(bin) ? 'call ' : ''}"${bin}" %*`, 'exit /b %errorlevel%', ''].join('\r\n')
    : ['#!/bin/sh', `echo "called $*" >> '${log}'`, `exec '${bin}' "$@"`, ''].join('\n'))
  if (!windows) fs.chmodSync(program, 0o755)
  const calls = (): string[] | null => {
    try { return fs.readFileSync(log, 'utf8').split(/\r?\n/).filter((l) => l.trim()) } catch { return null }
  }
  return { folder, program, calls }
}

/** Every process running now. */
export async function processesNow(): Promise<ProcessRow[]> {
  if (process.platform === 'win32') return (await listRunning(60_000)).map((p) => ({ pid: p.pid, name: p.name, args: p.args }))
  return (await unixProcesses()).map((p) => ({ pid: p.pid, name: p.name, args: p.cmd }))
}

/** The longest a watch goes on by itself, should its case never stop it. */
const WATCH_BOUND_MS = 10 * 60_000

/** Reads every process about once a second, from now until `stop`; each reading says how long after `from` it was made. */
export function watchProcesses(from: number): { moments: Moment[]; stop: () => Promise<void> } {
  const moments: Moment[] = []
  let on = true
  const done = (async () => {
    while (on && Date.now() - from < WATCH_BOUND_MS) {
      const at = Date.now() - from
      let processes: ProcessRow[] = []
      try { processes = await processesNow() } catch (err) { console.log(`the processes could not be read: ${String(err)}`) }
      moments.push({ when: `${(at / 1000).toFixed(1)} s after the start`, at, processes })
      await new Promise((r) => setTimeout(r, Math.max(100, 1000 - (Date.now() - from - at))))
    }
  })()
  return { moments, stop: async () => { on = false; await done } }
}

/** Every running Codex program, with the CODEX_HOME it was started with. */
export async function codexGiven(): Promise<Given[]> {
  // Every Codex program names itself on its command line.
  const found = await programsNaming(['codex'])
  return found.filter((p) => isCodexProgram(p.name)).map((p) => ({ pid: p.pid, name: p.name, codexHome: p.codexHome, unreadable: p.unreadable, args: p.commandLine }))
}

/** A line for each file and folder under `dir`: its path there and, for a file, its size and the start of its hash. Empty when `dir` is not there. */
export function folderHolds(dir: string): string[] {
  const out: string[] = []
  const walk = (at: string): void => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(at, { withFileTypes: true }) } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
      throw err
    }
    for (const e of entries) {
      const full = path.join(at, e.name)
      const name = path.relative(dir, full).split(path.sep).join('/')
      if (e.isDirectory()) { out.push(`${name}/`); walk(full) } else if (e.isFile()) {
        const bytes = fs.readFileSync(full)
        out.push(`${name} (${bytes.length} bytes, ${createHash('sha256').update(bytes).digest('hex').slice(0, 12)})`)
      } else out.push(`${name} (not a file)`)
    }
  }
  walk(dir)
  return out.sort()
}

/** The Claude accounts of the account list, and the account folders of Claude Code the app keeps. */
export function claudeHeld(dataDir: string): { accounts: number; profiles: number } {
  const resources = path.join(dataDir, 'resources')
  const registry = JSON.parse(fs.readFileSync(path.join(resources, 'providers', 'registry.json'), 'utf8')) as { accounts?: Array<{ providerId?: string }> }
  const list = path.join(resources, 'account-profiles', 'profiles.json')
  const profiles = fs.existsSync(list) ? (JSON.parse(fs.readFileSync(list, 'utf8')) as { profiles?: unknown[] }).profiles ?? [] : []
  return { accounts: (registry.accounts ?? []).filter((a) => a.providerId === 'claude').length, profiles: profiles.length }
}

/** Whether the app keeps an answer of `codex --version` (it writes each one it reads into its CONFIG folder). */
export const keptVersionAnswer = (dataDir: string): boolean => fs.existsSync(path.join(dataDir, 'resources', 'CONFIG', 'codex-version-answers.json'))

/** End the Codex of the tab on screen as a user does (`/quit`), and wait until the tab says its process ended. */
export async function exitCodex(page: Page, sid: string): Promise<void> {
  await ptyWrite(page, sid, '/quit')
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes('/quit')), { timeout: 10_000, message: 'the composer never showed /quit' }).toBe(true)
  await new Promise((r) => setTimeout(r, 300))
  await ptyWrite(page, sid, '\r')
  await expect.poll(() => terminalText(page), { timeout: 30_000, message: 'the tab did not show its Codex ending' }).toMatch(/\[Process exited/)
}

/** Close the tab of a config from its card's menu, as a user does. */
export async function closeTab(page: Page, label: string): Promise<void> {
  await page.locator('[data-testid="panel-tab-running"]').click()
  const card = page.locator('.session-card').filter({ hasText: label })
  await expect(card).toHaveCount(1, { timeout: 10_000 })
  await card.click({ button: 'right' })
  await page.locator('[data-testid="session-ctx-close"]').click()
  await expect(card, `the tab of ${label} did not close`).toHaveCount(0, { timeout: 15_000 })
}
