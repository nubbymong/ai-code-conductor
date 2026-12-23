/**
 * 2.1.3-beta.36 (lane SVB, the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): the app's own usage, for the Services overlay's
 * App read. Made only when the user opens it (Advanced, the App head's
 * chevron): nothing here runs on a timer of its own, and nothing is kept
 * between reads.
 *
 * One read is two readings of Electron's process metrics USAGE_READ_GAP_MS
 * apart. A process's CPU is worked out from its `cumulativeCPUUsage` (its CPU
 * seconds since it started) at the two points, over the time between them,
 * never from `percentCPUUsage`, which is the share since the last call of
 * anyone's and so moves with whoever else asked. Its memory is its working
 * set at the newer point. A process seen at only one of the two points
 * counts for memory, not CPU.
 *
 * The processes are grouped as the overlay draws them: the window (Tab), the
 * GPU process (GPU), and main: the main process (Browser) with every other
 * process the app runs (its services' utility processes and any other).
 *
 * Reads asked while one is under way share its answer: the metrics are read
 * twice per answer, however many ask.
 *
 * Imports nothing of Electron (ipc/service-health-handlers.ts hands it
 * `app.getAppMetrics`).
 */
import { USAGE_READ_GAP_MS, type AppUsage, type UsageFigure } from '../../shared/service-health'

/** What a read needs of one of Electron's ProcessMetric entries. */
export interface AppMetric {
  pid: number
  type: string
  cpu: { cumulativeCPUUsage?: number }
  /** Kilobytes, as Electron gives it. */
  memory: { workingSetSize: number }
}

export type AppUsageGroup = 'main' | 'window' | 'gpu'

/** The group a process of `type` is drawn in. */
export function groupOf(type: string): AppUsageGroup {
  if (type === 'Tab') return 'window'
  if (type === 'GPU') return 'gpu'
  return 'main'
}

const MAX = Number.MAX_SAFE_INTEGER

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0
}

/**
 * Pure: the read from two readings `dtMs` apart, taken at `at`. CPU in
 * hundredths of a percent of one core, memory in bytes; null for a group
 * none of whose processes gave it.
 */
export function groupAppUsage(first: readonly AppMetric[], second: readonly AppMetric[], dtMs: number, at: number, started: number | null = null): AppUsage {
  const out: Record<AppUsageGroup, { cpu: number | null; mem: number | null }> = {
    main: { cpu: null, mem: null },
    window: { cpu: null, mem: null },
    gpu: { cpu: null, mem: null },
  }
  const add = (g: AppUsageGroup, key: keyof UsageFigure, v: number) => {
    out[g][key] = Math.min(MAX, (out[g][key] ?? 0) + v)
  }
  const before = new Map<number, AppMetric>()
  for (const m of first) before.set(m.pid, m)
  const seen = new Set<number>()
  for (const m of second) {
    seen.add(m.pid)
    const g = groupOf(m.type)
    if (finite(m.memory?.workingSetSize)) add(g, 'mem', Math.round(m.memory.workingSetSize * 1024))
    const was = before.get(m.pid)
    // The same process at both points: the same id and the same kind.
    if (!was || was.type !== m.type || !(dtMs > 0)) continue
    const a = was.cpu?.cumulativeCPUUsage
    const b = m.cpu?.cumulativeCPUUsage
    if (!finite(a) || !finite(b) || b < a) continue
    // Seconds of CPU over seconds of clock is cores; 10 000 hundredths of a percent a core.
    add(g, 'cpu', Math.round(((b - a) * 1000 / dtMs) * 10_000))
  }
  // Seen at the first point only: its memory then, no CPU.
  for (const m of first) {
    if (seen.has(m.pid)) continue
    if (finite(m.memory?.workingSetSize)) add(groupOf(m.type), 'mem', Math.round(m.memory.workingSetSize * 1024))
  }
  return { at, main: out.main, window: out.window, gpu: out.gpu, started: started !== null && finite(started) && started > 0 ? Math.round(started) : null }
}

export interface AppUsageReaderOptions {
  /** Electron's `app.getAppMetrics`. */
  metrics: () => readonly AppMetric[]
  /** This computer's clock (ms). */
  now?: () => number
  /** A monotonic clock (ms), for the time between the readings. */
  clock?: () => number
  /** When the app's main process started, by this computer's clock (ms); null
   *  where Electron does not say (process.getCreationTime). */
  started?: () => number | null
}

/** A reader of the app's usage: `read()` answers one read; reads asked while
 *  one is under way share it. */
export function createAppUsageReader(o: AppUsageReaderOptions): { read: () => Promise<AppUsage> } {
  const now = o.now ?? (() => Date.now())
  const clock = o.clock ?? (() => performance.now())
  let inFlight: Promise<AppUsage> | null = null
  const once = async (): Promise<AppUsage> => {
    const first = o.metrics()
    const t1 = clock()
    await new Promise<void>((resolve) => { setTimeout(resolve, USAGE_READ_GAP_MS) })
    const second = o.metrics()
    const t2 = clock()
    return groupAppUsage(first, second, t2 - t1, now(), o.started?.() ?? null)
  }
  return {
    read: () => {
      if (!inFlight) {
        inFlight = once().finally(() => { inFlight = null })
      }
      return inFlight
    },
  }
}
