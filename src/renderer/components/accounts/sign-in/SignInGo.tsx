// A form's one button and, where it cannot go yet, the line that says why:
// who is signing in (with Show), or that an account is to be chosen first.
import React, { useId } from 'react'
import { DialogButton } from '../../ui/Dialog'
import { ShowButton, useSignInLook } from './parts'

export interface SignInGoProps {
  label: string
  /** Why it cannot be pressed now; null: it can. */
  why: string | null
  /** Shows the sign-in that stands in the way, when one does. */
  onShow?: () => void
  /** Off for a reason drawn elsewhere (no way offered). */
  off?: boolean
  onGo: () => void
  testId?: string
}

export function SignInGo({ label, why, onShow, off, onGo, testId = 'sign-in-continue' }: SignInGoProps) {
  const id = useId()
  const look = useSignInLook()
  const stopped = why !== null || off === true
  return (
    <div className="flex items-center gap-3">
      {why !== null && (
        <div className="flex-1 min-w-0 flex items-center gap-2 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>
          <span id={id} className="min-w-0 truncate" title={why} data-testid="sign-in-why">{why}</span>
          {onShow && <ShowButton onClick={onShow} />}
        </div>
      )}
      <DialogButton
        {...look('primary', { className: 'shrink-0 ml-auto', style: stopped ? { opacity: 0.4 } : undefined })}
        aria-disabled={stopped || undefined}
        aria-describedby={why !== null ? id : undefined}
        onClick={() => { if (!stopped) onGo() }}
        testId={testId}
      >
        {label}
      </DialogButton>
    </div>
  )
}
