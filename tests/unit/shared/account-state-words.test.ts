// 2.1.3-beta.32 (plan v3.2 D54, lane L0): the account state table. Each of the
// seven states has its word and its one action in each of the three places,
// pinned here against D54's table as the plan writes it, so a dropped word or
// action is red. Every word and line obeys the owner's UI text rule (8 Dec
// 2026, planning #565): at most 60 characters, no full stop at its end, and
// each action one to three words.
import { describe, it, expect } from 'vitest'
import {
  ACCOUNT_ACTION_WORDS,
  ACCOUNT_MACHINE_STATES,
  ACCOUNT_STATE_PLACES,
  ACCOUNT_STATE_WORDS,
  ADOPT_DONE,
  ADOPT_QUESTION_ACTIONS,
  accountMachineState,
  accountStateIn,
  adoptQuestion,
  type AccountMachineState,
} from '../../../src/shared/account-state-words'
import { HOST_SIGN_IN_STATES } from '../../../src/shared/host-accounts'

/** D54, as the plan's table gives it: the word, then the action in the
 *  dialog, on the Accounts bar and on the Machines bar. */
const D54: Record<AccountMachineState, [string | null, string | null, string | null, string | null]> = {
  'signed-in-here': ['Signed in', 'Switch', null, 'Sign out'],
  'machine-own': ['Machine\'s own', 'Switch', null, 'Sign out'],
  'not-signed-in': [null, 'Sign in', 'Sign in', null],
  'someone-else': ['Other account', 'Sign in', 'Sign in', 'Sign out'],
  'earlier-install': ['Earlier install', 'Adopt', 'Adopt', null],
  'used-elsewhere': ['Used elsewhere', null, null, null],
  'not-read': ['Not read', null, null, null],
}

/** The owner's rule for one line: at most 60 characters, no full stop at its end. */
function lineProblem(s: string): string | null {
  if (s.trim() !== s || s === '') return 'blank, or white space at an end'
  if (s.length > 60) return `over 60 characters (${s.length})`
  if (/[.]$/.test(s)) return 'ends in a full stop'
  if (/[\r\n]/.test(s)) return 'more than one line'
  return null
}
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length

describe('D54: the seven states', () => {
  it('lists exactly the seven states, the five readings of a machine among them', () => {
    expect([...ACCOUNT_MACHINE_STATES].sort()).toEqual(Object.keys(D54).sort())
    expect(ACCOUNT_MACHINE_STATES).toHaveLength(7)
    for (const s of HOST_SIGN_IN_STATES) expect(ACCOUNT_MACHINE_STATES).toContain(s)
    expect(Object.keys(ACCOUNT_STATE_WORDS).sort()).toEqual(Object.keys(D54).sort())
  })

  it.each(Object.entries(D54))('%s has its word and its action in each place', (state, [word, dialog, accounts, machines]) => {
    const s = state as AccountMachineState
    expect(ACCOUNT_STATE_WORDS[s].word).toBe(word)
    expect(accountStateIn(s, 'dialog').actionWords).toBe(dialog)
    expect(accountStateIn(s, 'accounts').actionWords).toBe(accounts)
    expect(accountStateIn(s, 'machines').actionWords).toBe(machines)
    expect(accountStateIn(s, 'dialog').word).toBe(word)
  })

  it('Adopt is offered in the dialog and the Accounts bar, never on Machines', () => {
    for (const s of ACCOUNT_MACHINE_STATES) expect(ACCOUNT_STATE_WORDS[s].action.machines).not.toBe('adopt')
    const adopters = ACCOUNT_MACHINE_STATES.filter((s) => ACCOUNT_STATE_WORDS[s].action.dialog === 'adopt')
    expect(adopters).toEqual(['earlier-install'])
    expect(ACCOUNT_STATE_WORDS['earlier-install'].action.accounts).toBe('adopt')
  })

  it('Machines never offers Sign in: it shows only the accounts signed in or in use there', () => {
    for (const s of ACCOUNT_MACHINE_STATES) expect(ACCOUNT_STATE_WORDS[s].action.machines).not.toBe('sign-in')
  })

  it('every state can be said on its own (the sign-in tab that stays open names one)', () => {
    expect(ACCOUNT_STATE_WORDS['not-signed-in'].label).toBe('Not signed in')
    expect(ACCOUNT_STATE_WORDS['someone-else'].label).toBe('Other account')
    expect(ACCOUNT_STATE_WORDS['not-read'].label).toBe('Not read')
    for (const s of ACCOUNT_MACHINE_STATES) {
      const w = ACCOUNT_STATE_WORDS[s]
      if (w.word !== null) expect(w.label).toBe(w.word)
    }
  })

  it('the table is read-only to the last field: one place cannot change the words the other two read', () => {
    for (const s of ACCOUNT_MACHINE_STATES) {
      expect(Object.isFrozen(ACCOUNT_STATE_WORDS[s]), s).toBe(true)
      expect(Object.isFrozen(ACCOUNT_STATE_WORDS[s].action), s).toBe(true)
    }
    for (const t of [ACCOUNT_STATE_WORDS, ACCOUNT_MACHINE_STATES, ACCOUNT_STATE_PLACES, ACCOUNT_ACTION_WORDS, ADOPT_QUESTION_ACTIONS]) expect(Object.isFrozen(t)).toBe(true)
    expect(() => { (ACCOUNT_STATE_WORDS['signed-in-here'] as { word: string | null }).word = 'Changed' }).toThrow(TypeError)
    expect(() => { (ACCOUNT_STATE_WORDS['signed-in-here'].action as { machines: string | null }).machines = null }).toThrow(TypeError)
    expect(ACCOUNT_STATE_WORDS['signed-in-here'].word).toBe('Signed in')
    expect(ACCOUNT_STATE_WORDS['signed-in-here'].action.machines).toBe('sign-out')
  })

  it('Used elsewhere carries its one reason line for the hover, and no other state does', () => {
    expect(ACCOUNT_STATE_WORDS['used-elsewhere'].reason).toBe('Used by the app on another computer')
    expect(ACCOUNT_MACHINE_STATES.filter((s) => ACCOUNT_STATE_WORDS[s].reason !== undefined)).toEqual(['used-elsewhere'])
  })
})

describe('accountMachineState', () => {
  it('maps a reading and the folder marks onto the seven states', () => {
    expect(accountMachineState(undefined)).toBe('not-read')
    expect(accountMachineState('not-read')).toBe('not-read')
    expect(accountMachineState('signed-in-here')).toBe('signed-in-here')
    expect(accountMachineState('machine-own')).toBe('machine-own')
    expect(accountMachineState('someone-else')).toBe('someone-else')
    expect(accountMachineState('not-signed-in')).toBe('not-signed-in')
    expect(accountMachineState('not-signed-in', { elsewhere: true })).toBe('used-elsewhere')
    expect(accountMachineState('not-signed-in', { elsewhere: true, earlierInstall: true })).toBe('earlier-install')
  })

  it('a folder mark blocks only an account that is not signed in there', () => {
    expect(accountMachineState('signed-in-here', { elsewhere: true, earlierInstall: true })).toBe('signed-in-here')
    expect(accountMachineState('machine-own', { elsewhere: true })).toBe('machine-own')
    expect(accountMachineState('someone-else', { elsewhere: true })).toBe('someone-else')
    expect(accountMachineState('not-signed-in', { earlierInstall: true })).toBe('not-signed-in')
  })
})

describe('the owner\'s UI text rule', () => {
  it('every word, label and reason line is one short line with no full stop at its end', () => {
    const lines: string[] = []
    for (const s of ACCOUNT_MACHINE_STATES) {
      const w = ACCOUNT_STATE_WORDS[s]
      if (w.word !== null) lines.push(w.word)
      lines.push(w.label)
      if (w.reason !== undefined) lines.push(w.reason)
    }
    lines.push(adoptQuestion('A fairly long account name'), ADOPT_DONE)
    for (const l of lines) expect(lineProblem(l), l).toBeNull()
  })

  it('every action is one to three words', () => {
    const actions = [...Object.values(ACCOUNT_ACTION_WORDS), ...ADOPT_QUESTION_ACTIONS]
    for (const a of actions) {
      expect(lineProblem(a), a).toBeNull()
      expect(words(a), a).toBeGreaterThanOrEqual(1)
      expect(words(a), a).toBeLessThanOrEqual(3)
    }
    for (const s of ACCOUNT_MACHINE_STATES) {
      for (const p of ACCOUNT_STATE_PLACES) {
        const a = accountStateIn(s, p).actionWords
        if (a !== null) expect(words(a)).toBeLessThanOrEqual(3)
      }
    }
  })

  it('the rule itself catches a sentence (verify the verifier)', () => {
    expect(lineProblem('Its folder there was made by the app on another computer.')).not.toBeNull()
    expect(lineProblem('x'.repeat(61))).not.toBeNull()
    expect(lineProblem('Signed in')).toBeNull()
    expect(words('Sign in another account')).toBe(4)
  })

  it('Adopt asks first, with Adopt and Cancel', () => {
    expect(adoptQuestion('Work')).toBe('Adopt Work?')
    expect(ADOPT_QUESTION_ACTIONS).toEqual(['Adopt', 'Cancel'])
  })
})
