// A request to show one machine on the Machines page (2.1.3-beta.32, lane L6,
// follow-up round F2n): the Accounts page's Machines row names
// each machine with Open, and the app root turns that press into this request
// for the page. `did` is the machine's device id, null for This computer.
// `seq` makes each request new, so opening the same machine twice opens it
// twice (the page has been closed or moved on in between).
//
// 2.1.3-beta.38 (the remote cutover, ADR-046): a tab whose machine is not
// added says Needs helper, with Install (lib/routeStateToast.ts), which asks
// for the page's Add panel filled with that tab's config: `addConfig`. The
// panel connects to nothing until the user presses Connect, and installs
// nothing until they press Install in its consent.
import { useCallback, useEffect, useRef, useState } from 'react'
import { MACHINE_SETUP_WORDS, type SetupNeedId } from '../../../shared/machine-reason-words'

export interface MachineFocus {
  did: string | null
  seq: number
  /** Open the Add panel, filled with this saved config's machine (its id). */
  addConfig?: string
  /** Open the Add panel with nothing in it. */
  add?: true
  /** 2.1.3-beta.42 (MACP41 stage 9): with `did`, open that machine's bar at Setup and light this row once. */
  need?: SetupNeedId
}

/** The window event that asks for the Machines page (a tab's Install, or a
 *  Check with no machine found): its detail, OpenMachinesDetail. */
export const OPEN_MACHINES_EVENT = 'app:openMachines'

export interface OpenMachinesDetail {
  /** The Add panel, filled with this saved config (its id). */
  addConfig?: string
  /** 2.1.3-beta.39 (the config editor's Machine secrets): this machine's own panel (its device id). */
  did?: string
  /** 2.1.3-beta.39 (the config editor's Add machine): the Add panel, with nothing in it. */
  add?: true
  /** 2.1.3-beta.42 (MACP41 stage 9, a tab's notice): with `did`, its Setup row to light. */
  need?: SetupNeedId
}

/** The detail of an OPEN_MACHINES_EVENT, read: a config id of the saved
 *  config id shape, or none; a need of the setup words, or none. */
export function openMachinesDetailOf(e: Event): OpenMachinesDetail {
  const d = (e as CustomEvent).detail as Record<string, unknown> | undefined
  const ok = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)
  const need = (v: unknown): v is SetupNeedId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(MACHINE_SETUP_WORDS, v)
  return { ...(d && ok(d.addConfig) ? { addConfig: d.addConfig } : {}), ...(d && ok(d.did) ? { did: d.did } : {}), ...(d && d.add === true ? { add: true as const } : {}), ...(d && need(d.need) ? { need: d.need } : {}) }
}

export interface MachineFocusControl {
  /** The request to hand the Machines page; undefined before the first, and
   *  again once the page's tab is closed. */
  focus: MachineFocus | undefined
  /** Ask for a machine (null: This computer) and bring the page to the front. */
  open: (did: string | null) => void
  /** Forget the request: a Machines tab opened later opens on its default. */
  clear: () => void
}

export function useMachineFocus(showMachines: () => void): MachineFocusControl {
  const [focus, setFocus] = useState<MachineFocus | undefined>(undefined)
  // The latest way to show the page, so `open` stays one function for the
  // Accounts route that holds it.
  const show = useRef(showMachines)
  show.current = showMachines
  const open = useCallback((did: string | null) => {
    setFocus((f) => ({ did, seq: (f?.seq ?? 0) + 1 }))
    show.current()
  }, [])
  const clear = useCallback(() => setFocus(undefined), [])
  // A tab's Install: the Add panel for its config (OPEN_MACHINES_EVENT).
  useEffect(() => {
    const onOpen = (e: Event) => {
      const { addConfig, did, add, need } = openMachinesDetailOf(e)
      setFocus((f) => {
        const seq = (f?.seq ?? 0) + 1
        return addConfig ? { did: null, seq, addConfig } : add ? { did: null, seq, add } : { did: did ?? null, seq, ...(did && need ? { need } : {}) }
      })
      show.current()
    }
    window.addEventListener(OPEN_MACHINES_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_MACHINES_EVENT, onOpen)
  }, [])
  return { focus, open, clear }
}
