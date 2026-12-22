/**
 * The sign-in questions main has asked and that are still open (a key passphrase or a password for a machine; shared/remote-sign-in.ts).
 *
 * RemoteSignInDialog puts each one here as it arrives, shows the first and takes it out when it is answered or its wait has run out. A plain store
 * and not the dialog's own state since 2.1.3-beta.42 (#825): the restore run reads it, so a tab whose machine waits for the user's answer is kept
 * with its word and not begun, while the dialog itself waits for the Restoring cover to go.
 */
import { create } from 'zustand'
import type { RemoteSignInAsk } from '../../shared/remote-sign-in'

/** A question as it waits in the queue: when it arrived (Date.now). */
export type QueuedSignIn = RemoteSignInAsk & { arrivedAt: number }

interface RemoteSignInState {
  asks: QueuedSignIn[]
  add: (ask: QueuedSignIn) => void
  drop: (id: string) => void
  clear: () => void
}

export const useRemoteSignInStore = create<RemoteSignInState>((set) => ({
  asks: [],
  add: (ask) => set((s) => ({ asks: [...s.asks, ask] })),
  drop: (id) => set((s) => ({ asks: s.asks.filter((a) => a.id !== id) })),
  clear: () => set({ asks: [] }),
}))
