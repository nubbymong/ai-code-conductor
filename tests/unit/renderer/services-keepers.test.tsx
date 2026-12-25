// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 1): Services lists the keepers. When the session helper on this
 * computer keeps running for saved tabs the app is not attached to (the app closed and opened
 * again, or the tab is restored and not yet taken over), its card says which tabs it keeps: the
 * tabs' names, up to three; more than three say how many (all of them, however many), and the list
 * stands under them in the card's Sessions block (Advanced; Simple says the line under the system
 * line). State and names only, no sentence. It reads what the card
 * already reads (the machine status's held sessions: no new poll). A report the app runs on its
 * own, a partner terminal, a session the app is attached to and a held terminal that no tab has
 * (a crash left it, and the helper is ending it) are not tabs it keeps. A name is whole: the card
 * draws it with an ellipsis where it is too long, and the hover and the fold have all of it.
 *
 * An added machine's card has no list of names to read: the machine's own sessions come from a
 * separate read the Machines page takes, so its card says nothing of keepers here.
 *
 * Mutants this must catch: an attached session listed; a report listed; a partner listed; a held
 * terminal with no tab listed; four names drawn on the card; the count drawn for three; a name that is
 * not bounded; a name cut where the card could cut it; a count that stops at the list's bound.
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HelperHealthSnapshot } from '../../../src/shared/service-health'
import { HELPER_HEALTH_THIS_COMPUTER } from '../../../src/shared/service-health'
import type { HeldSession, MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { helperCards, KEEPS_INLINE_MAX, KEEPS_MAX, KEEPS_NAME_MAX, keptNames, machineUsageGroups } from '../../../src/renderer/components/services/servicesModel'
import { MachineCard } from '../../../src/renderer/components/services/MachineCard'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const NOW = 1_765_200_000_000
const held = (id: string, label: string, over: Partial<HeldSession> = {}): HeldSession => ({
  id: `pt${id}`.padEnd(12, 'x'), kind: 'plain', label, startedAt: NOW - 60_000, attached: false, tabOpen: true, ...over,
})

function status(sessions: HeldSession[]): MachineStatus {
  return { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.0' }, sessions, system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
}
const helpers: HelperHealthSnapshot = {
  capturedAt: NOW, since: NOW - 86_400_000,
  machines: [{
    id: HELPER_HEALTH_THIS_COMPUTER, holders: 2, answered: 2, older: 0, held: 2, cpu: 3, mem: 1000, up: 60, started: NOW - 60_000, errors: 0, version: [0, 4, 0], readAt: NOW - 1000,
    history: { cpu: [], mem: [] }, linkedAt: NOW - 60_000, lostAt: null,
  } as never],
}
const cardsOf = (sessions: HeldSession[], machines: RemoteMachineView[] = []) => helperCards({ helpers, status: status(sessions), machines, platform: 'win32' })
const local = (sessions: HeldSession[]) => cardsOf(sessions)[0]

describe('the keepers, in the model', () => {
  it('the bounds are the ones the card is drawn with', () => {
    expect(KEEPS_INLINE_MAX).toBe(3)
    expect(KEEPS_NAME_MAX).toBe(200)
    expect(KEEPS_MAX).toBe(200)
  })

  it('names the tabs kept that no app is attached to, in the order the helper lists them', () => {
    expect(local([held('1', 'App Dev'), held('2', 'Docs')]).keeps).toEqual(['App Dev', 'Docs'])
  })

  it('does not list a session the app is attached to', () => {
    expect(local([held('1', 'App Dev', { attached: true }), held('2', 'Docs')]).keeps).toEqual(['Docs'])
    expect(local([held('1', 'App Dev', { attached: true })]).keeps).toEqual([])
  })

  it('does not list a report the app runs on its own, nor a partner terminal', () => {
    expect(local([held('1', 'Insights report', { run: true }), held('2', 'Docs partner', { kind: 'partner' }), held('3', 'Docs')]).keeps).toEqual(['Docs'])
  })

  it('a held terminal that no tab has (a crash left it, and the helper is ending it) is not a tab it keeps', () => {
    expect(local([held('1', 'Left behind', { tabOpen: false }), held('2', 'Docs')]).keeps).toEqual(['Docs'])
    expect(local([held('1', 'Left behind', { tabOpen: false })]).keeps).toEqual([])
    expect(keptNames([{ ...held('1', 'No flag'), tabOpen: undefined as never }])).toEqual([])
  })

  it('a name is text and one line; one that is empty is a Session; a long one is whole (the card draws the ellipsis)', () => {
    const whole = 'A very long session name indeed here, and then some more'
    const [long, blank, spaced] = local([held('1', whole), held('2', '   '), held('3', 'two\nlines\there')]).keeps
    expect(long).toBe(whole)
    expect(blank).toBe('Session')
    expect(spaced).toBe('two lines here')
  })

  it('a name no one would draw is bounded, ending in an ellipsis where it was cut', () => {
    const [cut] = local([held('1', 'x'.repeat(KEEPS_NAME_MAX + 50))]).keeps
    expect([...cut]).toHaveLength(KEEPS_NAME_MAX)
    expect(cut.endsWith('\u2026')).toBe(true)
  })

  it('at most 200 names are listed, and the count is of all of them', () => {
    const many = Array.from({ length: 260 }, (_, i) => held(String(i), `Tab ${i}`))
    const c = local(many)
    expect(c.keeps).toHaveLength(200)
    expect(c.keepsTotal).toBe(260)
    expect(local([held('1', 'A'), held('2', 'B')]).keepsTotal).toBe(2)
    expect(local([]).keepsTotal).toBe(0)
  })

  it('no status, or none held: none', () => {
    expect(helperCards({ helpers, status: null, machines: [], platform: 'win32' })[0].keeps).toEqual([])
    expect(local([]).keeps).toEqual([])
  })

  it('an added machine\'s card keeps no names: the card has none to read', () => {
    const box = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true, inUse: 1, lastCheck: { at: NOW, ok: true } } as unknown as RemoteMachineView
    const cards = cardsOf([held('1', 'App Dev')], [box])
    expect(cards[1].keeps).toEqual([])
  })
})

describe('the keepers, on the card', () => {
  let root: Root | null = null
  let container: HTMLElement | null = null
  afterEach(() => { if (root) act(() => { root!.unmount() }); container?.remove(); root = null; container = null })

  function draw(sessions: HeldSession[], advanced = true): HTMLElement {
    if (root) act(() => { root!.unmount() })
    container?.remove()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const usage = { at: null, reading: true, app: null, report: null, groups: machineUsageGroups(null, () => null) }
    act(() => {
      root!.render(React.createElement(MachineCard, { c: local(sessions), slug: 'this-computer', advanced, sum: { cpu: null, mem: null, noReport: 0 }, usage, busy: false, onAct: () => {}, menuOpen: false, onMenu: () => {} }))
    })
    return container
  }

  it('one to three names: they are on the card, as state and names, with no sentence', () => {
    const c = draw([held('1', 'App Dev'), held('2', 'Docs')])
    // In Advanced, once, in the Sessions block.
    expect([...c.querySelectorAll('[data-keeps]')].map((el) => !!el.closest('[data-testid="svc-helper-this-computer-usage-sessions"]'))).toEqual([true])
    const line = c.querySelector('[data-keeps]')!
    expect(line.textContent).toBe('Kept: App Dev, Docs')
    expect(line.getAttribute('title')).toBe('App Dev, Docs')
    expect(c.querySelector('[data-keeps-list]')).toBeNull()
    // In Simple, under the system line, where the block is shut.
    const s = draw([held('1', 'App Dev'), held('2', 'Docs')], false)
    expect(s.querySelector('.svc-c > [data-keeps]')!.textContent).toBe('Kept: App Dev, Docs')
  })

  it('three is the most the card says by name', () => {
    expect(draw([held('1', 'A'), held('2', 'B'), held('3', 'C')]).querySelector('[data-keeps]')!.textContent).toBe('Kept: A, B, C')
  })

  it('more than three: the card says how many, and the names are in its fold, one each', () => {
    const c = draw([held('1', 'A'), held('2', 'B'), held('3', 'C'), held('4', 'D')])
    expect(c.querySelector('[data-keeps]')!.textContent).toBe('Kept: 4')
    expect(c.querySelector('[data-keeps]')!.getAttribute('title')).toBe('A, B, C, D')
    expect([...c.querySelectorAll('[data-keeps-list] li')].map((li) => li.textContent)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('a helper that keeps more than the list holds still says how many it keeps', () => {
    const c = draw(Array.from({ length: 260 }, (_, i) => held(String(i), `Tab ${i}`)))
    expect(c.querySelector('[data-keeps]')!.textContent).toBe('Kept: 260')
    expect(c.querySelectorAll('[data-keeps-list] li')).toHaveLength(200)
  })

  it('a long name is whole in the hover and the fold: the card\'s own ellipsis cuts it where it is drawn', () => {
    const whole = 'conductor release prep tab for the long weekend'
    const c = draw([held('1', whole), held('2', 'B'), held('3', 'C'), held('4', 'D')])
    expect(c.querySelector('[data-keeps]')!.getAttribute('title')).toBe(`${whole}, B, C, D`)
    expect(c.querySelector('[data-keeps-list] li')!.textContent).toBe(whole)
  })

  it('nothing kept: nothing drawn', () => {
    const c = draw([held('1', 'A', { attached: true })])
    expect(c.querySelector('[data-keeps]')).toBeNull()
    expect(c.querySelector('[data-keeps-list]')).toBeNull()
  })

  it('the names are text: a name that looks like markup is shown as it is', () => {
    const c = draw([held('1', '<b>x</b>')])
    expect(c.querySelector('[data-keeps]')!.textContent).toBe('Kept: <b>x</b>')
    expect(c.querySelector('[data-keeps] b')).toBeNull()
  })
})
