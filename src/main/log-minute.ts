// 2.1.3-beta.43 (#849): the app's own figures once a minute, on one line of
// app.log, on every build, so a person reading the log can see when memory grew
// and what happened then:
//
//   [minute] main=301/322MB,0.9%(heap 118) window=604/668MB,2.1% gpu=212/240MB,0.6% transcripts=88/97MB,0.1% usage=61/70MB,0.0% hooks=44/52MB,0.0%; sessions 5, agents 2, workflows 1; window front; since: paste 1, page machines; 3 ms
//
// For each kind of the app's processes: private memory (what it has asked for),
// working set (what stands in memory now) and processor use since the last
// reading (of one core). Electron gives private memory for each process on
// Windows alone; elsewhere the main process's own is asked for and the others
// read "-", never 0 and never the other figure. Last, how long the reading
// itself took: over 100 ms it is a WARN.
//
// The reading is one call of Electron's own process list (no program is
// started, no window or helper is asked), from one timer that keeps nothing
// alive. After a sleep there is one reading, which says how long it covers.
//
// Once an hour the same figures, added up, go to the week's reading (a process
// over 5 % of a core for six hours raises): freeze-week.ts noteHourlyProcs.
//
// Imports nothing of Electron (index.ts hands in what it reads).

import { parentOfPartnerPtyId } from '../shared/multi-spawn-rule'
import { logInfo, logWarn } from './debug-logger'
import { takeMarks, windowStateNow } from './log-marks'

/** What a reading needs of one of Electron's ProcessMetric entries. */
export interface MinuteMetric {
  pid: number
  type: string
  creationTime?: number
  /** A utility process's own names (a service's, or the process's). */
  name?: string
  serviceName?: string
  cpu?: { cumulativeCPUUsage?: number }
  /** Kilobytes, as Electron gives it. */
  memory?: { workingSetSize?: number; privateBytes?: number }
}

export type ProcessGroup = 'main' | 'window' | 'gpu'

/** The group a process of `type` is in: the window (Tab), the GPU process, else main. */
export function groupOf(type: string): ProcessGroup {
  if (type === 'Tab') return 'window'
  if (type === 'GPU') return 'gpu'
  return 'main'
}

// ── The names ───────────────────────────────────────────────────────────────

/** A name as a row keeps it: a plain word or two, no path, no assignment, no long number. */
const PLAIN_NAME = /^[A-Za-z][A-Za-z0-9 ._-]{0,39}$/
const LONG_DIGITS = /\d{6,}/
/** What Electron calls a utility process that was given no name of its own. */
const GENERIC_NAME = /^(?:Node Utility Process|Utility Process)$/i
/** An interface name ('node.mojom.NodeService'): the kind of service it runs, which every worker the
 *  app forks shares, so it never names one. */
const INTERFACE_NAME = /\.mojom\./i

/** The app's own utility workers by their row in Services (SERVICE_ID), and the name each is forked with
 *  (utilityProcess.fork's serviceName). Electron's list puts that text in a process's `name`, but a worker
 *  seen with none (the transcripts worker on the test VM) is named by the pid its Services row gives. */
const WORKER_NAMES: Readonly<Record<string, string>> = { hooks: 'ccc-hooks-gateway', logging: 'ccc-transcripts', tokenomics: 'ccc-tokenomics' }
/** Those workers in the words of the minute line. */
const WORKER_WORDS: Readonly<Record<string, string>> = { 'ccc-transcripts': 'transcripts', 'ccc-tokenomics': 'usage', 'ccc-hooks-gateway': 'hooks' }
/** The line's order; every other utility process is 'other'. */
const ORDER = ['main', 'window', 'gpu', 'transcripts', 'usage', 'hooks', 'other']

/** The pid of each of the app's own workers, by name, from the Services rows (id and pid). */
export function workerNamesByPid(services: ReadonlyArray<{ id?: unknown; pid?: unknown }> | null | undefined): Map<number, string> {
  const out = new Map<number, string>()
  for (const s of Array.isArray(services) ? services : []) {
    const name = typeof s?.id === 'string' ? WORKER_NAMES[s.id] : undefined
    if (name && typeof s.pid === 'number' && Number.isInteger(s.pid) && s.pid > 0) out.set(s.pid, name)
  }
  return out
}

/** A utility process's name as a line may carry it: its own name, then its service name, each only
 *  when plain and not an interface name or the default; else the name its Services row gives it; else null. */
function plainName(m: MinuteMetric, known?: ReadonlyMap<number, string>): string | null {
  for (const raw of [m.name, m.serviceName]) {
    if (typeof raw !== 'string') continue
    const n = raw.trim()
    if (PLAIN_NAME.test(n) && !LONG_DIGITS.test(n) && !GENERIC_NAME.test(n) && !INTERFACE_NAME.test(n)) return n
  }
  const k = known?.get(m.pid)
  return typeof k === 'string' && PLAIN_NAME.test(k) ? k : null
}

/** A process's row label for the week: its kind, and for a utility process its plain name. */
export function processLabel(m: MinuteMetric, known?: ReadonlyMap<number, string>): string {
  const type = typeof m.type === 'string' && PLAIN_NAME.test(m.type) ? m.type : 'Other'
  if (type !== 'Utility') return type
  const n = plainName(m, known)
  return n ? `Utility ${n}`.slice(0, 40) : 'Utility'
}

/** The word the minute line has for a process. */
function wordOf(m: MinuteMetric, known?: ReadonlyMap<number, string>): string {
  if (m.type === 'Browser') return 'main'
  const group = groupOf(m.type)
  if (group !== 'main') return group
  return WORKER_WORDS[plainName(m, known) ?? ''] ?? 'other'
}

// ── The counts ──────────────────────────────────────────────────────────────

export interface MinuteCounts {
  /** Tabs with a running terminal. */
  sessions: number
  /** The running terminals: a tab's second one counts. */
  terminals: number
  /** At work now, over the open sessions; null while none has sent any event. */
  agents: number | null
  workflows: number | null
}

/** The counts from the running terminals' ids: `heard` says a session sent an event, `work` what is at work in them. */
export function minuteCounts(ids: readonly string[], heard: (id: string) => boolean, work: (ids: readonly string[]) => { agents: number; workflows: number }): MinuteCounts {
  const sessions = new Set(ids.map((id) => parentOfPartnerPtyId(id) ?? id)).size
  const terminals = ids.length
  if (!ids.some(heard)) return { sessions, terminals, agents: null, workflows: null }
  const at = work(ids)
  return { sessions, terminals, agents: at.agents, workflows: at.workflows }
}

// ── The reading ─────────────────────────────────────────────────────────────

export const MINUTE_MS = 60_000
/** A reading that took this long is a WARN: it holds the main process. */
const SLOW_MS = 100
/** A line says how long it covers from this on: a sleep, a frozen minute. */
const OVER_MS = 90_000
/** An hour, less the little a timer may fire early. */
const HOUR_MS = 3_600_000 - MINUTE_MS / 2
/** A reading still waiting after this long is given up for the next. */
const STUCK_MS = 5 * MINUTE_MS

/** An hour's processes, as the week reads them: label, CPU seconds in the hour, working set in MB. */
export interface HourEntry { atMs: number; fromMs: number; rows: Array<[string, number, number]> }

export interface LogMinuteDeps {
  /** Electron's `app.getAppMetrics`. */
  metrics: () => readonly MinuteMetric[]
  /** The main process's private memory in KB, for a system whose list gives none. */
  ownPrivateKb: () => Promise<number | null | undefined>
  /** The main process's JavaScript heap in use, in bytes. */
  heapBytes: () => number
  /** The app's workers by pid (workerNamesByPid). */
  workers: () => ReadonlyMap<number, string> | undefined
  counts: () => MinuteCounts
  hour?: (entry: HourEntry) => void
  log?: (line: string) => void
  warn?: (line: string, err?: unknown) => void
  now?: () => number
  /** A monotonic clock (ms), for how long the reading took and how old it is. */
  clock?: () => number
  /** When the app's processes began: the first reading's processor use is measured from here. */
  startedAt?: number
}

export interface LogMinute {
  start(): void
  stop(): void
  /** The last reading's process list and when (the reader's clock), or null before the first. */
  last(): { metrics: readonly MinuteMetric[]; at: number } | null
}

const figure = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
/** KB as whole MB, or "-" where there is none. */
const mb = (kb: number | null): string => (kb === null ? '-' : String(Math.round(kb / 1024)))
const tenth = (v: number): number => Math.round(v * 10) / 10

/** A word's figures, added over its processes: a figure one of them lacks is lacked by the sum. */
interface Sum { times: number; priv: number | null; ws: number | null; cpu: number | null }
const add = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b)

export function createLogMinute(deps: LogMinuteDeps): LogMinute {
  const now = deps.now ?? (() => Date.now())
  const clock = deps.clock ?? (() => performance.now())
  const log = deps.log ?? ((what: string) => logInfo(what))
  const warn = deps.warn ?? ((what: string, err?: unknown) => (err === undefined ? logWarn(what) : logWarn(what, err)))
  let timer: ReturnType<typeof setInterval> | null = null
  let lastAt = deps.startedAt ?? now()
  let hourFrom = lastAt
  let cpuBefore = new Map<string, number>()
  const hourRows = new Map<string, { cpu: number; kb: number }>()
  let last: { metrics: readonly MinuteMetric[]; at: number } | null = null
  let busySince: number | null = null
  let turn = 0
  let failed = false

  /** The processes' figures at `at`, `ownKb` standing for the main process's private memory where the list gives none. */
  function figures(list: readonly MinuteMetric[], at: number, ownKb: number | null): string {
    // The Services rows are read only for a utility process with no plain name of its own.
    let workers: ReadonlyMap<number, string> | undefined
    if (list.some((m) => m.type === 'Utility' && plainName(m) === null)) {
      try { workers = deps.workers() } catch { workers = undefined }
    }
    const spanS = (at - lastAt) / 1000
    const sums = new Map<string, Sum>()
    const cpuNow = new Map<string, number>()
    const kbNow = new Map<string, number>()
    for (const m of list) {
      const key = `${m.pid}:${m.creationTime ?? 0}`
      const total = m.cpu?.cumulativeCPUUsage
      let used: number | null = null
      if (figure(total)) {
        const was = cpuBefore.get(key)
        used = was !== undefined && total >= was ? total - was : total
        cpuNow.set(key, total)
      }
      const ws = figure(m.memory?.workingSetSize) ? m.memory.workingSetSize : null
      const priv = figure(m.memory?.privateBytes) ? m.memory.privateBytes : m.type === 'Browser' ? ownKb : null
      const word = wordOf(m, workers)
      const cpu = used === null || !(spanS > 0) ? null : (used / spanS) * 100
      const s = sums.get(word)
      sums.set(word, s ? { times: s.times + 1, priv: add(s.priv, priv), ws: add(s.ws, ws), cpu: add(s.cpu, cpu) } : { times: 1, priv, ws, cpu })
      const label = processLabel(m, workers)
      const row = hourRows.get(label) ?? { cpu: 0, kb: 0 }
      row.cpu += used ?? 0
      hourRows.set(label, row)
      kbNow.set(label, (kbNow.get(label) ?? 0) + (ws ?? 0))
    }
    cpuBefore = cpuNow
    for (const [label, row] of hourRows) row.kb = kbNow.get(label) ?? 0
    const heap = Math.round(deps.heapBytes() / 1_048_576)
    return ORDER.flatMap((word) => {
      const s = sums.get(word)
      if (!s) return []
      const name = s.times > 1 ? `${word} x${s.times}` : word
      return [`${name}=${mb(s.priv)}/${mb(s.ws)}MB,${s.cpu === null ? '-' : s.cpu.toFixed(1)}%${word === 'main' ? `(heap ${heap})` : ''}`]
    }).join(' ')
  }

  /** The hour's figures to the week, once an hour has gone by. */
  function hourly(at: number): void {
    if (at - hourFrom < HOUR_MS) return
    const rows = [...hourRows]
      .sort((a, b) => b[1].cpu - a[1].cpu || b[1].kb - a[1].kb)
      .map(([label, r]): [string, number, number] => [label, tenth(r.cpu), Math.round(r.kb / 1024)])
    const fromMs = hourFrom
    hourFrom = at
    hourRows.clear()
    if (rows.length === 0) return
    try { deps.hour?.({ atMs: at, fromMs, rows }) } catch { /* never stops the reading */ }
  }

  async function read(): Promise<void> {
    const at = now()
    if (busySince !== null && at - busySince < STUCK_MS) return
    busySince = at
    const mine = ++turn
    try {
      const before = clock()
      const got = deps.metrics()
      const readAt = clock()
      if (!Array.isArray(got)) throw new Error('no process list')
      const list = got.filter((m) => !!m && typeof m === 'object' && Number.isFinite(m.pid))
      let took = readAt - before
      let ownKb: number | null = null
      const main = list.find((m) => m.type === 'Browser')
      if (main && !figure(main.memory?.privateBytes)) {
        const kb = await deps.ownPrivateKb().catch(() => null)
        ownKb = figure(kb) ? kb : null
      }
      if (mine !== turn) return
      const from = clock()
      const procs = figures(list, at, ownKb)
      const c = deps.counts()
      const terminals = c.terminals !== c.sessions ? ` (${c.terminals} terminals)` : ''
      const since = takeMarks()
      const over = at - lastAt >= OVER_MS ? `; over ${Math.round((at - lastAt) / MINUTE_MS)} min` : ''
      lastAt = at
      last = { metrics: list, at: readAt }
      failed = false
      took += clock() - from
      const said = `[minute] ${procs}; sessions ${c.sessions}${terminals}, agents ${c.agents ?? '-'}, workflows ${c.workflows ?? '-'}; window ${windowStateNow()}; since: ${since.join(', ') || '-'}${over}; ${Math.round(took)} ms`
      if (took > SLOW_MS) warn(said)
      else log(said)
      hourly(at)
    } catch (err) {
      // Said once, when it begins, and again only after it worked.
      if (!failed) warn('[minute] the reading failed', err)
      failed = true
    } finally {
      if (mine === turn) busySince = null
    }
  }

  return {
    start() {
      if (timer) return
      timer = setInterval(() => { void read() }, MINUTE_MS)
      timer.unref?.()
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
      turn++
    },
    last: () => last,
  }
}

let running: LogMinute | null = null

/** The app's reading, started once (index.ts). */
export function startLogMinute(deps: LogMinuteDeps): void {
  if (running) return
  running = createLogMinute(deps)
  running.start()
}

/** The running reading's last process list and when, for Services' first point. */
export function lastMinuteReading(): { metrics: readonly MinuteMetric[]; at: number } | null {
  return running?.last() ?? null
}
