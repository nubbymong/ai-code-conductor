/**
 * The window's motion, in the built app with its real stylesheet (#555; plan
 * 2.1.3-beta.32 L1.5, section 5; facts F2 and F3).
 *
 * With eight busy tabs the window drew a frame on nearly every screen
 * refresh, because the sidebar and status animations looped for ever. Unit
 * tests hold the stylesheets to the census (motion-census.test.ts) and the
 * two window rules (window-motion.test.ts); this measures what they give.
 *
 * Eight Claude Code tabs are restored from a seeded session list. Each runs a
 * stand-in for the CLI, first on the app's PATH: it prints a spinner every
 * half second while it works, as Claude Code's own does (so each card shows
 * the working chip), stops on `q` and starts again on `g`.
 *
 * The window's state is set, never assumed. The e2e harness shows the window
 * inactive and off every display (src/main/index.ts, E2E_HEADLESS), where
 * Chromium may read it as hidden or unfocused. Each part places the window on
 * the primary display first, sets its own state, and asserts the page's mark
 * before it measures anything; a part that cannot reach its state fails.
 * Playwright turns the browser's focus emulation on for the window's page
 * from its own session (for Electron as for a browser page), so the page reads
 * focused whatever the window's state. The page holds one such switch, and a
 * session that sends the state it last sent changes nothing, so this spec's
 * own session turns it off by sending on, then off. Focus is then given and
 * taken with the window's own focus() and blur() first; the emulation, or a
 * second window taking the focus, only when those do not move the page (F2
 * records which did).
 *
 * Part 1, focused, no mark: with the eight working tabs and nothing changing,
 * no endless animation of the app's runs after 2 seconds (F3; xterm's cursor
 * blink is recorded apart), and the frames the window draws in 5 seconds stay
 * under FRAME_BUDGET_5S when the browser's tracing can count them (F2). The check is shown red in the same run: with the working
 * chip's endless pulse put back the animation count is eight and, where
 * frames can be counted, the frames pass the budget.
 *
 * Part 2, shown and blurred, `unfocused` and not `hidden`: a working chip that
 * enters through its FadeSlot and a needs-you tint that starts both have an
 * opacity above zero 400 ms on, and the tint is its rest tint. The check is
 * shown red in the same run against v1's rule (every animation paused while
 * the window has no focus), which holds an entering chip on its invisible
 * first frame. When focus returns the tint pulses again, and a pending meter
 * whose sweeps had ended does not sweep again (D58).
 *
 * Part 3, the waiting part (#823, 2.1.3-beta.42): a wait is watched from another
 * window, so its two loops (wt-run, wt-step) keep running while the window is
 * shown without focus, with another window in front, and stop only when the page
 * is hidden (the window minimised or hidden). A cover is mounted as the part
 * draws it (a line and a column of digits, the app's own stylesheet), read
 * focused, then without focus, then minimised (or hidden; where the page does not
 * read hidden, as on the harness window that sits off every display, the mark
 * is set by hand and the reading says so), then shown again. Each reading is
 * shown red in the same run: v1's pause (every animation paused without focus)
 * stops the loops without focus, and a rule that keeps them running puts them
 * back while hidden. The processor time of the app's renderer and GPU processes
 * over 5 seconds, with a cover up and with none, is recorded for the pull
 * request (no budget: it is a reading).
 *
 * The two loops are named apart from the app's own endless animations (`wait` in
 * `endless()`): parts 1 and 2 hold that nothing of the app runs for ever, and a
 * wait that is on screen while they measure is the part doing what it should.
 *
 * Readings go to MOTION_E2E_OUT when the job names it (else the test's output
 * folder), and each fact is printed as one `[window-motion]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import { test, expect, type CDPSession } from '@playwright/test'
import type { BrowserWindow as AppWindow } from 'electron'
import fs from 'fs'
import { createRequire } from 'module'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { ATTENTION_PULSE_REST } from '../../src/renderer/utils/injectAttentionStyles'

/** A trace file's events, JSON (Electron 44 and earlier) or Perfetto (45 on). */
const { traceEvents } = createRequire(__filename)('../../scripts/perf/lib/trace-events.cjs') as {
  traceEvents: (bytes: Uint8Array) => Array<{ name?: string; pid?: number }>
}

/** Frames the window may draw in 5 s with eight working tabs and nothing
 *  changing: the shown terminal's spinner (two cells a second) and its
 *  cursor. An endless animation draws one on every refresh, 300 at 60 Hz. */
const FRAME_BUDGET_5S = 60
const TABS = 8
const SESSION_IDS = Array.from({ length: TABS }, (_, i) => `motion-e2e-${i + 1}`)
/** The tab whose chip enters while the window has no focus, and the tab that
 *  starts to need the user. Neither is the shown tab (the first). */
const ENTERING = SESSION_IDS[6]
const ASKING = SESSION_IDS[7]

let ctx: IsolatedApp | undefined
let cdp: CDPSession | null = null
const readings: Record<string, unknown> = {}

function out(): string {
  const dir = process.env.MOTION_E2E_OUT || test.info().outputPath('window-motion')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[window-motion] ${key} ${JSON.stringify(value)}`)
  fs.writeFileSync(path.join(out(), 'readings.json'), JSON.stringify(readings, null, 2))
}

// ── The stand-in for the CLI ────────────────────────────────────────────────

function standInScript(): string {
  return [
    "const argv = process.argv.slice(2)",
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    // A check the app runs through pipes (not a tab): answer nothing.
    'if (!process.stdin.isTTY) process.exit(0)',
    'const CRLF = String.fromCharCode(13, 10)',
    "process.stdout.write('Window motion stand-in: ready' + CRLF)",
    "const frames = ['|', '/', '-', String.fromCharCode(92)]",
    'let at = 0',
    'let working = true',
    "setInterval(() => { if (working) process.stdout.write(String.fromCharCode(13) + frames[at++ % 4] + ' working') }, 500)",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', (c) => {",
    '  if (c.includes(String.fromCharCode(3))) process.exit(0)',
    "  if (c.includes('q')) working = false",
    "  if (c.includes('g')) working = true",
    '})',
    "process.stdin.on('end', () => process.exit(0))",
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

/** Eight Claude Code tabs to restore, the first one shown. */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const colors = ['#89b4fa', '#a6e3a1', '#f9e2af', '#fab387', '#cba6f7', '#94e2d5', '#f38ba8', '#74c7ec']
  const sessions = SESSION_IDS.map((id, i) => ({
    id, label: `Motion ${i + 1}`, workingDirectory: work, color: colors[i], sessionType: 'local', provider: 'claude',
  }))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: SESSION_IDS[0], savedAt: Date.now() }, null, 2))
}

// ── The window's state ──────────────────────────────────────────────────────

interface PageState { visibility: string; focused: boolean; mark: string | null }

const pageState = (): Promise<PageState> => ctx!.page.evaluate(() => ({
  visibility: document.visibilityState,
  focused: document.hasFocus(),
  mark: document.documentElement.getAttribute('data-window-motion'),
}))

async function waitForState(want: (s: PageState) => boolean, ms: number): Promise<PageState> {
  const until = Date.now() + ms
  let s = await pageState()
  while (!want(s) && Date.now() < until) {
    await ctx!.page.waitForTimeout(100)
    s = await pageState()
  }
  return s
}

const focusedState = (s: PageState) => s.visibility === 'visible' && s.focused && s.mark === null
const blurredState = (s: PageState) => s.visibility === 'visible' && !s.focused && s.mark === 'unfocused'

/** The window on the primary display, within its work area, shown. */
async function placeWindow(): Promise<unknown> {
  const area = await ctx!.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const placed = { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) }
  const win = await ctx!.app.browserWindow(ctx!.page)
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, placed)
  return win.evaluate((w) => w.getBounds())
}

/** The browser's focus emulation for the page, from this spec's own session.
 *  Off is sent as on, then off: Playwright's session turned it on, and a
 *  session that sends the state it last sent changes nothing. */
async function focusEmulation(enabled: boolean): Promise<boolean> {
  try {
    cdp ??= await ctx!.page.context().newCDPSession(ctx!.page)
    if (!enabled) await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled })
    return true
  } catch {
    return false
  }
}

/** Focus, by the window's own focus() first. Answers how it was reached. */
async function giveFocus(): Promise<{ how: string; state: PageState }> {
  const win = await ctx!.app.browserWindow(ctx!.page)
  await closeHelperWindow()
  await win.evaluate((w) => { w.show(); w.focus() })
  let state = await waitForState(focusedState, 5000)
  if (focusedState(state)) return { how: 'window focus()', state }
  const emulated = await focusEmulation(true)
  state = await waitForState(focusedState, 5000)
  return { how: emulated ? 'focus emulation' : 'none (no CDP session)', state }
}

/** No focus, the window still shown: emulation off, then the window's own
 *  blur(), then a second window taking the focus. */
async function takeFocus(): Promise<{ how: string; state: PageState }> {
  const emulationOff = await focusEmulation(false)
  let state = await waitForState(blurredState, 2000)
  if (blurredState(state)) return { how: `focus emulation off (${emulationOff ? 'sent' : 'no CDP session'})`, state }
  const win = await ctx!.app.browserWindow(ctx!.page)
  await win.evaluate((w) => w.blur())
  state = await waitForState(blurredState, 3000)
  if (blurredState(state)) return { how: 'window blur()', state }
  await ctx!.app.evaluate(({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea
    const helper = new BrowserWindow({ x: area.x + 40, y: area.y + 40, width: 240, height: 120, show: true, focusable: true })
    ;(globalThis as { __motionHelper?: AppWindow }).__motionHelper = helper
    helper.focus()
  })
  state = await waitForState(blurredState, 5000)
  return { how: 'a second window took the focus', state }
}

/** Closes the window takeFocus may have opened. */
async function closeHelperWindow(): Promise<void> {
  await ctx!.app.evaluate(() => {
    const g = globalThis as { __motionHelper?: AppWindow }
    if (g.__motionHelper && !g.__motionHelper.isDestroyed()) g.__motionHelper.close()
    g.__motionHelper = undefined
  })
}

// ── What runs ───────────────────────────────────────────────────────────────

interface Endless { app: string[]; cursorBlink: string[]; wait: string[] }

/** Every endless animation running on the page, named, in two lists: the
 *  app's own, and xterm's cursor blink. xterm's DOM renderer (where WebGL is
 *  not, as on a runner with no GPU) blinks the cursor of the terminal that has
 *  focus with its own `blink_*` keyframes, `1s step-end infinite`, and stops
 *  when that terminal loses focus. It is the library's, not the app's
 *  (windowMotion.ts), and the frame budget counts it; anything else inside a
 *  terminal is the app's. */
const endless = (): Promise<Endless> => ctx!.page.evaluate(() => {
  const found = { app: [] as string[], cursorBlink: [] as string[], wait: [] as string[] }
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running' || a.effect?.getComputedTiming().iterations !== Infinity) continue
    const effect = a.effect as KeyframeEffect
    const t = effect.target
    const name = (a as CSSAnimation).animationName ?? 'animation'
    const where = t ? `${t.tagName.toLowerCase()}.${[...t.classList].join('.')}` : '?'
    const label = `${name} on ${where}${effect.pseudoElement ?? ''}`
    const blink = !!t?.closest('.xterm') && /^blink_(bar|block|underline)_/.test(name)
    // The waiting part's two loops (windowMotion.ts WAIT_LOOPS): a wait on screen is not the app's own endless motion.
    const wait = name === 'wt-run' || name === 'wt-step'
    ;(wait ? found.wait : blink ? found.cursorBlink : found.app).push(label)
  }
  return found
})

/** Waits until no finite animation runs (entries, a pending meter's sweeps). */
async function settle(ms: number): Promise<number> {
  const until = Date.now() + ms
  let left = Infinity
  while (Date.now() < until) {
    left = await ctx!.page.evaluate(() => document.getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length)
    if (left === 0) return 0
    await ctx!.page.waitForTimeout(250)
  }
  return left
}

interface FrameCount { drawn: number; begun: number; committed: number }

/** The frames the window's renderer drew in `ms`, from the browser's tracing
 *  (F2). The trace file stays inside the instance's data folder. Electron 45
 *  writes it in the Perfetto protobuf format, where Electron 44 wrote JSON
 *  (Electron's breaking changes for 45.0); traceEvents reads either into the
 *  same events, and a file that is neither fails the part. */
async function countFrames(ms: number, tag: string): Promise<FrameCount> {
  const file = path.join(ctx!.dataDir, `trace-${tag}.trace`)
  const pid = await (await ctx!.app.browserWindow(ctx!.page)).evaluate((w) => w.webContents.getOSProcessId())
  await ctx!.app.evaluate(async ({ contentTracing }, { ms, file }) => {
    await contentTracing.startRecording({
      included_categories: ['disabled-by-default-devtools.timeline.frame', 'devtools.timeline', 'cc', 'viz'],
    })
    await new Promise((r) => setTimeout(r, ms))
    await contentTracing.stopRecording(file)
  }, { ms, file })
  try {
    const events = traceEvents(fs.readFileSync(file))
    const count = (name: string) => events.filter((e) => e.name === name && e.pid === pid).length
    return { drawn: count('DrawFrame'), begun: count('BeginFrame'), committed: count('Commit') }
  } finally {
    fs.rmSync(file, { force: true })
  }
}

/** A mutant style on the page, by id; `null` takes it off. */
async function mutant(id: string, css: string | null): Promise<void> {
  await ctx!.page.evaluate(({ id, css }) => {
    document.getElementById(id)?.remove()
    if (css === null) return
    const style = document.createElement('style')
    style.id = id
    style.textContent = css
    document.head.appendChild(style)
  }, { id, css })
}

/** Types into a tab, as its terminal sends a key. */
const ptyWrite = (sessionId: string, data: string): Promise<void> => ctx!.page.evaluate(({ sessionId, data }) => {
  const api = (window as unknown as { electronAPI: { pty: { write: (id: string, d: string) => void } } }).electronAPI
  api.pty.write(sessionId, data)
}, { sessionId, data })

const workingChips = (): Promise<number> => ctx!.page.locator('[data-testid="working-badge"]').count()

/** The opacity, 400 ms after it appears, of a chip that enters through
 *  FadeSlot's own class: a probe of the stylesheet's entry under whatever
 *  rules the page has now. */
const probeEntry = (): Promise<number> => ctx!.page.evaluate(async () => {
  const slot = document.createElement('span')
  slot.className = 'fade-slot fade-slot-in'
  slot.textContent = 'probe'
  document.body.appendChild(slot)
  await new Promise((r) => setTimeout(r, 400))
  const opacity = Number(getComputedStyle(slot).opacity)
  slot.remove()
  return opacity
})

/** The loops of the cover this spec mounts (#823): which run, which are paused. */
const waitLoops = (): Promise<{ running: string[]; paused: string[] }> => ctx!.page.evaluate(() => {
  const root = document.getElementById('motion-e2e-wait')
  const all = root ? root.getAnimations({ subtree: true }) : []
  const named = (a: Animation): string => (a as CSSAnimation).animationName ?? 'animation'
  return { running: all.filter((a) => a.playState === 'running').map(named).sort(), paused: all.filter((a) => a.playState === 'paused').map(named).sort() }
})

/**
 * A cover as the part draws it, in the app's own stylesheet: the line with its light, the late word's column of digits.
 * The markup is a COPY of what components/ui/Waiting.tsx draws (its class names: wt-line, wt-light, wt-d), made by hand
 * because the harness page cannot mount a component of the renderer. If the part renames one of those classes this spec
 * keeps passing on a page that no longer looks like it: motion-census.test.ts reads the part's classes from the stylesheet
 * and tests/unit/renderer/waiting.test.tsx holds the markup the part draws, so a rename fails there first.
 * The hidden state is reached the same way when the harness window's page will not read hidden (it sits off every
 * display): the mark is set by hand on the page and the reading says so.
 */
const mountCover = (): Promise<void> => ctx!.page.evaluate(() => {
  document.getElementById('motion-e2e-wait')?.remove()
  const cover = document.createElement('div')
  cover.id = 'motion-e2e-wait'
  cover.setAttribute('style', 'position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:var(--color-base, #1e1e2e)')
  cover.innerHTML = '<span class="wt-line" style="width:230px"><i class="wt-light"></i></span><span class="wt-d" style="width:20px"><i><b>0</b><b>1</b><b>2</b><b>3</b><b>4</b><b>5</b><b>6</b><b>7</b><b>8</b><b>9</b></i></span>'
  document.body.appendChild(cover)
})
const unmountCover = (): Promise<void> => ctx!.page.evaluate(() => { document.getElementById('motion-e2e-wait')?.remove() })

/** Processor seconds the app's processes used over `ms`, by kind (Electron's own metrics). */
async function cpuOver(ms: number): Promise<Record<string, number>> {
  const read = () => ctx!.app.evaluate(({ app }) => {
    const sums: Record<string, number> = {}
    for (const m of app.getAppMetrics()) sums[m.type] = (sums[m.type] ?? 0) + (m.cpu.cumulativeCPUUsage ?? 0)
    return sums
  })
  const before = await read()
  await ctx!.page.waitForTimeout(ms)
  const after = await read()
  const out: Record<string, number> = {}
  for (const k of ['Browser', 'Tab', 'GPU']) out[k] = Math.round(((after[k] ?? 0) - (before[k] ?? 0)) * 1000) / 1000
  return out
}

const V1_PAUSE = "html[data-window-motion='unfocused'] *, html[data-window-motion='unfocused'] *::before, html[data-window-motion='unfocused'] *::after { animation-play-state: paused; }"
const CHIP_LOOP = '@keyframes motion-e2e-chip-loop { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } } [data-testid="working-badge"] { animation: motion-e2e-chip-loop 1.6s ease-in-out infinite; }'

test.describe('The window\'s motion (#555)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (plan 2.1.3-beta.32, section 13)')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    ctx = await launchIsolatedApp({
      seedExtra: seed,
      env: (dataDir) => {
        const bin = installStandIn(path.join(dataDir, 'stand-in'))
        return { PATH: [bin, process.env.PATH ?? ''].join(path.delimiter) }
      },
    })
    record('initial', await pageState())
    const prompt = ctx.page.getByRole('dialog', { name: /Resume previous sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await ctx.page.locator('[data-testid="panel-tab-running"]').click()
    await expect(ctx.page.locator('.session-card')).toHaveCount(TABS, { timeout: 45_000 })
    for (const id of SESSION_IDS) await expect(ctx.page.locator(`[data-session-id="${id}"]`)).toHaveCount(1)
    // Each tab shown once, last to first, so each has started whatever a tab
    // held back until it was shown; the first is shown at the end.
    for (const id of [...SESSION_IDS].reverse()) {
      await ctx.page.locator(`[data-session-id="${id}"]`).click()
      await ctx.page.waitForTimeout(1500)
    }
  })

  test.afterAll(async () => {
    try {
      if (ctx) await closeHelperWindow()
    } catch { /* the app is already gone */ }
    await closeIsolatedApp(ctx)
    ctx = undefined
  })

  test('part 1: focused, eight working tabs, nothing changing: no endless animation, frames under the budget', async () => {
    test.setTimeout(180_000)
    record('placed', { bounds: await placeWindow(), state: await pageState() })
    // F2: what the page reads with the browser's focus emulation off, so the
    // focus measured below is the window's own unless it says otherwise.
    const emulationOff = await focusEmulation(false)
    await ctx!.page.waitForTimeout(300)
    record('F2 placed, emulation off', { sent: emulationOff, state: await pageState() })
    const focus = await giveFocus()
    record('F2 focus', focus)
    expect(focusedState(focus.state), `the window could not be given focus: ${JSON.stringify(focus)}`).toBe(true)

    await expect.poll(workingChips, { timeout: 30_000, message: 'every tab shows the working chip' }).toBe(TABS)
    record('F3 settled', { finiteStillRunning: await settle(15_000) })
    await ctx!.page.waitForTimeout(2000)
    expect(await pageState(), 'still focused when measured').toEqual({ visibility: 'visible', focused: true, mark: null })
    expect(await workingChips(), 'still eight working tabs when measured').toBe(TABS)

    const running = await endless()
    record('F3 focused endless animations', { count: running.app.length, running: running.app, cursorBlink: running.cursorBlink })
    const idle = await countFrames(5000, 'idle')

    // The check, red: the working chip's endless pulse put back.
    await mutant('motion-e2e-mutant', CHIP_LOOP)
    await ctx!.page.waitForTimeout(500)
    const mutantRunning = await endless()
    const mutantFrames = await countFrames(5000, 'mutant')
    await mutant('motion-e2e-mutant', null)
    record('F3 mutant endless animations', { count: mutantRunning.app.length })
    const countable = mutantFrames.drawn >= 2 * FRAME_BUDGET_5S
    record('F2 frames in 5 s', { idle, mutant: mutantFrames, budget: FRAME_BUDGET_5S, countable })

    expect(mutantRunning.app.length, 'the count sees the working chip\'s loop put back').toBeGreaterThanOrEqual(TABS)
    expect(running.app, 'no endless animation of the app\'s runs with eight working tabs').toEqual([])
    expect(running.cursorBlink.length, 'xterm blinks one cursor at most, the focused terminal\'s').toBeLessThanOrEqual(1)
    if (countable) {
      expect(idle.drawn, `frames drawn in 5 s (${JSON.stringify(idle)}; the chip's loop drew ${mutantFrames.drawn})`).toBeLessThanOrEqual(FRAME_BUDGET_5S)
    } else {
      test.info().annotations.push({ type: 'F2', description: `frames not countable here: the chip's loop drew ${mutantFrames.drawn} in 5 s; the guard is the count of running animations alone` })
    }
  })

  test('part 2: shown without focus, a chip and a tint that appear are seen; on focus the tint pulses again and an ended meter does not', async () => {
    test.setTimeout(270_000)
    await placeWindow()
    // The entering tab goes quiet, so its chip can enter later. The chip leaves a tab only after IDLE_AFTER_MS
    // without output (stores/activeStore.ts, 65 s), so this wait comes before the meter's sweeps are started.
    await ptyWrite(ENTERING, 'q')
    await expect(ctx!.page.locator(`[data-session-id="${ENTERING}"] [data-testid="working-badge"]`)).toHaveCount(0, { timeout: 90_000 })
    // A pending meter, mounted now: its six sweeps end while this part runs.
    await ctx!.page.evaluate(() => {
      const meter = document.createElement('span')
      meter.className = 'statusline-pending-track'
      meter.id = 'motion-e2e-meter'
      meter.setAttribute('style', 'display:inline-block;width:40px;height:4px')
      document.body.appendChild(meter)
    })

    const blur = await takeFocus()
    record('F2 blur', blur)
    expect(blurredState(blur.state), `the window could not be shown without focus: ${JSON.stringify(blur)}`).toBe(true)
    const running = await endless()
    record('F3 unfocused endless animations', { count: running.app.length, running: running.app, cursorBlink: running.cursorBlink })
    expect(running.app, 'no endless animation of the app\'s runs while the window has no focus').toEqual([])
    expect(running.cursorBlink.length, 'xterm blinks one cursor at most, the focused terminal\'s').toBeLessThanOrEqual(1)

    // The check, red: v1's rule pauses an entry on its invisible first frame.
    const control = await probeEntry()
    await mutant('motion-e2e-v1', V1_PAUSE)
    const underV1 = await probeEntry()
    await mutant('motion-e2e-v1', null)
    record('v1 probe', { control, underV1 })
    expect(control, 'an entry is seen without focus').toBeGreaterThan(0)
    expect(underV1, 'the probe sees v1\'s pause hold an entry invisible').toBe(0)

    // A working chip enters through its FadeSlot while the window has no focus.
    await ptyWrite(ENTERING, 'g')
    const slot = ctx!.page.locator(`[data-session-id="${ENTERING}"] [data-testid="fade-slot"]`).filter({ has: ctx!.page.locator('[data-testid="working-badge"]') })
    await expect(slot).toHaveCount(1, { timeout: 15_000 })
    await ctx!.page.waitForTimeout(400)
    const chipOpacity = Number(await slot.evaluate((el) => getComputedStyle(el).opacity))
    // A needs-you tint starts, sent as main sends it.
    await ctx!.app.evaluate(({ BrowserWindow }, sessionId) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('channels:attention', { sessionId, needsAttention: true })
    }, ASKING)
    const tint = ctx!.page.locator(`[data-session-id="${ASKING}"] .attention-pulse-bg`)
    await expect(tint).toHaveCount(1, { timeout: 15_000 })
    await ctx!.page.waitForTimeout(400)
    const tintOpacity = Number(await tint.evaluate((el) => getComputedStyle(el).opacity))
    const tintRunning = await tint.evaluate((el) => el.getAnimations().filter((a) => a.playState === 'running').length)
    const stillBlurred = await pageState()
    record('unfocused appear', { chipOpacity, tintOpacity, tintRunning, state: stillBlurred })
    expect(blurredState(stillBlurred), 'still without focus when read').toBe(true)
    expect(chipOpacity, 'the entering chip is seen').toBeGreaterThan(0)
    expect(tintOpacity, 'the tint is seen').toBeGreaterThan(0)
    expect(tintOpacity, 'the tint rests on its rest tint').toBeCloseTo(ATTENTION_PULSE_REST, 2)
    expect(tintRunning, 'the tint rests while the window has no focus').toBe(0)

    // The meter's sweeps end (about 10 s from its mount).
    const meterRunning = () => ctx!.page.evaluate(() => (document.getElementById('motion-e2e-meter')?.getAnimations({ subtree: true }) ?? [])
      .filter((a) => a.playState === 'running').length)
    await expect.poll(meterRunning, { timeout: 20_000, message: 'the pending meter ends its sweeps' }).toBe(0)

    // Focus returns: the tint pulses again; the meter does not sweep again.
    const back = await giveFocus()
    record('F2 focus back', back)
    expect(focusedState(back.state), `focus could not be given back: ${JSON.stringify(back)}`).toBe(true)
    await ctx!.page.waitForTimeout(150)
    const tintAgain = await tint.evaluate((el) => el.getAnimations()
      .filter((a) => a.playState === 'running' && (a as CSSAnimation).animationName === 'attention-pulse').length)
    const meterAgain = await meterRunning()
    record('focus back', { tintPulsing: tintAgain, meterSweeping: meterAgain })
    expect(tintAgain, 'needs-you pulses again when focus returns').toBe(1)
    expect(meterAgain, 'an ended pending meter does not sweep again').toBe(0)

    await ctx!.app.evaluate(({ BrowserWindow }, sessionId) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('channels:attention', { sessionId, needsAttention: false })
    }, ASKING)
    await ctx!.page.evaluate(() => document.getElementById('motion-e2e-meter')?.remove())
  })

  test('part 3: a wait moves with another window in front and stops only when the window is hidden', async () => {
    test.setTimeout(120_000)
    await placeWindow()
    await mountCover()
    const BOTH = ['wt-run', 'wt-step']
    try {
      // Focused: the light runs along the line, the digits step.
      const focus = await giveFocus()
      expect(focusedState(focus.state), `the window could not be given focus: ${JSON.stringify(focus)}`).toBe(true)
      const focused = await waitLoops()
      record('wait focused', focused)
      expect(focused.running, 'a wait runs both loops while the window has focus').toEqual(BOTH)

      // Another window in front: the page has no focus and is still shown. The loops run.
      const blur = await takeFocus()
      record('wait blur', blur)
      expect(blurredState(blur.state), `the window could not be shown without focus: ${JSON.stringify(blur)}`).toBe(true)
      const blurred = await waitLoops()
      const app = await endless()
      record('wait without focus', { loops: blurred, waitAnimations: app.wait.length, appEndless: app.app })
      expect(blurred.running, 'a wait keeps both loops with another window in front').toEqual(BOTH)
      expect(app.wait.length, 'the page counts the part\'s loops apart from the app\'s own').toBeGreaterThanOrEqual(2)

      // The check, red: v1's rule pauses every animation without focus, and the same reading sees the loops stop.
      await mutant('motion-e2e-v1-wait', V1_PAUSE)
      const underV1 = await waitLoops()
      await mutant('motion-e2e-v1-wait', null)
      record('wait under v1', underV1)
      expect(underV1.running, 'under v1\'s pause the loops stop: the reading sees a pause').toEqual([])
      expect(underV1.paused).toEqual(BOTH)

      // Processor time with a cover up, and with none: a reading for the pull request, not a budget.
      const coverUp = await cpuOver(5000)
      await unmountCover()
      const coverDown = await cpuOver(5000)
      record('wait processor seconds in 5 s', { coverUp, coverDown, window: 'shown, without focus, eight working tabs' })
      for (const v of [...Object.values(coverUp), ...Object.values(coverDown)]) expect(Number.isFinite(v)).toBe(true)
      await mountCover()

      // Hidden: the one state that stops them. The window is minimised, then hidden; where the page does not read
      // hidden (the harness window sits off every display, and on the Windows runner neither call changed what the page
      // reads: the first CI run recorded visible and unfocused after both), the mark is set by hand: the rule under
      // test reads the mark, and the mapping from the page's visibility to the mark is held by window-motion.test.ts.
      const win = await ctx!.app.browserWindow(ctx!.page)
      await win.evaluate((w) => w.minimize())
      let hidden = await waitForState((s) => s.visibility === 'hidden' && s.mark === 'hidden', 4000)
      let how = 'minimize()'
      if (hidden.mark !== 'hidden') {
        await win.evaluate((w) => w.hide())
        hidden = await waitForState((s) => s.visibility === 'hidden' && s.mark === 'hidden', 4000)
        how = 'hide()'
      }
      if (hidden.mark !== 'hidden') {
        await ctx!.page.evaluate(() => document.documentElement.setAttribute('data-window-motion', 'hidden'))
        hidden = await pageState()
        how = 'the page did not read hidden after minimize() or hide(): the mark set by hand'
      }
      record('wait hidden state', { how, state: hidden })
      expect(hidden.mark, `the hidden mark could not be put on the page: ${JSON.stringify(hidden)}`).toBe('hidden')
      const stopped = await waitLoops()
      record('wait hidden', stopped)
      expect(stopped.running, 'no loop of a wait runs while the window is hidden').toEqual([])
      expect(stopped.paused, 'both loops are paused, not removed').toEqual(BOTH)

      // The check, red: a rule that keeps them running puts them back while hidden.
      await mutant('motion-e2e-hidden-off', "html[data-window-motion='hidden'] .wt-light, html[data-window-motion='hidden'] .wt-d i { animation-play-state: running !important; }")
      const keptRunning = await waitLoops()
      await mutant('motion-e2e-hidden-off', null)
      record('wait hidden, rule off', keptRunning)
      expect(keptRunning.running, 'the reading sees a loop that is kept running while hidden').toEqual(BOTH)

      // Shown again: they run again.
      await win.evaluate((w) => { if (w.isMinimized()) w.restore() })
      await placeWindow()
      const back = await giveFocus()
      record('wait shown again', back)
      expect(focusedState(back.state), `focus could not be given back: ${JSON.stringify(back)}`).toBe(true)
      expect((await waitLoops()).running, 'the loops run again when the window is shown').toEqual(BOTH)
    } finally {
      await mutant('motion-e2e-v1-wait', null)
      await mutant('motion-e2e-hidden-off', null)
      await unmountCover()
      try {
        const win = await ctx!.app.browserWindow(ctx!.page)
        await win.evaluate((w) => { if (w.isMinimized()) w.restore(); w.show() })
      } catch { /* the app is already gone */ }
    }
  })
})
