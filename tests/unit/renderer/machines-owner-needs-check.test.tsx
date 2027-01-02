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

  it('it beats a record that says Unreachable: the owner\'s reading is the newer one', async () => {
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

// Lane MACP43: after a Check a machine refused, the bar names the setting to look at and where it is, the words a tab's note gives
// (shared/machine-setup-rows.ts refusalPlaceOf), before the reason it had; nothing where that function says nothing.
describe('a refused Check names its setting in the bar', () => {
  const LOGIN = 'Check Remote Login: System Settings, General, Sharing, Remote Login'
  const KEY = 'For an administrator, check the key file: C:\\ProgramData\\ssh\\administrators_authorized_keys'
  const REFUSED = 'mac.lan could not be reached: it refused the connection.'
  /** As the page draws data: with no full stop (shared/machine-reason-words.ts reasonDataText). */
  const SHOWN = REFUSED.slice(0, -1)
  const failed = (c: string, o: Record<string, unknown>, reach?: Record<string, string>) => machine({ did: did(c), label: 'mac-box', target: 'dev@mac.lan:22', kind: 'macos', os: 'macOS 15.1', reachable: false, checked: false, lastSeen: undefined, lastCheck: { at: T0, ok: false, detail: REFUSED, ...(reach ? { reach } : {}) }, ...o } as never)
  const lineFor = async (m: ReturnType<typeof machine>): Promise<string> => {
    install({ remote: remoteState([m]) })
    await mount(page())
    await click(card('mac-box'))
    return visible($('machines-bar-needs-check-line'))
  }

  it('a Mac that answered before: the setting, then when it last answered, the whole line on hover', async () => {
    const line = await lineFor(failed('d', { lastSeen: T0 - 60_000 }, { how: 'refused' }))
    expect(line.startsWith(`${LOGIN}. Last seen `)).toBe(true)
    expect($('machines-bar-needs-check-line')?.querySelector('[data-reason="data"]')?.getAttribute('title')).toBe(line)
  })

  it('a Mac never seen: the setting, then the reason its Check gave', async () => {
    expect(await lineFor(failed('d', {}, { how: 'refused' }))).toBe(`${LOGIN}. ${SHOWN}`)
  })

  it('a Windows PC that refused the key: the key file', async () => {
    const line = await lineFor(failed('d', { kind: 'windows', os: 'Windows', reachable: true }, { how: 'sign-in' }))
    expect(line.startsWith(`${KEY}. `)).toBe(true)
  })

  // The bar is narrow: the line that holds a place wraps, so the place is read with no hover. Every other line is cut to one
  // line in a row of the same height, as it was (a layout this DOM cannot measure, so the classes are read).
  const dataOf = (): HTMLElement => $('machines-bar-needs-check-line')!.querySelector('[data-reason="data"]') as HTMLElement
  const rowOf = (): HTMLElement => $('machines-bar-needs-check-line')!.parentElement as HTMLElement

  it.each([
    ['a Mac that answered before', { lastSeen: T0 - 60_000 }, false],
    ['a Mac never seen', {}, false],
    ['the owner\'s word with a place', { reachable: true }, true],
  ] as const)('%s: the line with a place is not cut', async (_name, over, owned) => {
    install({ remote: remoteState([failed('d', over, { how: owned ? 'sign-in' : 'refused' })]) })
    await mount(page())
    if (owned) await say([needsCheck(did('d'), 'sign-in')])
    await click(card('mac-box'))
    expect(dataOf().textContent?.startsWith(LOGIN)).toBe(true)
    expect(dataOf().className).not.toMatch(/truncate|overflow-hidden|whitespace-nowrap|line-clamp/)
    expect(dataOf().className).toMatch(/\bbreak-words\b/)
    expect(rowOf().className).toContain('items-start')
  })

  it('a line with no place is cut to one line, its row as it was', async () => {
    await lineFor(failed('d', { kind: 'linux', os: 'Linux' }, { how: 'refused' }))
    expect(dataOf().className).toBe('min-w-0 truncate')
    expect(rowOf().className).toBe('flex items-center gap-2 min-w-0')
  })

  it('a line that says only Last seen is as it was', async () => {
    await lineFor(failed('d', { kind: 'linux', os: 'Linux', lastSeen: T0 - 60_000 }, { how: 'refused' }))
    expect($('machines-bar-needs-check-line')!.className).toBe('min-w-0 truncate text-[12px] leading-5')
    expect(rowOf().className).toBe('flex items-center gap-2 min-w-0')
  })

  it.each([
    ['a Linux machine', { kind: 'linux', os: 'Linux' }, { how: 'refused' }],
    ['a sign-in that was not given', {}, { how: 'sign-in', missed: 'not-given' }],
    ['a Check that did not say how far it got', {}, undefined],
  ] as const)('%s: the reason alone', async (_name, over, reach) => {
    expect(await lineFor(failed('d', over, reach))).toBe(SHOWN)
  })

  // The owner's word decides over the record (machines/model.ts): where it lists the machine out for another cause, the record's
  // setting is not in question.
  it.each([
    ['silent', 'Last seen '],
    ['refused', `${LOGIN}. Last seen `],
  ] as const)('the owner says the machine is out as %s, the Check said refused: the line reads "%s..."', async (how, starts) => {
    install({ remote: remoteState([failed('d', { reachable: true, lastSeen: T0 - 60_000 }, { how: 'refused' })]) })
    await mount(page())
    await say([{ did: did('d'), state: 'unreachable', since: 1, how }])
    await click(card('mac-box'))
    expect(visible($('machines-bar-needs-check-line')).startsWith(starts)).toBe(true)
  })

  // The owner says Ping only where the machine answers a ping and nothing else; a Check has no ping and says silent for the same.
  it.each(['silent', 'ping'] as const)('the owner says the machine is out as %s, the Check heard nothing: both settings, then when it last answered', async (how) => {
    install({ remote: remoteState([failed('d', { reachable: true, lastSeen: T0 - 60_000 }, { how: 'silent' })]) })
    await mount(page())
    await say([{ did: did('d'), state: 'unreachable', since: 1, how }])
    await click(card('mac-box'))
    expect(visible($('machines-bar-needs-check-line'))).toMatch(/^Check Remote Login: .*Check the firewall: .*Last seen /)
  })

  it('the owner\'s word names it too where the Check stopped at the same, and only there', async () => {
    install({ remote: remoteState([failed('d', { reachable: true }, { how: 'sign-in' })]) })
    await mount(page())
    await say([needsCheck(did('d'), 'sign-in')])
    await click(card('mac-box'))
    expect(visible($('machines-bar-needs-check-line'))).toBe(`${LOGIN}. Sign-in refused`)
    await say([needsCheck(did('d'), 'host-key')])
    expect(visible($('machines-bar-needs-check-line'))).toBe('Host key changed')
  })
})
