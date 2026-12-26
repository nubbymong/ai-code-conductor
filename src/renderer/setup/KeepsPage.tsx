// Page 4 of the setup, "What the app keeps" (2.1.3-beta.45, the approved drawing): what stays on this computer and the
// one thing about it that can be set, the data folder, changed in place. GitHub and other machines are only told.
// Another folder restarts the app once: the page the setup is on is written to disk first, so the next start comes back
// here, and main moves the folder before anything opens a file.
import React, { useEffect, useRef, useState } from 'react'
import type { FirstSetupFolder, FolderChoiceAnswer } from '../../shared/first-setup'
import { SetupPage } from './SetupPage'

/** The drawing's words for a folder that cannot be used. */
export const FOLDER_UNUSABLE = 'The app cannot write to this folder. Choose another one.'
export const FOLDER_NONE = 'Choose a folder.'
const FOLDER_NOT_EMPTY = 'That folder has files in it. Choose an empty one.'
const FOLDER_NOT_SAVED = 'The choice could not be saved. Try again.'

function refusalWords(why: Extract<FolderChoiceAnswer, { ok: false }>['why']): string {
  if (why === 'not-empty') return FOLDER_NOT_EMPTY
  if (why === 'not-saved' || why === 'not-in-setup') return FOLDER_NOT_SAVED
  return FOLDER_UNUSABLE
}

export interface KeepsPageProps {
  step: number
  steps: number
  onNext: () => void
  onBack?: () => void
  /** Writes the page the setup is on to disk; false when it did not. */
  savePage: () => Promise<boolean>
}

const Chip = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <span className="setup-yo-chip">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>
    <span>{label}</span>
  </span>
)

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function KeepsPage({ step, steps, onNext, onBack, savePage }: KeepsPageProps) {
  const [folder, setFolder] = useState<FirstSetupFolder | null>(null)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const changeRef = useRef<HTMLButtonElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    let gone = false
    void window.electronAPI.firstSetup.folder().then((f) => {
      if (gone) return
      setFolder(f)
      setValue(f.dir)
      if (f.notMoved) setProblem(FOLDER_UNUSABLE)
    }).catch(() => { /* the row stays empty and cannot be changed */ })
    return () => { gone = true }
  }, [])
  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  const close = (focusBack: boolean) => {
    setEditing(false)
    setProblem(null)
    if (focusBack) setTimeout(() => changeRef.current?.focus(), 0)
  }

  /** The editor closed on what is typed; false when the folder was refused and the page stays. */
  const done = async (focusBack: boolean): Promise<boolean> => {
    if (busyRef.current || !folder) return false
    const dir = value.trim()
    if (!dir) { setProblem(FOLDER_NONE); inputRef.current?.focus(); return false }
    if (dir === folder.dir) { close(focusBack); return true }
    busyRef.current = true
    setBusy(true)
    setProblem(null)
    let restarting = false
    try {
      if (!(await savePage())) { setProblem(FOLDER_NOT_SAVED); return false }
      const answer = await window.electronAPI.firstSetup.useFolder(dir)
      if (!answer.ok) { setProblem(refusalWords(answer.why)); inputRef.current?.focus(); return false }
      // The app starts again by itself; nothing more is taken here.
      restarting = answer.restart
      if (answer.restart) return false
      close(focusBack)
      return true
    } catch {
      setProblem(FOLDER_NOT_SAVED)
      return false
    } finally {
      if (!restarting) { busyRef.current = false; setBusy(false) }
    }
  }

  const browse = async () => {
    const picked = await window.electronAPI.firstSetup.chooseFolder()
    if (!picked) return
    setValue(picked)
    setProblem(null)
    inputRef.current?.focus()
  }

  /** Leaving the page, either way, is Done first where the folder is being changed; while it is saved, nothing is. */
  const leave = async (to: () => void) => {
    if (busyRef.current) return
    if (editing && !(await done(false))) return
    to()
  }

  const held = editing && problem !== null

  return (
    <SetupPage
      id="yours" heading="What the app keeps" step={step} steps={steps} onBack={onBack ? () => { void leave(onBack) } : undefined} wide
      onNext={() => { void leave(onNext) }} held={held} onHeldPress={() => errorRef.current?.focus()}
    >
      <div className="setup-yo">
        <div className="setup-yo-kept">
          <span className="setup-yo-fold" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path {...stroke} strokeWidth="1.8" d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1 1.1a2 2 0 0 0 1.5.7h5.4A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" /></svg>
          </span>
          <div className="setup-yo-main">
            <h2>Kept on this computer</h2>
            <p className="setup-yo-what">
              <Chip label="Configs"><g {...stroke} strokeWidth="2"><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" /></g><g fill="currentColor"><circle cx="9" cy="7" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="8" cy="17" r="1.6" /></g></Chip>
              <Chip label="Transcripts"><g {...stroke} strokeWidth="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="16" y2="17" /></g></Chip>
              <Chip label="Usage figures"><g {...stroke} strokeWidth="1.8"><line x1="12" y1="1" x2="12" y2="23" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></g></Chip>
              <span className="setup-yo-none">The app sends none of it to us.</span>
            </p>
            <div className={editing ? 'setup-srow editing' : 'setup-srow'}>
              <span className="sr" id="setup-folder-label">App data folder</span>
              {editing ? (
                <>
                  <input
                    ref={inputRef} className="setup-ffield" type="text" value={value} spellCheck={false} autoComplete="off" disabled={busy}
                    aria-labelledby="setup-folder-label" aria-describedby="setup-folder-why" data-testid="setup-folder-input"
                    onChange={(e) => { setValue(e.target.value); setProblem(null) }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); void done(true) }
                      if (e.key === 'Escape') { e.preventDefault(); setValue(folder?.dir ?? ''); close(true) }
                    }}
                  />
                  <button type="button" className="setup-obtn" data-testid="setup-folder-browse" disabled={busy} onClick={() => { void browse() }}>Browse</button>
                </>
              ) : (
                <span className="setup-srow-v" data-testid="setup-folder-value">{folder?.dir}</span>
              )}
              {folder?.canChange && (
                <button
                  ref={changeRef} type="button" className="setup-chg" aria-expanded={editing} aria-describedby="setup-folder-label" data-testid="setup-folder-change" disabled={busy}
                  onClick={() => { if (editing) void done(true); else { setProblem(null); setEditing(true) } }}
                >{editing ? 'Done' : 'Change'}</button>
              )}
              {problem && (
                <p ref={errorRef} tabIndex={-1} className="setup-srow-err" id="setup-folder-why" role="alert" data-testid="setup-folder-error">{problem}</p>
              )}
            </div>
          </div>
        </div>
        <div className="setup-yo-later">
          <div className="setup-yo-l">
            <span className="setup-yo-tag">Later</span>
            <div className="setup-yo-pic" role="img" aria-label="GitHub: a pull request with its checks passed and one review">
              <span className="setup-yo-gh"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" /></svg></span>
              <span className="setup-yo-pr" aria-hidden="true">
                <span className="setup-yo-pr-n">#128</span>
                {[0, 1, 2].map((i) => <i key={i}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline {...stroke} strokeWidth="3.4" points="20 6 9 17 4 12" /></svg></i>)}
                <span className="setup-yo-pr-r" />
              </span>
            </div>
            <h2>GitHub</h2>
            <p>Your pull request, checks and reviews, beside a session. Connect it in Settings.</p>
          </div>
          <div className="setup-yo-l">
            <span className="setup-yo-tag">Later</span>
            <div className="setup-yo-pic" role="img" aria-label="Windows, macOS and Linux">
              <span className="setup-yo-os"><svg viewBox="5 5 34 34" aria-hidden="true" focusable="false"><g fill="currentColor"><rect x="6" y="6" width="15" height="15" rx="1" /><rect x="23" y="6" width="15" height="15" rx="1" /><rect x="6" y="23" width="15" height="15" rx="1" /><rect x="23" y="23" width="15" height="15" rx="1" /></g></svg></span>
              <span className="setup-yo-os"><svg viewBox="1 1 42 42" aria-hidden="true" focusable="false"><g {...stroke} strokeWidth="3"><rect x="8.5" y="9.5" width="27" height="19" rx="2.5" /><path d="M3.5 34.5H40.5" /></g></svg></span>
              <span className="setup-yo-os"><svg viewBox="1.85 2.2 28.3 28.3" aria-hidden="true" focusable="false"><g fill="currentColor" opacity=".5"><ellipse cx="10.4" cy="27.4" rx="4.4" ry="2.1" /><ellipse cx="21.6" cy="27.4" rx="4.4" ry="2.1" /><path d="M16 3.2C12.6 3.2 10.6 5.8 10.6 9C10.6 11.4 10 12.8 8.6 15.2C7 18 6.2 20.4 6.2 22.6C6.2 26 9.4 27.6 16 27.6C22.6 27.6 25.8 26 25.8 22.6C25.8 20.4 25 18 23.4 15.2C22 12.8 21.4 11.4 21.4 9C21.4 5.8 19.4 3.2 16 3.2Z" /></g><g fill="currentColor"><path d="M16 13C12.6 13 10.2 17.2 10.2 21C10.2 24.6 12.5 26.3 16 26.3C19.5 26.3 21.8 24.6 21.8 21C21.8 17.2 19.4 13 16 13Z" /><ellipse cx="13.9" cy="8.2" rx="1.6" ry="2" /><ellipse cx="18.1" cy="8.2" rx="1.6" ry="2" /><path d="M16 9.9L19.2 11.5L16 13.3L12.8 11.5Z" /></g></svg></span>
            </div>
            <h2>Other machines</h2>
            <p>Sessions on another computer, over SSH. You name it the first time you connect.</p>
          </div>
        </div>
      </div>
    </SetupPage>
  )
}
