/**
 * 2.1.3-beta.32, lane L19: a tab's notice is its toast, a lip
 * out of the top-left corner of its status line, and it takes no room. The
 * owner, 8 Dec 2026: "I dont like the way you have done these notifications
 * moving the statusline up - notifications are good but the way you show
 * them should be a toast coming out of the top left of the status bar and
 * should look more blended with the app". Approved as the "Notices and
 * dialogs" mockup v1 (canvas 08b4724ed85379c60447085e).
 *
 * jsdom lays nothing out (tests/unit/renderer/tab-toast.test.tsx pins the
 * structure and the stylesheet's rules), so this measures it here, in the
 * built app with its real stylesheet, on the REAL toast (components/
 * TabToast.tsx) raised by real notices (recheck MAJOR 1):
 *
 * - Two Claude Code tabs are restored from a seeded session list, each on a
 *   stand-in for the CLI first on the app's PATH (as window-motion.spec.ts
 *   does), so the column App draws is the real one: the tab's terminal, the
 *   toast's anchor, the status line (STRIP_CLASS) and the command row.
 * - The old in-flow bar (PasteHint at b8abe4691, the first row of the command
 *   bar) is put into that real command bar first, and must move the strip
 *   and shorten the terminal, so a pass can never come from a measurement
 *   that cannot fail. It is taken out again before the toast is raised.
 * - An info toast: a right-click into the terminal with an empty clipboard
 *   pastes nothing, and the terminal says so ("Nothing to paste", "no text
 *   copied"), through the right-click's paste or its menu's Paste. The
 *   terminal, the strip and the command row are measured before it, while it
 *   is up and after it went (its own 5 s): none of them moves.
 * - A broadcast one tab missed (#880): the first tab's stand-in draws
 *   Claude Code's ready, empty prompt box, the second's draws none. The
 *   broadcast is pressed in the first, a page is opened and closed, and both
 *   tabs' toasts are read.
 * - A canvas decision not delivered: the app's decision record is seeded
 *   with a review for the second tab, which the app's start reads back as
 *   not delivered ("app restarted"). It keeps that reason once the tab's new
 *   run starts: spawnPty's kill ends no session of this run
 *   (canvas/decision-inbox.ts sessionEnded). Shown, that tab's toast says
 *   "Review 1 not delivered" with "app restarted", Send again and More, and
 *   its needs-you icon beats. Its column is measured against the first tab's.
 * - Motion off: the same info toast is in place at once, no rise.
 * - Nobody signed in there (2.1.3-beta.42, MACP41 stage 9): a third tab, on
 *   another machine, is restored (the host name resolves nowhere, and main has
 *   no added machine for it, so nothing is run). Main's answers for the
 *   machine list and for a picture press are stand-ins: a Mac nobody is signed
 *   into, and the outcome `signed-out`. The real Alt+V raises the real notice
 *   with its button, Open Machines, and pressing it shows the real Machines
 *   page with that Mac's bar at Setup and the Image paste row lit once. Shot
 *   dark and light: the notice, and the page it opens.
 *
 * Disconnected cannot be raised by a real notice here: it needs a terminal
 * held by the session helper that is lost twice within a minute, which this
 * runner has no helper for. Its shot is drawn by a probe from the classes the
 * toast draws with, over the app (terminalview-held-terminal-lost.test.tsx
 * draws its giver through the real toast).
 *
 * Each measurement is printed as one `[tab-toast]` line and kept in
 * tab-toast-readings.json; the shots tab-toast-info.png, tab-toast-review.png,
 * tab-toast-disconnected.png, tab-toast-signed-out.png,
 * tab-toast-signed-out-light.png, tab-toast-machines-page.png and
 * tab-toast-machines-page-light.png go to TAB_TOAST_E2E_OUT (default
 * test-results/tab-toast). A native pane (a WebContentsView) is not in the
 * page's DOM or its shots, so what it is told is pinned where it is decided
 * (tests/unit/renderer/webview-pane-toast-band.test.tsx).
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { STRIP_CLASS } from '../../src/renderer/components/session-strip-layout'

const OUT = process.env.TAB_TOAST_E2E_OUT ?? path.resolve(__dirname, '../../test-results/tab-toast')
/** The toast's rise and fall, and some to spare. */
const SETTLE_MS = 400
const TAB_1 = 'toast-e2e-1'
const TAB_2 = 'toast-e2e-2'
/** A tab on another machine (a Mac whose name resolves nowhere). */
const TAB_3 = 'toast-e2e-3'
/** The broadcast button. */
const CAST = 'cbtoastcast'
const MAC_HOST = 'mac-studio.invalid'
const MAC_DID = 'e'.repeat(32)
/** The sentence main gives the outcome `signed-out` (shared/clipboard-paste.ts PASTE_NOTES). */
const SIGNED_OUT_NOTE = 'Image paste needs this account signed in on that machine\'s own screen.'
/** What main answers to machines:remote:state: one Mac nobody is signed into (and that sleeps when idle). */
const macState = (): Record<string, unknown> => ({
  available: true,
  bundled: { ok: true, version: '0.4.1', files: [] },
  candidates: [],
  machines: [{
    did: MAC_DID, kind: 'macos', os: 'macOS 27.2', arch: 'arm64', reachable: true, label: 'mac-studio', name: 'mac-studio', target: `dev@${MAC_HOST}:22`, checked: true,
    lastCheck: { at: Date.now(), ok: true }, hostName: 'mac-studio', customName: false, helperVersion: '0.4.1', inUse: 0,
    setup: { system: 'mac', desktop: 'missing', sleep: 'missing', sleepSeconds: 600 },
  }],
})
/** The seeded decision: review R1 of a canvas, for the second tab. */
const CANVAS = 'toaste2ecanvas'
const REVIEW_LINE = `Review R1 · 2 notes · canvas ${CANVAS}`

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[tab-toast] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'tab-toast-readings.json'), JSON.stringify(readings, null, 2))
}

// ── The stand-in for the CLI ────────────────────────────────────────────────

function standInScript(): string {
  return [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    // A check the app runs through pipes (not a tab): answer nothing.
    'if (!process.stdin.isTTY) process.exit(0)',
    // Claude Code's ready prompt box with what was typed into it; in the folder that misses, no box.
    "const box = !process.cwd().endsWith('work-miss')",
    "const crlf = String.fromCharCode(13, 10), rule = () => String.fromCharCode(0x2500).repeat(process.stdout.columns || 80)",
    "let draft = ''",
    "const draw = () => process.stdout.write(String.fromCharCode(27) + '[2J' + String.fromCharCode(27) + '[H' + 'Tab toast stand-in: ready' + crlf + (box ? rule() + crlf + String.fromCharCode(0x276f) + ' ' + draft + crlf + rule() + crlf + '  ? for shortcuts' + crlf : ''))",
    'draw()',
    "process.stdout.on('resize', draw)",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', (c) => { if (c.includes(String.fromCharCode(3))) process.exit(0); for (const ch of c.replace(new RegExp(String.fromCharCode(27) + '\\\\[[0-9;]*~', 'g'), '')) draft = ch === String.fromCharCode(13) ? '' : ch < ' ' ? draft : draft + ch; draw() })",
    "process.stdin.on('end', () => process.exit(0))",
    'setInterval(() => {}, 60000)',
    '',
  ].join('\n')
}

/** Writes the stand-in into `dir` behind npm's cmd shim; answers the folder
 *  to put first on PATH. */
function installStandIn(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), standInScript())
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
  return dir
}

/** Two Claude Code tabs to restore, the first one shown, and the decision
 *  record holding one review for the second (main/index.ts reads it back at
 *  its start: canvas/decision-inbox.ts load, ended, `app-restarted`). */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const missing = path.join(dataDir, 'work-miss')
  fs.mkdirSync(missing, { recursive: true })
  const sessions = [
    ...[TAB_1, TAB_2].map((id, i) => ({
      id, label: `Toast ${i + 1}`, workingDirectory: i === 0 ? work : missing, color: i === 0 ? '#89b4fa' : '#a6e3a1', sessionType: 'local', provider: 'claude',
    })),
    {
      id: TAB_3, label: 'Toast 3', workingDirectory: '~/work', color: '#f9e2af', sessionType: 'ssh', provider: 'claude',
      sshConfig: { host: MAC_HOST, port: 22, username: 'dev', remotePath: '~/work' },
    },
  ]
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TAB_1, savedAt: Date.now() }, null, 2))
  // With no scope a button shows in no config's bar, so the case could not press it.
  fs.writeFileSync(path.join(config, 'commands.json'), JSON.stringify([{ id: CAST, label: 'Cast', kind: 'prompt', target: 'claude', prompt: 'toast broadcast', broadcast: true, color: '#89B4FA', scope: 'global', order: 0 }]))
  const canvas = path.join(dataDir, 'resources', 'canvas')
  fs.mkdirSync(canvas, { recursive: true })
  fs.writeFileSync(path.join(canvas, 'decision-inbox.json'), JSON.stringify({
    v: 1,
    items: [{ key: `${CANVAS}:R1`, sessionId: TAB_2, line: REVIEW_LINE, canvasId: CANVAS, place: 'app', state: 'waiting', offers: 0 }],
  }))
}

// ── Measuring the real column ───────────────────────────────────────────────

type Box = { x: number; y: number; width: number; height: number }
type Boxes = { term: Box; strip: Box; row: Box }

const page = () => ctx!.page
const toastOpen = () => page().locator('[data-testid="tab-toast"][data-open]')

/** The shown tab's terminal, its status line (the toast anchor's next
 *  sibling, drawn with STRIP_CLASS) and the command row, as laid out now. */
async function boxes(sessionId: string): Promise<Boxes> {
  const got = await page().evaluate((id) => {
    const box = (el: Element | null | undefined) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 }
    }
    const anchor = document.querySelector('[data-testid="tab-toast-anchor"]')
    return {
      term: box(document.querySelector(`[data-terminal-session="${id}"]`)),
      strip: box(anchor?.nextElementSibling),
      stripClass: anchor?.nextElementSibling?.className ?? null,
      row: box(document.querySelector('[data-testid="command-bar"]')),
    }
  }, sessionId)
  expect(got.stripClass, 'the anchor sits right above the status line').toBe(STRIP_CLASS)
  expect(got.term && got.strip && got.row, JSON.stringify(got)).toBeTruthy()
  return { term: got.term!, strip: got.strip!, row: got.row! }
}

const same = (a: Boxes, b: Boxes) => {
  for (const k of ['term', 'strip', 'row'] as const) {
    for (const d of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k][d] - b[k][d]), `${k}.${d}`).toBeLessThan(0.5)
  }
}

/** The toast as laid out now. */
async function toastBox(): Promise<Box> {
  return (await page().locator('[data-testid="tab-toast"]').boundingBox())!
}

/** A shot of the column's foot: the terminal's last lines, the toast, the
 *  status line and the command row. */
async function shot(b: Boxes, file: string): Promise<void> {
  const top = Math.max(0, b.strip.y - 140)
  await page().screenshot({ path: path.join(OUT, file), clip: { x: b.strip.x, y: top, width: Math.min(b.strip.width, 900), height: b.row.y + b.row.height - top } })
}

async function showTab(id: string): Promise<void> {
  await page().locator(`[data-session-id="${id}"]`).click()
  await expect(page().locator(`[data-terminal-session="${id}"]`)).toBeVisible({ timeout: 15_000 })
  await page().waitForTimeout(SETTLE_MS)
}

/** A real notice: a right-click into the terminal with an empty clipboard
 *  pastes nothing, and the terminal says so (TerminalView's right-click
 *  paste, or its menu's Paste where the right-click opens the menu). */
async function raiseNothingToPaste(id: string): Promise<void> {
  await ctx!.app.evaluate(({ clipboard }) => clipboard.clear())
  await page().locator(`[data-terminal-session="${id}"]`).click({ button: 'right' })
  // The menu's Paste item (TerminalContextMenu: "Paste" and its key).
  const paste = page().locator('button').filter({ has: page().getByText('Paste', { exact: true }) })
  await expect(toastOpen().or(paste).first()).toBeVisible({ timeout: 15_000 })
  if (await toastOpen().count() === 0) await paste.first().click()
  // The pointer off the terminal's foot: on the toast it would hold its time.
  await page().mouse.move(5, 5)
  await expect(toastOpen()).toHaveCount(1, { timeout: 15_000 })
  await expect(page().getByTestId('tab-toast-text')).toHaveText('Nothing to paste')
}

test.describe('A tab\'s notice is its toast', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (the stand-in is a cmd shim)')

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
    // The window on the primary display, shown, so it is laid out and drawn.
    const area = await ctx.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    const win = await ctx.app.browserWindow(ctx.page)
    await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) })
    const prompt = ctx.page.getByRole('dialog', { name: /Resume previous sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await ctx.page.locator('[data-testid="panel-tab-running"]').click()
    for (const id of [TAB_1, TAB_2]) await expect(ctx.page.locator(`[data-session-id="${id}"]`)).toHaveCount(1, { timeout: 45_000 })
    // The first tab shown, started, with no notice up.
    await showTab(TAB_1)
    await expect(ctx.page.locator(`[data-terminal-session="${TAB_1}"] .xterm`)).toHaveCount(1, { timeout: 30_000 })
    await ctx.page.waitForTimeout(3000)
    await expect(toastOpen()).toHaveCount(0, { timeout: 15_000 })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
    ctx = undefined
  })

  test('the old in-flow bar, put into the real command bar, moved the strip up: the measurement can fail', async () => {
    const before = await boxes(TAB_1)
    // PasteHint at b8abe4691: the command bar's first row, a row of its own
    // between the status line and the command row.
    await page().evaluate(() => {
      const bar = document.createElement('div')
      bar.id = 'tab-toast-old-bar'
      bar.setAttribute('role', 'status')
      Object.assign(bar.style, { padding: '4px 8px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px', borderTop: '1px solid var(--border-subtle)', background: 'var(--surface-chrome)' })
      bar.textContent = 'Image paste into this session is not available yet.'
      const row = document.querySelector('[data-testid="command-bar"]')!
      row.insertBefore(bar, row.firstChild)
    })
    await page().waitForTimeout(150)
    const withBar = await boxes(TAB_1)
    await page().evaluate(() => document.getElementById('tab-toast-old-bar')?.remove())
    await page().waitForTimeout(150)
    record('old-bar', { before, withBar, stripUp: Math.round((before.strip.y - withBar.strip.y) * 10) / 10, termShorter: Math.round((before.term.height - withBar.term.height) * 10) / 10 })
    expect(before.strip.y - withBar.strip.y).toBeGreaterThan(10)
    expect(before.term.height - withBar.term.height).toBeGreaterThan(10)
    same(before, await boxes(TAB_1))
  })

  test('a real toast moves nothing: the terminal, the strip and the command row stay where they were, before, during and after', async () => {
    test.setTimeout(60_000)
    const before = await boxes(TAB_1)
    await raiseNothingToPaste(TAB_1)
    await expect(page().locator('[data-testid="tab-toast"] .tab-toast-h')).toHaveText('no text copied')
    await page().waitForTimeout(SETTLE_MS)
    const during = await boxes(TAB_1)
    const toast = await toastBox()
    record('info', { before, during, toast })
    same(before, during)
    // It rises out of the strip's top-left corner: its left edge is the
    // strip's, its foot overlaps the strip's top edge by its border, and it
    // stands one row (29 px) above it, over the terminal's foot.
    expect(Math.abs(toast.x - during.strip.x)).toBeLessThan(0.5)
    expect(Math.abs(toast.y + toast.height - (during.strip.y + 1))).toBeLessThan(0.5)
    expect(Math.abs(toast.height - 29)).toBeLessThan(0.5)
    expect(toast.width).toBeLessThan(during.strip.width / 2)
    expect(await page().locator('[data-testid="tab-toast"]').evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    await shot(during, 'tab-toast-info.png')
    // Its own time (5 s), then back into the line.
    await expect(toastOpen()).toHaveCount(0, { timeout: 15_000 })
    await page().waitForTimeout(SETTLE_MS)
    const after = await boxes(TAB_1)
    record('info-after', { after })
    same(before, after)
    expect(await page().locator('[data-testid="tab-toast"]').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden')
  })

  test('motion off: the real toast is in place at once, no rise', async () => {
    test.setTimeout(60_000)
    await page().emulateMedia({ reducedMotion: 'reduce' })
    try {
      const before = await boxes(TAB_1)
      await raiseNothingToPaste(TAB_1)
      const toast = page().locator('[data-testid="tab-toast"]')
      const motion = await toast.evaluate((el) => {
        const s = getComputedStyle(el)
        return { transform: s.transform, durations: s.transitionDuration }
      })
      record('motion-off', motion)
      expect(motion.transform).toBe('none')
      expect(motion.durations.split(',').every((d) => parseFloat(d) === 0)).toBe(true)
      same(before, await boxes(TAB_1))
      await expect(toastOpen()).toHaveCount(0, { timeout: 15_000 })
    } finally {
      await page().emulateMedia({ reducedMotion: 'no-preference' })
    }
  })

  test('a canvas decision not delivered: the second tab\'s real toast, Send again and More in one capsule, the needs-you icon beats; its column is the first tab\'s', async () => {
    const first = await boxes(TAB_1)
    await showTab(TAB_2)
    await expect(toastOpen()).toHaveCount(1, { timeout: 15_000 })
    await expect(page().getByTestId('tab-toast-text')).toHaveText('Review 1 not delivered')
    // The record's reason in a few words: the app restarted, and it stays
    // so once the tab's new run has started (the tab is live: "session
    // ended" would be false there; decision-inbox.ts sessionEnded).
    await expect(page().locator('[data-testid="tab-toast"] .tab-toast-h')).toHaveText('app restarted')
    record('review-hint', await page().locator('[data-testid="tab-toast"] .tab-toast-h').textContent())
    await expect(page().getByTestId('tab-toast-action')).toHaveText('Send again')
    await expect(page().getByTestId('tab-toast-more')).toHaveCount(1)
    await page().waitForTimeout(SETTLE_MS)
    const during = await boxes(TAB_2)
    const toast = await toastBox()
    const cap = (await page().getByTestId('tab-toast-actions').boundingBox())!
    const beat = await page().locator('[data-testid="tab-toast"] .tab-toast-ico').evaluate((el) => {
      const s = getComputedStyle(el)
      return { beats: el.classList.contains('tab-toast-beat'), name: s.animationName, count: s.animationIterationCount, window: document.documentElement.getAttribute('data-window-motion') }
    })
    record('review', { first, during, toast, cap, beat })
    // The same column as the first tab's: the status line and the command
    // row where they were, the terminal ending where it ended.
    for (const k of ['strip', 'row'] as const) {
      for (const d of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(first[k][d] - during[k][d]), `${k}.${d}`).toBeLessThan(0.5)
    }
    expect(Math.abs(first.term.y + first.term.height - (during.term.y + during.term.height))).toBeLessThan(0.5)
    expect(cap.x + cap.width).toBeLessThanOrEqual(toast.x + toast.width)
    expect(Math.abs(cap.height - 20)).toBeLessThan(0.5)
    expect(Math.abs(toast.y + toast.height - (during.strip.y + 1))).toBeLessThan(0.5)
    // It beats three times; a window without focus stills it (styles.css,
    // the window's unfocused rule), so that is read too.
    expect(beat.beats).toBe(true)
    expect({ name: beat.name, count: beat.count }).toEqual(beat.window === 'unfocused' ? { name: 'none', count: '1' } : { name: 'tab-toast-beat', count: '3' })
    await shot(during, 'tab-toast-review.png')
  })

  test('Disconnected with Reconnect (drawn by a probe: no helper here to lose a terminal): the same lip, its action alone in the capsule, no More', async () => {
    const b = await boxes(TAB_2)
    // Over the real column, at the real anchor's place: a toast drawn with
    // the classes TabToast draws Disconnected with.
    await page().evaluate((strip) => {
      const anchor = document.createElement('div')
      anchor.className = 'tab-toast-anchor'
      anchor.id = 'tab-toast-probe'
      Object.assign(anchor.style, { position: 'fixed', left: `${strip.x}px`, top: `${strip.y}px`, width: `${strip.width}px`, zIndex: '2147483000' })
      const clip = document.createElement('div')
      clip.className = 'tab-toast-clip'
      const toast = document.createElement('div')
      toast.className = 'tab-toast'
      toast.setAttribute('data-tone', 'error')
      toast.setAttribute('data-open', '')
      toast.setAttribute('data-probe', 'toast')
      const ns = 'http://www.w3.org/2000/svg'
      const icon = document.createElementNS(ns, 'svg')
      icon.setAttribute('class', 'tab-toast-ico')
      icon.setAttribute('viewBox', '0 0 24 24')
      icon.setAttribute('fill', 'none')
      icon.setAttribute('stroke', 'currentColor')
      icon.setAttribute('stroke-width', '2.5')
      icon.setAttribute('stroke-linecap', 'round')
      const p = document.createElementNS(ns, 'path')
      p.setAttribute('d', 'M1.5 12h5M17.5 12h5M9 9l6 6M15 9l-6 6')
      icon.appendChild(p)
      const inner = document.createElement('span')
      inner.className = 'tab-toast-in'
      const t = document.createElement('span')
      t.className = 'tab-toast-t'
      t.textContent = 'Disconnected'
      const cap = document.createElement('span')
      cap.className = 'tab-toast-cap'
      const act = document.createElement('button')
      act.className = 'tab-toast-act'
      act.textContent = 'Reconnect'
      cap.appendChild(act)
      inner.append(icon, t, cap)
      toast.appendChild(inner)
      clip.appendChild(toast)
      anchor.appendChild(clip)
      document.body.appendChild(anchor)
    }, b.strip)
    await page().waitForTimeout(SETTLE_MS)
    const probe = page().locator('[data-probe="toast"]')
    const toast = (await probe.boundingBox())!
    const cap = (await probe.locator('.tab-toast-cap').boundingBox())!
    record('disconnected-probe', { toast, cap })
    expect(cap.x + cap.width).toBeLessThanOrEqual(toast.x + toast.width)
    expect(Math.abs(cap.height - 20)).toBeLessThan(0.5)
    expect(await probe.locator('.tab-toast-more').count()).toBe(0)
    await page().locator('[data-testid="tab-toast"]').evaluate((el) => { el.style.visibility = 'hidden' })
    await shot(b, 'tab-toast-disconnected.png')
    await page().evaluate(() => document.getElementById('tab-toast-probe')?.remove())
  })

  test('Nobody signed in there: the real notice with Open Machines, then the Machines page at that Mac\'s Setup, Image paste lit once (dark and light)', async () => {
    test.setTimeout(60_000)
    // The probe test hid the real toast for its shot.
    await page().evaluate(() => document.querySelectorAll<HTMLElement>('[data-testid="tab-toast"]').forEach((el) => el.style.removeProperty('visibility')))
    await ctx!.app.evaluate(({ ipcMain }, [state, note]) => {
      ipcMain.removeHandler('machines:remote:state')
      ipcMain.handle('machines:remote:state', () => state)
      ipcMain.removeHandler('paste:imageKey')
      ipcMain.handle('paste:imageKey', () => ({ outcome: 'not-pasted', reason: 'signed-out', note }))
    }, [macState(), SIGNED_OUT_NOTE] as const)
    // The Machines page reads the stand-in's list (the app keeps it), then is closed.
    await page().locator('aside [data-tour="nav-machines"]').click()
    const machinesTab = page().locator('[data-testid="tab-pages"] [data-testid="page-tab"][data-page="machines"]')
    await expect(machinesTab).toHaveAttribute('aria-current', 'page', { timeout: 15_000 })
    await page().waitForTimeout(1_500)
    await page().keyboard.press('Control+w')
    // Whatever this computer's own motion setting is, the light runs here.
    await page().emulateMedia({ reducedMotion: 'no-preference' })
    await showTab(TAB_3)
    // What main says of a tab whose machine was never added comes first; the press's notice then stands in front of it.
    await page().waitForTimeout(3_000)
    // Alt+V with the focus outside the terminal (inside it, the terminal's own handler takes the key).
    await page().evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page().keyboard.press('Alt+KeyV')
    await expect(page().getByTestId('tab-toast-text')).toHaveText('Nobody signed in there', { timeout: 15_000 })
    await expect(page().getByTestId('tab-toast-action')).toHaveText('Open Machines')
    // The pointer on its words holds its time for the shots.
    await page().getByTestId('tab-toast-text').hover()
    await page().waitForTimeout(SETTLE_MS)
    const cap = (await page().getByTestId('tab-toast-actions').boundingBox())!
    record('signed-out', { toast: await toastBox(), cap })
    expect(Math.abs(cap.height - 20)).toBeLessThan(0.5)
    const was = await page().evaluate(() => document.documentElement.dataset.theme ?? 'dark')
    // The theme's own colour changes run for a moment: a shot waits for them to end.
    const theme = async (t: string) => {
      await page().evaluate((v) => { document.documentElement.dataset.theme = v }, t)
      await page().waitForTimeout(1_200)
    }
    const whole = (file: string) => page().screenshot({ path: path.join(OUT, file) })
    await theme('dark')
    await whole('tab-toast-signed-out.png')
    await theme('light')
    await whole('tab-toast-signed-out-light.png')
    await theme('dark')
    // The row's one run is held at its first frame for the shots, so no shot races it.
    const held = await page().addStyleTag({ content: '.su-need[data-arrived] { animation-play-state: paused !important; }' })
    await page().getByTestId('tab-toast-action').click()
    await expect(page().getByTestId('machines-bar-title')).toContainText('mac-studio', { timeout: 15_000 })
    const lit = page().locator('[data-testid="machines-bar-setup-row"][data-arrived]')
    await expect(lit).toHaveAttribute('data-need', 'mac.image-paste', { timeout: 15_000 })
    await expect(page().getByTestId('machines-bar-setup-title')).toBeFocused()
    const tint = await lit.evaluate((el) => getComputedStyle(el).backgroundColor)
    record('machines-lit', { dark: tint })
    expect(tint).not.toBe('rgba(0, 0, 0, 0)')
    await page().mouse.move(5, 5)
    // The words of the row stand clear of the light's edge. Both are read in one look: the bar slides in (gh-panel-in,
    // 12 px), so two looks would measure the slide with them.
    const clear = await lit.evaluate((row) => row.querySelector('[data-testid="machines-bar-setup-name"]')!.getBoundingClientRect().x - row.getBoundingClientRect().x)
    expect(clear).toBeGreaterThanOrEqual(6)
    await whole('tab-toast-machines-page.png')
    await theme('light')
    await whole('tab-toast-machines-page-light.png')
    await theme(was)
    await held.evaluate((el) => (el as Element).remove())
    // Its one run over: the row is as every other row, and nothing lights it again.
    await expect(page().locator('[data-testid="machines-bar-setup-row"][data-arrived]')).toHaveCount(0, { timeout: 10_000 })
  })

  test('a broadcast one tab missed: the pressed tab keeps its note across a page opened and closed, the missed tab says so with Send again (#880)', async () => {
    test.setTimeout(60_000)
    await showTab(TAB_1)
    await page().locator(`[data-testid="command-chip"][data-command-id="${CAST}"]`).click()
    await page().locator('[data-testid="broadcast-chooser-send"]').click()
    // Another tab opened and closed while the sessions answer: the Machines page.
    await page().locator('aside [data-tour="nav-machines"]').click()
    await expect(page().locator('[data-testid="tab-pages"] [data-testid="page-tab"][data-page="machines"]')).toHaveAttribute('aria-current', 'page', { timeout: 15_000 })
    await page().keyboard.press('Control+w')
    await showTab(TAB_1)
    // A send that missed a tab is counted by the miss: the other tab took it and this note names the one that did not (#888).
    await expect(page().getByTestId('tab-toast-text')).toContainText('Not delivered to Toast 2', { timeout: 30_000 })
    await expect(toastOpen()).toHaveCount(1)
    record('broadcast-pressed', await page().getByTestId('tab-toast-text').innerText())
    await showTab(TAB_2)
    await expect(page().getByTestId('tab-toast-text')).toContainText('Not sent', { timeout: 15_000 })
    await expect(page().getByTestId('tab-toast-action')).toHaveText('Send again')
    record('broadcast-missed', await page().getByTestId('tab-toast-text').innerText())
  })
})
