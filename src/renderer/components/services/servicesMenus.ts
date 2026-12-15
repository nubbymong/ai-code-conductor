// The menus of the Services overlay (2.1.3-beta.38, the one menu part,
// ui/ItemMenu.tsx): each a pure function of plain values, its words the
// approved Services and Sentinel v4's, shared ones from menuWords.ts.
import type { MenuEntry } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'

/** The head's menu. */
export function servicesHeadMenu(act: { copyReport: () => void; openLogs: () => void }): MenuEntry[] {
  return [
    { id: 'copy', label: MENU_WORDS.copyReport, run: act.copyReport },
    { id: 'logs', label: MENU_WORDS.openLogs, run: act.openLogs },
  ]
}

/** A service's menu: Restart is refused, with its reason, while it cannot run.
 *  The MCP server's (2.1.3-beta.38) also has Vision's browser, Start browser
 *  and Stop browser (`browser`): the Agent tools page has neither. 2.1.3-beta.39:
 *  Start browser is refused, with its reason (`startWhy`, Restart's shape),
 *  while Vision is off. */
export function serviceRowMenu(restart: { enabled: boolean; why?: string | null }, act: { restart: () => void; showLog: () => void; copyReport: () => void; browser?: { start: () => void; stop: () => void; startWhy?: string | null } }): MenuEntry[] {
  return [
    restart.enabled ? { id: 'restart', label: 'Restart', run: act.restart } : { id: 'restart', label: 'Restart', why: restart.why ?? 'Not now' },
    ...(act.browser ? [
      act.browser.startWhy ? { id: 'browser-start', label: 'Start browser', why: act.browser.startWhy } : { id: 'browser-start', label: 'Start browser', run: act.browser.start },
      { id: 'browser-stop', label: 'Stop browser', run: act.browser.stop, red: true },
    ] : []),
    { id: 'log', label: MENU_WORDS.showLog, run: act.showLog },
    { id: 'copy', label: MENU_WORDS.copyReport, run: act.copyReport },
  ]
}

/** A helper's menu: the state's action while it is not ok (`lead`, its
 *  words), else Check now; then Open machine (where there is a Machines
 *  page to open), Show log, Copy report. */
export function helperCardMenu(lead: string | null, act: { lead: () => void; checkNow: () => void; openMachine: (() => void) | null; showLog: () => void; copyReport: () => void }): MenuEntry[] {
  return [
    lead ? { id: 'lead', label: lead, run: act.lead } : { id: 'check', label: 'Check now', run: act.checkNow },
    ...(act.openMachine ? [{ id: 'machine', label: 'Open machine', run: act.openMachine }] : []),
    { id: 'log', label: MENU_WORDS.showLog, run: act.showLog },
    { id: 'copy', label: MENU_WORDS.copyReport, run: act.copyReport },
  ]
}
