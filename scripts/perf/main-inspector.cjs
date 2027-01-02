// Performance harness (scripts/perf, see README.md): read the app's MAIN process through its Node
// inspector, on the port launch.js starts the installed app with (--inspect, default 9229).
//
// Reads only, except what the beta.33 probes need (README.md, "The beta.33 probes"): installProbe
// wraps main's fs.readFileSync to count the .claude.json reads (lib/page-probes.cjs), frames
// records the browser's tracing for a few seconds, and focus gives the window focus, takes it, or
// opens and closes a small second window to take it.
//
// A snapshot is: the app's own list of its processes with their CPU and memory
// (app.getAppMetrics: it names each utility process by the serviceName it was forked with, which the
// command line does not show), which process draws which window (webContents), the kinds of handle
// keeping main's loop alive, and main's memory. A profile is a sampling CPU profile of main (its busy
// share is the main thread's: Electron runs Node's loop inside its own, so
// performance.eventLoopUtilization reads zero there). Main is bundled (out/main/index.js and its
// chunks) but neither minified nor source-mapped, so function names, and the top-level function or
// class each frame sits in (`sources`), are how report.cjs attributes it to services (service-map.json).
//
//   node main-inspector.cjs snapshot <out.json>
//   node main-inspector.cjs profile <seconds> <out.cpuprofile>
//   node main-inspector.cjs sources <out.json>   the main bundle's files, for naming frames
//   node main-inspector.cjs shown [timeoutSec]   poll until the window shows (main's uptime then)
//   env CCC_STAGE_ROOT (the staging root the app was started on), CCC_PERF_INSPECT_PORT (default 9229)
//
// Run on its own, it first checks that the inspector port is held by the app launch.js started on the
// staging root (pid, executable and start time from launch.js's record), and refuses otherwise.
'use strict'

const fs = require('fs')
const path = require('path')
const { Cdp, getJson, sleep, heapAfterGc } = require('./cdp-sample.cjs')
const PP = require('./lib/page-probes.cjs')

const port = () => Number(process.env.CCC_PERF_INSPECT_PORT) || 9229

async function withMain(fn, p = port()) {
  const list = await getJson(`http://127.0.0.1:${p}/json/list`)
  const target = list.find((t) => t.webSocketDebuggerUrl)
  if (!target) throw new Error(`no inspector target on port ${p}`)
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
  try { return await fn(cdp) } finally { cdp.close() }
}

/** An expression in main, with `require` (main's own) in scope. */
async function mainEval(cdp, body) {
  const expression = `(async () => { const require = process.mainModule ? process.mainModule.require.bind(process.mainModule) : globalThis.require; ${body} })()`
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true })
  if (r.exceptionDetails) throw new Error('main: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text))
  return r.result ? r.result.value : undefined
}

const SNAPSHOT = `
const { app, webContents, BrowserWindow } = require('electron')
const appMetrics = app.getAppMetrics().map((m) => ({
  pid: m.pid, type: m.type, name: m.name || null, serviceName: m.serviceName || null, creationTime: m.creationTime,
  cpuSec: m.cpu ? m.cpu.cumulativeCPUUsage : null, cpuPercent: m.cpu ? m.cpu.percentCPUUsage : null,
  idleWakeupsPerSecond: m.cpu ? m.cpu.idleWakeupsPerSecond : null,
  privateKb: m.memory ? m.memory.privateBytes : null, workingSetKb: m.memory ? m.memory.workingSetSize : null,
}))
const wcs = webContents.getAllWebContents().map((w) => {
  let pid = null; try { pid = w.getOSProcessId() } catch {}
  let visible = null; try { const bw = BrowserWindow.fromWebContents(w); visible = bw ? bw.isVisible() : null } catch {}
  return { id: w.id, type: w.getType(), url: String(w.getURL()).slice(0, 160), pid, visible }
})
const resources = {}
try { for (const r of process.getActiveResourcesInfo()) resources[r] = (resources[r] || 0) + 1 } catch {}
const mem = process.memoryUsage()
const probe = ${PP.call(PP.readMainProbe, ['globalThis'])}
return { t: Date.now(), pid: process.pid, appMetrics, webContents: wcs, resources, mem: { rssMb: mem.rss / 1048576, heapUsedMb: mem.heapUsed / 1048576, externalMb: mem.external / 1048576 }, probe }
`

async function snapshot(p = port()) { return withMain((cdp) => mainEval(cdp, SNAPSHOT), p) }

async function profile(seconds, p = port()) {
  return withMain(async (cdp) => {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
    await cdp.send('Profiler.start')
    await sleep(seconds * 1000)
    const r = await cdp.send('Profiler.stop', {}, 120000)
    await cdp.send('Profiler.disable').catch(() => {})
    return r.profile
  }, p)
}

/** The main bundle's files ({ 'index.js': text, 'chunks/<name>.js': text }), read from
 *  out/main inside app.asar (Electron's fs reads it). */
async function sources(p = port()) {
  return withMain((cdp) => mainEval(cdp, `
    const fs = require('fs'); const path = require('path')
    const dir = path.dirname(process.mainModule.filename)
    const files = {}
    for (const sub of ['', 'chunks']) {
      let names = []; try { names = fs.readdirSync(path.join(dir, sub)) } catch {}
      for (const n of names) if (n.endsWith('.js')) files[sub ? sub + '/' + n : n] = fs.readFileSync(path.join(dir, sub, n), 'utf8')
    }
    return { dir, files }`), p)
}

/** The restore reading's probe in main (lib/page-probes.cjs installRestoreProbe), installed once; returns when it was installed. */
async function installRestoreProbe(p = port()) {
  return withMain((cdp) => mainEval(cdp, `return ${PP.call(PP.installRestoreProbe, ['globalThis', "require('electron')"])}`), p)
}

/** What the restore probe has seen of the starts and of main's thread (null when it is not installed). */
async function readRestoreProbe(p = port()) {
  return withMain((cdp) => mainEval(cdp, `return ${PP.call(PP.readRestoreProbe, ['globalThis'])}`), p)
}

/** The restore probe's timer stopped. */
async function stopRestoreProbe(p = port()) {
  return withMain((cdp) => mainEval(cdp, `return ${PP.call(PP.stopRestoreProbe, ['globalThis'])}`), p)
}

/** The beta.33 probes' counters in main (lib/page-probes.cjs installMainProbe): installed once per
 *  app start; its counts ride every snapshot from then on (`probe`). From 2.1.3-beta.40 they include
 *  every file call and every message to the window (OPT40 PR 1), so electron is given too. */
async function installProbe(p = port()) {
  return withMain((cdp) => mainEval(cdp, `return ${PP.call(PP.installMainProbe, ["require('fs')", 'globalThis', 'undefined', "require('electron')"])}`), p)
}

/** Main's heap after a forced collection, over its inspector (cdp-sample.cjs heapAfterGc). */
async function heap(p = port()) { return withMain((cdp) => heapAfterGc(cdp), p) }

/** The app window's renderer: its webContents is the one showing renderer/index.html. */
const APP_WINDOW = `const { BrowserWindow, webContents } = require('electron')
const wc = webContents.getAllWebContents().find((w) => /renderer[\\\\/]index\\.html/.test(String(w.getURL())))
const win = wc ? BrowserWindow.fromWebContents(wc) : null`

/**
 * The browser's tracing for `ms` (the categories window-motion.spec.ts records), written by main to
 * `file`, and the app window renderer's pid, so the caller counts that process's frames
 * (lib/probes.cjs countFrames) and then removes the file.
 */
async function frames(ms, file, p = port()) {
  return withMain((cdp) => mainEval(cdp, `${APP_WINDOW}
    const { contentTracing } = require('electron')
    const pid = wc ? wc.getOSProcessId() : null
    await contentTracing.startRecording({ included_categories: ['disabled-by-default-devtools.timeline.frame', 'devtools.timeline', 'cc', 'viz'] })
    await new Promise((r) => setTimeout(r, ${Number(ms)}))
    await contentTracing.stopRecording(${JSON.stringify(String(file))})
    return { pid, ms: ${Number(ms)} }`), p)
}

/**
 * The window's focus, as window-motion.spec.ts sets it: 'focus' shows and focuses the app window;
 * 'blur' takes its focus; 'helper' opens a small second window that takes the focus (when blur
 * alone does not move the page); 'close-helper' closes it. Returns what main did.
 */
async function focus(action, p = port()) {
  const body = {
    focus: 'if (!win) return { ok: false }; win.show(); win.focus(); return { ok: true }',
    blur: 'if (!win) return { ok: false }; win.blur(); return { ok: true }',
    helper: `const { screen } = require('electron'); const area = screen.getPrimaryDisplay().workArea
      const h = new BrowserWindow({ x: area.x + 40, y: area.y + 40, width: 240, height: 120, show: true, focusable: true })
      globalThis.__cccPerfHelperWindow = h; h.focus(); return { ok: true }`,
    'close-helper': 'const h = globalThis.__cccPerfHelperWindow; if (h && !h.isDestroyed()) h.close(); globalThis.__cccPerfHelperWindow = undefined; return { ok: true }',
  }[action]
  if (!body) throw new Error(`focus: ${action} is not focus, blur, helper or close-helper`)
  return withMain((cdp) => mainEval(cdp, `${APP_WINDOW}
    ${body}`), p)
}

/** One poll of a cold start (waitShown): main's wall clock and uptime and whether any window is
 *  visible. It only reads. */
const SHOWN_POLL = "const { BrowserWindow } = require('electron'); return { now: Date.now(), up: process.uptime() * 1000, visible: BrowserWindow.getAllWindows().some((w) => w.isVisible()) }"

/**
 * From an app start: poll main every pollMs until a window shows, for up to timeoutMs. Each poll
 * reads main's uptime and the wall clock; the answer has the last poll that found no window shown
 * and the first that found one (lib/probes.cjs startFigures), or { timedOut } with the last poll.
 * The inspector may not answer at first (main has not opened it yet): it is tried again until it
 * does, and attached to as soon as it does, with nothing checked first. The caller checks the app
 * on the port straight after (run-matrix.cjs coldStart): checking first asks Windows twice, which
 * takes seconds inside the start being timed (README.md, "What the probes do not tell"). Each poll
 * only reads (SHOWN_POLL). deps: the unit suite's stand-ins for getJson and Cdp.connect.
 */
async function waitShown({ timeoutMs = 60000, pollMs = 50, deps = {} } = {}, p = port()) {
  const list = deps.getJson || getJson
  const connect = deps.connect || ((url, ms) => Cdp.connect(url, ms))
  const until = Date.now() + timeoutMs
  let lastHidden = null
  let attachedUp = null
  while (Date.now() < until) {
    let targets = null
    try { targets = await list(`http://127.0.0.1:${p}/json/list`, 1000) } catch { await sleep(pollMs); continue }
    const target = (targets || []).find((t) => t.webSocketDebuggerUrl)
    if (!target) { await sleep(pollMs); continue }
    let cdp = null
    try {
      cdp = await connect(target.webSocketDebuggerUrl, 2000)
      while (Date.now() < until) {
        const r = await mainEval(cdp, SHOWN_POLL)
        if (attachedUp === null) attachedUp = r.up
        if (r.visible) return { firstVisible: { now: r.now, up: r.up }, lastHidden, attachedUp, pollMs }
        lastHidden = { now: r.now, up: r.up }
        await sleep(pollMs)
      }
    } catch { await sleep(pollMs) } finally { if (cdp) cdp.close() }
  }
  return { timedOut: true, lastHidden, attachedUp, pollMs }
}

// withMain and mainEval are also the one client of the stage's launcher and of the guide's recorder.
module.exports = { withMain, mainEval, snapshot, profile, sources, installProbe, installRestoreProbe, readRestoreProbe, stopRestoreProbe, heap, frames, focus, waitShown }

if (require.main === module) {
  const [cmd, a1, a2] = process.argv.slice(2)
  // Only the app launch.js started on the staging root (CCC_STAGE_ROOT), never whatever listens on the port.
  const S = require(path.join(__dirname, '..', 'readme-shots', 'stage', 'stage-root.js'))
  try {
    const stage = S.resolveStage(process.env)
    require('./lib/guard.cjs').checkStagedApp(S, S.readLaunchRecord(stage), [port()])
  } catch (e) {
    console.error('refusing: ' + (e && e.message))
    process.exit(2)
  }
  const run = {
    snapshot: async () => { fs.writeFileSync(a1, JSON.stringify(await snapshot())); console.log('wrote ' + a1) },
    profile: async () => { fs.writeFileSync(a2, JSON.stringify(await profile(Number(a1) || 60))); console.log('wrote ' + a2) },
    sources: async () => { const s = await sources(); fs.writeFileSync(a1, JSON.stringify(s.files)); console.log(`wrote ${a1} (${Object.keys(s.files).length} files from ${s.dir})`) },
    shown: async () => console.log(JSON.stringify(await waitShown({ timeoutMs: (Number(a1) || 60) * 1000 }))),
  }[cmd]
  if (!run) { console.error('usage: node main-inspector.cjs snapshot <out> | profile <seconds> <out> | sources <out> | shown [timeoutSec]'); process.exit(64) }
  run().then(() => process.exit(0), (e) => { console.error(e && e.stack ? e.stack : e); process.exit(1) })
}
