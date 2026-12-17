// src/renderer/components/github/config/ToggleSwitch.tsx
// Tri-state switch for the per-account feature model: masters show 'mixed'
// when accounts disagree (knob centred, mauve). Animated per app convention.
// The off track draws a 1px ring (.switch-off-ring, styles.css; 2.1.3-beta.39):
// on its own it is 1.25:1 against the surface under it and read only by its knob.
import React from 'react'

export type ToggleSwitchState = 'on' | 'off' | 'mixed'

interface Props {
  state: ToggleSwitchState
  onToggle: () => void
  label: string
  /** The id of an element on the page that names the switch (its row's
   *  visible name): the switch is then labelled by it, not by `label`. */
  labelledBy?: string
  disabled?: boolean
  title?: string
  testId?: string
  /** ids of the elements that explain the switch (its state, why it is off). */
  describedBy?: string
}

export default function ToggleSwitch({ state, onToggle, label, labelledBy, disabled, title, testId, describedBy }: Props) {
  const track =
    state === 'on' ? 'bg-blue' : state === 'mixed' ? 'bg-mauve' : 'bg-surface1 switch-off-ring'
  const knob =
    state === 'on'
      ? 'translate-x-[15px] bg-crust'
      : state === 'mixed'
        ? 'translate-x-[7.5px] bg-crust'
        : 'translate-x-0 bg-text'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={state === 'mixed' ? 'mixed' : state === 'on'}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      title={title}
      data-testid={testId}
      disabled={disabled}
      onClick={() => { if (!disabled) onToggle() }}
      className={`relative w-[34px] h-[19px] rounded-full shrink-0 transition-[background-color,box-shadow] duration-200 focus-ring-strong ${track} ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`absolute top-[2px] left-[2px] w-[15px] h-[15px] rounded-full transition-transform duration-200 ${knob}`}
      />
    </button>
  )
}
