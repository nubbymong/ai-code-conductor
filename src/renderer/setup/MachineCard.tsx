// One machine to set up (2.1.3-beta.45, the approved drawing): its name (filled in, can be changed), who and where,
// the sessions that wait for it, and one press. A step that fails says what to press next.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useMachineSetup, type MachineToSetUp } from './useMachineSetup'
import type { MachineRow, WaitingSession } from './finish-rows'
import { UnsupportedNotice } from './UnsupportedNotice'
import {
  BAD_PASSWORD, BACK_LABEL, COMING_BACK, GO_ON, HELPER_LINE, KEY_FIRST, MACHINE_NAME_LABEL, NAME_MAX, NO_KEY, PASSWORD_FIRST, SET_UP,
  SILENT, STAYS_SAVED, STAY_SAVED, STOPPED, TRY_AGAIN, WAITING_FOR, helperFailed, passwordFor, stepBringing,
} from './update-words'

export interface MachineCardProps {
  row: MachineRow
  /** The first machine row says what Set up adds. */
  first: boolean
  /** The one blue button of the page. */
  primary: boolean
  /** Changes to run every row that waits, by one press of the page. */
  runSignal?: number
  onDone: (row: MachineRow, did: string, name: string) => void
  /** Whether the row still needs the person, is running, or is done, for the page's way on. */
  onState: (target: string, state: 'open' | 'working' | 'done' | 'unsupported') => void
}

const Tick = () => (
  <span className="setup-badge" role="img" aria-label="Done" data-testid="machine-done">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.5l5 5 10-11" /></svg>
  </span>
)

export function Sessions({ label, sessions }: { label: string; sessions: readonly WaitingSession[] }) {
  if (sessions.length === 0) return null
  return (
    <div className="up-wait" data-testid="machine-sessions">
      {label}
      <span className="up-chips">{sessions.map((s) => <span key={s.id} className="up-chip">{s.label}</span>)}</span>
    </div>
  )
}

/** The part of a machine's setup the row and the window share: what it says and asks, and its main button. */
export function MachineSteps({ machine, setup, primary, button }: {
  machine: MachineToSetUp
  setup: ReturnType<typeof useMachineSetup>
  primary: boolean
  /** The main button's word before anything ran. */
  button: string
}) {
  const [value, setValue] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const { state, question, run, answer, stop } = setup
  const password = state.kind === 'password' || (question !== null)
  const key = state.kind === 'key'
  const press = () => {
    if (question) { if (!value) { setHint(PASSWORD_FIRST); return } answer(value); setValue(''); setHint(null); return }
    if (state.kind === 'password') { if (!value) { setHint(PASSWORD_FIRST); return } void run({ password: value }); setValue(''); setHint(null); return }
    if (state.kind === 'key') { if (!value.trim()) { setHint(KEY_FIRST); return } void run({ keyFile: value.trim() }); setHint(null); return }
    void run()
  }
  const word = state.kind === 'silent' || state.kind === 'helper' ? TRY_AGAIN : password || key ? GO_ON : button
  const note = state.kind === 'silent' ? SILENT
    : state.kind === 'helper' ? helperFailed(state.said)
      : state.kind === 'key' ? NO_KEY
        : question?.again ? BAD_PASSWORD
          : state.kind === 'ready' && state.stopped ? STOPPED : null
  return (
    <>
      <div>
        {state.kind === 'working' && !question && <p className="up-note" role="status" data-testid="machine-step">{state.step}</p>}
        {state.kind === 'unsupported' && <UnsupportedNotice machine={state.machine} />}
        {note && <p className="up-note warn" role="status" data-testid="machine-note">{note}</p>}
        {(password || key) && (
          <div className="up-field">
            <input
              type={password ? 'password' : 'text'} autoComplete="off" autoFocus={!key} value={value} data-testid="machine-secret"
              aria-label={password ? passwordFor(machine.user, machine.host) : 'Key file'} placeholder={password ? 'Password' : 'Key file'}
              onChange={(e) => { setValue(e.target.value); setHint(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); press() } }}
            />
          </div>
        )}
        {(password || key) && <p className="up-note">{password ? passwordFor(machine.user, machine.host) : ''}</p>}
        {hint && <p className="up-note warn" data-testid="machine-hint">{hint}</p>}
      </div>
      <div className="up-act">
        {state.kind === 'done' ? <Tick /> : state.kind === 'unsupported' ? null : (
          <button type="button" className={primary ? 'setup-cta' : 'setup-act'} data-testid="machine-set-up"
            aria-disabled={state.kind === 'working' && !question ? true : undefined}
            onClick={() => { if (state.kind === 'working' && !question) return; press() }}>
            {word}
          </button>
        )}
        {question && <button type="button" className="setup-stopb" data-testid="machine-stop" onClick={stop}>Stop</button>}
      </div>
    </>
  )
}

export function MachineCard({ row, first, primary, runSignal = 0, onDone, onState }: MachineCardProps) {
  const [name, setName] = useState(row.name)
  const nameRef = useRef(name)
  nameRef.current = name
  const done = useCallback((did: string) => onDone(row, did, nameRef.current.trim() || row.name), [row, onDone])
  const setup = useMachineSetup(row, name, row.name, done)
  const { state, run } = setup
  const shown = state.kind === 'done' ? 'done' : state.kind === 'working' ? 'working' : state.kind === 'unsupported' ? 'unsupported' : 'open'
  useEffect(() => { onState(row.target, shown) }, [row.target, shown, onState])
  const signal = useRef(runSignal)
  useEffect(() => {
    if (runSignal === signal.current) return
    signal.current = runSignal
    if (state.kind === 'ready') void run()
  }, [runSignal, state.kind, run])
  const n = row.sessions.length
  const label = state.kind === 'done' ? BACK_LABEL : state.kind === 'working' ? COMING_BACK : state.kind === 'unsupported' ? (n === 1 ? STAYS_SAVED : STAY_SAVED) : WAITING_FOR
  return (
    <div className="up-card up-machine-row" data-testid="machine-row" data-target={row.target} data-state={state.kind}>
      <div>
        <input
          className="up-name" aria-label={MACHINE_NAME_LABEL} value={name} maxLength={NAME_MAX} spellCheck={false} data-testid="machine-name"
          onChange={(e) => setName(e.target.value)} onBlur={() => { if (!nameRef.current.trim()) setName(row.name) }}
          disabled={state.kind === 'done' || state.kind === 'working'}
        />
        <div className="up-addr">{row.user} at {row.host}</div>
      </div>
      <div className="up-mid">
        {first && state.kind === 'ready' && <p className="up-note" data-testid="machine-helper">{HELPER_LINE}</p>}
        {state.kind === 'working' && <p className="up-note">{stepBringing(n, row.sessions[0]?.label ?? name)}</p>}
        <Sessions label={label} sessions={row.sessions} />
      </div>
      <div className="up-steps"><MachineSteps machine={row} setup={setup} primary={primary} button={SET_UP} /></div>
    </div>
  )
}
