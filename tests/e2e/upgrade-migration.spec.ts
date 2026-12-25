/**
 * The upgrade migration (2.1.3-beta.38), through the real app on the Remote
 * helper e2e jobs' linux-x64, macos-arm64 and windows-x64 entries, against
 * the job's own sshd on 127.0.0.1 (the machine is the runner itself).
 *
 * A data folder as 2.1.2 left it (stable channel, its notes last seen at
 * 2.1.2): saved SSH configs on the leg's sshd, plain, Persistent and in a
 * container (one Terminal only config, and one that runs Claude Code: the 2.1.2
 * shape of this config, kept beside the Terminal only one the first pass of
 * containers under machines changed it into; and two with a command of their
 * own beside the container, which 2.1.2 ran on the machine before the container
 * step: one that succeeds and one that fails), one more on a second address of the same sshd that the page
 * skips, and (POSIX entries) a session an older build left under tmux,
 * whose tmux session the spec starts on the runner first.
 *
 * The start: the notes, then the machines page with a row per machine and
 * the left-running session; nothing reaches the machine before its
 * Install (no new helper folder appears); End ends the tmux session; Install
 * answers the Add panel's consent and puts a real helper there; Skip on the
 * other row; Continue ends the run. Then the plain and the Persistent tabs
 * start through the session helper; the container config (2.1.3-beta.39,
 * containers under machines) starts through the helper placed in the leg's
 * container where the leg has Docker and a container (REMOTE_UPGRADE_CONTAINER:
 * the Linux x64 entry), and says its engine is not there on the Mac entry and on
 * the Windows entry (a Windows machine's container is the helper's too, since
 * CON39 PR 4; no runner has Docker Desktop with Linux containers); the container
 * config with a command of its own (2.1.3-beta.39, lane CPC39) starts through the
 * session helper on every entry too, its command running first on the MACHINE as
 * a step of its own, as 2.1.2 ran it, and the container only after the step's
 * exit status 0 (the log lines show the order); the one whose command fails
 * (exit 3) never enters the container, and says so in words that name the
 * command; the skipped machine's tab starts nothing
 * and says Needs helper: Install. A second start on the same folder shows
 * no page, and logs no counts line (the mark is there).
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { spawnSync } from 'child_process'
import { randomBytes } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { STEPS, ONBOARDING_VERSION } from '../../src/renderer/onboarding/steps'
import { currentTrainingVersion } from '../../src/renderer/training-steps'
import { isolatedLaunchEnv } from './helpers/isolated-env'
import { withoutFields } from './helpers/log-line'
import { closeIsolatedApp, keepAppLines, seedCleanConfig } from './helpers/electron-app'

const APP_PATH = path.resolve(__dirname, '../../out/main/index.js')
const HOSTS = process.env.REMOTE_HELPER_HOSTS ?? ''
const OUT = process.env.REMOTE_HELPER_OUT ?? ''
const IS_WIN = process.platform === 'win32'
const RUN = randomBytes(5).toString('hex')
const WIN_ACCOUNT = 'space-name'
const SYSTEM_ROOT = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
const REG = path.join(SYSTEM_ROOT, 'System32', 'reg.exe')
const SSH_CONFIG = path.join(os.homedir(), '.ssh', 'config')

const PLAIN = { id: `cfgMigPlain${RUN}`, label: `Mig plain ${RUN}` }
const KEPT = { id: `cfgMigKept${RUN}`, label: `Mig kept ${RUN}` }
const BOXED = { id: `cfgMigBoxed${RUN}`, label: `Mig boxed ${RUN}` }
/** The 2.1.2 shape of the same config: a Claude Code session in the container (BOXED is its Terminal only twin). */
const BOXED_CLI = { id: `cfgMigBoxedCli${RUN}`, label: `Mig boxed cli ${RUN}` }
/** The same container beside a command of its own (2.1.2 ran it on the machine, before the container step): it runs on the machine first, as a step through the helper, then the container (CPC39). */
const BOXED_CMD = { id: `cfgMigBoxedCmd${RUN}`, label: `Mig boxed cmd ${RUN}` }
/** The same, with a command that fails on the machine: the container is never entered (CPC39). */
const BOXED_FAIL = { id: `cfgMigBoxedFail${RUN}`, label: `Mig boxed fail ${RUN}` }
/** The leg's own running container (a Linux entry's, given by the job); where none is given the name is one no engine holds. */
const BOX = process.env.REMOTE_UPGRADE_CONTAINER ?? `mig-${RUN}`
const BOX_IS_THERE = Boolean(process.env.REMOTE_UPGRADE_CONTAINER)
const SKIP = { id: `cfgMigSkip${RUN}`, label: `Mig skip ${RUN}` }
/** The session an older build left under tmux (POSIX entries); its tmux session is ccc-<id>. */
const LEFT = { id: `mig-left-${RUN}`, label: `Mig left ${RUN}` }
const TMUX_NAME = `ccc-${LEFT.id}`

type Hosts = { host: string; user: string; port: number }
type WindowsHosts = { host: string; port: number; accounts: Array<{ role: string; user: string; sid: string; key: string }> }
let hosts: Hosts
let machineHome = os.homedir()
let sshConfigAsFound: Buffer | null | undefined
let dataDir = ''
let app: ElectronApplication | null = null
let page: Page
const mainLines: string[] = []
const readings: Record<string, unknown> = {}
const note = (k: string, v: unknown) => { readings[k] = v }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function profileOf(sid: string): string {
  const r = spawnSync(REG, ['query', `HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList\\${sid}`, '/v', 'ProfileImagePath'], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
  const raw = /ProfileImagePath\s+REG_\w+\s+(.+)$/m.exec(String(r.stdout ?? ''))?.[1]?.trim()
  const p = raw?.replace(/%([^%]+)%/g, (all, v: string) => process.env[v] ?? all)
  if (!p || !path.win32.isAbsolute(p) || !fs.existsSync(p)) throw new Error(`the ${WIN_ACCOUNT} account has no profile folder this runner reads`)
  return p
}

/** The helpers' folders on the machine (one per device id). */
const helperRoot = () => IS_WIN ? path.join(machineHome, 'AppData', 'Local', 'aicc') : path.join(machineHome, '.aicc')
const helperFolders = (): string[] => { try { return fs.readdirSync(helperRoot()).filter((n) => /^[0-9a-f]{32}$/.test(n)).sort() } catch { return [] } }
const tmux = (...args: string[]) => spawnSync('tmux', args, { encoding: 'utf8', timeout: 30_000 })

/** The data folder as 2.1.2 left it, its configs on the leg's sshd: the e2e clean config (its boot gates answered), then 2.1.2's versions and data on top. */
function seed(dir: string): void {
  seedCleanConfig(dir)
  const config = path.join(dir, 'resources', 'CONFIG')
  const write = (name: string, v: unknown) => fs.writeFileSync(path.join(config, name), JSON.stringify(v, null, 2))
  const settings = JSON.parse(fs.readFileSync(path.join(config, 'settings.json'), 'utf8')) as Record<string, unknown>
  write('settings.json', { ...settings, updateChannel: 'stable', updateChannelChosen: true, gpuDefaultOnMigrated: true, terminal: { gpuRendering: false } })
  write('app-meta.json', {
    setupVersion: '2.1.2', lastSeenVersion: '2.1.2', lastTrainingVersion: currentTrainingVersion(), hasCreatedFirstConfig: true, accountGateDecided: true,
    // 2.1.2's own steps (the machines page is new since).
    completedSteps: Object.fromEntries(STEPS.filter((s) => s.id !== 'machinesMove').map((s) => [s.id, '2.1.2'])),
    onboardingCompletedVersion: ONBOARDING_VERSION, onboardingAppVersion: '2.1.2', multiSpawnIntroVersion: '2.1.2',
  })
  write('command-bar-ui.json', { upgradeReviewVersion: 1 })
  const ssh = (host: string, extra: Record<string, unknown> = {}) => ({ host, port: hosts.port, username: hosts.user, remotePath: '~', ...(IS_WIN ? { remoteOs: 'windows' } : {}), ...extra })
  const base = { workingDirectory: '~', color: '#89b4fa', sessionType: 'ssh', provider: 'claude', claudeOptions: {} }
  write('configs.json', [
    { ...base, id: PLAIN.id, label: PLAIN.label, sshConfig: ssh('127.0.0.1', { detachable: false }) },
    { ...base, id: KEPT.id, label: KEPT.label, sshConfig: ssh('127.0.0.1') },
    { ...base, id: BOXED.id, label: BOXED.label, shellOnly: true, sshConfig: ssh('127.0.0.1', { detachable: false, runtime: { type: 'container', container: BOX } }) },
    { ...base, id: BOXED_CLI.id, label: BOXED_CLI.label, sshConfig: ssh('127.0.0.1', { detachable: false, runtime: { type: 'container', container: BOX } }) },
    { ...base, id: BOXED_CMD.id, label: BOXED_CMD.label, sshConfig: ssh('127.0.0.1', { detachable: false, postCommand: `echo mig-prep-${RUN}`, runtime: { type: 'container', container: BOX } }) },
    { ...base, id: BOXED_FAIL.id, label: BOXED_FAIL.label, sshConfig: ssh('127.0.0.1', { detachable: false, postCommand: 'exit 3', runtime: { type: 'container', container: BOX } }) },
    // A second address of the same sshd: another machine to the plan, skipped on the page.
    { ...base, id: SKIP.id, label: SKIP.label, shellOnly: true, sshConfig: ssh('localhost', { detachable: false }) },
  ])
  write('session-state.json', {
    sessions: [],
    savedAt: 1760600000000,
    detachedRemotes: IS_WIN ? [] : [{ sessionId: LEFT.id, configId: KEPT.id, host: '127.0.0.1', username: hosts.user, remotePath: '~', port: hosts.port, runtime: { type: 'host' }, mux: 'tmux', label: LEFT.label, detachedAt: 1760600000000 }],
  })
}

async function start(tag: string): Promise<void> {
  const userData = path.join(dataDir, 'electron-userdata')
  app = await electron.launch({ args: [APP_PATH, `--user-data-dir=${userData}`], env: isolatedLaunchEnv(dataDir) })
  keepAppLines(app)
  app.on('console', (m) => { mainLines.push(withoutFields(m.text())) })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  note(`${tag}-started`, true)
}

/**
 * The app's end is every isolated app's (closeIsolatedApp): its own quit first, then what is left of its tree, then a word on what still holds its output.
 * The folder stays, as the second start runs on it; the closing hook removes it. 2.1.3-beta.40: this spec had an end of its own, which named nothing when
 * the worker's teardown ran out of time on Linux (CI job 155712805954).
 */
async function stop(): Promise<void> {
  if (!app) return
  const a = app
  app = null
  await closeIsolatedApp({ app: a, dataDir }, { keepDataDir: true })
}

const rowOf = (target: string) => page.locator(`[data-testid="machines-move-row"][data-target="${target}"]`)
const target = (host: string) => `${hosts.user}@${host}:${hosts.port}`

async function launchConfig(label: string): Promise<string> {
  await page.locator('[data-testid="panel-tab-saved"]').click()
  const row = page.locator('[data-testid="config-row"]').filter({ hasText: label }).first()
  await expect(row, `no saved config row for ${label}`).toBeVisible({ timeout: 15_000 })
  await row.press('Enter')
  await page.locator('[data-testid="panel-tab-running"]').click()
  const card = page.locator('.session-card').filter({ hasText: label }).first()
  await expect(card, `no session card for ${label}`).toBeVisible({ timeout: 30_000 })
  await card.click()
  const active = page.locator('[data-terminal-active]')
  await expect(active).toHaveCount(1, { timeout: 15_000 })
  const id = await active.getAttribute('data-terminal-session')
  if (!id) throw new Error('the active terminal names no session')
  return id
}

/** The main process's line for tab `id`'s start, from line `from` on. */
async function routeLine(id: string, from: number, ms = 60_000, also?: RegExp): Promise<string> {
  const re = new RegExp(`\\[remote-helper\\] ${escape(id)}: `)
  const until = Date.now() + ms
  while (Date.now() < until) {
    const l = mainLines.slice(from).find((x) => re.test(x) && (!also || also.test(x)))
    if (l) return l
    await sleep(250)
  }
  // Why, in the failure itself: the remote lines, the session helper's, and what the tab shows (a start that never ran
  // its command says why there alone).
  const last = (part: string): string => mainLines.filter((x) => x.includes(part)).slice(-20).join('\n')
  const rows = await tabRows(id).catch((e: unknown) => `(the rows could not be read: ${e instanceof Error ? e.message : String(e)})`)
  throw new Error(`no line says how ${id} started within ${ms} ms; remote lines:\n${last('[remote-helper]')}\nsession helper lines:\n${last('[session-helper]')}\nthe tab's rows:\n${lastRows(rows)}`)
}

/** The text of the rows tab `id` shows. */
const tabRows = (id: string): Promise<string> => page.evaluate((sid) => Array.from(document.querySelectorAll(`[data-terminal-session="${sid}"] .xterm-rows > div`)).map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' ')).join('\n'), id)
const lastRows = (screen: string): string => screen.split('\n').filter((l) => l.trim()).slice(-20).join('\n')

async function screenShows(id: string, want: RegExp, ms = 30_000): Promise<void> {
  const until = Date.now() + ms
  let screen = ''
  while (Date.now() < until) {
    screen = await tabRows(id)
    if (want.test(screen)) return
    await sleep(250)
  }
  throw new Error(`the terminal did not show ${String(want)}; its rows:\n${lastRows(screen)}`)
}

test.describe('the upgrade migration from 2.1.2, through the real app (the Remote helper e2e jobs\' linux-x64, macos-arm64 and windows-x64 entries)', () => {
  test.skip(!HOSTS, 'the Remote helper e2e jobs only: it needs their localhost sshd')
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    if (IS_WIN) {
      const win = JSON.parse(fs.readFileSync(HOSTS, 'utf8')) as WindowsHosts
      const acct = (win.accounts ?? []).find((a) => a.role === WIN_ACCOUNT)
      if (!acct) throw new Error(`the Windows hosts file names no ${WIN_ACCOUNT} account`)
      hosts = { host: win.host, user: acct.user, port: Number(win.port) }
      const key = acct.key.split('\\').join('/')
      if (/["\r\n]/.test(key)) throw new Error('the key file\'s path cannot go in an ssh config')
      sshConfigAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null
      fs.mkdirSync(path.dirname(SSH_CONFIG), { recursive: true })
      fs.writeFileSync(SSH_CONFIG, `# tests/e2e/upgrade-migration.spec.ts: the ${WIN_ACCOUNT} account's key, for the app's own ssh\nHost 127.0.0.1 localhost\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n`)
      machineHome = profileOf(acct.sid)
    } else {
      hosts = JSON.parse(fs.readFileSync(HOSTS, 'utf8')) as Hosts
    }
    if (hosts.host !== '127.0.0.1') throw new Error('this spec runs against the CI job\'s own sshd on 127.0.0.1 only')
    if (!OUT) throw new Error('REMOTE_HELPER_OUT is not set')
    if (!IS_WIN) {
      // The session an older build left running: its tmux session, as the old code named it.
      const made = tmux('new-session', '-d', '-s', TMUX_NAME, 'sleep 1800')
      if (made.status !== 0) throw new Error(`tmux could not start the left-running session: ${made.stderr}`)
      expect(tmux('has-session', '-t', `=${TMUX_NAME}`).status).toBe(0)
    }
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-upgrade-'))
    seed(dataDir)
  })

  test.afterAll(async () => {
    test.setTimeout(60_000)
    await stop()
    if (!IS_WIN) tmux('kill-session', '-t', `=${TMUX_NAME}`)
    try { fs.writeFileSync(path.join(OUT, 'upgrade-migration-readings.json'), JSON.stringify({ ...readings, lines: mainLines.filter((l) => l.startsWith('[upgrade]')) }, null, 2)) } catch { /* best effort */ }
    try { if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* best effort */ }
    if (sshConfigAsFound !== undefined) {
      if (sshConfigAsFound) fs.writeFileSync(SSH_CONFIG, sshConfigAsFound)
      else fs.rmSync(SSH_CONFIG, { force: true })
    }
  })

  test('the notes, then the machines page: a row per machine, the left-running session, nothing reached before Install', async () => {
    test.setTimeout(180_000)
    const before = helperFolders()
    await start('first')
    await expect(page.locator('.ob-root')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.ob-root h2')).toContainText('What\'s new since', { timeout: 15_000 })
    await page.locator('.ob-root .cta').click()
    await expect(page.locator('[data-testid="machines-move-rows"]')).toBeVisible({ timeout: 15_000 })
    // The counts line, logged once at the config load (main's plan read).
    await expect.poll(() => mainLines.some((l) => l.startsWith('[upgrade] old configs:')), { message: 'no counts line', timeout: 15_000 }).toBe(true)
    const counts = mainLines.find((l) => l.startsWith('[upgrade] old configs:'))
    note('counts', counts ?? null)
    expect(counts, 'no counts line').toBe(`[upgrade] old configs: machines 2, configs 7, left-running ${IS_WIN ? 0 : 1}, left elsewhere 0, skipped entries 0, switch never saved; page due`)
    expect(await rowOf(target('127.0.0.1')).getAttribute('data-state')).toBe('needsHelper')
    expect(await rowOf(target('localhost')).getAttribute('data-state')).toBe('needsHelper')
    for (const c of [PLAIN, KEPT, BOXED, BOXED_CLI, BOXED_CMD, BOXED_FAIL]) await expect(rowOf(target('127.0.0.1')).locator('[data-testid="machines-move-configs"]')).toContainText(c.label)
    await expect(rowOf(target('localhost')).locator('[data-testid="machines-move-configs"]')).toHaveText(SKIP.label)
    if (!IS_WIN) await expect(page.locator(`[data-testid="machines-move-left-row"][data-session="${LEFT.id}"]`)).toHaveAttribute('data-state', 'underTmux')
    // Nothing reaches the machine before its Install.
    expect(helperFolders()).toEqual(before)
    note('page-rows', await page.locator('[data-testid="machines-move-row"]').evaluateAll((rs) => rs.map((r) => [(r as HTMLElement).dataset.target, (r as HTMLElement).dataset.state])))
  })

  test('End ends the session left under tmux (POSIX entries)', async () => {
    test.skip(IS_WIN, 'no tmux on a Windows machine')
    test.setTimeout(120_000)
    const left = page.locator(`[data-testid="machines-move-left-row"][data-session="${LEFT.id}"]`)
    await left.locator('[data-testid="machines-move-end"]').click()
    await expect(left).toHaveAttribute('data-state', 'ended', { timeout: 60_000 })
    expect(tmux('has-session', '-t', `=${TMUX_NAME}`).status, 'the tmux session is still there after End').not.toBe(0)
  })

  test('Install answers the consent and puts a real helper on the machine; Skip on the other; Continue ends the run', async () => {
    test.setTimeout(300_000)
    const before = helperFolders()
    const row = rowOf(target('127.0.0.1'))
    await row.locator('[data-testid="machines-move-install"]').click()
    const until = Date.now() + 240_000
    let asked = 0
    while (Date.now() < until) {
      const state = await row.getAttribute('data-state')
      if (state === 'added' || state === 'notReached') break
      const consent = row.locator('[data-testid="remote-consent-install"]')
      if (await consent.count()) {
        if (asked === 0) await expect(row.locator('[data-testid="remote-consent-text"]')).toHaveText(`Install helper on ${hosts.user}@127.0.0.1?`)
        asked++
        await consent.click()
      }
      await sleep(500)
    }
    note('install', { state: await row.getAttribute('data-state'), asked, reason: await row.locator('[data-testid="machines-move-reason"]').allInnerTexts() })
    expect(await row.getAttribute('data-state')).toBe('added')
    const now = helperFolders()
    expect(now.filter((d) => !before.includes(d)), 'no new helper folder on the machine after Install').toHaveLength(1)
    await rowOf(target('localhost')).locator('[data-testid="machines-move-skip"]').click()
    expect(await rowOf(target('localhost')).getAttribute('data-state')).toBe('skipped')
    await page.locator('[data-testid="machines-move-continue"]').click()
    // 2.1.3-beta.40: the Title bar statuses page follows the machines page (new since 2.1.2); its Continue ends the run.
    await page.locator('[data-testid="statuses-continue"]').click()
    await expect(page.locator('.ob-root')).toHaveCount(0, { timeout: 15_000 })
    await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 20_000 })
    const marks = mainLines.filter((l) => l.startsWith('[upgrade]'))
    note('upgrade-lines', marks)
  })

  test('after Continue: plain and Persistent tabs through the helper, the container config in the leg\'s container (or refused where the leg has none), the skipped machine\'s tab Needs helper', async () => {
    test.setTimeout(300_000)
    let from = mainLines.length
    const plain = await launchConfig(PLAIN.label)
    const plainLine = await routeLine(plain, from)
    note('plain', plainLine)
    expect(plainLine).toMatch(/through the session helper on /)
    from = mainLines.length
    const kept = await launchConfig(KEPT.label)
    const keptLine = await routeLine(kept, from)
    note('kept', keptLine)
    expect(keptLine).toMatch(/through the session helper on /)
    expect(keptLine).toContain(', kept until it is ended')
    from = mainLines.length
    const boxed = await launchConfig(BOXED.label)
    const boxedLine = await routeLine(boxed, from)
    note('boxed', boxedLine)
    if (BOX_IS_THERE) expect(boxedLine).toMatch(new RegExp(`: a Terminal only tab in container ${escape(BOX)} through the session helper on `))
    else {
      // A leg with no container (the Mac and Windows entries too): the route is still the helper's (the line above names the container), and the start then refuses in its own words.
      expect(boxedLine).toMatch(/: a Terminal only tab in container \S+ through the session helper on /)
      expect(await routeLine(boxed, from, 60_000, /: nothing started, because /)).toMatch(/: nothing started, because its machine's (container engine could not be run for it|engine has no container of that name)/)
    }
    // The Claude Code twin (the config as 2.1.2 saved it): the same route, and its own outcome. The leg's container is an
    // alpine one with no Claude Code in it, so the helper is placed, the program is not there, and the tab says so in words
    // that name the container and nothing about the machine's last Check.
    from = mainLines.length
    const boxedCli = await launchConfig(BOXED_CLI.label)
    const boxedCliLine = await routeLine(boxedCli, from)
    note('boxed-cli', boxedCliLine)
    // The machine's target is any text (the Windows entry's user name has a space in it), up to its short id in brackets.
    expect(boxedCliLine).toMatch(new RegExp(`: through the session helper on .+ \\(\\w+\\), in container ${escape(BOX)}, session `))
    const refusal = await routeLine(boxedCli, from, 60_000, /: nothing started, because /)
    note('boxed-cli-refusal', refusal)
    if (BOX_IS_THERE) expect(refusal).toMatch(/: nothing started, because its container has no Claude Code on the PATH of its login shell/)
    else expect(refusal).toMatch(/: nothing started, because its machine's (container engine could not be run for it|engine has no container of that name)/)
    expect(refusal).not.toMatch(/last Check/)
    // The container beside a command of its own (2.1.3-beta.39, lane CPC39): 2.1.2 ran the command on the machine and then the container step, and
    // so does the helper now, on every entry: the route is the helper's, the command runs first on the MACHINE as a step of its own, its exit
    // status 0 is what lets the tab into the container, and the container then answers as the other container tabs' do.
    from = mainLines.length
    const boxedCmd = await launchConfig(BOXED_CMD.label)
    const boxedCmdLine = await routeLine(boxedCmd, from)
    note('boxed-cmd', boxedCmdLine)
    expect(boxedCmdLine).toMatch(new RegExp(`: through the session helper on .+ \\(\\w+\\), in container ${escape(BOX)}, session .*, its post-connect command first, on the machine, as a step of its own`))
    expect(boxedCmdLine).not.toMatch(/the usual SSH path/)
    const cmdStepLine = await routeLine(boxedCmd, from, 90_000, /: its post-connect command ended on the machine with exit status 0(?!\d)/)
    note('boxed-cmd-step', cmdStepLine)
    const cmdRefusal = await routeLine(boxedCmd, from, 90_000, /: nothing started, because /)
    note('boxed-cmd-refusal', cmdRefusal)
    // The order the brief names: the command's end on the machine, then the container's own answer (its Claude Code is not in the leg's alpine container; a leg with no engine says so).
    expect(mainLines.indexOf(cmdStepLine), 'the step ends before the container answers').toBeLessThan(mainLines.indexOf(cmdRefusal))
    if (BOX_IS_THERE) expect(cmdRefusal).toMatch(/: nothing started, because its container has no Claude Code on the PATH of its login shell/)
    else expect(cmdRefusal).toMatch(/: nothing started, because its machine's (container engine could not be run for it|engine has no container of that name)/)
    expect(cmdRefusal).not.toMatch(/post-connect command/)
    console.log(`[upgrade-spec] boxed-cmd route: ${boxedCmdLine}\n[upgrade-spec] boxed-cmd step: ${cmdStepLine}\n[upgrade-spec] boxed-cmd refusal: ${cmdRefusal}`)
    // The same container beside a command that fails on the machine (exit 3): the container is never entered, whatever the leg has, and the
    // refusal names the command's own end, its status and that nothing was started in the container.
    from = mainLines.length
    const boxedFail = await launchConfig(BOXED_FAIL.label)
    const boxedFailLine = await routeLine(boxedFail, from)
    note('boxed-fail', boxedFailLine)
    expect(boxedFailLine).toMatch(new RegExp(`: through the session helper on .+ \\(\\w+\\), in container ${escape(BOX)}, session .*, its post-connect command first, on the machine, as a step of its own`))
    const failStepLine = await routeLine(boxedFail, from, 90_000, /: its post-connect command ended on the machine with exit status 3(?!\d)/)
    note('boxed-fail-step', failStepLine)
    const failRefusal = await routeLine(boxedFail, from, 90_000, /: nothing started, because /)
    note('boxed-fail-refusal', failRefusal)
    expect(failRefusal).toContain(`: nothing started, because its config's post-connect command ended with exit status 3 on the machine, so nothing was started in its container`)
    expect(mainLines.indexOf(failStepLine), 'the step ends before the refusal').toBeLessThan(mainLines.indexOf(failRefusal))
    await screenShows(boxedFail, /Command failed/)
    await sleep(2000)
    expect(mainLines.slice(from).filter((l) => /: a tab opens container /.test(l)), 'a failed command enters no container').toEqual([])
    console.log(`[upgrade-spec] boxed-fail route: ${boxedFailLine}\n[upgrade-spec] boxed-fail step: ${failStepLine}\n[upgrade-spec] boxed-fail refusal: ${failRefusal}`)
    from = mainLines.length
    const skipped = await launchConfig(SKIP.label)
    const skippedLine = await routeLine(skipped, from)
    note('skipped', skippedLine)
    expect(skippedLine).toContain(`${skipped}: nothing started, because its machine is not added on the Machines page`)
    await screenShows(skipped, /Needs helper: Install/)
  })

  test('a second start on the same folder: no page, no counts line', async () => {
    test.setTimeout(180_000)
    await stop()
    const from = mainLines.length
    await start('second')
    await expect(page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 30_000 })
    await sleep(3000)
    await expect(page.locator('[data-testid="machines-move-rows"]')).toHaveCount(0)
    await expect(page.locator('.ob-root')).toHaveCount(0)
    expect(mainLines.slice(from).filter((l) => l.startsWith('[upgrade] old configs:')), 'a counts line after the mark').toEqual([])
  })
})
