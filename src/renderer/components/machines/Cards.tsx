// The Machines page's cards (2.1.3-beta.32, lane L6; the approved mockup
// "Accounts and Machines" v3, canvas 0ea53e5e): This computer full width,
// and each other machine as a tile, two to a row (one under 600 px of list).
// A card opens the right bar on its machine; its accounts count opens the
// bar on its accounts. Another machine's name is renamed in place: a pencil
// on hover, then the field in the name's place (Enter keeps it, Escape puts
// it back, leaving the field keeps it; an empty name returns to the
// machine's own; a name main refuses goes back to the machine's name).
//
// The card light is the mockup's v7 rule: the card the bar is open on is
// lit, the others step back (not one that needs you, or does not answer),
// and a machine that needs a Check wears the low amber gradient and its one
// Check pill in place of its state.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { useOnChange } from '../../stores/paneOcclusionStore'
import { machineIn, useReachStore } from '../../stores/reachStore'
import { REACH_HINT_WORDS, REACH_WORDS, reachChangedHover } from '../../../shared/machine-reach'
import type { MachineKind } from '../../../shared/machine-kinds'
import type { MachineToolStamp } from '../../../shared/machine-tools'
import type { MachineReasonCode } from '../../../shared/machine-reason-words'
import { MACHINE_ACTIONS, MACHINE_STATE_WORDS, MACHINE_WORDS, checkedLine, seenLine } from '../../../shared/machine-reason-words'
import { REMOTE_MACHINE_NAME_MAX, type RemoteMachineView } from '../../../shared/remote-machines'
import { MachineMark } from '../MachineMark'
import { CARD_HOVER_CLASS, CARD_TEXT_EDGE, Fact, Facts, MACHINE_CARD_CLASS, machineCardStyle, stepBackClass } from '../MachineRows'
import { seenText } from '../../utils/machineList'
import { machineLabel } from '../../utils/hostAccounts'
import type { DotTone, RemoteState, RunningRow } from './model'
import { REMOTE_STATE_TONES, REMOTE_STATE_WORDS } from './model'
import { AccountsCount, MOTION, SessionChips, SessionsPill, StateTag, Stamps } from './parts'
import { MACHINES_PAGE_WORDS as W, accountsCountText, sessionsCountText, setUpCountText } from './words'

/** Under this many px of list the other machines stand one to a row (a
 *  card would be under 295 px wide). */
export const ONE_COLUMN_BELOW = 600

/** The list's width for its cards (inside its padding), as it changes
 *  (ResizeObserver's content box); 0 until measured. */
export function useListWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // The first reading in the observer's terms: the box less its padding.
    const cs = getComputedStyle(el)
    setWidth(el.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0))
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (typeof w === 'number') setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

/** A card's open behaviour: a button that opens the bar, by click, Enter or Space. */
function cardHandlers(onOpen: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() }
    },
  }
}

/** The sessions on a card: the pill, then a chip per session. */
function Sessions({ rows, testId, reverse = false }: { rows: readonly RunningRow[]; testId: string; reverse?: boolean }) {
  if (rows.length === 0) return null
  return (
    <span className={`inline-flex items-center gap-2 shrink-0 ${reverse ? 'flex-row-reverse' : ''}`} data-testid={testId}>
      <SessionsPill text={sessionsCountText(rows.length)} title={rows.map((r) => r.name).join(', ')} testId={`${testId}-pill`} />
      <SessionChips rows={rows} testId={`${testId}-chips`} />
    </span>
  )
}

/** How a card's parts step back and come forward. */
const STEP = `opacity ${MOTION}`

export function ThisComputerCard({ name, kind, systemName, arch, tone, word, current, stepBack = false, rows, accounts, tools, toolsFailed, onOpen, onOpenAccounts }: {
  /** The name given to this computer, when one is. */
  name?: string
  kind: MachineKind
  systemName: string
  arch?: string
  tone: DotTone
  word: string
  current: boolean
  /** Another card is open: this one steps back. */
  stepBack?: boolean
  rows: readonly RunningRow[]
  accounts: number
  tools: readonly MachineToolStamp[] | null
  toolsFailed: MachineReasonCode | null
  onOpen: () => void
  onOpenAccounts: () => void
}) {
  return (
    <section aria-label={W.thisComputer} data-testid="machines-this-section">
      <div
        {...cardHandlers(onOpen)}
        aria-current={current}
        aria-label={`${W.thisComputer}, ${word}`}
        className={`${MACHINE_CARD_CLASS} ${CARD_HOVER_CLASS} group/card cursor-pointer focus-ring`}
        style={machineCardStyle(current)}
        data-testid="machines-this-card"
        data-lit={current ? 'true' : 'false'}
        data-step-back={stepBack ? 'true' : 'false'}
      >
        <MachineMark kind={kind} />
        <div className={`${CARD_TEXT_EDGE} min-w-0 ${stepBackClass(stepBack)}`} style={{ transition: STEP }}>
          <div className="flex items-center gap-2 min-h-5">
            <h2 className="m-0 min-w-0 truncate text-[14px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }} data-testid="machines-this-name">{name || W.thisComputer}</h2>
            <StateTag tone={tone} word={word} testId="machines-state" />
            <span className="flex-1" />
            <Sessions rows={rows} testId="machines-this-sessions" reverse />
          </div>
          {name && <p className="m-0 text-[12px] leading-4" style={{ color: 'var(--text-secondary)' }} data-testid="machines-this-is">{W.thisComputer}</p>}
          {systemName && (
            <Facts testId="machines-this-facts">
              <Fact strong testId="machines-system">{systemName}</Fact>
              {arch && <Fact testId="machines-arch">{arch}</Fact>}
            </Facts>
          )}
          <div className="flex items-center gap-3 min-h-6 mt-3">
            <Stamps tools={tools} failed={toolsFailed} pending={MACHINE_WORDS.reading} testId="machines-this-tools" />
            <span className="flex-1" />
            <AccountsCount text={accountsCountText(accounts)} label={`${accountsCountText(accounts)}, ${W.thisComputer}`} onClick={onOpenAccounts} testId="machines-this-accounts" />
          </div>
        </div>
      </div>
    </section>
  )
}

/** A name written in place: the field, with the card's name's size. */
function NameField({ initial, fallback, onDone }: { initial: string; fallback: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  // Once: a hidden page's effects are set up again when it is shown (PageHost),
  // and a name half typed is not selected for the next key to replace.
  useOnChange(() => { ref.current?.focus(); ref.current?.select() }, [])
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <input
      ref={ref}
      value={value}
      maxLength={REMOTE_MACHINE_NAME_MAX}
      aria-label={W.name}
      placeholder={fallback}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') { e.preventDefault(); finish(value.trim()) }
        else if (e.key === 'Escape') { e.preventDefault(); finish(null) }
      }}
      onBlur={() => finish(value.trim())}
      className="w-[200px] max-w-full h-6 -my-0.5 px-[7px] rounded-[6px] border text-[14px] font-medium outline-none focus-ring"
      style={{ borderColor: 'var(--border-strong)', background: 'var(--surface-base)', color: 'var(--text-primary)' }}
      data-testid="remote-machine-name-input"
    />
  )
}

export function RemoteCard({ m, state, current, stepBack = false, rows, accounts, setupCount = 0, oneColumn, now, onOpen, onOpenAccounts, onOpenSetup, onCheck, onRename }: {
  m: RemoteMachineView
  state: RemoteState
  current: boolean
  /** Another card is open: this one steps back. */
  stepBack?: boolean
  rows: readonly RunningRow[]
  accounts: number
  /** How many settings its last Check found missing (MACP41 stage 8); 0 draws nothing. */
  setupCount?: number
  oneColumn: boolean
  now: number
  onOpen: () => void
  onOpenAccounts: () => void
  /** The count opens the bar on its Setup section. */
  onOpenSetup?: () => void
  onCheck: () => void
  /** A new name ('' returns to the machine's own); the card shows it at once,
   *  and the machine's name again if main refuses it (false). */
  onRename: (name: string) => Promise<boolean>
}) {
  const [renaming, setRenaming] = useState(false)
  // The new name shows at once; the next read of the list confirms it.
  const [written, setWritten] = useState<string | null>(null)
  useOnChange(() => { setWritten(null) }, [m.label])
  const name = written ?? machineLabel(m)
  const word = REMOTE_STATE_WORDS[state]
  const seen = m.lastSeen !== undefined ? seenLine(seenText(m.lastSeen, now)) : undefined
  const tools = m.tools?.tools ?? []
  const facts = [m.os, m.arch, m.board].filter((x): x is string => typeof x === 'string' && x.trim() !== '')
  const down = state === 'down'
  const attention = state === 'check'
  const step = stepBackClass(stepBack)
  // 2.1.3-beta.42 (REACH41 PR 6): what main says of this machine's tries: how far the last one got (the row under the state) and
  // whether this computer's address towards it changed (its hover holds both addresses and a possible cause; the words are
  // shared/machine-reach.ts's table).
  // Only a card that reads Unreachable or Checking says it (the page's state follows the owner's view while it lists the machine, so
  // a machine the owner is trying never reads Reachable beside it: machines/model.ts remoteState).
  const reachSaid = useReachStore((s) => machineIn(s.view, m.did))
  const reach = state === 'down' || state === 'checking' ? reachSaid : undefined
  const howWord = reach?.how !== undefined ? REACH_WORDS[reach.how] : null
  const head = (
    <div className={`${CARD_TEXT_EDGE} min-w-0 self-start ${step}`} style={{ ...(oneColumn ? { gridArea: '1 / 1' } : { gridRow: 1 }), transition: STEP }} data-testid="remote-machine-head">
      <div className="flex items-center gap-2 min-h-5 min-w-0">
        <span className="inline-flex items-center gap-0.5 min-w-0 group/name">
          {renaming
            ? <NameField initial={name} fallback={m.hostName ?? m.target} onDone={(n) => {
                setRenaming(false)
                if (n === null || n === name) return
                setWritten(n || m.hostName || null)
                void onRename(n).then((ok) => { if (!ok) setWritten(null) })
              }} />
            : <span className="min-w-0 truncate text-[14px] leading-5 font-medium" style={{ color: down ? 'var(--text-muted)' : 'var(--text-primary)', transition: `color ${MOTION}` }} title={name} data-copy="data" data-testid="remote-machine-name">{name}</span>}
          {!renaming && (
            <button
              type="button"
              aria-label={`${W.rename} ${name}`}
              title={W.rename}
              onClick={(e) => { e.stopPropagation(); setRenaming(true) }}
              onKeyDown={(e) => e.stopPropagation()}
              className="inline-flex items-center justify-center shrink-0 w-4 h-5 -mr-2 rounded focus-ring opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 hover:text-[var(--text-primary)]"
              style={{ color: 'var(--text-muted)', transition: `opacity ${MOTION}` }}
              data-testid="remote-machine-rename"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M8.2 1.8l2 2L4 10l-2.6.6L2 8z" /><path d="M7 3l2 2" />
              </svg>
            </button>
          )}
        </span>
        {attention
          // Needs Check: the one Check pill in the state's place (the mockup's
          // machineState('check')); the card's own name still says the state.
          ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onCheck() }}
                onKeyDown={(e) => e.stopPropagation()}
                aria-label={`${MACHINE_STATE_WORDS.needsCheck}: ${W.checkIt}`}
                title={seen}
                className="inline-flex items-center shrink-0 h-[18px] ml-[2px] px-2 rounded-full text-[10px] leading-none font-bold focus-ring"
                style={{ color: 'var(--surface-chrome)', background: 'var(--status-warning)' }}
                data-testid="remote-machine-check"
              >
                {MACHINE_ACTIONS.check}
              </button>
            )
          : <StateTag tone={REMOTE_STATE_TONES[state]} word={word} title={seen} testId="remote-machine-state" />}
      </div>
      {(howWord || reach?.changed) && (
        <div className="flex items-center gap-2 mt-1 min-w-0 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="machine-reach-row">
          {howWord && <span className="min-w-0 truncate" data-testid="machine-reach-how">{howWord}</span>}
          {reach?.changed && <StateTag tone="amber" word={REACH_HINT_WORDS.changed} title={reachChangedHover(reach.changed)} testId="machine-address-changed" />}
        </div>
      )}
      {facts.length > 0 && (
        <Facts testId="remote-machine-facts">
          {facts.map((f, i) => <Fact key={i} strong={i === 0}>{f}</Fact>)}
        </Facts>
      )}
    </div>
  )
  return (
    <li
      {...cardHandlers(onOpen)}
      aria-current={current}
      aria-label={`${name}, ${word}`}
      className={`${MACHINE_CARD_CLASS} ${CARD_HOVER_CLASS} group/card cursor-pointer focus-ring list-none`}
      style={{
        ...machineCardStyle(current, attention),
        display: 'grid',
        ...(oneColumn
          ? { gridTemplateColumns: 'minmax(0, 1fr) auto', gridTemplateRows: 'auto auto', columnGap: 8 }
          : { gridTemplateRows: 'subgrid', gridRow: 'span 3' }),
        marginBottom: 10,
      }}
      data-testid="remote-machine"
      data-layout={oneColumn ? 'row' : 'tile'}
      data-did={m.did}
      data-state={state}
      data-attention={attention ? 'true' : undefined}
      data-lit={current ? 'true' : 'false'}
      data-step-back={stepBack ? 'true' : 'false'}
    >
      <MachineMark kind={m.kind} dim={down} />
      {head}
      {/* The stamps row only where a tool is there: a tile with none has no
          empty row (This computer's keeps its row while its reading runs). */}
      {(tools.some((t) => t.installed) || (setupCount > 0 && onOpenSetup)) && (
        <div className={`${CARD_TEXT_EDGE} mt-3 min-w-0 self-start ${step}`} style={{ ...(oneColumn ? { gridArea: '2 / 1 / 3 / 3' } : { gridRow: 2 }), transition: STEP }}>
          {/* MACP41 stage 8: what its last Check found missing, one count that opens the bar on its Setup section. */}
          {setupCount > 0 && onOpenSetup && (
            <span className="flex -ml-1.5 mb-1" data-testid="remote-machine-setup-count">
              <AccountsCount text={setUpCountText(setupCount)} label={`${W.setup}: ${setUpCountText(setupCount)}, ${name}`} onClick={onOpenSetup} testId="remote-machine-setup" />
            </span>
          )}
          {tools.some((t) => t.installed) && <Stamps tools={tools} title={m.tools ? checkedLine(seenText(m.tools.at, now)) : undefined} down={down} testId="remote-machine-tools" />}
        </div>
      )}
      {(rows.length > 0 || accounts > 0) && (
        <div
          className={`flex items-center gap-3 min-w-0 self-start ${oneColumn ? '' : `${CARD_TEXT_EDGE} pt-3`} ${step}`}
          style={{ ...(oneColumn ? { gridArea: '1 / 2' } : { gridRow: 3 }), transition: STEP }}
          data-testid="remote-machine-foot"
        >
          <Sessions rows={rows} testId="remote-machine-sessions" reverse={oneColumn} />
          {accounts > 0 && (
            <span className="ml-auto">
              <AccountsCount text={accountsCountText(accounts)} label={`${accountsCountText(accounts)}, ${name}`} onClick={onOpenAccounts} testId="remote-machine-accounts" />
            </span>
          )}
        </div>
      )}
    </li>
  )
}
