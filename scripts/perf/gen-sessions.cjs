// Performance harness (scripts/perf, see README.md): set a seeded README staging root up for one
// measured run, with the app closed.
//
//   CCC_STAGE_ROOT=<root> node gen-sessions.cjs --n 25 [--mode idle|busy|fill] [--off none|tokenomics|logging|hooks] [--load <spec>|off]
//   CCC_STAGE_ROOT=<root> node gen-sessions.cjs --mode busy      only the mode (the running fake CLIs read it within 2 s)
//   CCC_STAGE_ROOT=<root> node gen-sessions.cjs --terminals 12   plain local terminals instead of --n's Claude sessions
//
// --n writes N Claude sessions into the staging session-state.json, for the start-up prompt to offer
// and Resume to open: the seed's Claude sessions first, then copies of them with their own ids and
// conversations (each copy's transcript is a copy of its template's, so Tokenomics and session logging
// find a file per session). The first --n on a root keeps the state every run starts from in the
// runner folder: the seed's session-state.json, the transcripts under the staging home, and the
// Tokenomics and session logging databases. Every --n puts all three back before it writes its
// sessions, so no run starts from transcripts an earlier run's writer grew or from databases an
// earlier run filled: runs with different N, and the ablations, do not build on each other.
// --mode writes `mode` into the fake CLIs' fake-stage.json (a temporary file, then a rename, so a CLI
// never reads half of it): idle draws the conversation and then sits at the prompt; busy also redraws
// a spinner every 120 ms and writes its status file every 2 s (scripts/readme-shots/stage/fake-claude.js).
// fill (the beta.33 probes) prints the fill lines once, then rests at the prompt as idle does.
// --load writes the fake CLIs' load knobs into the same file (read by each CLI when it starts, so
// before the app starts): a spec of key=value pairs, e.g. status=2,chunks=30,profile-mb=2.5,
// profile-every=10,fill=10000,hooks=2 (parseLoadSpec; fake-mode.js says what each does), with the staging
// root as the only folder a CLI may rewrite its profile's .claude.json in. --load off removes them.
// --off switches one service off in the staging settings (Tokenomics, session logging or the hooks
// gateway) for an ablation run; none switches all three on.
//
// Everything is written inside the staging root, through the README staging's own guard
// (scripts/readme-shots/stage/stage-root.js): the VM user's own app data is never touched.
'use strict'

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const S = require(path.join(__dirname, '..', 'readme-shots', 'stage', 'stage-root.js'))
const TERM = require('./lib/terminals.cjs')

const OFF_SETTING = Object.freeze({ tokenomics: 'tokenomicsEnabled', logging: 'loggingEnabled', hooks: 'hooksEnabled' })
const MODES = Object.freeze(['idle', 'busy', 'fill', 'busy-nohooks'])
const MAX_SESSIONS = 60
const FAKE_MODE = require(path.join(__dirname, '..', 'readme-shots', 'stage', 'fake-mode.js'))
/** The --load spec's keys: the knob each sets in fake-stage.json's `load`, and how a value is turned into it. */
const LOAD_KEYS = Object.freeze({
  status: ['statusPerSec', (v) => v],
  chunks: ['chunksPerSec', (v) => v],
  'profile-mb': ['profileJsonBytes', (v) => Math.round(v * 1024 * 1024)],
  'profile-every': ['profileJsonEverySec', (v) => v],
  fill: ['fillLines', (v) => v],
  hooks: ['hooksPerSec', (v) => v],
})

/**
 * The fake CLIs' load knobs from a --load spec (`status=2,chunks=30,profile-mb=2.5,profile-every=10,
 * fill=10000`), with `root` as the folder a CLI may rewrite its .claude.json in. Every key known, every
 * value a number inside the range the CLI takes (fake-mode.js loadKnobs: a value outside it would be
 * off there, so it is refused here), the profile size and period together or neither. Throws.
 */
function parseLoadSpec(spec, root) {
  const load = {}
  for (const part of String(spec || '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const i = part.indexOf('=')
    const key = i > 0 ? part.slice(0, i).trim() : part
    if (!LOAD_KEYS[key]) throw new Error(`--load: ${key} is not one of ${Object.keys(LOAD_KEYS).join(', ')}`)
    const raw = i > 0 ? part.slice(i + 1).trim() : ''
    const v = Number(raw)
    if (raw === '' || !Number.isFinite(v)) throw new Error(`--load: ${key} needs a number, not "${raw}"`)
    const [name, as] = LOAD_KEYS[key]
    load[name] = as(v)
  }
  if (!Object.keys(load).length) throw new Error('--load names no knob (or say --load off)')
  const knobs = FAKE_MODE.loadKnobs({ ...load, root })
  for (const [name, v] of Object.entries(load)) if (!(v > 0) || knobs[name] !== v) throw new Error(`--load: ${name} ${v} is outside the range the fake CLI takes`)
  if (('profileJsonBytes' in load) !== ('profileJsonEverySec' in load)) throw new Error('--load: profile-mb and profile-every go together')
  if ('profileJsonBytes' in load && !root) throw new Error('--load: the profile rewrite needs the staging root')
  return { ...load, root }
}

/** The databases the app keeps in its data folder (seed.js builds the first). */
const DB_FILES = Object.freeze(['transcripts.db', 'transcripts.db-wal', 'transcripts.db-shm', 'tokenomics.db', 'tokenomics.db-wal', 'tokenomics.db-shm'])

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex')
/** A stable 24-hex session id and a v4-shaped conversation uuid for copy i. */
const sessionIdFor = (i) => hash('ccc-perf-session-' + i).slice(0, 24)
function uuidFor(i) {
  const h = hash('ccc-perf-conversation-' + i)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const slugOf = (cwd) => String(cwd).replace(/[^A-Za-z0-9]/g, '-')

/** The seed's sessions a copy can be made from: the Claude sessions (the ones
 *  with claudeOptions), each with a conversation. */
function claudeTemplates(sessions) {
  return (sessions || []).filter((s) => s && s.claudeOptions && !s.shellOnly && typeof s.resumeUuid === 'string' && s.resumeUuid)
}

/** N sessions: the templates as they are, then copies with their own id, conversation and name. */
function planSessions(templates, n) {
  if (!templates.length) throw new Error('the seeded session-state.json has no Claude session to copy')
  const out = []
  for (let i = 0; i < n; i++) {
    const t = templates[i % templates.length]
    if (i < templates.length) { out.push({ session: { ...t }, from: null }); continue }
    out.push({
      session: { ...t, id: sessionIdFor(i), resumeUuid: uuidFor(i), customName: `${t.customName || t.label} ${i + 1}` },
      from: t.resumeUuid,
    })
  }
  return out
}

/** N plain local terminals made from the seed's terminal-only session, each with its own id (another for each N, so no
 *  run finds what the helper kept of an earlier run's) and name, and with the command that proves its shell. */
function planTerminals(sessions, n) {
  const t = (sessions || []).find((s) => s && s.shellOnly && !s.sshConfig)
  if (!t) throw new Error('the seeded session-state.json has no terminal-only session to copy')
  return Array.from({ length: n }, (_, i) => ({ from: null, session: { ...t, id: hash(`ccc-perf-terminal-${n}-${i}`).slice(0, 24), customName: `shell ${i + 1}`, terminalOptions: { ...t.terminalOptions, command: TERM.COMMAND, args: '' } } }))
}

/** Write JSON so a reader never sees half of it: a temporary file beside it,
 *  then a rename over it (tried again for up to a second while a reader or a
 *  scanner holds the file). fsx (for the unit suite) stands in for fs. */
function writeJsonAtomic(file, value, fsx = fs) {
  const tmp = `${file}.${process.pid}.tmp`
  fsx.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
  for (let i = 0; ; i++) {
    try { fsx.renameSync(tmp, file); return } catch (e) {
      if (i >= 20 || !e || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
}

/**
 * Set the root up. stage: the layout stage-root.js's resolveStage gives
 * (ROOT, DATA, RES, HOME, NPM_BIN, RUNNER), its marker checked. Writes only
 * inside stage.ROOT. Returns what it did, for the log.
 */
function generate(argv, stage) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const inRoot = (p) => { if (!S.inside(p, stage.ROOT)) throw new S.StageRefusal(`${p} is outside the staging root`); return p }
  const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
  const writeJson = (p, v) => { fs.mkdirSync(path.dirname(inRoot(p)), { recursive: true }); writeJsonAtomic(inRoot(p), v) }
  const remove = (p) => S.removeNoFollow(inRoot(p))
  const CONFIG = path.join(stage.RES, 'CONFIG')
  const said = []
  const say = (s) => { said.push(s); console.log(s) }

  const mode = opt('--mode')
  if (mode !== undefined && !MODES.includes(mode)) throw new S.StageRefusal(`--mode is idle or busy (or fill, or busy-nohooks: busy with no hook event sent), not ${mode}`)
  const loadArg = opt('--load')
  let load
  if (loadArg !== undefined && loadArg !== 'off') { try { load = parseLoadSpec(loadArg, stage.ROOT) } catch (e) { throw new S.StageRefusal(e.message) } }
  const off = opt('--off')
  if (off !== undefined && off !== 'none' && !OFF_SETTING[off]) throw new S.StageRefusal(`--off is none, ${Object.keys(OFF_SETTING).join(', ')}; not ${off}`)
  const terminals = opt('--terminals')
  if (terminals !== undefined && opt('--n') !== undefined) throw new S.StageRefusal('--terminals and --n are two lists of sessions: give one')
  const nArg = terminals !== undefined ? terminals : opt('--n')
  const n = nArg === undefined ? null : Number(nArg)
  if (nArg !== undefined && (!Number.isInteger(n) || n < 1 || n > MAX_SESSIONS)) throw new S.StageRefusal(`--n is a whole number from 1 to ${MAX_SESSIONS}, not ${nArg}`)

  if (n !== null) {
    // The state every run starts from: kept the first time, put back every time.
    const stateFile = path.join(CONFIG, 'session-state.json')
    const templateFile = path.join(stage.RUNNER, 'perf-seed-session-state.json')
    const pristine = path.join(stage.RUNNER, 'perf-pristine')
    const projects = path.join(stage.HOME, '.claude', 'projects')
    if (!fs.existsSync(templateFile)) {
      const seeded = readJson(stateFile)
      if ((seeded.sessions || []).some((s) => s.id === sessionIdFor(claudeTemplates(seeded.sessions).length))) throw new S.StageRefusal('session-state.json already holds harness copies: re-seed the root')
      remove(pristine)
      fs.mkdirSync(inRoot(path.join(pristine, 'db')), { recursive: true })
      if (fs.existsSync(projects)) fs.cpSync(projects, inRoot(path.join(pristine, 'projects')), { recursive: true })
      for (const f of DB_FILES) if (fs.existsSync(path.join(stage.DATA, f))) fs.copyFileSync(path.join(stage.DATA, f), inRoot(path.join(pristine, 'db', f)))
      fs.writeFileSync(inRoot(path.join(pristine, '.done')), new Date().toISOString() + '\n')
      writeJson(templateFile, seeded)
      say('kept the seeded state every run starts from')
    } else if (!fs.existsSync(path.join(pristine, '.done'))) {
      throw new S.StageRefusal('this root was set up by an older harness (no kept start state): re-seed it')
    }
    remove(projects)
    if (fs.existsSync(path.join(pristine, 'projects'))) fs.cpSync(path.join(pristine, 'projects'), inRoot(projects), { recursive: true })
    for (const f of DB_FILES) {
      remove(path.join(stage.DATA, f))
      if (fs.existsSync(path.join(pristine, 'db', f))) fs.copyFileSync(path.join(pristine, 'db', f), inRoot(path.join(stage.DATA, f)))
    }
    say('transcripts and databases put back as seeded')

    const seeded = readJson(templateFile).sessions
    const templates = claudeTemplates(seeded)
    const planned = terminals !== undefined ? planTerminals(seeded, n) : planSessions(templates, n)
    const record = []
    for (const { session, from } of planned) {
      const dir = path.join(projects, slugOf(session.resumeCwd || session.workingDirectory))
      const file = path.join(dir, `${session.resumeUuid}.jsonl`)
      if (from && !fs.existsSync(file)) {
        const src = path.join(dir, `${from}.jsonl`)
        if (fs.existsSync(src)) {
          const text = fs.readFileSync(src, 'utf8').split(from).join(session.resumeUuid)
          fs.mkdirSync(inRoot(dir), { recursive: true })
          fs.writeFileSync(inRoot(file), text)
        }
      }
      record.push({ id: session.id, resumeUuid: session.resumeUuid, cwd: session.resumeCwd || session.workingDirectory, model: (session.claudeOptions && session.claudeOptions.model) || null, transcript: fs.existsSync(file) ? file : null })
    }
    const sessions = planned.map((p) => p.session)
    writeJson(stateFile, { sessions, activeSessionId: sessions[0].id, savedAt: Date.now() - 60 * 1000 })
    writeJson(path.join(stage.RUNNER, 'perf-sessions.json'), { n, at: new Date().toISOString(), sessions: record })
    // The fake CLI draws a copy as the seeded session it was made from, and names its own transcript.
    const fakeStage = path.join(stage.NPM_BIN, 'fake-stage.json')
    if (!fs.existsSync(fakeStage)) throw new S.StageRefusal(`no ${fakeStage}: seed the root first`)
    writeJson(fakeStage, { ...readJson(fakeStage), copies: Object.fromEntries(planned.filter((p) => p.from).map((p) => [p.session.resumeUuid, p.from])) })
    say(terminals !== undefined ? `${n} plain terminals written`
      : `${n} Claude sessions written (${Math.min(n, templates.length)} seeded, ${n - Math.min(n, templates.length)} copies; ${record.filter((r) => r.transcript).length} with a transcript)`)
  }

  if (loadArg !== undefined) {
    const file = path.join(stage.NPM_BIN, 'fake-stage.json')
    if (!fs.existsSync(file)) throw new S.StageRefusal(`no ${file}: seed the root first`)
    const next = { ...readJson(file) }
    if (load) next.load = load
    else delete next.load
    writeJson(file, next)
    say(load ? `load ${JSON.stringify({ ...load, root: undefined })}` : 'load off')
  }

  if (mode) {
    const file = path.join(stage.NPM_BIN, 'fake-stage.json')
    if (!fs.existsSync(file)) throw new S.StageRefusal(`no ${file}: seed the root first`)
    writeJson(file, { ...readJson(file), mode })
    say(`mode ${mode}`)
  }

  if (off !== undefined) {
    const file = path.join(CONFIG, 'settings.json')
    const settings = readJson(file)
    for (const [svc, key] of Object.entries(OFF_SETTING)) settings[key] = svc !== off
    writeJson(file, settings)
    say(`services: ${Object.entries(OFF_SETTING).map(([s, k]) => `${s} ${settings[k] ? 'on' : 'OFF'}`).join(', ')}`)
  }
  return said
}

module.exports = { planSessions, claudeTemplates, sessionIdFor, uuidFor, writeJsonAtomic, generate, parseLoadSpec, OFF_SETTING, MODES, MAX_SESSIONS, DB_FILES, LOAD_KEYS }

if (require.main === module) {
  try {
    const stage = S.resolveStage(process.env)
    S.ensureMarker(stage.ROOT, { create: false })
    generate(process.argv.slice(2), stage)
  } catch (e) {
    if (e instanceof S.StageRefusal) { console.error('refusing: ' + e.message); process.exit(2) }
    console.error(e && e.stack ? e.stack : e)
    process.exit(1)
  }
}
