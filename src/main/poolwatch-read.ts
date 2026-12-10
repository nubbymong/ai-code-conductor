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
import * as path from 'node:path'
import { promises as fsp } from 'node:fs'

/** Bytes read from the end of each file. */
export const TAIL_BYTES = 256 * 1024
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
  let st: { size: number }
  try { st = await fs.stat(file) } catch { return null }
  const len = Math.min(st.size, TAIL_BYTES)
  if (len <= 0) return ''
  const fh = await fs.open(file, 'r')
  try {
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, st.size - len)
    const text = buf.subarray(0, bytesRead).toString('utf8')
    // A tail cut mid-line drops its first, partial line.
    return st.size > len ? text.slice(text.indexOf('\n') + 1) : text
  } finally {
    await fh.close()
  }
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
  for (const day of dayFolders(fromMs, toMs)) {
    const folder = path.win32.join(dir, 'data', day)
    try { if (!(await fs.stat(folder)).isDirectory()) continue } catch { continue }
    out.detailed = true
    const lag = await tail(fs, path.win32.join(folder, 'lag.csv')).catch(() => null)
    for (const c of lag ? rowsByPosition(lag) : []) {
      if (out.lag.length >= MAX_ROWS || !inWindow(c[0], fromMs, toMs)) continue
      out.lag.push({ time: timeText(c[0]), timerMs: num(c[1]), messageMs: num(c[2]), fileMs: num(c[3]), dwmMissed: num(c[4]) })
    }
    const load = await tail(fs, path.win32.join(folder, 'load.csv')).catch(() => null)
    for (const c of load ? rowsByPosition(load) : []) {
      if (out.load.length >= MAX_ROWS || !inWindow(c[0], fromMs, toMs)) continue
      out.load.push({ time: timeText(c[0]), cpu: num(c[1]), runQueue: num(c[2]) })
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
  if (out.lag.length > 0) {
    out.pcLagged = out.lag.some((r) => Math.max(r.timerMs ?? 0, r.messageMs ?? 0, r.fileMs ?? 0) >= PC_LAG_MS)
  }
  return out
}
