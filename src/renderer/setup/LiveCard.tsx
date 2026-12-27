// The card of a session that is back: its own card, with what the app knows of its live tab, read where the sidebar's
// card reads it. What the app does not know is left out.
import React from 'react'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useCardReadings } from '../components/sidebar/SessionRow'
import { attentionShown } from '../components/sidebar/cardState'
import { SessionCardLook } from './look/MachineParts'
import type { SessionLook } from './look/types'

export function LiveCard({ s, machine }: { s: SessionLook; machine: string }) {
  const tab = useSessionStore((st) => st.sessions.find((x) => x.id === s.id))
  return tab ? <OfTab s={s} machine={machine} tab={tab} /> : <SessionCardLook s={s} machine={machine} back />
}

function OfTab({ s, machine, tab }: { s: SessionLook; machine: string; tab: Session }) {
  // The page covers the app, so nobody is looking at the tab.
  const { state, contextPercent, account, model, effort } = useCardReadings(tab, attentionShown(tab, false))
  return <SessionCardLook s={{ ...s, state, contextPercent, account, model, effort }} machine={machine} back />
}
