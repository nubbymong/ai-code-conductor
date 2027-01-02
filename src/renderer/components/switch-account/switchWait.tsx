// What a switch of account that waits says it waits for, and its ways out. One
// reading (the switch's own, hooks/useSwitchAccount.ts waitingFor) and one
// line (waitingLine) for the three places that say it: the card's menu, the
// head of the list and the hover of the status line's account.
import React from 'react'
import { useSwitchChoiceStore, type SwitchHold } from '../../hooks/useSwitchAccount'
import { backgroundTasksChip, SWITCH_NOW, SWITCH_WAITING } from '../accounts/words'

/** The menu's way out of a wait, beside Switch now. */
export const CANCEL_SWITCH = 'Cancel switch'

const HOLD_WORDS: Readonly<Record<Exclude<SwitchHold, number>, string>> = {
  turn: 'the current reply',
  question: 'an open question',
  link: 'no connection',
  switch: 'another session\'s switch',
}

/** What is waited for, alone. */
export const switchHoldWords = (hold: SwitchHold): string => (typeof hold === 'number' ? backgroundTasksChip(hold) : HOLD_WORDS[hold])

/** As the three places say it. */
export const waitingWords = (why: string): string => `Waiting: ${why}`

/** The line each place says, whether or not what is waited for is known. */
export const waitingLine = (why: string | null): string => (why ? waitingWords(why) : SWITCH_WAITING)

/** The account a waiting switch goes to, at the end of the menu's Switch now. */
export const goesToWords = (name: string): string => `to ${name}`

/** What the session's waiting switch waits for, in words; null where none is said. */
export function useSwitchWaitsFor(sessionId: string): string | null {
  const hold = useSwitchChoiceStore((s) => s.waitingFor?.[sessionId])
  return hold === undefined ? null : switchHoldWords(hold)
}

/** Whether Switch now ends what is waited for. Another tab's question holds
 *  this one back, and nothing of this tab's is ended by it: the button is then
 *  drawn plain. */
export function useSwitchNowEnds(sessionId: string): boolean {
  return useSwitchChoiceStore((s) => s.waitingFor?.[sessionId] !== 'switch')
}

/** The head of the list while the session's switch waits: what for, and Switch now. */
export function SwitchWaitsHead({ sessionId, onGo }: { sessionId: string; onGo: () => void }) {
  const why = useSwitchWaitsFor(sessionId)
  const ends = useSwitchNowEnds(sessionId)
  return (
    <div className="sw-wait">
      <span data-testid="switch-wait-why">{waitingLine(why)}</span>
      {/* Reached by the list's own keys (the arrows and Home): Tab closes the list. */}
      <button type="button" className={`sw-btn${ends ? ' sw-btn--danger' : ''} sw-wait-go`} data-testid="switch-wait-now" tabIndex={-1} onClick={onGo}>{SWITCH_NOW}</button>
    </div>
  )
}
