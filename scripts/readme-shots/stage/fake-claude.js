// fake-claude.js — a stand-in for the Claude Code CLI, for the screenshot VM ONLY.
//
// The app launches `claude` inside each session's PTY; on the VM this file is
// what `claude.cmd` runs. It draws a Claude-Code-looking transcript from the
// scripted scenario in content.js (chosen by the --resume uuid the app passes),
// then sits on a spinner so the terminal has motion in the animated capture,
// and it keeps the session's CCC status file fresh so the sidebar card, the
// status strip and the multi-account footer show live-looking numbers.
//
// Nothing here talks to any network. Every word it prints is from content.js.

'use strict'

const fs = require('fs')
const path = require('path')
const C = require(path.join(__dirname, 'content.js'))

// ── args the app passes (all optional here) ────────────────────────────────
const argv = process.argv.slice(2)
const argAfter = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }

// Non-interactive probes the app may run (cli:version, /doctor). Answer and exit
// so they never hang on the TUI. A plausible recent CC version keeps any gate happy.
// 2.1.1 launches only a Claude at or above its managed-launch minimum
// (CLAUDE_MIN_MANAGED_CLI_VERSION, 2.1.278), so the version is above it.
if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.290 (Claude Code)\n'); process.exit(0) }
// The Accounts panel asks each profile home (USERPROFILE) who is signed in:
// the account in that home's .claude.json (seed.js seedAccounts).
if (argv[0] === 'auth' && argv[1] === 'status') {
  let a = null
  try { a = JSON.parse(fs.readFileSync(path.join(process.env.USERPROFILE || process.env.HOME || '', '.claude.json'), 'utf8')).oauthAccount } catch { a = null }
  if (!a || typeof a.emailAddress !== 'string') { process.stdout.write(JSON.stringify({ loggedIn: false }) + '\n'); process.exit(1) }
  process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: a.emailAddress, orgName: a.organizationName, subscriptionType: 'max' }) + '\n')
  process.exit(0)
}
if (argv[0] === 'mcp' || argv.includes('--help') || argv.includes('-h')) { process.stdout.write('Claude Code\n'); process.exit(0) }
// Headless one-shot (`claude -p "…"`): print nothing useful, just exit cleanly.
if (argv.includes('-p') || argv.includes('--print')) { process.stdout.write('{}\n'); process.exit(0) }

const resumeUuid = argAfter('--resume')

// The staging's home (where seed.js wrote the transcripts) and its status
// folder, from the file seed.js wrote beside this one. No default: without it
// no status file is written, never one into a real install's resources.
const STAGE = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'fake-stage.json'), 'utf8')) } catch { return {} } })()
// The Feature Guide recordings (scripts/guide-walks) need a CLI that can be
// typed into and that reports its state: fake-guide.js, and nothing below.
if (STAGE.mode === 'guide') require(path.join(__dirname, 'fake-guide.js')).run({ argv, STAGE })
else standIn()

// The README stand-in, to the end of the file. Not indented: the lines are as
// they were, and a `return` outside a function does not parse for every reader.
function standIn() {
// The performance harness's copies of the seeded sessions (scripts/perf/
// gen-sessions.cjs) resume conversations content.js does not know: `copies`
// maps each to the seeded conversation it was made from, so a copy draws that
// one's scenario and status, while its status names its own transcript.
const COPIES = STAGE.copies && typeof STAGE.copies === 'object' ? STAGE.copies : {}
const isCopy = !!(resumeUuid && typeof COPIES[resumeUuid] === 'string')
const templateUuid = isCopy ? COPIES[resumeUuid] : resumeUuid

const session = C.SESSIONS.find((s) => s.resumeUuid && s.resumeUuid === templateUuid) || C.SESSIONS.find((s) => s.scenario === 'promo')
const scenario = C.SCENARIOS[session.scenario]
const account = C.ACCOUNTS.find((a) => a.key === session.accountKey)
const HOME = typeof STAGE.home === 'string' ? STAGE.home : ''
const STATUS_DIR = process.env.CCC_FAKE_STATUS_DIR || (typeof STAGE.statusDir === 'string' ? STAGE.statusDir : '')
const CCC_SESSION = process.env.CLAUDE_MULTI_SESSION_ID || null

// The performance harness (scripts/perf/gen-sessions.cjs) sets `mode` in the
// same file. idle: the conversation is drawn, then the CLI sits at its prompt
// (no working line) and writes its status file every 30 s. busy: the spinner
// is redrawn every 120 ms and the status file written every 2 s. A harness
// CLI looks at the file every 2 s (fake-mode.js reads it again only when it
// changed), so a run can switch the mode while the app runs. With no mode in
// the file (a plain staging run) none of this runs: the CLI is busy for good,
// exactly as it always was.
// fill (the beta.33 probes): the CLI prints its fill lines once on entering
// the mode (fake-mode.js fillLine, 10,000 unless `load` says otherwise), then
// rests at its prompt as idle does. `load` in the same file turns the load
// knobs on (fake-mode.js loadKnobs; read once, at the start): with none, a
// harness CLI runs as it did before them.
const HARNESS = STAGE.mode === 'idle' || STAGE.mode === 'busy' || STAGE.mode === 'fill' || STAGE.mode === 'busy-nohooks'
const M = HARNESS ? require(path.join(__dirname, 'fake-mode.js')) : null
const readMode = HARNESS ? M.modeReader(path.join(__dirname, 'fake-stage.json'), STAGE.mode) : () => 'busy'
// busy-nohooks is busy with its hook events held (a hooks off window of a hooks off/on pair): the CLI is in the busy mode in every
// other respect.
let hooksHeld = STAGE.mode === 'busy-nohooks'
let mode = HARNESS ? (hooksHeld ? 'busy' : STAGE.mode) : 'busy'
const LOAD = HARNESS && STAGE.load ? M.loadKnobs(STAGE.load) : null
// The hooks knob (OPT40 PR 1) sends hook events as the settings file the app passed (--settings) says: an http hook or the helper's hook command.
const SETTINGS_FILE = argAfter('--settings')

// ── terminal geometry + palette ────────────────────────────────────────────
const cols = Math.max(60, Math.min(process.stdout.columns || 120, 160))
const WRAP = cols - 2
const ESC = '\x1b['
const RESET = `${ESC}0m`, DIM = `${ESC}2m`, BOLD = `${ESC}1m`
const rgb = (r, g, b) => `${ESC}38;2;${r};${g};${b}m`
const bg = (r, g, b) => `${ESC}48;2;${r};${g};${b}m`
const ORANGE = rgb(217, 119, 87)     // Claude's accent
const GREEN = rgb(166, 227, 161)
const RED = rgb(243, 139, 168)
const YELLOW = rgb(249, 226, 175)
const GREY = rgb(127, 132, 156)
const TEXT = rgb(205, 214, 244)
const USER_BG = bg(49, 50, 68)
const ADD_BG = bg(35, 62, 47)
const DEL_BG = bg(74, 40, 52)

const out = (s) => process.stdout.write(s)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function wrap(text, width, indent) {
  const pad = ' '.repeat(indent)
  const lines = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      if ((line + ' ' + word).trim().length > width - indent && line) { lines.push(pad + line); line = word } else line = line ? line + ' ' + word : word
    }
    lines.push(pad + line)
  }
  return lines
}

// ── pieces of the Claude Code look ─────────────────────────────────────────
function header() {
  out(`${ESC}2J${ESC}H`) // clear screen, home
  const w = Math.min(cols - 2, 76)
  const inner = w - 2
  const line = (s) => `${DIM}│${RESET} ${s}${' '.repeat(Math.max(0, inner - 1 - visibleLen(s)))}${DIM}│${RESET}\n`
  const model = session.status ? session.status.model : 'Fable 5'
  out(`${DIM}╭${'─'.repeat(inner)}╮${RESET}\n`)
  out(line(`${ORANGE}✻${RESET} ${BOLD}Welcome back!${RESET}`))
  out(line(''))
  out(line(`  ${TEXT}${model}${RESET} ${DIM}·${RESET} ${TEXT}effort ${session.effort}${RESET} ${DIM}·${RESET} ${TEXT}Claude Max${RESET}`))
  out(line(`  ${DIM}${scenario.cwd}${RESET}`))
  out(line(`  ${DIM}Resuming "${scenario.title}"${RESET}`))
  out(`${DIM}╰${'─'.repeat(inner)}╯${RESET}\n\n`)
}
function visibleLen(s) { return s.replace(/\x1b\[[0-9;]*m/g, '').length }

function userLine(text) {
  const lines = wrap(text, WRAP - 2, 0)
  out('\n')
  lines.forEach((l, i) => {
    const body = (i === 0 ? '> ' : '  ') + l
    out(`${USER_BG}${TEXT}${body}${' '.repeat(Math.max(0, WRAP - body.length))}${RESET}\n`)
  })
  out('\n')
}

async function assistantText(text) {
  const lines = wrap(text, WRAP, 2)
  out(`${TEXT}●${RESET} `)
  let first = true
  for (const l of lines) {
    const words = (first ? l.trimStart() : l).split(' ')
    for (let i = 0; i < words.length; i++) {
      out(`${TEXT}${words[i]}${i < words.length - 1 ? ' ' : ''}${RESET}`)
      await sleep(9)
    }
    out('\n')
    first = false
  }
  out('\n')
}

function toolLabel(name, input) {
  switch (name) {
    case 'Bash': return `Bash(${input.command})`
    case 'Grep': return `Grep(pattern: "${input.pattern}"${input.path ? `, path: "${input.path}"` : ''})`
    case 'Glob': return `Glob(pattern: "${input.pattern}")`
    default: return `${name}(${input.file_path || ''})`
  }
}

async function toolCall(t) {
  out(`${GREEN}●${RESET} ${TEXT}${toolLabel(t.tool, t.input)}${RESET}\n`)
  await sleep(220)
  const res = t.result || []
  res.forEach((r, i) => {
    out(i === 0 ? `  ${DIM}⎿  ${r}${RESET}\n` : `     ${DIM}${r}${RESET}\n`)
  })
  if (t.diff) {
    for (const row of t.diff) {
      if (row[0] === 'gap') { out(`       ${DIM}…${RESET}\n`); continue }
      const [kind, no, text] = row
      const num = String(no).padStart(4)
      if (kind === 'ctx') out(`       ${DIM}${num}${RESET}    ${TEXT}${text}${RESET}\n`)
      if (kind === 'add') out(`       ${DIM}${num}${RESET} ${ADD_BG}${GREEN}+${RESET}${ADD_BG}  ${text}${' '.repeat(Math.max(0, WRAP - 14 - text.length))}${RESET}\n`)
      if (kind === 'del') out(`       ${DIM}${num}${RESET} ${DEL_BG}${RED}-${RESET}${DEL_BG}  ${text}${' '.repeat(Math.max(0, WRAP - 14 - text.length))}${RESET}\n`)
    }
  }
  out('\n')
  await sleep(160)
}

function doneLine(dur) {
  out(`${ORANGE}✻${RESET} ${DIM}Baked for ${dur}${RESET}\n`)
}

// The bottom of the screen: the working line (spinner, "esc to interrupt"), or
// a blank line where it stands while the CLI rests at its prompt, then the
// prompt box and the hint. Redrawn in place every tick.
const GLYPHS = ['✻', '✢', '✳', '✶', '✽', '✻']
let spinnerDrawn = false
function workingLine(word, tick, seconds, tokens) {
  const g = GLYPHS[tick % GLYPHS.length]
  const tok = tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens)
  return `${ORANGE}${g}${RESET} ${TEXT}${word}…${RESET} ${DIM}(${seconds}s · ↑ ${tok} tokens · esc to interrupt)${RESET}`
}
function blockLines(word, tick, seconds, tokens, working) {
  const rule = `${DIM}${'─'.repeat(WRAP)}${RESET}`
  return [
    working ? workingLine(word, tick, seconds, tokens) : '',
    '',
    rule,
    `${TEXT}>${RESET} `,
    rule,
    `  ${YELLOW}⏵⏵ accept edits on${RESET} ${DIM}(shift+tab to cycle)${RESET}`,
  ]
}
const BLOCK_ROWS = 6
function spinnerBlock(word, tick, seconds, tokens, working = true) {
  const lines = blockLines(word, tick, seconds, tokens, working)
  if (spinnerDrawn) out(`${ESC}${lines.length}A${ESC}J`)
  out(lines.join('\n') + '\n')
  spinnerDrawn = true
}

// The load knobs' output (fake-mode.js chunkKind): each busy chunk is ONE
// write, as a CLI's frame reaches its terminal in one piece. A spinner chunk
// rewrites the working line in place; a text or tool chunk clears the bottom
// block, prints the reply line or the tool call above it and draws the block
// again under it (Claude Code's screen keeps its prompt at the bottom).
const REPLY = ['Reading the next file to see how the change fits its callers.', 'Checking the tests that cover this path before touching it.', 'The helper already handles the empty case, so the guard can go.', 'Running the focused suite again to confirm the fix holds.']
function busyChunkText(i, kind, word, tick, seconds, tokens) {
  if (kind === 'spinner') return `${ESC}${BLOCK_ROWS}A\r${ESC}2K${workingLine(word, tick, seconds, tokens)}${ESC}${BLOCK_ROWS}B\r`
  let above
  if (kind === 'tool') {
    const n = String(i).padStart(5, '0')
    const rows = []
    for (let k = 1; k <= 12; k++) rows.push(`     ${DIM}${String(k * 10).padStart(4)}  const step${k} = await runStep(${k}, context) // module ${n}${RESET}`)
    above = `${GREEN}●${RESET} ${TEXT}Read(src/perf/module-${n}.ts)${RESET}\n  ${DIM}⎿  Read 120 lines${RESET}\n${rows.join('\n')}\n\n`
  } else {
    above = `${TEXT}●${RESET} ${TEXT}${REPLY[Math.floor(i / 3) % REPLY.length]} (${i})${RESET}\n`
  }
  return `${ESC}${BLOCK_ROWS}A${ESC}J${above}${blockLines(word, tick, seconds, tokens, true).join('\n')}\n`
}

// fill: the fill lines, LINES_PER_WRITE to a write, in place of the bottom
// block (drawn again, resting, after them).
const LINES_PER_WRITE = 500
function fillScreen(lines) {
  if (spinnerDrawn) { out(`${ESC}${BLOCK_ROWS}A${ESC}J`); spinnerDrawn = false }
  for (let i = 1; i <= lines; i += LINES_PER_WRITE) {
    let s = ''
    for (let k = i; k <= Math.min(lines, i + LINES_PER_WRITE - 1); k++) s += M.fillLine(k) + '\n'
    out(s)
  }
}

// ── status file ────────────────────────────────────────────────────────────
const t0 = Date.now()
// With the status knob on, the figures move on every write, as Claude Code's
// own do (its duration is in ms): the duration from the exact time, the
// output tokens never the same twice running.
const FINE_STATUS = !!(LOAD && LOAD.statusPerSec > 0)
let lastOutputTokens = -1
let lastDurationMs = -1
function writeStatus() {
  if (!CCC_SESSION || !session.status || !STATUS_DIR) return
  try {
    const elapsedMs = Date.now() - t0
    const seconds = FINE_STATUS ? elapsedMs / 1000 : Math.round(elapsedMs / 1000)
    const data = C.statusFor(session, Date.now(), HOME, { seconds, ctxPlus: Math.floor(seconds / 45) })
    if (FINE_STATUS) {
      data.totalDurationMs = Math.max(lastDurationMs + 1, Math.round(data.totalDurationMs))
      data.outputTokens = Math.max(lastOutputTokens + 1, data.outputTokens)
      lastDurationMs = data.totalDurationMs
      lastOutputTokens = data.outputTokens
    }
    data.sessionId = CCC_SESSION
    // A copy's own conversation, not the one it was made from.
    if (isCopy && typeof data.transcriptPath === 'string') data.transcriptPath = data.transcriptPath.split(session.resumeUuid).join(resumeUuid)
    fs.mkdirSync(STATUS_DIR, { recursive: true })
    const file = path.join(STATUS_DIR, `${CCC_SESSION}.json`)
    fs.writeFileSync(file + '.tmp', JSON.stringify(data))
    fs.renameSync(file + '.tmp', file)
  } catch { /* the capture must not die on a status write */ }
}

function ownTranscriptPath() {
  if (!session.status) return ''
  const p = C.statusFor(session, Date.now(), HOME, { seconds: 0, ctxPlus: 0 }).transcriptPath
  if (typeof p !== 'string') return ''
  return isCopy ? p.split(session.resumeUuid).join(resumeUuid) : p
}

// ── main ───────────────────────────────────────────────────────────────────
;(async () => {
  try { if (process.stdin.isTTY) process.stdin.setRawMode(true) } catch { /* not a tty */ }
  process.stdin.resume()
  process.stdin.on('data', (d) => { const s = String(d); if (s.includes('\x03') || s === 'q') process.exit(0) })

  writeStatus()
  if (!HARNESS) setInterval(writeStatus, 2000)
  else {
    let statusAt = Date.now()
    setInterval(() => {
      const read = readMode()
      hooksHeld = read === 'busy-nohooks'
      mode = hooksHeld ? 'busy' : read
      // Busy with the status knob on: its own timer writes it.
      if (FINE_STATUS && mode === 'busy') return
      if (Date.now() - statusAt >= (mode === 'busy' ? 2000 : 30000) - 100) { statusAt = Date.now(); writeStatus() }
    }, 2000)
    if (FINE_STATUS) setInterval(() => { if (mode === 'busy') writeStatus() }, Math.round(1000 / LOAD.statusPerSec))
    if (LOAD && LOAD.hooksPerSec > 0 && SETTINGS_FILE) {
      // Hook events as Claude Code sends them, read from the settings file the app passed (read when the first is
      // due, and again while it names none: the app writes the file as it spawns the CLI). Each event goes to the hook
      // its own kind has in the file (Claude Code runs the hooks of the event that happened). A session the app holds
      // through the http gateway has an http hook: one POST each, with that hook's headers. A session the session
      // helper holds has the helper's hook command in place of it (switchHooksToHelper): one start of that command
      // each, with the event as JSON on its stdin, started as Claude Code starts it: the shell form through the shell
      // (Git's bash on Windows: four processes an event; /bin/sh elsewhere), the program form (Claude Code 2.1.139 and
      // later: command and args) directly, two. A request or a start that fails or hangs is dropped, never queued: at
      // most MAX_HOOK_PROCS of the helper's processes run at once. What it sends, how long each took to end and what it
      // dropped is written to a record file of its own every RECORD_EVERY_MS (fake-mode.js hookRecord).
      const MAX_HOOK_PROCS = 8
      const RECORD_EVERY_MS = 5000
      let targets = null
      let n = 0
      let running = 0
      const record = M.hookRecord()
      const recordFile = LOAD.root ? M.hookRecordFile(LOAD.root, process.pid) : ''
      if (recordFile) {
        setInterval(() => {
          if (!record.changed()) return
          try {
            fs.mkdirSync(path.dirname(recordFile), { recursive: true })
            fs.writeFileSync(recordFile + '.perf-tmp', record.json(process.pid))
            fs.renameSync(recordFile + '.perf-tmp', recordFile)
            record.wrote()
          } catch { /* the capture must not die on a record write */ }
        }, RECORD_EVERY_MS)
      }
      // The transcript this CLI's status file names (a copy's own), as Claude Code's events carry it: an
      // empty one is dropped by a build that checks it, with a warning line on every event.
      const transcriptPath = ownTranscriptPath()
      setInterval(() => {
        if (mode !== 'busy' || hooksHeld) return
        if (!targets) {
          try { targets = M.hookTargets(fs.readFileSync(SETTINGS_FILE, 'utf8'), LOAD.root) } catch { targets = null }
          if (targets && !Object.keys(targets).length) targets = null
        }
        if (!targets) return
        const ev = M.hookEvent(n++, { sessionId: CCC_SESSION || '', cwd: scenario.cwd, transcriptPath })
        const target = targets[ev.kind]
        if (!target) return
        if (target.kind === 'command') {
          const start = M.hookStart(target, process.platform, process.env, (p) => { try { return fs.existsSync(p) } catch { return false } })
          if (!start || running >= MAX_HOOK_PROCS) { record.dropped(); return }
          running++
          let ended = false
          const t0 = Date.now()
          const end = () => { if (!ended) { ended = true; running--; record.waited(target.form, Date.now() - t0) } }
          try {
            const child = require('child_process').spawn(start.program, start.args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: target.timeoutMs })
            record.sent(target.form, ev.kind)
            child.on('error', end)
            child.on('exit', end)
            child.stdin.on('error', () => {})
            child.stdin.end(ev.body)
          } catch { end() }
          return
        }
        const http = require('http')
        const u = new URL(target.url)
        const t0 = Date.now()
        const done = () => record.waited('http', Date.now() - t0)
        const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', agent: false, timeout: 5000, headers: { ...target.headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(ev.body) } }, (res) => { res.resume(); done() })
        record.sent('http', ev.kind)
        req.on('error', () => {})
        req.on('timeout', () => req.destroy())
        req.end(ev.body)
      }, Math.round(1000 / LOAD.hooksPerSec))
    }
    if (LOAD && LOAD.profileJsonBytes > 0 && LOAD.profileJsonEverySec > 0) {
      // The profile home this CLI runs in (the app sets it as USERPROFILE and
      // HOME): an absolute one only, inside the staging root only (the rewriter).
      // Every CLI on the profile shares the file; the rewriter writes it once a
      // period between them.
      const home = process.env.USERPROFILE || process.env.HOME || ''
      const everyMs = Math.round(LOAD.profileJsonEverySec * 1000)
      const rewrite = M.profileJsonRewriter({ file: home && path.isAbsolute(home) ? path.join(home, '.claude.json') : '', root: LOAD.root, bytes: LOAD.profileJsonBytes, everyMs, fsx: fs })
      setInterval(() => { if (mode === 'busy') rewrite() }, everyMs)
    }
  }

  header()
  let spinnerWord = 'Thinking'
  for (const t of scenario.turns) {
    if (t.user) { userLine(t.user); await sleep(300); continue }
    if (t.text) await assistantText(t.text)
    if (t.tool) await toolCall(t)
    if (t.done) { doneLine(t.done); out('\n'); await sleep(200) }
    if (t.spinner) spinnerWord = t.spinner
  }
  let tick = 0
  let tokens = 640
  let working = mode === 'busy' || !HARNESS
  // A harness CLI draws its bottom block at once, so an idle one shows its
  // prompt without waiting for a tick; the first frame of a run with no mode
  // comes with the first tick, as it always did.
  if (HARNESS) spinnerBlock(spinnerWord, tick, 4, tokens, working)
  // Idle and fill rest at the prompt: the working line goes once, then nothing
  // is drawn. Fill prints its lines first, once each time the mode begins.
  let filled = false
  const rest = () => {
    if (mode === 'fill' && !filled) { filled = true; fillScreen(LOAD ? LOAD.fillLines : M.FILL_LINES); working = true }
    if (working) { working = false; spinnerBlock(spinnerWord, tick, 4, tokens, false) }
  }
  if (LOAD && LOAD.chunksPerSec > 0) {
    // The chunk knob: chunksPerSec chunks a second, one write each, counted
    // from when busy began (fake-mode.js chunksDue), on a timer at half the
    // period so the writes stay spread out.
    let busySince = null
    let emitted = 0
    let index = 0
    setInterval(() => {
      if (mode !== 'busy') { busySince = null; if (mode !== 'fill') filled = false; rest(); return }
      filled = false
      if (busySince === null) { busySince = Date.now(); emitted = 0 }
      const due = M.chunksDue(Date.now() - busySince, LOAD.chunksPerSec, emitted)
      for (let k = 0; k < due; k++, emitted++, index++) {
        working = true
        tick++
        tokens += 7 + (tick % 5)
        out(busyChunkText(index, M.chunkKind(index), spinnerWord, tick, Math.floor((Date.now() - busySince) / 1000) + 4, tokens))
      }
    }, Math.max(5, Math.floor(1000 / LOAD.chunksPerSec / 2)))
    return
  }
  setInterval(() => {
    if (mode !== 'busy' && HARNESS) { if (mode !== 'fill') filled = false; rest(); return }
    filled = false
    working = true
    tick++
    tokens += 7 + (tick % 5)
    spinnerBlock(spinnerWord, tick, Math.floor(tick * 0.12) + 4, tokens)
  }, 120)
})().catch((e) => { out(`\n${RED}fake-claude: ${e && e.message}${RESET}\n`); setInterval(() => {}, 1 << 30) })
}
