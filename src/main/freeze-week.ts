// 2.1.3-beta.40 (FRZ40 PR 4): the week's freezes, grouped by cause.
//
// freezes.jsonl had every freeze and nothing said which one kept coming back:
// in four days one read of settings.json from one timer froze the app 13 times
// for 178 s, and it took a person reading the file to see it. This groups the
// seven days of freezes.jsonl by cause (what was in flight and where it was
// called from; the CPU's word when nothing was in flight), says which causes
// repeat (3 times or 60 s in the week) and which are new (the week before had
// none), and reads freeze-counts.jsonl for a background process that used over
// 5 % of a core for six hours in a row (the usage index's worker used 9.3 % for
// 30 hours before anything showed it). Services, Advanced says the week's total
// in one line (This week, 2.1.3-beta.43) whose Copy carries the rows, and on a
// beta the Services part of the title bar says Slow for a raised cause.
//
// What a row may say: a label is the name of one of the app's own files or
// programs (a fixed list below), an IPC channel or a name in the app's own code,
// with every id masked (a long digit or hex run, a GUID): never a folder, an
// account, a machine or a session. A file that is not on the list reads 'a json
// file' (or 'a file'); a name with no dot reads 'a folder' for a file call, and
// 'a program' for a start or a run of one that is not on the list of programs the app starts.
//
// Only the running build raises (2.1.3-beta.42): each record of freezes.jsonl and each hourly line of
// freeze-counts.jsonl carries the build that wrote it (app). A row counts the week's freezes of every
// build, so the rows still list what an older build did; the raise counts the running build's alone
// (its 3 freezes or 60 s, its six hot hours in a row), because a cause an update has fixed would else
// keep the Services part saying Slow until the week had run out. A record with no app is an older one:
// its row, never the raise. A freeze or an hour that arrives after the start is the running build's.
//
// Never raised: a window freeze (Window), a freeze whose cause is the PC being
// busy (PC busy), and the window's, the GPU's and the main process's CPU (they
// are the user's work: listed when hot, never raised). A cause the freeze
// record could not name (Not tracked) is a cause like any other.
//
// The read is once, at the start. The file read is asynchronous (each file by a
// tail of at most 4 MB through the async file API); the split and the parse are
// on the main thread, one file to a turn, and a line is parsed only when its
// time (read from the line's own head) is within the 14 days a week and the
// week before need (a full 4 MB tail of hourly lines held the thread 15.7 ms
// at most, measured by the review). Every build reads it (2.1.3-beta.43: the
// line is on every build), and only a beta raises a cause. Freezes after the start
// arrive through noteFreezeForWeek, and each hour's processes through
// noteHourlyProcs.
import * as path from 'node:path'
import { promises as fsp } from 'node:fs'
import { WEEK_ROWS_MAX, type WeekRow, type WeekTotal } from '../shared/service-health'
import { readRecordLine, shortWhat, type FreezeRecord } from './freeze-record'

export const DAY_MS = 24 * 3_600_000
/** The week a row counts. */
export const WEEK_MS = 7 * DAY_MS
/** At most this many rows are sent. */
export const WEEK_ROWS = WEEK_ROWS_MAX
/** A cause is raised at this many freezes in the week... */
export const RAISE_TIMES = 3
/** ...or this much frozen time in it. */
export const RAISE_MS = 60_000
/** A process is hot over this share of one core... */
export const HOT_SHARE = 0.05
/** ...and raised after this long in a row. */
export const HOT_RUN_MS = 6 * 3_600_000
/** Two hourly lines are one run when the second's span begins within this of the first's end. */
const CONTIGUOUS_MS = 10 * 60_000
/** A run is its hours less this (the timer is not exact). */
const RUN_SLACK_MS = 60_000
/** Each file is read by at most this tail. */
export const READ_TAIL_MAX = 4 * 1024 * 1024
/** A cause that is never raised. */
const NEVER_RAISED = new Set(['PC busy', 'Window'])
/** A process whose CPU is the user's own work: listed, never raised. */
const NEVER_RAISED_PROCESS = new Set(['Browser', 'GPU', 'Tab'])
const KEEP_RECORDS = 2_000
const KEEP_HOURS = 24 * 15
const CAUSE_MAX = 100
/** An hourly line keeps the first this many characters of a build's name (sync-call-counts.ts), and so does a freeze record
 *  shrunk to its last step (freeze-record.ts boundRecord); any other record names the whole version. So the week compares the
 *  first this many characters of both sides (appOf). */
const APP_MAX = 40

// ── The cause ───────────────────────────────────────────────────────────────

/** The kinds of file a row may say it was one of. */
const FILE_EXT = new Set(['json', 'jsonl', 'db', 'sqlite', 'log', 'tmp', 'dll', 'js', 'cjs', 'mjs', 'ts', 'txt', 'lock', 'yml', 'yaml', 'toml', 'node', 'dat', 'bin', 'css', 'png', 'jpg'])
/** A program's extension: a row says 'a program'. */
const PROGRAM_EXT = new Set(['exe', 'cmd', 'bat', 'com', 'ps1', 'sh'])
/** What is left of a subject that is not a name: 'one folder', '# blanks', '# KB'. */
const PHRASE = /^(?:#|one|an?|the|each|all)(?: (?:blanks?|folders?|files?|KB|MB|bytes|B))?$/

/** The app's own fixed file names, which a row may name as they are. A file's name can hold a person's
 *  own words (an account's address, a project, a host): anything not on this list reads as a file of
 *  its kind, never by name. */
const KNOWN_FILES = new Set([
  '.backup-complete.json', '.claude.json', '.credentials.json', '.mcp.json', 'account-dashboard.json', 'account-web-sessions.json', 'accounts.json',
  'app-meta.json', 'app-run.json', 'app-running.json', 'app.log', 'bindings.json', 'browser.json', 'canvas.json', 'carry-marks.json',
  'catalogue.json', 'claude-authority-manifest.json', 'cloud-agents.json', 'command-bar-ui.json', 'command-sections.json', 'commands.json',
  'conductor-secret.json', 'conductor-shim.log', 'config-accounts.json', 'config-groups.json', 'config-sections.json', 'configs.json',
  'decision-inbox.json', 'excalidraw.json', 'feature-state.json', 'findings.jsonl', 'freeze-counts.jsonl', 'freezes.jsonl', 'github-cache.json',
  'github-config.json', 'hang-heartbeat.json', 'history.jsonl', 'hook.json', 'hooks.json', 'index.json', 'keybindings.json', 'kpi-extraction-failure.json',
  'kpis.json', 'logging-gaps.json', 'logs.db', 'magic-buttons.json', 'manifest.json', 'mcp.json', 'memory-reads.json', 'model-data.json',
  'model-pricing.json', 'openai-model-pricing.json', 'package.json', 'pick.json', 'platform-config.json', 'plugin.json', 'profiles.json', 'registry-overlay.json',
  'registry.json', 'remote-machines.json', 'report.json', 'reviews.json', 'rules.json', 'sandbox_users.json', 'sentinel-state.json', 'session-accounts.json',
  'session-state.json', 'settings.json', 'settings.local.json', 'setup_marker.json', 'source-hash.json', 'ssh-credentials.json', 'standing-approvals.json',
  'tab-launch-accounts.json', 'tokenomics.db', 'transcripts.db', 'upgrade-move.json', 'ccc-usage-pause.json', 'usage-history.json', 'usage-snapshots.json',
  'usage-tracking.json', 'vision-global.json', 'vision-started.json', 'window-state.json',
])
/** A file named by a fixed prefix and the rest of a name that holds an id or an address: the prefix and a mark. */
const FILE_PREFIXES = ['rollout-', 'ccc-usage-cache-']
/** The programs src/main starts itself (each has a start site there) and a row may name, without their extension.
 *  Any other program reads as "a program", also one the app's own text mentions but never starts. */
const KNOWN_PROGRAMS = new Set([
  'aicc-helper', 'bash', 'claude', 'cmd', 'gh', 'git', 'icacls', 'node', 'open', 'ping', 'powershell', 'ps', 'reg', 'sh', 'ssh', 'taskkill', 'which', 'whoami', 'zsh',
])

/** Every id out: a GUID, a run of 8 or more hex digits, a run of 2 or more digits; a date or id
 *  made of such pieces collapses to one mark. */
function maskIds(s: string): string {
  let t = s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '#')
    .replace(/[0-9a-f]{8,}/gi, '#')
    .replace(/\d{2,}/g, '#')
  for (let prev = ''; prev !== t;) { prev = t; t = t.replace(/#(?:[-_:T]#)+/g, '#') }
  return t
}

/** A subject (the part after 'of' or 'on'): the name of one of the app's own files or programs, else a
 *  phrase of the app's own, else the kind of thing it was ('a json file', 'a program', 'a folder').
 *  `program` is true when the label is a start or a run of something: a name with no extension then
 *  is a program the app does not name, never a folder (a bare name is a folder only for a file call),
 *  and a name with a space or another unusual character, or an extension that is not a kind of file
 *  the list knows, is a program too, never a file. */
function subjectOf(raw: string, program = false): string {
  // eslint-disable-next-line no-control-regex
  let s = raw.replace(/[\x00-\x1f\x7f]/g, '').trim()
  const cut = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'))
  if (cut >= 0) s = s.slice(cut + 1)
  s = maskIds(s)
  if (PHRASE.test(s)) return s
  if (!/^[\w#.-]+$/.test(s)) return program ? 'a program' : 'a file'
  const lower = s.toLowerCase()
  const dot = lower.lastIndexOf('.')
  const ext = dot > 0 ? lower.slice(dot + 1) : ''
  if (KNOWN_FILES.has(lower)) return lower
  if (KNOWN_PROGRAMS.has(lower) || (PROGRAM_EXT.has(ext) && KNOWN_PROGRAMS.has(lower.slice(0, dot)))) return lower
  const prefix = FILE_PREFIXES.find((p) => lower.startsWith(p))
  if (prefix) return `${prefix}#${FILE_EXT.has(ext) ? `.${ext}` : ''}`
  if (dot <= 0) return program ? 'a program' : 'a folder'
  if (PROGRAM_EXT.has(ext)) return 'a program'
  if (FILE_EXT.has(ext)) return `a ${ext} file`
  return program ? 'a program' : 'a file'
}

/** An operation's label as a row says it. */
export function labelOf(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const label = String(raw ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/^fs\./, '').trim()
  const m = /^(.*?\b(?:of|on) )(.+)$/.exec(label)
  const text = m ? `${maskIds(m[1])}${subjectOf(m[2], /^(?:start|run) of /.test(label))}` : maskIds(label.replace(/[\\/]+/g, ' ').trim())
  return text.slice(0, 80)
}

const FRAME = /^(.*) \((.*):(\d+)\)$/
const APP_SCRIPT = /\.(?:[cm]?js|[jt]sx?)$/i
/** The chunk the app's timing wrappers are bundled in (its name carries a hash that changes with each build). */
const TIMING_CHUNK = /^loop-stall-monitor/i
/** A frame name that says nothing of who called: an anonymous function, a getter, the app's own timing
 *  and IPC wrappers, and the names a callback is given in a bundle (a timer's own callback is `run`). */
const GENERIC_FRAME = /^(?:\(.*\)|(?:get|set) .*|clock|mainthreadclock|runtimed\w*|timedstart|timedhandler|func|run|handler|callback|cb|fn|next|then|resolve|reject|apply|call|emit|listener|executor|wrapper|anonymous)$/i

/** A frame's function name as a row says it: the bundler's own number off its end (`run2` is `run`),
 *  ids masked. */
function frameNameOf(raw: string): string {
  const base = raw.trim().replace(/^(.*[A-Za-z_$])\d{1,2}$/, '$1')
  return maskIds(base)
}

/** Where the stall was called from: the name of the outermost frame in the app's own code that names a
 *  caller (the entry the work came in by), skipping what only wraps a call (a timing wrapper, a getter,
 *  an anonymous function, a timer's `run`). The innermost is the helper every caller shares, so it would
 *  put different callers in one cause. Null when no frame names one. */
function originOf(rec: FreezeRecord): string | null {
  const st = rec.stack
  const frames = st && typeof st === 'object' && Array.isArray(st.frames) ? st.frames : []
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i]
    const m = typeof f === 'string' ? FRAME.exec(f) : null
    if (!m) continue
    const script = (m[2].split(/[\\/]/).pop() ?? '').replace(/^node:/, '')
    if (!APP_SCRIPT.test(script) || TIMING_CHUNK.test(script)) continue
    const fn = frameNameOf(m[1])
    if (GENERIC_FRAME.test(fn) || !/^[A-Za-z_$][\w$.<>#]*$/.test(fn)) continue
    return fn.slice(0, 40)
  }
  return null
}

/** The operation a freeze waited on: the innermost file or program in flight (a call under an IPC call is
 *  what the call waited on), else the IPC call, else the slowest call it saw. */
function opLabelOf(rec: FreezeRecord): string {
  const labels = (rec.inFlight ?? []).map((o) => o.label).filter((l): l is string => typeof l === 'string' && l !== '')
  const under = [...labels].reverse().find((l) => !/^ipc /.test(l))
  return under ?? labels[0] ?? rec.slowest?.label ?? ''
}

/** The cause of one freeze: 'existsSync of settings.json from readWatchdogSettings'; a stack with no
 *  caller named says ', no named caller', none at all ', no stack'; nothing in flight reads as the
 *  freeze's short form does (shortWhat: App, PC busy, Not tracked). */
export function causeOf(rec: FreezeRecord): string {
  if (rec.kind === 'window') return 'Window'
  const op = opLabelOf(rec)
  if (!op) return shortWhat(rec)
  const label = labelOf(op)
  const origin = originOf(rec)
  const frames = rec.stack && typeof rec.stack === 'object' && Array.isArray(rec.stack.frames) ? rec.stack.frames : []
  const note = frames.length > 0 ? ', no named caller' : ', no stack'
  return (origin ? `${label} from ${origin}` : `${label}${note}`).slice(0, CAUSE_MAX)
}

// ── The week ────────────────────────────────────────────────────────────────

/** What is kept of one freeze: `app` is the build that wrote it, absent for a record that names none. */
export interface WeekFreeze { atMs: number; ms: number; cause: string; app?: string }
/** What is kept of one hourly line's process rows: [label, CPU seconds in the span, working set MB]; `app` as above. */
export interface HourlyProcs { atMs: number; fromMs: number; rows: Array<[string, number, number]>; app?: string }

/** The build a record names as its writer, as the files keep it (at most APP_MAX characters); undefined when it names none. */
function appOf(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v.slice(0, APP_MAX) : undefined
}

export function lightOf(rec: FreezeRecord): WeekFreeze {
  const app = appOf(rec.app)
  return { atMs: rec.atMs, ms: rec.ms, cause: causeOf(rec), ...(app ? { app } : {}) }
}

interface Hot { times: number; ms: number }

/** Each label's runs of hot hours that last HOT_RUN_MS: its hours in them. */
function hotProcesses(hours: readonly HourlyProcs[]): Map<string, Hot> {
  const sorted = [...hours].sort((a, b) => a.atMs - b.atMs)
  const labels = new Set<string>()
  for (const h of sorted) for (const r of h.rows) labels.add(r[0])
  const out = new Map<string, Hot>()
  for (const label of labels) {
    let run: number[] = []
    let runMs = 0
    let lastAt = Number.NaN
    const close = () => {
      if (runMs >= HOT_RUN_MS - RUN_SLACK_MS) {
        const o = out.get(label) ?? { times: 0, ms: 0 }
        o.times += run.length
        o.ms += runMs
        out.set(label, o)
      }
      run = []
      runMs = 0
    }
    for (const h of sorted) {
      const span = h.atMs - h.fromMs
      const row = h.rows.find((r) => r[0] === label)
      const hot = !!row && span > 0 && row[1] > HOT_SHARE * (span / 1000)
      if (run.length > 0 && !(Math.abs(h.fromMs - lastAt) <= CONTIGUOUS_MS)) close()
      if (hot) { run.push(h.atMs); runMs += span } else close()
      lastAt = h.atMs
    }
    close()
  }
  return out
}

export interface WeekReading { rows: WeekRow[]; raise: string[]; total: WeekTotal }

/** The week's rows and the causes raised in it, at `now`. A row counts every build's freezes and hours; a cause is
 *  raised by `running`'s own alone (a record or an hour that names another build, or none, is for the row only). */
export function weekOf(freezes: readonly WeekFreeze[], hours: readonly HourlyProcs[], now: number, running: string): WeekReading {
  const mine = appOf(running)
  const recent = new Map<string, { times: number; ms: number; ownTimes: number; ownMs: number }>()
  const before = new Set<string>()
  let baseline = false
  for (const f of freezes) {
    if (f.atMs > now + 3_600_000) continue
    const age = now - f.atMs
    if (age <= WEEK_MS) {
      const g = recent.get(f.cause) ?? { times: 0, ms: 0, ownTimes: 0, ownMs: 0 }
      g.times++
      g.ms += f.ms
      if (mine !== undefined && f.app === mine) { g.ownTimes++; g.ownMs += f.ms }
      recent.set(f.cause, g)
    } else if (age <= 2 * WEEK_MS) {
      baseline = true
      before.add(f.cause)
    }
  }
  // Every freeze of the seven days, taken before the rows are cut: the total is the freezes', never the rows'.
  const total = { times: 0, ms: 0 }
  for (const g of recent.values()) { total.times += g.times; total.ms += g.ms }
  const freezeRows: Array<WeekRow & { raised: boolean }> = [...recent].map(([cause, g]) => ({
    cause, times: g.times, ms: g.ms,
    ...(baseline && !before.has(cause) ? { isNew: true as const } : {}),
    raised: !NEVER_RAISED.has(cause) && (g.ownTimes >= RAISE_TIMES || g.ownMs >= RAISE_MS),
  }))
  freezeRows.sort((a, b) => b.ms - a.ms)
  const week = hours.filter((h) => now - h.atMs <= WEEK_MS && h.atMs <= now + 3_600_000)
  // The row has every hour; the raise has the running build's hours alone, so the six it needs are its own.
  const ownHot = hotProcesses(mine === undefined ? [] : week.filter((h) => h.app === mine))
  const processRows: Array<WeekRow & { raised: boolean }> = [...hotProcesses(week)].map(([label, h]) => ({
    cause: `${label} CPU`.slice(0, CAUSE_MAX), times: h.times, ms: h.ms,
    raised: !NEVER_RAISED_PROCESS.has(label.split(' ')[0]) && ownHot.has(label),
  }))
  processRows.sort((a, b) => b.ms - a.ms)
  const all = [...freezeRows, ...processRows]
  // Cut to the rows that fit: the raised first, then the longest; shown in the order they were grouped.
  const keep = new Set([...all].sort((a, b) => (Number(b.raised) - Number(a.raised)) || (b.ms - a.ms)).slice(0, WEEK_ROWS))
  const shown = all.filter((r) => keep.has(r))
  return {
    rows: shown.map(({ raised: _r, ...row }) => row),
    raise: shown.filter((r) => r.raised).map((r) => r.cause),
    total,
  }
}

// ── Reading the files ───────────────────────────────────────────────────────

export interface FreezeWeekDeps {
  /** The folder app.log is in. */
  logDir: () => string
  /** The running build's version, from the one place the freeze record's own `app` field comes from (index.ts): a record
   *  or an hour that names it can raise; every other is listed and never raises. */
  version: string
  /** Whether a cause can be raised (a beta). Every build reads the week; one that raises none says no cause and no
   *  whole read, so the title bar's seen list is left as it was. */
  raise: boolean
  wallNow?: () => number
  /** The last `maxBytes` of a file (through the async file API); null when it is not there. */
  readTail?: (file: string, maxBytes: number) => Promise<{ text: string; truncated: boolean } | null>
  /** The week changed (the file was read; an hour's processes came in). */
  changed?: () => void
}

const FREEZES_FILE = 'freezes.jsonl'
const COUNTS_FILE = 'freeze-counts.jsonl'
const ROTATIONS = 3

/** Null only for a file that is not there. An open that fails any other way (a file held by another program, no right to it)
 *  throws, so the week is not said to be read whole when a file was never read. */
async function readTailAsync(file: string, maxBytes: number): Promise<{ text: string; truncated: boolean } | null> {
  let fh: Awaited<ReturnType<typeof fsp.open>>
  try { fh = await fsp.open(file, 'r') } catch (e) {
    if ((e as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
    throw e
  }
  try {
    const { size } = await fh.stat()
    const len = Math.min(size, maxBytes)
    if (len <= 0) return { text: '', truncated: false }
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, size - len)
    return { text: buf.subarray(0, bytesRead).toString('utf8'), truncated: size > len }
  } finally {
    await fh.close().catch(() => {})
  }
}

const ATMS = /"atMs":(\d{10,16})/
const AT = /"at":"([^"]{10,40})"/

/** The hourly line's process rows, checked; null when the line has none. */
function hourlyOf(line: string, at: number): HourlyProcs | null {
  let r: unknown
  try { r = JSON.parse(line) } catch { return null }
  const o = r as { v?: unknown; procs?: { fromMs?: unknown; rows?: unknown } } | null
  if (!o || typeof o !== 'object' || o.v !== 1 || !o.procs || typeof o.procs.fromMs !== 'number' || !Array.isArray(o.procs.rows)) return null
  const rows: Array<[string, number, number]> = []
  for (const row of o.procs.rows) {
    if (Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'number' && Number.isFinite(row[1]) && row[1] >= 0) rows.push([row[0].slice(0, 40), row[1], typeof row[2] === 'number' && Number.isFinite(row[2]) ? row[2] : 0])
  }
  const app = appOf((o as { app?: unknown }).app)
  return rows.length > 0 && Number.isFinite(o.procs.fromMs) ? { atMs: at, fromMs: o.procs.fromMs, rows, ...(app ? { app } : {}) } : null
}

let deps: FreezeWeekDeps | null = null
let freezes: WeekFreeze[] = []
let hours: HourlyProcs[] = []
let freezeKeys = new Set<string>()
let hourKeys = new Set<number>()
let version = 0
/** The files were read whole at the start: the week is whole, so a cause not raised has left the raise. */
let weekRead = false
/** The freeze files: null while they are read, then whether every one of them was (the total is theirs alone). */
let freezesRead: boolean | null = null
let cached: { v: number; minute: number; value: WeekReading } | null = null

const wall = (): number => deps?.wallNow?.() ?? Date.now()
/** `{ app }` of the running build, as a record keeps it, to spread into what arrives live; nothing when none was given. */
const runningApp = (): { app?: string } => { const app = appOf(deps?.version); return app ? { app } : {} }

function addFreeze(f: WeekFreeze): void {
  const k = `${f.atMs}|${f.cause}`
  if (freezeKeys.has(k)) return
  freezeKeys.add(k)
  freezes.push(f)
  if (freezes.length > KEEP_RECORDS) {
    freezes.sort((a, b) => a.atMs - b.atMs)
    for (const old of freezes.splice(0, freezes.length - KEEP_RECORDS)) freezeKeys.delete(`${old.atMs}|${old.cause}`)
  }
  version++
}

function addHour(h: HourlyProcs): void {
  if (hourKeys.has(h.atMs)) return
  hourKeys.add(h.atMs)
  hours.push(h)
  if (hours.length > KEEP_HOURS) {
    hours.sort((a, b) => a.atMs - b.atMs)
    for (const old of hours.splice(0, hours.length - KEEP_HOURS)) hourKeys.delete(old.atMs)
  }
  version++
}

/** Every line of a file and its rotations whose time is within the 14 days, handed to `take`.
 *  A file that fails to read is passed over, and the next file is read: the answer is false when any file failed
 *  (the week is then not whole), and what the others held stays. */
async function readFiles(d: FreezeWeekDeps, name: string, since: number, timeOf: RegExp, take: (line: string, at: number) => void): Promise<boolean> {
  const read = d.readTail ?? readTailAsync
  const dir = d.logDir()
  let whole = true
  for (let n = 0; n <= ROTATIONS; n++) {
    let tail: Awaited<ReturnType<typeof readTailAsync>>
    try { tail = await read(path.join(dir, n === 0 ? name : `${name}.${n}`), READ_TAIL_MAX) } catch { whole = false; continue }
    if (!tail) continue
    let text = tail.text
    // A tail cut from a longer file starts inside a line.
    if (tail.truncated) { const i = text.indexOf('\n'); text = i >= 0 ? text.slice(i + 1) : '' }
    let sawOld = false
    for (const line of text.split('\n')) {
      const m = line ? timeOf.exec(line) : null
      if (!m) continue
      const at = timeOf === AT ? Date.parse(m[1]) : Number(m[1])
      if (!Number.isFinite(at)) continue
      if (at < since) { sawOld = true; continue }
      take(line, at)
    }
    // The older files hold older lines still.
    if (sawOld) return whole
    // The file's parse is on this thread: give the loop a turn between files.
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  return whole
}

/** Start the week: read the files once, then keep what comes after. Settles once read. */
export async function startFreezeWeek(d: FreezeWeekDeps): Promise<void> {
  forgetWeek()
  deps = d
  const since = wall() - 2 * WEEK_MS
  const mine = d
  let freezesWhole = false
  try {
    // Each file that cannot be read is passed over (readFiles), and the rest is read: what the other files
    // held stays, and the week is said to be read whole only when no file failed.
    freezesWhole = await readFiles(d, FREEZES_FILE, since, ATMS, (line) => {
      const rec = readRecordLine(line)
      if (rec) addFreeze(lightOf(rec))
    })
    const countsWhole = await readFiles(d, COUNTS_FILE, since, AT, (line, at) => {
      const h = hourlyOf(line, at)
      if (h) addHour(h)
    })
    if (deps === mine && freezesWhole && countsWhole) { weekRead = true; version++ }
  } catch {
    // What could not be read leaves the week as it was.
  }
  if (deps === mine) {
    freezesRead = freezesWhole
    try { mine.changed?.() } catch { /* a listener never stops the week */ }
  }
}

/** A freeze recorded now. */
export function noteFreezeForWeek(rec: FreezeRecord): void {
  if (!deps) return
  // A freeze that comes in now was made by this run: it is the running build's whatever its record says.
  try { addFreeze({ ...lightOf(rec), ...runningApp() }) } catch { /* never stops the record */ }
}

/** An hour's processes, as the hourly line carries them: may complete a run of hot hours. */
export function noteHourlyProcs(p: { atMs: number; fromMs: number; rows: ReadonlyArray<readonly [string, number, number]> }): void {
  if (!deps) return
  try {
    const rows = p.rows.filter((r) => typeof r[0] === 'string' && Number.isFinite(r[1])).map((r): [string, number, number] => [String(r[0]).slice(0, 40), r[1], Number.isFinite(r[2]) ? r[2] : 0])
    if (rows.length === 0) return
    addHour({ atMs: p.atMs, fromMs: p.fromMs, rows, ...runningApp() })
    deps.changed?.()
  } catch { /* never stops the hour */ }
}

/** The week as the snapshot carries it: null before the start. `total` is absent while the files are read and null when
 *  the freeze files could not all be read. */
export function freezeWeekNow(): { week: WeekRow[]; raise: string[]; read: boolean; total?: WeekTotal | null } | null {
  if (!deps) return null
  const now = wall()
  const minute = Math.floor(now / 60_000)
  if (!cached || cached.v !== version || cached.minute !== minute) cached = { v: version, minute, value: weekOf(freezes, hours, now, deps.raise ? deps.version : '') }
  return {
    week: cached.value.rows.map((r) => ({ ...r })),
    raise: [...cached.value.raise],
    read: deps.raise && weekRead,
    ...(freezesRead === null ? {} : { total: freezesRead ? { ...cached.value.total } : null }),
  }
}

/** Forget the week (a start begins from nothing). */
function forgetWeek(): void {
  deps = null
  freezes = []
  hours = []
  freezeKeys = new Set()
  hourKeys = new Set()
  version = 0
  weekRead = false
  freezesRead = null
  cached = null
}

/** Test-only: forget the week. */
export function _resetFreezeWeekForTest(): void {
  forgetWeek()
}
