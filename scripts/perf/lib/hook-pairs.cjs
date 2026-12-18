// Performance harness (scripts/perf, see README.md, "The hooks off/on pairs"): the arithmetic of what a hook
// event costs, from two windows of the same run, hooks off and hooks on (run-matrix.cjs kind `hooks`).
//
// Pure functions: the window records (the whole machine's busy time over the window from machine-cpu.ps1, and the
// sums of the stand-in CLIs' hook records at the window's two ends) in, figures out. A pair whose figures cannot be
// read is null, never 0: the report says "not measured". Nothing here reads the disk or starts anything
// (tests/unit/scripts/perf-hook-pairs.test.ts).
'use strict'

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

/** The sum of the CLIs' hook records (fake-mode.js hookRecord, one parsed file each): events sent and waits by route, drops, kinds. */
function sumRecords(records) {
  const out = { files: 0, routes: {}, dropped: 0, byKind: {} }
  for (const r of records || []) {
    if (!r || typeof r !== 'object') continue
    out.files++
    for (const [route, v] of Object.entries(r.routes && typeof r.routes === 'object' ? r.routes : {})) {
      const to = (out.routes[route] = out.routes[route] || { sent: 0, waits: {} })
      if (finite(v && v.sent)) to.sent += v.sent
      for (const [ms, n] of Object.entries(v && v.waits && typeof v.waits === 'object' ? v.waits : {})) if (finite(n)) to.waits[ms] = (to.waits[ms] || 0) + n
    }
    if (finite(r.dropped)) out.dropped += r.dropped
    for (const [k, n] of Object.entries(r.byKind && typeof r.byKind === 'object' ? r.byKind : {})) if (finite(n)) out.byKind[k] = (out.byKind[k] || 0) + n
  }
  return out
}

/** Events sent in all, of a sum. */
const sentOf = (sum) => Object.values((sum && sum.routes) || {}).reduce((a, r) => a + (finite(r.sent) ? r.sent : 0), 0)

/**
 * The wait of a hook event at the CLI (plan 7.5: the time from the start of the hook's process to its end, on the stand-in's own
 * clock), by route, from the events sent between the two sums of each window given (the hooks on windows): { [route]: { n, p50, p95 } },
 * the middle and the 95th percentile in whole milliseconds (the smallest wait that at least that share of the events did not outlast).
 * A window with no readable record, and a route of a window whose count went back, add nothing; a route with no event is left out.
 */
function waitsOf(windows) {
  const hist = {}
  for (const w of Array.isArray(windows) ? windows : []) {
    const h = w && w.hookRecord
    if (!h || !h.start || !h.end || typeof h.start !== 'object' || typeof h.end !== 'object') continue
    for (const [route, r] of Object.entries(h.end.routes && typeof h.end.routes === 'object' ? h.end.routes : {})) {
      const before = (h.start.routes && h.start.routes[route] && h.start.routes[route].waits) || {}
      const diff = {}
      let ok = true
      for (const [ms, c] of Object.entries(r && r.waits && typeof r.waits === 'object' ? r.waits : {})) {
        if (!finite(c)) continue
        const d = c - (finite(before[ms]) ? before[ms] : 0)
        if (d < 0) { ok = false; break }
        if (d > 0) diff[ms] = d
      }
      if (!ok) continue
      const to = (hist[route] = hist[route] || {})
      for (const [ms, d] of Object.entries(diff)) to[ms] = (to[ms] || 0) + d
    }
  }
  const out = {}
  for (const [route, h] of Object.entries(hist).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) {
    const steps = Object.entries(h).map(([ms, c]) => [Number(ms), c]).sort((a, b) => a[0] - b[0])
    const n = steps.reduce((a, [, c]) => a + c, 0)
    if (!n) continue
    const at = (share) => { const need = Math.ceil(share * n); let seen = 0; for (const [ms, c] of steps) { seen += c; if (seen >= need) return ms } return steps[steps.length - 1][0] }
    out[route] = { n, p50: at(0.5), p95: at(0.95) }
  }
  return out
}

/** Cores the whole machine was busy over a window, from machine-cpu.ps1's reading; null when it failed or is not a reading. */
function busyCores(m) {
  if (!m || typeof m !== 'object' || m.error) return null
  if (!finite(m.busySec) || !finite(m.seconds) || !(m.seconds > 0) || m.busySec < 0) return null
  return m.busySec / m.seconds
}

/** Events a second the stand-ins sent over a window, from the two sums its record holds and the time between them; null when not readable. */
function eventsPerSec(hookRecord) {
  const h = hookRecord
  if (!h || !h.start || !h.end || !(h.spanMs > 0)) return null
  const d = sentOf(h.end) - sentOf(h.start)
  return d >= 0 ? d / (h.spanMs / 1000) : null
}

/** The most events a second a hooks off window may have had for it to count as off (a few events from before the switch). */
const OFF_EVENTS_MAX_PER_SEC = 0.05

/**
 * One pair: the processor seconds an hour the hook events cost the machine (the difference of the busy cores, hooks on less
 * hooks off, times 3600), and the milliseconds of processor an event (the same difference over the events a second the stand-ins
 * sent in the on window). Null when either window has no reading or the off window was not off.
 */
function pairFigures(off, on) {
  const a = busyCores(off && off.machineCpu)
  const b = busyCores(on && on.machineCpu)
  if (a === null || b === null) return null
  const offRate = eventsPerSec(off.hookRecord)
  if (offRate !== null && offRate > OFF_EVENTS_MAX_PER_SEC) return null
  const rate = eventsPerSec(on.hookRecord)
  const cores = b - a
  return { coresOff: a, coresOn: b, secPerHour: cores * 3600, eventsPerSec: rate, msPerEvent: rate !== null && rate > 0 ? (cores * 1000) / rate : null }
}

/**
 * A hooks run's figures: its two pairs (hooks off then on; then the order turned round, on then off), each null where a
 * window gave no reading, the waits of the events of the two hooks on windows (waitsOf), the rate the stand-ins were set to, the window length, and whether Defender's live check was on
 * (true, false, or null where no window read it). `windowOf(tag)` gives a window's record or null.
 */
function hooksFigures(runRec, windowOf) {
  const tag = (name) => `n${runRec.n}-hooks-${name}`
  const w = { off: windowOf(tag('off')), on: windowOf(tag('on')), on2: windowOf(tag('on-2')), off2: windowOf(tag('off-2')) }
  const defender = [w.off, w.on, w.on2, w.off2].map((x) => x && x.machineCpu && x.machineCpu.defenderRealtime).find((v) => v === true || v === false)
  const cpus = [w.off, w.on, w.on2, w.off2].map((x) => x && x.machineCpu && x.machineCpu.cpus).find(finite)
  const windowSec = [w.off, w.on, w.on2, w.off2].map((x) => x && x.machineCpu && x.machineCpu.seconds).find(finite)
  return {
    n: runRec.n, rate: finite(runRec.hooks) ? runRec.hooks : null, windowSec: finite(windowSec) ? windowSec : null,
    cpus: finite(cpus) ? cpus : null, defender: defender === undefined ? null : defender,
    pairs: [pairFigures(w.off, w.on), pairFigures(w.off2, w.on2)],
    waits: waitsOf([w.on, w.on2]),
  }
}

module.exports = { sumRecords, sentOf, waitsOf, busyCores, eventsPerSec, pairFigures, hooksFigures, OFF_EVENTS_MAX_PER_SEC }
