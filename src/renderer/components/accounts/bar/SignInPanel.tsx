// The right bar while it shows a sign-in (2.2.0): the question of a sign in
// again, then the run, both drawn by the parts the window draws them with. Closing the bar, leaving the page or choosing
// another card changes nothing for the run: only Cancel, "Sign in another way"
// and Discard end it, and they are the page's to carry out.
//
// Focus: what a state asks for takes it when the bar is opened, and on a later
// change only while the focus is still in here (or was, until its button went),
// so a sign-in that ends never takes the focus from another part of the app.
import React, { useEffect, useRef } from 'react'
import { useOnChange, useOnChangeLayout, usePageCloseEffect } from '../../../stores/paneOcclusionStore'
import type { SignInRun } from '../../../stores/signInRunStore'
import { RightBarSection } from '../../RightBar'
import { SignInAgainStep, type SignInAgainStepProps } from '../sign-in/SignInAgainStep'
import { SignInRunBody, type SignInRunBodyProps } from '../sign-in/SignInRunBody'
import { focusInBar, mayMoveFocus } from './focus'

/** How long "Signed in" stands before the account's details replace it. */
export const SIGNED_IN_HOLD_MS = 900

export interface SignInPanelProps extends Omit<SignInRunBodyProps, 'run'> {
  run: SignInRun
  /** "Signed in" has been shown. */
  onDone: (run: SignInRun) => void
}

/** "Sign in again" before anything runs. Its question takes the focus as the
 *  bar opens on it; where the bar came back to it by itself (`comeback`),
 *  only from the bar or from nothing. */
export function SignInAgainPanel({ comeback, ...props }: SignInAgainStepProps & { comeback?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useOnChangeLayout(() => {
    if (comeback && !mayMoveFocus()) return
    box.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])
  return (
    <RightBarSection testId="accounts-sign-in-again">
      <div ref={box}>
        <SignInAgainStep {...props} />
      </div>
    </RightBarSection>
  )
}

export function SignInPanel({ run, onDone, ...press }: SignInPanelProps) {
  const box = useRef<HTMLDivElement>(null)
  // The focus is in here, or was until what had it was taken away.
  const held = useRef(true)
  useEffect(() => {
    const note = (e: Event) => {
      held.current = e.target instanceof Node && !!box.current?.closest('[data-testid="accounts-bar"]')?.contains(e.target)
    }
    document.addEventListener('focusin', note)
    document.addEventListener('pointerdown', note, true)
    return () => {
      document.removeEventListener('focusin', note)
      document.removeEventListener('pointerdown', note, true)
    }
  }, [])

  const opened = useRef(false)
  useOnChangeLayout(() => {
    const first = !opened.current
    opened.current = true
    // From nothing only where the focus was last in the bar: a press elsewhere
    // that leaves nothing focused keeps it there.
    if (!first && (!mayMoveFocus() || (!focusInBar() && !held.current))) return
    box.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [run.state])

  const done = useRef(onDone)
  done.current = onDone
  const latest = useRef(run)
  latest.current = run
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useOnChange(() => {
    if (run.state === 'done') timer.current = setTimeout(() => done.current(latest.current), SIGNED_IN_HOLD_MS)
  }, [run.state])
  // At the bar's going, never at a hide of its page.
  usePageCloseEffect(() => { if (timer.current) clearTimeout(timer.current) })

  return (
    <RightBarSection testId="accounts-sign-in-panel">
      <div ref={box}>
        <SignInRunBody run={run} {...press} />
      </div>
    </RightBarSection>
  )
}
