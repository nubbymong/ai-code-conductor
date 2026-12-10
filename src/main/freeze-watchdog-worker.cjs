'use strict'
// The worker thread behind the freeze watchdog (2.1.3-beta.34, freeze
// tracking item 2; src/main/freeze-watchdog.ts reads this file's text and
// runs it as a worker thread, so nothing here is loaded from the app archive
// at run time).
//
// The main thread moves a beat counter in shared memory every 250 ms. This
// thread looks every 250 ms; once the beat has not moved for STALL_MS, the
// main loop is held, and it captures the main thread's JS stack once for that
// stall: an inspector session to the main thread (connectToMainThread),
// Debugger.enable and Debugger.pause posted together, and on Debugger.paused
// the frames are read and Debugger.resume, Debugger.disable and a disconnect
// follow at once. A main thread held in JS takes the messages at once and
// pauses at its next statement. One held in a native call (a file flush, a
// program start: the 01:27 class) takes no message until the call returns;
// then it handles enable and pause in the same turn and pauses at the first
// statement after the call, in the JS that made it (the app's own wrappers,
// timedStart and the file-call timing, run one at once). The pause is never
// posted from enable's answer: that answer only leaves main once the call has
// returned, and a pause sent after it would land in whatever main ran next
// (the fix round of 2026-12-10 found exactly that with a real program start).
// Bounded: one capture per stall, at most MAX_PER_HOUR in any hour, a pause
// not seen in PAUSE_WAIT_MS is given up, and whatever happens (a refused
// step, a thrown post, the wait given up) it resumes, disables and
// disconnects, so the main thread is never left paused. A pause that lands
// after that is resumed at once, and an answer that arrives after it posts
// nothing.
//
// A look that comes JUMP_MS or more after the one before means this thread
// did not run either (the PC slept, or was itself held): that is no stall of
// the app, so the look starts again from now and nothing is captured.
//
// What it sends the main thread: { kind: 'stack', capturedAt, blockedMs,
// frames } or { kind: 'stack', capturedAt, blockedMs, error }; and once,
// { kind: 'unavailable', reason } when no session to the main thread can be
// made. A frame is its function's name and its script's base name and line,
// never a folder, a value or an argument.
//
// Not a worker (a test requires this file): nothing runs, and the helpers
// below are exported.

/** The beat has not moved for this long: the main loop is held. */
const STALL_MS = 2000
/** How often this thread looks. */
const LOOK_MS = 250
/** A pause not seen in this long is given up. */
const PAUSE_WAIT_MS = 30000
/** A look this long after the one before: this thread was not run (the PC
 *  slept); the look starts again. */
const JUMP_MS = 10000
/** At most this many captures in any hour. */
const MAX_PER_HOUR = 10
const HOUR_MS = 3600000
/** Frames kept, and characters per frame. */
const MAX_FRAMES = 24
const MAX_FRAME_CHARS = 160

/** A fresh look: no beat seen yet. */
function freshLook(now) {
  return { lastBeat: null, changedAt: now, lookedAt: now, capturedBeat: null, captures: [] }
}

/**
 * One look at the beat, at `now` (this thread's clock). Pure: the state in,
 * the state out, and whether to capture now (with how long the beat has
 * been still).
 */
function watchStep(state, beat, now) {
  const lookedAt = typeof state.lookedAt === 'number' ? state.lookedAt : now
  if (beat !== state.lastBeat || now - lookedAt >= JUMP_MS) {
    // The beat moved, or this thread's own clock jumped (it was not run: the
    // PC slept): the look starts again from now.
    return { state: { lastBeat: beat, changedAt: now, lookedAt: now, capturedBeat: state.capturedBeat, captures: state.captures }, capture: false }
  }
  const blockedMs = now - state.changedAt
  if (blockedMs < STALL_MS || state.capturedBeat === beat) return { state: { ...state, lookedAt: now }, capture: false }
  const recent = state.captures.filter((t) => now - t < HOUR_MS)
  if (recent.length >= MAX_PER_HOUR) {
    // This stall is spent: no capture for it, even once the hour moves on.
    return { state: { ...state, lookedAt: now, capturedBeat: beat, captures: recent }, capture: false }
  }
  return { state: { ...state, lookedAt: now, capturedBeat: beat, captures: recent.concat(now) }, capture: true, blockedMs }
}

/** A script's base name: the last path part, no query, no `node:` scheme. */
function scriptName(url) {
  const s = String(url || '').split(/[?#]/)[0]
  const last = s.split(/[\\/]/).pop() || ''
  return last.replace(/^node:/, '')
}

/** One frame as text: "<function> (<script base name>:<line>)". A frame's
 *  own url is often empty (the protocol has it by script id instead):
 *  `scripts` maps each id to the url its Debugger.scriptParsed gave. */
function frameText(f, scripts) {
  if (!f || typeof f !== 'object') return '(anonymous)'
  // eslint-disable-next-line no-control-regex
  const name = String(f.functionName || '').replace(/[\x00-\x1f\x7f]/g, '') || '(anonymous)'
  const id = f.location && f.location.scriptId
  const script = scriptName(f.url || (scripts && id !== undefined ? scripts.get(id) : ''))
  const line = f.location && Number.isFinite(f.location.lineNumber) ? f.location.lineNumber + 1 : null
  const where = script ? ` (${script}${line !== null ? `:${line}` : ''})` : ''
  return (name + where).slice(0, MAX_FRAME_CHARS)
}

/**
 * Capture the main thread's stack through `session` (connected already).
 * `done` is called exactly once, with { frames } or { error }, after the
 * session has been told to resume and disable and has been disconnected.
 */
function captureStack(session, opts, done) {
  let finished = false
  let timer = null
  const post = (method, params, cb) => {
    try {
      session.post(method, params, (err) => { if (cb) cb(err || null) })
    } catch (e) {
      if (cb) cb(e)
    }
  }
  const finish = (result) => {
    if (finished) return
    finished = true
    if (timer !== null) { try { opts.clearTimer(timer) } catch { /* gone */ } }
    // Never left paused: resume (harmless when not paused), then disable,
    // then disconnect, each whatever the one before answered.
    post('Debugger.resume', {}, () => {
      post('Debugger.disable', {}, () => {
        try { session.disconnect() } catch { /* already gone */ }
        done(result)
      })
    })
  }
  const scripts = new Map()
  session.on('Debugger.scriptParsed', (m) => {
    const p = m && m.params
    if (p && p.scriptId !== undefined && typeof p.url === 'string' && p.url) scripts.set(p.scriptId, p.url)
  })
  session.on('Debugger.paused', (m) => {
    if (finished) {
      post('Debugger.resume', {})
      return
    }
    const frames = (m && m.params && Array.isArray(m.params.callFrames) ? m.params.callFrames : []).slice(0, MAX_FRAMES).map((f) => frameText(f, scripts))
    scripts.clear()
    finish({ frames })
  })
  timer = opts.setTimer(() => finish({ error: 'no pause in time' }), opts.pauseWaitMs)
  // Both at once: main handles them in order in one turn (see the header).
  post('Debugger.enable', {}, (err) => {
    if (finished) return
    if (err) finish({ error: 'the debugger did not start' })
  })
  post('Debugger.pause', {}, (err) => {
    if (finished) return
    if (err) finish({ error: 'the pause was refused' })
  })
}

function run(data, port) {
  const beatArr = data.beat
  let inspector
  try { inspector = require('node:inspector') } catch { /* below */ }
  let look = freshLook(Date.now())
  let busy = false
  let said = false
  const unavailable = (reason) => {
    if (said) return
    said = true
    try { port.postMessage({ kind: 'unavailable', reason }) } catch { /* the main thread has gone */ }
  }
  const tick = setInterval(() => {
    if (busy) return
    const now = Date.now()
    const r = watchStep(look, Atomics.load(beatArr, 0), now)
    look = r.state
    if (!r.capture) return
    if (!inspector || typeof inspector.Session !== 'function') { unavailable('no inspector'); return }
    const session = new inspector.Session()
    try {
      session.connectToMainThread()
    } catch {
      unavailable('no session to the main thread')
      return
    }
    busy = true
    captureStack(session, { pauseWaitMs: PAUSE_WAIT_MS, setTimer: setTimeout, clearTimer: clearTimeout }, (result) => {
      busy = false
      try { port.postMessage(Object.assign({ kind: 'stack', capturedAt: now, blockedMs: r.blockedMs }, result)) } catch { /* the main thread has gone */ }
    })
  }, LOOK_MS)
  port.on('message', (m) => { if (m === 'stop') { clearInterval(tick); try { port.close() } catch { /* closed */ } } })
}

const wt = require('node:worker_threads')
if (!wt.isMainThread && wt.workerData && wt.workerData.cccFreezeWatchdog === true && wt.workerData.beat instanceof Int32Array) {
  run(wt.workerData, wt.parentPort)
}

module.exports = { watchStep, freshLook, captureStack, frameText, STALL_MS, MAX_PER_HOUR, PAUSE_WAIT_MS, JUMP_MS }
