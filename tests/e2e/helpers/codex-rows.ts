/**
 * What tests/e2e/codex-rows.spec.ts and codex-setup-rows.spec.ts do to the
 * machine they run on: the second Codex account, the throwaway Codex homes (each signed in with a made-up key
 * and pointed at the loopback stand-in model), the Codex run outside the app
 * that fills this computer's own folder, the reading of session files and of
 * running processes, and the quit that keeps the sessions. What is judged is in
 * codex-row-judges.ts.
 *
 * Every folder is inside the run's own data dir (helpers/electron-app.ts,
 * helpers/isolated-env.ts). It runs on a CI runner or a test machine.
 */
import fs from 'fs'
import path from 'path'
import { execFileSync, spawnSync } from 'child_process'
import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { beginAccountSetup, checkRegistryInvariants, commitAccountSetup, createIdentity, parseRegistryDoc } from '../../../src/shared/providers'
import type { ProviderRegistryDoc, RegistryResult } from '../../../src/shared/providers'
import { answerFirstScreen, ptyWrite, runCodexOnce, terminalRows } from './codex-mode'
import { codexStandInConfig, composerReady, nextFirstScreen, type FirstScreenAnswer } from './codex-first-screens'
import { editorSave, fillEditorFolder, fillEditorName, openNewConfigEditor, pickEditorHarness, saveEditor } from './config-editor'
import { pathWithoutCodex } from './fake-codex'
import { isolatedHomeDir } from './isolated-env'
import { unixProcesses } from './running-app-posix'
import { readConversation, priceInForce, resumeList, rowPrompt, rowReply, ROWS_MODEL, type Conversation, type PriceInForce, type ProgramReading } from './codex-row-judges'

/** The installs a run gives: `<version>=<absolute path to an existing file>` joined by `;`. */
export const installsGiven = (given: string): Array<{ version: string; bin: string }> => given.split(';').flatMap((part) => {
  const at = part.indexOf('=')
  const version = part.slice(0, at).trim()
  const bin = part.slice(at + 1).trim()
  return at > 0 && /^\d+\.\d+\.\d+$/.test(version) && path.isAbsolute(bin) && fs.existsSync(bin) ? [{ version, bin }] : []
})

/** Every request but loopback goes to a port nothing listens on. */
export const DEAD_PROXY = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }

/** The second account beside codex-mode.ts's CODEX_ACCOUNT: opaque ids, as the app makes them. */
export const SECOND_ACCOUNT = {
  identityId: 'idn-e2e0c0de0000000000000025',
  accountId: 'acct-e2e0c0de0000000000000025',
  realmId: 'realm-e2e0c0de0000000000000025',
  name: 'Rows second sign-in',
} as const

export const realmOf = (dataDir: string, realmId: string): string => path.join(dataDir, 'resources', 'codex-realms', realmId)

/** This computer's own Codex folder, as the app of this run sees it: `.codex` in the run's home. */
export const ownCodexHome = (dataDir: string): string => path.join(isolatedHomeDir(dataDir), '.codex')

function ok(r: RegistryResult, step: string): ProviderRegistryDoc {
  if (!r.ok) throw new Error(`seeding the second Codex account failed at ${step}: ${r.code}: ${r.message}`)
  return r.doc
}

/** Adds the second managed account to the registry seedCodexAccount wrote; the first stays the default. */
export function seedSecondAccount(dataDir: string): void {
  const file = path.join(dataDir, 'resources', 'providers', 'registry.json')
  const read = parseRegistryDoc(JSON.parse(fs.readFileSync(file, 'utf8')))
  if (!read.ok) throw new Error(`the seeded registry does not parse: ${JSON.stringify(read)}`)
  const a = SECOND_ACCOUNT
  let doc = ok(createIdentity(read.doc, { id: a.identityId, friendlyName: a.name, colourKey: 'rose' }, 4), 'createIdentity')
  doc = ok(beginAccountSetup(doc, {
    accountId: a.accountId, realmId: a.realmId, providerId: 'codex', method: 'apiKey',
    realmKind: 'codex-home', ownership: 'conductor-managed', pathRef: `managed:${a.realmId}`,
  }, 5), 'beginAccountSetup')
  doc = ok(commitAccountSetup(doc, a.accountId, { identityId: a.identityId, authMethod: 'apiKey', lastKnownAuthState: 'signed-in', identityAssurance: 'user-asserted' }, 6), 'commitAccountSetup')
  const problems = checkRegistryInvariants(doc)
  if (problems.length) throw new Error(`the registry with two accounts breaks its invariants: ${problems.join('; ')}`)
  fs.writeFileSync(file, JSON.stringify(doc, null, 2))
  fs.mkdirSync(realmOf(dataDir, a.realmId), { recursive: true })
}

/** The price list the app is built with (src/main/providers/codex/pricing.ts imports this file). */
const APP_PRICES = path.resolve(__dirname, '../../../resources/codex-pricing.json')

/** The price in force for the run's model, from the two lists as they are on disk (codex-row-judges.ts priceInForce has the app's rule). */
export function priceOfTheRun(dataDir: string): PriceInForce | null {
  const saved = path.join(dataDir, 'resources', 'CONFIG', 'openai-model-pricing.json')
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'))
  return priceInForce(ROWS_MODEL, fs.existsSync(saved) ? read(saved) : null, read(APP_PRICES))
}

/** A throwaway Codex home's config.toml: the loopback stand-in model, no retries, the project trusted. */
export function writeCodexHome(home: string, o: { modelUrl: string; project: string }): void {
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(path.join(home, 'config.toml'), codexStandInConfig({
    comment: '# codex-rows spec: TEST HARNESS ONLY (a throwaway Codex home). The model is the loopback stand-in; no network.',
    // Named, so that every turn is of a model the index has a price for.
    model: ROWS_MODEL,
    provider: 'rows',
    name: 'rows model stand-in (loopback test harness)',
    port: Number(new URL(o.modelUrl).port),
    noUpdateCheck: true,
    projects: [o.project],
    tables: ['[analytics]', 'enabled = false', '', '[notice.model_migrations]', `"${ROWS_MODEL}" = "gpt-6-sol"`, ''],
  }))
}

/** PATH with this install in front and no other Codex on it. */
export const pathFor = (bin: string): string => [path.dirname(bin), ...pathWithoutCodex(process.env.PATH ?? '')].join(path.delimiter)

/** The environment of a Codex run outside the app: no Codex or OpenAI variable of the runner's, the run's home, the given folder, the dead proxy. */
export function cliEnv(dataDir: string, codexHome: string, bin: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || /^(OPENAI_|CODEX_)/i.test(k) || /^path$/i.test(k)) continue
    env[k] = v
  }
  const home = isolatedHomeDir(dataDir)
  return { ...env, PATH: pathFor(bin), USERPROFILE: home, HOME: home, CODEX_HOME: codexHome, ...DEAD_PROXY }
}

/** Signs the folder in with a made-up key, and reads that it is. */
export function signIn(bin: string, env: Record<string, string>, key: string, cwd: string): void {
  const login = runCodexOnce(bin, ['login', '--with-api-key'], { env, cwd, input: `${key}\n`, timeoutMs: 90_000 })
  if (login.status !== 0) throw new Error(`the made-up key's sign-in failed (exit ${login.status}): ${login.stderr}`)
  const status = runCodexOnce(bin, ['login', 'status'], { env, cwd })
  if (!/Logged in using an API key|API key configured/.test(`${status.stdout}${status.stderr}`)) throw new Error(`the folder is not signed in with the made-up key: ${status.stdout}${status.stderr}`)
}

/** One `codex exec` turn outside the app, answered by the stand-in model: the session file of this computer's own folder. */
export function askOnce(bin: string, env: Record<string, string>, cwd: string, prompt: string, reply: string): void {
  const run = runCodexOnce(bin, ['exec', '--skip-git-repo-check', prompt], { env, cwd, timeoutMs: 120_000 })
  if (run.status !== 0 || !`${run.stdout}`.includes(reply)) throw new Error(`the Codex run outside the app did not answer (exit ${run.status}): ${run.stdout}${run.stderr}`)
}

/** Every session file under a Codex home's sessions folder, read. */
export function conversationsIn(codexHome: string): Conversation[] {
  const out: Conversation[] = []
  const walk = (dir: string, depth: number): void => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory() && depth < 4) walk(full, depth + 1)
      else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) out.push(readConversation(fs.readFileSync(full, 'utf8')))
    }
  }
  walk(path.join(codexHome, 'sessions'), 0)
  return out
}

/** A new Codex config filled in, not yet saved. `account` is picked from the Account menu when it is not the default. Answers the text of the menu row pressed. */
export async function fillCodexConfig(page: Page, o: { label: string; dir: string; account: { accountId: string; name: string }; pick: boolean }): Promise<string> {
  let menuRow = ''
  await openNewConfigEditor(page)
  await pickEditorHarness(page, 'codex')
  const control = page.getByTestId('account-launch-control')
  await expect(control, 'the Account row shows no account').toBeVisible({ timeout: 15000 })
  if (o.pick) {
    await control.click()
    const row = page.getByTestId(`account-launch-row-${o.account.accountId}`).first()
    menuRow = ((await row.textContent({ timeout: 10_000 })) ?? '').trim()
    await row.click()
  }
  await expect(control, `the Account row does not show ${o.account.name}`).toContainText(o.account.name, { timeout: 15000 })
  // A model the app's own price table holds: it has a price with or without the list the app reads from the network.
  const field = page.getByTestId('model-control')
  await field.click()
  const item = page.locator(`[data-testid="model-menu"] [data-testid="model-menu-item"][data-value="${ROWS_MODEL}"]`)
  if (!(await item.isVisible())) await page.getByTestId('model-menu-more').click()
  await item.click()
  await expect(field, 'the Model field does not show GPT-5.5').toContainText('GPT-5.5')
  await fillEditorFolder(page, o.dir)
  await fillEditorName(page, o.label)
  return menuRow
}

/** Creating a config also launches it. */
export async function createConfigFor(page: Page, o: { label: string; dir: string; account: { accountId: string; name: string }; pick: boolean }): Promise<void> {
  await fillCodexConfig(page, o)
  await expect(editorSave(page), 'Create is held back').toBeEnabled()
  await saveEditor(page)
}

/** What a macOS `ps eww` line says CODEX_HOME is; null when the process has none, undefined when no environment is shown. */
function fromPs(line: string): string | null | undefined {
  if (!/\sHOME=/.test(line)) return undefined
  return /\sCODEX_HOME=(\S+)/.exec(line)?.[1] ?? null
}

function givenHome(pid: number): { codexHome: string | null; unreadable?: string } {
  try {
    if (process.platform === 'darwin') {
      const home = fromPs(execFileSync('/bin/ps', ['eww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }))
      return home === undefined ? { codexHome: null, unreadable: 'ps shows no environment for it' } : { codexHome: home }
    }
    const entry = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').find((v) => v.startsWith('CODEX_HOME='))
    return { codexHome: entry === undefined ? null : entry.slice('CODEX_HOME='.length) }
  } catch (err) {
    return { codexHome: null, unreadable: (err as Error).message.split('\n')[0] }
  }
}

/** Every process whose command line names one of these conversations, with the CODEX_HOME it was started with. */
export async function programsNaming(ids: readonly string[]): Promise<ProgramReading[]> {
  if (process.platform === 'win32') {
    const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const script = path.join(__dirname, 'codex-process-env.ps1')
    const out = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Ids', ids.join(',')], { encoding: 'utf8', timeout: 120_000, windowsHide: true })
    if (out.status !== 0) throw new Error(`the processes could not be read: ${out.stderr}`)
    return JSON.parse(out.stdout.trim()) as ProgramReading[]
  }
  const all = await unixProcesses()
  return all.filter((p) => ids.some((id) => p.cmd.includes(id))).map((p) => ({ pid: p.pid, name: p.name, commandLine: p.cmd, ...givenHome(p.pid) }))
}

/** Quit the app the way a user who keeps the sessions does: the close question, Keep running, and the app gone. */
export async function quitKeepingSessions(app: ElectronApplication, page: Page): Promise<void> {
  const child = app.process()
  await app.evaluate(({ app: electronApp }) => { setTimeout(() => electronApp.quit(), 0) })
  await page.getByTestId('close-dialog-save').click({ timeout: 15_000 })
  await expect.poll(() => child.exitCode !== null || child.signalCode !== null, { timeout: 90_000, message: 'the app did not exit' }).toBe(true)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const shown = async (page: Page): Promise<string> => (await terminalRows(page)).filter((l) => l.trim()).join('\n')

/**
 * Answer Codex's first screens (the 9.2 rules, helpers/codex-first-screens.ts)
 * until the composer of the tab on screen is ready. Answers the screens seen,
 * and `list` where the tab drew the app's resume list instead.
 */
export async function readyComposer(page: Page, sid: string): Promise<{ screens: string; list: boolean }> {
  const answered: FirstScreenAnswer[] = []
  const seen = () => answered.map((a) => a.kind).join(', ') || 'none'
  const deadline = Date.now() + 150_000
  while (Date.now() < deadline) {
    const rows = await terminalRows(page)
    if (resumeList(rows)) return { screens: seen(), list: true }
    const next = nextFirstScreen(rows, answered)
    if (next.act === 'answer') {
      answered.push({ kind: next.kind, screen: await answerFirstScreen(page, sid, next.kind) })
      continue
    }
    if (next.act === 'none' && composerReady(rows)) {
      await sleep(300)
      if (composerReady(await terminalRows(page))) return { screens: seen(), list: false }
    }
    await sleep(250)
  }
  throw new Error(`no ready composer within the bound; the screen:\n${await shown(page)}`)
}

/** Type a prompt into the tab on screen, send it, and wait for the stand-in's answer to it. */
export async function ask(page: Page, sid: string, tag: string): Promise<void> {
  await ptyWrite(page, sid, rowPrompt(tag))
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(rowPrompt(tag))), { timeout: 10_000, message: `the composer never showed ${rowPrompt(tag)}` }).toBe(true)
  await sleep(300)
  await ptyWrite(page, sid, '\r')
  await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(rowReply(tag))), { timeout: 60_000, message: `no answer to ${rowPrompt(tag)}` }).toBe(true)
}
