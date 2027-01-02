/**
 * Restart from a session card's menu: the warning the status line's Restart
 * opens (components/RestartControl.tsx), with the same state, the same Tell and
 * Pick a conversation, drawn beside the card it was opened on, also for a tab
 * that is not on show (the tab on show does not change). What it says and does
 * is hooks/useRestartInput, so it is the same Restart. Mounted once in the
 * panel, however many cards there are.
 */
import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useSessionStore, type Session } from '../../stores/sessionStore'
import { useRestartFlowStore } from '../../stores/restartFlowStore'
import { useRestartInput } from '../../hooks/useRestartInput'
import { useHelperTabHost } from '../../hooks/useHelperTabHost'
import { RestartWarning } from '../RestartControl'

const cardOf = (sessionId: string): HTMLElement | undefined =>
  Array.from(document.querySelectorAll<HTMLElement>('button.session-card')).find((el) => el.dataset.sessionId === sessionId)

export function RestartFromMenu() {
  const sessionId = useRestartFlowStore((s) => Object.keys(s.warning).find((id) => s.warning[id].at === 'card'))
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId))
  // The panel folded to its rail takes the cards with it, and the warning.
  useEffect(() => () => useRestartFlowStore.getState().closeCardWarning(), [])
  useEffect(() => {
    if (sessionId && !session) useRestartFlowStore.getState().closeWarning(sessionId)
  }, [sessionId, session])
  return session ? <CardWarning key={session.id} session={session} /> : null
}

function CardWarning({ session }: { session: Session }) {
  const sessionId = session.id
  const { viaHelper } = useHelperTabHost(session)
  const input = useRestartInput(session, viaHelper)
  // Drawn from the second render: the hook has read the tab's screen by then, so it opens on the right button.
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [card, setCard] = useState<HTMLElement | null>(null)
  // The card it is drawn beside; with none (filtered or folded away) there is nothing to draw it at.
  useLayoutEffect(() => {
    const el = cardOf(sessionId)
    if (!el) useRestartFlowStore.getState().closeWarning(sessionId)
    else if (el !== card) setCard(el)
  })
  const close = useCallback((refocus: boolean) => {
    useRestartFlowStore.getState().closeWarning(sessionId)
    if (refocus) cardOf(sessionId)?.focus()
  }, [sessionId])
  if (!ready || !card) return null
  return <RestartWarning trigger={card} beside {...input.warningProps(close)} />
}
