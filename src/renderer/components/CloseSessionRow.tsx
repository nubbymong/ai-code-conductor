/**
 * A session the close would end that works or holds background tasks, as a row (moved out of KeepRunningDialog.tsx with no change on screen,
 * 2.1.3-beta.43, WAIT42 PR 8): its name and machine, its state chip, Tell session and Go to tab.
 */
import React, { useEffect, useRef, useState } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { useCloseTellStore } from '../stores/closeTellStore'
import type { SessionSign } from '../lib/sessionSign'
import { canTell, rowChip } from '../lib/closeRows'
import { CLOSE_TELL_WORDS, RESTART_WORDS } from '../lib/restartControl'
import { submitTell } from '../lib/submitTell'
import { waitingName } from '../lib/commandBroadcast'
import { TOAST_WORDS, waitingFor } from '../lib/tab-toast-words'
import { MACHINE_ACTIONS } from '../../shared/machine-reason-words'
import { tabRunStamp } from './TabToast'
import { harnessName, tabHarness } from '../utils/tabWhere'
import { CHIP_WORDS, HarnessPill, LinkMark, TickMark, ownColour, tabName, type ChipTab } from './SessionChips'

/** A session the close would end that works or holds background tasks: its name and machine, its state chip, and
 *  Tell session and Go to tab. Tell types the closing heads-up into the session and does nothing else. `kept`: Keep
 *  running keeps it (an update's held session, which Close all ends): said in its title and label and drawn as the kept
 *  chip's mark, with no word of its own. `quiet`: Close all is pointed at or has the keyboard, so the mark fades as the
 *  chip's does (0.28 opacity): Close all ends the session. */
export function SessionRow({ tab, machine, kept, quiet, sign, theme, tellRef, autoFocusTell, onGoTo }: {
  tab: ChipTab
  machine: string
  kept: boolean
  quiet: boolean
  sign: SessionSign | undefined
  theme: 'dark' | 'light'
  tellRef?: React.Ref<HTMLButtonElement>
  autoFocusTell: boolean
  onGoTo: () => void
}): React.ReactElement {
  const harness = tabHarness(tab)
  const name = tabName(tab)
  const own = ownColour(tab, theme)
  const chip = rowChip(sign)
  const stamp = useSessionStore((s) => tabRunStamp(s.sessions.find((x) => x.id === tab.id)))
  const told = useCloseTellStore((s) => s.told[tab.id] === stamp)
  /** The row's words after a note that did not go. */
  const [notTold, setNotTold] = useState<string | null>(null)
  // #853: the heads-up waits for a turn to end. A dialog that is cancelled or
  // closes takes it back.
  const [waiting, setWaiting] = useState<string | null>(null)
  const takeBack = useRef<(() => void) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => { live.current = false; if (timer.current) clearTimeout(timer.current); takeBack.current?.(); takeBack.current = null }
  }, [])
  const tell = (): void => {
    // One that waits is not typed again.
    if (takeBack.current) return
    const at = stamp
    void submitTell(tab.id, CLOSE_TELL_WORDS, undefined, (drop) => {
      if (!live.current) return drop()
      takeBack.current = drop
      setNotTold(null)
      setWaiting(waitingFor(waitingName(useSessionStore.getState().sessions, [tab.id])))
    }).then((went) => {
      takeBack.current = null
      if (live.current) setWaiting(null)
      if (went === true) {
        useCloseTellStore.getState().setTold(tab.id, at)
        if (live.current) setNotTold(null)
        return
      }
      if (!live.current) return
      setNotTold(went ? TOAST_WORDS.mayBeSent : RESTART_WORDS.notTold)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => { timer.current = null; if (live.current) setNotTold(null) }, 5000)
    })
  }
  const where = [harnessName(harness), machine, ...(kept ? [CHIP_WORDS.kept] : [])].join(', ')
  return (
    <div
      role="listitem"
      title={name ? `${name}, ${where}` : where}
      aria-label={name ? `${name}, ${where}, ${chip.text}` : `${where}, ${chip.text}`}
      data-testid="keep-running-row"
      data-session-id={tab.id}
      className="relative flex items-center min-w-0 overflow-hidden"
      style={{
        ['--own' as string]: own,
        gap: 8,
        height: 34,
        padding: '0 5px 0 11px',
        borderRadius: 7,
        border: '1px solid color-mix(in srgb, var(--own) 42%, var(--border-strong))',
        background: 'linear-gradient(90deg, var(--own) 0, var(--own) 2.5px, transparent 3.5px) no-repeat, radial-gradient(ellipse 52% 135% at 0% 50%, color-mix(in srgb, var(--own) 23%, transparent) 0%, color-mix(in srgb, var(--own) 10%, transparent) 46%, transparent 100%) no-repeat, color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised))',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.04), 0 6px 12px -8px rgba(0,0,0,.6)',
      }}
    >
      <HarnessPill harness={harness} />
      {/* Round 2 (the check's MINOR 3): the name keeps 96 px while the machine can give way (its shrink weighs 1000
          times the name's), then shrinks below it; the parts after it never shrink, so Go to tab stays whole in the
          widest row (Not told, idle + N background tasks, Tell session, an SSH machine's name, a scroll bar, and at an
          update the kept mark's 16 px and its gap). The row's title (the name first) and label say the name and
          machine whole. */}
      <span className="truncate text-xs font-semibold" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0, lineHeight: '18px', color: 'var(--text-primary)' }} data-testid="keep-running-row-name">{name}</span>
      <span className="truncate text-[10.5px]" style={{ flexGrow: 0, flexShrink: 1000, flexBasis: 'auto', minWidth: 0, maxWidth: 84, color: 'var(--text-secondary)' }} data-testid="keep-running-row-machine">{machine}</span>
      {kept && (
        <span role="img" aria-label={CHIP_WORDS.kept} className="shrink-0 grid place-items-center rounded-full" style={{ width: 16, height: 16, color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 15%, transparent)', opacity: quiet ? 0.28 : 1 }} data-testid="keep-running-row-kept">
          <LinkMark />
        </span>
      )}
      <span className="restart-chip shrink-0" data-kind="state" {...(chip.working ? { 'data-tone': 'working' } : {})} data-testid="keep-running-row-state">{chip.text}</span>
      {waiting && (
        <span className="inline-flex items-center shrink-0 text-[10.5px] font-semibold" style={{ color: 'var(--text-secondary)' }} data-testid="keep-running-row-waiting">{waiting}</span>
      )}
      {!waiting && (told || notTold) && (
        <span
          className="inline-flex items-center shrink-0 text-[10.5px] font-semibold"
          style={{ gap: 3, color: notTold ? 'var(--status-danger)' : 'var(--brand)' }}
          {...(notTold ? { 'data-bad': '' } : {})}
          data-testid="keep-running-row-told"
        >
          {!notTold && <TickMark />}
          {notTold ?? RESTART_WORDS.told}
        </span>
      )}
      {canTell(sign) && (
        <button ref={tellRef} type="button" autoFocus={autoFocusTell} className="restart-btn shrink-0" style={{ height: 24, padding: '0 9px', fontSize: 11.5 }} onClick={tell} data-testid="keep-running-row-tell">
          {told ? RESTART_WORDS.tellAgain : RESTART_WORDS.tell}
        </button>
      )}
      <button type="button" className="kr-btn kr-btn--quiet shrink-0 whitespace-nowrap" style={{ height: 24, minWidth: 0, padding: '0 9px', fontSize: 11.5 }} onClick={onGoTo} data-testid="keep-running-row-goto">
        {MACHINE_ACTIONS.goToTab}
      </button>
    </div>
  )
}
