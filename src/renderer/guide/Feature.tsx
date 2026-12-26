// The open feature of the Feature Guide (2.1.3-beta.45, GUIDE45): its name, its
// line and its button to the thing itself, the stage and the words of the step.
// A page that is not shown holds no picture of it.
import React from 'react'
import { Stage } from './Stage'
import { Step } from './Step'
import { playLabel } from './player'
import type { Guide } from './usePlayer'

export function Feature({ guide, active, onShow }: { guide: Guide; active: boolean; onShow: () => void }) {
  const { walk, pack, plans, missing, size, onSize, calm, state, step, press, toggle } = guide
  const words = walk.steps[step]
  const plan = active ? plans?.[step] ?? null : null
  const x = plan ? (calm || !state ? plan.h0 : state.t) : 0
  return (
    <section className="fg-pane" aria-label={walk.name}>
      <div className="fg-fhead">
        <div className="fg-fwords">
          <h2>{walk.name}</h2>
          <p>{walk.line}</p>
        </div>
        <button type="button" className="fg-go focus-ring" data-testid="guide-open-real" onClick={onShow}>{walk.button.label}</button>
      </div>
      <Stage
        label={words ? `${walk.name}, step ${step + 1}: ${words.title}. ${words.says}` : walk.name}
        pack={active ? pack : null}
        plan={plan}
        next={active ? plans?.[step + 1] ?? null : null}
        x={x}
        size={size}
        onSize={onSize}
        missing={missing}
      />
      {words && (
        <Step
          n={step + 1}
          of={walk.steps.length}
          title={words.title}
          says={words.says}
          play={calm || !plans || !state ? null : playLabel(plans, state)}
          onBack={() => press(step - 1)}
          onPlay={toggle}
          onNext={() => press(step + 1)}
        />
      )}
    </section>
  )
}
