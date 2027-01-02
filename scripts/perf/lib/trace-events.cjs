// The events of a browser trace, for the frame counts (lib/probes.cjs countFrames, which
// run-matrix.cjs's frames read, and tests/e2e/window-motion.spec.ts): each event's name and the
// process it belongs to.
//
// Electron's contentTracing.stopRecording wrote Chromium's JSON trace format up to Electron 44.
// From Electron 45 it writes only the Perfetto protobuf format (Electron's breaking changes for
// 45.0: "contentTracing recordings use the Perfetto protobuf format"; the JSON format is no longer
// available). Both are read here, so the counts are the same on either side of the move:
//
//   - JSON (an array, or { traceEvents }): the events as they are.
//   - Perfetto: each track event's name, written on the event or interned on its packet sequence,
//     and the pid of its track: the track's own descriptor, else its parent track's, else the
//     sequence's thread or process descriptor, else the packet's trusted pid. A legacy event's pid
//     override wins over all of them. The end of a slice carries no name and is not an event here,
//     as a counter's value is not. Packets compressed inside the trace are read too, and a gzip file.
//
// Only the fields a count needs are decoded (field numbers from Perfetto's protos/perfetto/trace:
// trace.proto, trace_packet.proto, interned_data.proto, track_event/track_event.proto,
// track_event/track_descriptor.proto, track_event/process_descriptor.proto and
// thread_descriptor.proto); every other field is skipped by its wire type. Bytes that are neither
// JSON nor a Perfetto trace are an error, never an empty count.
//
// Pure: bytes in, events out. Nothing is read from or written to disk.
'use strict'

const zlib = require('node:zlib')

const VARINT = 0
const I64 = 1
const LEN = 2
const I32 = 5

// TracePacket
const PACKET = 1 // Trace.packet
const P_TRACK_EVENT = 11
const P_INTERNED_DATA = 12
const P_SEQUENCE_ID = 10 // trusted_packet_sequence_id
const P_SEQUENCE_FLAGS = 13
const P_STATE_CLEARED = 41 // incremental_state_cleared (the older flag)
const P_PROCESS_DESCRIPTOR = 43
const P_THREAD_DESCRIPTOR = 44
const P_COMPRESSED_PACKETS = 50
const P_DEFAULTS = 59 // trace_packet_defaults
const P_TRACK_DESCRIPTOR = 60
const P_TRUSTED_PID = 79
const SEQ_INCREMENTAL_STATE_CLEARED = 1
// InternedData.event_names, EventName.iid and .name
const I_EVENT_NAMES = 2
// TracePacketDefaults.track_event_defaults, TrackEventDefaults.track_uuid
const D_TRACK_EVENT_DEFAULTS = 11
const D_TRACK_UUID = 11
// TrackEvent
const E_TYPE = 9
const E_NAME_IID = 10
const E_TRACK_UUID = 11
const E_NAME = 23
const E_LEGACY = 6
const L_NAME_IID = 1 // LegacyEvent.name_iid
const L_PID_OVERRIDE = 18
const TYPE_SLICE_END = 2
const TYPE_COUNTER = 4
// TrackDescriptor, ProcessDescriptor, ThreadDescriptor
const T_UUID = 1
const T_PROCESS = 3
const T_THREAD = 4
const T_PARENT_UUID = 5
const PID = 1 // the pid field of both descriptors

/** A trace this reader cannot read. */
class TraceFormatError extends Error {}

/** Each field of the message in buf[start, end): visit(field, wire, from, to), where [from, to) is
 *  the value's bytes (a varint's own bytes; a length-delimited value's contents). */
function eachField(buf, start, end, visit) {
  let p = start
  while (p < end) {
    let key = 0
    let scale = 1
    let b
    do {
      if (p >= end) throw new TraceFormatError(`a field key runs past its message at byte ${p}`)
      b = buf[p++]
      key += (b & 0x7f) * scale
      scale *= 128
    } while (b >= 0x80)
    const field = Math.floor(key / 8)
    const wire = key % 8
    let from = p
    let to
    if (wire === VARINT) {
      while (p < end && buf[p] >= 0x80) p++
      if (p >= end) throw new TraceFormatError(`a varint runs past its message at byte ${from}`)
      to = p + 1
    } else if (wire === I64) {
      to = p + 8
    } else if (wire === LEN) {
      let len = 0
      scale = 1
      do {
        if (p >= end) throw new TraceFormatError(`a length runs past its message at byte ${p}`)
        b = buf[p++]
        len += (b & 0x7f) * scale
        scale *= 128
      } while (b >= 0x80)
      from = p
      to = p + len
    } else if (wire === I32) {
      to = p + 4
    } else {
      throw new TraceFormatError(`wire type ${wire} (field ${field}) at byte ${p}`)
    }
    if (field === 0 || to > end) throw new TraceFormatError(`field ${field} runs past its message at byte ${from}`)
    visit(field, wire, from, to)
    p = to
  }
}

/** The varint at buf[p] as an exact unsigned 64-bit BigInt (a track's uuid). */
function big(buf, p) {
  let v = 0n
  let shift = 0n
  for (;;) {
    const b = buf[p++]
    v |= BigInt(b & 0x7f) << shift
    if (b < 0x80) return BigInt.asUintN(64, v)
    shift += 7n
  }
}
/** The varint at buf[p] as a number (an iid, a flag, a sequence id: all small). */
function num(buf, p) {
  let v = 0
  let scale = 1
  for (;;) {
    const b = buf[p++]
    v += (b & 0x7f) * scale
    if (b < 0x80) return v
    scale *= 128
  }
}
/** The varint at buf[p] as an int32 (a pid: negative values take ten bytes on the wire). */
const int32 = (buf, p) => Number(BigInt.asIntN(32, big(buf, p)))
const text = (buf, from, to) => buf.toString('utf8', from, to)

/** The pid field of a process or thread descriptor, or undefined. */
function descriptorPid(buf, from, to) {
  let pid
  eachField(buf, from, to, (f, w, a) => { if (f === PID && w === VARINT) pid = int32(buf, a) })
  return pid
}

/** The pid of a track, from its descriptor or its parents' (a few levels at most). */
function trackPid(tracks, uuid) {
  for (let depth = 0; uuid !== undefined && depth < 8; depth++) {
    const t = tracks.get(uuid)
    if (!t) return undefined
    if (t.pid !== undefined) return t.pid
    uuid = t.parent
  }
  return undefined
}

function readTrace(buf, start, end, state) {
  eachField(buf, start, end, (field, wire, from, to) => {
    if (field !== PACKET || wire !== LEN) throw new TraceFormatError(`not a Perfetto trace: field ${field}, wire type ${wire} at the top level`)
    state.packets++
    readPacket(buf, from, to, state)
  })
}

function readPacket(buf, start, end, state) {
  let sequenceId = 0
  let cleared = false
  let interned
  let defaults
  let descriptor
  let event
  let legacyPid
  let trustedPid
  let compressed
  // A packet's fields can come in any order (its interned names after the event that first uses
  // them), so they are gathered first and applied in the order the sequence's state needs.
  eachField(buf, start, end, (f, w, a, b) => {
    if (w === VARINT) {
      if (f === P_SEQUENCE_ID) sequenceId = num(buf, a)
      else if (f === P_SEQUENCE_FLAGS && (num(buf, a) & SEQ_INCREMENTAL_STATE_CLEARED)) cleared = true
      else if (f === P_STATE_CLEARED && num(buf, a) !== 0) cleared = true
      else if (f === P_TRUSTED_PID) trustedPid = int32(buf, a)
    } else if (w === LEN) {
      if (f === P_TRACK_EVENT) event = [a, b]
      else if (f === P_INTERNED_DATA) interned = [a, b]
      else if (f === P_DEFAULTS) defaults = [a, b]
      else if (f === P_TRACK_DESCRIPTOR) descriptor = [a, b]
      else if (f === P_PROCESS_DESCRIPTOR || f === P_THREAD_DESCRIPTOR) legacyPid = descriptorPid(buf, a, b)
      else if (f === P_COMPRESSED_PACKETS) compressed = [a, b]
    }
  })
  if (compressed) {
    // Packets compressed together; each carries its own sequence id.
    const inner = zlib.inflateSync(buf.subarray(compressed[0], compressed[1]))
    readTrace(inner, 0, inner.length, state)
  }
  let seq = state.sequences.get(sequenceId)
  if (!seq || cleared) {
    seq = { names: new Map(), track: undefined, pid: undefined }
    state.sequences.set(sequenceId, seq)
  }
  if (legacyPid !== undefined) seq.pid = legacyPid
  if (interned) {
    eachField(buf, interned[0], interned[1], (f, w, a, b) => {
      if (f !== I_EVENT_NAMES || w !== LEN) return
      let iid
      let name
      eachField(buf, a, b, (g, x, c, d) => {
        if (g === 1 && x === VARINT) iid = num(buf, c)
        else if (g === 2 && x === LEN) name = text(buf, c, d)
      })
      if (iid !== undefined && name !== undefined) seq.names.set(iid, name)
    })
  }
  if (defaults) {
    eachField(buf, defaults[0], defaults[1], (f, w, a, b) => {
      if (f !== D_TRACK_EVENT_DEFAULTS || w !== LEN) return
      eachField(buf, a, b, (g, x, c) => { if (g === D_TRACK_UUID && x === VARINT) seq.track = big(buf, c) })
    })
  }
  if (descriptor) {
    let uuid
    let parent
    let pid
    eachField(buf, descriptor[0], descriptor[1], (f, w, a, b) => {
      if (f === T_UUID && w === VARINT) uuid = big(buf, a)
      else if (f === T_PARENT_UUID && w === VARINT) parent = big(buf, a)
      else if ((f === T_PROCESS || f === T_THREAD) && w === LEN) {
        const p = descriptorPid(buf, a, b)
        if (p !== undefined && (pid === undefined || f === T_THREAD)) pid = p
      }
    })
    if (uuid !== undefined) {
      const known = state.tracks.get(uuid)
      state.tracks.set(uuid, { pid: pid ?? known?.pid, parent: parent ?? known?.parent })
    }
  }
  if (event) {
    let type
    let nameIid
    let name
    let track
    let pidOverride
    eachField(buf, event[0], event[1], (f, w, a, b) => {
      if (w === VARINT) {
        if (f === E_TYPE) type = num(buf, a)
        else if (f === E_NAME_IID) nameIid = num(buf, a)
        else if (f === E_TRACK_UUID) track = big(buf, a)
      } else if (w === LEN) {
        if (f === E_NAME) name = text(buf, a, b)
        else if (f === E_LEGACY) {
          eachField(buf, a, b, (g, x, c) => {
            if (x !== VARINT) return
            if (g === L_NAME_IID && nameIid === undefined) nameIid = num(buf, c)
            else if (g === L_PID_OVERRIDE) pidOverride = int32(buf, c)
          })
        }
      }
    })
    if (type === TYPE_SLICE_END || type === TYPE_COUNTER) return
    if (name === undefined && nameIid !== undefined) name = seq.names.get(nameIid)
    if (name === undefined) return
    state.events.push({ name, track: track ?? seq.track, sequencePid: seq.pid, trustedPid, pidOverride })
  }
}

/** The events of a Perfetto trace, as { name, pid } (pid undefined when nothing names one). */
function perfettoEvents(buf) {
  const state = { sequences: new Map(), tracks: new Map(), events: [], packets: 0 }
  readTrace(buf, 0, buf.length, state)
  if (state.packets === 0) throw new TraceFormatError('a Perfetto trace with no packets')
  // Pids are resolved once every descriptor is known: a track's can come after its first event.
  return state.events.map((e) => ({ name: e.name, pid: e.pidOverride ?? trackPid(state.tracks, e.track) ?? e.sequencePid ?? e.trustedPid }))
}

/** The length of a UTF-8 byte order mark at the start, 3 or 0. */
const bomLength = (buf) => (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 3 : 0)

/** The first byte that is not a byte order mark or JSON white space. */
function firstSignificant(buf) {
  let i = bomLength(buf)
  while (i < buf.length && (buf[i] === 0x20 || buf[i] === 0x09 || buf[i] === 0x0a || buf[i] === 0x0d)) i++
  return i < buf.length ? buf[i] : undefined
}

/**
 * The events of a trace file's bytes: JSON's as they are (each has a name and a pid), Perfetto's
 * as { name, pid }. Throws a TraceFormatError for bytes that are neither.
 * @param {Uint8Array} bytes
 * @returns {Array<{ name?: string, pid?: number }>}
 */
function traceEvents(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TraceFormatError('a trace is bytes')
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) return traceEvents(zlib.gunzipSync(buf))
  const first = firstSignificant(buf)
  // A Perfetto trace starts 0x0A (its first packet: field 1, length-delimited); JSON with { or [.
  // 0x0A is also a newline, so JSON is tried first and a failure falls through to Perfetto only
  // when the bytes start that way.
  if (first === 0x7b || first === 0x5b) {
    let raw
    try {
      raw = JSON.parse(buf.toString('utf8', bomLength(buf)))
    } catch (e) {
      if (buf[0] !== 0x0a) throw new TraceFormatError(`not a JSON trace: ${e.message}`)
    }
    if (raw !== undefined) {
      const events = Array.isArray(raw) ? raw : raw && Array.isArray(raw.traceEvents) ? raw.traceEvents : null
      if (!events) throw new TraceFormatError('a JSON trace with no traceEvents')
      return events
    }
  }
  return perfettoEvents(buf)
}

module.exports = { traceEvents, TraceFormatError }
