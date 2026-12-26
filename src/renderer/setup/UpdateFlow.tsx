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
import { FinishPage, hasRows, type FinishRows } from './FinishPage'
import { WhatsNewPage } from './WhatsNewPage'
import { useAssistants } from './useAssistants'
import { assistantDue, assistantsSettled, firstUserOf, machineRows, type WaitingSession } from './finish-rows'
import { markDone, markShown, type UpdateDue } from './update-due'

export interface UpdateFlowProps {
  due: UpdateDue
  current: string
  /** The saved sessions about to come back; null until they are read. */
  sessions: readonly WaitingSession[] | null
  onDone: () => void
}

interface Facts {
  setUp: ReadonlySet<string>
  logsBytes: number
  screen: FirstSetupScreen | null
}

/** What page 2 asks of main once, when the flow opens. A read that fails leaves its row out. */
async function readFacts(): Promise<Facts> {
  const [remote, logs, screen] = await Promise.all([
    window.electronAPI.machines.remote.state().catch(() => null),
    window.electronAPI.logsWipe.detect().catch(() => null),
    window.electronPlatform === 'darwin' ? window.electronAPI.firstSetup.screen().catch(() => null) : Promise.resolve(null),
  ])
  return {
    setUp: new Set((remote?.machines ?? []).map((m) => m.target)),
    logsBytes: logs?.present ? logs.totalBytes : 0,
    screen: screen && screen.state !== 'allowed' ? screen : null,
  }
}

export function UpdateFlow({ due, current, sessions, onDone }: UpdateFlowProps) {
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
  const [facts, setFacts] = useState<Facts | null>(null)
  const [page, setPage] = useState<'new' | 'finish'>(due.page)
  // What the rows are decided on is taken once: a row that is done keeps its place with its tick.
  const atStart = useRef({ askName: !computer.trim() })
  // Once the notice is due it stays a row of this page, pressed or not; it becomes due when an assistant is switched on.
  const askTold = useRef(false)
  askTold.current ||= toldDue
  const seenDue = useRef<Set<string>>(new Set())
  const done = useRef(false)
  const pageTwoSeen = useRef(false)

  useEffect(() => {
    useAppMetaStore.getState().update(markShown(current, due.page, due.again))
    void readFacts().then(setFacts)
    // The one-time plan of the earlier machines page is read so that its mark is written when nothing is left.
    void window.electronAPI.upgradeMove.plan().catch(() => undefined)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const settings = useSettingsStore.getState().settings
  const accountsOf = (id: ProviderId) => selectProviderAccounts(useProviderAccountsStore.getState().snapshot, id).filter((a) => a.lifecycle === 'active').length
  for (const r of assistants.rows) if (assistantDue(r, configs, settings, accountsOf(r.id))) seenDue.current.add(r.id)
  const known = facts !== null && sessions !== null && assistantsSettled(listRead, assistants.rows, configs)
  const rows: FinishRows = useMemo(() => ({
    machines: facts && sessions ? machineRows(sessions, configs, facts.setUp) : [],
    assistants: [...seenDue.current],
    askName: atStart.current.askName,
    askTold: askTold.current,
    logsBytes: facts?.logsBytes ?? 0,
    screen: facts?.screen ?? null,
  }), [facts, sessions, configs, assistants.rows])
  // Each row's machine has its record from here on, kept as it is where there is one.
  useEffect(() => { useMachineSetupStore.getState().know(rows.machines) }, [rows.machines])

  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    // A person who was on page 2 with the Transcripts row has been told, pressed or not: no window says it again.
    if (pageTwoSeen.current && askTold.current) void useSettingsStore.getState().updateSettings({ loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION })
    useAppMetaStore.getState().update(markDone(current))
    void window.electronAPI.upgradeMove.answer({ kind: 'pass', notReached: [] }).catch(() => undefined)
    onDone()
  }, [current, onDone])

  // Shown page 2 on a later start with nothing left: the flow is over.
  const nothing = known && !hasRows(rows)
  const opened = useRef(due.page)
  useEffect(() => { if (opened.current === 'finish' && nothing) finish() }, [nothing, finish])

  const two = !nothing
  if (page === 'finish' && !nothing) pageTwoSeen.current = true
  if (page === 'new') {
    return (
      <WhatsNewPage road={due.road} seen={due.seen} current={current} step={1} steps={two ? 2 : 1}
        onNext={() => {
          if (!two) { finish(); return }
          useAppMetaStore.getState().update(markShown(current, 'finish', false))
          setPage('finish')
        }} />
    )
  }
  return (
    <FinishPage rows={rows} assistants={assistants} step={due.page === 'finish' ? 1 : 2} steps={due.page === 'finish' ? 1 : 2}
      onBack={due.page === 'finish' ? undefined : () => setPage('new')} onOpen={finish} />
  )
}
