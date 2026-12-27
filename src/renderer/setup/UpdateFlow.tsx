// "After an update" (2.1.3-beta.45, the approved drawing): what is new, one page; "Finish setting up", only when
// something is left to do; then the sessions, under the Restoring cover that exists. It is one boot turn over the app:
// the sessions no row is about start behind it while the person reads. The marks say where it is, so a close shows
// that page once more (update-due.ts).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppMetaStore } from '../stores/appMetaStore'
import { useConfigStore } from '../stores/configStore'
import { useSettingsStore } from '../stores/settingsStore'
import { PROVIDER_ANSWERED_SETTING, selectProviderAccounts, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { switchAssistant } from '../onboarding/save-provider-choice'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import { LOGGING_CONSENT_VERSION, loggingConsentDue } from '../utils/logging-consent'
import type { ProviderId } from '../../shared/providers'
import type { FirstSetupScreen } from '../../shared/first-setup'
import { FinishPage, opensPage, rowKeys, type FinishRows, type LogsState } from './FinishPage'
import { WhatsNewPage } from './WhatsNewPage'
import { picksFor } from './update-words'
import { useAssistants } from './useAssistants'
import { assistantDue, assistantsSettled, firstUserOf, machineRows, type WaitingSession } from './finish-rows'
import { markDone, markShown, readUpdateMark, type ToldRows, type UpdateDue } from './update-due'

export interface UpdateFlowProps {
  due: UpdateDue
  current: string
  /** The saved sessions about to come back; null until they are read. */
  sessions: readonly WaitingSession[] | null
  onDone: () => void
  /** False while the splash stands: the reads run, nothing is drawn. */
  shown?: boolean
}

interface Facts {
  /** Null until the machines are read. */
  setUp: ReadonlySet<string> | null
  logsBytes: number | null
  /** Undefined until read. */
  screen: FirstSetupScreen | null | undefined
}
const NOTHING_READ: Facts = { setUp: null, logsBytes: null, screen: undefined }

/** How long a press, or a start that opens on page 2, waits for reads that are still open. */
const WAIT_FOR_READS_MS = 2000

/** What page 2 asks of main once; each read answers on its own. A read that fails leaves its row out. */
function readFacts(tell: (part: Partial<Facts>) => void): void {
  void window.electronAPI.machines.remote.state().catch(() => null).then((r) => tell({ setUp: new Set((r?.machines ?? []).map((m) => m.target)) }))
  void window.electronAPI.logsWipe.detect().catch(() => null).then((l) => tell({ logsBytes: l?.present ? l.totalBytes : 0 }))
  if (window.electronPlatform !== 'darwin') tell({ screen: null })
  else void window.electronAPI.firstSetup.screen().catch(() => null).then((s) => tell({ screen: s && s.state !== 'allowed' ? s : null }))
}

export function UpdateFlow({ due, current, sessions, onDone, shown = true }: UpdateFlowProps) {
  const configs = useConfigStore((s) => s.configs)
  const computer = useSettingsStore((s) => s.settings.localMachineName)
  // An assistant that was never answered for, and that this computer uses, is on: what was working goes on working,
  // and the question of an earlier build is not asked. Switched on first, looked at after.
  const switchOnIfUsed = useCallback(async (id: ProviderId) => {
    const answered = PROVIDER_ANSWERED_SETTING[id]
    if (!answered || useSettingsStore.getState().settings[answered] === true) return
    const snapshot = useProviderAccountsStore.getState().snapshot
    const used = firstUserOf(id, useConfigStore.getState().configs) !== null || selectProviderAccounts(snapshot, id).some((a) => a.lifecycle === 'active')
    if (used) await switchAssistant(id, true)
  }, [])
  const assistants = useAssistants(switchOnIfUsed)
  const toldDue = useSettingsStore((s) => loggingConsentDue(s.settings))
  const listRead = useProviderAccountsStore((s) => s.snapshot !== null)
  const [facts, setFacts] = useState<Facts>(NOTHING_READ)
  // Page 1 with no line for this person has nothing to say and is not shown: the flow opens on page 2.
  const [opening] = useState<'new' | 'finish'>(() => (due.page === 'new' && picksFor(due.road, due.seen).length === 0 ? 'finish' : due.page))
  const [page, setPage] = useState(opening)
  // What the rows are decided on is taken once: a row that is done keeps its place with its tick.
  const atStart = useRef({ askName: !computer.trim() })
  // Once the notice is due it stays a row of this page, pressed or not; it becomes due when an assistant is switched on.
  const askTold = useRef(false)
  askTold.current ||= toldDue
  const seenDue = useRef<Set<string>>(new Set())
  const done = useRef(false)
  const pageTwoSeen = useRef(false)
  // The rows page 2 has shown before, read once; what this flow shows is added to it.
  const told = useRef<ToldRows | undefined>(undefined)
  told.current ??= readUpdateMark(useAppMetaStore.getState().meta.updateFlow)?.told ?? {}

  useEffect(() => {
    readFacts((part) => setFacts((f) => ({ ...f, ...part })))
    // The one-time plan of the earlier machines page is read so that its mark is written when nothing is left.
    void window.electronAPI.upgradeMove.plan().catch(() => undefined)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Marked when it shows: closed while the splash stands, the next start shows it as this one would have.
  const marked = useRef(false)
  useEffect(() => {
    if (!shown || marked.current) return
    marked.current = true
    useAppMetaStore.getState().update(markShown(current, opening, due.again, told.current))
  }, [shown]) // eslint-disable-line react-hooks/exhaustive-deps

  const settings = useSettingsStore.getState().settings
  const accountsOf = (id: ProviderId) => selectProviderAccounts(useProviderAccountsStore.getState().snapshot, id).filter((a) => a.lifecycle === 'active').length
  for (const r of assistants.rows) if (assistantDue(r, configs, settings, accountsOf(r.id))) seenDue.current.add(r.id)
  const known = facts.setUp !== null && facts.logsBytes !== null && facts.screen !== undefined && sessions !== null && assistantsSettled(listRead, assistants.rows, configs)
  const rows: FinishRows = useMemo(() => ({
    machines: facts.setUp && sessions ? machineRows(sessions, configs, facts.setUp) : [],
    assistants: [...seenDue.current],
    askName: atStart.current.askName,
    askTold: askTold.current,
    logsBytes: facts.logsBytes ?? 0,
    screen: facts.screen ?? null,
  }), [facts, sessions, configs, assistants.rows])
  // Rows found once page 2 has opened come in below the others, and nothing that stands moves.
  const order = useRef<string[]>([])
  const present = rowKeys(rows)
  order.current = pageTwoSeen.current
    ? [...order.current.filter((k) => present.includes(k)), ...present.filter((k) => !order.current.includes(k))]
    : present
  // Each row's machine has its record from here on, kept as it is where there is one.
  useEffect(() => { useMachineSetupStore.getState().know(rows.machines) }, [rows.machines])

  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    // A person who was on page 2 with the Transcripts row has been told, pressed or not: no window says it again.
    if (pageTwoSeen.current && askTold.current) void useSettingsStore.getState().updateSettings({ loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION })
    useAppMetaStore.getState().update(markDone(current, told.current))
    void window.electronAPI.upgradeMove.answer({ kind: 'pass', notReached: [] }).catch(() => undefined)
    onDone()
  }, [current, onDone])

  // Page 2 is due for a row that opens it; once it has been shown it stays.
  const due2 = useCallback((r: FinishRows) => pageTwoSeen.current || opensPage(r, told.current ?? {}, current), [current])
  const inHand = due2(rows)
  const nothing = known && !inHand
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  // The rows only an update has keep where they stand while the person goes back and forward.
  const [logs, setLogs] = useState<LogsState>('open')
  const deleteLogs = useCallback(async () => {
    setLogs('deleting')
    // A delete that failed leaves the files, and the next start finds them again. No name is given from the window.
    try { await window.electronAPI.logsWipe.confirm(); setLogs('done') } catch { setLogs('open') }
  }, [])
  const [screenOpened, setScreenOpened] = useState(false)
  const screenStep = useCallback(async (step: 'allow' | 'settings' | 'reopen') => {
    try {
      if (step === 'allow') { const screen = await window.electronAPI.firstSetup.askScreen(); setFacts((f) => ({ ...f, screen })) }
      else if (step === 'settings') { await window.electronAPI.firstSetup.openScreenSettings(); setScreenOpened(true) }
      else await window.electronAPI.firstSetup.reopen()
    } catch { /* the row stays as it was */ }
  }, [])

  // Page 2 never stands empty: with nothing left once every read has answered, the flow is over.
  useEffect(() => { if (page === 'finish' && nothing) finish() }, [page, nothing, finish])

  const [waiting, setWaiting] = useState(false)
  const go = useCallback(() => {
    setWaiting(false)
    if (!due2(rowsRef.current)) { finish(); return }
    useAppMetaStore.getState().update(markShown(current, 'finish', false, told.current))
    setPage('finish')
  }, [current, finish, due2])
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => { if (waiting && known) goRef.current() }, [waiting, known])
  // A press while a read is open waits this long, then takes what is in hand. A start that opens on page 2 waits the same.
  useEffect(() => {
    if (!waiting) return
    const late = setTimeout(() => goRef.current(), WAIT_FOR_READS_MS)
    return () => clearTimeout(late)
  }, [waiting])
  useEffect(() => {
    if (!shown || opening !== 'finish') return
    const late = setTimeout(() => { if (!due2(rowsRef.current)) goRef.current() }, WAIT_FOR_READS_MS)
    return () => clearTimeout(late)
  }, [shown])

  // What page 2 shows is kept with the mark as it is drawn, so a close keeps it too.
  useEffect(() => {
    if (!shown || page !== 'finish' || !inHand) return
    const add: ToldRows = {}
    if (rows.logsBytes > 0 && !told.current?.logs) add.logs = current
    if (rows.screen && rows.screen.state !== 'blocked' && !told.current?.screen) add.screen = current
    if (!Object.keys(add).length) return
    told.current = { ...told.current, ...add }
    const mark = readUpdateMark(useAppMetaStore.getState().meta.updateFlow)
    useAppMetaStore.getState().update(markShown(current, 'finish', mark?.again === true, told.current))
  }, [shown, page, inHand, rows, current])

  if (!shown) return null
  if (page === 'new') {
    return (
      <WhatsNewPage road={due.road} seen={due.seen} current={current} step={1} steps={nothing ? 1 : 2} busy={waiting}
        onNext={() => { if (known) go(); else setWaiting(true) }} />
    )
  }
  if (!inHand) return null
  pageTwoSeen.current = true
  return (
    <FinishPage rows={rows} order={order.current} reading={!known} assistants={assistants} sessions={sessions ?? []} step={opening === 'finish' ? 1 : 2} steps={opening === 'finish' ? 1 : 2}
      logs={logs} onLogsDelete={() => { void deleteLogs() }} screenOpened={screenOpened} onScreen={(step) => { void screenStep(step) }}
      onBack={opening === 'finish' ? undefined : () => setPage('new')} onOpen={finish} />
  )
}
