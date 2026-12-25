// Performance harness: the counters the beta.33 probes install in the app (scripts/perf, see
// README.md, "The beta.33 probes").
//
// Each is a plain function that run-matrix.cjs sends whole, as `(${fn})(args)`, to the app window
// over CDP (Runtime.evaluate, Page.addScriptToEvaluateOnNewDocument) or to main over its inspector,
// so it must use nothing from this file's scope. The unit suite runs the same functions against
// stand-ins (tests/unit/scripts/perf-probes.test.ts). They count and never change what the app
// does, with the costs the README names: one more listener per counted stream on the preload
// bridge (each counted message crosses the bridge once more, and a Services push is turned into
// JSON once to be measured), and wrappers round main's fs functions and webContents.send (2.1.3-beta.40,
// OPT40 PR 1: every file call by file name, every message to the window by kind; they count from
// outside, so a build that keeps no counters of its own, 2.1.2, gives the same figures).
'use strict'

/**
 * The app window: one more listener on each stream of the preload bridge (window.electronAPI) the
 * probes count. Services health pushes (serviceHealth.onUpdate: count, and the size of each as JSON
 * text), status-line updates (statusline.onUpdate, per session) and terminal data (pty.onData, per
 * session in `sessionIds`: calls and characters, and in `gaps` how many calls came within 1, 4 and
 * 17 ms of the one before in their session: parts of one piece of output come close together).
 * Installed once per page; a later call adds the sessions it has not seen. Returns what is counted.
 */
function installBridgeProbe(win, sessionIds) {
  const api = win.electronAPI || {}
  const p = win.__cccPerfBridge || (win.__cccPerfBridge = { installedAt: Date.now(), health: { n: 0, chars: 0, max: 0 }, status: { n: 0, bySession: {} }, data: {}, gaps: {}, on: {} })
  if (!p.on.health && api.serviceHealth && typeof api.serviceHealth.onUpdate === 'function') {
    api.serviceHealth.onUpdate((snap) => {
      let c = 0
      try { c = JSON.stringify(snap).length } catch { c = 0 }
      p.health.n++
      p.health.chars += c
      if (c > p.health.max) p.health.max = c
    })
    p.on.health = true
  }
  if (!p.on.status && api.statusline && typeof api.statusline.onUpdate === 'function') {
    api.statusline.onUpdate((d) => {
      const id = d && typeof d.sessionId === 'string' ? d.sessionId : '?'
      p.status.n++
      p.status.bySession[id] = (p.status.bySession[id] || 0) + 1
    })
    p.on.status = true
  }
  if (api.pty && typeof api.pty.onData === 'function') {
    for (const id of sessionIds || []) {
      if (typeof id !== 'string' || p.data[id]) continue
      const s = (p.data[id] = { n: 0, chars: 0 })
      const g = (p.gaps[id] = { under1: 0, under4: 0, under17: 0 })
      let at = null
      api.pty.onData(id, (data) => {
        const now = (win.performance || Date).now()
        const since = at === null ? Infinity : now - at
        at = now
        if (since < 17) g.under17++
        if (since < 4) g.under4++
        if (since < 1) g.under1++
        s.n++
        s.chars += typeof data === 'string' ? data.length : (data && data.byteLength) || 0
      })
    }
  }
  return { installedAt: p.installedAt, health: !!p.on.health, status: !!p.on.status, sessions: Object.keys(p.data).length }
}

/**
 * The app window, before React loads (Page.addScriptToEvaluateOnNewDocument, then a reload): a
 * stand-in for the React DevTools hook that counts. React calls its onCommitFiberRoot once per
 * commit, in production builds too. Per commit it walks only the part of the tree the commit
 * re-rendered, as React DevTools does: a fiber whose children are the same objects as in the
 * previous commit bailed out, with its whole subtree. A fiber counts as rendered when it is new
 * (no alternate) or carries React's PerformedWork flag (1: its component ran). Nothing when a hook
 * is already there (a real DevTools). win.__cccReact: commits, fibers rendered, fibers mounted,
 * renderers injected, walks that threw.
 */
function installReactProbe(win) {
  if (win.__REACT_DEVTOOLS_GLOBAL_HOOK__) return false
  const stats = { commits: 0, fibers: 0, mounts: 0, renderers: 0, errors: 0 }
  win.__cccReact = stats
  const PERFORMED_WORK = 1
  const walk = (root) => {
    let rendered = 0
    let mounted = 0
    const stack = root && root.current ? [root.current] : []
    while (stack.length) {
      const f = stack.pop()
      const alt = f.alternate
      if (!alt) mounted++
      if (!alt || (f.flags & PERFORMED_WORK) === PERFORMED_WORK) rendered++
      if (!alt || f.child !== alt.child) for (let c = f.child; c; c = c.sibling) stack.push(c)
    }
    return { rendered, mounted }
  }
  const renderers = new Map()
  win.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false,
    supportsFiber: true,
    renderers,
    inject(internals) { stats.renderers++; renderers.set(stats.renderers, internals); return stats.renderers },
    onCommitFiberRoot(_id, root) {
      stats.commits++
      try { const r = walk(root); stats.fibers += r.rendered; stats.mounts += r.mounted } catch { stats.errors++ }
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    setStrictMode() {},
    checkDCE() {},
  }
  return true
}

/** The app window's counters now, as plain data: the bridge's and React's (null where not
 *  installed). */
function readPageProbes(win) {
  const p = win.__cccPerfBridge
  const r = win.__cccReact
  const data = {}
  const gaps = {}
  if (p) for (const [id, s] of Object.entries(p.data)) data[id] = { n: s.n, chars: s.chars }
  if (p) for (const [id, g] of Object.entries(p.gaps)) gaps[id] = { ...g }
  return {
    t: Date.now(),
    bridge: p ? { installedAt: p.installedAt, health: { ...p.health }, status: { n: p.status.n, bySession: { ...p.status.bySession } }, data, gaps } : null,
    react: r ? { ...r } : null,
  }
}

/**
 * Main, over its inspector: what it does, counted from outside. g.__cccPerfMain holds the counts;
 * installed once. Three counters, none of which changes what a call does, returns or throws:
 *  - `.claude.json` reads: wrappers round fs.readFileSync and fs.promises.readFile that count the
 *    reads of any `.claude.json` (the account identity poll reads a profile's whole file when it
 *    moved: off the thread since 2.1.3-beta.43, `offThread` of the reads), their bytes and the time
 *    the synchronous ones held the thread (not the parse after it: the CPU profile has that).
 *  - every file call, by file name (OPT40 PR 1): the synchronous forms (they hold main's thread:
 *    their time is kept), the callback forms and the promises' forms of the fs functions below.
 *    All 31 synchronous forms the app times itself (main-thread-timing.ts FS_SYNC) are wrapped, and
 *    a test holds the two lists together. A call that works on an open descriptor (read, write, fsync,
 *    fdatasync, fstat, ftruncate, close) is counted in `fd`, a count of its own, so a file call stays
 *    one per open, and named by the file its openSync opened or "(fd)"; its time, when it is
 *    synchronous, is always in syncMs. A call made inside another counted call (fs.writeFile opening
 *    through fs.open) counts once, as the outer one. A call through a function taken from fs before
 *    this ran is not seen, nor is a FileHandle's own method (fs.promises.open's) or fs.watch. The
 *    names are the file's own name, at most FILE_NAMES of them, the rest in "(other names)".
 *  - every message main sends the window (OPT40 PR 1): webContents.send, by channel, with the ids
 *    of sessions and the like folded into "<id>" (at most MESSAGE_KINDS kinds). Only when `electron`
 *    is given: the prototype that holds `send` is wrapped, so a window made later is counted too.
 *    `wrapped` is how many send functions were wrapped: with none, nothing is counted and the rate
 *    is not measured (messageRates), never 0.
 * Every other call passes straight through.
 */
function installMainProbe(fsMod, g, clock, electron) {
  if (g.__cccPerfMain) return g.__cccPerfMain.installedAt
  const now = clock || (() => Number(process.hrtime.bigint()) / 1e6)
  const FILE_NAMES = 3000
  const MESSAGE_KINDS = 300
  const c = {
    installedAt: Date.now(),
    claudeJson: { reads: 0, bytes: 0, ms: 0, offThread: 0 },
    files: { calls: 0, sync: 0, async: 0, promise: 0, syncMs: 0, byName: {}, fd: 0, fdByName: {} },
    messages: { total: 0, byChannel: {}, wrapped: 0 },
  }
  const IDENTITY = /[\\/]\.claude\.json$/i
  const base = (s) => { const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i >= 0 ? s.slice(i + 1) : s }
  const nameOf = (f) => {
    try {
      if (typeof f === 'string') return base(f) || '(other)'
      if (typeof f === 'number') return '(fd)'
      if (f && typeof f === 'object' && typeof f.pathname === 'string') return base(decodeURIComponent(f.pathname)) || '(other)'
      if (f && typeof f === 'object' && typeof f.byteLength === 'number') return base(Buffer.from(f).toString()) || '(other)'
    } catch { /* an odd argument is named (other) */ }
    return '(other)'
  }
  const bump = (table, key, cap) => {
    if (table[key] === undefined && Object.keys(table).length >= cap) key = key.startsWith('(') ? key : '(other names)'
    table[key] = (table[key] || 0) + 1
  }
  let depth = 0
  const count = (file, kind) => {
    try {
      c.files.calls++
      c.files[kind]++
      bump(c.files.byName, nameOf(file), FILE_NAMES)
    } catch { /* counting never breaks a call */ }
  }
  const keep = (wrapper, orig) => {
    for (const k of Reflect.ownKeys(orig)) { if (k !== 'length' && k !== 'name' && k !== 'prototype') { try { wrapper[k] = orig[k] } catch { /* read-only */ } } }
    try { Object.defineProperty(wrapper, 'name', { value: orig.name }) } catch { /* not renamed */ }
    return wrapper
  }
  // The descriptors an openSync gave out and not yet closed, by the file's name (bounded; a descriptor not seen opened is "(fd)").
  const fdFiles = new Map()
  const countFd = (fd) => {
    try {
      c.files.fd++
      bump(c.files.fdByName, typeof fd === 'number' && fdFiles.has(fd) ? fdFiles.get(fd) : '(fd)', FILE_NAMES)
    } catch { /* counting never breaks a call */ }
  }
  const noteOpened = (file, fd) => {
    try {
      if (typeof fd !== 'number') return
      if (fdFiles.size >= 4096) fdFiles.clear()
      fdFiles.set(fd, nameOf(file))
    } catch { /* an odd descriptor stays unnamed */ }
  }
  const wrapSync = (obj, name) => {
    const orig = obj[name]
    const opens = name === 'openSync'
    obj[name] = keep(function (...args) {
      if (depth > 0) return orig.apply(this, args)
      depth++
      const t = now()
      let out
      try { out = orig.apply(this, args); return out } finally { c.files.syncMs += now() - t; depth--; count(args[0], 'sync'); if (opens) noteOpened(args[0], out) }
    }, orig)
  }
  // The synchronous forms that work on a descriptor: their time holds the thread, and they are counted in `fd`.
  const wrapFdSync = (obj, name) => {
    const orig = obj[name]
    obj[name] = keep(function (...args) {
      if (depth > 0) return orig.apply(this, args)
      depth++
      const t = now()
      try { return orig.apply(this, args) } finally { c.files.syncMs += now() - t; depth--; countFd(args[0]); if (name === 'closeSync') fdFiles.delete(args[0]) }
    }, orig)
  }
  const wrapFdAsync = (obj, name) => {
    const orig = obj[name]
    obj[name] = keep(function (...args) {
      if (depth > 0) return orig.apply(this, args)
      depth++
      try { return orig.apply(this, args) } finally { depth--; countFd(args[0]); if (name === 'close') fdFiles.delete(args[0]) }
    }, orig)
  }
  const wrapAsync = (obj, name, kind) => {
    const orig = obj[name]
    obj[name] = keep(function (...args) {
      if (depth > 0) return orig.apply(this, args)
      depth++
      try { return orig.apply(this, args) } finally { depth--; count(args[0], kind) }
    }, orig)
  }
  // The .claude.json reads first, so the file-call wrapper sits outside it and counts that read too.
  const readOrig = fsMod.readFileSync
  fsMod.readFileSync = function readFileSyncCounted(file, ...rest) {
    if (typeof file !== 'string' || !IDENTITY.test(file)) return readOrig.call(this, file, ...rest)
    const t = now()
    const out = readOrig.call(this, file, ...rest)
    c.claudeJson.reads++
    c.claudeJson.ms += now() - t
    c.claudeJson.bytes += (out && out.length) || 0
    return out
  }
  const promiseRead = fsMod.promises && fsMod.promises.readFile
  if (typeof promiseRead === 'function') {
    fsMod.promises.readFile = keep(function readFileCounted(file, ...rest) {
      const out = promiseRead.call(this, file, ...rest)
      if (typeof file !== 'string' || !IDENTITY.test(file)) return out
      return out.then((read) => {
        c.claudeJson.reads++
        c.claudeJson.offThread++
        c.claudeJson.bytes += (read && read.length) || 0
        return read
      })
    }, promiseRead)
  }
  // The 31 synchronous forms main-thread-timing.ts FS_SYNC times (24 by a path, 7 on a descriptor), and the callback and promise forms of them.
  const SYNC = ['readFileSync', 'writeFileSync', 'appendFileSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'readdirSync', 'accessSync', 'mkdirSync', 'unlinkSync', 'renameSync', 'copyFileSync', 'rmSync', 'readlinkSync', 'realpathSync', 'opendirSync', 'truncateSync', 'utimesSync', 'chmodSync', 'cpSync', 'mkdtempSync', 'rmdirSync', 'symlinkSync']
  const FD_SYNC = ['readSync', 'writeSync', 'fsyncSync', 'fdatasyncSync', 'fstatSync', 'ftruncateSync', 'closeSync']
  const ASYNC = ['readFile', 'writeFile', 'appendFile', 'stat', 'lstat', 'access', 'open', 'readdir', 'mkdir', 'unlink', 'rename', 'copyFile', 'rm', 'readlink', 'realpath', 'opendir', 'truncate', 'utimes', 'chmod', 'cp', 'mkdtemp', 'rmdir', 'symlink']
  const FD_ASYNC = ['read', 'write', 'fsync', 'fdatasync', 'fstat', 'ftruncate', 'close']
  for (const n of SYNC) if (typeof fsMod[n] === 'function') wrapSync(fsMod, n)
  for (const n of FD_SYNC) if (typeof fsMod[n] === 'function') wrapFdSync(fsMod, n)
  for (const n of ASYNC) if (typeof fsMod[n] === 'function') wrapAsync(fsMod, n, 'async')
  for (const n of FD_ASYNC) if (typeof fsMod[n] === 'function') wrapFdAsync(fsMod, n)
  // realpath has a native form of its own; it is a function property of the one just wrapped.
  if (typeof fsMod.realpathSync === 'function' && typeof fsMod.realpathSync.native === 'function') wrapSync(fsMod.realpathSync, 'native')
  if (typeof fsMod.realpath === 'function' && typeof fsMod.realpath.native === 'function') wrapAsync(fsMod.realpath, 'native', 'async')
  const promises = fsMod.promises
  if (promises && typeof promises === 'object') for (const n of ASYNC) if (typeof promises[n] === 'function') wrapAsync(promises, n, 'promise')
  if (electron && electron.webContents && typeof electron.webContents.getAllWebContents === 'function') {
    const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{12,}/gi
    const seen = new Set()
    for (const wc of electron.webContents.getAllWebContents()) {
      let o = wc
      while (o && !Object.prototype.hasOwnProperty.call(o, 'send')) o = Object.getPrototypeOf(o)
      if (!o || seen.has(o) || typeof o.send !== 'function') continue
      seen.add(o)
      const send = o.send
      try {
        Object.defineProperty(o, 'send', {
          configurable: true, writable: true, enumerable: false,
          value: keep(function (channel, ...rest) {
            try { c.messages.total++; bump(c.messages.byChannel, String(channel).replace(ID, '<id>'), MESSAGE_KINDS) } catch { /* counting never breaks a send */ }
            return send.call(this, channel, ...rest)
          }, send),
        })
        c.messages.wrapped++
      } catch { /* a send that cannot be wrapped is not counted */ }
    }
  }
  g.__cccPerfMain = c
  return c.installedAt
}

/** Main's counters now (null when not installed). */
function readMainProbe(g) {
  const c = g.__cccPerfMain
  return c ? { installedAt: c.installedAt, claudeJson: { ...c.claudeJson }, files: { ...c.files, byName: { ...c.files.byName }, fdByName: { ...c.files.fdByName } }, messages: { total: c.messages.total, byChannel: { ...c.messages.byChannel }, wrapped: c.messages.wrapped } } : null
}

/**
 * Main, for the restore reading (2.1.3-beta.42, WAIT42 PR 7; lib/restore.cjs): what main sees of a restore, from outside, so a build that
 * keeps no counters of its own (2.1.3-beta.41) gives the same figures.
 *  - every call that starts a session (the pty:spawn handler, wrapped in ipcMain's table of handlers): when it came, when it answered,
 *    and when its session first sent output (the first message on pty:data:<id>, seen in webContents.send): a start is in flight
 *    between the call and that output;
 *  - a timer in main every `everyMs`: how late each tick came, so a hold of main's thread shows as a late tick (`holds`, those of
 *    `minHoldMs` or more, the timer's own period taken off).
 * `wrapped.spawn` is 1 when the handler was found and wrapped, `wrapped.send` how many send functions were wrapped; with none, the
 * starts are not counted (not measured, never 0). Every call passes straight through. g.__cccPerfRestore.
 */
function installRestoreProbe(g, electron, everyMs = 20, minHoldMs = 100) {
  if (g.__cccPerfRestore) return g.__cccPerfRestore.installedAt
  const SPAWN = 'pty:spawn'
  const DATA = 'pty:data:'
  const c = { installedAt: Date.now(), spawns: [], byId: Object.create(null), wrapped: { spawn: 0, send: 0 }, lag: { everyMs, ticks: 0, maxMs: 0, holds: [] }, timer: null }
  let last = Date.now()
  c.timer = setInterval(() => {
    const t = Date.now()
    const late = t - last - everyMs
    last = t
    c.lag.ticks++
    if (late > c.lag.maxMs) c.lag.maxMs = late
    if (late >= minHoldMs && c.lag.holds.length < 400) c.lag.holds.push({ at: t, ms: late })
  }, everyMs)
  if (c.timer && typeof c.timer.unref === 'function') c.timer.unref()
  const table = electron && electron.ipcMain && electron.ipcMain._invokeHandlers
  if (table && typeof table.get === 'function' && typeof table.set === 'function') {
    const orig = table.get(SPAWN)
    if (typeof orig === 'function') {
      table.set(SPAWN, function (event, id, ...rest) {
        const rec = { id: String(id), t0: Date.now(), t1: null, first: null, error: false }
        try { if (c.spawns.length < 2000) { c.spawns.push(rec); c.byId[rec.id] = rec } } catch { /* counting never breaks a start */ }
        let out
        try { out = orig.call(this, event, id, ...rest) } catch (e) { rec.t1 = Date.now(); rec.error = true; throw e }
        Promise.resolve(out).then(() => { rec.t1 = Date.now() }, () => { rec.t1 = Date.now(); rec.error = true })
        return out
      })
      c.wrapped.spawn = 1
    }
  }
  if (electron && electron.webContents && typeof electron.webContents.getAllWebContents === 'function') {
    const seen = new Set()
    for (const wc of electron.webContents.getAllWebContents()) {
      let o = wc
      while (o && !Object.prototype.hasOwnProperty.call(o, 'send')) o = Object.getPrototypeOf(o)
      if (!o || seen.has(o) || typeof o.send !== 'function') continue
      seen.add(o)
      const send = o.send
      try {
        Object.defineProperty(o, 'send', {
          configurable: true, writable: true, enumerable: false,
          value: function (channel, ...rest) {
            try {
              if (typeof channel === 'string' && channel.startsWith(DATA)) {
                const rec = c.byId[channel.slice(DATA.length)]
                if (rec && rec.first === null) rec.first = Date.now()
              }
            } catch { /* counting never breaks a send */ }
            return send.call(this, channel, ...rest)
          },
        })
        c.wrapped.send++
      } catch { /* a send that cannot be wrapped is not counted */ }
    }
  }
  g.__cccPerfRestore = c
  return c.installedAt
}

/** The restore probe's readings now (null when not installed): each start's times, the timer's lateness, what was wrapped. */
function readRestoreProbe(g) {
  const c = g.__cccPerfRestore
  return c ? { installedAt: c.installedAt, now: Date.now(), spawns: c.spawns.map((s) => ({ ...s })), wrapped: { ...c.wrapped }, lag: { everyMs: c.lag.everyMs, ticks: c.lag.ticks, maxMs: c.lag.maxMs, holds: c.lag.holds.map((h) => ({ ...h })) } } : null
}

/** The restore probe's timer stopped (it is unref'd and cheap, but the next reading does not need it). */
function stopRestoreProbe(g) {
  const c = g.__cccPerfRestore
  if (c && c.timer) { clearInterval(c.timer); c.timer = null; return true }
  return false
}

/** The expression that runs `fn` where it is sent: `raw` are expressions there (`window`,
 *  `require('fs')`), `json` values written out as JSON after them. */
function call(fn, raw = [], json = []) {
  return `(${fn.toString()})(${[...raw, ...json.map((a) => JSON.stringify(a))].join(', ')})`
}

module.exports = { installBridgeProbe, installReactProbe, readPageProbes, installMainProbe, readMainProbe, installRestoreProbe, readRestoreProbe, stopRestoreProbe, call }
