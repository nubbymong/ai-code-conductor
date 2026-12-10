// 2.1.3-beta.34 (freeze tracking, item 4): was it the PC or only the app?
//
// On a Windows PC with PoolWatch installed (its data folder under
// %ProgramData%\PoolWatch), a freeze record carries PoolWatch's own samples
// and findings for the freeze's minutes, so it says whether the whole PC was
// slow then (its probes ran late, every core was busy) or only the app. Read
// only: each file is opened for reading, only its last TAIL_BYTES are read,
// and nothing is ever written, moved or removed there. Only figures and
// kinds are kept: a finding's title, details, program and process id (which
// can name programs and command lines) never are. PoolWatch keeps the day's
// samples only with its Detailed recording on; without them the reading
// says so (detailed: false). Its own guide (AGENTS.md there) describes:
//   data\<yyyyMMdd>\lag.csv      time, timer_ms, message_ms, file_ms, dwm_missed, ...
//   data\<yyyyMMdd>\load.csv     time, cpu_fraction, run_queue, cores, ...
//   data\<yyyyMMdd>\findings.jsonl  one JSON object a line: time, kind, severity, ...
// and that a day's rows of one CSV file can go on in a numbered file next to
// it (lag-2.csv, then lag-3.csv), when an update changed its columns or
// another program refused its open: they are read together, each by its own
// header row (the guide's column order when a header does not name every
// column read), and the rows ordered by their time. The rows kept are those
// nearest the freeze; whether the PC lagged is judged on every row in the
// window.
import * as path from 'node:path'
import { promises as fsp } from 'node:fs'

/** Bytes read from the end of each file. */
export const TAIL_BYTES = 256 * 1024
/** Bytes read from the start of a file bigger than TAIL_BYTES, for its header. */
const HEAD_BYTES = 4 * 1024
/** A day's numbered files read at most (lag-2.csv .. lag-9.csv). */
const MAX_PARTS = 8
/** Rows kept of each kind. */
const MAX_ROWS = 10
/** A probe this late (ms) means the PC itself was slow. */
export const PC_LAG_MS = 1_000
/** The window around a freeze that its samples are taken from. */
const MARGIN_MS = 60_000

export interface PoolWatchReading {
  /** Any day folder with samples was there (Detailed recording on). */
  detailed: boolean
  lag: Array<{ time: string; timerMs: number | null; messageMs: number | null; fileMs: number | null; dwmMissed: number | null }>
  load: Array<{ time: string; cpu: number | null; runQueue: number | null }>
  findings: Array<{ time: string; kind: string; severity: string }>
  /** A lag sample in the window ran PC_LAG_MS late or more: the PC was slow;
   *  false: samples, none late; null: no lag sample in the window. */
  pcLagged: boolean | null
}

interface ReadFs {
  stat(p: string): Promise<{ isDirectory(): boolean; size: number }>
  open(p: string, flags: 'r'): Promise<{ read(buf: Buffer, off: number, len: number, pos: number): Promise<{ bytesRead: number }>; close(): Promise<void> }>
}

/** PoolWatch's data folder on this PC, or null off Windows. */
export function poolWatchDir(env: Record<string, string | undefined> = process.env, platform: string = process.platform): string | null {
  if (platform !== 'win32') return null
  return path.win32.join(env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData', 'PoolWatch')
}

const two = (n: number) => String(n).padStart(2, '0')
/** The day folders a span's times fall in: local and UTC dates, both ends. */
export function dayFolders(fromMs: number, toMs: number): string[] {
  const out = new Set<string>()
  for (const t of [fromMs, toMs]) {
    const d = new Date(t)
    out.add(`${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`)
    out.add(`${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}`)
  }
  return [...out]
}

async function tail(fs: ReadFs, file: string): Promise<string | null> {
  const r = await tailAndHead(fs, file)
  return r ? r.text : null
}

/** A file's last TAIL_BYTES (its partial first line dropped) and its first
 *  line; null when it is not there. */
async function tailAndHead(fs: ReadFs, file: string): Promise<{ text: string; first: string } | null> {
  let st: { size: number }
  try { st = await fs.stat(file) } catch { return null }
  const len = Math.min(st.size, TAIL_BYTES)
  if (len <= 0) return { text: '', first: '' }
  const fh = await fs.open(file, 'r')
  try {
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, st.size - len)
    const text = buf.subarray(0, bytesRead).toString('utf8')
    if (st.size <= len) return { text, first: text.split(/\r?\n/, 1)[0] ?? '' }
    const hlen = Math.min(st.size, HEAD_BYTES)
    const hbuf = Buffer.alloc(hlen)
    const head = await fh.read(hbuf, 0, hlen, 0)
    // A tail cut mid-line drops its first, partial line.
    return { text: text.slice(text.indexOf('\n') + 1), first: hbuf.subarray(0, head.bytesRead).toString('utf8').split(/\r?\n/, 1)[0] ?? '' }
  } finally {
    await fh.close()
  }
}

/** A day's rows of one CSV file: the file and its numbered files, each
 *  read by its own header; each row as the time and the named columns'
 *  cells, in `names` order. */
async function readDayCsv(fs: ReadFs, folder: string, base: string, names: string[]): Promise<Array<{ time: string; cells: Array<string | undefined> }>> {
  const out: Array<{ time: string; cells: Array<string | undefined> }> = []
  for (let part = 1; part <= MAX_PARTS + 1; part++) {
    const file = path.win32.join(folder, part === 1 ? `${base}.csv` : `${base}-${part}.csv`)
    const r = await tailAndHead(fs, file).catch(() => null)
    if (!r) {
      // The base file may be missing while a numbered one is there; the
      // numbered ones run on from 2 with no gap.
      if (part === 1) continue
      break
    }
    const header = r.first.split(',').map((c) => c.trim().toLowerCase())
    const named = /^time$/i.test(header[0] ?? '') && names.every((n) => header.includes(n))
    const at = named ? names.map((n) => header.indexOf(n)) : names.map((_, i) => i + 1)
    const timeAt = named ? header.indexOf('time') : 0
    for (const c of rowsByPosition(r.text)) out.push({ time: c[timeAt] ?? '', cells: at.map((i) => c[i]) })
  }
  return out
}

/** The rows in the freeze's window: whether any says the PC lagged is judged
 *  on all of them; the MAX_ROWS nearest the freeze are kept, in time order. */
function nearest<T extends { time: string }>(rows: T[], from: number, to: number): T[] {
  const dist = (t: string) => {
    const ms = Date.parse(t)
    return ms < from ? from - ms : ms > to ? ms - to : 0
  }
  return rows
    .map((r, i) => ({ r, i, d: dist(r.time) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, MAX_ROWS)
    .map((x) => x.r)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
}

const num = (v: string | undefined): number | null => {
  const n = Number(v)
  return v !== undefined && v.trim() !== '' && Number.isFinite(n) ? n : null
}
const inWindow = (t: string, from: number, to: number): boolean => {
  const ms = Date.parse(t)
  return Number.isFinite(ms) && ms >= from - MARGIN_MS && ms <= to + MARGIN_MS
}
/** A time as the reading keeps it: an ISO-like string, nothing else. */
const timeText = (t: unknown): string => String(t ?? '').replace(/[^0-9TZ:.+-]/g, '').slice(0, 40)

/** The rows of a CSV, cells by position as the guide lists them; its header
 *  line (a tail has none) is dropped. */
function rowsByPosition(text: string): string[][] {
  return text.split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split(',').map((c) => c.trim()))
    .filter((cells) => cells.length > 1 && !/^time$/i.test(cells[0] ?? ''))
}

/** PoolWatch's samples and findings for the span from `fromMs` to `toMs`
 *  (Date.now() times); null when PoolWatch is not installed (or not Windows). */
export async function readPoolWatch(fromMs: number, toMs: number, opts: { dir?: string | null; fs?: ReadFs } = {}): Promise<PoolWatchReading | null> {
  const dir = opts.dir === undefined ? poolWatchDir() : opts.dir
  if (!dir) return null
  const fs: ReadFs = opts.fs ?? (fsp as unknown as ReadFs)
  try {
    if (!(await fs.stat(dir)).isDirectory()) return null
  } catch {
    return null
  }
  const out: PoolWatchReading = { detailed: false, lag: [], load: [], findings: [], pcLagged: null }
  const lagRows: PoolWatchReading['lag'] = []
  const loadRows: PoolWatchReading['load'] = []
  for (const day of dayFolders(fromMs, toMs)) {
    const folder = path.win32.join(dir, 'data', day)
    try { if (!(await fs.stat(folder)).isDirectory()) continue } catch { continue }
    out.detailed = true
    for (const { time, cells: c } of await readDayCsv(fs, folder, 'lag', ['timer_ms', 'message_ms', 'file_ms', 'dwm_missed'])) {
      if (!inWindow(time, fromMs, toMs)) continue
      lagRows.push({ time: timeText(time), timerMs: num(c[0]), messageMs: num(c[1]), fileMs: num(c[2]), dwmMissed: num(c[3]) })
    }
    for (const { time, cells: c } of await readDayCsv(fs, folder, 'load', ['cpu_fraction', 'run_queue'])) {
      if (!inWindow(time, fromMs, toMs)) continue
      loadRows.push({ time: timeText(time), cpu: num(c[0]), runQueue: num(c[1]) })
    }
    const findings = await tail(fs, path.win32.join(folder, 'findings.jsonl')).catch(() => null)
    for (const line of findings ? findings.split(/\r?\n/) : []) {
      if (out.findings.length >= MAX_ROWS || !line.trim()) continue
      let f: Record<string, unknown>
      try { f = JSON.parse(line) as Record<string, unknown> } catch { continue }
      if (!f || typeof f !== 'object' || !inWindow(String(f.time ?? ''), fromMs, toMs)) continue
      out.findings.push({ time: timeText(f.time), kind: String(f.kind ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40), severity: String(f.severity ?? '').replace(/[^A-Za-z]/g, '').slice(0, 16) })
    }
  }
  if (lagRows.length > 0) {
    out.pcLagged = lagRows.some((r) => Math.max(r.timerMs ?? 0, r.messageMs ?? 0, r.fileMs ?? 0) >= PC_LAG_MS)
  }
  out.lag = nearest(lagRows, fromMs, toMs)
  out.load = nearest(loadRows, fromMs, toMs)
  return out
}
