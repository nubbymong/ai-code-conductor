// What an account's card says of its sign-in under way: the card of an account
// being added and the card of one being signed in again. Both read the run the
// bar reads, so the card and the bar never say two things.
import React from 'react'
import type { SignInRun } from '../../../stores/signInRunStore'
import { WaitEdge, WAIT_LATE_USER_MS } from '../../ui/Waiting'
import { MUTED } from '../usage-parts'
import { CARD_SIGNING_IN, CARD_WAITING_KEY, STOPPING_WORD } from '../words'

export type CardSigningState = 'signing-in' | 'stopping' | 'key'

export const SIGNING_WORDS: Readonly<Record<CardSigningState, string>> = {
  'signing-in': CARD_SIGNING_IN,
  stopping: STOPPING_WORD,
  key: CARD_WAITING_KEY,
}

/** The sign-in under way, as a card says it: what the run that holds the
 *  account says, or, with no run here, main's own flag. Null: none is under way. */
export function cardSigningState(run: Pick<SignInRun, 'state'> | undefined, signingIn: boolean): CardSigningState | null {
  switch (run?.state) {
    case 'stopping': return 'stopping'
    case 'key': return 'key'
    case 'starting':
    case 'waiting':
    case 'checking':
    case 'moving': return 'signing-in'
    case 'failed':
    case 'named': return null
    default: return signingIn ? 'signing-in' : null
  }
}

export function CardSigning({ state }: { state: CardSigningState }) {
  const word = SIGNING_WORDS[state]
  if (state === 'key') return <span className="text-[11px] leading-4 whitespace-nowrap" style={{ color: MUTED }}>{word}</span>
  // The waiting part draws the word and the line under it.
  return (
    <span className="relative whitespace-nowrap text-[11px] leading-4 pb-0.5">
      <WaitEdge word={word} appearAfterMs={0} lateAfterMs={WAIT_LATE_USER_MS} testId="accounts-card-wait" />
    </span>
  )
}
