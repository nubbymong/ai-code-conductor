import { useEffect, useMemo, useRef } from 'react'
import type { Session } from '../stores/sessionStore'
import { useSessionBesidesFigures, useSessionsBesidesFigures } from '../lib/sessionsOn'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useLatestHelperCards } from './services/latestHelperCards'
import { useSwitchList } from './switch-account/useSwitchList'
import { accountTabs } from './accounts/useAccountsPageData'
import { askSessionIsLive, findAskSession } from '../lib/askConductor'
import { askAppStateKey, buildAskAppState } from '../lib/askAppState'

declare const __APP_VERSION__: string

/** How often the window hands main the state again while nothing changed,
 *  so main's copy stays live (app-state-store.ts: 60 s). */
export const ASK_APP_STATE_REPUBLISH_MS = 20_000

/** How often the accounts' figures are read again while Ask Conductor runs:
 *  the Switch Account list reads main's last known figures once per opening
 *  (useSwitchList), so the publisher asks it for them again on this beat
 *  (reloadKnown: accountUsage.lastKnown alone, none of the list's other reads). */
export const ASK_ACCOUNTS_REREAD_MS = 60_000

/** Ask Conductor running now on this computer. Which assistant it runs on
 *  is main's to decide: the app_state tool answers only a launch pty:spawn
 *  marked as Ask Conductor on Claude Code (ask-conductor/ask-sessions.ts), so
 *  the state handed for any other is never read. */
export function liveLocalAsk(sessions: readonly Session[]): Session | undefined {
  const ask = findAskSession(sessions)
  return ask && askSessionIsLive(ask) && !ask.sshConfig ? ask : undefined
}

/**
 * 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): while Ask
 * Conductor runs, the window hands main the app's state for its read-only
 * app_state tool (lib/askAppState.ts): on every change, and every
 * ASK_APP_STATE_REPUBLISH_MS with none. With no Ask Conductor running nothing
 * is read and nothing is sent.
 */
export function AskAppStatePublisher() {
  const ask = useSessionBesidesFigures(liveLocalAsk)
  return ask ? <Publisher ask={ask} /> : null
}

const NO_CARDS: readonly never[] = []

function Publisher({ ask }: { ask: Session }) {
  // The helper cards the title bar's Services cap read last: its reads, not
  // a second run of them beside it (latestHelperCards.ts).
  const cards = useLatestHelperCards((s) => s.cards) ?? NO_CARDS
  const list = useSwitchList(ask)
  const sessions = useSessionsBesidesFigures()
  const machines = useHostAccountsStore((s) => s.machines)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)

  const state = useMemo(() => buildAskAppState({
    app: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
    now: Date.now(),
    cards,
    machines,
    sessions,
    accounts: list?.rows ?? [],
    running: accountTabs(profiles, sessions, snapshot).running,
  }), [cards, machines, sessions, list, profiles, snapshot])

  const latest = useRef(state)
  latest.current = state
  const sentKey = useRef('')

  // The accounts' figures, read again each ASK_ACCOUNTS_REREAD_MS: a share
  // main learns after Ask Conductor started reaches the state this hands on.
  // Only main's last known figures are read (the list's reloadKnown); its
  // sign-in, session and machine reads ran once, when this opened.
  const reload = useRef(list?.reloadKnown)
  reload.current = list?.reloadKnown
  useEffect(() => {
    const t = window.setInterval(() => { reload.current?.() }, ASK_ACCOUNTS_REREAD_MS)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => {
    const key = askAppStateKey(state)
    if (key === sentKey.current) return
    sentKey.current = key
    void Promise.resolve().then(() => window.electronAPI?.askConductor?.publishState?.(state)).catch(() => { /* sent again on the next change or beat */ })
  }, [state])

  useEffect(() => {
    const t = window.setInterval(() => {
      const now = { ...latest.current, at: Date.now() }
      void Promise.resolve().then(() => window.electronAPI?.askConductor?.publishState?.(now)).catch(() => { /* sent again on the next beat */ })
    }, ASK_APP_STATE_REPUBLISH_MS)
    return () => window.clearInterval(t)
  }, [])

  return null
}
