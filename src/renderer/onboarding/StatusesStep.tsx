import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { BrandMark } from '../components/BrandMark'
import { choiceOfPins, statusGroupIdsOn, type PinsChoice } from '../lib/titleStatus'
import { useSettingsStore, writePinsChoice } from '../stores/settingsStore'

/**
 * Title bar statuses (2.1.3-beta.40, lane STAT40, PR 3; the approved "Title bar statuses" v1): the one place the bar's
 * choice is asked. The migration asks nothing (an upgrader's pins became the bar they know, a new install's the fold), so
 * this page is for both: a title, a strip of the bar that shows what the choice is about, and two choices.
 *
 * The strip plays what the fold does: every group inside the Statuses button, then one part (a machine, Unreachable)
 * slides out because it is news, and it goes back. Still, one frame with it out, under reduced motion (no timer then).
 * It is for the eye: it holds no control and is hidden from assistive technology, and it is the bar's own parts (styles.css
 * .cap), so a theme that changes them changes it.
 *
 * The choice opens on the value held now: Always shown for an upgrader's migrated pins, Hidden for a new install's,
 * neither for a user's own mix of pins, which Continue then leaves as it is. Continue writes the one default and replaces
 * every group's pin (writePinsChoice, as the Settings row does). No sentence: the words are the bar's.
 *
 * Keyboard (the ARIA radio group pattern, as the assistants page): the choices are one Tab stop, the chosen one (the first,
 * for a mix); the arrow keys step from the card that has focus and move the choice, and focus with it. Continue has focus when
 * the page opens, and reads Continue when it ends the run (a notes run does, for nearly every upgrader).
 *
 * For assistive technology: the group is labelled by the title, and each choice says what it does in aria-description, so the
 * strip, which is for the eye, is not the only place the difference is told. Nothing of it is seen.
 */

// What each choice does, for assistive technology only (aria-description): the strip is the page's one picture of it and is for
// the eye, and the page has no sentence. The words are the bar's own.
const CHOICES: ReadonlyArray<{ value: PinsChoice; label: string; says: string }> = [
  { value: 'hidden', label: 'Hidden', says: 'Folded into the Statuses button. News slides out.' },
  { value: 'shown', label: 'Always shown', says: 'Every group stays on the bar.' },
]

/** How long the strip holds each frame while it plays. */
const HOLD_IN_MS = 1500
const HOLD_OUT_MS = 2800

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The strip's frame: `in` (all inside) or `out` (the part is on the bar). Playing alternates them; still, it is `out`. */
function useStripFrame(): { playing: boolean; at: 'in' | 'out' } {
  const [still] = useState(reducedMotion)
  const [at, setAt] = useState<'in' | 'out'>(still ? 'out' : 'in')
  useEffect(() => {
    if (still) return
    const t = setTimeout(() => setAt((was) => (was === 'in' ? 'out' : 'in')), at === 'in' ? HOLD_IN_MS : HOLD_OUT_MS)
    return () => clearTimeout(t)
  }, [still, at])
  return { playing: !still, at }
}

function Strip() {
  const { playing, at } = useStripFrame()
  return (
    <div className="stp-bar" aria-hidden="true" data-testid="statuses-strip" data-ux-id="statuses-strip" data-play={playing ? 'true' : 'false'} data-at={at}>
      <span className="stp-title" />
      <span className="cap cap-aicc" data-gone={at === 'out' ? undefined : ''}>
        <span className="cap-logo" data-brand="aicc"><BrandMark /></span>
        <span className="cap-part cap-lost" data-s="down" data-tone="down">
          <span className="cap-dot" />
          <span className="cap-name">build-box</span>
          <span className="cap-word" data-on="">Unreachable</span>
        </span>
      </span>
      <span className="cap cap-fold">
        <span className="cap-part" data-s="ok">
          <span className="cap-dot" />
          <svg className="st-caret" viewBox="0 0 24 24" focusable="false">
            <polyline points="5 9 12 16 19 9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </span>
    </div>
  )
}

/** `isLast`: this page ends the run (a notes run ends here for nearly every upgrader), so its button says Continue, as the
 *  notes page's does, and not Continue → while another page follows. */
export function StatusesStep({ onNext, onBack, isLast = false }: { onNext: () => void; onBack?: () => void; isLast?: boolean }) {
  const [choice, setChoice] = useState<PinsChoice | null>(() => {
    const settings = useSettingsStore.getState().settings
    return choiceOfPins(settings.statusPins, statusGroupIdsOn(settings))
  })
  const refs = useRef<Partial<Record<PinsChoice, HTMLButtonElement | null>>>({})

  const onGroupKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    e.preventDefault()
    // From the card that has focus (the chosen one, or the first while a mix chooses none: the Tab stop), so the first key of a
    // mix does not always land on the same card.
    const held = CHOICES.findIndex((c) => refs.current[c.value] === e.target)
    const at = held >= 0 ? held : Math.max(0, CHOICES.findIndex((c) => c.value === choice))
    const to = CHOICES[(at + step + CHOICES.length) % CHOICES.length].value
    setChoice(to)
    refs.current[to]?.focus()
  }

  // A mix is chosen by no one, so the first is the Tab stop that reaches the group.
  const stop: PinsChoice = choice ?? CHOICES[0].value

  const next = () => {
    if (choice !== null) void writePinsChoice(choice)
    onNext()
  }

  return (
    <>
      <div className="p2">
        <div className="p2-inner" style={{ width: 'min(560px, 100%)' }}>
          <h2 className="h2" id="statuses-heading" data-ux-id="statuses-heading">Title bar statuses</h2>
          <Strip />
          <div className="stp-choices" role="radiogroup" aria-labelledby="statuses-heading" data-testid="statuses-choices" data-ux-id="statuses-choices" onKeyDown={onGroupKey}>
            {CHOICES.map((c) => (
              <button
                key={c.value}
                ref={(el) => { refs.current[c.value] = el }}
                type="button"
                role="radio"
                aria-checked={choice === c.value}
                aria-description={c.says}
                tabIndex={stop === c.value ? 0 : -1}
                className={choice === c.value ? 'as-card sel stp-choice' : 'as-card stp-choice'}
                onClick={() => setChoice(c.value)}
                data-testid={`statuses-choice-${c.value}`}
                data-ux-id={`statuses-choice-${c.value}`}
              >
                <span className="as-radio" aria-hidden />
                <span className="as-t">{c.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="foot">
        {onBack && <button className="back" onClick={onBack} type="button">← Back</button>}
        <button className="cta" onClick={next} type="button" autoFocus data-testid="statuses-continue">{isLast ? 'Continue' : 'Continue →'}</button>
      </div>
    </>
  )
}
