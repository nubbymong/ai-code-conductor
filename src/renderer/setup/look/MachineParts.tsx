// The pieces every view of one machine's set-up is made of (2.1.3-beta.45, the approved drawing): the tick, the progress line, the helper's mark, the
// field under the line and the sessions that wait, as the app's own cards. Views only: what is typed leaves through a call.
import React, { useEffect, useRef, useState } from 'react'
import SessionCardPart from '../../parts/SessionCardPart'
import { cardStateLabel, harnessName } from '../../components/sidebar/Badges'
import helperThere from '../../../../helper/assets/tray/grey.ico'
import helperGreen from '../../../../helper/assets/tray/green.ico'
import helperRed from '../../../../helper/assets/tray/red.ico'
import { BROWSE, DONE, THE_HELPER } from '../update-words'
import { isBack, machineSays, type MachineSays } from './machine-says'
import { typingElsewhere } from '../../lib/typing-elsewhere'
import type { MachineCalls, MachineLook, SessionLook } from './types'

export function Tick({ testId }: { testId?: string }) {
  return (
    <span className="lk-badge lk-ok" role="img" aria-label={DONE} data-testid={testId}>
      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3 4.7-5" /></svg>
    </span>
  )
}

/** The thin line that fills while something runs; `value` 0 to 1. */
export function ProgressLine({ value, className, testId }: { value: number; className?: string; testId?: string }) {
  const f = Math.max(0, Math.min(1, value))
  return (
    <div className={`lk-arow-run${className ? ` ${className}` : ''}`} aria-hidden="true" data-testid={testId}>
      <div className="lk-run-bar"><span className="lk-pline"><i style={{ ['--f' as string]: f } as React.CSSProperties} /></span></div>
    </div>
  )
}

/** The helper's mark on the line to a machine, the helper's own tray icons: grey once the machine answered, green when it is set up, red when the helper could not be put there. */
export function HelperMark() {
  const mark = (cls: string, url: string) => <i className={cls} style={{ backgroundImage: `url("${url}")` }} />
  return (
    <span className="lk-hmk" role="img" aria-label={THE_HELPER} data-testid="look-helper-mark">
      {mark('lk-hm-y', helperThere)}{mark('lk-hm-g', helperGreen)}{mark('lk-hm-r', helperRed)}
    </span>
  )
}

export interface MachineAnswer {
  value: string
  setValue: (v: string) => void
  /** The button was pressed with nothing typed. */
  missing: boolean
  /** The machine's one button. */
  press: () => void
  /** What was typed has been sent: once its field is gone, the next one that waits may have the keyboard. */
  sent: React.MutableRefObject<boolean>
}

/** What is typed into a machine's field, and what its button does in each state. */
export function useMachineAnswer(m: MachineLook, calls: MachineCalls): MachineAnswer {
  const says = machineSays(m, false)
  const file = m.state.kind === 'key' ? m.keyFile ?? '' : ''
  const question = says.field ? `${says.field.placeholder}:${says.state}` : ''
  const [value, setValue] = useState(file)
  const [missing, setMissing] = useState(false)
  const sent = useRef(false)
  // A new question starts empty, and a key file that was chosen fills the field.
  useEffect(() => { setValue(file); setMissing(false) }, [question, file])
  const press = (): void => {
    const s = m.state
    if (says.field) {
      // A secret is taken as typed; a path of blanks is no path.
      if ((says.field.secret ? value : value.trim()) === '') { setMissing(true); return }
      sent.current = true
      calls.onAnswer(m.id, value)
    } else if (s.kind === 'unsupported') calls.onAskGitHub(m.id)
    else if (s.kind === 'ready' || s.kind === 'silent' || s.kind === 'helper' || s.kind === 'passphrase') calls.onGo(m.id)
  }
  return { value, setValue: (v) => { setValue(v); if (v.trim() !== '') setMissing(false) }, missing, press, sent }
}

/** The field under a machine's line: a password or a passphrase, or a key file with Browse; and what is missing when the button was pressed too early. */
export function MachineUnder({ m, says, answer, calls }: { m: MachineLook; says: MachineSays; answer: MachineAnswer; calls: MachineCalls }) {
  const field = useRef<HTMLInputElement>(null)
  const shown = says.field ? says.state : ''
  useEffect(() => {
    if (shown) {
      if (!typingElsewhere(field.current)) field.current?.focus()
    } else if (answer.sent.current) {
      answer.sent.current = false
      const next = document.querySelector<HTMLInputElement>('[data-testid="look-machine-secret"], [data-testid="look-machine-key"]')
      if (next && !typingElsewhere(next)) next.focus()
    }
  }, [shown, answer.sent])
  if (!says.field) return null
  const common = {
    ref: field,
    autoComplete: 'off',
    placeholder: says.field.placeholder,
    'aria-label': says.field.label,
    'aria-invalid': answer.missing || undefined,
    value: answer.value,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => answer.setValue(e.target.value),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); answer.press() } },
  }
  return (
    <div className="lk-under" data-testid="look-machine-under">
      {says.field.secret
        ? <input className="lk-field lk-pwf" type="password" {...common} data-testid="look-machine-secret" />
        : (
            <span className="lk-keyrow">
              <input className="lk-field lk-keyf" type="text" spellCheck={false} {...common} data-testid="look-machine-key" />
              <button type="button" className="lk-act lk-sm" onClick={() => calls.onBrowse(m.id)} data-testid="look-machine-browse">{BROWSE}</button>
            </span>
          )}
      {answer.missing && <span className="lk-under-say" role="alert" data-testid="look-machine-missing">{says.field.missing}</span>}
    </div>
  )
}

/** One session as the app's own card: asleep on its machine while it waits, and with what it does, ticked, once it is back. */
export function SessionCardLook({ s, machine, back }: { s: SessionLook; machine: string; back: boolean }) {
  const state = back ? s.state ?? 'idle' : 'sleeping'
  return (
    <SessionCardPart
      name={s.name} state={state} conn="helper" machine={machine} harness={s.harness} color={s.color}
      label={`${s.name}, ${harnessName(s.harness)}, ${cardStateLabel('helper', state)}`}
      contextPercent={s.contextPercent} account={s.account} model={s.model} effort={s.effort} ticked={back}
    />
  )
}

/** The sessions that wait for a machine, under their label. */
export function WaitCards({ m, says }: { m: MachineLook; says: MachineSays }) {
  if (m.sessions.length === 0) return null
  return (
    <div className="lk-wait" role="list" aria-label={says.waitSay} data-testid="look-machine-sessions">
      <span className="lk-wait-l" aria-hidden="true" data-testid="look-machine-sessions-label">{says.waitLabel}</span>
      <div className="lk-wait-cards">
        {m.sessions.map((s) => {
          const back = isBack(m, s.id)
          const Back = m.card
          return <div key={s.id} role="listitem" className="lk-wait-i">{back && Back ? <Back s={s} machine={m.name} /> : <SessionCardLook s={s} machine={m.name} back={back} />}</div>
        })}
      </div>
    </div>
  )
}

/** A machine whose system is not known yet: the plain computer, as the Machines page's own icon draws it. */
export function PlainMachine() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />
    </svg>
  )
}
