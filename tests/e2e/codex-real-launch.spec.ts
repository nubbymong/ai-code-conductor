/**
 * The Codex mode matrix, a real launch (P4.9, row 67; WP1.60's minimum real
 * launch smoke): the app starts a REAL Codex CLI in a Codex tab, on a managed
 * account's folder, with no sign-in (a fake API key), against a loopback
 * stand-in model, and the session answers a prompt. One run per installed
 * Codex given: 0.153.4 and 0.155.1.
 *
 * It launches the app and a real CLI, and it is skipped unless the run gives
 * both of the below. .github/workflows/screen-tests.yml gives them on its
 * Windows runner (its stand-in: tests/integration/codex-plain-stand-in.mjs):
 *   CCC_E2E_REAL_CODEX       the installs, `<version>=<absolute path>` joined
 *                            by `;`: an npm install's `codex.cmd` shim or the
 *                            `codex.exe` it ships; given, it must name both
 *                            0.153.4 and 0.155.1, each an existing file;
 *   CCC_E2E_FAKE_MODEL_URL   the loopback stand-in model's base URL (for example
 *                            http://127.0.0.1:18893/v1), already running.
 *
 * On Windows the app gives Codex its sandbox at every launch (session-flags.ts
 * codexWindowsSandboxChoice), so Codex's sandbox menu does not come up: the
 * spec holds that the running Codex was given the non-admin sandbox and that
 * config.toml gains no `[windows]` entry.
 *
 * The first-screen rules of completion plan 9.2 hold here:
 *   - should Codex's sandbox menu come up all the same, it is answered only by
 *     moving the selection to "2" and pressing Enter once "2." is the selected
 *     row; never option 1 (it starts the administrator setup), never a digit
 *     and Enter at once;
 *   - Enter goes only on a verified row of the LIVE menu, each screen is
 *     answered once, and never while the screen is unchanged since the last
 *     answer (helpers/codex-first-screens.ts: an answered menu can stay on
 *     screen above the live one);
 *   - nothing is typed into a run whose composer is not ready: ready means
 *     no prompt is on screen, Codex's footer is on the last line and the
 *     composer above it shows its placeholder, on two reads 300 ms apart;
 *   - the account's config.toml is hashed before and after: the app's launch
 *     writes nothing there, and Codex writes only what the answers record;
 *   - nothing starts Codex on, or writes into, the user's own ~/.codex:
 *     the account's folder, the instance's home and the "sign-in already on
 *     this computer" folder are all inside the spec's data dir, and a
 *     read-only listing of the user's own folder (path, size, modified time)
 *     must be the same after the run as before it.
 * Hooks given at launch need Codex's review once per account folder; the
 * spec answers "Continue without trusting" the same way (the selection
 * moved, Enter only on that row), so config.toml records no hook trust.
 * Every request stays on the machine: a dead proxy for everything but loopback.
 */
import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import os from 'os'
import { spawnSync } from 'child_process'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { pathWithoutCodex } from './helpers/fake-codex'
import { isolatedHomeDir } from './helpers/isolated-env'
import {
  seedCodexAccount, realmDirOf, createCodexConfig, openSession, activeSessionId, terminalRows, ptyWrite, answerFirstScreen,
} from './helpers/codex-mode'
import { nextFirstScreen, composerReady, type FirstScreenAnswer } from './helpers/codex-first-screens'
import { classifyCodexVersion, CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION } from '../../src/main/providers/codex/cli-contract'

const IS_WIN = process.platform === 'win32'
const FAKE_MODEL_URL = (process.env.CCC_E2E_FAKE_MODEL_URL ?? '').trim()
const FAKE_KEY = 'sk-e2e-fake-key-not-real'
const DEAD_PROXY = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }
/** The prompt the stand-in model answers with "Done: PLAIN 67 (...)" (row 67). */
const PROMPT = 'P310-PLAIN-67'
const REPLY = 'Done: PLAIN 67'

/** What the run gives: `<version>=<path>;...`. */
const GIVEN = (process.env.CCC_E2E_REAL_CODEX ?? '').trim()
/** The installs given, each an absolute path to an existing file. */
function realInstalls(): Array<{ version: string; bin: string }> {
  const out: Array<{ version: string; bin: string }> = []
  for (const part of GIVEN.split(';')) {
    const at = part.indexOf('=')
    if (at < 0) continue
    const version = part.slice(0, at).trim()
    const bin = part.slice(at + 1).trim()
    if (/^\d+\.\d+\.\d+$/.test(version) && path.isAbsolute(bin) && fs.existsSync(bin)) out.push({ version, bin })
  }
  return out
}
const INSTALLS = realInstalls()

const sha = (p: string): string => {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') } catch { return 'missing' }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The user's own Codex folders, which nothing here may touch: the real
 *  profile's .codex (os.userInfo() reads the account's profile, not the
 *  HOME/USERPROFILE a run sets), and any CODEX_HOME the runner was given. */
function ownCodexFolders(): string[] {
  const out = new Set<string>()
  try { out.add(path.join(os.userInfo().homedir, '.codex')) } catch { /* no profile */ }
  if (process.env.CODEX_HOME) out.add(path.resolve(process.env.CODEX_HOME))
  return [...out]
}

/** A read-only picture of a folder: every entry's relative path, size and
 *  modified time (links not followed), hashed; or 'absent'. */
function snapshot(dir: string): string {
  if (!fs.existsSync(dir)) return 'absent'
  const out: string[] = []
  const walk = (d: string, rel: string): void => {
    let names: string[]
    try { names = fs.readdirSync(d).sort() } catch { out.push(`${rel || '.'} unreadable`); return }
    for (const n of names) {
      const p = path.join(d, n)
      const r = rel ? `${rel}/${n}` : n
      let st: fs.Stats
      try { st = fs.lstatSync(p) } catch { out.push(`${r} unreadable`); continue }
      if (st.isDirectory() && !st.isSymbolicLink()) walk(p, r)
      else out.push(`${r} ${st.size} ${Math.floor(st.mtimeMs)}`)
    }
  }
  walk(dir, '')
  return `${crypto.createHash('sha256').update(out.join('\n')).digest('hex')} (${out.length} entries)`
}

/** The throwaway account folder's config: the loopback fake model, no retries. */
function fakeModelToml(url: string): string {
  return [
    '# P4.9 real-launch spec: TEST HARNESS ONLY (a throwaway Codex home). The model is the loopback fake model; no network.',
    'model_provider = "e2efake"',
    '',
    '[model_providers.e2efake]',
    'name = "e2e fake model (loopback test harness)"',
    `base_url = "${url}"`,
    'wire_api = "responses"',
    'request_max_retries = 0',
    'stream_max_retries = 0',
    '',
  ].join('\n')
}

/** The command lines of the running native Codex processes of one install (Windows):
 *  behind an npm shim, those under its prefix; else those of the program itself. */
function codexCommandLines(bin: string): string[] {
  const list = "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'codex.exe' } | ForEach-Object { $_.ExecutablePath + '|' + $_.CommandLine }"
  const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const out = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', list], { encoding: 'utf8', timeout: 60000, windowsHide: true })
  if (out.status !== 0) throw new Error(`the process list could not be read: ${out.stderr}`)
  const at = (/\.(cmd|bat)$/i.test(bin) ? `${path.dirname(bin)}${path.sep}` : `${bin}|`).toLowerCase()
  return out.stdout.split(/\r?\n/).filter((l) => l.toLowerCase().startsWith(at)).map((l) => l.slice(l.indexOf('|') + 1))
}

/** Run the real CLI once outside the app (the fake-key sign-in, its check),
 *  in the account's folder, behind the dead proxy, with a home of the spec's. */
function runCli(bin: string, args: string[], env: Record<string, string>, input?: string) {
  const opts = { env, input, encoding: 'utf8' as const, timeout: 60000, windowsHide: true }
  if (IS_WIN && /\.(cmd|bat)$/i.test(bin)) {
    const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
    return spawnSync(shell, ['/d', '/s', '/c', `""${bin}" ${args.join(' ')}"`], { ...opts, windowsVerbatimArguments: true })
  }
  return spawnSync(bin, args, opts)
}

/** An environment with no Codex or OpenAI variable of the runner's, a home of
 *  the spec's, and the dead proxy. */
function cliEnv(dataDir: string, extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || /^(OPENAI_|CODEX_)/i.test(k)) continue
    env[k] = v
  }
  const home = isolatedHomeDir(dataDir)
  fs.mkdirSync(home, { recursive: true })
  return { ...env, USERPROFILE: home, HOME: home, ...DEAD_PROXY, ...extra }
}

test.skip(!GIVEN || !FAKE_MODEL_URL, 'needs CCC_E2E_REAL_CODEX (the installed Codex CLIs) and CCC_E2E_FAKE_MODEL_URL (the loopback stand-in model)')

// With no install given, one case stands for the run, so the report shows it
// skipped rather than nothing at all.
if (!GIVEN) test('a real Codex launch (no real Codex CLI given)', () => { /* skipped above */ })

// Given, it must be both supported versions, each part a usable install: a
// run with one version, or a part that names no existing file, does not pass
// the row.
if (GIVEN) {
  test('the run gives the minimum and the pinned Codex, each an existing install', () => {
    const parts = GIVEN.split(';').map((p) => p.trim()).filter(Boolean)
    expect(INSTALLS.length, `every part of CCC_E2E_REAL_CODEX is <version>=<absolute path to an existing file>: ${GIVEN}`).toBe(parts.length)
    expect(INSTALLS.map((i) => i.version).sort()).toEqual([CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION].sort())
  })
}

for (const { version, bin } of INSTALLS) {
  test.describe(`a real Codex ${version} launch (${path.basename(bin)})`, () => {
    let ctx: IsolatedApp | undefined
    test.afterAll(async () => {
      test.setTimeout(120000)
      await closeIsolatedApp(ctx)
    })

    test('starts in a Codex tab on the account folder, through its first screens, and answers a prompt', async () => {
      test.setTimeout(300000)
      let configToml = ''
      let projectDir = ''
      let cfgSeeded = ''
      let seededText = ''
      // The user's own Codex folders, before anything starts.
      const own = ownCodexFolders().map((dir) => ({ dir, before: snapshot(dir) }))
      ctx = await launchIsolatedApp({
        seedExtra: (dataDir) => {
          seedCodexAccount(dataDir, { fake: false, domTerminal: true, method: 'apiKey' })
          const realm = realmDirOf(dataDir)
          configToml = path.join(realm, 'config.toml')
          fs.writeFileSync(configToml, fakeModelToml(FAKE_MODEL_URL))
          const env = cliEnv(dataDir, { CODEX_HOME: realm })
          const login = runCli(bin, ['login', '--with-api-key'], env, `${FAKE_KEY}\n`)
          if (login.status !== 0) throw new Error(`the fake-key sign-in failed (exit ${login.status}): ${login.stderr}`)
          const status = runCli(bin, ['login', 'status'], env)
          if (!/Logged in using an API key|API key configured/.test(`${status.stdout}${status.stderr}`)) throw new Error(`the account folder is not signed in with the fake key: ${status.stdout}${status.stderr}`)
          // The baseline: the seeded file and the fake-key sign-in, before the app starts.
          cfgSeeded = sha(configToml)
          seededText = fs.readFileSync(configToml, 'utf8')
          projectDir = path.join(dataDir, `project-${version}`)
          fs.mkdirSync(projectDir, { recursive: true })
        },
        env: (dataDir) => ({
          PATH: [path.dirname(bin), ...pathWithoutCodex(process.env.PATH ?? '')].join(path.delimiter),
          // "Sign-in already on this computer": an empty folder of the spec's.
          CODEX_HOME: (() => { const d = path.join(dataDir, 'codex-home'); fs.mkdirSync(d, { recursive: true }); return d })(),
          ...DEAD_PROXY,
        }),
      })
      const { page } = ctx
      // The app's start wrote nothing into the account's config.toml.
      expect(sha(configToml), 'config.toml changed while the app started').toBe(cfgSeeded)

      // The app proves the real CLI it will run.
      const discovered = await page.evaluate(async () => {
        const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
        return api.providerAccounts.discover('codex')
      }) as { ok: boolean; installation?: Record<string, unknown> }
      expect(discovered.installation, JSON.stringify(discovered)).toMatchObject({ discoveryState: 'found', version, compatibility: classifyCodexVersion(version) })

      await createCodexConfig(page, { label: `Real Codex ${version}`, dir: projectDir })
      await openSession(page, `Real Codex ${version}`)
      const sid = await activeSessionId(page)

      // The first screens, answered only as the rules above allow: the live
      // screen (the lowest title on screen), each once, Enter only on the
      // verified row of its own menu. Never option 1 of the sandbox menu.
      const answered: FirstScreenAnswer[] = []
      let cfgAtFirstScreen: string | null = null
      let ready = false
      const deadline = Date.now() + 150000
      while (Date.now() < deadline) {
        const rows = await terminalRows(page)
        const next = nextFirstScreen(rows, answered)
        if (next.act === 'answer') {
          cfgAtFirstScreen ??= sha(configToml)
          answered.push({ kind: next.kind, screen: await answerFirstScreen(page, sid, next.kind) })
          continue
        }
        if (next.act === 'none' && composerReady(rows)) {
          await sleep(300)
          if (composerReady(await terminalRows(page))) { ready = true; break }
        }
        await sleep(250)
      }
      const screens = answered.map((a) => a.kind)
      test.info().annotations.push({ type: 'screens', description: screens.join(', ') || 'none' })
      expect(ready, `no ready composer within the bound; the screen:\n${(await terminalRows(page)).filter((l) => l.trim()).join('\n')}`).toBe(true)
      // A new account folder in a new project shows the folder trust. No
      // sandbox menu: the launch carries the app's choice, on Windows the
      // non-admin sandbox for an account folder with no administrator setup.
      expect(screens).toContain('trust')
      expect(screens).not.toContain('sandbox')
      if (IS_WIN) {
        const lines = codexCommandLines(bin)
        expect(lines.filter((l) => l.includes('windows.sandbox=unelevated')).length, `no running Codex of this install was given the non-admin sandbox:\n${lines.join('\n')}`).toBeGreaterThan(0)
        for (const l of lines) expect(l).not.toMatch(/windows\.sandbox=(elevated|mxc)/)
      }
      // The app's launch wrote nothing into the account's config.toml: what
      // changed there changed on the answers.
      expect(cfgAtFirstScreen ?? sha(configToml), 'config.toml changed before Codex asked anything').toBe(cfgSeeded)

      // A minimal turn: the text, then Enter as its own write once the
      // composer shows it (P4.1's submit form).
      await ptyWrite(page, sid, PROMPT)
      await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(PROMPT)), { timeout: 5000, message: 'the composer never showed the prompt' }).toBe(true)
      await sleep(300)
      await ptyWrite(page, sid, '\r')
      await expect.poll(async () => (await terminalRows(page)).some((l) => l.includes(REPLY)), { timeout: 60000, message: 'no reply from the fake model' }).toBe(true)

      // config.toml after: everything seeded is still there; what Codex added
      // is the folder trust: no Windows sandbox entry (the app gives it at the
      // launch) and never a hook's trust.
      const after = fs.readFileSync(configToml, 'utf8')
      test.info().annotations.push({ type: 'config.toml', description: `seeded ${cfgSeeded.slice(0, 16)}; after the answers ${sha(configToml).slice(0, 16)}` })
      const afterLines = after.split(/\r?\n/)
      for (const line of seededText.split('\n').filter((l) => l.trim())) expect(afterLines, `config.toml lost: ${line}`).toContain(line)
      const seeded = new Set(seededText.split('\n'))
      let section = ''
      for (const line of afterLines) {
        if (/^\s*\[/.test(line)) section = line.trim()
        if (!line.trim() || seeded.has(line)) continue
        expect(section, `config.toml gained ${JSON.stringify(line)} under ${section || 'the top level'}`).toMatch(/^\[projects\./)
      }
      expect(after).not.toMatch(/sandbox\s*=\s*"elevated"/)
      expect(after).not.toMatch(/trusted_hash/)
      expect(after).toMatch(/trust_level\s*=\s*"trusted"/)
      expect(after).not.toMatch(/^\[windows\]/m)
      // Nothing of this run reached the user's own Codex folders.
      for (const o of own) expect(snapshot(o.dir), `${o.dir} changed during the run`).toBe(o.before)
      test.info().annotations.push({ type: 'own Codex folders', description: own.map((o) => `${o.dir}: ${o.before}`).join('; ') || 'none' })
    })
  })
}
