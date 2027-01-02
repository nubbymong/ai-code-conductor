/**
 * Shared Electron launch helper for E2E tests.
 *
 * Launches the packaged app against a FRESH, ISOLATED temp data dir so e2e:
 *   - never touches the user's real config / registry,
 *   - starts from a deterministic clean state (no profiles, no sessions),
 *   - skips first-run boot gates (consent / what's-new / machine-name) via a
 *     pre-seeded CONFIG, so the main UI is reached without modal interaction,
 *   - gets its OWN Electron --user-data-dir, so its single-instance lock does
 *     not collide with a running CCC instance (tests can run alongside a live
 *     app locally instead of needing a separate machine).
 *
 * Isolation hook: src/main/data-paths.ts honours CCC_E2E_DATA_DIR. The home
 * (USERPROFILE / HOME) is a folder inside the data dir too (isolated-env.ts).
 */
import { _electron as electron, ElectronApplication, Page, test } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { execFileSync } from 'child_process'
import { browserProcesses, endVisionLeftovers, lineKeeper, taskkillTree, visionLineKeeper, visionStarts } from './vision-leftover'
import { endToolsLeftovers } from './tools-leftover'
import { emptyGitHubConfig } from '../../../src/shared/github-constants'
import { isolatedLaunchEnv } from './isolated-env'
import { closeBootSurfaces } from './boot-surfaces'
import { localEvidenceScrub, scrubEvidence, windowCheckLines } from './launch-evidence'
import { listRunning, listRunningNow, noEndLines, quitApp, quitHoldLines, QUIT_LINE, readAppEnd, survivors, taskkillPids, treeKillMayEndRoot, visionBrowsersUnder, waitAppGone, watchClose, type EndedChild, type QuitReading, type Running } from './app-end'
import { alive } from './running-app'
import { appLogFromQuit, quitOwnPart, quitOwnPartLine } from './quit-reading'
import {
  appLogTail, appProcesses, bounded, countFrames, FRAME_WINDOW_MS, installPageWatch, KEY_SLACK_MS, LaunchStallError, LONG_TASK_WINDOW_MS,
  pressOrRead, PROBE_KEY, PROBE_KEY_CODE, readMainState, readPageState, READING_LIMIT_MS, sendDevtoolsKey, sendNativeKey, settleStall,
  SETTLE_LIMIT_MS, type KeptReadings, type Reading, type StallCalls,
} from './launch-stall'

const APP_PATH = path.resolve(__dirname, '../../../out/main/index.js')
const REPO_ROOT = path.resolve(__dirname, '../../..')

// A leaked dir survives at most one run instead of forever: best-effort sweep
// of stale ccc-e2e-* dirs (this helper's own prefix, and desktop-import's
// ccc-e2e-import-* / the probe spec's ccc-e2e-probe-*) left behind by a run
// whose teardown couldn't fully clean up (a PTY-owned handle on Windows -- see
// closeIsolatedApp below). Runs once per process, at first launch.
const STALE_DIR_MAX_AGE_MS = 60 * 60 * 1000 // 1h
let staleSweepDone = false
function sweepStaleTempDirs(): void {
  if (staleSweepDone) return
  staleSweepDone = true
  let entries: string[]
  try {
    entries = fs.readdirSync(os.tmpdir())
  } catch {
    return
  }
  const now = Date.now()
  for (const name of entries) {
    if (!name.startsWith('ccc-e2e-')) continue
    const full = path.join(os.tmpdir(), name)
    try {
      const stat = fs.statSync(full)
      if (now - stat.mtimeMs < STALE_DIR_MAX_AGE_MS) continue
      fs.rmSync(full, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
    } catch {
      /* best effort -- a dir still in active use by another worker is fine to skip */
    }
  }
}

/** Test-only: re-arm the once-per-process sweep latch above.
 *
 *  Playwright loads spec files LAZILY, one at a time, so a spec whose
 *  module-load work must pre-date "the process's first launch" (debug-log-bounded
 *  seeds stale-dir fixtures at module load) can find the latch already consumed:
 *  an EARLIER spec's launch in the same worker swept before this module even
 *  existed, and nothing ever sweeps the late-seeded fixture. Such a spec calls
 *  this (after its fixtures exist) so its OWN launchIsolatedApp performs the
 *  sweep. Safe to re-run: the sweep is age-guarded (>1h), so a re-armed pass
 *  never touches the current run's live, minutes-old data dirs. */
export function rearmStaleSweepForTest(): void {
  staleSweepDone = false
}

/** Tree-kill the whole Electron process group. On Windows, `.process().kill()`
 *  terminates only the root process -- a node-pty child (shell + conhost)
 *  reparents and survives, keeping open handles inside dataDir (including the
 *  debug log the app writes there), which is exactly what made the dataDir
 *  rmSync below fail silently and leak multi-GB temp dirs (#487 audit).
 *  Answers the ids taskkill named, ended or not, for readAppEnd (app-end.ts):
 *  a process left under one of them is the app's. */
function killProcessTree(pid: number | undefined, since: number, mayEndRoot: boolean): number[] {
  if (!pid) return []
  // Linux and macOS: the group kill below reaches only the app's own process group. The vision browser is started
  // `detached: true` (vision-manager.ts), a session and group of its own, and is handed to init once the app is gone,
  // so the ones under the app are read first, by their parent chain, and ended after the group (app-end.ts).
  const browsers = process.platform === 'win32' ? [] : visionBrowsersUnder(listRunningNow(), { appPid: pid, since, self: process.pid, orphans: 1 })
  // An app that exited by its own quit has no root to end: its pid may be another process's by now (app-end.ts treeKillMayEndRoot).
  const ended = mayEndRoot ? killTree(pid) : []
  for (const b of browsers) {
    try {
      process.kill(-b.pid, 'SIGKILL') // its own group: the browser and its renderer, GPU and utility processes
    } catch {
      try { process.kill(b.pid, 'SIGKILL') } catch { /* already gone */ }
    }
  }
  return ended
}

/** The app's tree on Windows (taskkill /T), its process group elsewhere. Answers the ids taskkill named. */
function killTree(pid: number): number[] {
  try {
    if (process.platform === 'win32') {
      return taskkillPids(execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 10000 }))
    }
    process.kill(-pid, 'SIGKILL')
  } catch (err) {
    /* already gone, or never had children -- either way, nothing left to kill. One it could not end is named too. */
    const e = err as { stdout?: unknown; stderr?: unknown }
    return taskkillPids(`${String(e.stdout ?? '')}\n${String(e.stderr ?? '')}`)
  }
  return []
}

/** When this app instance started, or a moment before: its data dir is made just before the launch. */
function startedAbout(dataDir: string): number {
  try { return fs.statSync(dataDir).birthtimeMs } catch { return 0 }
}

export interface IsolatedApp {
  app: ElectronApplication
  page: Page
  dataDir: string
}

/**
 * Diagnostics only, for a caller that must read a start that did not finish
 * (the RC1 row of remote-app-machine.spec.ts): each step of the launch as it is
 * reached, what the app's main process prints once electron.launch has
 * returned, and electron.launch's own limit. A start that finishes is the same
 * with or without it.
 */
export interface LaunchProbe {
  /** A step reached: `seeded`, `launch` (electron.launch called), `launched`
   *  (it returned), `window` (firstWindow), `loaded` (domcontentloaded),
   *  `shell` (the sidebar's anchor), `escape unanswered` (with pressEscape, a
   *  press after the shell gave no answer in 10 s: launch-stall.ts), `ready`; or
   *  `<step> threw`. With Date.now() and the instance's data dir. */
  step?: (name: string, at: number, dataDir: string) => void
  /** Each Escape press that answered (or threw) in time: which (`Escape 1 of
   *  3`) and its outcome with its time (2.1.3-beta.38, lane SD38: a healthy
   *  start's baseline, for the stress spec). */
  press?: (press: string, reading: Reading<unknown>) => void
  /** A chunk the main process printed on stdout or stderr after
   *  electron.launch returned (before that, Playwright's call log holds it). */
  output?: (stream: 'stdout' | 'stderr', text: string) => void
  /** electron.launch's own limit in ms; absent, Playwright's default (3 min).
   *  Under the caller's hook budget, a launch that hangs throws, and the
   *  error's call log holds every line the process printed until then. */
  launchTimeoutMs?: number
  /** A start that failed AFTER electron.launch returned: called, and waited
   *  for (40 s at most), before the helper closes the app and removes its
   *  data dir, so the caller can read what that takes away (the app's
   *  processes, its own log). Not called when electron.launch itself threw
   *  (no app is left to close). It is given the start's error first, so a
   *  caller can keep it before any wait of its own. */
  beforeClose?: (dataDir: string, err: unknown) => Promise<void>
}

// Pre-seed a clean, setup-complete CONFIG so the first-run boot gates
// (pickBootGate priority chain in src/renderer/utils/bootGates.ts) don't block.
// Exported for a spec that seeds an older build's data on top (upgrade-migration.spec.ts).
export function seedCleanConfig(dataDir: string): void {
  const resources = path.join(dataDir, 'resources')
  // Resources subdirs the app expects (mirrors setResourcesDirectory()).
  for (const sub of ['CONFIG', 'insights', 'screenshots', 'skills', 'scripts', 'status']) {
    fs.mkdirSync(path.join(resources, sub), { recursive: true })
  }
  const config = path.join(resources, 'CONFIG')
  // loggingConsent: seen; machineName: set. codexAnswered: the app reads the
  // seed as a person who was asked about Codex and did not turn it on: Codex is
  // not set up, and the pages after an update neither switch it on nor list it
  // to finish. Codex's on/off itself is not saved here; a spec that needs Codex
  // on saves its own on/off over this file.
  // Every terminal is held by the session helper (2.1.3-beta.44). A run with
  // no helper beside out/main starts each one the usual way, and its tab says
  // it is not held in its note.
  fs.writeFileSync(
    path.join(config, 'settings.json'),
    JSON.stringify({ loggingConsentSeen: true, loggingConsentVersion: 2, localMachineName: 'e2e-host', codexAnswered: true }, null, 2),
  )
  // setupVersion is this build's own version (= package version): an earlier
  // version's CLI setup page was gated on it, and it is still stamped.
  //
  // lastSeenVersion is now compared against __APP_VERSION__ TOO (2026-08-21 —
  // it used to be compared against changelog[0].version, which is exactly the
  // bug that shipped a wall-of-text modal on every unreleased build; see
  // setup/update-due.ts). So it must be seeded from the package version, not
  // the changelog: the changelog head is AHEAD of the running version on any
  // build between two releases, which would read as an upgrade, open the pages
  // after an update, and block every test behind them.
  const appVersion = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf-8'),
  ).version as string
  fs.writeFileSync(
    path.join(config, 'app-meta.json'),
    JSON.stringify(
      {
        setupVersion: appVersion,
        lastSeenVersion: appVersion,
        hasCreatedFirstConfig: true,
        accountGateDecided: true,
        // The one short setup (setup/due.ts, bootGates 'setup') is due only for
        // a computer the app was never used on: this mark says it was finished,
        // or it would cover the window of every e2e run.
        setupDone: appVersion,
        onboardingAppVersion: appVersion,
      },
      null,
      2,
    ),
  )
  // A GitHub config with authProfiles empty, so the "No auth profiles yet"
  // empty-state surfaces.
  fs.writeFileSync(
    path.join(config, 'github-config.json'),
    JSON.stringify({ ...emptyGitHubConfig(), seenOnboardingVersion: 'permanent' }, null, 2),
  )
}

/** Where a start whose Escape press did not answer keeps its readings: the running test's output folder (test-results, whose launch-stall files the
 *  Remote helper e2e jobs upload), or test-results itself outside a test; named by the start's data dir, so two starts in one test keep both. Written
 *  with fs.promises, so that pressOrRead's limit can cut it short (a synchronous write could not be), and from outputDir, not outputPath: Playwright's
 *  outputPath makes the folder with a synchronous mkdir of its own. */
async function keepStallReadings(dataDir: string, readings: KeptReadings): Promise<string> {
  const name = `launch-stall-${path.basename(dataDir)}.json`
  let dir: string
  try {
    dir = test.info().outputDir
  } catch {
    dir = path.join(REPO_ROOT, 'test-results')
  }
  await fs.promises.mkdir(dir, { recursive: true })
  const file = path.join(dir, name)
  await fs.promises.writeFile(file, JSON.stringify(readings, null, 2))
  return file
}

/** pressOrRead's calls for one start (launch-stall.ts): the press, and what is read when it does not answer, scrubbed as the Snap
 *  e2e's evidence is (launch-evidence.ts), as the readings go into an artifact anyone can download. */
function stallCalls(app: ElectronApplication, page: Page, dataDir: string, reach: (name: string) => void): StallCalls {
  const scrub = localEvidenceScrub(dataDir, REPO_ROOT)
  const clean = (s: string): string => scrubEvidence(s, scrub)
  return {
    press: () => page.keyboard.press('Escape'),
    // Not a bare 1 (2.1.3-beta.38, lane SD38: the readings that decide each hypothesis). Main (readMainState): each window's state and
    // bounds, whether its page is loading or crashed, its web contents and its disable-features switch; no keys, as Playwright's never pass
    // main's before-input-event. The page: its visibility, document.hasFocus(), the keys its window listeners saw since the press, its long
    // tasks of the last 10 s. Then its frames for a second. A window not focused is no candidate on its own: every e2e window is shown
    // inactive and off every display (src/main/index.ts, E2E_HEADLESS).
    main: () => app.evaluate(readMainState),
    // The page's read (also each key probe's, from its send), and the two key probes that follow the readings (keyProbeCalls).
    ...keyProbeCalls(app, page),
    frames: () => page.evaluate(countFrames, FRAME_WINDOW_MS),
    processes: () => appProcesses(app.process().pid, READING_LIMIT_MS, clean),
    appLog: () => appLogTail(path.join(dataDir, 'debug', 'app.log'), clean),
    keep: (readings) => keepStallReadings(dataDir, readings),
    scrub: clean,
    step: reach,
  }
}

/** The page's read and the stall's two key probes (launch-stall.ts, SD38 round 2): PROBE_KEY through main's webContents.sendInputEvent on the
 *  page's own window (the native input path, which no DevTools session carries), and through a fresh DevTools session of the page (not
 *  Playwright's own, whose press is the one held). Each lets go of the handle or session it opened without waiting on it: a hung release
 *  must not hold the stall's readings. Exported for the stress spec, which runs the same probes on a healthy start: the baseline a stall's
 *  probes are read against. */
export function keyProbeCalls(app: ElectronApplication, page: Page): Pick<StallCalls, 'renderer' | 'nativeKey' | 'devtoolsKey'> {
  return {
    renderer: (pressedAt) => page.evaluate(readPageState, { pressedAt, windowMs: LONG_TASK_WINDOW_MS, slackMs: KEY_SLACK_MS }),
    nativeKey: async () => {
      const win = await app.browserWindow(page)
      try {
        return await win.evaluate(sendNativeKey, PROBE_KEY)
      } finally {
        void win.dispose().catch(() => {})
      }
    },
    devtoolsKey: async () => {
      const session = await page.context().newCDPSession(page)
      try {
        return await sendDevtoolsKey((method, params) => session.send(method, params), PROBE_KEY, PROBE_KEY_CODE)
      } finally {
        void session.detach().catch(() => {})
      }
    },
  }
}

export async function launchIsolatedApp(opts?: {
  /** Seed extra files into the isolated data dir AFTER the clean config and
   *  BEFORE launch — e.g. an account profiles.json or a restored session-state.
   *  Receives the data dir root. */
  seedExtra?: (dataDir: string) => void
  /** Environment for this app instance on top of the isolated one
   *  (isolated-env.ts; after seedExtra, so it can name files seeded there). A
   *  key set here replaces the runner's whatever its case (Windows keeps
   *  `Path`, and two spellings in one environment block leave which one wins
   *  to chance); `undefined` removes it. */
  env?: (dataDir: string) => Record<string, string | undefined>
  /** The folders made in the instance's home (isolated-env.ts HOME_FOLDERS by
   *  default): a spec that reads what the app makes there leaves one out. */
  homeFolders?: readonly string[]
  /** Diagnostics only (LaunchProbe): nothing in it changes a start that finishes. */
  probe?: LaunchProbe
  /** Arguments for Electron before the app's path (Electron reads a `-r`
   *  module only there): an experiment's arm (2.1.3-beta.38, lane SD38, the
   *  Escape stall stress spec). None by default. */
  electronArgs?: string[]
  /** Presses Escape three times once the shell has drawn, each press raced
   *  against 10 s (launch-stall.ts), as every start did until 2.1.3-beta.42:
   *  for the study of the press that is not answered
   *  (escape-stall-stress.spec.ts) alone. No other start presses a key (#840). */
  pressEscape?: boolean
}): Promise<IsolatedApp> {
  sweepStaleTempDirs()
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-'))
  seedCleanConfig(dataDir)
  opts?.seedExtra?.(dataDir)
  const probe = opts?.probe
  let step = 'seeded'
  const reach = (name: string): void => {
    step = name
    probe?.step?.(name, Date.now(), dataDir)
  }
  reach('seeded')
  // The app, once electron.launch has returned: a start that fails after it
  // (firstWindow, the page load, the shell's anchor) must not leave it running.
  let app: ElectronApplication | undefined
  try {
    reach('launch')
    app = await electron.launch({
      args: [...(opts?.electronArgs ?? []), APP_PATH, `--user-data-dir=${path.join(dataDir, 'electron-userdata')}`],
      // P3.16 (M7): a home of its own inside dataDir, so a session's files under
      // the home never land in the runner's real one (isolated-env.ts). Written
      // in the call itself, where tests/unit/e2e-isolated-env.test.ts reads it.
      env: isolatedLaunchEnv(dataDir, opts?.env?.(dataDir) ?? {}, process.env, opts?.homeFolders),
      ...(probe?.launchTimeoutMs !== undefined ? { timeout: probe.launchTimeoutMs } : {}),
    })
    reach('launched')
    keepVisionLines(app)
    keepQuitLines(app)
    const output = probe?.output
    if (output) {
      const child = app.process()
      child.stdout?.on('data', (b: Buffer) => output('stdout', b.toString('utf8')))
      child.stderr?.on('data', (b: Buffer) => output('stderr', b.toString('utf8')))
    }
    const page = await app.firstWindow()
    reach('window')
    await page.waitForLoadState('domcontentloaded')
    reach('loaded')
    keepPageEvents(app, page)
    // Diagnostics only (2.1.3-beta.38, lane SD38; launch-stall.ts): from load,
    // the page keeps the keys its window sees, its visibility changes and its
    // long tasks, so a press that is not answered says whether its key ever
    // reached the page. Bounded, its outcome dropped: a start that finishes
    // is the same.
    await bounded(() => page.evaluate(installPageWatch), READING_LIMIT_MS)
    // Deterministic readiness: the sidebar's Saved TAB (which carries the
    // data-tour="new-config" tour anchor since the two-mode panel) renders once
    // the shell has hydrated and no setup covers it (the seeded marks say none is due).
    // NOT button[title="Settings"] — that title no longer exists on the nav item,
    // so the wait could only ever time out.
    await page.waitForSelector('[data-tour="new-config"]', { timeout: 20000 })
    reach('shell')
    // Again where the app loaded its page again at its start (#816, window-hears.ts); where it did not, the page has its watch and nothing is done.
    await bounded(() => page.evaluate(installPageWatch), READING_LIMIT_MS)
    // Dismiss any first-run boot-gate surface (what's-new / training) the seed
    // didn't fully suppress, so its backdrop can't intercept clicks in tests.
    // By its own button (boot-surfaces.ts), and nothing when none stands: a
    // start presses no key (#840: on Windows runners a press at times got no
    // answer, and the start failed with nothing to close). Only what stands
    // now is closed, not a surface that comes up later.
    const closed = await closeBootSurfaces(page)
    if (closed.length) console.log(`[e2e] first-run surfaces closed: ${closed.join(', ')}`)
    // The stall study's presses (pressEscape). Each is raced against 10 s
    // (launch-stall.ts): Playwright sends a key press with no limit of its own,
    // and one that never answered held a start for its test's whole limit with
    // nothing kept (CI run 49049037190). A press that answers, or fails, is as
    // before; one that does not answer is read (main, the renderer, the app's
    // processes, its log), probed (a no-op key through main's native path, then
    // a fresh DevTools session) and thrown as a LaunchStallError naming the step.
    if (opts?.pressEscape) {
      const calls = stallCalls(app, page, dataDir, reach)
      for (let i = 0; i < 3; i++) {
        const label = `Escape ${i + 1} of 3`
        const pressed = await pressOrRead(calls, label)
        probe?.press?.(label, pressed)
        await page.waitForTimeout(150)
      }
    }
    reach('ready')
    return { app, page, dataDir }
  } catch (err) {
    probe?.step?.(`${step} threw`, Date.now(), dataDir)
    // A launched app that did not get ready stays running, with its shell, and
    // its data dir stays, until the job ends: close it as a finished test
    // does, after the caller has read what the close takes away.
    if (app) {
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          probe?.beforeClose?.(dataDir, err),
          new Promise<void>((resolve) => { timer = setTimeout(resolve, 40_000) }),
        ])
      } catch {
        /* diagnostics only */
      }
      if (timer) clearTimeout(timer)
      await closeIsolatedApp({ app, dataDir }).catch(() => {})
      // SD38: a press that was never answered rejects at the close (or
      // answered late, during the caller's read): keep when, beside the
      // readings, bounded. The error itself was built before any of this.
      if (err instanceof LaunchStallError) await settleStall(err, (r) => keepStallReadings(dataDir, r), SETTLE_LIMIT_MS)
    }
    throw err
  }
}

/** How a close ended the app, and the app's log from its quit on (read before the data dir goes, scrubbed): a spec that holds a graceful quit to
 *  account reads these. `log.fromQuit` is false when the app never wrote 'App quitting...' (it was ended by the tree kill). */
export interface AppClosed {
  quit: QuitReading
  /** `ownPartMs`, only for a close given `endWaitMs`: how long the app's own part of its quit took by this log (quit-reading.ts quitOwnPart), null
   *  when not read. */
  log: { fromQuit: boolean; lines: string[]; ownPartMs?: number | null }
}

/**
 * End the app as a crash ends it, with no quit, for a spec that then starts it again on the same folder or writes its files: its tree is ended
 * as closeIsolatedApp ends it, and waited for until it is gone (app-end.ts waitAppGone). Throws, naming what still runs, when it is not.
 */
export async function endAppHard(a: Pick<IsolatedApp, 'app' | 'dataDir'>): Promise<void> {
  let child: EndedChild
  try {
    child = a.app.process()
  } catch {
    return // no process to end
  }
  const watch = watchClose(child)
  const since = startedAbout(a.dataDir)
  const named = killProcessTree(child.pid, since, treeKillMayEndRoot(child))
  try {
    a.app.process().kill('SIGKILL') // the root by its own handle too, should the tree kill have missed it
  } catch {
    /* already gone */
  }
  // Linux and macOS: the group kill names no id, so the group itself is waited for.
  const reached = process.platform === 'win32' ? named : child.pid === undefined ? [] : [-child.pid]
  const paths = localEvidenceScrub(a.dataDir, REPO_ROOT)
  await waitAppGone({ child, watch, reached, alive, since, scrub: (s) => scrubEvidence(s, paths) })
}

/** `keepDataDir`: the app ends as any does, with its readings, and its data dir stays: for a spec that starts the app again on the same folder
 *  and removes it itself (upgrade-migration.spec.ts). `endWaitMs`: the close judges the app's own part by its log, so the app's end is waited for this
 *  long after the second quit, and the part and the end after it are printed (services-sentinel-v4.spec.ts). Not for a close in a hook: the hook's
 *  30 s do not hold it. */
export async function closeIsolatedApp(a: (Pick<IsolatedApp, 'app' | 'dataDir'> & Partial<IsolatedApp>) | undefined, opts: { keepDataDir?: boolean; endWaitMs?: number } = {}): Promise<AppClosed | undefined> {
  if (!a) return undefined
  // A graceful close can hang indefinitely when the test left a live PTY session
  // running (the shell keeps the app alive), which blows the afterAll hook
  // timeout and fails an otherwise-passing run. So it is bounded, then killed.
  let pid: number | undefined
  let child: EndedChild | undefined
  let exitAt: number | null = null
  try {
    child = a.app.process()
    pid = child.pid
    a.app.process().once('exit', () => { exitAt = Date.now() })
  } catch {
    /* process already gone */
  }
  const watch = child && watchClose(child)
  // The quit is the app's own (app-end.ts quitApp, issue 801): Playwright's app.close() is ONE quit, which the app holds behind its close dialog while
  // a tab is open, so a close of such an app sat out its 5 s and ended in the tree kill with no 'App quitting...'. The first quit goes through evaluate,
  // the second through app.close() (the coordinator lets a second quit through); the two waits are the 5 s it always had.
  let quit: QuitReading = { how: 'already ended', ms: 0 }
  const firstQuitAt = Date.now()
  if (child && watch) {
    try {
      quit = await quitApp({
        child,
        watch,
        firstQuit: () => a.app.evaluate(({ app }) => { setTimeout(() => app.quit(), 0) }),
        secondQuit: () => a.app.close(),
        endWaitMs: opts.endWaitMs,
        say: (line) => console.warn(line),
      })
    } catch {
      /* ignore */
    }
  }
  // Tree-kill: a plain root-process kill leaves node-pty's shell (+ conhost on
  // Windows) alive, still holding handles inside dataDir (#487 audit).
  const ended = killProcessTree(pid, startedAbout(a.dataDir), treeKillMayEndRoot(child))
  try {
    a.app.process().kill()
  } catch {
    /* already gone */
  }
  const scrub = localEvidenceScrub(a.dataDir, REPO_ROOT)
  // Playwright waits at the worker's end for this process's `close`, which a
  // program that outlived the app and holds its output keeps back: name it here
  // (app-end.ts). Before the data dir goes, as a program holding it holds that too.
  if (child && watch) {
    // The one list the reading makes is kept: when the output stayed held, the app's own vision browser (a crashed
    // app never ended it) is ended from that list, in what is left of the list's limit (vision-leftover.ts), and so is a
    // read its helper left (tools-leftover.ts): one deadline for both.
    const listed = keepList()
    const since = startedAbout(a.dataDir)
    const came = await readAppEnd({ child, watch, since, ended, scrub: (s) => scrubEvidence(s, scrub), say: (line) => console.warn(line), list: listed.list })
    if (!came) {
      const endTree = taskkillTree(listed.leftMs)
      endLeftoverVisionBrowser(a.app, listed, endTree)
      if (process.platform === 'win32' && pid !== undefined) {
        endToolsLeftovers(survivors(listed.rows, { appPid: pid, ended, since, self: process.pid }), listed.rows, (line) => console.warn(line), endTree)
      }
    }
  }
  // The app's log from its quit on, while the data dir is there: 'App quitting...' and the teardown's lines after it say the quit ran.
  let log: AppClosed['log'] = { fromQuit: false, lines: [] }
  let part: ReturnType<typeof quitOwnPart> = null
  let windowSaid: string[] = []
  try {
    const text = fs.readFileSync(path.join(a.dataDir, 'debug', 'app.log'), 'utf8')
    log = appLogFromQuit(text, (s) => scrubEvidence(s, scrub))
    part = quitOwnPart(text)
    windowSaid = windowCheckLines(text, scrub)
  } catch {
    /* no log to read: the quit's reading stands alone */
  }
  if (opts.endWaitMs !== undefined) {
    log.ownPartMs = part ? part.to - part.from : null
    console.warn(quitOwnPartLine(part, { firstQuitAt, exitAt, how: quit.how }))
  }
  // What the will-quit hold did, at every close (app-end.ts quitHoldLines): that it ended because the terminals had, or at its bound, is in the run's log.
  for (const line of quitHoldLines(quitLines.get(a.app)?.lines() ?? null, log)) console.warn(scrubEvidence(line, scrub))
  // What a start that did not go as usual leaves for a test that failed on it: what the window check said, and what happened to the page after its first load.
  for (const line of windowSaid) console.warn(`[app-window] ${line}`)
  for (const line of pageEvents.get(a.app) ?? []) console.warn(`[app-page] ${scrubEvidence(line, scrub)}`)
  // A close nothing ended (neither quit): where the teardown got to, once, so the next run names the step it stopped at.
  if (quit.how === 'no end') for (const line of noEndLines(log)) console.warn(line)
  if (opts.keepDataDir) return { quit, log }
  // Remove ONLY the unique mkdtemp dir we created — never a parent/shared path.
  // Retry across the brief window where a just-killed shell's handle (or
  // Windows' own conhost teardown) hasn't released the directory yet; on final
  // failure, warn with the leaked path and its size instead of swallowing it --
  // a silent catch here is exactly what let a leaked dir go unnoticed and
  // accumulate forever (#487 audit).
  try {
    fs.rmSync(a.dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  } catch (err) {
    const size = dirSizeBestEffort(a.dataDir)
    console.warn(
      `[e2e] failed to remove isolated data dir ${a.dataDir}` +
        `${size != null ? ` (~${(size / (1024 * 1024)).toFixed(1)} MB leaked)` : ''}: ${(err as Error).message}`,
    )
  }
  return { quit, log }
}

/** Best-effort recursive size of a directory, for the leak warning above. Never
 *  throws -- an inaccessible file just doesn't count toward the total. */
function dirSizeBestEffort(dir: string): number | null {
  let total = 0
  const stack = [dir]
  try {
    while (stack.length) {
      const cur = stack.pop() as string
      for (const name of fs.readdirSync(cur)) {
        const full = path.join(cur, name)
        try {
          const stat = fs.statSync(full)
          if (stat.isDirectory()) stack.push(full)
          else total += stat.size
        } catch {
          /* skip files that vanish mid-walk or refuse a stat */
        }
      }
    }
    return total
  } catch {
    return null
  }
}

/** Each launched app's vision browser start lines, read from its own output
 *  from its launch on (vision-leftover.ts). */
const visionLines = new WeakMap<ElectronApplication, ReturnType<typeof visionLineKeeper>>()

function keepVisionLines(app: ElectronApplication): void {
  try {
    const keeper = visionLineKeeper()
    app.process().stdout?.on('data', (b: Buffer) => keeper.add(b.toString('utf8')))
    visionLines.set(app, keeper)
  } catch {
    /* no output to read: nothing is ended for it at its close */
  }
}

/** Each launched app's '[quit]' lines, read from its own output from its launch on (app-end.ts quitHoldLines). */
const quitLines = new WeakMap<ElectronApplication, ReturnType<typeof lineKeeper>>()

function keepQuitLines(app: ElectronApplication): void {
  try {
    const stdout = app.process().stdout
    if (!stdout) return // no output to read: no keeper, so the close says it was not read (a keeper never fed would read as a hold of none)
    const keeper = lineKeeper(QUIT_LINE)
    stdout.on('data', (b: Buffer) => keeper.add(b.toString('utf8')))
    quitLines.set(app, keeper)
  } catch {
    /* no output to read: the close says it was not read, never that the hold was none */
  }
}

/** What happened to each launched app's page after its first load: it crashed, an error no code caught, or it navigated (a page loaded again). Said at the close. */
const pageEvents = new WeakMap<ElectronApplication, string[]>()
const PAGE_EVENTS_MAX = 8

function keepPageEvents(app: ElectronApplication, page: Page): void {
  const loadedAt = Date.now()
  const lines: string[] = []
  const keep = (what: string): void => { if (lines.length < PAGE_EVENTS_MAX) lines.push(`${Date.now() - loadedAt} ms after its first load: ${what}`) }
  page.on('crash', () => keep('it crashed'))
  page.on('pageerror', (err) => keep(`an error no code caught: ${String(err?.message ?? err).replace(/\s+/g, ' ').slice(0, 300)}`))
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) keep('it navigated') })
  pageEvents.set(app, lines)
}

/** For a spec that launches its app itself (electron.launch): the lines its close reads, kept from its launch on as launchIsolatedApp keeps them.
 *  Called right after the launch; without it the close says the will-quit hold was not read. */
export function keepAppLines(app: ElectronApplication): void {
  keepVisionLines(app)
  keepQuitLines(app)
}

/** The one process list the close reads (app-end.ts readAppEnd), kept for the end of what the app left: its own vision browser, its helper's Hyper-V read. */
interface KeptList {
  /** What the list answered; none when it could not be read. */
  rows: readonly Running[]
  /** Why it could not be read. */
  error: unknown
  /** What was left of the list's limit when it answered: the end's own limit (the close's sum counts the two as one, END_LIST_LIMIT_MS). */
  leftMs: number
  list: (limitMs: number) => Promise<Running[]>
}

function keepList(): KeptList {
  const kept: KeptList = {
    rows: [],
    error: null,
    leftMs: 0,
    list: async (limitMs) => {
      const began = Date.now()
      try {
        const rows = await listRunning(limitMs)
        kept.rows = rows
        return rows
      } catch (err) {
        kept.error = err
        throw err
      } finally {
        kept.leftMs = limitMs - (Date.now() - began)
      }
    },
  }
  return kept
}

/** After the tree kill, for an app whose output stayed held (a crash: it never ended its vision browser, which was given
 *  that output): the browser its own output named, ended by that start, from the list the close read. Windows only; Linux
 *  and macOS end theirs before the group kill (killProcessTree). Never throws. */
function endLeftoverVisionBrowser(app: ElectronApplication, listed: KeptList, endTree: (pid: number) => void): void {
  try {
    const kept = visionLines.get(app)
    if (!kept) return
    endVisionLeftovers(visionStarts(kept.lines()), (line) => console.warn(line), {
      platform: process.platform,
      browsers: () => {
        if (listed.error) throw listed.error
        return browserProcesses(listed.rows)
      },
      endTree,
    })
  } catch {
    /* diagnostics and clean-up only */
  }
}
