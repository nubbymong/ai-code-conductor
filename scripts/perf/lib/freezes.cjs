'use strict'
// 2.1.3-beta.34 (freeze tracking, item 6): the freezes of one harness run.
//
// The staged app writes one JSON line per freeze to freezes.jsonl in its log
// folder (<stage data>/debug, beside app.log; src/main/freeze-record.ts). The
// stage keeps its data folder from run to run, so a run's freezes are the
// lines whose start falls between the run's start and end. The file rotates
// as app.log does (.1, .2, .3): the newest rotated one is read too, in case
// the run crossed a rotation. Read only.
const fs = require('fs')
const path = require('path')

const FILE = 'freezes.jsonl'
/** A freeze this long or longer is counted apart (the beta toast's bound). */
const LONG_MS = 5000

/** The freezes in `text` (freezes.jsonl lines) that began from `from` to
 *  `to` (ms since the epoch): how many, how many of 5 s or more, the
 *  longest, and how many were the window's own. A line that is not a record
 *  is skipped. */
function countFreezes(text, from, to) {
  const out = { count: 0, over5s: 0, longestMs: 0, window: 0 }
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let r
    try { r = JSON.parse(line) } catch { continue }
    if (!r || r.v !== 1 || typeof r.atMs !== 'number' || typeof r.ms !== 'number') continue
    if (r.atMs < from || r.atMs > to) continue
    out.count++
    if (r.ms >= LONG_MS) out.over5s++
    if (r.ms > out.longestMs) out.longestMs = r.ms
    if (r.kind === 'window') out.window++
  }
  return out
}

/** The run's freezes from the log folder `dir`; { error } when the folder
 *  cannot be read; a count of 0 when the app wrote no file (no freeze). */
function readFreezes(dir, from, to, fsImpl = fs) {
  const texts = []
  for (const name of [`${FILE}.1`, FILE]) {
    const p = path.join(dir, name)
    try {
      texts.push(fsImpl.readFileSync(p, 'utf8'))
    } catch (e) {
      if (!e || e.code !== 'ENOENT') return { error: `${name}: ${(e && e.code) || (e && e.message) || e}` }
    }
  }
  return countFreezes(texts.join('\n'), from, to)
}

/** A run's freezes as the clean-up table shows them. */
function freezeCell(f) {
  if (!f) return '-'
  if (f.error) return `not read (${f.error})`
  if (!f.count) return '0'
  const s = (ms) => (Math.round(ms / 100) / 10).toFixed(1)
  return `${f.count} (${f.over5s} of 5 s or more; longest ${s(f.longestMs)} s${f.window ? `; ${f.window} the window's` : ''})`
}

module.exports = { countFreezes, readFreezes, freezeCell, FILE, LONG_MS }
