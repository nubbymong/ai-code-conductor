// A request to show one machine on the Machines page (2.1.3-beta.32, lane L6,
// follow-up round F2n; planning #540): the Accounts page's Machines row names
// each machine with Open, and the app root turns that press into this request
// for the page. `did` is the machine's device id, null for This computer.
// `seq` makes each request new, so opening the same machine twice opens it
// twice (the page has been closed or moved on in between).
import { useCallback, useRef, useState } from 'react'

export interface MachineFocus {
  did: string | null
  seq: number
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
  return { focus, open, clear }
}
