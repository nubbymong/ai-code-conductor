// Page 7 of the setup, "Name this computer" (2.1.3-beta.45, the approved drawing): the one field that must be filled,
// filled in with the computer's own name, and shown where the app shows it. It is saved as this computer's name in
// Settings (localMachineName), which each session's header and the Machines page read.
import React, { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import { SetupPage } from './SetupPage'

const NAME_MAX = 40

const Computer = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12.5" rx="2.2" /><path d="M8.5 21h7M12 16.5V21" /></g></svg>
)

export interface NamePageProps {
  step: number
  steps: number
  onNext: () => void
  onBack?: () => void
  nextWord?: string
}

export function NamePage({ step, steps, onNext, onBack, nextWord }: NamePageProps) {
  const saved = useSettingsStore((s) => s.settings.localMachineName)
  const [value, setValue] = useState(() => saved.trim().slice(0, NAME_MAX))
  const [busy, setBusy] = useState(false)
  const typed = useRef(value !== '')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (typed.current) return
    let gone = false
    void window.electronAPI.firstSetup.computerName().then((name) => {
      if (gone || typed.current) return
      setValue(name.slice(0, NAME_MAX))
    }).catch(() => { /* the field stays for the person to fill */ })
    return () => { gone = true }
  }, [])
  // The name arrives after the page opens: the field is selected again, so that typing replaces it.
  useEffect(() => {
    if (!typed.current && document.activeElement === inputRef.current) inputRef.current?.select()
  }, [value])

  const shown = value.trim() || ' '
  const held = !value.trim()

  const next = async () => {
    if (busy || held) return
    setBusy(true)
    try {
      await useSettingsStore.getState().updateSettings({ localMachineName: value.trim() })
      onNext()
    } finally { setBusy(false) }
  }

  return (
    <SetupPage
      id="name" heading="Name this computer" step={step} steps={steps} onBack={onBack} nextWord={nextWord}
      onNext={() => { void next() }} held={held} onHeldPress={() => inputRef.current?.focus()} focusRef={inputRef} selectOnFocus
    >
      <div className="setup-one">
        <label htmlFor="setup-computer-name">This computer&apos;s name</label>
        <input
          ref={inputRef} id="setup-computer-name" className="setup-ffield big" type="text" value={value} maxLength={NAME_MAX} spellCheck={false} autoComplete="off"
          aria-describedby="setup-name-where setup-name-why" data-testid="setup-computer-name"
          onChange={(e) => { typed.current = true; setValue(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void next() } }}
        />
        <p className="setup-why" id="setup-name-why" role="alert" data-testid="setup-name-why" style={held ? undefined : { visibility: 'hidden' }}>Type a name to go on.</p>
      </div>
      <div className="setup-nw" id="setup-name-where">
        <figure className="setup-nw-f">
          <div className="setup-nw-box setup-shead" aria-hidden="true">
            <span className="setup-shead-dot" />
            <span className="setup-shead-name">checkout-flow</span>
            <span className="setup-cap"><Computer className="setup-cap-ico" /><span>Local</span><span className="setup-cap-n setup-nw-name">{shown}</span></span>
          </div>
          <figcaption>In each session&apos;s header</figcaption>
        </figure>
        <figure className="setup-nw-f">
          <div className="setup-nw-box setup-nw-card" aria-hidden="true">
            <span className="setup-nw-os"><Computer className="setup-nw-ico" /></span>
            <span className="setup-nw-t"><b className="setup-nw-name">{shown}</b><span>This computer</span></span>
          </div>
          <figcaption>On the Machines page</figcaption>
        </figure>
      </div>
    </SetupPage>
  )
}
