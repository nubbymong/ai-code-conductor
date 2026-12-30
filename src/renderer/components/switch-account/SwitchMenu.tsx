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
  endTabSwitch,
  goWaitingSwitch,
  switchHelperTabAfterWork,
  useSwitchAccount,
  useSwitchChoiceStore,
  watchSwitchWork,
} from '../../hooks/useSwitchAccount'
import { SwitchWaitsHead } from './switchWait'
import { openHostSignInTab } from '../../utils/hostSignIn'
import { sessionHostAccountId } from '../../utils/hostProviderAccounts'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import { machineReasonText } from '../../../shared/machine-reason-words'
import { PagePortal } from '../ui/PagePortal'
import { takePressOutside } from '../ui/ItemMenu'
import { ListEdges } from '../sidebar/ListEdges'
import { AccountsDialogs, type AccountsDialog } from '../accounts/AccountsRoute'
import {
  backgroundTasksChip, CANCEL, CARRY_CONVERSATION, COL_RESETS_IN, COL_USED_WEEK, NEW_CONVERSATION, noSshConfigFor, NOT_READ,
  QUESTION_OPEN, resetsInSpoken, SHOW_ACCOUNTS_ABOVE, SHOW_ACCOUNTS_BELOW, SIGN_IN, SIGNING_IN, SWITCH_ACCOUNT, SWITCH_NOW,
  SWITCH_TO, SWITCH_WAITING, THIS_SESSION_SPOKEN, usedWeekSpoken, WAIT_FOR_IT, WORK_RUNNING,
} from '../accounts/words'
import { switchGroups, type SwitchGroup, type SwitchRow } from './model'
import { useSwitchList, type SwitchList } from './useSwitchList'
import { GROUP_WORDS, ResetHours, RowDot, RowTick, SharePill, useRowColour } from './SwitchRows'
import { HUSH_MS, hushPresses, openSwitchMenu, shownList, useSwitchMenuStore, type SwitchOpening } from './switchMenuStore'
import { useNextAccountId } from './useSwitchNext'

/** A row's place in the list: a chevron lies over this much of each edge. */
const EDGE_ROOM = 28

type Shown = SwitchRow['action'] | 'current' | 'waiting'
type Answer = 'cancel' | 'carry' | 'new' | 'wait' | 'now'

/** Whether a switch question of this session's is up. */
function questionFor(sessionId: string): boolean {
  const { work, request } = useSwitchChoiceStore.getState()
  return work?.sessionId === sessionId || request?.sessionId === sessionId
}

/** The window's one place for the list (HostSignInNotice's host): open where
 *  a door asked for it, and for the head notice's tab. `behind`: the Adopt
 *  question or a message; the list steps aside while it shows, and both wait
 *  while a sign-in dialog the list opened is up. */
export function SwitchMenuHost({ notice, behind }: { notice: HostNotice | null; behind?: React.ReactNode }) {
  const open = useSwitchMenuStore((s) => s.open)
  // A provider's own "Sign in again" dialog, which the list opened.
  const [again, setAgain] = useState<AccountsDialog | null>(null)
  const noticeKey = notice ? `${notice.sessionId}:${notice.kind}:${notice.profileId}` : null
  // A notice is a new question: the list opens for its tab by itself, and
  // goes with a notice answered elsewhere.
  useEffect(() => {
    if (notice) openSwitchMenu(notice.sessionId, 'notice', null, false)
    else if (useSwitchMenuStore.getState().open?.from === 'notice') useSwitchMenuStore.getState().close()
    // The notice is compared by what it asks, not by its object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeKey])
  // The dialog says how its sign-in ended, and only that decides what the
  // waiting tab does (HostSignInNotice runs it).
  const ended = (dialog: AccountsDialog | null | undefined, signedIn: boolean) => {
    if (dialog?.kind === 'sign-in-again') useHostAccountsStore.getState().signInEnded(undefined, '', dialog.accountId, signedIn)
  }
  // The dialog going away any other way gives its sign-in up at once: this
  // host leaving the screen, or its account gone (it then draws nothing).
  const gone = useProviderAccountsStore((s) => again?.kind === 'sign-in-again' && !s.snapshot?.accounts.some((a) => a.id === again.accountId))
  useEffect(() => { if (gone) { ended(again, false); setAgain(null) } }, [gone])
  const left = useRef(again)
  left.current = again
  useEffect(() => () => ended(left.current, false), [])
  return (
    <>
      {open && !behind && !again && (
        <PagePortal>
          <SwitchMenu
            key={open.seq}
            opening={open}
            notice={notice && notice.sessionId === open.sessionId ? notice : null}
            onSignInAgain={(accountId) => setAgain({ kind: 'sign-in-again', accountId })}
          />
        </PagePortal>
      )}
      {again ? (
        <AccountsDialogs
          dialog={again}
          onOtherAccount={(which) => ended(which, false)}
          closeDialog={(which, signedIn) => {
            ended(which, signedIn === true)
            setAgain((cur) => (which === undefined || cur === which ? null : cur))
          }}
        />
      ) : behind}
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
  const head = (frame.querySelector('.sw-top') ? 37 : 0) + (frame.querySelector('.sw-wait') ? 40 : 0)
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
  // The head's button stands outside what scrolls.
  if (!box.contains(row)) return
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
  onSignInAgain: (accountId: string) => void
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
  // The account a switch that waits goes to, and the one the session goes to
  // next (that one, or a sign-in's: its row has the arrow).
  const waitingTo = useSwitchChoiceStore((s) => s.waiting[sessionId])
  const waits = waitingTo !== undefined
  const next = useNextAccountId(sessionId)
  const onScreen = useSurfaceOnScreen()
  useMenuOccludesNativePanes(true)

  const frame = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // The account a press here chose.
  const [picked, setPicked] = useState<string | null>(null)
  const [chosen, setChosen] = useState<'wait' | 'now' | null>(null)
  // Until one is pressed: after the account ran out, at once.
  const when = chosen ?? (work?.ranOut ? 'now' : 'wait')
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

  // Presses are ignored for a moment after what is under the pointer changes:
  // the rows in the order and states they are drawn in, or the panel's account
  // and parts.
  const quiet = useRef(0)
  const groups = switchGroups(rows)
  // Two accounts of one name are told apart by their address (the sign-in tab's name too).
  const addressOf = (r: SwitchRow): string => (rows.filter((x) => x.name === r.name).length > 1 ? r.address : '')
  const shape = asking
    ? `ask|${work ? work.toId : request!.toId}|${busy}|${talk}|${work?.questionOnly === true}|${(work?.background ?? 0) > 0}|${work?.ranOut === true}`
    : `list|${problem?.text ?? ''}|${groups.map((g) => `${g.id}=${g.rows.map((r) => `${r.id}:${stateOf(r)}`)}`)}`
  useLayoutEffect(() => { quiet.current = Date.now() + HUSH_MS }, [shape])
  const hushed = () => Date.now() < quiet.current

  // What had the focus as the list opened: where it goes back with no door on
  // screen (a notice's list).
  const [before] = useState(() => document.activeElement as HTMLElement | null)
  const pressedAt = useRef(0)
  const close = useCallback((back: boolean) => {
    const to = back ? anchorOf(opening) ?? (before?.isConnected ? before : null) : null
    // Gone from under a press: the second half of a double press takes nothing.
    if (Date.now() - pressedAt.current < HUSH_MS) hushPresses()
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

  // The work ended, or started again, while the panel asked about it.
  const watched = work?.talk === undefined ? undefined : work.go
  useEffect(() => {
    if (!watched) return
    return watchSwitchWork(sessionId, () => {
      endSwitchWork(sessionId)
      if (!questionFor(sessionId)) close(true)
      // Come back: what was chosen for the work before is not chosen for this.
    }, () => setChosen(null))
  }, [watched, sessionId, close])

  // ---- focus ----
  const took = useRef(false)
  const backTo = useRef<string | null>(null)
  // The choice the question's keys were put on.
  const offered = useRef(when)
  useEffect(() => {
    const el = frame.current
    if (!el) return
    if (asking) {
      const at = document.activeElement
      const inPanel = at instanceof HTMLButtonElement && !!el.querySelector('.sw-ask')?.contains(at)
      // Asking about the work alone, its keys go with its choice where that changed under them (what ran is shells alone now).
      const moved = inPanel && !talk && offered.current !== when && at === el.querySelector(`[data-answer="${offered.current}"]`)
      if (!inPanel || moved) el.querySelector<HTMLElement>(talk ? '[data-answer="carry"]' : `[data-answer="${when}"]`)?.focus({ preventScroll: true })
      offered.current = when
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
  // The menus' one rule: it closes the list, or is the question's Cancel, and reaches nothing under it.
  useEffect(() => takePressOutside(
    // Its own door is not outside: the door's press closes it.
    (t) => !frame.current || frame.current.contains(t) || (from !== 'card' && (t as Element).closest?.('[data-switch-door]')?.getAttribute('data-switch-door') === `${from}-${sessionId}`),
    // While presses do not count, it closes nothing either.
    () => { if (!hushed()) dismissRef.current(false) },
  ), [from, sessionId])

  // ---- a choice ----
  const signIn = (row: SwitchRow) => {
    if (!session || !list) return
    // The tab's one waiting record: it goes on to this account once the sign-in ends signed in.
    const wait = { sessionId, createdAt: session.createdAt, profileId: row.id, mode: 'pick' as const, carry: false }
    const host = useHostAccountsStore.getState()
    if (!list.remote) {
      if (row.source === 'registry') {
        host.waitForSignIn({ ...wait, did: '' })
        onSignInAgain(row.id)
        close(false)
        return
      }
      // As the Accounts page's card does: the line's reason travels with the
      // sign-in tab, so its banner names the account to choose (#444); once
      // it lands, the list reads the account again and the tab goes on. A
      // sign-in as another account leaves the tab open for the right one.
      const tabId: string = reauth({ id: row.id, name: addressOf(row) || row.name }, (other) => {
        list.signedIn(row.id)
        if (other !== true) useHostAccountsStore.getState().signInEnded(tabId, '', row.id, true)
        // Closed with nothing signed in: the session waits for it no more.
      }, row.signInProblem ?? undefined, () => useHostAccountsStore.getState().signInEnded(tabId, '', row.id, false))
      host.waitForSignIn({ ...wait, did: '', signInTabId: tabId })
      close(false)
      return
    }
    const machine = useHostAccountsStore.getState().machines.find((m) => m.did === list.did)
    // The machine has gone from the Machines list since this opened: its own
    // short line (D57's code), not a missing SSH config.
    if (!machine) { const gone = machineReasonText('machine-not-listed'); setProblem({ text: gone, title: gone }); return }
    const r = openHostSignInTab(machine, row.id, list.providerId, addressOf(row) || undefined)
    // Its one refusal: no saved SSH config reaches the machine (the code's
    // short line; the whole reason is its hover).
    if (!r.ok) { setProblem({ text: noSshConfigFor(list.machineName), title: r.why }); return }
    const own = notice && row.id === notice.profileId ? notice : null
    host.waitForSignIn({
      ...wait,
      signInTabId: r.sessionId,
      did: machine.did,
      // The notice's own account: the tab goes on as the notice was asked.
      ...(own ? { mode: own.kind === 'launch' ? 'restart' as const : 'switch' as const, carry: own.carry === true } : {}),
      ...(own?.newConversation === true ? { newConversation: true } : {}),
    })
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
    useHostAccountsStore.getState().dropWaits(sessionId)
    if (state === 'sign-in') { endTabSwitch(sessionId); signIn(row); return }
    // The tips know the user has switched from here.
    trackUsage('accounts.switch-session-account')
    setChosen(null)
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
    // The head's Switch now, while a switch waits, stands above the accounts: Up
    // from the first of them reaches it, and Home. Down from the list itself
    // goes to the first account, as with no wait.
    const all = Array.from(el.querySelectorAll<HTMLElement>('.sw-wait-go, .sw-row'))
    if (!all.length) return
    const i = all.indexOf(document.activeElement as HTMLElement)
    const firstRow = all[0].classList.contains('sw-wait-go') ? 1 : 0
    let to: number | null = null
    if (e.key === 'ArrowDown') to = i < 0 ? firstRow : (i + 1) % all.length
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
  // The list scrolled, or the pointer gone: the reason of the row the keys are
  // on, while it is in view, else none.
  const tipOfFocus = () => {
    const at = document.activeElement as HTMLElement | null
    const row = at && box.current?.contains(at) ? rows.find((r) => r.id === at.dataset.row) : undefined
    const view = box.current?.getBoundingClientRect()
    const r = row ? at!.getBoundingClientRect() : undefined
    if (!row || !view || !r || r.bottom <= view.top + 4 || r.top >= view.bottom - 4) setTip(null)
    else showTip(row, at!)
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
        onClickCapture={(e) => { if (hushed()) { e.preventDefault(); e.stopPropagation() } else pressedAt.current = Date.now() }}
        onMouseDownCapture={(e) => { if (hushed()) e.preventDefault() }}
        onContextMenu={(e) => e.preventDefault()}
        onMouseLeave={tipOfFocus}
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
            addressOf={addressOf}
            colourOf={colourOf}
            busy={busy}
            talk={talk}
            questionOnly={work?.questionOnly === true}
            ranOut={work?.ranOut === true}
            background={work?.background ?? 0}
            when={when}
            onWhen={setChosen}
            onAnswer={answer}
          />
        ) : (<>
          {/* The list stays until what the switch asks is up, and then shows it; else it goes. */}
          {waits && <SwitchWaitsHead sessionId={sessionId} onGo={() => void goWaitingSwitch(sessionId).then(() => { if (!questionFor(sessionId) && useSwitchMenuStore.getState().open?.seq === opening.seq) close(true) })} />}
          <div className="sw-body ledges">
            <div ref={box} className="sw-scroll" role="group" aria-label={SWITCH_ACCOUNT} data-testid="switch-list-rows" onScroll={tipOfFocus}>
              <Rows groups={groups} next={next} stateOf={stateOf} addressOf={addressOf} colourOf={colourOf} onPick={pick} onTip={showTip} />
            </div>
            <ListEdges listRef={box} card=".sw-row" names={{ above: SHOW_ACCOUNTS_ABOVE, below: SHOW_ACCOUNTS_BELOW }} />
          </div>
        </>)}
        {problem && <div className="sw-problem" role="alert" title={problem.title} data-testid="switch-list-problem">{problem.text}</div>}
      </div>
      {tip && !asking && <div className="sw-tip" role="tooltip" style={{ top: tip.top, left: tip.left }} data-testid="switch-row-reason">{tip.text}</div>}
    </>
  )
}

/** The two groups and their rows, the column heads over the first. */
function Rows({ groups, next, stateOf, addressOf, colourOf, onPick, onTip }: {
  groups: SwitchGroup[]
  next: string | undefined
  stateOf: (row: SwitchRow) => Shown
  addressOf: (row: SwitchRow) => string
  colourOf: (row: SwitchRow) => string
  onPick: (row: SwitchRow) => void
  onTip: (row: SwitchRow, el: HTMLElement) => void
}) {
  return (
    <>
      {groups.map((g, gi) => (
        <React.Fragment key={g.id}>
          {gi > 0 && <div className="sw-sep" role="separator" />}
          <div role="group" aria-labelledby={`switch-group-${g.id}`} data-testid={`switch-account-group-${g.id}`}>
            <div className="sw-gh">
              <span className="sw-gh-n" id={`switch-group-${g.id}`}>{GROUP_WORDS[g.id]}</span>
              {gi === 0 && <><span className="sw-col" aria-hidden="true">{COL_USED_WEEK}</span><span className="sw-col" aria-hidden="true">{COL_RESETS_IN}</span></>}
            </div>
            {g.rows.map((row) => (
              <Row key={row.key} row={row} state={stateOf(row)} next={!row.current && row.id === next} address={addressOf(row)} colour={colourOf(row)} onPick={onPick} onTip={onTip} />
            ))}
          </div>
        </React.Fragment>
      ))}
    </>
  )
}

function Row({ row, state, next, address, colour, onPick, onTip }: {
  row: SwitchRow
  state: Shown
  next: boolean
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
      <span className="sw-mark"><RowTick on={own} to={next} colour={colour} big /></span>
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

/** What the question says of the work after the account ran out. */
const LIMIT_REACHED = 'Limit reached'

/** The one question, in the list's own frame: which account, what is still
 *  running, when, and the conversation. Only the parts with something to ask
 *  are drawn. */
function AskPanel({ list, rows, toId, addressOf, colourOf, busy, talk, questionOnly, ranOut, background, when, onWhen, onAnswer }: {
  list: SwitchList
  rows: SwitchRow[]
  addressOf: (row: SwitchRow) => string
  toId: string | undefined
  colourOf: (row: SwitchRow) => string
  busy: boolean
  talk: boolean
  questionOnly: boolean
  ranOut: boolean
  background: number
  when: 'wait' | 'now'
  onWhen: (when: 'wait' | 'now') => void
  onAnswer: (a: Answer) => void
}) {
  const titleId = useId()
  const whyId = useId()
  const to = rows.find((r) => r.id === toId)
  const name = to?.name ?? claudeAccountName(toId)
  const address = to ? addressOf(to) : ''
  const button = (a: Answer, word: string, look = '') => (
    <button type="button" className={`sw-btn${look}`} data-answer={a} data-testid={`switch-ask-${a}`} onClick={() => onAnswer(a)}>{word}</button>
  )
  const segment = (value: 'wait' | 'now', word: string) => (
    <button type="button" className="sw-seg" role="radio" aria-checked={when === value} data-when={value} data-testid={`switch-when-${value}`} onClick={() => onWhen(value)}>
      <RowTick on={when === value} colour="currentColor" />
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
          <span className="sw-ask-why" id={whyId} data-testid="switch-ask-work-line">{questionOnly ? QUESTION_OPEN : ranOut ? LIMIT_REACHED : WORK_RUNNING}</span>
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
