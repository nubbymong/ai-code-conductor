// Setting one machine up (2.1.3-beta.45, the approved drawing), through the doors the Machines page has: PREPARE and
// ADD for a saved config, CONNECT with a password or a key file the person gives. ssh's own question, when it asks
// one while a step runs, is answered on the row. Nothing reaches a machine before a press.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRemoteSignInStore } from '../stores/remoteSignInStore'
import { failedState, type MachineState } from './machine-setup'
import type { Target } from './finish-rows'
import { STEP_CONNECTING, STEP_HELPER, STEP_KEY, STEP_PASSWORD } from './update-words'
import type { RemoteFailure } from '../../shared/remote-machines'

export interface MachineToSetUp extends Target {
  configId: string
}

export interface MachineSetup {
  state: MachineState
  /** ssh asks for a password or a passphrase of this machine now. */
  question: { id: string; passphrase: boolean; again: boolean } | null
  run: (typed?: { password?: string; keyFile?: string }) => Promise<void>
  answer: (value: string) => void
  /** Ends an unanswered question, which ends the step. */
  stop: () => void
}

interface Answer {
  ok: boolean
  message?: string
  did?: string
  failure?: RemoteFailure
}

export function useMachineSetup(machine: MachineToSetUp, name: string, startingName: string, onDone: (did: string) => void): MachineSetup {
  const [state, setState] = useState<MachineState>({ kind: 'ready' })
  const [seenAsks, setSeenAsks] = useState<string[]>([])
  const ask = useRemoteSignInStore((s) => s.asks.find((a) => a.machine === machine.target) ?? null)
  const running = useRef(false)
  const stopped = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (ask) setSeenAsks((s) => (s.includes(ask.id) ? s : [...s, ask.id]))
  }, [ask])
  const put = (s: MachineState) => { if (mounted.current) setState(s) }

  const run = useCallback(async (typed?: { password?: string; keyFile?: string }) => {
    if (running.current) return
    running.current = true
    stopped.current = false
    setSeenAsks([])
    const remote = window.electronAPI.machines.remote
    const passwordTried = !!typed?.password
    const failed = (r: { message?: string; failure?: RemoteFailure }) => put(stopped.current ? { kind: 'ready', stopped: true } : failedState(r, passwordTried))
    useRemoteSignInStore.getState().claim(machine.target)
    try {
      put({ kind: 'working', step: passwordTried ? STEP_PASSWORD : typed?.keyFile ? STEP_KEY : STEP_CONNECTING })
      let token: string
      if (typed?.password || typed?.keyFile) {
        const c = await remote.connect({
          host: machine.host, user: machine.user, port: machine.port, fromConfig: machine.configId,
          ...(typed.keyFile ? { signIn: 'key' as const, keyFile: typed.keyFile } : { signIn: 'password' as const, password: typed.password }),
        })
        if (!c.ok) return failed(c)
        if (c.kind === 'existing') { put({ kind: 'done', did: c.existing.did }); onDone(c.existing.did); return }
        token = c.ask.token
      } else {
        const q = await remote.prepare(machine.configId)
        if (!q.ok) return failed(q)
        token = q.token
      }
      put({ kind: 'working', step: STEP_HELPER })
      let r: Answer & { again?: { token: string } } = await remote.add(token)
      // The machine is the other system: nothing was sent, and the same press adds the files for it.
      if (r.again) r = await remote.add(r.again.token)
      if (!r.ok || !r.did) return failed(r)
      if (name.trim() && name.trim() !== startingName) await remote.rename(r.did, name.trim()).catch(() => undefined)
      put({ kind: 'done', did: r.did })
      onDone(r.did)
    } catch {
      put({ kind: 'silent' })
    } finally {
      useRemoteSignInStore.getState().unclaim(machine.target)
      running.current = false
    }
  }, [machine.target, machine.host, machine.user, machine.port, machine.configId, name, startingName, onDone])

  const send = (value: string | null) => {
    if (!ask) return
    void Promise.resolve(window.electronAPI.machines.remote.signInAnswer({ id: ask.id, answer: value, keep: false })).catch(() => undefined)
    useRemoteSignInStore.getState().drop(ask.id)
  }

  return {
    state,
    question: state.kind === 'working' && ask ? { id: ask.id, passphrase: ask.kind === 'passphrase', again: seenAsks.length > 1 } : null,
    run,
    answer: (value) => send(value),
    stop: () => { stopped.current = true; send(null) },
  }
}
