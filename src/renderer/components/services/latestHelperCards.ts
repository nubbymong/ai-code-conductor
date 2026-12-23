import { create } from 'zustand'
import { HELPER_HEALTH_THIS_COMPUTER, type HelperHealthMachine, type HelperHealthSnapshot, type MachineUsage, type UsageFigure } from '../../../shared/service-health'
import type { HelperCardModel } from './servicesModel'

/**
 * 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the helper cards
 * useHelperCards computed last, for a reader that must not start the same
 * reads again beside it (AskAppStatePublisher, which hands Ask Conductor its
 * band; the title bar's machine part). The title bar's Services cap holds the
 * one useHelperCards that runs: it is always mounted, at the pace main reads the
 * helpers, and these are the cards it computed. Null until it has computed any.
 *
 * 2.1.3-beta.43 (#850): and what was last read of each machine (`last`), so a
 * machine that is away still shows its figures, with their time, after the
 * Services page was shut and opened again. In memory only: nothing is written.
 */
export interface LastOfMachine {
  /** The last read that had a figure. */
  read?: MachineUsage
  /** The last report its helper gave, and when the reports it came with were read. */
  report?: HelperHealthMachine
  reportAt?: number
}

export const useLatestHelperCards = create<{ cards: readonly HelperCardModel[] | null; last: ReadonlyMap<string, LastOfMachine> }>(() => ({ cards: null, last: new Map() }))

function keep(key: string, add: LastOfMachine): void {
  useLatestHelperCards.setState((s) => ({ last: new Map(s.last).set(key, { ...s.last.get(key), ...add }) }))
}

const hasFigure = (f: UsageFigure) => f.cpu !== null || f.mem !== null

/** A read with no figure at all (one that failed, or with no link to ask) keeps nothing: what was read before stands. */
export function keepRead(key: string, read: MachineUsage): void {
  if (hasFigure(read.helper) || read.sessions.some(hasFigure)) keep(key, { read })
}

/** Each machine's report that answered, unless a later one is already kept. */
export function keepReports(snap: HelperHealthSnapshot): void {
  for (const m of snap.machines ?? []) {
    if (m.answered > 0 && snap.capturedAt >= (useLatestHelperCards.getState().last.get(m.id)?.reportAt ?? 0)) keep(m.id, { report: m, reportAt: snap.capturedAt })
  }
}

/** A machine that was removed (not in `dids`) keeps nothing. This computer is never removed. */
export function dropRemoved(dids: readonly string[]): void {
  const { last } = useLatestHelperCards.getState()
  const kept = [...last].filter(([key]) => key === HELPER_HEALTH_THIS_COMPUTER || dids.includes(key))
  if (kept.length !== last.size) useLatestHelperCards.setState({ last: new Map(kept) })
}
