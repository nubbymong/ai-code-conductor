// Renderer mirror of Sentinel's state, and whether its overlay is open.
//
// 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
// 2db7e0ab91292cecba6c3577): Sentinel never opens itself and raises nothing
// at start-up or after a check; its result is in the title bar (the
// Sentinel part's dot, and a mark on each assistant's group). Before, a
// completed analysis with open findings opened the panel once (spec section
// 6, the "Auto-open findings panel" setting); that setting is gone and a
// stored value of it is ignored. The overlay opens from the Sentinel part,
// or from an assistant's mark with that assistant's row open (`focus`).
import { create } from 'zustand'
import { SENTINEL_PROVIDERS, type SentinelProvider, type SentinelStateSnapshot } from '../../shared/sentinel-types'
import { nextSentinelSeen, sentinelCountingKeys, sentinelSeenOf } from '../lib/sentinel-news'
import { useAppMetaStore } from './appMetaStore'

/** Opening Sentinel is what marks it seen (2.1.3-beta.40, the title bar's fold, T5): every key that counts is kept in the
 *  app's meta (the newest 200), so the Sentinel part, which slides out of the fold for a finding that is new, goes back and
 *  does not come again for it, however the app is restarted. Only what the overlay shows is marked: the findings of the
 *  assistants in use (`inUse`, which the title bar's feed keeps here; before it has said, every assistant), so a finding of
 *  an assistant that is off is still news when it is turned on. Never before the meta is loaded (it would overwrite it), and
 *  nothing is written when nothing is new. */
function markSeen(snap: SentinelStateSnapshot | null, inUse: readonly SentinelProvider[] | null): void {
  const app = useAppMetaStore.getState()
  if (!app.isLoaded) return
  const next = nextSentinelSeen(sentinelSeenOf(app.meta.sentinelSeen), sentinelCountingKeys(snap, inUse ?? SENTINEL_PROVIDERS))
  if (next) app.update({ sentinelSeen: next })
}

interface SentinelUiState {
  snap: SentinelStateSnapshot | null
  panelOpen: boolean
  /** The assistants in use, as the title bar's feed last said (the rows Sentinel shows): what opening marks as seen.
   *  Null until it has said. */
  inUse: readonly SentinelProvider[] | null
  /** The row to open as the overlay opens from a mark, and a count that
   *  changes with each such press (the same mark pressed again opens its
   *  row again). Null: no row asked for. */
  focus: { harness: SentinelProvider; seq: number } | null
  hydrate: () => Promise<void>
  setPanelOpen: (open: boolean) => void
  /** Opens the overlay with `harness`'s row open. */
  openAt: (harness: SentinelProvider) => void
  /** A state push: the mirror only (it opens nothing); exported for tests. */
  applyUpdate: (next: SentinelStateSnapshot) => void
}

export const useSentinelStore = create<SentinelUiState>((set, get) => ({
  snap: null,
  panelOpen: false,
  inUse: null,
  focus: null,

  applyUpdate: (next) => set({ snap: next }),

  hydrate: async () => {
    // Subscribe before get (registryStore pattern); listener is process-lifetime.
    window.electronAPI.sentinel.onUpdate((snap) => get().applyUpdate(snap))
    try {
      // Sentinel off answers null: disabled is a
      // first-class state (snap stays null, dot hidden), not an error.
      const snap = await window.electronAPI.sentinel.getState()
      // A push may have raced the invoke; never overwrite a fresher snapshot
      // with the stale request/reply result (could re-latch analyzing=true).
      if (snap && !get().snap) set({ snap })
    } catch {
      // A failed read leaves snap as it is (null at start: dot hidden).
    }
  },

  setPanelOpen: (open) => {
    if (open) markSeen(get().snap, get().inUse)
    set(open ? { panelOpen: true } : { panelOpen: false, focus: null })
  },

  openAt: (harness) => {
    markSeen(get().snap, get().inUse)
    set((s) => ({ panelOpen: true, focus: { harness, seq: (s.focus?.seq ?? 0) + 1 } }))
  },
}))
