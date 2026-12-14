// The Sentinel overlay's head menu (2.1.3-beta.38, the one menu part,
// ui/ItemMenu.tsx): a pure function, its words shared with the Services
// head's (menuWords.ts).
import type { MenuEntry } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'

export function sentinelHeadMenu(act: { copyReport: () => void; openLogs: () => void }): MenuEntry[] {
  return [
    { id: 'copy', label: MENU_WORDS.copyReport, run: act.copyReport },
    { id: 'logs', label: MENU_WORDS.openLogs, run: act.openLogs },
  ]
}
