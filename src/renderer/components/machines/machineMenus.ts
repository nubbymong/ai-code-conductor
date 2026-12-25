// The Machines page's menus (2.1.3-beta.38, the one menu part,
// ui/ItemMenu.tsx): each a pure function of plain values. The words are the
// page's own (MACHINE_ACTIONS, shared with its questions' buttons); an
// action that asks first has the ellipsis (R2), and one that ends or
// removes is red (R5). An item refused while the page is busy says so.
import { MACHINE_ACTIONS } from '../../../shared/machine-reason-words'
import { menuRule, type MenuEntry, type MenuItem } from '../ui/ItemMenu'
import { MENU_WHY, MENU_WORDS, asks } from '../ui/menuWords'
import { MACHINES_PAGE_WORDS as W, tabsOpenText } from './words'

const item = (testId: string, id: string, label: string, run: () => void, more: Partial<MenuItem> = {}): MenuItem => ({ id, label, run, testId: `${testId}-${id}`, ...more })

/** Another machine's bar head (31): whether its transcripts are read (a
 *  tick, 2.1.3-beta.44), then Remove…, refused while a tab runs there or
 *  while the page is busy. */
export function machineBarMenu(s: { inUse: number; busy: boolean; read: boolean }, act: { remove: () => void; setRead: (read: boolean) => void }, testId: string): MenuEntry[] {
  const why = s.inUse > 0 ? tabsOpenText(s.inUse) : s.busy ? MENU_WHY.busy : null
  return [
    // Written out, not through item(): the feature map reads a mapped menu's entries from these literals.
    { id: 'transcripts', label: W.readTranscripts, check: s.read, run: () => act.setRead(!s.read), testId: `${testId}-transcripts` },
    menuRule('before-remove'),
    { id: 'remove', label: asks(MENU_WORDS.remove), run: act.remove, red: true, testId: `${testId}-remove`, ...(why ? { why } : {}) },
  ]
}

/** A session row of a machine (32): Go to tab where it has one, Re-attach,
 *  End… (which asks first), each where the session has it. */
export function machineSessionMenu(s: { busy: boolean }, act: { goTo?: (() => void) | undefined; reattach?: (() => void) | undefined; end?: (() => void) | undefined }, testId: string): MenuEntry[] {
  const off = s.busy ? { why: MENU_WHY.busy } : {}
  const out: MenuEntry[] = []
  if (act.goTo) out.push(item(testId, 'go-to-tab', MACHINE_ACTIONS.goToTab, act.goTo, off))
  if (act.reattach) out.push(item(testId, 'reattach', MACHINE_ACTIONS.reattach, act.reattach, off))
  if (act.end) out.push(item(testId, 'end', asks(MACHINE_ACTIONS.end), act.end, { red: true, ...off }))
  return out
}

/** A machine's Accounts section (33). */
export function machineAccountsMenu(act: { openAccounts: () => void }, testId: string): MenuEntry[] {
  return [item(testId, 'open-accounts', MENU_WORDS.openAccounts, act.openAccounts)]
}

/** An account on a machine (34): Open in Accounts; Sign out where it can be
 *  signed out there, which asks first for the machine's own sign-in, and is
 *  refused while a tab runs on it or while the page is busy. */
export function machineAccountMenu(s: { signOut: boolean; machineOwn: boolean; inUse: number; busy: boolean }, act: { openInAccounts: () => void; signOut: () => void }, testId: string): MenuEntry[] {
  const out: MenuEntry[] = [item(testId, 'open-in-accounts', W.openInAccounts, act.openInAccounts)]
  if (s.signOut) {
    const why = s.inUse > 0 ? MENU_WHY.inUse : s.busy ? MENU_WHY.busy : null
    out.push(item(testId, 'sign-out', s.machineOwn ? asks(MACHINE_ACTIONS.signOut) : MACHINE_ACTIONS.signOut, act.signOut, why ? { why } : {}))
  }
  return out
}

/** The Other machines head (35). */
export function otherMachinesMenu(act: { howItWorks: () => void }, testId: string): MenuEntry[] {
  return [item(testId, 'how', W.howItWorks, act.howItWorks)]
}
