/**
 * The terminal the former install's session helper holds across an update (scripts/ci/held-session.mjs, run by
 * windows-install-check.mjs update --held). The helper's own commands (hold, list, bridge) against a holder of the
 * test's own, which reads and writes frames with the APP's codec (src/main/session-helper/protocol.ts), so the script
 * and the app speak one protocol. Nothing of the helper, a terminal or Windows is run.
 */
import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { readFileSync } from 'fs'
import { join, win32 } from 'path'
import { FrameReader, SID_RE, encodeJsonFrame, encodeRawFrame } from '../../../src/main/session-helper/protocol'
import { helperRootDir, versionFolderName } from '../../../src/main/session-helper/install'
import {
  Frames,
  controlFrame,
  endHeld,
  helperRootOf,
  holdTerminal,
  inputFrame,
  readHeld,
} from '../../../scripts/ci/held-session.mjs'

const ENV = { LOCALAPPDATA: 'C:\\Users\\r\\AppData\\Local', SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows', Path: 'C:\\Windows' }
const OLD = 'C:\\old\\AI Code Conductor'
const NEW = 'C:\\new\\AI Code Conductor'
/** How long a local tab's holder waits for the app, read from the app's own source (manager.ts). */
const APP_AWAY = /^export const AGENT_AWAY_SECS = (\d+)$/m.exec(readFileSync(join(__dirname, '../../../src/main/session-helper/manager.ts'), 'utf8').replace(/\r\n/g, '\n'))?.[1]

type Message = Record<string, unknown>
type Holder = {
  sid: string
  nonce: string
  pid: number
  programPid: number | null
  ring: string
}

/** The machine: helpers by path, one holder, processes by pid with their start times. */
function machine(opts: { replay?: (ring: string) => string } = {}) {
  const holders = new Map<string, Holder>()
  const processes = new Map<number, string>()
  const calls: string[] = []
  const launches: Message[] = []
  const stopped: number[] = []
  // What a test turns on after the hold: a terminal that answers nothing typed, a program listed as ended, a holder that
  // stays after its session was ended.
  const fault = { deaf: false, programExited: false, holderStays: false }
  const helpers = new Map<string, string>([
    [win32.join(OLD, 'resources', 'helper', 'aicc-helper.exe'), 'a'.repeat(64)],
    [win32.join(NEW, 'resources', 'helper', 'aicc-helper.exe'), 'b'.repeat(64)],
  ])
  const record = (h: Holder) => ({
    v: 1, session: h.sid, label: 'install-check', pid: h.pid, endpoint: '\\\\.\\pipe\\x', nonce: h.nonce, helper: '0.7.0',
    started: 1, away: Number(APP_AWAY), attached: false, child: h.programPid === null ? 'waiting' : fault.programExited ? 'exited' : 'running', code: null,
  })

  function bridge(exe: string, sid: string) {
    calls.push(`bridge ${exe}`)
    const child = new EventEmitter() as EventEmitter & { stdin: { write: (b: Buffer) => void; end: () => void }; stdout: PassThrough; stderr: PassThrough; kill: () => void }
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    const h = holders.get(sid)!
    const reader = new FrameReader('app_to_helper')
    let attached = false
    const send = (m: Message) => child.stdout.write(encodeJsonFrame(m))
    const output = (s: string) => {
      h.ring += s
      if (attached) child.stdout.write(encodeRawFrame(Buffer.from(s)))
    }
    child.kill = () => child.emit('close', 1)
    child.stdin = {
      end: () => { setImmediate(() => child.emit('close', 0)) },
      write: (bytes: Buffer) => {
        for (const frame of reader.push(bytes)) {
          if (frame.kind === 1) {
            if (fault.deaf) continue
            const typed = frame.bytes.toString('utf8')
            // cmd.exe: the typed line shows as typed; its answer is the line with the caret dropped.
            output(`${typed}\n${typed.replace(/^echo /, '').replace(/\^/g, '').replace(/\r$/, '')}\r\n`)
            continue
          }
          const m = frame.json as Message
          if (m.t === 'hello.ack') continue
          if (m.t === 'term.launch') {
            launches.push(m)
            h.programPid = 900
            processes.set(900, 'program-start')
            send({ t: 'term.launched', re: m.id, pid: 900 })
          } else if (m.t === 'term.attach') {
            attached = true
            send({ t: 'term.attached', re: m.id, from: 0, ring_start: 0, ring_end: h.ring.length, truncated: false, running: true })
            const replay = opts.replay ? opts.replay(h.ring) : h.ring
            if (replay) child.stdout.write(encodeRawFrame(Buffer.from(replay)))
          } else if (m.t === 'term.end') {
            if (!fault.holderStays) {
              processes.delete(h.pid)
              processes.delete(900)
              holders.delete(sid)
            }
            send({ t: 'term.ended', re: m.id })
          }
        }
      },
    }
    setImmediate(() => child.stdout.write(`AICC-HELLO ${h.nonce} ${JSON.stringify({ proto: [1], helper: { version: '0.7.0' }, os: 'windows', arch: 'x64', caps: ['core', 'local'], session: { sid, state: 'live' } })}\n`))
    return child
  }

  const system = {
    version: (exe: string) => { calls.push(`version ${exe}`); return 'aicc-helper 0.7.0\n' },
    sha256: (file: string) => helpers.get(file) ?? [...helpers.values()][0],
    copy: (from: string, to: string) => { calls.push(`copy ${to}`); helpers.set(to, helpers.get(from)!) },
    hold: (exe: string, args: string[]) => {
      calls.push(`${exe} ${args.join(' ')}`)
      const sid = args[args.indexOf('--session') + 1]
      const h: Holder = { sid, nonce: 'c'.repeat(32), pid: 800, programPid: null, ring: '' }
      holders.set(sid, h)
      processes.set(800, 'holder-start')
      return `${JSON.stringify(record(h))}\n`
    },
    list: (exe: string, store: string) => { calls.push(`list ${exe} ${store}`); return JSON.stringify({ v: 1, sessions: [...holders.values()].map(record), removed: 0, skipped: 0 }) },
    bridge: (exe: string, _store: string, sid: string) => bridge(exe, sid),
    processStart: (pid: number) => processes.get(pid) ?? null,
    stopTree: (pid: number) => { stopped.push(pid); processes.delete(pid) },
    folder: () => 'C:\\t\\held',
    // A wait that is to fail ends at once; nothing here waits on a real program.
    stepMs: 250,
    sleep: async () => {},
  }
  return { system, holders, processes, calls, launches, stopped, helpers, fault }
}

const hold = (m: ReturnType<typeof machine>, said: string[] = []) => holdTerminal({ installDir: OLD, env: ENV, log: (l: string) => said.push(l), system: m.system })
const read = (m: ReturnType<typeof machine>, held: unknown, said: string[] = []) => readHeld({ held, installDir: NEW, env: ENV, log: (l: string) => said.push(l), system: m.system })

describe('the frames the check speaks are the app\'s own', () => {
  it('writes frames the app\'s reader reads', () => {
    const r = new FrameReader('app_to_helper')
    const [control, input] = r.push(Buffer.concat([controlFrame({ t: 'term.attach', id: 2, from: 0 }), inputFrame('echo x\r')]))
    expect(control).toMatchObject({ kind: 0, channel: 0, json: { t: 'term.attach', id: 2, from: 0 } })
    expect(input).toMatchObject({ kind: 1, channel: 1 })
    expect((input as { bytes: Buffer }).bytes.toString()).toBe('echo x\r')
  })

  it('reads the app\'s frames, cut anywhere', () => {
    const all = Buffer.concat([encodeJsonFrame({ t: 'term.launched', re: 2, pid: 7 }), encodeRawFrame(Buffer.from('out'))])
    const reader = new Frames()
    const got = [...all].flatMap((byte) => reader.push(Buffer.from([byte])))
    expect(got.map((f: { kind: number; channel: number }) => [f.kind, f.channel])).toEqual([[0, 0], [1, 1]])
    expect(got[0].json).toEqual({ t: 'term.launched', re: 2, pid: 7 })
    expect(got[1].bytes.toString()).toBe('out')
  })
})

describe('where the former app keeps the helper it holds with', () => {
  it('is the installed app\'s own per-user folder', () => {
    expect(helperRootOf(ENV)).toBe(helperRootDir({ platform: 'win32', env: ENV, isPackaged: true }))
    expect(() => helperRootOf({})).toThrow(/LOCALAPPDATA/)
  })

  it('holds from a copy of the old install\'s helper in that folder, named as the app names it, as a local tab is held', async () => {
    expect(APP_AWAY).toBe('1800')
    const m = machine()
    const held = await hold(m)
    const copy = win32.join(helperRootOf(ENV), versionFolderName('0.7.0', 'a'.repeat(64)), 'aicc-helper.exe')
    expect(held.helper.exe).toBe(copy)
    expect(held.sid).toMatch(SID_RE)
    expect(m.calls.find((c) => c.includes(' hold '))).toBe(`${copy} hold --store ${win32.join(helperRootOf(ENV), 'store')} --session ${held.sid} --label install-check --away ${APP_AWAY} --detach`)
  })
})

describe('a terminal held before an update and read back after it', () => {
  it('starts cmd.exe in the holder with each variable once, and reads its answer', async () => {
    const m = machine()
    const held = await hold(m)
    expect(m.launches).toHaveLength(1)
    const launch = m.launches[0]
    expect(launch.argv).toEqual(['C:\\Windows\\System32\\cmd.exe', '/d', '/q', '/k'])
    const names = Object.keys(launch.env as Record<string, string>).map((n) => n.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
    expect(held).toMatchObject({ programPid: 900, programStarted: 'program-start', holderStarted: 'holder-start' })
  })

  it('passes when the new helper lists it, the program is the same process and it answers on the new helper, and then ends it', async () => {
    const m = machine()
    const held = await hold(m)
    const said: string[] = []
    expect(await read(m, held, said)).toEqual([])
    const newCopy = win32.join(helperRootOf(ENV), versionFolderName('0.7.0', 'b'.repeat(64)), 'aicc-helper.exe')
    expect(m.calls).toContain(`list ${newCopy} ${win32.join(helperRootOf(ENV), 'store')}`)
    expect(m.calls).toContain(`bridge ${newCopy}`)
    expect(m.holders.size).toBe(0)
    expect(said.join('\n')).toContain('the same process')
  })

  it('names a session the new helper does not list', async () => {
    const m = machine()
    const held = await hold(m)
    m.holders.clear()
    expect((await read(m, held)).join('\n')).toMatch(/does not list/)
  })

  it('names a program or a holder that is another process, or gone', async () => {
    for (const [pid, start, what] of [[900, 'later', 'program'], [800, null, 'holder']] as const) {
      const m = machine()
      const held = await hold(m)
      if (start === null) m.processes.delete(pid)
      else m.processes.set(pid, start)
      expect((await read(m, held)).join('\n')).toMatch(new RegExp(`the ${what}`))
    }
  })

  it('names a terminal that shows its earlier output and then answers nothing typed into it', async () => {
    const m = machine()
    const held = await hold(m)
    m.fault.deaf = true
    const said: string[] = []
    expect((await read(m, held, said)).join('\n')).toContain('HELD-B-')
    expect(said.join('\n')).not.toContain('the terminal answers')
  })

  it('names a session the new helper lists with its program ended', async () => {
    const m = machine()
    const held = await hold(m)
    m.fault.programExited = true
    expect((await read(m, held)).join('\n')).toContain('lists holder 800 with its program exited')
  })

  it('names a holder that stays after its session was ended', async () => {
    const m = machine()
    const held = await hold(m)
    m.fault.holderStays = true
    expect((await read(m, held)).join('\n')).toContain('the holder (800) did not end')
  })

  it('names a terminal whose earlier output is not there: it is not the one held before', async () => {
    const m = machine({ replay: () => '' })
    const held = await hold(m)
    expect((await read(m, held)).join('\n')).toMatch(/earlier/)
  })

  it('stops what it held, and only while it is still the same process', async () => {
    const m = machine()
    const held = await hold(m)
    endHeld({ held, system: m.system })
    expect(m.stopped).toEqual([800])
    const again = machine()
    const other = await hold(again)
    again.processes.set(800, 'someone-else')
    endHeld({ held: other, system: again.system })
    expect(again.stopped).toEqual([])
  })
})
