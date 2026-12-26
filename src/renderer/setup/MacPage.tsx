// Page 6 of the setup on a Mac, "Permissions on this Mac" (2.1.3-beta.45, the approved drawing): only Screen
// Recording can be allowed now, through the one permission module of the app; the others are asked when first needed.
// macOS answers allowed, not allowed, or blocked by a policy: it cannot tell a refusal from a question nobody answered.
import React, { useEffect, useRef, useState } from 'react'
import { MAC_FILE_NAME } from '../../shared/app-name'
import type { FirstSetupScreen } from '../../shared/first-setup'
import { SetupPage } from './SetupPage'

const LEAD = 'Only Screen recording can be allowed now. You can skip it: only Snap needs it.'
const LEAD_BLOCKED = 'You can go on: only Snap needs Screen recording.'
const BLOCKED_NOTE = 'A policy on this Mac blocks it. Whoever manages this Mac can allow it.'

/** macOS 13 names the pane Screen Recording; from 14 it is Screen & System Audio Recording. */
const howTo = (older: boolean) =>
  `Switch on ${MAC_FILE_NAME} under ${older ? 'Screen Recording' : 'Screen & System Audio Recording'}, then quit and reopen the app. Setup comes back to this page.`

const Row = ({ kind, name, what, children, note }: { kind: string; name: string; what: string; children: React.ReactNode; note?: string }) => (
  <div className="setup-prow" data-testid={`setup-perm-${kind}`}>
    <div>
      <h2 className="setup-nm" id={`setup-pn-${kind}`}>{name}</h2>
      <div className="setup-kind">{what}</div>
    </div>
    <div className="setup-prow-end">{children}</div>
    {note && <p className="setup-prow-note">{note}</p>}
  </div>
)

export interface MacPageProps {
  step: number
  steps: number
  onNext: () => void
  onBack?: () => void
  /** Writes the page the setup is on to disk, before the app is asked to start again. */
  savePage: () => Promise<boolean>
}

export function MacPage({ step, steps, onNext, onBack, savePage }: MacPageProps) {
  const [screen, setScreen] = useState<FirstSetupScreen | null>(null)
  /** System Settings was opened from here: the next press starts the app again. */
  const [opened, setOpened] = useState(false)
  const busy = useRef(false)
  const actRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let gone = false
    void window.electronAPI.firstSetup.screen().then((s) => { if (!gone) setScreen(s) }).catch(() => { /* the row says nothing */ })
    return () => { gone = true }
  }, [])

  const state = screen?.state
  const older = screen?.older ?? false
  const action = state === 'none' ? 'Allow' : state === 'asked' ? (opened ? 'Quit and reopen' : 'Open System Settings') : null
  const note = state === 'asked' ? howTo(older) : state === 'blocked' ? BLOCKED_NOTE : undefined

  const press = async () => {
    if (busy.current || !state) return
    busy.current = true
    try {
      if (state === 'none') {
        const next = await window.electronAPI.firstSetup.askScreen()
        setScreen(next)
        setTimeout(() => actRef.current?.focus(), 0)
      } else if (!opened) {
        await window.electronAPI.firstSetup.openScreenSettings()
        setOpened(true)
      } else {
        await savePage()
        await window.electronAPI.firstSetup.reopen()
      }
    } catch { /* the row stays as it was */ } finally { busy.current = false }
  }

  return (
    <SetupPage
      id="mac" heading="Permissions on this Mac" step={step} steps={steps} onNext={onNext} onBack={onBack}
      line={(
        <>
          macOS asks before an app may do these.<br />
          <span data-testid="setup-perm-lead" style={state === 'allowed' ? { visibility: 'hidden' } : undefined}>{state === 'blocked' ? LEAD_BLOCKED : LEAD}</span>
        </>
      )}
    >
      <div className="setup-perm">
        <Row kind="screen" name="Screen recording" what="Lets Snap put a picture of your screen into a session." note={note}>
          {state && state !== 'allowed' && (
            <span className="setup-spill" data-tone={state === 'blocked' ? 'warn' : undefined} data-testid="setup-perm-state">{state === 'blocked' ? 'Blocked' : 'Not allowed yet'}</span>
          )}
          {action && (
            <button ref={actRef} type="button" className="setup-act" aria-describedby="setup-pn-screen" data-testid="setup-perm-act" onClick={() => { void press() }}>{action}</button>
          )}
          {state === 'allowed' && (
            <span className="setup-badge" role="img" aria-label="Allowed" data-testid="setup-perm-allowed">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" /></svg>
            </span>
          )}
        </Row>
        {!older && (
          <Row kind="network" name="Local network" what="For a session on another computer on your network." note="Say Allow there. To change it later: System Settings, Privacy & Security, Local Network.">
            <span className="setup-spill">Asked at your first connection</span>
          </Row>
        )}
        <Row kind="files" name="Desktop, Documents and Downloads" what="For a project kept in one of these folders." note="To change it later: System Settings, Privacy & Security, Files and Folders.">
          <span className="setup-spill">Asked at your first session there</span>
        </Row>
      </div>
    </SetupPage>
  )
}
