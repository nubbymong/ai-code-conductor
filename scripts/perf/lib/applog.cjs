// Performance harness: the lines a build adds to app.log, and their commonest shapes (scripts/perf,
// see README.md; 2.1.3-beta.40, OPT40 PR 1).
//
// Counted from outside: the harness reads the new bytes of <data>/debug/app.log as the run goes, so
// a build that keeps no count of its own (2.1.2) gives the same figure as one that does, and a
// build that writes no app.log gives "not measured" (missing), never 0. Read only.
//
// A tally starts counting from the file's size when it is made (what the log held before is not the
// run's), or from its first byte when the file did not exist yet. A file that shrank rotated (the
// app rotates at 10 MB): the lines it took across the rotation are not known, so `rotations` goes up
// and a figure over that stretch is not measured (probes.cjs logRates).
//
// The unit suite runs it against a stand-in for fs (tests/unit/scripts/perf-probes.test.ts).
'use strict'

const fs = require('fs')
const path = require('path')

/** The distinct shapes a tally keeps; the rest go into "(other shapes)". */
const SHAPES = 400
/** A shape is cut at this many characters. */
const SHAPE_CHARS = 120
/** The most one poll reads, so a log that jumped does not stall the harness (the rest comes next poll). */
const POLL_BYTES = 8 * 1024 * 1024

/** The fields a line of the app log ends with since 2.1.3-beta.43 (src/main/debug-logger.ts): ` | key=value ...`. */
const FIELDS = / \| [a-z]+=(?:"[^"]*"|[^\s"]+)(?: [a-z]+=(?:"[^"]*"|[^\s"]+))*\s*$/

/**
 * The shape of one line: what it says, with what changes from line to line taken out. The fields it
 * ends with (which tab, config, machine and account), the leading time, paths, ids (uuids and runs
 * of 12 or more hex digits) and numbers go, in that order; what is left is cut at SHAPE_CHARS.
 */
function shapeOf(line) {
  return String(line)
    .replace(FIELDS, '')
    .replace(/^\s*\[?\d{4}-\d\d-\d\d[T ][\d:.]+Z?\]?\s*/, '')
    .replace(/[A-Za-z]:[\\/][^\s]*/g, '<path>')
    .replace(/(^|[\s=(\[])\/(?:[\w.@-]+\/)+[\w.@-]*/g, '$1<path>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b[0-9a-f]{12,}\b/gi, '<id>')
    .replace(/\d+(?:\.\d+)?/g, '#')
    .trim()
    .slice(0, SHAPE_CHARS)
}

/**
 * A tally of <dir>/app.log. snapshot() polls the file and returns { t, lines, bytes, shapes (a
 * plain object, shape -> lines), rotations, missing }. fsx stands in for fs (statSync, openSync,
 * readSync, closeSync), clock for Date.now.
 */
function createLogTally(dir, fsx = fs, clock = Date.now) {
  const file = path.join(dir, 'app.log')
  let offset = null
  let carry = ''
  let wasMissing = false
  const st = { lines: 0, bytes: 0, rotations: 0, missing: false }
  const shapes = new Map()

  const addLine = (line) => {
    if (!line.trim()) return
    st.lines++
    const s = shapeOf(line)
    if (shapes.has(s) || shapes.size < SHAPES) shapes.set(s, (shapes.get(s) || 0) + 1)
    else shapes.set('(other shapes)', (shapes.get('(other shapes)') || 0) + 1)
  }

  function poll() {
    let size
    try { size = fsx.statSync(file).size } catch { st.missing = true; wasMissing = true; return }
    st.missing = false
    if (offset === null) { offset = wasMissing ? 0 : size; if (offset === size) return }
    if (size < offset) { st.rotations++; offset = 0; carry = '' }
    if (size === offset) return
    let fd
    try {
      fd = fsx.openSync(file, 'r')
      const want = Math.min(size - offset, POLL_BYTES)
      const buf = Buffer.alloc(want)
      const got = fsx.readSync(fd, buf, 0, want, offset)
      offset += got
      st.bytes += got
      const text = carry + buf.subarray(0, got).toString('utf8')
      const parts = text.split('\n')
      carry = parts.pop()
      for (const p of parts) addLine(p)
    } catch { /* the file moved under the read: the next poll sees it */ } finally {
      if (fd !== undefined) { try { fsx.closeSync(fd) } catch { /* closed */ } }
    }
  }

  return {
    snapshot() {
      poll()
      return { t: clock(), lines: st.lines, bytes: st.bytes, shapes: Object.fromEntries(shapes), rotations: st.rotations, missing: st.missing }
    },
  }
}

module.exports = { shapeOf, createLogTally, SHAPES, SHAPE_CHARS }
