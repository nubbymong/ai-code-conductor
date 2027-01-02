// The Memory page's readings (2.1.3-beta.34, lane MB): This computer's from
// main (memory:map, read in a worker thread there), and each other machine's
// through its session helper (machines:remote:memory, counts and sizes). Read
// when the page opens and on Refresh; one reading at a time. A machine whose
// last Check did not pass is not asked: it is Not read, with the time it was
// last read (kept in the config, memory-read-times.ts, so it outlives a
// restart).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MemoryMachineRead } from '../../../shared/memory-map'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { usePageCloseEffect } from '../../stores/paneOcclusionStore'
import { HERE, type MachineReadState } from './memory-tree'
import { forgetMemoryReadTimes, lastMemoryReadAt, noteMemoryRead } from './memory-read-times'

export interface MachineReading {
  state: MachineReadState
  read: MemoryMachineRead | null
  lastReadAt?: number
}

export interface MemoryMap {
  /** A reading is under way. */
  reading: boolean
  /** The other machines this computer holds. */
  machines: readonly RemoteMachineView[]
  /** Each machine's reading, by `here` or device id. */
  readings: Readonly<Record<string, MachineReading>>
  refresh: () => Promise<void>
  /** This computer again only (after a Delete). */
  refreshHere: () => Promise<void>
}

/** The last readings and when each machine was read, kept for this run of
 *  the app, so the page opens on what it last showed. */
const kept: Record<string, MachineReading> = {}

/** Forgets what was kept, the saved times too (tests). */
export function forgetMemoryReadings(): void {
  for (const k of Object.keys(kept)) delete kept[k]
  forgetMemoryReadTimes()
}

/** When `id` was last read: this run, else as the config kept it. */
const lastAt = (id: string): number | undefined => kept[id]?.lastReadAt ?? lastMemoryReadAt(id)

const NO_READ = (lastReadAt?: number, state: MachineReadState = 'no-answer'): MachineReading => ({ state, read: null, ...(lastReadAt ? { lastReadAt } : {}) })

export function useMemoryMap(): MemoryMap {
  const machines = useHostAccountsStore((s) => s.machines)
  const [readings, setReadings] = useState<Record<string, MachineReading>>(() => ({ ...kept }))
  const [reading, setReading] = useState(false)
  const running = useRef<Promise<void> | null>(null)
  const mounted = useRef(true)
  // False only when the page goes for good: a reading that lands while the page
  // is hidden (PageHost) is kept, and a refresh that straddles a hide and a show
  // ends its own Reading. Set again on each mount: StrictMode mounts, unmounts
  // and mounts again.
  useEffect(() => { mounted.current = true }, [])
  usePageCloseEffect(() => { mounted.current = false })

  const put = useCallback((id: string, r: MachineReading) => {
    kept[id] = r
    if (r.read) noteMemoryRead(id, r.read.at)
    if (mounted.current) setReadings((was) => ({ ...was, [id]: r }))
  }, [])

  const readHere = useCallback(async () => {
    const api = window.electronAPI?.memory
    try {
      const a = api && typeof api.map === 'function' ? await api.map() : null
      if (a && a.ok) put(HERE, { state: 'read', read: a.read, lastReadAt: a.read.at })
      else put(HERE, NO_READ(lastAt(HERE)))
    } catch {
      put(HERE, NO_READ(lastAt(HERE)))
    }
  }, [put])

  const readMachine = useCallback(async (m: RemoteMachineView) => {
    const last = lastAt(m.did)
    const remote = window.electronAPI?.machines?.remote
    if (!m.checked || !remote || typeof remote.memory !== 'function') { put(m.did, NO_READ(last, 'not-connected')); return }
    try {
      const a = await remote.memory(m.did)
      if (a && a.ok) put(m.did, { state: 'read', read: a.read, lastReadAt: a.read.at })
      else put(m.did, NO_READ(last, a && !a.ok && a.why === 'not-connected' ? 'not-connected' : 'no-answer'))
    } catch {
      put(m.did, NO_READ(last))
    }
  }, [put])

  const refresh = useCallback((): Promise<void> => {
    if (running.current) return running.current
    setReading(true)
    running.current = (async () => {
      try {
        const here = readHere()
        await useHostAccountsStore.getState().load({ force: true })
        await Promise.all([here, ...useHostAccountsStore.getState().machines.map((m) => readMachine(m))])
      } finally {
        running.current = null
        if (mounted.current) setReading(false)
      }
    })()
    return running.current
  }, [readHere, readMachine])

  useEffect(() => { void refresh() }, [refresh])

  return { reading, machines, readings, refresh, refreshHere: readHere }
}
