// fake-guide-codex.js: the Codex of the Feature Guide recordings
// (scripts/guide-walks), as fake-guide.js is for Claude Code. fake-codex.js
// hands over to it when seed.js --guide wrote mode 'guide' into
// fake-stage.json.
//
// A session can be typed into: it rests at a ready prompt, takes what is sent,
// works, or asks to run a command, in the shapes the app reads a Codex screen
// by (src/shared/codex-screen.ts: the composer with its footer
// "<model> <effort> . <folder>", a turn's "esc to interrupt" row and spinner
// title, an approval question). It tells the app its state through the hooks
// the app itself passed (`-c hooks.<Event>=...`), running the app's forwarder
// with node and no shell, and it writes its conversation to a rollout in
// CODEX_HOME, which the app's status line reads. The runs that are not a
// session (version, sign-in status, models, usage, a text-only run) answer too.
// Every word it prints is invented. Nothing talks to a network but the app's
// own hook gateway on this machine, through the app's own forwarder.
//
// fake-stage.json's guide may set: states (by session id: working, needs-you),
// and codex.exec (the words of a text-only run or a review).

'use strict'

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { spawn } = require('child_process')
/** The newest Codex the app is tested with (cli-contract.ts). */
const VERSION = '0.177.1'
const WINDOW_TOKENS = 400000
const MODELS = [
  { slug: 'gpt-5.5', display_name: 'GPT-5.5' },
  { slug: 'gpt-5.3-codex', display_name: 'GPT-5.3-Codex' },
]
const EFFORTS = ['low', 'medium', 'high', 'xhigh']
const PLACEHOLDER = 'Ask Codex to do anything'
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
/** Flags that take a value, so the word after them is not a subcommand. */
const VALUED = new Set(['-c', '--config', '--enable', '--disable', '-m', '--model', '-s', '--sandbox', '-a', '--ask-for-approval', '-p', '--profile', '-C', '--cd', '--add-dir', '-i', '--image'])

/** The first word that is not a flag or a flag's value. */
function subcommandOf(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (VALUED.has(a)) { i++; continue }
    if (!a.startsWith('-')) return a
  }
  return null
}

/** What runs a hook command the app gave (providers/codex/hooks.ts), as the
 *  program and arguments node itself runs: the forwarder beside the .cmd
 *  wrapper on Windows, the script after `node` elsewhere. Any other command is
 *  not run. */
function hookProgram(command) {
  const c = String(command)
  const cmd = /^& '(.+)\\ccc-codex-hook\.cmd'$/.exec(c) || /^(.+)\\ccc-codex-hook\.cmd$/.exec(c)
  if (cmd) return [`${cmd[1]}\\ccc-codex-hook.js`]
  const script = /^node '([^']+)'$/.exec(c)
  return script ? [script[1]] : null
}

/** The hooks of a launch: for each event, what to run. */
function hooksOf(argv) {
  const out = {}
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] !== '-c') continue
    const m = /^hooks\.(\w+)=.*?command=(?:'''([\s\S]*?)'''|'([^']*)'|"((?:[^"\\]|\\.)*)")/.exec(argv[i + 1])
    if (!m) continue
    const program = hookProgram(m[2] ?? m[3] ?? m[4].replace(/\\(["\\])/g, '$1'))
    if (program) out[m[1]] = program
  }
  return out
}

/** The value of `-c key=value`, or of one of the flags named. */
function setting(argv, key, ...flags) {
  for (let i = 0; i < argv.length - 1; i++) {
    if (flags.includes(argv[i])) return argv[i + 1]
    if (argv[i] === '-c' && argv[i + 1].startsWith(`${key}=`)) return argv[i + 1].slice(key.length + 1).replace(/^['"]|['"]$/g, '')
  }
  return ''
}

const nowSeconds = () => Math.floor(Date.now() / 1000)
function limits() {
  return {
    primary: { used: 27, minutes: 300, resetsAt: nowSeconds() + 2 * 3600 + 900 },
    secondary: { used: 12, minutes: 10080, resetsAt: nowSeconds() + 3 * 86400 },
  }
}

// ── the runs that are not a session ──────────────────────────────────────────
function answerModels() {
  const models = MODELS.map((m, i) => ({ ...m, visibility: 'list', priority: i, supported_reasoning_levels: EFFORTS.map((effort) => ({ effort })) }))
  process.stdout.write(JSON.stringify({ models }))
}

function serveAppServer() {
  let buf = ''
  const reply = (id, body) => process.stdout.write(`${JSON.stringify({ id, ...body })}\n`)
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      let message = null
      try { message = JSON.parse(buf.slice(0, i)) } catch { message = null }
      buf = buf.slice(i + 1)
      if (!message || message.id === undefined) continue
      if (message.method === 'initialize') reply(message.id, { result: { codexHome: process.env.CODEX_HOME || '', platformFamily: process.platform === 'win32' ? 'windows' : 'unix', platformOs: process.platform === 'win32' ? 'windows' : process.platform, userAgent: `codex_cli_rs/${VERSION}` } })
      else if (message.method === 'account/rateLimits/read') {
        const l = limits()
        const window = (w) => ({ usedPercent: w.used, windowDurationMins: w.minutes, resetsAt: w.resetsAt })
        reply(message.id, { result: { rateLimits: { limitId: 'codex', primary: window(l.primary), secondary: window(l.secondary), planType: 'plus' } } })
      } else reply(message.id, { error: { code: -32601, message: 'method not found' } })
    }
  })
  process.stdin.on('end', () => process.exit(0))
}

/** A review or a text-only run: the events `codex exec --json` prints. */
function answerExec(STAGE) {
  const words = ((STAGE.guide || {}).codex || {}).exec
    || 'No blocking problems. The limit is read twice for each request; one read would do. The tests cover the limit and its reset.'
  process.stdin.on('data', () => {})
  process.stdin.on('end', () => {
    const events = [
      { type: 'thread.started', thread_id: crypto.randomUUID() },
      { type: 'turn.started' },
      { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: words } },
      { type: 'turn.completed', usage: { input_tokens: 4180, cached_input_tokens: 1024, output_tokens: 212 } },
    ]
    process.stdout.write(events.map((e) => JSON.stringify(e)).join('\n') + '\n', () => process.exit(0))
  })
}

// ── a session ────────────────────────────────────────────────────────────────
function drawSession({ argv, STAGE }) {
  const guide = STAGE.guide || {}
  const light = guide.theme === 'light'
  const CCC_SESSION = process.env.CLAUDE_MULTI_SESSION_ID || ''
  const HOOKS = hooksOf(argv)
  const resumeAt = argv.indexOf('resume')
  const resumeId = resumeAt >= 0 && UUID_RE.test(argv[resumeAt + 1] || '') ? argv[resumeAt + 1] : ''
  const convId = resumeId || crypto.randomUUID()
  const model = setting(argv, 'model', '-m', '--model') || 'gpt-5.5'
  const effort = setting(argv, 'model_reasoning_effort') || 'high'
  const cwd = process.cwd()
  const folder = path.basename(cwd) || cwd
  const sessionsDir = path.join(process.env.CODEX_HOME || path.join(STAGE.home || '', '.codex'), 'sessions')

  const ESC = '\x1b['
  const RESET = `${ESC}0m`, DIM = `${ESC}2m`, BOLD = `${ESC}1m`
  const rgb = (r, g, b) => `${ESC}38;2;${r};${g};${b}m`
  const TEXT = light ? rgb(46, 48, 66) : rgb(205, 214, 244)
  const CYAN = light ? rgb(20, 110, 140) : rgb(137, 220, 235)
  const USER_BG = light ? `${ESC}48;2;228;229;238m` : `${ESC}48;2;49;50;68m`
  const out = (s) => process.stdout.write(s)
  const width = () => Math.max(60, Math.min(process.stdout.columns || 120, 160)) - 2
  const cut = (s, n) => (s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s)
  const wrap = (text, size) => String(text).split('\n').flatMap((para) => {
    const lines = []
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (next.length > size && line) { lines.push(line); line = word } else line = next
    }
    lines.push(line)
    return lines.map((l) => cut(l, size))
  })

  // ── the rollout ─────────────────────────────────────────────────────────
  let rollout = ''
  function findRollout() {
    let found = ''
    const walk = (dir, depth) => {
      if (found) return
      let entries = []
      try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (e.isDirectory() && depth < 3) walk(path.join(dir, e.name), depth + 1)
        else if (e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith(`-${convId}.jsonl`)) found = path.join(dir, e.name)
      }
    }
    walk(sessionsDir, 0)
    return found
  }
  const stamp = () => new Date().toISOString()
  function write(type, payload) {
    if (!rollout) return
    try { fs.appendFileSync(rollout, `${JSON.stringify({ timestamp: stamp(), type, payload })}\n`) } catch { /* a write that fails ends nothing */ }
  }
  /** A new conversation's rollout, written at its first turn as Codex does. */
  function openRollout() {
    if (rollout) return
    const at = new Date()
    const two = (n) => String(n).padStart(2, '0')
    const dir = path.join(sessionsDir, String(at.getUTCFullYear()), two(at.getUTCMonth() + 1), two(at.getUTCDate()))
    fs.mkdirSync(dir, { recursive: true })
    rollout = path.join(dir, `rollout-${at.toISOString().replace(/[:.]/g, '-')}-${convId}.jsonl`)
    write('session_meta', { id: convId, timestamp: stamp(), cwd, originator: 'codex_cli_rs', cli_version: VERSION, source: 'cli', model })
  }
  /** What a turn leaves in the rollout: its settings, the window and the usage
   *  and limits the status line shows. */
  function writeTurn() {
    const l = limits()
    const window = (w) => ({ used_percent: w.used, window_minutes: w.minutes, resets_at: w.resetsAt })
    const usage = { input_tokens: 151200, cached_input_tokens: 96400, output_tokens: 7900, reasoning_output_tokens: 2100, total_tokens: 159100 }
    write('turn_context', { cwd, model, effort, approval_policy: 'on-request', sandbox_policy: { type: 'workspace-write' } })
    write('event_msg', { type: 'task_started', model_context_window: WINDOW_TOKENS })
    write('event_msg', { type: 'token_count', info: { total_token_usage: usage, last_token_usage: { ...usage }, model_context_window: WINDOW_TOKENS }, rate_limits: { limit_id: 'codex', primary: window(l.primary), secondary: window(l.secondary), plan_type: 'plus' } })
  }

  // ── the hooks ───────────────────────────────────────────────────────────
  let turn = ''
  let started = false
  let chain = Promise.resolve()
  function hook(event, extra = {}) {
    const program = HOOKS[event]
    if (!program) return
    const body = JSON.stringify({ session_id: convId, transcript_path: rollout || null, cwd, hook_event_name: event, ...(turn ? { turn_id: turn } : {}), ...extra })
    chain = chain.then(() => new Promise((done) => {
      const child = spawn(process.execPath, program, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
      const late = setTimeout(done, 5000)
      const end = () => { clearTimeout(late); done() }
      child.on('error', end)
      child.on('close', end)
      child.stdin.on('error', () => {})
      child.stdin.end(body)
    }))
  }
  function sessionStart() {
    if (started) return
    started = true
    hook('SessionStart', { source: resumeId ? 'resume' : 'startup', model })
  }

  // ── the screen ──────────────────────────────────────────────────────────
  const items = [{ type: 'header' }]
  let state = 'idle'
  let input = ''
  let tick = 0
  let workedSince = 0
  let blockRows = 0
  const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

  function renderItem(it) {
    const W = width()
    if (it.type === 'header') {
      const inner = Math.min(W, 66)
      const bar = (s, plain) => `${DIM}│${RESET} ${s}${' '.repeat(Math.max(0, inner - 1 - plain.length))}${DIM}│${RESET}`
      const title = `>_ OpenAI Codex (v${VERSION})`
      const modelLine = `model:     ${model} ${effort}`
      const dirLine = cut(`directory: ${cwd}`, inner - 2)
      return [`${DIM}╭${'─'.repeat(inner)}╮${RESET}`, bar(`${BOLD}${title}${RESET}`, title), bar('', ''), bar(`${TEXT}${modelLine}${RESET}`, modelLine), bar(`${TEXT}${dirLine}${RESET}`, dirLine), `${DIM}╰${'─'.repeat(inner)}╯${RESET}`, '']
    }
    if (it.type === 'user') return [...wrap(it.text, W - 4).map((l, i) => `${USER_BG}${TEXT}${i === 0 ? '› ' : '  '}${l}${' '.repeat(Math.max(0, W - 2 - l.length))}${RESET}`), '']
    if (it.type === 'text') return [...wrap(it.text, W - 2).map((l, i) => `${i === 0 ? `${TEXT}•${RESET} ` : '  '}${TEXT}${l}${RESET}`), '']
    if (it.type === 'tool') return [`${CYAN}•${RESET} ${TEXT}${it.label}${RESET}`, ...it.result.map((r, i) => `${DIM}${i === 0 ? '  └ ' : '    '}${cut(r, W - 6)}${RESET}`), '']
    return []
  }

  function blockLines() {
    const W = width()
    const footer = `  ${DIM}${model} ${effort} · ${cut(cwd, W - 24)}${RESET}`
    if (state === 'needs-you') {
      return [
        `  ${BOLD}Would you like to run the following command?${RESET}`,
        '',
        `  ${TEXT}$ npm test -- ratelimit${RESET}`,
        '',
        `${CYAN}› 1. Yes, proceed (y)${RESET}`,
        `  ${TEXT}2. Yes, and don't ask again for commands that start with \`npm test\` (p)${RESET}`,
        `  ${TEXT}3. No, and tell Codex what to do differently (esc)${RESET}`,
        '',
        `  ${DIM}Press enter to confirm or esc to cancel${RESET}`,
      ]
    }
    const seconds = Math.max(1, Math.round((Date.now() - workedSince) / 1000))
    const working = state === 'working' ? [`${CYAN}•${RESET} ${TEXT}Working${RESET} ${DIM}(${seconds}s • esc to interrupt)${RESET}`, ''] : []
    const typed = input ? wrap(input, W - 4).map((l, i) => `${i === 0 ? `${BOLD}›${RESET} ` : '  '}${TEXT}${l}${RESET}`) : [`${BOLD}›${RESET} ${DIM}${PLACEHOLDER}${RESET}`]
    return [...working, ...typed, '', footer]
  }

  // A picture can be taken between two writes, so what takes the bottom lines
  // away goes out in the same write as what comes in their place.
  function erase() {
    const s = blockRows ? `${ESC}${blockRows}A\r${ESC}J` : ''
    blockRows = 0
    return s
  }
  function drawBlock(above = '') {
    const lines = blockLines()
    out(erase() + above + lines.join('\n') + '\n')
    blockRows = lines.length
  }
  function setTitle() {
    out(`\x1b]0;${state === 'working' ? `${SPIN[tick % SPIN.length]} ` : ''}${folder}\x07`)
  }
  function paint() {
    let all = `${ESC}?25l${ESC}2J${ESC}3J${ESC}H`
    for (const it of items) all += renderItem(it).join('\n') + '\n'
    blockRows = 0
    drawBlock(all)
  }
  function push(it) {
    items.push(it)
    drawBlock(renderItem(it).join('\n') + '\n')
  }

  // ── a turn ──────────────────────────────────────────────────────────────
  const STEPS = [
    { label: 'Explored', result: ['Read openapi/gateway.yaml'] },
    { label: 'Explored', result: ['Search promo in docs'] },
  ]
  const TEST_STEPS = [{ label: 'Ran npm test', result: ['Tests: 25 passed, 25 total'] }]
  /** Work on: a few tool rows and then only the spinner, so what was typed
   *  stays on the screen. */
  function work(steps) {
    state = 'working'
    workedSince = Date.now()
    turn = crypto.randomUUID()
    setTitle()
    drawBlock()
    setInterval(() => { tick++; setTitle(); drawBlock() }, 150)
    steps.forEach((step, i) => {
      const call = `call_${i}`
      setTimeout(() => {
        hook('PreToolUse', { tool_name: 'shell', tool_use_id: call, tool_input: { command: step.result[0] } })
        push({ type: 'tool', ...step })
        hook('PostToolUse', { tool_name: 'shell', tool_use_id: call })
      }, 600 + i * 1200)
    })
  }

  function begin(prompt, steps) {
    openRollout()
    write('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: prompt }] })
    writeTurn()
    sessionStart()
    hook('UserPromptSubmit', { prompt })
    work(steps)
  }

  function submit() {
    const text = input.trim()
    input = ''
    if (!text || state !== 'idle' || text.startsWith('/')) return
    push({ type: 'user', text })
    begin(text, /\btests?\b/i.test(text) ? TEST_STEPS : STEPS)
  }

  // ── what this start shows ───────────────────────────────────────────────
  if (resumeId) {
    rollout = findRollout()
    if (rollout) {
      const said = []
      for (const line of fs.readFileSync(rollout, 'utf8').split('\n')) {
        let row
        try { row = JSON.parse(line) } catch { continue }
        const p = row && row.payload
        if (row.type !== 'response_item' || !p || p.type !== 'message' || !Array.isArray(p.content)) continue
        const words = p.content.map((c) => c.text || '').join(' ').trim()
        if (words) said.push({ type: p.role === 'user' ? 'user' : 'text', text: words })
      }
      items.push(...said.slice(-8))
      // The usage and limits of the conversation, as of now.
      writeTurn()
    }
  }

  try { if (process.stdin.isTTY) process.stdin.setRawMode(true) } catch { /* not a tty */ }
  process.stdin.resume()
  let pasting = false
  process.stdin.on('data', (d) => {
    for (const part of String(d).split(/(\x1b\[20[01]~)/)) {
      if (part === '\x1b[200~') { pasting = true; continue }
      if (part === '\x1b[201~') { pasting = false; continue }
      if (part.includes('\x03')) process.exit(0)
      const s = part.replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, '').replace(/\x1bO./g, '').replace(/\x1b./g, '')
      for (const ch of s) {
        if (ch === '\r' && !pasting) submit()
        else if (ch === '\r') input += '\n'
        else if (ch === '\x7f' || ch === '\b') input = input.slice(0, -1)
        else if (ch === '\x15') input = ''
        else if (ch >= ' ') input += ch
      }
    }
    drawBlock()
  })
  let resized = null
  process.stdout.on('resize', () => { clearTimeout(resized); resized = setTimeout(paint, 120) })

  const want = (guide.states && guide.states[CCC_SESSION]) || 'idle'
  out('\x1b[?2004h')
  paint()
  setTitle()
  if (want === 'working') {
    setTimeout(() => begin('keep going', STEPS), 400)
  } else if (want === 'needs-you') {
    openRollout()
    writeTurn()
    state = 'needs-you'
    drawBlock()
    setTimeout(() => { sessionStart(); hook('UserPromptSubmit', { prompt: 'run the rate limit tests' }) }, 600)
    setTimeout(() => hook('PermissionRequest', { tool_name: 'shell', tool_input: { command: 'npm test -- ratelimit' } }), 1400)
  }
}

function run({ argv, STAGE }) {
  if (argv[0] === '--version' || argv[0] === '-V') { process.stdout.write(`codex-cli ${VERSION}\n`); return process.exit(0) }
  const sub = subcommandOf(argv)
  if (sub === 'login') {
    if (argv.join(' ') === 'login status') { process.stderr.write('Logged in using ChatGPT\n'); return process.exit(0) }
    return process.exit(2)
  }
  if (sub === 'app-server') return serveAppServer()
  if (sub === 'debug') { if (argv.includes('models')) { answerModels(); return process.exitCode = 0 } return process.exit(2) }
  if (sub === 'exec') return answerExec(STAGE)
  if (sub === null || sub === 'resume' || sub === 'fork') return drawSession({ argv, STAGE })
  return process.exit(2)
}

module.exports = { run, hookProgram }
