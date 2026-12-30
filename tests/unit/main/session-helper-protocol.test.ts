import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  FRAME_MIN_REST,
  HELPER_HOOK_KINDS,
  HOOKS_CAP,
  HOOK_HTTP_CAP,
  HOOK_HTTP_KINDS,
  HOOK_HTTP_PATH,
  HOOK_HTTP_TOKEN_HEADER,
  HOOK_LISTEN,
  HOOK_LISTENING,
  readHookListening,
  HOOK_KINDS_MAX,
  HOOK_KINDS_OFFERED_WITH,
  HOOK_MODE_ENV,
  validHookKinds,
  HOOK_EVENT_JSON_MAX,
  HOOK_PAYLOAD_MAX,
  INBOX_CAP,
  INBOX_FRAME_MAX,
  INBOX_ITEMS_MAX,
  INBOX_KEY_RE,
  INBOX_LINE_MAX,
  INBOX_OFFERS_MAX,
  INBOX_STATES,
  INBOX_TOOK,
  JSON_DEPTH_MAX,
  JSON_FROM_HELPER_MAX,
  JSON_TO_HELPER_MAX,
  LAUNCH_LIMITS,
  MCP_CAP,
  MCP_MESSAGE_TO_APP_MAX,
  NONCE_RE,
  PATH_FIRST_MAX,
  RAW_MAX,
  SID_RE,
  checkLaunch,
  chooseProto,
  decodeOneFrame,
  encodeInput,
  encodeJsonFrame,
  encodeRawFrame,
  heldSessionId,
  helloAck,
  parseHelloLine,
  parseSelfTestResult,
  parseVersionLine,
  readEventFrame,
  readInboxStateFrame,
  readInboxTookFrame,
  readListing,
  readMcp,
  readMcpClose,
  readMcpOpen,
  readRecord,
  RECORD_FIELDS,
  UNTIL_ENDED,
  UNTIL_ENDED_RECORD_FIELDS,
  readScreenLines,
  readScreenRows,
  MOUSE_ENCODING_WORDS,
  MOUSE_WORDS,
  PICTURE_ANSWERS,
  PICTURE_CAP,
  PICTURE_NO_READER_WHYS,
  PICTURE_READERS,
  PICTURE_TURN_MS,
  PICTURE_WRITER_MS,
  APP_CAP,
  USUAL_END_CAP,
  CLIPBOARD_CAP,
  PASTE_CAP,
  SUDO_CAP,
  WAYLAND_CAP,
  fileDoneFrame,
  SCREEN_CAP,
  SCREEN_TAIL_MAX,
  SCREEN_TITLE_MAX,
  SCREEN_WORDS,
  TITLE_CAP,
  validEndpoint,
  type HelperOs,
} from '../../../src/main/session-helper/protocol'
import { MVP_EVENTS } from '../../../src/main/hooks/session-hooks-writer'
import { CANVAS_MARKER_MAX_LINE, canvasMarkerLineOk } from '../../../src/shared/canvas-marker-line'
import { CANVAS_ID_RE, CANVAS_REVIEW_ID_RE, CANVAS_VERSION_ID_RE, VERSION_VERDICT_STATES } from '../../../src/shared/canvas'

// The app's own client against the helper's shared vectors (helper/fixtures):
// the same files the Rust helper and the reference readers in
// tests/unit/scripts/helper-fixtures.test.ts are checked against, so the app
// and the helper cannot drift apart without a vector failing here.

const FIX = resolve(__dirname, '../../../helper/fixtures')
const read = (name: string) => JSON.parse(readFileSync(resolve(FIX, name), 'utf8'))
const frames = read('frames.json')
const hello = read('hello.json')
const limits = read('limits.json')
const local = read('local.json')
const OSES: HelperOs[] = ['unix', 'windows']
const appliesOn = (v: { os?: HelperOs }, os: HelperOs) => v.os === undefined || v.os === os

describe('session helper protocol: the numbers are the helper\'s', () => {
  it('frame limits, patterns and launch limits match the fixtures', () => {
    expect(FRAME_MIN_REST).toBe(limits.frame.min_rest)
    expect(JSON_FROM_HELPER_MAX).toBe(limits.frame.json_helper_to_app)
    expect(JSON_TO_HELPER_MAX).toBe(limits.frame.json_app_to_helper)
    expect(RAW_MAX).toBe(limits.frame.raw)
    expect(JSON_DEPTH_MAX).toBe(limits.frame.json_depth)
    expect(SID_RE.source).toBe(limits.sid_pattern)
    expect(NONCE_RE.source).toBe(limits.nonce_pattern)
    const L = local.limits
    expect(LAUNCH_LIMITS).toEqual({
      argvItems: L.argv_items, argChars: L.arg_chars, cwdChars: L.cwd_chars, envEntries: L.env_entries,
      envNameChars: L.env_name_chars, envValueChars: L.env_value_chars, lineUnits: L.line_units, termCells: L.term_cells,
    })
  })
})

describe('session helper protocol: frames', () => {
  it('every valid vector decodes to its fields, in its own direction', () => {
    for (const v of frames.valid) {
      const got = decodeOneFrame(Buffer.from(v.hex, 'hex'), v.flow)
      expect('error' in got, v.name).toBe(false)
      if ('error' in got) continue
      expect(got.kind, v.name).toBe(v.kind === 'json' ? 0 : 1)
      expect(got.channel, v.name).toBe(v.channel)
      if (got.kind === 0) expect(got.json, v.name).toEqual(JSON.parse(v.payload_text))
      else expect(got.bytes.toString('hex'), v.name).toBe(v.payload_hex)
    }
  })

  it('every invalid vector is refused with the code it names', () => {
    for (const v of frames.invalid) {
      const got = decodeOneFrame(Buffer.from(v.hex, 'hex'), v.flow)
      expect(got, v.name).toEqual({ error: v.error })
    }
  })

  it('what the app writes is exactly the vector bytes: JSON and raw frames', () => {
    for (const v of frames.valid) {
      if (v.flow !== 'app_to_helper') continue
      const json = v.kind === 'json'
      // A vector whose text is not the compact form the app writes is read, not written.
      if (json && JSON.stringify(JSON.parse(v.payload_text)) !== v.payload_text) continue
      const bytes = json ? encodeJsonFrame(JSON.parse(v.payload_text), v.channel) : encodeRawFrame(Buffer.from(v.payload_hex, 'hex'), v.channel)
      expect(bytes.toString('hex'), v.name).toBe(v.hex)
    }
    const launch = JSON.parse(local.launch_frame.payload_text)
    expect(encodeJsonFrame(launch).toString('hex')).toBe(local.launch_frame.hex)
  })

  it('terminal input is split into raw frames of at most 64 KiB', () => {
    const parts = encodeInput(Buffer.alloc(RAW_MAX * 2 + 3, 0x61))
    expect(parts).toHaveLength(3)
    expect(parts.map((p) => p.readUInt32BE(0) - FRAME_MIN_REST)).toEqual([RAW_MAX, RAW_MAX, 3])
    expect(parts.every((p) => p[4] === 1 && p.readUInt32BE(5) === 1)).toBe(true)
  })
})

describe('session helper protocol: the hello', () => {
  it('every valid hello reads as its expectation says', () => {
    for (const v of hello.valid) {
      const h = parseHelloLine(v.line, hello.expected_nonce, hello.expected_sid)
      expect({ proto: h.proto, helper_version: h.helperVersion, sha256: h.sha256, os: h.os, arch: h.arch, caps: h.caps, sid: h.sid, state: h.state }, v.name).toEqual(v.expect)
    }
  })

  it('every invalid hello fails as no-hello, nothing read from it', () => {
    for (const v of hello.invalid) {
      expect(() => parseHelloLine(v.line, hello.expected_nonce, hello.expected_sid), v.name).toThrow()
      try { parseHelloLine(v.line, hello.expected_nonce, hello.expected_sid) } catch (e) { expect((e as { code?: string }).code, v.name).toBe('no-hello') }
    }
  })

  it('version choice, and the ack is the one valid shape with core and local', () => {
    for (const c of hello.proto_choice) expect(chooseProto(c.app, c.helper)).toBe(c.chosen)
    expect(helloAck()).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] })
    expect(local.caps).toEqual(expect.arrayContaining(['core', 'local']))
  })
})

describe('session helper protocol: records, listings and endpoints (section 15)', () => {
  it('endpoints: only this shape, on each OS', () => {
    for (const os of OSES) {
      for (const e of local.endpoint[os].valid) expect(validEndpoint(e, local.endpoint.sid, os), `${os} ${e}`).toBe(true)
      for (const e of local.endpoint[os].invalid) expect(validEndpoint(e, local.endpoint.sid, os), `${os} ${e}`).toBe(false)
    }
  })

  it('records: strict, as the helper writes them', () => {
    for (const os of OSES) {
      for (const v of local.records.valid.filter((x: { os?: HelperOs }) => appliesOn(x, os))) expect(readRecord(v.record, os), `${os} ${v.name}`).not.toBeNull()
      for (const v of local.records.invalid.filter((x: { os?: HelperOs }) => appliesOn(x, os))) expect(readRecord(v.record, os), `${os} ${v.name}`).toBeNull()
    }
  })

  // 2.1.3-beta.19 (protocol change 14): a holder that runs until it is ended
  // writes `away` null and `"lifetime":"until-ended"` after it; a clock
  // holder's record is today's. The app reads exactly those two shapes, so a
  // record from 2.1.3-beta.18's helper still reads, and no mix of the two does.
  it('records: the clock shape and the until-ended shape read, every other mix is refused', () => {
    const clock = { ...local.records.valid[0].record }
    expect(Object.keys(clock)).toEqual([...RECORD_FIELDS])
    const held = readRecord(clock, 'unix')
    expect(held).not.toBeNull()
    expect(held?.away).toBe(clock.away)
    expect(held?.lifetime).toBeUndefined()
    const untilEnded = { ...clock, away: null, lifetime: UNTIL_ENDED }
    const kept = readRecord(untilEnded, 'unix')
    expect(kept, 'the until-ended shape').not.toBeNull()
    expect(kept?.away).toBeNull()
    expect(kept?.lifetime).toBe('until-ended')
    expect([...UNTIL_ENDED_RECORD_FIELDS]).toEqual(local.until_ended_record_fields)
    expect([...RECORD_FIELDS]).toEqual(local.record_fields)
    const { away: _away, ...noAway } = untilEnded
    const mixes: Array<[string, Record<string, unknown>]> = [
      ['an away clock beside the until-ended lifetime', { ...untilEnded, away: 120 }],
      ['no away clock and no lifetime', { ...clock, away: null }],
      ['a lifetime on a clock record', { ...clock, lifetime: UNTIL_ENDED }],
      ['a lifetime of clock', { ...clock, lifetime: 'clock' }],
      ['another lifetime with no away clock', { ...untilEnded, lifetime: 'forever' }],
      ['a lifetime that is not a string', { ...untilEnded, lifetime: true }],
      ['an away of 0 beside the lifetime', { ...untilEnded, away: 0 }],
      ['the lifetime with no away field', noAway],
      ['an until-ended record with an extra field', { ...untilEnded, x: 1 }],
      ['an away clock of 0', { ...clock, away: 0 }],
    ]
    for (const [name, record] of mixes) expect(readRecord(record, 'unix'), name).toBeNull()
  })

  it('listings: strict, every record valid', () => {
    for (const os of OSES) {
      for (const v of local.listing.valid.filter((x: { os?: HelperOs }) => appliesOn(x, os))) expect(readListing(v.line, os), `${os} ${v.name}`).not.toBeNull()
      for (const v of local.listing.invalid.filter((x: { os?: HelperOs }) => appliesOn(x, os))) expect(readListing(v.line, os), `${os} ${v.name}`).toBeNull()
    }
  })

  it('a launch the holder would refuse is refused here first, with the same code', () => {
    let checked = 0
    let windowsFields = 0
    for (const os of OSES) {
      for (const v of [...local.requests.valid, ...local.requests.invalid]) {
        if (!appliesOn(v, os)) continue
        let m: Record<string, unknown>
        try { m = JSON.parse(v.json) } catch { continue }
        if (!m || m.t !== 'term.launch' || typeof m.id !== 'number') continue
        // The launch's own fields, and the two Windows ones (`line` and
        // `conpty`); a vector with any other key is about the frame, not the launch.
        const base = ['argv', 'cols', 'cwd', 'env', 'id', 'rows', 't']
        const keys = Object.keys(m)
        if (!base.every((k) => keys.includes(k)) || !keys.every((k) => base.includes(k) || k === 'line' || k === 'conpty')) continue
        const want = v.error ?? null
        const got = checkLaunch(m as never, os)
        expect(got ? got.code : null, `${os} ${v.name}`).toBe(want)
        checked++
        if ('line' in m || 'conpty' in m) windowsFields++
      }
    }
    expect(checked).toBeGreaterThan(4)
    // Each vector with a Windows field is checked on the OS it is tagged for
    // (on both when it names none): none is skipped by the key filter above.
    const tagged = [...local.requests.valid, ...local.requests.invalid].filter((v: { json: string }) => /"(line|conpty)":/.test(v.json))
    const expected = tagged.reduce((n: number, v: { os?: HelperOs }) => n + OSES.filter((os) => appliesOn(v, os)).length, 0)
    expect(tagged.length).toBeGreaterThan(0)
    expect(windowsFields).toBe(expected)
  })

  it('an exact command line (`line`) is for Windows only, 1 to 32766 UTF-16 units, with no NUL, the program alone in argv and never a batch file', () => {
    const cmd = 'C:\\Windows\\System32\\cmd.exe'
    const spec = { argv: [cmd], cwd: 'C:\\Users\\u', env: { SystemRoot: 'C:\\Windows' }, cols: 80, rows: 24 }
    const line = `${cmd} /d /v:off /s /c ""C:\\Users\\u\\AppData\\Roaming\\npm\\tool.cmd" resume"`
    expect(checkLaunch({ ...spec, line }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, argv: ['/bin/sh'], cwd: '/home/u', line: '/bin/sh -c true' }, 'unix')?.code).toBe('bad-field')
    // The longest CreateProcessW takes (32767 units with the NUL that ends
    // it) and one past it, counted in UTF-16 units as Windows counts them:
    // a character outside the Basic Multilingual Plane is two.
    expect(LAUNCH_LIMITS.lineUnits).toBe(32766)
    expect(checkLaunch({ ...spec, line: 'a'.repeat(32766) }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, line: '\u00e9'.repeat(32766) }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, line: String.fromCodePoint(0x1f600).repeat(16383) }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, line: 'a'.repeat(32767) }, 'windows')?.code).toBe('too-large')
    expect(checkLaunch({ ...spec, line: `${String.fromCodePoint(0x1f600).repeat(16383)}a` }, 'windows')?.code).toBe('too-large')
    expect(checkLaunch({ ...spec, line: String.fromCodePoint(0x1f600).repeat(16384) }, 'windows')?.code).toBe('too-large')
    expect(checkLaunch({ ...spec, line: `${cmd} /c a\0b` }, 'windows')?.code).toBe('bad-field')
    expect(checkLaunch({ ...spec, line: '' }, 'windows')?.code).toBe('bad-field')
    expect(checkLaunch({ ...spec, line: 7 } as never, 'windows')?.code).toBe('bad-field')
    expect(checkLaunch({ ...spec, line: null } as never, 'windows')?.code).toBe('bad-field')
    expect(checkLaunch({ ...spec, argv: [cmd, '/c'], line }, 'windows')?.code).toBe('bad-field')
    // Never a batch file: Windows starts one through cmd.exe, which would read
    // the line as commands. Any case, trailing dots and spaces dropped.
    for (const batch of ['C:\\x\\tool.cmd', 'C:\\x\\tool.BAT', 'C:\\x\\tool.cmd. ', 'C:\\x\\tool.Cmd..']) {
      expect(checkLaunch({ ...spec, argv: [batch], line: 'tool resume' }, 'windows')?.code, batch).toBe('bad-field')
      expect(checkLaunch({ ...spec, argv: [batch, 'resume'] }, 'windows'), `${batch} with an argument list`).toBeNull()
    }
    for (const program of ['C:\\x\\tool.bat.exe', 'C:\\x.cmd\\tool.exe', 'C:\\x\\cmd']) {
      expect(checkLaunch({ ...spec, argv: [program], line: 'tool resume' }, 'windows'), program).toBeNull()
    }
    // The name checked is the name Windows opens. Windows resolves a part of
    // dots alone (`.`, `..`, and with trailing spaces) and reads `/` as `\`
    // before it opens the file, so tool.cmd\. and tool.cmd\sub\.. are
    // tool.cmd: with a line, such a name is refused, and so is one that ends
    // in a separator; a part that only starts or ends with a dot is a plain
    // name. Both lists are shared vectors (helper/fixtures/local.json, read
    // above), so every reader is held to them. With an argument list, as
    // before, the name is not read.
    for (const renamed of [
      'C:\\x\\tool.cmd\\.',
      'C:\\x\\tool.cmd\\sub\\..',
      'C:/x/tool.cmd/sub/..',
      'C:\\x\\tool.cmd\\. ',
      'C:\\x\\tool.cmd\\.. \\.',
      'C:\\x\\tool.cmd\\',
      'C:\\x\\tool.cmd/',
      'C:\\x\\sub\\..\\tool.exe',
      '\\\\.\\C:\\x\\tool.exe',
    ]) {
      expect(checkLaunch({ ...spec, argv: [renamed, 'resume'] }, 'windows'), `${renamed} with an argument list`).toBeNull()
    }
  })

  it('the bundled ConPTY (`conpty: "bundled"`) is for Windows only, and no other value is', () => {
    const spec = { argv: ['C:\\Windows\\System32\\cmd.exe'], cwd: 'C:\\Users\\u', env: {}, cols: 80, rows: 24 }
    expect(checkLaunch({ ...spec, conpty: 'bundled' }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, argv: ['/bin/sh'], cwd: '/home/u', conpty: 'bundled' }, 'unix')?.code).toBe('bad-field')
    for (const other of ['system', 'BUNDLED', '', true, null, 1]) {
      expect(checkLaunch({ ...spec, conpty: other } as never, 'windows')?.code, String(other)).toBe('bad-field')
    }
    // Left out, the system ConPTY: the launch is as before.
    expect(checkLaunch(spec, 'windows')).toBeNull()
  })

  it('2.1.3-beta.30 (plan C11, step L6.1): the holder\'s own environment (`envBase: "own"`) is for Windows only, and `pathFirst` comes only with it, as the helper reads them', () => {
    const spec = { argv: ['C:\\Windows\\System32\\cmd.exe'], cwd: 'C:\\Users\\u', env: { TERM: 'xterm-256color' }, cols: 80, rows: 24 }
    expect(PATH_FIRST_MAX).toBe(8)
    expect(checkLaunch({ ...spec, envBase: 'own' }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, argv: ['/bin/sh'], cwd: '/home/u', envBase: 'own' }, 'unix')?.code).toBe('bad-field')
    for (const other of ['OWN', 'host', '', true, null, 1]) {
      expect(checkLaunch({ ...spec, envBase: other } as never, 'windows')?.code, String(other)).toBe('bad-field')
    }
    // One to eight absolute folders; a space and letters outside ASCII are taken.
    const folders = ['C:\\Users\\u\\bin', 'D:\\tools (x86)\\b\u00e9b\u00e9', '\\\\server\\share\\bin']
    expect(checkLaunch({ ...spec, envBase: 'own', pathFirst: folders }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, envBase: 'own', pathFirst: Array(8).fill('C:\\x') }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, envBase: 'own', pathFirst: Array(9).fill('C:\\x') }, 'windows')?.code).toBe('too-large')
    expect(checkLaunch({ ...spec, envBase: 'own', pathFirst: [`C:\\${'a'.repeat(4093)}`] }, 'windows')).toBeNull()
    expect(checkLaunch({ ...spec, envBase: 'own', pathFirst: [`C:\\${'a'.repeat(4094)}`] }, 'windows')?.code).toBe('too-large')
    for (const bad of [[], ['bin'], ['C:\\a;C:\\b'], ['C:\\a"b'], ['C:\\a\u0000b'], [7], 'C:\\a', null]) {
      expect(checkLaunch({ ...spec, envBase: 'own', pathFirst: bad } as never, 'windows')?.code, JSON.stringify(bad)).toBe('bad-field')
    }
    // Folders in front of Path without the holder's own environment: never.
    expect(checkLaunch({ ...spec, pathFirst: ['C:\\x'] }, 'windows')?.code).toBe('bad-field')
  })

  it('names that differ only in case are one variable on Windows alone: only a launch for Windows is refused for them', () => {
    const spec = { argv: ['/bin/sh'], cwd: '/home/u', env: { http_proxy: 'a', HTTP_PROXY: 'b' }, cols: 80, rows: 24 }
    expect(checkLaunch(spec, 'unix')).toBeNull()
    expect(checkLaunch({ ...spec, argv: ['C:\\Windows\\System32\\cmd.exe'], cwd: 'C:\\Users\\u' }, 'windows')?.code).toBe('bad-field')
    expect(checkLaunch({ ...spec, env: { PATH: '/bin' } }, 'unix')).toBeNull()
  })

  it('a refusal about a variable names no variable: the reason goes into the app\'s log', () => {
    const spec = { argv: ['C:\\Windows\\System32\\cmd.exe'], cwd: 'C:\\Users\\u', cols: 80, rows: 24 }
    const envs: Array<Record<string, string>> = [
      { made_up_name: 'a', MADE_UP_NAME: 'b' },
      { MADE_UP_NAME: 'a\0' },
      { 'MADE_UP_NAME=': 'a' },
    ]
    for (const env of envs) {
      const refused = checkLaunch({ ...spec, env }, 'windows')
      expect(refused?.code).toBe('bad-field')
      expect(refused?.why.toLowerCase()).not.toContain('made_up_name')
    }
  })
})

describe('session helper protocol: ids and one-shot output', () => {
  it('the held session id is stable for an app id and always of the protocol\'s shape', () => {
    for (const id of ['0123456789abcdef01234567', '0123456789abcdef01234567-partner', 'a', 'A_b-c']) {
      expect(heldSessionId(id)).toMatch(SID_RE)
      expect(heldSessionId(id)).toBe(heldSessionId(id))
    }
    expect(heldSessionId('x')).not.toBe(heldSessionId('x-partner'))
  })

  it('version and self-test lines', () => {
    expect(parseVersionLine('aicc-helper 0.1.0\n')).toBe('0.1.0')
    expect(parseVersionLine('aicc-helper 0.1.0-beta.1')).toBe('0.1.0-beta.1')
    expect(parseVersionLine('something else 0.1.0')).toBeNull()
    const nonce = '0123456789abcdef0123456789abcdef'
    const body = { ok: false, helper: '0.1.0', os: 'windows', arch: 'x86_64', checks: [{ name: 'hello', ok: true }, { name: 'local-transport', ok: false, detail: 'no pipe' }] }
    const r = parseSelfTestResult(`noise\nAICC-RESULT ${nonce} ${JSON.stringify(body)}\n`, nonce)
    expect(r).toEqual({ ok: false, helper: '0.1.0', checks: [{ name: 'hello', ok: true }, { name: 'local-transport', ok: false, detail: 'no pipe' }] })
    expect(parseSelfTestResult(`AICC-RESULT ${'f'.repeat(32)} ${JSON.stringify(body)}`, nonce)).toBeNull()
  })
})

// 2.1.3-beta.8, plan section A4: the `hooks` part of helper/fixtures/local.json
// (section A3's vectors), read from the app's side. The app sends no
// `hook.event` (the hook mode does); it acks `hooks` and reads `event`.
describe('session helper protocol: hook events (capability hooks, section 15)', () => {
  const H = local.hooks
  /** An `event` frame from a holder, as the app's reader gets it. */
  const asRead = (msg: unknown): ReturnType<typeof readEventFrame> => {
    const f = decodeOneFrame(encodeJsonFrame(msg), 'helper_to_app')
    if ('error' in f || f.kind !== 0) throw new Error('not one JSON frame')
    return readEventFrame(f.json, f.size)
  }

  it('the kinds a holder passes on are the kinds the app injects: HELPER_HOOK_KINDS and MVP_EVENTS are the same set', () => {
    // Direct, not through the fixture: a kind injected into the settings that the
    // reader refuses is a hook event dropped silently, and one the reader takes
    // that is never injected is dead.
    expect(new Set<string>(HELPER_HOOK_KINDS)).toEqual(new Set<string>(MVP_EVENTS))
    expect(HELPER_HOOK_KINDS).toHaveLength(MVP_EVENTS.length)
  })

  it("the caps, the app's kinds and the payload limit are the helper's", () => {
    expect(HOOKS_CAP).toBe('hooks')
    expect(H.caps).toEqual(['core', 'local', HOOKS_CAP])
    expect([...HELPER_HOOK_KINDS]).toEqual(H.kinds)
    // The kinds the app injects into a session's settings are the same.
    expect(MVP_EVENTS).toEqual(H.kinds)
    expect(HOOK_PAYLOAD_MAX).toBe(H.limits.payload_bytes)
    expect(HOOK_EVENT_JSON_MAX).toBe(64 * 1024)
  })

  it('the ack names hooks only when asked to', () => {
    expect(helloAck(true)).toEqual({ t: 'hello.ack', proto: 1, caps: H.caps })
    expect(helloAck(false)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] })
    expect(helloAck()).toEqual(helloAck(false))
  })

  it('every event message vector reads as its fields say, exactly as the holder sends it', () => {
    for (const v of H.messages) {
      const f = decodeOneFrame(encodeJsonFrame(JSON.parse(v.json)), 'helper_to_app')
      if ('error' in f || f.kind !== 0) throw new Error(v.name)
      expect(f.size, v.name).toBe(Buffer.byteLength(v.json, 'utf8'))
      // No `lost` when nothing was dropped before it.
      expect(readEventFrame(f.json, f.size), v.name).toEqual({ seq: v.seq, kind: v.kind, payload: v.payload, ...(v.lost > 0 ? { lost: v.lost } : {}) })
    }
  })

  it('the largest event there can be is read; a payload one byte larger is not', () => {
    const L = H.largest
    const build = (payloadBytes: number) => {
      const head = JSON.stringify({ hook_event_name: L.kind, prompt: '' })
      const payload = { hook_event_name: L.kind, prompt: 'x'.repeat(payloadBytes - Buffer.byteLength(head, 'utf8')) }
      return { t: 'event', seq: L.seq, kind: L.kind, payload, lost: L.lost }
    }
    const largest = build(H.limits.payload_bytes)
    expect(Buffer.byteLength(JSON.stringify(largest.payload), 'utf8')).toBe(H.limits.payload_bytes)
    expect(Buffer.byteLength(JSON.stringify(largest), 'utf8')).toBe(L.event_bytes)
    expect(asRead(largest)).toEqual({ seq: L.seq, kind: L.kind, payload: largest.payload, lost: L.lost })
    expect(asRead(build(H.limits.payload_bytes + 1))).toBeNull()
    // A message over 64 KiB as it came is refused whatever it holds.
    expect(readEventFrame(largest, HOOK_EVENT_JSON_MAX + 1)).toBeNull()
  })

  it('what a holder takes in a hook.event, it may pass on: each valid request vector, as an event, reads', () => {
    for (const v of H.requests.valid) {
      const req = JSON.parse(v.json)
      expect(asRead({ t: 'event', seq: 1, kind: req.kind, payload: req.payload }), v.name).toEqual({ seq: 1, kind: req.kind, payload: req.payload })
    }
  })

  it('what a holder refuses for its kind or payload, the app refuses in an event too', () => {
    // The vectors about the request's own envelope (its id, an extra or doubled
    // field, the ack) have no counterpart in an event. A payload naming a
    // member twice is the holder's to refuse: JSON.parse keeps the last.
    const ABOUT_KIND_OR_PAYLOAD = [
      'an unknown kind', 'a kind in another case', 'a kind that is not a string', 'a payload over 64 KiB as JSON',
      'a payload that is not an object', 'a payload without hook_event_name', 'a payload whose hook_event_name is another kind',
      'a missing payload', 'a missing kind',
    ]
    const named = H.requests.invalid.filter((v: { name: string }) => ABOUT_KIND_OR_PAYLOAD.includes(v.name))
    expect(named.map((v: { name: string }) => v.name).sort()).toEqual([...ABOUT_KIND_OR_PAYLOAD].sort())
    for (const v of named) {
      const req = JSON.parse(v.json)
      const msg: Record<string, unknown> = { t: 'event', seq: 1 }
      if ('kind' in req) msg.kind = req.kind
      if ('payload' in req) msg.payload = req.payload
      expect(asRead(msg), v.name).toBeNull()
    }
  })

  it('an event message is read strictly: its fields only, seq from 1, lost a whole number', () => {
    const ok = { t: 'event', seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' } }
    expect(asRead(ok)).toEqual({ seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' } })
    const bad: Array<[string, unknown]> = [
      ['seq 0', { ...ok, seq: 0 }],
      ['a negative seq', { ...ok, seq: -1 }],
      ['a seq that is not whole', { ...ok, seq: 1.5 }],
      ['a seq past 2^53 - 1', { ...ok, seq: Number.MAX_SAFE_INTEGER + 1 }],
      ['a seq as text', { ...ok, seq: '3' }],
      ['no seq', { t: 'event', kind: 'Stop', payload: { hook_event_name: 'Stop' } }],
      ['a negative lost', { ...ok, lost: -1 }],
      ['a lost that is not whole', { ...ok, lost: 0.5 }],
      ['an extra field', { ...ok, re: 2 }],
      ['another type', { ...ok, t: 'status' }],
      ['not an object', ['event', 3]],
    ]
    for (const [what, msg] of bad) expect(asRead(msg), what).toBeNull()
  })
})

// 2.1.3-beta.10, plan section B2: the `mcp` part of helper/fixtures/local.json,
// read from the app's side. No connection the app makes acks `mcp` yet; these
// are the readers the step that wires a session's tools will use.
describe('session helper protocol: tool streams (capability mcp, section 15)', () => {
  const M = local.mcp
  /** A tool message as the app's reader gets it from a holder's frame. */
  const read = (msg: unknown) => {
    const f = decodeOneFrame(encodeJsonFrame(msg), 'helper_to_app')
    if ('error' in f || f.kind !== 0) throw new Error('not one JSON frame')
    const t = (f.json as { t?: unknown }).t
    return t === 'mcp' ? readMcp(f.json, f.size) : t === 'mcp.open' ? readMcpOpen(f.json) : readMcpClose(f.json)
  }
  const fields = (v: { t?: string; type?: string; stream: number; message?: unknown }) =>
    (v.t ?? v.type) === 'mcp' ? { stream: v.stream, message: v.message } : { stream: v.stream }

  it("the cap, the caps a holder offers and the message limit are the helper's", () => {
    expect(MCP_CAP).toBe('mcp')
    expect(M.offered).toEqual(['core', 'local', HOOKS_CAP, MCP_CAP])
    expect(M.relay_caps).toEqual(['core', 'local', MCP_CAP])
    expect(MCP_MESSAGE_TO_APP_MAX).toBe(M.limits.message_to_app_bytes)
    // It leaves the 256 bytes the `mcp` around a message needs.
    expect(MCP_MESSAGE_TO_APP_MAX + 256).toBe(JSON_FROM_HELPER_MAX)
  })

  it('the ack names mcp only when asked to, after hooks when both are', () => {
    expect(helloAck(false, true)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', MCP_CAP] })
    expect(helloAck(true, true)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', HOOKS_CAP, MCP_CAP] })
    expect(helloAck(true)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', HOOKS_CAP] })
    expect(helloAck(false, false)).toEqual(helloAck())
  })

  it('every message vector reads as its fields say, exactly as the holder sends it', () => {
    expect(M.messages.map((v: { type: string }) => v.type)).toEqual(expect.arrayContaining(['mcp.open', 'mcp', 'mcp.close']))
    for (const v of M.messages) {
      const f = decodeOneFrame(encodeJsonFrame(JSON.parse(v.json)), 'helper_to_app')
      if ('error' in f || f.kind !== 0) throw new Error(v.name)
      expect(f.size, v.name).toBe(Buffer.byteLength(v.json, 'utf8'))
      expect(read(JSON.parse(v.json)), v.name).toEqual(fields(v))
    }
  })

  it('what a holder takes from a relay, the app reads when the holder passes it on', () => {
    for (const v of M.requests.valid) {
      const req = JSON.parse(v.json)
      expect(read(req), v.name).toEqual(fields(req))
    }
  })

  it('a message that breaks its schema is refused', () => {
    expect(M.invalid_messages.length).toBeGreaterThanOrEqual(8)
    for (const v of M.invalid_messages) expect(read(JSON.parse(v.json)), v.name).toBeNull()
    // Each reader reads its own type only, and an object only.
    expect(readMcpOpen({ t: 'mcp.close', stream: 1 })).toBeNull()
    expect(readMcpClose({ t: 'mcp.open', stream: 1 })).toBeNull()
    expect(readMcp({ t: 'mcp.open', stream: 1, message: {} }, 40)).toBeNull()
    expect(readMcpOpen(['mcp.open', 1])).toBeNull()
    expect(readMcp(null, 4)).toBeNull()
  })

  it('the largest message to the app is read; one byte larger is not, nor a message over a frame', () => {
    const ofSize = (bytes: number) => ['x'.repeat(bytes - 4)]
    const largest = { t: 'mcp', stream: Number.MAX_SAFE_INTEGER, message: ofSize(MCP_MESSAGE_TO_APP_MAX) }
    expect(Buffer.byteLength(JSON.stringify(largest.message), 'utf8')).toBe(MCP_MESSAGE_TO_APP_MAX)
    expect(read(largest)).toEqual({ stream: Number.MAX_SAFE_INTEGER, message: largest.message })
    expect(read({ ...largest, message: ofSize(MCP_MESSAGE_TO_APP_MAX + 1) })).toBeNull()
    expect(readMcp(largest, JSON_FROM_HELPER_MAX + 1)).toBeNull()
  })
})

// 2.1.3-beta.12, plan section A3: the `screen` part of helper/fixtures/local.json,
// read from the app's side. From 2.1.3-beta.13 a plain terminal's connections
// ack `screen` (a take-over reads the holder's size); the title vectors
// (2.1.3-beta.14, plan section B1) are read as a connection that acked
// `title` reads them when the vector's `acked` names it.
describe('session helper protocol: screen reads (capability screen, section 15)', () => {
  const S = local.screen
  /** True when a vector is read as a connection that acked `screen` and `title`. */
  const titled = (v: { acked?: string[] }) => !!v.acked?.includes(SCREEN_CAP) && v.acked.includes(TITLE_CAP)
  /** An answer as the app's reader gets it from a holder's frame. */
  const read = (msg: unknown, title = false) => {
    const f = decodeOneFrame(encodeJsonFrame(msg), 'helper_to_app')
    if ('error' in f || f.kind !== 0) throw new Error('not one JSON frame')
    return (f.json as { t?: unknown }).t === 'screen.lines' ? readScreenLines(f.json, f.size) : readScreenRows(f.json, f.size, title)
  }
  /** What a reader gives for a holder's answer: its fields but `t` and `re`,
   *  and for `screen.rows` its title (null when the answer carries none). */
  const fields = (v: Record<string, unknown>) => {
    const { t: _t, re: _re, ...rest } = v
    return v.t === 'screen.rows' ? { ...rest, title: rest.title ?? null } : rest
  }

  it("the cap, the caps a holder offers, the words and the limits are the helper's", () => {
    expect(SCREEN_CAP).toBe('screen')
    expect(TITLE_CAP).toBe('title')
    expect(S.offered).toEqual(['core', 'local', HOOKS_CAP, MCP_CAP, 'away', SCREEN_CAP, TITLE_CAP])
    expect(SCREEN_TITLE_MAX).toBe(S.limits.title_chars)
    expect(S.offered.slice(0, 5)).toEqual(local.away.offered)
    expect(SCREEN_TAIL_MAX).toBe(S.limits.tail_lines)
    expect(JSON_FROM_HELPER_MAX).toBe(S.limits.answer_bytes)
    expect([SCREEN_WORDS, MOUSE_WORDS, MOUSE_ENCODING_WORDS]).toEqual([
      ['normal', 'alternate'],
      ['none', 'press', 'press-release', 'button-motion', 'any-motion'],
      ['default', 'utf8', 'sgr'],
    ])
  })

  it('the ack names screen only when asked to, after hooks and mcp', () => {
    expect(helloAck(false, false, true)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', SCREEN_CAP] })
    expect(helloAck(true, true, true)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', HOOKS_CAP, MCP_CAP, SCREEN_CAP] })
    expect(helloAck(true, true)).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', HOOKS_CAP, MCP_CAP] })
    expect(helloAck(false, false, false)).toEqual(helloAck())
  })

  it('every answer vector reads as its fields say, exactly as the holder sends it', () => {
    expect(S.messages.map((v: { type: string }) => v.type)).toEqual(expect.arrayContaining(['screen.rows', 'screen.lines']))
    for (const v of S.messages) {
      const sent = JSON.parse(v.json)
      expect(sent.t, v.name).toBe(v.type)
      expect(read(sent, titled(v)), v.name).toEqual(fields(sent))
    }
    // A row the reader gives has every field a row of the app's readers has.
    const rows = read(JSON.parse(S.messages[0].json))
    if (!rows || !('rows' in rows)) throw new Error('not a screen.rows')
    expect(rows.lines[1]).toEqual({ text: 'dim cur', typed: '    cur', inverse: '    cur', width: 12, end: 7 })
    expect(rows.modes).toEqual({ screen: 'alternate', bracketed_paste: true, application_cursor: true, application_keypad: true, mouse: 'press-release', mouse_encoding: 'sgr', cursor_hidden: true })
  })

  it('an answer that breaks its schema, names an unknown mode word or is over a frame is refused', () => {
    expect(S.invalid_messages.length).toBeGreaterThanOrEqual(15)
    for (const v of S.invalid_messages) expect(read(JSON.parse(v.json), titled(v)), v.name).toBeNull()
    const rows = JSON.parse(S.messages[0].json)
    const lines = JSON.parse(S.messages.find((v: { type: string }) => v.type === 'screen.lines').json)
    // Each reader reads its own type only, and an object only.
    expect(readScreenRows(lines, 100)).toBeNull()
    expect(readScreenLines(rows, 100)).toBeNull()
    expect(readScreenRows(['screen.rows'], 20)).toBeNull()
    expect(readScreenLines(null, 4)).toBeNull()
    // Over what a frame from the holder holds.
    expect(readScreenRows(rows, JSON_FROM_HELPER_MAX)).not.toBeNull()
    expect(readScreenRows(rows, JSON_FROM_HELPER_MAX + 1)).toBeNull()
    expect(readScreenLines(lines, JSON_FROM_HELPER_MAX + 1)).toBeNull()
    // Cut: fewer rows than the screen has, never more nor as many.
    expect(readScreenRows({ ...rows, cut: true, lines: rows.lines.slice(1) }, 100)).not.toBeNull()
    expect(readScreenRows({ ...rows, cut: true }, 100)).toBeNull()
    // The cursor's column may be the screen's width (a wrap is pending), not past it.
    expect(readScreenRows({ ...rows, cursor: { row: 2, col: 12 } }, 100)).not.toBeNull()
    // The most lines a tail holds, and one more.
    const tail = (n: number) => ({ ...lines, lines: Array.from({ length: n }, () => ({ text: 'x', typed: 'x' })) })
    expect(readScreenLines(tail(SCREEN_TAIL_MAX), 100)).not.toBeNull()
    expect(readScreenLines(tail(SCREEN_TAIL_MAX + 1), 100)).toBeNull()
  })
})

// 2.1.3-beta.18, plan section 5 (ADR-030 S12): the hook kinds a launch
// declares (`hookKinds`), read against the `status` part of
// helper/fixtures/local.json, where the helper's own vectors for them are.
describe('session helper protocol: the hook kinds a launch declares (hookKinds, 2.1.3-beta.18)', () => {
  const S = local.status

  it("the cap that says a holder takes them, the most kinds, the longest kind and the hook mode's variables are the helper's", () => {
    expect(S.offered).toContain(HOOK_KINDS_OFFERED_WITH)
    expect(HOOK_KINDS_MAX).toBe(S.limits.hook_kinds)
    expect(validHookKinds(['K'.repeat(S.limits.hook_kind_chars)])).toBe(true)
    expect(validHookKinds(['K'.repeat(S.limits.hook_kind_chars + 1)])).toBe(false)
    expect({ store: HOOK_MODE_ENV.store, session: HOOK_MODE_ENV.session }).toEqual(S.env)
  })

  it('what the app would declare, the holder takes; what the holder refuses, the app never declares', () => {
    const launches = (group: Array<{ name: string; json: string }>) => group.map((v) => ({ name: v.name, m: JSON.parse(v.json) })).filter((v) => v.m.t === 'term.launch')
    const valid = launches(S.requests.valid)
    const invalid = launches(S.requests.invalid)
    expect(valid.length).toBeGreaterThan(0)
    expect(invalid.length).toBeGreaterThan(0)
    for (const v of valid) expect(validHookKinds(v.m.hookKinds), v.name).toBe(true)
    for (const v of invalid) expect(validHookKinds(v.m.hookKinds), v.name).toBe(false)
    expect(validHookKinds(undefined)).toBe(false)
    expect(validHookKinds('Stop')).toBe(false)
  })

  it("an event is read when its kind is one its session takes: the launch's kinds when given, the app's own otherwise", () => {
    const six = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop']
    const ev = (kind: string) => ({ t: 'event', seq: 1, kind, payload: { hook_event_name: kind } })
    const size = (m: unknown) => Buffer.byteLength(JSON.stringify(m), 'utf8')
    const permission = ev('PermissionRequest')
    expect(readEventFrame(permission, size(permission), six)).toEqual({ seq: 1, kind: 'PermissionRequest', payload: { hook_event_name: 'PermissionRequest' } })
    const compact = ev('PreCompact')
    expect(readEventFrame(compact, size(compact))).toBeNull()
    expect(readEventFrame(compact, size(compact), HELPER_HOOK_KINDS)).toBeNull()
    // #861: the app's own kinds include a permission request.
    expect(readEventFrame(permission, size(permission))).not.toBeNull()
    const notification = ev('Notification')
    expect(readEventFrame(notification, size(notification))).not.toBeNull()
    expect(readEventFrame(notification, size(notification), six)).toBeNull()
    // A session that declared none takes none.
    expect(readEventFrame(ev('Stop'), size(ev('Stop')), [])).toBeNull()
  })
})

// 2.1.3-beta.31 (plan section 3.4), the beta's contract (lane
// L0): the inbox's word and bounds, which the app (lane L6) and the helper
// (lane L13) both build to. The shared vectors (helper/fixtures/local.json
// `inbox`, lane L12a) are read at the end of this block, as the blocks above
// read theirs; helper/tests/fixtures.rs reads the same ones.
describe('session helper protocol: the inbox of canvas decisions (capability inbox, 2.1.3-beta.31 contract)', () => {
  it('the cap is inbox, and no connection the app makes acks it yet', () => {
    expect(INBOX_CAP).toBe('inbox')
    expect(helloAck(true, true, true, true, true, true, true).caps).not.toContain(INBOX_CAP)
  })

  it('a session holds 32 items at most, each offered three times at most, with a line every marker line fits', () => {
    expect(INBOX_ITEMS_MAX).toBe(32)
    expect(INBOX_OFFERS_MAX).toBe(3)
    expect(INBOX_LINE_MAX).toBe(400)
    expect(CANVAS_MARKER_MAX_LINE).toBeLessThanOrEqual(INBOX_LINE_MAX)
  })

  it('a key takes every key the app builds for a decision, each part at its longest', () => {
    const canvasId = `c${'0123456789abcdef-'.repeat(4)}`.slice(0, 64)
    const reviewId = `R${'9'.repeat(9)}`
    const versionId = `v${'9'.repeat(9)}`
    expect(canvasId).toHaveLength(64)
    expect(CANVAS_ID_RE.test(canvasId)).toBe(true)
    expect(CANVAS_REVIEW_ID_RE.test(reviewId)).toBe(true)
    expect(CANVAS_VERSION_ID_RE.test(versionId)).toBe(true)
    expect(INBOX_KEY_RE.test(`${canvasId}:${reviewId}`)).toBe(true)
    for (const verdict of VERSION_VERDICT_STATES) expect(INBOX_KEY_RE.test(`${canvasId}:${versionId}:${verdict}`), verdict).toBe(true)
    expect(INBOX_KEY_RE.test('a'.repeat(128))).toBe(true)
  })

  it('a key is plain text of that shape and nothing else', () => {
    for (const key of ['', ':R1', '-a:R1', 'a b', 'a/b', '../a', 'a\\b', `a${String.fromCharCode(1)}b`, `a${String.fromCharCode(0xe4)}`, 'a'.repeat(129)]) {
      expect(INBOX_KEY_RE.test(key), JSON.stringify(key)).toBe(false)
    }
  })

  it("the holder's three states, and what a take finds for a key", () => {
    expect([...INBOX_STATES]).toEqual(['held', 'offered', 'handed'])
    expect([...INBOX_TOOK]).toEqual(['held', 'offered', 'handed', 'none'])
  })

  it("an event carrying the three numbers (spent, held, refused) is still refused: the app's reader takes them from lane L6", () => {
    const ok = { t: 'event', seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' } }
    const size = (m: unknown) => Buffer.byteLength(JSON.stringify(m), 'utf8')
    expect(readEventFrame(ok, size(ok))).toEqual({ seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' } })
    for (const extra of [{ spent: 5 }, { held: 2 }, { refused: 0 }]) {
      const m = { ...ok, ...extra }
      expect(readEventFrame(m, size(m)), JSON.stringify(extra)).toBeNull()
    }
  })

  // Lane L6 (2.1.3-beta.31): the app's side of the contract above.
  it('L6: a connection that asks for it and is offered it acks inbox, last', () => {
    expect(helloAck(true, false, false, false, false, false, false, true).caps).toEqual(['core', 'local', 'hooks', INBOX_CAP])
    expect(helloAck(true, true, true, true, true, true, true, true).caps.at(-1)).toBe(INBOX_CAP)
    expect(helloAck(true, true, true, true, true, true, true, false).caps).not.toContain(INBOX_CAP)
  })

  it("L6: an event's three numbers read on a connection that acked inbox (counts); an older holder's event, with none, reads as before", () => {
    const ok = { t: 'event', seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' } }
    const size = (m: unknown) => Buffer.byteLength(JSON.stringify(m), 'utf8')
    expect(readEventFrame(ok, size(ok), HELPER_HOOK_KINDS, true)).toEqual({ seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' } })
    const all = { ...ok, lost: 1, spent: 1900, held: 40, refused: 2 }
    expect(readEventFrame(all, size(all), HELPER_HOOK_KINDS, true)).toEqual({ seq: 3, kind: 'Stop', payload: { hook_event_name: 'Stop' }, lost: 1, spent: 1900, held: 40, refused: 2 })
    for (const extra of [{ spent: -1 }, { held: 0.5 }, { refused: '1' }, { spent: null }, { other: 1 }]) {
      const m = { ...ok, ...extra }
      expect(readEventFrame(m, size(m), HELPER_HOOK_KINDS, true), JSON.stringify(extra)).toBeNull()
    }
  })

  it("L6: the holder's list (inbox.state) reads strictly", () => {
    const size = (m: unknown) => Buffer.byteLength(JSON.stringify(m), 'utf8')
    const item = { key: 'c0:R1', state: 'held', offers: 0 }
    const ok = { t: 'inbox.state', re: 5, items: [item, { key: 'c0:v2:approved', state: 'handed', offers: 3 }] }
    expect(readInboxStateFrame(ok, size(ok))).toEqual(ok)
    const pump = { t: 'inbox.state', items: [] }
    expect(readInboxStateFrame(pump, size(pump))).toEqual(pump)
    const max = { t: 'inbox.state', items: Array.from({ length: INBOX_ITEMS_MAX }, (_, i) => ({ key: `c0:R${i + 1}`, state: 'offered', offers: INBOX_OFFERS_MAX })) }
    expect(readInboxStateFrame(max, size(max))?.items).toHaveLength(INBOX_ITEMS_MAX)
    for (const bad of [
      { ...ok, t: 'inbox.took' },
      { ...ok, extra: 1 },
      { ...ok, re: -1 },
      { ...ok, items: [{ ...item, line: 'x' }] },
      { ...ok, items: [{ ...item, key: 'a b' }] },
      { ...ok, items: [{ ...item, state: 'none' }] },
      { ...ok, items: [{ ...item, offers: INBOX_OFFERS_MAX + 1 }] },
      { ...ok, items: [item, item] },
      { ...ok, items: [...max.items, item] },
      { ...ok, items: {} },
    ]) expect(readInboxStateFrame(bad, size(bad)), JSON.stringify(bad).slice(0, 80)).toBeNull()
    expect(readInboxStateFrame(ok, INBOX_FRAME_MAX + 1)).toBeNull()
  })

  it('L6: what a take found (inbox.took) reads strictly: one entry for each key asked, and no other', () => {
    const size = (m: unknown) => Buffer.byteLength(JSON.stringify(m), 'utf8')
    const keys = ['c0:R1', 'c0:R2']
    const ok = { t: 'inbox.took', re: 7, items: [{ key: 'c0:R2', was: 'none' }, { key: 'c0:R1', was: 'handed' }] }
    expect(readInboxTookFrame(ok, size(ok), keys)).toEqual(ok)
    for (const was of INBOX_TOOK) {
      const m = { t: 'inbox.took', re: 7, items: [{ key: 'c0:R1', was }] }
      expect(readInboxTookFrame(m, size(m), ['c0:R1'])?.items[0].was).toBe(was)
    }
    for (const bad of [
      { ...ok, re: undefined },
      { ...ok, extra: 1 },
      { ...ok, items: [{ key: 'c0:R1', was: 'handed' }] },
      { ...ok, items: [{ key: 'c0:R1', was: 'handed' }, { key: 'c0:R1', was: 'handed' }] },
      { ...ok, items: [{ key: 'c0:R1', was: 'handed' }, { key: 'c0:R3', was: 'none' }] },
      { ...ok, items: [{ key: 'c0:R1', was: 'gone' }, { key: 'c0:R2', was: 'none' }] },
      { ...ok, items: [{ key: 'c0:R1', was: 'held', line: 'x' }, { key: 'c0:R2', was: 'none' }] },
    ]) expect(readInboxTookFrame(bad, size(bad), keys), JSON.stringify(bad).slice(0, 80)).toBeNull()
    expect(readInboxTookFrame(ok, INBOX_FRAME_MAX + 1, keys)).toBeNull()
  })

  // Lane L12a: the `inbox` part of helper/fixtures/local.json, read from the
  // app's side.
  describe('the shared vectors (helper/fixtures/local.json, inbox)', () => {
    type Vector = { name: string; json: string }
    const I = local.inbox
    /** A holder's message as the app's reader gets it: one JSON frame, the
     *  size it came at being the vector's own bytes. */
    const framed = (json: string) => {
      const f = decodeOneFrame(encodeJsonFrame(JSON.parse(json)), 'helper_to_app')
      if ('error' in f || f.kind !== 0) throw new Error('not one JSON frame')
      expect(f.size).toBe(Buffer.byteLength(json, 'utf8'))
      return f
    }
    const named = (group: Vector[], names: string[]) => group.filter((v) => names.includes(v.name))

    it("the cap, the acks and the limits are the holder's", () => {
      expect(I.cap).toBe(INBOX_CAP)
      // The least ack that allows the app's frames: inbox beside local.
      expect(I.ack).toEqual(helloAck(false, false, false, false, false, false, false, true).caps)
      expect(I.hook_ack).toEqual(['core', 'local', HOOKS_CAP, INBOX_CAP])
      expect(I.limits).toEqual({ items: INBOX_ITEMS_MAX, line_chars: INBOX_LINE_MAX, offers: INBOX_OFFERS_MAX, key_chars: 128, frame_bytes: INBOX_FRAME_MAX })
      expect(INBOX_KEY_RE.test('a'.repeat(I.limits.key_chars))).toBe(true)
      expect(INBOX_KEY_RE.test('a'.repeat(I.limits.key_chars + 1))).toBe(false)
    })

    it('each key and line the holder takes, the app takes; each key or line it refuses, the app refuses', () => {
      expect(I.requests.valid.length).toBeGreaterThanOrEqual(8)
      for (const v of I.requests.valid as Vector[]) {
        const m = JSON.parse(v.json)
        if (m.t === 'inbox.put') {
          expect(INBOX_KEY_RE.test(m.key), v.name).toBe(true)
          expect(canvasMarkerLineOk(m.line), v.name).toBe(true)
        }
        if (m.t === 'inbox.take') for (const k of m.keys) expect(INBOX_KEY_RE.test(k), v.name).toBe(true)
      }
      const ABOUT_KEY = ['a key with a space', "a key that starts with ':'", 'a key of 129 characters', 'a key with a letter outside ASCII', 'a key that is not a string', 'a take with a key of another shape']
      const ABOUT_LINE = ['an empty line', 'a line of 401 characters', 'a line with a line end', 'a line with a C1 control character', 'a line that is not a string']
      const keyed = named(I.requests.invalid, ABOUT_KEY)
      const lined = named(I.requests.invalid, ABOUT_LINE)
      expect(keyed.map((v) => v.name).sort()).toEqual([...ABOUT_KEY].sort())
      expect(lined.map((v) => v.name).sort()).toEqual([...ABOUT_LINE].sort())
      for (const v of keyed) {
        const m = JSON.parse(v.json)
        const keys: unknown[] = m.t === 'inbox.take' ? m.keys : [m.key]
        expect(keys.some((k) => typeof k !== 'string' || !INBOX_KEY_RE.test(k)), v.name).toBe(true)
      }
      for (const v of lined) expect(canvasMarkerLineOk(JSON.parse(v.json).line), v.name).toBe(false)
      // The longest line the holder takes, and one more: the same bound, in characters.
      const [longest] = (I.requests.valid as Vector[]).filter((v) => v.name.startsWith('a put of a line at its longest'))
      expect([...JSON.parse(longest.json).line]).toHaveLength(INBOX_LINE_MAX)
      expect([...JSON.parse(named(I.requests.invalid, ['a line of 401 characters'])[0].json).line]).toHaveLength(INBOX_LINE_MAX + 1)
    })

    it('every inbox.state and inbox.took a holder sends reads as exactly what it says', () => {
      const types = new Set<string>()
      for (const v of I.messages as Array<Vector & { type: string; take?: string[]; after?: string }>) {
        types.add(v.type)
        const f = framed(v.json)
        const read = v.type === 'inbox.state' ? readInboxStateFrame(f.json, f.size) : readInboxTookFrame(f.json, f.size, v.take ?? [])
        expect(read, v.name).toEqual(JSON.parse(v.json))
        if (v.after !== undefined) {
          const a = framed(v.after)
          expect(readInboxStateFrame(a.json, a.size), `${v.name}: after`).toEqual(JSON.parse(v.after))
        }
      }
      expect([...types].sort()).toEqual(['inbox.state', 'inbox.took'])
    })

    it('the largest inbox.state there can be is within what the app reads of one, and reads', () => {
      const L = I.largest
      const items = Array.from({ length: L.items }, (_, i) => ({ key: `k${String(i + 1).padStart(L.key_chars - 1, '0')}`, state: L.state, offers: L.offers }))
      const m = { t: 'inbox.state', re: L.re, items }
      expect(Buffer.byteLength(JSON.stringify(m), 'utf8')).toBe(L.state_bytes)
      expect(L.state_bytes).toBeLessThanOrEqual(INBOX_FRAME_MAX)
      expect(readInboxStateFrame(m, L.state_bytes)).toEqual(m)
    })

    it("an event's three numbers read, exactly as the holder sends them, on a connection that acked inbox; on any other the event does not read", () => {
      expect(I.events.length).toBeGreaterThanOrEqual(3)
      for (const v of I.events as Array<Vector & { seq: number; kind: string; payload: Record<string, unknown>; lost: number; spent: number; held: number; refused: number }>) {
        const f = framed(v.json)
        expect(readEventFrame(f.json, f.size, HELPER_HOOK_KINDS, true), v.name).toEqual({
          seq: v.seq, kind: v.kind, payload: v.payload, ...(v.lost > 0 ? { lost: v.lost } : {}), spent: v.spent, held: v.held, refused: v.refused,
        })
        expect(readEventFrame(f.json, f.size), v.name).toBeNull()
      }
    })

    it("the hook mode's printed word is exactly t and keys, each a key of the app's shape", () => {
      for (const v of I.printed.valid as Array<Vector & { keys: string[] }>) {
        const m = JSON.parse(v.json)
        expect(Object.keys(m), v.name).toEqual(['t', 'keys'])
        expect(m.t, v.name).toBe('inbox.printed')
        expect(m.keys, v.name).toEqual(v.keys)
        expect(m.keys.length, v.name).toBeLessThanOrEqual(INBOX_ITEMS_MAX)
        for (const k of m.keys) expect(INBOX_KEY_RE.test(k), v.name).toBe(true)
      }
    })

    it("each item the holder offers the hook mode is one the app could put; each offer item the hook mode refuses, the app's rules refuse too", () => {
      type Offer = Array<{ key: string; line: string }>
      expect(I.taken.valid.length).toBeGreaterThanOrEqual(4)
      for (const v of I.taken.valid as Array<Vector & { offer: Offer }>) {
        const m = JSON.parse(v.json)
        expect(m.t, v.name).toBe('hook.taken')
        expect(m.offer ?? [], v.name).toEqual(v.offer)
        expect(v.offer.length, v.name).toBeLessThanOrEqual(INBOX_ITEMS_MAX)
        for (const it of v.offer) {
          expect(INBOX_KEY_RE.test(it.key), v.name).toBe(true)
          expect(canvasMarkerLineOk(it.line), v.name).toBe(true)
        }
      }
      const ABOUT_ITEM = ['a key of another shape', 'an empty line', 'a line of 401 characters', 'a line with a line end']
      const items = named(I.taken.invalid, ABOUT_ITEM)
      expect(items.map((v) => v.name).sort()).toEqual([...ABOUT_ITEM].sort())
      for (const v of items) {
        const [it] = JSON.parse(v.json).offer as Offer
        expect(INBOX_KEY_RE.test(it.key) && canvasMarkerLineOk(it.line), v.name).toBe(false)
      }
    })

    it("the hook mode's spent is a whole number of milliseconds the app reads as an event's number", () => {
      expect(I.hook_events.valid.length).toBeGreaterThanOrEqual(5)
      for (const v of I.hook_events.valid as Array<Vector & { spent: number | null }>) {
        const m = JSON.parse(v.json)
        expect(m.t, v.name).toBe('hook.event')
        expect(m.spent ?? null, v.name).toBe(v.spent)
        if (v.spent !== null) expect(Number.isSafeInteger(v.spent) && v.spent >= 0, v.name).toBe(true)
      }
    })

    it("a launch's inbox member is true alone: the launch frames are the app's own plus that one member, and each other value is refused for it alone", () => {
      type LaunchVector = Vector & { os: HelperOs; error?: string; expect?: { inbox?: true } }
      const parsed = (v: LaunchVector) => JSON.parse(v.json) as Record<string, unknown>
      const without = (m: Record<string, unknown>) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'inbox'))
      // The app numbers its requests with even whole numbers; the holder refuses any other id.
      const evenId = (m: Record<string, unknown>) => typeof m.id === 'number' && Number.isSafeInteger(m.id) && m.id > 0 && m.id % 2 === 0
      // The members helper-pty.ts writes, in the fixtures' layout (id second; the
      // connection appends id last on the wire), then `inbox: true` only for a
      // session that asks.
      const written = (m: Record<string, unknown>, asked: boolean) => JSON.stringify({ t: m.t, id: m.id, argv: m.argv, cwd: m.cwd, env: m.env, cols: m.cols, rows: m.rows, ...(asked ? { inbox: true } : {}) })
      const valid = I.launch.valid as LaunchVector[]
      const invalid = I.launch.invalid as LaunchVector[]
      expect(valid.length).toBeGreaterThanOrEqual(4)
      expect(invalid.length).toBeGreaterThanOrEqual(8)
      for (const v of valid) {
        const m = parsed(v)
        const asked = v.expect?.inbox === true
        expect('inbox' in m, v.name).toBe(asked)
        expect(evenId(m), v.name).toBe(true)
        expect(written(m, asked), v.name).toBe(v.json)
        expect(checkLaunch(m as never, v.os), v.name).toBeNull()
      }
      expect(valid.some((v) => v.expect?.inbox === true)).toBe(true)
      expect(valid.some((v) => v.expect?.inbox === undefined)).toBe(true)
      for (const v of invalid) {
        const m = parsed(v)
        expect(v.error, v.name).toBe('bad-field')
        expect(evenId(m), v.name).toBe(true)
        // Neither a value other than true nor a member given twice is the
        // app's frame; the rest of the launch is one the app's own check passes.
        const given = (v.json.match(/"inbox":/g) ?? []).length
        expect(m.inbox !== true || given > 1, v.name).toBe(true)
        expect(checkLaunch(without(m) as never, v.os), v.name).toBeNull()
      }
    })
  })
})

// Helper 0.5.0 (lane MACP41, issue #813): the session's picture, one request
// for every system. The shared vectors (helper/fixtures/local.json `picture`)
// are read here and by helper/tests/fixtures.rs: one list of capabilities for
// every system with the system's own at index 10, the launch's `pictures`
// word, the app's `file.done`, and the closed answers.
describe('session helper protocol: the session\'s picture (capability picture, helper 0.5.0)', () => {
  const P = local.picture as {
    cap: string
    offered: Record<'linux' | 'windows' | 'macos', string[]>
    offered_picture: string[]
    limits: { turn_ms: number; writer_ms: number; lock_file: string }
    readers: string[]
    whys: string[]
    launch: { valid: { name: string; json: string; expect: Record<string, unknown> }[]; invalid: { name: string; json: string; error: string }[] }
    done: { valid: { name: string; json: string; put: number }[]; invalid: { name: string; json: string; error: string }[] }
    answers: { name: string; kind: string; why?: string; re: number; json: string }[]
  }

  it('the capability, its words and its bounds are the helper\'s', () => {
    expect(P.cap).toBe(PICTURE_CAP)
    expect(PICTURE_CAP).toBe('picture')
    expect(P.readers).toEqual([...PICTURE_READERS])
    expect(P.whys).toEqual([...PICTURE_NO_READER_WHYS])
    expect(P.limits.turn_ms).toBe(PICTURE_TURN_MS)
    expect(P.limits.writer_ms).toBe(PICTURE_WRITER_MS)
    // Every system: a Mac, Windows from stage 4 (its holder no longer offers clipboard) and Linux from stage 6 (it no longer offers wayland).
    expect(P.offered_picture).toEqual(['linux', 'macos', 'windows'])
    // The app acks nothing for it.
    expect(helloAck(true, true, true, true, true, true, true).caps).not.toContain(PICTURE_CAP)
  })

  it('every system offers one list, its own capability at index 10, before sudo', () => {
    const first = ['core', 'local', HOOKS_CAP, MCP_CAP, 'away', SCREEN_CAP, TITLE_CAP, 'status', PASTE_CAP, APP_CAP]
    const last = [SUDO_CAP, INBOX_CAP, 'health', 'usage', 'limits', 'hook-http', 'reading', 'conversation', USUAL_END_CAP]
    const own = { linux: PICTURE_CAP, windows: PICTURE_CAP, macos: PICTURE_CAP }
    for (const system of ['linux', 'windows', 'macos'] as const) {
      expect(P.offered[system], system).toEqual([...first, own[system], ...last])
      // No holder of this build offers the capability Windows offered from beta.30 to beta.41; the app still reads it from one kept.
      expect(P.offered[system], system).not.toContain(CLIPBOARD_CAP)
      // Nor the one Linux offered from beta.25 to beta.41 (a holder kept from before still offers it; the app reads it from there).
      expect(P.offered[system], system).not.toContain(WAYLAND_CAP)
    }
  })

  it('a launch says how its assistant reads a picture, or says nothing', () => {
    expect(P.launch.valid.length).toBeGreaterThanOrEqual(4)
    expect(P.launch.invalid.length).toBeGreaterThanOrEqual(6)
    for (const v of P.launch.valid) {
      const m = JSON.parse(v.json) as Record<string, unknown>
      if ('pictures' in m) expect(PICTURE_READERS as readonly unknown[], v.name).toContain(m.pictures)
      expect(v.expect.pictures, v.name).toBe(m.pictures)
    }
    expect(P.launch.valid.some((v) => !('pictures' in JSON.parse(v.json)))).toBe(true)
    for (const v of P.launch.invalid) {
      const m = JSON.parse(v.json) as Record<string, unknown>
      expect(v.error, v.name).toBe('bad-field')
      expect(PICTURE_READERS as readonly unknown[], v.name).not.toContain(m.pictures)
    }
  })

  it('file.done is the frame the app builds, and the holder refuses every other form', () => {
    const ok = (put: unknown): boolean => typeof put === 'number' && Number.isSafeInteger(put) && put >= 0 && put % 2 === 0
    for (const v of P.done.valid) {
      expect(fileDoneFrame(v.put), v.name).toEqual(JSON.parse(v.json))
      expect(JSON.stringify(fileDoneFrame(v.put)), v.name).toBe(v.json)
      expect(ok(v.put), v.name).toBe(true)
    }
    for (const v of P.done.invalid) {
      expect(v.error, v.name).toBe('bad-field')
      const m = JSON.parse(v.json) as Record<string, unknown>
      const members = (v.json.match(/"put":/g) ?? []).length
      // Each is refused for its put, or for a member it does not take, or given twice.
      expect(!ok(m.put) || Object.keys(m).length !== 2 || members > 1, v.name).toBe(true)
    }
  })

  it('the closed answers carry a closed code, a closed why for no-reader only, and no path', () => {
    const kinds = new Set<string>()
    for (const a of P.answers) {
      const m = JSON.parse(a.json) as Record<string, unknown>
      expect(m.t, a.name).toBe('error')
      expect(m.re, a.name).toBe(a.re)
      expect(PICTURE_ANSWERS as readonly unknown[], a.name).toContain(m.code)
      expect(m.code, a.name).toBe(a.kind)
      if (m.code === 'no-reader') expect(PICTURE_NO_READER_WHYS as readonly unknown[], a.name).toContain(m.why)
      else expect('why' in m, a.name).toBe(false)
      expect(String(m.text), a.name).not.toMatch(/[\\/]/)
      kinds.add(a.kind)
    }
    expect([...kinds].sort()).toEqual([...PICTURE_ANSWERS].sort())
  })
})

// Helper 0.6.0 (ADR-061): the tool events port. The shared vectors
// (helper/fixtures/local.json `hook_listen`) are read here and by
// helper/tests/hook_http.rs: the capability, the request, the reply the app
// reads strictly, and where the ack names it.
describe('session helper protocol: the tool events port (capability hook-http, helper 0.6.0)', () => {
  const P = local.hook_listen as {
    cap: string
    listen: string
    listening: string
    path: string
    header: string
    reply: { re: number; port: number; token: string; json: string }
  }

  it('the capability, the two frames, the path and the header are the helper\'s', () => {
    expect(HOOK_HTTP_CAP).toBe(P.cap)
    expect(HOOK_LISTEN).toBe(P.listen)
    expect(HOOK_LISTENING).toBe(P.listening)
    expect(HOOK_HTTP_PATH).toBe(P.path)
    expect([...HOOK_HTTP_KINDS]).toEqual(P.kinds)
    expect(HOOK_HTTP_TOKEN_HEADER).toBe(P.header)
  })

  it('reads the reply the helper gives: the port and the token', () => {
    expect(readHookListening(JSON.parse(P.reply.json) as Record<string, unknown>)).toEqual({ port: P.reply.port, token: P.reply.token })
    for (const port of [1, 65535]) expect(readHookListening({ t: P.listening, re: 8, port, token: P.reply.token })).toEqual({ port, token: P.reply.token })
  })

  it('refuses any other shape', () => {
    const good = JSON.parse(P.reply.json) as Record<string, unknown>
    const hex = String(good.token)
    const bad: Array<[string, Record<string, unknown>]> = [
      ['another type', { ...good, t: 'hook.listen' }],
      ['no port', { t: good.t, re: good.re, token: hex }],
      ['no token', { t: good.t, re: good.re, port: good.port }],
      ['one member more', { ...good, path: '/event' }],
      ...[0, -1, 65536, 1.5, '49152', null].map((port): [string, Record<string, unknown>] => [`port ${String(port)}`, { ...good, port }]),
      ...[hex.slice(1), `${hex}0`, hex.toUpperCase(), `${hex.slice(0, 63)}g`, `${hex.slice(0, 63)}\n`, '', 7, null].map((token): [string, Record<string, unknown>] => [`token ${JSON.stringify(token)}`, { ...good, token }]),
    ]
    for (const [name, m] of bad) expect(readHookListening(m), name).toBeNull()
  })
})

describe('session helper protocol: the processors a hello names (helper 0.7.1)', () => {
  const line = (cpus: string): string =>
    `AICC-HELLO ${hello.expected_nonce} {"proto":[1],"helper":{"version":"0.7.1"},"os":"linux","arch":"x86_64"${cpus},"caps":["core"],"session":{"sid":"${hello.expected_sid}","state":"new"}}`
  const read = (cpus: string) => parseHelloLine(line(cpus), hello.expected_nonce, hello.expected_sid)

  it('is read where it is said, and absent where an earlier helper says nothing', () => {
    expect(read(',"cpus":16').cpus).toBe(16)
    expect(read(',"cpus":1').cpus).toBe(1)
    expect(read(',"cpus":4096').cpus).toBe(4096)
    expect(read('').cpus).toBeUndefined()
  })

  it('anything but a whole count in range is none, and the hello is read all the same', () => {
    for (const bad of ['0', '-1', '1.5', '4097', '"8"', 'null', '[8]']) {
      const h = read(`,"cpus":${bad}`)
      expect([h.cpus, h.helperVersion, h.state], bad).toEqual([undefined, '0.7.1', 'new'])
    }
  })
})
