// Switch account is one list (2.1.3-beta.44; the approved drawing "Switch
// account" v4). Every door opens this one, at itself: the status line's
// account, the header's, a session card's menu, the notice that a machine is
// not signed in and the notice of a refused start.
//
// It holds every account of the tab's provider in two groups (Not in use, then
// In use), each by its share used, least used first (model.ts, useSwitchList).
// A press on one that is signed in switches the tab to it, through the
// switch's own path (hooks/useSwitchAccount.ts). Where work runs, a question
// is open or a conversation has to be decided on, ONE panel in the same frame
// asks all of it. "Sign in" starts the sign-in the app already has for that
// account and place, and the session goes on to the account by itself once it
// ends signed in; a sign-in cancelled or failed changes nothing.
//
// Opened for a not-signed-in notice, a press answers the notice as its own
// buttons did, and closing it is the notice's Cancel.
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useSessionStore } from '../../stores/sessionStore'
import { useSessionBesidesFigures } from '../../lib/sessionsOn'
import { useHostAccountsStore, type HostNotice } from '../../stores/hostAccountsStore'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { useRestartSession } from '../../hooks/useRestartSession'
import { useReauthAccount } from '../../hooks/useReauthAccount'
import { trackUsage } from '../../stores/tipsStore'
import {
  answerSwitchChoice,
  answerSwitchWork,
  cancelSwitchWait,
  claudeAccountName,
  endSwitchWork,
  switchHelperTabAfterWork,
  useSwitchAccount,
  useSwitchChoiceStore,
  watchSwitchWork,
} from '../../hooks/useSwitchAccount'
import { openHostSignInTab } from '../../utils/hostSignIn'
import { sessionHostAccountId } from '../../utils/hostProviderAccounts'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import { machineReasonText } from '../../../shared/machine-reason-words'
import { PagePortal } from '../ui/PagePortal'
import { ListEdges } from '../sidebar/ListEdges'
import { AccountsDialogs } from '../accounts/AccountsRoute'
import type { AccountsDialog } from '../accounts/useAccountsPageActions'
import {
  backgroundTasksChip, CANCEL, CARRY_CONVERSATION, COL_RESETS_IN, COL_USED_WEEK, NEW_CONVERSATION, noSshConfigFor, NOT_READ,
  QUESTION_OPEN, resetsInSpoken, SHOW_ACCOUNTS_ABOVE, SHOW_ACCOUNTS_BELOW, SIGN_IN, SIGNING_IN, SWITCH_ACCOUNT, SWITCH_NOW,
  SWITCH_TO, SWITCH_WAITING, THIS_SESSION_SPOKEN, usedWeekSpoken, WAIT_FOR_IT, WORK_RUNNING,
} from '../accounts/words'
import { switchGroups, type SwitchRow } from './model'
import { useSwitchList, type SwitchList } from './useSwitchList'
import { GROUP_WORDS, ResetHours, RowDot, RowTick, SharePill, useRowColour } from './SwitchRows'
import { openSwitchMenu, shownList, useSwitchMenuStore, type SwitchOpening } from './switchMenuStore'

/** A press is ignored this long after what is under the pointer changed, so
 *  the second half of a double press takes nothing. */
export const HUSH_MS = 400

/** A row's place in the list: a chevron lies over this much of each edge. */
const EDGE_ROOM = 28

type Shown = SwitchRow['action'] | 'current' | 'waiting'
type Answer = 'cancel' | 'carry' | 'new' | 'wait' | 'now'

/** Whether a switch question of this session's is up. */
function questionFor(sessionId: string): boolean {
  const { work, request } = useSwitchChoiceStore.getState()
  return work?.sessionId === sessionId || request?.sessionId === sessionId
}

/** A sign-in the list started on this computer ended. Signed in as that
 *  account, and nothing newer chosen: the tab goes on to it (HostSignInNotice
 *  runs it, as a sign-in on another machine's). Another account: the sign-in
 *  tab still waits for the right one. */
function goOnAfterSignIn(sessionId: string, createdAt: number, accountId: string, ok: boolean): void {
  const menu = useSwitchMenuStore.getState()
  const mine = menu.signIns[sessionId]
  if (!ok || !mine || mine.accountId !== accountId) return
  menu.forgetSignIn(sessionId)
  if (useSessionStore.getState().getSession(sessionId)?.createdAt !== createdAt) return
  const back = !!mine.tabId && useSessionStore.getState().activeSessionId === mine.tabId
  useHostAccountsStore.getState().queueRun({ sessionId, createdAt, profileId: accountId, mode: 'pick', carry: false, ...(back ? { back: true as const } : {}) })
}

/** A provider's own sign-in dialog the list opened, and the tab that goes on
 *  once it ends signed in. */
interface SignInAgain { sessionId: string; createdAt: number; accountId: string; dialog: AccountsDialog }

/** The window's one place for the list (HostSignInNotice's host): open where
 *  a door asked for it, and for the head notice's tab. */
export function SwitchMenuHost({ notice }: { notice: HostNotice | null }) {
  const open = useSwitchMenuStore((s) => s.open)
  const [again, setAgain] = useState<SignInAgain | null>(null)
  const noticeKey = notice ? `${notice.sessionId}:${notice.kind}:${notice.profileId}` : null
  // A notice is a new question: the list opens for its tab by itself, and
  // goes with a notice answered elsewhere.
  useEffect(() => {
    if (notice) openSwitchMenu(notice.sessionId, 'notice', null, false)
    else if (useSwitchMenuStore.getState().open?.from === 'notice') useSwitchMenuStore.getState().close()
    // The notice is compared by what it asks, not by its object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeKey])
  const closeAgain = (which?: AccountsDialog) => {
    if (!again || (which !== undefined && which !== again.dialog)) return
    setAgain(null)
    const account = useProviderAccountsStore.getState().snapshot?.accounts.find((a) => a.id === again.accountId)
    goOnAfterSignIn(again.sessionId, again.createdAt, again.accountId, account?.lastKnownAuthState === 'signed-in')
    useSwitchMenuStore.getState().forgetSignIn(again.sessionId)
  }
  return (
    <>
      {open && (
        <PagePortal>
          <SwitchMenu
            key={open.seq}
            opening={open}
            notice={notice && notice.sessionId === open.sessionId ? notice : null}
            onSignInAgain={(sessionId, createdAt, accountId) => {
              useSwitchMenuStore.getState().noteSignIn(sessionId, { accountId, tabId: null })
              setAgain({ sessionId, createdAt, accountId, dialog: { kind: 'sign-in-again', accountId } })
            }}
          />
        </PagePortal>
      )}
      {again && <AccountsDialogs dialog={again.dialog} closeDialog={closeAgain} openDialog={(dialog) => setAgain({ ...again, dialog })} />}
    </>
  )
}

/** The element the list stands by: what was pressed, else the tab's own door
 *  drawn now. null: none on screen (the list is then centred). */
function anchorOf(opening: SwitchOpening): HTMLElement | null {
  const a = opening.anchor
  if (a && a.isConnected) return a as HTMLElement
  const { sessionId, from } = opening
  if (from === 'card') return document.querySelector<HTMLElement>(`[data-session-id="${sessionId}"]`)
  const door = (kind: 'strip' | 'head') => Array.from(document.querySelectorAll<HTMLElement>(`[data-switch-door="${kind}-${sessionId}"]`))
    .find((el) => el.getBoundingClientRect().height > 0) ?? null
  return from === 'head' ? door('head') : door('strip') ?? door('head')
}

/** Where the frame stands, and how high its list may be (the drawing's rules):
 *  above the status line's account, under the header's, beside a card. */
function place(frame: HTMLElement, opening: SwitchOpening): void {
  const head = frame.querySelector('.sw-top') ? 37 : 0
  const cap = (room: number) => frame.style.setProperty('--cap', `${Math.max(140, room - head - 2)}px`)
  const fit = (x: number) => `${Math.max(8, Math.min(x, window.innerWidth - frame.offsetWidth - 8))}px`
  frame.style.left = frame.style.top = frame.style.bottom = ''
  const anchor = anchorOf(opening)
  const rect = anchor?.getBoundingClientRect()
  if (!anchor || !rect || (rect.width === 0 && rect.height === 0)) {
    cap(window.innerHeight - 16)
    frame.style.left = fit((window.innerWidth - frame.offsetWidth) / 2)
    frame.style.top = `${Math.max(8, (window.innerHeight - frame.offsetHeight) / 2)}px`
  } else if (opening.from === 'card') {
    cap(window.innerHeight - 16)
    frame.style.left = fit(rect.right + 10)
    frame.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - frame.offsetHeight - 8))}px`
  } else if (anchor.getAttribute('data-switch-door')?.startsWith('head-')) {
    // The pane's foot: above the tab's status line where one shows.
    const foot = document.querySelector(`[data-switch-door="strip-${opening.sessionId}"]`)?.getBoundingClientRect()
    cap((foot && foot.height > 0 ? foot.top : window.innerHeight) - 10 - rect.bottom - 6)
    frame.style.left = fit(rect.left)
    frame.style.top = `${rect.bottom + 6}px`
  } else {
    // The pane's top: under the tab's header where one shows.
    const header = Array.from(document.querySelectorAll('[data-testid="session-header"]'))
      .map((el) => el.getBoundingClientRect()).find((r) => r.height > 0)
    cap(rect.top - 6 - (header?.bottom ?? 0) - 10)
    frame.style.left = fit(rect.left)
    frame.style.bottom = `${window.innerHeight - rect.top + 6}px`
  }
}

/** Focus a row, clear of the chevrons over the list's edges. */
function focusRow(box: HTMLElement, row: HTMLElement): void {
  row.focus({ preventScroll: true })
  const rows = box.querySelectorAll('.sw-row')
  if (row === rows[0]) box.scrollTop = 0
  else if (row === rows[rows.length - 1]) box.scrollTop = box.scrollHeight
  else {
    const a = box.getBoundingClientRect()
    const b = row.getBoundingClientRect()
    if (b.top < a.top + EDGE_ROOM) box.scrollTop -= a.top + EDGE_ROOM - b.top
    else if (b.bottom > a.bottom - EDGE_ROOM) box.scrollTop += b.bottom - (a.bottom - EDGE_ROOM)
  }
}

const reasonOfRow = (row: SwitchRow): string => row.reason || (row.used === null && row.usedTitle !== NOT_READ ? row.usedTitle : '')

function SwitchMenu({ opening, notice, onSignInAgain }: {
  opening: SwitchOpening
  notice: HostNotice | null
  onSignInAgain: (sessionId: string, createdAt: number, accountId: string) => void
}) {
  const { sessionId, from } = opening
  const session = useSessionBesidesFigures((sessions) => sessions.find((x) => x.id === sessionId)) ?? null
  const list = useSwitchList(session, notice?.did)
  const switchAccount = useSwitchAccount(session)
  const { restart } = useRestartSession(session, false)
  const reauth = useReauthAccount()
  const colourOf = useRowColour()
  const work = useSwitchChoiceStore((s) => (s.work?.sessionId === sessionId ? s.work : null))
  const request = useSwitchChoiceStore((s) => (s.request?.sessionId === sessionId ? s.request : null))
  const waits = useSwitchChoiceStore((s) => !!s.waiting[sessionId])
  const waitingTo = useSwitchChoiceStore((s) => (s.waiting[sessionId] ? s.waitingTo[sessionId] : undefined))
  const onScreen = useSurfaceOnScreen()
  useMenuOccludesNativePanes(true)

  const frame = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // The account a press here chose.
  const [picked, setPicked] = useState<string | null>(null)
  const [when, setWhen] = useState<'wait' | 'now'>('wait')
  const [problem, setProblem] = useState<{ text: string; title: string } | null>(null)
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null)

  // The one panel: about running work once it is known whether the
  // conversation is asked about too, else about the conversation alone.
  const asking = work && work.talk !== undefined ? 'work' : request ? 'talk' : null
  const busy = asking === 'work' && !work!.ended
  const talk = asking === 'talk' || work?.talk === true

  const rows: SwitchRow[] = !list ? [] : notice
    // The notice's own account keeps its Sign in while another sign-in tab of
    // it runs there: the tab waits for the one this press starts.
    ? list.rows.map((r) => (r.id === notice.profileId && r.action === 'signing-in' ? { ...r, action: 'sign-in' as const } : r))
    : list.rows
  // The tab's own account takes no press, unless it has to be signed in again.
  const stateOf = (r: SwitchRow): Shown => {
    if (waitingTo !== undefined && r.id === waitingTo) return 'waiting'
    return r.current && r.action !== 'sign-in' && r.action !== 'signing-in' ? 'current' : r.action
  }

  // Presses are ignored for a moment after what is under the pointer changes.
  const quiet = useRef(0)
  const shape = asking ? `ask|${busy}|${talk}` : `list|${rows.map((r) => `${r.id}:${stateOf(r)}`).join(',')}`
  useLayoutEffect(() => { quiet.current = Date.now() + HUSH_MS }, [shape])
  const hushed = () => Date.now() < quiet.current

  // What had the focus as the list opened: where it goes back with no door on
  // screen (a notice's list).
  const [before] = useState(() => document.activeElement as HTMLElement | null)
  const close = useCallback((back: boolean) => {
    const to = back ? anchorOf(opening) ?? (before?.isConnected ? before : null) : null
    useSwitchMenuStore.getState().close()
    to?.focus({ preventScroll: true })
  }, [opening, before])

  // Closing without an answer: a question left standing is cancelled, and a
  // notice is answered with its Cancel (nothing starts, the tab stays).
  const dismiss = (back: boolean) => {
    const q = useSwitchChoiceStore.getState()
    if (q.work?.sessionId === sessionId) answerSwitchWork('cancel')
    else if (q.request?.sessionId === sessionId) answerSwitchChoice('cancel')
    if (notice) {
      const host = useHostAccountsStore.getState()
      host.dropWaits(sessionId)
      host.closeNotice(sessionId)
    }
    close(back)
  }
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss
  useEffect(() => {
    const mine = () => dismissRef.current(true)
    shownList.close = mine
    return () => { if (shownList.close === mine) shownList.close = null }
  }, [])

  // The machine's card (its saved SSH config is found from it).
  useEffect(() => { void useHostAccountsStore.getState().load() }, [])
  // A tab closed meanwhile: nothing to ask about.
  useEffect(() => { if (!session) close(false) })
  // The tab is on the account a press chose, or that switch now waits for its
  // work to end: the list has done its part.
  const onAccount = session ? sessionHostAccountId(session) : undefined
  useEffect(() => {
    if (picked && !questionFor(sessionId) && (onAccount === picked || waits)) close(true)
  }, [picked, onAccount, waits, sessionId, close, asking])

  // The work ended while the panel asked about it.
  useEffect(() => {
    if (!work || work.ended || work.talk === undefined) return
    return watchSwitchWork(sessionId, () => {
      endSwitchWork(sessionId)
      if (!questionFor(sessionId)) close(true)
    })
  }, [work, sessionId, close])

  // ---- focus ----
  const took = useRef(false)
  const backTo = useRef<string | null>(null)
  useEffect(() => {
    const el = frame.current
    if (!el) return
    if (asking) {
      const at = document.activeElement
      if (!(at instanceof HTMLButtonElement && el.querySelector('.sw-ask')?.contains(at))) {
        el.querySelector<HTMLElement>(talk ? '[data-answer="carry"]' : '[data-answer="wait"]')?.focus({ preventScroll: true })
      }
      return
    }
    const scroll = box.current
    if (!scroll) return
    if (backTo.current) {
      const row = scroll.querySelector<HTMLElement>(`[data-row="${backTo.current}"]`)
      backTo.current = null
      if (row) focusRow(scroll, row)
      return
    }
    if (took.current) return
    // Opened by a key: the first account that can be chosen has the focus
    // once the reads have answered and the rows hold still (the list itself
    // has it until then, unless the keys moved it). For a notice: the first
    // account a press switches to, and never a Sign in (Enter alone would
    // start one). Opened by a press: the list itself, so its keys reach it.
    const first = opening.keys || from === 'notice'
    if (first && list?.settled) {
      const row = scroll.querySelector<HTMLElement>(from === 'notice'
        ? '.sw-row[data-action="switch"], .sw-row[data-action="open"]'
        : '.sw-row:not([aria-disabled="true"]):not([aria-current="true"])')
      took.current = true
      if (row && (document.activeElement === el || !el.contains(document.activeElement))) focusRow(scroll, row)
      else if (!el.contains(document.activeElement)) el.focus({ preventScroll: true })
    } else if (!el.contains(document.activeElement)) {
      if (!first) took.current = true
      el.focus({ preventScroll: true })
    }
  })

  // ---- place ----
  useLayoutEffect(() => { if (frame.current) place(frame.current, opening) })
  useEffect(() => {
    const again = () => { if (frame.current) place(frame.current, opening) }
    window.addEventListener('resize', again)
    return () => window.removeEventListener('resize', again)
  }, [opening])

  // ---- a press outside ----
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = frame.current
      const target = e.target as Element | null
      if (!el || !target || el.contains(target) || hushed()) return
      // Its own door closes it by the door's press.
      if (from !== 'card' && target.closest?.('[data-switch-door]')?.getAttribute('data-switch-door') === `${from}-${sessionId}`) return
      dismissRef.current(false)
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [from, sessionId])

  // ---- a choice ----
  const signIn = (row: SwitchRow) => {
    if (!session || !list) return
    const createdAt = session.createdAt
    if (!list.remote) {
      if (row.source === 'registry') {
        onSignInAgain(sessionId, createdAt, row.id)
        close(false)
        return
      }
      // As the Accounts page's card does: the line's reason travels with the
      // sign-in tab, so its banner names the account to choose (#444); once
      // it lands, the list reads the account again and the tab goes on.
      const tabId = reauth({ id: row.id, name: row.name }, (other) => { list.signedIn(row.id); goOnAfterSignIn(sessionId, createdAt, row.id, other !== true) }, row.signInProblem ?? undefined)
      useSwitchMenuStore.getState().noteSignIn(sessionId, { accountId: row.id, tabId })
      close(false)
      return
    }
    const machine = useHostAccountsStore.getState().machines.find((m) => m.did === list.did)
    // The machine has gone from the Machines list since this opened: its own
    // short line (D57's code), not a missing SSH config.
    if (!machine) { const gone = machineReasonText('machine-not-listed'); setProblem({ text: gone, title: gone }); return }
    const r = openHostSignInTab(machine, row.id, list.providerId)
    // Its one refusal: no saved SSH config reaches the machine (the code's
    // short line; the whole reason is its hover).
    if (!r.ok) { setProblem({ text: noSshConfigFor(list.machineName), title: r.why }); return }
    const own = notice && row.id === notice.profileId ? notice : null
    const host = useHostAccountsStore.getState()
    host.waitForSignIn({
      sessionId,
      createdAt,
      signInTabId: r.sessionId,
      did: machine.did,
      profileId: row.id,
      // The notice's own account: the tab goes on as the notice was asked.
      mode: own ? (own.kind === 'launch' ? 'restart' : 'switch') : 'pick',
      carry: own?.carry === true,
      ...(own?.newConversation === true ? { newConversation: true } : {}),
    })
    useSwitchMenuStore.getState().noteSignIn(sessionId, { accountId: row.id, tabId: r.sessionId })
    if (notice) host.closeNotice(sessionId)
    close(false)
  }

  const pick = (row: SwitchRow) => {
    if (!session) return
    const state = stateOf(row)
    if (state === 'current' || state === 'none' || state === 'signing-in') return
    if (state === 'waiting') { cancelSwitchWait(sessionId); return }
    setProblem(null)
    // A new choice takes the place of the one before it, waiting or signing in.
    useSwitchMenuStore.getState().forgetSignIn(sessionId)
    useHostAccountsStore.getState().dropWaits(sessionId)
    if (state === 'sign-in') { cancelSwitchWait(sessionId); signIn(row); return }
    // The tips know the user has switched from here.
    trackUsage('accounts.switch-session-account')
    setWhen('wait')
    setPicked(row.id)
    if (notice) {
      // The notice's other account: its question was answered already. What
      // follows is the tab's own list.
      useHostAccountsStore.getState().closeNotice(sessionId)
      useSwitchMenuStore.setState((s) => (s.open ? { open: { ...s.open, from: 'strip', anchor: null } } : s))
      switchHelperTabAfterWork(session, row.id, restart, notice.newConversation === true ? { carry: false, newConversation: true } : { carry: notice.carry === true })
      return
    }
    switchAccount(session.id, row.id)
  }

  const answer = (a: Answer) => {
    if (a === 'cancel') {
      if (work) answerSwitchWork('cancel')
      else answerSwitchChoice('cancel')
      // Asked after a press here: back to the list, on that row. Else the
      // question was the tab's own: it closes.
      if (picked) { backTo.current = picked; setPicked(null) } else close(true)
      return
    }
    if (work) {
      if (a === 'wait' || a === 'now') answerSwitchWork(a)
      else answerSwitchWork(work.ended ? 'now' : when, a === 'carry')
    } else answerSwitchChoice(a === 'carry' ? 'carry' : 'new')
    if (!questionFor(sessionId)) close(true)
  }

  // ---- keys ----
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const el = frame.current
    const target = e.target as Node
    // Keys made in the list, or with the focus nowhere (a row that went).
    if (!el || (!el.contains(target) && target !== document.body && (e.target as unknown) !== document)) return
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const take = () => { e.preventDefault(); e.stopPropagation() }
    if (asking) {
      if (e.key === 'Escape') { take(); answer('cancel'); return }
      const stops = Array.from(el.querySelectorAll<HTMLElement>('.sw-ask button'))
      const i = stops.indexOf(document.activeElement as HTMLElement)
      const on = e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)
      const back = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)
      if (!stops.length || (!on && !back)) return
      take()
      stops[on ? (i + 1) % stops.length : i <= 0 ? stops.length - 1 : i - 1].focus()
      return
    }
    if (e.key === 'Escape' || e.key === 'Tab') { take(); dismiss(true); return }
    const scroll = box.current
    if (!scroll) return
    const all = Array.from(scroll.querySelectorAll<HTMLElement>('.sw-row'))
    if (!all.length) return
    const i = all.indexOf(document.activeElement as HTMLElement)
    let to: number | null = null
    if (e.key === 'ArrowDown') to = (i + 1) % all.length
    else if (e.key === 'ArrowUp') to = i <= 0 ? all.length - 1 : i - 1
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = all.length - 1
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      // A first letter: the next account whose name starts with it.
      const k = e.key.toLowerCase()
      for (let n = 1; n <= all.length; n++) {
        const j = (i + n + all.length) % all.length
        if ((all[j].querySelector('.sw-n')?.textContent ?? '').toLowerCase().startsWith(k)) { to = j; break }
      }
    }
    if (to === null) return
    take()
    focusRow(scroll, all[to])
  }
  useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => keys.current(e)
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onScreen])

  if (!session || !list) return null

  const showTip = (row: SwitchRow, el: HTMLElement) => {
    const text = reasonOfRow(row)
    const f = frame.current?.getBoundingClientRect()
    if (!text || !f) { setTip(null); return }
    const right = f.right + 8
    setTip({ text, top: el.getBoundingClientRect().top + 4, left: right + 280 > window.innerWidth ? Math.max(8, f.left - 288) : right })
  }

  return (
    <>
      <div
        ref={frame}
        className="sw"
        tabIndex={-1}
        // A picker with a question of its own, not one of the app's menus:
        // those are the one menu part's (ui/ItemMenu).
        role="dialog"
        aria-label={SWITCH_ACCOUNT}
        data-testid="switch-list"
        data-from={from}
        data-ux-id="switch-list"
        onClickCapture={(e) => { if (hushed()) { e.preventDefault(); e.stopPropagation() } }}
        onMouseDownCapture={(e) => { if (hushed()) e.preventDefault() }}
        onContextMenu={(e) => e.preventDefault()}
        onMouseLeave={() => setTip(null)}
      >
        {list.remote && (
          <div className="sw-top" data-testid="switch-list-machine" title={list.machineName}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" />
            </svg>
            <span>{list.machineName}</span>
          </div>
        )}
        {asking ? (
          <AskPanel
            list={list}
            rows={rows}
            toId={work ? work.toId : request!.toId}
            toName={request?.toName}
            colourOf={colourOf}
            busy={busy}
            talk={talk}
            questionOnly={work?.questionOnly === true}
            background={work?.background ?? 0}
            when={when}
            onWhen={setWhen}
            onAnswer={answer}
          />
        ) : (
          <div className="sw-body ledges">
            <div ref={box} className="sw-scroll" role="group" aria-label={SWITCH_ACCOUNT} data-testid="switch-list-rows" onScroll={() => setTip(null)}>
              <Rows rows={rows} stateOf={stateOf} colourOf={colourOf} onPick={pick} onTip={showTip} />
            </div>
            <ListEdges listRef={box} card=".sw-row" names={{ above: SHOW_ACCOUNTS_ABOVE, below: SHOW_ACCOUNTS_BELOW }} />
          </div>
        )}
        {problem && <div className="sw-problem" role="alert" title={problem.title} data-testid="switch-list-problem">{problem.text}</div>}
      </div>
      {tip && !asking && <div className="sw-tip" role="tooltip" style={{ top: tip.top, left: tip.left }} data-testid="switch-row-reason">{tip.text}</div>}
    </>
  )
}

/** The two groups and their rows, the column heads over the first. */
function Rows({ rows, stateOf, colourOf, onPick, onTip }: {
  rows: SwitchRow[]
  stateOf: (row: SwitchRow) => Shown
  colourOf: (row: SwitchRow) => string
  onPick: (row: SwitchRow) => void
  onTip: (row: SwitchRow, el: HTMLElement) => void
}) {
  // Two accounts of one name are told apart by their address.
  const seen = new Map<string, number>()
  for (const r of rows) seen.set(r.name, (seen.get(r.name) ?? 0) + 1)
  return (
    <>
      {switchGroups(rows, false).map((g, gi) => (
        <React.Fragment key={g.id}>
          {gi > 0 && <div className="sw-sep" role="separator" />}
          <div role="group" aria-labelledby={`switch-group-${g.id}`} data-testid={`switch-account-group-${g.id}`}>
            <div className="sw-gh">
              <span className="sw-gh-n" id={`switch-group-${g.id}`}>{GROUP_WORDS[g.id]}</span>
              {gi === 0 && <><span className="sw-col" aria-hidden="true">{COL_USED_WEEK}</span><span className="sw-col" aria-hidden="true">{COL_RESETS_IN}</span></>}
            </div>
            {g.rows.map((row) => (
              <Row key={row.key} row={row} state={stateOf(row)} address={(seen.get(row.name) ?? 0) > 1 ? row.address : ''} colour={colourOf(row)} onPick={onPick} onTip={onTip} />
            ))}
          </div>
        </React.Fragment>
      ))}
    </>
  )
}

function Row({ row, state, address, colour, onPick, onTip }: {
  row: SwitchRow
  state: Shown
  address: string
  colour: string
  onPick: (row: SwitchRow) => void
  onTip: (row: SwitchRow, el: HTMLElement) => void
}) {
  const id = `switch-row-${row.id}`
  const why = reasonOfRow(row)
  const inert = state === 'current' || state === 'none' || state === 'signing-in'
  const own = row.current
  const word = state === 'sign-in' ? SIGN_IN : state === 'signing-in' ? SIGNING_IN : state === 'waiting' ? CANCEL : null
  const figures = why ? { ...row, usedTitle: '', hoursTitle: '' } : row
  const spoken = [
    row.name, address, row.role,
    row.used === null ? '' : usedWeekSpoken(row.used),
    row.hours === null ? '' : resetsInSpoken(row.hours),
    own ? THIS_SESSION_SPOKEN : '',
    state === 'waiting' ? `${SWITCH_WAITING}, ${CANCEL}` : word,
    why,
  ].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      tabIndex={-1}
      className="sw-row"
      data-testid={`switch-row-${row.id}`}
      data-row={row.id}
      data-action={state}
      aria-label={spoken}
      aria-current={own ? 'true' : undefined}
      aria-disabled={inert ? 'true' : undefined}
      onClick={() => onPick(row)}
      onMouseOver={(e) => onTip(row, e.currentTarget)}
      onFocus={(e) => onTip(row, e.currentTarget)}
    >
      <span className="sw-mark"><RowTick on={own} to={state === 'waiting'} colour={colour} big /></span>
      <RowDot colour={colour} big />
      <span className="sw-name">
        <span className="sw-n" data-testid="switch-row-name">{row.name}</span>
        {address && <span className="sw-addr" title={address} data-testid="switch-row-address">{address}</span>}
        {row.role && <span className="sw-role" data-testid="switch-row-role">{row.role}</span>}
      </span>
      {word
        ? <span className="sw-act" data-do={state === 'signing-in' ? undefined : ''} data-state={state} data-testid={`${id}-action`}>{word}</span>
        : <span />}
      <SharePill row={figures} testId={`${id}-week`} big />
      <ResetHours row={figures} testId={`${id}-reset`} />
    </button>
  )
}

/** The one question, in the list's own frame: which account, what is still
 *  running, when, and the conversation. Only the parts with something to ask
 *  are drawn. */
function AskPanel({ list, rows, toId, toName, colourOf, busy, talk, questionOnly, background, when, onWhen, onAnswer }: {
  list: SwitchList
  rows: SwitchRow[]
  toId: string | undefined
  toName: string | undefined
  colourOf: (row: SwitchRow) => string
  busy: boolean
  talk: boolean
  questionOnly: boolean
  background: number
  when: 'wait' | 'now'
  onWhen: (when: 'wait' | 'now') => void
  onAnswer: (a: Answer) => void
}) {
  const titleId = useId()
  const whyId = useId()
  const to = rows.find((r) => r.id === toId)
  const name = to?.name ?? toName ?? claudeAccountName(toId)
  const address = to && rows.filter((r) => r.name === to.name).length > 1 ? to.address : ''
  const button = (a: Answer, word: string, look = '') => (
    <button type="button" className={`sw-btn${look}`} data-answer={a} data-testid={`switch-ask-${a}`} onClick={() => onAnswer(a)}>{word}</button>
  )
  const segment = (value: 'wait' | 'now', word: string) => (
    <button type="button" className="sw-seg" role="radio" aria-checked={when === value} data-when={value} data-testid={`switch-when-${value}`} onClick={() => onWhen(value)}>
      <RowTick on={when === value} colour="var(--text-primary)" />
      <span>{word}</span>
    </button>
  )
  return (
    <div className="sw-ask" role="alertdialog" aria-labelledby={titleId} aria-describedby={busy ? whyId : undefined} data-testid="switch-ask" data-machine={list.machineName}>
      <h2 className="sw-ask-t" id={titleId} data-testid="switch-ask-title">
        <span>{SWITCH_TO}</span>{' '}
        {to && <RowDot colour={colourOf(to)} big testId="switch-ask-dot" />}
        <span className="sw-n" title={address || name} data-testid="switch-to-name">{name}</span>
        {address && <span className="sw-addr" title={address} data-testid="switch-to-address">{address}</span>}
        <span>?</span>
      </h2>
      {busy && (
        <div className="sw-ask-work" data-testid="switch-ask-work">
          <span className="sw-ask-why" id={whyId} data-testid="switch-ask-work-line">{questionOnly ? QUESTION_OPEN : WORK_RUNNING}</span>
          {background > 0 && <span className="sw-chip" data-testid="switch-ask-work-tasks">{backgroundTasksChip(background)}</span>}
          {talk && (
            <span className="sw-when" role="radiogroup" aria-labelledby={whyId} data-testid="switch-when">
              {segment('wait', WAIT_FOR_IT)}
              {segment('now', SWITCH_NOW)}
            </span>
          )}
        </div>
      )}
      <div className="sw-btns">
        {button('cancel', CANCEL)}
        {talk
          ? <>{button('new', NEW_CONVERSATION)}{button('carry', CARRY_CONVERSATION, ' sw-btn--go')}</>
          : <>{button('wait', WAIT_FOR_IT)}{button('now', SWITCH_NOW, ' sw-btn--danger')}</>}
      </div>
    </div>
  )
}
