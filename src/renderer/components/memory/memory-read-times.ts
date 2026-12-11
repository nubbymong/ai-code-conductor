// When the Memory page last read each machine (2.1.3-beta.34, lane MB, review
// round 1): kept in the app's config (CONFIG/memory-reads.json, key
// `memoryReads`), so a machine whose helper is not connected says Last read
// with a time after the app restarts too, as the approved mockup shows. One
// time per machine: `here` (This computer) or a machine's device id. Read
// back strictly at hydration; written after each reading that landed.
import { REMOTE_DID_RE } from '../../../shared/remote-machines'
import { saveConfigDebounced } from '../../utils/config-saver'

/** The config key the times are kept under. */
export const MEMORY_READS_KEY = 'memoryReads'
/** The machines kept at most (a list far past any real one). */
export const MEMORY_READS_MAX = 256

const times = new Map<string, number>()

const isMachineId = (id: string) => id === 'here' || REMOTE_DID_RE.test(id)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

/** The times kept in the config, each one that reads: a machine id and a
 *  time. Anything else is left out. */
export function hydrateMemoryReadTimes(data: unknown): void {
  times.clear()
  if (!data || typeof data !== 'object' || Array.isArray(data)) return
  for (const [id, at] of Object.entries(data as Record<string, unknown>)) {
    if (times.size >= MEMORY_READS_MAX) break
    if (isMachineId(id) && isTime(at)) times.set(id, at)
  }
}

/** When a machine was last read, or undefined where it never was. */
export function lastMemoryReadAt(id: string): number | undefined {
  return times.get(id)
}

/** A reading of `id` landed at `at`: kept, and saved to the config. */
export function noteMemoryRead(id: string, at: number): void {
  if (!isMachineId(id) || !isTime(at) || times.get(id) === at) return
  if (!times.has(id) && times.size >= MEMORY_READS_MAX) return
  times.set(id, at)
  saveConfigDebounced(MEMORY_READS_KEY, Object.fromEntries(times))
}

/** Forgets every time (tests). */
export function forgetMemoryReadTimes(): void {
  times.clear()
}
