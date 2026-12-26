// The rows of "Finish setting up" that only an update has, and this computer's name (2.1.3-beta.45, the approved
// drawing). Each works on its row; each failure says what to press next. No delete names anything from the window:
// the old logs are found and removed by main's own record.
import React, { useState } from 'react'
import { MAC_FILE_NAME } from '../../shared/app-name'
import { LOGGING_CONSENT_VERSION } from '../../shared/logging-consent-version'
import { WaitEdge } from '../components/ui/Waiting'
import type { FirstSetupScreen } from '../../shared/first-setup'
import { useSettingsStore } from '../stores/settingsStore'
import { sizeText } from './finish-rows'
import {
  ALLOW, CANCEL, DELETE, DELETED, LOGS_LINE, LOGS_TITLE, NAME_LINE, NAME_MAX, NOT_ALLOWED, OK, OPEN_SETTINGS, QUIT_REOPEN,
  SCREEN_LINE, SCREEN_TITLE, THIS_COMPUTER, TRANSCRIPTS_LINE, TRANSCRIPTS_TITLE, deleteSize, screenHow,
} from './update-words'

const Tick = ({ label }: { label: string }) => (
  <span className="setup-badge" role="img" aria-label={label} data-testid="row-done">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.5l5 5 10-11" /></svg>
  </span>
)

const Line = ({ id, title, line, children }: { id: string; title: string; line: string; children: React.ReactNode }) => (
  <div className="up-card" data-testid={`finish-row-${id}`}>
    <div className="up-line">
      <div><b>{title}</b><p className="up-note">{line}</p></div>
      <div className="up-end">{children}</div>
    </div>
  </div>
)

export function NameRow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="up-card" data-testid="finish-row-name">
      <div className="up-line">
        <div><b>{THIS_COMPUTER}</b><p className="up-note">{NAME_LINE}</p></div>
        <div className="up-end">
          <input className="up-name" aria-label={THIS_COMPUTER} value={value} maxLength={NAME_MAX} spellCheck={false} data-testid="finish-name" onChange={(e) => onChange(e.target.value)} />
          <span className="up-chip" data-testid="finish-name-chip">Local {value.trim()}</span>
        </div>
      </div>
    </div>
  )
}

export function TranscriptsRow() {
  const [done, setDone] = useState(false)
  return (
    <Line id="told" title={TRANSCRIPTS_TITLE} line={TRANSCRIPTS_LINE}>
      {done ? <Tick label="Done" /> : (
        <button type="button" className="setup-act" data-testid="finish-told-ok" onClick={() => {
          void useSettingsStore.getState().updateSettings({ loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION })
          setDone(true)
        }}>{OK}</button>
      )}
    </Line>
  )
}

export function LogsRow({ bytes }: { bytes: number }) {
  const [step, setStep] = useState<'ask' | 'sure' | 'busy' | 'done'>('ask')
  const size = sizeText(bytes)
  const remove = async () => {
    setStep('busy')
    // A delete that failed leaves the files, and the next start finds them again.
    try { await window.electronAPI.logsWipe.confirm(); setStep('done') } catch { setStep('ask') }
  }
  return (
    <Line id="logs" title={LOGS_TITLE} line={LOGS_LINE}>
      <span className="up-note">{size}</span>
      {step === 'ask' && <button type="button" className="setup-act" data-testid="finish-logs-delete" onClick={() => setStep('sure')}>{DELETE}</button>}
      {step === 'sure' && (
        <>
          <button type="button" className="setup-act" data-testid="finish-logs-sure" onClick={() => { void remove() }}>{deleteSize(size)}</button>
          <button type="button" className="setup-stopb" data-testid="finish-logs-cancel" onClick={() => setStep('ask')}>{CANCEL}</button>
        </>
      )}
      {step === 'busy' && (
        <button type="button" className="setup-act relative overflow-hidden" data-testid="finish-logs-deleting" disabled>
          {'Deleting…'}
          <WaitEdge word="Deleting" lineOnly appearAfterMs={0} testId="finish-logs-wait" />
        </button>
      )}
      {step === 'done' && <Tick label={DELETED} />}
    </Line>
  )
}

export function ScreenRow({ screen: first }: { screen: FirstSetupScreen }) {
  const [screen, setScreen] = useState(first)
  const [opened, setOpened] = useState(false)
  const press = async () => {
    try {
      if (screen.state === 'none') setScreen(await window.electronAPI.firstSetup.askScreen())
      else if (!opened) { await window.electronAPI.firstSetup.openScreenSettings(); setOpened(true) }
      else await window.electronAPI.firstSetup.reopen()
    } catch { /* the row stays as it was */ }
  }
  const word = screen.state === 'none' ? ALLOW : screen.state === 'asked' ? (opened ? QUIT_REOPEN : OPEN_SETTINGS) : null
  return (
    <Line id="screen" title={SCREEN_TITLE} line={screen.state === 'asked' ? screenHow(MAC_FILE_NAME, screen.older) : SCREEN_LINE}>
      {screen.state !== 'allowed' && <span className="up-chip">{screen.state === 'blocked' ? 'Blocked' : NOT_ALLOWED}</span>}
      {word && <button type="button" className="setup-act" data-testid="finish-screen" onClick={() => { void press() }}>{word}</button>}
      {screen.state === 'allowed' && <Tick label="Allowed" />}
    </Line>
  )
}
