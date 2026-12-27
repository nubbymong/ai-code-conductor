// What a machine's row says after a step of its setup (2.1.3-beta.45, the approved drawing). Pure: the kind of
// failure main names, never the text of its message, decides what to press next.
import type { RemoteFailure } from '../../shared/remote-machines'
import type { UnsupportedSystem } from '../../shared/unsupported-machine'

export type MachineState =
  | { kind: 'ready'; stopped?: true }
  /** `bringing`: the helper is in place and the waiting sessions are being brought back. */
  | { kind: 'working'; step: string; bringing?: true }
  /** `again`: the password tried was not taken. */
  | { kind: 'password'; again?: true }
  | { kind: 'key' }
  /** The passphrase given was not taken. `keyFile`: the file typed for it, sent again with the press that asks again. */
  | { kind: 'passphrase'; keyFile?: string }
  | { kind: 'silent' }
  | { kind: 'helper'; reason: string }
  | { kind: 'unsupported'; machine: UnsupportedSystem }
  | { kind: 'done'; did: string }

const NOT_REACHED = new Set(['name', 'silent', 'ping', 'lost', 'this-pc', 'refused'])

/** The state after a refused step. `passwordTried`: the step signed in with a password. `passphraseTried`: a key's
 *  passphrase was given during it, so a machine that took no key is not asked for a key file. */
export function failedState(r: { message?: string; failure?: RemoteFailure }, passwordTried: boolean, passphraseTried = false): MachineState {
  const f = r.failure
  if (f?.unsupported) return { kind: 'unsupported', machine: f.unsupported }
  if (f?.reach === 'sign-in') {
    if (passwordTried) return { kind: 'password', again: true }
    if (f.missed === 'password') return { kind: 'password' }
    return passphraseTried ? { kind: 'passphrase' } : { kind: 'key' }
  }
  if (f?.reach && NOT_REACHED.has(f.reach)) return { kind: 'silent' }
  // Main's message for a refused add is one of the app's own sentences, never the machine's words.
  return { kind: 'helper', reason: (r.message ?? '').replace(/\s+/g, ' ').trim().replace(/\.+$/, '') }
}
