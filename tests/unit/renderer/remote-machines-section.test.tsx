// @vitest-environment jsdom
//
// The Machines page's other machines (2.1.3-beta.32, lane L6;
// the approved mockup "Accounts and Machines" v3): each machine a
// tile, two to a row and one under 600 px of list; its state in a word
// (Reachable, Unreachable, Checking; Needs Check as its one Check pill);
// the contexts in place of the filter bar, each with its count above 0; its
// stamps; its name renamed in place; and its bar (Needs Check, Name and
// Address, Running, VMs and containers as of its last Check, Accounts,
// Connection, Software with the Claude Code and Codex versions and Last seen
// with Check; Remove in the head's menu, asked first).
// A record a beta.31 or stable build saved under a config's name shows the
// host's name from its first Check on.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React, { act } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { $, $$, click, fakeWidth, flush, install, key, machine, mount, pick, remoteState, rerender, tool, type, unmount, visible } from './machines-harness'
import '../../helpers/window-providers'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { harnessesOf, connectionRowsOf, needsCheckOf } = await import('../../../src/renderer/components/RemoteMachinesSection')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const TWO = machine({ did: '2'.repeat(32), label: 'lab-pi', target: 'pi@lab-pi.lan:22', kind: 'pi', os: 'Raspberry Pi OS 13', arch: 'arm64', board: 'Raspberry Pi 5' })
const CHECK = machine({ did: '3'.repeat(32), label: 'mini', target: 'me@mini.lan:22', checked: false, lastCheckCode: 'other-helper' })
const DOWN = machine({ did: '4'.repeat(32), label: 'old-nas', target: 'admin@old-nas.lan:2222', reachable: false, lastCheckCode: 'no-answer' })

const page = (active = true) => <MachinesPage active={active} />
const cards = () => $$('remote-machine')
const card = (did: string) => cards().find((c) => c.dataset.did === did) ?? null
const inCard = (did: string, id: string) => card(did)?.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const toastText = () => visible($('machines-toast'))
const toastOk = () => $('machines-toast')?.querySelector('[data-ok]')?.getAttribute('data-ok')

beforeEach(() => { delete (globalThis as any).ResizeObserver })
afterEach(() => unmount())

describe('the other machines\' cards', () => {
  it('two to a row on a wide list, one under 600 px; This computer stays full width above them', async () => {
    const width = fakeWidth(900)
    install({ remote: remoteState([ONE, TWO, CHECK]) })
    await mount(page())
    expect($('remote-machines')?.dataset.cols).toBe('2')
    expect($('remote-machine-list')?.dataset.cols).toBe('2')
    expect(card(ONE.did)?.dataset.layout).toBe('tile')
    expect($('machines-this-section')?.parentElement).toBe($('machines-list'))
    await width.set(560)
    expect($('remote-machines')?.dataset.cols).toBe('1')
    expect($('remote-machine-list')?.dataset.cols).toBe('1')
    // One column: the head and its sessions share the first line, the stamps under both.
    expect(card(ONE.did)?.dataset.layout).toBe('row')
    await width.set(600)
    expect($('remote-machines')?.dataset.cols).toBe('2')
    width.restore()
  })

  it("the width it goes by is the cards' own: the list's box less its padding, from the first reading on", async () => {
    const { useListWidth } = await import('../../../src/renderer/components/machines/Cards')
    const seen: number[] = []
    const rect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      return this.dataset.testid === 'probe' ? ({ width: 640, height: 400, top: 0, left: 0, right: 640, bottom: 400, x: 0, y: 0, toJSON: () => ({}) } as DOMRect) : rect.call(this)
    }
    function Probe() {
      const ref = React.useRef<HTMLDivElement>(null)
      seen.push(useListWidth(ref))
      return <div ref={ref} data-testid="probe" style={{ paddingLeft: 24, paddingRight: 24 }} />
    }
    try { await mount(<Probe />) } finally { HTMLElement.prototype.getBoundingClientRect = rect }
    // 640 px of box, 24 px of padding each side: 592 px of cards, so one column.
    expect(seen.at(-1)).toBe(592)
  })

  it('each card: the machine\'s own name, its state word, its facts, its stamps and its accounts count', async () => {
    install({ remote: remoteState([{ ...TWO, tools: { at: 1, tools: [tool({ tool: 'docker' }), tool({ tool: 'podman', running: false })] } }]) })
    await mount(page())
    expect(visible(inCard(TWO.did, 'remote-machine-name'))).toBe('lab-pi')
    expect(visible(inCard(TWO.did, 'remote-machine-state'))).toBe('Reachable')
    expect(visible(inCard(TWO.did, 'remote-machine-facts'))).toBe('Raspberry Pi OS 13 arm64 Raspberry Pi 5')
    expect(visible(inCard(TWO.did, 'remote-machine-tools-docker'))).toBe('Docker')
    expect(inCard(TWO.did, 'remote-machine-tools-podman')?.dataset.off).toBe('true')
    expect(card(TWO.did)?.getAttribute('aria-label')).toBe('lab-pi, Reachable')
    expect(document.body.textContent).toContain('2 machines · 0 sessions running')
  })

  it('each state in its word: Needs Check is its own Check pill; Unreachable dims its mark; a Check that runs reads Checking', async () => {
    let checked: () => void = () => {}
    const f = install({ remote: remoteState([ONE, CHECK, DOWN]) })
    f.remote.check.mockImplementation(() => new Promise((r) => { checked = () => r({ ok: true, message: '' }) }))
    await mount(page())
    expect(cards().map((c) => c.dataset.state)).toEqual(['reachable', 'check', 'down'])
    expect(inCard(CHECK.did, 'remote-machine-state')).toBeNull()
    expect(visible(inCard(CHECK.did, 'remote-machine-check'))).toBe('Check')
    expect(card(CHECK.did)?.getAttribute('aria-label')).toBe('mini, Needs Check')
    expect(inCard(ONE.did, 'remote-machine-check')).toBeNull()
    expect(inCard(DOWN.did, 'remote-machine-check')).toBeNull()
    expect(card(DOWN.did)?.querySelector('[data-testid="machine-mark"]')?.getAttribute('data-dim')).toBe('true')
    expect(visible(inCard(DOWN.did, 'remote-machine-state'))).toBe('Unreachable')
    await click(inCard(CHECK.did, 'remote-machine-check'))
    expect(f.remote.check).toHaveBeenCalledWith(CHECK.did)
    expect(visible(inCard(CHECK.did, 'remote-machine-state'))).toBe('Checking')
    // The Check's own button does not open its bar: the bar stays on This computer.
    expect($('machines-bar-this')).toBeTruthy()
    expect($('machines-bar-remote')).toBeNull()
    checked()
    await flush()
    expect(toastText()).toBe('Checked')
  })

  it('the contexts: All, Reachable, Needs Check, Unreachable, each with its count above 0; a context with none reads No machines match', async () => {
    install({ remote: remoteState([ONE, TWO, CHECK]) })
    await mount(page())
    const counts = ['all', 'reachable', 'check', 'down'].map((k) => visible($(`machines-context-${k}`)))
    expect(counts).toEqual(['All 3', 'Reachable 2', 'Needs Check 1', 'Unreachable'])
    expect($('machines-context-down-count')).toBeNull()
    expect($('machines-context-all')?.getAttribute('aria-selected')).toBe('true')
    await click($('machines-context-check'))
    expect(cards().map((c) => c.dataset.did)).toEqual([CHECK.did])
    await click($('machines-context-down'))
    expect(cards()).toHaveLength(0)
    expect(visible($('machines-no-match'))).toBe('No machines match')
    await click($('machines-context-all'))
    expect(cards()).toHaveLength(3)
  })

  it('a machine under Check stays in its context until the Check settles', async () => {
    const f = install({ remote: remoteState([ONE, CHECK]) })
    f.remote.check.mockImplementation(() => new Promise(() => {}))
    await mount(page())
    await click($('machines-context-check'))
    await click(inCard(CHECK.did, 'remote-machine-check'))
    expect(cards().map((c) => c.dataset.did)).toEqual([CHECK.did])
  })

  // 2.1.3-beta.38 (the remote cutover): its first part, Remote sessions off
  // with Turn on, went with the switch.
  it('none added: No other machines; not in this build: Not available, with its line', async () => {
    install({ remote: remoteState([]) })
    await mount(page())
    expect(visible($('remote-none'))).toBe('No other machines')
    expect($('machines-contexts')).toBeNull()
    unmount()
    install({ remote: remoteState([], { available: false, bundledCode: 'no-host-helper' }) })
    await mount(page())
    expect(visible($('remote-not-available'))).toBe('Not available No helper for other machines in this build')
  })
})

// 2.1.3-beta.34 lane ND (the approved mockup v3's kebab-other-machines):
// Other machines' head has a "..." menu, its one item How it works, which
// opens the Feature Guide on its Machines card (how remote tabs work is said
// there, not on the page: plan section 3.4).
describe('Other machines\' "..." menu', () => {
  it('in the head after Add a machine, named for the section; its one item, How it works, opens the guide\'s Machines card', async () => {
    const asked = vi.fn()
    const hear = (e: Event) => asked((e as CustomEvent).detail)
    window.addEventListener('app:openGuide', hear)
    try {
      install({ remote: remoteState([ONE]) })
      await mount(page())
      const more = $('remote-machines-more') as HTMLButtonElement
      expect(more.getAttribute('aria-label')).toBe('Other machines: actions')
      expect(more.getAttribute('aria-haspopup')).toBe('menu')
      // In the head, after Add a machine.
      const head = $('remote-machines-title')!.parentElement!
      expect(head.contains(more)).toBe(true)
      expect($('remote-add')!.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      await click(more)
      const items = [...($('remote-machines-more-menu')?.querySelectorAll('[role="menuitem"]') ?? [])]
      expect(items.map((i) => i.textContent)).toEqual(['How it works'])
      await click($('remote-machines-more-how'))
      expect(asked).toHaveBeenCalledTimes(1)
      expect(asked).toHaveBeenCalledWith({ card: 'machines' })
      expect($('remote-machines-more-menu')).toBeNull()
    } finally {
      window.removeEventListener('app:openGuide', hear)
    }
  })

  it('there too when the list could not be read', async () => {
    // The list could not be read at all: the head still has its menu.
    const f = install()
    f.remote.state.mockImplementation(async () => { throw new Error('x') })
    await mount(page())
    expect($('remote-not-read')).not.toBeNull()
    expect($('remote-machines-more')).not.toBeNull()
  })
})

describe('rename in place', () => {
  it('the pencil swaps the name for a field: Enter keeps the new name at once and renames it; Escape puts it back', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(inCard(ONE.did, 'remote-machine-rename'))
    const field = inCard(ONE.did, 'remote-machine-name-input') as HTMLInputElement
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('build-box')
    // The pencil does not open the machine's bar.
    expect($('machines-bar-remote')).toBeNull()
    await type(field, 'ci runner')
    await key(field, 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, 'ci runner')
    expect(visible(inCard(ONE.did, 'remote-machine-name'))).toBe('ci runner')
    expect(toastText()).toBe('Renamed')
    await click(inCard(ONE.did, 'remote-machine-rename'))
    await type(inCard(ONE.did, 'remote-machine-name-input'), 'other')
    await key(inCard(ONE.did, 'remote-machine-name-input'), 'Escape')
    expect(f.remote.rename).toHaveBeenCalledTimes(1)
    expect(inCard(ONE.did, 'remote-machine-name-input')).toBeNull()
  })

  it('an empty name gives the machine its own name back (its host\'s)', async () => {
    const f = install({ remote: remoteState([{ ...ONE, label: 'mine', hostName: 'build-box', customName: true }]) })
    await mount(page())
    await click(inCard(ONE.did, 'remote-machine-rename'))
    await type(inCard(ONE.did, 'remote-machine-name-input'), '   ')
    await key(inCard(ONE.did, 'remote-machine-name-input'), 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, '')
    expect(visible(inCard(ONE.did, 'remote-machine-name'))).toBe('build-box')
  })

  it('a rename main refuses toasts its reason, and the card and the Name field show the machine\'s name again', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.rename.mockImplementation(async () => ({ ok: false, message: 'x', messageCode: 'name-refused', messageData: 'too long' }))
    await mount(page())
    // On the card: the refused name does not stay.
    await click(inCard(ONE.did, 'remote-machine-rename'))
    await type(inCard(ONE.did, 'remote-machine-name-input'), 'refused name')
    await key(inCard(ONE.did, 'remote-machine-name-input'), 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, 'refused name')
    expect(toastOk()).toBe('false')
    expect(toastText()).toContain('too long')
    expect(visible(inCard(ONE.did, 'remote-machine-name'))).toBe('build-box')
    // In the bar: the field goes back to the name, and leaving it sends nothing again.
    await click($('remote-machine'))
    const field = $('machines-bar-name') as HTMLInputElement
    await type(field, 'x'.repeat(10))
    await key(field, 'Enter')
    expect(f.remote.rename).toHaveBeenCalledTimes(2)
    expect(toastText()).toContain('too long')
    expect(field.value).toBe('build-box')
    await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
    await flush()
    expect(f.remote.rename).toHaveBeenCalledTimes(2)
  })

  it('a record a beta.31 or stable build saved under a config\'s name shows its host\'s name once its first Check has run', async () => {
    const old = { ...CHECK, label: 'Saved Config Name', hostName: undefined, customName: undefined }
    const f = install({ remote: remoteState([old]) })
    await mount(page())
    expect(visible(inCard(CHECK.did, 'remote-machine-name'))).toBe('Saved Config Name')
    f.remote.state.mockImplementation(async () => remoteState([{ ...CHECK, checked: true, lastCheckCode: undefined, label: 'mini', hostName: 'mini' }]))
    await click(inCard(CHECK.did, 'remote-machine-check'))
    expect(visible(inCard(CHECK.did, 'remote-machine-name'))).toBe('mini')
    expect(visible(inCard(CHECK.did, 'remote-machine-state'))).toBe('Reachable')
  })
})

describe('another machine\'s bar', () => {
  it('opens from its card: its dot and state in the head; Name and Address; Running, Accounts, Connection, Software', async () => {
    install({ remote: remoteState([{ ...DOWN, persistentCode: 'persistent-off', persistentTone: 'warn', helperVersion: '0.4.1', claudeVersion: '2.1.0', codexVersion: '0.9.2' }]) })
    await mount(page())
    await click(card(DOWN.did))
    expect(visible($('machines-bar-title'))).toBe('old-nas')
    expect(visible($('machines-bar-state'))).toBe('Unreachable')
    expect($('machines-bar-lead')?.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('red')
    expect(($('machines-bar-name') as HTMLInputElement).value).toBe('old-nas')
    expect(visible($('machines-bar-address'))).toBe('Address admin@old-nas.lan:2222')
    // Section 3.4: Unreachable, when it last answered, Check.
    expect(visible($('machines-bar-needs-check'))).toBe('Unreachable Last seen just now Check')
    expect($('machines-bar-needs-check-line')?.querySelector('[data-copy="data"]')?.textContent).toBe('just now')
    expect(visible($('machines-bar-running-empty'))).toBe('No sessions')
    expect(visible($('machines-bar-connection-persistent-off'))).toBe('SSH Persistent Off')
    expect(visible($('machines-bar-helper'))).toBe('Helper 0.4.1')
    expect(visible($('machines-bar-harness-claude'))).toBe('2.1.0')
    expect(visible($('machines-bar-harness-codex'))).toBe('0.9.2')
    expect(visible($('machines-bar-seen'))).toMatch(/^Last seen \S/)
  })

  it('a helper version that is not known reads Not read, quiet, as the rows beside it do, never an empty row', async () => {
    install({ remote: remoteState([{ ...DOWN, helperVersion: '', claudeVersion: undefined, codexVersion: undefined }]) })
    await mount(page())
    await click(card(DOWN.did))
    expect(visible($('machines-bar-helper'))).toBe('Helper Not read')
    const value = $('machines-bar-helper')!.querySelector<HTMLElement>('[data-reason="code"]')!
    expect(value.textContent).toBe('Not read')
    expect(value.style.color).toBe('var(--text-muted)')
  })

  it('Needs Check at the top with its reason and Check; Check from the bar toasts Checked, or its reason', async () => {
    const f = install({ remote: remoteState([CHECK]) })
    await mount(page())
    await click(card(CHECK.did))
    expect(visible($('machines-bar-needs-check'))).toBe('Needs Check Helper file differs from this build Check')
    await click($('machines-bar-check'))
    expect(f.remote.check).toHaveBeenCalledWith(CHECK.did)
    expect(toastText()).toBe('Checked')
    f.remote.check.mockImplementation(async () => ({ ok: false, message: 'x', messageCode: 'no-answer' }))
    await click($('machines-bar-needs-check-button'))
    expect(toastText()).toBe('No answer')
    expect(toastOk()).toBe('false')
  })

  it('Remove asks first, Keep it focused; Remove removes it, toasts Removed and closes the bar', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(visible($('machines-remove-question-text'))).toBe('Remove build-box?')
    expect(document.activeElement).toBe($('machines-remove-question-keep'))
    await click($('machines-remove-question-keep'))
    expect($('machines-remove-question')).toBeNull()
    expect(f.remote.remove).not.toHaveBeenCalled()
    await click(await pick($('machines-bar-menu'), 'remove'))
    f.remote.state.mockImplementation(async () => remoteState([]))
    await click($('machines-remove-question-confirm'))
    expect(f.remote.remove).toHaveBeenCalledWith(ONE.did)
    expect(toastText()).toBe('Removed')
    expect($('machines-bar')).toBeNull()
  })

  it('Remove of a machine that does not answer says so, and Remove anyway forgets it here', async () => {
    const f = install({ remote: remoteState([DOWN]) })
    f.remote.remove.mockImplementationOnce(async () => ({ ok: false, notAnswering: true, message: 'x' }))
    await mount(page())
    await click(card(DOWN.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    expect(visible($('machines-remove-question-line'))).toBe('Unreachable: its helper stays there')
    expect(visible($('machines-remove-question-confirm'))).toBe('Remove anyway')
    expect(document.activeElement).toBe($('machines-remove-question-keep'))
    await click($('machines-remove-question-confirm'))
    expect(f.remote.remove).toHaveBeenLastCalledWith(DOWN.did, { forget: true })
    expect(toastText()).toBe('Removed')
  })

  it('Remove is held back while tabs are open there, saying how many', async () => {
    install({ remote: remoteState([{ ...ONE, inUse: 2 }]) })
    await mount(page())
    await click(card(ONE.did))
    const item = await pick($('machines-bar-menu'), 'remove')
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(visible($('machines-bar-menu-remove-why'))).toBe('2 tabs open')
  })

  it('the menu closes from the keyboard with Remove refused: its first item takes the focus, Escape shuts it and gives the focus back; Escape on the trigger shuts an open menu and not the bar', async () => {
    install({ remote: remoteState([{ ...ONE, inUse: 2 }]) })
    await mount(page())
    await click(card(ONE.did))
    const trigger = $('machines-bar-menu') as HTMLElement
    await click(trigger)
    expect($('machines-bar-menu-remove')?.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe($('machines-bar-menu-transcripts'))
    await key(document.activeElement, 'Escape')
    expect($('machines-bar-menu-menu')).toBeNull()
    expect($('machines-bar')).toBeTruthy()
    expect(document.activeElement).toBe(trigger)
    await click(trigger)
    await key(trigger, 'Escape')
    expect($('machines-bar-menu-menu')).toBeNull()
    expect($('machines-bar-remote')).toBeTruthy()
    // With the menu shut, Escape is the bar's: it closes.
    await key(trigger, 'Escape')
    expect($('machines-bar')).toBeNull()
  })

  it('renaming in the bar\'s Name field renames it on Enter, and Escape puts the name back', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    const field = $('machines-bar-name') as HTMLInputElement
    await type(field, 'renamed')
    await key(field, 'Escape')
    expect(field.value).toBe('build-box')
    await type(field, 'renamed')
    await key(field, 'Enter')
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, 'renamed')
  })

  it('VMs and containers as of its last Check: its pips (Hyper-V counts its VMs and how many run), and Checked with the day when that was not today', async () => {
    // Noon of the day before, whatever the hour now is: 26 hours ago is two days
    // ago between midnight and 02:00, and the wording counts calendar days.
    const yesterday = new Date().setHours(0, 0, 0, 0) - 12 * 60 * 60_000
    install({ remote: remoteState([{ ...ONE, kind: 'windows', tools: { at: yesterday, tools: [tool({ tool: 'hyper-v', count: 6, runningCount: 2 }), tool({ tool: 'wsl', running: false })] } }]) })
    await mount(page())
    await click(card(ONE.did))
    const pips = [...($('machines-bar-tool-hyper-v-pips')?.querySelectorAll('i') ?? [])].map((i) => i.dataset.on)
    expect(pips).toEqual(['true', 'true', 'false', 'false', 'false', 'false'])
    expect($('machines-bar-tool-hyper-v-pips')?.getAttribute('aria-label')).toBe('2 / 6')
    expect(visible($('machines-bar-tool-wsl'))).toBe('WSL Not running')
    expect(visible($('machines-bar-tools-age'))).toBe('Checked yesterday')
    expect($('machines-bar-tools-age')?.querySelector('[data-copy="data"]')?.textContent).toBe('yesterday')
  })

  it('VMs and containers: a reading from today says no age; one its Check could not read says Not read; none installed says None found', async () => {
    // A minute ago, but never before this morning: the wording counts calendar days, so a minute ago is yesterday
    // in the first minute after midnight (a CI run found this at 00:00 UTC).
    const oneMinuteAgoToday = Math.max(new Date().setHours(0, 0, 0, 0), Date.now() - 60_000)
    install({ remote: remoteState([{ ...ONE, tools: { at: oneMinuteAgoToday, tools: [tool({ tool: 'docker' })] } }, { ...TWO, tools: undefined }, { ...DOWN, tools: { at: Date.now(), tools: [tool({ tool: 'podman', installed: false })] } }]) })
    await mount(page())
    await click(card(ONE.did))
    expect(visible($('machines-bar-tools'))).toBe('VMs and containers Docker')
    expect($('machines-bar-tool-docker-pips')).toBeTruthy()
    expect($('machines-bar-tools-age')).toBeNull()
    await click(card(TWO.did))
    expect(visible($('machines-bar-tools'))).toBe('VMs and containers Not read')
    await click(card(DOWN.did))
    expect(visible($('machines-bar-tools'))).toBe('VMs and containers None found')
  })

  it('a machine removed elsewhere closes its bar at the next read', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    f.remote.state.mockImplementation(async () => remoteState([]))
    await rerender(page(false))
    await rerender(page(true))
    expect($('machines-bar')).toBeNull()
  })
})

// 2.1.3-beta.37, lane MENU: the bar's "..." menu and what scrolls around it. It closed on ANY scroll anywhere in the
// window and on any resize, so a press on "..." while something else scrolled (the tab strip's smooth reveal, the
// sidebar bringing a row into view, a layout clamp) flashed the menu and lost it. The rule now, the account identity
// editor's: a user's scroll outside it (the wheel, a touch drag) closes it; any other scroll, and a resize, place it
// again from its trigger, and close it only when the trigger is gone or out of view. (A CI run once found this menu
// missing after a click; what closed it there is not proven.) jsdom lays nothing out, so the trigger is given a box.
describe('the bar\'s "..." menu and scrolling (2.1.3-beta.37)', () => {
  const at = (top: number, left = 560) => ({ top, bottom: top + 22, left, right: left + 24, width: 24, height: 22, x: left, y: top, toJSON() { return this } }) as DOMRect
  /** The bar of ONE open, its menu's trigger at `top`, the menu open. */
  const openMenu = async (top = 80) => {
    install({ remote: remoteState([ONE]) })
    await mount(page())
    await click(card(ONE.did))
    const trigger = $('machines-bar-menu') as HTMLButtonElement
    let box = at(top)
    trigger.getBoundingClientRect = () => box
    await click(trigger)
    expect($('machines-bar-menu-menu'), 'the menu opened').not.toBeNull()
    return {
      trigger,
      move: (t: number) => { box = at(t) },
      /** Its bar collapsed to nothing where it was: a box with no size, inside the window. */
      collapse: () => { box = { ...box, width: 0, height: 0, right: box.left, bottom: box.top } as DOMRect },
      /** Its bar hidden (display none up the tree): the all-zero box. */
      hide: () => { box = { ...at(0, 0), width: 0, height: 0, right: 0, bottom: 0 } as DOMRect },
    }
  }
  const menu = () => $('machines-bar-menu-menu')
  // A scroll or a resize only asks the menu to look; it looks in the next animation frame.
  const frame = () => act(async () => { await new Promise<void>((r) => requestAnimationFrame(() => r())) })
  const fire = async (el: EventTarget, e: Event) => { await act(async () => { el.dispatchEvent(e) }); await frame(); await flush() }
  /** Something else in the window that scrolls, holding neither the trigger nor the menu. */
  const elsewhere = () => document.body.appendChild(document.createElement('div'))

  it('stays open, where it was, when something that does not hold it scrolls with no user behind it (red before lane MENU: it closed)', async () => {
    const { trigger } = await openMenu()
    const top = menu()!.style.top
    await fire(elsewhere(), new Event('scroll'))
    await fire(document, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(menu()!.style.top).toBe(top)
  })

  it('a scroll that moves its trigger (the bar\'s own, a layout clamp) places it again under the trigger, and the focus stays where the user put it (red before lane MENU: it closed)', async () => {
    const { move } = await openMenu(80)
    expect(menu()!.style.top).toBe('106px')
    // The bar menu's first item takes the focus when the menu opens; the focus is put elsewhere in the menu (its own frame),
    // as a screen reader or a click on its padding would.
    expect(document.activeElement).toBe($('machines-bar-menu-transcripts'))
    await act(async () => { menu()!.focus() })
    const focused = document.activeElement
    expect(focused, 'the focus is on the menu itself now').toBe(menu())
    move(140)
    await fire($('machines-bar') as HTMLElement, new Event('scroll'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(menu()!.style.top).toBe('166px')
    expect(document.activeElement, 'placed again, the focus stays where the user put it').toBe(focused)
  })

  it('a resize places it again from its trigger and keeps it open (red before lane MENU: it closed)', async () => {
    const { move } = await openMenu(80)
    move(120)
    await fire(window, new Event('resize'))
    expect(menu(), 'the menu is still open').not.toBeNull()
    expect(menu()!.style.top).toBe('146px')
  })

  it('a user\'s wheel outside it closes it, with the scroll it makes; so does a touch drag; a wheel on the menu itself does not', async () => {
    const { trigger } = await openMenu()
    await fire(menu()!, new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    expect(menu(), 'a wheel on the menu leaves it open').not.toBeNull()
    const other = elsewhere()
    await fire(other, new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    await fire(other, new Event('scroll'))
    expect(menu()).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await click(trigger)
    expect(menu()).not.toBeNull()
    await fire(other, new Event('touchmove', { bubbles: true }))
    await fire(other, new Event('scroll'))
    expect(menu()).toBeNull()
  })

  it('a scroll that carries its trigger out of the window closes it', async () => {
    const { move } = await openMenu(80)
    move(-60)
    await fire($('machines-bar') as HTMLElement, new Event('scroll'))
    expect(menu()).toBeNull()
  })

  it('a scroll after its trigger has no box (collapsed to nothing where it was, or hidden with display none) closes it', async () => {
    const { trigger, collapse, hide } = await openMenu(80)
    collapse()
    await fire(document, new Event('scroll'))
    expect(menu(), 'a trigger with no size is gone from view').toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await click(trigger)
    expect(menu()).not.toBeNull()
    hide()
    await fire(document, new Event('scroll'))
    expect(menu(), 'a trigger hidden with display none is gone from view').toBeNull()
  })

  it('the bar closing, menu and bar in turn from the keyboard, leaves no menu behind', async () => {
    const { move } = await openMenu(80)
    await key($('machines-bar-menu-menu'), 'Escape')
    expect(menu()).toBeNull()
    await key($('machines-bar-menu'), 'Escape')
    expect($('machines-bar-menu')).toBeNull()
    move(300)
    await fire(document, new Event('scroll'))
    await fire(window, new Event('resize'))
    expect(menu()).toBeNull()
  })

  it('Escape, an outside mousedown and a second press still close it, as before', async () => {
    const { trigger } = await openMenu()
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    await flush()
    expect(menu()).toBeNull()
    await click(trigger)
    await click(trigger)
    expect(menu()).toBeNull()
    await click(trigger)
    await key(document.activeElement, 'Escape')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

describe('the page as it opens, and the card light (the mockup\'s v7 rule)', () => {
  it('opens with This computer\'s bar showing and its card current; the other machines step back', async () => {
    install({ remote: remoteState([ONE, CHECK, DOWN]) })
    await mount(page())
    expect($('machines-bar')?.dataset.mode).toBe('machine')
    expect($('machines-bar-this')).toBeTruthy()
    expect(visible($('machines-bar-title'))).toBe('This computer')
    expect($('machines-this-card')?.getAttribute('aria-current')).toBe('true')
    expect($('machines-this-card')?.dataset.lit).toBe('true')
    // The others step back while a card is open: not one that needs you, nor one that does not answer.
    expect(card(ONE.did)?.dataset.stepBack).toBe('true')
    expect(card(CHECK.did)?.dataset.stepBack).toBe('false')
    expect(card(DOWN.did)?.dataset.stepBack).toBe('false')
    expect(inCard(ONE.did, 'remote-machine-head')?.className).toMatch(/opacity-\[\.72\]/)
    expect(inCard(ONE.did, 'remote-machine-head')?.className).toMatch(/group-hover\/card:opacity-100/)
    expect(card(ONE.did)?.querySelector('[data-testid="machine-mark"]')?.closest('[class*="opacity-[.72]"]')).toBeNull()
  })

  it('the open card is lit (its light down the left edge, the raised surface, the rim), the others off; a card that needs you wears the amber gradient', async () => {
    install({ remote: remoteState([ONE, CHECK]) })
    await mount(page())
    await click(card(ONE.did))
    const lit = card(ONE.did)!
    expect(lit.dataset.lit).toBe('true')
    expect(lit.style.background).toContain('linear-gradient(90deg, var(--text-secondary) 0, var(--text-secondary) 2.5px, transparent 3.5px) padding-box')
    expect(lit.style.background).toContain('linear-gradient(var(--surface-raised), var(--surface-raised)) padding-box')
    expect(lit.style.background).toContain('border-box')
    expect(lit.style.background).not.toContain('--accent')
    expect($('machines-this-card')?.dataset.lit).toBe('false')
    expect($('machines-this-card')?.dataset.stepBack).toBe('true')
    expect($('machines-this-card')?.style.background).toContain('var(--surface-panel)')
    expect($('machines-this-card')?.style.background).not.toContain('status-warning')
    expect(card(CHECK.did)?.style.background).toContain('at 100% 50%, color-mix(in srgb, var(--status-warning) 16%, transparent)')
    expect(card(ONE.did)?.style.background).not.toContain('status-warning')
  })

  it('a tile with no tool there has no stamps row; one with a tool has it', async () => {
    install({ remote: remoteState([ONE, { ...TWO, tools: { at: Date.now(), tools: [tool({ tool: 'docker' }), tool({ tool: 'podman', installed: false })] } }, { ...DOWN, tools: { at: Date.now(), tools: [tool({ tool: 'podman', installed: false })] } }]) })
    await mount(page())
    expect(inCard(ONE.did, 'remote-machine-tools')).toBeNull()
    expect(inCard(DOWN.did, 'remote-machine-tools')).toBeNull()
    expect(inCard(TWO.did, 'remote-machine-tools')).toBeTruthy()
  })

  it('colour where it carries meaning (R2): the state word in its tone, the stamp glyph sky (muted when off or down), the bar\'s state word lavender', async () => {
    install({ remote: remoteState([{ ...ONE, tools: { at: Date.now(), tools: [tool({ tool: 'docker' }), tool({ tool: 'podman', running: false })] } }, { ...DOWN, tools: { at: Date.now(), tools: [tool({ tool: 'docker' })] } }]) })
    await mount(page())
    const word = (did: string) => inCard(did, 'remote-machine-state-word')!
    expect(word(ONE.did).dataset.tone).toBe('green')
    expect(word(ONE.did).style.color).toBe('color-mix(in srgb, var(--color-green) 78%, var(--text-primary))')
    expect(word(DOWN.did).style.color).toBe('var(--color-red)')
    expect(inCard(ONE.did, 'remote-machine-tools-docker-glyph')?.style.color).toBe('var(--color-sky)')
    expect(inCard(ONE.did, 'remote-machine-tools-podman-glyph')?.style.color).toBe('var(--text-muted)')
    expect(inCard(DOWN.did, 'remote-machine-tools-docker-glyph')?.style.color).toBe('var(--text-muted)')
    expect($('machines-state-word')?.style.color).toBe('color-mix(in srgb, var(--color-green) 78%, var(--text-primary))')
    await click(card(ONE.did))
    expect($('machines-bar-state')?.style.color).toBe('color-mix(in srgb, var(--color-lavender) 70%, var(--text-muted))')
  })

  it('the harness mark (R1): the one shared harness pill, the logo alone in its colour on no tile, no ring', async () => {
    install({ remote: remoteState([{ ...ONE, claudeVersion: '2.1.0' }]) })
    await mount(page())
    await click(card(ONE.did))
    const pill = $('machines-bar-harness-claude')?.querySelector('[data-testid="machines-harness"]') as HTMLElement
    expect(pill.getAttribute('aria-label')).toBe('Claude Code')
    expect(pill.className.split(' ')).toEqual(['hpill', 'hpill--mark'])
    expect(pill.dataset.harness).toBe('claude')
    expect(pill.dataset.provider).toBe('claude')
    // The look is the shared pill's stylesheet rule, so a page cannot draw its own.
    expect(pill.getAttribute('style')).toBeNull()
  })
})

describe('what the bar reads of a machine', () => {
  it('the assistants: Claude Code and Codex by version; no build for that machine, or Claude Code not found, as their lines', () => {
    expect(harnessesOf({ claudeVersion: '2.1.0', codexVersion: '0.9.2' })).toEqual([
      { provider: 'claude', name: 'Claude Code', version: '2.1.0' },
      { provider: 'codex', name: 'Codex', version: '0.9.2' },
    ])
    expect(harnessesOf({ noCliNote: 'x' }).map((h) => [h.provider, h.code])).toEqual([['claude', 'no-cli-build'], ['codex', 'no-cli-build']])
    expect(harnessesOf({ noClaudeNote: 'x', codexVersion: '0.9.2' }).map((h) => [h.provider, h.code ?? h.version])).toEqual([['claude', 'no-claude'], ['codex', '0.9.2']])
    expect(harnessesOf({})).toEqual([])
  })

  it('Connection: SSH Persistent, a WSL distribution\'s sessions, and sessions not listed', () => {
    const m = { persistentCode: 'persistent-kept' as const, persistentTone: 'none' as const, wslNote: 'x' }
    expect(connectionRowsOf(m, { did: 'd', ok: false, why: 'timed out' }).map((r) => [r.code, r.warn ?? false])).toEqual([['persistent-kept', false], ['wsl', false], ['sessions-not-listed', true]])
  })

  it('why it needs a Check: its last Check\'s code and data, else its detail as data; none while it is reachable', () => {
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false }, lastCheckCode: 'other-helper' }, 'check')).toEqual({ code: 'other-helper' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false, detail: 'refused' } }, 'down')).toEqual({ data: 'refused' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false, detail: 'refused' } }, 'down', '08:15')).toEqual({ seen: '08:15' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false } }, 'down')).toEqual({ code: 'no-answer' })
    expect(needsCheckOf({ lastCheck: { at: 1, ok: false }, lastCheckCode: 'other-helper' }, 'reachable')).toBeNull()
  })
})
