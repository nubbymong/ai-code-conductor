// Performance harness (scripts/perf, see README.md, "The parts of a piece"): how many parts one piece of
// terminal output reaches the app's main process in, and how far apart, on the two ways a tab's terminal
// is held: node-pty in the app (2.1.2's way) and the session helper (2.1.3's), each on Windows' own
// console engine and on the bundled one.
//
//   node output-parts.cjs --work <new folder> [--helper <aicc-helper.exe>] [--node-pty <module folder>]
//                         [--seconds 20] [--routes node-pty,helper] [--engines system,bundled]
//                         [--json <file>] [--md <file>]
//
// The program in the terminal is this same file (--write): it writes `rate` pieces a second in the shapes
// of the stand-in CLI's busy chunks (scripts/readme-shots/stage/fake-mode.js chunkKind: 20 status line
// updates, 9 lines of a reply and 1 tool call a second), one write each, records the time of each write on
// the clock every process of this machine shares (process.hrtime), and echoes each key it is sent. The
// readers record the time and size of every part that arrives: node-pty's onData, or each raw frame a
// session holder sends on the terminal channel (one frame for each read the holder makes of its console).
// A part belongs to the last piece written before it arrived. The app hands the terminal frames that one
// read of the holder's link brought on as one output (session-helper/connection.ts), so a part keeps which
// read brought it, and the figures count both: parts, and outputs (the parts of one read as one). On the
// node-pty way each call of onData is one output. How many frames a read brings depends on how busy the
// reader is, and this script is not the app.
//
// Nothing here starts the app or Electron. Every process it starts is hidden, gets data and home folders
// inside --work, and is ended before this exits. It writes only inside --work (and --json, --md), and it
// prints only its table and a few examples as JSON text, never a byte of the terminal as it came.
'use strict'

const fs = require('fs')
const net = require('net')
const path = require('path')
const crypto = require('crypto')
const { spawnSync } = require('child_process')
const M = require(path.join(__dirname, '..', 'readme-shots', 'stage', 'fake-mode.js'))

const nowNs = () => process.hrtime.bigint()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const E = '\x1b['

// ── the program in the terminal ────────────────────────────────────────────
/** The rows of the block the stand-in keeps at the bottom (fake-claude.js BLOCK_ROWS). */
const BLOCK_ROWS = 6
const RULE = '-'.repeat(116)
const workingLine = (i) => `${E}38;2;217;119;87m*${E}0m ${E}38;2;217;119;87mThinking...${E}0m ${E}2m(esc to interrupt . ${i}s . p${String(i).padStart(6, '0')})${E}0m`
const block = (i) => [workingLine(i), '', `${E}2m${RULE}${E}0m`, `> `, `${E}2m${RULE}${E}0m`, `  ${E}2m? for shortcuts . p${String(i).padStart(6, '0')}${E}0m`]

/** Piece `i`, one write: the shapes of fake-claude.js busyChunkText (a status line rewritten in place, or
 *  the bottom block cleared, lines printed above it and the block drawn again). */
function pieceText(i, kind) {
  if (kind === 'spinner') return `${E}${BLOCK_ROWS}A\r${E}2K${workingLine(i)}${E}${BLOCK_ROWS}B\r`
  let above = `${E}38;2;205;214;244m*${E}0m Reading the next file to see how the change fits its callers. (p${i})\n`
  if (kind === 'tool') {
    const rows = []
    for (let k = 1; k <= 12; k++) rows.push(`     ${E}2m${String(k * 10).padStart(4)}  const step${k} = await runStep(${k}, context) // module p${i}${E}0m`)
    above = `${E}32m*${E}0m Read(src/perf/module-${i}.ts)\n  ${rows.join('\n')}\n\n`
  }
  return `${E}${BLOCK_ROWS}A${E}J${above}${block(i).join('\n')}\n`
}

/** The writer: `seconds` of pieces at `rate` a second, then a quiet time in which it only echoes, then its
 *  log (each piece's time and each key's) to `logFile`. */
async function write(logFile, seconds, rate) {
  const log = { pieces: [], keys: [], began: null, ended: null }
  let keys = 0
  try { process.stdin.setRawMode(true) } catch { /* not a terminal */ }
  process.stdin.resume()
  process.stdin.on('data', (d) => {
    for (const ch of String(d)) {
      if (ch !== 'k') continue
      const n = ++keys
      log.keys.push([n, String(nowNs())])
      process.stdout.write(`\x1b7${E}1;1H${E}2K<k${String(n).padStart(4, '0')}>\x1b8`)
    }
  })
  process.stdout.write(`${E}2J${E}H\n\n${block(0).join('\n')}\n`)
  await sleep(1500)
  log.began = String(nowNs())
  const since = Date.now()
  let emitted = 0
  await new Promise((done) => {
    const t = setInterval(() => {
      if (Date.now() - since >= seconds * 1000) { clearInterval(t); done(); return }
      const due = M.chunksDue(Date.now() - since, rate, emitted)
      for (let k = 0; k < due; k++, emitted++) {
        const text = pieceText(emitted, M.chunkKind(emitted))
        log.pieces.push([emitted, String(nowNs()), M.chunkKind(emitted)])
        process.stdout.write(text)
      }
    }, Math.max(5, Math.floor(1000 / rate / 2)))
  })
  log.ended = String(nowNs())
  // Quiet: only echoes now, the reader sends a few more keys.
  await sleep(3000)
  fs.writeFileSync(logFile + '.tmp', JSON.stringify(log))
  fs.renameSync(logFile + '.tmp', logFile)
  await sleep(500)
  process.exit(0)
}

// ── the readers ─────────────────────────────────────────────────────────────
const COLS = 120
const ROWS = 30

/** The environment of every process the probe starts: this one's, with data and home folders of the
 *  probe's own, and no two names that differ only in case (a holder refuses such a launch). */
function ownEnv(work) {
  const home = path.join(work, 'home')
  const set = {
    HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    CCC_E2E_DATA_DIR: path.join(work, 'data'), TEMP: path.join(work, 'temp'), TMP: path.join(work, 'temp'),
  }
  for (const d of new Set(Object.values(set))) fs.mkdirSync(d, { recursive: true })
  const env = {}
  const have = new Set()
  for (const [k, v] of [...Object.entries(set), ...Object.entries(process.env)]) {
    const u = k.toUpperCase()
    if (have.has(u) || typeof v !== 'string' || k.startsWith('=')) continue
    have.add(u)
    env[k] = v
  }
  return env
}

/** What a reader keeps of a part: its time, its bytes and its text (to find an echo and to show an example). */
const part = (chunk) => {
  const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
  return { t: nowNs(), bytes: Buffer.byteLength(text), text }
}

/** Keys sent while pieces flow (about one a second, at a moment of their own) and three more in the quiet
 *  after: `send` types one. Its clock starts at the flow's first piece (`saw` is handed each part; the
 *  program may take seconds to start). Returns when each went; `stop` ends it. */
function keySender(send, seconds) {
  const sent = []
  const timers = []
  let begun = false
  const at = (ms) => timers.push(setTimeout(() => { sent.push({ n: sent.length + 1, t: nowNs() }); send() }, ms))
  const saw = (x) => {
    if (begun || !x.text.includes('p000001')) return
    begun = true
    for (let s = 1; s < seconds - 1; s++) at(s * 1000 + crypto.randomInt(0, 900))
    for (let q = 0; q < 3; q++) at(seconds * 1000 + 600 + q * 500)
  }
  return { sent, saw, stop: () => timers.forEach(clearTimeout) }
}

async function waitFor(what, ms, test) {
  const until = Date.now() + ms
  for (;;) {
    const v = test()
    if (v) return v
    if (Date.now() > until) throw new Error(`${what} did not happen within ${ms} ms`)
    await sleep(50)
  }
}

/** 2.1.2's way: the program on a node-pty terminal in this process. */
async function viaNodePty(o) {
  const pty = require(o.nodePty || 'node-pty')
  const parts = []
  const t = pty.spawn(process.execPath, [__filename, '--write', o.log, '--seconds', String(o.seconds), '--rate', String(o.rate)], {
    name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: o.work, env: ownEnv(o.work),
    useConpty: true, ...(o.engine === 'bundled' ? { useConptyDll: true } : {}),
  })
  let exited = false
  t.onExit(() => { exited = true })
  const keys = keySender(() => t.write('k'), o.seconds)
  t.onData((d) => { const x = part(d); parts.push(x); keys.saw(x) })
  try {
    await waitFor('the program to write its log', (o.seconds + 20) * 1000, () => fs.existsSync(o.log))
    await waitFor('the program to end', 15000, () => exited).catch(() => null)
  } finally {
    keys.stop()
    if (!exited) { try { t.kill() } catch { /* gone */ } }
  }
  return { parts, keys: keys.sent }
}

const KIND_JSON = 0
const KIND_RAW = 1
function frame(kind, channel, payload) {
  const head = Buffer.alloc(9)
  head.writeUInt32BE(5 + payload.length, 0)
  head.writeUInt8(kind, 4)
  head.writeUInt32BE(channel, 5)
  return Buffer.concat([head, payload])
}
const jsonFrame = (v) => frame(KIND_JSON, 0, Buffer.from(JSON.stringify(v)))

/** 2.1.3's way: the program held by a session holder, read over its endpoint as the app reads it. */
async function viaHelper(o) {
  const store = path.join(o.work, 'store')
  const sid = 'parts-' + crypto.randomBytes(8).toString('hex')
  const env = ownEnv(o.work)
  let exe = o.helper
  if (o.engine === 'bundled') {
    // The holder loads the bundled console engine from a `conpty` folder beside itself (helper/src/pty/windows.rs).
    const dir = path.join(o.work, 'helper-bundled')
    fs.mkdirSync(path.join(dir, 'conpty'), { recursive: true })
    exe = path.join(dir, path.basename(o.helper))
    fs.copyFileSync(o.helper, exe)
    const from = path.join(path.dirname(require.resolve(path.join(o.nodePty || 'node-pty', 'package.json'))), 'prebuilds', `win32-${process.arch}`, 'conpty')
    for (const f of ['conpty.dll', 'OpenConsole.exe']) fs.copyFileSync(path.join(from, f), path.join(dir, 'conpty', f))
  }
  const started = spawnSync(exe, ['hold', '--store', store, '--session', sid, '--until-ended', '--detach'], { env, windowsHide: true, encoding: 'utf8', timeout: 30000 })
  if (started.status !== 0) throw new Error(`the holder did not start: ${String(started.stderr || started.error).slice(0, 400)}`)
  const record = JSON.parse(started.stdout.trim().split('\n').pop())
  const parts = []
  const replies = new Map()
  let hello = false
  let exitCode = null
  let buf = Buffer.alloc(0)
  let keys = null
  const sock = net.connect(record.endpoint)
  let reads = 0
  const onData = (chunk) => {
    const read = ++reads
    buf = Buffer.concat([buf, chunk])
    if (!hello) {
      const nl = buf.indexOf(10)
      if (nl < 0) return
      hello = true
      buf = buf.subarray(nl + 1)
    }
    while (buf.length >= 9) {
      const len = buf.readUInt32BE(0)
      if (buf.length < 4 + len) return
      const kind = buf.readUInt8(4)
      const channel = buf.readUInt32BE(5)
      const payload = Buffer.from(buf.subarray(9, 4 + len))
      buf = buf.subarray(4 + len)
      if (kind === KIND_RAW) { if (channel === 1) { const x = { ...part(payload), read }; parts.push(x); if (keys) keys.saw(x) } continue }
      const m = JSON.parse(payload.toString('utf8'))
      if (m.re !== undefined) replies.set(m.re, m)
      if (m.t === 'term.exit') exitCode = m.code === undefined ? -1 : m.code
    }
  }
  let ended = false
  try {
    keys = keySender(() => sock.write(frame(KIND_RAW, 1, Buffer.from('k'))), o.seconds)
    await new Promise((res, rej) => { sock.once('connect', res); sock.once('error', rej) })
    sock.on('data', onData)
    sock.on('error', () => {})
    await waitFor('the hello', 10000, () => hello)
    sock.write(jsonFrame({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] }))
    const launch = {
      t: 'term.launch', id: 2, argv: [process.execPath, __filename, '--write', o.log, '--seconds', String(o.seconds), '--rate', String(o.rate)],
      cwd: o.work, env, cols: COLS, rows: ROWS, ...(o.engine === 'bundled' ? { conpty: 'bundled' } : {}),
    }
    sock.write(jsonFrame(launch))
    const launched = await waitFor('the launch', 20000, () => replies.get(2))
    if (launched.t !== 'term.launched') throw new Error(`the holder refused the launch: ${launched.code} ${launched.text}`)
    sock.write(jsonFrame({ t: 'term.attach', id: 4, from: 0 }))
    await waitFor('the attach', 10000, () => replies.get(4))
    try {
      await waitFor('the program to write its log', (o.seconds + 20) * 1000, () => fs.existsSync(o.log))
      await waitFor('the program to end', 15000, () => exitCode !== null).catch(() => null)
    } finally { keys.stop() }
    sock.write(jsonFrame({ t: 'term.end', id: 6 }))
    await waitFor('the holder to end', 15000, () => replies.get(6)).catch(() => null)
    ended = true
    return { parts, keys: keys.sent }
  } finally {
    if (!ended) { try { sock.write(jsonFrame({ t: 'term.end', id: 8 })) } catch { /* closed */ } }
    sock.end()
    setTimeout(() => sock.destroy(), 500).unref()
  }
}

// ── the figures ─────────────────────────────────────────────────────────────
const ms = (ns) => Number(ns) / 1e6
const sorted = (a) => [...a].sort((x, y) => x - y)
const at = (a, q) => (a.length ? sorted(a)[Math.min(a.length - 1, Math.floor(q * a.length))] : null)
const fix = (v, d = 2) => (v === null || v === undefined ? 'none' : Number(v).toFixed(d))

/** A part that holds a key's echo and no other text: it belongs to no piece. */
const echoOnly = (text) => /<k\d{4}>/.test(text) && text.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[0-9;?]*[@-~]|\x1b[78]|<k\d{4}>|\s/g, '') === ''

/** How far apart, counted: under 1 ms, to 4 ms, to a frame (17 ms), more. */
const buckets = (gaps) => ({ under1: gaps.filter((g) => g < 1).length, under4: gaps.filter((g) => g >= 1 && g < 4).length, under17: gaps.filter((g) => g >= 4 && g < 17).length, over17: gaps.filter((g) => g >= 17).length })

/** The parts of a piece as the outputs the app hands on: the first part of each read of the link (a part
 *  that names no read is an output of its own). */
const outputsOf = (parts) => parts.filter((x, k) => !k || x.read === undefined || x.read !== parts[k - 1].read)

/** One run's figures. The first and last second of the flow are left out. */
function figures(log, got) {
  const began = BigInt(log.began)
  const from = began + 1_000_000_000n
  const to = BigInt(log.ended) - 1_000_000_000n
  const pieces = log.pieces.map(([i, t, kind]) => ({ i, t: BigInt(t), kind, parts: [] }))
  let p = 0
  for (const x of got.parts) {
    if (x.t < pieces[0].t || echoOnly(x.text)) continue
    while (p + 1 < pieces.length && pieces[p + 1].t <= x.t) p++
    pieces[p].parts.push(x)
  }
  const inSpan = pieces.filter((q) => q.t >= from && q.t <= to)
  const parts = inSpan.flatMap((q) => q.parts)
  const gaps = inSpan.flatMap((q) => q.parts.slice(1).map((x, k) => ms(x.t - q.parts[k].t)))
  const outputs = inSpan.map((q) => outputsOf(q.parts))
  const outputGaps = outputs.flatMap((o) => o.slice(1).map((x, k) => ms(x.t - o[k].t)))
  // A read that brought the end of one piece and the start of the next is one output of the two.
  const handedOn = new Set(parts.map((x) => (x.read === undefined ? x : x.read))).size
  const spreads = inSpan.filter((q) => q.parts.length > 1).map((q) => ms(q.parts[q.parts.length - 1].t - q.parts[0].t))
  const first = inSpan.filter((q) => q.parts.length).map((q) => ms(q.parts[0].t - q.t))
  const byKind = {}
  for (const q of inSpan) {
    const k = (byKind[q.kind] = byKind[q.kind] || { pieces: 0, parts: 0 })
    k.pieces++
    k.parts += q.parts.length
  }
  // Echo: from the key's send to the first part that holds its echo.
  const echo = { flowing: [], quiet: [] }
  for (const k of got.keys) {
    const mark = `<k${String(k.n).padStart(4, '0')}>`
    const hit = got.parts.find((x) => x.t >= k.t && x.text.includes(mark))
    if (hit) (k.t < BigInt(log.ended) ? echo.flowing : echo.quiet).push(ms(hit.t - k.t))
  }
  const secs = Number(to - from) / 1e9
  return {
    pieces: inSpan.length,
    parts: parts.length,
    partsAPiece: parts.length / inSpan.length,
    piecesInMoreThanOne: inSpan.filter((q) => q.parts.length > 1).length / inSpan.length,
    partsASecond: parts.length / secs,
    piecesASecond: inSpan.length / secs,
    bytesAPart: at(parts.map((x) => x.bytes), 0.5),
    gapMid: at(gaps, 0.5), gap95: at(gaps, 0.95), gapMax: at(gaps, 1),
    gaps: buckets(gaps),
    outputsAPiece: outputs.reduce((n, o) => n + o.length, 0) / inSpan.length,
    piecesInMoreThanOneOutput: outputs.filter((o) => o.length > 1).length / inSpan.length,
    outputsASecond: handedOn / secs,
    outputGapMid: at(outputGaps, 0.5), outputGap95: at(outputGaps, 0.95),
    outputGaps: buckets(outputGaps),
    spreadMid: at(spreads, 0.5), spread95: at(spreads, 0.95),
    firstMid: at(first, 0.5), first95: at(first, 0.95),
    echoFlowMid: at(echo.flowing, 0.5), echoFlow95: at(echo.flowing, 0.95), echoFlowing: echo.flowing.length,
    echoQuietMid: at(echo.quiet, 0.5), echoQuietMax: at(echo.quiet, 1), echoQuiet: echo.quiet.length,
    keys: got.keys.length,
    byKind,
    examples: inSpan.filter((q) => q.parts.length > 1).sort((a, b) => Number((b.parts[1].t - b.parts[0].t) - (a.parts[1].t - a.parts[0].t))).filter((q, k, all) => k < 2 || k >= all.length - 2).map((q) => ({
      kind: q.kind,
      parts: q.parts.map((x, k) => ({ after: k ? fix(ms(x.t - q.parts[k - 1].t)) : '0', bytes: x.bytes, head: x.text.slice(0, 24), tail: x.text.slice(-24) })),
    })),
  }
}

const COLUMNS = [
  ['route', (r) => r.route],
  ['console engine', (r) => r.engine],
  ['parts a piece', (r) => fix(r.f.partsAPiece)],
  ['pieces in more than one part', (r) => `${fix(r.f.piecesInMoreThanOne * 100, 1)} %`],
  ['parts a second (pieces a second)', (r) => `${fix(r.f.partsASecond, 1)} (${fix(r.f.piecesASecond, 1)})`],
  ['between parts of a piece, middle / 95th (ms)', (r) => `${fix(r.f.gapMid)} / ${fix(r.f.gap95)}`],
  ['gaps under 1 / 4 / 17 ms, and more', (r) => `${r.f.gaps.under1} / ${r.f.gaps.under4} / ${r.f.gaps.under17} / ${r.f.gaps.over17}`],
  ['outputs a piece (frames of one read as one)', (r) => fix(r.f.outputsAPiece)],
  ['pieces in more than one output', (r) => `${fix(r.f.piecesInMoreThanOneOutput * 100, 1)} %`],
  ['outputs a second', (r) => fix(r.f.outputsASecond, 1)],
  ['between outputs of a piece, middle / 95th (ms)', (r) => `${fix(r.f.outputGapMid)} / ${fix(r.f.outputGap95)}`],
  ['output gaps under 1 / 4 / 17 ms, and more', (r) => `${r.f.outputGaps.under1} / ${r.f.outputGaps.under4} / ${r.f.outputGaps.under17} / ${r.f.outputGaps.over17}`],
  ['write to first part, middle / 95th (ms)', (r) => `${fix(r.f.firstMid)} / ${fix(r.f.first95)}`],
  ['key to echo while flowing, middle / 95th (ms)', (r) => `${fix(r.f.echoFlowMid)} / ${fix(r.f.echoFlow95)} (${r.f.echoFlowing})`],
  ['key to echo when quiet, middle / most (ms)', (r) => `${fix(r.f.echoQuietMid)} / ${fix(r.f.echoQuietMax)} (${r.f.echoQuiet})`],
]

function table(rows, about) {
  const head = `| ${COLUMNS.map((c) => c[0]).join(' | ')} |\n|${COLUMNS.map(() => ' --- ').join('|')}|`
  return `${about}\n\n${head}\n${rows.map((r) => `| ${COLUMNS.map((c) => (r.error ? (c[0] === 'route' ? r.route : c[0] === 'console engine' ? r.engine : 'failed') : c[1](r))).join(' | ')} |`).join('\n')}\n`
}

async function run(argv) {
  const opt = (name, d) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : d }
  const work = opt('--work', null)
  if (!work) throw new Error('--work <new folder> is needed')
  if (fs.existsSync(work) && fs.readdirSync(work).length) throw new Error(`--work ${work} is not empty`)
  fs.mkdirSync(work, { recursive: true })
  const seconds = Number(opt('--seconds', '20'))
  const rate = Number(opt('--rate', '30'))
  if (!(seconds >= 4 && seconds <= 120) || !(rate >= 1 && rate <= 240)) throw new Error('--seconds is 4 to 120 and --rate 1 to 240')
  const helper = opt('--helper', null)
  const nodePty = opt('--node-pty', null)
  const routes = opt('--routes', helper ? 'node-pty,helper' : 'node-pty').split(',')
  const engines = opt('--engines', 'system,bundled').split(',')
  const rows = []
  for (const route of routes) {
    for (const engine of engines) {
      const dir = path.join(path.resolve(work), `${route}-${engine}`)
      fs.mkdirSync(dir, { recursive: true })
      const o = { work: dir, log: path.join(dir, 'writer.json'), seconds, rate, engine, helper: helper && path.resolve(helper), nodePty: nodePty && path.resolve(nodePty) }
      try {
        const got = route === 'helper' ? await viaHelper(o) : await viaNodePty(o)
        rows.push({ route, engine, f: figures(JSON.parse(fs.readFileSync(o.log, 'utf8')), got) })
      } catch (e) {
        rows.push({ route, engine, error: e.message })
      }
    }
  }
  const about = `The parts one piece of output arrives in: ${rate} pieces a second for ${seconds} s, ${process.platform} ${require('os').release()}, ${COLS}x${ROWS}.`
  const md = table(rows, about)
  console.log(md)
  for (const r of rows) {
    if (r.error) { console.log(`${r.route} ${r.engine}: ${r.error}`); continue }
    console.log(`${r.route} ${r.engine}: parts a piece by kind ${JSON.stringify(r.f.byKind)}; bytes a part (middle) ${r.f.bytesAPart}; keys ${r.f.keys}`)
    console.log(`${r.route} ${r.engine}: examples ${JSON.stringify(r.f.examples)}`)
  }
  if (opt('--md', null)) fs.writeFileSync(opt('--md', null), md)
  if (opt('--json', null)) fs.writeFileSync(opt('--json', null), JSON.stringify(rows, null, 2))
  return rows.some((r) => r.error) ? 1 : 0
}

module.exports = { figures, pieceText, table }

if (require.main === module) {
  const argv = process.argv.slice(2)
  if (argv[0] === '--write') {
    const i = argv.indexOf('--seconds')
    const j = argv.indexOf('--rate')
    write(argv[1], Number(argv[i + 1]), Number(argv[j + 1])).catch(() => process.exit(1))
  } else {
    run(argv).then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(2) })
  }
}
