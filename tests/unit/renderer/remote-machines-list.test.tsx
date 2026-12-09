// @vitest-environment jsdom
//
// The Machines page's other machines (2.1.3-beta.23, aicc_planning#464;
// redrawn by 2.1.3-beta.32, lane L6, as the approved mockup "Accounts and
// Machines" v3 draws them; planning #540): each card leads with its system's
// mark, names the machine by its own name, and says its state in one word,
// with when it last answered as that word's hover; its system, architecture
// and board are its facts. Contexts replace the filter bar: All, Reachable,
// Needs Check and Not reachable, each with its count, over the list in
// main's order. A record from 2.1.3-beta.31 or the last stable, named after
// the saved config it was added from, takes the host's own name at its
// first Check of this build.
//
// PURE: the real page, a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { seenText } from '../../../src/renderer/utils/machineList'
import { $, $$, click, install, machine, mount, remoteState, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { MARK_DIM_OPACITY } = await import('../../../src/renderer/components/MachineMark')

const HOUR = 60 * 60_000
const T0 = Date.now()
const did = (c: string) => c.repeat(32)
const MACHINES: RemoteMachineView[] = [
  machine({ did: did('a'), label: 'build-box', target: 'dev@build.lan:22', kind: 'rocky', os: 'Rocky Linux 9.5', arch: 'x86-64', lastSeen: T0 - 10_000 }),
  machine({ did: did('b'), label: 'garage-pi', target: 'pi@192.0.2.33:22', kind: 'pi', os: 'Raspberry Pi OS 12', arch: 'arm64', board: 'Raspberry Pi 5', lastSeen: T0 - HOUR }),
  machine({ did: did('c'), label: 'attic-server', target: 'ops@198.51.100.24:2222', kind: 'ubuntu', os: 'Ubuntu 24.04', lastSeen: T0 - 3 * 24 * HOUR, reachable: false, checked: false, lastCheck: { at: T0, ok: false, detail: 'it did not answer.' } }),
  machine({ did: did('d'), label: 'studio-mac', target: 'dev@192.0.2.21:22', kind: 'macos', os: 'macOS 15.1', arch: 'arm64', lastSeen: T0 - 30 * 60_000 }),
  // A machine an earlier build added, not checked since: plain Linux, and no time kept.
  machine({ did: did('e'), label: 'legacy-box', target: 'dev@old.lan:22', os: 'Linux', checked: false, lastSeen: undefined, lastCheck: undefined }),
]
const page = () => <MachinesPage active />
const card = (name: string) => $$('remote-machine').find((c) => c.querySelector('[data-testid="remote-machine-name"]')?.textContent === name) as HTMLElement
const within = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const names = () => $$('remote-machine-name').map((n) => n.textContent)

afterEach(() => unmount())

describe('each card, as the mockup v3 draws it', () => {
  it('leads with its system\'s mark; one that did not answer is fainter; one not checked since an earlier build is plain Linux', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    const mark = (name: string) => within(card(name), 'machine-mark')!
    expect(mark('build-box').dataset.kind).toBe('rocky')
    expect(mark('garage-pi').dataset.kind).toBe('pi')
    expect(mark('studio-mac').dataset.kind).toBe('macos')
    expect(mark('legacy-box').dataset.kind).toBe('linux')
    expect(mark('attic-server').dataset.kind).toBe('ubuntu')
    expect(mark('attic-server').dataset.dim).toBe('true')
    expect(mark('attic-server').style.opacity).toBe(String(MARK_DIM_OPACITY))
    expect(mark('build-box').dataset.dim).toBeUndefined()
  })

  it('its system, architecture and board as its facts', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(visible(within(card('build-box'), 'remote-machine-facts'))).toBe('Rocky Linux 9.5 x86-64')
    expect(visible(within(card('garage-pi'), 'remote-machine-facts'))).toBe('Raspberry Pi OS 12 arm64 Raspberry Pi 5')
    expect(visible(within(card('legacy-box'), 'remote-machine-facts'))).toBe('Linux x86-64')
  })

  it('one state word each, with when it last answered as its hover; Needs Check is its one Check pill in the state\'s place', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    const state = (name: string) => within(card(name), 'remote-machine-state')!
    expect(visible(state('build-box'))).toBe('Reachable')
    expect(state('build-box').getAttribute('title')).toBe('Seen just now')
    expect(state('garage-pi').getAttribute('title')).toBe(`Seen ${seenText(T0 - HOUR, Date.now())}`)
    expect(visible(state('attic-server'))).toBe('Not reachable')
    expect(state('attic-server').getAttribute('title')).toBe('Seen 3 days ago')
    // Needs Check (the mockup's machineState('check')): no dot and no word,
    // the one warning-coloured Check pill, named for the state; the card's own
    // name still says it.
    expect(within(card('legacy-box'), 'remote-machine-state')).toBeNull()
    const pill = within(card('legacy-box'), 'remote-machine-check')!
    expect(visible(pill)).toBe('Check')
    expect(pill.getAttribute('aria-label')).toBe('Needs Check: check it')
    expect(pill.getAttribute('title')).toBeNull()
    expect(card('legacy-box').getAttribute('aria-label')).toBe('legacy-box, Needs Check')
    expect(card('legacy-box').dataset.attention).toBe('true')
    expect(within(card('build-box'), 'remote-machine-check')).toBeNull()
    // The card says no sentence about why: the bar does, at its top.
    expect(card('attic-server').textContent).not.toContain('did not answer')
  })

  it('the name it is shown by is the machine\'s own, with no address beside it on the card', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    expect(names()).toEqual(['build-box', 'garage-pi', 'attic-server', 'studio-mac', 'legacy-box'])
    expect(card('build-box').textContent).not.toContain('dev@build.lan')
    expect(within(card('build-box'), 'remote-machine-name')?.dataset.copy).toBe('data')
  })
})

describe('a record from 2.1.3-beta.31 or the last stable', () => {
  it('shows its name as it stands, Needs Check; after its first Check main names it by the host\'s own name, on the card and in the bar', async () => {
    // Named after the saved config it was added from, with no host name read yet.
    const old = machine({ did: did('f'), label: 'Lab config', name: 'Lab config (ops@lab.lan:22)', target: 'ops@lab.lan:22', checked: false, hostName: undefined })
    const checked = { ...old, label: 'lab-01', name: 'lab-01 (ops@lab.lan:22)', hostName: 'lab-01', checked: true }
    const f = install({ remote: remoteState([old]) })
    await mount(page())
    expect(names()).toEqual(['Lab config'])
    expect($('remote-machine')?.getAttribute('aria-label')).toBe('Lab config, Needs Check')
    expect($('remote-machine-state')).toBeNull()
    f.remote.state.mockImplementation(async () => remoteState([checked]))
    await click($('remote-machine-check'))
    expect(f.remote.check).toHaveBeenCalledWith(old.did)
    expect(names()).toEqual(['lab-01'])
    expect(visible($('remote-machine-state'))).toBe('Reachable')
    await click($('remote-machine'))
    expect(visible($('machines-bar-title'))).toBe('lab-01')
  })

  it('one whose name was cleared (none kept) shows its address until a Check reads the host\'s name', async () => {
    install({ remote: remoteState([machine({ did: did('g'), label: '', target: 'ops@lab.lan:22', checked: false })]) })
    await mount(page())
    expect(names()).toEqual(['ops@lab.lan:22'])
  })
})

describe('the contexts', () => {
  it('All, Reachable, Needs Check, Not reachable, each with its count above 0; All is chosen first', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    const tabs = [...$('machines-contexts')!.querySelectorAll('[role="tab"]')] as HTMLElement[]
    expect(tabs.map((t) => visible(t))).toEqual(['All 5', 'Reachable 3', 'Needs Check 1', 'Not reachable 1'])
    expect($('machines-context-all')?.getAttribute('aria-selected')).toBe('true')
    expect(document.body.textContent).not.toMatch(/Sort|Clear|Kind|Search/)
  })

  it('a context shows only its machines, in main\'s order; All shows them again', async () => {
    install({ remote: remoteState(MACHINES) })
    await mount(page())
    await click($('machines-context-reachable'))
    expect($('machines-context-reachable')?.getAttribute('aria-selected')).toBe('true')
    expect(names()).toEqual(['build-box', 'garage-pi', 'studio-mac'])
    await click($('machines-context-check'))
    expect(names()).toEqual(['legacy-box'])
    await click($('machines-context-down'))
    expect(names()).toEqual(['attic-server'])
    await click($('machines-context-all'))
    expect(names()).toEqual(['build-box', 'garage-pi', 'attic-server', 'studio-mac', 'legacy-box'])
  })

  it('a context no machine is in: No machines match', async () => {
    install({ remote: remoteState(MACHINES.filter((m) => m.reachable && m.checked)) })
    await mount(page())
    // A context with none draws no count (the mockup's "Not reachable").
    expect(visible($('machines-context-down'))).toBe('Not reachable')
    expect($('machines-context-down-count')).toBeNull()
    await click($('machines-context-down'))
    expect(visible($('machines-no-match'))).toBe('No machines match')
    expect($('remote-machine-list')).toBeNull()
  })

  it('a Check that runs does not move a card out of its context', async () => {
    const f = install({ remote: remoteState(MACHINES) })
    f.remote.check.mockImplementation(() => new Promise(() => {}))
    await mount(page())
    await click($('machines-context-check'))
    await click($('remote-machine-check'))
    expect(names()).toEqual(['legacy-box'])
    expect(visible($('remote-machine-state'))).toBe('Checking')
  })
})

describe('no machine yet, and a list that cannot add', () => {
  it('No other machines, Add a machine offered, and no contexts', async () => {
    install({ remote: remoteState([]) })
    await mount(page())
    expect(visible($('remote-none'))).toBe('No other machines')
    expect(($('remote-add') as HTMLButtonElement).disabled).toBe(false)
    expect($('machines-contexts')).toBeNull()
    expect($('remote-machine-list')).toBeNull()
  })

  it('a build with no helper for other machines: its reason, Add not offered, and the machines main listed still show', async () => {
    install({ remote: remoteState(MACHINES.slice(0, 2), { bundled: { ok: false, why: 'x' }, bundledCode: 'no-host-helper' }) })
    await mount(page())
    expect(visible($('remote-not-available'))).toBe('Not available No helper for other machines in this build')
    expect(($('remote-add') as HTMLButtonElement).disabled).toBe(true)
    expect(names()).toEqual(['build-box', 'garage-pi'])
  })
})
