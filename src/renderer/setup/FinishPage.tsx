// Page 2 of "after an update", "Finish setting up" (2.1.3-beta.45, the approved drawing): only what is left to do,
// machines first, then the assistants, this computer's name and the rows only an update has. Nothing here holds a
// session back: the button on opens them whatever is left. The page's look is look/FinishLook.tsx; this place says
// what stands on it and which one button is blue.
import React, { useCallback, useEffect, useState } from 'react'
import { AddProviderAccountDialog } from '../components/settings/accounts/AddProviderAccountDialog'
import { WindowControls } from '../components/WindowControls'
import { providerView, selectProviderAccounts, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useConfigStore } from '../stores/configStore'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import { useResolvedTheme } from '../hooks/useThemeController'
import { LOGGING_CONSENT_VERSION, loggingConsentDue } from '../utils/logging-consent'
import type { FirstSetupScreen } from '../../shared/first-setup'
import type { SignInMethod } from '../../shared/providers'
import { compareVersions } from '../../shared/version-order'
import type { ToldRows } from './update-due'
import { FinishLook } from './look/FinishLook'
import type { Blue, MachineLook, SubLook } from './look/types'
import { sessionLook, useMachineLooks } from './machine-look'
import { assistantLook } from './assistant-look'
import { firstConfigOf, sizeText, targetOf, type MachineRow, type WaitingSession } from './finish-rows'
import type { Assistants } from './useAssistants'
import { ALL_SET, FINISH_HEADING, NAME_MAX, SET_UP_BOTH, setUpAll } from './update-words'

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

/** Is there a row that opens the page by itself? The old logs and screen recording do only the first time they are
 *  shown, and for the rest of that version; a permission a policy blocks never does. */
export const opensPage = (r: FinishRows, told: ToldRows, current: string): boolean => rowKeys(r).some((key) => {
  if (key !== 'logs' && key !== 'screen') return true
  if (key === 'screen' && r.screen?.state === 'blocked') return false
  const first = told[key]
  return first === undefined || compareVersions(first, current) === 0
})

/** Where the deleting of the old logs stands: held above the page, so Back and forward find it as it is. */
export type LogsState = 'open' | 'deleting' | 'done'

export interface FinishPageProps {
  rows: FinishRows
  /** A read is still open. */
  reading: boolean
  assistants: Assistants
  /** The saved sessions about to come back. */
  sessions: readonly WaitingSession[]
  logs: LogsState
  onLogsDelete: () => void
  /** System Settings was opened for the screen recording. */
  screenOpened: boolean
  onScreen: (step: 'allow' | 'settings' | 'reopen') => void
  step: number
  steps: number
  /** Not given: the page has no Back. */
  onBack?: () => void
  /** The sessions come back: the typed name is kept first. */
  onOpen: () => void
}

/** The states a press brings further with nothing typed: Set up both and Set up all count and run exactly these. */
const pressable = (m: MachineLook): boolean => m.state.kind === 'ready' || m.state.kind === 'silent' || m.state.kind === 'helper' || m.state.kind === 'passphrase'
/** Nothing more for this row. */
const settledMachine = (m: MachineLook): boolean => m.state.kind === 'done' || m.state.kind === 'unsupported'
const SCREEN_STATE = { none: 'open', blocked: 'blocked', allowed: 'done' } as const

export function FinishPage(p: FinishPageProps) {
  const { rows, reading, assistants, sessions, step, steps, onBack, onOpen } = p
  const saved = useSettingsStore((s) => s.settings.localMachineName)
  const toldDue = useSettingsStore((s) => loggingConsentDue(s.settings))
  const configs = useConfigStore((s) => s.configs)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const theme = useResolvedTheme()
  const [name, setName] = useState(saved)
  /** The computer's own name, as the system has it. */
  const [ownName, setOwnName] = useState('')

  useEffect(() => {
    if (!rows.askName) return
    let gone = false
    void window.electronAPI.firstSetup.computerName().then((n) => {
      if (gone) return
      setOwnName(n.slice(0, NAME_MAX))
      setName((now) => now || n.slice(0, NAME_MAX))
    }).catch(() => undefined)
    return () => { gone = true }
  }, [rows.askName]) // eslint-disable-line react-hooks/exhaustive-deps

  // An emptied field stands for the computer's own name, as when it is left (Enter leaves the page before that).
  const keepName = useCallback(() => {
    const kept = name.trim() || (ownName || saved).trim()
    if (rows.askName && kept) void useSettingsStore.getState().updateSettings({ localMachineName: kept })
  }, [rows.askName, name, ownName, saved])

  const { looks: machines, calls } = useMachineLooks(rows.machines.map((m) => m.target))
  const assistantRows = rows.assistants.flatMap((id) => assistants.rows.filter((r) => r.id === id))
  const assistantCards = assistantRows.map((row) => assistantLook(row, {
    user: firstConfigOf(row.id, configs),
    provider: providerView(snapshot, row.id),
    severalAccounts: selectProviderAccounts(snapshot, row.id).filter((a) => a.lifecycle === 'active').length >= 2,
    theme,
  }))

  // What still waits for the person, machines first. A row at work waits for nobody; one that asks does.
  const left = [
    ...machines.filter((m) => !settledMachine(m)).map((m) => ({ id: m.id, busy: m.state.kind === 'working' && !m.question, together: pressable(m) })),
    ...assistantCards.filter((a) => !a.done).map((a) => ({ id: a.id, busy: !a.action || !!a.action.busy, together: false })),
  ]
  const idle = left.filter((r) => !r.busy)
  const running = machines.some((m) => m.state.kind === 'working')
  const together = left.filter((r) => r.together)
  const all = together.length >= 2 && !running ? (together.length === 2 ? SET_UP_BOTH : setUpAll(together.length)) : null
  // Exactly one button is blue: the one for every machine, else the first row that waits, else the way on.
  const blue: Blue = all ? { all } : idle[0] ? { row: idle[0].id } : left.length === 0 ? 'open' : { row: '' }
  const lead = idle[0]?.id ?? left[0]?.id ?? (rows.askName && rowKeys(rows).length === 1 ? 'name' : '')
  const settled = !reading && left.length === 0 && machines.length + assistantCards.length > 0

  // The name as typed stands on the header of a session that runs on this computer.
  const here = sessions.find((s) => !targetOf(configs.find((c) => c.id === s.configId)))
  const hereConfig = here ? configs.find((c) => c.id === here.configId) : configs.find((c) => !targetOf(c))
  const sample = here ?? (hereConfig ? { id: hereConfig.id, label: hereConfig.label } : undefined)
  const sampleCard = sample ? sessionLook(sample, hereConfig, theme) : undefined

  const screen = rows.screen
  const subs: SubLook[] = [
    ...(rows.askTold ? [{ kind: 'transcripts' as const, done: !toldDue }] : []),
    ...(rows.logsBytes > 0 ? [{ kind: 'logs' as const, size: sizeText(rows.logsBytes), state: p.logs }] : []),
    ...(screen ? [{ kind: 'screen' as const, state: screen.state === 'asked' ? (p.screenOpened ? 'reopen' as const : 'how' as const) : SCREEN_STATE[screen.state], olderMac: screen.older }] : []),
  ]

  return (
    <>
      <FinishLook
        heading={settled ? ALL_SET : FINISH_HEADING}
        mac={window.electronPlatform === 'darwin'}
        platform={window.electronPlatform}
        windowControls={<WindowControls />}
        dots={{ at: step, of: steps }}
        computer={{ name, own: ownName || saved, askName: rows.askName, sample: sampleCard ? { name: sampleCard.name, color: sampleCard.color } : undefined, subs }}
        machines={machines}
        assistants={assistantCards}
        blue={blue}
        lead={lead}
        calls={{
          ...calls,
          onComputerName: (typed) => setName(typed),
          onAssistant: (id) => {
            const row = assistantRows.find((r) => r.id === id)
            if (row?.view.action) assistants.press(row.id, row.view.action.do)
          },
          onAssistantStop: (id) => { const row = assistantRows.find((r) => r.id === id); if (row) assistants.stop(row.id) },
          onAssistantWay: (id, way) => { const row = assistantRows.find((r) => r.id === id); if (row) assistants.way(row.id, way as SignInMethod) },
          onTranscriptsOk: () => { void useSettingsStore.getState().updateSettings({ loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION }) },
          onLogsDelete: p.onLogsDelete,
          onScreen: p.onScreen,
          onSetUpAll: () => { for (const r of together) void useMachineSetupStore.getState().run(r.id) },
          onOpen: () => { keepName(); onOpen() },
          onBack: onBack ? () => { keepName(); onBack() } : undefined,
        }}
      />
      {assistants.dialog && (
        <AddProviderAccountDialog provider={assistants.dialog.provider} initialMethod={assistants.dialog.method} overlayZ="z-[110]" onClose={assistants.closeDialog} />
      )}
    </>
  )
}
