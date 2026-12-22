/**
 * The Escape stall stress experiment (2.1.3-beta.38, lane SD38).
 *
 * On Windows runners a start at times stops at launchIsolatedApp's first
 * Escape press ("Escape 1 of 3: no answer in 10000 ms") while main and the
 * renderer both answer in about 13 ms (CONTEXT.d/2026-12-13-b38-escape-stall.md
 * lists the sightings). Since 2.1.3-beta.42 (#840) no other start presses a
 * key. This spec starts the isolated app many times on one runner and has
 * each start press Escape as every start did until then (launchIsolatedApp
 * with pressEscape), in two arms, interleaved A B B A so that neither arm
 * gets more of the runner's early or late minutes:
 *   - `as-is`: the start as it was, with its presses;
 *   - `occlusion-off`: the same start with Chromium's native window occlusion
 *     (the CalculateNativeWinOcclusion feature) off for that start only, the
 *     candidate fix for hypothesis H1 (the off-screen, inactive e2e window at
 *     times marked occluded, its frames stopped and the key's acknowledgement
 *     held). It is turned off by a module Electron loads with `-r`, after
 *     Playwright's own loader: that loader sets --disable-features with its
 *     own list through app.commandLine.appendSwitch, which replaces a
 *     switch's value, so a --disable-features given on the command line would
 *     be lost. The module adds the feature to that list, which Chromium reads
 *     once main's first script has run (Electron's InitializeFeatureList).
 * Every start is counted (answered, stalled, or failed some other way) with
 * the readings launch-stall.ts takes: for a stall, where the key stopped, the
 * page's long tasks, frames, visibility and focus, the window's bounds and
 * when the press finally answered; for a start that answered, the same
 * readings once it is ready (a healthy start's baseline, which no other spec
 * records) and each press's time. Each start that answered also runs the
 * stall's two key probes once ready (launch-stall.ts probeKey: a no-op key
 * through main's native input path, then through a fresh DevTools session),
 * the baseline a stall's probes are read against: a probe the page never
 * sees at a stall says something only if a healthy page does see it. The
 * switch columns read main's command line (app.commandLine), not Chromium's
 * feature state. The `busy` desktop runs a program that
 * shows, hides and moves a window and a tray icon every 50 ms for the whole
 * run, the kind of window activity a sighting had beside it (the session
 * helper's tray started 59 ms before one stalled press).
 *
 * A measurement: stalls are its result, not a failure. The test fails only
 * when the experiment did not run as designed: an arm with no start that
 * answered, an arm whose switch did not reach main (or Playwright's own list
 * lost), or a busy desktop whose program never ran.
 *
 * Runs only in ci.yml's escape-stall-stress job (dispatch input
 * escape_stall_stress, off by default); skipped everywhere else. What it
 * writes goes into a public artifact: every string through the Snap e2e's
 * scrub (launch-evidence.ts), and no key's text is ever kept.
 */
import { test, expect } from '@playwright/test'
import { spawn, type ChildProcess } from 'child_process'
import fs from 'fs'
import path from 'path'
import { closeIsolatedApp, keyProbeCalls, launchIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { localEvidenceScrub, scrubText, scrubValue } from './helpers/launch-evidence'
import {
  bounded, countFrames, FRAME_WINDOW_MS, LaunchStallError, LONG_TASK_WINDOW_MS, PROBE_KEY, probeKey, readMainState, readPageState, READING_LIMIT_MS,
  type KeyProbe, type KeySeen, type Reading, type StallReadings,
} from './helpers/launch-stall'

const STRESS = process.env.ESCAPE_STALL_STRESS === '1'
const PER_ARM = Math.max(1, Math.trunc(Number(process.env.ESCAPE_STRESS_STARTS || '40')) || 40)
const DESKTOP: 'quiet' | 'busy' = process.env.ESCAPE_STRESS_DESKTOP === 'busy' ? 'busy' : 'quiet'
const REPO_ROOT = path.resolve(__dirname, '../..')
const OUT = process.env.ESCAPE_STRESS_OUT || path.join(REPO_ROOT, 'test-results', 'escape-stress')
const FEATURE = 'CalculateNativeWinOcclusion'
/** After a stall, how long the press is still watched (in the start's beforeClose) before the app is closed. */
const LATE_WATCH_MS = 30_000
/** The most one start may take on average before the test's own limit. */
const START_BUDGET_MS = 30_000

type Arm = 'as-is' | 'occlusion-off'
const ARMS: Arm[] = ['as-is', 'occlusion-off']

/** Loaded by Electron's -r in the occlusion-off arm (see the file's comment). */
const OCCLUSION_OFF_MODULE = [
  "'use strict'",
  '// Escape stall stress, occlusion-off arm (tests/e2e/escape-stall-stress.spec.ts): adds the feature to the',
  "// --disable-features list Playwright's loader set, which Chromium reads once main's first script has run.",
  "const { app } = require('electron')",
  `const FEATURE = '${FEATURE}'`,
  "const list = String(app.commandLine.getSwitchValue('disable-features') || '').split(',').filter(Boolean)",
  'if (!list.includes(FEATURE)) list.push(FEATURE)',
  "app.commandLine.appendSwitch('disable-features', list.join(','))",
  "// The app's argv as Playwright leaves it: this module's own two entries out.",
  'const at = process.argv.indexOf(__filename)',
  "if (at > 0 && (process.argv[at - 1] === '-r' || process.argv[at - 1] === '--require')) process.argv.splice(at - 1, 2)",
  '',
].join('\n')

/** The busy desktop's program: a window shown, hidden and moved, and a tray icon shown and hidden, every 50 ms; a line every 20 ticks. */
const CHURN_SCRIPT = [
  "$ErrorActionPreference = 'Continue'",
  'Add-Type -AssemblyName System.Windows.Forms',
  'Add-Type -AssemblyName System.Drawing',
  '$form = New-Object System.Windows.Forms.Form',
  '$form.ShowInTaskbar = $false',
  "$form.StartPosition = 'Manual'",
  '$form.Size = New-Object System.Drawing.Size(320, 240)',
  '$form.Location = New-Object System.Drawing.Point(40, 40)',
  '$icon = New-Object System.Windows.Forms.NotifyIcon',
  '$icon.Icon = [System.Drawing.SystemIcons]::Information',
  '$script:n = 0',
  '$timer = New-Object System.Windows.Forms.Timer',
  '$timer.Interval = 50',
  '$timer.Add_Tick({ try { $script:n++; if ($script:n % 2 -eq 0) { $form.Hide() } else { $form.Location = New-Object System.Drawing.Point((40 + ($script:n * 37) % 600), 40); $form.Show() }; $icon.Visible = (($script:n % 4) -lt 2); if ($script:n % 20 -eq 0) { [Console]::Out.WriteLine("tick $script:n"); [Console]::Out.Flush() } } catch { [Console]::Out.WriteLine("churn error " + $_.Exception.GetType().Name); [Console]::Out.Flush() } })',
  '$timer.Start()',
  '[System.Windows.Forms.Application]::Run($form)',
].join('\n')

interface Churn { ticks: () => number; errors: () => string[]; stop: () => void }

function startChurn(): Churn {
  const root = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
  const ps = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const encoded = Buffer.from(CHURN_SCRIPT, 'utf16le').toString('base64')
  let ticks = 0
  const errors: string[] = []
  const child: ChildProcess = spawn(ps, ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false })
  let buffered = ''
  child.stdout?.on('data', (b: Buffer) => {
    buffered += b.toString('utf8')
    const lines = buffered.split(/\r?\n/)
    buffered = lines.pop() ?? ''
    for (const line of lines) {
      const tick = /^tick (\d+)$/.exec(line.trim())
      if (tick) ticks = Number(tick[1])
      else if (line.trim() && errors.length < 20) errors.push(line.trim().slice(0, 120))
    }
  })
  child.stderr?.on('data', (b: Buffer) => { if (errors.length < 20) errors.push(`stderr: ${b.toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 120)}`) })
  child.on('error', (e) => { if (errors.length < 20) errors.push(`spawn: ${e.message.slice(0, 120)}`) })
  return { ticks: () => ticks, errors: () => errors.slice(), stop: () => { try { child.kill() } catch { /* already gone */ } } }
}

/** A healthy start's readings once it is ready: main's windows and switch, the page's state, keys since load and long tasks, its frames; then
 *  the stall's two key probes, one at a time (no press is held, so neither keeps a press). */
interface Baseline { main: Reading<unknown>; page: Reading<unknown>; frames: Reading<unknown>; nativeKey: KeyProbe; devtoolsKey: KeyProbe }

interface StartRecord {
  n: number
  arm: Arm
  outcome: 'answered' | 'stall' | 'failed'
  ms: number
  presses: Array<{ press: string; outcome: string; ms: number }>
  baseline?: Baseline
  stall?: { summary: string; file: string | null; readings: StallReadings }
  error?: string
}

/** A, B, B, A, A, B, B, A, ...: each pair holds one start of each arm, and the arm that goes first alternates. */
const armOf = (n: number): Arm => (n % 2 === Math.floor(n / 2) % 2 ? 'as-is' : 'occlusion-off')

const scrub = localEvidenceScrub(undefined, REPO_ROOT)

async function oneStart(n: number, arm: Arm, moduleFile: string): Promise<StartRecord> {
  const presses: StartRecord['presses'] = []
  const t0 = Date.now()
  let ctx: IsolatedApp | undefined
  try {
    ctx = await launchIsolatedApp({
      electronArgs: arm === 'occlusion-off' ? ['-r', moduleFile] : [],
      pressEscape: true,
      probe: {
        press: (press, r) => { presses.push({ press, outcome: r.outcome, ms: r.ms }) },
        // A stalled press is watched a while longer before the close: does it ever answer (pressFinally)?
        beforeClose: async (_dir, err) => { if (err instanceof LaunchStallError) await bounded(() => err.settled, LATE_WATCH_MS) },
      },
    })
    const app = ctx.app
    const page = ctx.page
    const [main, pageState, frames] = await Promise.all([
      bounded(() => app.evaluate(readMainState), READING_LIMIT_MS),
      bounded(() => page.evaluate(readPageState, { pressedAt: 0, windowMs: LONG_TASK_WINDOW_MS, slackMs: 0 }), READING_LIMIT_MS),
      bounded(() => page.evaluate(countFrames, FRAME_WINDOW_MS), READING_LIMIT_MS),
    ])
    // After the readings, so they see the start as every spec leaves it: the stall's key probes on a healthy page (each bounded, never throws).
    const probes = keyProbeCalls(app, page)
    const nativeKey = await probeKey(probes.nativeKey, probes.renderer)
    const devtoolsKey = await probeKey(probes.devtoolsKey, probes.renderer)
    return { n, arm, outcome: 'answered', ms: Date.now() - t0, presses, baseline: { main, page: pageState, frames, nativeKey, devtoolsKey } }
  } catch (err) {
    if (err instanceof LaunchStallError) return { n, arm, outcome: 'stall', ms: Date.now() - t0, presses, stall: { summary: err.summary, file: err.file ? path.basename(err.file) : null, readings: err.readings } }
    return { n, arm, outcome: 'failed', ms: Date.now() - t0, presses, error: scrubText(String((err as Error)?.message ?? err).replace(/\s+/g, ' '), scrub).slice(0, 400) }
  } finally {
    if (ctx) await closeIsolatedApp(ctx)
  }
}

/** The value of an answered reading, or undefined. */
const valueOf = (r: Reading<unknown> | undefined): Record<string, unknown> | undefined =>
  r?.outcome === 'answered' && typeof r.value === 'object' && r.value !== null ? r.value as Record<string, unknown> : undefined

const pct = (sorted: number[], p: number): number | null => (sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))])

/** Whether a probe's page read saw the probe's key go down (a capture-phase keydown of PROBE_KEY since its send). */
const pageSawProbe = (p: KeyProbe | undefined): boolean =>
  ((valueOf(p?.page)?.watch as { keys?: KeySeen[] } | null | undefined)?.keys ?? []).some((k) => k.key === PROBE_KEY && k.type === 'keydown' && k.phase === 'capture')

interface ArmFacts {
  starts: number; answered: number; stalls: number; failed: number
  pressMs: { p50: number | null; p95: number | null; max: number | null }
  frames: { min: number | null; median: number | null }
  pageNotVisible: number; hasFocusFalse: number; pageSawKeys: number; baselines: number
  switchOn: number; switchOff: number; playwrightListKept: number; longTaskStarts: number
  nativeSeen: number; devtoolsAcked: number; devtoolsSeen: number
}

function factsOf(records: StartRecord[], arm: Arm): ArmFacts {
  const mine = records.filter((r) => r.arm === arm)
  const healthy = mine.filter((r) => r.outcome === 'answered')
  const pressMs = healthy.flatMap((r) => r.presses.filter((p) => p.outcome === 'answered').map((p) => p.ms)).sort((a, b) => a - b)
  const frames = healthy.map((r) => valueOf(r.baseline?.frames)?.frames).filter((f): f is number => typeof f === 'number').sort((a, b) => a - b)
  const mains = mine.map((r) => valueOf(r.outcome === 'stall' ? r.stall?.readings.main : r.baseline?.main)).filter((v): v is Record<string, unknown> => v !== undefined)
  const pages = healthy.map((r) => valueOf(r.baseline?.page)).filter((v): v is Record<string, unknown> => v !== undefined)
  const features = (v: Record<string, unknown>): string[] => String(v.disableFeatures ?? '').split(',')
  return {
    starts: mine.length,
    answered: healthy.length,
    stalls: mine.filter((r) => r.outcome === 'stall').length,
    failed: mine.filter((r) => r.outcome === 'failed').length,
    pressMs: { p50: pct(pressMs, 0.5), p95: pct(pressMs, 0.95), max: pressMs.length ? pressMs[pressMs.length - 1] : null },
    frames: { min: frames.length ? frames[0] : null, median: pct(frames, 0.5) },
    pageNotVisible: pages.filter((v) => v.visibility !== 'visible').length,
    hasFocusFalse: pages.filter((v) => v.hasFocus === false).length,
    pageSawKeys: pages.filter((v) => (((v.watch as { keys?: KeySeen[] } | null)?.keys) ?? []).length > 0).length,
    baselines: pages.length,
    switchOn: mains.filter((v) => features(v).includes(FEATURE)).length,
    switchOff: mains.filter((v) => !features(v).includes(FEATURE)).length,
    playwrightListKept: mains.filter((v) => features(v).includes('PaintHolding')).length,
    longTaskStarts: pages.filter((v) => (((v.watch as { longTasks?: unknown[] } | null)?.longTasks) ?? []).length > 0).length,
    nativeSeen: healthy.filter((r) => pageSawProbe(r.baseline?.nativeKey)).length,
    devtoolsAcked: healthy.filter((r) => r.baseline?.devtoolsKey.sent.outcome === 'answered').length,
    devtoolsSeen: healthy.filter((r) => pageSawProbe(r.baseline?.devtoolsKey)).length,
  }
}

function summaryOf(records: StartRecord[], churn: Churn | null): string {
  const lines = [
    `### Escape stall stress (${process.platform} ${process.arch}, ${DESKTOP} desktop, ${PER_ARM} starts per arm)`,
    '',
    "| arm | starts | answered | stalls | failed otherwise | press ms p50 / p95 / max | frames in 1 s min / median | page not visible | hasFocus false | page saw keys | switch on main's command line | Playwright list kept | native key seen | devtools key acknowledged | devtools key seen |",
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const arm of ARMS) {
    const f = factsOf(records, arm)
    lines.push(`| ${arm} | ${f.starts} | ${f.answered} | ${f.stalls} | ${f.failed} | ${f.pressMs.p50} / ${f.pressMs.p95} / ${f.pressMs.max} | ${f.frames.min} / ${f.frames.median} | ${f.pageNotVisible} of ${f.baselines} | ${f.hasFocusFalse} of ${f.baselines} | ${f.pageSawKeys} of ${f.baselines} | ${f.switchOn} of ${f.switchOn + f.switchOff} | ${f.playwrightListKept} of ${f.switchOn + f.switchOff} | ${f.nativeSeen} of ${f.answered} | ${f.devtoolsAcked} of ${f.answered} | ${f.devtoolsSeen} of ${f.answered} |`)
  }
  lines.push('')
  if (churn) lines.push(`Busy desktop: ${churn.ticks()} ticks of the window and tray program${churn.errors().length ? `; its lines: ${churn.errors().join(' / ')}` : ''}.`, '')
  const stalls = records.filter((r) => r.outcome === 'stall')
  lines.push(stalls.length === 0 ? 'No start stalled.' : `Stalls (${stalls.length}):`)
  for (const r of stalls) lines.push(`- start ${r.n} (${r.arm}): ${scrubText(r.stall?.summary ?? '', scrub)}`)
  const failed = records.filter((r) => r.outcome === 'failed')
  if (failed.length > 0) lines.push('', `Failed otherwise (${failed.length}):`, ...failed.map((r) => `- start ${r.n} (${r.arm}): ${r.error}`))
  return `${lines.join('\n')}\n`
}

function writeOut(records: StartRecord[], churn: Churn | null, done: boolean): void {
  const facts = Object.fromEntries(ARMS.map((arm) => [arm, factsOf(records, arm)]))
  const record = { platform: process.platform, arch: process.arch, desktop: DESKTOP, perArm: PER_ARM, done, churn: churn ? { ticks: churn.ticks(), lines: churn.errors() } : null, facts, starts: records }
  fs.writeFileSync(path.join(OUT, 'stress-results.json'), JSON.stringify(scrubValue(record, scrub), null, 1))
  fs.writeFileSync(path.join(OUT, 'summary.md'), summaryOf(records, churn))
}

test.skip(!STRESS, 'the escape-stall-stress job only (ci.yml, dispatch input escape_stall_stress)')

test('starts the isolated app in two interleaved arms, presses Escape as launchIsolatedApp does, and counts the stalls with their readings', async () => {
  const testInfo = test.info()
  test.setTimeout(PER_ARM * 2 * START_BUDGET_MS + 5 * 60_000)
  fs.mkdirSync(OUT, { recursive: true })
  const moduleFile = path.join(testInfo.outputDir, 'occlusion-off.cjs')
  fs.mkdirSync(testInfo.outputDir, { recursive: true })
  fs.writeFileSync(moduleFile, OCCLUSION_OFF_MODULE)
  const churn = DESKTOP === 'busy' && process.platform === 'win32' ? startChurn() : null
  if (churn) {
    // The program's first line, or 30 s: a desktop that never got busy is said below, not waited on for ever.
    for (let waited = 0; churn.ticks() === 0 && waited < 30_000; waited += 250) await new Promise((r) => setTimeout(r, 250))
  }
  const records: StartRecord[] = []
  try {
    for (let n = 0; n < PER_ARM * 2; n++) {
      const r = await oneStart(n, armOf(n), moduleFile)
      records.push(r)
      console.log(`START ${n} ${r.arm} ${r.outcome} ${r.ms} ms presses ${r.presses.map((p) => p.ms).join('/')}${r.stall ? ` | ${scrubText(r.stall.summary, scrub)}` : ''}${r.error ? ` | ${r.error}` : ''}`)
      writeOut(records, churn, false)
    }
  } finally {
    churn?.stop()
    writeOut(records, churn, records.length === PER_ARM * 2)
    console.log(summaryOf(records, churn))
  }
  for (const arm of ARMS) {
    const f = factsOf(records, arm)
    expect(f.answered, `${arm}: no start answered, so the arm measured nothing`).toBeGreaterThan(0)
    // The arms differ only where they should: the switch on every occlusion-off start's main command line, on no as-is start's, and Playwright's own
    // list kept in both (a switch that replaced it would turn PaintHolding back on and change every start).
    expect(arm === 'occlusion-off' ? f.switchOff : f.switchOn, `${arm}: the feature switch is not as the arm says`).toBe(0)
    expect(f.playwrightListKept, `${arm}: Playwright's --disable-features list was lost`).toBe(f.switchOn + f.switchOff)
  }
  if (DESKTOP === 'busy') expect(churn?.ticks() ?? 0, 'the busy desktop\'s program never ran').toBeGreaterThan(0)
})

