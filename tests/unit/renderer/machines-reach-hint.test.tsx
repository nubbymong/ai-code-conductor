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
import { $, $$, install, machine, mount, remoteState, textNodes, unmount, visible } from './machines-harness'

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
