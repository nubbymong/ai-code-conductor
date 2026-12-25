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

export type SetupTokenRefusal =
  | 'no-key-store' | 'busy' | 'not-saved' | 'refused' | 'no-token' | 'broken' | 'other-account' | 'cancelled' | 'timeout'

export type SetupTokenMade = { ok: true; check: 'ok' | 'unchecked' } | { ok: false; reason: SetupTokenRefusal; message?: string }

export interface SetupTokensState {
  /** The account whose approval is being waited for, or null. */
  making: string | null
  keyStore: KeyStoreKind
  /** The tokens there are, by account id. */
  accounts: Record<string, SetupTokenEntry>
  /** The accounts whose program makes one. */
  supported: string[]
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
