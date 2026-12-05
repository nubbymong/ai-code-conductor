// @vitest-environment jsdom
//
// The Machines page's other machines as the approved mockup draws them
// (2.1.3-beta.23, aicc_planning#464; "machines-464" v2, and v3's toolbar):
// each card leads with its system's mark, names its system and version with
// its architecture, says when the machine last answered (or Not reachable,
// with when it last did, its mark greyed), and shows its board beside its
// address. The toolbar filters by name or address, kind and status, counts
// what shows (with Clear), and sorts by last seen (the default), name or kind.
// The machine being added is a card of its own, last, with the question.
//
// PURE: the real section, a fake window.electronAPI.machines.remote, no IPC.
import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { RemoteMachineView, RemoteMachinesState } from '../../../src/shared/remote-machines'
import { seenText } from '../../../src/renderer/utils/machineList'
// The sentence the main process sends when the build carries no helper for another machine (L3: readBundledHostHelpers).
import { NO_HOST_HELPER } from '../../../src/main/remote-helper/manifest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: RemoteMachinesSection } = await import('../../../src/renderer/components/RemoteMachinesSection')

const HOUR = 60 * 60_000
const T0 = Date.now()
const did = (c: string) => c.repeat(32)
const view = (over: Partial<RemoteMachineView> & Pick<RemoteMachineView, 'did' | 'label' | 'target'>): RemoteMachineView => ({
  name: `${over.label} (${over.target})`, checked: true, lastCheck: { at: T0, ok: true }, helperVersion: '0.1.0', inUse: 0,
  kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, ...over,
})
const MACHINES: RemoteMachineView[] = [
  view({ did: did('a'), label: 'build-box', target: 'dev@build.lan:22', kind: 'rocky', os: 'Rocky Linux 9.5', arch: 'x86-64', lastSeen: T0 - 10_000, reachable: true }),
  view({ did: did('b'), label: 'garage-pi', target: 'pi@192.0.2.33:22', kind: 'pi', os: 'Raspberry Pi OS 12', arch: 'arm64', board: 'Raspberry Pi 5', lastSeen: T0 - HOUR, reachable: true }),
  view({ did: did('c'), label: 'attic-server', target: 'ops@198.51.100.24:2222', kind: 'ubuntu', os: 'Ubuntu 24.04', arch: 'x86-64', lastSeen: T0 - 3 * 24 * HOUR, reachable: false, checked: false, lastCheck: { at: T0, ok: false, detail: '198.51.100.24 could not be reached: it did not answer.' } }),
  view({ did: did('d'), label: 'studio-mac', target: 'dev@192.0.2.21:22', kind: 'macos', os: 'macOS 15.1', arch: 'arm64', lastSeen: T0 - 30 * 60_000, reachable: true }),
  // A machine an earlier build added, not checked since: plain Linux, and no time kept.
  view({ did: did('e'), label: 'legacy-box', target: 'dev@old.lan:22' }),
]
const state = (over: Partial<RemoteMachinesState> = {}): RemoteMachinesState => ({
  available: true,
  switchOn: true,
  bundled: { ok: true, version: '0.1.0', files: [{ arch: 'x86_64', size: 3_000_000, sha12: 'abcdef012345' }] },
  machines: MACHINES,
  candidates: [{ configId: 'cfg-render', label: 'render-node', target: 'dev@198.51.100.7:22', addable: true }],
  ...over,
})
const DETAILS = ['One file into ~/.aicc in your account there: x86-64 (2.9 MB); this build carries no other, so only a Linux x86-64 machine can be added.', 'No root, no service: nothing runs when no session uses it. Remove takes it away.', 'SHA-256 abcdef012345 (x86-64)']

let container: HTMLDivElement
let root: Root
function install(s: RemoteMachinesState) {
  const remote = {
    state: vi.fn(async () => s),
    sessions: vi.fn(async () => ({ machines: [] })),
    prepare: vi.fn(async () => ({ ok: true, token: 'c'.repeat(32), target: 'dev@198.51.100.7:22', details: DETAILS })),
    add: vi.fn(async () => ({ ok: true, message: 'Added.' })),
    check: vi.fn(async () => ({ ok: true, message: 'ok' })),
    remove: vi.fn(async () => ({ ok: true, message: 'ok' })),
  }
  ;(window as any).electronAPI = { machines: { remote } }
  return remote
}
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() })
}
async function mount(): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<RemoteMachinesSection active />) })
  await settle()
}
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  delete (window as any).electronAPI
})

const q = (sel: string, el: ParentNode = container) => el.querySelector(sel) as HTMLElement | null
const cards = () => [...container.querySelectorAll('[data-testid="remote-machine"], [data-testid="remote-consent"]')] as HTMLElement[]
const names = () => cards().map((c) => (c.dataset.did ? MACHINES.find((m) => m.did === c.dataset.did)!.label : 'adding'))
const card = (label: string) => container.querySelector(`[data-did="${MACHINES.find((m) => m.label === label)!.did}"]`) as HTMLElement
const count = () => q('[data-testid="remote-list-count"]')?.textContent
/** What it shows: its text without the words only a screen reader hears. */
const shownText = (el: Element | null): string => {
  const copy = el?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('.sr-only').forEach((n) => n.remove())
  return copy?.textContent ?? ''
}
const button = (label: string, el: ParentNode = container) => [...el.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined
async function click(b: Element | null | undefined) {
  expect(b, 'the control is there').toBeTruthy()
  await act(async () => { (b as HTMLElement).click() })
  await settle()
}
async function type(text: string) {
  const input = q('[data-testid="remote-filter-search"]') as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })) })
  await settle()
}
/** Planning #518: Sort is a segmented choice, each option its own button. */
async function sortBy(value: string) {
  await click(q(`[data-testid="remote-sort-${value}"]`))
}
async function choose(testId: string, value: string) {
  const select = q(`[data-testid="${testId}"]`) as HTMLSelectElement
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  await act(async () => { set.call(select, value); select.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
}

describe('each card, as the mockup draws it', () => {
  it('leads with its system\'s mark; one that did not answer is greyed, one not checked since an earlier build is the Linux penguin', async () => {
    install(state())
    await mount()
    const mark = (label: string) => q('[data-testid="machine-mark"]', card(label))!
    expect(mark('build-box').dataset.kind).toBe('rocky')
    expect(mark('garage-pi').dataset.kind).toBe('pi')
    expect(mark('studio-mac').dataset.kind).toBe('macos')
    expect(mark('legacy-box').dataset.kind).toBe('linux')
    expect(mark('attic-server').dataset.kind).toBe('ubuntu')
    expect(mark('attic-server').dataset.dim).toBe('true')
    // planning #518: the mark is decoration now; the card's pill and facts say it is not reachable.
    expect(mark('attic-server').style.opacity).toBe('0.55')
    expect(mark('build-box').dataset.dim).toBeUndefined()
  })

  it('its system and version with the architecture as a chip; plain Linux until a Check of this build reads it', async () => {
    install(state())
    await mount()
    const system = (label: string) => q('[data-testid="remote-machine-system"]', card(label))!
    expect(system('build-box').textContent).toBe('Rocky Linux 9.5x86-64')
    expect(q('[data-testid="remote-machine-arch"]', system('build-box'))?.textContent).toBe('x86-64')
    expect(system('garage-pi').textContent).toBe('Raspberry Pi OS 12arm64')
    expect(system('legacy-box').textContent).toBe('Linuxx86-64')
    expect(q('[data-testid="remote-machine-arch"]', system('legacy-box'))?.textContent).toBe('x86-64')
  })

  it('when it last answered: Seen just now, Seen at a time; Not reachable with when it last was', async () => {
    install(state())
    await mount()
    const status = (label: string) => q('[data-testid="remote-machine-status"]', card(label))!
    expect(status('build-box').textContent).toBe('Seen just now')
    expect(status('build-box').dataset.tone).toBe('ok')
    expect(status('garage-pi').textContent).toBe(`Seen ${seenText(T0 - HOUR, Date.now())}`)
    expect(status('attic-server').textContent).toBe('Not reachable')
    expect(status('attic-server').dataset.tone).toBe('warn')
    expect(status('attic-server').title).toContain('could not be reached: it did not answer.')
    // Planning #518: a fact of its own on the card's facts line (its dot is drawn, not text).
    expect(q('[data-testid="remote-machine-seen"]', card('attic-server'))?.textContent).toBe('Last seen 3 days ago')
    // A machine that answers says nothing of when it last did beside its address.
    expect(q('[data-testid="remote-machine-seen"]', card('build-box'))).toBeNull()
    // Not reachable is not "Not checked: ..." as well: the pill says it.
    expect(q('[data-testid="remote-machine-state"]', card('attic-server'))).toBeNull()
    // No time kept for it: the pill says checked.
    expect(status('legacy-box').textContent).toBe('Checked')
  })

  it('its address without :22, its port when it is another, and its board beside it', async () => {
    install(state())
    await mount()
    const address = (label: string) => q('[data-testid="remote-machine-address"]', card(label))!
    expect(address('build-box').textContent).toBe('dev@build.lan')
    expect(address('build-box').title).toBe('dev@build.lan:22')
    expect(address('attic-server').textContent).toContain('ops@198.51.100.24:2222')
    // 2.1.3-beta.30 (screens S3/S4): the address beside the name; its board the next fact on the system line, after its system.
    expect(address('garage-pi').textContent).toBe('pi@192.0.2.33')
    expect(q('[data-testid="remote-machine-system"]', card('garage-pi'))!.nextElementSibling).toBe(q('[data-testid="remote-machine-board"]', card('garage-pi')))
    expect(q('[data-testid="remote-machine-board"]', card('garage-pi'))?.textContent).toBe('Raspberry Pi 5')
  })
})

describe('the toolbar', () => {
  it('sorts by Last seen first: most recent first, never seen last', async () => {
    install(state())
    await mount()
    // Planning #518: Sort is the Accounts page's segmented choice, its label shown.
    expect(q('[data-testid="remote-sort"]')?.getAttribute('role')).toBe('group')
    expect([...q('[data-testid="remote-sort"]')!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Last seen', 'Name', 'Kind'])
    expect(q('[data-testid="remote-sort-seen"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(names()).toEqual(['build-box', 'studio-mac', 'garage-pi', 'attic-server', 'legacy-box'])
    // The count joins the title; a screen reader hears "machines" after it.
    expect(count()).toBe('5 machines')
    expect(shownText(q('[data-testid="remote-list-count"]'))).toBe('5')
    expect(q('[data-testid="remote-filter-clear"]')).toBeNull()
  })

  it('Name and Kind sort it their ways', async () => {
    install(state())
    await mount()
    await sortBy('name')
    expect(names()).toEqual(['attic-server', 'build-box', 'garage-pi', 'legacy-box', 'studio-mac'])
    expect(q('[data-testid="remote-sort-name"]')?.getAttribute('aria-pressed')).toBe('true')
    await sortBy('kind')
    expect(names()).toEqual(['studio-mac', 'legacy-box', 'build-box', 'attic-server', 'garage-pi'])
  })

  it('the search filters by name or address, counts what shows, and Clear shows every card again', async () => {
    install(state())
    await mount()
    await type('pi')
    expect(names()).toEqual(['garage-pi'])
    expect(count()).toBe('1 of 5 machines')
    expect(shownText(q('[data-testid="remote-list-count"]'))).toBe('1 of 5')
    await type('198.51.100.24')
    expect(names()).toEqual(['attic-server'])
    await click(q('[data-testid="remote-filter-clear"]'))
    expect(names()).toHaveLength(5)
    expect(count()).toBe('5 machines')
    expect((q('[data-testid="remote-filter-search"]') as HTMLInputElement).value).toBe('')
  })

  it('Kind: Linux holds every distribution, a Raspberry Pi is its own, and macOS records are macOS', async () => {
    install(state())
    await mount()
    expect([...(q('[data-testid="remote-filter-kind"]') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['All kinds', 'Windows', 'macOS', 'Linux', 'Raspberry Pi'])
    await choose('remote-filter-kind', 'linux')
    expect(names()).toEqual(['build-box', 'attic-server', 'legacy-box'])
    await choose('remote-filter-kind', 'pi')
    expect(names()).toEqual(['garage-pi'])
    await choose('remote-filter-kind', 'macos')
    expect(names()).toEqual(['studio-mac'])
    await choose('remote-filter-kind', 'windows')
    expect(names()).toEqual([])
    expect(q('[data-testid="remote-no-match"]')?.textContent).toBe('No machines match.')
    expect(count()).toBe('0 of 5 machines')
  })

  it('Status: Reachable, Not reachable, pressed as chosen', async () => {
    install(state())
    await mount()
    const seg = q('[data-testid="remote-filter-status"]')!
    expect([...seg.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['All', 'Reachable', 'Not reachable', 'Not added yet'])
    // Each status but All carries the rows' dot for it (RowDot, as the rows draw it).
    const dot = (label: string) => (button(label, seg)!.querySelector('span[aria-hidden="true"]') as HTMLElement | null)?.style.background ?? null
    expect(dot('All')).toBeNull()
    expect(dot('Reachable')).toBe('var(--status-success)')
    expect(dot('Not reachable')).toBe('var(--status-warning)')
    expect(dot('Not added yet')).toBe('transparent')
    expect(button('Reachable', seg)!.querySelector('span[aria-hidden="true"]')!.className).toContain('shrink-0')
    await click(button('Not reachable', seg))
    expect(names()).toEqual(['attic-server'])
    expect(button('Not reachable', seg)?.getAttribute('aria-pressed')).toBe('true')
    expect(button('All', seg)?.getAttribute('aria-pressed')).toBe('false')
    await click(button('Reachable', seg))
    expect(names()).toEqual(['build-box', 'studio-mac', 'garage-pi', 'legacy-box'])
  })
})

describe('the machine being added', () => {
  it('is a card of its own, last whatever the sort, with the question and its Details', async () => {
    const remote = install(state())
    await mount()
    await click(button('Add a machine'))
    expect(remote.prepare).toHaveBeenCalledWith('cfg-render')
    expect(names()).toEqual(['build-box', 'studio-mac', 'garage-pi', 'attic-server', 'legacy-box', 'adding'])
    const adding = q('[data-testid="remote-consent"]')!
    expect(q('[data-testid="machine-mark"]', adding)?.dataset.kind).toBe('unknown')
    expect(adding.textContent).toContain('render-node')
    expect(adding.textContent).toContain('Not added yet')
    expect(adding.textContent).toContain('System not known yet')
    expect(adding.textContent).toContain('Install the session helper on render-node?')
    // Recheck of the fixes: the card stays a plain list item, as the others
    // are; the question inside it (with Install, Cancel and Details) is the group.
    expect(adding.tagName).toBe('LI')
    expect(adding.hasAttribute('role')).toBe(false)
    const question = q('[role="group"][aria-label="Install the session helper"]', adding)!
    expect(question).not.toBeNull()
    expect(question.textContent).toContain('Install the session helper on render-node?')
    expect(button('Install', question)).toBeTruthy()
    expect(button('Cancel', question)).toBeTruthy()
    expect(q('[data-testid="remote-consent-details"]', question)).not.toBeNull()
    const details = q('[data-testid="remote-consent-details"]', adding) as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect([...details.querySelectorAll('p')].map((p) => p.textContent)).toEqual(DETAILS)
    expect(count()).toBe('6 machines')
    // Add waits while the question is open.
    expect(button('Add a machine')?.disabled).toBe(true)
    await sortBy('name')
    expect(names()[names().length - 1]).toBe('adding')
  })

  it('Not added yet shows it alone; Install sends the add with the question\'s token', async () => {
    const remote = install(state())
    await mount()
    await click(button('Add a machine'))
    await click(button('Not added yet', q('[data-testid="remote-filter-status"]')!))
    expect(names()).toEqual(['adding'])
    await click(button('Install'))
    expect(remote.add).toHaveBeenCalledWith('c'.repeat(32))
    expect(q('[data-testid="remote-consent"]')).toBeNull()
  })

  // Review of the build (MAJOR): the question is a card in the filtered list,
  // so a filter set before Add could hide it while Add and the config list
  // wait on it. The question opening clears every filter.
  it('a filter set before Add is cleared when the question opens, so the question is in view', async () => {
    const remote = install(state())
    await mount()
    await choose('remote-filter-kind', 'linux')
    await click(button('Add a machine'))
    expect(remote.prepare).toHaveBeenCalledTimes(1)
    expect(q('[data-testid="remote-consent"]')).not.toBeNull()
    expect((q('[data-testid="remote-filter-kind"]') as HTMLSelectElement).value).toBe('all')
    expect(q('[data-testid="remote-filter-clear"]')).toBeNull()
    expect(count()).toBe('6 machines')
    await click(button('Cancel'))
    // The same with the Status filter on Not reachable, and with a search.
    await click(button('Not reachable', q('[data-testid="remote-filter-status"]')!))
    await type('attic')
    expect(names()).toEqual(['attic-server'])
    await click(button('Add a machine'))
    expect(q('[data-testid="remote-consent"]')).not.toBeNull()
    expect(button('All', q('[data-testid="remote-filter-status"]')!)?.getAttribute('aria-pressed')).toBe('true')
    expect((q('[data-testid="remote-filter-search"]') as HTMLInputElement).value).toBe('')
    expect(names()[names().length - 1]).toBe('adding')
  })

  it('an Add that cannot ask keeps the filters as they were', async () => {
    const remote = install(state())
    remote.prepare.mockResolvedValueOnce({ ok: false, message: 'render-node could not be reached.' } as never)
    await mount()
    await choose('remote-filter-kind', 'pi')
    await click(button('Add a machine'))
    expect(q('[data-testid="remote-consent"]')).toBeNull()
    expect((q('[data-testid="remote-filter-kind"]') as HTMLSelectElement).value).toBe('pi')
    expect(q('[data-testid="remote-notice"]')?.textContent).toBe('render-node could not be reached.')
  })

})

describe('no machine yet', () => {
  it('one line says what to do, and there is no toolbar', async () => {
    install(state({ machines: [] }))
    await mount()
    expect(q('[data-testid="remote-empty"]')?.textContent).toBe('No other machines yet. Pick a saved SSH config and press Add a machine.')
    expect(q('[data-testid="remote-list-tools"]')).toBeNull()
    expect(q('[data-testid="remote-machine-list"]')).toBeNull()
  })

  it('with no saved SSH config either, it says to save one', async () => {
    install(state({ machines: [], candidates: [] }))
    await mount()
    expect(q('[data-testid="remote-empty"]')?.textContent).toBe('No other machines yet. Save an SSH config that signs in with a key, then add it here.')
  })

  // Review of the build (MINOR): when the list did not load, or the build
  // carries no host helper, the line above the list says why, and "No other
  // machines yet" (with "press Add a machine") would not be true.
  it('a list that did not load, or a build with no host helper, says only why: no empty-list line', async () => {
    const unread = 'The list of other machines did not load. Nothing on it was changed; the app\'s log says why.'
    install(state({ machines: [], candidates: [], bundled: { ok: false, why: unread } }))
    await mount()
    expect(q('[data-testid="remote-no-helper"]')?.textContent).toBe(unread)
    expect(q('[data-testid="remote-empty"]')).toBeNull()
    act(() => root.unmount())
    container.remove()
    install(state({ machines: [], bundled: { ok: false, why: NO_HOST_HELPER } }))
    await mount()
    expect(button('Add a machine')?.disabled).toBe(true)
    expect(q('[data-testid="remote-empty"]')).toBeNull()
  })
})
