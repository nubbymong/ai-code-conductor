// fake-guide.js: the sample CLI of the Feature Guide recordings
// (scripts/guide-walks). fake-claude.js hands over to it when seed.js --guide
// wrote mode 'guide' into fake-stage.json. Unlike the README stand-in, it can
// be typed into: it rests at a ready prompt, echoes what arrives, answers
// /model and /effort, and tells the app its state through the hooks the app
// itself passed (--settings), so a card reads working, needs you or idle.
// Every word it prints is invented. Nothing talks to a network but the app's
// own hook gateway on this machine.

'use strict'

const fs = require('fs')
const path = require('path')
const C = require(path.join(__dirname, 'content.js'))
const M = require(path.join(__dirname, 'fake-mode.js'))

const MODELS = [
  { alias: 'fable', label: 'Fable 5.2', id: 'claude-fable-5-2' },
  { alias: 'opus', label: 'Opus 5.6', id: 'claude-opus-5-6' },
  { alias: 'sonnet', label: 'Sonnet 5.6', id: 'claude-sonnet-5-6' },
  { alias: 'haiku', label: 'Haiku 5.5', id: 'claude-haiku-5-5' },
]

/** A tool's first three lines, and how many more it had, as Claude Code shows them. */
const firstLines = (lines) => (lines.length <= 3 ? lines : [...lines.slice(0, 3), `… +${lines.length - 3} line${lines.length === 4 ? '' : 's'} (ctrl+o to expand)`])

function modelOf(text) {
  const want = String(text || '').replace(/\[1m\]$/i, '')
  return MODELS.find((m) => m.alias === want || m.id === want) || null
}
// The same table for what stands in for Claude Code on the walks' Linux machine
// (scripts/guide-walks/before/linux-statusline.js).
exports.MODELS = MODELS
exports.modelOf = modelOf

exports.run = function run({ argv, STAGE }) {
  const argAfter = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const guide = STAGE.guide || {}
  const HOME = typeof STAGE.home === 'string' ? STAGE.home : ''
  const STATUS_DIR = typeof STAGE.statusDir === 'string' ? STAGE.statusDir : ''
  const CCC_SESSION = process.env.CLAUDE_MULTI_SESSION_ID || ''
  const SETTINGS_FILE = argAfter('--settings')
  const resume = argAfter('--resume')
  const seeded = C.SESSIONS.find((s) => s.resumeUuid && (s.id === CCC_SESSION || s.resumeUuid === resume)) || null
  const own = !!(seeded && (!resume || seeded.resumeUuid === resume))
  const convId = resume || (seeded && seeded.resumeUuid) || require('crypto').randomUUID()

  const profileEmail = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(process.env.USERPROFILE || process.env.HOME || '', '.claude.json'), 'utf8')).oauthAccount.emailAddress } catch { return '' }
  })()
  const account = C.ACCOUNTS.find((a) => a.email === profileEmail) || C.ACCOUNTS.find((a) => seeded && a.key === seeded.accountKey) || C.ACCOUNTS[0]

  let model = modelOf(argAfter('--model')) || (seeded && seeded.status ? { label: seeded.status.model, id: seeded.status.modelId } : MODELS[0])
  let effort = argAfter('--effort') || (seeded && seeded.effort) || 'high'

  const ESC = '\x1b['
  const RESET = `${ESC}0m`, DIM = `${ESC}2m`, BOLD = `${ESC}1m`, INV = `${ESC}7m`
  const rgb = (r, g, b) => `${ESC}38;2;${r};${g};${b}m`
  const bg = (r, g, b) => `${ESC}48;2;${r};${g};${b}m`
  const light = guide.theme === 'light'
  const TEXT = light ? rgb(46, 48, 66) : rgb(205, 214, 244)
  const ORANGE = rgb(217, 119, 87)
  const GREEN = light ? rgb(48, 120, 40) : rgb(166, 227, 161)
  const BLUE = light ? rgb(46, 84, 190) : rgb(137, 180, 250)
  const YELLOW = light ? rgb(150, 100, 10) : rgb(249, 226, 175)
  const USER_BG = light ? bg(228, 229, 238) : bg(49, 50, 68)

  // The screen writes so far, and the row the console says the cursor was on
  // after the last of them.
  let writes = 0
  let rest = null
  const out = (s) => {
    writes++
    rest = null
    process.stdout.write(s)
  }
  const width = () => Math.max(60, Math.min(process.stdout.columns || 120, 160)) - 2
  const cut = (s, n) => (s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s)

  function wrap(text, size) {
    const lines = []
    for (const para of String(text).split('\n')) {
      let line = ''
      for (const word of para.split(' ')) {
        const next = line ? `${line} ${word}` : word
        if (next.length > size && line) { lines.push(line); line = word } else line = next
      }
      lines.push(line)
    }
    return lines.map((l) => cut(l, size))
  }

  // ── what has been said ───────────────────────────────────────────────────
  const items = []
  let cwd = process.cwd()
  let resumedTitle = ''

  function renderItem(it) {
    const W = width()
    if (it.type === 'header') {
      const inner = Math.min(W, 74)
      const bar = (s, plain) => `${DIM}│${RESET} ${s}${' '.repeat(Math.max(0, inner - 1 - plain.length))}${DIM}│${RESET}`
      const rows = [`${DIM}╭${'─'.repeat(inner)}╮${RESET}`, bar(`${ORANGE}✻${RESET} ${BOLD}Welcome back!${RESET}`, '✻ Welcome back!'), bar('', '')]
      const who = `  ${model.label} · effort ${effort} · Claude Max`
      rows.push(bar(`${TEXT}${who}${RESET}`, who))
      const where = cut(`  ${cwd}`, inner - 2)
      rows.push(bar(`${DIM}${where}${RESET}`, where))
      if (resumedTitle) {
        const line = cut(`  Resuming "${resumedTitle}"`, inner - 2)
        rows.push(bar(`${DIM}${line}${RESET}`, line))
      }
      rows.push(`${DIM}╰${'─'.repeat(inner)}╯${RESET}`, '')
      return rows
    }
    if (it.type === 'user') {
      const rows = wrap(it.text, W - 2).map((l, i) => {
        const body = (i === 0 ? '> ' : '  ') + l
        return `${USER_BG}${TEXT}${body}${' '.repeat(Math.max(0, W - body.length))}${RESET}`
      })
      return ['', ...rows, '']
    }
    if (it.type === 'text') {
      return [...wrap(it.text, W - 2).map((l, i) => `${i === 0 ? `${TEXT}●${RESET} ` : '  '}${TEXT}${l}${RESET}`), '']
    }
    if (it.type === 'tool') {
      const rows = [`${GREEN}●${RESET} ${TEXT}${cut(it.label, W - 2)}${RESET}`]
      for (const [i, r] of (it.result || []).entries()) rows.push(`${DIM}${i === 0 ? '  ⎿  ' : '     '}${cut(String(r), W - 6)}${RESET}`)
      return [...rows, '']
    }
    if (it.type === 'sys') return [`${DIM}  ⎿  ${cut(it.text, W - 6)}${RESET}`, '']
    if (it.type === 'done') return [`${ORANGE}✻${RESET} ${DIM}Baked for ${it.dur}${RESET}`, '']
    return []
  }

  // ── the bottom block ─────────────────────────────────────────────────────
  let state = 'idle'
  let input = ''
  let tick = 0
  let workStarted = Date.now()
  let blockRows = 0
  const GLYPHS = ['✻', '✢', '✳', '✶', '✽', '✻']

  function blockLines() {
    const W = width()
    const rule = `${DIM}${'─'.repeat(W)}${RESET}`
    if (state === 'needs-you') {
      return [
        rule,
        ` ${BLUE}Bash command${RESET}`,
        '',
        `   ${TEXT}npm test -- ratelimit${RESET}`,
        `   ${DIM}Run the rate limit tests${RESET}`,
        '',
        ` ${TEXT}Do you want to proceed?${RESET}`,
        ` ${BLUE}❯ 1. Yes${RESET}`,
        `   ${TEXT}2. Yes, and don't ask again for npm test commands${RESET}`,
        `   ${TEXT}3. No, and tell Claude what to do differently (esc)${RESET}`,
        '',
      ]
    }
    const seconds = Math.max(1, Math.round((Date.now() - workStarted) / 1000))
    const working = state === 'working'
      ? `${ORANGE}${GLYPHS[tick % GLYPHS.length]}${RESET} ${TEXT}Working…${RESET} ${DIM}(${seconds}s · esc to interrupt)${RESET}`
      : ''
    const typed = input ? wrap(input, W - 4) : ['']
    const prompt = typed.map((l, i) => `${i === 0 ? `${TEXT}>${RESET} ` : '  '}${TEXT}${l}${RESET}${i === typed.length - 1 ? `${INV} ${RESET}` : ''}`)
    return [working, '', rule, ...prompt, rule, `  ${YELLOW}⏵⏵ accept edits on${RESET} ${DIM}(shift+tab to cycle)${RESET}`]
  }

  // A picture can be taken between two writes, so what takes the bottom lines
  // away goes out in the same write as what comes in their place.
  function erase() {
    const s = blockRows ? `${ESC}${blockRows}A\r${ESC}J` : ''
    blockRows = 0
    return s
  }
  function writeBlock(above) {
    const lines = blockLines()
    out(erase() + above + lines.join('\n') + '\n')
    blockRows = lines.length
  }
  // With other rows than at the last whole drawing, the lines at the bottom
  // alone would stand where the console moved them, so all of it is drawn.
  function drawBlock(above = '') {
    if (consoleRows() !== drawnRows) paint()
    else writeBlock(above)
  }
  // The rows the console has now. Node's own `rows` is the number it was last
  // told of, so the handle under it is asked.
  function consoleRows() {
    const size = [0, 0]
    const handle = process.stdout._handle
    if (handle && typeof handle.getWindowSize === 'function' && handle.getWindowSize(size) === 0) return size[1]
    return process.stdout.rows
  }
  let drawnRows = 0 // the rows it had as the whole screen was last drawn
  function paint() {
    drawnRows = consoleRows()
    let all = `${ESC}?25l${ESC}2J${ESC}3J${ESC}H`
    for (const it of items) { const rows = renderItem(it); if (rows.length) all += rows.join('\n') + '\n' }
    blockRows = 0
    writeBlock(all)
  }
  function push(it) {
    items.push(it)
    drawBlock(renderItem(it).join('\n') + '\n')
  }

  // ── a screen the console moved ───────────────────────────────────────────
  // A console of Windows keeps the screen itself. The app has a resumed
  // session draw again by taking a row away and giving it back 60 ms later;
  // the console then holds the text a row higher, and a program that looks
  // only afterwards is told of no resize. So the stand-in asks where its
  // cursor is, which the console answers by itself, and draws again where that
  // is not where its last write left it. One that drew while the row was away
  // finds its cursor where that drawing left it once the row is back, so it
  // also reads how many rows the console has, and draws again where that is not
  // what it had as the whole screen was last drawn. Another system's terminal
  // keeps the screen itself and moves nothing, and is not asked.
  const asks = process.platform === 'win32' && !!process.stdout.isTTY
  let asked = null // `writes` as the question not yet answered was put
  let begun = '' // an answer whose end has not arrived
  function ask() {
    if (asked !== null) return
    asked = writes
    process.stdout.write(`${ESC}6n`)
  }
  function look() {
    if (consoleRows() !== drawnRows) paint()
    ask()
  }
  /** What arrived, without the console's answers; a screen they say has moved is drawn again. */
  function answered(text) {
    let all = begun + text
    const tail = asked === null ? null : /\x1b(\[[\d;]*)?$/.exec(all)
    begun = tail ? tail[0] : ''
    if (tail) all = all.slice(0, tail.index)
    return all.replace(/\x1b\[(\d+);\d+R/g, (_, row) => {
      // One put before the last write says nothing about the screen as it is now.
      const current = asked === writes
      asked = null
      if (current && rest === null) rest = row
      else if (current && rest !== row) paint()
      return ''
    })
  }

  // ── the status file and the hooks ────────────────────────────────────────
  const base = seeded || {
    id: CCC_SESSION, accountKey: account.key, configKey: 'cfg-store', resumeUuid: convId,
    status: { ctxPct: 2, ctxWindow: 1000000, inTok: 18240, outTok: 160, cost: 0.04, durMs: 4000, added: 0, removed: 0 },
  }
  const transcriptPath = () => path.join(HOME, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), `${convId}.jsonl`)
  function writeStatus() {
    if (!CCC_SESSION || !STATUS_DIR) return
    try {
      // The account of the home this start was given, not the one the sample
      // session was first started on: after a switch the limits are its own.
      const session = { ...base, accountKey: account.key, effort, status: { ...base.status, model: model.label, modelId: model.id } }
      // No drift by the clock: a picture of one step shows the same figures whenever it is recorded.
      const data = C.statusFor(session, Date.now(), HOME)
      data.sessionId = CCC_SESSION
      data.transcriptPath = transcriptPath()
      fs.mkdirSync(STATUS_DIR, { recursive: true })
      const file = path.join(STATUS_DIR, `${CCC_SESSION}.json`)
      fs.writeFileSync(file + '.tmp', JSON.stringify(data))
      fs.renameSync(file + '.tmp', file)
    } catch { /* a status write must not end the CLI */ }
  }

  function hook(kind, extra = {}) {
    if (!SETTINGS_FILE) return
    let target = null
    try { target = M.hookTargets(fs.readFileSync(SETTINGS_FILE, 'utf8'), STAGE.root || '')[kind] || null } catch { target = null }
    if (!target) return
    const body = JSON.stringify({ session_id: convId, transcript_path: transcriptPath(), cwd, permission_mode: 'default', hook_event_name: kind, ...extra })
    if (target.kind === 'command') {
      const start = M.hookStart(target, process.platform, process.env, (p) => fs.existsSync(p))
      if (!start) return
      const child = require('child_process').spawn(start.program, start.args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: target.timeoutMs })
      child.on('error', () => {})
      child.stdin.on('error', () => {})
      child.stdin.end(body)
      return
    }
    const u = new URL(target.url)
    const req = require('http').request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', agent: false, timeout: 5000, headers: { ...target.headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => res.resume())
    req.on('error', () => {})
    req.on('timeout', () => req.destroy())
    req.end(body)
  }

  // ── working, and what arrives at the prompt ──────────────────────────────
  const STEPS = [
    { label: 'Read(src/checkout/PromoCode.tsx)', result: ['Read 84 lines'] },
    { label: 'Grep(pattern: "promoCode", path: "src")', result: ['Found 6 files'] },
    { label: 'Read(src/checkout/usePromo.ts)', result: ['Read 41 lines'] },
    { label: 'Read(src/checkout/Summary.tsx)', result: ['Read 196 lines'] },
    { type: 'text', text: 'Three places the field can go: above the total, behind an "Add a code" link, or in a small dialog. Drawing all three.' },
    { label: 'Write(.ccc-canvas/promo-inline.tsx)', result: ['Wrote 58 lines to .ccc-canvas/promo-inline.tsx'] },
    { label: 'Read(src/theme/tokens.css)', result: ['Read 112 lines'] },
    { label: 'Write(.ccc-canvas/promo-link.tsx)', result: ['Wrote 64 lines to .ccc-canvas/promo-link.tsx'] },
    { label: 'Grep(pattern: "tone-success", path: "src")', result: ['Found 4 files'] },
    { label: 'Write(.ccc-canvas/promo-modal.tsx)', result: ['Wrote 83 lines to .ccc-canvas/promo-modal.tsx'] },
    { label: 'Bash(npm run build:sketches)', result: ['Built 3 pages in 2.4 s'] },
    { type: 'text', text: 'The link keeps the summary short until a code is wanted. Checking it at phone width next.' },
    { label: 'Update(.ccc-canvas/promo-link.tsx)', result: ['Updated with 6 additions and 2 removals'] },
    { label: 'Read(src/components/Modal.tsx)', result: ['Read 74 lines'] },
    { label: 'Update(.ccc-canvas/promo-modal.tsx)', result: ['Updated with 11 additions and 4 removals'] },
    { label: 'Bash(npm run lint -- src/checkout)', result: ['No problems found'] },
    { label: 'Grep(pattern: "expiresAt", path: "src")', result: ['Found 3 files'] },
    { type: 'text', text: 'The message for an expired code reads the same in all three layouts.' },
    { label: 'Read(src/checkout/LineItem.tsx)', result: ['Read 38 lines'] },
    { label: 'Update(.ccc-canvas/promo-inline.tsx)', result: ['Updated with 3 additions and 3 removals'] },
    { label: 'Read(src/checkout/__tests__/PromoField.test.tsx)', result: ['Read 96 lines'] },
    { label: 'Bash(npm test -- checkout)', result: ['Tests: 25 passed, 25 total'] },
    { type: 'text', text: 'All three are drawn and the checkout tests pass.' },
  ]
  // The pipeline session's own work.
  const INGEST_STEPS = [
    { label: 'Read(pipeline/ingest/backfill.py)', result: ['Read 118 lines'] },
    { label: 'Grep(pattern: "event_id", path: "pipeline")', result: ['Found 9 files'] },
    { type: 'text', text: 'One day at a time, oldest first, so a stop loses at most the day it is on.' },
    { label: 'Update(pipeline/ingest/backfill.py)', result: ['Updated with 14 additions and 3 removals'] },
    { label: 'Bash(pytest tests/ingest -q)', result: ['....................... 23 passed in 7.08s'] },
    { label: 'Bash(python -m pipeline.backfill --days 10)', result: ['10 days done, 3,912 duplicates removed'] },
    { label: 'Read(pipeline/reports/sources.py)', result: ['Read 77 lines'] },
    { type: 'text', text: 'Nearly all of them come from one source, the shop tills, which retry the most.' },
    { label: 'Bash(python -m pipeline.backfill --days 10 --skip 10)', result: ['10 days done, 4,120 duplicates removed'] },
    { label: 'Write(reports/dedupe-by-source.md)', result: ['Wrote 31 lines to reports/dedupe-by-source.md'] },
    { label: 'Bash(python -m pipeline.tools.compare --by source)', result: ['6 sources compared, totals agree'] },
    { type: 'text', text: 'The counts before and after are in the report, a row for each source.' },
  ]
  let step = 0
  let timers = []
  /** `most` tool lines and then only the spinner, so that what was just typed
   *  stays on the screen. A seeded working session goes on without an end. */
  function work(first, most = Infinity, steps = STEPS) {
    let made = 0
    state = 'working'
    workStarted = Date.now()
    timers.push(setInterval(() => { tick++; drawBlock() }, 150))
    if (first) timers.push(setTimeout(() => push({ type: 'text', text: first }), 700))
    timers.push(setInterval(() => {
      if (made++ >= most) return
      push({ type: 'tool', ...steps[step++ % steps.length] })
      hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'src/checkout/PromoCode.tsx' } })
    }, 3000))
    drawBlock()
  }

  function submit() {
    const text = input.trim()
    input = ''
    if (!text || state === 'needs-you') return
    push({ type: 'user', text })
    const m = /^\/model\s+(\S+)/.exec(text)
    const e = /^\/effort\s+(\S+)/.exec(text)
    if (m) {
      const next = modelOf(m[1])
      if (next) model = next
      push({ type: 'sys', text: `Set model to ${model.label}` })
      writeStatus()
    } else if (e) {
      effort = e[1]
      push({ type: 'sys', text: `Set effort level to ${effort}` })
      writeStatus()
    } else if (!text.startsWith('/')) {
      hook('UserPromptSubmit', { prompt: text })
      if (/^Review R\d+ /.test(text)) work('Reading your notes from the canvas.', 0)
      else if (/\btests?\b/i.test(text)) work('Running them now.', 1, [{ label: 'Bash(npm test)', result: ['Tests: 25 passed, 25 total'] }])
      else work('On it.', 2)
    }
  }

  // ── the conversation this start shows ────────────────────────────────────
  function fromScenario(s) {
    const scenario = C.SCENARIOS[s.scenario]
    cwd = scenario.cwd
    resumedTitle = scenario.title
    items.push({ type: 'header' })
    for (const t of scenario.turns) {
      if (t.user) items.push({ type: 'user', text: t.user })
      if (t.text) items.push({ type: 'text', text: t.text })
      if (t.tool) {
        const i = t.input || {}
        items.push({ type: 'tool', label: `${t.tool}(${i.command || i.file_path || i.pattern || ''})`, result: firstLines(t.result || []) })
      }
      if (t.done) items.push({ type: 'done', dur: t.done })
    }
  }

  function fromTranscript() {
    const root = path.join(HOME, '.claude', 'projects')
    let file = ''
    try {
      for (const d of fs.readdirSync(root)) {
        const f = path.join(root, d, `${convId}.jsonl`)
        if (fs.existsSync(f)) { file = f; break }
      }
    } catch { return false }
    if (!file) return false
    const said = []
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      let row
      try { row = JSON.parse(line) } catch { continue }
      const content = row && row.message && row.message.content
      if (row.type === 'user' && typeof content === 'string') said.push({ type: 'user', text: content })
      if (row.type === 'assistant' && Array.isArray(content)) {
        for (const part of content) {
          if (part.type === 'text') said.push({ type: 'text', text: part.text })
          if (part.type === 'tool_use') said.push({ type: 'tool', label: `${part.name}(${(part.input && (part.input.command || part.input.file_path || part.input.pattern)) || ''})`, result: [] })
        }
      }
    }
    const first = said.find((x) => x.type === 'user')
    resumedTitle = first ? cut(first.text, 48) : ''
    items.push({ type: 'header' }, ...said.slice(-12))
    return true
  }

  // ── main ─────────────────────────────────────────────────────────────────
  if (own) fromScenario(seeded)
  else if (!resume || !fromTranscript()) items.push({ type: 'header' })

  try { if (process.stdin.isTTY) process.stdin.setRawMode(true) } catch { /* not a tty */ }
  process.stdin.resume()
  process.stdin.on('data', (d) => {
    let s = String(d)
    if (s.includes('\x03')) process.exit(0)
    s = answered(s)
    s = s.replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, '').replace(/\x1bO./g, '').replace(/\x1b./g, '')
    for (const ch of s) {
      if (ch === '\r') submit()
      else if (ch === '\x7f' || ch === '\b') input = input.slice(0, -1)
      else if (ch === '\x15') input = ''
      else if (ch >= ' ') input += ch
    }
    if (s) drawBlock()
  })
  let resized = null
  process.stdout.on('resize', () => { clearTimeout(resized); resized = setTimeout(paint, 120) })

  const want = (guide.states && guide.states[CCC_SESSION]) || 'idle'
  writeStatus()
  setInterval(writeStatus, 5000)
  if (want === 'needs-you') state = 'needs-you'
  paint()
  if (asks) setInterval(look, 100)
  if (want === 'working') {
    work('', Infinity, seeded && seeded.scenario === 'dedupe' ? INGEST_STEPS : STEPS)
    setTimeout(() => hook('UserPromptSubmit', { prompt: 'keep going' }), 1500)
  } else if (want === 'needs-you') {
    const ask = () => {
      hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'npm test -- ratelimit' } })
      hook('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' })
    }
    setTimeout(() => hook('UserPromptSubmit', { prompt: 'run the rate limit tests' }), 1500)
    setTimeout(ask, 2500)
  } else {
    setTimeout(() => hook('Stop', { stop_hook_active: false }), 1500)
  }
}
