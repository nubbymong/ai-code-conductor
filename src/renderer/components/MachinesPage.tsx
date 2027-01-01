// The Machines page (2.1.3-beta.32, lane L6;
// the approved mockup "Accounts and Machines" v3, canvas 0ea53e5e): This
// computer full width, then the other machines two to a row (one under
// 600 px of list), and the right bar on the machine a card opens (its
// sessions, accounts, connection and software) or on Add a machine. Every
// action answers in the page's toast: a done word, or its reason's line.
//
// The owner's rule (8 Dec 2026, #565): no sentence on the page. A state,
// then one to three words of action. Sign in and Adopt live on the Accounts
// page and in Switch Account, not here; Sign out stays on another machine's
// account rows, never on This computer's. Each machine lists only the
// accounts signed in or in use there, This computer's included (#540).
//
// The bar opens on the pressed card, and on This computer by default (plan
// 3.4; the mockup's first state).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PageFrame from './PageFrame'
import type { HeldSession } from '../../shared/machines'
import { thisComputerKind, type MachineKind } from '../../shared/machine-kinds'
import type { ProviderId } from '../../shared/providers'
import { unavailableAssistantOf } from '../../shared/providers/ids'
import { MACHINE_ACTIONS, MACHINE_WORDS, type SetupNeedId } from '../../shared/machine-reason-words'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { setupModelOf } from '../../shared/machine-setup-rows'
import { MARK_LABELS } from './MachineMark'
import { useLedgerAccounts, useRowAccounts } from './MachineRows'
import { RightBar } from './RightBar'
import { LineButton } from './rows/RowParts'
import { STRIP_CONTROL_HEIGHT } from './rows/layout'
import { OtherMachines, connectionRowsOf, harnessesOf, needsCheckOf, type OtherMachine } from './RemoteMachinesSection'
import { AddMachinePanel } from './machines/AddMachinePanel'
import type { BarSession } from './machines/BarParts'
import { RemoteBar, ThisComputerBar } from './machines/Bars'
import { ONE_COLUMN_BELOW, ThisComputerCard, useListWidth } from './machines/Cards'
import { DotsButton, ItemMenu } from './ui/ItemMenu'
import { machineBarMenu } from './machines/machineMenus'
import {
  HELPER_STATE_TONES, REMOTE_STATE_TONES, helperStateWord, REMOTE_STATE_WORDS, addedAt, addressText, fillItems, inContext, localAccountRows, notToday, remoteAccountRows, remoteState, weeklyRows,
  type AccountRow, type DotTone, type MachineContext,
} from './machines/model'
import { Dot, PageToast, type Toast } from './machines/parts'
import { useRemoteMachines, type RemoteResult } from './machines/useRemoteMachines'
import { useThisComputer, type LocalResult } from './machines/useThisComputer'
import { useLocalSignIns } from './machines/useLocalSignIns'
import { useWeeklyOrder } from './machines/useWeeklyOrder'
import type { MachineFocus } from './machines/useMachineFocus'
import { ENDED, MACHINES_PAGE_WORDS as W, machinesScopeText } from './machines/words'
import { useOnChange } from '../stores/paneOcclusionStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSessionsBesidesFigures } from '../lib/sessionsOn'
import { machineIn, useReachStore } from '../stores/reachStore'
import { endRemoteAndClose, requestCloseSession } from '../stores/sshCloseStore'
import { useConfigStore } from '../stores/configStore'
import { useDetachedRemotesStore } from '../stores/detachedRemotesStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { profilesInAddedOrder, useAccountProfilesStore } from '../stores/accountProfilesStore'
import { goToSession } from '../lib/goToSession'
import { agentName, heldInTab, heldState, offersGoToTab } from '../utils/heldRows'
import { keptRows, keptState } from '../utils/keptRows'
import { seenText, timeText } from '../utils/machineList'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { registryHostAccounts, registryHostProviders, sessionHostAccountId } from '../utils/hostProviderAccounts'

const headerIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
)

/** The provider whose accounts are this app's profiles (Claude Code's). */
const PROFILE_PROVIDER: ProviderId = 'claude'

/** Which held kinds Re-attach can show in a tab: an agent session resumes in
 *  its own tab, never re-attached. */
const REATTACHABLE: Readonly<Partial<Record<HeldSession['kind'], boolean>>> = { plain: true, partner: true }

/** Open the Accounts page, on one account where one is named. */
function openAccounts(account?: { provider: ProviderId; id: string }) {
  window.dispatchEvent(new CustomEvent('app:openAccounts', account ? { detail: { providerId: account.provider, accountId: account.id } } : undefined))
}

/** The bar: This computer's, another machine's, or Add a machine. */
// 2.1.3-beta.38 (the remote cutover): the Add panel may open filled with a
// saved config (a tab's Install: its `config`).
type Bar = { kind: 'this' } | { kind: 'remote'; did: string } | { kind: 'add'; config?: string }
/** The machine whose bar it is. */
function didOf(bar: Bar | null): string | null {
  return bar?.kind === 'remote' ? bar.did : null
}

/** A tab of this app that runs on no machine's helper list. Of the tabs that
 *  are never saved, only the sign-in tab on this computer (signInAgain) is one:
 *  it is open here until its account is signed in. */
function liveTab(s: Session): boolean {
  return !s.ptyExited && (!s.transient || s.signInAgain === true) && !s.remoteAccountSignIn && unavailableAssistantOf(s) === undefined
}

/** A tab whose own close asks End or Leave running there (sshCloseStore
 *  requestCloseSession's own test): an SSH tab kept by tmux or by the
 *  session helper. */
function closeAsksEndOrLeave(s: Session): boolean {
  return s.sessionType === 'ssh' && (s.sshTmuxPersistent === true || s.remoteVia === 'helper')
}

export default function MachinesPage({ active = true, focusMachine, onClose }: {
  active?: boolean
  /** The header's close cross, the one the Accounts page's header has (lane
   *  V2, review finding 6): back to the sessions. */
  onClose?: () => void
  /** Show one machine's bar (the Accounts page's Machines row): its card
   *  selected and its bar open, as a press on the card does; null is This
   *  computer, a machine the page does not hold opens nothing. Each request
   *  is acted on once (its `seq`), as soon as the list is read. */
  focusMachine?: MachineFocus
}) {
  const local = useThisComputer(active)
  const remote = useRemoteMachines(active)
  // 2.1.3-beta.42 (REACH41 PR 6): what main's owner of the tries says of the machines it tries decides their cards' state (machines/model.ts).
  const reachView = useReachStore((s) => s.view)
  const ledger = useLedgerAccounts()
  const weekly = useWeeklyOrder(active)
  const accountOf = useRowAccounts()
  const openSessions = useSessionsBesidesFigures()
  const configs = useConfigStore((s) => s.configs)
  const entries = useDetachedRemotesStore((s) => s.entries)
  const hostByDid = useHostAccountsStore((s) => s.byDid)
  const hostByProvider = useHostAccountsStore((s) => s.byProvider)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const signIns = useLocalSignIns(active, PROFILE_PROVIDER, snapshot)
  const [bar, setBar] = useState<Bar | null>({ kind: 'this' })
  // The machine whose bar is open.
  const openDid = didOf(bar)
  const [accountsOpen, setAccountsOpen] = useState(false)
  const [context, setContext] = useState<MachineContext>('all')
  const [toast, setToast] = useState<Toast | null>(null)
  // A question belongs to the machine it was asked for (#979): the bar of another machine never shows it.
  const [removing, setRemoving] = useState<{ did: string; step: 'ask' | 'not-answering' } | null>(null)
  // 2.1.3-beta.44: the machines left out of Transcripts and Tokenomics (Settings), and the question before leaving one out.
  const leftOut = useSettingsStore((s) => s.settings.transcriptsMachinesOff)
  // The name given to this computer (the setup, or Settings): its card carries it, as each session's header does.
  const computerName = useSettingsStore((s) => s.settings.localMachineName?.trim())
  const [stoppingRead, setStoppingRead] = useState<string | null>(null)
  // The bar head's menu, open for the machine it opened on (the one menu part).
  const [barMenu, setBarMenu] = useState<{ did: string; at: HTMLElement } | null>(null)
  const [justPassed, setJustPassed] = useState(false)
  const toastSeq = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)
  const runningHeading = useRef<HTMLHeadingElement>(null)
  // The card's count of what a machine needs opens its bar on Setup and puts the focus on that heading (MACP41 stage 8).
  const setupHeading = useRef<HTMLHeadingElement>(null)
  const [setupAsked, setSetupAsked] = useState(0)
  // Where the bar has no Setup section to take the focus, its close button does.
  const barClose = useRef<HTMLButtonElement>(null)
  // MACP41 stage 9: the Setup row a tab's notice asked for, lit once (`seq`: the request; `read`: the one the list is in for).
  const [arrival, setArrival] = useState<{ did: string; need: SetupNeedId; seq: number } | null>(null)
  const [arrivalRead, setArrivalRead] = useState<number | null>(null)
  const width = useListWidth(listRef)
  const oneColumn = width > 0 && width < ONE_COLUMN_BELOW

  // Leaving the page clears its toast, any question it asked and the row a notice asked to have lit.
  useEffect(() => {
    if (active) return
    setToast(null)
    setRemoving(null)
    setStoppingRead(null)
    setArrival(null)
  }, [active])
  useEffect(() => { setRemoving(null); setStoppingRead(null); setJustPassed(false) }, [bar])
  // The bar on screen, for an answer that comes after a wait; 'left' while the page is left.
  const barNow = useRef<Bar | null | 'left'>('left')
  useEffect(() => {
    barNow.current = active ? bar : 'left'
    return () => { barNow.current = 'left' }
  }, [active, bar])
  const onScreen = (m: RemoteMachineView) => barNow.current !== 'left' && didOf(barNow.current) === m.did
  // The machine's name for an answer said away from its bar. With no bar open only a refusal needs it.
  const nameAway = (m: RemoteMachineView, ok: boolean) => (onScreen(m) || (ok && barNow.current === null) ? undefined : machineLabel(m))

  // `from`: the machine that answered (nameAway).
  const say = useCallback((r: LocalResult | RemoteResult, done: string, name?: string, from?: string) => {
    toastSeq.current += 1
    setToast(r.ok
      ? { id: toastSeq.current, ok: true, text: done, ...(name ?? from ? { name: name ?? from } : {}) }
      : { id: toastSeq.current, ok: false, text: '', ...(from ? { from } : {}), ...(r.code ? { code: r.code } : {}), ...(r.data ? { data: r.data } : {}), ...(!r.code && !r.data ? { code: 'no-answer' as const } : {}) })
  }, [])
  const gone = useCallback(() => setToast(null), [])

  const openTabIds = useMemo(() => new Set(openSessions.map((s) => s.id)), [openSessions])
  const openById = useMemo(() => new Map(openSessions.map((s) => [s.id, s] as [string, Session])), [openSessions])
  const accountKeyOf = (provider: ProviderId, id: string | undefined) => (id ? `${provider}:${id}` : undefined)

  // ---- This computer -------------------------------------------------------
  const status = local.status
  const helper = status?.helper
  const held: HeldSession[] = Array.isArray(status?.sessions) ? status.sessions : []
  // The tabs a held row already shows. A partner terminal's row names the tab BESIDE it (its
  // session's tab), which that row does not show: that tab keeps its own row below.
  const heldTabs = new Set(held.filter((h) => h.kind !== 'partner').map((h) => h.tabId).filter((x): x is string => !!x))
  const thisRows: BarSession[] = [
    ...held.map((h): BarSession => {
      const agent = agentName(h.kind) !== null
      const account = agent ? accountOf(h.kind as ProviderId, h.accountId) : undefined
      const goTo = offersGoToTab(h, openTabIds)
      return {
        key: `held:${h.id}`,
        name: h.label,
        inTab: heldInTab(h),
        ...(account ? { account } : {}),
        ...(agent ? { accountKey: accountKeyOf(h.kind as ProviderId, h.accountId) } : { connection: h.kind === 'partner' ? W.partnerTerminal : W.terminal }),
        ...(h.tabId ? { tabId: h.tabId } : {}),
        word: heldState(h).text,
        ...(goTo && h.tabId ? { goTo: () => goToSession(h.tabId as string, { partner: h.kind === 'partner' }) } : {}),
        ...(REATTACHABLE[h.kind] && !(goTo && h.attached) ? { reattach: () => { void onReattachHeld(h) } } : {}),
        end: () => { void onEndHeld(h) },
      }
    }),
    // A tab here the helper does not hold (an agent session with the helper off).
    ...openSessions.filter((s) => liveTab(s) && s.sessionType !== 'ssh' && !heldTabs.has(s.id)).map((s): BarSession => {
      const provider = (s.provider ?? PROFILE_PROVIDER) as ProviderId
      const id = s.shellOnly ? undefined : sessionHostAccountId({ ...s, provider })
      const account = id ? accountOf(provider, id) : undefined
      return {
        key: `tab:${s.id}`,
        name: s.customName?.trim() || s.label,
        inTab: true,
        ...(account ? { account } : {}),
        ...(s.shellOnly ? { connection: W.terminal } : { accountKey: accountKeyOf(provider, id) }),
        tabId: s.id,
        word: W.inATab,
        goTo: () => goToSession(s.id),
        end: () => { void endTab(s) },
      }
    }),
  ]
  const inUseHere = (key: string, rows: readonly BarSession[]) => rows.filter((r) => r.accountKey === key).length
  // Each machine's accounts in the Accounts page's weekly order (review
  // finding 8), least of the week used first.
  const localAccounts = weeklyRows(localAccountRows(ledger, (p, id) => inUseHere(`${p}:${id}`, thisRows), signIns.signedIn), weekly)

  async function onReattachHeld(h: HeldSession) {
    const r = await local.reattach(h)
    if (!r.ok) say(r, '')
  }
  // A tab of this app on no helper's list (lane V2, review finding 7): End,
  // asked once, as a held row's is. A tab whose own close would ask End or
  // Leave running there is ended there through that question's own End
  // (sshCloseStore endRemoteAndClose), so End never asks twice; any other
  // tab closes the way its own close does (requestCloseSession). The toast
  // says it ended only once the tab is gone; a helper's tab its machine did
  // not end (kept as left running, so it is offered again) says No answer.
  async function endTab(s: Session) {
    const name = s.customName?.trim() || s.label
    const there = closeAsksEndOrLeave(s)
    if (there) await endRemoteAndClose(s.id)
    else requestCloseSession(s.id)
    if (!useSessionStore.getState().sessions.some((x) => x.id === s.id)) {
      const leftRunning = there && useDetachedRemotesStore.getState().entries.some((e) => e.sessionId === s.id)
      say(leftRunning ? { ok: false } : { ok: true }, ENDED, name)
    }
    runningHeading.current?.focus()
  }
  async function onEndHeld(h: HeldSession) {
    const r = await local.end(h)
    say(r, ENDED, h.label)
    runningHeading.current?.focus()
  }
  async function onRunSelfTest() {
    setJustPassed(false)
    const r = await local.runSelfTest()
    if (r.ok) {
      setJustPassed(true)
      say({ ok: true }, W.selfTestPassed)
    } else {
      const data = r.detailData ?? (r.detailCode ? undefined : r.detail)
      say({ ok: false, ...(r.detailCode ? { code: r.detailCode } : {}), ...(data ? { data } : {}) }, '')
    }
  }

  const helperState = helper?.state
  const thisTone: DotTone = local.readFailed ? 'red' : (helperState && HELPER_STATE_TONES[helperState]) || 'none'
  const thisWord = local.readFailed ? MACHINE_WORDS.notRead : helperStateWord(helperState)
  const system = status?.system
  // This computer's mark and its system's plain name while main has not said
  // its system (before its first answer, or a read that failed): its platform's.
  const kind: MachineKind = thisComputerKind(system, window.electronPlatform)
  const systemName = system?.name ?? (kind === 'unknown' ? '' : MARK_LABELS[kind])
  // Section 3.4: Failed has one reason line; Not installed and Starting say
  // it in their word; a read that failed reads No answer, with Refresh.
  const thisProblem = local.readFailed
    ? { code: 'no-answer' as const }
    : helper && helperState === 'failed' && (helper.detailCode || helper.detail)
      ? { ...(helper.detailCode ? { code: helper.detailCode } : {}), ...(helper.detailData ? { data: helper.detailData } : !helper.detailCode && helper.detail ? { text: helper.detail } : {}) }
      : null
  const listKnown = helperState === 'ready' || helperState === 'not-installed'

  // ---- Other machines -------------------------------------------------------
  const state = remote.state
  const machines: RemoteMachineView[] = state?.available ? state.machines : []
  const registry = registryHostProviders()
  const profileAccounts = useMemo(() => profilesInAddedOrder(profiles).map((p) => {
    const l = accountOf(PROFILE_PROVIDER, p.id)
    return { id: p.id, name: l?.name ?? p.name ?? p.id, ...(l?.colour ? { colour: l.colour } : {}) }
  }), [profiles, accountOf])

  const rowsOn = (m: RemoteMachineView): BarSession[] => {
    const listed = remote.sessions.find((x) => x.did === m.did)
    const openLabels = new Map(openSessions.map((s) => [s.id, s.customName?.trim() || s.label] as [string, string]))
    const kept = listed?.ok ? keptRows(listed.sessions, entries, configs, openTabIds, openLabels) : []
    const keptIds = new Set(kept.map((r) => r.session.appSessionId).filter((x): x is string => !!x))
    const fromKept = kept.map((r): BarSession => {
      const id = r.session.appSessionId
      const from = (id ? openById.get(id) : undefined) ?? r.config
      const provider = (from?.provider ?? PROFILE_PROVIDER) as ProviderId
      const accountId = from && !from.shellOnly ? sessionHostAccountId({ ...from, provider }) : undefined
      const account = accountId ? accountOf(provider, accountId) : undefined
      return {
        key: `kept:${m.did}:${r.session.sid}`,
        name: r.label,
        inTab: r.open,
        ...(account ? { account } : {}),
        ...(from?.shellOnly || !from ? { connection: W.sshPersistent } : { accountKey: accountKeyOf(provider, accountId) }),
        ...(id ? { tabId: id } : {}),
        word: keptState(r).text,
        ...(r.open && id ? { goTo: () => goToSession(id) } : {}),
        // Re-attach (2.1.3-beta.38, the remote cutover: with no switch to wait for).
        ...(!r.open && r.session.untilEnded && r.config ? { reattach: () => { const out = remote.reattachKept(m.did, r); if (!out.ok) say(out, '') } } : {}),
        ...(!r.open || !r.session.attached ? { end: () => { void remote.endKept(m.did, r).then((out) => say(out, ENDED, r.label)).then(() => runningHeading.current?.focus()) } } : {}),
      }
    })
    const fromTabs = openSessions
      .filter((s) => liveTab(s) && s.sessionType === 'ssh' && !keptIds.has(s.id) && sessionMachine(s, [m]) !== undefined)
      .map((s): BarSession => {
        const provider = (s.provider ?? PROFILE_PROVIDER) as ProviderId
        const accountId = s.shellOnly ? undefined : sessionHostAccountId({ ...s, provider })
        const account = accountId ? accountOf(provider, accountId) : undefined
        return {
          key: `tab:${s.id}`,
          name: s.customName?.trim() || s.label,
          inTab: true,
          ...(account ? { account } : {}),
          ...(s.shellOnly ? { connection: s.sshConfig?.detachable === false ? W.ssh : W.sshPersistent } : { accountKey: accountKeyOf(provider, accountId) }),
          tabId: s.id,
          word: W.inATab,
          goTo: () => goToSession(s.id),
          end: () => { void endTab(s) },
        }
      })
    return [...fromKept, ...fromTabs]
  }

  const accountsOn = (m: RemoteMachineView, rows: readonly BarSession[]): AccountRow[] => weeklyRows([
    ...remoteAccountRows(PROFILE_PROVIDER, hostByDid[m.did], profileAccounts, (id) => inUseHere(`${PROFILE_PROVIDER}:${id}`, rows)),
    ...registry.flatMap((p) => remoteAccountRows(
      p,
      hostByProvider[p]?.[m.did],
      registryHostAccounts(snapshot, p).map((a) => {
        const l = ledger.find((x) => x.provider === p && x.id === a.id)
        return { id: a.id, name: l?.name ?? a.name, ...(l?.colour ? { colour: l.colour } : {}) }
      }),
      (id) => inUseHere(`${p}:${id}`, rows),
    )),
  ], weekly)

  const others: Array<OtherMachine & { rows: BarSession[]; accountRows: AccountRow[] }> = machines.map((m) => {
    const rows = rowsOn(m)
    const accountRows = accountsOn(m, rows)
    const owner = machineIn(reachView, m.did)
    // Setup's Works says what works now: a machine the owner holds as out or at Needs Check has no answer, whatever its record's last Check
    // said (the owner's reading never changes the record). The rows and their count come from the readings, and stay.
    const answering = inContext(m, 'reachable', owner) ? m : { ...m, reachable: false }
    return { m, state: remoteState(m, remote.checking.has(m.did), owner), owner, rows, accounts: accountRows.length, accountRows, setup: setupModelOf(answering) }
  })
  const running = thisRows.length + others.reduce((n, o) => n + o.rows.length, 0)

  // Any other way of opening or closing a bar forgets the row a notice asked for.
  const openBar = (next: Bar, accounts = false) => {
    setBar(next)
    setAccountsOpen(accounts)
    setArrival(null)
  }
  const closeBar = () => { setBar(null); setArrival(null) }
  // Add a machine's panel closing (its close, Cancel, Escape) gives the
  // focus back to the button that opened it (lane V2, review finding 9).
  const addButton = useRef<HTMLButtonElement>(null)
  const closeAdd = () => { closeBar(); addButton.current?.focus() }

  const focused = useRef<number | null>(null)
  // A machine asked for that the page's list does not hold: the request a read was waited for, and the one that read is in for.
  const asked = useRef<number | null>(null)
  const [readFor, setReadFor] = useState<number | null>(null)
  useEffect(() => {
    if (!focusMachine || focused.current === focusMachine.seq) return
    const { did, addConfig, add, need } = focusMachine
    // 2.1.3-beta.38 (the remote cutover): a tab's Install opens the Add panel
    // filled with its config, once the list (and so its Add list) is read.
    if (addConfig) {
      if (!state && remote.door && !remote.readFailed) return
      focused.current = focusMachine.seq
      openBar({ kind: 'add', config: addConfig })
      return
    }
    // 2.1.3-beta.39: the config editor's Add machine opens the Add panel with nothing in it.
    if (add) {
      if (!state && remote.door && !remote.readFailed) return
      focused.current = focusMachine.seq
      openBar({ kind: 'add' })
      return
    }
    if (did !== null) {
      // The list is still being read: wait for it, so a machine not held is told from one not loaded yet.
      if (!state && remote.door && !remote.readFailed) return
      const held = machines.some((m) => m.did === did)
      // The page's list may be older than the app's: the read on its way (or one made now) says before the request is used up.
      if (!held && remote.door && readFor !== focusMachine.seq) {
        const seq = focusMachine.seq
        if (asked.current !== seq) {
          asked.current = seq
          // The list's read alone settles the request: the reads a refresh makes after it are not waited for.
          if (!remote.listRead()) void remote.refresh()
          void (remote.listRead() ?? Promise.resolve()).then(() => setReadFor(seq))
        }
        return
      }
      focused.current = focusMachine.seq
      if (held) {
        openBar({ kind: 'remote', did })
        // At Setup, its row lit: a row not there (the reading is newer, or not read) leaves the bar as it is and claims nothing.
        if (need) {
          const seq = focusMachine.seq
          setArrival({ did, need, seq })
          setSetupAsked((n) => n + 1)
          void (remote.listRead() ?? Promise.resolve()).then(() => setArrivalRead(seq))
        }
      } else if (need) closeBar() // a tab's notice never leaves another machine's bar up
      return
    }
    focused.current = focusMachine.seq
    openBar({ kind: 'this' })
  }, [focusMachine, state, remote.door, remote.readFailed, readFor])

  // A page's effect runs once per key (useOnChange), never once per show: each press of a count is its own key.
  useOnChange(() => { if (setupAsked > 0) (setupHeading.current ?? barClose.current)?.focus() }, [setupAsked])
  // Once the list on its way at the arrival is in, a row that is not there is not waited for.
  useOnChange(() => {
    if (!arrival || arrivalRead !== arrival.seq) return
    const m = machines.find((x) => x.did === arrival.did)
    if (!m || !setupModelOf(m)?.rows.some((r) => r.id === arrival.need)) setArrival(null)
  }, [arrivalRead])
  async function onCheck(did: string) {
    say(await remote.check(did), MACHINE_WORDS.done.check)
  }
  // Copy command: exactly the table's text on the clipboard, and nothing the machine printed (shared/machine-setup-rows.ts).
  async function onCopy(text: string) {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      say({ ok: true }, MACHINE_WORDS.done.copy)
    } catch {
      say({ ok: false, code: 'not-copied' }, '')
    }
  }
  async function onRename(did: string, name: string): Promise<boolean> {
    const r = await remote.rename(did, name)
    say(r, MACHINE_WORDS.done.rename)
    return r.ok
  }
  // Remove and Sign out wait for the machine. With another bar open by then, the answer is said and nothing is asked there.
  async function onRemove(m: RemoteMachineView) {
    const forget = removing?.did === m.did && removing.step === 'not-answering'
    const r = await remote.remove(m.did, forget)
    const stillOpen = onScreen(m)
    if (stillOpen && !r.ok && r.notAnswering && !forget) { setRemoving({ did: m.did, step: 'not-answering' }); return }
    if (stillOpen) setRemoving(null)
    say(r, MACHINE_WORDS.done.remove, undefined, nameAway(m, r.ok))
    if (stillOpen && r.ok) closeBar()
  }
  async function onSignOut(m: RemoteMachineView, row: AccountRow, confirmMachineOwn: boolean): Promise<'done' | 'confirm'> {
    // The bar asks its own question, so it must be the same opening of it: one opened again has a new list.
    const asked = barNow.current
    const r = await remote.signOut(m.did, row.id, confirmMachineOwn)
    if (r.needsConfirm && barNow.current === asked) return 'confirm'
    const said: RemoteResult = r.needsConfirm ? { ok: false, code: 'not-signed-out' } : r
    say(said, MACHINE_WORDS.done.signOut, undefined, nameAway(m, said.ok))
    return 'done'
  }

  // Leaving a machine out asks first; ticking it again is taken at once. Main applies it as the settings are saved.
  function onRead(did: string, read: boolean, confirmed = false) {
    if (!read && !confirmed) { setStoppingRead(did); return }
    setStoppingRead(null)
    const others = (leftOut ?? []).filter((d) => d !== did)
    void useSettingsStore.getState().updateSettings({ transcriptsMachinesOff: read ? others : [...others, did] })
  }

  const working = local.busy !== null || remote.busy
  const refreshButton = (
    <span className={`${STRIP_CONTROL_HEIGHT} flex items-center`} data-testid="page-strip-controls">
      <LineButton onClick={() => { void Promise.all([local.refresh(), remote.refresh(), signIns.refresh()]) }} disabled={working} aria-label={MACHINE_ACTIONS.refresh} testId="machines-refresh">
        {MACHINE_ACTIONS.refresh}
      </LineButton>
    </span>
  )

  // ---- The bar ---------------------------------------------------------------
  const shownRemote = others.find((o) => o.m.did === openDid)
  // A card is open: the others step back (the mockup's v7 rule).
  const lit = bar?.kind === 'this' || shownRemote !== undefined
  useEffect(() => {
    // A machine removed elsewhere (or not read yet again) closes its bar.
    if (openDid !== null && state && !state.machines.some((m) => m.did === openDid)) setBar(null)
  }, [openDid, state])

  let barNode: React.ReactNode = null
  if (bar?.kind === 'this') {
    barNode = (
      <RightBar
        mode="machine"
        title={W.thisComputer}
        lead={<Dot tone={thisTone} label={thisWord} />}
        stateWord={thisWord}
        onClose={closeBar}
        label={W.thisComputer}
        testId="machines-bar"
      >
        <ThisComputerBar
          problem={thisProblem}
          {...(local.readFailed ? { onRefresh: () => { void local.refresh() } } : {})}
          rows={thisRows}
          empty={listKnown ? MACHINE_WORDS.noSessions : MACHINE_WORDS.notAvailable}
          busy={working}
          headingRef={runningHeading}
          tools={local.tools}
          toolsFailed={local.toolsFailed}
          accounts={{
            rows: localAccounts,
            open: accountsOpen,
            onToggle: () => setAccountsOpen((o) => !o),
            onOpenAccounts: () => openAccounts(),
            onOpenAccount: (a) => openAccounts(a),
          }}
          helperVersion={helper?.version}
          selfTest={local.selfTest}
          selfTestRunning={local.busy === 'self-test'}
          selfTestJustPassed={justPassed}
          canSelfTest={helperState === 'ready' || helperState === 'failed'}
          onRunSelfTest={() => { void onRunSelfTest() }}
          outlivesApp={helper?.outlivesApp}
          clock={(ms) => timeText(ms, Date.now())}
        />
      </RightBar>
    )
  } else if (shownRemote) {
    const { m, state: st, rows, accountRows } = shownRemote
    const name = machineLabel(m)
    const listed = remote.sessions.find((x) => x.did === m.did)
    barNode = (
      <RightBar
        mode="machine"
        title={name}
        lead={<Dot tone={REMOTE_STATE_TONES[st]} label={REMOTE_STATE_WORDS[st]} />}
        stateWord={REMOTE_STATE_WORDS[st]}
        onClose={closeBar}
        label={name}
        testId="machines-bar"
        closeRef={barClose}
        actions={(
          <>
            <DotsButton className="svc-dots focus-ring" label={`${name}: ${W.actions}`} expanded={barMenu?.did === m.did} onOpen={(b) => setBarMenu((x) => (x?.did === m.did ? null : { did: m.did, at: b }))} testId="machines-bar-menu" />
            {barMenu?.did === m.did && barMenu.at.isConnected && (
              <ItemMenu
                label={`${name}: ${W.actions}`}
                items={machineBarMenu({ inUse: m.inUse, busy: working, read: !(leftOut ?? []).includes(m.did) }, { remove: () => setRemoving({ did: m.did, step: 'ask' }), setRead: (read) => onRead(m.did, read) })}
                at={barMenu.at}
                onClose={() => setBarMenu(null)}
                testId="machines-bar-menu-menu"
              />
            )}
          </>
        )}
      >
        <RemoteBar
          key={m.did}
          name={name}
          address={addressText(m.target)}
          needsCheck={needsCheckOf(m, st, m.lastSeen !== undefined ? seenText(m.lastSeen, remote.now) : null, shownRemote.owner)}
          setup={shownRemote.setup ?? null}
          setupHeadingRef={setupHeading}
          lit={arrival?.did === m.did ? arrival.need : undefined}
          onLitDone={() => setArrival(null)}
          onCopy={(text) => { void onCopy(text) }}
          rows={rows}
          tools={m.tools}
          toolsAge={m.tools && notToday(m.tools.at, remote.now) ? seenText(m.tools.at, remote.now) : null}
          busy={working}
          // Only the user's own Check closes the bar's Check: the owner's tries (a look it runs by itself, on a machine that answers
          // too) show in the state word and leave the button open (REACH41 PR 6, review round 2).
          checking={remote.checking.has(m.did)}
          accounts={{
            rows: accountRows,
            open: accountsOpen,
            onToggle: () => setAccountsOpen((o) => !o),
            onOpenAccounts: () => openAccounts(),
            onOpenAccount: (a) => openAccounts(a),
          }}
          onSignOut={(a, confirm) => onSignOut(m, a, confirm)}
          connection={connectionRowsOf(m, listed)}
          helperVersion={m.helperVersion}
          harnesses={harnessesOf(m)}
          lastSeen={m.lastSeen !== undefined ? seenText(m.lastSeen, remote.now) : null}
          tone={REMOTE_STATE_TONES[st]}
          stateWord={REMOTE_STATE_WORDS[st]}
          onCheck={() => { void onCheck(m.did) }}
          onRename={(n) => onRename(m.did, n)}
          removing={removing?.did === m.did ? removing.step : null}
          signedIn={accountRows.filter((a) => a.signOut).length}
          sameComputerListed={m.sameComputerListed}
          onRemoveConfirm={() => { void onRemove(m) }}
          onRemoveKeep={() => setRemoving(null)}
          read={!(leftOut ?? []).includes(m.did)}
          onRead={(read) => onRead(m.did, read)}
          stoppingRead={stoppingRead === m.did}
          onStopReadConfirm={() => onRead(m.did, false, true)}
          onStopReadKeep={() => setStoppingRead(null)}
        />
      </RightBar>
    )
  } else if (bar?.kind === 'add' && state) {
    const openConfigIds = new Set(openSessions.map((s) => s.configId).filter((x): x is string => !!x))
    const fill = fillItems(state.addMachines, openConfigIds)
    const filledFrom = bar.config ? fill.find((f) => f.configId === bar.config) : undefined
    barNode = (
      <RightBar mode="add-machine" title={MACHINE_ACTIONS.addMachine} onClose={closeAdd} testId="machines-bar">
        <AddMachinePanel
          fill={fill}
          {...(filledFrom ? { initial: filledFrom } : {})}
          passwordConfigs={new Set(configs.filter((c) => c.sshConfig?.hasPassword).map((c) => c.id))}
          addedAt={(host, user, port) => addedAt(state.machines, host, user, port)}
          nameOf={(did) => { const m = state.machines.find((x) => x.did === did); return m ? machineLabel(m) : undefined }}
          onConnect={remote.connect}
          onInstall={remote.install}
          onRename={remote.rename}
          onOpen={(did) => openBar({ kind: 'remote', did })}
          onAdded={(did) => {
            say({ ok: true }, MACHINE_WORDS.done.add)
            if (did) openBar({ kind: 'remote', did })
            else closeBar()
          }}
          onCancel={closeAdd}
        />
      </RightBar>
    )
  }

  return (
    <PageFrame
      icon={headerIcon}
      iconAccent="sky"
      title={W.title}
      context={machinesScopeText(1 + machines.length, running)}
      actions={refreshButton}
      onClose={onClose}
      scrollable={false}
    >
      <div className="relative flex flex-1 min-h-0 min-w-0">
        <div
          ref={listRef}
          className="flex-1 min-w-0 overflow-y-auto px-6 pt-4 pb-8"
          data-cols={oneColumn ? '1' : '2'}
          data-testid="machines-list"
        >
          <ThisComputerCard
            name={computerName}
            kind={kind}
            systemName={systemName}
            arch={system?.arch}
            tone={thisTone}
            word={thisWord}
            current={bar?.kind === 'this'}
            stepBack={lit && bar?.kind !== 'this'}
            rows={thisRows}
            accounts={localAccounts.length}
            tools={local.tools}
            toolsFailed={local.toolsFailed}
            onOpen={() => openBar({ kind: 'this' })}
            onOpenAccounts={() => openBar({ kind: 'this' }, true)}
          />
          {remote.door && (
            <OtherMachines
              state={state}
              readFailed={remote.readFailed}
              machines={others}
              context={context}
              onContext={setContext}
              oneColumn={oneColumn}
              current={openDid}
              lit={lit}
              adding={bar?.kind === 'add'}
              now={remote.now}
              onOpen={(did) => openBar({ kind: 'remote', did })}
              onOpenAccounts={(did) => openBar({ kind: 'remote', did }, true)}
              onOpenSetup={(did) => { openBar({ kind: 'remote', did }); setSetupAsked((n) => n + 1) }}
              onCheck={(did) => { void onCheck(did) }}
              onRename={onRename}
              onAdd={() => (bar?.kind === 'add' ? closeAdd() : openBar({ kind: 'add' }))}
              addRef={addButton}
              onRefresh={() => { void remote.refresh() }}
            />
          )}
        </div>
        {barNode && <div className="flex shrink-0 min-h-0" data-testid="machines-bar-host">{barNode}</div>}
        <PageToast toast={toast} onGone={gone} />
      </div>
    </PageFrame>
  )
}
