// What another place asks the Accounts page's right bar to show: read once by
// the page, when it is on screen or as it opens. It names what to show and
// holds nothing else.
import { create } from 'zustand'
import type { ProviderId } from '../../shared/providers'

export type PanelRequest =
  /** The Add account form with this provider chosen. */
  | { kind: 'add'; providerId: ProviderId }
  /** Sign this account in again: its sign-in where there is one, else the question. */
  | { kind: 'again'; accountId: string }
  /** The unfinished setup of this account, opened; nothing when there is none. */
  | { kind: 'open'; accountId: string }

interface AccountsPanelStore {
  request: PanelRequest | null
  ask: (request: PanelRequest) => void
  take: () => PanelRequest | null
}

export const useAccountsPanelStore = create<AccountsPanelStore>((set, get) => ({
  request: null,
  ask: (request) => set({ request }),
  take: () => {
    const { request } = get()
    if (request) set({ request: null })
    return request
  },
}))
