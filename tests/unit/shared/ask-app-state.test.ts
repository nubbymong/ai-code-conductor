// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): what Ask
// Conductor may read of the app's state is rebuilt field by field from the
// allowlist (shared/ask-app-state.ts readAskAppState). A field the window did
// not mean to send never reaches the session, whatever it holds.
import { describe, expect, it } from 'vitest'
import {
  ASK_APP_STATE_MAX_ACCOUNTS, ASK_APP_STATE_MAX_MACHINES, ASK_APP_STATE_MAX_TEXT,
  askBandOf, readAskAppState,
} from '../../../src/shared/ask-app-state'

const PLANTED = {
  token: 'sk-ant-planted-0123456789abcdef',
  path: 'C:/Users/someone/secret/folder',
  email: 'someone@example.invalid',
  did: 'did-planted-machine-id',
  profileId: 'profile-planted-id',
  address: '10.0.0.99',
}

/** A value as a window might hand it, with planted fields at every level. */
function fixture(): Record<string, unknown> {
  return {
    v: 1,
    app: '2.1.3-beta.34',
    at: 1_765_000_000_000,
    ...PLANTED,
    machines: [
      {
        name: 'This computer', here: true, state: 'ready', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.341',
        sessions: [{ name: 'App Dev', state: 'working', ...PLANTED }],
        ...PLANTED,
      },
      {
        name: 'build-box', here: false, state: 'needs-check', helper: 'needs-check', helperVersion: '0.2.9', claudeCode: null,
        sessions: [],
        target: 'user@10.0.0.99',
        ...PLANTED,
      },
    ],
    accounts: [
      { name: 'work', weekly: 20, band: 'green', resetsInHours: 133, inUse: true, session: 'App Dev', ...PLANTED },
      { name: 'spare', weekly: 95, band: 'red', resetsInHours: 100, inUse: false, session: null, ...PLANTED },
    ],
  }
}

describe('readAskAppState: the allowlist', () => {
  it('a planted secret-bearing field never appears, at any level', () => {
    const out = readAskAppState(fixture())
    expect(out).not.toBeNull()
    const text = JSON.stringify(out)
    for (const [k, v] of Object.entries(PLANTED)) {
      expect(text, k).not.toContain(v)
      expect(text, k).not.toContain(`"${k}"`)
    }
    expect(text).not.toContain('target')
    expect(text).not.toContain('10.0.0.99')
  })

  it('keeps exactly the allowlist\'s keys', () => {
    const out = readAskAppState(fixture())!
    expect(Object.keys(out).sort()).toEqual(['accounts', 'app', 'at', 'machines', 'v'])
    expect(Object.keys(out.machines[0]).sort()).toEqual(['claudeCode', 'helper', 'helperVersion', 'here', 'name', 'sessions', 'state'])
    expect(Object.keys(out.machines[0].sessions[0]).sort()).toEqual(['name', 'state'])
    expect(Object.keys(out.accounts[0]).sort()).toEqual(['band', 'inUse', 'name', 'resetsInHours', 'session', 'weekly'])
  })

  it('copies the allowed values as they are', () => {
    const out = readAskAppState(fixture())!
    expect(out.app).toBe('2.1.3-beta.34')
    expect(out.machines[0]).toEqual({ name: 'This computer', here: true, state: 'ready', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.341', sessions: [{ name: 'App Dev', state: 'working' }] })
    expect(out.machines[1].state).toBe('needs-check')
    expect(out.accounts[1]).toEqual({ name: 'spare', weekly: 95, band: 'red', resetsInHours: 100, inUse: false, session: null })
  })

  it('refuses what is not the shape', () => {
    for (const bad of [null, undefined, 'x', 1, [], {}, { v: 2, machines: [], accounts: [] }, { v: 1, machines: [] }, { v: 1, accounts: [] }]) {
      expect(readAskAppState(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it('an unknown state word falls back, a version that is not one is null, a name with line breaks is one line', () => {
    const out = readAskAppState({
      v: 1, app: 'C:/not/a/version', at: -5,
      machines: [{ name: 'a\nb\u0007c\u202ed', state: 'owned', helper: 'rooted', helperVersion: '../../x', claudeCode: '1.2.3; rm -rf', sessions: [{ name: 'x', state: 'hacked' }, { state: 'working' }] }],
      accounts: [{ name: 'n', weekly: 250, band: 'purple', resetsInHours: 3.2, inUse: 'yes' }, { weekly: 5 }],
    })!
    expect(out.app).toBe('')
    expect(out.at).toBe(0)
    expect(out.machines[0]).toEqual({ name: 'a b c d', here: false, state: 'needs-check', helper: 'none', helperVersion: null, claudeCode: null, sessions: [{ name: 'x', state: 'idle' }] })
    expect(out.accounts).toEqual([{ name: 'n', weekly: 100, band: 'red', resetsInHours: 4, inUse: false, session: null }])
  })

  it('caps the lists and the text', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ name: `m${i}`.padEnd(300, 'x'), weekly: i % 101 }))
    const out = readAskAppState({ v: 1, machines: many, accounts: many })!
    expect(out.machines).toHaveLength(ASK_APP_STATE_MAX_MACHINES)
    expect(out.accounts).toHaveLength(ASK_APP_STATE_MAX_ACCOUNTS)
    expect(out.machines[0].name).toHaveLength(ASK_APP_STATE_MAX_TEXT)
  })

  it('a share with no figure has no band; a share with a figure always has its band', () => {
    const out = readAskAppState({ v: 1, machines: [], accounts: [{ name: 'a', weekly: null, band: 'red' }, { name: 'b', weekly: 60, band: 'none' }] })!
    expect(out.accounts[0].band).toBe('none')
    expect(out.accounts[1].band).toBe('amber')
  })

  it('reads only own fields, never a prototype\'s', () => {
    const proto = { name: 'from-proto', token: PLANTED.token }
    const machine = Object.create(proto) as Record<string, unknown>
    const out = readAskAppState({ v: 1, machines: [machine], accounts: [] })!
    expect(out.machines).toEqual([])
  })
})

describe('askBandOf', () => {
  it('the app\'s one rule: amber from 50, red from 90', () => {
    expect([null, 0, 49, 50, 89, 90, 100].map(askBandOf)).toEqual(['none', 'green', 'green', 'amber', 'amber', 'red', 'red'])
  })
})
