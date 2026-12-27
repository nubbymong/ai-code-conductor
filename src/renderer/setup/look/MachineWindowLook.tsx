// The small window that sets up one machine, for a config saved by an older version (2.1.3-beta.45, the approved drawing): its name to change, its
// line, the field it asks for, the session it will start, and one blue button. A view. Tab stays inside it; Escape is its host's to give it. Its
// backdrop is the app's own (DialogOverlay), so the browser pane and the account pane step aside while it shows, as for every window of the app.
import React, { useEffect, useRef } from 'react'
import { MachineGlyph } from '../../components/MachineMark'
import { DialogOverlay } from '../../components/ui/Dialog'
import { CANCEL, CLOSE, HELPER_LINE, MACHINE_NAME_LABEL, NAME_MAX, STOP, STOPPED, UNSUPPORTED_TITLE, WINDOW_TITLE } from '../update-words'
import { useContainFocus } from '../../onboarding/contain-focus'
import { MachineUnder, PlainMachine, ProgressLine, Tick, WaitCards, useMachineAnswer } from './MachineParts'
import { machineSays } from './machine-says'
import type { MachineCalls, MachineLook } from './types'
import './look.css'

export interface MachineWindowLookProps {
  m: MachineLook
  calls: MachineCalls
  /** Cancel, Close, and Escape wherever the focus is. */
  onCancel: () => void
}

export function MachineWindowLook({ m, calls, onCancel }: MachineWindowLookProps) {
  const says = machineSays(m, true)
  const answer = useMachineAnswer(m, calls)
  const s = m.state
  const unsupported = s.kind === 'unsupported'
  const kept = s.kind === 'done' || unsupported
  // Opened, the window has the focus on its way on; a field that is asked for has taken it itself. A window that is, or
  // becomes, a notice has it on Close, so Enter closes it and opens nothing.
  const first = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const host = useRef<HTMLDivElement>(null)
  useContainFocus(host, true)
  const asks = says.field !== null
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the window opens
  useEffect(() => { if (!asks) first.current?.focus() }, [])
  useEffect(() => { if (unsupported) close.current?.focus() }, [unsupported])
  return (
    <div ref={host} className="lk-root lk-host" data-testid="look-machine-window-host">
    <DialogOverlay className="lk-dlg-ov" dim={0.62} testId="look-machine-window-overlay">
      <div className="lk-dlg lk-sup" role="dialog" aria-modal="true" aria-labelledby="look-sup-t" data-state={says.state} data-testid="look-machine-window">
        <h2 className="lk-sup-t" id="look-sup-t" data-testid="look-window-title">{unsupported ? UNSUPPORTED_TITLE : WINDOW_TITLE}</h2>
        <div className="lk-sup-h">
          <span className="lk-mmark" data-os={m.os ? '' : undefined} aria-hidden="true">{m.os ? <MachineGlyph kind={m.os} size={24} /> : <PlainMachine />}</span>
          {kept
            ? <div className="lk-nm" data-testid="look-machine-name-kept">{m.name}</div>
            : <input className="lk-field lk-nmf" type="text" value={m.name} maxLength={NAME_MAX} spellCheck={false} autoComplete="off" aria-label={MACHINE_NAME_LABEL} aria-describedby="look-sup-line" onChange={(e) => calls.onName(m.id, e.target.value)} onBlur={() => { if (!m.name.trim() && m.fallback) calls.onName(m.id, m.fallback) }} data-testid="look-machine-name" />}
        </div>
        <div className="lk-sup-line" role="status" id="look-sup-line" data-testid="look-machine-line">{s.kind === 'ready' && s.stopped ? STOPPED : says.line}</div>
        <MachineUnder m={m} says={says} answer={answer} calls={calls} />
        {says.note && <p className="lk-sup-note" data-testid="look-machine-sent">{says.note}</p>}
        <WaitCards m={m} says={says} />
        {!unsupported && <p className="lk-sup-what" data-testid="look-window-what">{HELPER_LINE}</p>}
        <div className="lk-sup-f">
          {!says.busy && <button ref={close} type="button" className="lk-quiet" onClick={onCancel} data-testid="look-window-cancel">{unsupported ? CLOSE : CANCEL}</button>}
          {says.button && (
            <button ref={first} type="button" className={`lk-act ${says.plain ? 'lk-plain' : 'lk-pri'}`} aria-disabled={says.busy || undefined} aria-describedby="look-sup-line" onClick={says.busy ? undefined : answer.press} data-testid="look-machine-act">{says.button}</button>
          )}
          {/* Stop stands only where Cancel does not: while a question is open, Cancel ends the set-up there. */}
          {says.busy && m.canStop && <button type="button" className="lk-stopb" onClick={() => calls.onStop(m.id)} data-testid="look-machine-stop">{STOP}</button>}
          {s.kind === 'done' && <Tick testId="look-machine-done" />}
        </div>
        {s.kind === 'working' && <ProgressLine value={m.progress ?? 0} testId="look-machine-progress" />}
      </div>
    </DialogOverlay>
    </div>
  )
}
