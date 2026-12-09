/**
 * 2.1.3-beta.33 (lane V1, from the Fable review of the released beta.32; the
 * approved "Notices and dialogs" mockup v1, its Restart): the status line's
 * Restart, which reads Restarting while its tab restarts (the tab's link is
 * `restarting`, stores/tabLinkStore.ts: a press on it, or the app starting a
 * lost terminal again) and Restart again once the new start shows its first
 * output.
 *
 * The word changes by a short fade, and its box eases from the old word's
 * width to the new one's, so the controls beside it slide rather than jump
 * (the mockup's morph). With reduced motion it changes at once. Keyed by its
 * tab where it is drawn, so a tab change puts the other tab's word in place
 * with the tab, not after it.
 */
import React, { useLayoutEffect, useRef } from 'react'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { LINK_WORDS } from '../lib/tab-toast-words'

/** How long the box takes to reach the new word's width, a little over the
 *  CSS transition (styles.css .restart-word, var(--m)), after which the
 *  width is the word's own again. */
export const RESTART_WORD_MORPH_MS = 260

/** The button's word: Restarting while the tab restarts, else Restart. */
export function restartWord(restarting: boolean): string {
  return restarting ? LINK_WORDS.restartingButton : LINK_WORDS.restart
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function RestartWord({ sessionId }: { sessionId: string }) {
  const restarting = useTabLinkStore((s) => s.links[sessionId] === 'restarting')
  const word = restartWord(restarting)
  const still = reducedMotion()
  const boxRef = useRef<HTMLSpanElement>(null)
  const width = useRef<number | null>(null)
  // Only a word that changed while it was drawn fades in, not its first.
  const firstWord = useRef(word)
  const changed = useRef(false)
  if (word !== firstWord.current) changed.current = true
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const was = width.current
    box.style.width = ''
    const now = box.getBoundingClientRect().width
    width.current = now
    if (was === null || was === now || still) return
    box.style.width = `${was}px`
    void box.offsetWidth
    box.style.width = `${now}px`
    const t = setTimeout(() => { box.style.width = '' }, RESTART_WORD_MORPH_MS)
    return () => { clearTimeout(t); box.style.width = '' }
  }, [word, still])
  return (
    <span ref={boxRef} className="restart-word" data-testid="restart-word" data-restarting={restarting ? '' : undefined}>
      <span key={word} className={changed.current && !still ? 'restart-word-in' : undefined}>{word}</span>
    </span>
  )
}
