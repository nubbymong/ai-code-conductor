/**
 * The one question the Resume sessions window puts to the machines (2.1.3-beta.43, WAIT42 PR 8, #825), asked as soon as the app has an offer to make
 * (under the splash, before the window is drawn) and never waited for: the window opens on what the saved file says, and each machine's answer arrives
 * beside its chips. Main takes no argument and looks at each machine once (main/remote-helper/offer-standing.ts), so asking it again here costs no
 * ssh; it is asked fast until every machine has answered. While one of them is Unreachable it is asked again once a minute, for as long as the window
 * stands: main looks at such a machine again after its OFFER_RETRY_MS. What was heard stands while it is looked at. After the window is answered
 * nothing more is asked, and a late reply changes nothing.
 */
import { useEffect, useState } from 'react'
import { keptOnMachine } from '../../shared/ssh-persistent'
import { offerStandingFrom, type OfferStanding } from '../../shared/offer-standing'
import type { SessionState } from '../types/electron'

export interface OfferStandingView {
  answers: Readonly<Record<string, OfferStanding>>
  /** Every machine has answered at least once (or there is none to ask). */
  done: boolean
  /** A second has gone since the question: a session not yet answered says Checking. */
  slow: boolean
}

export const OFFER_POLL_MS = 500
export const OFFER_SLOW_MS = 1_000
/** How many times the question is asked fast, at most (a minute): an ssh of main's ends by itself well before. */
export const OFFER_POLLS_MAX = 120
/** When a machine did not answer: how long until the question is put again, a little over main's own minute before it looks again. */
export const OFFER_AGAIN_MS = 61_000

const NOTHING: OfferStandingView = Object.freeze({ answers: Object.freeze({}), done: true, slow: false })

export function useOfferStanding(offer: SessionState | null): OfferStandingView {
  const wanted = offer !== null && offer.sessions.some((s) => keptOnMachine(s))
  const [view, setView] = useState<OfferStandingView>(NOTHING)
  useEffect(() => {
    if (!wanted) return
    const ask = window.electronAPI?.session?.offerStanding
    if (typeof ask !== 'function') return
    let live = true
    let polls = 0
    let heard: Record<string, OfferStanding> = {}
    let timer: ReturnType<typeof setTimeout> | undefined
    setView({ answers: {}, done: false, slow: false })
    const slowTimer = setTimeout(() => setView((v) => ({ ...v, slow: true })), OFFER_SLOW_MS)
    const poll = async (): Promise<void> => {
      let raw: unknown = null
      try { raw = await ask() } catch { /* no word is no answer */ }
      if (!live) return
      const reply = offerStandingFrom(raw)
      polls += 1
      // Refused, or a word that is not the answer: nothing more will come.
      if (!reply) { setView((v) => ({ ...v, done: true })); return }
      // A look under way says nothing of its sessions yet, so what was heard of them stands until it does.
      heard = reply.done ? reply.answers : { ...heard, ...reply.answers }
      setView((v) => ({ answers: heard, done: v.done || reply.done, slow: v.slow }))
      if (!reply.done && polls < OFFER_POLLS_MAX) {
        timer = setTimeout(() => { void poll() }, OFFER_POLL_MS)
      } else if (Object.values(heard).includes('no-answer')) {
        polls = 0
        timer = setTimeout(() => { void poll() }, OFFER_AGAIN_MS)
      }
    }
    void poll()
    return () => { live = false; clearTimeout(timer); clearTimeout(slowTimer) }
  }, [wanted])
  return view
}

/** The ids the machines answered with `word`. */
export function answeredAs(view: OfferStandingView, word: OfferStanding): Set<string> {
  return new Set(Object.keys(view.answers).filter((id) => view.answers[id] === word))
}
