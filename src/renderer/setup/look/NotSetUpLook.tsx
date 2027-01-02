// The tab of a session whose machine is not set up (2.1.3-beta.45, the approved drawing): in the middle of the pane, the machine's
// name and that it is not set up, one line, the field it asks for, and Set up and start. A view: plain values in, calls out.
import React from 'react'
import { MAY_STILL_RUN, STOP, STOPPED, UNSUPPORTED_TITLE, notSetUp, setUpWaiting } from '../update-words'
import { MachineUnder, ProgressLine, Tick, useMachineAnswer } from './MachineParts'
import { machineSays } from './machine-says'
import type { MachineCalls, MachineLook } from './types'
import './look.css'

export interface NotSetUpLookProps {
  m: MachineLook
  calls: MachineCalls
  /** The session is one the machine keeps: it may still be running there. */
  kept?: boolean
}

export function NotSetUpLook({ m, calls, kept = false }: NotSetUpLookProps) {
  const says = machineSays(m, true)
  const answer = useMachineAnswer(m, calls)
  const s = m.state
  // Asking, it is still not set up: the title says it is being set up only while nothing waits for the person.
  // Once it is set up the pane goes with the tab's next start; until then it is titled by the name alone.
  const title = says.busy ? setUpWaiting(m.name) : s.kind === 'unsupported' ? UNSUPPORTED_TITLE : s.kind === 'done' ? m.name : notSetUp(m.name)
  const line = s.kind === 'ready' ? (s.stopped ? STOPPED : kept ? MAY_STILL_RUN : '') : s.kind === 'done' ? '' : says.line
  return (
    <div className="lk-root lk-host">
    <div className="lk-need" data-state={says.state} data-testid="look-not-set-up">
      <b data-testid="look-need-title">{title}</b>
      <p className="lk-need-line" role="status" id="look-need-line" data-testid="look-machine-line">{line}</p>
      <MachineUnder m={m} says={says} answer={answer} calls={calls} />
      <div className="lk-need-act">
        {says.button && !says.busy && (
          <button type="button" className={`lk-go${says.plain ? ' lk-plain' : ''}`} aria-describedby="look-need-line" onClick={answer.press} data-testid="look-machine-act">{says.button}</button>
        )}
        {m.canStop && <button type="button" className="lk-stopb" onClick={() => calls.onStop(m.id)} data-testid="look-machine-stop">{STOP}</button>}
        {s.kind === 'done' && <Tick testId="look-machine-done" />}
      </div>
      <p className="lk-need-note" data-testid="look-machine-sent">{says.note}</p>
      {s.kind === 'working' && <ProgressLine value={m.progress ?? 0} testId="look-machine-progress" />}
    </div>
    </div>
  )
}
