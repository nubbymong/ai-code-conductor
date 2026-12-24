// Performance harness: the beta.33 probes' arithmetic (scripts/perf, see README.md, "The beta.33
// probes").
//
// Pure functions: what the counters (lib/page-probes.cjs), the Services PTY block, the browser's
// tracing and the process-start trace recorded in, rates and tables out. Nothing here reads the
// disk, so the unit suite runs it on any machine (tests/unit/scripts/perf-probes.test.ts).
'use strict'

const KB = 1024

const finite = (v) => typeof v === 'number' && Number.isFinite(v)
/** b - a for a counter, or null when either is missing or it went back (the page was reloaded,
 *  so its counters began again). */
function grew(a, b) {
  if (!finite(a) || !finite(b) || b < a) return null
  return b - a
}
const per = (count, seconds) => (count === null || !(seconds > 0) ? null : count / seconds)
const meanOf = (values) => { const v = values.filter(finite); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null }

/** The median of the finite values (the mean of the middle two of an even count), null with none. */
function median(values) {
  const v = (values || []).filter(finite).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

/**
 * The preload bridge's streams between two readings of the page's counters (readPageProbes):
 * Services health pushes a minute, their mean size as JSON (KB) and KB a minute; status-line
 * updates a second, in all and per session that sent one; terminal data calls and KB a second per
 * session, and of those calls a second the ones that came within 1, 4 and 17 ms of the one before,
 * the mean over the sessions counted at both ends. Null when either reading has no
 * bridge, when the two are from different installs, or when no time passed.
 */
function bridgeRates(a, b) {
  const A = a && a.bridge
  const B = b && b.bridge
  if (!A || !B || A.installedAt !== B.installedAt) return null
  const seconds = (b.t - a.t) / 1000
  if (!(seconds > 0)) return null
  const pushes = grew(A.health.n, B.health.n)
  const chars = grew(A.health.chars, B.health.chars)
  const updates = grew(A.status.n, B.status.n)
  const statusSessions = Object.keys(B.status.bySession || {}).filter((id) => id !== '?' && grew((A.status.bySession || {})[id] || 0, B.status.bySession[id]) > 0)
  const sessions = Object.keys(B.data || {}).filter((id) => A.data && A.data[id])
  const perSession = {}
  for (const id of sessions) {
    perSession[id] = { callsPerSec: per(grew(A.data[id].n, B.data[id].n), seconds), kbPerSec: per(grew(A.data[id].chars, B.data[id].chars), seconds * KB) }
  }
  return {
    seconds,
    servicesPushesPerMin: per(pushes, seconds / 60),
    servicesKbPerPush: pushes > 0 && chars !== null ? chars / pushes / KB : null,
    servicesKbPerMin: per(chars, (seconds / 60) * KB),
    servicesMaxKb: finite(B.health.max) ? B.health.max / KB : null,
    statusPerSec: per(updates, seconds),
    statusSessions: statusSessions.length,
    statusPerSessionPerSec: statusSessions.length && updates !== null ? updates / seconds / statusSessions.length : null,
    dataSessions: sessions.length,
    dataCallsPerSessionPerSec: meanOf(sessions.map((id) => perSession[id].callsPerSec)),
    dataKbPerSessionPerSec: meanOf(sessions.map((id) => perSession[id].kbPerSec)),
    ...Object.fromEntries([1, 4, 17].map((ms) => [`dataUnder${ms}PerSessionPerSec`, meanOf(sessions.map((id) => {
      const g = A.gaps && A.gaps[id], h = B.gaps && B.gaps[id]
      return g && h ? per(grew(g[`under${ms}`], h[`under${ms}`]), seconds) : null
    }))])),
    perSession,
  }
}

/**
 * Main's PTY chunks between two readings of the Services PTY block (its `sessions`: sessionId,
 * chunksFromPty, bytesFromPty), `seconds` apart: per session chunks and KB a second, and the mean
 * over the sessions in both readings whose counts did not go back. Null with no such session.
 */
function mainChunkRates(ptyA, ptyB, seconds) {
  if (!Array.isArray(ptyA) || !Array.isArray(ptyB) || !(seconds > 0)) return null
  const before = new Map(ptyA.map((s) => [s && s.sessionId, s]))
  const perSession = {}
  for (const s of ptyB) {
    const p = s && before.get(s.sessionId)
    if (!p) continue
    const chunks = grew(p.chunksFromPty, s.chunksFromPty)
    if (chunks === null) continue
    perSession[s.sessionId] = { chunksPerSec: chunks / seconds, kbPerSec: per(grew(p.bytesFromPty, s.bytesFromPty), seconds * KB) }
  }
  const ids = Object.keys(perSession)
  if (!ids.length) return null
  return {
    sessions: ids.length,
    chunksPerSessionPerSec: meanOf(ids.map((id) => perSession[id].chunksPerSec)),
    kbPerSessionPerSec: meanOf(ids.map((id) => perSession[id].kbPerSec)),
    perSession,
  }
}

/** Renderer data calls per main chunk, over the sessions both counted (1 when every chunk main
 *  read reached the renderer as one call). Null with none in common or no chunk. */
function callsPerChunk(bridge, main) {
  if (!bridge || !main) return null
  let calls = 0
  let chunks = 0
  for (const [id, m] of Object.entries(main.perSession || {})) {
    const r = (bridge.perSession || {})[id]
    if (!r || !finite(r.callsPerSec) || !finite(m.chunksPerSec)) continue
    calls += r.callsPerSec
    chunks += m.chunksPerSec
  }
  return chunks > 0 ? calls / chunks : null
}

/** React between two readings of its counters: commits and fibers rendered a second, fibers per
 *  commit, fibers mounted a second, and the walks that threw. Null when either reading has none or
 *  they went back. A walk that threw counted its commit but none of its fibers, so with any (or
 *  with the count unreadable) the fiber figures are no figure, never a low one. */
function reactRates(a, b) {
  const A = a && a.react
  const B = b && b.react
  if (!A || !B) return null
  const seconds = (b.t - a.t) / 1000
  const commits = grew(A.commits, B.commits)
  const fibers = grew(A.fibers, B.fibers)
  if (!(seconds > 0) || commits === null || fibers === null) return null
  const walkErrors = grew(A.errors, B.errors)
  const whole = walkErrors === 0
  return {
    commitsPerSec: commits / seconds,
    fibersPerSec: whole ? fibers / seconds : null,
    fibersPerCommit: whole && commits > 0 ? fibers / commits : null,
    mountsPerSec: whole ? per(grew(A.mounts, B.mounts), seconds) : null,
    walkErrors,
  }
}

/** Main's .claude.json reads between two snapshots whose `probe` is readMainProbe's: reads a
 *  minute, KB per read, and ms (the read alone) per read that held the thread. Null without both,
 *  or across a reinstall. */
function identityReadRates(a, b) {
  const A = a && a.probe
  const B = b && b.probe
  if (!A || !B || A.installedAt !== B.installedAt) return null
  const seconds = (b.t - a.t) / 1000
  const reads = grew(A.claudeJson.reads, B.claudeJson.reads)
  if (!(seconds > 0) || reads === null) return null
  const held = reads - (grew(A.claudeJson.offThread || 0, B.claudeJson.offThread || 0) || 0)
  return {
    readsPerMin: reads / (seconds / 60),
    kbPerRead: reads > 0 ? grew(A.claudeJson.bytes, B.claudeJson.bytes) / reads / KB : null,
    msPerRead: held > 0 ? grew(A.claudeJson.ms, B.claudeJson.ms) / held : null,
    reads,
  }
}

/** A count over `seconds` as a count an hour: null for no count or no time. */
const perHour = (count, seconds) => (count === null || !(seconds > 0) ? null : (count / seconds) * 3600)

/** The names in `b` that grew since `a`, biggest first, as { <key>: name, perHour | perSec }, the first `n`. */
function topGrown(a, b, seconds, key, unit, n = 5) {
  const rows = []
  for (const [name, count] of Object.entries(b || {})) {
    const d = grew((a || {})[name] || 0, count)
    if (d !== null && d > 0) rows.push({ [key]: name, [unit]: unit === 'perHour' ? perHour(d, seconds) : d / seconds })
  }
  return rows.sort((x, y) => y[unit] - x[unit] || String(x[key]).localeCompare(String(y[key]))).slice(0, n)
}

/**
 * Main's file calls between two snapshots (their `probe` is readMainProbe's; OPT40 PR 1): calls an
 * hour, the part that were synchronous (held main's thread), the callback and promise forms, the time
 * the synchronous ones took (ms an hour: the descriptor calls' too), the calls that work on an open
 * descriptor an hour (a count of their own), and the commonest file names. Null without both counters,
 * across a reinstall of the probe, with no time between, or when a counter went back.
 */
function fileCallRates(a, b) {
  const A = a && a.probe && a.probe.files
  const B = b && b.probe && b.probe.files
  if (!A || !B || a.probe.installedAt !== b.probe.installedAt) return null
  const seconds = (b.t - a.t) / 1000
  if (!(seconds > 0)) return null
  const calls = grew(A.calls, B.calls)
  const sync = grew(A.sync, B.sync)
  const syncMs = grew(A.syncMs, B.syncMs)
  if (calls === null || sync === null) return null
  // The calls that work on an open descriptor are a count of their own (one file call stays one per open): 0 for a
  // counter that never held one, which is a count, not a missing one.
  const fd = grew(A.fd || 0, B.fd || 0)
  return {
    seconds,
    callsPerHour: perHour(calls, seconds),
    fdPerHour: perHour(fd, seconds),
    syncPerHour: perHour(sync, seconds),
    asyncPerHour: perHour(calls - sync, seconds),
    syncMsPerHour: perHour(syncMs, seconds),
    top: topGrown(A.byName, B.byName, seconds, 'name', 'perHour'),
  }
}

/** The channel the app sends a hook event to the window on (IPC.HOOKS_EVENT). */
const HOOK_CHANNEL = 'hooks:event'

/**
 * The messages main sent the window between two snapshots (OPT40 PR 1): a second, the hook events among
 * them, and the commonest kinds. Null without both counters, across a reinstall of the probe, with no
 * time between, when a counter went back, or when no send function was wrapped (nothing was counted).
 */
function messageRates(a, b) {
  const A = a && a.probe && a.probe.messages
  const B = b && b.probe && b.probe.messages
  if (!A || !B || a.probe.installedAt !== b.probe.installedAt) return null
  const seconds = (b.t - a.t) / 1000
  const total = grew(A.total, B.total)
  if (!(seconds > 0) || total === null) return null
  // No send function was wrapped (no window listed when the probe went in, or one that would not be wrapped): nothing was counted, which is not 0.
  if (!(B.wrapped > 0)) return null
  // The hook events among them (the channel a build's hook gateway sends): 0 when the counters ran and
  // none came, which is a count, not a missing one.
  const hooks = grew((A.byChannel || {})[HOOK_CHANNEL] || 0, (B.byChannel || {})[HOOK_CHANNEL] || 0)
  return { seconds, perSec: total / seconds, hookPerSec: hooks === null ? null : hooks / seconds, top: topGrown(A.byChannel, B.byChannel, seconds, 'kind', 'perSec') }
}

/**
 * The lines added to app.log between two tally snapshots (lib/applog.cjs): lines an hour and the
 * commonest shapes. Null (not measured) when either snapshot has no app.log, when the log rotated
 * between them (the lines that crossed are not known), or with no time.
 */
function logRates(a, b) {
  if (!a || !b || a.missing || b.missing || !finite(a.lines) || !finite(b.lines) || a.rotations !== b.rotations) return null
  const seconds = (b.t - a.t) / 1000
  const lines = grew(a.lines, b.lines)
  if (!(seconds > 0) || lines === null) return null
  return { seconds, linesPerHour: perHour(lines, seconds), top: topGrown(a.shapes, b.shapes, seconds, 'shape', 'perHour') }
}

/**
 * The day's readings (run-matrix.cjs --day, OPT40 PR 1) as the figures the stable-notes table quotes.
 * `readings` are the day's windows in time order, each { tag, mode, from, to, privateMb (the app's
 * private MB over the window, null when not read), heap ({ renderer, main } after a forced
 * collection: { usedMb } or { error }), log ({ start, end } tally snapshots), mainEnd (main's snapshot
 * at its end, with the counters) }. `starts` is the day's process-start trace (parseStartTrace) or
 * null, `mainPid` the app's main process. The working readings are the busy ones: the first is the
 * app after its start, the last the end of the day, the one before it the base the growth is read
 * from (minute 30 in the day's plan). Everything an hour is from the end of the base reading to the
 * end of the last, so the counters and the memory cover the same stretch. `plannedBusy` is how many
 * working readings the plan had: fewer than that and the day did not reach its end. A reading whose
 * `tabsAll` is false had fewer CLIs running than the day had tabs: `tabsLost` names those readings, and
 * the stable-notes table does not quote a day that lost tabs (one that did would look cheaper). The first
 * working reading's `appPids` seed the tree the processes started are counted under (appChildren), and the
 * count is given only when the process-start trace covers the stretch (traceCovers): else it is null and
 * `startsNote` says why. A figure with no reading behind it is null, never 0.
 */
function dayFigures(readings, { starts = null, mainPid = null, plannedBusy = null } = {}) {
  const all = (readings || []).slice().sort((a, b) => a.from - b.from)
  const busy = all.filter((r) => r.mode === 'busy')
  const rest = all.find((r) => r.mode === 'idle') || null
  const first = busy[0] || null
  // A day that stopped before its last working reading has no end: the last reading it has is not it.
  const whole = !finite(plannedBusy) || busy.length >= plannedBusy
  const end = whole && busy.length ? busy[busy.length - 1] : null
  const base = whole && busy.length > 1 ? busy[busy.length - 2] : null
  const mb = (r) => (r && finite(r.privateMb) ? r.privateMb : null)
  const heapOf = (r, which) => (r && r.heap && r.heap[which] && finite(r.heap[which].usedMb) ? r.heap[which].usedMb : null)
  const hours = base && end && end.to > base.to ? (end.to - base.to) / 3600000 : null
  const grew2 = (a, b) => (hours === null || a === null || b === null ? null : (b - a) / hours)
  const files = base && end ? fileCallRates(base.mainEnd, end.mainEnd) : null
  const messages = base && end ? messageRates(base.mainEnd, end.mainEnd) : null
  const logs = base && end && base.log && end.log ? logRates(base.log.end, end.log.end) : null
  let processesStarted = null
  let startsNote = null
  if (starts && finite(mainPid) && hours !== null) {
    const cover = traceCovers(starts, base.to, end.to)
    if (!cover.ok) startsNote = cover.reason
    else {
      const kids = appChildren(starts.starts, mainPid, base.to, end.to, (first && first.appPids) || [])
      processesStarted = { total: kids.total, perHour: kids.total / hours, names: kids.names }
    }
  }
  // The commonest processes started, an hour, by name: the names are counted over the same stretch as the total.
  const started = processesStarted && hours !== null
    ? Object.entries(processesStarted.names).map(([name, count]) => ({ name, perHour: count / hours })).sort((x, y) => y.perHour - x.perHour || x.name.localeCompare(y.name)).slice(0, 5)
    : []
  return {
    tabsLost: all.filter((r) => r.tabsAll === false).map((r) => r.tag),
    readings: all.map((r) => ({ tag: r.tag, mode: r.mode, privateMb: mb(r), rendererHeapMb: heapOf(r, 'renderer'), mainHeapMb: heapOf(r, 'main') })),
    startMb: mb(first),
    baseMb: mb(base),
    endMb: mb(end),
    restMb: mb(rest),
    hours,
    mbPerHour: grew2(mb(base), mb(end)),
    rendererHeapMbPerHour: grew2(heapOf(base, 'renderer'), heapOf(end, 'renderer')),
    mainHeapMbPerHour: grew2(heapOf(base, 'main'), heapOf(end, 'main')),
    logLinesPerHour: logs ? logs.linesPerHour : null,
    fileCallsPerHour: files ? files.callsPerHour : null,
    fileSyncCallsPerHour: files ? files.syncPerHour : null,
    fileFdCallsPerHour: files ? files.fdPerHour : null,
    fileSyncMsPerHour: files ? files.syncMsPerHour : null,
    messagesPerSec: messages ? messages.perSec : null,
    hookEventsPerSec: messages ? messages.hookPerSec : null,
    processesStarted,
    startsNote,
    tops: { files: files ? files.top : [], messages: messages ? messages.top : [], logShapes: logs ? logs.top : [], started },
  }
}

/** The frames a renderer drew in a trace (Chromium's JSON trace: an array, or { traceEvents }):
 *  DrawFrame, BeginFrame and Commit events of process `pid`, as window-motion.spec.ts counts them. */
function countFrames(trace, pid) {
  const events = Array.isArray(trace) ? trace : (trace && trace.traceEvents) || []
  const count = (name) => events.filter((e) => e && e.name === name && e.pid === pid).length
  return { drawn: count('DrawFrame'), begun: count('BeginFrame'), committed: count('Commit') }
}

/** A process-start trace (watch-starts.ps1, JSON lines: a header, then { kind: 'start', t, pid,
 *  ppid, name }); a byte order mark and lines that are not JSON are skipped. */
function parseStartTrace(text) {
  // lastSeen: the last time the watcher was heard (a start or its own tick, every 10 s), null when never.
  const out = { header: null, starts: [], lastSeen: null }
  const heard = (t) => { if (finite(t) && (out.lastSeen === null || t > out.lastSeen)) out.lastSeen = t }
  for (const line of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let o
    try { o = JSON.parse(line) } catch { continue }
    if (o && o.kind === 'header') out.header = o
    else if (o && o.kind === 'tick') heard(Number(o.t))
    else if (o && o.kind === 'start' && finite(Number(o.pid))) { out.starts.push({ t: Number(o.t), pid: Number(o.pid), ppid: Number(o.ppid), name: String(o.name || '') }); heard(Number(o.t)) }
  }
  out.starts.sort((x, y) => x.t - y.t)
  return out
}

/**
 * The processes started under the app in [from, to]: those whose parent is the app's main process, one of
 * `seeds` (the app's processes already running when the trace began: the samples know them, a holder or the
 * helper above all) or one of the processes counted before them, taken in start order. By name, with their
 * count. The trace is walked from its beginning so a child of a long-lived child is under it, but only starts
 * inside [from, to] are counted. A start is a new process: a pid the tree held is of one that has ended, so it
 * leaves the tree (and rejoins it only under a parent in it), and a stranger that was given a pid of one is not
 * counted with it.
 */
function appChildren(starts, mainPid, from = -Infinity, to = Infinity, seeds = []) {
  const tree = new Set([mainPid, ...seeds])
  const names = {}
  let total = 0
  for (const s of starts || []) {
    if (s.t > to) break
    if (s.pid === mainPid) continue
    const underApp = tree.has(s.ppid)
    tree.delete(s.pid)
    if (!underApp) continue
    tree.add(s.pid)
    if (!(s.t >= from)) continue
    total++
    const n = s.name.toLowerCase()
    names[n] = (names[n] || 0) + 1
  }
  return { total, names }
}

/** How much of the stretch the watcher's trace was listening for: the longest it may have gone unheard at the end, ms. */
const TRACE_SLACK_MS = 30000

/**
 * Whether a process-start trace covers [from, to]: it armed no later than `from` and was heard (a start or its
 * own tick, every 10 s) within TRACE_SLACK_MS of `to`. { ok: true } or { ok: false, reason } in words.
 */
function traceCovers(trace, from, to) {
  const armed = trace && trace.header ? Number(trace.header.armedAt) : NaN
  if (!finite(armed)) return { ok: false, reason: 'the process-start trace does not say when its watcher armed' }
  if (armed > from) return { ok: false, reason: `the process-start watcher armed after the stretch began (${Math.round((armed - from) / 60000)} min)` }
  const seen = trace.lastSeen
  if (!finite(seen)) return { ok: false, reason: 'the process-start watcher was never heard after it armed' }
  if (seen < to - TRACE_SLACK_MS) return { ok: false, reason: `the process-start watcher stopped ${Math.round((to - seen) / 60000)} min before the end of the stretch` }
  return { ok: true }
}

/**
 * One cold start: the time from the app's process start to its window shown, and what it started
 * in its first `windowMs`. `shown` is main-inspector's poll ({ firstVisible: { now, up },
 * lastHidden: { now, up } | null }); the start is the process-start trace's own record of the app's
 * main process when it has one (wall clock), else main's uptime at the first visible poll. The
 * resolution is the gap between the last poll that found no window shown and the first that did.
 * When the first poll already found it shown (main's inspector answered only after it showed),
 * when it showed is not known, only that it had by then: shownMs is null and shownByMs is that
 * bound, so it never passes for a measured time.
 * shownByMs is the first visible poll's time in either case.
 */
function startFigures({ mainPid, launchedAt, trace, shown, windowMs = 20000 }) {
  const starts = (trace && trace.starts) || []
  const own = starts.find((s) => s.pid === mainPid)
  const from = own ? own.t : launchedAt
  const kids = appChildren(starts, mainPid, from, from + windowMs)
  const first = shown && shown.firstVisible
  const last = shown && shown.lastHidden
  let shownByMs = null
  let source = null
  if (first && own && finite(first.now)) { shownByMs = first.now - own.t; source = 'trace' } else if (first && finite(first.up)) { shownByMs = first.up; source = 'uptime' }
  return {
    shownMs: last ? shownByMs : null,
    shownByMs,
    source,
    resolutionMs: first && last && finite(first.now) && finite(last.now) ? first.now - last.now : null,
    regSpawns: kids.names['reg.exe'] || 0,
    children: kids.total,
    childNames: kids.names,
    traceSource: trace && trace.header ? trace.header.source || null : null,
  }
}

/** The starts together: median time to the window shown (measured starts only), the starts whose
 *  window was already shown at the first poll (a bound only, left out of the median), median
 *  reg.exe spawns, and each start. */
function startSummary(figures) {
  const ok = (figures || []).filter(Boolean)
  return {
    starts: ok.length,
    shownMsMedian: median(ok.map((f) => f.shownMs)),
    shownUnmeasured: ok.filter((f) => !finite(f.shownMs) && finite(f.shownByMs)).length,
    regSpawnsMedian: median(ok.map((f) => f.regSpawns)),
    childrenMedian: median(ok.map((f) => f.children)),
    each: ok,
  }
}

/**
 * The figures the probes add up to for one window, as one flat object of named numbers (null
 * where the window has no reading). w: a window record (run-matrix.cjs window-<tag>.json); extra:
 * what the report has already worked out for it (cpu: { main, renderer, gpu, app } in % of one
 * core, rendererPrivateMb, perf: perfMetricsDelta, profile: { mainBusyPct, mainJsMsPerSec,
 * byServiceMsPerSec, functionsMsPerSec }).
 */
function windowFigures(w, extra = {}) {
  const r = w && w.renderer
  const start = r && r.start
  const end = r && r.end
  const seconds = start && end ? (end.t - start.t) / 1000 : null
  const bridge = start && end ? bridgeRates(start.probes, end.probes) : null
  const pty = (x) => (x && x.page && x.page.pty) || null
  const main = mainChunkRates(pty(start), pty(end), seconds)
  const react = start && end ? reactRates(start.probes, end.probes) : null
  const ident = identityReadRates(w && w.mainStart, w && w.mainEnd)
  const files = fileCallRates(w && w.mainStart, w && w.mainEnd)
  const messages = messageRates(w && w.mainStart, w && w.mainEnd)
  const logs = logRates(w && w.log && w.log.start, w && w.log && w.log.end)
  const perf = extra.perf || null
  const cpu = extra.cpu || {}
  const prof = extra.profile || {}
  const fn = prof.functionsMsPerSec || {}
  const svc = prof.byServiceMsPerSec || {}
  const pick = (o, k) => (o && finite(o[k]) ? o[k] : null)
  return {
    servicesPushesPerMin: pick(bridge, 'servicesPushesPerMin'),
    servicesKbPerPush: pick(bridge, 'servicesKbPerPush'),
    servicesKbPerMin: pick(bridge, 'servicesKbPerMin'),
    statusPerSec: pick(bridge, 'statusPerSec'),
    statusPerSessionPerSec: pick(bridge, 'statusPerSessionPerSec'),
    dataCallsPerSessionPerSec: pick(bridge, 'dataCallsPerSessionPerSec'),
    dataKbPerSessionPerSec: pick(bridge, 'dataKbPerSessionPerSec'),
    mainChunksPerSessionPerSec: pick(main, 'chunksPerSessionPerSec'),
    callsPerChunk: callsPerChunk(bridge, main),
    reactCommitsPerSec: pick(react, 'commitsPerSec'),
    reactFibersPerSec: pick(react, 'fibersPerSec'),
    reactFibersPerCommit: pick(react, 'fibersPerCommit'),
    reactWalkErrors: pick(react, 'walkErrors'),
    scriptMsPerSec: perf && finite(perf.scriptBusyPct) ? perf.scriptBusyPct * 10 : null,
    taskMsPerSec: perf && finite(perf.taskBusyPct) ? perf.taskBusyPct * 10 : null,
    recalcStylesPerSec: pick(perf, 'recalcStylesPerSec'),
    layoutsPerSec: pick(perf, 'layoutsPerSec'),
    heapMb: pick(perf, 'heapMb'),
    appCpu: pick(cpu, 'app'),
    mainCpu: pick(cpu, 'main'),
    rendererCpu: pick(cpu, 'renderer'),
    gpuCpu: pick(cpu, 'gpu'),
    rendererPrivateMb: finite(extra.rendererPrivateMb) ? extra.rendererPrivateMb : null,
    mainJsMsPerSec: pick(prof, 'mainJsMsPerSec'),
    mainCpuOutsideJs: finite(cpu.main) && finite(prof.mainBusyPct) ? cpu.main - prof.mainBusyPct : null,
    identityMsPerSec: pick(svc, 'identity'),
    identityRecheckMsPerSec: pick(fn, 'recheckSessionIdentityAsync'),
    outputPathMsPerSec: pick(svc, 'pty-output'),
    statuslineMsPerSec: pick(svc, 'statusline'),
    servicesPublishMsPerSec: pick(fn, 'pushDiagnostics'),
    identityParseMsPerSec: pick(fn, 'readEmailFromFile'),
    identityReadsPerMin: pick(ident, 'readsPerMin'),
    identityMsPerRead: pick(ident, 'msPerRead'),
    identityKbPerRead: pick(ident, 'kbPerRead'),
    framesIn5s: w && w.frames && finite(w.frames.drawn) ? w.frames.drawn : null,
    fileCallsPerHour: pick(files, 'callsPerHour'),
    fileSyncCallsPerHour: pick(files, 'syncPerHour'),
    fileSyncMsPerHour: pick(files, 'syncMsPerHour'),
    messagesPerSec: pick(messages, 'perSec'),
    logLinesPerHour: pick(logs, 'linesPerHour'),
  }
}

/**
 * The page's focus through one window, as its own code saw it (hasFocus and the motion mark,
 * lib/windowMotion.ts; { focus, motion } or null where there is no reading): at the window's start
 * and end, as its frame trace started and ended, and for the focused window whether the focus
 * emulation held (run-matrix.cjs runPhase; null for any other window): `held` is true only when
 * the hold started and the page still read focused as it was let go, and `holdLost` says why not:
 * 'failed' (the hold did not start), 'lost' (the page read unfocused then) or 'not read' (no
 * reading then). On the VM a page that does not emulate focus reads unfocused, and its figures are
 * an unfocused window's.
 */
function windowPageFocus(w) {
  const of = (x) => (x && typeof x.focus === 'boolean' ? { focus: x.focus, motion: x.motion || null } : null)
  const r = (w && w.renderer) || {}
  const f = (w && w.frames) || {}
  const h = w && w.focusHold
  const atRelease = h ? of(h.atRelease) : null
  const holdLost = !h ? null : h.error ? 'failed' : !atRelease ? 'not read' : atRelease.focus ? null : 'lost'
  return {
    start: of(r.start && r.start.page),
    end: of(r.end && r.end.page),
    framesStart: of(f.pageAtStart),
    framesEnd: of(f.pageAtEnd),
    held: h ? holdLost === null : null,
    holdLost,
  }
}

/** A page focus reading as a table shows it: has focus (yes, no), then the motion mark. */
const focusWord = (x) => (x ? `${x.focus ? 'yes' : 'no'}, ${x.motion || 'no mark'}` : '-')

/** Whether a window's focus hold held, as a table shows it (windowPageFocus): yes, no and why, or
 *  a dash for a window with no hold. */
const holdWord = (x) => (!x || x.held === null || x.held === undefined ? '-' : x.held ? 'yes' : `no (${x.holdLost || 'failed'})`)

/** The figures, in table order: key, label and decimals. Lower is better for every one of them
 *  (callsPerChunk aside: it says how main's output reaches the renderer). */
const FIGURES = Object.freeze([
  ['appCpu', 'App CPU, % of one core (cycles)', 2],
  ['mainCpu', 'Main process CPU %', 2],
  ['rendererCpu', 'Renderer CPU %', 2],
  ['gpuCpu', 'GPU process CPU %', 2],
  ['framesIn5s', 'Frames drawn in 5 s (tracing)', 0],
  ['mainJsMsPerSec', 'Main JS thread ms per second (CPU profile)', 1],
  ['mainCpuOutsideJs', 'Main CPU outside its JS thread, % of one core', 2],
  ['identityMsPerSec', 'Main: account identity, the 5 s poll and every .claude.json read (any caller), ms per second', 2],
  ['identityRecheckMsPerSec', 'Main: the poll alone, recheckSessionIdentityAsync (stat, then read + parse when moved), ms per second', 2],
  ['identityParseMsPerSec', 'Main: readEmailFromFile (read + parse, any caller), ms per second', 2],
  ['identityReadsPerMin', 'Main: .claude.json reads per minute', 1],
  ['identityMsPerRead', 'Main: ms per .claude.json read (the read alone)', 2],
  ['identityKbPerRead', 'Main: KB per .claude.json read', 0],
  ['servicesPublishMsPerSec', 'Main: Services publish (pushDiagnostics), ms per second', 2],
  ['outputPathMsPerSec', 'Main: terminal output path, ms per second', 2],
  ['statuslineMsPerSec', 'Main: status line, ms per second', 2],
  ['servicesPushesPerMin', 'Services pushes per minute (renderer)', 1],
  ['servicesKbPerPush', 'Services push size, KB of JSON', 1],
  ['servicesKbPerMin', 'Services KB per minute', 0],
  ['statusPerSec', 'Status-line updates per second (all sessions)', 2],
  ['statusPerSessionPerSec', 'Status-line updates per second per session', 2],
  ['mainChunksPerSessionPerSec', 'PTY chunks per session per second (main)', 1],
  ['dataCallsPerSessionPerSec', 'Terminal data calls per session per second (renderer)', 1],
  ['dataKbPerSessionPerSec', 'Terminal data KB per session per second (renderer)', 2],
  ['callsPerChunk', 'Renderer data calls per main PTY chunk', 2],
  ['reactCommitsPerSec', 'React commits per second', 1],
  ['reactFibersPerSec', 'React fibers rendered per second', 0],
  ['reactFibersPerCommit', 'React fibers rendered per commit', 1],
  ['reactWalkErrors', 'React fiber walks that threw (when any did, the fiber figures are no figure)', 0],
  ['scriptMsPerSec', 'Renderer script ms per second (ScriptDuration)', 1],
  ['taskMsPerSec', 'Renderer task ms per second (TaskDuration)', 1],
  ['recalcStylesPerSec', 'Style recalculations per second (RecalcStyleCount)', 1],
  ['layoutsPerSec', 'Layouts per second (LayoutCount)', 1],
  ['heapMb', 'Renderer JS heap, MB', 0],
  ['rendererPrivateMb', 'Renderer private MB', 0],
  ['fileCallsPerHour', 'Main: file calls an hour, by any form (counted from outside)', 0],
  ['fileSyncCallsPerHour', 'Main: file calls an hour that held its thread (synchronous forms)', 0],
  ['fileSyncMsPerHour', 'Main: ms an hour its thread was held by file calls', 0],
  ['messagesPerSec', 'Main: messages to the window per second', 1],
  ['logLinesPerHour', 'app.log: lines added an hour', 0],
])

/** before -> after as a change: the difference and the percent of before (null where either is
 *  missing; no percent from a zero). */
function change(before, after) {
  if (!finite(before) || !finite(after)) return { diff: null, pct: null }
  return { diff: after - before, pct: before !== 0 ? ((after - before) / Math.abs(before)) * 100 : null }
}

/**
 * The before and after builds side by side: for each window tag both have (in the before's
 * order), each figure either one has, as { tag, key, label, digits, before, after, diff, pct }.
 * before and after: [{ tag, figures }]. Tags only one build has are listed apart.
 */
function compareRows(before, after) {
  const A = new Map((before || []).map((c) => [c.tag, c.figures || {}]))
  const B = new Map((after || []).map((c) => [c.tag, c.figures || {}]))
  const tags = [...A.keys()].filter((t) => B.has(t))
  const rows = []
  for (const tag of tags) {
    for (const [key, label, digits] of FIGURES) {
      const b = A.get(tag)[key]
      const a = B.get(tag)[key]
      if (!finite(b) && !finite(a)) continue
      rows.push({ tag, key, label, digits, before: finite(b) ? b : null, after: finite(a) ? a : null, ...change(b, a) })
    }
  }
  return { rows, onlyBefore: [...A.keys()].filter((t) => !B.has(t)), onlyAfter: [...B.keys()].filter((t) => !A.has(t)) }
}

module.exports = { KB, grew, median, bridgeRates, mainChunkRates, callsPerChunk, reactRates, identityReadRates, fileCallRates, messageRates, logRates, dayFigures, countFrames, parseStartTrace, appChildren, startFigures, startSummary, windowFigures, windowPageFocus, focusWord, holdWord, FIGURES, change, compareRows }
