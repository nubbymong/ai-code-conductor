// src/renderer/components/RemoteSignInDialog.tsx
//
// 2.1.3-beta.26 (planning #487): the session helper's ssh asks for a key
// passphrase, or a password for a machine none of whose configs keeps a saved
// password the app can use, while the user is at that machine (they pressed
// Add, Check or Remove on the Machines page, or opened a tab there). Main
// sends each question (IPC.REMOTE_SIGN_IN_ASK, shared/remote-sign-in.ts); this
// shows them one at a time and sends the answer back once (Sign in, or
// Cancel). Main holds the answer in memory for the steps of what the user
// started there (at most its three-minute asking window), and Keep for the
// rest of the run, so a reconnect can use it; nothing is written anywhere. A
// question closes by itself when its wait runs out, counted from when it
// arrived, as main's is from when it was sent: one queued behind another is
// not left open after main stopped waiting (the recheck of planning #487, F6).
//
// Mounted once at the app root.
import React, { useEffect, useRef, useState } from 'react'
import { remoteSignInText, signInAnswerProblem, type RemoteSignInAsk } from '../../shared/remote-sign-in'
import {
  DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton,
  DIALOG_INPUT_CLASS, DIALOG_INPUT_STYLE, DIALOG_LABEL_CLASS, DIALOG_LABEL_STYLE, DIALOG_HINT_CLASS, DIALOG_HINT_STYLE, useDialogEscape,
} from './ui/Dialog'

/** A question as it waits in the queue: when it arrived (Date.now). */
type Queued = RemoteSignInAsk & { arrivedAt: number }

function Question({ ask, onDone }: { ask: Queued; onDone: () => void }) {
  const [value, setValue] = useState('')
  const [keep, setKeep] = useState(false)
  const sent = useRef(false)
  const words = remoteSignInText(ask)
  const problem = value === '' ? null : signInAnswerProblem(value)
  const send = (answer: string | null) => {
    if (sent.current) return
    sent.current = true
    const remote = window.electronAPI?.machines?.remote
    void Promise.resolve(remote?.signInAnswer?.({ id: ask.id, answer, keep: answer !== null && keep })).catch(() => { /* main's wait ends it */ })
    setValue('')
    onDone()
  }
  const cancel = () => send(null)
  useDialogEscape(cancel)
  // Main stops waiting its wait after it sent the question, wherever it was
  // in the queue: the question goes then (at once, when that has passed).
  useEffect(() => {
    const t = setTimeout(() => { sent.current = true; setValue(''); onDone() }, Math.max(0, ask.arrivedAt + ask.waitMs - Date.now()))
    return () => clearTimeout(t)
  }, [ask.id, ask.arrivedAt, ask.waitMs, onDone])
  const canSend = value !== '' && problem === null
  return (
    // Over the onboarding pages too (.ob-root is z-index 100; the dialogs opened over
    // them are z-[110]): the update flow's machines page asks a passphrase here (2.1.3-beta.38).
    <DialogOverlay z="z-[110]" dim={0.5} testId="remote-sign-in">
      <DialogPanel width="w-[440px]" ariaLabel={words.title}>
        <DialogHeader title={words.title} subtitle={ask.machine} />
        <DialogBody>
          <form onSubmit={(e) => { e.preventDefault(); if (canSend) send(value) }}>
            <p className="text-[12.5px] leading-snug mb-3" style={{ color: 'var(--text-primary)' }}>{words.prompt}</p>
            {words.note && <p className="text-[12px] leading-snug mb-3" style={{ color: 'var(--text-muted)' }} data-testid="remote-sign-in-first">{words.note}</p>}
            <label className={DIALOG_LABEL_CLASS} style={DIALOG_LABEL_STYLE} htmlFor="remote-sign-in-value">{words.label}</label>
            <input
              id="remote-sign-in-value"
              type="password"
              autoComplete="off"
              autoFocus
              className={DIALOG_INPUT_CLASS}
              style={DIALOG_INPUT_STYLE}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              data-testid="remote-sign-in-value"
            />
            {problem && <p className={DIALOG_HINT_CLASS} style={{ color: 'var(--danger, var(--text-muted))' }}>It cannot be sent: {problem}.</p>}
            <label className="flex items-center gap-2 mt-3 text-[12px]" style={{ color: 'var(--text-primary)' }}>
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} data-testid="remote-sign-in-keep" />
              Keep it for this run of the app
            </label>
            <p className={DIALOG_HINT_CLASS} style={DIALOG_HINT_STYLE} data-testid="remote-sign-in-held">In memory only, never written to disk. Without Keep it serves only the steps of what you started here, for up to three minutes; with Keep a reconnect can use it until the app closes. Either way it is dropped at once if the machine refuses it.</p>
          </form>
        </DialogBody>
        <DialogFooter>
          <DialogButton variant="secondary" onClick={cancel} testId="remote-sign-in-cancel">Cancel</DialogButton>
          <DialogButton variant="primary" onClick={() => send(value)} disabled={!canSend} testId="remote-sign-in-send">Sign in</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

export default function RemoteSignInDialog() {
  const [asks, setAsks] = useState<Queued[]>([])
  useEffect(() => {
    const on = window.electronAPI?.machines?.remote?.onSignInAsk
    if (typeof on !== 'function') return
    return on((a) => { const arrivedAt = Date.now(); setAsks((q) => [...q, { ...a, arrivedAt }]) })
  }, [])
  const head = asks[0] ?? null
  const done = React.useCallback(() => setAsks((q) => q.slice(1)), [])
  if (!head) return null
  return <Question key={head.id} ask={head} onDone={done} />
}
