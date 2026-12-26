// Ask Conductor's answer where it is asked (2.1.3-beta.45, GUIDE45): a field,
// three questions to try, and the answer under them. One component for every
// place that asks: the sidebar's card here, the setup's page and the Feature
// Guide's page as they take it. The words are the drawings' own.
//
// In the sidebar's card the questions to try stand until the first question of
// that opening is sent; after that they are not drawn and the answer has their
// room.
//
// Enter asks; on the empty field a place may have something else for it (the
// setup's page goes on). Cancel stops a question being answered. Escape hands
// the field back to what opened it. The answer is drawn as text only, scrolls inside its
// own box with the app's arrows at its edges, and is told to a screen reader
// once, when it is whole.
import React, { useEffect, useRef, useState } from 'react'
import { useAskAnswerStore } from '../../stores/askAnswerStore'
import { ASK_QUESTION_MAX } from '../../../shared/ask-material'
import { ASK_FAIL_WORDS, ASK_LIMIT_OWN } from '../../../shared/ask-answer'
import { resetDayTime } from '../accounts/UsageCell'
import { WaitEdge } from '../ui/Waiting'
import { ListEdges } from '../sidebar/ListEdges'

/** The questions to try, as the drawing names them. */
const QUESTIONS: ReadonlyArray<{ id: string; words: string }> = [
  { id: 'start', words: 'How do I start another session?' },
  { id: 'needs-you', words: 'What does Needs you mean?' },
  { id: 'machine', words: 'How do I use another computer?' },
]

/** A reset's day and time as the Accounts page words them ("Today 08:42",
 *  "10 Dec 08:00"), said inside a sentence: "today at 08:42", "on 10 Dec at
 *  08:00". */
function spokenReset(dayTime: string): string {
  const cut = dayTime.lastIndexOf(' ')
  const day = dayTime.slice(0, cut)
  const near = day === 'Today' || day === 'Tomorrow'
  return `${near ? day.toLowerCase() : `on ${day}`} at ${dayTime.slice(cut + 1)}`
}

export interface AskBoxProps {
  /** Where the box stands: the ux ids of its parts start with it. */
  place: 'sidebar' | 'setup' | 'guide'
  /** Escape: close the field and give the focus back. */
  onClose?: () => void
  /** Open as a session; absent, the box offers none. */
  onOpenSession?: () => void
  /** Put the cursor in the field when the box is drawn. */
  autoFocus?: boolean
  /** Enter on the empty field, while no question is being answered. */
  onEnterEmpty?: () => void
}

export function AskBox({ place, onClose, onOpenSession, autoFocus, onEnterEmpty }: AskBoxProps) {
  const phase = useAskAnswerStore((s) => s.phase)
  const question = useAskAnswerStore((s) => s.question)
  const answer = useAskAnswerStore((s) => s.answer)
  const reason = useAskAnswerStore((s) => s.reason)
  const resetsAt = useAskAnswerStore((s) => s.resetsAt)
  const ask = useAskAnswerStore((s) => s.ask)
  const cancel = useAskAnswerStore((s) => s.cancel)
  const [text, setText] = useState('')
  const [overflowing, setOverflowing] = useState(false)
  /** A question was sent since the box was drawn: closing and opening it again starts over. */
  const [sent, setSent] = useState(false)
  const asked = place === 'sidebar' && sent
  const field = useRef<HTMLInputElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const asking = phase === 'asking'
  // A sign-in that asks at each launch cannot ask here: a session can, so the box says so and offers no Try again.
  const confirm = reason === 'unverified'
  // A limit whose end is known, and still ahead, is said in a whole sentence, with the Accounts page's day and time.
  const ends = reason === 'limit-reached' && Date.parse(resetsAt) > Date.now() ? resetDayTime(resetsAt, Date.now()) : ''
  const failure = ends ? `${ASK_LIMIT_OWN} It resets ${spokenReset(ends)}.` : reason ? ASK_FAIL_WORDS[reason] + (confirm && onOpenSession ? ' Open as a session to confirm it.' : '') : ''
  const words = phase === 'failed' ? failure : ''
  const whole = phase === 'answered' ? answer : words

  useEffect(() => { if (autoFocus) field.current?.focus() }, [autoFocus])
  // A new question or its answer is read from its start.
  useEffect(() => { if (pane.current) pane.current.scrollTop = 0 }, [question, phase])

  const sending = (value: string) => {
    setSent(true)
    ask(value)
  }
  const send = (value: string) => {
    if (asking || !value.trim()) return
    setText('')
    sending(value)
  }
  const stop = () => {
    cancel()
    field.current?.focus()
  }
  const ux = (part: string) => `${place}-ask-${part}`

  return (
    <div
      className={asked ? 'askbox askbox--asked' : 'askbox'}
      data-testid="ask-box"
      data-ux-id={ux('box')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !onClose) return
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="askbox-row">
        <input
          ref={field}
          className="cb-input askbox-field"
          data-testid="ask-input"
          data-ux-id={ux('input')}
          type="text"
          value={text}
          placeholder="Ask anything about this app"
          aria-label="Ask a question"
          maxLength={ASK_QUESTION_MAX}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (!text.trim() && onEnterEmpty) { if (!asking) onEnterEmpty(); return }
            send(text)
          }}
        />
        {asking
          ? <button type="button" className="kr-btn askbox-go" data-testid="ask-cancel" data-ux-id={ux('cancel')} onClick={stop}>Cancel</button>
          : <button type="button" className="kr-btn kr-btn--go askbox-go" data-testid="ask-go" data-ux-id={ux('go')} onClick={() => { send(text); field.current?.focus() }}>Ask</button>}
      </div>
      {!asked && (
        <div className="askbox-chips" role="group" aria-label="Questions to try">
          {QUESTIONS.map((q) => (
            <button key={q.id} type="button" className="askbox-chip focus-ring" data-testid={`ask-question-${q.id}`} data-ux-id={ux(`question-${q.id}`)} disabled={asking} onClick={() => { send(q.words); field.current?.focus() }}>
              {q.words}
            </button>
          ))}
        </div>
      )}
      <div className="ledges askbox-answer">
        <div ref={pane} className="slist askbox-pane" role="region" aria-label="Ask Conductor's answer" tabIndex={overflowing ? 0 : undefined} data-testid="ask-answer" data-ux-id={ux('answer')}>
          <div className="askbox-text">
            {phase === 'idle' && <span className="askbox-hint">The answer shows here.</span>}
            {phase !== 'idle' && <span className="askbox-q">{`> ${question}`}</span>}
            {phase === 'answered' && `\n\n${answer}`}
            {phase === 'failed' && <span className="askbox-fail">{`\n\n${words}`}</span>}
          </div>
        </div>
        {asking && <WaitEdge word="Asking" showWord={false} testId="ask-wait" />}
        <ListEdges listRef={pane} onOverflow={setOverflowing} card=".askbox-text" />
      </div>
      {/* Said once, when it is whole: nothing changes here while it is being answered. */}
      <div aria-live="polite" aria-atomic="true" className="sr-only" data-testid="ask-said">{whole}</div>
      {((phase === 'failed' && !confirm) || onOpenSession) && (
        <div className="askbox-actions">
          {phase === 'failed' && !confirm && <button type="button" className="askbox-link focus-ring" data-testid="ask-again" data-ux-id={ux('again')} onClick={() => { sending(question); field.current?.focus() }}>Try again</button>}
          {onOpenSession && <button type="button" className="askbox-link focus-ring askbox-session" data-testid="ask-open-session" data-ux-id={ux('open-session')} onClick={onOpenSession}>Open as a session</button>}
        </div>
      )}
    </div>
  )
}
