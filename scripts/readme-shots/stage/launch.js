// README staging: start or stop the app on a seeded staging root (WP2 PR 4,
// P4.11 review C-4), the installed app or a built folder run by Electron. It is
// how the Feature Guide is recorded and checked (scripts/guide-walks) and how
// the app is measured (scripts/perf): there is no start on the operator's real
// environment.
//
//   CCC_STAGE_ROOT=<root> node launch.js start [--port 9335] [--size 1600x1100]
//   CCC_STAGE_ROOT=<root> node launch.js stop
//
// The root must pass stage-root.js's rules and already carry its marker (the
// seed makes it). The app runs with the training tool's isolated launch
// environment (scripts/capture-env.ts, captureLaunchEnv on the staging data
// folder): CCC_E2E_DATA_DIR, USERPROFILE/HOME, LOCALAPPDATA/APPDATA and the
// temp folder inside the root; every PATH folder holding a real claude or
// codex removed and the staging fake CLIs first; CODEX_HOME and
// CLAUDE_CONFIG_DIR removed; Electron's --user-data-dir and the working folder
// inside the root; every child's proxy a dead loopback port (loopback stays
// direct). capture-env.ts is bundled with the checkout's own esbuild (pinned
// by the lockfile). It refuses while any app instance runs. The window is
// sized from the main process over the Node inspector (session 0 clamps a
// renderer resize to its small desktop). `stop` ends only the process tree it
// started (the app says itself that it is the one, or its pid, path and start
// time are checked).
'use strict'

const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn, execFileSync } = require('child_process')
const S = require('./stage-root')
const { withMain, mainEval } = require('../../perf/main-inspector.cjs')

const REPO = path.resolve(__dirname, '..', '..', '..')
const DEAD_PROXY = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' }

/** The installed app: CCC_STAGE_APP_EXE, else its default per-user install. */
function installedExe(env) {
  if (env.CCC_STAGE_APP_EXE) return path.resolve(env.CCC_STAGE_APP_EXE)
  const local = env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local')
  return path.join(local, 'Programs', 'AI Code Conductor', 'AI Code Conductor.exe')
}

/** `home` as the app's home, with the folders a Windows home has: its variables. */
function homeAt(home) {
  const local = path.join(home, 'AppData', 'Local')
  const roaming = path.join(home, 'AppData', 'Roaming')
  for (const d of [path.join(home, '.claude'), local, roaming]) fs.mkdirSync(d, { recursive: true })
  return { USERPROFILE: home, HOME: home, LOCALAPPDATA: local, APPDATA: roaming }
}

/**
 * The launch, without starting anything: the staging layout (checked), the
 * exe, its arguments, environment and working folder. `captureLaunchEnv` is
 * capture-env.ts's (passed in, so a test gives the module's own). Throws
 * StageRefusal.
 */
function planLaunch(env, captureLaunchEnv, opts = {}) {
  const stage = S.resolveStage(env)
  S.ensureMarker(stage.ROOT, { create: false })
  const port = opts.port || 9335
  const inspectPort = opts.inspectPort || 9229
  const launchEnv = captureLaunchEnv(stage.DATA, { ...env, ...DEAD_PROXY })
  // CCC_STAGE_HOME (the Feature Guide recordings): the app's home is that folder, where the seed writes what a
  // home holds, so a path of it that the app shows names it. Without it, the capture's own home.
  if (env.CCC_STAGE_HOME) Object.assign(launchEnv, homeAt(stage.HOME))
  for (const k of ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'CCC_E2E_DATA_DIR']) {
    if (!launchEnv[k] || !S.sameOrInside(launchEnv[k], stage.ROOT)) throw new S.StageRefusal(`the launch environment's ${k} is not inside the staging root`)
  }
  const userData = path.join(stage.DATA, 'electron-userdata')
  return {
    stage,
    exe: installedExe(env),
    // CCC_STAGE_SCALE (the Feature Guide recordings): the app draws at this
    // many pixels to one, as on a sharp display, so a part can be shown large.
    // CCC_STAGE_APP_DIR (guide-itself.cjs): the exe is Electron itself, and
    // this is the built app's folder it runs.
    args: [...(env.CCC_STAGE_APP_DIR ? [path.resolve(env.CCC_STAGE_APP_DIR)] : []), `--remote-debugging-port=${port}`, `--inspect=${inspectPort}`, `--user-data-dir=${userData}`, ...(env.CCC_STAGE_SCALE ? [`--force-device-scale-factor=${Number(env.CCC_STAGE_SCALE)}`] : [])],
    env: launchEnv,
    cwd: stage.DATA,
    port,
    inspectPort,
  }
}

/** capture-env.ts, bundled with the checkout's esbuild into the runner folder. */
function loadCaptureEnv(stage) {
  let esbuild
  try { esbuild = require(path.join(REPO, 'node_modules', 'esbuild')) } catch { throw new S.StageRefusal(`no esbuild in ${REPO}\\node_modules (run npm ci in the checkout first)`) }
  fs.mkdirSync(stage.RUNNER, { recursive: true })
  const out = path.join(stage.RUNNER, 'capture-env.cjs')
  esbuild.buildSync({ entryPoints: [path.join(REPO, 'scripts', 'capture-env.ts')], bundle: true, platform: 'node', format: 'cjs', target: 'node20', outfile: out, logLevel: 'silent' })
  return require(out).captureLaunchEnv
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const getJson = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => { let b = ''; res.on('data', (c) => { b += c }); res.on('end', () => { try { resolve(JSON.parse(b)) } catch (e) { reject(e) } }) }).on('error', reject)
})

function appRunning() {
  if (process.platform !== 'win32') return false
  const out = execFileSync('tasklist', ['/fi', 'IMAGENAME eq AI Code Conductor.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true })
  return /AI Code Conductor\.exe/i.test(out)
}

/** The main window resized from the main process (the inspector), as the VM run did. */
async function sizeWindow(inspectPort, w, h) {
  const body = `const bw = require("electron").BrowserWindow.getAllWindows().filter(b => b.isVisible()).sort((a, b) => b.getBounds().width - a.getBounds().width)[0]; bw.unmaximize(); bw.setBounds({ x: 0, y: 0, width: ${Number(w)}, height: ${Number(h)} }); return JSON.stringify(bw.getContentBounds())`
  return withMain((cdp) => mainEval(cdp, body), inspectPort)
}

async function start(argv) {
  const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined }
  const stage = S.resolveStage(process.env)
  S.ensureMarker(stage.ROOT, { create: false })
  const plan = planLaunch(process.env, loadCaptureEnv(stage), { port: Number(opt('--port')) || 9335 })
  if (!fs.existsSync(plan.exe)) throw new S.StageRefusal(`no installed app at ${plan.exe}`)
  if (appRunning()) throw new S.StageRefusal('an app instance is already running: one app at a time')
  const startedAt = new Date(Date.now() - 1000).toISOString()
  const child = spawn(plan.exe, plan.args, { env: plan.env, cwd: plan.cwd, detached: true, stdio: 'ignore', windowsHide: false })
  child.unref()
  const rec = { pid: child.pid, port: plan.port, exe: plan.exe, dataDir: plan.stage.DATA, startedAt, inspectPort: plan.inspectPort }
  fs.writeFileSync(S.launchRecordPath(plan.stage), JSON.stringify(rec, null, 2))
  let up = false
  for (let i = 0; i < 60 && !up; i++) { await sleep(1000); try { await getJson(`http://127.0.0.1:${plan.port}/json/version`); up = true } catch { /* not yet */ } }
  console.log(`started pid ${child.pid}; debug port ${plan.port} ${up ? 'up' : 'NOT UP'}; data ${plan.stage.DATA}`)
  const size = (opt('--size') || '1600x1100').split('x').map(Number)
  if (up) {
    await sleep(4000)
    try { console.log('window: ' + (await sizeWindow(plan.inspectPort, size[0], size[1]))) } catch (e) { console.log('window not sized: ' + e.message) }
  }
}

/** What is said of a recorded pid that is not the app: what was recorded, and
 *  what was found under it, so that the next time says why. */
function notOursLine(rec, ident) {
  return `pid ${rec.pid} is not the app launch.js started (ended, or another process now): not touched; recorded ${JSON.stringify({ exe: rec.exe, startedAt: rec.startedAt })}, found ${JSON.stringify(ident)}`
}

/** What has the recorded pid now (S.processIdentity). A look that failed is
 *  made again, and after the third the stop fails: an app left open would be
 *  in the way of the next start. */
function recordedNow(rec) {
  for (let i = 0; i < 3; i++) {
    const ident = S.processIdentity(rec.pid)
    if (ident !== undefined) return ident
  }
  throw new Error(`it could not be told whether pid ${rec.pid} is the app launch.js started: the look for it failed three times`)
}

/** Who the app is, by its own word over the inspector `start` opened. */
const askMain = (port) => withMain((cdp) => mainEval(cdp, 'return { pid: process.pid, exe: process.execPath }'), port)

/** The app on the recorded inspector port says it is the recorded process. Asked
 *  first, since no program is started for it; without its word (no answer,
 *  another process) stop looks at the recorded pid (recordedNow). The limit is
 *  round the whole question, the connection too: one cut in the middle of an
 *  answer never settles. */
async function saysItIsOurs(rec, ask = askMain) {
  if (!rec.inspectPort) return false
  let timer
  const late = new Promise((resolve) => { timer = setTimeout(resolve, 5000) })
  try {
    const me = await Promise.race([ask(rec.inspectPort), late])
    return !!me && me.pid === rec.pid && S.same(String(me.exe), rec.exe)
  } catch { return false } finally { clearTimeout(timer) }
}

const endApp = (rec) => {
  if (process.platform === 'win32') endTreeWin(rec)
  else process.kill(-rec.pid, 'SIGTERM') // its own process group (started detached)
}

async function stop(ask, end = endApp) {
  const stage = S.resolveStage(process.env)
  S.ensureMarker(stage.ROOT, { create: false })
  const rec = S.readLaunchRecord(stage)
  // PIDs are reused, so the app itself says that it is the recorded one (its
  // pid and program). Without its word, what has the pid now must be the
  // recorded program (its command on macOS and Linux), started no earlier than
  // the record.
  const itsWord = await saysItIsOurs(rec, ask)
  if (!itsWord) {
    const ident = recordedNow(rec)
    if (!S.isRecordedProcess(rec, ident)) { console.log(notOursLine(rec, ident)); return }
  }
  end(rec)
  console.log(`ended the app's tree (pid ${rec.pid}; known by ${itsWord ? 'its own word' : 'a look at the process'})`)
}

/**
 * End the recorded app's process tree on Windows (taskkill /T /F). taskkill
 * exits non-zero when a process of the tree is gone by the time it reaches it
 * (a terminal's console host ending with its shell, say: most stops on the
 * test VM hit this), so a non-zero exit is a failure only when the app itself
 * is still running afterwards (ten looks, half a second apart; one that could
 * not be told counts as running, and takes up to 20 s). A process that is no
 * longer in the app's tree when taskkill walks it is not touched here.
 * deps (for the unit suite): exec, stillRunning(), wait(ms), log(line).
 * Returns taskkill's exit code.
 */
function endTreeWin(rec, deps = {}) {
  const exec = deps.exec || execFileSync
  const stillRunning = deps.stillRunning || (() => { const ident = S.processIdentity(rec.pid); return ident === undefined || S.isRecordedProcess(rec, ident) })
  const wait = deps.wait || ((ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms))
  const log = deps.log || ((line) => console.log(line))
  try {
    exec('taskkill', ['/T', '/F', '/PID', String(rec.pid)], { stdio: 'ignore', windowsHide: true, timeout: 60000 })
    return 0
  } catch (e) {
    for (let i = 0; i < 10 && stillRunning(); i++) wait(500)
    if (stillRunning()) throw new Error(`taskkill exited ${e.status} and the app (pid ${rec.pid}) is still running`)
    log(`taskkill exited ${e.status}: part of the tree had already ended; the app itself has ended`)
    return e.status
  }
}

module.exports = { planLaunch, installedExe, DEAD_PROXY, endTreeWin, appRunning, notOursLine, saysItIsOurs, stop }

if (require.main === module) {
  const [cmd, ...rest] = process.argv.slice(2)
  // stop ends this script itself: a question nobody answered would keep it open.
  Promise.resolve()
    .then(() => (cmd === 'start' ? start(rest) : cmd === 'stop' ? stop().then(() => process.exit(0)) : (console.error('usage: node launch.js start|stop'), process.exit(64))))
    .catch((e) => {
      if (e instanceof S.StageRefusal) { console.error('refusing: ' + e.message); process.exit(2) }
      console.error(e && e.stack ? e.stack : e)
      process.exit(1)
    })
}
