// @vitest-environment jsdom
//
// 2.1.3-beta.42 (lane REACH41, PR 7, owed item 2): the Machines page takes Needs Check from the owner of the tries too.
//
// Before: a machine the owner stopped at Needs Check (a refused sign-in, a changed host key, this computer's own ssh, a helper that
// would not run three times) read Reachable on the page whenever its last Check had passed, while its tabs and its left-running
// cards said Needs Check; and the bar named the record's reason, not the owner's. One state, one word in every place that says it:
// the owner's reading decides the page's state and its context, and the bar's reason line is the owner's own word for what it
// stopped at (shared/machine-reach.ts REACH_FINAL_WORDS), never the record's.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import React from 'react'
import { EMPTY_REACH_VIEW, type ReachView } from '../../../src/shared/reach-view'
import { $, $$, click, install, machine, mount, remoteState, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')

const did = (c: string) => c.repeat(32)
const T0 = Date.now()
const MACHINES = [
  machine({ did: did('a'), label: 'build-box', target: 'dev@build.lan:22', lastSeen: T0 - 10_000 }),
  machine({ did: did('b'), label: 'garage-pi', target: 'pi@192.0.2.33:22', kind: 'pi', os: 'Raspberry Pi OS 12', arch: 'arm64', reachable: false, checked: false, lastCheck: { at: T0, ok: false, detail: 'it did not answer.' } }),
]
const page = () => <MachinesPage active />
const card = (name: string) => $$('remote-machine').find((c) => c.querySelector('[data-testid="remote-machine-name"]')?.textContent === name) as HTMLElement
const stateOf = (name: string): string | null => card(name).getAttribute('data-state')
const say = (machines: ReachView['machines']): Promise<void> => act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines }) })
const needsCheck = (d: string, how?: string): ReachView['machines'][number] => ({ did: d, state: 'needs-check', since: 1, ...(how ? { how } : {}) }) as ReachView['machines'][number]

beforeEach(() => { _resetReachForTest() })
afterEach(() => { unmount(); _resetReachForTest() })

describe('the owner\'s Needs Check decides the page\'s state', () => {
  it('a Reachable record plus an owner needs-check reading reads Needs Check, and lets go when the owner does', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(stateOf('build-box')).toBe('reachable')
    await say([needsCheck(did('a'), 'sign-in')])
    expect(stateOf('build-box')).toBe('check')
    // A card that needs a Check draws the Check button (its accessible name says the state), not a state word.
    expect(card('build-box').querySelector('[data-testid="remote-machine-check"]')?.getAttribute('aria-label')).toBe('Needs Check: check it')
    await say([])
    expect(stateOf('build-box')).toBe('reachable')
  })

  it('the contexts and their counts follow it: counted under Needs Check, filtered out of Reachable', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(visible($('machines-context-reachable-count'))).toBe('1')
    expect($('machines-context-check-count')).toBeNull()
    await say([needsCheck(did('a'), 'host-key')])
    expect($('machines-context-reachable-count')).toBeNull()
    expect(visible($('machines-context-check-count'))).toBe('1')
    await click($('machines-context-check'))
    expect($$('remote-machine').map((c) => c.querySelector('[data-testid="remote-machine-name"]')?.textContent)).toEqual(['build-box'])
  })

  it('it beats a record that says Not reachable: the owner\'s reading is the newer one', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(stateOf('garage-pi')).toBe('down')
    await say([needsCheck(did('b'), 'sign-in')])
    expect(stateOf('garage-pi')).toBe('check')
  })

  it('a Check the user presses on it still reads Checking while it runs', async () => {
    const f = install({ remote: remoteState(MACHINES) })
    let finish: (r: { ok: boolean; message: string }) => void = () => {}
    f.remote.check.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    await mount(page())
    await say([needsCheck(did('a'), 'sign-in')])
    await click(card('build-box'))
    await click($('machines-bar-needs-check-button'))
    expect(stateOf('build-box')).toBe('checking')
    await act(async () => { finish({ ok: true, message: '' }) })
    await say([])
    expect(stateOf('build-box')).toBe('reachable')
  })
})

describe('the bar names the owner\'s reason, not the record\'s', () => {
  const lineOf = (): string => visible($('machines-bar-needs-check-line'))

  it.each([
    ['sign-in', 'Sign-in refused'],
    ['host-key', 'Host key changed'],
    ['this-pc', 'SSH on this computer'],
    ['helper', 'Helper refused'],
  ] as const)('%s reads %s', async (how, words) => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([needsCheck(did('a'), how)])
    await click(card('build-box'))
    expect($('machines-bar-needs-check')).not.toBeNull()
    expect(lineOf()).toBe(words)
  })

  it('the owner\'s word wins over the record\'s own reason on the same machine', async () => {
    install({ remote: remoteState([machine({ did: did('c'), label: 'lab-box', target: 'dev@lab.lan:22', reachable: true, checked: false, lastCheckCode: 'other-helper' })]) })
    await mount(page())
    await click(card('lab-box'))
    expect(lineOf()).toBe('Helper file differs from this build')
    await say([needsCheck(did('c'), 'sign-in')])
    expect(lineOf()).toBe('Sign-in refused')
  })

  it('an owner reading with no word of its own (no how) leaves the record\'s reason as it is', async () => {
    install({ remote: remoteState([machine({ did: did('c'), label: 'lab-box', target: 'dev@lab.lan:22', reachable: true, checked: false, lastCheckCode: 'other-helper' })]) })
    await mount(page())
    await say([needsCheck(did('c'))])
    await click(card('lab-box'))
    expect(lineOf()).toBe('Helper file differs from this build')
  })

  it('the words are one to three of the page\'s: at most four words, no full stop', async () => {
    const { REACH_FINAL_WORDS } = await import('../../../src/shared/machine-reach')
    for (const w of Object.values(REACH_FINAL_WORDS)) {
      expect(w.split(/\s+/).length, w).toBeLessThanOrEqual(4)
      expect(w.endsWith('.'), w).toBe(false)
    }
  })
})
