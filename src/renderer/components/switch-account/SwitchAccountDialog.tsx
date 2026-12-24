// The Switch Account dialog (2.1.3-beta.33; the
// approved "Switch Account menu and dialog" mockup v3, canvas
// 3cf08e6dd503d4b516a60166): every account of the tab's provider, in two
// groups (Not in use, then In use), each by its share used, the least used
// first. The title names the tab's machine once, by the machine's own name.
//
// A local tab and a tab on another machine get the same dialog. A row:
//  - the account the tab runs on: its tick, nothing to press;
//  - signed in on the tab's machine: a press switches the tab to it, through
//    the switch's own path (hooks/useSwitchAccount.ts), which asks the carry
//    question first when the tab is on a conversation (D48);
//  - not signed in there: a quiet "Sign in", the path the Accounts page uses
//    for that machine (another machine: utils/hostSignIn.ts
//    openHostSignInTab, as the Accounts bar's "Sign in on"; This computer:
//    the sign-in tab of hooks/useReauthAccount.ts, as a card's "sign in"),
//    then "Signing in" while its sign-in tab runs;
//  - anything else: drawn, with nothing to press, its reason as the hover.
//
// It opens two ways. "Other accounts..." in the session menu asks for it
// (useSwitchDialogStore). And it replaces the not-signed-in notice
// (HostSignInNotice.tsx's NoticeDialog): a helper tab whose launch started
// nothing for its account, or a switch to an account not signed in on that
// machine, opens it for that tab with the notice's answer kept: a Sign in
// then waits for that sign-in and the tab goes on (it starts, or switches)
// as the notice would have, and a press on a signed-in row switches as the
// notice's other account did. Close is the notice's Cancel. The app-root host
// that draws it (HostSignInNotice's default export) is unchanged otherwise:
// its listeners, its runners, the Adopt question and its message.
//
// No sentence and no state word (the approved v3); no Adopt
// (owner, 2026-12-09: adoption is part of the first install, never offered
// later). The words are the Accounts page's file (accounts/words.ts).
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { create } from 'zustand'
import type { Session } from '../../stores/sessionStore'
import { useSessionBesidesFigures } from '../../lib/sessionsOn'
import { useHostAccountsStore, type HostNotice } from '../../stores/hostAccountsStore'
import { useRestartSession } from '../../hooks/useRestartSession'
import { useReauthAccount } from '../../hooks/useReauthAccount'
import { switchHelperTabAfterWork, useSwitchAccount, useSwitchChoiceStore } from '../../hooks/useSwitchAccount'
import { openHostSignInTab } from '../../utils/hostSignIn'
import { sessionHostAccountId } from '../../utils/hostProviderAccounts'
import { DialogFooter, DialogButton, DialogOverlay, DialogPanel } from '../ui/Dialog'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { machineReasonText } from '../../../shared/machine-reason-words'
import { CLOSE, noSshConfigFor, SIGN_IN, SIGNING_IN, SWITCH_ACCOUNT } from '../accounts/words'
import { switchGroups, type SwitchRow } from './model'
import { useSwitchList } from './useSwitchList'
import { GroupHead, ResetHours, RowDot, RowName, RowTick, SharePill, useRowColour } from './SwitchRows'

/** Which tab the dialog is open for, from the session menu's "Other accounts...". */
interface SwitchDialogState {
  sessionId: string | null
  open: (sessionId: string) => void
  close: () => void
}

export const useSwitchDialogStore = create<SwitchDialogState>((set) => ({
  sessionId: null,
  open: (sessionId) => set({ sessionId }),
  close: () => set({ sessionId: null }),
}))

/** The rows and buttons the arrow keys step through, in order. */
const STOPS = 'button:not([disabled])'

/** The dialog for the tab `sessionId`; `notice`: the not-signed-in notice it
 *  answers, when it opened for one. */
export function SwitchAccountDialog({ sessionId, notice }: { sessionId: string; notice: HostNotice | null }) {
  const session = useSessionBesidesFigures((sessions) => sessions.find((x) => x.id === sessionId)) ?? null
  const list = useSwitchList(session, notice?.did)
  const switchAccount = useSwitchAccount(session)
  const { restart } = useRestartSession(session, false)
  const reauth = useReauthAccount()
  const colourOf = useRowColour()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  // A switch question for this tab is up: it has the keyboard (its own trap).
  const asking = useSwitchChoiceStore((s) => s.request?.sessionId === sessionId || s.work?.sessionId === sessionId)
  const waits = useSwitchChoiceStore((s) => !!s.waiting[sessionId])
  // The account a press switched to: the dialog goes once the tab is on it.
  const [picked, setPicked] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ text: string; title: string } | null>(null)

  const close = useCallback(() => {
    const host = useHostAccountsStore.getState()
    // The notice's Cancel: nothing starts, or the tab stays on its account,
    // and it waits for nothing. (A Sign in answered the notice already: the
    // dialog went on for the tab with no notice, and its Close keeps the wait.)
    if (notice) { host.dropWaits(sessionId); host.closeNotice(sessionId) }
    useSwitchDialogStore.getState().close()
  }, [notice, sessionId])

  useFocusTrap(panelRef, !asking, close, { returnFocusOnUnmount: true })
  // Focus starts on the first account a press switches to, else on Close,
  // once the reads have answered and the rows hold still; only while the
  // focus is still in the dialog (the carry question, or a click elsewhere,
  // keeps it).
  const settled = list?.settled === true
  const focused = useRef(false)
  useEffect(() => {
    if (!settled || focused.current) return
    focused.current = true
    const panel = panelRef.current
    if (!panel || !panel.contains(document.activeElement)) return
    const first = panel.querySelector<HTMLElement>('button[data-action="switch"], button[data-action="open"]') ?? panel.querySelector<HTMLElement>('[data-testid="switch-account-close"]')
    first?.focus()
  }, [settled])
  // The machine's card (its saved SSH config is found from it).
  useEffect(() => { void useHostAccountsStore.getState().load() }, [])
  // A tab closed meanwhile: nothing to ask about.
  useEffect(() => { if (!session) close() })
  // The tab is on the account a press switched it to, or that switch now
  // waits for its work to end: the dialog has done its part. The carry question a press asks (D48) sits over the dialog
  // until then: Cancel leaves the dialog as it was, as the approved mockup's.
  const onAccount = session ? sessionHostAccountId(session) : undefined
  useEffect(() => { if (picked && (onAccount === picked || waits)) close() }, [picked, onAccount, waits, close])

  if (!session || !list) return null

  const press = (row: SwitchRow) => {
    if (row.current) return
    setProblem(null)
    if (notice) {
      // The notice's other account: its question was answered already.
      useHostAccountsStore.getState().closeNotice(sessionId)
      useSwitchDialogStore.getState().close()
      switchHelperTabAfterWork(session, row.id, restart, notice.newConversation === true ? { carry: false, newConversation: true } : { carry: notice.carry === true })
      return
    }
    setPicked(row.id)
    switchAccount(session.id, row.id)
  }

  const signIn = (row: SwitchRow) => {
    setProblem(null)
    if (!list.remote) {
      // As the Accounts page's card does (useAccountsPageActions signInAgain):
      // the line's reason travels with the tab, so its banner names the
      // account to choose (#444); and once the sign-in lands, this list reads
      // the account's sign-in and figure again, so its row leaves "Signing in".
      reauth({ id: row.id, name: row.name }, () => list.signedIn(row.id), row.signInProblem ?? undefined)
      return
    }
    const machine = useHostAccountsStore.getState().machines.find((m) => m.did === list.did)
    // The machine has gone from the Machines list since this opened: its own
    // short line (D57's code), not a missing SSH config.
    if (!machine) { const gone = machineReasonText('machine-not-listed'); setProblem({ text: gone, title: gone }); return }
    const r = openHostSignInTab(machine, row.id, list.providerId)
    // Its one refusal: no saved SSH config reaches the machine (the code's
    // short line; the whole reason is its hover), as the Accounts bar's.
    if (!r.ok) { setProblem({ text: noSshConfigFor(list.machineName), title: r.why }); return }
    if (notice && row.id === notice.profileId) {
      // The notice's Sign in: the tab waits for THIS sign-in tab, while it is
      // the run it is now, and then goes on as the notice was asked.
      const host = useHostAccountsStore.getState()
      host.waitForSignIn({
        sessionId,
        createdAt: session.createdAt,
        signInTabId: r.sessionId,
        did: notice.did,
        profileId: notice.profileId,
        mode: notice.kind === 'launch' ? 'restart' : 'switch',
        carry: notice.carry === true,
        ...(notice.newConversation === true ? { newConversation: true } : {}),
      })
      // The dialog stays, for this tab, with the row's "Signing in".
      host.closeNotice(sessionId)
      useSwitchDialogStore.getState().open(sessionId)
    }
  }

  // The notice's own account keeps its Sign in while another sign-in tab of
  // it runs there (the notice's Sign in always started one, and the tab
  // waits for the one it starts).
  const rows = notice ? list.rows.map((r) => (r.id === notice.profileId && r.action === 'signing-in' ? { ...r, action: 'sign-in' as const } : r)) : list.rows
  const groups = switchGroups(rows, false)
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (asking) return
    const stops = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(STOPS) ?? [])
    if (!stops.length) return
    const i = stops.indexOf(document.activeElement as HTMLElement)
    let to: number | null = null
    if (e.key === 'ArrowDown') to = (i + 1) % stops.length
    else if (e.key === 'ArrowUp') to = i <= 0 ? stops.length - 1 : i - 1
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = stops.length - 1
    if (to === null) return
    e.preventDefault()
    stops[to].focus()
  }

  return (
    <DialogOverlay z="z-[60]" dim={0.5} testId="switch-account-dialog" className="pane-fade-in">
      <DialogPanel labelledBy={titleId} panelRef={panelRef} width="w-[470px]" testId="switch-account-panel" onKeyDown={onKeyDown} tabIndex={-1}>
        <div className="flex items-baseline gap-2.5 min-w-0 px-[18px] pt-4 pb-2.5 shrink-0">
          <h2 id={titleId} className="shrink-0 text-sm font-semibold leading-5" style={{ color: 'var(--text-primary)' }}>{SWITCH_ACCOUNT}</h2>
          <span className="min-w-0 truncate font-mono text-[11px] leading-5" style={{ color: 'var(--text-secondary)' }} title={list.machineName} data-testid="switch-account-machine">{list.machineName}</span>
        </div>
        <div className="min-h-0 overflow-y-auto px-2.5 pb-1.5" role="group" aria-label="Accounts" data-testid="switch-account-rows">
          {groups.map((g, gi) => (
            <React.Fragment key={g.id}>
              {gi > 0 && <div role="separator" className="h-px mx-2 my-[5px]" style={{ background: 'var(--border-subtle)' }} />}
              <div role="group" aria-labelledby={`switch-account-group-${g.id}-head`} className="flex flex-col gap-px" data-testid={`switch-account-group-${g.id}`}>
                <GroupHead id={g.id} inset="px-2" testId={`switch-account-group-${g.id}-head`} />
                {g.rows.map((row) => (
                  <DialogRow key={row.key} row={row} colour={colourOf(row)} onPress={() => press(row)} onSignIn={() => signIn(row)} />
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>
        {problem && <div className="px-[18px] pb-1 text-xs truncate" role="alert" title={problem.title} style={{ color: 'var(--status-danger)' }} data-testid="switch-account-problem">{problem.text}</div>}
        <DialogFooter plain>
          <DialogButton variant="secondary" onClick={close} testId="switch-account-close">{CLOSE}</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

const ROW = 'grid items-center w-full h-[30px] px-2 rounded-md text-left gap-x-2 transition-colors duration-150 motion-reduce:transition-none'
const ROW_TRACKS = { gridTemplateColumns: '12px 7px minmax(0,1fr) 48px 40px 62px' } as const

/** One account's row in the dialog. */
function DialogRow({ row, colour, onPress, onSignIn }: { row: SwitchRow; colour: string; onPress: () => void; onSignIn: () => void }) {
  const id = `switch-row-${row.id}`
  const lead = (
    <>
      <RowTick on={row.current} colour={colour} />
      <RowDot colour={colour} />
      <RowName row={row} />
      <SharePill row={row} testId={`${id}-week`} />
      <ResetHours row={row} testId={`${id}-reset`} />
    </>
  )
  const pressable = !row.current && (row.action === 'switch' || row.action === 'open')
  if (pressable) {
    return (
      <button type="button" className={`${ROW} hover:bg-[var(--surface-overlay)] focus-ring`} style={ROW_TRACKS} onClick={onPress} title={row.reason} data-testid={id} data-action={row.action}>
        {lead}
        <span />
      </button>
    )
  }
  const button = row.action === 'sign-in' || row.action === 'signing-in'
  // The approved v3: while it runs, the action gives way to its state, plain
  // muted text with no border and no fill at full strength (the mockup's
  // .swd-end .lb:disabled).
  const signing = row.action === 'signing-in'
  return (
    <div className={ROW} style={ROW_TRACKS} aria-current={row.current ? 'true' : undefined} title={button ? undefined : row.reason} data-testid={id} data-action={row.current ? 'current' : row.action}>
      {lead}
      <span className="flex justify-end">
        {button && (
          <button
            type="button"
            onClick={onSignIn}
            disabled={signing}
            title={row.reason}
            className={`inline-flex items-center whitespace-nowrap focus-ring ${signing ? 'text-[11px] leading-4 font-normal cursor-default' : 'h-6 px-2 rounded-[7px] text-xs font-medium transition-colors duration-150 motion-reduce:transition-none hover:bg-[var(--surface-overlay)]'}`}
            style={signing ? { border: '1px solid transparent', color: 'var(--text-muted)' } : { border: '1px solid var(--border-strong)', color: 'var(--text-secondary)' }}
            data-testid={`${id}-action`}
            data-state={signing ? 'signing-in' : 'sign-in'}
          >
            {signing ? SIGNING_IN : SIGN_IN}
          </button>
        )}
      </span>
    </div>
  )
}

/** The app root's place for the dialog (HostSignInNotice's host): open for
 *  the head notice's tab, else for the tab the session menu asked for. */
export function SwitchAccountDialogHost({ notice }: { notice: HostNotice | null }) {
  const asked = useSwitchDialogStore((s) => s.sessionId)
  const sessionId = notice?.sessionId ?? asked
  if (!sessionId) return null
  const asking = notice && notice.sessionId === sessionId ? notice : null
  // A new notice is a new question: its dialog starts afresh.
  const key = asking ? `${sessionId}:${asking.kind}:${asking.profileId}` : sessionId
  return <SwitchAccountDialog key={key} sessionId={sessionId} notice={asking} />
}
