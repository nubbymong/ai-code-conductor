// Performance harness: the counters the beta.33 probes install in the app (scripts/perf, see
// README.md, "The beta.33 probes").
//
// Each is a plain function that run-matrix.cjs sends whole, as `(${fn})(args)`, to the app window
// over CDP (Runtime.evaluate, Page.addScriptToEvaluateOnNewDocument) or to main over its inspector,
// so it must use nothing from this file's scope. The unit suite runs the same functions against
// stand-ins (tests/unit/scripts/perf-probes.test.ts). They count and never change what the app
// does, with two costs the README names: one more listener per counted stream on the preload
// bridge (each counted message crosses the bridge once more, and a Services push is turned into
// JSON once to be measured), and a wrapper round main's fs.readFileSync.
'use strict'

/**
 * The app window: one more listener on each stream of the preload bridge (window.electronAPI) the
 * probes count. Services health pushes (serviceHealth.onUpdate: count, and the size of each as JSON
 * text), status-line updates (statusline.onUpdate, per session) and terminal data (pty.onData, per
 * session in `sessionIds`: calls and characters). Installed once per page; a later call adds the
 * sessions it has not seen. Returns what is counted.
 */
function installBridgeProbe(win, sessionIds) {
  const api = win.electronAPI || {}
  const p = win.__cccPerfBridge || (win.__cccPerfBridge = { installedAt: Date.now(), health: { n: 0, chars: 0, max: 0 }, status: { n: 0, bySession: {} }, data: {}, on: {} })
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
      api.pty.onData(id, (data) => {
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
  if (p) for (const [id, s] of Object.entries(p.data)) data[id] = { n: s.n, chars: s.chars }
  return {
    t: Date.now(),
    bridge: p ? { installedAt: p.installedAt, health: { ...p.health }, status: { n: p.status.n, bySession: { ...p.status.bySession } }, data } : null,
    react: r ? { ...r } : null,
  }
}

/**
 * Main, over its inspector: a wrapper round fs.readFileSync that counts the reads of any
 * `.claude.json` (the account identity poll reads a profile's whole file there when it moved),
 * their bytes and the time the read took (not the parse after it: the CPU profile has that).
 * Every other read passes straight through. g.__cccPerfMain holds the counts; installed once.
 */
function installMainProbe(fsMod, g, clock) {
  if (g.__cccPerfMain) return g.__cccPerfMain.installedAt
  const now = clock || (() => Number(process.hrtime.bigint()) / 1e6)
  const c = { installedAt: Date.now(), claudeJson: { reads: 0, bytes: 0, ms: 0 } }
  const orig = fsMod.readFileSync
  const IDENTITY = /[\\/]\.claude\.json$/i
  fsMod.readFileSync = function readFileSyncCounted(file, ...rest) {
    if (typeof file !== 'string' || !IDENTITY.test(file)) return orig.call(this, file, ...rest)
    const t = now()
    const out = orig.call(this, file, ...rest)
    c.claudeJson.reads++
    c.claudeJson.ms += now() - t
    c.claudeJson.bytes += (out && out.length) || 0
    return out
  }
  g.__cccPerfMain = c
  return c.installedAt
}

/** Main's counters now (null when not installed). */
function readMainProbe(g) {
  const c = g.__cccPerfMain
  return c ? { installedAt: c.installedAt, claudeJson: { ...c.claudeJson } } : null
}

/** The expression that runs `fn` where it is sent: `raw` are expressions there (`window`,
 *  `require('fs')`), `json` values written out as JSON after them. */
function call(fn, raw = [], json = []) {
  return `(${fn.toString()})(${[...raw, ...json.map((a) => JSON.stringify(a))].join(', ')})`
}

module.exports = { installBridgeProbe, installReactProbe, readPageProbes, installMainProbe, readMainProbe, call }
