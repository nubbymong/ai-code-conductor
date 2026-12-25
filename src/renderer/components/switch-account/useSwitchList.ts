// The Switch account list of one tab (2.1.3-beta.33): the one list
// (SwitchMenu.tsx) reads it, and so do the Start session dialog and the Ask
// Conductor publisher, so they never disagree.
//
// Its source is the Accounts page's, never a reading of its own:
//  - the page's lines (accounts/ledger.ts ledgerItems) over the stores the app
//    keeps (the account profiles, the provider registry), with what the page
//    last showed (accountsPageShown) and main's last known figures
//    (accountUsage.lastKnown, the page's first draw: kept in main, no network,
//    no credential read), the page's figure first, as the page merges them;
//  - this computer's sign-ins as the page's quiet re-read takes them
//    (accountProfiles.authInfo, quiet), for "signed in here";
//  - In use as the page counts it: this window's tabs (accountTabs), the
//    app's record of its sessions, the sessions held on This computer and the
//    sessions kept on each machine and the left-running entries not known to
//    be dead, merged once per session (shared/account-views.ts
//    sessionsOnAccounts). The kept-sessions list of each machine is the one
//    source this list does not read itself (one exec per machine, too much
//    for a right-click): it takes what the page last read of it
//    (accounts/useAccountSessions accountsKeptSessions), so an account whose
//    only session is kept on a machine is In use here as on the page once
//    the page has been shown this run.
//  - another machine's sign-ins from its last read (hostAccountsStore), as
//    the Accounts bar's Machines row and the Machines page read them.
// What it read last is kept while the app runs, so the next opening draws at
// once.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '../../stores/sessionStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSessionsBesidesFigures } from '../../lib/sessionsOn'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { hostAccountsOf, useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { useReachStore } from '../../stores/reachStore'
import { cardEnded } from '../../utils/cardState'
import { useClaudeOff } from '../../lib/claudeOff'
import { sessionsOnAccounts } from '../../../shared/account-views'
import type { SessionAccountEntry } from '../../../shared/account-types'
import type { ProfileAuthInfo } from '../../../shared/account-auth'
import type { AccountUsage } from '../../../shared/usage-types'
import type { ProviderId } from '../../../shared/providers'
import { ledgerItems, PROFILES_PROVIDER } from '../accounts/ledger'
import type { AccountsPageData } from '../accounts/model'
import { accountsPageShown, accountTabs } from '../accounts/useAccountsPageData'
import { accountsKeptSessions, readHeld, readRecord, tabsWithRecord, type Held } from '../accounts/useAccountSessions'
import { THIS_COMPUTER } from '../accounts/words'
import { switchAccountItems } from '../../utils/switchAccountItems'
import { machineLabel, sessionMachine, sshTarget } from '../../utils/hostAccounts'
import { readSetupTokens, tokenSignsInThere } from '../../utils/machineStart'
import type { SetupTokensState } from '../../../shared/setup-token'
import { sessionHostAccountId, signsInByRegistry } from '../../utils/hostProviderAccounts'
import { mergeUsage, switchRows, type SwitchPlace, type SwitchRow } from './model'

/** What the list read last, kept while the app runs (never saved). */
interface Reads {
  auth: Record<string, ProfileAuthInfo> | null
  known: Record<string, AccountUsage>
  record: readonly SessionAccountEntry[]
  held: readonly Held[]
  tokens: SetupTokensState | null
}
const last: Reads = { auth: null, known: {}, record: [], held: [], tokens: null }

/** Forget what the list read last (tests). */
export function forgetSwitchListReads(): void {
  Object.assign(last, { auth: null, known: {}, record: [], held: [], tokens: null })
}

async function readAuth(): Promise<Record<string, ProfileAuthInfo> | null> {
  try {
    const door = window.electronAPI?.accountProfiles?.authInfo
    if (typeof door !== 'function') return null
    const list = await door({ quiet: true })
    return Array.isArray(list) ? Object.fromEntries(list.map((a) => [a.profileId, a])) : null
  } catch { return null }
}

/** Main's last known figure of each profile, as the page's first draw takes
 *  them (useAccountsPageData loadClaude). */
async function readKnown(): Promise<Record<string, AccountUsage> | null> {
  try {
    const door = window.electronAPI?.accountUsage?.lastKnown
    if (typeof door !== 'function') return null
    const list = await door()
    if (!Array.isArray(list)) return null
    const ok = list.filter((u): u is AccountUsage =>
      !!u && typeof u.profileId === 'string' && u.status === 'ok' && Array.isArray(u.buckets) && typeof u.fetchedAt === 'number')
    return Object.fromEntries(ok.map((u) => [u.profileId, u]))
  } catch { return null }
}

/** One profile's figure again from main, as the page's own sign-in again
 *  takes it (useAccountsPageData refreshProfile); null when none came. */
async function readOne(profileId: string): Promise<AccountUsage | null> {
  try {
    const door = window.electronAPI?.accountUsage?.fetchOne
    if (typeof door !== 'function') return null
    const one = await door(profileId)
    return one && typeof one.profileId === 'string' && typeof one.fetchedAt === 'number' && Array.isArray(one.buckets) ? one : null
  } catch { return null }
}

export interface SwitchList {
  /** The tab's machine by its own name: This computer, or the machine's. */
  machineName: string
  /** The tab runs on another machine (through the session helper). */
  remote: boolean
  /** The machine's id, for its sign-in tab; undefined for This computer or
   *  a machine not on the list. */
  did: string | undefined
  providerId: ProviderId
  /** Where the provider's accounts live: the app's profiles, or the registry. */
  source: 'profile' | 'registry'
  rows: SwitchRow[]
  /** This opening's reads have all answered (or failed): the rows hold
   *  still from here (the list then puts the focus on its first row). */
  settled: boolean
  /** A sign-in of `profileId` here has landed: its sign-in and its figure
   *  are read again, so its row leaves "Signing in" for what it now is (the
   *  page's own sign-in again does the same for its line). */
  signedIn: (profileId: string) => void
  /** Main's last known figures again (accountUsage.lastKnown alone: no
   *  sign-in, session or machine read), for a list kept open past its
   *  opening, as the Ask Conductor publisher's. */
  reloadKnown: () => void
}

/**
 * The list of `session` (null: none, and nothing is read). The reads run
 * once per opening of the list; the stores keep it current after,
 * and a list kept open can read main's figures again (reloadKnown).
 * `did`: the machine a notice names, when the list answers one (it is the
 * tab's machine; the notice says which on the list). `starting`: the tab is
 * being started (the Start session dialog's, 2.1.3-beta.38): it runs on no
 * account yet, so it puts no account In use.
 */
export function useSwitchList(session: Session | null | undefined, did?: string, starting = false): SwitchList | null {
  const enabled = !!session
  const claudeOff = useClaudeOff()
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const aliases = useSettingsStore((s) => s.settings.accountAliases)
  const colourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const sessions = useSessionsBesidesFigures()
  const machines = useHostAccountsStore((s) => s.machines)
  const byProvider = useHostAccountsStore((s) => s.byProvider)
  const entries = useDetachedRemotesStore((s) => s.entries)
  const reachView = useReachStore((s) => s.view)
  const [reads, setReads] = useState<Reads>(() => ({ ...last }))
  const [settled, setSettled] = useState(false)
  // The sign-in a row started can land after the list has gone: what it
  // reads then is still kept (for the next opening), and nothing is drawn.
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const signedIn = useCallback((profileId: string) => {
    const take = (part: Partial<Reads>) => {
      Object.assign(last, part)
      if (mounted.current) setReads((prev) => ({ ...prev, ...part }))
    }
    void readAuth().then((auth) => { if (auth) take({ auth }) })
    void readOne(profileId).then((one) => { if (one) take({ known: { ...last.known, [profileId]: one } }) })
  }, [])
  const reloadKnown = useCallback(() => {
    void readKnown().then((known) => {
      if (!known) return
      Object.assign(last, { known })
      if (mounted.current) setReads((prev) => ({ ...prev, known }))
    })
  }, [])

  useEffect(() => {
    if (!enabled) return
    let alive = true
    const take = (part: Partial<Reads>) => {
      Object.assign(last, part)
      if (alive) setReads((prev) => ({ ...prev, ...part }))
    }
    void Promise.all([
      readAuth().then((auth) => { if (auth) take({ auth }) }),
      readKnown().then((known) => { if (known) take({ known }) }),
      readRecord().then((record) => { if (record) take({ record }) }),
      readHeld().then((held) => { if (held) take({ held }) }),
      readSetupTokens().then((tokens) => { take({ tokens }) }),
    ]).then(() => { if (alive) setSettled(true) })
    return () => { alive = false }
  }, [enabled])

  return useMemo((): SwitchList | null => {
    if (!session) return null
    const now = Date.now()
    const providerId: ProviderId = session.provider ?? PROFILES_PROVIDER
    // A provider whose accounts are the registry's (its descriptor says so,
    // as for a sign-in on a machine; accounts/ledger.ts lists them while the
    // registry is ready), or the app's own profiles.
    const ofRegistry = signsInByRegistry(providerId)
    const shown = accountsPageShown()
    // The page's figure, or main's last known one where that is newer.
    const usage = mergeUsage(shown.usage, reads.known)
    const auth: Record<string, ProfileAuthInfo> = { ...shown.auth, ...(reads.auth ?? {}) }
    const { running, tabs } = accountTabs(profiles, sessions, snapshot)
    const leftRunning = entries.filter((e) => !cardEnded(reachView, e.sessionId)).map((e) => ({ sessionId: e.sessionId, label: e.label, did: e.did }))
    const merged = sessionsOnAccounts({ tabs: tabsWithRecord(tabs, reads.record), held: reads.held, kept: accountsKeptSessions(), leftRunning, record: reads.record })
    if (starting) {
      for (const [key, list] of merged) {
        const rest = list.filter((x) => x.sessionId !== session.id)
        if (rest.length > 0) merged.set(key, rest)
        else merged.delete(key)
      }
    }
    const data: AccountsPageData = {
      now,
      platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
      profiles: { on: !claudeOff, list: claudeOff ? [] : profiles, auth, usage, lastOkAt: shown.lastOkAt, web: {}, cliAuthMethod: {}, ...(colourOverrides ? { colourOverrides } : {}) },
      registry: { on: ofRegistry, usage: ofRegistry ? shown.views : {}, web: {} },
      accounts: snapshot,
      running,
      sessions: merged,
    }
    const items = ledgerItems(data).filter((it) => it.providerId === providerId)

    const remote = !!session.sshConfig
    const machine = !remote ? undefined : (did ? machines.find((m) => m.did === did) : undefined) ?? sessionMachine(session, machines)
    const read = machine ? hostAccountsOf({ byProvider }, session.provider, machine.did) : undefined
    const machineName = !remote ? THIS_COMPUTER : machine ? machineLabel(machine) : sshTarget(session.sshConfig!)
    const live = sessions.filter((s) => !s.ptyExited)
    const place: SwitchPlace = remote
      ? {
          kind: 'machine',
          read,
          token: new Set(machine ? profiles.filter((p) => tokenSignsInThere(reads.tokens, p.id, machine.did, session.sshConfig, read)).map((p) => p.id) : []),
          signingIn: new Set(live
            .filter((s) => s.remoteAccountSignIn && machine && sessionMachine(s, machines)?.did === machine.did && (s.provider ?? PROFILES_PROVIDER) === providerId)
            .map((s) => sessionHostAccountId(s) ?? '')),
        }
      : { kind: 'here', signingIn: new Set(live.filter((s) => s.signInAgain === true && s.needsLogin === true && s.sessionType === 'local' && !!s.profileId).map((s) => s.profileId!)) }

    // The accounts the switch itself offers (its own list: the provider's,
    // archived ones and, on another machine, this computer's own sign-in left
    // out), with the current one and the ones it refuses.
    const host = remote ? { machineName, accounts: read } : undefined
    const offered = switchAccountItems(session, { profiles, aliases, snapshot }, host)
    // A local tab that names no profile runs on the primary (#269).
    const primaryId = !remote && !ofRegistry && !session.profileId ? profiles.find((p) => p.isPrimary)?.id : undefined
    const allowed = offered.map((o) => ({
      id: o.value,
      label: o.label,
      address: o.detail ? o.title : '',
      current: o.active || o.value === primaryId,
      disabled: o.disabled,
      ...(o.state && o.state !== 'confirm at launch' ? { state: o.state } : {}),
    }))
    const source = ofRegistry ? 'registry' as const : 'profile' as const
    const rows = switchRows({ allowed, items, providerId, source, place, now })
    return { machineName, remote, did: machine?.did, providerId, source, rows, settled, signedIn, reloadKnown }
  }, [session, did, starting, claudeOff, profiles, aliases, colourOverrides, snapshot, sessions, machines, byProvider, entries, reachView, reads, settled, signedIn, reloadKnown])
}
