// 2.1.3-beta.42 (lane REACH41, PR 3): one word, one meaning, in the places a machine is spoken of: the Services card says what main's
// owner of the tries says of the machine (shared/reach-view.ts), through the table the tab and the title bar read. A card has no link,
// so a machine whose tabs are reconnecting reads Checking on it, never Reconnecting. A machine the owner has no word for reads as it did.
//
// Mutants this must catch: the owner's word ignored; Reconnecting drawn on a card; Needs Check drawn as Unreachable; a machine with no
// word changed.
import { describe, it, expect } from 'vitest'
import type { HelperHealthSnapshot } from '../../../src/shared/service-health'
import { HELPER_HEALTH_THIS_COMPUTER } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { helperCards, reachStatesOf } from '../../../src/renderer/components/services/servicesModel'

const NOW = 1_765_200_000_000
const status = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as unknown as MachineStatus
const helpers: HelperHealthSnapshot = {
  capturedAt: NOW,
  since: NOW - 86_400_000,
  machines: [{
    id: HELPER_HEALTH_THIS_COMPUTER, holders: 0, answered: 0, older: 0, held: 0, cpu: 0, mem: 0, up: 60, started: NOW - 60_000, errors: 0, version: [0, 4, 0], readAt: NOW - 1000,
    history: { cpu: [], mem: [] }, linkedAt: NOW - 60_000, lostAt: null,
  } as never],
  events: [],
}
const box = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true, inUse: 1, lastCheck: { at: NOW, ok: true } } as unknown as RemoteMachineView

function cardOf(reach?: ReadonlyMap<string, 'reconnecting' | 'checking' | 'unreachable' | 'needs-check'>) {
  const cards = helperCards({ helpers, status, machines: [box], platform: 'win32', reach })
  return cards.find((c) => c.key === 'did-build')!
}

describe('the Services card says what the owner of the tries says of its machine', () => {
  it('a machine the owner has no word for reads as it did', () => {
    const none = cardOf()
    expect(none.state.word).toBe(cardOf(new Map()).state.word)
    expect(none.state.word).not.toBe('checking')
  })

  it('reconnecting tabs read Checking on the card (it has no link), in the busy tone, with no button of its own', () => {
    const c = cardOf(reachStatesOf([{ did: 'did-build', state: 'reconnecting' }]))
    expect(c.state).toEqual({ tone: 'busy', word: 'checking' })
    expect(c.action).toBeNull()
  })

  it('a try running now reads Checking', () => {
    expect(cardOf(reachStatesOf([{ did: 'did-build', state: 'checking' }])).state).toEqual({ tone: 'busy', word: 'checking' })
  })

  it('the last try did not reach it: Unreachable, with the Reconnect it had', () => {
    const c = cardOf(reachStatesOf([{ did: 'did-build', state: 'unreachable' }]))
    expect(c.state).toEqual({ tone: 'needs', word: 'unreachable' })
    expect(c.action).toBe('reconnect')
  })

  it('the app has stopped trying: Needs check, not Unreachable', () => {
    const c = cardOf(reachStatesOf([{ did: 'did-build', state: 'needs-check' }]))
    expect(c.state).toEqual({ tone: 'needs', word: 'needs check' })
    expect(c.action).toBe('reconnect')
  })

  it('a word for another machine changes nothing here', () => {
    expect(cardOf(reachStatesOf([{ did: 'did-other', state: 'needs-check' }])).state.word).toBe(cardOf().state.word)
  })
})
