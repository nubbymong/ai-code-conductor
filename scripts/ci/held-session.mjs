// A terminal the former install's session helper holds across an update, read back with the new install's helper
// (scripts/ci/windows-install-check.mjs update --held).
//
// The update to the new name must not end what a person has running. The check uses the helper's own commands
// (docs/remote/helper-protocol.md section 15): each build's helper is copied to the per-user folder the app runs its holders
// from, the former one starts a holder as the app starts a local tab's (`hold --away 1800 --detach`), cmd.exe is launched
// in it over one `bridge` connection and typed into, and the connection is left. After the update the NEW helper lists the
// holder, the holder and its program are the same processes (by id and creation time), a `bridge` of the new helper shows
// the terminal's earlier output and the terminal answers again, and the session is ended.
//
// The app itself is not driven. On this computer it connects to a holder's endpoint itself, where this check goes through
// `bridge`, and that it takes the terminal back into a tab is not shown here.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, win32 } from 'node:path'

const HELPER_EXE = 'aicc-helper.exe'
/** The longest one step of a connection may take. A holder closes a connection with no frame from the app for 60 s. */
const STEP_MS = 45_000
/** How long the holder waits for an app once none is attached, in seconds: what the app gives a local tab's holder
 *  (src/main/session-helper/manager.ts AGENT_AWAY_SECS). */
const AWAY_S = 1800

// ── the frames (protocol section 6): 4 bytes of length of the rest, 1 kind, 4 bytes of channel, the payload ──

function frame(kind, channel, payload) {
  const head = Buffer.alloc(9)
  head.writeUInt32BE(5 + payload.length, 0)
  head[4] = kind
  head.writeUInt32BE(channel, 5)
  return Buffer.concat([head, payload])
}

/** A control message: JSON on channel 0. */
export const controlFrame = (value) => frame(0, 0, Buffer.from(JSON.stringify(value), 'utf8'))
/** Typed input: raw bytes on the terminal's channel, 1. */
export const inputFrame = (text) => frame(1, 1, Buffer.from(text, 'utf8'))

/** Reads the holder's frames from a stream, cut anywhere. */
export class Frames {
  buf = Buffer.alloc(0)

  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk])
    const out = []
    while (this.buf.length >= 9) {
      const length = this.buf.readUInt32BE(0)
      if (length < 5 || length > 5 + 1024 * 1024) throw new Error(`a frame length of ${length} is out of range`)
      if (this.buf.length < 4 + length) break
      const kind = this.buf[4]
      const channel = this.buf.readUInt32BE(5)
      const payload = Buffer.from(this.buf.subarray(9, 4 + length))
      this.buf = this.buf.subarray(4 + length)
      out.push(kind === 0 ? { kind, channel, json: JSON.parse(payload.toString('utf8')) } : { kind, channel, bytes: payload })
    }
    return out
  }
}

/** The terminal's text without the console's escape sequences. */
// eslint-disable-next-line no-control-regex
const plain = (s) => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-_]/g, '')

/**
 * One connection to the holder `record` names, through a `bridge` process (`child`): the hello is read and checked, then
 * requests are answered by their id and what the terminal prints is collected.
 */
export function openLink(child, record, timeoutMs = STEP_MS) {
  const reader = new Frames()
  const replies = new Map()
  const waiting = new Set()
  let head = Buffer.alloc(0)
  let hello = null
  let text = ''
  let said = ''
  let ended = null
  let nextId = 2
  const wake = () => { for (const check of [...waiting]) check() }
  child.stderr.on('data', (c) => { said += c })
  child.stdout.on('data', (chunk) => {
    try {
      if (!hello) {
        head = Buffer.concat([head, chunk])
        const at = head.indexOf(10)
        if (at < 0) return
        const [prefix, nonce, ...json] = head.subarray(0, at).toString('utf8').split(' ')
        const value = JSON.parse(json.join(' '))
        if (prefix !== 'AICC-HELLO' || nonce !== record.nonce || value?.session?.sid !== record.session) throw new Error('the hello is not the one of this session')
        hello = value
        chunk = head.subarray(at + 1)
      }
      for (const f of reader.push(chunk)) {
        if (f.kind === 1 && f.channel === 1) text += f.bytes.toString('utf8')
        else if (f.kind === 0 && typeof f.json?.re === 'number') replies.set(f.json.re, f.json)
      }
    } catch (err) {
      said += ` ${err.message}`
      ended = 'an answer that does not read'
    }
    wake()
  })
  // 'close', not 'exit': the bridge's last bytes are still being read when it exits.
  child.on('close', (code) => { ended = ended ?? String(code ?? 'a signal'); wake() })

  const until = (what, read) => new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); waiting.delete(check) }
    const check = () => {
      const got = read()
      if (got !== undefined) { done(); resolve(got) } else if (ended !== null) { done(); reject(new Error(`the bridge ended (${ended}) before ${what}: ${said.trim()}`)) }
    }
    const timer = setTimeout(() => { done(); reject(new Error(`no ${what} within ${timeoutMs / 1000} s; the terminal showed ${JSON.stringify(plain(text).slice(-300))}`)) }, timeoutMs)
    waiting.add(check)
    check()
  })

  return {
    /** Read the hello and answer it as the app does for a terminal. */
    async open() {
      await until('the hello', () => hello ?? undefined)
      child.stdin.write(controlFrame({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] }))
    },
    async request(t, fields = {}) {
      const id = nextId
      nextId += 2
      child.stdin.write(controlFrame({ t, id, ...fields }))
      const reply = await until(`an answer to ${t}`, () => replies.get(id))
      if (reply.t === 'error') throw new Error(`${t} was refused: ${reply.code} ${reply.message ?? ''}`.trim())
      return reply
    },
    type: (line) => { child.stdin.write(inputFrame(line)) },
    shows: (want) => until(`"${want}" in the terminal`, () => (plain(text).includes(want) ? true : undefined)),
    /** Leave the connection: the holder keeps the session. */
    async close() {
      child.stdin.end()
      try { await until('the bridge to end', () => (ended !== null ? true : undefined)) } catch { child.kill() }
    },
  }
}

/** The app's own per-user folder for the helper copies its holders run from (src/main/session-helper/install.ts helperRootDir). */
export function helperRootOf(env) {
  const local = env.LOCALAPPDATA
  if (typeof local !== 'string' || !win32.isAbsolute(local)) throw new Error(`LOCALAPPDATA is not set to a full path (${JSON.stringify(local ?? null)})`)
  return win32.join(local, 'AI Code Conductor', 'helper')
}

/** A copy of an install's helper in that folder, in a folder named as the app names it (version and the first 12 of its SHA-256). */
function placeHelper(installDir, root, env, system) {
  const source = win32.join(installDir, 'resources', 'helper', HELPER_EXE)
  const said = system.version(source, env)
  const version = /^aicc-helper (\S+)\s*$/.exec(said)?.[1]
  if (!version) throw new Error(`${source} does not say its version: ${JSON.stringify(said)}`)
  const sha256 = system.sha256(source)
  const exe = win32.join(root, `${version}-${sha256.slice(0, 12)}`, HELPER_EXE)
  system.copy(source, exe)
  return { exe, version, sha256 }
}

/** The environment of the program in the terminal: each name once, as Windows reads names without case. */
function programEnv(env) {
  const out = new Map()
  for (const [name, value] of Object.entries(env)) if (typeof value === 'string' && !name.includes('=') && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), [name, value])
  return Object.fromEntries(out.values())
}

/** Type a line into the terminal and wait for cmd.exe's answer: the caret is dropped from it, so it is not the typed line. */
async function answers(link, word) {
  link.type(`echo HELD-^${word}\r`)
  await link.shows(`HELD-${word}`)
}

/**
 * Start a holder with the helper of the install in `installDir`, launch cmd.exe in it, hear it answer and leave it running.
 * What is returned is what readHeld compares after the update; endHeld stops it.
 */
export async function holdTerminal({ installDir, env, log, system = SYSTEM }) {
  const root = helperRootOf(env)
  const helper = placeHelper(installDir, root, env, system)
  const store = win32.join(root, 'store')
  const sid = `installcheck-${randomBytes(6).toString('hex')}`
  const record = JSON.parse(system.hold(helper.exe, ['hold', '--store', store, '--session', sid, '--label', 'install-check', '--away', String(AWAY_S), '--detach'], env).trim().split(/\r?\n/)[0])
  const held = { sid, store, record, helper, word: `A-${randomBytes(4).toString('hex')}`, programPid: null, holderStarted: system.processStart(record.pid), programStarted: null }
  try {
    const link = openLink(system.bridge(helper.exe, store, sid, env), record, system.stepMs)
    await link.open()
    const launched = await link.request('term.launch', { argv: [win32.join(env.SystemRoot, 'System32', 'cmd.exe'), '/d', '/q', '/k'], cwd: system.folder(), env: programEnv(env), cols: 100, rows: 30 })
    held.programPid = launched.pid
    await link.request('term.attach', { from: 0 })
    await answers(link, held.word)
    held.programStarted = system.processStart(launched.pid)
    await link.close()
  } catch (err) {
    endHeld({ held, system })
    throw err
  }
  if (!held.holderStarted || !held.programStarted) {
    endHeld({ held, system })
    throw new Error(`the holder (${record.pid}) or its program (${held.programPid}) was not running once it had answered`)
  }
  log(`held: the former install's helper ${helper.version} (${helper.sha256.slice(0, 12)}) holds ${sid}: holder ${record.pid}, cmd.exe ${held.programPid}; it answered`)
  return held
}

/** After the update: what is wrong with the terminal held before it, read with the helper of the install in `installDir`. */
export async function readHeld({ held, installDir, env, log, system = SYSTEM }) {
  const problems = []
  const root = helperRootOf(env)
  const helper = placeHelper(installDir, root, env, system)
  log(`held: after the update, with the new install's helper ${helper.version} (${helper.sha256.slice(0, 12)}${helper.sha256 === held.helper.sha256 ? ', the same file as the former one' : ''})`)
  const listing = JSON.parse(system.list(helper.exe, held.store, env))
  const entry = listing.sessions.find((s) => s.session === held.sid)
  if (!entry) return [`held: the new helper does not list the session ${held.sid} (it lists ${listing.sessions.length}, removed ${listing.removed})`]
  if (entry.pid !== held.record.pid || entry.child !== 'running') problems.push(`held: the new helper lists holder ${entry.pid} with its program ${entry.child}, not holder ${held.record.pid} with its program running`)
  for (const [what, pid, started] of [['holder', held.record.pid, held.holderStarted], ['program', held.programPid, held.programStarted]]) {
    const now = system.processStart(pid)
    if (now !== started) problems.push(`held: the ${what} (process ${pid}) is ${now === null ? 'gone' : 'another process'} after the update`)
  }
  if (problems.length > 0) return problems
  log(`held: listed; holder ${held.record.pid} and cmd.exe ${held.programPid} are the same process as before the update`)
  try {
    const link = openLink(system.bridge(helper.exe, held.store, held.sid, env), entry, system.stepMs)
    await link.open()
    await link.request('term.attach', { from: 0 })
    try {
      await link.shows(`HELD-${held.word}`)
    } catch (err) {
      return [`held: the terminal does not show its earlier output: ${err.message}`]
    }
    await answers(link, `B-${randomBytes(4).toString('hex')}`)
    log('held: attached with the new helper: the line from before the update is shown again, and the terminal answers')
    await link.request('term.end')
    await link.close()
    for (let i = 0; i < 30 && system.processStart(held.record.pid) === held.holderStarted; i += 1) await system.sleep(500)
    if (system.processStart(held.record.pid) === held.holderStarted) problems.push(`held: the holder (${held.record.pid}) did not end when the session was ended`)
    else log('held: ended; the holder is gone')
  } catch (err) {
    problems.push(`held: ${err.message}`)
  }
  return problems
}

/** Stop the holder and its program, only while the holder is still the process this check started. */
export function endHeld({ held, system = SYSTEM }) {
  if (held?.holderStarted && system.processStart(held.record.pid) === held.holderStarted) system.stopTree(held.record.pid)
}

const run = (exe, args, env, timeout = 60_000) => execFileSync(exe, args, { encoding: 'utf8', timeout, windowsHide: true, env })

/** The machine as this check finds it. */
export const SYSTEM = Object.freeze({
  stepMs: STEP_MS,
  version: (exe, env) => run(exe, ['version'], env, 30_000),
  sha256: (file) => createHash('sha256').update(readFileSync(file)).digest('hex'),
  copy: (from, to) => {
    mkdirSync(dirname(to), { recursive: true })
    if (!existsSync(to)) copyFileSync(from, to)
  },
  hold: (exe, args, env) => run(exe, args, env),
  list: (exe, store, env) => run(exe, ['list', '--store', store], env),
  bridge: (exe, store, sid, env) => spawn(exe, ['bridge', '--store', store, '--session', sid], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env }),
  /** When the process started, or null when there is none of that id: the same id with another time is another process. */
  processStart: (pid) => {
    if (!Number.isInteger(pid)) return null
    const ps = `Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | ForEach-Object { $_.CreationDate.ToUniversalTime().ToString('o') }`
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], process.env).trim() || null
  },
  stopTree: (pid) => { spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) },
  folder: () => mkdtempSync(join(tmpdir(), 'aicc-held-')),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
})
