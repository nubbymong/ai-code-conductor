// Performance harness (scripts/perf, see README.md): read the app's renderer over the Chrome DevTools
// Protocol, on the debug port launch.js starts the installed app with (--remote-debugging-port).
//
// Raw CDP over Node's own WebSocket (Node 22 and later), not Playwright: nothing to install on the VM,
// and no domain is switched on beyond the ones a reading needs (Playwright enables several on attach).
// Reads only, except what a run needs: the reduced-motion A/B sets an emulated media feature for its
// middle part and clears it after (CDP drops it anyway when the session detaches), `resume` presses the start-up window's Resume
// button and `open` clicks each session card once, as a person would (a resumed tab starts its
// terminal only when it is first opened). The beta.33 probes (README.md, "The beta.33 probes") add
// counters to the page (lib/page-probes.cjs): `hook` reloads the page once, before Resume, with a
// stand-in for the React DevTools hook registered to run first, and `bridge` adds a listener to each
// preload stream it counts. holdFocus emulates the page's focus on a session of its own, for as
// long as the focused window and its frame trace need it.
//
//   node cdp-sample.cjs window <seconds> <out.json>     Performance.getMetrics over one held session, plus the Services rows
//   node cdp-sample.cjs profile <seconds> <out.cpuprofile>
//   node cdp-sample.cjs ab <seconds> <out.json>         the same window three times: as is, prefers-reduced-motion: reduce, as is
//   node cdp-sample.cjs page <view> <selector> <out.json> [--press <selector>]
//                                                       click a page's rail button once (or the element --press names), wait for one part of it, read before and after (TK1, LG1)
//   node cdp-sample.cjs resume [timeoutSec]             press Resume on the "Resume sessions" window
//   node cdp-sample.cjs open <n>                        open every resumed session once; wait for n terminals
//   node cdp-sample.cjs hook                            the React hook stand-in, then a reload (before Resume)
//   node cdp-sample.cjs bridge                          count the preload streams for every running session
//   env CCC_STAGE_ROOT (the staging root the app was started on), CCC_PERF_PORT (default 9333)
//
// Run on its own, it first checks that the port is held by the app launch.js started on the staging
// root (pid, executable and start time from launch.js's record), and refuses otherwise.
'use strict'

const fs = require('fs')
const http = require('http')
const path = require('path')
const PP = require('./lib/page-probes.cjs')
const DRAW = require('./lib/drawing.cjs')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function getJson(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let b = ''
      res.on('data', (c) => { b += c })
      res.on('end', () => { try { resolve(JSON.parse(b)) } catch (e) { reject(e) } })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout reading ${url}`)))
    req.on('error', reject)
  })
}

/** One CDP connection: send(method, params) -> result; on(event, fn). */
class Cdp {
  static async connect(wsUrl, timeoutMs = 10000) {
    if (typeof WebSocket !== 'function') throw new Error('this Node has no WebSocket (Node 22 or later is needed)')
    const ws = new WebSocket(wsUrl)
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP: connect timed out')), timeoutMs)
      ws.onopen = () => { clearTimeout(t); resolve() }
      ws.onerror = (e) => { clearTimeout(t); reject(new Error('CDP: ' + ((e && e.message) || 'connect failed'))) }
    })
    return new Cdp(ws)
  }

  constructor(ws) {
    this.ws = ws
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    ws.onmessage = (ev) => {
      let m
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)) } catch { return }
      if (m.id !== undefined && this.pending.has(m.id)) {
        const p = this.pending.get(m.id)
        this.pending.delete(m.id)
        if (m.error) p.reject(new Error(`CDP ${p.method}: ${m.error.message}`))
        else p.resolve(m.result)
      } else if (m.method) {
        for (const fn of this.listeners.get(m.method) || []) fn(m.params)
      }
    }
    ws.onclose = () => {
      for (const p of this.pending.values()) p.reject(new Error('CDP: connection closed'))
      this.pending.clear()
      for (const fn of this.listeners.get('closed') || []) fn()
    }
  }

  send(method, params = {}, timeoutMs = 60000) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP ${method}: timed out`)) }, timeoutMs)
      this.pending.set(id, { method, resolve: (v) => { clearTimeout(t); resolve(v) }, reject: (e) => { clearTimeout(t); reject(e) } })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, [])
    this.listeners.get(method).push(fn)
  }

  close() { try { this.ws.close() } catch { /* already closed */ } }
}

const port = () => Number(process.env.CCC_PERF_PORT) || 9333

/** The app window's page target (renderer/index.html), not DevTools or another window. */
async function appPage(p = port()) {
  const list = await getJson(`http://127.0.0.1:${p}/json/list`)
  const pages = list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl)
  const page = pages.find((t) => /renderer\/index\.html/.test(t.url)) || pages.find((t) => !/^devtools:/.test(t.url))
  if (!page) throw new Error(`no app page on port ${p}`)
  return page
}

/** A session on the app page: Cdp.connect, or `open` (the unit suite's stand-in). */
const openPage = async (p, open) => (open ? open() : Cdp.connect((await appPage(p)).webSocketDebuggerUrl))

async function withPage(fn, p = port(), open = null) {
  const cdp = await openPage(p, open)
  try { return await fn(cdp) } finally { cdp.close() }
}

/** An expression in the app page (awaited, returned by value). */
async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error('page: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text))
  return r.result ? r.result.value : undefined
}

/** The Services rows (pid, state, counts, the measured block), main's PTY counts per session (the
 *  snapshot's pty block: builds up to 2.1.3-beta.42 only, null after, so main's chunk rates are not
 *  read from a later build), and what the window shows: terminals, the Running tab, visibility, focus
 *  and the motion mark the page sets when hidden or unfocused (lib/windowMotion.ts). */
const PAGE_STATE = `(async () => {
  let services = null
  let pty = null
  try {
    const snap = await window.electronAPI.serviceHealth.get()
    services = (snap && snap.services || []).map((s) => ({ id: s.id, host: s.host, state: s.state, pid: s.pid, eventsTotal: s.eventsTotal, throughputPerSec: s.throughputPerSec, restartCount: s.restartCount, mainLoopStallsLastMin: s.mainLoopStallsLastMin, childLoopStallsLastMin: s.childLoopStallsLastMin, measured: s.measured || null, heldSessions: s.heldSessions, onDemand: s.onDemand === true }))
    pty = snap && snap.pty && Array.isArray(snap.pty.sessions) ? snap.pty.sessions.map((p) => ({ sessionId: p.sessionId, bytesFromPty: p.bytesFromPty, chunksFromPty: p.chunksFromPty })) : null
  } catch (e) { services = { error: String(e && e.message || e) } }
  const running = document.querySelector('[data-testid="panel-tab-running"]')
  return { services, pty, terminals: document.querySelectorAll('.xterm').length, runningTab: running ? running.innerText.replace(/\\s+/g, ' ').trim() : null, visibility: document.visibilityState, focus: document.hasFocus(), motion: document.documentElement.getAttribute('data-window-motion') }
})()`

/** The beta.33 probes' counters in the page now (lib/page-probes.cjs readPageProbes; null parts
 *  where they are not installed). */
const READ_PROBES = PP.call(PP.readPageProbes, ['window'])

async function pageState(cdp) { return evaluate(cdp, PAGE_STATE) }

/** The page's focus as its own code sees it: hasFocus, the motion mark (lib/windowMotion.ts) and
 *  visibility. */
const FOCUS_STATE = `({ focus: document.hasFocus(), motion: document.documentElement.getAttribute('data-window-motion'), visibility: document.visibilityState })`

/** The page's focus now (a short connection; it leaves any focus emulation as it is). */
async function focusState(p = port(), { open = null } = {}) { return withPage((cdp) => evaluate(cdp, FOCUS_STATE), p, open) }

/**
 * One measured window on one held session: Performance.getMetrics at its
 * start and end (the renderer counts task time only while a session has the
 * Performance domain on, so both readings must come from the same session),
 * the probes' counters and the Services rows at both ends. It never touches
 * focus emulation: the emulation is the page's own, so a session that switched
 * it off would switch off holdFocus's too.
 */
async function measureWindow(seconds, p = port(), { open = null } = {}) {
  return withPage(async (cdp) => {
    await cdp.send('Performance.enable', { timeDomain: 'timeTicks' })
    const read = async () => ({ t: Date.now(), metrics: (await cdp.send('Performance.getMetrics')).metrics, probes: await evaluate(cdp, READ_PROBES).catch(() => null), page: await pageState(cdp) })
    const start = await read()
    await sleep(seconds * 1000)
    const end = await read()
    await cdp.send('Performance.disable').catch(() => {})
    return { kind: 'renderer-window', seconds, start, end }
  }, p, open)
}

/**
 * The page takes itself to be focused (Emulation.setFocusEmulationEnabled) for
 * as long as this hold lasts: a session-0 window never has the input focus.
 * The emulation lasts while the session that set it is open, so the hold keeps
 * a session of its own open until release(): run-matrix.cjs holds it from
 * before the focused window's focus change, through its settle, its measured
 * window and its frame trace (runPhase). The other sessions the harness opens
 * never touch the emulation, so they leave it on. Returns the page's focus once
 * it is on (`page`), and release(), which switches it off, closes the session
 * and returns the page's focus just before. `open`: the unit suite's stand-in
 * for the session.
 */
async function holdFocus(p = port(), { open = null, settleMs = 500 } = {}) {
  const cdp = await openPage(p, open)
  let page
  try {
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    // The page reads its focus again a moment after the event (lib/windowMotion.ts).
    await sleep(settleMs)
    page = await evaluate(cdp, FOCUS_STATE)
  } catch (e) {
    cdp.close()
    throw e
  }
  let released = null
  const release = async () => {
    if (released) return released
    released = (async () => {
      const before = await evaluate(cdp, FOCUS_STATE).catch((e) => ({ error: e.message }))
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {})
      cdp.close()
      return before
    })()
    return released
  }
  return { page, release }
}

/**
 * The React hook stand-in (lib/page-probes.cjs installReactProbe), registered to run before the
 * page's own scripts, then the page reloaded once so React finds it as it starts. Done before
 * Resume, while no session runs: the reloaded page shows the Resume sessions window again. Returns whether
 * the page loaded again and what the stand-in has counted (null when it is not there).
 */
async function installReactHook(timeoutSec = 60, p = port()) {
  return withPage(async (cdp) => {
    await cdp.send('Page.enable')
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PP.call(PP.installReactProbe, ['window']) })
    const loaded = new Promise((resolve) => { cdp.on('Page.loadEventFired', () => resolve(true)); setTimeout(() => resolve(false), timeoutSec * 1000) })
    await cdp.send('Page.reload', { ignoreCache: false })
    const reloaded = await loaded
    // React injects its renderer into the hook as it starts, and commits once it has rendered.
    let react = null
    for (let i = 0; i < 20; i++) {
      react = await evaluate(cdp, 'window.__cccReact ? { ...window.__cccReact } : null').catch(() => null)
      if (react && react.renderers > 0 && react.commits > 0) break
      await sleep(500)
    }
    await cdp.send('Page.disable').catch(() => {})
    return { reloaded, react }
  }, p)
}

/** The bridge counters (lib/page-probes.cjs installBridgeProbe) for every session with a terminal
 *  now (main's PTY block on a build that has one, else the window's terminal panes); again later adds
 *  the sessions it has not seen. */
async function installBridge(p = port()) {
  return withPage((cdp) => evaluate(cdp, `(async () => {
    let ids = []
    try { const s = await window.electronAPI.serviceHealth.get(); ids = ((s && s.pty && s.pty.sessions) || []).map((x) => x.sessionId) } catch {}
    if (!ids.length) ids = Array.from(document.querySelectorAll('[data-terminal-session]'), (e) => e.getAttribute('data-terminal-session'))
    return ${PP.call(PP.installBridgeProbe, ['window', 'ids'])}
  })()`), p)
}

/**
 * The heap of whatever `cdp` is attached to, in MB, after a forced collection (OPT40 PR 1: what is
 * still held once nothing is garbage, the figure that tells a leak from a heap that has not been
 * collected yet). Throws when the heap could not be read, so a failure is never a number.
 */
async function heapAfterGc(cdp) {
  await cdp.send('HeapProfiler.enable')
  await cdp.send('HeapProfiler.collectGarbage')
  const u = await cdp.send('Runtime.getHeapUsage')
  if (!u || !Number.isFinite(u.usedSize) || !Number.isFinite(u.totalSize)) throw new Error('the heap usage was not given')
  return { at: Date.now(), usedMb: u.usedSize / 1048576, totalMb: u.totalSize / 1048576 }
}

/** The app window's renderer heap after a forced collection, over a session of its own. */
async function pageHeapAfterGc(p = port(), { open = null } = {}) { return withPage((cdp) => heapAfterGc(cdp), p, open) }

/** A sampling CPU profile of the app window's renderer (1 ms interval). */
async function profile(seconds, p = port()) {
  return withPage(async (cdp) => {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
    await cdp.send('Profiler.start')
    await sleep(seconds * 1000)
    const r = await cdp.send('Profiler.stop', {}, 120000)
    await cdp.send('Profiler.disable').catch(() => {})
    return r.profile
  }, p)
}

/**
 * The reduced-motion A/B, as A, B, A: the same held session measures
 * `seconds` as the page is, then `seconds` with prefers-reduced-motion:
 * reduce emulated (the app's always-on sidebar animations stop under it),
 * then `seconds` as the page is again, so drift over the six minutes shows as
 * a difference between the two as-is parts instead of favouring one side.
 * marks.start, .switch, .back and .end (async, optional) are called at the
 * start, when the reduced part starts, when the second as-is part starts and
 * at the end, and what they return is kept (run-matrix takes main's process
 * figures there, so each part has its own CPU). reduceMatched says whether
 * the page took the emulation.
 */
async function reducedMotionAB(seconds, marks = {}, p = port()) {
  return withPage(async (cdp) => {
    const mark = async (name) => (typeof marks[name] === 'function' ? marks[name]() : null)
    await cdp.send('Performance.enable', { timeDomain: 'timeTicks' })
    const read = async () => ({ t: Date.now(), metrics: (await cdp.send('Performance.getMetrics')).metrics })
    const at = { start: await mark('start') }
    const a0 = await read()
    await sleep(seconds * 1000)
    const a1 = await read()
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const matches = await evaluate(cdp, `matchMedia('(prefers-reduced-motion: reduce)').matches`)
    at.switch = await mark('switch')
    const b0 = await read()
    await sleep(seconds * 1000)
    const b1 = await read()
    await cdp.send('Emulation.setEmulatedMedia', { features: [] })
    at.back = await mark('back')
    const c0 = await read()
    await sleep(seconds * 1000)
    const c1 = await read()
    at.end = await mark('end')
    await cdp.send('Performance.disable').catch(() => {})
    return { kind: 'reduced-motion-ab', seconds, reduceMatched: matches, asIs: { start: a0, end: a1 }, reduced: { start: b0, end: b1 }, asIs2: { start: c0, end: c1 }, marks: at }
  }, p)
}

/** What a trace of the window records (traceWindow). `counts`: the frames, the main thread's work and the
 *  threads' tasks. `full`: the scripts' stacks and the animations too. `causes`: and every node that asked
 *  for a style or a layout, which costs enough of its own that it is never the trace a time is read from. */
const TRACE_COUNTS = Object.freeze(['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame'])
/** How long after Tracing.end the browser has to finish a trace and hand it over. */
const TRACE_COMPLETE_MS = 60_000
const TRACE_CATEGORIES = Object.freeze({
  counts: TRACE_COUNTS,
  full: Object.freeze([...TRACE_COUNTS, 'disabled-by-default-devtools.timeline.stack', 'blink.animations']),
  causes: Object.freeze([...TRACE_COUNTS, 'blink.animations', 'disabled-by-default-devtools.timeline.invalidationTracking']),
})

/** A stream CDP gave (Tracing's), read to its end. */
async function readStream(cdp, handle) {
  const parts = []
  for (;;) {
    const r = await cdp.send('IO.read', { handle, size: 4 << 20 })
    parts.push(r.base64Encoded ? Buffer.from(r.data, 'base64') : Buffer.from(r.data, 'utf8'))
    if (r.eof) break
  }
  await cdp.send('IO.close', { handle }).catch(() => {})
  return Buffer.concat(parts)
}

/**
 * A trace of the app window for `seconds`, over the browser's own debug target (Tracing is the
 * browser's: it sees the window's process and the GPU process), turned into counts and milliseconds a
 * second (lib/drawing.cjs summariseTrace). The trace itself stays in this process's memory and is
 * dropped: only the summary is returned. `pid` is the window's renderer. `kind`: one of
 * TRACE_CATEGORIES. With animations or causes in it the nodes are named over the page's session, by
 * tag, class and data-ux-id or data-testid only. A trace the browser does not complete within `completeMs` of the end, or
 * whose port closes meanwhile, is an error of its own (a reading not read), never a wait for the job's time limit. deps: the
 * unit suite's stand-ins.
 */
async function traceWindow(seconds, pid, kind = 'counts', p = port(), { open = null, openBrowser = null, completeMs = TRACE_COMPLETE_MS } = {}) {
  const categories = TRACE_CATEGORIES[kind]
  if (!categories) throw new Error(`traceWindow: ${kind} is not one of ${Object.keys(TRACE_CATEGORIES).join(', ')}`)
  const browser = openBrowser ? await openBrowser() : await Cdp.connect((await getJson(`http://127.0.0.1:${p}/json/version`)).webSocketDebuggerUrl)
  let events
  try {
    const complete = new Promise((resolve, reject) => {
      browser.on('Tracing.tracingComplete', resolve)
      browser.on('closed', () => reject(new Error('the browser closed the debug port during the trace')))
    })
    complete.catch(() => {})
    await browser.send('Tracing.start', { transferMode: 'ReturnAsStream', streamFormat: 'json', traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: [...categories] } })
    await sleep(seconds * 1000)
    await browser.send('Tracing.end')
    let timer
    const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`the browser did not finish the trace within ${completeMs / 1000} s`)), completeMs) })
    const done = await Promise.race([complete, late]).finally(() => clearTimeout(timer))
    if (!done || !done.stream) throw new Error('the browser gave no trace')
    const raw = JSON.parse((await readStream(browser, done.stream)).toString('utf8'))
    events = Array.isArray(raw) ? raw : raw.traceEvents
  } finally {
    browser.close()
  }
  // Naming ran when it did not fail, whatever it found: a node it did not find is one the terminal has replaced since.
  let nodes = {}
  let named = false
  let namingError = null
  if (kind !== 'counts') {
    try { nodes = await withPage((cdp) => nameNodes(cdp, DRAW.nodeIdsOf(events, pid)), p, open); named = true } catch (e) { namingError = e.message }
  }
  return { kind, events: events.length, ...DRAW.summariseTrace(events, { pid, seconds, nodes, named }), ...(namingError ? { namingError } : {}) }
}

/** lib/drawing.cjs describeNode for each of a trace's node ids that is still in the page. */
async function nameNodes(cdp, ids) {
  const out = {}
  await cdp.send('DOM.enable')
  for (const id of ids) {
    try {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: id, objectGroup: 'ccc-perf' })
      const r = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: String(DRAW.describeNode), returnByValue: true })
      if (r.result && r.result.value) out[id] = r.result.value
    } catch { /* the node is gone: the trace's own name stands */ }
  }
  await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'ccc-perf' }).catch(() => {})
  await cdp.send('DOM.disable').catch(() => {})
  return out
}

/** The layers the window is drawn in: how many draw something, and how many million pixels they hold. */
async function layersOf(p = port(), { open = null, waitMs = 1500 } = {}) {
  return withPage(async (cdp) => {
    let last = null
    cdp.on('LayerTree.layerTreeDidChange', (e) => { if (e && Array.isArray(e.layers)) last = e.layers })
    await cdp.send('DOM.enable')
    await cdp.send('LayerTree.enable')
    await sleep(waitMs)
    const drawn = (last || []).filter((l) => l.drawsContent)
    const out = { count: last ? last.length : null, drawn: last ? drawn.length : null, megapixels: last ? Math.round(drawn.reduce((s, l) => s + l.width * l.height, 0) / 1e4) / 100 : null }
    await cdp.send('LayerTree.disable').catch(() => {})
    await cdp.send('DOM.disable').catch(() => {})
    return out
  }, p, open)
}

/** How long putting a failed switch back may wait for a page that did not answer the switch (ms). */
const UNDO_MS = 10000

/**
 * One suspect taken away in the running window (lib/drawing.cjs SWITCHES), for as long as the hold lasts:
 * the reduced-motion setting is the session's, so the hold keeps one open. Returns how many nodes the
 * switch is about (`nodes`: 0 when this build has none of them, and then nothing was changed) and
 * release(), which puts everything back as it was and closes the session.
 */
async function holdSwitch(id, p = port(), { open = null } = {}) {
  const s = DRAW.switchOf(id)
  const cdp = await openPage(p, open)
  try {
    const on = await evaluate(cdp, PP.call(DRAW.markParts, ['document'], [s.needs, s.hide || '', DRAW.cssOf(s), DRAW.STYLE_ID, DRAW.HIDDEN_ATTR, s.whole || '']))
    if (!on || !on.nodes) { cdp.close(); return { id, nodes: 0, release: async () => null } }
    if (s.reduce) await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    let released = null
    const release = () => {
      released = released || (async () => {
        if (s.reduce) await cdp.send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {})
        const off = await evaluate(cdp, PP.call(DRAW.unmarkParts, ['document'], [DRAW.STYLE_ID, DRAW.HIDDEN_ATTR])).catch((e) => ({ error: e.message }))
        cdp.close()
        return off
      })()
      return released
    }
    return { id, nodes: on.nodes, hidden: on.hidden, release }
  } catch (e) {
    // The page may have taken the switch before this failed (an evaluate that timed out after it ran, a mark that threw half way,
    // the emulation): put it back before the run goes on to its next reading, or a stale suspect stays away through every one after.
    // A failure of the clean-up is not why the switch failed, and the page may not answer it either: a short wait, and the first error stands.
    if (s.reduce) await cdp.send('Emulation.setEmulatedMedia', { features: [] }, UNDO_MS).catch(() => {})
    await cdp.send('Runtime.evaluate', { expression: PP.call(DRAW.unmarkParts, ['document'], [DRAW.STYLE_ID, DRAW.HIDDEN_ATTR]), awaitPromise: true, returnByValue: true }, UNDO_MS).catch(() => {})
    cdp.close()
    throw e
  }
}

/** Press Resume on the start-up window; waits for it up to timeoutSec. A measured older build words it "Resume previous sessions?". */
async function resume(timeoutSec = 90, p = port()) {
  const deadline = Date.now() + timeoutSec * 1000
  let last = null
  while (Date.now() < deadline) {
    try {
      last = await withPage((cdp) => evaluate(cdp, `(() => {
        const visible = (e) => !!(e && e.getClientRects().length);
        for (const b of document.querySelectorAll('button')) { const t = (b.textContent || '').trim(); if ((t === 'Later' || t === 'Not now') && visible(b)) b.click() }
        const text = document.body ? document.body.innerText : '';
        if (!/resume (previous )?sessions/i.test(text)) return { shown: false };
        const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'Resume' && visible(b));
        if (!btn) return { shown: true, clicked: false };
        btn.click();
        return { shown: true, clicked: true };
      })()`), p)
      if (last && last.clicked) return last
    } catch (e) { last = { error: e.message } }
    await sleep(2000)
  }
  return last || { shown: false }
}

/**
 * Open every resumed session once. A resumed tab starts its terminal only
 * when it is first opened, so Resume alone starts one. This clicks each
 * session card on the Running tab in turn (stepMs apart), then the first
 * again, and waits until `expected` terminals are mounted (or timeoutSec).
 */
async function openAllSessions(expected, { stepMs = 1200, timeoutSec = 180 } = {}, p = port()) {
  const cards = await withPage((cdp) => evaluate(cdp, `(async () => {
    const tab = document.querySelector('[data-testid="panel-tab-running"]'); if (tab) tab.click();
    await new Promise((r) => setTimeout(r, 800));
    const cards = [...document.querySelectorAll('button.session-card')];
    for (const c of cards) { c.click(); await new Promise((r) => setTimeout(r, ${Number(stepMs)})) }
    if (cards[0]) cards[0].click();
    return cards.length;
  })()`), p)
  const deadline = Date.now() + timeoutSec * 1000
  let s = null
  while (Date.now() < deadline) {
    s = await state(p).catch(() => null)
    if (s && s.terminals >= expected) break
    await sleep(3000)
  }
  return { cards, terminals: s ? s.terminals : null, runningTab: s ? s.runningTab : null }
}

/** The page script of printedIn: every card opened in turn; the terminals whose rows hold `want`, each counted once
 *  (the DOM renderer the staging turns on draws a terminal's rows once it is shown). */
const printedScript = (want, stepMs) => `(async () => {
  const seen = new Set();
  const cards = [...document.querySelectorAll('button.session-card')];
  for (const c of cards) {
    c.click();
    await new Promise((r) => setTimeout(r, ${Number(stepMs)}));
    for (const el of document.querySelectorAll('.xterm-rows')) if (el.textContent.includes(${JSON.stringify(String(want))})) seen.add(el);
  }
  if (cards[0]) cards[0].click();
  return seen.size;
})()`

/** How many of `expected` terminals show `want`, the cards gone through again until they all do or the time is up. */
async function printedIn(want, expected, { stepMs = 700, timeoutSec = 90 } = {}, p = port()) {
  const deadline = Date.now() + timeoutSec * 1000
  for (;;) {
    const shown = await withPage((cdp) => evaluate(cdp, printedScript(want, stepMs)), p)
    if (shown >= expected || Date.now() >= deadline) return shown
    await sleep(3000)
  }
}

/**
 * Whether the Restoring cover (2.1.3-beta.42, WAIT42 PR 7) is on the page now: the restore reading's end for a build that has one. A build
 * with no cover never has it, and the reading then ends when every session is back (run-matrix.cjs doRestore). Read only.
 */
async function coverState(p = port()) {
  return withPage((cdp) => evaluate(cdp, `!!document.querySelector('[data-testid="restoring-overlay"]')`), p)
}

/** The page's state now (a short connection). */
async function state(p = port()) { return withPage((cdp) => pageState(cdp), p) }

/** A page's name as the rail's buttons carry it (data-tour="nav-<view>"). */
const VIEW_OK = /^[a-z][a-z0-9-]{0,30}$/

/**
 * One page opening (2.1.3-beta.39, TK1): clicks the rail's button for `view` once, as a person
 * would (LG1: or `press`, a selector of another element, such as a session's Logs button, so a
 * pane inside a page can be timed from its own button), waits until `selector` matches something
 * drawn (or timeoutSec, 1 to 50), and reads the
 * renderer's metrics and the page state (the Services rows: Tokenomics' worker, its pid and state)
 * before and after, in one session. `ms` is the time from the click to the part being drawn, taken
 * in the page; `found` says whether it came up. The view is checked against a plain page name and
 * the selector and `press` go into the page as data (JSON), never joined into its code. It touches no
 * emulation and no focus. `open`: the unit suite's stand-in for the session.
 */
async function pageOpen(view, selector, { timeoutSec = 30, press = undefined } = {}, p = port(), { open = null } = {}) {
  if (typeof view !== 'string' || !VIEW_OK.test(view)) throw new Error(`view must be a page name such as tokenomics, not ${JSON.stringify(view)}`)
  if (typeof selector !== 'string' || selector.length === 0 || selector.length > 200) throw new Error('selector must be 1 to 200 characters')
  if (press !== undefined && (typeof press !== 'string' || press.length === 0 || press.length > 200)) throw new Error('press must be 1 to 200 characters')
  const pressed = press === undefined ? `[data-tour="nav-${view}"]` : press
  const limitMs = Math.min(50, Math.max(1, Number(timeoutSec) || 30)) * 1000
  return withPage(async (cdp) => {
    await cdp.send('Performance.enable', { timeDomain: 'timeTicks' })
    const read = async () => ({ t: Date.now(), metrics: (await cdp.send('Performance.getMetrics')).metrics, page: await pageState(cdp) })
    const start = await read()
    const opened = await evaluate(cdp, `(async () => {
      const nav = document.querySelector(${JSON.stringify(pressed)});
      if (!nav) return { found: false, ms: 0, nav: false };
      const sel = ${JSON.stringify(selector)};
      const drawn = () => { const e = document.querySelector(sel); return !!(e && e.getClientRects().length) };
      const t0 = performance.now();
      nav.click();
      while (performance.now() - t0 < ${limitMs}) {
        if (drawn()) return { found: true, ms: Math.round((performance.now() - t0) * 10) / 10, nav: true };
        await new Promise((r) => setTimeout(r, 25));
      }
      return { found: false, ms: Math.round(performance.now() - t0), nav: true };
    })()`)
    const end = await read()
    await cdp.send('Performance.disable').catch(() => {})
    return { kind: 'page-open', view, selector, press: pressed, found: !!(opened && opened.found), ms: opened ? opened.ms : null, nav: opened ? opened.nav !== false : null, start, end }
  }, p, open)
}

module.exports = { Cdp, getJson, appPage, evaluate, measureWindow, holdFocus, focusState, heapAfterGc, pageHeapAfterGc, profile, reducedMotionAB, pageOpen, resume, openAllSessions, printedScript, printedIn, coverState, state, installReactHook, installBridge, traceWindow, layersOf, holdSwitch, TRACE_CATEGORIES, sleep }

if (require.main === module) {
  const argv = process.argv.slice(2)
  const pressAt = argv.indexOf('--press')
  const press = pressAt >= 0 ? argv[pressAt + 1] : undefined
  if (pressAt >= 0) argv.splice(pressAt, 2)
  const [cmd, a1, a2, a3] = argv
  if (pressAt >= 0 && (cmd !== 'page' || !press)) { console.error('--press <selector> belongs to the page command'); process.exit(64) }
  // Only the app launch.js started on the staging root (CCC_STAGE_ROOT), never whatever listens on the port.
  const S = require(path.join(__dirname, '..', 'readme-shots', 'stage', 'stage-root.js'))
  try {
    const stage = S.resolveStage(process.env)
    require('./lib/guard.cjs').checkStagedApp(S, S.readLaunchRecord(stage), [port()])
  } catch (e) {
    console.error('refusing: ' + (e && e.message))
    process.exit(2)
  }
  const write = (file, v) => { fs.writeFileSync(file, JSON.stringify(v)); console.log('wrote ' + file) }
  const run = {
    window: async () => write(a2, await measureWindow(Number(a1) || 60)),
    profile: async () => write(a2, await profile(Number(a1) || 60)),
    ab: async () => write(a2, await reducedMotionAB(Number(a1) || 60)),
    page: async () => write(a3, await pageOpen(a1, a2, { timeoutSec: Number(process.env.CCC_PAGE_TIMEOUT) || 30, press })),
    resume: async () => console.log(JSON.stringify(await resume(Number(a1) || 90))),
    open: async () => console.log(JSON.stringify(await openAllSessions(Number(a1) || 1))),
    state: async () => console.log(JSON.stringify(await state(), null, 1)),
    hook: async () => console.log(JSON.stringify(await installReactHook())),
    bridge: async () => console.log(JSON.stringify(await installBridge())),
  }[cmd]
  if (!run) { console.error('usage: node cdp-sample.cjs window|profile|ab <seconds> <out> | page <view> <selector> <out> [--press <selector>] | resume [timeoutSec] | open <n> | state | hook | bridge'); process.exit(64) }
  run().then(() => process.exit(0), (e) => { console.error(e && e.stack ? e.stack : e); process.exit(1) })
}
