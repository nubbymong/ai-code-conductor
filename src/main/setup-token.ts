/**
 * The setup token (2.1.3-beta.44): a long-lived sign-in the account's own program makes, for the machines the user ticks.
 *
 * The token is in this computer's key store (credential-store.ts, under a key the window's credential door cannot name) and
 * nowhere else here: not in setup-tokens.json, not in a log, not in an error, not in an answer to the window. It leaves this
 * module two ways only: to the clipboard, while the window that shows it once is open, and to the start of the program on a
 * ticked machine. The app never uses it for a request of its own.
 *
 * setup-tokens.json holds, for each account, the two dates, whether the program named the account, the ticked machines' ids
 * and a one-way digest of the account's address, so a token is never used after the account here became another one. A record
 * that does not read is never written over. It is read and written off the main thread, one change at a time.
 *
 * Electron-free: what it touches comes in by its dependencies. No default export.
 */
import { readFile } from 'fs/promises'
import { createHash } from 'crypto'
import { Terminal } from '@xterm/headless'
import { atomicWriteFileDurable } from './atomic-write'
import { canonicaliseEmail } from '../shared/account-chip-color'
import { isValidProfileId } from '../shared/profile-id'
import { REMOTE_DID_RE } from '../shared/remote-machines'
import type { KeyStoreKind, SetupTokenEntry, SetupTokenHeld, SetupTokenMade, SetupTokenStanding, SetupTokensState } from '../shared/setup-token'
import type { ProviderSetupCommand, ProviderSetupToken } from './providers/types'
import type { CredentialRead } from './credential-store'

/** The hidden terminal is this wide, so a token stands whole on one line. */
export const TOKEN_COLS = 500
const TOKEN_ROWS = 60
/** With a token on the screen and nothing more printed for this long, the command is taken as done. */
const SETTLE_MS = 2_000
const DAY_MS = 86_400_000

/** A run of the program in a terminal that is not shown. */
export interface HiddenTerminalStart {
  file: string
  args: string[]
  env: Record<string, string>
  cwd: string
  cols: number
  rows: number
  onData: (chunk: string) => void
  onExit: (code: number) => void
}

export interface SetupTokenDeps {
  /** setup-tokens.json, read per call (it follows the CONFIG folder). */
  file(): string
  keys: {
    save(key: string, value: string): boolean
    read(key: string): CredentialRead
    remove(key: string): boolean
  }
  keyStore(): KeyStoreKind
  /** The account's program's setup token, or null where it makes none. */
  setupTokenOf(profileId: string): ProviderSetupToken | null
  /** The accounts of this computer whose program makes one. */
  supported?(): string[]
  /** The address this computer holds for the account, or null. */
  email(profileId: string): string | null
  prepare(profileId: string, token: ProviderSetupToken): Promise<ProviderSetupCommand>
  terminal(start: HiddenTerminalStart): { kill(): void }
  now(): number
  log(message: string): void
  /** Why `profileId` cannot make one here, where that is known before a start; null: it may. */
  refusal?(profileId: string): string | null
  clipboard(text: string): void
  /** How long the approval in the browser may take. */
  timeoutMs: number
}

interface Kept extends SetupTokenEntry {
  /** One-way digest of the address the token was made for. */
  address: string
}

const keyOf = (profileId: string): string => `setup-token:${profileId}`
const digestOf = (email: string): string => createHash('sha256').update(`aicc-setup-token\0${canonicaliseEmail(email)}`, 'utf8').digest('hex')
const no = (reason: Exclude<SetupTokenMade, { ok: true }>['reason'], message?: string): SetupTokenMade => ({ ok: false, reason, ...(message ? { message } : {}) })

function entryOf(raw: unknown): Kept | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.made !== 'number' || !Number.isFinite(o.made) || typeof o.until !== 'number' || !Number.isFinite(o.until)) return null
  if (o.check !== 'ok' && o.check !== 'unchecked') return null
  if (typeof o.address !== 'string' || !/^[0-9a-f]{64}$/.test(o.address) || !Array.isArray(o.machines)) return null
  return { made: o.made, until: o.until, check: o.check, address: o.address, machines: o.machines.filter((m): m is string => typeof m === 'string' && REMOTE_DID_RE.test(m)) }
}

type Run = { screen: string[] } | 'cancelled' | 'timeout'

export function createSetupTokens(deps: SetupTokenDeps) {
  let making: { profileId: string; cancel: () => void; cancelled: boolean } | null = null
  /** The account whose just-made token the window that shows it once may still copy. */
  let shown: string | null = null

  let changes: Promise<unknown> = Promise.resolve()
  /** One read and write of the record at a time, in the order asked. */
  function inTurn<T>(change: () => Promise<T>): Promise<T> {
    const next = changes.then(change)
    changes = next.catch(() => {})
    return next
  }

  /** The record; null when it is there and does not read. */
  async function record(): Promise<Map<string, Kept> | null> {
    let text: string
    try {
      text = await readFile(deps.file(), 'utf8')
    } catch (err) {
      return (err as NodeJS.ErrnoException)?.code === 'ENOENT' ? new Map() : null
    }
    try {
      const accounts = (JSON.parse(text) as { accounts?: unknown }).accounts
      if (!accounts || typeof accounts !== 'object') return null
      const out = new Map<string, Kept>()
      for (const [id, raw] of Object.entries(accounts)) {
        const entry = isValidProfileId(id) ? entryOf(raw) : null
        if (entry) out.set(id, entry)
      }
      return out
    } catch {
      return null
    }
  }

  async function write(all: Map<string, Kept>): Promise<boolean> {
    try {
      await atomicWriteFileDurable(deps.file(), JSON.stringify({ version: 1, accounts: Object.fromEntries(all) }))
      return true
    } catch (err) {
      deps.log(`[setup-token] setup-tokens.json was not written (${(err as NodeJS.ErrnoException)?.code ?? 'error'})`)
      return false
    }
  }

  /** Whether a start would take `entry` now: the one rule, for the start and for what the window says. The token goes to the
   *  start alone. */
  function standing(profileId: string, entry: Kept): { stands: Exclude<SetupTokenStanding, 'ok'> } | { stands: 'ok'; token: string; email: string } {
    const email = deps.email(profileId)
    if (entry.until <= deps.now()) return { stands: 'ended' }
    if (!email || entry.address !== digestOf(email)) return { stands: 'other-account' }
    const kept = deps.keys.read(keyOf(profileId))
    return 'password' in kept ? { stands: 'ok', token: kept.password, email } : { stands: 'unreadable' }
  }

  function run(profileId: string, token: ProviderSetupToken, command: Exclude<ProviderSetupCommand, { refused: string }>): Promise<Run> {
    return new Promise<Run>((resolve) => {
      const term = new Terminal({ cols: TOKEN_COLS, rows: TOKEN_ROWS, scrollback: 2000, scrollOnEraseInDisplay: true, allowProposedApi: true })
      let over = false
      let exited = false
      let quiet: ReturnType<typeof setTimeout> | undefined
      let handle: { kill(): void } | undefined
      const screen = (): string[] => {
        const buffer = term.buffer.active
        return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)?.translateToString(true) ?? '')
      }
      const finish = (how: 'screen' | 'cancelled' | 'timeout'): void => {
        if (over) return
        over = true
        clearTimeout(limit)
        if (quiet) clearTimeout(quiet)
        const result: Run = how === 'screen' ? { screen: screen() } : how
        if (!exited) try { handle?.kill() } catch { /* it is gone */ }
        term.dispose()
        resolve(result)
      }
      // At the limit a token already on the screen is still taken.
      const limit = setTimeout(() => finish(token.read(screen()) ? 'screen' : 'timeout'), deps.timeoutMs)
      if (making) making.cancel = () => finish('cancelled')
      try {
        handle = deps.terminal({
          file: command.file, args: command.args, env: command.env, cwd: command.cwd, cols: TOKEN_COLS, rows: TOKEN_ROWS,
          onData: (chunk) => {
            if (over) return
            term.write(chunk, () => {
              if (over) return
              if (quiet) clearTimeout(quiet)
              if (token.read(screen())) quiet = setTimeout(() => finish('screen'), SETTLE_MS)
            })
          },
          onExit: () => {
            exited = true
            // After everything written before it has been read.
            if (!over) term.write('', () => finish('screen'))
          },
        })
      } catch (err) {
        deps.log(`[setup-token] the command did not start for ${profileId} (${(err as NodeJS.ErrnoException)?.code ?? 'error'})`)
        exited = true
        finish('screen')
      }
    })
  }

  async function makeFor(profileId: string, token: ProviderSetupToken, email: string): Promise<SetupTokenMade> {
    const command = await deps.prepare(profileId, token)
    if ('refused' in command) return no('refused', command.refused)
    let done: Run
    try {
      if (making?.cancelled) return no('cancelled')
      done = await run(profileId, token, command)
    } finally {
      command.release()
    }
    if (done === 'cancelled') return no('cancelled')
    if (done === 'timeout') return no('timeout')
    const found = token.read(done.screen)
    if (found === null) return no('no-token')
    if (found === 'broken') return no('broken')
    const said = token.account(done.screen)
    if (said && canonicaliseEmail(said) !== canonicaliseEmail(email)) return no('other-account')
    return inTurn(async (): Promise<SetupTokenMade> => {
      // Read again: a tick or a removal may have come while the browser was open.
      const all = await record()
      if (making?.cancelled) return no('cancelled')
      if (!all) return no('not-saved')
      const before = deps.keys.read(keyOf(profileId))
      if (!deps.keys.save(keyOf(profileId), found.token)) return no('not-saved')
      const made = deps.now()
      const check = said ? 'ok' : 'unchecked'
      all.set(profileId, { made, until: made + token.days * DAY_MS, check, address: digestOf(email), machines: all.get(profileId)?.machines ?? [] })
      if (!(await write(all))) {
        if ('password' in before) deps.keys.save(keyOf(profileId), before.password)
        else deps.keys.remove(keyOf(profileId))
        return no('not-saved')
      }
      shown = profileId
      return { ok: true, check }
    })
  }

  async function make(profileId: string): Promise<SetupTokenMade> {
    if (making) return no('busy')
    const token = isValidProfileId(profileId) ? deps.setupTokenOf(profileId) : null
    if (!token) return no('refused', 'This account makes no setup token.')
    if (deps.keyStore() !== 'own') return no('no-key-store')
    const known = deps.refusal?.(profileId)
    if (known) return no('refused', known)
    const email = deps.email(profileId)
    if (!email) return no('refused', 'Sign this account in on this computer first.')
    // Taken before the first wait, so a second press finds it.
    making = { profileId, cancelled: false, cancel: () => {} }
    const mine = making
    mine.cancel = () => { mine.cancelled = true }
    shown = null
    try {
      if (!(await record())) return no('not-saved')
      const made = await makeFor(profileId, token, email)
      deps.log(`[setup-token] make for ${profileId}: ${made.ok ? 'kept' : made.reason}`)
      return made
    } catch (err) {
      deps.log(`[setup-token] make for ${profileId} failed (${(err as NodeJS.ErrnoException)?.code ?? 'error'})`)
      return no('refused', 'The setup token could not be made.')
    } finally {
      making = null
    }
  }

  function cancel(profileId: string): void {
    if (making?.profileId !== profileId) return
    making.cancelled = true
    making.cancel()
  }

  /** Delete: the token, its dates and its ticks. */
  function remove(profileId: string): Promise<boolean> {
    cancel(profileId)
    if (shown === profileId) shown = null
    return inTurn(async () => {
      if (!deps.keys.remove(keyOf(profileId))) return false
      const all = await record()
      if (!all) return false
      return !all.delete(profileId) || write(all)
    })
  }

  return {
    make,
    cancel,
    remove,
    /** An account that is removed takes its token, dates and ticks along. */
    async forgetAccount(profileId: string): Promise<void> {
      if (isValidProfileId(profileId)) await remove(profileId)
    },
    /** A machine that leaves the list takes its ticks along. */
    forgetMachine(did: string): Promise<void> {
      return inTurn(async () => {
        const all = await record()
        if (!all) return
        let changed = false
        for (const entry of all.values()) {
          const kept = entry.machines.filter((m) => m !== did)
          changed ||= kept.length !== entry.machines.length
          entry.machines = kept
        }
        if (changed) await write(all)
      })
    },
    tick(profileId: string, did: string, on: boolean): Promise<boolean> {
      return inTurn(async () => {
        const all = await record()
        const entry = all?.get(profileId)
        if (!all || !entry || !REMOTE_DID_RE.test(did)) return false
        entry.machines = [...entry.machines.filter((m) => m !== did), ...(on ? [did] : [])]
        return write(all)
      })
    },
    /** What a start on machine `did` hands the program, and the address this computer chose it for; null for a start on the
     *  machine's own sign-in: an unticked machine, a token past its date, or an account here that became another one. */
    async forStart(profileId: string, did: string): Promise<{ token: string; email: string } | null> {
      const entry = (await inTurn(record))?.get(profileId)
      if (!entry || !entry.machines.includes(did)) return null
      const now = standing(profileId, entry)
      return now.stands === 'ok' ? { token: now.token, email: now.email } : null
    },
    async state(): Promise<SetupTokensState> {
      const accounts: Record<string, SetupTokenHeld> = {}
      for (const [id, kept] of (await inTurn(record)) ?? []) {
        const { address: _address, ...entry } = kept
        accounts[id] = { ...entry, stands: standing(id, kept).stands }
      }
      const supported = deps.supported?.() ?? []
      const cannotMake: Record<string, string> = {}
      for (const id of supported) {
        const why = deps.refusal?.(id)
        if (why) cannotMake[id] = why
      }
      return { making: making?.profileId ?? null, keyStore: deps.keyStore(), accounts, supported, cannotMake }
    },
    /** The start of a token the window that shows it once may show: the part every token begins with. */
    shownStart(profileId: string): string | null {
      return shown === profileId ? deps.setupTokenOf(profileId)?.start ?? null : null
    },
    /** Copy, from the window that shows it once. */
    copy(profileId: string): boolean {
      if (shown !== profileId) return false
      const kept = deps.keys.read(keyOf(profileId))
      if (!('password' in kept)) return false
      deps.clipboard(kept.password)
      return true
    },
    closeCopy(profileId: string): void {
      if (shown === profileId) shown = null
    },
    /** The app is closing: a run that waits for the browser ends. */
    stop(): void {
      if (making) cancel(making.profileId)
    },
  }
}

export type SetupTokens = ReturnType<typeof createSetupTokens>

let app: SetupTokens | null = null
/** The app's one, made by src/main/index.ts at start-up. */
export function setAppSetupTokens(made: SetupTokens): void { app = made }
export const appSetupTokens = (): SetupTokens | null => app
