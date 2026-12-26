// What waits for the "Set up this machine" window (2.1.3-beta.45, the approved drawing): a saved remote config started
// on a machine that is not set up, or a tab of one whose Install was pressed. The window shows the first; a machine
// once set up lets go of every ask of its address.
import { create } from 'zustand'
import type { TerminalConfig } from './configStore'

export interface SetUpAsk {
  config: TerminalConfig
  /** `user@host:port`. */
  target: string
  /** What happens once the machine is set up, with no second press. */
  then: () => void
}

interface SetUpMachineState {
  asks: SetUpAsk[]
  ask: (a: SetUpAsk) => void
  /** Takes every ask of `target`, in order, and hands them back. */
  take: (target: string) => SetUpAsk[]
}

export const useSetUpMachineStore = create<SetUpMachineState>((set, get) => ({
  asks: [],
  ask: (a) => set((s) => (s.asks.some((x) => x.target === a.target && x.config.id === a.config.id) ? s : { asks: [...s.asks, a] })),
  take: (target) => {
    const mine = get().asks.filter((a) => a.target === target)
    set((s) => ({ asks: s.asks.filter((a) => a.target !== target) }))
    return mine
  },
}))
