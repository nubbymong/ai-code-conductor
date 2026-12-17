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
// 2.1.3-beta.37 (crash recovery phase 1, a hang writes its own record):
// this thread is also the hang record's coordinator (createCoordinator
// below), on every build, stable too. A hang ended from Task Manager used to
// leave nothing, as the freeze record is written by the main thread once its
// loop runs again. Now, while main is held, this thread writes the record
// itself: a 'hang' line to freezes.jsonl at 2 s, then one each 30 s, naming
// the label main wrote before its call (main-thread-ops.ts, the hang label:
// the call, the file's base name, its drive, the operations around it).
// Each drive the app keeps its files on is probed from an io worker of its
// own (hang-io-worker.cjs) every 5 s, a 1 s deadline, so a drive that stops
// answering is written as a 'drive' line whether main is held or free, and
// again when it answers. A heartbeat file, beside the app's run record,
// says every 5 s what this thread sees, so the next start can say what the
// last run's hang was. This thread touches no file itself. The stack
// capture above runs only on a beta (workerData.stack): on a stable build
// node:inspector is not even loaded.
//
// A drive's one-second deadline starts when its io worker's thread is up (its
// 'online' event), not when the job is posted to it: a thread still starting,
// or this thread starved of the processor for a second, says nothing of the
// drive, and a false "F: did not answer" is the misreading this record exists
// to prevent. A job a drive has held a quarter second is counted in shared
// memory too (late), so the quit guard also sees a drive that is only now
// stopping.
//
// 2.1.3-beta.40 (FRZ40 PR 4): this thread also answers, for the freeze
// record, how the PC was in a stall: how late its own looks were inside it
// (a look this thread made late is a thread the PC did not run: lateMs) and
// the PC's load (it reads the processors' busy share since the last read: every
// LOAD_EVERY looks, at every look while the beat stands still, and once more
// when asked; pcPct is the average of the reads over the span, each weighted by
// how much of it lies inside the span). The main thread asks { kind: 'load',
// id, fromMs, toMs } and gets { kind: 'load', id, lateMs, pcPct } back, figures
// only. A stall of the main thread alone leaves this thread's looks on time and
// the PC quiet; a starved PC delays this thread's too.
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

// The hang record (2.1.3-beta.37, crash recovery phase 1)

/** The hang label's layout: main-thread-ops.ts HANG_LABEL (a test pins the
 *  two equal). */
const HANG_LABEL = Object.freeze({
  ints: 32, beat: 0, seq: 1, depth: 2, flags: 3, stuck: 4, logStuck: 5, call: 6, callFileLen: 7, callDriveLen: 8,
  opLen: 9, opDriveLen: 13, opSlots: 4, fileUnits: 80, driveUnits: 40, opUnits: 96,
  late: 17,
  callFileAt: 0, callDriveAt: 80, opsAt: 120, opStride: 136, units: 664, quitting: 1, userWait: 2,
})

/** While the app quits, a stall is a hang only once it has held this long. */
const QUIT_HANG_MS = 30000
/** One more hang line each this long while a stall lasts. */
const RELINE_MS = 30000
/** A job a drive's io worker has not answered in this long: that drive does
 *  not answer. */
const DEADLINE_MS = 1000
/** A job a drive's io worker has held this long, answered or not yet: the
 *  drive is counted as late (shared memory, for the quit guard). */
const LATE_MS = 250
/** An io worker whose thread is not up in this long is thrown away and its
 *  job sent to a new one (no word of the drive). */
const BOOT_MS = 10000
/** Every this many looks (5 s): a probe of each drive and a heartbeat. */
const TICK_LOOKS = 20
/** Lines kept in memory while the log folder's drive does not answer. */
const MAX_HELD = 64
/** Drives probed at most. */
const MAX_DRIVES = 8
/** Drive lines in any hour, at most. */
const DRIVE_LINES_PER_HOUR = 20
/** One line's characters at most. */
const MAX_LINE_CHARS = 2048
/** A line main hands in (a record, a notice, the hour's counts) at most this
 *  long, whole: one longer is not written (a cut line is broken JSON), and
 *  app.log says so. The counts line shrinks itself to fit (sync-call-counts.ts
 *  MAX_LINE_CHARS equals this). */
const MAX_APPEND_CHARS = 16384
/** A look this much later than it was due is kept for the freeze record's
 *  cpu.lateMs; at most LATE_KEEP of them (the oldest go). */
const LATE_NOTE_MS = 20
const LATE_KEEP = 256
/** The PC's load is read every this many looks (one second): a read is the processors' times
 *  of every logical processor, a few hundred microseconds on a PC with many of them. */
const LOAD_EVERY = 4
/** ...and at every look while the beat has stood still for a look or more (a stall may be on:
 *  the span's own figure is wanted fine, and costs nothing on a day with none). */
const LOAD_STILL_MS = 250
/** A read this soon after the last says nothing (the times move in steps of 15 ms or more). */
const LOAD_MIN_GAP_MS = 50
/** The reads kept: ten minutes at one a second, and a stall's finer ones on top. */
const LOAD_KEEP = 1200
/** A look this far past a span's end still belongs to it: the look that ends a
 *  starvation comes just after the main thread's own. */
const SPAN_SLACK_MS = 500
/** The file names a line from main may go to (in the log folder). */
const LOG_FILES = new Set(['freezes.jsonl', 'freeze-counts.jsonl'])
const FREEZES_FILE = 'freezes.jsonl'
/** As app.log and freeze-record.ts: past this a file rotates. */
const MAX_FILE_BYTES = 10 * 1024 * 1024

/** A fresh hang look: no beat seen yet. */
function freshHang(now) {
  return { lastBeat: null, changedAt: now, lookedAt: now, n: 0, nextAt: 0, stalled: false }
}

/**
 * One hang look at the beat and the flags, at `now`. Pure: the state in, the
 * state out, and what this look says: `line` (the next hang line: its number,
 * when the beat stopped and how long it has been still), `stalled` (the beat
 * has been still STALL_MS or more), `began` and `ended` (that changed now).
 * The first line once the beat has been still STALL_MS (QUIT_HANG_MS while
 * the app quits), then one each RELINE_MS while it lasts. A look JUMP_MS
 * after the one before (the PC slept) starts again and says nothing; so does
 * a look while the main thread waits on the user (an error box).
 */
function hangStep(state, beat, flags, now) {
  const lookedAt = typeof state.lookedAt === 'number' ? state.lookedAt : now
  const userWait = (flags & HANG_LABEL.userWait) !== 0
  if (beat !== state.lastBeat || now - lookedAt >= JUMP_MS || userWait) {
    return { state: { lastBeat: beat, changedAt: now, lookedAt: now, n: 0, nextAt: 0, stalled: false }, line: null, stalled: false, began: false, ended: !!state.stalled }
  }
  const still = now - state.changedAt
  const stalled = still >= STALL_MS
  const first = (flags & HANG_LABEL.quitting) !== 0 ? QUIT_HANG_MS : STALL_MS
  let n = state.n
  let nextAt = state.nextAt
  let line = null
  if (n === 0 ? still >= first : now >= nextAt) {
    n++
    nextAt = now + RELINE_MS
    line = { n, atMs: state.changedAt, ms: still }
  }
  return { state: { lastBeat: beat, changedAt: state.changedAt, lookedAt: now, n, nextAt, stalled }, line, stalled, began: stalled && !state.stalled, ended: false }
}

/** `len` units of `u16` from `at`, as text. */
function textAt(u16, at, len) {
  const n = Math.max(0, Math.min(len, u16.length - at))
  let s = ''
  for (let i = 0; i < n; i++) s += String.fromCharCode(u16[at + i])
  return s
}

/**
 * The hang label as it stands: the sync file call in flight (its name, the
 * file's base name, its drive) and the operations around it, outermost
 * first, each with its drive. Read under the sequence counter: a read whose
 * counter was odd, or moved, is read again (three times at most; null then).
 */
function readHangLabel(i32, u16, calls) {
  const L = HANG_LABEL
  for (let tries = 0; tries < 3; tries++) {
    const s1 = Atomics.load(i32, L.seq)
    if (s1 & 1) continue
    const idx = Atomics.load(i32, L.call)
    const call = idx > 0 && Array.isArray(calls) && typeof calls[idx - 1] === 'string' ? calls[idx - 1] : ''
    const file = call ? textAt(u16, L.callFileAt, Math.min(Atomics.load(i32, L.callFileLen), L.fileUnits)) : ''
    const drive = call ? textAt(u16, L.callDriveAt, Math.min(Atomics.load(i32, L.callDriveLen), L.driveUnits)) : ''
    const depth = Math.max(0, Atomics.load(i32, L.depth))
    const ops = []
    for (let k = 0; k < Math.min(depth, L.opSlots); k++) {
      const base = L.opsAt + k * L.opStride
      ops.push({
        label: textAt(u16, base, Math.min(Atomics.load(i32, L.opLen + k), L.opUnits)),
        drive: textAt(u16, base + L.opUnits, Math.min(Atomics.load(i32, L.opDriveLen + k), L.driveUnits)),
      })
    }
    if (Atomics.load(i32, L.seq) === s1) return { call, file, drive, ops, depth }
  }
  return null
}

/** The folder a drive named only by its name is probed at: its root. */
function rootOf(name, platform) {
  if (platform === 'win32') return name.endsWith('\\') ? name : `${name}\\`
  return name || '/'
}

/** A line as text, shrunk step by step to MAX_LINE_CHARS. */
function boundLine(obj) {
  let text = JSON.stringify(obj)
  if (text.length <= MAX_LINE_CHARS) return text
  const o = JSON.parse(text)
  const steps = [
    () => { if (o.stack && typeof o.stack === 'object' && Array.isArray(o.stack.frames)) o.stack.frames = o.stack.frames.slice(0, 3) },
    () => { if (Array.isArray(o.ops)) o.ops = o.ops.map((l) => String(l).slice(0, 40)) },
    () => { if (Array.isArray(o.drives)) o.drives = o.drives.slice(0, 4) },
    () => { delete o.stack; if (Array.isArray(o.ops)) o.ops = o.ops.slice(-2) },
    () => { delete o.drives; delete o.ops },
  ]
  for (const step of steps) {
    step()
    text = JSON.stringify(o)
    if (text.length <= MAX_LINE_CHARS) return text
  }
  return JSON.stringify({ v: o.v, kind: o.kind, at: o.at, atMs: o.atMs, ms: o.ms, app: String(o.app || '').slice(0, 40) })
}

/**
 * The coordinator: the freeze watchdog's worker, run as the hang record's
 * owner. It touches no file itself. Each drive has one io worker
 * (hang-io-worker.cjs, made by deps.makeIo), kept while it answers and
 * thrown away once a job it was late with answers; one job in flight per
 * drive, the rest queued. Every look (deps.now, LOOK_MS apart in the app) it
 * reads the beat and the flags, says the hang lines hangStep asks for (with
 * the label read at that moment and the drives' last known states, and a
 * fresh probe round at a stall's first line), and marks a drive whose job is
 * DEADLINE_MS late as not answering (a 'drive' line, the main thread held or
 * free). Every TICK_LOOKS looks it probes each drive and writes the
 * heartbeat; a change of state writes the heartbeat at once. Lines for the
 * log folder's drive wait in memory while it does not answer (MAX_HELD; of
 * one stall its first line and its newest) and are written in order, each
 * with held: true, when it answers again. With deps.capture (a beta), the
 * stack capture runs as before (watchStep), never while main waits on the
 * user.
 */
function createCoordinator(deps) {
  const L = HANG_LABEL
  const i32 = deps.shared
  const u16 = new Uint16Array(i32.buffer, L.ints * 4, L.units)
  const now = deps.now
  const post = (m) => { try { deps.post(m) } catch { /* the main thread has gone */ } }
  const platform = deps.platform || 'win32'
  const pathJoin = (dir, name) => (platform === 'win32' ? `${dir.replace(/[\\/]+$/, '')}\\${name}` : `${dir.replace(/\/+$/, '')}/${name}`)
  const logFile = (name) => pathJoin(String(deps.logDir || ''), name)
  const drives = new Map()
  let jobSeq = 0
  let looks = 0
  let hang = freshHang(now())
  let look = freshLook(now())
  let beatAt = now()
  let lastBeatSeen = null
  let captureBusy = false
  let lastStack = null
  let windowSince = null
  let failed = new Set()
  let stallLabel = null
  let stopped = false
  let driveLineTimes = []
  let lastJumpCheck = now()
  let lastLookAt = now()
  let lastSampleAt = now()
  /** The looks this thread made late ({ at, late }), and the PC's load ({ from, at, pct }). */
  let lates = []
  let loads = []

  function addDrive(name, folder) {
    if (!name || drives.has(name) || drives.size >= MAX_DRIVES) return drives.get(name) || null
    const t = now()
    const d = { name, folder, io: null, booting: false, late: false, busy: null, missed: false, ok: true, since: t, askedAt: 0, downAt: 0, queue: [], probeN: 0, test: false }
    drives.set(name, d)
    return d
  }

  const stuckCount = () => { let n = 0; for (const d of drives.values()) if (!d.ok) n++; return n }
  /** The drives' states in shared memory (the quit guard reads them): how
   *  many do not answer, how many answer but have held a job LATE_MS or more,
   *  and whether the log folder's drive is either (a line to app.log would
   *  then hold the process's end too). */
  function storeStuck() {
    let late = 0
    for (const d of drives.values()) if (d.ok && d.late) late++
    Atomics.store(i32, L.stuck, stuckCount())
    Atomics.store(i32, L.late, late)
    const ld = drives.get(deps.logDrive)
    Atomics.store(i32, L.logStuck, ld && (!ld.ok || ld.late) ? 1 : 0)
  }

  function pump(d) {
    if (stopped || d.busy || d.queue.length === 0) return
    if (!d.io) {
      let made = null
      try {
        made = deps.makeIo(d.name, (m) => answered(d, made, m), () => gone(d, made), () => online(d, made))
        d.io = made
        // A real io worker is booting until its 'online' event; a stand-in
        // that says nothing of it is up at once.
        d.booting = !!made && made.booting === true
      } catch {
        return
      }
    }
    const job = d.queue.shift()
    job.id = ++jobSeq
    const at = now()
    d.busy = { job, sentAt: at, bootAt: at }
    const wire = { id: job.id, op: job.op }
    if (job.op === 'append') {
      wire.file = job.file
      wire.max = MAX_FILE_BYTES
      if (job.obj) { if (job.held) job.obj.held = true; wire.line = boundLine(job.obj) } else wire.line = job.text
    } else if (job.op === 'stat') { wire.folder = job.folder; wire.name = job.name }
    else if (job.op === 'put') { wire.file = job.file; wire.text = job.text }
    else if (job.op === 'take') { wire.file = job.file }
    else if (job.op === 'hold') { wire.path = job.path }
    try { d.io.send(wire) } catch { /* a worker that has gone: its deadline marks the drive */ }
  }

  function enqueue(d, job) {
    if (!d) return
    if (d.missed) job.held = true
    if (job.op === 'put') d.queue = d.queue.filter((j) => j.op !== 'put')
    if (job.op === 'stat' && d.queue.some((j) => j.op === 'stat')) return
    if (job.stallKey !== undefined && d.missed) {
      // Of one stall, its first line and its newest wait: a newer one
      // takes the place of the newest.
      const same = d.queue.filter((j) => j.stallKey === job.stallKey)
      if (same.length >= 2) d.queue.splice(d.queue.lastIndexOf(same[same.length - 1]), 1)
    }
    d.queue.push(job)
    if (d.queue.length > MAX_HELD) {
      const i = d.queue.findIndex((j) => !j.first)
      d.queue.splice(i >= 0 ? i : 0, 1)
    }
    pump(d)
  }

  function say(obj, extra) {
    const d = drives.get(deps.logDrive)
    enqueue(d, Object.assign({ op: 'append', file: logFile(FREEZES_FILE), obj }, extra || {}))
  }

  function answered(d, io, m) {
    if (d.io !== io || !d.busy || !m || m.id !== d.busy.job.id) return
    const job = d.busy.job
    d.busy = null
    const t = now()
    if (d.missed) {
      // It answers again: say so, and throw this worker away; the next job
      // gets a new one.
      d.missed = false
      try { io.terminate() } catch { /* gone */ }
      d.io = null
      changed(d, true, t)
    }
    if (job.op === 'take' && m.value && typeof m.value === 'object') post({ kind: 'previous', heartbeat: m.value })
    pump(d)
  }

  /** Its thread is up: the job's deadline starts now. */
  function online(d, io) {
    if (!io || d.io !== io) return
    d.booting = false
    if (d.busy) d.busy.sentAt = now()
  }

  /** A worker whose thread did not come up in BOOT_MS: thrown away, its job
   *  sent to a new one. Nothing is said of the drive. */
  function restartIo(d) {
    const io = d.io
    const b = d.busy
    d.io = null
    d.booting = false
    d.busy = null
    if (io) { try { io.terminate() } catch { /* gone */ } }
    if (b) d.queue.unshift(b.job)
    pump(d)
  }

  function gone(d, io) {
    if (d.io !== io) return
    d.io = null
    if (d.busy && !d.missed) { d.busy = null; pump(d) }
  }

  const stalledNow = () => hang.stalled

  function changed(d, ok, at) {
    const t = now()
    if (!ok) {
      d.ok = false
      d.downAt = at
      d.since = at
      if ((hang.stalled || windowSince !== null) && !d.test) failed.add(d.name)
      for (const j of d.queue) j.held = true
    } else {
      d.ok = true
      d.since = t
    }
    storeStuck()
    if (!d.test) {
      driveLineTimes = driveLineTimes.filter((x) => t - x < HOUR_MS)
      if (driveLineTimes.length < DRIVE_LINES_PER_HOUR) {
        driveLineTimes.push(t)
        const line = ok
          ? { v: 2, kind: 'drive', at: new Date(t).toISOString(), atMs: t, drive: d.name, ok: true, downMs: Math.max(0, t - d.downAt), app: deps.app }
          : { v: 2, kind: 'drive', at: new Date(at).toISOString(), atMs: at, drive: d.name, ok: false, mainHeld: stalledNow(), app: deps.app }
        say(line)
        post({ kind: 'said', text: ok ? `[freeze] ${d.name} answered again after ${Math.max(0, t - d.downAt)} ms` : `[freeze] ${d.name} is not answering${stalledNow() ? ' (the main thread is held)' : ''}` })
      }
    }
    heartbeat()
  }

  function probe(d) {
    if (!d || d.busy || d.test) return
    d.askedAt = now()
    d.probeN++
    enqueue(d, { op: 'stat', folder: d.folder, name: `.ccc-probe-${deps.pid}-${d.probeN}-${d.askedAt}` })
  }

  const probeAll = () => { for (const d of drives.values()) probe(d) }

  function drivesNow(withAge) {
    const t = now()
    return [...drives.values()].filter((d) => !d.test).map((d) => (withAge
      ? { drive: d.name, ok: d.ok, sinceMs: d.since, askedMsAgo: d.askedAt ? t - d.askedAt : null }
      : { drive: d.name, ok: d.ok, sinceMs: d.since }))
  }

  function labelNow() {
    const lab = readHangLabel(i32, u16, deps.calls)
    if (!lab) return { call: '', file: '', drive: '', ops: [] }
    const drive = lab.drive || [...lab.ops].reverse().map((o) => o.drive).find((x) => !!x) || ''
    // A drive a stalled call names that is not watched yet: probed from now.
    for (const name of [lab.drive, ...lab.ops.map((o) => o.drive)]) {
      if (name && !drives.has(name)) probe(addDrive(name, rootOf(name, platform)))
    }
    return { call: lab.call, file: lab.file, drive, ops: lab.ops.map((o) => o.label) }
  }

  function stackNow(atMs) {
    if (deps.stackOff) return `off (${deps.stackOff})`
    if (lastStack && lastStack.capturedAt >= atMs) {
      const out = { blockedMs: lastStack.blockedMs }
      if (lastStack.frames) out.frames = lastStack.frames.slice(0, 8)
      if (lastStack.error) out.error = lastStack.error
      return out
    }
    return 'not taken yet'
  }

  function heartbeat() {
    if (!deps.heartbeatPath || stopped) return
    const t = now()
    const flags = Atomics.load(i32, L.flags)
    const hb = { v: 1, at: t, pid: deps.pid, startedAt: deps.startedAt, app: deps.app, beatAt, quit: (flags & L.quitting) !== 0 }
    if (hang.stalled) {
      const lab = stallLabel || labelNow()
      hb.stall = { sinceMs: hang.changedAt, call: lab.call, file: lab.file, drive: lab.drive, ops: lab.ops }
    }
    if (windowSince !== null) hb.window = { sinceMs: windowSince }
    hb.drives = drivesNow(false)
    hb.failed = [...failed]
    enqueue(drives.get(deps.heartbeatDrive), { op: 'put', file: deps.heartbeatPath, text: JSON.stringify(hb) })
  }

  /** What this thread saw in the span: its worst late look, and the PC's load in it. The load is the
   *  average of the reads that overlap the span, each weighted by the part of it inside the span (a
   *  read that began before the stall or ended after it counts only for what was inside), after one
   *  read now: the main thread asks as soon as it runs again, before the next one is due. */
  function loadFor(fromMs, toMs) {
    let late = 0
    for (const l of lates) if (l.at >= fromMs && l.at <= toMs + SPAN_SLACK_MS && l.late > late) late = l.late
    sampleLoad(now())
    let weight = 0
    let sum = 0
    for (const s of loads) {
      const inside = Math.min(s.at, toMs) - Math.max(s.from, fromMs)
      if (inside > 0) { weight += inside; sum += s.pct * inside }
    }
    return { lateMs: Math.round(late), pcPct: weight > 0 ? Math.round(sum / weight) : null }
  }

  function start() {
    lastLookAt = now()
    lastSampleAt = now()
    for (const w of Array.isArray(deps.watched) ? deps.watched : []) {
      if (w && typeof w.drive === 'string' && typeof w.folder === 'string') addDrive(w.drive, w.folder)
    }
    if (deps.logDrive && !drives.has(deps.logDrive)) addDrive(deps.logDrive, String(deps.logDir || ''))
    if (deps.heartbeatPath && deps.heartbeatDrive && !drives.has(deps.heartbeatDrive)) addDrive(deps.heartbeatDrive, rootOf(deps.heartbeatDrive, platform))
    if (deps.heartbeatPath) enqueue(drives.get(deps.heartbeatDrive), { op: 'take', file: deps.heartbeatPath })
    probeAll()
    heartbeat()
    storeStuck()
  }

  function lookNow() {
    if (stopped) return
    const t = now()
    const beat = Atomics.load(i32, L.beat)
    const flags = Atomics.load(i32, L.flags)
    if (beat !== lastBeatSeen) { lastBeatSeen = beat; beatAt = t }
    // How late this look is (this thread was not run on time: the PC was busy or asleep).
    const late = t - lastLookAt - LOOK_MS
    lastLookAt = t
    if (late >= LATE_NOTE_MS) {
      lates.push({ at: t, late })
      if (lates.length > LATE_KEEP) lates = lates.slice(-LATE_KEEP)
    }
    // This thread was not run for a second or more (starved of the processor,
    // or the PC slept): it cannot judge a drive by its own late clock, so the
    // starved part is taken off every deadline and one look's time counts.
    // Starved again and again, the mark comes later, never not at all.
    const gap = t - lastJumpCheck
    if (gap >= DEADLINE_MS) for (const d of drives.values()) if (d.busy) d.busy.sentAt = Math.min(t, d.busy.sentAt + gap - LOOK_MS)
    lastJumpCheck = t
    // The stack capture (betas), as before; never while main waits on the user.
    if (deps.capture) {
      const r = watchStep(look, beat, t)
      look = r.state
      if (r.capture && !captureBusy && (flags & L.userWait) === 0) {
        captureBusy = true
        deps.capture((result) => {
          captureBusy = false
          lastStack = Object.assign({ capturedAt: t, blockedMs: r.blockedMs }, result)
          post(Object.assign({ kind: 'stack', capturedAt: t, blockedMs: r.blockedMs }, result))
        })
      }
    }
    const h = hangStep(hang, beat, flags, t)
    hang = h.state
    if (h.began) {
      failed = new Set([...failed, ...[...drives.values()].filter((d) => !d.ok && !d.test).map((d) => d.name)])
      stallLabel = labelNow()
      heartbeat()
    }
    if (h.ended) {
      stallLabel = null
      if (windowSince === null) failed = new Set()
      heartbeat()
    }
    if (h.line) {
      const lab = labelNow()
      stallLabel = lab
      say({
        v: 2, kind: 'hang', at: new Date(h.line.atMs).toISOString(), atMs: h.line.atMs, n: h.line.n, ms: h.line.ms,
        call: lab.call, file: lab.file, drive: lab.drive, ops: lab.ops, drives: drivesNow(true), stack: stackNow(h.line.atMs),
        saidAtMs: t, app: deps.app, pid: deps.pid,
      }, { stallKey: h.line.atMs, first: h.line.n === 1 })
      // The drives' states in it are the last known; a fresh round now.
      if (h.line.n === 1) probeAll()
    }
    for (const d of drives.values()) {
      d.late = false
      const b = d.busy
      if (!b || d.missed) continue
      if (d.booting) {
        // Its thread is not up yet: a boot is no answer, and no sign of a stuck drive.
        if (t - b.bootAt >= BOOT_MS) restartIo(d)
        continue
      }
      if (t - b.sentAt >= DEADLINE_MS) {
        d.missed = true
        changed(d, false, b.sentAt)
      } else if (t - b.sentAt >= LATE_MS) {
        d.late = true
      }
    }
    storeStuck()
    looks++
    if (looks % LOAD_EVERY === 0 || t - beatAt >= LOAD_STILL_MS) sampleLoad(t)
    if (looks % TICK_LOOKS === 0) {
      probeAll()
      heartbeat()
    }
  }

  /** The PC's load since the last read, kept with the time it covers. */
  function sampleLoad(t) {
    const from = lastSampleAt
    if (t - from < LOAD_MIN_GAP_MS) return
    lastSampleAt = t
    if (typeof deps.pcLoad !== 'function') return
    let pct = null
    try { pct = deps.pcLoad() } catch { pct = null }
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) return
    loads.push({ from, at: t, pct: Math.round(pct) })
    if (loads.length > LOAD_KEEP) loads = loads.slice(-LOAD_KEEP)
  }

  function onMessage(m) {
    if (stopped) return
    if (m === 'quit') { heartbeat(); return }
    if (!m || typeof m !== 'object') return
    if (m.kind === 'append' && LOG_FILES.has(m.file) && typeof m.line === 'string') {
      if (m.line.length > MAX_APPEND_CHARS) {
        // Whole or not at all: a cut line is broken JSON in the file.
        post({ kind: 'said', text: `[freeze] a line for ${m.file} of ${m.line.length} characters is over ${MAX_APPEND_CHARS}: not written` })
        return
      }
      enqueue(drives.get(deps.logDrive), { op: 'append', file: logFile(m.file), text: m.line })
      return
    }
    if (m.kind === 'load') {
      if (!Number.isFinite(m.id) || !Number.isFinite(m.fromMs) || !Number.isFinite(m.toMs)) return
      post(Object.assign({ kind: 'load', id: m.id }, loadFor(m.fromMs, m.toMs)))
      return
    }
    if (m.kind === 'window') {
      const was = windowSince
      windowSince = typeof m.sinceMs === 'number' && Number.isFinite(m.sinceMs) ? m.sinceMs : null
      if (windowSince !== null && was === null) failed = new Set([...failed, ...[...drives.values()].filter((d) => !d.ok && !d.test).map((d) => d.name)])
      if (windowSince === null && !hang.stalled) failed = new Set()
      heartbeat()
      return
    }
    if (m.kind === 'test-stick' && deps.testHooks === true && typeof m.path === 'string') {
      const d = drives.get('test-stuck') || addDrive('test-stuck', '')
      if (d) { d.test = true; enqueue(d, { op: 'hold', path: m.path }) }
    }
  }

  function stop() {
    stopped = true
    for (const d of drives.values()) { if (d.io) { try { d.io.terminate() } catch { /* gone */ } } d.io = null }
  }

  return {
    start, look: lookNow, onMessage, stop,
    drives: () => [...drives.values()].map((d) => ({ drive: d.name, ok: d.ok, busy: !!d.busy, queued: d.queue.length, test: d.test })),
  }
}

function run(data, port) {
  const { Worker } = require('node:worker_threads')
  let inspector = null
  if (data.stack === true) { try { inspector = require('node:inspector') } catch { /* below */ } }
  let saidUnavailable = false
  const unavailable = (reason) => {
    if (saidUnavailable) return
    saidUnavailable = true
    try { port.postMessage({ kind: 'unavailable', reason }) } catch { /* the main thread has gone */ }
  }
  const ios = new Map()
  const capture = data.stack === true ? (done) => {
    if (!inspector || typeof inspector.Session !== 'function') { unavailable('no inspector'); done({ error: 'no inspector' }); return }
    const session = new inspector.Session()
    try {
      session.connectToMainThread()
    } catch {
      unavailable('no session to the main thread')
      done({ error: 'no session to the main thread' })
      return
    }
    captureStack(session, { pauseWaitMs: PAUSE_WAIT_MS, setTimer: setTimeout, clearTimer: clearTimeout }, done)
  } : null
  // The PC's busy share since the last read, from the processors' times (null when they cannot be read).
  const os = require('node:os')
  const cpuTimes = () => {
    let idle = 0
    let total = 0
    for (const c of os.cpus()) { idle += c.times.idle; total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq }
    return { idle, total }
  }
  let lastTimes = null
  try { lastTimes = cpuTimes() } catch { lastTimes = null }
  const pcLoad = () => {
    const cur = cpuTimes()
    const prev = lastTimes
    lastTimes = cur
    if (!prev) return null
    const total = cur.total - prev.total
    return total > 0 ? Math.max(0, Math.min(100, 100 * (1 - (cur.idle - prev.idle) / total))) : null
  }
  const co = createCoordinator({
    pcLoad,
    shared: data.beat,
    calls: Array.isArray(data.calls) ? data.calls : [],
    now: () => Date.now(),
    post: (m) => port.postMessage(m),
    logDir: data.logDir,
    logDrive: data.logDrive,
    heartbeatPath: data.heartbeatPath || null,
    heartbeatDrive: data.heartbeatDrive || null,
    watched: data.watched,
    app: String(data.app || ''),
    pid: data.pid,
    startedAt: data.startedAt,
    stackOff: data.stack === true ? null : String(data.stackOff || 'not asked'),
    platform: data.platform,
    testHooks: data.testHooks === true,
    capture,
    makeIo: (name, onAnswer, onGone, onOnline) => {
      const w = new Worker(String(data.io), { eval: true, workerData: { cccHangIo: true, testHooks: data.testHooks === true }, env: {} })
      w.unref()
      ios.set(name, w)
      w.on('online', () => onOnline())
      w.on('message', onAnswer)
      w.on('error', () => onGone())
      w.on('exit', () => { if (ios.get(name) === w) ios.delete(name); onGone() })
      return { send: (job) => w.postMessage(job), terminate: () => { if (ios.get(name) === w) ios.delete(name); void w.terminate() }, booting: true }
    },
  })
  const tick = setInterval(() => co.look(), LOOK_MS)
  port.on('message', (m) => {
    if (m === 'stop') { clearInterval(tick); co.stop(); try { port.close() } catch { /* closed */ } return }
    if (m && typeof m === 'object' && m.kind === 'state' && data.testHooks === true) {
      // The e2e state read (CCC_E2E_WATCHDOG only): drives, threads, their
      // loops' busy time and heaps; figures and drive names only.
      const elu = (p) => { try { const e = p.eventLoopUtilization(); return { activeMs: Math.round(e.active), idleMs: Math.round(e.idle) } } catch { return null } }
      let self = null
      try { self = elu(require('node:perf_hooks').performance) } catch { self = null }
      const io = [...ios.entries()].map(([drive, w]) => ({ drive, elu: elu(w.performance) }))
      let selfHeap = null
      try { selfHeap = require('node:v8').getHeapStatistics().used_heap_size } catch { selfHeap = null }
      let selfCpu = null
      try { const u = process.threadCpuUsage(); selfCpu = { userUs: u.user, systemUs: u.system } } catch { selfCpu = null }
      // The stuck count is read in this same turn as the drives: one moment.
      try { port.postMessage({ kind: 'state', id: m.id, drives: co.drives(), stuck: Atomics.load(data.beat, HANG_LABEL.stuck), threads: 1 + ios.size, self, selfCpu, selfHeap, io }) } catch { /* gone */ }
      return
    }
    co.onMessage(m)
  })
  co.start()
}

const wt = require('node:worker_threads')
if (!wt.isMainThread && wt.workerData && wt.workerData.cccFreezeWatchdog === true && wt.workerData.beat instanceof Int32Array) {
  run(wt.workerData, wt.parentPort)
}

module.exports = {
  watchStep, freshLook, captureStack, frameText, hangStep, freshHang, readHangLabel, createCoordinator, boundLine, run,
  HANG_LABEL, STALL_MS, MAX_PER_HOUR, PAUSE_WAIT_MS, JUMP_MS, QUIT_HANG_MS, RELINE_MS, DEADLINE_MS, TICK_LOOKS, LOOK_MS, MAX_HELD, MAX_DRIVES, MAX_LINE_CHARS,
  LATE_MS, BOOT_MS, MAX_APPEND_CHARS,
}
