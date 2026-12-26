// Page 8 of the setup, "Your first session" (2.1.3-beta.45, the approved drawing): a project folder and one of the
// assistants that are ready. Start is held until the folder is there and an assistant is chosen; its line speaks of
// the folder, or says to choose where the chosen assistant is no longer ready (with none ready at all the flow goes
// back to the assistants). The first ready one is chosen only while the person has chosen none. What Start makes is a
// saved config like any other (first-session-config.ts), and the flow starts it. A save of who is on that was refused is
// said here, and Start tries it again.
import React, { useEffect, useRef, useState } from 'react'
import { HarnessGlyph } from '../components/sidebar/Badges'
import { SetupPage } from './SetupPage'

export const FOLDER_WANTED = 'Choose a project folder to start.'
export const FOLDER_ABSENT = 'This folder is not there. Choose another one.'
export const ASSISTANT_WANTED = 'Choose an assistant to start.'
/** Typing rests this long before a folder that is not there is said. */
const SAY_AFTER_MS = 500

export interface FirstSessionAssistant {
  id: string
  name: string
  /** The account shown under the name. */
  account: string
}

export interface FirstSessionPageProps {
  /** The assistants that are ready, in the order of their packages. */
  assistants: ReadonlyArray<FirstSessionAssistant>
  step: number
  steps: number
  onBack?: () => void
  onStart: (choice: { folder: string; providerId: string }) => void | Promise<void>
  /** The words of a save of who is on that was refused. */
  problem?: string
  onRetry?: () => void
}

export function FirstSessionPage({ assistants, step, steps, onBack, onStart, problem, onRetry }: FirstSessionPageProps) {
  const [folder, setFolder] = useState('')
  /** Whether the folder typed is there; null until that is known. */
  const [there, setThere] = useState<boolean | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [line, setLine] = useState<string | null>(FOLDER_WANTED)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState(false)
  const browseRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const chosen = picked === null ? assistants[0]?.id ?? null : assistants.some((a) => a.id === picked) ? picked : null
  /** The one the keyboard reaches: the chosen one, else the first. */
  const reached = chosen ?? assistants[0]?.id
  /** The chosen one is gone and others are ready: the page says to choose. */
  const toChoose = !chosen && assistants.length > 0
  const value = folder.trim()

  // What is typed is checked as it changes; a late answer for an earlier text is dropped. A folder that is not there
  // is said once the typing rests.
  useEffect(() => {
    let gone = false
    let say: ReturnType<typeof setTimeout> | undefined
    setThere(null)
    if (!value) { setLine(FOLDER_WANTED); return }
    setLine(null)
    void window.electronAPI.firstSetup.folderThere(value).then((ok) => {
      if (gone) return
      setThere(ok)
      if (!ok) say = setTimeout(() => setLine(FOLDER_ABSENT), SAY_AFTER_MS)
    }).catch(() => { if (!gone) { setThere(false); setLine(FOLDER_ABSENT) } })
    return () => { gone = true; if (say) clearTimeout(say) }
  }, [value])

  const held = there !== true || !chosen

  const start = async () => {
    if (busy || held || !chosen) return
    setBusy(true)
    try { await onStart({ folder: value, providerId: chosen }) } finally { setBusy(false) }
  }

  /** Start pressed while it is held: where the folder is the reason, its line is said at once, as a warning, and the
   *  field takes the focus. */
  const why = () => {
    if (problem) onRetry?.()
    const reason = !value ? FOLDER_WANTED : there === false ? FOLDER_ABSENT : null
    if (!reason) { if (toChoose) setAsked(true); return }
    setAsked(true)
    setLine(reason)
    inputRef.current?.focus()
  }

  const browse = async () => {
    const path = await window.electronAPI.dialog.openFolder()
    if (!path) return
    setAsked(false)
    setFolder(path)
    setTimeout(() => document.querySelector<HTMLButtonElement>('[data-testid="setup-next"]')?.focus(), 0)
  }

  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step_ = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step_ || assistants.length < 2) return
    e.preventDefault()
    const at = assistants.findIndex((a) => a.id === chosen)
    const next = assistants[(at + step_ + assistants.length) % assistants.length]
    setPicked(next.id)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-pick="${next.id}"]`)?.focus()
  }

  const shown = line ?? (toChoose ? ASSISTANT_WANTED : null)

  return (
    <SetupPage
      id="first" heading="Your first session" step={step} steps={steps} onBack={onBack} nextWord="Start"
      onNext={() => { void start() }} held={held} onHeldPress={why} focusRef={browseRef}
    >
      <div className="setup-fs">
        <div className="setup-fs-row">
          <label className="setup-fs-l" htmlFor="setup-project-folder">Project folder</label>
          <div className="setup-fs-c">
            <input
              ref={inputRef} id="setup-project-folder" className="setup-ffield" type="text" value={folder} placeholder="Choose a folder" spellCheck={false} autoComplete="off"
              aria-describedby="setup-first-why" data-testid="setup-project-folder"
              onChange={(e) => { setAsked(false); setFolder(e.target.value) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (held) why(); else void start() } }}
            />
            <button ref={browseRef} type="button" className="setup-obtn" data-testid="setup-project-browse" onClick={() => { void browse() }}>Browse</button>
          </div>
        </div>
        <div className="setup-fs-row">
          <span className="setup-fs-l" id="setup-assistant-label">Assistant</span>
          <div className="setup-fs-c" role="radiogroup" aria-labelledby="setup-assistant-label" data-testid="setup-first-assistant" onKeyDown={move}>
            {assistants.map((a) => (
              <button
                key={a.id} type="button" className="setup-pick" role="radio" aria-checked={a.id === chosen} tabIndex={a.id === reached ? 0 : -1}
                data-pick={a.id} data-testid={`setup-pick-${a.id}`} onClick={() => setPicked(a.id)}
              >
                <span className="setup-pmark" data-harness={a.id} aria-hidden="true"><HarnessGlyph harness={a.id} /></span>
                <span className="setup-pick-t"><b>{a.name}</b><span>{a.account}</span></span>
                <span className="setup-tick" aria-hidden="true">
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" /></svg>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className={asked ? 'setup-fs-why why-on' : 'setup-fs-why'} id="setup-first-why" role="status" data-testid="setup-first-why" style={shown ? undefined : { visibility: 'hidden' }}>{shown}</p>
      {problem && <p className="setup-problem" role="alert" data-testid="setup-first-problem">{problem}</p>}
    </SetupPage>
  )
}
