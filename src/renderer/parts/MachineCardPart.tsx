/**
 * MachineCardPart - another machine's card on the Machines page, as a picture (2.1.3-beta.45, after an update): its mark, its name, its state, its
 * system and its running sessions; `children` stand under them (the sessions by name, where a page shows the card large).
 *
 * The page's own card class and style, mark, state word, facts, sessions count and chips. RemoteCard reads how the machine is reached and renames it;
 * this part takes the words.
 */
import React from 'react'
import type { MachineKind } from '../../shared/machine-kinds'
import { MachineMark } from '../components/MachineMark'
import { CARD_TEXT_EDGE, Fact, Facts, MACHINE_CARD_CLASS, machineCardStyle } from '../components/MachineRows'
import { SessionChips, SessionsPill, StateTag } from '../components/machines/parts'
import { accountsCountText, sessionsCountText } from '../components/machines/words'
import type { DotTone } from '../components/machines/model'

export interface MachineCardPartProps {
  name: string
  kind: MachineKind
  tone: DotTone
  /** Its state in a word: Reachable. */
  word: string
  facts: readonly string[]
  /** The sessions running there, by name. */
  sessions: readonly string[]
  /** The account its sessions run on: their chips take its colour. */
  account?: { name: string; colour: string }
  /** How many accounts it has: the count at the foot's right, as the card's own link writes it. */
  accounts?: number
  current?: boolean
  children?: React.ReactNode
}

export default function MachineCardPart({ name, kind, tone, word, facts, sessions, account, accounts, current = false, children }: MachineCardPartProps) {
  return (
    <div className={MACHINE_CARD_CLASS} style={machineCardStyle(current)} data-lit={current ? 'true' : 'false'} aria-hidden="true" data-testid="machine-card-part">
      <MachineMark kind={kind} />
      <div className={`${CARD_TEXT_EDGE} min-w-0`}>
        <div className="flex items-center gap-2 min-h-5 min-w-0">
          <span className="min-w-0 truncate text-[14px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }} data-testid="machine-card-part-name">{name}</span>
          <StateTag tone={tone} word={word} />
        </div>
        {facts.length > 0 && <Facts>{facts.map((f, i) => <Fact key={f} strong={i === 0}>{f}</Fact>)}</Facts>}
        {children}
      </div>
      {sessions.length > 0 && (
        <div className={`flex items-center gap-3 min-w-0 ${CARD_TEXT_EDGE} pt-3`}>
          <span className="inline-flex items-center gap-2 shrink-0">
            <SessionsPill text={sessionsCountText(sessions.length)} />
            <SessionChips rows={sessions.map((s) => ({ key: s, name: s, inTab: true, word: '', account }))} />
          </span>
          {accounts !== undefined && (
            <>
              <span className="flex-1" />
              <span className="inline-flex items-center gap-1.5 shrink-0 h-6 -mr-1.5 px-1.5 rounded-[6px] text-[12px] leading-4 whitespace-nowrap tabular-nums" style={{ color: 'var(--text-secondary)' }} data-testid="machine-card-part-accounts">
                <span>{accountsCountText(accounts)}</span>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ color: 'var(--text-muted)' }}><path d="M3.5 1.5L7 5 3.5 8.5" /></svg>
              </span>
            </>
          )}
        </div>
      )}
    </div>
  )
}
