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
import { CHIP_WORDS, EndMark, HarnessPill, TickMark, ownColour, tabName, type ChipTab } from './SessionChips'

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
      if (!live.current) return drop?.()
      // Being typed (null): nothing to take back, and still not typed twice (#904).
      takeBack.current = drop ?? (() => {})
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
      // The ground of a chip and the session's colour as its thin edge, kept or not (SessionChips.tsx): a row is never lit.
      className="sc-chip overflow-hidden"
      style={{ ['--own' as string]: own, height: 34, padding: '0 5px 0 11px' }}
    >
      <HarnessPill harness={harness} />
      {/* The name, then the machine where it can be read whole: the box is one line that wraps, so a machine that does not fit beside the name
          goes under it and is cut off, never shortened to a letter or two. The name keeps 96 px while it can, then shrinks below it; the parts
          after the box never shrink, so Go to tab stays whole in the widest row (Not told, idle + N background tasks, Tell session, a scroll
          bar, and at an update the kept mark's 16 px and its gap). The row's title (the name first) and label say the name and machine whole. */}
      <span className="flex items-center" style={{ flexWrap: 'wrap', overflow: 'hidden', flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0, height: 18, columnGap: 8 }}>
        <span className="truncate text-xs font-semibold" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0, lineHeight: '18px', color: 'var(--text-primary)' }} data-testid="keep-running-row-name">{name}</span>
        <span className="whitespace-nowrap text-[10.5px]" style={{ flexGrow: 0, flexShrink: 0, flexBasis: 'auto', lineHeight: '18px', color: 'var(--text-secondary)' }} data-testid="keep-running-row-machine">{machine}</span>
      </span>
      {kept && <EndMark state="tick" fade={quiet} role="img" aria-label={CHIP_WORDS.kept} data-testid="keep-running-row-kept" />}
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
