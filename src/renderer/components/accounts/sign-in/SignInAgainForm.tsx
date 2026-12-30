// "Sign in again": which account is meant, then the way. Neither answer is
// chosen for the user, and no sign-in starts until one is. "A different
// account" opens Name and Colour in place; the sign-in then adds a new account
// and the old one is not touched.
import React, { useId, type ReactNode } from 'react'
import type { ProviderId, SignInMethod } from '../../../../shared/providers'
import { A_DIFFERENT_ACCOUNT, A_DIFFERENT_ACCOUNT_SUB, THE_SAME_ACCOUNT, THE_SAME_ACCOUNT_SUB, WHICH_ACCOUNT, staysAsItIs } from '../words'
import { AccountHead, RadioRows } from './parts'
import { SignInGo } from './SignInGo'
import { SignInWays } from './SignInWays'

export type AgainAnswer = 'same' | 'different'

export interface SignInAgainFormProps {
  providerId: ProviderId
  /** The account asked about: its name and its colour's hex. */
  name: string
  hex: string
  answer: AgainAnswer | null
  onAnswer: (answer: AgainAnswer) => void
  /** The hover of "The same account": what another account would do. */
  sameHint: string
  methods: readonly SignInMethod[]
  method: SignInMethod | null
  onMethod: (method: SignInMethod) => void
  experimental: (method: SignInMethod) => boolean
  recorded: SignInMethod | null
  /** What stands in the list's place when no way is offered. */
  none: string
  /** Name and Colour, when "A different account" is chosen. */
  naming: ReactNode
  /** Why the button cannot go now (another sign-in, or no account chosen). */
  why: string | null
  onShow?: () => void
  goLabel: string
  onGo: () => void
}

const PLUS = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" /></svg>
)

export function SignInAgainForm({ providerId, name, hex, answer, onAnswer, sameHint, methods, method, onMethod, experimental, recorded, none, naming, why, onShow, goLabel, onGo }: SignInAgainFormProps) {
  const headingId = useId()
  return (
    <div className="flex flex-col gap-3" data-testid="sign-in-again-form">
      {answer !== 'different' && <AccountHead providerId={providerId} name={name} />}
      <div className="flex flex-col gap-1.5">
        <h3 id={headingId} tabIndex={-1} data-autofocus="" className="text-[13px] font-semibold focus:outline-none" style={{ color: 'var(--text-primary)' }} data-testid="sign-in-who-title">{WHICH_ACCOUNT}</h3>
        <RadioRows
          labelledBy={headingId}
          group="who"
          chosen={answer}
          onChoose={(k) => onAnswer(k as AgainAnswer)}
          rows={[
            { key: 'same', title: THE_SAME_ACCOUNT, sub: THE_SAME_ACCOUNT_SUB, hover: sameHint, icon: <span className="w-2 h-2 rounded-full" style={{ background: hex }} /> },
            { key: 'different', title: A_DIFFERENT_ACCOUNT, sub: A_DIFFERENT_ACCOUNT_SUB, hover: staysAsItIs(name), icon: PLUS },
          ]}
        />
      </div>
      {answer === 'different' && <div className="flex flex-col gap-2.5" data-testid="sign-in-naming">{naming}</div>}
      <SignInWays
        providerId={providerId}
        methods={methods}
        chosen={method}
        onChoose={onMethod}
        experimental={experimental}
        recorded={answer === 'different' ? null : recorded}
        none={none}
        dimmed={answer === null}
      />
      <SignInGo label={goLabel} why={why} onShow={onShow} off={methods.length === 0 || method === null} onGo={onGo} />
    </div>
  )
}
