// One machine to set up (2.1.3-beta.45, the approved drawing): its name (filled in, can be changed), who and where,
// the sessions that wait for it, and one press. A step that fails says what to press next. Where it stands is the
// machine's record (stores/machineSetupStore.ts), so this row can go and come back.
import React, { useEffect, useState } from 'react'
import { canStop, useMachineSetupStore, type MachineRecord } from '../stores/machineSetupStore'
import { useRemoteSignInStore } from '../stores/remoteSignInStore'
import { remoteSignInText } from '../../shared/remote-sign-in'
import type { WaitingSession } from './finish-rows'
import { UnsupportedNotice } from './UnsupportedNotice'
import {
  BAD_PASSPHRASE, BAD_PASSWORD, BACK_LABEL, COMING_BACK, GO_ON, HELPER_LINE, KEY_FIRST, MACHINE_NAME_LABEL, NAME_MAX, NO_KEY, PASSPHRASE_FIRST,
  PASSWORD_FIRST, SET_UP, SILENT, STAYS_SAVED, STAY_SAVED, STOPPED, TRY_AGAIN, WAITING_FOR, helperFailed, passwordFor, stepBringing,
} from './update-words'

export interface MachineCardProps {
  /** The machine's record (`user@host:port`). */
  target: string
  /** The first machine row says what Set up adds. */
  first: boolean
  /** The one blue button of the page. */
  primary: boolean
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

/** The part of a machine's set-up the row and the window share: what it says and asks, and its main button. */
export function MachineSteps({ record, primary, button }: {
  record: MachineRecord
  primary: boolean
  /** The main button's word before anything ran. */
  button: string
}) {
  const [value, setValue] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const { target, state, question } = record
  const { run, answer, stop } = useMachineSetupStore.getState()
  // While a step runs, this place asks ssh's question itself; when it goes, the app's own box has it at once.
  const working = state.kind === 'working'
  useEffect(() => {
    if (!working) return
    useRemoteSignInStore.getState().claim(target)
    return () => useRemoteSignInStore.getState().unclaim(target)
  }, [working, target])
  const password = state.kind === 'password' || (question !== null)
  const key = state.kind === 'key'
  // ssh asking for a key's passphrase is said as that, with the words the app's own box uses for it.
  const passphrase = question?.kind === 'passphrase' ? remoteSignInText({ kind: 'passphrase', machine: target, subject: question.subject, firstConnection: false }) : null
  const press = () => {
    if (question) { if (!value) { setHint(passphrase ? PASSPHRASE_FIRST : PASSWORD_FIRST); return } answer(target, value); setValue(''); setHint(null); return }
    if (state.kind === 'password') { if (!value) { setHint(PASSWORD_FIRST); return } void run(target, { password: value }); setValue(''); setHint(null); return }
    if (state.kind === 'key') { if (!value.trim()) { setHint(KEY_FIRST); return } void run(target, { keyFile: value.trim() }); setHint(null); return }
    void run(target)
  }
  const word = state.kind === 'silent' || state.kind === 'helper' ? TRY_AGAIN : password || key ? GO_ON : button
  const secretLabel = passphrase ? passphrase.label : passwordFor(record.user, record.host)
  const note = state.kind === 'silent' ? SILENT
    : state.kind === 'helper' ? helperFailed(state.reason)
      : state.kind === 'key' ? NO_KEY
        : question?.again ? (passphrase ? BAD_PASSPHRASE : BAD_PASSWORD)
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
              aria-label={password ? secretLabel : 'Key file'} placeholder={password ? (passphrase ? passphrase.label : 'Password') : 'Key file'}
              onChange={(e) => { setValue(e.target.value); setHint(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); press() } }}
            />
          </div>
        )}
        {(password || key) && <p className="up-note">{password ? (passphrase ? passphrase.prompt : secretLabel) : ''}</p>}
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
        {canStop(record) && <button type="button" className="setup-stopb" data-testid="machine-stop" onClick={() => stop(target)}>Stop</button>}
      </div>
    </>
  )
}

export function MachineCard({ target, first, primary }: MachineCardProps) {
  const record = useMachineSetupStore((s) => s.records[target])
  if (!record) return null
  const { state, sessions, name } = record
  const { setName } = useMachineSetupStore.getState()
  const n = sessions.length
  const label = state.kind === 'done' ? (record.back ? BACK_LABEL : COMING_BACK)
    : state.kind === 'working' && state.bringing ? COMING_BACK
      : state.kind === 'unsupported' ? (n === 1 ? STAYS_SAVED : STAY_SAVED) : WAITING_FOR
  return (
    <div className="up-card up-machine-row" data-testid="machine-row" data-target={target} data-state={state.kind}>
      <div>
        <input
          className="up-name" aria-label={MACHINE_NAME_LABEL} value={name} maxLength={NAME_MAX} spellCheck={false} data-testid="machine-name"
          onChange={(e) => setName(target, e.target.value)} onBlur={() => { if (!name.trim()) setName(target, record.startingName) }}
          disabled={state.kind === 'done' || state.kind === 'working'}
        />
        <div className="up-addr">{record.user} at {record.host}</div>
      </div>
      <div className="up-mid">
        {first && state.kind === 'ready' && <p className="up-note" data-testid="machine-helper">{HELPER_LINE}</p>}
        {state.kind === 'working' && <p className="up-note">{stepBringing(n, sessions[0]?.label ?? name)}</p>}
        <Sessions label={label} sessions={sessions} />
      </div>
      <div className="up-steps"><MachineSteps record={record} primary={primary} button={SET_UP} /></div>
    </div>
  )
}
