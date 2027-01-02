// What a machine's set-up says in each state (2.1.3-beta.45, the approved drawing): its line, its button and what stands under them. One reading for the
// card of page 2, the window of an older config and the tab of a machine that is not set up, so the three never say different things.
import {
  BACK_LABEL, BAD_PASSPHRASE, BAD_PASSWORD, COMING_BACK, GO_ON, KEY_FIELD, KEY_FIRST, NO_KEY, PASSPHRASE_FIELD, PASSPHRASE_FIRST, PASSPHRASE_LINE,
  PASSWORD_FIELD, PASSWORD_FIRST, SESSIONS_BACK, SESSIONS_COMING, SESSIONS_STAY, SESSIONS_WAIT, SETTING_UP, SET_UP, SET_UP_AND_START, SILENT,
  STAYS_SAVED, STAY_SAVED, TRY_AGAIN, WAITING_FOR, helperFailed, keyLabel, passphraseLabel, passwordFor, passwordLabel, userAt,
} from '../update-words'
import { ASK_ON_GITHUB, GITHUB_NOTE, GITHUB_OPENED, unsupportedLine } from '../../../shared/unsupported-machine'
import type { MachineLook } from './types'

export interface MachineSays {
  /** The state by the drawing's name: open, setting-up, ask, badpw, key, silent, helper, nobuild, done. */
  state: string
  line: string
  /** The button's word; null once it is done. */
  button: string | null
  busy: boolean
  /** The button is the quiet outlined one (Ask for it on GitHub). */
  plain: boolean
  /** The field under the line. */
  field: null | { secret: boolean; placeholder: string; label: string; missing: string }
  /** The small line about what the button sends. */
  note: string
  /** The label before the sessions, and what a screen reader hears of the list. */
  waitLabel: string
  waitSay: string
}

/** Whether a session that waited for `m` is back: the machine is set up and its tab is neither on the way nor ended. */
export const isBack = (m: MachineLook, id: string): boolean => m.state.kind === 'done' && !m.coming?.includes(id) && !m.gone?.includes(id)

export function machineSays(m: MachineLook, start: boolean): MachineSays {
  const s = m.state
  const at = userAt(m.user, m.address)
  const base = { busy: false, plain: false, field: null, note: '', waitLabel: WAITING_FOR, waitSay: SESSIONS_WAIT }
  /** The machine asks for a secret: the account's password, or the passphrase of a key. */
  const secret = (kind: 'password' | 'passphrase', again: boolean): MachineSays => kind === 'passphrase'
    ? { ...base, state: again ? 'badpw' : 'ask', line: again ? BAD_PASSPHRASE : PASSPHRASE_LINE, button: GO_ON, field: { secret: true, placeholder: PASSPHRASE_FIELD, label: passphraseLabel(m.user), missing: PASSPHRASE_FIRST } }
    : { ...base, state: again ? 'badpw' : 'ask', line: again ? BAD_PASSWORD : passwordFor(m.user, m.address), button: GO_ON, field: { secret: true, placeholder: PASSWORD_FIELD, label: passwordLabel(m.user), missing: PASSWORD_FIRST } }
  switch (s.kind) {
    case 'ready': return { ...base, state: 'open', line: at, button: start ? SET_UP_AND_START : SET_UP }
    case 'working':
      if (m.question) return secret(m.question.kind, m.question.again)
      return { ...base, state: 'setting-up', line: s.step, button: SETTING_UP, busy: true, ...(s.bringing ? { waitLabel: COMING_BACK, waitSay: SESSIONS_COMING } : {}) }
    case 'password': return secret('password', !!s.again)
    case 'key': return { ...base, state: 'key', line: NO_KEY, button: GO_ON, field: { secret: false, placeholder: KEY_FIELD, label: keyLabel(m.user), missing: KEY_FIRST } }
    case 'passphrase': return { ...base, state: 'badpw', line: BAD_PASSPHRASE, button: TRY_AGAIN }
    case 'silent': return { ...base, state: 'silent', line: SILENT, button: TRY_AGAIN }
    case 'helper': return { ...base, state: 'helper', line: helperFailed(s.reason), button: TRY_AGAIN }
    case 'unsupported': return { ...base, state: 'nobuild', line: unsupportedLine(s.machine), button: ASK_ON_GITHUB, plain: true, note: m.asked ? GITHUB_OPENED : GITHUB_NOTE, waitLabel: m.sessions.length === 1 ? STAYS_SAVED : STAY_SAVED, waitSay: SESSIONS_STAY }
    case 'done': {
      const coming = (m.coming ?? []).length > 0
      const back = m.sessions.some((x) => isBack(m, x.id))
      return { ...base, state: 'done', line: at, button: null, waitLabel: coming ? COMING_BACK : back ? BACK_LABEL : '', waitSay: coming ? SESSIONS_COMING : back ? SESSIONS_BACK : SESSIONS_WAIT }
    }
  }
}
