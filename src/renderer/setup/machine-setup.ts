// What a machine's row says after a step of its setup (2.1.3-beta.45, the approved drawing). Pure: the kind of
// failure main names, never the machine's words, decides what to press next.
import type { RemoteFailure } from '../../shared/remote-machines'
import type { UnsupportedSystem } from '../../shared/unsupported-machine'

export type MachineState =
  | { kind: 'ready'; stopped?: true }
  /** `bringing`: the helper is in place and the waiting sessions are being brought back. */
  | { kind: 'working'; step: string; bringing?: true }
  | { kind: 'password' }
  | { kind: 'key' }
  | { kind: 'silent' }
  | { kind: 'helper'; said: string }
  | { kind: 'unsupported'; machine: UnsupportedSystem }
  | { kind: 'done'; did: string }

const NOT_REACHED = new Set(['name', 'silent', 'ping', 'lost', 'this-pc', 'refused'])

/** The state after a refused step. `passwordTried`: the step signed in with a password. */
export function failedState(r: { message?: string; failure?: RemoteFailure }, passwordTried: boolean): MachineState {
  const f = r.failure
  if (f?.unsupported) return { kind: 'unsupported', machine: f.unsupported }
  if (f?.reach === 'sign-in') return passwordTried || f.missed === 'password' ? { kind: 'password' } : { kind: 'key' }
  if (f?.reach && NOT_REACHED.has(f.reach)) return { kind: 'silent' }
  const said = (r.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 160).replace(/\.+$/, '')
  return { kind: 'helper', said: said || 'nothing' }
}
