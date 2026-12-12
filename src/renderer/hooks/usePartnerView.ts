// Command buttons v1 (approved 2026-12-11; ADR-040, PART 2.1): which pane of
// a session is in view, and which of its partner terminals are open.
//
// A session that runs on another machine can have two partner terminals: its
// machine's (place 'session', `<id>-partner`) and this computer's (place
// 'here', `<id>-partner-here`). A session on this computer has its one
// partner, place 'session'. Per session, ONE of the agent (the session's own
// terminal), 'session' or 'here' is in view, and a set of partners is open.
//
// Open means shown once in this run of the app: an open partner's terminal
// stays mounted (it faded in and out as the single one did), so switching
// back and forth costs nothing, and going back to the agent keeps both open.
// A partner is mounted only once it is first opened, never for every session
// up front (adversarial review, #188). Nothing here is persisted; a tab that
// closes forgets both.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PartnerPlace } from '../../shared/multi-spawn-rule'

/** The pane of a session in view: its own terminal, or one of its partners. */
export type PaneInView = 'agent' | PartnerPlace

export interface PartnerViewOf {
  view: PaneInView
  /** The partners opened in this run, in their order on the switch. */
  open: readonly PartnerPlace[]
}

/** Every session's, by its id. A session with none is on its agent. */
export type PartnerViews = Readonly<Record<string, PartnerViewOf>>

const PLACE_ORDER: readonly PartnerPlace[] = ['session', 'here']
const ON_AGENT: PartnerViewOf = Object.freeze({ view: 'agent', open: Object.freeze([]) as readonly PartnerPlace[] })

export function partnerViewOf(views: PartnerViews, sessionId: string): PartnerViewOf {
  return Object.prototype.hasOwnProperty.call(views, sessionId) ? views[sessionId] : ON_AGENT
}

export function isPartnerOpen(views: PartnerViews, sessionId: string, place: PartnerPlace): boolean {
  return partnerViewOf(views, sessionId).open.includes(place)
}

function withView(views: PartnerViews, sessionId: string, next: PartnerViewOf): PartnerViews {
  const cur = partnerViewOf(views, sessionId)
  if (cur.view === next.view && cur.open.length === next.open.length && cur.open.every((p, i) => p === next.open[i])) return views
  return { ...views, [sessionId]: next }
}

/** Open `place` (once) and bring it into view. */
export function showPartner(views: PartnerViews, sessionId: string, place: PartnerPlace): PartnerViews {
  const cur = partnerViewOf(views, sessionId)
  const open = PLACE_ORDER.filter((p) => p === place || cur.open.includes(p))
  return withView(views, sessionId, { view: place, open })
}

/** Back to the agent: every partner stays open. */
export function backToAgent(views: PartnerViews, sessionId: string): PartnerViews {
  const cur = partnerViewOf(views, sessionId)
  return withView(views, sessionId, { view: 'agent', open: cur.open })
}

/** The tool's own press: a partner in view goes back to the agent; with the
 *  agent in view, `place` opens and comes into view. */
export function togglePartner(views: PartnerViews, sessionId: string, place: PartnerPlace = 'session'): PartnerViews {
  return partnerViewOf(views, sessionId).view === 'agent' ? showPartner(views, sessionId, place) : backToAgent(views, sessionId)
}

/** Forget every session that is no longer open (a closed tab forgets both
 *  partners). The same object when nothing goes. */
export function keepSessions(views: PartnerViews, open: ReadonlySet<string>): PartnerViews {
  const gone = Object.keys(views).filter((id) => !open.has(id))
  if (gone.length === 0) return views
  const next: Record<string, PartnerViewOf> = { ...views }
  for (const id of gone) delete next[id]
  return next
}

export interface PartnerView {
  views: PartnerViews
  viewOf: (sessionId: string) => PartnerViewOf
  show: (sessionId: string, place: PartnerPlace) => void
  back: (sessionId: string) => void
  toggle: (sessionId: string, place?: PartnerPlace) => void
}

/** The app's one record of it (App.tsx), kept for the sessions open now. */
export function usePartnerView(sessionIds: readonly string[]): PartnerView {
  const [views, setViews] = useState<PartnerViews>({})
  const idsKey = sessionIds.join('\n')
  useEffect(() => {
    setViews((v) => keepSessions(v, new Set(idsKey === '' ? [] : idsKey.split('\n'))))
  }, [idsKey])
  const show = useCallback((id: string, place: PartnerPlace) => setViews((v) => showPartner(v, id, place)), [])
  const back = useCallback((id: string) => setViews((v) => backToAgent(v, id)), [])
  const toggle = useCallback((id: string, place?: PartnerPlace) => setViews((v) => togglePartner(v, id, place)), [])
  const viewOf = useCallback((id: string) => partnerViewOf(views, id), [views])
  return useMemo(() => ({ views, viewOf, show, back, toggle }), [views, viewOf, show, back, toggle])
}
