// 2.1.3-beta.40 (FRZ40 PR 4): what the hour's line says of the app's processes
// and of its window.
//
// The records said nothing about the background: the usage index's worker used
// 9.3 % of a core for 30 hours (10,010 s of CPU) before anything showed it, and
// the window's and the GPU process's steady cost could not be told from waste
// because nothing said how long the window was hidden, unfocused or in front.
// Once an hour (the freeze watchdog's counts timer, betas) the app reads
// Electron's own process list and the window's state and adds them to the hour's
// line (sync-call-counts.ts takeSyncCountsLine): per process its kind (or its
// service name, for a utility process), the CPU seconds it used in the hour and
// its working set; and the minutes the window was hidden, unfocused and in front.
//
// Figures and names only. A process is named by its kind ('Browser', 'Tab',
// 'GPU', 'Utility') and, for a utility process, by its service name when that
// is a plain name: never a path, a title or an id (a tab's own name is a page's
// title and is never read). Nothing here imports Electron: index.ts hands in
// `app.getAppMetrics()`'s list and the window.

import type { ProcessRow } from './sync-call-counts'

/** What a row needs of one of Electron's ProcessMetric entries. */
export interface ProcessMetric {
  pid: number
  type: string
  /** A utility process's own names (a service's, or the process's). */
  name?: string
  serviceName?: string
  cpu?: { cumulativeCPUUsage?: number }
  /** Kilobytes, as Electron gives it. */
  memory?: { workingSetSize?: number }
}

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
function plainName(m: ProcessMetric, known?: ReadonlyMap<number, string>): string | null {
  for (const raw of [m.name, m.serviceName]) {
    if (typeof raw !== 'string') continue
    const n = raw.trim()
    if (PLAIN_NAME.test(n) && !LONG_DIGITS.test(n) && !GENERIC_NAME.test(n) && !INTERFACE_NAME.test(n)) return n
  }
  const k = known?.get(m.pid)
  return typeof k === 'string' && PLAIN_NAME.test(k) ? k : null
}

/** A process's row label: its kind, and for a utility process its plain name. */
export function processLabel(m: ProcessMetric, known?: ReadonlyMap<number, string>): string {
  const type = typeof m.type === 'string' && PLAIN_NAME.test(m.type) ? m.type : 'Other'
  if (type !== 'Utility') return type
  const n = plainName(m, known)
  return n ? `Utility ${n}`.slice(0, 40) : 'Utility'
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const tenth = (v: number) => Math.round(v * 10) / 10

export interface ProcessKeeper {
  /** The app's processes now, as rows (kind, CPU seconds since the last read, working set in MB), most CPU first.
   *  `known` names the app's own workers by pid (workerNamesByPid) for one Electron gave no name. */
  take(metrics: readonly ProcessMetric[] | null | undefined, known?: ReadonlyMap<number, string>): { fromMs: number; rows: ProcessRow[] }
}

/** Keeps each process's cumulative CPU between reads, so a read says what the
 *  span between two used. A process first seen has no read before it: what it
 *  used since it began. A process that is gone is dropped. */
export function createProcessKeeper(now: () => number = () => Date.now()): ProcessKeeper {
  let since = now()
  let before = new Map<number, number>()
  return {
    take(metrics, known) {
      const at = now()
      const fromMs = since
      since = at
      const next = new Map<number, number>()
      const byLabel = new Map<string, { cpu: number; kb: number }>()
      for (const m of Array.isArray(metrics) ? metrics : []) {
        if (!m || typeof m !== 'object' || !finite(m.pid)) continue
        const cumulative = finite(m.cpu?.cumulativeCPUUsage) && (m.cpu!.cumulativeCPUUsage as number) >= 0 ? (m.cpu!.cumulativeCPUUsage as number) : null
        let cpu = 0
        if (cumulative !== null) {
          const was = before.get(m.pid)
          cpu = was !== undefined && cumulative >= was ? cumulative - was : cumulative
          next.set(m.pid, cumulative)
        }
        const kb = finite(m.memory?.workingSetSize) && (m.memory!.workingSetSize as number) >= 0 ? (m.memory!.workingSetSize as number) : 0
        const label = processLabel(m, known)
        const e = byLabel.get(label)
        if (e) { e.cpu += cpu; e.kb += kb } else byLabel.set(label, { cpu, kb })
      }
      before = next
      const rows: ProcessRow[] = [...byLabel.entries()]
        .sort((a, b) => b[1].cpu - a[1].cpu || b[1].kb - a[1].kb)
        .map(([label, e]) => [label, tenth(e.cpu), Math.round(e.kb / 1024)])
      return { fromMs, rows }
    },
  }
}

export type WindowState = 'hidden' | 'unfocused' | 'focused'
export interface WindowMinutes { hiddenMin: number; unfocusedMin: number; focusedMin: number }

const STATES: readonly WindowState[] = ['hidden', 'unfocused', 'focused']

/** The window's state from its own three answers: hidden when it is not
 *  visible or is minimised (or cannot be asked), else focused or not. */
export function windowStateOf(win: { isVisible(): boolean; isMinimized(): boolean; isFocused(): boolean }): WindowState {
  try {
    if (!win.isVisible() || win.isMinimized()) return 'hidden'
    return win.isFocused() ? 'focused' : 'unfocused'
  } catch { return 'hidden' }
}

export interface WindowTimeKeeper {
  /** The window is now in `state` (the same state again changes nothing). */
  set(state: WindowState): void
  /** The minutes in each state since the last take (or the start), and the count starts again from now. */
  take(): WindowMinutes
}

/** Adds up how long the window was hidden, unfocused and in front. */
export function createWindowTimeKeeper(now: () => number = () => Date.now(), initial: WindowState = 'hidden'): WindowTimeKeeper {
  let state: WindowState = initial
  let at = now()
  const ms: Record<WindowState, number> = { hidden: 0, unfocused: 0, focused: 0 }
  const settle = () => {
    const t = now()
    ms[state] += Math.max(0, t - at)
    at = t
  }
  return {
    set(next) {
      if (!STATES.includes(next) || next === state) return
      settle()
      state = next
    },
    take() {
      settle()
      const out = { hiddenMin: Math.round(ms.hidden / 60_000), unfocusedMin: Math.round(ms.unfocused / 60_000), focusedMin: Math.round(ms.focused / 60_000) }
      ms.hidden = 0; ms.unfocused = 0; ms.focused = 0
      return out
    },
  }
}
