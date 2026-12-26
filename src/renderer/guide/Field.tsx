// The field in the Feature Guide's head (2.1.3-beta.45, GUIDE45): Ask
// Conductor's own box (components/ask/AskBox.tsx) with this page's words.
// Typing leaves the features that fit; Enter opens the step that answers, keeps
// the question in the field and asks it, and the answer stands under the field.
// While a question is being answered Enter changes nothing, as in the sidebar's
// box: the field keeps the new words for the next Enter. Escape empties the
// field, puts the answer away and cancels a question this page asked. With no
// assistant switched on, Enter still finds, nothing is asked, and why stands
// where the answer would.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AskBox } from '../components/ask/AskBox'
import { useAskAnswerStore } from '../stores/askAnswerStore'
import { useOnChangeLayout } from '../stores/paneOcclusionStore'

export const FIELD_WORDS = 'Type to find a feature. Press Enter to ask.'
export const FIELD_NAME = 'Find a feature or ask'

export interface GuideFieldProps {
  onText: (text: string) => void
  /** A question entered. */
  onAsk: (question: string) => void
  /** Open as a session, with the question this page asked; absent, none is offered. */
  onOpenSession?: (question: string) => void
  /** Why nothing can be asked; with it, Enter finds and asks nothing. */
  off?: string
  /** Down from the field: to the list of features. */
  onDown: () => void
}

const inputOf = (box: HTMLElement | null) => box?.querySelector<HTMLInputElement>('[data-testid="ask-input"]') ?? null

/** Puts words in the box's field as typing them would, so the box holds them too. */
function write(input: HTMLInputElement | null, value: string): void {
  if (!input || input.value === value) return
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

export function GuideField({ onText, onAsk, onOpenSession, off, onDown }: GuideFieldProps) {
  const box = useRef<HTMLDivElement>(null)
  const idle = useAskAnswerStore((s) => s.phase === 'idle')
  /** The question entered on this page; `n` counts them. */
  const [kept, setKept] = useState<{ words: string; n: number } | null>(null)
  const [shown, setShown] = useState(false)
  // Which question of the store this page started (its turn), to cancel that one alone.
  const mine = useRef<number | null>(null)
  const turnBefore = useRef(0)
  const noteTurn = () => { turnBefore.current = useAskAnswerStore.getState().turn }
  const claimTurn = () => {
    const now = useAskAnswerStore.getState()
    if (now.turn !== turnBefore.current && now.phase === 'asking') mine.current = now.turn
  }

  // The box takes no words of a page's own: written once it is drawn, and left
  // alone from then on, since what React gave never changes.
  useLayoutEffect(() => {
    const input = inputOf(box.current)
    input?.setAttribute('placeholder', FIELD_WORDS)
    input?.setAttribute('aria-label', FIELD_NAME)
  }, [])

  // The box empties its field as it sends; this page keeps the question there.
  useOnChangeLayout(() => {
    if (kept) write(inputOf(box.current), kept.words)
  }, [kept?.n])

  // A press anywhere else puts the answer away; the field brings it back.
  useEffect(() => {
    if (!shown) return
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setShown(false) }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [shown])

  return (
    <div
      ref={box}
      className="fg-ask"
      data-testid="guide-ask"
      data-answer={shown && !idle && !off ? '1' : '0'}
      onInput={(e) => onText((e.target as HTMLInputElement).value)}
      onFocus={() => { if (kept) setShown(true) }}
      onClickCapture={noteTurn}
      onClick={claimTurn}
      // The box would send it: with nothing to ask, or while a question is being answered, the key stops here.
      onKeyDownCapture={(e) => {
        noteTurn()
        const input = e.target as HTMLInputElement
        if (input !== inputOf(box.current) || e.key !== 'Enter' || e.nativeEvent.isComposing) return
        const asking = useAskAnswerStore.getState().phase === 'asking'
        if (!off && !asking) return
        e.preventDefault()
        e.stopPropagation()
        if (!input.value.trim()) return
        setShown(true)
        if (!asking) onAsk(input.value)
      }}
      onKeyDown={(e) => {
        claimTurn()
        const input = e.target as HTMLInputElement
        if (input !== inputOf(box.current)) return
        if (e.key === 'ArrowDown') { e.preventDefault(); onDown() }
        else if (e.key === 'Enter' && !e.nativeEvent.isComposing && input.value.trim()) {
          const words = input.value
          setKept((was) => ({ words, n: (was?.n ?? 0) + 1 }))
          setShown(true)
          onAsk(words)
        }
      }}
    >
      <AskBox
        place="guide"
        // The question the panel shows, whoever asked it.
        onOpenSession={onOpenSession && (() => onOpenSession(useAskAnswerStore.getState().question))}
        onClose={() => {
          const now = useAskAnswerStore.getState()
          if (now.phase === 'asking' && now.turn === mine.current) now.cancel()
          mine.current = null
          setShown(false)
          setKept(null)
          write(inputOf(box.current), '')
        }}
      />
      {off && shown && <p className="fg-ask-off" data-testid="guide-ask-off" aria-live="polite">{off}</p>}
    </div>
  )
}
