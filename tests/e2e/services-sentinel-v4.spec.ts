/**
 * 2.1.3-beta.36 (lane SVB), rebuilt for 2.1.3-beta.43 (#850, the approved
 * Services v2): the Services page, shot in the built app with its real
 * stylesheet: one card for each machine with everything that runs there. The
 * owner's asks behind it: "I was thikning in advanced mode perhaps yes but
 * obviously only when clciked so its not slamming stats int he background -
 * also would be good to sepaarte the main AICC app as well on this machine?"
 * and "IM really confused where do i see the app usage vs helper usage here?".
 * Each shot is asserted on what it must show before it is taken:
 *
 * - services-simple.png and services-simple-light.png (1600 by 1000): Simple,
 *   each machine's card with its one line (sessions, CPU, memory), read as the
 *   page opens; nothing of the figures stands open.
 * - services-advanced.png and services-advanced-light.png (1600 by 1000):
 *   Advanced, this computer's card open: the app's own read, REAL
 *   (getAppMetrics in this built app: the minute reading's and one more, or
 *   two 400 ms apart in the app's first minute), then the
 *   helper's and the sessions' (answered), each session with its sidebar
 *   colour (two tabs are restored from a seeded session list, and the held
 *   sessions the spec answers with name them by tab id), beside the services.
 * - services-in-titlebar.png (1600 by 1000): the title bar's AICC group and
 *   the panel under it, 8 px apart (measured), and at 1100 and 1500 px both
 *   views measured: nothing sideways, nothing off the window.
 * - services-short.png and services-short-end.png (1280 by 720): four added
 *   machines; the cards scroll under the head and fade at the foot while there
 *   is more below; at the end the fade is gone (and at 1100 px both views are
 *   measured again).
 * - services-helper-failed.png: the helper failed: This computer's card says
 *   failed with Start; the app's own figures stand, and the helper's and its
 *   sessions' are the last read of them, with that read's time. (There is no
 *   Off from 2.1.3-beta.44: the helper is always on.)
 * - services-this-week-dark.png and -light.png, statuses-slow-bar-dark.png and
 *   -light.png, services-slow-now-dark.png and -light.png (2.1.3-beta.40,
 *   lane STAT40; the week in one line, 2.1.3-beta.43): the title bar's Services
 *   part says Slow while a freeze is slow now (every build), and Services opens
 *   in Advanced at the week's line, focused. Stand-in figures (a week of two
 *   causes; a freeze of 24 s) answer the panel, as main answers them; the view
 *   the user chose is not saved by the press (the settings file is read back).
 * - services-slow-two-machines-dark.png (2.1.3-beta.43): the same press at 1280
 *   by 540 with two added machines whose cards arrive after the panel is shown:
 *   the line whole in the box, the fade off.
 * - services-note-with-reason-dark.png (2.1.3-beta.43): a refused Stop browser:
 *   the note and its reason under the head, meeting no control of it.
 * - statuses-lost-disconnected-, -reconnecting-, -not-reporting-, -long-names-,
 *   -two-machines- and -two-machines-folded- (dark and light, each at 1600 and at
 *   1280; 2.1.3-beta.40, lane STAT40): the lost-session part of the AICC group in
 *   every state it shows, on the PINNED bar: this spec's app starts as an upgrader (the seed
 *   writes lastSeenVersion, which the app reads as one), so every group is pinned and the
 *   capsule holds Services and Sentinel beside the lost part. The last test of the file shoots the
 *   same part on a FOLDED bar (every pin pressed off in the Statuses fly-out):
 *   statuses-lost-folded-bar-dark-1600.png, -light-1600.png, -dark-1280.png and -light-1280.png,
 *   with no pin pressed (asserted). A tab on another machine needs a real machine, which this
 *   job does not have; so the states are those a tab on this computer is in, said as
 *   main says them (a held link, then the retry words, with a terminal number no
 *   real terminal has reached) and a helper that stopped reporting. The last three
 *   are stand-in nodes: the real part, cloned into the real capsule, so the width is
 *   measured with the real stylesheet: one part with the longest names (the most a
 *   real part can be), the part twice (what the bar drew before it folded two
 *   machines into one, which it no longer can), and the folded "2 machines". In
 *   every one Services and Sentinel stay whole and inside the capsule (measured, at
 *   both sizes); in every one the app can draw, the state word and Reconnect do too.
 *
 * This computer's helper, its report and its read are answered as main
 * answers them (the session helper's service row in serviceHealth:get,
 * machines:status, serviceHealth:helpers and serviceHealth:machineUsage,
 * handled in the main process by this spec; the other service rows are the
 * app's own, as read when the spec starts), so the card is healthy with two
 * sessions and a known read; the real read over
 * a real helper's links is the remote preview's S1 (remote-app-machine.spec.ts,
 * on Linux, macOS and Windows app machines) and the remote device live check.
 * The app's read is the app's own, unanswered.
 *
 * The last test is not a shot (2.1.3-beta.40, lane QUITTIME40, issue 801): the user's own Close all with tabs that do not end. The e2e close ends
 * an app by a second quit (the user overriding their dialog), so no close here ran the path a user takes: Close all, the window hidden before the
 * sessions' wait, the force kill at the 5 s cap. A second app, whose two tabs ignore their exit keys, is closed by that path: the window is read as hidden
 * (isVisible false) at once and off the screen for the wait, and the time from the press to the process's end is printed (the user's quit time).
 *
 * The shots and services-sentinel-v4-readings.json go to SERVICES_E2E_OUT
 * (default test-results/services-sentinel-v4); each reading is printed as one
 * `[services-v4]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type AppClosed, type IsolatedApp } from './helpers/electron-app'
import { QUIT_OWN_PART_MAX_MS, watchClose } from './helpers/app-end'
import { USER_CLOSE_HANG_MS, armHideStamp, parseHideStamp, parseStampTimes, userCloseLine, userCloseProblems, userCloseReading } from './helpers/user-close'
import { readVisionRelaunches } from './helpers/vision-relaunch'

const OUT = process.env.SERVICES_E2E_OUT ?? path.resolve(__dirname, '../../test-results/services-sentinel-v4')
const MB = 1024 * 1024

/** The two tabs restored at the start, each on an identity colour, so the
 *  machine's read names the held sessions as the sidebar does (stand-in names). */
const TABS = [
  { id: 'services-e2e-1', label: 'App Dev', key: 'slate-blue' },
  { id: 'services-e2e-2', label: 'Docs', key: 'rose' },
] as const

/** The CLI's stand-in: answers a version check and, in a tab, says it is ready and waits. A stubborn one ignores its exit keys (a CLI that does not end at
 *  once: the user's Close all then waits the 5 s cap), draws a Claude Code screen with a turn running and two background tasks (QWARN40: the close dialog
 *  lists the tab as a row, which the test shoots), takes the dialog's Tell session (round 2: on its closing note it draws Claude Code idle with the same
 *  two background tasks, once, so the row reaches a wider state the test measures), writes a held-<pid> file beside itself once it runs in a tab and has
 *  drawn it (the proof, for the test that presses Close all, that a tab holds a CLI at that moment: run 50289043411 pressed it with the tabs' CLIs not yet
 *  started, and the app ended in 281 ms), and ends itself after two and a half minutes (round 2: the Close all test, 19.4 s in run 50324104476, now
 *  spends up to half a minute more on the dialog before it presses Close all; a stand-in gone by then would void that test's cap reading), or when its
 *  terminal closes. */
function standInScript(stubborn = false): string {
  return [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    'if (!process.stdin.isTTY) process.exit(0)',
    "process.stdout.write('Services stand-in: ready' + String.fromCharCode(13, 10))",
    stubborn
      ? "const rule = String.fromCharCode(0x2500).repeat(60); process.stdout.write(['', String.fromCharCode(0x273b) + ' Cogitating' + String.fromCharCode(0x2026) + ' (12s ' + String.fromCharCode(0xb7) + ' esc to interrupt)', '', rule, String.fromCharCode(0x276f) + String.fromCharCode(0xa0), rule, '  ? for shortcuts   2 background tasks', ''].join(String.fromCharCode(13, 10)))"
      : '',
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.setEncoding('utf8')",
    stubborn
      ? "require('fs').writeFileSync(require('path').join(__dirname, 'held-' + process.pid), ''); process.on('SIGINT', () => {}); let heard = ''; process.stdin.on('data', (c) => { if (heard === null) return; heard += c; if (!heard.includes('Closing soon')) { heard = heard.slice(-16); return } heard = null; const esc = String.fromCharCode(27); process.stdout.write(esc + '[2J' + esc + '[H' + ['', rule, String.fromCharCode(0x276f) + String.fromCharCode(0xa0), rule, '  ? for shortcuts   2 background tasks', ''].join(String.fromCharCode(13, 10))) }); setTimeout(() => process.exit(0), 150000)"
      : "process.stdin.on('data', (c) => { if (c.includes(String.fromCharCode(3))) process.exit(0) })",
    "process.stdin.on('end', () => process.exit(0))",
    'setInterval(() => {}, 1000)',
    '',
  ].join('\n')
}

/** QWARN40 round 2 (the check's MINOR 3), run in the page: whether a close dialog row keeps its state chip, its told mark, Tell and Go to tab
 *  whole, inside the row's border (the row hides what overflows), with the widths of its name and machine. Recheck 2 (NIT 5): at an update a row
 *  Keep running keeps draws the chip's kept mark (16 px), measured here too where the row has one. 2.1.3-beta.43 (#825): the machine is drawn
 *  whole or not at all (it wraps under the name, where its box cuts it off), so its width is the width that can be seen: 0 once it has wrapped. */
function measureCloseRow(row: Element): { row: number; name: number; machine: number; goto: number; kept: number; problems: string[] } {
  const r = row.getBoundingClientRect()
  const part = (id: string): HTMLElement | null => row.querySelector(`[data-testid="keep-running-row-${id}"]`)
  const width = (id: string): number => Math.round((part(id)?.getBoundingClientRect().width ?? -1) * 10) / 10
  const problems: string[] = []
  const machine = part('machine')
  const wrapped = !!machine && machine.getBoundingClientRect().top >= machine.parentElement!.getBoundingClientRect().bottom - 0.5
  if (machine && !wrapped && (machine.scrollWidth > machine.clientWidth + 1 || machine.getBoundingClientRect().right > machine.parentElement!.getBoundingClientRect().right + 0.5)) problems.push('the machine is drawn cut')
  if (!part('goto')) problems.push('no Go to tab')
  for (const id of ['state', 'kept', 'told', 'tell', 'goto']) {
    const el = part(id)
    if (!el) continue
    const b = el.getBoundingClientRect()
    if (b.right > r.right - 1 + 0.5) problems.push(`${id} ends at ${b.right.toFixed(1)}, past the row's inner edge ${(r.right - 1).toFixed(1)}`)
    if (b.width < 1) problems.push(`${id} has no width`)
    if (el.scrollWidth > el.clientWidth + 1) problems.push(`${id} is cut: ${el.scrollWidth} of ${el.clientWidth}`)
  }
  return { row: Math.round(r.width * 10) / 10, name: width('name'), machine: wrapped ? 0 : width('machine'), goto: width('goto'), kept: width('kept'), problems }
}

/** QWARN40 round 2, run in the page: the widest row. A copy of the real row (the same stylesheet and inline styles) given its widest words (Not
 *  told, idle + 12 background tasks, Tell session, a long session name and a 23-character machine name) and the width a scroll bar leaves (the
 *  list scrolls past 4 rows; styles.css draws the bar 6 px wide), put in the same list (keep-running-row-probe) to be measured there. Recheck 2
 *  (NIT 5): and the kept mark an update's row Keep running keeps draws (the dialog is in Close the app here, whose rows have none, so the copy
 *  is given the mark as the row draws it: 16 px, shrink 0, between the machine and the state chip), the widest a row gets.
 *  Self-contained: the page gets this function's source alone. removeWidestCopy takes it out. */
function addWidestCopy(row: Element): void {
  const copy = row.cloneNode(true) as HTMLElement
  copy.setAttribute('data-testid', 'keep-running-row-probe')
  copy.removeAttribute('data-session-id')
  copy.style.flex = 'none'
  copy.style.width = `${row.getBoundingClientRect().width - 6}px`
  const part = (id: string): HTMLElement | null => copy.querySelector(`[data-testid="keep-running-row-${id}"]`)
  const say = (id: string, text: string): void => { const el = part(id); if (el) el.textContent = text }
  say('name', 'Release notes and changelog')
  say('machine', 'build-server-eu-west-01')
  say('state', 'idle + 12 background tasks')
  say('tell', 'Tell session')
  let told = part('told')
  if (!told) {
    told = document.createElement('span')
    told.className = 'inline-flex items-center shrink-0 text-[10.5px] font-semibold'
    told.setAttribute('data-testid', 'keep-running-row-told')
    part('tell')?.before(told)
  }
  told.textContent = 'Not told'
  told.style.gap = '3px'
  told.style.color = 'var(--status-danger)'
  if (!part('kept')) {
    const kept = document.createElement('span')
    kept.className = 'shrink-0 grid place-items-center rounded-full'
    kept.setAttribute('data-testid', 'keep-running-row-kept')
    kept.style.width = '16px'
    kept.style.height = '16px'
    part('state')?.before(kept)
  }
  row.parentElement?.append(copy)
}

function removeWidestCopy(row: Element): void {
  row.parentElement?.querySelector('[data-testid="keep-running-row-probe"]')?.remove()
}

/** Writes the stand-in into `dir` behind npm's cmd shim; answers the folder to put first on PATH. */
function installStandIn(dir: string, stubborn = false): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), standInScript(stubborn))
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
  return dir
}

/** The two tabs to restore, as the session list the app saved. */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const sessions = TABS.map((t) => ({ id: t.id, label: t.label, workingDirectory: work, color: '', identityColorKey: t.key, sessionType: 'local', provider: 'claude' }))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TABS[0].id, savedAt: Date.now() }, null, 2))
}

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[services-v4] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'services-sentinel-v4-readings.json'), JSON.stringify(readings, null, 2))
}

const page = (): Page => {
  if (!ctx) throw new Error('the app did not start')
  return ctx.page
}
const panel = (): Locator => page().locator('[data-testid="services-panel"]')
const pill = (): Locator => page().locator('[data-conductor-pill]').first()

/** The window on the primary display at this size, shown, so it is laid out
 *  and drawn. The runner's screen can be smaller than the size asked (run
 *  48847597876: the window held at about 1024 by 728), so the page is also
 *  laid out at that size where Playwright can set it; what was drawn is
 *  recorded, and the shots are named by what was asked. */
async function size(width: number, height: number): Promise<void> {
  const app = ctx!.app
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page())
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  let emulated = true
  try { await page().setViewportSize({ width, height }) } catch { emulated = false }
  await page().waitForTimeout(600)
  const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  record(`size-${width}x${height}`, { asked: { width, height }, workArea: { width: area.width, height: area.height }, emulated, drawn })
}

/** Answer these channels in the main process as main answers them. A read's
 *  time (`at`) is when it is answered, and `late` holds a channel's answer
 *  back that many ms: a real machine read takes 400 ms or more (two reads
 *  400 ms apart), so the block is open, with its lines, well before the
 *  figures arrive. */
async function answer(answers: Record<string, unknown>, late: Record<string, number> = {}): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }, a) => {
    for (const [channel, value] of Object.entries(a.answers)) {
      ipcMain.removeHandler(channel)
      const wait = a.late[channel] ?? 0
      ipcMain.handle(channel, async () => {
        if (wait > 0) await new Promise<void>((resolve) => { setTimeout(resolve, wait) })
        return value && typeof value === 'object' && 'at' in value ? { ...value, at: Date.now() } : value
      })
    }
  }, { answers, late })
}

/** What a read of This computer takes in a real app (the helper's two reads, 400 ms apart, and a little). */
const READ_TAKES_MS = 500

/** Send this event to the window as main sends it. */
async function send(channel: string, payload: unknown): Promise<void> {
  await ctx!.app.evaluate(({ BrowserWindow }, a) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send(a.channel, a.payload)
  }, { channel, payload })
}

type Rows = { services: Array<{ id: string; state: string }> }
const readRows = (): Promise<Rows> => page().evaluate(() => (window as never as { electronAPI: { serviceHealth: { get: () => Promise<unknown> } } }).electronAPI.serviceHealth.get()) as Promise<Rows>

/** The app's own service rows, as it reads them once they have settled, with
 *  the session helper's row in this state: that row decides This computer's
 *  card. They answer every read of the open page (it reads serviceHealth:get
 *  once a second, so it gets these same rows each time), and the helper's row
 *  keeps this state in every update main sends after it (main sends only when
 *  something seen outside the page flips); one is sent at once. */
async function serviceRows(helper: 'listening' | 'crashed'): Promise<void> {
  await expect.poll(async () => (await readRows()).services.filter((r) => r.id !== 'helper' && (r.state === 'starting' || r.state === 'restarting')).map((r) => r.id), { timeout: 45_000 }).toEqual([])
  const snap = await readRows()
  const rows = { ...snap, services: snap.services.map((r) => (r.id === 'helper' ? { ...r, state: helper } : r)) }
  await answer({ 'serviceHealth:get': rows })
  await ctx!.app.evaluate(({ BrowserWindow }, state) => {
    const g = globalThis as unknown as { svcHelperState?: string; svcExtra?: Record<string, unknown> }
    g.svcHelperState = state
    for (const w of BrowserWindow.getAllWindows()) {
      const wc = w.webContents as unknown as { send: (channel: string, ...args: unknown[]) => void; svcKept?: boolean }
      if (wc.svcKept) continue
      const sendOn = wc.send.bind(wc)
      wc.send = (channel: string, ...args: unknown[]) => {
        const p = args[0] as { services?: Array<{ id: string }> } | undefined
        if (channel === 'serviceHealth:update' && p && Array.isArray(p.services)) {
          // svcExtra: the fields a test stands in for (a freeze list, a week), kept in what main sends next.
          args[0] = { ...p, ...(g.svcExtra ?? {}), services: p.services.map((r) => (r.id === 'helper' ? { ...r, state: g.svcHelperState } : r)) }
        }
        sendOn(channel, ...args)
      }
      wc.svcKept = true
    }
  }, helper)
  await send('serviceHealth:update', rows)
}

/** The pointer off the panel, so a shot shows no hover. */
const away = (): Promise<void> => page().mouse.move(2, 2)

const SID_1 = 'pt' + 'a'.repeat(30)
const SID_2 = 'pt' + 'b'.repeat(30)

function status(state: 'ready' | 'failed'): Record<string, unknown> {
  const now = Date.now()
  return {
    id: 'this-computer',
    name: 'This computer',
    helper: { state, version: '0.4.0' },
    sessions: state === 'failed' ? [] : [
      { id: SID_1, kind: 'plain', label: 'App Dev', startedAt: now - 3_600_000, attached: true, tabOpen: true, tabId: TABS[0].id },
      { id: SID_2, kind: 'plain', label: 'Docs', startedAt: now - 1_800_000, attached: true, tabOpen: true, tabId: TABS[1].id },
    ],
  }
}

function helpers(): Record<string, unknown> {
  const now = Date.now()
  return {
    capturedAt: now,
    since: now - 86_400_000,
    machines: [{
      id: 'this-computer', holders: 2, answered: 2, older: 0, held: 2, cpu: 30, mem: 76 * MB, up: 3600, started: now - 3_600_000,
      errors: 0, version: [0, 4, 0], readAt: now - 1000, history: { cpu: [], mem: [] }, linkedAt: now - 3_600_000, lostAt: null,
      stoppedReporting: false,
    }],
  }
}

/** Added machines with a helper's figures, as main holds them: their cards stand beside This computer's, and below it past
 *  the second, so the cards are taller than the box a short window leaves. */
function addedMachines(n: number): { state: Record<string, unknown>; helpers: Record<string, unknown> } {
  const now = Date.now()
  const base = helpers() as { machines: Array<Record<string, unknown>> }
  const added = [['e2e-build-box', 'Build box'], ['e2e-lab-box', 'Lab box'], ['e2e-shop-box', 'Shop box'], ['e2e-data-box', 'Data box']].slice(0, n)
  return {
    state: {
      ...NO_MACHINES,
      machines: added.map(([did, name]) => ({
        did, kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, label: name, name, hostName: name, target: 'dev@host:22',
        checked: true, lastCheck: { at: now - 60_000, ok: true }, helperVersion: '0.4.0', inUse: 0,
      })),
    },
    helpers: { ...base, machines: [...base.machines, ...added.map(([id]) => ({ ...base.machines[0], id }))] },
  }
}
const NO_MACHINES = { available: true, bundled: { ok: false, why: 'not in this test' }, machines: [], candidates: [] }

const MACHINE_READ = {
  machine: 'this-computer', at: 1, helper: { cpu: 30, mem: 76 * MB },
  sessions: [{ session: SID_1, cpu: 640, mem: 1229 * MB }, { session: SID_2, cpu: 20, mem: 210 * MB }],
}

/** The sessions an added machine's helper reports as held (helpers() says two): main lists a line for each link it has
 *  there, so its read answers a line for each, with figures. The app has no tab there, so they are unnamed. */
const ADDED_SESSIONS = [{ session: 'pt' + 'c'.repeat(30), cpu: 20, mem: 40 * MB }, { session: 'pt' + 'd'.repeat(30), cpu: 10, mem: 36 * MB }]

/** A machine's read as main answers it, each machine its own: This computer's is MACHINE_READ; an added machine's is a
 *  helper's figures and its two sessions. Held back as long as a real read takes. `localAt`: the time This computer's
 *  read says it was made, else the time it answers. */
async function machineReads(localAt?: number): Promise<void> {
  await ctx!.app.evaluate(({ ipcMain }, a) => {
    ipcMain.removeHandler('serviceHealth:machineUsage')
    ipcMain.handle('serviceHealth:machineUsage', async (_e, key: string) => {
      await new Promise<void>((resolve) => { setTimeout(resolve, a.wait) })
      const read = key === 'this-computer' ? a.local : { machine: key, helper: a.local.helper, sessions: a.added }
      return { ...read, at: key === 'this-computer' && a.localAt !== null ? a.localAt : Date.now() }
    })
  }, { wait: READ_TAKES_MS, local: MACHINE_READ, added: ADDED_SESSIONS, localAt: localAt ?? null })
}

test.describe('The Services overlay\'s usage reads, beside mockup v4 (beta.36 lane SVB)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({
      seedExtra: seed,
      env: (dataDir) => {
        const bin = installStandIn(path.join(dataDir, 'stand-in'))
        return { PATH: [bin, process.env.PATH ?? ''].join(path.delimiter) }
      },
    })
    // The two tabs are restored (the boot's own question), so the sidebar has
    // sessions to name and colour the machine's read by.
    const resume = page().getByRole('dialog', { name: /Resume sessions/i })
    await expect(resume).toBeVisible({ timeout: 30_000 })
    await resume.getByRole('button', { name: 'Resume' }).click()
    await page().locator('[data-testid="panel-tab-running"]').click()
    await expect(page().locator('.session-card')).toHaveCount(TABS.length, { timeout: 45_000 })
    await answer({ 'machines:status': status('ready'), 'serviceHealth:helpers': helpers() })
    await machineReads()
    await serviceRows('listening')
    await size(1600, 1000)
  })

  /** The two restored tabs make the app hold the first quit behind its close dialog; the close's second quit ends it by the app's own teardown (issue 801).
   *  Before, Playwright's single quit was held for the close's whole 5 s and the tree kill ended the app, with no 'App quitting...' in its log. The
   *  line after it shows the quit's own steps ran: killAllPty comes after the file threads' end and the config flush in the synchronous teardown. */
  function holdToAGracefulClose(closed: AppClosed | undefined): void {
    if (!closed) return
    expect(['first quit', 'second quit'], `the close ended the app by the tree kill: ${JSON.stringify(closed.quit)}`).toContain(closed.quit.how)
    expect(closed.log.fromQuit, 'app.log has an App quitting... line').toBe(true)
    expect(closed.log.lines.join('\n'), 'the teardown reached the PTYs, after the file threads and the config flush').toMatch(/Killing all PTYs \(\d+ active/)
  }

  // The last test closes this app itself (and leaves none here), so a run that failed before it still closes it here.
  test.afterAll(async () => {
    holdToAGracefulClose(await closeIsolatedApp(ctx))
  })

  test('Simple: a card for each machine, its line read as the page opens and nothing of its figures standing open', async () => {
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(panel()).toHaveAttribute('data-view', 'simple')
    const card = panel().locator('[data-helper="this-computer"]')
    await expect(card).toHaveCount(1, { timeout: 15_000 })
    await expect(panel().locator('[data-helper]')).toHaveCount(1)
    // The line's figures are the app's read (real) with the helper's and the sessions' (answered), read as the page opens.
    await expect(card.locator('[data-stats] [data-part="sessions"]')).toHaveText('2 sessions')
    await expect(card.locator('[data-stats] [data-part="mem"]')).toHaveText(/\d/, { timeout: 15_000 })
    await expect(card.locator('[data-stats] [data-part="cpu"]')).toHaveText(/^\d+\.\d% CPU$/)
    await expect(panel().locator('[data-testid="services-counts"]')).toHaveText(/^\d+ services?, 1 machine, 2 sessions$/)
    // Nothing of its figures stands open, and no press opens anything: the card is the head alone.
    await expect(panel().locator('.svc-use:visible')).toHaveCount(0)
    await expect(panel().locator('.svc-exp')).toHaveCount(0)
    await expect(panel().locator('[data-testid="svc-main-scroll"]')).toHaveCount(1)
    await away()
    await page().waitForTimeout(500)
    await panel().screenshot({ path: path.join(OUT, 'services-simple.png') })
    await theme('light')
    await panel().screenshot({ path: path.join(OUT, 'services-simple-light.png') })
    await theme('dark')
    record('simple', { line: await card.locator('[data-stats]').innerText() })
  })

  test('Advanced: this computer\'s card stands open with what the app, its helper and its sessions use, each named', async () => {
    await panel().locator('[data-testid="services-view-advanced"]').click()
    await expect(panel()).toHaveAttribute('data-view', 'advanced')
    // #849: no event log on the page; what the services say is the app log's.
    await expect(panel().locator('[data-testid="services-log"]')).toHaveCount(0)
    await expect(panel().locator('.svc-exp')).toHaveCount(0)
    const use = panel().locator('[data-testid="svc-helper-this-computer-usage"]')
    await expect(use).toBeVisible({ timeout: 15_000 })
    await expect(use).not.toHaveAttribute('data-reading', '', { timeout: 10_000 })
    await expect(use.locator('[data-testid="svc-helper-this-computer-usage-time"]')).toHaveText(/^\d\d:\d\d:\d\d$/)
    for (const part of ['total', 'main', 'window']) await expect(use.locator(`[data-testid="svc-helper-this-computer-usage-app-${part}"] [data-cell="mem"]`)).toHaveText(/\d/)
    const rows = await use.locator('.svc-use-r').evaluateAll((els) => els.map((e) => Array.from(e.children).map((c) => (c.textContent ?? '').trim())))
    // The app's own figures are real; the helper's and the sessions' are answered, so their numbers are held.
    expect(rows.map((r) => r[0])).toEqual(['AICC app', 'main', 'window', 'GPU', 'Helper', 'Sessions', 'App Dev', 'Docs'])
    expect(rows.slice(4)).toEqual([['Helper', '0.3%', '76 MB'], ['Sessions', '6.6%', '1.4 GB'], ['App Dev', '6.4%', '1.2 GB'], ['Docs', '0.2%', '210 MB']])
    // Each session has its sidebar colour (its row carries --own: an identity colour, not the muted grey a session with no tab gets), and the two differ.
    await expect(use.locator('.svc-use-r[style*="--own"]')).toHaveCount(2)
    const dots = await use.locator('.svc-use-dot').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))
    expect(dots).toHaveLength(2)
    expect(dots[0]).not.toBe(dots[1])
    record('machine-usage-dots', { dots })
    // The card's blocks and its services' tray are drawn from the same two mixtures, inside the card's own surface.
    const look = await page().evaluate(() => {
      const of = (sel: string) => { const c = getComputedStyle(document.querySelector(sel)!); return [c.backgroundColor, c.borderTopColor] }
      return { block: of('[data-testid="svc-helper-this-computer-usage-app"]'), tray: of('[data-testid="services-rows"]') }
    })
    record('card-blocks', look)
    expect(look.block).toEqual(look.tray)
    await away()
    await page().waitForTimeout(500)
    await panel().screenshot({ path: path.join(OUT, 'services-advanced.png') })
    await theme('light')
    await panel().screenshot({ path: path.join(OUT, 'services-advanced-light.png') })
    await theme('dark')
    record('advanced', rows)
  })

  /** What the page draws at this size: the panel inside the window, nothing running sideways in it, every card inside it. */
  async function layout(): Promise<{ window: number; panel: number; cards: number; problems: string[] }> {
    return page().evaluate(() => {
      const panelEl = document.querySelector('[data-testid="services-panel"]') as HTMLElement
      const scroll = document.querySelector('[data-testid="svc-main-scroll"]') as HTMLElement
      const p = panelEl.getBoundingClientRect()
      const problems: string[] = []
      if (p.left < -0.5 || p.right > window.innerWidth + 0.5 || p.top < -0.5 || p.bottom > window.innerHeight + 0.5) problems.push('the panel is outside the window')
      if (panelEl.scrollWidth > panelEl.clientWidth + 1) problems.push('the panel scrolls sideways')
      if (scroll.scrollWidth > scroll.clientWidth + 1) problems.push('the cards scroll sideways')
      const cards = Array.from(panelEl.querySelectorAll<HTMLElement>('.svc-card'))
      for (const card of cards) {
        const r = card.getBoundingClientRect()
        if (r.left < p.left - 0.5 || r.right > p.right + 0.5) problems.push(`${card.dataset.helper} is outside the panel`)
        if (card.scrollWidth > card.clientWidth + 1) problems.push(`${card.dataset.helper} is cut`)
      }
      return { window: window.innerWidth, panel: Math.round(p.width), cards: cards.length, problems }
    })
  }
  /** Both views at this size, each measured. */
  async function bothViews(name: string, width: number, height: number): Promise<void> {
    await size(width, height)
    for (const view of ['simple', 'advanced'] as const) {
      await panel().locator(`[data-testid="services-view-${view}"]`).click()
      await expect(panel()).toHaveAttribute('data-view', view)
      await page().waitForTimeout(500)
      const drawn = await layout()
      record(`layout-${name}-${view}-${width}`, drawn)
      expect(drawn.problems, `${name}: ${view} at ${width}`).toEqual([])
      // Simple is one column; Advanced is this computer's two columns alone, or three with any other machine.
      expect(drawn.panel, `${name}: ${view} at ${width}`).toBe(view === 'simple' ? 380 : name === 'one' ? 681 : 1012)
    }
  }

  test('The panel stands 8 px under the title bar\'s AICC group, and at 1100 and 1500 px nothing runs sideways or off the window', async () => {
    const group = page().locator('[data-testid="status-group-aicc"]')
    const g = await group.boundingBox()
    const p = await panel().boundingBox()
    if (!g || !p) throw new Error('the group or the panel is not drawn')
    const gap = p.y - (g.y + g.height)
    record('under-group', { group: g, panel: { x: p.x, y: p.y, width: p.width, height: p.height }, gap })
    expect(gap).toBeGreaterThan(7.5)
    expect(gap).toBeLessThan(8.5)
    await away()
    await page().waitForTimeout(300)
    const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const left = Math.max(0, Math.min(g.x, p.x) - 12)
    const right = Math.min(drawn.width, Math.max(g.x + g.width, p.x + p.width) + 12)
    const bottom = Math.min(drawn.height, p.y + p.height + 12)
    await page().screenshot({ path: path.join(OUT, 'services-in-titlebar.png'), clip: { x: left, y: 0, width: right - left, height: bottom } })
    await bothViews('one', 1100, 720)
    await bothViews('one', 1500, 1000)
    await size(1600, 1000)
  })

  test('A short window with four machines added: the cards scroll under the head, fading while more is below; nothing sideways', async () => {
    await shut()
    const added = addedMachines(4)
    await answer({ 'machines:status': status('ready'), 'serviceHealth:helpers': added.helpers, 'machines:remote:state': added.state })
    await size(1280, 720)
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    // The view the last test left is the one the panel opens in.
    await expect(panel()).toHaveAttribute('data-view', 'advanced')
    await expect(panel().locator('[data-helper]')).toHaveCount(5, { timeout: 15_000 })
    const sc = panel().locator('[data-testid="svc-main-scroll"]')
    const measure = () => sc.evaluate((el) => ({ top: el.scrollTop, client: el.clientHeight, height: el.scrollHeight, more: el.hasAttribute('data-more') }))
    await expect.poll(async () => (await measure()).more, { timeout: 5_000 }).toBe(true)
    const first = await measure()
    expect(first.height).toBeGreaterThan(first.client)
    // The panel itself does not scroll: its head stays.
    expect(await panel().evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
    await away()
    await panel().screenshot({ path: path.join(OUT, 'services-short.png') })
    // Scrolled to the end at each look: cards that are still growing leave the list off the end one scroll found.
    await expect.poll(async () => {
      await sc.evaluate((el) => { el.scrollTop = el.scrollHeight })
      return (await measure()).more
    }, { timeout: 5_000 }).toBe(false)
    await away()
    await page().waitForTimeout(300)
    await panel().screenshot({ path: path.join(OUT, 'services-short-end.png') })
    record('short', { first, end: await measure() })
    await bothViews('five', 1100, 720)
    await shut()
    await answer({ 'serviceHealth:helpers': helpers(), 'machines:remote:state': NO_MACHINES })
    await size(1600, 1000)
  })

  test('The helper failed: This computer\'s card says failed with Start, the app\'s own figures stand, and the helper\'s are the last read, with its time', async () => {
    test.setTimeout(60_000)
    await shut()
    const card = panel().locator('[data-helper="this-computer"]')
    const cardBlock = (part: string) => card.locator(`[data-testid="svc-helper-this-computer-usage-${part}"]`)
    // The last read of this computer before its helper fails, made an hour ago so its time is its own on the card. It is
    // drawn once the card shows that time.
    const readAt = Date.now() - 3_600_000
    const readTime = await page().evaluate((ms) => {
      const d = new Date(ms)
      return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
    }, readAt)
    await machineReads(readAt)
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(cardBlock('time')).toHaveText(readTime, { timeout: 15_000 })
    await shut()
    await machineReads()
    await answer({ 'machines:status': status('failed'), 'serviceHealth:helpers': { ...helpers(), machines: [] } })
    await serviceRows('crashed')
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(card.locator('.svc-top > .svc-st')).toHaveAttribute('aria-label', 'failed', { timeout: 25_000 })
    await expect(card.locator('[data-testid="services-card-action-this-computer"]')).toHaveText('Start')
    await expect(card.locator('[data-testid="svc-helper-this-computer-usage-app-total"] [data-cell="mem"]')).toHaveText(/\d/, { timeout: 15_000 })
    // A card that needs the user keeps what was last read of it, with that read's time (servicesModel.ts machineAway): the
    // helper's figures and a line for each of its two sessions.
    await expect(cardBlock('helper').locator('[data-cell]')).toHaveText(['0.3%', '76 MB'])
    await expect(cardBlock('sessions').locator('[data-cell]')).toHaveText(['6.6%', '1.4 GB', '6.4%', '1.2 GB', '0.2%', '210 MB'])
    await expect(cardBlock('sessions').locator('[data-session]')).toHaveCount(2)
    await expect(cardBlock('time')).toHaveText(readTime)
    await away()
    await page().waitForTimeout(500)
    await panel().screenshot({ path: path.join(OUT, 'services-helper-failed.png') })
    // Simple says it too, and the view is left as the user had chosen it before these tests.
    await panel().locator('[data-testid="services-view-simple"]').click()
    await expect(panel()).toHaveAttribute('data-view', 'simple')
    await expect(card.locator('.svc-top > .svc-st')).toHaveAttribute('aria-label', 'failed')
    record('helper-failed', { state: 'failed' })
    await answer({ 'machines:status': status('ready'), 'serviceHealth:helpers': helpers() })
    await serviceRows('listening')
  })

  // 2.1.3-beta.40 (lane STAT40): Slow, and where a press of it goes. Dark first, then the same state in the
  // light theme (the stylesheet's tokens flip; the attribute is the one the app stamps on the document).
  async function theme(t: 'dark' | 'light'): Promise<void> {
    await page().evaluate((v) => { document.documentElement.dataset.theme = v }, t)
    await away()
    await page().waitForTimeout(500)
  }
  async function shut(): Promise<void> {
    if (await panel().count() === 0) return
    await pill().click()
    await expect(panel()).toHaveCount(0, { timeout: 10_000 })
  }
  /** The rows main sends, with a week and a freeze list, as the snapshot carries them. Main sends the rows
   *  again whenever a figure moves, so the same fields are kept in each push after this one (svcExtra,
   *  read by the wrapper serviceRows set up), and a press minutes later still finds the part saying Slow. */
  async function slowRows(extra: Record<string, unknown> | null): Promise<void> {
    await ctx!.app.evaluate((_e, x) => { (globalThis as unknown as { svcExtra?: unknown }).svcExtra = x ?? undefined }, extra)
    if (extra === null) return
    const snap = await readRows()
    const rows = { ...snap, services: snap.services.map((r) => (r.id === 'helper' ? { ...r, state: 'listening' } : r)), ...extra }
    await answer({ 'serviceHealth:get': rows })
    await send('serviceHealth:update', rows)
  }
  const bar = (): Locator => page().locator('[data-testid="status-group-aicc"]')
  const WEEK = [
    { cause: 'readFileSync of settings.json', times: 4, ms: 61_000, isNew: true as const },
    { cause: 'Not tracked', times: 2, ms: 8_000 },
  ]

  test('Slow with a week of causes: a press opens Services in Advanced at the week line, and keeps the view', async () => {
    test.setTimeout(60_000)
    await shut()
    await answer({ 'machines:status': status('ready') })
    const at = Date.now() - 3 * 60_000 - 24_000
    await slowRows({ freezes: [{ at, ms: 24_000, kind: 'main', report: 'froze 24 s' }], week: WEEK, weekTotal: { times: 6, ms: 69_000 } })
    await expect(pill().locator('.cap-word[data-on]')).toHaveText('Slow', { timeout: 15_000 })
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(panel()).toHaveAttribute('data-view', 'advanced')
    const week = panel().locator('[data-testid="services-week"]')
    await expect(week).toBeVisible({ timeout: 15_000 })
    await expect(week).toBeInViewport()
    await expect(week).toBeFocused()
    await expect(week).toContainText('1m 9s')
    // The press chose no view for the user: the saved settings (read back from the file, after the
    // save has had its time) hold no Advanced.
    await page().waitForTimeout(1500)
    const file = path.join(ctx!.dataDir, 'resources', 'CONFIG', 'settings.json')
    const saved = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf-8')) as { servicesView?: string }) : {}
    record('this-week', { view: 'advanced', savedView: saved.servicesView ?? null })
    expect(saved.servicesView).not.toBe('advanced')
    await away()
    await page().waitForTimeout(500)
    await panel().screenshot({ path: path.join(OUT, 'services-this-week-dark.png') })
    await theme('light')
    await panel().screenshot({ path: path.join(OUT, 'services-this-week-light.png') })
    await theme('dark')
  })

  test('Slow now, a freeze of 24 s: the part says Slow on every build, and a press opens Services at the week line', async () => {
    test.setTimeout(60_000)
    await shut()
    const now = Date.now()
    const freezes = [{ at: now - 3 * 60_000 - 24_000, ms: 24_000, kind: 'main', report: 'froze 24 s' }]
    await slowRows({ freezes, weekTotal: { times: 1, ms: 24_000 } })
    await expect(pill().locator('.cap-word[data-on]')).toHaveText('Slow', { timeout: 15_000 })
    await expect(pill()).toHaveAttribute('title', 'Services: slow')
    await away()
    await page().waitForTimeout(500)
    await bar().screenshot({ path: path.join(OUT, 'statuses-slow-bar-dark.png') })
    await theme('light')
    await bar().screenshot({ path: path.join(OUT, 'statuses-slow-bar-light.png') })
    await theme('dark')
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(panel()).toHaveAttribute('data-view', 'advanced')
    const line = panel().locator('[data-testid="services-week"]')
    await expect(line).toBeVisible({ timeout: 15_000 })
    await expect(line).toBeInViewport()
    await expect(line).toBeFocused()
    await expect(line).toContainText('24s')
    record('slow-now', { view: 'advanced', line: await line.innerText() })
    await away()
    await page().waitForTimeout(500)
    await panel().screenshot({ path: path.join(OUT, 'services-slow-now-dark.png') })
    await theme('light')
    await panel().screenshot({ path: path.join(OUT, 'services-slow-now-light.png') })
    await theme('dark')
    await slowRows(null)
  })

  // 2.1.3-beta.43 (#850): the cards arrive after the panel is shown, each answer held back 20 ms, and the line
  // still ends whole in the box.
  test('Slow with two added machines at 1280 by 540: once the cards are drawn the week line stands whole in the box, the fade off, and focused', async () => {
    test.setTimeout(60_000)
    await shut()
    await size(1280, 540)
    const two = addedMachines(2)
    await answer(
      { 'machines:status': status('ready'), 'serviceHealth:helpers': two.helpers, 'machines:remote:state': two.state },
      { 'machines:status': 20, 'serviceHealth:helpers': 20, 'machines:remote:state': 20 },
    )
    const now = Date.now()
    const freezes = [{ at: now - 3 * 60_000 - 24_000, ms: 24_000, kind: 'main', report: 'froze 24 s' }]
    await slowRows({ freezes, weekTotal: { times: 1, ms: 24_000 } })
    await expect(pill().locator('.cap-word[data-on]')).toHaveText('Slow', { timeout: 15_000 })
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(panel().locator('[data-helper]')).toHaveCount(3, { timeout: 15_000 })
    const line = panel().locator('[data-testid="services-week"]')
    const where = () => page().evaluate(() => {
      const sc = document.querySelector('[data-testid="svc-main-scroll"]')!
      const box = sc.getBoundingClientRect()
      const wk = document.querySelector('[data-testid="services-week"]')!.getBoundingClientRect()
      return { inside: wk.top >= box.top - 0.5 && wk.bottom <= box.bottom + 0.5, fade: sc.hasAttribute('data-more') }
    })
    // The cards are taller than the box, so there was something to scroll.
    expect(await panel().locator('[data-testid="svc-main-scroll"]').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await expect.poll(where, { timeout: 5_000 }).toEqual({ inside: true, fade: false })
    // And it stays so once the rows have finished unfolding.
    await page().waitForTimeout(600)
    expect(await where()).toEqual({ inside: true, fade: false })
    await expect(line).toBeFocused()
    record('slow-two-machines', await where())
    await away()
    await panel().screenshot({ path: path.join(OUT, 'services-slow-two-machines-dark.png') })
    await answer({ 'serviceHealth:helpers': helpers(), 'machines:remote:state': NO_MACHINES })
    await slowRows(null)
    await shut()
    await size(1600, 1000)
  })

  test('A note with a reason stands under the head, over the content: it meets no control of the head, which stays pressable', async () => {
    test.setTimeout(60_000)
    await shut()
    await ctx!.app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('vision:stop')
      ipcMain.handle('vision:stop', async () => { throw new Error('The browser did not close in the time allowed') })
    })
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    // Simple shows a service's row only when it needs the user (#850), so the MCP server's menu is reached in Advanced.
    await panel().locator('[data-testid="services-view-advanced"]').click()
    await expect(panel()).toHaveAttribute('data-view', 'advanced')
    await panel().locator('[data-service-id="mcp"] .svc-dots').click()
    await page().getByRole('menuitem', { name: 'Stop browser' }).click()
    const note = panel().locator('[data-testid="services-note"]')
    await expect(note).toContainText('The browser did not close', { timeout: 10_000 })
    // The note has eased into its place (220 ms).
    await page().waitForTimeout(400)
    const seen = await page().evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect()
      const note = box('[data-testid="services-note"]')
      const head = box('.svc-head')
      const controls = ['.svc-switch', '[data-testid="services-open-logs"]', '[data-testid="services-panel-menu"]'].map((sel) => {
        const c = box(sel)
        const at = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)
        return { sel, meets: !(note.right <= c.left || note.left >= c.right || note.bottom <= c.top || note.top >= c.bottom), onTop: !!at?.closest(sel) }
      })
      return { belowHead: note.top >= head.bottom, atRight: Math.abs(head.right - note.right) <= 1, controls }
    })
    record('note-with-reason', seen)
    expect(seen.belowHead).toBe(true)
    expect(seen.atRight).toBe(true)
    for (const c of seen.controls) expect(c, c.sel).toEqual({ sel: c.sel, meets: false, onTop: true })
    await panel().screenshot({ path: path.join(OUT, 'services-note-with-reason-dark.png') })
    // The view is left as the user had chosen it before this test.
    await panel().locator('[data-testid="services-view-simple"]').click()
    await expect(panel()).toHaveAttribute('data-view', 'simple')
    await shut()
  })

  // 2.1.3-beta.40 (lane STAT40): the lost-session part. A terminal number no real terminal reaches, so the
  // words below are the tab's own as far as the window can tell (an earlier terminal's word never overrides
  // a later one's), and the part is cleared at the end.
  const STAND_IN_TERMINAL = 9001
  const part = (): Locator => bar().locator('[data-testid="status-out-machine"]')
  const heldLink = (id: string, link: 'up' | 'none'): Promise<void> => send('pty:heldLink', { sessionId: id, terminal: STAND_IN_TERMINAL, link })
  const retry = (word: 'retrying' | 'back' | 'gaveup', id: string = TABS[0].id): Promise<void> => send('pty:linkRetry', { sessionId: id, terminal: STAND_IN_TERMINAL, word })
  /** The helper's report as main holds it when it has stopped answering: sessions held, none answering, reports seen earlier and none now. */
  function silentHelpers(): Record<string, unknown> {
    const h = helpers() as { machines: Array<Record<string, unknown>> }
    return { ...h, machines: [{ ...h.machines[0], answered: 0, readAt: Date.now() - 600_000, stoppedReporting: true }] }
  }
  /** Where every part of the capsule is, from its own right edge, and whether it draws all it has (nothing cut by the capsule or its own box). */
  async function fits(): Promise<{ cap: number; items: Array<{ id: string; fromRight: number; whole: boolean }> }> {
    return page().evaluate(() => {
      const cap = document.querySelector('[data-testid="status-group-aicc"]') as HTMLElement
      const c = cap.getBoundingClientRect()
      // Whole: it has width, shows all it holds, and lies inside the part that holds it (a part that gives way
      // clips what it holds with overflow hidden, which the capsule's own edge would not show).
      const one = (id: string, el: Element | null) => {
        if (!el) return { id, fromRight: Number.NaN, whole: false }
        const r = el.getBoundingClientRect()
        const e = el as HTMLElement
        const p = el.closest('.cap-lost')?.getBoundingClientRect() ?? c
        const inside = r.right <= p.right + 0.5 && r.left >= p.left - 0.5
        return { id, fromRight: Math.round((c.right - r.right) * 10) / 10, whole: r.width > 0 && e.scrollWidth <= e.clientWidth + 1 && inside }
      }
      const shown = (sel: string): Element[] => Array.from(cap.querySelectorAll(sel)).filter((el) => (el as HTMLElement).offsetParent !== null)
      const items = [one('services', cap.querySelector('[data-conductor-pill]')), one('sentinel', cap.querySelector('[data-testid="sentinel-cap"]'))]
      shown('[data-testid="status-out-machine-state"]').forEach((el, i) => items.push(one(`state-${i}`, el)))
      shown('[data-testid="status-out-reconnect"]').forEach((el, i) => items.push(one(`reconnect-${i}`, el)))
      return { cap: Math.round(c.width), items }
    })
  }
  /** One state, dark and light, at 1600 and at 1280: the capsule shot, and the measure that nothing in it is cut.
   *  `only` names the parts that must be whole where the state is not one the app draws (two unfolded machines:
   *  the lost parts give way there, ellipsis first and then the word, so only Services and Sentinel are held);
   *  `reconnects` is how many Reconnect buttons the state draws (Unreachable draws one). */
  async function lostShots(name: string, reconnects: number, only?: readonly string[]): Promise<void> {
    for (const width of [1600, 1280]) {
      await size(width, width === 1600 ? 1000 : 720)
      await away()
      await page().waitForTimeout(400)
      const f = await fits()
      record(`lost-${name}-${width}`, f)
      // A measure of nothing is no measure: the part drawn, its state word and its Reconnect are in what was read.
      if (!only) {
        expect(f.items.filter((i) => i.id.startsWith('state-')), `${name} at ${width}: a state word was measured`).toHaveLength(1)
        expect(f.items.filter((i) => i.id.startsWith('reconnect-')), `${name} at ${width}: the Reconnect buttons measured`).toHaveLength(reconnects)
      }
      for (const it of f.items.filter((i) => !only || only.includes(i.id))) {
        expect(Number.isFinite(it.fromRight), `${name} at ${width}: ${it.id} is in the capsule`).toBe(true)
        expect(it.fromRight, `${name} at ${width}: ${it.id} is not pushed out of the capsule`).toBeGreaterThanOrEqual(-0.5)
        expect(it.whole, `${name} at ${width}: ${it.id} is whole`).toBe(true)
      }
      for (const t of ['dark', 'light'] as const) {
        await theme(t)
        await bar().screenshot({ path: path.join(OUT, `statuses-lost-${name}-${t}-${width}.png`) })
      }
      await theme('dark')
    }
  }

  test('The lost-session part, in each state it shows, dark and light at 1600 and 1280, with Services and Sentinel whole beside it', async () => {
    test.setTimeout(90_000)
    await shut()
    await answer({ 'machines:status': status('ready'), 'serviceHealth:helpers': helpers() })
    await slowRows(null)
    // The helper's row is listening (asked again: the failed-helper test puts it down), so This computer's card is healthy.
    await serviceRows('listening')
    // Nothing lost: nothing said, and a held tab on a machine that is well is not news.
    await expect(part()).toHaveCount(0)
    await heldLink(TABS[0].id, 'up')
    await page().waitForTimeout(500)
    await expect(part()).toHaveCount(0)

    // Gave up: This computer says Disconnected (the word its own status line uses), with the session and Reconnect.
    await retry('gaveup')
    await expect(part()).toBeVisible({ timeout: 15_000 })
    await expect(part().locator('[data-testid="status-out-machine-name"]')).toHaveText('This computer')
    await expect(part().locator('[data-testid="status-out-machine-state"]')).toHaveText('Disconnected')
    await expect(bar().locator('[data-testid="status-out-session-name"]')).toHaveText(TABS[0].label)
    await expect(bar().locator('[data-testid="status-out-reconnect"]')).toHaveAttribute('aria-label', 'Reconnect This computer')
    await lostShots('disconnected', 1)

    // On its way back: Reconnecting, and no button to press.
    await retry('retrying')
    await expect(part().locator('[data-testid="status-out-machine-state"]')).toHaveText('Reconnecting')
    await expect(bar().locator('[data-testid="status-out-reconnect"]')).toHaveCount(0)
    await lostShots('reconnecting', 0)

    // Back: gone.
    await retry('back')
    await expect(part()).toHaveCount(0)

    // The helper stopped reporting: Not reporting, with its session and no Reconnect. The cards are read
    // again when Services opens and when it shuts, so open it once.
    await answer({ 'serviceHealth:helpers': silentHelpers() })
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(part().locator('[data-testid="status-out-machine-state"]')).toHaveText('Not reporting', { timeout: 30_000 })
    await shut()
    await expect(part().locator('[data-testid="status-out-machine-state"]')).toHaveText('Not reporting')
    await expect(bar().locator('[data-testid="status-out-reconnect"]')).toHaveCount(0)
    await lostShots('not-reporting', 0)
    await answer({ 'serviceHealth:helpers': helpers() })
    await pill().click()
    await expect(panel()).toHaveAttribute('data-open', 'true', { timeout: 10_000 })
    await expect(part()).toHaveCount(0, { timeout: 30_000 })
    await shut()

    // The worst the bar was given before it folded: two machines, each with a long machine name and a long session
    // name, then the one part the app folds them into. Stand-in nodes, cloned from the real part and put in the
    // real capsule (the real part is the first of the two, or is hidden for the fold); React puts nothing there,
    // and they are taken out again.
    await retry('gaveup')
    await expect(part()).toBeVisible({ timeout: 15_000 })
    const stand = async (what: 'long' | 'two' | 'folded'): Promise<void> => {
      await page().evaluate((mode) => {
        const cap = document.querySelector('[data-testid="status-group-aicc"]') as HTMLElement
        const machine = cap.querySelector('[data-testid="status-out-machine"]') as HTMLElement
        const session = cap.querySelector('[data-testid="status-out-session"]') as HTMLElement
        const pill = cap.querySelector('[data-conductor-pill]') as HTMLElement
        cap.querySelectorAll('[data-stand-in]').forEach((n) => n.remove())
        const make = (name: string, word: string, sess: string, mark: boolean): void => {
          const m = machine.cloneNode(true) as HTMLElement
          const s = session.cloneNode(true) as HTMLElement
          // The real part may be hidden for this stand-in; its clone is not.
          m.style.display = ''; s.style.display = ''
          m.setAttribute('data-stand-in', ''); s.setAttribute('data-stand-in', '')
          m.querySelector('[data-testid="status-out-machine-name"]')!.textContent = name
          m.querySelector('[data-testid="status-out-machine-state"]')!.textContent = word
          if (!mark) m.querySelector('[data-testid="status-out-machine-mark"]')?.remove()
          s.querySelector('[data-testid="status-out-session-name"]')!.textContent = sess
          cap.insertBefore(m, pill); cap.insertBefore(s, pill)
        }
        const real = [machine, session]
        if (mode === 'two') {
          real.forEach((n) => { n.style.display = '' })
          make('build-server-with-a-long-name', 'Unreachable', 'a session with a very long name indeed', true)
        } else if (mode === 'long') {
          real.forEach((n) => { n.style.display = 'none' })
          make('build-server-with-a-very-long-machine-name-indeed', 'Unreachable', 'a session with a very long name indeed, longer than the bar', true)
        } else {
          real.forEach((n) => { n.style.display = 'none' })
          make('2 machines', 'Unreachable', '3 sessions', false)
        }
      }, what)
      await page().waitForTimeout(300)
    }
    for (const what of ['long', 'two', 'folded'] as const) {
      await stand(what)
      await lostShots(what === 'long' ? 'long-names' : what === 'two' ? 'two-machines' : 'two-machines-folded', 1, what === 'two' ? ['services', 'sentinel'] : undefined)
    }
    await page().evaluate(() => {
      document.querySelectorAll('[data-stand-in]').forEach((n) => n.remove())
      document.querySelectorAll('[data-testid="status-out-machine"], [data-testid="status-out-session"]').forEach((n) => { (n as HTMLElement).style.display = '' })
    })

    // Clean up: the tab says back, the held tab is let go, Services is as it was.
    await retry('back')
    await heldLink(TABS[0].id, 'none')
    await expect(part()).toHaveCount(0)
    await size(1600, 1000)
    record('lost-session-part', { states: ['disconnected', 'reconnecting', 'not-reporting', 'long-names', 'two-machines', 'two-machines-folded'], sizes: [1600, 1280] })
  })

  // 2.1.3-beta.40 (lane STAT40, third review round): the lost-session part on a FOLDED bar, the approved screen's main
  // state. The shots above are of the pinned bar (an upgrader's: the seed reads as one). Here every pin is pressed off in the
  // Statuses fly-out, as a user folds the bar (no pin is pressed: asserted), and the lost part is drawn in the app's group,
  // the Statuses button beside it. The bar is pinned again at the end.
  test('The lost-session part on a FOLDED bar (every pin off), dark and light at 1600 and 1280', async () => {
    test.setTimeout(90_000)
    await shut()
    await answer({ 'machines:status': status('ready'), 'serviceHealth:helpers': helpers() })
    await slowRows(null)
    await serviceRows('listening')
    await size(1600, 1000)
    const statusButton = page().locator('[data-testid="status-button"]')
    const flyout = page().locator('[data-testid="status-flyout"]')
    const pinned = flyout.locator('[data-testid^="status-pin-"][aria-pressed="true"]')
    const unpinned = flyout.locator('[data-testid^="status-pin-"][aria-pressed="false"]')
    const openFlyout = async (): Promise<void> => {
      if ((await statusButton.getAttribute('aria-expanded')) !== 'true') await statusButton.click()
      await expect(flyout).toBeVisible({ timeout: 10_000 })
    }
    // Fold the bar: each group's pin pressed off (the count is re-read after each press).
    await openFlyout()
    for (let i = 0; i < 6 && (await pinned.count()) > 0; i++) await pinned.first().click()
    await expect(pinned).toHaveCount(0)
    await page().keyboard.press('Escape')
    await expect(flyout).toHaveCount(0, { timeout: 10_000 })

    // Nothing lost: a held tab on a machine that is well is not news. Whether the app's group is shut here is read, not
    // asserted: a check that could not run in the runner's own Sentinel is news, and holds it out.
    await heldLink(TABS[0].id, 'up')
    await page().waitForTimeout(500)
    await expect(part()).toHaveCount(0)
    record('lost-folded-bar-before', { groupShut: await bar().evaluate((el) => el.hasAttribute('data-gone')) })

    // Gave up: the lost part slides the app's group out, with its session and Reconnect.
    await retry('gaveup')
    await expect(part()).toBeVisible({ timeout: 15_000 })
    await expect(bar()).not.toHaveAttribute('data-gone', /.*/, { timeout: 10_000 })
    await expect(part().locator('[data-testid="status-out-machine-state"]')).toHaveText('Disconnected')
    await expect(bar().locator('[data-testid="status-out-reconnect"]')).toBeVisible()
    // What else is out beside it is what the app's own Services and Sentinel have to say in this run (a check that could not
    // run in the runner's Sentinel is news, and slides it out): read, not asserted. The folded Services and Sentinel parts
    // with nothing to say are the title-bar statuses spec's, which answers them.
    record('lost-folded-bar-inside', await page().evaluate(() => ({
      servicesFolded: document.querySelector('[data-testid="status-group-aicc"] [data-conductor-pill]')?.hasAttribute('data-gone') ?? null,
      sentinelFolded: document.querySelector('[data-testid="status-group-aicc"] [data-testid="sentinel-cap"]')?.hasAttribute('data-gone') ?? null,
    })))
    for (const width of [1600, 1280]) {
      await size(width, width === 1600 ? 1000 : 720)
      await away()
      await page().waitForTimeout(400)
      // The capsule holds the part and its button, inside the window (measured), and the Statuses button is beside it.
      const box = await bar().boundingBox()
      expect(box, `folded bar at ${width}: the capsule is drawn`).not.toBeNull()
      expect(box!.x + box!.width, `folded bar at ${width}: the capsule is inside the window`).toBeLessThanOrEqual(width)
      await expect(statusButton).toBeVisible()
      record(`lost-folded-bar-${width}`, { capsule: { width: Math.round(box!.width) } })
      for (const t of ['dark', 'light'] as const) {
        await theme(t)
        await bar().screenshot({ path: path.join(OUT, `statuses-lost-folded-bar-${t}-${width}.png`) })
      }
      await theme('dark')
    }

    // Back: the app's group folds again, and the bar is pinned as the rest of the spec expects it.
    await retry('back')
    await heldLink(TABS[0].id, 'none')
    await expect(part()).toHaveCount(0)
    await size(1600, 1000)
    await openFlyout()
    for (let i = 0; i < 6 && (await unpinned.count()) > 0; i++) await unpinned.first().click()
    await expect(unpinned).toHaveCount(0)
    await page().keyboard.press('Escape')
    await expect(flyout).toHaveCount(0, { timeout: 10_000 })
    record('lost-session-folded-bar', { sizes: [1600, 1280], themes: ['dark', 'light'] })

    // The spec's end, a minute or so after the launch (2.1.3-beta.40, lane SNAPEND40): the app starts its vision browser at launch and, while it does not
    // answer on its debug port, ends it and starts another every 30 s ("Browser gone on port 9322 - auto-relaunching"). Chrome answers only from a home that
    // holds AppData\Local and AppData\Roaming, which the isolated home does (HOME_FOLDERS, helpers/isolated-env.ts); a later Chrome that needs another
    // folder is red here on the first run, not as a worker teardown timeout in about one run in eight. In this test, not a test of its own: the Snap job's
    // minutes count the spec's tests (snap-e2e-job.test.ts).
    const relaunches = readVisionRelaunches(ctx!.dataDir)
    expect(relaunches, 'the app wrote no log to read').not.toBeNull()
    expect(relaunches, 'the vision browser was ended and started again').toEqual([])
  })
  // The user's Close all, in the built app (2.1.3-beta.40, lane QUITTIME40, issue 801). Every close above ended its app by the e2e's own second quit,
  // which is the user overriding their dialog, so none ran what a user's Close all runs: the window hidden before the up-to-5 s wait for the sessions
  // (close-sessions.ts), then the force kill at the cap. Two tabs that ignore their exit keys make that wait the full 5 s, as 10 of 16 quits in the
  // installed app's own logs were. The window must be hidden at once (a hook in main reads isVisible at the hide) and off the screen for the wait, and the
  // time from the press to the process's end is the user's quit time with this code: it is printed. The first app is closed first, by the e2e quit (its
  // graceful close is held to account here), so two apps do not share the machine's ports. That close judges the app's own part, from App quitting...
  // to its last log line (the close's 5 s): its first quit is held by the test's own design, so those 2.5 s are not the app's, and Chromium's own
  // shutdown after the app's part has 20 s and is printed (issue 808).
  // What is judged is the press to the app's 'quit' event (7 s: the 5 s cap, the teardown, the will-quit wait for terminals the quit killed), and that the
  // window is not shown again; the process's end after it is Chromium's own shutdown, printed, and a problem only when it has not come in 20 s (issue 808).
  //
  // QWARN40 (issue 809): the tabs' stand-in draws a Claude Code screen with a turn running and two background tasks, so the dialog lists the tab as a
  // row (state, Tell session, Go to tab) before Close all is pressed: shot as close-dialog-working-row.png. Nothing waits on the row and nothing is
  // typed to answer for the user: Close all goes on at once, and no stand-in is left running when the app has ended (the cap's kill ended it).
  // Round 2 (the check's MINOR 3): Tell session is pressed on the row; the stand-in takes the note and draws idle with its two tasks, so the row
  // reaches a wider state (Told, Tell again, idle + 2 background tasks), measured and shot as close-dialog-told-row.png. Then a copy of the row
  // with its widest words (Not told, idle + 12 background tasks, Tell session, a long machine name) at the width a scroll bar leaves is measured
  // and shot as close-dialog-widest-row.png: in both, Go to tab (and the chip, the told mark and Tell) stay whole inside the row.
  test('Close all with a tab that does not end: the window goes off the screen at once and the app\'s quit event comes at the 5 s cap', async () => {
    test.setTimeout(120_000)
    const first = await closeIsolatedApp(ctx, { endWaitMs: USER_CLOSE_HANG_MS })
    holdToAGracefulClose(first)
    if (first) {
      expect(first.log.ownPartMs, 'the app\'s own part was read from its log').toEqual(expect.any(Number))
      expect(first.log.ownPartMs!, `the app's own part of its quit (App quitting... to its last log line) took ${first.log.ownPartMs} ms`).toBeLessThanOrEqual(QUIT_OWN_PART_MAX_MS)
    }
    ctx = undefined
    const second = await launchIsolatedApp({
      seedExtra: seed,
      env: (dataDir) => {
        const bin = installStandIn(path.join(dataDir, 'stand-in'), true)
        return { PATH: [bin, process.env.PATH ?? ''].join(path.delimiter) }
      },
    })
    try {
      const p = second.page
      const resume = p.getByRole('dialog', { name: /Resume sessions/i })
      await expect(resume).toBeVisible({ timeout: 30_000 })
      await resume.getByRole('button', { name: 'Resume' }).click()
      await p.locator('[data-testid="panel-tab-running"]').click()
      await expect(p.locator('.session-card')).toHaveCount(TABS.length, { timeout: 45_000 })
      // A tab that does not end is a CLI that is running: the cards are there before the tabs' CLIs are (run 50289043411 pressed Close all 2.7 s
      // after the launch, with none started, and the app ended in 281 ms). One stand-in running is enough; how many ran is printed.
      const standInDir = path.join(second.dataDir, 'stand-in')
      const held = (): number => fs.readdirSync(standInDir).filter((name) => name.startsWith('held-')).length
      await expect.poll(held, { message: 'a tab runs the stand-in that ignores its exit keys', timeout: 45_000, intervals: [250, 500, 1000] }).toBeGreaterThan(0)
      console.log(`[quit-time] tabs holding a CLI that ignores its exit keys when Close all is pressed: ${held()} of ${TABS.length}`)
      // Shown, so that hiding it is an event (a window that was never shown has nothing to hide).
      await second.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.show() })
      const stampFile = path.join(second.dataDir, 'hide-stamp.json')
      expect(await second.app.evaluate(armHideStamp, stampFile), 'the hook that reads the window\'s hide is armed').toBe('armed')
      // The user's X on the window: the app asks the page, which opens Close the app (tabs are open).
      await second.app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0]?.close(), 0) })
      await expect(p.getByTestId('close-dialog')).toBeVisible({ timeout: 15_000 })
      // The tab that works is a row: its state, Tell session and Go to tab. Read at the dialog's open and every 3 s after, so it may come a moment late.
      const rows = p.getByTestId('keep-running-row')
      await expect(rows.first(), 'the dialog lists a tab that works as a row').toBeVisible({ timeout: 20_000 })
      await expect(rows.first().getByTestId('keep-running-row-state')).toHaveText('working')
      await expect(rows.first().getByTestId('keep-running-row-tell')).toHaveText('Tell session')
      await expect(rows.first().getByTestId('keep-running-row-goto')).toHaveText('Go to tab')
      record('close-dialog-rows', { rows: await rows.count(), states: await rows.getByTestId('keep-running-row-state').allTextContents() })
      await p.waitForTimeout(400)
      await p.screenshot({ path: path.join(OUT, 'close-dialog-working-row.png') })
      const row = rows.first()
      const workingRow = await row.evaluate(measureCloseRow)
      record('close-dialog-working-row', workingRow)
      expect(workingRow.problems, 'the working row keeps its parts whole').toEqual([])
      // Tell session: Told (or Not told, if the session refused it) comes back within a few seconds; nothing else happens.
      await row.getByTestId('keep-running-row-tell').click()
      const toldMark = row.getByTestId('keep-running-row-told')
      await expect(toldMark, 'Tell session answers Told or Not told').toBeVisible({ timeout: 15_000 })
      const toldSaid = (await toldMark.textContent()) ?? ''
      let idleWithTasks = false
      if (toldSaid === 'Told') {
        await expect(row.getByTestId('keep-running-row-tell')).toHaveText('Tell again')
        // The stand-in's redraw, read at the dialog's next read (every 3 s). Recorded, not required: the widest copy below is the layout's proof.
        idleWithTasks = await row.getByTestId('keep-running-row-state').filter({ hasText: 'idle + 2 background tasks' }).waitFor({ timeout: 12_000 }).then(() => true, () => false)
      }
      await p.waitForTimeout(300)
      const toldRow = await row.evaluate(measureCloseRow)
      record('close-dialog-told-row', { told: toldSaid, state: await row.getByTestId('keep-running-row-state').textContent(), idleWithTasks, ...toldRow })
      console.log(`[close-dialog] told row: ${toldSaid}, idle with tasks ${idleWithTasks}, ${JSON.stringify(toldRow)}`)
      expect(toldRow.problems, 'the told row keeps its parts whole').toEqual([])
      await p.screenshot({ path: path.join(OUT, 'close-dialog-told-row.png') })
      await row.evaluate(addWidestCopy)
      const widest = await p.getByTestId('keep-running-row-probe').evaluate(measureCloseRow)
      record('close-dialog-widest-row', widest)
      console.log(`[close-dialog] widest row: ${JSON.stringify(widest)}`)
      await p.waitForTimeout(200)
      await p.screenshot({ path: path.join(OUT, 'close-dialog-widest-row.png') })
      await row.evaluate(removeWidestCopy)
      expect(widest.problems, 'the widest row keeps Go to tab, Tell, the told mark, the kept mark and the chip whole').toEqual([])
      expect(widest.kept, `the kept mark keeps its 16 px in the widest row: ${JSON.stringify(widest)}`).toBeGreaterThanOrEqual(15.5)
      // The order the row gives way in: the machine first, whole, then the name below 96 px (a name under 96 px with a machine still drawn is wrong).
      expect(widest.name >= 95.5 || widest.machine <= 1, `the machine gives way before the name goes below 96 px: ${JSON.stringify(widest)}`).toBe(true)
      const heldPids = fs.readdirSync(standInDir).filter((name) => name.startsWith('held-')).map((name) => Number(name.slice('held-'.length))).filter((n) => Number.isInteger(n) && n > 0)
      const child = second.app.process()
      const end: { at: number | null } = { at: null }
      child.once('exit', () => { end.at = Date.now() })
      const watch = watchClose(child)
      const pressedAt = Date.now()
      await p.getByTestId('close-dialog-discard').click()
      await watch.wait(USER_CLOSE_HANG_MS)
      const stamp = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, 'utf8') : null
      const reading = userCloseReading({ pressedAt, hide: parseHideStamp(stamp), exitAt: end.at, ...parseStampTimes(stamp) })
      console.log(userCloseLine(reading))
      record('user-close-all', reading)
      expect(userCloseProblems(reading), userCloseLine(reading)).toEqual([])
      // What still ran at the cap was stopped: none of the stand-ins that held a CLI is left (the cap's kill ends the tab's whole terminal).
      const running = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
      await expect.poll(() => heldPids.filter(running), { message: 'no stand-in is left running once the app has ended', timeout: 10_000, intervals: [250, 500, 1000] }).toEqual([])
      record('close-all-stand-ins', { held: heldPids.length, left: heldPids.filter(running).length })
    } finally {
      await closeIsolatedApp(second)
    }
  })
})
