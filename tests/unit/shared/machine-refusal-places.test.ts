// 2.1.3-beta.42 (lane MACP41, stage 9, #814): the two needs of the setup table that no Check can read (its failure-words rows:
// a Mac's Connect and a Windows PC's Connect with a key) are named, with their place, beside the built refusal words of a
// machine whose record already knows its system. Worded as something to check, never as the cause. PURE: tables and one reading.
import { describe, it, expect } from 'vitest'
import { MACHINE_REFUSAL_PLACES } from '../../../src/shared/machine-reason-words'
import { PICTURE_MENDED_BY, SETUP_TABLE, refusalPlaceOf } from '../../../src/shared/machine-setup-rows'
import { REACH_STATES, type ReachState } from '../../../src/shared/machine-reach'
import type { PasteNotPastedReason } from '../../../src/shared/clipboard-paste'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'

const LOGIN = 'Check Remote Login: System Settings, General, Sharing, Remote Login'
const FIREWALL = 'Check the firewall: System Settings, Network, Firewall'
const KEY = 'For an administrator, check the key file: C:\\ProgramData\\ssh\\administrators_authorized_keys'

const MAC = { os: 'Darwin' }
const WIN = { os: 'Windows', flavour: 'windows' as const }
const LIN = { os: 'Linux' }

describe('the table names the settings no Check can read', () => {
  it('covers exactly the needs of the setup table\'s failure-words rows', () => {
    const needs = SETUP_TABLE.filter((r) => r.page === 'failure-words').map((r) => r.need).sort()
    expect(Object.keys(MACHINE_REFUSAL_PLACES).sort()).toEqual(needs)
  })

  it('each line obeys the page\'s line rule, and the tables are frozen', () => {
    for (const places of Object.values(MACHINE_REFUSAL_PLACES)) {
      expect(Object.isFrozen(places)).toBe(true)
      for (const p of places) {
        expect(Object.isFrozen(p)).toBe(true)
        for (const t of [p.lead, ...(p.path ?? [])]) {
          expect(t, String(t)).toBeTruthy()
          expect((t as string).length, t).toBeLessThanOrEqual(60)
          expect((t as string).endsWith('.'), t).toBe(false)
        }
      }
    }
  })
})

describe('what a refused connection says beside the built words', () => {
  const rows: Array<[string, Parameters<typeof refusalPlaceOf>[0], ReachState, string]> = [
    ['a Mac that refused the connection', MAC, 'refused', LOGIN],
    ['a Mac that did not answer', MAC, 'silent', `${LOGIN}. ${FIREWALL}`],
    ['a Mac that refused the sign-in', MAC, 'sign-in', LOGIN],
    ['a Windows PC that refused a key', { ...WIN, signIn: 'key' }, 'sign-in', KEY],
    ['a Windows PC whose record says no way of signing in', WIN, 'sign-in', KEY],
    ['a Windows PC that refused a password', { ...WIN, signIn: 'password' }, 'sign-in', ''],
    ['a Windows PC that refused the connection', WIN, 'refused', ''],
    ['a Windows PC that did not answer', WIN, 'silent', ''],
    ['a Linux machine that refused the connection', LIN, 'refused', ''],
    ['a Linux machine that did not answer', LIN, 'silent', ''],
    ['a Linux machine that refused the sign-in', LIN, 'sign-in', ''],
    ['a machine whose system is not known', {}, 'refused', ''],
    ['a machine whose system is not known, sign-in', {}, 'sign-in', ''],
  ]

  it.each(rows)('%s', (_what, record, how, want) => {
    expect(refusalPlaceOf(record, how)).toBe(want)
  })

  it('a sign-in nothing was given to names nothing: the machine refused nothing', () => {
    for (const m of [MAC, WIN, { ...WIN, signIn: 'key' as const }]) expect(refusalPlaceOf(m, 'sign-in', 'not-given'), m.os).toBe('')
  })

  it('a password refused names no key file, and on a Mac still Remote Login', () => {
    expect(refusalPlaceOf(WIN, 'sign-in', 'password')).toBe('')
    expect(refusalPlaceOf({ ...WIN, signIn: 'key' }, 'sign-in', 'password')).toBe('')
    expect(refusalPlaceOf(MAC, 'sign-in', 'password')).toBe(LOGIN)
  })

  it('says nothing for any other way a try can end, or for none', () => {
    for (const how of REACH_STATES) {
      if (how === 'refused' || how === 'silent' || how === 'sign-in') continue
      for (const m of [MAC, WIN, LIN]) expect(refusalPlaceOf(m, how), `${m.os} ${how}`).toBe('')
    }
    expect(refusalPlaceOf(MAC, undefined)).toBe('')
  })
})

describe('which outcomes of a picture a row on a machine\'s page can mend', () => {
  it('is nobody signed in, and a paste macOS refused: each its own row of Image paste', () => {
    expect(PICTURE_MENDED_BY).toEqual({ 'signed-out': 'mac.image-paste', 'mac-refused': 'mac.paste-refused' })
    expect(Object.isFrozen(PICTURE_MENDED_BY)).toBe(true)
    for (const reason of Object.keys(PICTURE_ROWS) as PasteNotPastedReason[]) expect(reason in PICTURE_MENDED_BY, reason).toBe(reason === 'signed-out' || reason === 'mac-refused')
  })
})
