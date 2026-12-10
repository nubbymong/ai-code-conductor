/**
 * The trace reader of the frame counts (scripts/perf/lib/trace-events.cjs), which the
 * window-motion e2e and the performance harness use (plan 2.1.3-beta.33, lane DB).
 *
 * Electron 45 writes contentTracing recordings only in the Perfetto protobuf format; Electron 44
 * and earlier wrote Chromium's JSON trace format. The reader takes both. The Perfetto traces here
 * are built field by field with the numbers of Perfetto's own protos (a small encoder below), in
 * the shapes Chromium writes them: names interned on a packet sequence, a default track for the
 * sequence, thread tracks whose pid is on the thread or on their parent process track, packets
 * compressed together, a cleared sequence state. Each case is shown able to fail: the counts
 * differ when a field the reader relies on is left out.
 *
 * Pure: bytes built in memory, nothing read from or written to disk.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { deflateSync, gzipSync } from 'zlib'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'report.cjs'))
type TraceEvent = { name?: string; pid?: number }
const { traceEvents, TraceFormatError } = req('./lib/trace-events.cjs') as {
  traceEvents: (bytes: Uint8Array) => TraceEvent[]
  TraceFormatError: new (m: string) => Error
}
const { countFrames } = req('./lib/probes.cjs') as {
  countFrames: (trace: unknown, pid: number) => { drawn: number; begun: number; committed: number }
}

// ---- a protobuf encoder: just what these traces need --------------------------------------------
type Part = Uint8Array
function varint(v: number | bigint): Part {
  let x = BigInt.asUintN(64, BigInt(v))
  const out: number[] = []
  do {
    let b = Number(x & 0x7fn)
    x >>= 7n
    if (x !== 0n) b |= 0x80
    out.push(b)
  } while (x !== 0n)
  return Uint8Array.from(out)
}
const cat = (...parts: Part[]): Part => Buffer.concat(parts.map((p) => Buffer.from(p)))
const key = (field: number, wire: number) => varint(field * 8 + wire)
const vf = (field: number, v: number | bigint) => cat(key(field, 0), varint(v))
const lf = (field: number, body: Part | string) => {
  const b = typeof body === 'string' ? Buffer.from(body, 'utf8') : body
  return cat(key(field, 2), varint(b.length), b)
}

// Perfetto's field numbers (protos/perfetto/trace/...).
const packet = (...fields: Part[]) => lf(1, cat(...fields)) // Trace.packet
const seqId = (id: number) => vf(10, id) // TracePacket.trusted_packet_sequence_id
const cleared = () => vf(13, 1) // sequence_flags: SEQ_INCREMENTAL_STATE_CLEARED
const trustedPid = (pid: number) => vf(79, pid)
const interned = (...names: Array<[number, string]>) => lf(12, cat(...names.map(([iid, name]) => lf(2, cat(vf(1, iid), lf(2, name))))))
const defaultTrack = (uuid: bigint) => lf(59, lf(11, vf(11, uuid))) // trace_packet_defaults.track_event_defaults.track_uuid
const processTrack = (uuid: bigint, pid: number) => lf(60, cat(vf(1, uuid), lf(3, vf(1, pid))))
const threadTrack = (uuid: bigint, parent: bigint, thread?: { pid?: number; tid: number }) =>
  lf(60, cat(vf(1, uuid), vf(5, parent), thread ? lf(4, cat(thread.pid !== undefined ? vf(1, thread.pid) : new Uint8Array(), vf(2, thread.tid))) : new Uint8Array()))
const legacyThread = (pid: number, tid: number) => lf(44, cat(vf(1, pid), vf(2, tid))) // the older ThreadDescriptor packet
type Ev = { iid?: number; name?: string; track?: bigint; type?: number; pidOverride?: number; legacyIid?: number }
const trackEvent = (e: Ev) => lf(11, cat(
  e.type !== undefined ? vf(9, e.type) : new Uint8Array(),
  e.iid !== undefined ? vf(10, e.iid) : new Uint8Array(),
  e.track !== undefined ? vf(11, e.track) : new Uint8Array(),
  e.name !== undefined ? lf(23, e.name) : new Uint8Array(),
  e.pidOverride !== undefined || e.legacyIid !== undefined
    ? lf(6, cat(e.legacyIid !== undefined ? vf(1, e.legacyIid) : new Uint8Array(), e.pidOverride !== undefined ? vf(18, e.pidOverride) : new Uint8Array()))
    : new Uint8Array(),
))
const SLICE_BEGIN = 1
const SLICE_END = 2
const INSTANT = 3
const COUNTER = 4

// Track uuids as Chromium makes them: 64-bit, beyond a double's exact range. Two that a double
// would round to one number name different processes here.
const RENDERER_PROCESS = 0xf3a1_0000_0000_0001n
const RENDERER_MAIN = 0xf3a1_0000_0000_0011n
const RENDERER_COMPOSITOR = 0xf3a1_0000_0000_0012n
const GPU_PROCESS = 0xf3a1_0000_0000_0002n
const GPU_MAIN = 0xf3a1_0000_0000_0021n
const RENDERER = 40
const GPU = 41

/** A renderer's sequence and a GPU process's, as Chromium writes them, with `frames` DrawFrames
 *  on the renderer's compositor thread and one on the GPU's main thread. */
function chromiumLike(frames: number): Uint8Array {
  const parts: Part[] = []
  // Renderer, sequence 7: its state cleared, its names interned, its default track the main thread.
  parts.push(packet(seqId(7), cleared(), interned([1, 'DrawFrame'], [2, 'BeginFrame'], [3, 'Commit']), defaultTrack(RENDERER_MAIN), trustedPid(RENDERER)))
  parts.push(packet(seqId(7), processTrack(RENDERER_PROCESS, RENDERER)))
  parts.push(packet(seqId(7), threadTrack(RENDERER_MAIN, RENDERER_PROCESS, { pid: RENDERER, tid: 1 })))
  // The compositor thread's track names no pid of its own: its parent process track does.
  parts.push(packet(seqId(7), threadTrack(RENDERER_COMPOSITOR, RENDERER_PROCESS)))
  for (let i = 0; i < frames; i++) parts.push(packet(seqId(7), trackEvent({ iid: 1, type: INSTANT, track: RENDERER_COMPOSITOR })))
  parts.push(packet(seqId(7), trackEvent({ iid: 2, type: SLICE_BEGIN }))) // on the default track
  parts.push(packet(seqId(7), trackEvent({ type: SLICE_END }))) // an end: no name, not an event
  parts.push(packet(seqId(7), trackEvent({ name: 'Commit', type: INSTANT }))) // a name written inline
  parts.push(packet(seqId(7), trackEvent({ type: COUNTER, track: RENDERER_MAIN })))
  // GPU, sequence 9: the same iid 1 names another event there; one DrawFrame of its own.
  parts.push(packet(seqId(9), cleared(), interned([1, 'Graphics.Pipeline'], [5, 'DrawFrame']), defaultTrack(GPU_MAIN), trustedPid(GPU)))
  parts.push(packet(seqId(9), processTrack(GPU_PROCESS, GPU), threadTrack(GPU_MAIN, GPU_PROCESS, { pid: GPU, tid: 2 })))
  parts.push(packet(seqId(9), trackEvent({ iid: 1 })))
  parts.push(packet(seqId(9), trackEvent({ iid: 5 })))
  return cat(...parts)
}

describe('the trace reader of the frame counts (Electron 45: Perfetto traces)', () => {
  it('reads a JSON trace, an array or { traceEvents }, as the counts read it before', () => {
    const events = [
      { name: 'DrawFrame', pid: 40, ph: 'I' }, { name: 'DrawFrame', pid: 40, ph: 'I' }, { name: 'BeginFrame', pid: 40, ph: 'X' },
      { name: 'Commit', pid: 40, ph: 'X' }, { name: 'DrawFrame', pid: 41, ph: 'I' },
    ]
    const asObject = traceEvents(Buffer.from(JSON.stringify({ traceEvents: events, metadata: {} })))
    const withBom = Buffer.from(`\uFEFF\n${JSON.stringify(events)}`)
    expect([...withBom.subarray(0, 3)], 'the array form starts with a UTF-8 byte order mark').toEqual([0xef, 0xbb, 0xbf])
    const asArray = traceEvents(withBom)
    expect(asObject).toEqual(events)
    expect(asArray).toEqual(events)
    expect(countFrames(asObject, 40)).toEqual({ drawn: 2, begun: 1, committed: 1 })
  })

  it('reads a Perfetto trace: interned and inline names, each event on its track\'s process', () => {
    const events = traceEvents(chromiumLike(5))
    expect(countFrames(events, RENDERER)).toEqual({ drawn: 5, begun: 1, committed: 1 })
    expect(countFrames(events, GPU)).toEqual({ drawn: 1, begun: 0, committed: 0 })
    // The ends and the counter are not events; every named event has its process.
    expect(events).toHaveLength(5 + 1 + 1 + 2)
    expect(events.every((e) => e.pid === RENDERER || e.pid === GPU)).toBe(true)
    expect(events.filter((e) => e.name === 'Graphics.Pipeline')).toEqual([{ name: 'Graphics.Pipeline', pid: GPU }])
  })

  it('the counts go wrong without the fields the reader relies on (each check can fail)', () => {
    // No interned names: the renderer's DrawFrames have no name and are not counted.
    const noNames = cat(
      packet(seqId(7), cleared(), defaultTrack(RENDERER_MAIN)),
      packet(seqId(7), processTrack(RENDERER_PROCESS, RENDERER), threadTrack(RENDERER_COMPOSITOR, RENDERER_PROCESS)),
      packet(seqId(7), trackEvent({ iid: 1, track: RENDERER_COMPOSITOR })),
    )
    expect(countFrames(traceEvents(noNames), RENDERER).drawn).toBe(0)
    // No process track: the compositor thread's events have no pid (no trusted pid either).
    const noProcess = cat(
      packet(seqId(7), cleared(), interned([1, 'DrawFrame'])),
      packet(seqId(7), threadTrack(RENDERER_COMPOSITOR, RENDERER_PROCESS)),
      packet(seqId(7), trackEvent({ iid: 1, track: RENDERER_COMPOSITOR })),
    )
    expect(traceEvents(noProcess)).toEqual([{ name: 'DrawFrame', pid: undefined }])
    // The track uuids are exact: a uuid one off another's resolves to nothing.
    const offByOne = cat(
      packet(seqId(7), cleared(), interned([1, 'DrawFrame'])),
      packet(seqId(7), processTrack(RENDERER_PROCESS, RENDERER)),
      packet(seqId(7), trackEvent({ iid: 1, track: RENDERER_PROCESS + 1n })),
    )
    expect(traceEvents(offByOne)).toEqual([{ name: 'DrawFrame', pid: undefined }])
  })

  it('takes a packet\'s interned names whatever their place in the packet, and a cleared state drops the old ones', () => {
    const t = cat(
      packet(seqId(3), cleared(), processTrack(RENDERER_PROCESS, RENDERER), defaultTrack(RENDERER_PROCESS)),
      // The event before its names, in one packet.
      packet(seqId(3), trackEvent({ iid: 4 }), interned([4, 'DrawFrame'])),
      packet(seqId(3), trackEvent({ iid: 4 })),
      // The state cleared: iid 4 names something else from here on, and the default track went
      // with the state, so the packet's trusted pid stands in.
      packet(seqId(3), cleared(), interned([4, 'BeginFrame']), trustedPid(RENDERER)),
      packet(seqId(3), trackEvent({ iid: 4 }), trustedPid(RENDERER)),
      // Another sequence's iid 4 is its own.
      packet(seqId(5), cleared(), interned([4, 'Commit']), defaultTrack(RENDERER_PROCESS)),
      packet(seqId(5), trackEvent({ iid: 4 })),
    )
    expect(traceEvents(t)).toEqual([
      { name: 'DrawFrame', pid: RENDERER },
      { name: 'DrawFrame', pid: RENDERER },
      { name: 'BeginFrame', pid: RENDERER },
      { name: 'Commit', pid: RENDERER },
    ])
  })

  it('takes a track descriptor that comes after its events, an older thread descriptor, and a legacy pid override', () => {
    const t = cat(
      packet(seqId(2), cleared(), interned([1, 'DrawFrame']), defaultTrack(GPU_MAIN)),
      packet(seqId(2), trackEvent({ iid: 1 })),
      packet(seqId(2), threadTrack(GPU_MAIN, GPU_PROCESS, { pid: GPU, tid: 2 })),
      // The older form: a thread descriptor packet for the sequence, no tracks.
      packet(seqId(4), cleared(), legacyThread(RENDERER, 9), interned([1, 'DrawFrame'])),
      packet(seqId(4), trackEvent({ iid: 1 })),
      // An event written on behalf of another process, with its name on the legacy event.
      packet(seqId(4), trackEvent({ legacyIid: 1, pidOverride: 77 })),
    )
    expect(traceEvents(t)).toEqual([
      { name: 'DrawFrame', pid: GPU },
      { name: 'DrawFrame', pid: RENDERER },
      { name: 'DrawFrame', pid: 77 },
    ])
  })

  it('reads packets compressed together, and a gzip file', () => {
    const inner = chromiumLike(3)
    const compressed = packet(lf(50, deflateSync(inner)))
    expect(countFrames(traceEvents(compressed), RENDERER)).toEqual({ drawn: 3, begun: 1, committed: 1 })
    expect(countFrames(traceEvents(gzipSync(chromiumLike(4))), RENDERER).drawn).toBe(4)
    expect(countFrames(traceEvents(gzipSync(Buffer.from(JSON.stringify([{ name: 'DrawFrame', pid: 40 }])))), 40).drawn).toBe(1)
  })

  it('a Perfetto trace whose first packet is 123 bytes long (it starts 0x0A then "{") is still read as one', () => {
    const body = cat(seqId(7), cleared(), interned([1, 'DrawFrame']), processTrack(RENDERER_PROCESS, RENDERER), defaultTrack(RENDERER_PROCESS))
    const pad = lf(2, Buffer.alloc(123 - body.length - 2)) // a field the reader skips, to make the length 123
    const first = packet(body, pad)
    expect(first[0]).toBe(0x0a)
    expect(first[1]).toBe(0x7b)
    expect(countFrames(traceEvents(cat(first, packet(seqId(7), trackEvent({ iid: 1 })))), RENDERER).drawn).toBe(1)
  })

  it('bytes that are neither are an error, never an empty count', () => {
    for (const bad of [Buffer.alloc(0), Buffer.from('not a trace'), Buffer.from('{"traceEvents": [ broken'), Buffer.from('{"other": 1}'), Uint8Array.from([0x0a, 0x05, 0x08])]) {
      expect(() => traceEvents(bad), JSON.stringify(Buffer.from(bad).toString('latin1'))).toThrow(TraceFormatError)
    }
    expect(() => traceEvents('{}' as unknown as Uint8Array)).toThrow(TraceFormatError)
  })
})
