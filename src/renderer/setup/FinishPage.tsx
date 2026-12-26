// Page 2 of "after an update", "Finish setting up" (2.1.3-beta.45, the approved drawing): only what is left to do,
// machines first, then the assistants, this computer's name and the rows only an update has. Nothing here holds a
// session back: the button on opens them whatever is left.
import React, { useCallback, useState } from 'react'
import { AddProviderAccountDialog } from '../components/settings/accounts/AddProviderAccountDialog'
import { providerView, selectProviderAccounts, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useSettingsStore } from '../stores/settingsStore'
import type { FirstSetupScreen } from '../../shared/first-setup'
import { AssistantRow } from './AssistantRow'
import { MachineCard } from './MachineCard'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import type { MachineState } from './machine-setup'
import { SetupPage } from './SetupPage'
import { LogsRow, NameRow, ScreenRow, TranscriptsRow } from './UpdateRows'
import { firstUserOf, type MachineRow } from './finish-rows'
import type { Assistants } from './useAssistants'
import { ALL_SET, FINISH_HEADING, OPEN_SESSIONS, SET_UP_BOTH, TOO_OLD_FOR_TWO, setUpAll, usesIt } from './update-words'
import { useConfigStore } from '../stores/configStore'
import { tryGetRendererProvider } from '../providers/core'
import './update.css'

export interface FinishRows {
  machines: MachineRow[]
  /** The assistants that had a row when the page opened. */
  assistants: string[]
  askName: boolean
  askTold: boolean
  logsBytes: number
  screen: FirstSetupScreen | null
}

/** One key for each row, in the order the page lists them when they are all found at once. */
export const rowKeys = (r: FinishRows): string[] => [
  ...r.machines.map((m) => `m:${m.target}`), ...r.assistants.map((id) => `a:${id}`),
  ...(r.askName ? ['name'] : []), ...(r.askTold ? ['told'] : []), ...(r.logsBytes > 0 ? ['logs'] : []), ...(r.screen ? ['screen'] : []),
]

export const hasRows = (r: FinishRows): boolean => rowKeys(r).length > 0

export interface FinishPageProps {
  rows: FinishRows
  /** The rows in the order they stand: a row found later comes last. */
  order: readonly string[]
  /** A read is still open. */
  reading: boolean
  assistants: Assistants
  step: number
  steps: number
  /** Not given: the page has no Back. */
  onBack?: () => void
  /** The sessions come back: the typed name is kept first. */
  onOpen: () => void
}


/** The states a press brings further with nothing typed: Set up both and Set up all count and run exactly these. */
const pressable = (s: MachineState): boolean => s.kind === 'ready' || s.kind === 'silent' || s.kind === 'helper'

export function FinishPage({ rows, order, reading, assistants, step, steps, onBack, onOpen }: FinishPageProps) {
  const saved = useSettingsStore((s) => s.settings.localMachineName)
  const configs = useConfigStore((s) => s.configs)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const [name, setName] = useState(saved)
  const records = useMachineSetupStore((s) => s.records)

  React.useEffect(() => {
    if (!rows.askName || name) return
    let gone = false
    void window.electronAPI.firstSetup.computerName().then((n) => { if (!gone) setName((now) => now || n.slice(0, 40)) }).catch(() => undefined)
    return () => { gone = true }
  }, [rows.askName]) // eslint-disable-line react-hooks/exhaustive-deps

  const keepName = useCallback(() => {
    if (rows.askName && name.trim()) void useSettingsStore.getState().updateSettings({ localMachineName: name.trim() })
  }, [rows.askName, name])

  const stateOf = (target: string): MachineState => records[target]?.state ?? { kind: 'ready' }
  const open = rows.machines.filter((m) => !['working', 'done', 'unsupported'].includes(stateOf(m.target).kind))
  const running = rows.machines.some((m) => stateOf(m.target).kind === 'working')
  const assistantRows = assistants.rows.filter((r) => rows.assistants.includes(r.id))
  const assistantsLeft = assistantRows.some((r) => r.view.state !== 'ready')
  const machinesLeft = rows.machines.some((m) => !['done', 'unsupported'].includes(stateOf(m.target).kind))
  const settled = !reading && !machinesLeft && !assistantsLeft && (rows.machines.length > 0 || rows.assistants.length > 0)
  const eligible = rows.machines.filter((m) => pressable(stateOf(m.target)))
  const all = eligible.length >= 2 ? (eligible.length === 2 ? SET_UP_BOTH : setUpAll(eligible.length)) : null
  const setUpEvery = () => { for (const m of eligible) void useMachineSetupStore.getState().run(m.target) }

  const assistantRow = (key: string) => {
    const row = assistantRows.find((r) => `a:${r.id}` === key)
    if (!row) return null
    const user = firstUserOf(row.id, configs)
    const twoOrMore = selectProviderAccounts(snapshot, row.id).filter((a) => a.lifecycle === 'active').length >= 2
    // What uses it is said on the row whatever it asks; a too old program says for what, where only several accounts need it.
    const said = row.view.state !== 'ready' && user ? { ...row.view, extra: [row.view.extra, usesIt(user)].filter(Boolean).join(' ') } : row.view
    const view = said.state === 'update' && twoOrMore && (tryGetRendererProvider(row.id)?.versionFloorFromAccounts ?? 0) > 1 ? { ...said, f2: TOO_OLD_FOR_TWO } : said
    return (
      <AssistantRow key={key} row={{ ...row, view }} provider={providerView(snapshot, row.id)}
        onPress={() => { if (view.action) assistants.press(row.id, view.action.do) }} onStop={() => assistants.stop(row.id)} onWay={(m) => assistants.way(row.id, m)} />
    )
  }

  return (
    <SetupPage id="finish" heading={settled ? ALL_SET : FINISH_HEADING} step={step} steps={steps} wide
      onBack={onBack ? () => { keepName(); onBack() } : undefined}
      nextWord={OPEN_SESSIONS} quiet={machinesLeft || assistantsLeft}
      onNext={() => { keepName(); onOpen() }}
      beforeNext={all && !running ? <button type="button" className="setup-cta up-main-cta" data-testid="finish-set-up-all" onClick={setUpEvery}>{all}</button> : undefined}
    >
      <div className="up-fin" data-testid="update-finish">
        {order.map((key) => {
          if (key.startsWith('m:')) {
            const target = key.slice(2)
            return <MachineCard key={key} target={target} first={order.find((k) => k.startsWith('m:')) === key} primary={open.length === 1 && open[0].target === target} />
          }
          if (key.startsWith('a:')) return assistantRow(key)
          if (key === 'name') return <NameRow key={key} value={name} onChange={setName} />
          if (key === 'told') return <TranscriptsRow key={key} />
          if (key === 'logs') return <LogsRow key={key} bytes={rows.logsBytes} />
          return rows.screen ? <ScreenRow key={key} screen={rows.screen} /> : null
        })}
      </div>
      {assistants.dialog && (
        <AddProviderAccountDialog provider={assistants.dialog.provider} initialMethod={assistants.dialog.method} overlayZ="z-[110]" onClose={assistants.closeDialog} />
      )}
    </SetupPage>
  )
}
