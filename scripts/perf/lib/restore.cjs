// Performance harness: the restore reading (scripts/perf, see README.md, "The restore reading"; 2.1.3-beta.42,
// WAIT42 PR 7, #825: every session back behind one cover).
//
// The same N sessions saved and started again: from the window's show to the end of the restore, how many CLI or
// ssh starts were in flight at once, how high the app's memory went beside where it stood a minute after, and
// whether main's thread was held. The three are the PR's own targets (TARGETS), read the same way for every build,
// so a build that has no cover (2.1.3-beta.41: the harness opens each tab, quickly) gives the figures a fast
// clicker gets today, beside the run's.
//
// Pure functions over what run-matrix.cjs collected: no disk, no process, no clock. The unit suite runs them
// (tests/unit/scripts/perf-restore.test.ts).
'use strict'

const C = require('./classify-process.cjs')

/** What a build is held to: the PR's own words. */
const TARGETS = Object.freeze({
  /** CLI or ssh starts in flight at any moment. */
  startsInFlight: 3,
  /** The app's memory at its peak, in % over the level a minute after the restore. */
  peakOverLevelPct: 10,
  /** A hold of main's thread longer than this, that the same start in the build before does not have. */
  holdMs: 250,
})

/** How long after the restore the level is read: from this many seconds on, to the end of the reading. */
const LEVEL_AFTER_SEC = 50
const LEVEL_UNTIL_SEC = 70

/** The roles whose memory is the app's: its own processes, the session helper and what it holds, and what runs in the terminals. */
const APP_ROLES = new Set(['main', 'renderer', 'renderer-other', 'gpu', 'network', 'utility', 'utility:ccc-hooks-gateway', 'utility:ccc-transcripts', 'utility:ccc-tokenomics', 'crashpad', 'helper', 'helper-hold', 'pty-host', 'shell', 'fake-claude', 'vision-chrome'])

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = (v, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)
const MB = 1024 * 1024

/**
 * Whether the app began the sessions by itself: it started more than the tab in front. That tab always starts (the first CI run of this reading took its
 * one start for "by itself" on a build that waits for a click on the rest, opened nothing, and read one session of twenty). With one session saved, its
 * start is all there is to see.
 */
function beganByItself(spawnCount, n) {
  return Number.isFinite(spawnCount) && spawnCount >= Math.min(2, Math.max(1, n))
}

/**
 * The CLI or ssh starts in flight over time. A start is in flight from the call that began it (main's pty:spawn)
 * until its first output, else until the call answered, else (never answered) until `endAt`. `spawns` rows are
 * { id, t0, t1, first } in epoch ms, null where not seen. Returns the most at once, how long (ms) more than `limit`
 * were, how many starts there were and how many never showed an end.
 */
function inFlight(spawns, endAt, limit = TARGETS.startsInFlight) {
  const rows = (spawns || []).filter((s) => s && num(s.t0) !== null)
  const edges = []
  let open = 0
  for (const s of rows) {
    const end = num(s.first) !== null ? s.first : num(s.t1) !== null ? s.t1 : endAt
    if (num(s.first) === null && num(s.t1) === null) open++
    edges.push([s.t0, 1], [Math.max(s.t0, num(end) === null ? s.t0 : end), -1])
  }
  // At one instant an end comes before a start, so a start that begins as another ends is not counted beside it.
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let now = 0
  let max = 0
  let over = 0
  let last = null
  for (const [t, d] of edges) {
    if (last !== null && now > limit) over += t - last
    now += d
    if (now > max) max = now
    last = t
  }
  return { starts: rows.length, max, overLimitMs: over, noEnd: open }
}

/**
 * The holds of main's thread: the timer's late ticks (its own period taken off), those inside [from, to] and over `limitMs`.
 * `lag` is { everyMs, ticks, maxMs, holds: [{ at, ms }] }; a probe that did not run gives no figure, never 0.
 */
function holdsOf(lag, from, to, limitMs = TARGETS.holdMs) {
  if (!lag || num(lag.ticks) === null || lag.ticks <= 0) return { measured: false, over: null, longestMs: null, all: [] }
  const within = (lag.holds || []).filter((h) => h && h.at >= from && h.at <= to)
  const big = within.filter((h) => h.ms > limitMs)
  return { measured: true, over: big.length, longestMs: within.length ? Math.max(...within.map((h) => h.ms)) : 0, all: within.slice(0, 60) }
}

/**
 * The app's memory over time from the sampler's rows: for each tick the private bytes of the app's processes started
 * since `since` (the harness's own, which name scripts/perf, are not the app's) and how many. `bucketMs` is the sampler's interval.
 */
function appSeries(rows, { stageRoot = null, since = 0, bucketMs = 2000 } = {}) {
  const key = (r) => `${r.pid}@${r.created}`
  const cmdOf = new Map()
  for (const r of rows || []) if (typeof r.cmd === 'string') cmdOf.set(key(r), r.cmd)
  const buckets = new Map()
  for (const r of rows || []) {
    if (!(r.created >= since) || !Number.isFinite(r.t) || !Number.isFinite(r.privateBytes)) continue
    const cmd = cmdOf.get(key(r)) || ''
    if (/scripts[\\/]perf[\\/]/i.test(cmd)) continue
    const role = C.classifyProcess({ pid: r.pid, name: r.name, cmd }, { stageRoot: stageRoot || undefined })
    if (!APP_ROLES.has(role)) continue
    const t = Math.round(r.t / bucketMs) * bucketMs
    const b = buckets.get(t) || { t, bytes: 0, count: 0 }
    b.bytes += r.privateBytes
    b.count++
    buckets.set(t, b)
  }
  return [...buckets.values()].sort((a, b) => a.t - b.t)
}

/**
 * The peak of the series from `from` to `to` (the restore, and the few seconds after it that its last start settles in) beside the
 * level a minute after (the mean of the ticks from LEVEL_AFTER_SEC to LEVEL_UNTIL_SEC after `to`). Null where there is no tick in
 * either: not measured, never 0.
 */
function peakAndLevel(series, from, to) {
  const during = (series || []).filter((s) => s.t >= from && s.t <= to + 5000)
  const after = (series || []).filter((s) => s.t >= to + LEVEL_AFTER_SEC * 1000 && s.t <= to + LEVEL_UNTIL_SEC * 1000)
  if (!during.length || !after.length) return { peakMb: null, levelMb: null, overPct: null, processesPeak: null, processesLevel: null, ticks: { during: during.length, after: after.length } }
  const peak = during.reduce((a, b) => (b.bytes > a.bytes ? b : a))
  const level = after.reduce((s, x) => s + x.bytes, 0) / after.length
  const count = after.reduce((s, x) => s + x.count, 0) / after.length
  return {
    peakMb: round(peak.bytes / MB), levelMb: round(level / MB), overPct: level > 0 ? round(((peak.bytes - level) / level) * 100) : null,
    processesPeak: Math.max(...during.map((s) => s.count)), processesLevel: round(count), ticks: { during: during.length, after: after.length },
  }
}

/**
 * One run's reading, from what the harness collected:
 *   n, shownAt (the window first seen shown), resumedAt (Resume pressed), endAt (the restore ended: every session back, the cover gone),
 *   startedBy ('app' when the app began the sessions by itself after Resume, 'clicks' when the harness opened each tab),
 *   cover { seen, seenAt, goneAt }, spawns (main's pty:spawn calls), lag (the timer in main), series (appSeries), live (sessions back at the end).
 */
function readRestore(c) {
  const endAt = num(c.endAt)
  const from = num(c.shownAt)
  const out = {
    n: c.n, startedBy: c.startedBy || null, live: num(c.live), ended: endAt !== null,
    cover: { seen: !!(c.cover && c.cover.seen), ms: c.cover && num(c.cover.seenAt) !== null && num(c.cover.goneAt) !== null ? c.cover.goneAt - c.cover.seenAt : null },
    shownToEndMs: from !== null && endAt !== null ? endAt - from : null,
    resumeToEndMs: num(c.resumedAt) !== null && endAt !== null ? endAt - c.resumedAt : null,
    spawnSeen: !!(c.wrapped && c.wrapped.spawn),
  }
  if (endAt === null || from === null) return { ...out, flight: null, memory: null, holds: null }
  out.flight = out.spawnSeen ? inFlight(c.spawns, endAt) : null
  out.memory = peakAndLevel(c.series, num(c.resumedAt) !== null ? c.resumedAt : from, endAt)
  out.holds = holdsOf(c.lag, num(c.resumedAt) !== null ? c.resumedAt : from, endAt)
  return out
}

/** The judgement of one reading against the targets, and (when `before` is given) against the build before it. */
function judge(r, before = null) {
  const v = {}
  v.flight = !r || !r.flight ? null : r.flight.max <= TARGETS.startsInFlight
  v.memory = !r || !r.memory || r.memory.overPct === null ? null : r.memory.overPct <= TARGETS.peakOverLevelPct
  if (!r || !r.holds || !r.holds.measured) v.holds = null
  else if (before && before.holds && before.holds.measured) v.holds = r.holds.over <= before.holds.over
  else v.holds = r.holds.over === 0
  return v
}

const word = (b) => (b === null ? 'not measured' : b ? 'met' : 'NOT MET')
const fx = (v, d = 1) => (v === null || v === undefined ? 'not measured' : String(round(v, d)))
const sec = (ms) => (ms === null || ms === undefined ? 'not measured' : fx(ms / 1000, 1))

/**
 * The markdown for the restore reading, one column per build (each build's readings are its probes runs': the same run twice on one
 * runner; each is shown, the first reading of a build is the one judged). `builds`: [{ label, restore: [reading, ...] }].
 */
function renderRestore(builds) {
  const list = (builds || []).filter((b) => b && b.restore && b.restore.length)
  if (!list.length) return []
  const md = ['', '## The restore reading: the same sessions saved and started again', '']
  const n = list[0].restore[0].n
  md.push(`${n} sessions saved and started again, from the window's first show to the end of the restore (every session back, and where a build has one, its cover gone); the level is the mean of the app's memory ${LEVEL_AFTER_SEC} to ${LEVEL_UNTIL_SEC} s after. A build with no cover has its tabs opened by the harness, a tab every 0.3 s, as a fast clicker opens them. Targets: at most ${TARGETS.startsInFlight} CLI or ssh starts in flight at once; the peak at most ${TARGETS.peakOverLevelPct} % over the level; no hold of main's thread over ${TARGETS.holdMs} ms that the build before does not have.`, '')
  const rows = []
  const first = list[0].restore[0]
  for (const b of list) {
    b.restore.forEach((r, i) => {
      const j = judge(r, b === list[0] ? null : first)
      rows.push({
        build: b.label + (b.restore.length > 1 ? ` (run ${i + 1})` : ''), by: r.startedBy || 'not read', live: r.live === null ? 'not measured' : String(r.live),
        shown: sec(r.shownToEndMs), cover: r.cover.seen ? `yes, ${sec(r.cover.ms)} s` : 'none',
        flight: r.flight ? `${r.flight.max} of ${r.flight.starts} (${word(j.flight)})` : 'not measured',
        over3: r.flight ? sec(r.flight.overLimitMs) : 'not measured',
        peak: r.memory ? `${fx(r.memory.peakMb, 0)} MB, level ${fx(r.memory.levelMb, 0)} MB: ${fx(r.memory.overPct)} % (${word(j.memory)})` : 'not measured',
        procs: r.memory ? `${fx(r.memory.processesPeak, 0)} peak, ${fx(r.memory.processesLevel, 0)} level` : 'not measured',
        holds: r.holds && r.holds.measured ? `${r.holds.over} over ${TARGETS.holdMs} ms, longest ${fx(r.holds.longestMs, 0)} ms (${word(j.holds)})` : 'not measured',
      })
    })
  }
  const cols = [['Build', 'build'], ['Started by', 'by'], ['Sessions back', 'live'], ['Window shown to end (s)', 'shown'], ['Cover', 'cover'], ['Starts in flight, most', 'flight'], ['Seconds over 3 in flight', 'over3'], ['Memory peak and level', 'peak'], ['Processes', 'procs'], ["Main's holds", 'holds']]
  md.push(`| ${cols.map((c) => c[0]).join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`)
  for (const r of rows) md.push(`| ${cols.map((c) => String(r[c[1]]).replace(/\|/g, '/')).join(' | ')} |`)
  md.push('', 'A start is in flight from the app asking main to start it (pty:spawn) until its first output, else until main answered. Memory is the private bytes of the app\'s own processes, the session helper and what it holds, and the terminals\' shells, console hosts and CLIs, as the sampler read them every 2 s (the harness\'s own console hosts, a few MB, are among them). Main\'s holds are the late ticks of a 20 ms timer in main from the moment Resume was pressed to the end; a build that never wrapped the spawn call or ran no timer reads "not measured", never 0.')
  return md
}

module.exports = { TARGETS, LEVEL_AFTER_SEC, LEVEL_UNTIL_SEC, APP_ROLES, beganByItself, inFlight, holdsOf, appSeries, peakAndLevel, readRestore, judge, renderRestore }
