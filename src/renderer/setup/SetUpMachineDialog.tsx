// "Set up this machine" (2.1.3-beta.45, the approved drawing): a saved remote config of an older version, at its first
// start. The name, what setting up adds, one press; the session then starts by itself. A machine already set up under
// its address never comes here, also when another config names it.
import React, { useCallback, useState } from 'react'
import { DialogBody, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../components/ui/Dialog'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useSetUpMachineStore, type SetUpAsk } from '../stores/setUpMachineStore'
import { startingName, targetOf, type Target } from './finish-rows'
import { MachineSteps } from './MachineCard'
import { useMachineSetup } from './useMachineSetup'
import { CANCEL, HELPER_LINE, MACHINE_NAME_LABEL, NAME_MAX, SET_UP_AND_START, UNSUPPORTED_TITLE, WAITING_FOR, WINDOW_TITLE } from './update-words'
import './setup.css'
import './update.css'

function Window({ ask, target }: { ask: SetUpAsk; target: Target }) {
  const first = startingName(target.host, ask.config.label)
  const [name, setName] = useState(first)
  const cancel = useCallback(() => { useSetUpMachineStore.getState().take(ask.target) }, [ask.target])
  const done = useCallback(() => {
    // The list is read again first, so the start that follows finds the machine.
    void Promise.resolve(useHostAccountsStore.getState().load({ force: true })).catch(() => undefined).then(() => {
      for (const waiting of useSetUpMachineStore.getState().take(ask.target)) waiting.then()
    })
  }, [ask.target])
  const machine = { ...target, configId: ask.config.id }
  const setup = useMachineSetup(machine, name, first, done)
  const stop = () => { setup.stop(); cancel() }
  useDialogEscape(stop)
  const no = setup.state.kind === 'unsupported'
  return (
    <DialogOverlay testId="set-up-machine">
      <DialogPanel labelledBy="set-up-machine-title" width="w-full" style={{ maxWidth: '30rem' }}>
        <DialogHeader titleId="set-up-machine-title" title={no ? UNSUPPORTED_TITLE : WINDOW_TITLE} />
        <DialogBody>
          <div className="setup-root up-window">
            <input
              className="up-name" aria-label={MACHINE_NAME_LABEL} value={name} maxLength={NAME_MAX} spellCheck={false} data-testid="set-up-name"
              onChange={(e) => setName(e.target.value)} onBlur={() => { if (!name.trim()) setName(first) }}
              disabled={setup.state.kind === 'working' || setup.state.kind === 'done'}
            />
            <div className="up-addr">{target.user} at {target.host}</div>
            <div className="up-wait">{WAITING_FOR}<span className="up-chips"><span className="up-chip">{ask.config.label}</span></span></div>
            {!no && <p className="up-note">{HELPER_LINE}</p>}
            <div className="up-steps"><MachineSteps machine={machine} setup={setup} primary button={SET_UP_AND_START} /></div>
          </div>
        </DialogBody>
        <DialogFooter>
          <button type="button" className="setup-stopb" data-testid="set-up-cancel" onClick={stop}>{CANCEL}</button>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

export function SetUpMachineDialog({ suppressed = false }: { suppressed?: boolean }) {
  const ask = useSetUpMachineStore((s) => s.asks[0] ?? null)
  const target = ask ? targetOf(ask.config) : null
  if (!ask || !target || suppressed) return null
  return <Window key={ask.target} ask={ask} target={target} />
}
