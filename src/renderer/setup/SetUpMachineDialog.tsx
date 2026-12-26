// "Set up this machine" (2.1.3-beta.45, the approved drawing): a saved remote config of an older version, at its first
// start, or a tab's button. The name, what setting up adds, one press; the sessions then start by themselves. It reads
// the machine's record (stores/machineSetupStore.ts), as page 2's row does, so it finds a set-up as it is.
import React from 'react'
import { DialogBody, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../components/ui/Dialog'
import { useMachineSetupStore, type MachineRecord } from '../stores/machineSetupStore'
import { MachineSteps } from './MachineCard'
import { CANCEL, CLOSE, HELPER_LINE, MACHINE_NAME_LABEL, NAME_MAX, SET_UP_AND_START, UNSUPPORTED_TITLE, WAITING_FOR, WINDOW_TITLE } from './update-words'
import './setup.css'
import './update.css'

function Window({ record }: { record: MachineRecord }) {
  const { target, state, question, name } = record
  const { setName, stop, closeWindow } = useMachineSetupStore.getState()
  const working = state.kind === 'working'
  // Escape or Cancel while ssh asks ends the step; while a step runs on its own it goes on, and the sessions start when
  // it is done. Otherwise nothing starts.
  const close = () => {
    if (question) stop(target)
    closeWindow(target, working && !question)
  }
  useDialogEscape(close)
  const no = state.kind === 'unsupported'
  const configs = [...new Map(record.starts.map((s) => [s.config.id, s.config.label])).entries()]
  return (
    <DialogOverlay testId="set-up-machine">
      <DialogPanel labelledBy="set-up-machine-title" width="w-full" style={{ maxWidth: '30rem' }}>
        <DialogHeader titleId="set-up-machine-title" title={no ? UNSUPPORTED_TITLE : WINDOW_TITLE} />
        <DialogBody>
          <div className="setup-root up-window">
            <input
              className="up-name" aria-label={MACHINE_NAME_LABEL} value={name} maxLength={NAME_MAX} spellCheck={false} data-testid="set-up-name"
              onChange={(e) => setName(target, e.target.value)} onBlur={() => { if (!name.trim()) setName(target, record.startingName) }}
              disabled={working || state.kind === 'done'}
            />
            <div className="up-addr">{record.user} at {record.host}</div>
            <div className="up-wait">{WAITING_FOR}<span className="up-chips">{configs.map(([id, label]) => <span key={id} className="up-chip">{label}</span>)}</span></div>
            {!no && <p className="up-note">{HELPER_LINE}</p>}
            <div className="up-steps"><MachineSteps record={record} primary button={SET_UP_AND_START} /></div>
          </div>
        </DialogBody>
        {(!working || question) && (
          <DialogFooter>
            <button type="button" className="setup-stopb" data-testid="set-up-cancel" onClick={close}>{no ? CLOSE : CANCEL}</button>
          </DialogFooter>
        )}
      </DialogPanel>
    </DialogOverlay>
  )
}

export function SetUpMachineDialog({ suppressed = false }: { suppressed?: boolean }) {
  const record = useMachineSetupStore((s) => (s.windows[0] ? s.records[s.windows[0]] ?? null : null))
  if (!record || suppressed) return null
  return <Window key={record.target} record={record} />
}
