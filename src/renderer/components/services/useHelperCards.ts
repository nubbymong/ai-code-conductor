import { useEffect, useMemo, useRef, useState } from 'react'
import { useReachStore } from '../../stores/reachStore'
import { ENDED_TAB_SESSION_FIELDS, sessionsEqualOn, useSessionsKept } from '../../lib/sessionsOn'
import { HELPER_HEALTH_CLOSED_EVERY_MS, HELPER_HEALTH_READ_EVERY_MS } from '../../../shared/service-health'
import type { HelperHealthSnapshot, ServiceHealth } from '../../../shared/service-health'
import type { MachineStatus } from '../../../shared/machines'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { SERVICES_MACHINES_EVERY_READS, endedTabsByMachine, helperCards, reachStatesOf, waitStarts } from './servicesModel'
import type { HelperCardModel } from './servicesModel'
import { dropPresent, dropRemoved, keepReports, useLatestHelperCards } from './latestHelperCards'

// The sessions are read through the fields the cards read of them (lib/sessionsOn.ts), not whole: a status line replaces the
// list on every tick, and the cards, which feed the title bar's parts, are not worked out again for one that changes none.
const SAME_ENDED_TABS = sessionsEqualOn(ENDED_TAB_SESSION_FIELDS)

/**
 * 2.1.3-beta.32 (round F5n): the helper cards the Services
 * overlay draws, for the title bar, whose machine part has to say when the
 * machine of a session that is open is lost with the overlay shut (2.1.3-beta.40:
 * the Services part itself no longer reads them). The cards are servicesModel's own
 * (helperCards: the one rule for each state); only the reads are this
 * hook's, taken from the same sources the overlay reads: the helpers'
 * reports as main holds them (no wait, and not as the overlay's watch, so
 * main keeps its closed pace), This computer's status, and the machines'
 * list.
 *
 * Every HELPER_HEALTH_CLOSED_EVERY_MS while the overlay is shut (the pace
 * main reads the helpers at); every HELPER_HEALTH_READ_EVERY_MS while it is
 * open. In both the machines' list is read with the first read and then each
 * third (SERVICES_MACHINES_EVERY_READS), as the overlay reads it: each of its
 * reads checks the app's bundled helper files (readBuildHelpers), and this
 * one runs for as long as the app does. Shutting the overlay reads all three
 * at once. A read that has no bridge (a build without one) leaves the cards
 * as they were.
 *
 * 2.1.3-beta.44: a status read starts the helper's program (its listing) unless
 * it is asked for quietly, when main reads what its holders' records say. The
 * first read of each pace asks; every repeated one is quiet.
 *
 * 2.1.3-beta.34: the cards it computes are also kept as the latest
 * (latestHelperCards.ts), for a reader that must not poll beside it; and
 * (2.1.3-beta.43) each machine's last report, for a page that opens after it
 * was lost.
 */
export function useHelperCards(open: boolean, helperRow: ServiceHealth | undefined): HelperCardModel[] {
  const [helpers, setHelpers] = useState<HelperHealthSnapshot | null>(null)
  const [status, setStatus] = useState<MachineStatus | null>(null)
  const [machines, setMachines] = useState<RemoteMachineView[]>([])
  const sessions = useSessionsKept(SAME_ENDED_TABS)
  const reach = useReachStore((s) => s.view.machines)
  // When each machine was first read with tabs open and no link (waitStarts), as the overlay keeps it.
  const waits = useRef<ReadonlyMap<string, number>>(new Map())

  useEffect(() => {
    let alive = true
    const api = window.electronAPI
    let reads = 0
    const read = (quiet: boolean) => {
      const n = reads++
      void Promise.resolve().then(() => api?.serviceHealth?.helpers?.(false, false)).then((h) => { if (alive && h) { keepReports(h); setHelpers(h) } }).catch(() => { /* not read this time */ })
      void Promise.resolve().then(() => api?.machines?.status?.(quiet)).then((s) => { if (alive && s) setStatus(s) }).catch(() => { /* not read this time */ })
      if (n % SERVICES_MACHINES_EVERY_READS === 0) {
        void Promise.resolve().then(() => api?.machines?.remote?.state?.()).then((s) => { if (alive && s && Array.isArray(s.machines)) { setMachines(s.machines); dropRemoved(s.machines.map((m) => m.did)) } }).catch(() => { /* not read this time */ })
      }
    }
    read(false)
    const t = window.setInterval(() => read(true), open ? HELPER_HEALTH_READ_EVERY_MS : HELPER_HEALTH_CLOSED_EVERY_MS)
    return () => { alive = false; window.clearInterval(t) }
  }, [open])

  const cards = useMemo(() => {
    waits.current = waitStarts(waits.current, helpers, machines)
    return helperCards({
      helpers,
      status,
      machines,
      helperRow,
      platform: window.electronPlatform,
      waitingSince: waits.current,
      endedTabs: endedTabsByMachine(sessions, machines),
      reach: reachStatesOf(reach),
    })
  }, [helpers, status, machines, helperRow, sessions, reach])

  useEffect(() => { useLatestHelperCards.setState({ cards }) }, [cards])
  // The page's rule (machineAway): a machine here again keeps none of the reports kept for it.
  useEffect(() => { dropPresent(cards, { status, sessions, machines }) }, [cards, status, sessions, machines])

  return cards
}
