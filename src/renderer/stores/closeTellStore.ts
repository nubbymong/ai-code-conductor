import { create } from 'zustand'

/**
 * QWARN40: each session the close dialog told (Tell session: "Closing soon: ..."),
 * by the run stamp of the tab then (components/TabToast.tsx tabRunStamp), so a
 * session told once stays Told when the dialog is opened again, and a new run
 * of the tab (a restart) forgets it. Its own record, never the Restart
 * control's (stores/restartFlowStore.ts told): that one says a Restart was
 * announced, and must not claim a heads-up this dialog sent.
 */
interface CloseTellState {
  told: Record<string, string>
  setTold: (sessionId: string, stamp: string) => void
}

export const useCloseTellStore = create<CloseTellState>((set) => ({
  told: {},
  setTold: (sessionId, stamp) => set((s) => (s.told[sessionId] === stamp ? s : { told: { ...s.told, [sessionId]: stamp } })),
}))
