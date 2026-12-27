// "Set up this machine" (2.1.3-beta.45, the approved drawing): a saved remote config of an older version, at its first
// start, or a tab's button. The name, what setting up adds, one press; the sessions then start by themselves. It reads
// the machine's record (stores/machineSetupStore.ts), as page 2's row does, so it finds a set-up as it is. Its look is
// look/MachineWindowLook.tsx.
import React from 'react'
import { useDialogEscape } from '../components/ui/Dialog'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import { MachineWindowLook } from './look/MachineWindowLook'
import { useMachineLooks } from './machine-look'

function Window({ target }: { target: string }) {
  const { looks, calls } = useMachineLooks([target])
  // Escape or Cancel while ssh asks ends the step; while a step runs on its own it goes on, and the sessions start when
  // it is done. Otherwise nothing starts.
  const close = () => {
    const record = useMachineSetupStore.getState().records[target]
    if (!record) return
    const asks = !!record.question
    const running = record.state.kind === 'working'
    if (asks) useMachineSetupStore.getState().stop(target)
    useMachineSetupStore.getState().closeWindow(target, running && !asks)
  }
  useDialogEscape(close)
  return looks[0] ? <MachineWindowLook m={looks[0]} calls={calls} onCancel={close} /> : null
}

export function SetUpMachineDialog({ suppressed = false }: { suppressed?: boolean }) {
  const target = useMachineSetupStore((s) => s.windows[0] ?? null)
  if (!target || suppressed) return null
  return <Window key={target} target={target} />
}
