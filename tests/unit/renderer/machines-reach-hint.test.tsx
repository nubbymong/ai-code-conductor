// @vitest-environment jsdom
//
// 2.1.3-beta.42 (lane REACH41, PR 6): the Machines page's card says how far the machine's last try got in the row under its state
// (`machine-reach-how`, the word of shared/machine-reach.ts REACH_WORDS), and, when this computer's address towards it differs from
// the one its record remembers, Address changed (`machine-address-changed`) with BOTH addresses and a possible cause on its hover.
// Main's view (stores/reachStore.ts) is what says so: a machine it does not list says neither. The addresses are in the hover only,
// never in the text of the page.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { EMPTY_REACH_VIEW, type ReachView } from '../../../src/shared/reach-view'
import { $, $$, click, flush, install, machine, mount, remoteState, textNodes, unmount, visible } from './machines-harness'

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
const within = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const say = (machines: ReachView['machines']): Promise<void> => act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines }) })
const out = (d: string, over: Record<string, unknown> = {}): ReachView['machines'][number] => ({ did: d, state: 'unreachable', since: 1, how: 'silent', ...over }) as ReachView['machines'][number]

beforeEach(() => { _resetReachForTest() })
afterEach(() => { unmount(); _resetReachForTest() })

describe('how far it got, in the row under the state', () => {
  it('a machine main lists as out says its word; one it does not list says nothing', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(within(card('garage-pi'), 'machine-reach-how')).toBeNull()
    await say([out(did('b'))])
    expect(visible(within(card('garage-pi'), 'machine-reach-how'))).toBe('No answer')
    expect(within(card('build-box'), 'machine-reach-how')).toBeNull()
    await say([out(did('b'), { how: 'name' })])
    expect(visible(within(card('garage-pi'), 'machine-reach-how'))).toBe('Name not found')
    await say([out(did('b'), { how: 'refused', state: 'reconnecting' })])
    expect(visible(within(card('garage-pi'), 'machine-reach-how'))).toBe('SSH refused')
    await say([out(did('b'), { how: 'ping' })])
    expect(visible(within(card('garage-pi'), 'machine-reach-how'))).toBe('Ping only')
    await say([])
    expect(within(card('garage-pi'), 'machine-reach-how')).toBeNull()
  })

  it('a try with no word (lost, a final answer) and a view with no how say nothing', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    for (const how of ['lost', 'sign-in', 'host-key', 'this-pc', 'helper']) {
      await say([out(did('b'), { how })])
      expect(within(card('garage-pi'), 'machine-reach-how'), how).toBeNull()
    }
    await say([{ did: did('b'), state: 'unreachable', since: 1 } as ReachView['machines'][number]])
    expect(within(card('garage-pi'), 'machine-reach-how')).toBeNull()
  })
})

describe('Address changed', () => {
  const changed = { was: '192.0.2.7', now: '198.51.100.9' }

  it('shows with both addresses and a possible cause on its hover, and the addresses nowhere in the text of the page', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([out(did('b'), { changed })])
    const hint = within(card('garage-pi'), 'machine-address-changed')
    expect(visible(hint)).toBe('Address changed')
    const hover = hint?.getAttribute('title') ?? ''
    expect(hover).toContain('Was 192.0.2.7')
    expect(hover).toContain('Now 198.51.100.9')
    expect(hover).toContain('Possible cause')
    for (const n of textNodes()) {
      expect(n.text).not.toContain('192.0.2.7')
      expect(n.text).not.toContain('198.51.100.9')
    }
    expect(document.body.innerHTML.includes('192.0.2.7')).toBe(true)
    // The machine's own card (not out) shows no hint, and the page keeps its words.
    expect(within(card('build-box'), 'machine-address-changed')).toBeNull()
  })

  it('shows when how has no word too, and goes when the view stops saying it', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([out(did('b'), { how: 'lost', changed })])
    expect(within(card('garage-pi'), 'machine-reach-how')).toBeNull()
    expect(visible(within(card('garage-pi'), 'machine-address-changed'))).toBe('Address changed')
    await say([out(did('b'), { how: 'silent' })])
    expect(within(card('garage-pi'), 'machine-address-changed')).toBeNull()
    expect(visible(within(card('garage-pi'), 'machine-reach-how'))).toBe('No answer')
  })

  it('follows a new address in place', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([out(did('b'), { changed })])
    await say([out(did('b'), { changed: { was: '192.0.2.7', now: '203.0.113.4' } })])
    expect(within(card('garage-pi'), 'machine-address-changed')?.getAttribute('title')).toContain('Now 203.0.113.4')
    expect($$('machine-address-changed')).toHaveLength(1)
  })

  it('every text the card draws stays short: at most four words and no full stop', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([out(did('b'), { changed })])
    for (const n of textNodes(card('garage-pi'))) {
      if (n.data) continue
      expect(n.text.split(/\s+/).filter((x) => /\p{L}/u.test(x)).length, n.text).toBeLessThanOrEqual(4)
      expect(n.text.endsWith('.'), n.text).toBe(false)
    }
    expect($('machine-address-changed')).not.toBeNull()
  })
})

// REVIEW ROUND: the owner's own view decides the card's state while it tries a machine. A machine whose last Check passed and whose
// address changed since is silent now: the card must not say Reachable beside No answer and Address changed.
describe('the owner decides the page\'s state while it tries a machine', () => {
  const changed = { was: '192.0.2.7', now: '198.51.100.9' }
  const stateOf = (name: string): string | null => card(name).getAttribute('data-state')
  const wordOf = (name: string): string => visible(within(card(name), 'remote-machine-state')) ?? ''

  it('a machine whose record says Reachable reads Not reachable (the page\'s word) while the owner says it is out, with the row under it', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(stateOf('build-box')).toBe('reachable')
    await say([out(did('a'), { changed })])
    expect(stateOf('build-box')).toBe('down')
    expect(wordOf('build-box')).toBe('Not reachable')
    expect(visible(within(card('build-box'), 'machine-reach-how'))).toBe('No answer')
    expect(visible(within(card('build-box'), 'machine-address-changed'))).toBe('Address changed')
    // Quick tries read the same: the machine does not answer now.
    await say([out(did('a'), { state: 'reconnecting', changed })])
    expect(stateOf('build-box')).toBe('down')
    // The view lets go of it: the page reads what the record says again.
    await say([])
    expect(stateOf('build-box')).toBe('reachable')
    expect(within(card('build-box'), 'machine-reach-row')).toBeNull()
  })

  it('a try that runs now reads Checking, with the row kept so it does not blink', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([out(did('a'), { state: 'checking', changed })])
    expect(stateOf('build-box')).toBe('checking')
    expect(visible(within(card('build-box'), 'machine-address-changed'))).toBe('Address changed')
  })

  it('the contexts and their counts follow it: a machine that is out is counted under Not reachable, and filtered out of Reachable', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(visible($('machines-context-reachable-count'))).toBe('1')
    await say([out(did('a'), { changed })])
    expect($('machines-context-reachable-count')).toBeNull()
    expect(visible($('machines-context-down-count'))).toBe('2')
    // A try that runs now keeps it where it is settled (a Check that runs does not move a card out of its context either).
    await say([out(did('a'), { state: 'checking' })])
    expect(visible($('machines-context-down-count'))).toBe('2')
  })
})

// REVIEW ROUND 2: the owner tells the window Checking for any machine with a wait on it while a look runs, a machine that answers
// included (a new card, the focus refresh, a card press, start-up, and the one-second hold). That word moves the card's word to
// Checking and nothing else: a machine whose record says Reachable stays in the Reachable context with its count, and the bar's Check
// stays open, because the user's own Check is the only thing that closes it. Only an owner's reading that says the machine is out
// (it carries how: the last try's word) settles a Checking as out.
describe('a try of the owner that runs on a machine that answers', () => {
  const asks = (d: string): ReachView['machines'][number] => ({ did: d, state: 'checking', since: 1 }) as ReachView['machines'][number]
  const stateOf = (name: string): string | null => card(name).getAttribute('data-state')
  const checkOpen = (): boolean => ($('machines-bar-check') as HTMLButtonElement).disabled === false

  it('a Reachable record plus the owner Checking with no how reads Checking, stays in the Reachable context with unchanged counts, and keeps Check open', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(visible($('machines-context-reachable-count'))).toBe('1')
    expect(visible($('machines-context-down-count'))).toBe('1')
    await say([asks(did('a'))])
    expect(stateOf('build-box')).toBe('checking')
    expect(visible($('machines-context-reachable-count'))).toBe('1')
    expect(visible($('machines-context-down-count'))).toBe('1')
    await click($('machines-context-reachable'))
    expect($$('remote-machine').map((c) => c.querySelector('[data-testid="remote-machine-name"]')?.textContent)).toEqual(['build-box'])
    await click(card('build-box'))
    expect(checkOpen()).toBe(true)
    // The look is over: the page reads what the record says again.
    await say([])
    expect(stateOf('build-box')).toBe('reachable')
    expect(visible($('machines-context-reachable-count'))).toBe('1')
  })

  it('the owner try on a machine that is out keeps its place under Not reachable and keeps Check open too', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([out(did('a'), { state: 'checking' })])
    expect(stateOf('build-box')).toBe('checking')
    expect($('machines-context-reachable-count')).toBeNull()
    expect(visible($('machines-context-down-count'))).toBe('2')
    await click(card('build-box'))
    expect(checkOpen()).toBe(true)
  })

  it('a machine whose record says Not reachable and that the owner only holds as Checking stays under Not reachable', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await say([asks(did('b'))])
    expect(stateOf('garage-pi')).toBe('checking')
    expect(visible($('machines-context-reachable-count'))).toBe('1')
    expect(visible($('machines-context-down-count'))).toBe('1')
  })

  // The other half of the rule: the user's own Check is what closes the bar's Check (disabled, reading Checking) and what opens it again.
  it('the user\'s own Check closes the bar\'s Check while it runs, with the word Checking, and opens it again when it ends', async () => {
    const f = install({ remote: remoteState(MACHINES) })
    let finish: (r: { ok: boolean; message: string }) => void = () => {}
    f.remote.check.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    await mount(page())
    await click(card('build-box'))
    const bar = (): HTMLButtonElement => $('machines-bar-check') as HTMLButtonElement
    expect(bar().disabled).toBe(false)
    expect(visible(bar())).toBe('Check')
    await click(bar())
    expect(f.remote.check).toHaveBeenCalledTimes(1)
    expect(bar().disabled).toBe(true)
    expect(visible(bar())).toBe('Checking')
    expect(stateOf('build-box')).toBe('checking')
    await act(async () => { finish({ ok: true, message: '' }) })
    await flush()
    expect(bar().disabled).toBe(false)
    expect(visible(bar())).toBe('Check')
    expect(stateOf('build-box')).toBe('reachable')
  })
})
