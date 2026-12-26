// What the window knows of the setup tokens (2.1.3-beta.44): dates, ticks and states, never a token.

/** Whether this computer can keep one: its own key store, none, or one that gives no key in this run. */
export type KeyStoreKind = 'own' | 'none' | 'closed'

/** One account's token. `machines` are the ticked machines' ids. `check`: the program named the account, or it could not be read. */
export interface SetupTokenEntry {
  made: number
  until: number
  check: 'ok' | 'unchecked'
  machines: string[]
}

/** Whether a start on a ticked machine would take a token now, as the start itself reads it: past its date, made for an address the
 *  account here no longer has, or a key that does not read on this computer. */
export type SetupTokenStanding = 'ok' | 'ended' | 'other-account' | 'unreadable'

/** One account's token as the window sees it. */
export interface SetupTokenHeld extends SetupTokenEntry {
  stands: SetupTokenStanding
}

/** Whether a start from this config can take a token: not one that runs a command of the config's first, nor one in a container
 *  (the token would be in that command's environment). One rule for the start and for what the window says. */
export function setupTokenReaches(ssh: { postCommand?: string; containerRef?: string; runtime?: { type?: string } } | undefined): boolean {
  return !ssh?.postCommand?.trim() && ssh?.containerRef === undefined && ssh?.runtime?.type !== 'container'
}

export type SetupTokenRefusal =
  | 'no-key-store' | 'busy' | 'not-saved' | 'refused' | 'no-token' | 'broken' | 'other-account' | 'cancelled' | 'timeout'

export type SetupTokenMade = { ok: true; check: 'ok' | 'unchecked' } | { ok: false; reason: SetupTokenRefusal; message?: string }

export interface SetupTokensState {
  /** The account whose approval is being waited for, or null. */
  making: string | null
  keyStore: KeyStoreKind
  /** The tokens there are, by account id. */
  accounts: Record<string, SetupTokenHeld>
  /** The accounts whose program makes one. */
  supported: string[]
  /** Those of them that cannot make one here, and why, where that is known before a start (a Mac's other accounts). */
  cannotMake?: Record<string, string>
}

/** What the window asks of it (preload `accounts.setupToken`). No answer carries a token. */
export interface SetupTokenBridge {
  state: () => Promise<SetupTokensState>
  /** `start`: the part every token begins with, shown in the window that shows a new one once. */
  make: (accountId: string) => Promise<SetupTokenMade & { start?: string }>
  cancel: (accountId: string) => Promise<boolean>
  remove: (accountId: string) => Promise<boolean>
  tick: (accountId: string, machineId: string, on: boolean) => Promise<boolean>
  /** Puts the token just made on the clipboard, while the window that shows it is open. */
  copy: (accountId: string) => Promise<boolean>
  copyClose: (accountId: string) => Promise<boolean>
}
