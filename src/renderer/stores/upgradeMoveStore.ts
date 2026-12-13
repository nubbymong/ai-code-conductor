/**
 * The update flow's machines page plan (2.1.3-beta.38, the upgrade
 * migration), read from main once with the config load (App
 * loadAndHydrateConfig), before the launch decision fixes the onboarding
 * pages. `due` is main's own test: the mark absent AND a machine to ask or
 * a session left running under tmux. Passing the page sets it false, so a
 * flow run again in the same start does not show the page.
 */
import { create } from 'zustand'
import type { UpgradeMovePlan } from '../../shared/upgrade/move-types'

interface UpgradeMoveState {
  plan: UpgradeMovePlan | null
  load: () => Promise<void>
  /** The page was passed: not due again in this start. */
  passed: () => void
}

export const useUpgradeMoveStore = create<UpgradeMoveState>((set) => ({
  plan: null,
  load: async () => {
    try {
      const plan = await window.electronAPI?.upgradeMove?.plan()
      set({ plan: plan && typeof plan === 'object' && Array.isArray(plan.rows) && Array.isArray(plan.left) ? plan : null })
    } catch {
      set({ plan: null })
    }
  },
  passed: () => set((s) => ({ plan: s.plan ? { ...s.plan, due: false } : null })),
}))

/** Whether the page is due (read at navigation time, as every page's when()). */
export function upgradeMoveDue(): boolean {
  return useUpgradeMoveStore.getState().plan?.due === true
}
