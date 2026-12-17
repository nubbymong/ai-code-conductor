import { create } from 'zustand'
import type { HelperCardModel } from './servicesModel'

/**
 * 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the helper cards
 * useHelperCards computed last, for a reader that must not start the same
 * reads again beside it (AskAppStatePublisher, which hands Ask Conductor its
 * band; the title bar's machine part). The title bar's Services cap holds the
 * one useHelperCards that runs: it is always mounted, at the pace main reads the
 * helpers, and these are the cards it computed. Null until it has computed any.
 */
export const useLatestHelperCards = create<{ cards: readonly HelperCardModel[] | null }>(() => ({ cards: null }))
