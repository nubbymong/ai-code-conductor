/**
 * Main's readers of a session's output, recorded for one test: the PTY
 * integrity monitor's byte count and the Watchdog's feed, as the one output
 * pipeline (src/main/session-output.ts; beta.33 lane S1) reaches them for
 * every tab kind alike. The monitor is set through the setter main's boot
 * uses, and is the real one (each count also reaches it); the Watchdog's feed
 * is registered in place of the one the PTY manager registers as it loads
 * (whether or not the test loaded it), and put back by `restore`.
 *
 * Call `restore` in an afterEach.
 */
import { PtyIntegrityMonitor, setPtyIntegrityMonitor } from '../../src/main/services/pty-integrity-monitor'
import { setSessionOutputWatchdog } from '../../src/main/session-output'

export interface OutputReaders {
  /** Each count the monitor took: [session id, bytes]. */
  readonly counted: Array<[string, number]>
  /** Each chunk the Watchdog was fed: [session id, data]. */
  readonly fed: Array<[string, string]>
  restore(): void
}

export function recordOutputReaders(): OutputReaders {
  const counted: Array<[string, number]> = []
  const fed: Array<[string, string]> = []
  const monitor = new PtyIntegrityMonitor({ emit: () => {}, emitDebounceMs: 0 })
  const record = monitor.recordPtyData.bind(monitor)
  monitor.recordPtyData = (sessionId: string, bytes: number) => { counted.push([sessionId, bytes]); record(sessionId, bytes) }
  setPtyIntegrityMonitor(monitor)
  const before = setSessionOutputWatchdog((sessionId, data) => { fed.push([sessionId, String(data)]) })
  return {
    counted,
    fed,
    restore: () => {
      setPtyIntegrityMonitor(null)
      setSessionOutputWatchdog(before)
    },
  }
}

/** One session's entries in a recorder's list, without the id. */
export function entriesOf<T>(list: ReadonlyArray<[string, T]>, sessionId: string): T[] {
  return list.filter(([id]) => id === sessionId).map(([, v]) => v)
}
