// The words of the step shown and its three controls (2.1.3-beta.45, GUIDE45).
// A new step is said once: nothing here changes while one plays.
import React from 'react'

export interface StepProps {
  /** Which step, from 1, of how many. */
  n: number
  of: number
  title: string
  says: string
  /** What the middle button does; null with less motion, where nothing plays. */
  play: 'Play' | 'Pause' | 'Play again' | null
  onBack: () => void
  onPlay: () => void
  onNext: () => void
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={d} /></svg>
)

export function Step({ n, of, title, says, play, onBack, onPlay, onNext }: StepProps) {
  return (
    <div className="fg-cap" data-testid="guide-caption">
      <div className="fg-capw" aria-live="polite" aria-atomic="true" data-testid="guide-words">
        <span className="fg-capn">{`Step ${n} of ${of}`}</span>
        <h3 className="fg-capt">{title}</h3>
        <p className="fg-caps">{says}</p>
      </div>
      <div className="fg-ctl">
        <button type="button" className="focus-ring" data-testid="guide-back" aria-label="Step back" title="Step back (Left arrow)" disabled={n <= 1} onClick={onBack}>
          <Icon d="M14.5 6 8.5 12l6 6" />
        </button>
        {play && (
          <button type="button" className="focus-ring" data-testid="guide-play" data-on={play === 'Pause' ? '1' : '0'} aria-label={play} title={`${play} (Space)`} onClick={onPlay}>
            {play === 'Pause' ? <Icon d="M9 6v12M15 6v12" /> : <Icon d="M8.5 5.8v12.4L18 12z" />}
          </button>
        )}
        <button type="button" className="focus-ring" data-testid="guide-next" aria-label="Next step" title="Next step (Right arrow)" disabled={n >= of} onClick={onNext}>
          <Icon d="m9.5 6 6 6-6 6" />
        </button>
      </div>
    </div>
  )
}
